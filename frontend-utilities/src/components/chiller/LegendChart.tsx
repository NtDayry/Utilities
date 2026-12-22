import { useMemo, useRef, useState } from 'react';
import type { ApexOptions } from 'apexcharts';
import Chart from '@/components/common/charts/ApexChart';

const FALLBACK = ['#06b6d4', '#f97316', '#64748b', '#22c55e', '#8b5cf6', '#ec4899', '#eab308', '#ef4444'];

/**
 * กราฟ + legend ของเราเอง แถวเดียว (แบบกราฟมิเตอร์ของเครื่อง) — ความสูงแถว legend คงที่ 24px ทุกการ์ด
 * ทำให้พื้นที่กราฟของการ์ดในแถวเดียวกันตรงแนวกัน ; legend ยาวเกิน → เลื่อนซ้าย-ขวา ; คลิกเพื่อซ่อน/แสดงเส้น
 * ใส่ key={period} ที่ตัวนี้ เพื่อล้างสถานะซ่อนเส้นเมื่อเปลี่ยนช่วงเวลา
 */
export default function LegendChart({
  options,
  series,
  type,
  height,
}: {
  options: ApexOptions;
  series: ApexAxisChartSeries;
  type: 'line' | 'area' | 'bar';
  height: number;
}) {
  const chartRef = useRef<ApexCharts | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const opts = useMemo<ApexOptions>(() => ({ ...options, legend: { show: false } }), [options]);
  const colors = (options.colors as string[] | undefined) ?? FALLBACK;
  const toggle = (name: string) => {
    chartRef.current?.toggleSeries(name);
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(name)) n.delete(name);
      else n.add(name);
      return n;
    });
  };
  return (
    <>
      <div className="h-6 overflow-x-auto overflow-y-hidden">
        <div className="mx-auto flex h-6 w-max flex-nowrap items-center gap-3 whitespace-nowrap">
          {series.map((s, i) => (
            <button
              key={s.name ?? i}
              type="button"
              onClick={() => s.name && toggle(s.name)}
              className={`inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold text-gray-600 dark:text-gray-300 ${s.name && hidden.has(s.name) ? 'opacity-40' : ''}`}
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colors[i % colors.length] }} />
              {s.name}
            </button>
          ))}
        </div>
      </div>
      <Chart options={opts} series={series} type={type} height={height} chartRef={chartRef} />
    </>
  );
}
