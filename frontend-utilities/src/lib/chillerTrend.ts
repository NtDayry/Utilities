import { useEffect, useMemo, useState } from 'react';
import { useRangeHistory } from '@/components/solar/SolarPlantView';
import type { ChartPeriod } from '@/store/solarChartPrefs';
import type { HistoryAggregate } from '@/types/point.types';

/** ช่วงเวลากราฟเส้นของชิลเลอร์ (แดชบอร์ด + หน้ารายละเอียด):
 *  วัน = วันนี้ · สัปดาห์ = จันทร์–อาทิตย์นี้ · เดือน = เดือนนี้ · ปี = ปีนี้ (เฉลี่ยรายวัน) */
export const TREND: Record<ChartPeriod, { agg: HistoryAggregate; fmt: string; tip: string }> = {
  day: { agg: '5m', fmt: 'HH:mm', tip: 'HH:mm' },
  week: { agg: '30m', fmt: 'ddd dd MMM', tip: 'ddd dd MMM HH:mm' },
  month: { agg: '1h', fmt: 'dd MMM', tip: 'dd MMM HH:mm' },
  year: { agg: '1d', fmt: 'MMM', tip: 'dd MMM yyyy' },
};

const addDays = (d: Date, k: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + k);
const weekStart = (d: Date) => addDays(d, -((d.getDay() + 6) % 7)); // วันจันทร์

export function trendWindow(period: ChartPeriod, day: Date): [Date, Date] {
  if (period === 'week') {
    const s = weekStart(day);
    return [s, addDays(s, 7)];
  }
  if (period === 'month') return [new Date(day.getFullYear(), day.getMonth(), 1), new Date(day.getFullYear(), day.getMonth() + 1, 1)];
  if (period === 'year') return [new Date(day.getFullYear(), 0, 1), new Date(day.getFullYear() + 1, 0, 1)];
  return [day, addDays(day, 1)];
}

/** วันนี้ (เที่ยงคืน) — เปลี่ยนเองเมื่อข้ามวัน */
export function useToday() {
  const key = () => new Date().toDateString();
  const [day, setDay] = useState(key);
  useEffect(() => {
    const id = setInterval(() => setDay(key()), 60_000);
    return () => clearInterval(id);
  }, []);
  return useMemo(() => new Date(day), [day]);
}

/** [start, end] + aggregate ของช่วงที่เลือก */
export function useTrendWindow(period: ChartPeriod) {
  const day = useToday();
  const [start, end] = useMemo(() => trendWindow(period, day), [period, day]);
  return { start, end, agg: TREND[period].agg };
}

// ---------------------------------------------------------------- หน้ารายละเอียด: แบบกราฟกำลังผลิตของ /solar/dashboard
/** วัน = วันนี้ 00–24 น. / สัปดาห์ = จันทร์–อาทิตย์นี้ (เส้น/area) · เดือน = แท่งรายวัน 1–สิ้นเดือน / ปี = แท่งรายปี 5 ปี */
export const isBarPeriod = (p: ChartPeriod) => p === 'month' || p === 'year';
const DETAIL_AGG: Record<ChartPeriod, HistoryAggregate> = { day: '5m', week: '30m', month: '1d', year: '1y' };

function detailWindow(period: ChartPeriod, day: Date): { start: Date; end: Date; slots: Date[] } {
  if (period === 'month') {
    const n = new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate();
    const slots = Array.from({ length: n }, (_, i) => new Date(day.getFullYear(), day.getMonth(), i + 1));
    return { start: slots[0], end: new Date(day.getFullYear(), day.getMonth() + 1, 1), slots };
  }
  if (period === 'year') {
    const slots = Array.from({ length: 5 }, (_, i) => new Date(day.getFullYear() - 4 + i, 0, 1));
    return { start: slots[0], end: new Date(day.getFullYear() + 1, 0, 1), slots };
  }
  const [start, end] = trendWindow(period, day);
  return { start, end, slots: [] };
}
const slotKey = (period: ChartPeriod, d: Date) =>
  (period === 'year' ? new Date(d.getFullYear(), 0, 1) : new Date(d.getFullYear(), d.getMonth(), d.getDate())).getTime();
function slotLabel(period: ChartPeriod, d: Date, isEn: boolean): string {
  if (period === 'year') return String(isEn ? d.getFullYear() : d.getFullYear() + 543);
  return d.toLocaleDateString(isEn ? 'en-GB' : 'th-TH', { day: 'numeric', month: 'short' });
}

/**
 * ข้อมูลกราฟของช่วงที่เลือก — เส้น: เวลา + ค่าเฉลี่ยของแต่ละช่วงย่อย ; แท่ง: 1 ค่า/ช่อง (stat ของ metric นั้น: avg หรือ max)
 * values[metric] และ values[`${id}|${metric}`] เรียงตาม cats (เส้น) หรือ labels (แท่ง)
 */
export function useDetailHistory(
  series: { id: string; metric: string }[],
  period: ChartPeriod,
  domain: 'chiller' | 'electrical',
  statOf: (metric: string) => 'avg' | 'max',
  digits: number,
  isEn: boolean,
) {
  const day = useToday();
  const win = useMemo(() => detailWindow(period, day), [period, day]);
  const agg = DETAIL_AGG[period];
  const { data: raw } = useRangeHistory(series, agg, win.start, win.end, domain);
  const data = raw?.aggregate === agg ? raw : null; // กันข้อมูลช่วงก่อนหน้าค้างระหว่างโหลด
  return useMemo(() => {
    const isBar = isBarPeriod(period);
    const ts = (data?.buckets ?? []).map((b) => Date.parse(b));
    const pos = new Map(win.slots.map((d, i) => [d.getTime(), i]));
    const round = (v: number | null | undefined) => (v === null || v === undefined ? null : Number(v.toFixed(digits)));
    const values: Record<string, (number | null)[]> = {};
    for (const { id, metric } of series) {
      const s = data?.series.find((x) => x.id === id && x.metric === metric);
      const arr = (s ? s[statOf(metric)] : []) ?? [];
      if (!isBar) {
        values[metric] = values[`${id}|${metric}`] = ts.map((_, i) => round(arr[i]));
        continue;
      }
      const out: (number | null)[] = win.slots.map(() => null);
      ts.forEach((x, i) => {
        const k = pos.get(slotKey(period, new Date(x)));
        if (k !== undefined && arr[i] !== null && arr[i] !== undefined) out[k] = round(arr[i]);
      });
      values[metric] = values[`${id}|${metric}`] = out;
    }
    return { isBar, start: win.start, end: win.end, cats: ts, labels: win.slots.map((d) => slotLabel(period, d, isEn)), values };
  }, [data, period, win, series, digits, isEn]); // eslint-disable-line react-hooks/exhaustive-deps
}
