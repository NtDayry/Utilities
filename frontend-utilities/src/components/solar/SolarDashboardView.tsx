import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import Chart from '../common/charts/ApexChart';
import {
  Activity,
  BarChart3,
  Banknote,
  CalendarDays,
  ChevronRight,
  Factory,
  Gauge,
  LayoutDashboard,
  ListChecks,
  Plus,
  RadioTower,
  BatteryCharging,
  ShieldCheck,
  Sun,
  SunMedium,
  UtilityPole,
  Zap,
} from 'lucide-react';
import { SYSTEM_ACCENT } from '@/lib/systemAccent';

const ACCENT = SYSTEM_ACCENT.solar;
import PageMeta from '@/components/common/page/PageMeta';
import PageHero, { HeroButton, HeroLink } from '@/components/common/page/PageHero';
import PointEditorModal from '@/components/points/PointEditorModal';
import { toneBadgeCls, type Tone } from '@/components/common/widgets/StatusWidgets';
import { AlarmTiles, EnvBenefits, useChartBase, useRangeHistory } from '@/components/solar/SolarPlantView';
import { usePoints, usePointsLatest } from '@/hooks/usePoints';
import { getUtilityAlarmEvents } from '@/api/utilities/utilitiesApi';
import { FREE_SYSTEMS, solarUnitPath } from '@/lib/points/freeSystems';
import { isConnected, pointLocation, pointName, solarCapacityKwp } from '@/lib/points/model';
import { valueOf } from '@/lib/points/wastewater';
import { fmtNum } from '@/utils/format';
import type { AggregateResponse, HistoryAggregate, PointConfig, PointLatest } from '@/types/point.types';
import type { UtilityAlarmEvent } from '@/lib/utilityAlarms/types';
import { useHasPermission } from '@/hooks/usePermission';
import { useSolarChartPrefs, type ChartPeriod } from '@/store/solarChartPrefs';

/**
 * ภาพรวมระบบโซลาร์เซลล์ (/solar/dashboard) — ข้อมูลชุดเดียวกับหน้า List View ของ Huawei FusionSolar (รูปแบบเป็นของระบบนี้เอง)
 *   KPI รวมทุกโรง: กำลังผลิตขณะนี้ · ผลิตวันนี้ · รายได้วันนี้ · กำลังติดตั้งอินเวอร์เตอร์ · ขนาดแผง · ผลิตสะสม
 *   สถานะโรงไฟฟ้า (ปกติ / ขัดข้อง / ขาดการเชื่อมต่อ) · การแจ้งเตือนที่ยังไม่จบ · กำลังผลิตวันนี้ (ทุกโรง)
 *   ตารางโรงไฟฟ้า: วันที่เชื่อมต่อกริด · kWp · กำลังผลิต · kWh/kWp · ผลิตวันนี้ · รายได้ · ผลิตสะสม
 *   ผลิตรายวัน 30 วัน · ประโยชน์ต่อสิ่งแวดล้อม (รวม)
 * ค่าทั้งหมดจาก backend (ค่าล่าสุด + ข้อมูลย้อนหลังในฐานข้อมูล) — ไม่มีข้อมูลจำลอง
 * String Capacity ต่ออินเวอร์เตอร์ (stringKwp) / ขนาดแผง (capacityKwp) / วันที่เชื่อมต่อกริด (gridDate) / ค่าไฟ (tariff) ตั้งในหน้าแก้ไขจุด
 */

type Health = 'normal' | 'faulty' | 'offline';

interface Row {
  u: PointConfig;
  l: PointLatest | undefined;
  health: Health;
  kw: number | null;
  rated: number | null;
  kwp: number | null;
  today: number | null;
  total: number | null;
  revenue: number | null;
  specific: number | null;
  load: number | null;
  grid: number | null;
  alarms: number;
}

const HEALTH_TONE: Record<Health, Tone> = { normal: 'ok', faulty: 'error', offline: 'idle' };
const HEALTH_DOT: Record<Health, string> = { normal: 'bg-emerald-500', faulty: 'bg-red-500', offline: 'bg-gray-400' };

const sumOrNull = (xs: (number | null)[]) => (xs.some((x) => x !== null) ? xs.reduce<number>((s, x) => s + (x ?? 0), 0) : null);

