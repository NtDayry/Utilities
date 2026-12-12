/**
 * รายงานจากข้อมูลในฐานข้อมูล (POST /api/utilities/history/aggregate) ในรูปแบบ SensorReportResponse ของ /sensors/report
 * ใช้กับรายงานระบบประปา / บ่อประปา+ปั๊ม / ไฟฟ้า / บำบัดน้ำเสีย (component รายงานเดียวกับ Purified Water)
 *
 * ค่าต่อช่วงเวลา (stat):
 *   avg      ค่าเฉลี่ยในช่วง
 *   last     ค่าสูงสุดในช่วง ≈ เลขมิเตอร์สะสม ณ ปลายช่วง (ไม่สรุป MIN/MAX/AVG)
 *   usage    ยอดใช้ = เลขมิเตอร์แถวนี้ − แถวก่อนหน้า (แถวแรก = สูงสุด − ต่ำสุดในช่วง)
 *   integral อัตรา × เวลา (kW → kWh, m³/h → m³)
 *   hours    ชั่วโมงที่ค่า = 1 (เปิด/ทำงาน) = สัดส่วนเวลาเปิด × ความยาวช่วง
 *   avgOn    ค่าเฉลี่ยเฉพาะเวลาที่ source.on = 1 (เช่น แรงดันเครื่องปั่นไฟเฉพาะตอนเครื่องเดิน) = เฉลี่ย ÷ สัดส่วนเวลาเปิด
 *            ใช้กับค่าที่เป็น 0 ตอนปิด ; ช่วงที่ไม่ได้เปิดเลย = null
 * ช่วงที่ไม่มีข้อมูล = null (ตารางแสดง "-")
 */
import dayjs from 'dayjs';
import type { ReportGroup, ReportSensor, SensorReportResponse } from '@_types/sensor';
import type { AGGREGATE } from '@/store/reportsStore';
import { getHistoryAggregate } from '@/api/utilities/utilitiesApi';
import type { AggregateSeries, PointDomain } from '@/types/point.types';

export interface ReportRequest {
  start_time: string;
  stop_time: string;
  aggregate: AGGREGATE;
  page?: number;
  page_size?: number;
}

export type ReportStat = 'avg' | 'last' | 'usage' | 'integral' | 'hours' | 'avgOn';
export interface ReportSensorSpec {
  key: string;
  name: string;
  unit: string;
  dp: number;
  /** on = สัญญาณเปิด/ปิด (0/1) ที่ใช้กับ stat avgOn */
  source: { id: string; metric: string; stat: ReportStat; on?: { id: string; metric: string } };
  alert?: { min?: number | null; max?: number | null };
  columnGroup?: string;
  columnLabel?: string;
  /** false = ไม่สรุป MIN/MAX/AVG (เช่น เลขมิเตอร์สะสม) */
  summary?: boolean;
}
export interface ReportGroupSpec {
  key: string;
  name: string;
  sub?: string | null;
  sensors: ReportSensorSpec[];
}

const MAX_SERIES = 80;
const round = (v: number | null, dp: number) => (v === null || !Number.isFinite(v) ? null : Number(v.toFixed(dp)));

const STEP: Record<AGGREGATE, (d: dayjs.Dayjs) => dayjs.Dayjs> = {
  '30m': (d) => d.add(30, 'minute'),
  '1h': (d) => d.add(1, 'hour'),
  '1d': (d) => d.add(1, 'day'),
  '1mo': (d) => d.add(1, 'month'),
  '1y': (d) => d.add(1, 'year'),
};

/** สัดส่วนเวลาเปิดต่ำกว่านี้ถือว่าไม่ได้เปิด (กันหารด้วยค่าเล็กมากแล้วได้ค่าเพี้ยน) */
const MIN_ON_FRACTION = 0.005;

function values(s: AggregateSeries | undefined, stat: ReportStat, hours: number[], on?: AggregateSeries): (number | null)[] {
  if (!s) return hours.map(() => null);
  switch (stat) {
    case 'avg':
      return s.avg;
    case 'avgOn':
      if (!on) return s.avg;
      return s.avg.map((v, i) => {
        const f = on.avg[i];
        return v === null || f === null || f < MIN_ON_FRACTION ? null : v / Math.min(1, f);
      });
    case 'last':
      return s.max;
    case 'integral':
      return s.avg.map((v, i) => (v === null ? null : v * hours[i]));
    case 'hours':
      return s.avg.map((v, i) => (v === null ? null : Math.max(0, Math.min(1, v)) * hours[i]));
    case 'usage': {
      let prev: number | null = null;
      return s.max.map((mx, i) => {
        const mn = s.min[i];
        if (mx === null) return null;
        // แถวแรก (หรือแถวหลังช่วงที่ไม่มีข้อมูล) = สูงสุด − ต่ำสุดในช่วง ; ถัดไป = ผลต่างจากเลขมิเตอร์แถวก่อน
        const base: number | null = prev ?? mn;
        prev = mx;
        return base === null ? null : Math.max(0, mx - base);
      });
    }
  }
}

