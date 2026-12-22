import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, BatteryCharging, Droplets, Fan, Gauge, Power, ShieldCheck, Snowflake, Thermometer, ThermometerSun, Wifi, Zap } from 'lucide-react';
import Chart from '@/components/common/charts/ApexChart';
import { Card, MiniStat, PeriodPicker, Stat } from '@/components/solar/SolarDashboardView';
import { AlarmTiles, useChartBase } from '@/components/solar/SolarPlantView';
import { FREE_SYSTEMS } from '@/lib/points/freeSystems';
import { SYSTEM_ACCENT } from '@/lib/systemAccent';
import { isConnected, pointName } from '@/lib/points/model';
import type { ChillerMeter, ChillerReading } from '@/lib/chiller';
import { useChillerChartPrefs } from '@/store/chillerChartPrefs';
import { TREND, useDetailHistory } from '@/lib/chillerTrend';
import type { ChartPeriod } from '@/store/solarChartPrefs';
import { fmtNum } from '@/utils/format';
import type { PointConfig } from '@/types/point.types';

/**
 * สรุปรวมทุกชิลเลอร์บนหน้า /chiller — รูปแบบเดียวกับ /solar/dashboard
 *  (แถบ KPI · สถานะเครื่อง + การแจ้งเตือน · กราฟอุณหภูมิน้ำ · กราฟ ΔT พร้อมปุ่มเลือก วัน/สัปดาห์/เดือน/ปี)
 *  ข้อมูลย้อนหลังจาก /history/aggregate (domain chiller → ch_readings / ch_readings_1m / ch_readings_1h)
 */
const ACCENT = SYSTEM_ACCENT.chiller;
const COLORS = FREE_SYSTEMS.chiller.chart;

export interface ChillerRow {
  u: PointConfig;
  r: ChillerReading;
  alarms: number;
  /** มิเตอร์ไฟฟ้าที่ผูกไว้ (null = ไม่ได้ผูก) */
  meter: ChillerMeter | null;
}
type Health = 'normal' | 'faulty' | 'offline';
const HEALTH_DOT: Record<Health, string> = { normal: 'bg-emerald-500', faulty: 'bg-red-500', offline: 'bg-gray-400' };

const avgOf = (xs: (number | null)[]): number | null => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};
const isLiveRow = ({ u, r }: ChillerRow) => isConnected(u) && r.at !== null && !r.stale;