/** kWh → kWh / MWh / GWh ตามขนาด */
function energyText(kwh: number | null): { value: string; unit: string } {
  if (kwh === null) return { value: '—', unit: 'kWh' };
  const a = Math.abs(kwh);
  if (a >= 1e6) return { value: fmtNum(kwh / 1e6, 2), unit: 'GWh' };
  if (a >= 1e3) return { value: fmtNum(kwh / 1e3, 2), unit: 'MWh' };
  return { value: fmtNum(kwh, 2), unit: 'kWh' };
}

/** การแจ้งเตือนที่ยังไม่จบของทุกจุดโซลาร์ (รีเฟรชทุก 30 วินาที) */
function useActiveAlarms() {
  const [events, setEvents] = useState<UtilityAlarmEvent[]>([]);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const run = () =>
      getUtilityAlarmEvents({ system: 'solar', active: true, limit: 500 })
        .then((r) => alive && setEvents(r.items))
        .catch((e) => console.warn('[solar] alarms failed:', e))
        .finally(() => {
          if (alive) timer = setTimeout(run, 30_000);
        });
    run();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);
  return events;
}

/** วันนี้ 00:00 — เปลี่ยนค่าเมื่อข้ามวัน (เช็กทุกนาที) */
function useToday() {
  const key = () => new Date().toDateString();
  const [day, setDay] = useState(key);
  useEffect(() => {
    const id = setInterval(() => setDay(key()), 60_000);
    return () => clearInterval(id);
  }, []);
  return useMemo(() => new Date(day), [day]);
}