/** ดึงข้อมูลแล้วประกอบรายงาน (ใหม่ → เก่า เหมือน backend PW) + สถิติทั้งช่วง + แบ่งหน้า */
export async function fetchDbReport(domain: PointDomain | 'water', groups: ReportGroupSpec[], req: ReportRequest, result: string): Promise<SensorReportResponse> {
  const want = new Map<string, { id: string; metric: string }>();
  for (const g of groups)
    for (const s of g.sensors) {
      want.set(`${s.source.id}\n${s.source.metric}`, { id: s.source.id, metric: s.source.metric });
      if (s.source.on) want.set(`${s.source.on.id}\n${s.source.on.metric}`, { ...s.source.on });
    }
  const all = [...want.values()];
  const chunks: { id: string; metric: string }[][] = [];
  for (let i = 0; i < all.length; i += MAX_SERIES) chunks.push(all.slice(i, i + MAX_SERIES));
  const responses = await Promise.all(
    chunks.map((series) => getHistoryAggregate({ domain, series, start: dayjs(req.start_time).toISOString(), stop: dayjs(req.stop_time).toISOString(), aggregate: req.aggregate })),
  );
  const buckets = responses[0]?.buckets ?? [];
  const byKey = new Map<string, AggregateSeries>();
  for (const r of responses) for (const s of r.series) byKey.set(`${s.id}\n${s.metric}`, s);

  // ความยาวของแต่ละช่วง (ชม.) — ช่วงสุดท้ายนับถึงเวลาปัจจุบัน / เวลาสิ้นสุดที่เลือก
  const stopMs = Math.min(dayjs(req.stop_time).valueOf(), Date.now());
  const startMs = dayjs(req.start_time).valueOf();
  const hours = buckets.map((b) => {
    const s = Math.max(dayjs(b).valueOf(), startMs);
    const e = Math.min(STEP[req.aggregate](dayjs(b)).valueOf(), stopMs);
    return Math.max(0, e - s) / 3_600_000;
  });

  const total = buckets.length;
  const paginated = !!req.page && !!req.page_size && req.page_size > 0;
  const page = paginated ? Math.max(1, req.page!) : 1;
  const pageSize = paginated ? req.page_size! : total;
  const idx = [...buckets.keys()].reverse(); // ใหม่ → เก่า
  const pageIdx = paginated ? idx.slice((page - 1) * pageSize, page * pageSize) : idx;
  let id = 1;

  const data: ReportGroup[] = groups.map((g, gi) => ({
    group_key: g.key,
    group_index: gi + 1,
    group_name: g.name,
    sub_group_name: g.sub ?? null,
    children: [],
    sensors: g.sensors.map((s): ReportSensor => {
      const on = s.source.on ? byKey.get(`${s.source.on.id}\n${s.source.on.metric}`) : undefined;
      const vals = values(byKey.get(`${s.source.id}\n${s.source.metric}`), s.source.stat, hours, on).map((v) => round(v, s.dp));
      const valid = vals.filter((v): v is number => v !== null);
      return {
        id: id++,
        key: s.key,
        name: s.name,
        unit: s.unit,
        color: null,
        decimal_places: s.dp,
        values: pageIdx.map((i) => vals[i]) as number[],
        statistics: valid.length
          ? { min: Math.min(...valid), max: Math.max(...valid), avg: valid.reduce((a, b) => a + b, 0) / valid.length }
          : { min: null, max: null, avg: null },
        alert_min: s.alert?.min ?? null,
        alert_max: s.alert?.max ?? null,
        column_group: s.columnGroup ?? null,
        column_label: s.columnLabel ?? null,
        ...(s.summary === false ? { summary: false } : {}),
      };
    }),
  }));

  return {
    status: 'success',
    meta: {
      result,
      table: 0,
      timestamps: pageIdx.map((i) => buckets[i]),
      time_range: { start: buckets[0] ?? req.start_time, stop: buckets[total - 1] ?? req.stop_time },
      total_count: total,
      ...(paginated ? { page, page_size: pageSize, total_pages: Math.max(1, Math.ceil(total / pageSize)) } : {}),
    },
    data,
  };
}

/** เลือกเฉพาะ sensor ตาม key (กลุ่มที่ว่างจะถูกตัดออก) */
export function pickKeys(res: SensorReportResponse, keep: (key: string) => boolean): SensorReportResponse {
  return {
    ...res,
    data: res.data.map((g) => ({ ...g, sensors: g.sensors.filter((s) => keep(s.key)) })).filter((g) => g.sensors.length > 0),
  };
}
