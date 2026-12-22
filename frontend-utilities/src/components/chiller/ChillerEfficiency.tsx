import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { ApexOptions } from 'apexcharts';
import { BatteryCharging, Flame, Gauge } from 'lucide-react';
import LegendChart from '@/components/chiller/LegendChart';
import { PeriodPicker } from '@/components/solar/SolarDashboardView';
import { Panel } from '@/components/common/widgets/StatusWidgets';
import { useChartBase, useRangeHistory } from '@/components/solar/SolarPlantView';
import { TREND, isBarPeriod, trendWindow, useDetailHistory, useToday } from '@/lib/chillerTrend';
import { useChillerChartPrefs } from '@/store/chillerChartPrefs';
import { isOn } from '@/lib/points/model';
import { moduleCount, type ChillerMeter } from '@/lib/chiller';
import type { ChartPeriod } from '@/store/solarChartPrefs';
import type { HistoryAggregate, PointConfig } from '@/types/point.types';
import { fmtNum } from '@/utils/format';

/**
 * ค่าที่เกี่ยวกับประสิทธิภาพของชิลเลอร์ (ไม่มีเครื่องวัดอัตราการไหล → ไม่มี kW/TR / COP จริง):
 *  1) ภาระเครื่อง: จำนวนคอมเพรสเซอร์ที่ทำงานเฉลี่ย + น้ำเย็นออก + อากาศภายนอก + ตัวชี้วัด kW ต่อคอมฯ ที่ทำงาน
 *  2) พลังงานไฟฟ้า (kWh) จากมิเตอร์ของเครื่อง: วัน = รายชั่วโมง · สัปดาห์/เดือน = รายวัน · ปี = รายเดือน
 *  3) อุณหภูมิ Discharge ของคอมเพรสเซอร์แต่ละตัว (สูงสุดของช่วง)
 *  ใช้ปุ่ม วัน / สัปดาห์ / เดือน / ปี ร่วมกัน (effPeriod) — รวมกราฟมิเตอร์และกราฟอุณหภูมิน้ำของหน้ารายละเอียดด้วย
 */
const COMP_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#8b5cf6', '#ec4899', '#64748b'];

function useEffPeriod() {
  // ทุกการ์ดมีปุ่มเลือกของตัวเอง แต่ใช้ค่าเดียวกัน (effPeriod) — กดการ์ดไหนก็เปลี่ยนทุกกราฟในหน้า
  const { effPeriod, setEffPeriod } = useChillerChartPrefs();
  return { period: effPeriod, picker: <PeriodPicker value={effPeriod} onChange={setEffPeriod} /> };
}

/** options ร่วม: เส้น (area) สำหรับ วัน/สัปดาห์ · แท่งสำหรับ เดือน/ปี */
function useOptions(period: ChartPeriod, h: { isBar: boolean; start: Date; end: Date; labels: string[] }, extra: ApexOptions, deps: unknown[]) {
  const { t } = useTranslation();
  const base = useChartBase();
  return useMemo<ApexOptions>(
    () =>
      base({
        legend: { position: 'top', horizontalAlign: 'left' },
        noData: { text: t('points.no_history') },
        ...(h.isBar
          ? {
              chart: { type: 'bar' },
              fill: { opacity: 1 },
              stroke: { show: false },
              plotOptions: { bar: { columnWidth: period === 'month' ? '75%' : '55%', borderRadius: 2 } },
              xaxis: { categories: h.labels, labels: { rotate: -45, hideOverlappingLabels: true }, tooltip: { enabled: false } },
              tooltip: { shared: true, followCursor: true, intersect: false },
            }
          : {
              chart: { type: 'line' },
              stroke: { curve: 'smooth', width: 1.8 },
              xaxis: {
                type: 'datetime',
                min: h.start.getTime(),
                max: h.end.getTime(),
                labels: { datetimeUTC: false, format: TREND[period].fmt },
                tooltip: { enabled: false },
              },
              tooltip: { shared: true, followCursor: true, x: { format: TREND[period].tip } },
            }),
        ...extra,
      }),
    [base, t, period, h.isBar, h.start, h.end, h.labels, ...deps] // eslint-disable-line react-hooks/exhaustive-deps
  );
}
const toData = (h: { isBar: boolean; cats: number[] }, v: (number | null)[]) => (h.isBar ? v : h.cats.map((x, i) => ({ x, y: v[i] ?? null })));