export default function SolarDashboardView() {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const def = FREE_SYSTEMS.solar;
  const canEdit = useHasPermission('solar:settings');
  const [adding, setAdding] = useState(false);
  const { points: units, loaded } = usePoints('solar');
  const latest = usePointsLatest('solar');
  const events = useActiveAlarms();
  const lastAt = Math.max(0, ...Object.values(latest).map((l) => (l.at ? Date.parse(l.at) : 0)));

  const rows: Row[] = units.map((u) => {
    const l = latest[u.id];
    const v = (k: string) => valueOf(l, k);
    const offline = !isConnected(u) || !l?.at || !!l.stale;
    const alarms = events.filter((e) => e.groupId === `so_${u.id}` && e.level !== 'COMM').length;
    const invFault = Object.entries(l?.metrics ?? {}).some(([k, x]) => /^inv\d+_fault$/.test(k) && !!x);
    const health: Health = offline ? 'offline' : alarms > 0 || invFault ? 'faulty' : 'normal';
    const today = v('kwh_today');
    // Total string capacity (แบบ FusionSolar): ผลรวม String Capacity ต่ออินเวอร์เตอร์ในหน้าแก้ไขจุด
    //   → ถ้าไม่ได้ตั้ง ใช้ "ขนาดแผง (kWp)" ของจุด → ขนาดแผงที่ตั้งไว้ใน SmartLogger (pv_kwp, 0 = ไม่ได้ตั้ง)
    const kwp = solarCapacityKwp(u, v('pv_kwp'));
    const tariff = u.tariff ?? 0;
    return {
      u,
      l,
      health,
      kw: v('kw'),
      rated: v('rated_kw'),
      kwp,
      today,
      total: v('kwh_total'),
      revenue: today !== null && tariff > 0 ? today * tariff : null,
      specific: today !== null && kwp ? today / kwp : null,
      load: v('load_kw'),
      grid: v('grid_kw'),
      alarms,
    };
  });

  const total = {
    kw: sumOrNull(rows.map((r) => r.kw)),
    rated: sumOrNull(rows.map((r) => r.rated)),
    kwp: sumOrNull(rows.map((r) => r.kwp)),
    today: sumOrNull(rows.map((r) => r.today)),
    revenue: sumOrNull(rows.map((r) => r.revenue)),
    total: sumOrNull(rows.map((r) => r.total)),
    load: sumOrNull(rows.map((r) => r.load)),
    grid: sumOrNull(rows.map((r) => r.grid)),
  };
  const specificAll = total.today !== null && total.kwp ? total.today / total.kwp : null;
  const counts: Record<Health, number> = { normal: 0, faulty: 0, offline: 0 };
  rows.forEach((r) => counts[r.health]++);
  const totalYield = energyText(total.total);
  const pctRated = total.kw !== null && total.rated ? (total.kw / total.rated) * 100 : null;

  return (
    <div className="space-y-6 pb-12">
      <PageMeta title={t('free_system.solar.title')} description="solar overview" />
      <PageHero
        icon={<LayoutDashboard className="h-5 w-5" />}
        gradientCls={def.gradient}
        title={t('free_system.solar.title')}
        subtitle={
          <>
            {t('free_system.solar.subtitle', { count: units.length })} · {t('water_supply.last_updated')}:{' '}
            <span className="font-medium text-gray-700 dark:text-gray-200">{lastAt ? new Date(lastAt).toLocaleTimeString() : '—'}</span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <HeroLink to={def.reports} icon={<BarChart3 className="h-3.5 w-3.5" />}>
              {t('navbar.solar_reports')}
            </HeroLink>
            <HeroLink to={def.mqtt} icon={<RadioTower className="h-3.5 w-3.5" />}>
              {t('navbar.solar_mqtt')}
            </HeroLink>
            {canEdit && (
              <HeroButton icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setAdding(true)}>
                {t('points.add_solar')}
              </HeroButton>
            )}
          </div>
        }
      />

      {loaded && units.length === 0 && (
        <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-700">{t('points.empty')}</p>
      )}

      {/* KPI รวมทุกโรง */}
      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-gray-200 bg-gray-200 shadow-sm sm:grid-cols-3 2xl:grid-cols-6 dark:border-gray-800 dark:bg-gray-800">
        <Stat
          icon={<Zap className={`h-4 w-4 ${ACCENT.text}`} />}
          label={t('solar_dash.power_now')}
          value={fmtNum(total.kw, 2)}
          unit="kW"
          hint={pctRated !== null ? t('solar_dash.of_rated', { pct: fmtNum(pctRated, 0) }) : undefined}
          progress={pctRated}
        />
        <Stat icon={<Sun className={`h-4 w-4 ${ACCENT.text}`} />} label={t('solar_plant.yield_today')} value={fmtNum(total.today, 2)} unit="kWh" hint={specificAll !== null ? `${fmtNum(specificAll, 2)} kWh/kWp` : undefined} />
        <Stat icon={<Banknote className={`h-4 w-4 ${ACCENT.text}`} />} label={t('solar_plant.revenue_today')} value={fmtNum(total.revenue, 2)} unit="฿" />
        <Stat icon={<Gauge className={`h-4 w-4 ${ACCENT.text}`} />} label={t('solar_dash.rated_power')} value={fmtNum(total.rated, 2)} unit="kW" hint={t('solar_dash.rated_hint')} />
        <Stat icon={<SunMedium className={`h-4 w-4 ${ACCENT.text}`} />} label={t('solar_dash.capacity')} value={fmtNum(total.kwp, 2)} unit="kWp" hint={total.kwp === null ? t('solar_mon.kpi.capacity_unset') : t('solar_dash.capacity_hint')} />
        <Stat icon={<BatteryCharging className={`h-4 w-4 ${ACCENT.text}`} />} label={t('solar_plant.total_yield')} value={totalYield.value} unit={totalYield.unit} />
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* สถานะโรงไฟฟ้า + การแจ้งเตือน + กำลังไฟขณะนี้ */}
        <section className="flex flex-col gap-5 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03]">
          <div>
            <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-gray-900 dark:text-white">
              <ShieldCheck className={`h-4 w-4 ${ACCENT.text}`} />
              {t('solar_dash.plant_status')}
            </h2>
            <div className="grid grid-cols-3 gap-3">
              {(['normal', 'faulty', 'offline'] as Health[]).map((h) => (
                <div key={h} className="rounded-xl bg-gray-50 px-3 py-3 dark:bg-white/[0.04]">
                  <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                    <span className={`h-2 w-2 rounded-full ${HEALTH_DOT[h]}`} />
                    {t(`solar_dash.health.${h}`)}
                  </div>
                  <div className={`mt-1 text-2xl font-black tabular-nums ${h === 'faulty' && counts[h] ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-white'}`}>
                    {loaded ? counts[h] : '—'}
                  </div>
                </div>
              ))}
            </div>
            {rows.length > 0 && (
              <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800" aria-hidden>
                {(['normal', 'faulty', 'offline'] as Health[]).map((h) =>
                  counts[h] ? <span key={h} className={HEALTH_DOT[h]} style={{ width: `${(counts[h] / rows.length) * 100}%` }} /> : null
                )}
              </div>
            )}
          </div>

          <div>
            <h3 className="mb-3 text-sm font-semibold text-gray-700 dark:text-gray-300">{t('solar_dash.active_alarms')}</h3>
            <AlarmTiles gridCls="grid-cols-2" />
          </div>

          <div className="mt-auto grid grid-cols-2 gap-3 border-t border-gray-100 pt-4 dark:border-gray-700">
            <MiniStat icon={<Factory className={`h-4 w-4 ${ACCENT.text}`} />} label={t('solar_dash.load_now')} value={fmtNum(total.load, 1)} unit="kW" />
            <MiniStat
              icon={<UtilityPole className={`h-4 w-4 ${ACCENT.text}`} />}
              label={total.grid !== null && total.grid < 0 ? t('solar_dash.grid_export_now') : t('solar_dash.grid_import_now')}
              value={fmtNum(total.grid === null ? null : Math.abs(total.grid), 1)}
              unit="kW"
            />
          </div>
        </section>

        <PowerToday units={units} className="xl:col-span-2" />
      </div>

      <PlantTable rows={rows} total={total} specificAll={specificAll} isEn={isEn} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <DailyYield units={units} />
        <EnvBenefits kwh={total.total} />
      </div>

      {adding && <PointEditorModal domain="solar" point={null} onClose={() => setAdding(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------- KPI
export function Stat({ label, value, unit, icon, hint, progress }: { label: string; value: string; unit: string; icon: ReactNode; hint?: string; progress?: number | null }) {
  return (
    <div className="bg-white px-5 py-4 dark:bg-gray-900">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400">
        {icon}
        {label}
      </div>
      <div className="mt-1.5 text-2xl font-black tabular-nums tracking-tight text-gray-900 dark:text-white">
        {value}
        <span className="ml-1 text-xs font-semibold text-gray-400">{unit}</span>
      </div>
      {progress !== undefined && progress !== null && (
        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
          <div className="h-full rounded-full bg-gradient-to-r from-yellow-400 to-orange-500" style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} />
        </div>
      )}
      {hint && <div className="mt-1 text-[11px] text-gray-400 dark:text-gray-500">{hint}</div>}
    </div>
  );
}

export function MiniStat({ icon, label, value, unit }: { icon: ReactNode; label: string; value: string; unit: string }) {
  return (
    <div>
      <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
        {icon}
        {label}
      </div>
      <div className="mt-0.5 text-lg font-bold tabular-nums text-gray-900 dark:text-white">
        {value}
        <span className="ml-1 text-xs font-semibold text-gray-400">{unit}</span>
      </div>
    </div>
  );
}

export function Card({
  title,
  icon,
  action,
  className = '',
  accentText = ACCENT.text,
  children,
}: {
  title: string;
  icon: ReactNode;
  action?: ReactNode;
  className?: string;
  /** สีไอคอนหัวการ์ด (ค่าเริ่มต้น = สีระบบโซลาร์) */
  accentText?: string;
  children: ReactNode;
}) {
  return (
    <section className={`flex flex-col rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03] ${className}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-bold text-gray-900 dark:text-white">
          <span className={accentText}>{icon}</span>
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------- กราฟ
const valuesOf = (d: AggregateResponse | null, id: string, metric: string, kind: 'avg' | 'max') => d?.series.find((s) => s.id === id && s.metric === metric)?.[kind] ?? [];

const PERIODS: ChartPeriod[] = ['day', 'week', 'month', 'year'];
const DAY_MS = 86_400_000;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const weekStart = (d: Date) => addDays(d, -((d.getDay() + 6) % 7)); // วันจันทร์

/** ปุ่มเลือกช่วง วัน / สัปดาห์ / เดือน / ปี */
export function PeriodPicker({ value, onChange }: { value: ChartPeriod; onChange: (p: ChartPeriod) => void }) {
  const { t } = useTranslation();
  return (
    <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 dark:border-gray-700 dark:bg-gray-800">
      {PERIODS.map((k) => (
        <button
          key={k}
          type="button"
          onClick={() => onChange(k)}
          className={`rounded-md px-2.5 py-1 text-xs font-semibold ${value === k ? 'bg-white text-brand-600 shadow-sm dark:bg-gray-900 dark:text-brand-400' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400'}`}
        >
          {t(`solar_dash.period_${k}`)}
        </button>
      ))}
    </div>
  );
}

/** ช่องของกราฟ (วันเริ่มของแต่ละช่อง) — ใช้ร่วมกันทั้งกราฟกำลังผลิตและพลังงานผลิต: 30 วัน / 12 สัปดาห์ / 12 เดือน / 5 ปี */
function periodSlots(period: ChartPeriod, day: Date): Date[] {
  if (period === 'week') {
    const w0 = addDays(weekStart(day), -7 * 11);
    return Array.from({ length: 12 }, (_, i) => addDays(w0, 7 * i));
  }
  if (period === 'month') return Array.from({ length: 12 }, (_, i) => new Date(day.getFullYear(), day.getMonth() - 11 + i, 1));
  if (period === 'year') return Array.from({ length: 5 }, (_, i) => new Date(day.getFullYear() - 4 + i, 0, 1));
  return Array.from({ length: 30 }, (_, i) => addDays(day, i - 29));
}
/** วันเริ่มของช่องที่วันที่ d อยู่ */
function slotKey(period: ChartPeriod, d: Date): number {
  if (period === 'week') return weekStart(d).getTime();
  if (period === 'month') return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  if (period === 'year') return new Date(d.getFullYear(), 0, 1).getTime();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
function slotLabel(period: ChartPeriod, d: Date, isEn: boolean): string {
  const loc = isEn ? 'en-GB' : 'th-TH';
  if (period === 'year') return String(isEn ? d.getFullYear() : d.getFullYear() + 543);
  if (period === 'month') return d.toLocaleDateString(loc, { month: 'short', year: '2-digit' });
  return d.toLocaleDateString(loc, { day: 'numeric', month: 'short' });
}

/** กราฟกำลังผลิต (ทุกโรง): วัน = วันนี้ 00–24 น. / สัปดาห์ = จันทร์–อาทิตย์นี้ (area ซ้อนกัน) · เดือน = แท่งค่าสูงสุดรายวัน 1–สิ้นเดือน / ปี = แท่งค่าสูงสุดรายปี 5 ปี */
const POWER_RANGE: Record<'day' | 'week', { agg: HistoryAggregate; fmt: string; tip: string }> = {
  day: { agg: '5m', fmt: 'HH:mm', tip: 'HH:mm' },
  week: { agg: '30m', fmt: 'ddd dd MMM', tip: 'ddd dd MMM HH:mm' },
};
function powerWindow(period: ChartPeriod, day: Date): [Date, Date] {
  if (period === 'week') {
    const s = weekStart(day);
    return [s, addDays(s, 7)];
  }
  if (period === 'month') return [new Date(day.getFullYear(), day.getMonth(), 1), new Date(day.getFullYear(), day.getMonth() + 1, 1)];
  if (period === 'year') return [periodSlots('year', day)[0], addDays(day, 1)];
  return [day, addDays(day, 1)];
}
function PowerToday({ units, className = '' }: { units: PointConfig[]; className?: string }) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const base = useChartBase();
  const day = useToday();
  const { powerPeriod: period, setPowerPeriod } = useSolarChartPrefs();
  const isBar = period === 'month' || period === 'year';
  const [start, end] = useMemo(() => powerWindow(period, day), [period, day]);
  const slots = useMemo(() => {
    if (period !== 'month') return periodSlots('year', day);
    const n = new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate();
    return Array.from({ length: n }, (_, i) => new Date(day.getFullYear(), day.getMonth(), i + 1));
  }, [period, day]);
  const slotPeriod: ChartPeriod = period === 'month' ? 'day' : 'year';
  const agg: HistoryAggregate = isBar ? '1d' : POWER_RANGE[period as 'day' | 'week'].agg;
  const ids = units.filter((u) => u.fields.some((f) => f.key === 'kw' && f.enabled)).map((u) => u.id);
  const series = useMemo(() => ids.map((id) => ({ id, metric: 'kw' })), [ids.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: raw } = useRangeHistory(series, agg, start, end);
  const data = raw?.aggregate === agg ? raw : null;
  const chartSeries = useMemo(() => {
    const ts = (data?.buckets ?? []).map((b) => Date.parse(b));
    const pos = new Map(slots.map((d, i) => [d.getTime(), i]));
    return ids.map((id) => {
      const u = units.find((x) => x.id === id);
      const name = u ? pointName(u, isEn) : id;
      if (!isBar) {
        const avg = valuesOf(data, id, 'kw', 'avg');
        return { name, data: ts.map((x, i) => ({ x, y: avg[i] === null || avg[i] === undefined ? null : Number(avg[i]!.toFixed(2)) })) };
      }
      // เดือน/ปี: ค่าสูงสุดของแต่ละวัน/ปี (จากค่าสูงสุดรายวัน)
      const mx = valuesOf(data, id, 'kw', 'max');
      const out: (number | null)[] = slots.map(() => null);
      ts.forEach((x, i) => {
        const v = mx[i];
        const k = pos.get(slotKey(slotPeriod, new Date(x)));
        if (v === null || v === undefined || k === undefined) return;
        out[k] = Math.max(out[k] ?? 0, v);
      });
      return { name, data: out.map((v) => (v === null ? null : Number(v.toFixed(2)))) };
    });
  }, [data, units, isEn, slots, isBar, slotPeriod, ids.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const yFmt = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${fmtNum(v, 2)} kW`);
  const common = {
    colors: FREE_SYSTEMS.solar.chart,
    stroke: { curve: 'smooth' as const, width: 1.5 },
    fill: { type: 'gradient', gradient: { opacityFrom: 0.45, opacityTo: 0.05 } },
    yaxis: { min: 0, labels: { formatter: (v: number) => fmtNum(v, 0) }, title: { text: 'kW' } },
    legend: { position: 'top' as const, horizontalAlign: 'left' as const },
    noData: { text: t('points.no_history') },
  };
  const options = isBar
    ? base({
        ...common,
        chart: { type: 'bar', stacked: false, id: 'solar-dash-power' },
        fill: { opacity: 1 },
        stroke: { show: false },
        plotOptions: { bar: { columnWidth: period === 'month' ? '70%' : '55%', borderRadius: 2 } },
        xaxis: { categories: slots.map((d) => slotLabel(slotPeriod, d, isEn)), labels: { rotate: -45, hideOverlappingLabels: true }, tooltip: { enabled: false } },
        tooltip: { shared: true, intersect: false, y: { formatter: yFmt } },
      })
    : base({
        ...common,
        chart: { type: 'area', stacked: true, id: 'solar-dash-power' },
        xaxis: { type: 'datetime', min: start.getTime(), max: end.getTime(), labels: { datetimeUTC: false, format: POWER_RANGE[period as 'day' | 'week'].fmt }, tooltip: { enabled: false } },
        tooltip: { shared: true, x: { format: POWER_RANGE[period as 'day' | 'week'].tip }, y: { formatter: yFmt } },
      });
  return (
    <Card title={t(`solar_dash.power_${period}`)} icon={<Activity className="h-4 w-4" />} className={className} action={<PeriodPicker value={period} onChange={setPowerPeriod} />}>
      <div className="min-h-[300px] flex-1">
        <Chart key={period} options={options} series={chartSeries} type={isBar ? 'bar' : 'area'} height="100%" />
      </div>
    </Card>
  );
}

/**
 * พลังงานผลิต (ยอดของวันจากอุปกรณ์ kwh_today) — ซ้อนตามโรง
 * ดึงยอดรายวันเสมอ (kwh_today รีเซ็ตทุกวัน) แล้วรวมเป็น สัปดาห์ (จันทร์–อาทิตย์) / เดือน / ปี ในเบราว์เซอร์
 */
function DailyYield({ units }: { units: PointConfig[] }) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const base = useChartBase();
  const day = useToday();
  const { yieldPeriod: period, setYieldPeriod } = useSolarChartPrefs();
  const slots = useMemo(() => periodSlots(period, day), [period, day]);
  const start = slots[0];
  const end = useMemo(() => new Date(day.getTime() + DAY_MS), [day]);
  const ids = units.filter((u) => u.fields.some((f) => f.key === 'kwh_today' && f.enabled)).map((u) => u.id);
  const series = useMemo(() => ids.map((id) => ({ id, metric: 'kwh_today' })), [ids.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data: raw } = useRangeHistory(series, '1d', start, end);
  const data = raw && raw.buckets.length && Date.parse(raw.buckets[0]) <= start.getTime() + DAY_MS ? raw : null;
  const chartSeries = useMemo(() => {
    const pos = new Map(slots.map((d, i) => [d.getTime(), i]));
    return ids.map((id) => {
      const u = units.find((x) => x.id === id);
      const mx = valuesOf(data, id, 'kwh_today', 'max');
      const out: (number | null)[] = slots.map(() => null);
      (data?.buckets ?? []).forEach((b, i) => {
        const v = mx[i];
        const k = pos.get(slotKey(period, new Date(b)));
        if (v === null || v === undefined || k === undefined) return;
        out[k] = (out[k] ?? 0) + v;
      });
      return { name: u ? pointName(u, isEn) : id, data: out.map((v) => (v === null ? null : Number(v.toFixed(2)))) };
    });
  }, [data, units, isEn, slots, period, ids.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const label = (d: Date) => slotLabel(period, d, isEn);
  const sum = chartSeries.reduce((s, x) => s + x.data.reduce<number>((a, v) => a + (v ?? 0), 0), 0);
  const options = base({
    chart: { type: 'bar', stacked: true, id: 'solar-dash-daily' },
    colors: FREE_SYSTEMS.solar.chart,
    plotOptions: { bar: { columnWidth: period === 'day' ? '60%' : '45%', borderRadius: 2 } },
    xaxis: {
      categories: slots.map(label),
      labels: { rotate: -45, hideOverlappingLabels: true },
      ...(period === 'day' ? { tickAmount: 10 } : {}),
    },
    yaxis: { min: 0, labels: { formatter: (v) => fmtNum(v, 0) }, title: { text: 'kWh' } },
    legend: { position: 'top', horizontalAlign: 'left' },
    tooltip: { shared: true, intersect: false, y: { formatter: (v) => (v === null || v === undefined ? '—' : `${fmtNum(v, 2)} kWh`) } },
    noData: { text: t('points.no_history') },
  });
  const sumText = energyText(sum || null);
  return (
    <Card
      title={t(`solar_dash.yield_${period}`)}
      icon={<CalendarDays className="h-4 w-4" />}
      action={
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {t(`solar_dash.sum_${period}`)}: <span className="font-bold tabular-nums text-gray-900 dark:text-white">{sumText.value}</span> {sumText.unit}
          </span>
          <PeriodPicker value={period} onChange={setYieldPeriod} />
        </div>
      }
    >
      <div className="min-h-[300px] flex-1">
        <Chart key={period} options={options} series={chartSeries} type="bar" height="100%" />
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- ตารางโรงไฟฟ้า
function PlantTable({
  rows,
  total,
  specificAll,
  isEn,
}: {
  rows: Row[];
  total: { kw: number | null; rated: number | null; kwp: number | null; today: number | null; revenue: number | null; total: number | null };
  specificAll: number | null;
  isEn: boolean;
}) {
  const { t } = useTranslation();
  const th = 'px-4 py-3 text-xs font-semibold text-gray-500 dark:text-gray-400 whitespace-nowrap';
  const td = 'px-4 py-3 tabular-nums whitespace-nowrap';
  const dateText = (s?: string) =>
    s ? new Date(`${s}T00:00:00`).toLocaleDateString(isEn ? 'en-GB' : 'th-TH', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
  const totalYield = energyText(total.total);
  return (
    <Card title={t('solar_dash.plants')} icon={<ListChecks className="h-4 w-4" />} action={<span className="text-xs text-gray-500 dark:text-gray-400">{t('solar_dash.plants_count', { count: rows.length })}</span>}>
      <div className="-mx-5 -mb-5 overflow-x-auto custom-scrollbar">
        <table className="w-full min-w-[1080px] text-sm">
          <thead className="border-y border-gray-100 bg-gray-50/70 text-left dark:border-gray-700 dark:bg-white/[0.02]">
            <tr>
              <th className={th}>{t('solar_dash.col.plant')}</th>
              <th className={th}>{t('solar_dash.col.status')}</th>
              <th className={th}>{t('solar_dash.col.grid_date')}</th>
              <th className={`${th} text-right`}>{t('solar_dash.col.capacity')}</th>
              <th className={`${th} text-right`}>{t('solar_dash.col.power')}</th>
              <th className={`${th} text-right`}>{t('solar_dash.col.specific')}</th>
              <th className={`${th} text-right`}>{t('solar_dash.col.today')}</th>
              <th className={`${th} text-right`}>{t('solar_dash.col.revenue')}</th>
              <th className={`${th} text-right`}>{t('solar_dash.col.total')}</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
            {rows.map((r) => {
              const pct = r.kw !== null && r.rated ? Math.min(100, Math.max(0, (r.kw / r.rated) * 100)) : null;
              const tot = energyText(r.total);
              return (
                <tr key={r.u.id} className="transition hover:bg-gray-50/80 dark:hover:bg-white/[0.03]">
                  <td className="px-4 py-3">
                    <Link to={solarUnitPath(r.u.id)} className="group flex items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-yellow-500/10 text-yellow-600 dark:text-yellow-400">
                        <Sun className="h-4.5 w-4.5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-gray-900 group-hover:text-brand-600 dark:text-white dark:group-hover:text-brand-400">{pointName(r.u, isEn)}</span>
                        <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{pointLocation(r.u, isEn) || '—'}</span>
                      </span>
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${toneBadgeCls[HEALTH_TONE[r.health]]}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${HEALTH_DOT[r.health]}`} />
                      {t(`solar_dash.health.${r.health}`)}
                      {r.alarms > 0 && ` · ${r.alarms}`}
                    </span>
                  </td>
                  <td className={`${td} text-gray-600 dark:text-gray-300`}>{dateText(r.u.gridDate)}</td>
                  <td className={`${td} text-right text-gray-700 dark:text-gray-200`}>{fmtNum(r.kwp, 2)}</td>
                  <td className={`${td} text-right`}>
                    <div className="font-semibold text-gray-900 dark:text-white">
                      {fmtNum(r.kw, 2)} <span className="text-xs font-normal text-gray-400">kW</span>
                    </div>
                    {pct !== null && (
                      <div className="ml-auto mt-1 h-1 w-24 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800" title={`${fmtNum(pct, 0)}% / ${fmtNum(r.rated, 0)} kW`}>
                        <div className="h-full rounded-full bg-gradient-to-r from-yellow-400 to-orange-500" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </td>
                  <td className={`${td} text-right text-gray-700 dark:text-gray-200`}>{fmtNum(r.specific, 2)}</td>
                  <td className={`${td} text-right font-semibold text-gray-900 dark:text-white`}>{fmtNum(r.today, 2)}</td>
                  <td className={`${td} text-right text-gray-700 dark:text-gray-200`}>{fmtNum(r.revenue, 2)}</td>
                  <td className={`${td} text-right text-gray-700 dark:text-gray-200`} title={`${tot.value} ${tot.unit}`}>
                    {fmtNum(r.total, 2)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      to={solarUnitPath(r.u.id)}
                      aria-label={t('solar_dash.open', { name: pointName(r.u, isEn) })}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/5 dark:hover:text-gray-200"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {rows.length > 1 && (
            <tfoot className="border-t border-gray-200 bg-gray-50/70 font-bold dark:border-gray-700 dark:bg-white/[0.02]">
              <tr>
                <td className="px-4 py-3 text-gray-900 dark:text-white" colSpan={3}>
                  {t('solar_dash.total')}
                </td>
                <td className={`${td} text-right text-gray-900 dark:text-white`}>{fmtNum(total.kwp, 2)}</td>
                <td className={`${td} text-right text-gray-900 dark:text-white`}>
                  {fmtNum(total.kw, 2)} <span className="text-xs font-normal text-gray-400">kW</span>
                </td>
                <td className={`${td} text-right text-gray-900 dark:text-white`}>{fmtNum(specificAll, 2)}</td>
                <td className={`${td} text-right text-gray-900 dark:text-white`}>{fmtNum(total.today, 2)}</td>
                <td className={`${td} text-right text-gray-900 dark:text-white`}>{fmtNum(total.revenue, 2)}</td>
                <td className={`${td} text-right text-gray-900 dark:text-white`} title={`${totalYield.value} ${totalYield.unit}`}>
                  {fmtNum(total.total, 2)}
                </td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </Card>
  );
}