export default function ChillerDashboardSummary({ rows, loaded }: { rows: ChillerRow[]; loaded: boolean }) {
  const { t } = useTranslation();
  const live = rows.filter(isLiveRow);
  const n = rows.length;
  const on = live.filter((x) => x.r.on === true).length;
  const owt = avgOf(live.map((x) => x.r.totalOwt));
  const iwt = avgOf(live.map((x) => x.r.totalIwt));
  const dt = avgOf(live.map((x) => (x.r.totalIwt !== null && x.r.totalOwt !== null ? x.r.totalIwt - x.r.totalOwt : null)));
  const sp = avgOf(live.map((x) => x.r.sp.sp_cool_owt));
  const ambient = avgOf(live.flatMap((x) => x.r.modules.map((m) => m.ambient)));
  const compRun = live.reduce((s, x) => s + x.r.running, 0);
  const compAll = live.reduce((s, x) => s + x.r.modules.length * 2, 0);
  const counts: Record<Health, number> = { normal: 0, faulty: 0, offline: 0 };
  rows.forEach((x) => counts[!isLiveRow(x) ? 'offline' : x.alarms > 0 ? 'faulty' : 'normal']++);
  // ไฟฟ้า: รวมเฉพาะมิเตอร์ที่มีข้อมูล
  const meters = rows.map((x) => x.meter).filter((m): m is ChillerMeter => m !== null);
  const liveMeters = meters.filter((m) => m.m.live);
  const sumOf = (xs: (number | null)[]) => (xs.some((x) => x !== null) ? xs.reduce<number>((s, x) => s + (x ?? 0), 0) : null);
  const kwAll = sumOf(liveMeters.map((m) => m.m.kw));
  const kwhToday = sumOf(meters.map((m) => m.kwhToday));
  const meterHint = liveMeters.length ? t('chiller_meter.of_meters', { n: liveMeters.length, total: meters.length }) : t('chiller_meter.no_data');
  const liveHint = live.length ? t('chiller_dash.live_avg', { n: live.length }) : t('chiller_dash.no_live');
  const ic = `h-4 w-4 ${ACCENT.text}`;

  return (
    <>
      {/* KPI รวมทุกเครื่อง */}
      <section
        className={`grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-gray-200 bg-gray-200 shadow-sm ${meters.length ? 'sm:grid-cols-4 2xl:grid-cols-8' : 'sm:grid-cols-3 2xl:grid-cols-6'} dark:border-gray-800 dark:bg-gray-800`}
      >
        <Stat
          icon={<Wifi className={ic} />}
          label={t('chiller_dash.kpi_online')}
          value={loaded ? String(live.length) : '—'}
          unit={`/ ${n}`}
          hint={t('chiller_dash.of_units', { n })}
          progress={n ? (live.length / n) * 100 : null}
        />
        <Stat
          icon={<Power className={ic} />}
          label={t('chiller_dash.kpi_running')}
          value={loaded ? String(on) : '—'}
          unit={`/ ${n}`}
          hint={t('chiller_dash.of_units', { n })}
        />
        <Stat
          icon={<Snowflake className={ic} />}
          label={t('chiller_dash.kpi_owt')}
          value={fmtNum(owt, 1)}
          unit="°C"
          hint={sp !== null ? t('chiller_dash.sp_avg', { v: fmtNum(sp, 1) }) : liveHint}
        />
        <Stat icon={<Droplets className={ic} />} label={t('chiller_dash.kpi_iwt')} value={fmtNum(iwt, 1)} unit="°C" hint={liveHint} />
        <Stat
          icon={<Thermometer className={ic} />}
          label={t('chiller_dash.kpi_dt')}
          value={fmtNum(dt, 1)}
          unit="°C"
          hint={t('chiller_dash.dt_hint')}
        />
        <Stat
          icon={<Fan className={ic} />}
          label={t('chiller_dash.kpi_comp')}
          value={loaded ? String(compRun) : '—'}
          unit={`/ ${compAll}`}
          hint={t('chiller_dash.comp_hint')}
          progress={compAll ? (compRun / compAll) * 100 : null}
        />
        {/* ค่าไฟฟ้า: แสดงเมื่อมีชิลเลอร์ที่ผูกมิเตอร์ไว้ */}
        {meters.length > 0 && (
          <>
            <Stat icon={<Zap className={ic} />} label={t('chiller_meter.kpi_kw')} value={fmtNum(kwAll, 1)} unit="kW" hint={meterHint} />
            <Stat
              icon={<BatteryCharging className={ic} />}
              label={t('chiller_meter.kpi_kwh_today')}
              value={fmtNum(kwhToday, 1)}
              unit="kWh"
              hint={meterHint}
            />
          </>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* สถานะเครื่อง + การแจ้งเตือน */}
        <section className="flex flex-col gap-5 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03]">
          <div>
            <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-gray-900 dark:text-white">
              <ShieldCheck className={ic} />
              {t('chiller_dash.status')}
            </h2>
            <div className="grid grid-cols-3 gap-3">
              {(['normal', 'faulty', 'offline'] as Health[]).map((h) => (
                <div key={h} className="rounded-xl bg-gray-50 px-3 py-3 dark:bg-white/[0.04]">
                  <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                    <span className={`h-2 w-2 rounded-full ${HEALTH_DOT[h]}`} />
                    {t(`chiller_dash.health.${h}`)}
                  </div>
                  <div
                    className={`mt-1 text-2xl font-black tabular-nums ${h === 'faulty' && counts[h] ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-white'}`}
                  >
                    {loaded ? counts[h] : '—'}
                  </div>
                </div>
              ))}
            </div>
            {n > 0 && (
              <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800" aria-hidden>
                {(['normal', 'faulty', 'offline'] as Health[]).map((h) =>
                  counts[h] ? <span key={h} className={HEALTH_DOT[h]} style={{ width: `${(counts[h] / n) * 100}%` }} /> : null
                )}
              </div>
            )}
          </div>

          <div>
            <h3 className="mb-3 text-sm font-semibold text-gray-700 dark:text-gray-300">{t('chiller_dash.active_alarms')}</h3>
            <AlarmTiles system="chiller" gridCls="grid-cols-2" />
          </div>

          <div className="mt-auto grid grid-cols-2 gap-3 border-t border-gray-100 pt-4 dark:border-gray-700">
            <MiniStat icon={<ThermometerSun className={ic} />} label={t('chiller_dash.ambient')} value={fmtNum(ambient, 1)} unit="°C" />
            <MiniStat icon={<Gauge className={ic} />} label={t('chiller_dash.sp_cool')} value={fmtNum(sp, 1)} unit="°C" />
          </div>
        </section>

        <TempChart units={rows.map((x) => x.u)} className="xl:col-span-2" />
      </div>
    </>
  );
}

/** กราฟแถวล่าง (ใต้การ์ดรายเครื่อง): ΔT เต็มแถว */
export function ChillerDashboardCharts({ units }: { units: PointConfig[] }) {
  return <DeltaTChart units={units} />;
}

// ---------------------------------------------------------------- ช่วงเวลา (lib/chillerTrend)

const hasField = (u: PointConfig, k: string) => u.fields.some((f) => f.key === k && f.enabled);
type Vals = (number | null)[];

/** แบบกราฟกำลังผลิตของโซล่า: วัน/สัปดาห์ = เส้น (area) · เดือน = แท่งเฉลี่ยรายวัน · ปี = แท่งเฉลี่ยรายปี 5 ปี */
function useTrend(units: PointConfig[], metrics: string[], period: ChartPeriod, isEn: boolean) {
  const ids = units.filter((u) => metrics.every((m) => hasField(u, m))).map((u) => u.id);
  const series = useMemo(() => ids.flatMap((id) => metrics.map((metric) => ({ id, metric }))), [ids.join(','), metrics.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const h = useDetailHistory(series, period, 'chiller', () => 'avg', 2, isEn);
  const get = (id: string, metric: string): Vals => h.values[`${id}|${metric}`] ?? [];
  return { h, ids, get };
}

/** แปลงค่าเป็นข้อมูล series: เส้น = {x: เวลา, y} ; แท่ง = ตามช่อง */
const toData = (h: { isBar: boolean; cats: number[] }, v: Vals) => (h.isBar ? v : h.cats.map((x, i) => ({ x, y: v[i] ?? null })));

function useTrendOptions(
  period: ChartPeriod,
  h: { isBar: boolean; start: Date; end: Date; labels: string[] },
  unit: string,
  id: string,
  dash: number | number[]
) {
  const { t } = useTranslation();
  const base = useChartBase();
  const fmt = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${fmtNum(v, 1)} ${unit}`);
  const common = {
    colors: COLORS,
    yaxis: { labels: { formatter: (v: number) => fmtNum(v, 1) }, title: { text: unit } },
    legend: { position: 'top' as const, horizontalAlign: 'left' as const },
    noData: { text: t('points.no_history') },
  };
  return h.isBar
    ? base({
        ...common,
        chart: { type: 'bar', id },
        fill: { opacity: 1 },
        stroke: { show: false },
        plotOptions: { bar: { columnWidth: period === 'month' ? '75%' : '55%', borderRadius: 2 } },
        xaxis: { categories: h.labels, labels: { rotate: -45, hideOverlappingLabels: true }, tooltip: { enabled: false } },
        tooltip: { shared: true, followCursor: true, intersect: false, y: { formatter: fmt } },
      })
    : base({
        ...common,
        chart: { type: 'area', id },
        stroke: { curve: 'smooth', width: 1.8, dashArray: dash },
        fill: { type: 'solid', opacity: 0.15 },
        xaxis: {
          type: 'datetime',
          min: h.start.getTime(),
          max: h.end.getTime(),
          labels: { datetimeUTC: false, format: TREND[period].fmt },
          tooltip: { enabled: false },
        },
        tooltip: { shared: true, followCursor: true, x: { format: TREND[period].tip }, y: { formatter: fmt } },
      });
}

/** อุณหภูมิน้ำเย็นออก / น้ำกลับรวม ของทุกเครื่อง */
function TempChart({ units, className = '' }: { units: PointConfig[]; className?: string }) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  // ทุกการ์ดมีปุ่มเลือกของตัวเอง ใช้ค่าเดียวกัน (tempPeriod) ทั้งกราฟอุณหภูมิน้ำและ ΔT
  const { tempPeriod: period, setTempPeriod } = useChillerChartPrefs();
  const metrics = useMemo(() => ['total_owt_c', 'total_iwt_c'], []);
  const { h, ids, get } = useTrend(units, metrics, period, isEn);
  // น้ำออก = เส้นทึบ · น้ำกลับ = เส้นประ
  const options = useTrendOptions(
    period,
    h,
    '°C',
    'chiller-dash-temp',
    ids.flatMap(() => [0, 5])
  );
  const chartSeries = useMemo(
    () =>
      ids.flatMap((id) => {
        const u = units.find((x) => x.id === id);
        const name = u ? pointName(u, isEn) : id;
        return [
          { name: `${name} · ${t('chiller_dash.supply')}`, data: toData(h, get(id, 'total_owt_c')) },
          { name: `${name} · ${t('chiller_dash.return')}`, data: toData(h, get(id, 'total_iwt_c')) },
        ];
      }),
    [h, units, isEn, t, ids.join(',')] // eslint-disable-line react-hooks/exhaustive-deps
  );
  return (
    <Card
      title={t(`chiller_dash.temp_${period}`)}
      icon={<Activity className="h-4 w-4" />}
      accentText={ACCENT.text}
      action={<PeriodPicker value={period} onChange={setTempPeriod} />}
      className={className}
    >
      <div className="min-h-[300px] flex-1">
        <Chart key={period} options={options} series={chartSeries} type={h.isBar ? 'bar' : 'area'} height="100%" />
      </div>
    </Card>
  );
}

/** ΔT (น้ำกลับ − น้ำออก) ของแต่ละเครื่อง — คำนวณจากค่าเฉลี่ยของช่วง */
function DeltaTChart({ units }: { units: PointConfig[] }) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const { tempPeriod: period, setTempPeriod } = useChillerChartPrefs();
  const metrics = useMemo(() => ['total_owt_c', 'total_iwt_c'], []);
  const { h, ids, get } = useTrend(units, metrics, period, isEn);
  const options = useTrendOptions(period, h, '°C', 'chiller-dash-dt', 0);
  const chartSeries = useMemo(
    () =>
      ids.map((id) => {
        const u = units.find((x) => x.id === id);
        const o = get(id, 'total_owt_c');
        const r = get(id, 'total_iwt_c');
        const dt = r.map((rv, i) => (rv !== null && o[i] !== null && o[i] !== undefined ? Number((rv - o[i]!).toFixed(2)) : null));
        return { name: u ? pointName(u, isEn) : id, data: toData(h, dt) };
      }),
    [h, units, isEn, ids.join(',')] // eslint-disable-line react-hooks/exhaustive-deps
  );
  return (
    <Card
      title={t(`chiller_dash.dt_${period}`)}
      icon={<Thermometer className="h-4 w-4" />}
      accentText={ACCENT.text}
      action={<PeriodPicker value={period} onChange={setTempPeriod} />}
    >
      <div className="min-h-[280px] flex-1">
        <Chart key={period} options={options} series={chartSeries} type={h.isBar ? 'bar' : 'area'} height="100%" />
      </div>
    </Card>
  );
}