/* ------------------------------------------------------------------ 1) ภาระเครื่อง */
/** ความสูงกราฟเท่ากันทุกการ์ดในแถว (หน้า /chiller?id=) */
export const CHART_H = 300;

export function LoadPanel({ unit, meter }: { unit: PointConfig; meter: ChillerMeter | null }) {
  const { t, i18n } = useTranslation();
  const isEn = !!i18n.language?.startsWith('en');
  const { period, picker } = useEffPeriod();
  const n = moduleCount(unit.fields);
  const fieldKey = unit.fields
    .filter((f) => f.enabled)
    .map((f) => f.key)
    .join(',');
  const { states, ambients } = useMemo(() => {
    const on = new Set(fieldKey.split(','));
    const states: string[] = [];
    const ambients: string[] = [];
    for (let m = 1; m <= n; m++) {
      for (const s of [1, 2]) if (on.has(`m${m}_sys${s}_state`)) states.push(`m${m}_sys${s}_state`);
      if (on.has(`m${m}_ambient_c`)) ambients.push(`m${m}_ambient_c`);
    }
    return { states, ambients };
  }, [fieldKey, n]);
  const series = useMemo(
    () => [...states, ...ambients, 'total_owt_c'].filter((k) => fieldKey.split(',').includes(k)).map((metric) => ({ id: unit.id, metric })),
    [unit.id, states, ambients, fieldKey]
  );
  const h = useDetailHistory(series, period, 'chiller', () => 'avg', 3, isEn);
  // มิเตอร์ของเครื่อง: kW เฉลี่ยในช่วงเดียวกัน → ตัวชี้วัด kW ต่อคอมฯ ที่ทำงาน
  const kwSeries = useMemo(() => (meter && isOn(meter.p, 'kw') ? [{ id: meter.p.id, metric: 'kw' }] : []), [meter?.p.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const hk = useDetailHistory(kwSeries, period, 'electrical', () => 'avg', 3, isEn);
  const len = h.isBar ? h.labels.length : h.cats.length;
  // สถานะ 1 = standby, 2 = run → (ค่าเฉลี่ย − 1) = สัดส่วนเวลาที่ทำงาน ; รวมทุกตัว = จำนวนคอมฯ ที่ทำงานเฉลี่ย
  const running = useMemo(
    () =>
      Array.from({ length: len }, (_, i) => {
        let sum = 0;
        let any = false;
        for (const s of states) {
          const v = h.values[s]?.[i];
          if (v === null || v === undefined) continue;
          any = true;
          sum += Math.min(1, Math.max(0, v - 1));
        }
        return any ? Number(sum.toFixed(2)) : null;
      }),
    [h, states, len]
  );
  const ambient = useMemo(
    () =>
      Array.from({ length: len }, (_, i) => {
        const xs = ambients.map((a) => h.values[a]?.[i]).filter((v): v is number => v !== null && v !== undefined);
        return xs.length ? Number((xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1)) : null;
      }),
    [h, ambients, len]
  );
  const owt = h.values.total_owt_c ?? [];
  // kW ต่อคอมฯ ที่ทำงาน (เฉลี่ยถ่วงตามช่วงที่มีทั้ง 2 ค่า)
  const kwPerComp = useMemo(() => {
    const kw = hk.values.kw ?? [];
    let k = 0;
    let r = 0;
    running.forEach((rv, i) => {
      const kv = kw[i];
      if (rv === null || kv === null || kv === undefined || rv <= 0) return;
      k += kv;
      r += rv;
    });
    return r > 0 ? k / r : null;
  }, [hk, running]);
  const avgRun = useMemo(() => {
    const xs = running.filter((v): v is number => v !== null);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  }, [running]);

  const runName = t('chiller_eff.running');
  const owtName = t('chiller_eff.owt');
  const ambName = t('chiller_eff.ambient');
  const options = useOptions(
    period,
    h,
    {
      colors: ['#0ea5e9', '#06b6d4', '#f97316'],
      ...(h.isBar
        ? {
            stroke: { show: true, curve: 'smooth' as const, width: [0, 2, 2], dashArray: [0, 0, 4] },
            fill: { opacity: [0.85, 1, 1] },
            markers: { size: [0, 3, 3] },
          }
        : { stroke: { curve: 'stepline' as const, width: [2, 2, 1.8], dashArray: [0, 0, 4] }, fill: { type: 'solid', opacity: [0.15, 1, 1] } }),
      yaxis: [
        {
          seriesName: runName,
          min: 0,
          max: Math.max(2, states.length),
          tickAmount: Math.max(2, states.length),
          title: { text: t('chiller_eff.comp_unit') },
          labels: { formatter: (v: number) => fmtNum(v, 0) },
        },
        { seriesName: [owtName, ambName], opposite: true, title: { text: '°C' }, labels: { formatter: (v: number) => fmtNum(v, 0) } },
      ],
    },
    [runName, owtName, ambName, states.length]
  );
  if (!states.length) return null;
  const chartSeries = [
    { name: runName, type: h.isBar ? 'bar' : 'area', data: toData(h, running) },
    { name: owtName, type: 'line', data: toData(h, owt) },
    { name: ambName, type: 'line', data: toData(h, ambient) },
  ];
  return (
    <Panel title={t(`chiller_eff.load_${period}`)} icon={<Gauge className="h-4 w-4" />} action={picker} className="flex h-full flex-col">
      {/* กราฟอยู่บนสุด สูงเท่ากันทุกการ์ด — ตัวเลข/หมายเหตุไว้ด้านล่าง */}
      <LegendChart key={period} options={options} series={chartSeries as ApexAxisChartSeries} type="line" height={CHART_H} />
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Tile label={t('chiller_eff.avg_running')} value={fmtNum(avgRun, 1)} unit={`/ ${states.length}`} />
        <Tile label={t('chiller_eff.kw_per_comp')} value={fmtNum(kwPerComp, 1)} unit="kW" hint={t('chiller_eff.indicator')} />
        <Tile label={t('chiller_eff.avg_ambient')} value={fmtNum(avg(ambient), 1)} unit="°C" />
      </div>
      <p className="mt-2 text-[11px] text-gray-400">{t('chiller_eff.load_note')}</p>
    </Panel>
  );
}

const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

export function Tile({ label, value, unit, hint }: { label: string; value: string; unit: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-gray-50 px-3 py-2.5 dark:bg-white/[0.04]">
      <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
        {label}
        {hint && <span className="ml-1 font-normal text-gray-400">({hint})</span>}
      </div>
      <div className="mt-0.5 text-lg font-bold tabular-nums text-gray-900 dark:text-white">
        {value}
        {value !== '—' && <span className="ml-1 text-xs font-semibold text-gray-400">{unit}</span>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ 2) พลังงานไฟฟ้า (kWh) */
const ENERGY_AGG: Record<ChartPeriod, HistoryAggregate> = { day: '1h', week: '1d', month: '1d', year: '1mo' };
function energySlots(period: ChartPeriod, day: Date): { start: Date; end: Date; slots: Date[] } {
  if (period === 'year') {
    const slots = Array.from({ length: 12 }, (_, i) => new Date(day.getFullYear(), i, 1));
    return { start: slots[0], end: new Date(day.getFullYear() + 1, 0, 1), slots };
  }
  const [start, end] = trendWindow(period, day);
  const slots: Date[] = [];
  if (period === 'day') for (let hh = 0; hh < 24; hh++) slots.push(new Date(start.getFullYear(), start.getMonth(), start.getDate(), hh));
  else for (let d = new Date(start); d < end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) slots.push(d);
  return { start, end, slots };
}
function energyLabel(period: ChartPeriod, d: Date, isEn: boolean) {
  const loc = isEn ? 'en-GB' : 'th-TH';
  if (period === 'day') return `${String(d.getHours()).padStart(2, '0')}:00`;
  if (period === 'year') return d.toLocaleDateString(loc, { month: 'short' });
  if (period === 'week') return d.toLocaleDateString(loc, { weekday: 'short', day: 'numeric' });
  return String(d.getDate());
}

export function EnergyPanel({ meter }: { meter: ChillerMeter | null }) {
  const { t, i18n } = useTranslation();
  const isEn = !!i18n.language?.startsWith('en');
  const { period, picker } = useEffPeriod();
  const base = useChartBase();
  const day = useToday();
  const win = useMemo(() => energySlots(period, day), [period, day]);
  const agg = ENERGY_AGG[period];
  const has = !!meter && isOn(meter.p, 'kwh');
  const series = useMemo(() => (has && meter ? [{ id: meter.p.id, metric: 'kwh' }] : []), [has, meter?.p.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: raw } = useRangeHistory(series, agg, win.start, win.end, 'electrical');
  const data = raw?.aggregate === agg ? raw : null;
  // มิเตอร์สะสม: พลังงานของช่อง = ค่าสูงสุด − ค่าต่ำสุดในช่อง (ตัดค่าติดลบ/รีเซ็ตทิ้ง)
  const kwh = useMemo(() => {
    const pos = new Map(win.slots.map((d, i) => [d.getTime(), i]));
    const out: (number | null)[] = win.slots.map(() => null);
    const s = data?.series[0];
    (data?.buckets ?? []).forEach((b, i) => {
      const k = pos.get(Date.parse(b));
      const mx = s?.max[i];
      const mn = s?.min[i];
      if (k === undefined || mx === null || mx === undefined || mn === null || mn === undefined || mx < mn) return;
      out[k] = Number((mx - mn).toFixed(1));
    });
    return out;
  }, [data, win]);
  const total = kwh.reduce<number>((a, b) => a + (b ?? 0), 0);
  const labels = useMemo(() => win.slots.map((d) => energyLabel(period, d, isEn)), [win, period, isEn]);
  const peak = kwh.reduce<{ v: number | null; at: string }>((p, v, i) => (v !== null && (p.v === null || v > p.v) ? { v, at: labels[i] } : p), {
    v: null,
    at: '',
  });
  const options = useMemo<ApexOptions>(
    () =>
      base({
        chart: { type: 'bar' },
        colors: ['#f59e0b'],
        fill: { opacity: 1 },
        stroke: { show: false },
        plotOptions: { bar: { columnWidth: '70%', borderRadius: 2 } },
        // เวลา/วันที่เอียง 45° เสมอ (ไม่รอให้ป้ายชนกันก่อน)
        xaxis: { categories: labels, labels: { rotate: -45, rotateAlways: true, hideOverlappingLabels: true }, tooltip: { enabled: false } },
        yaxis: { min: 0, title: { text: 'kWh' }, labels: { formatter: (v: number) => fmtNum(v, 0) } },
        tooltip: { followCursor: true, y: { formatter: (v: number) => `${fmtNum(v, 1)} kWh` } },
        legend: { show: false },
        noData: { text: t('points.no_history') },
      }),
    [base, labels, t]
  );
  if (!has) return null;
  return (
    <Panel title={t(`chiller_eff.energy_${period}`)} icon={<BatteryCharging className="h-4 w-4" />} action={picker} className="flex h-full flex-col">
      <LegendChart key={period} options={options} series={[{ name: 'kWh', data: kwh }]} type="bar" height={CHART_H} />
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Tile label={t('chiller_eff.energy_total')} value={fmtNum(total, 1)} unit="kWh" />
        <Tile
          label={t('chiller_eff.energy_peak')}
          value={peak.v === null ? '—' : fmtNum(peak.v, 1)}
          unit="kWh"
          hint={peak.v === null ? undefined : peak.at}
        />
        <Tile label={t(`chiller_eff.energy_avg_${agg === '1h' ? 'h' : agg === '1mo' ? 'mo' : 'd'}`)} value={fmtNum(avg(kwh), 1)} unit="kWh" />
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ 3) Discharge */
export function DischargePanel({ unit }: { unit: PointConfig }) {
  const { t, i18n } = useTranslation();
  const isEn = !!i18n.language?.startsWith('en');
  const { period, picker } = useEffPeriod();
  const n = moduleCount(unit.fields);
  const fieldKey = unit.fields
    .filter((f) => f.enabled)
    .map((f) => f.key)
    .join(',');
  const keys = useMemo(() => {
    const on = new Set(fieldKey.split(','));
    const out: { key: string; label: string }[] = [];
    for (let m = 1; m <= n; m++) for (const s of [1, 2]) if (on.has(`m${m}_dis${s}_c`)) out.push({ key: `m${m}_dis${s}_c`, label: `M${m}-${s}` });
    return out;
  }, [fieldKey, n]);
  const series = useMemo(() => keys.map((k) => ({ id: unit.id, metric: k.key })), [unit.id, keys]);
  // สูงสุดของช่วง: ตัวที่ไม่ทำงานจะอยู่ราวอุณหภูมิอากาศ → ดูเฉพาะตัวที่สูง
  const h = useDetailHistory(series, period, 'chiller', () => (isBarPeriod(period) ? 'max' : 'avg'), 1, isEn);
  const options = useOptions(
    period,
    h,
    {
      colors: COMP_COLORS,
      yaxis: { title: { text: '°C' }, labels: { formatter: (v: number) => fmtNum(v, 0) } },
      tooltip: h.isBar
        ? { shared: true, intersect: false, y: { formatter: (v: number) => `${fmtNum(v, 1)} °C` } }
        : { shared: true, x: { format: TREND[period].tip }, y: { formatter: (v: number) => `${fmtNum(v, 1)} °C` } },
    },
    []
  );
  if (!keys.length) return null;
  const chartSeries = keys.map((k) => ({ name: k.label, data: toData(h, h.values[k.key] ?? []) }));
  const top = keys.reduce<{ v: number | null; label: string }>(
    (p, k) => {
      const m = (h.values[k.key] ?? []).reduce<number | null>((a, b) => (b !== null && (a === null || b > a) ? b : a), null);
      return m !== null && (p.v === null || m > p.v) ? { v: m, label: k.label } : p;
    },
    { v: null, label: '' }
  );
  return (
    <Panel title={t(`chiller_eff.discharge_${period}`)} icon={<Flame className="h-4 w-4" />} action={picker} className="flex h-full flex-col">
      <LegendChart key={period} options={options} series={chartSeries} type={h.isBar ? 'bar' : 'line'} height={CHART_H} />
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Tile label={t('chiller_eff.dis_max')} value={fmtNum(top.v, 1)} unit="°C" />
        <Tile label={t('chiller_eff.dis_which')} value={top.v === null ? '—' : top.label} unit="" />
        <Tile label={t('chiller_eff.dis_avg')} value={fmtNum(avg(keys.flatMap((k) => h.values[k.key] ?? [])), 1)} unit="°C" />
      </div>
      <p className="mt-2 text-[11px] text-gray-400">{t('chiller_eff.discharge_note')}</p>
    </Panel>
  );
}
