import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type ApexCharts from 'apexcharts';
import type { ApexOptions } from 'apexcharts';
import { ExternalLink, Zap } from 'lucide-react';
import Chart from '@/components/common/charts/ApexChart';
import { Panel } from '@/components/common/widgets/StatusWidgets';
import { usePoints, usePointsLatest, usePointsSummary } from '@/hooks/usePoints';
import { useChartBase } from '@/components/solar/SolarPlantView';
import { TREND, isBarPeriod, useDetailHistory } from '@/lib/chillerTrend';
import { useChillerChartPrefs } from '@/store/chillerChartPrefs';
import { electricalDetailPath, energyOf } from '@/lib/points/electrical';
import { isOn, pointName } from '@/lib/points/model';
import { PeriodPicker } from '@/components/solar/SolarDashboardView';
import { chillerMeterOf, meterReadingOf, type ChillerMeter } from '@/lib/chiller';
import { fmtNum } from '@/utils/format';
import type { PointConfig } from '@/types/point.types';

/**
 * มิเตอร์ไฟฟ้าของชิลเลอร์ (จุดในระบบไฟฟ้า) — ตัวควบคุมชิลเลอร์ไม่มีค่ากระแส/กำลังไฟ จึงอ่านจากมิเตอร์ที่ตู้ไฟของเครื่อง
 * การผูก: meterId ของจุดชิลเลอร์ (เลือกในหน้าตั้งค่าการเชื่อมต่อ) ; ไม่ได้เลือก = ไม่ผูก → ไม่แสดงค่าไฟฟ้า
 */
export function useChillerMeters(units: PointConfig[]): { meters: PointConfig[]; byUnit: Record<string, ChillerMeter | null> } {
  const { points: meters } = usePoints('electrical');
  const latest = usePointsLatest('electrical');
  const summary = usePointsSummary('electrical');
  const byUnit = useMemo(() => {
    const out: Record<string, ChillerMeter | null> = {};
    for (const u of units) {
      const p = chillerMeterOf(u, meters);
      out[u.id] = p ? { p, m: meterReadingOf(latest[p.id]), kwhToday: energyOf(p, summary, 'today') } : null;
    }
    return out;
  }, [units, meters, latest, summary]);
  return { meters, byUnit };
}

/** แถบค่าไฟฟ้าบนการ์ดรายเครื่อง (หน้าภาพรวม) */
export function MeterStrip({ meter }: { meter: ChillerMeter | null }) {
  const { t } = useTranslation();
  if (!meter) return null;
  const { m } = meter;
  if (!m.live)
    return (
      <div className="mt-3 flex items-center gap-1.5 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-400 dark:bg-white/[0.04]">
        <Zap className="h-3.5 w-3.5" />
        {t('chiller_meter.no_data')}
      </div>
    );
  const cell = (label: string, v: string, u: string) => (
    <div>
      <div className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">{label}</div>
      <div className="text-sm font-bold text-gray-900 dark:text-white">
        {v}
        {v !== '—' && <span className="ml-0.5 text-[11px] font-semibold text-gray-400">{u}</span>}
      </div>
    </div>
  );
  return (
    <div className="mt-3 grid grid-cols-3 gap-3 rounded-lg bg-amber-50/60 px-3 py-2 dark:bg-amber-500/[0.06]">
      {cell(t('chiller_meter.a_avg'), fmtNum(m.aAvg, 1), 'A')}
      {cell(t('chiller_meter.kw'), fmtNum(m.kw, 1), 'kW')}
      {cell(t('chiller_meter.kwh_today'), fmtNum(meter.kwhToday, 1), 'kWh')}
    </div>
  );
}

const METRIC_COLOR: Record<string, string> = { kw: '#f59e0b', a_l1: '#ef4444', a_l2: '#3b82f6', a_l3: '#22c55e' };

