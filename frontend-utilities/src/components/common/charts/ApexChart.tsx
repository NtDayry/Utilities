import { useEffect, useRef } from 'react';
import ReactApexChart, { type Props } from 'react-apexcharts';
import type ApexCharts from 'apexcharts';
import type { ApexOptions } from 'apexcharts';
import { trackChartPointer } from '../../../lib/apexTooltipKeeper';

type Fn = (...args: unknown[]) => unknown;
const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;

/**
 * ใช้แทน `react-apexcharts` ได้ทันที (props เหมือนกัน) — แก้ป้าย tooltip หายตอนข้อมูลอัปเดต:
 * 1) ฟังก์ชันใน options (formatter ฯลฯ) ถูกสร้างใหม่ทุก render ทำให้ react-apexcharts มองว่า options เปลี่ยน
 *    แล้วสั่ง updateOptions วาดกราฟใหม่ทั้งกราฟทุกครั้งที่หน้า re-render → ที่นี่แทนฟังก์ชันด้วยตัวแทนที่คงที่
 *    (เรียกเวอร์ชันล่าสุดเสมอ) กราฟจึงวาดใหม่เฉพาะตอนค่า/ตั้งค่าเปลี่ยนจริง
 * 2) ตอนข้อมูลเปลี่ยนจริง ApexCharts ยังซ่อนป้ายอยู่ดี → หลังอัปเดตเสร็จ ส่งเมาส์จำลองที่ตำแหน่งเดิมให้ป้ายกลับมา
 */
export default function ApexChart({ options, chartRef, ...rest }: Props) {
  const ownRef = useRef<ApexCharts | null>(null);
  const ref = chartRef ?? ownRef;
  const keeper = useRef<ReturnType<typeof trackChartPointer> | null>(null);
  const latest = useRef(new Map<string, Fn>());
  const proxies = useRef(new Map<string, Fn>());

  useEffect(() => {
    // react-apexcharts สร้างกราฟใน effect ของตัวเอง (รันก่อน effect นี้) — el = div ที่ห่อกราฟ
    const el = (ref.current as unknown as { el?: HTMLElement } | null)?.el;
    if (!el) return;
    keeper.current = trackChartPointer(el);
    return () => {
      keeper.current?.dispose();
      keeper.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ทุก render: เก็บฟังก์ชันล่าสุดตาม path แล้วคืน options ที่ใช้ตัวแทนคงที่แทน
  latest.current.clear();
  const stabilize = (v: unknown, path: string): unknown => {
    if (typeof v === 'function') {
      latest.current.set(path, v as Fn);
      let p = proxies.current.get(path);
      if (!p) {
        p = function (this: unknown, ...args: unknown[]) {
          return latest.current.get(path)?.apply(this, args);
        };
        proxies.current.set(path, p);
      }
      return p;
    }
    if (Array.isArray(v)) return v.map((x, i) => stabilize(x, `${path}[${i}]`));
    if (isPlain(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stabilize(x, `${path}.${k}`)]));
    return v;
  };
  const userUpdated = options?.chart?.events?.updated;
  const stable = stabilize(
    {
      ...options,
      chart: {
        ...options?.chart,
        events: {
          ...options?.chart?.events,
          updated: (ctx: unknown, cfg: unknown) => {
            (userUpdated as Fn | undefined)?.(ctx, cfg);
            keeper.current?.replay();
          },
        },
      },
    },
    '',
  ) as ApexOptions;

  // react-apexcharts เทียบ options แบบ deep เอง — ส่ง object ใหม่ได้ ไม่ต้อง memo เพิ่ม
  return <ReactApexChart {...rest} chartRef={ref} options={stable} />;
}