/** แผงไฟฟ้าในหน้ารายละเอียด: กระแส 3 เฟส / kW / PF / kWh + กราฟ วัน / สัปดาห์ / เดือน / ปี */
export function MeterPanel({ meter }: { meter: ChillerMeter | null }) {
  const { t, i18n } = useTranslation();
  const isEn = !!i18n.language?.startsWith('en');
  const p = meter?.p;
  const metricKey = p ? ['kw', 'a_l1', 'a_l2', 'a_l3'].filter((k) => isOn(p, k)).join(',') : '';
  const series = useMemo(() => (p && metricKey ? metricKey.split(',').map((metric) => ({ id: p.id, metric })) : []), [p?.id, metricKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // ใช้ช่วงเวลาเดียวกับกราฟทุกใบในหน้ารายละเอียด (effPeriod)
  // ใช้ช่วงเวลาเดียวกับกราฟทุกใบในหน้ารายละเอียด (effPeriod)
  const { effPeriod: period, setEffPeriod: setPeriod } = useChillerChartPrefs();
  // แบบกราฟกำลังผลิตของโซล่า: วัน/สัปดาห์ = เส้นเฉลี่ย · เดือน/ปี = แท่งค่าสูงสุดรายวัน/รายปี
  const h = useDetailHistory(series, period, 'electrical', () => (isBarPeriod(period) ? 'max' : 'avg'), 2, isEn);
  const src = h;
  const { isBar, start, end } = h;
  const base = useChartBase();
  const chart = useMemo(() => {
    const s = series.map(({ metric }) => ({ name: metric === 'kw' ? 'kW' : t(`chiller_meter.${metric}`), data: src.values[metric] ?? [] }));
    return { cats: src.cats, s };
  }, [src, series, t]);
  const hasKw = series.some((s) => s.metric === 'kw');
  const aNames = useMemo(() => chart.s.filter((_, i) => series[i]?.metric !== 'kw').map((s) => s.name), [chart, series]);
  const colors = useMemo(() => series.map((s) => METRIC_COLOR[s.metric] ?? '#6b7280'), [series]);
  const chartRef = useRef<ApexCharts | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const toggle = (name: string) => {
    chartRef.current?.toggleSeries(name);
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(name)) n.delete(name);
      else n.add(name);
      return n;
    });
  };
  const options = useMemo<ApexOptions>(
    () => ({
      ...base({}),
      chart: { ...base({}).chart, type: isBar ? 'bar' : 'area' },
      colors,
      ...(isBar
        ? {
            fill: { opacity: 1 },
            stroke: { show: false },
            plotOptions: { bar: { columnWidth: period === 'month' ? '75%' : '55%', borderRadius: 2 } },
            xaxis: { categories: h.labels, labels: { rotate: -45, hideOverlappingLabels: true }, tooltip: { enabled: false } },
          }
        : {
            stroke: { width: 1.8, curve: 'smooth' as const },
            fill: { type: 'solid', opacity: 0.15 },
            xaxis: {
              type: 'datetime' as const,
              categories: chart.cats,
              min: start.getTime(),
              max: end.getTime(),
              labels: { datetimeUTC: false, format: TREND[period].fmt },
              tooltip: { enabled: false, followCursor: true },
            },
          }),
      // ApexCharts 4: 1 แกนต่อกลุ่ม series (seriesName = ชื่อ series ของแกนนั้น) — kW ซ้าย, กระแสทุกเฟสแกนขวาร่วมกัน
      yaxis: hasKw
        ? [
            { seriesName: 'kW', title: { text: 'kW' }, min: 0, forceNiceScale: true, decimalsInFloat: 1 },
            ...(aNames.length
              ? [{ seriesName: aNames, opposite: true, min: 0, forceNiceScale: true, title: { text: 'A' }, decimalsInFloat: 0 }]
              : []),
          ]
        : { title: { text: 'A' }, min: 0, forceNiceScale: true, decimalsInFloat: 0 },
      tooltip: isBar ? { shared: true, intersect: false } : { shared: true, x: { format: TREND[period].tip } },
      legend: { show: false }, // ใช้ legend ของเราเอง (แถวเดียว) ด้านบนกราฟ
      dataLabels: { enabled: false },
      noData: { text: t('chiller_meter.no_data') },
    }),
    [chart, hasKw, aNames, colors, t, period, start, end, isBar, h.labels, base]
  );

  const action = p ? (
    <Link
      to={electricalDetailPath(p.id)}
      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400"
    >
      {pointName(p, isEn)}
      <ExternalLink className="h-3.5 w-3.5" />
    </Link>
  ) : undefined;

  if (!meter) return null;
  const { m } = meter;
  const tile = (label: string, v: string, u: string) => (
    <div className="rounded-xl bg-gray-50 px-3 py-3 dark:bg-white/[0.04]">
      <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">{label}</div>
      <div className="mt-1 text-xl font-bold tabular-nums text-gray-900 dark:text-white">
        {v}
        {v !== '—' && <span className="ml-1 text-xs font-semibold text-gray-400">{u}</span>}
      </div>
    </div>
  );
  return (
    <Panel title={t('chiller_meter.title')} icon={<Zap className="h-4 w-4" />} action={action}>
      {!m.live && (
        <div className="mb-4 rounded-xl border border-dashed border-gray-300 p-3 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
          {m.at ? t('chiller_meter.stale', { time: new Date(m.at).toLocaleString() }) : t('chiller_meter.no_data_desc')}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
        {tile(t('chiller_meter.a_l1'), fmtNum(m.a1, 1), 'A')}
        {tile(t('chiller_meter.a_l2'), fmtNum(m.a2, 1), 'A')}
        {tile(t('chiller_meter.a_l3'), fmtNum(m.a3, 1), 'A')}
        {tile(t('chiller_meter.kw'), fmtNum(m.kw, 1), 'kW')}
        {tile('PF', fmtNum(m.pf, 2), '')}
        {tile(t('chiller_meter.kwh_today'), fmtNum(meter.kwhToday, 1), 'kWh')}
        {tile(t('chiller_meter.kwh'), fmtNum(m.kwh, 0), 'kWh')}
      </div>
      {series.length > 0 && (
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">{t(`chiller_meter.history_${period}`)}</div>
            <PeriodPicker value={period} onChange={setPeriod} />
          </div>
          {/* กึ่งกลาง ; ล้นจอ → เลื่อนซ้าย-ขวา (w-max + mx-auto ไม่ตัดฝั่งซ้ายเหมือน justify-center) */}
          <div className="overflow-x-auto pb-1">
            <div className="mx-auto flex w-max flex-nowrap items-center gap-4 whitespace-nowrap">
              {chart.s.map((s, i) => (
                <button
                  key={s.name}
                  type="button"
                  onClick={() => toggle(s.name)}
                  className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300 ${hidden.has(s.name) ? 'opacity-40' : ''}`}
                >
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colors[i] }} />
                  {s.name}
                </button>
              ))}
            </div>
          </div>
          <Chart key={period} options={options} series={chart.s} type={isBar ? 'bar' : 'area'} height={260} chartRef={chartRef} />
        </div>
      )}
    </Panel>
  );
}
