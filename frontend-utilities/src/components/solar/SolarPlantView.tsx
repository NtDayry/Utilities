import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import Chart from '../common/charts/ApexChart';
import ApexCharts, { type ApexOptions } from 'apexcharts';
import {
  Activity,
  Banknote,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Cpu,
  Factory,
  Leaf,
  MapPin,
  Radio,
  Settings,
  Siren,
  Sun,
  TreePine,
  TrendingUp,
  UtilityPole,
  WifiOff,
  Zap,
} from 'lucide-react';
import PageMeta from '@/components/common/page/PageMeta';
import PageHero from '@/components/common/page/PageHero';
import BackNav from '@/components/common/navigation/BackNav';
import PointEditorModal from '@/components/points/PointEditorModal';
import { toneBadgeCls, type Tone } from '@/components/common/widgets/StatusWidgets';
import { useTheme } from '@/context/ThemeContext';
import { usePointsLatest, usePointsSummary, periodTotal } from '@/hooks/usePoints';
import { getHistoryAggregate, getUtilityAlarmEvents } from '@/api/utilities/utilitiesApi';
import { FREE_SYSTEMS, solarMonitoringPath } from '@/lib/points/freeSystems';
import { isConnected, pointLocation, pointName } from '@/lib/points/model';
import { isLive, valueOf } from '@/lib/points/wastewater';
import DateField from '@/components/form/DateField';
import { fmtNum } from '@/utils/format';
import type { AggregateResponse, AggregateSeries, HistoryAggregate, PointConfig, PointLatest } from '@/types/point.types';
import type { UtilityAlarmEvent } from '@/lib/utilityAlarms/types';
import { useHasPermission } from '@/hooks/usePermission';

/**
 * หน้ารายละเอียดจุดโซลาร์เซลล์ (เช่น /solar/units/solar_fac) — รูปแบบเดียวกับหน้าโรงไฟฟ้าของ Huawei FusionSolar
 *   ซ้าย:  สรุปวันนี้ · การแจ้งเตือน + แผนภาพการไหลของพลังงาน (กริด → โหลด ← PV) · ประโยชน์ต่อสิ่งแวดล้อม
 *   ขวา:   แนวโน้มพลังงาน (วัน / เดือน / ปี / ทั้งหมด) · แนวโน้มรายได้ · อินเวอร์เตอร์
 * ค่าทั้งหมดจาก backend (ค่าล่าสุด + ข้อมูลย้อนหลังในฐานข้อมูล) — ไม่มีข้อมูลจำลอง
 *
 * key ที่ใช้ (ตั้งในหน้า "ตั้งค่าการรับข้อมูล" — ชุด register Huawei SmartLogger 3000 มีครบ):
 *   kw = กำลังผลิต · kwh_today / kwh_total = พลังงานผลิตวันนี้ / สะสม · grid_kw = กำลังไฟจากกริด (บวก = ซื้อ, ลบ = ขาย)
 *   grid_import_kwh / grid_export_kwh = มิเตอร์ซื้อ / ขายสะสม · grid_import_today / grid_export_today = ซื้อ / ขายวันนี้ (SmartLogger)
 *   irradiance = ความเข้มแสง · inv<n>_* = อินเวอร์เตอร์
 *   load_kw = กำลังไฟที่โรงงานใช้ (backend คำนวณ = kw + grid_kw)
 */

// ประโยชน์ต่อสิ่งแวดล้อม — สัมประสิทธิ์เดียวกับ FusionSolar: ถ่านหิน 0.4 kg/kWh, CO₂ 0.475 kg/kWh, ต้นไม้ 1 ต้นดูดซับ 18.3 kg/ปี × 40 ปี
const COAL_KG_PER_KWH = 0.4;
const CO2_KG_PER_KWH = 0.475;
const TREE_KG_CO2 = 18.3 * 40;
const LIFETIME_FROM_YEAR = 2015;

const C = { pv: '#22c55e', grid: '#94a3b8', load: '#f97316', irr: '#eab308', revenue: '#facc15' };
// สีเส้นกริดในแผนภาพการไหลของพลังงาน: ซื้อไฟจากกริด (จ่ายเข้าโรงงาน) = ฟ้า, ขายเข้ากริด (กริดรับเข้า) = เขียว
const FLOW_GRID = { import: '#38bdf8', export: '#22c55e' };

type Period = 'day' | 'month' | 'year' | 'lifetime';
const PERIOD_AGG: Record<Period, HistoryAggregate> = { day: '1d', month: '1d', year: '1mo', lifetime: '1y' };

// ---------------------------------------------------------------- เวลา (เขตเวลาของเบราว์เซอร์ — backend แบ่งช่วงตามเขตเวลาเดียวกัน)
const startOf = (d: Date, p: Period) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  if (p === 'month') x.setDate(1);
  if (p === 'year') x.setMonth(0, 1);
  if (p === 'lifetime') x.setFullYear(LIFETIME_FROM_YEAR, 0, 1);
  return x;
};
const shift = (d: Date, p: Period, n: number) => {
  const x = new Date(d);
  if (p === 'day') x.setDate(x.getDate() + n);
  else if (p === 'month') x.setMonth(x.getMonth() + n, 1);
  else if (p === 'year') x.setFullYear(x.getFullYear() + n, 0, 1);
  return x;
};
const endOf = (start: Date, p: Period) => (p === 'lifetime' ? new Date(new Date().getFullYear() + 1, 0, 1) : shift(start, p, 1));
const pad = (n: number) => String(n).padStart(2, '0');

// ---------------------------------------------------------------- ข้อมูลย้อนหลังตามช่วงที่เลือก
export function useRangeHistory(series: { id: string; metric: string }[], aggregate: HistoryAggregate, start: Date, stop: Date, domain: 'solar' | 'chiller' | 'electrical' = 'solar') {
  const [data, setData] = useState<AggregateResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const key = JSON.stringify(series);
  const s = start.getTime();
  const e = stop.getTime();
  useEffect(() => {
    if (!series.length) {
      setData(null);
      return;
    }
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const run = () => {
      setLoading(true);
      getHistoryAggregate({ domain, series: JSON.parse(key), aggregate, start: new Date(s).toISOString(), stop: new Date(e).toISOString() })
        .then((d) => alive && setData(d))
        .catch((err) => console.warn(`[${domain}] history failed:`, err))
        .finally(() => {
          if (!alive) return;
          setLoading(false);
          // ช่วงที่รวมเวลาปัจจุบัน → ดึงใหม่ทุก 5 นาที
          if (e > Date.now()) timer = setTimeout(run, 300_000);
        });
    };
    setData(null);
    run();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, aggregate, s, e, domain]);
  return { data, loading };
}

/** ความสูงจริงของกล่อง (ให้กราฟเต็มพื้นที่ที่เหลือของการ์ด) */
function useBoxHeight<T extends HTMLElement>(min: number) {
  const ref = useRef<T>(null);
  const [h, setH] = useState(min);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setH(Math.max(min, Math.floor(e.contentRect.height))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [min]);
  return [ref, h] as const;
}

const seriesOf = (d: AggregateResponse | null, metric: string) => d?.series.find((x) => x.metric === metric);

/** พลังงานต่อช่วงจากมิเตอร์สะสม: ค่าสูงสุดของช่วงนี้ − ค่าสูงสุดของช่วงก่อน (ช่วงแรก = สูงสุด − ต่ำสุด) ; มิเตอร์ถูกรีเซ็ต = null */
function counterDiff(s: AggregateSeries | undefined): (number | null)[] {
  if (!s) return [];
  let prev: number | null = null;
  return s.max.map((mx, i) => {
    if (mx === null) return null;
    const v: number = prev !== null ? mx - prev : mx - (s.min[i] ?? mx);
    prev = mx;
    return v >= 0 ? v : null;
  });
}
/** พลังงานจากกำลังเฉลี่ย (kW) × ชั่วโมงของช่วง — ใช้เมื่อไม่มีมิเตอร์สะสม */
function integrate(s: AggregateSeries | undefined, buckets: string[], end: Date, sign: 1 | -1 | 0 = 0): (number | null)[] {
  if (!s) return [];
  return s.avg.map((v, i) => {
    if (v === null) return null;
    const t0 = new Date(buckets[i]).getTime();
    const t1 = Math.min(i + 1 < buckets.length ? new Date(buckets[i + 1]).getTime() : end.getTime(), Date.now());
    const kw = sign === 0 ? v : Math.max(0, sign * v);
    return (kw * Math.max(0, t1 - t0)) / 3_600_000;
  });
}
const pick = (...arrs: (number | null)[][]) => arrs.find((a) => a.some((v) => v !== null)) ?? [];
const sumOf = (a: (number | null)[]) => (a.some((v) => v !== null) ? a.reduce<number>((s, v) => s + (v ?? 0), 0) : null);

interface EnergyRows {
  labels: string[];
  pv: (number | null)[];
  imp: (number | null)[];
  exp: (number | null)[];
  load: (number | null)[];
}

/**
 * พลังงานผลิต / ซื้อ / ขาย / ใช้ ต่อช่วง (วัน / เดือน / ปี) — ข้อมูลขอเกินมา 1 ช่วงก่อนหน้าไว้หาผลต่างของช่วงแรก (ตัดทิ้งตอนคืนค่า)
 * period = month → เติมให้ครบทุกวันของเดือน, year → ครบ 12 เดือน, lifetime → ตัดปีที่ยังไม่มีข้อมูลด้านหน้า
 */
function energyRows(d: AggregateResponse | null, end: Date, period: Period): EnergyRows | null {
  if (!d || d.buckets.length < 2) return null;
  const b = d.buckets;
  // ยอดของวันจากอุปกรณ์ (kwh_today / grid_import_today / grid_export_today = ค่าสูงสุดของวัน) ใช้ได้เฉพาะช่วงรายวัน
  //   และใช้ก่อนผลต่างของมิเตอร์สะสม — ตรงกับ SmartLogger เสมอ แม้ฐานข้อมูลเริ่มบันทึกกลางวัน หรือมีการแก้ offset ของมิเตอร์สะสม
  const daily = PERIOD_AGG[period] === '1d';
  const dayMax = (m: string) => (daily ? (seriesOf(d, m)?.max ?? []) : []);
  const pv = pick(dayMax('kwh_today'), counterDiff(seriesOf(d, 'kwh_total')), integrate(seriesOf(d, 'kw'), b, end));
  const imp = pick(dayMax('grid_import_today'), counterDiff(seriesOf(d, 'grid_import_kwh')), integrate(seriesOf(d, 'grid_kw'), b, end, 1));
  const exp = pick(dayMax('grid_export_today'), counterDiff(seriesOf(d, 'grid_export_kwh')), integrate(seriesOf(d, 'grid_kw'), b, end, -1));
  const n = b.length;
  const at = (a: (number | null)[], i: number) => (i < a.length ? a[i] : null);
  const load = b.map((_, i) => {
    const p = at(pv, i);
    const im = at(imp, i);
    if (p === null && im === null) return null;
    return Math.max(0, (p ?? 0) + (im ?? 0) - (at(exp, i) ?? 0));
  });
  let from = 1;
  if (period === 'lifetime') while (from < n - 1 && at(pv, from) === null && at(imp, from) === null) from++;
  const cut = <T,>(a: T[]) => a.slice(from, n);
  const out: EnergyRows = {
    labels: cut(b),
    pv: cut(b.map((_, i) => at(pv, i))),
    imp: cut(b.map((_, i) => at(imp, i))),
    exp: cut(b.map((_, i) => at(exp, i))),
    load: cut(load),
  };
  // เติมช่วงที่ยังมาไม่ถึงให้แกนครบ (วันที่เหลือของเดือน / เดือนที่เหลือของปี)
  if ((period === 'month' || period === 'year') && out.labels.length) {
    const first = new Date(out.labels[0]);
    const total = period === 'month' ? new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate() : 12;
    while (out.labels.length < total) {
      const x = new Date(first);
      if (period === 'month') x.setDate(first.getDate() + out.labels.length);
      else x.setMonth(out.labels.length, 1);
      out.labels.push(x.toISOString());
      out.pv.push(null);
      out.imp.push(null);
      out.exp.push(null);
      out.load.push(null);
    }
  }
  return out;
}

// ---------------------------------------------------------------- หน้า
export default function SolarPlantView({ u }: { u: PointConfig }) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const def = FREE_SYSTEMS.solar;
  const canEdit = useHasPermission('solar:settings');
  const [editing, setEditing] = useState(false);
  const latest = usePointsLatest('solar');
  const summary = usePointsSummary('solar');
  const l = latest[u.id];
  const live = isLive(u, l);
  const name = pointName(u, isEn);
  const on = (k: string) => u.fields.some((f) => f.key === k && f.enabled);
  const v = (k: string) => valueOf(l, k);
  const tariff = u.tariff ?? 0;
  const [envBoxH, setEnvBoxH] = useState<number | null>(null);
  const hasInverters = u.fields.some((f) => f.enabled && /^inv\d+_/.test(f.key));

  // ---- วันนี้
  const yieldToday = v('kwh_today') ?? periodTotal(summary, u.id, on('kwh_total') ? 'kwh_total' : null, 'kw', 'today');
  const gridToday =
    v('grid_import_today') ??
    periodTotal(summary, u.id, on('grid_import_kwh') ? 'grid_import_kwh' : null, null, 'today') ??
    (on('grid_kw') ? periodTotal(summary, u.id, null, 'grid_kw', 'today') : null);
  const totalKwh = v('kwh_total');
  const status: { tone: Tone; label: string } = !isConnected(u)
    ? { tone: 'idle', label: t('points.status.not_connected') }
    : !l?.at
      ? { tone: 'warn', label: t('points.status.no_data') }
      : l.stale
        ? { tone: 'error', label: t('points.status.stale') }
        : { tone: 'ok', label: t('points.status.online') };

  return (
    <div className="space-y-6 pb-12">
      <PageMeta title={name} description={t('solar_plant.meta')} />
      <PageHero
        icon={<Sun className="h-5 w-5" />}
        gradientCls={def.gradient}
        title={name}
        subtitle={
          <span className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5" />
            {pointLocation(u, isEn) || '—'}
          </span>
        }
        actions={
          canEdit && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-gray-50 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
            >
              <Settings className="h-3.5 w-3.5" />
              {t('navbar.solar_mqtt')}
            </button>
          )
        }
        footer={
          <>
            <BackNav
              to={def.dashboard}
              label={t('free_system.back')}
              crumbs={[{ label: t('navbar.solar_dashboard'), to: def.dashboard }, { label: name }]}
              className=""
            />
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${toneBadgeCls[status.tone]}`}>{status.label}</span>
              <span className="text-xs text-gray-400 dark:text-gray-500">
                {t('water_supply.last_updated')}: {l?.at ? new Date(l.at).toLocaleTimeString() : '—'}
              </span>
            </div>
          </>
        }
      />

      {!isConnected(u) && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          {t('points.not_connected_hint')}
        </p>
      )}

      {/* 2 คอลัมน์ 2 แถว — การ์ดซ้าย/ขวาในแถวเดียวกันสูงเท่ากัน (กราฟขยายเต็มความสูงที่เหลือ) */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="flex flex-col gap-6">
          <section className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-gray-200 bg-gray-200 shadow-sm sm:grid-cols-4 dark:border-gray-800 dark:bg-gray-800">
            <Stat label={t('solar_plant.yield_today')} value={fmtNum(yieldToday, 2)} unit="kWh" icon={<Sun className="h-4 w-4 text-green-500" />} />
            <Stat
              label={t('solar_plant.grid_today')}
              value={fmtNum(gridToday, 2)}
              unit="kWh"
              icon={<UtilityPole className="h-4 w-4 text-slate-400" />}
            />
            <Stat
              label={t('solar_plant.revenue_today')}
              value={tariff > 0 ? fmtNum(yieldToday === null ? null : yieldToday * tariff, 2) : '—'}
              unit="฿"
              icon={<Banknote className="h-4 w-4 text-yellow-500" />}
              hint={tariff > 0 ? `${fmtNum(tariff, 2)} ฿/kWh` : t('solar_plant.no_tariff_short')}
            />
            <Stat
              label={t('solar_plant.total_yield')}
              value={fmtNum(totalKwh === null ? null : totalKwh / 1000, 2)}
              unit="MWh"
              icon={<Zap className="h-4 w-4 text-brand-500" />}
            />
          </section>

          <section className="flex flex-1 flex-col rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03]">
            <AlarmTiles unitId={u.id} />
            <PowerFlow u={u} l={l} live={live} />
          </section>
        </div>
        {/* ขวา: แนวโน้มพลังงาน + รายได้ แบ่งความสูงกัน ให้ขอบล่างเสมอกับการ์ดแผนผัง 3D */}
        <div className="flex flex-col gap-6">
          <EnergyTrend u={u} className="flex-[3_1_0%]" />
          <RevenueTrend u={u} tariff={tariff} className="flex-[2_1_0%]" />
        </div>

        {/* การ์ดลูกของอินเวอร์เตอร์สูงเท่ากล่องของ "ประโยชน์ต่อสิ่งแวดล้อม" (วัดความสูงจริง) */}
        <EnvBenefits kwh={totalKwh} className={hasInverters ? '' : 'xl:col-span-2'} onBoxHeight={setEnvBoxH} />
        {hasInverters && <Inverters u={u} l={l} cardHeight={envBoxH} />}
      </div>

      {editing && <PointEditorModal domain="solar" point={u} onClose={() => setEditing(false)} />}
    </div>
  );
}

function Stat({ label, value, unit, icon, hint }: { label: string; value: string; unit: string; icon: ReactNode; hint?: string }) {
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
      {hint && <div className="mt-0.5 text-[11px] text-gray-400 dark:text-gray-500">{hint}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- การแจ้งเตือนที่ยังไม่จบของจุดนี้
/** การแจ้งเตือนที่ยังไม่จบ แยกตามระดับ — unitId ว่าง = ทุกจุดของระบบโซลาร์ */
/** system: ระบบของการแจ้งเตือน (ค่าเริ่มต้น solar ; หน้า /chiller ใช้ chiller) */
const ALARM_GROUP: Record<'solar' | 'chiller', string> = { solar: 'so_', chiller: 'ch_' };
export function AlarmTiles({ unitId, gridCls = 'grid-cols-2 lg:grid-cols-4', system = 'solar' }: { unitId?: string; gridCls?: string; system?: 'solar' | 'chiller' }) {
  const { t } = useTranslation();
  const [events, setEvents] = useState<UtilityAlarmEvent[] | null>(null);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const run = () =>
      getUtilityAlarmEvents({ system, ...(unitId ? { group_id: `${ALARM_GROUP[system]}${unitId}` } : {}), active: true, limit: 500 })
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
  }, [unitId, system]);
  const count = (fn: (e: UtilityAlarmEvent) => boolean) => (events ? events.filter(fn).length : null);
  const tiles: { key: string; label: string; n: number | null; icon: ReactNode; cls: string }[] = [
    {
      key: 'critical',
      label: t('solar_plant.alarm.critical'),
      n: count((e) => e.severity === 'critical'),
      icon: <Siren className="h-4 w-4" />,
      cls: 'bg-red-500',
    },
    {
      key: 'warning',
      label: t('solar_plant.alarm.warning'),
      n: count((e) => e.severity === 'warning' && e.level !== 'COMM'),
      icon: <CircleAlert className="h-4 w-4" />,
      cls: 'bg-orange-500',
    },
    {
      key: 'info',
      label: t('solar_plant.alarm.info'),
      n: count((e) => e.severity === 'info'),
      icon: <Radio className="h-4 w-4" />,
      cls: 'bg-sky-500',
    },
    {
      key: 'comm',
      label: t('solar_plant.alarm.comm'),
      n: count((e) => e.level === 'COMM'),
      icon: <WifiOff className="h-4 w-4" />,
      cls: 'bg-gray-500',
    },
  ];
  return (
    <div className={`grid gap-3 ${gridCls}`}>
      {tiles.map((x) => (
        <Link
          key={x.key}
          to={FREE_SYSTEMS[system].alarms}
          className={`flex items-center gap-2.5 rounded-xl px-3.5 py-3 transition hover:ring-2 hover:ring-brand-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
            x.n ? 'bg-red-50 dark:bg-red-500/10' : 'bg-gray-50 dark:bg-white/[0.04]'
          }`}
        >
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white ${x.cls}`}>{x.icon}</span>
          <span className="min-w-0 flex-1 truncate text-sm text-gray-700 dark:text-gray-300">{x.label}</span>
          <span className={`text-lg font-black tabular-nums ${x.n ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-white'}`}>
            {x.n ?? '—'}
          </span>
        </Link>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- แผนภาพการไหลของพลังงาน (3D แบบ isometric)
const C30 = Math.cos(Math.PI / 6);
type Pt = readonly [number, number];
/** มุมมอง isometric: x = ไปทางขวา-ลง, y = ไปทางซ้าย-ลง, z = ขึ้น ; (ox, oy) = ตำแหน่งบนจอของจุด (0, 0, 0) */
const isoAt =
  (ox: number, oy: number) =>
  (x: number, y: number, z: number): Pt => [ox + (x - y) * C30, oy + (x + y) * 0.5 - z];
const pts = (...p: Pt[]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

const FLOW_PATHS = {
  // เสาส่ง (ปลายแขน) → ผนังซ้ายของอาคาร
  grid: 'M 152 206 C 198 178, 248 156, 298 146',
  // แผงแถวหลัง → ผนังขวาของอาคาร
  pv: 'M 466 212 C 444 186, 414 166, 380 154',
  // แผงแถวหน้า → โคนเสาส่ง (ขายไฟเข้ากริด)
  pvgrid: 'M 436 300 C 372 352, 232 356, 162 326',
};

const FLOW_CSS = `
@keyframes solar-flow { to { stroke-dashoffset: -24; } }
.solar-flow { stroke-dasharray: 6 6; animation: solar-flow 0.9s linear infinite; }
@media (prefers-reduced-motion: reduce) { .solar-flow { animation: none; } }
`;

function useReducedMotion() {
  const [reduce, setReduce] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const m = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!m) return;
    const fn = () => setReduce(m.matches);
    m.addEventListener('change', fn);
    return () => m.removeEventListener('change', fn);
  }, []);
  return reduce;
}

/** อาคารโรงงาน (โหลด) — กล่อง isometric หลังคาเข้ม ผนังเทาอ่อน แถบกระจก ประตูโหลดสีส้ม และเครื่องจักรบนหลังคา */
function IsoFactory({ ox, oy }: { ox: number; oy: number }) {
  const P = isoAt(ox, oy);
  const a = 96;
  const b = 62;
  const h = 46;
  const strip = (face: 'x' | 'y', s0: number, s1: number, z0: number, z1: number) =>
    face === 'y' ? pts(P(s0, b, z0), P(s1, b, z0), P(s1, b, z1), P(s0, b, z1)) : pts(P(a, s0, z0), P(a, s1, z0), P(a, s1, z1), P(a, s0, z1));
  const box = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number) => ({
    top: pts(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)),
    left: pts(P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)),
    right: pts(P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)),
  });
  const main = box(0, 0, a, b, 0, h);
  const unit = box(14, 12, 38, 30, h, h + 10);
  const unit2 = box(52, 14, 66, 26, h, h + 7);
  return (
    <g>
      <ellipse cx={P(a / 2, b / 2, 0)[0]} cy={P(a / 2, b / 2, 0)[1] + 8} rx={96} ry={34} fill="url(#solar-shadow)" />
      <polygon points={main.left} fill="url(#fac-left)" />
      <polygon points={main.right} fill="url(#fac-right)" />
      <polygon points={main.top} fill="#3f4856" />
      {/* ขอบหลังคา */}
      <polygon points={pts(P(4, 4, h), P(a - 4, 4, h), P(a - 4, b - 4, h), P(4, b - 4, h))} fill="#4b5563" />
      {/* แถบกระจก */}
      <polygon points={strip('y', 8, a - 34, h * 0.5, h * 0.78)} fill="url(#fac-glass)" />
      <polygon points={strip('x', 8, b - 8, h * 0.5, h * 0.78)} fill="url(#fac-glass)" opacity={0.85} />
      {[0.25, 0.5, 0.75].map((f) => (
        <polyline key={f} points={pts(P(8 + (a - 42) * f, b, h * 0.5), P(8 + (a - 42) * f, b, h * 0.78))} stroke="#cbd5e1" strokeWidth={0.8} />
      ))}
      {/* ประตูโหลดสินค้า */}
      <polygon points={strip('y', a - 26, a - 8, 0, 18)} fill="#f97316" />
      <polygon points={strip('y', a - 24, a - 10, 2, 16)} fill="#fb923c" />
      {/* เครื่องจักรบนหลังคา */}
      {[unit, unit2].map((u, i) => (
        <g key={i}>
          <polygon points={u.left} fill="#9ca3af" />
          <polygon points={u.right} fill="#6b7280" />
          <polygon points={u.top} fill="#d1d5db" />
        </g>
      ))}
      {/* เส้นขอบด้านหน้า */}
      <polyline points={pts(P(a, b, 0), P(a, b, h))} stroke="#e2e8f0" strokeWidth={1} opacity={0.7} />
    </g>
  );
}

/** แผงโซลาร์ 2 แถว วางเอียง (ขาตั้ง + ช่องเซลล์) */
function IsoSolarArray({ ox, oy }: { ox: number; oy: number }) {
  const P = isoAt(ox, oy);
  const W = 74;
  const rows = [0, 34];
  return (
    <g>
      <ellipse cx={P(W / 2, 30, 0)[0]} cy={P(W / 2, 30, 0)[1] + 4} rx={72} ry={26} fill="url(#solar-shadow)" />
      {rows.map((y0) => {
        const y1 = y0 + 22;
        const zBack = 20;
        const zFront = 6;
        const at = (x: number, t: number): Pt => P(x, y0 + (y1 - y0) * t, zBack + (zFront - zBack) * t);
        return (
          <g key={y0}>
            {/* ขาตั้ง */}
            {[4, W - 4].map((x) => (
              <g key={x} stroke="#94a3b8" strokeWidth={1.4}>
                <polyline points={pts(P(x, y0 + 2, 0), at(x, 0.08))} />
                <polyline points={pts(P(x, y1 - 2, 0), at(x, 0.92))} />
              </g>
            ))}
            {/* แผง */}
            <polygon points={pts(at(0, 0), at(W, 0), at(W, 1), at(0, 1))} fill="url(#pv-cell)" stroke="#e2e8f0" strokeWidth={1.2} />
            {[1, 2, 3, 4, 5].map((i) => (
              <polyline key={`c${i}`} points={pts(at((W * i) / 6, 0), at((W * i) / 6, 1))} stroke="#93c5fd" strokeOpacity={0.45} strokeWidth={0.7} />
            ))}
            {[1, 2].map((i) => (
              <polyline key={`r${i}`} points={pts(at(0, i / 3), at(W, i / 3))} stroke="#93c5fd" strokeOpacity={0.45} strokeWidth={0.7} />
            ))}
            {/* แสงสะท้อน */}
            <polygon points={pts(at(W * 0.55, 0), at(W * 0.7, 0), at(W * 0.45, 1), at(W * 0.3, 1))} fill="#ffffff" opacity={0.12} />
          </g>
        );
      })}
    </g>
  );
}

/** เสาส่งไฟฟ้าโครงเหล็ก (2 ต้น) */
function Pylon({ x, y, s = 1, opacity = 1 }: { x: number; y: number; s?: number; opacity?: number }) {
  const H = 112 * s;
  const B = 20 * s;
  const T = 5 * s;
  const lx = (t: number) => x - B + (B - T) * t;
  const rx = (t: number) => x + B - (B - T) * t;
  const yy = (t: number) => y - H * t;
  const levels = [0, 0.2, 0.38, 0.54, 0.68, 0.8];
  return (
    <g stroke="currentColor" strokeWidth={1.3 * s} fill="none" opacity={opacity} strokeLinecap="round">
      <polyline points={`${lx(0)},${yy(0)} ${x - T},${yy(1)} ${x},${yy(1.08)} ${x + T},${yy(1)} ${rx(0)},${yy(0)}`} />
      {levels.slice(0, -1).map((t, i) => {
        const t2 = levels[i + 1];
        return (
          <g key={t} strokeWidth={0.8 * s}>
            <line x1={lx(t)} y1={yy(t)} x2={rx(t2)} y2={yy(t2)} />
            <line x1={rx(t)} y1={yy(t)} x2={lx(t2)} y2={yy(t2)} />
            <line x1={lx(t2)} y1={yy(t2)} x2={rx(t2)} y2={yy(t2)} />
          </g>
        );
      })}
      {/* แขนรับสาย + ลูกถ้วย */}
      {[0.84, 0.97].map((t, i) => {
        const w = (i === 0 ? 30 : 22) * s;
        return (
          <g key={t}>
            <polyline points={`${x - w},${yy(t)} ${x + w},${yy(t)}`} />
            <polyline points={`${x - w},${yy(t)} ${lx(t - 0.06)},${yy(t - 0.06)}`} strokeWidth={0.8 * s} />
            <polyline points={`${x + w},${yy(t)} ${rx(t - 0.06)},${yy(t - 0.06)}`} strokeWidth={0.8 * s} />
            {[-w + 2 * s, w - 2 * s].map((dx) => (
              <line key={dx} x1={x + dx} y1={yy(t)} x2={x + dx} y2={yy(t) + 7 * s} strokeWidth={1.6 * s} />
            ))}
          </g>
        );
      })}
    </g>
  );
}

function FlowLine({ id, d, active, color, reverse, reduce }: { id: string; d: string; active: boolean; color: string; reverse: boolean; reduce: boolean }) {
  return (
    <g>
      <path d={d} fill="none" strokeWidth={5} strokeLinecap="round" className="stroke-gray-200/80 dark:stroke-white/10" />
      {active && (
        <>
          <path d={d} fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" className="solar-flow" style={reverse ? { animationDirection: 'reverse' } : undefined} />
          {!reduce &&
            [0, 0.5].map((begin) => (
              <circle key={begin} r={3.5} fill={color} filter="url(#flow-glow)">
                <animateMotion
                  dur="2.2s"
                  begin={`${begin * 2.2}s`}
                  repeatCount="indefinite"
                  path={d}
                  keyPoints={reverse ? '1;0' : '0;1'}
                  keyTimes="0;1"
                  calcMode="linear"
                />
              </circle>
            ))}
        </>
      )}
      <title>{id}</title>
    </g>
  );
}

function PowerFlow({ u, l, live }: { u: PointConfig; l: PointLatest | undefined; live: boolean }) {
  const { t } = useTranslation();
  const reduce = useReducedMotion();
  const pv = valueOf(l, 'kw');
  const grid = valueOf(l, 'grid_kw');
  const load = valueOf(l, 'load_kw') ?? (pv !== null && grid !== null ? Math.max(0, pv + grid) : null);
  const hasGrid = u.fields.some((f) => f.key === 'grid_kw' && f.enabled);
  const exporting = grid !== null && grid < -0.05;
  return (
    <div className="relative mt-4 flex flex-1 flex-col justify-center">
      <style>{FLOW_CSS}</style>
      <div className="relative">
        <svg viewBox="0 0 600 380" className="h-auto w-full text-slate-500 dark:text-slate-400" role="img" aria-label={t('solar_plant.flow_aria')}>
          <defs>
            <radialGradient id="solar-shadow">
              <stop offset="0%" stopColor="#0f172a" stopOpacity={0.22} />
              <stop offset="100%" stopColor="#0f172a" stopOpacity={0} />
            </radialGradient>
            <linearGradient id="fac-left" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#e5e7eb" />
              <stop offset="100%" stopColor="#cbd5e1" />
            </linearGradient>
            <linearGradient id="fac-right" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#9ca3af" />
              <stop offset="100%" stopColor="#6b7280" />
            </linearGradient>
            <linearGradient id="fac-glass" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#334155" />
              <stop offset="60%" stopColor="#1e293b" />
              <stop offset="100%" stopColor="#475569" />
            </linearGradient>
            <linearGradient id="pv-cell" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#1e3a8a" />
              <stop offset="55%" stopColor="#1d4ed8" />
              <stop offset="100%" stopColor="#172554" />
            </linearGradient>
            <filter id="flow-glow" x="-100%" y="-100%" width="300%" height="300%">
              <feGaussianBlur stdDeviation="2.2" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* พื้น */}
          <polygon points="300,92 572,240 300,378 28,240" className="fill-gray-50 stroke-gray-100 dark:fill-white/[0.02] dark:stroke-white/5" />

          <FlowLine
            id="grid-load"
            d={FLOW_PATHS.grid}
            active={live && grid !== null && Math.abs(grid) > 0.05}
            color={exporting ? FLOW_GRID.export : FLOW_GRID.import}
            reverse={exporting}
            reduce={reduce}
          />
          <FlowLine id="pv-load" d={FLOW_PATHS.pv} active={live && (pv ?? 0) > 0.05} color={C.pv} reverse={false} reduce={reduce} />
          <FlowLine id="pv-grid" d={FLOW_PATHS.pvgrid} active={live && exporting} color={C.pv} reverse={false} reduce={reduce} />

          {/* เสาส่ง (หลัง → หน้า) */}
          <ellipse cx={140} cy={318} rx={50} ry={14} fill="url(#solar-shadow)" />
          <Pylon x={156} y={300} s={0.82} opacity={0.6} />
          <Pylon x={128} y={318} />
          <IsoFactory ox={318} oy={86} />
          <IsoSolarArray ox={470} oy={228} />
        </svg>

        <FlowLabel style={{ left: '50%', top: '0%', transform: 'translateX(-50%)' }} value={load} label={t('solar_plant.flow.load')} />
        <FlowLabel style={{ left: '0%', top: '30%' }} value={hasGrid ? grid : null} label={exporting ? t('solar_plant.flow.to_grid') : t('solar_plant.flow.from_grid')} abs />
        <FlowLabel style={{ right: '0%', top: '38%' }} value={pv} label={t('solar_plant.flow.pv')} align="right" />
        <span className="absolute left-[14%] top-[88%] text-xs font-semibold text-gray-500 dark:text-gray-400">{t('solar_plant.node.grid')}</span>
        <span className="absolute left-[54%] top-[44%] text-xs font-semibold text-gray-500 dark:text-gray-400">{t('solar_plant.node.load')}</span>
        <span className="absolute right-[6%] top-[80%] text-xs font-semibold text-gray-500 dark:text-gray-400">PV</span>
        {/* แผง PV ในผัง 3D กดได้ → หน้า Monitoring (อินเวอร์เตอร์ / สตริง PV) เหมือนกดไอคอน PV ใน FusionSolar */}
        <Link
          to={solarMonitoringPath(u.id)}
          aria-label={t('solar_mon.flow_pv_link')}
          title={t('solar_mon.flow_pv_link')}
          className="absolute right-[1%] top-[48%] h-[42%] w-[30%] rounded-2xl ring-brand-500/60 transition hover:bg-brand-500/5 hover:ring-2 focus-visible:outline-none focus-visible:ring-2"
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${live ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-gray-100 text-gray-500 dark:bg-white/5 dark:text-gray-400'}`}>
          <span className={`h-2 w-2 rounded-full ${live ? 'animate-pulse bg-emerald-500' : 'bg-gray-400'}`} />
          {live ? t('solar_plant.live') : t('points.status.stale')}
        </span>
        {/* เมนูของผัง 3D */}
        <nav className="flex flex-wrap items-center gap-1.5" aria-label={t('solar_mon.flow_menu')}>
          <Link
            to={solarMonitoringPath(u.id)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 shadow-sm hover:border-brand-500 hover:text-brand-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:text-brand-400"
          >
            <Activity className="h-3.5 w-3.5" />
            {t('solar_mon.menu_monitoring')}
          </Link>
        </nav>
      </div>
    </div>
  );
}

/** ค่า + เส้นคั่น + คำอธิบาย (แบบเดียวกับ FusionSolar) */
function FlowLabel({ value, label, style, align = 'left', abs = false }: { value: number | null; label: string; style: CSSProperties; align?: 'left' | 'right'; abs?: boolean }) {
  return (
    <div className={`absolute flex items-center gap-2 ${align === 'right' ? 'flex-row-reverse text-right' : ''}`} style={style}>
      <div className="whitespace-nowrap text-base font-black tabular-nums text-gray-900 sm:text-lg dark:text-white">
        {fmtNum(value === null ? null : abs ? Math.abs(value) : value, 2)}
        <span className="ml-0.5 text-[11px] font-semibold text-gray-400">kW</span>
      </div>
      <span className="h-7 w-px bg-gray-300 dark:bg-gray-700" />
      <div className="max-w-[7rem] text-[11px] leading-tight text-gray-500 dark:text-gray-400">{label}</div>
    </div>
  );
}

// ---------------------------------------------------------------- สิ่งแวดล้อม
export function EnvBenefits({ kwh, className = '', onBoxHeight }: { kwh: number | null; className?: string; onBoxHeight?: (h: number) => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = boxRef.current;
    if (!el || !onBoxHeight) return;
    const ro = new ResizeObserver(() => onBoxHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [onBoxHeight]);
  const { t } = useTranslation();
  const co2 = kwh === null ? null : kwh * CO2_KG_PER_KWH;
  const items = [
    {
      icon: <Factory className="h-7 w-7" />,
      value: kwh === null ? null : (kwh * COAL_KG_PER_KWH) / 1000,
      unit: t('solar_plant.env.tons'),
      label: t('solar_plant.env.coal'),
      dp: 2,
    },
    {
      icon: <Leaf className="h-7 w-7" />,
      value: co2 === null ? null : co2 / 1000,
      unit: t('solar_plant.env.tons'),
      label: t('solar_plant.env.co2'),
      dp: 2,
    },
    { icon: <TreePine className="h-7 w-7" />, value: co2 === null ? null : co2 / TREE_KG_CO2, unit: '', label: t('solar_plant.env.trees'), dp: 0 },
  ];
  return (
    <section className={`flex flex-col rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03] ${className}`}>
      <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-gray-900 dark:text-white">
        <Leaf className="h-4 w-4 text-gray-400" />
        {t('solar_plant.env.title')}
      </h2>
      <div className="grid flex-1 grid-cols-1 content-center gap-4 sm:grid-cols-3">
        {items.map((x) => (
          <div key={x.label} ref={x === items[0] ? boxRef : undefined} className="flex flex-col items-center rounded-2xl bg-emerald-50/60 px-4 py-6 text-center dark:bg-emerald-500/[0.06]">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600 ring-8 ring-emerald-500/5 dark:text-emerald-400">{x.icon}</span>
            <div className="mt-4 text-3xl font-black tabular-nums text-gray-900 dark:text-white">
              {fmtNum(x.value, x.dp)}
              {x.unit && <span className="ml-1 text-xs font-semibold text-gray-400">{x.unit}</span>}
            </div>
            <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">{x.label}</div>
          </div>
        ))}
      </div>
      <p className="mt-4 text-[11px] text-gray-400 dark:text-gray-500">{t('solar_plant.env.note')}</p>
    </section>
  );
}

// ---------------------------------------------------------------- ตัวเลือกช่วงเวลา
function PeriodTabs({ value, options, onChange }: { value: Period; options: Period[]; onChange: (p: Period) => void }) {
  const { t } = useTranslation();
  return (
    <div className="inline-flex rounded-lg border border-gray-200 p-0.5 dark:border-gray-700" role="tablist">
      {options.map((p) => (
        <button
          key={p}
          type="button"
          role="tab"
          aria-selected={value === p}
          onClick={() => onChange(p)}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
            value === p ? 'bg-brand-500 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5'
          }`}
        >
          {t(`solar_plant.period.${p}`)}
        </button>
      ))}
    </div>
  );
}

function DateNav({ period, start, onChange }: { period: Period; start: Date; onChange: (d: Date) => void }) {
  const { t } = useTranslation();
  if (period === 'lifetime') return null;
  const next = shift(start, period, 1);
  const canNext = next.getTime() <= Date.now();
  return (
    <div className="inline-flex items-center rounded-lg border border-gray-200 dark:border-gray-700">
      <button
        type="button"
        aria-label={t('solar_plant.prev')}
        onClick={() => onChange(shift(start, period, -1))}
        className="rounded-l-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-white/5"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      {/* ปฏิทินของระบบ (ไทย/อังกฤษตามภาษา, ปี ค.ศ.) — วัน / เดือน / ปี ตามช่วงที่เลือก */}
      <DateField
        variant="compact"
        mode={period}
        className={period === 'year' ? 'w-20' : period === 'month' ? 'w-36' : 'w-32'}
        value={start}
        max={new Date()}
        onChange={(d) => onChange(startOf(d, period))}
        aria-label={t(`solar_plant.period.${period}`)}
      />
      <button
        type="button"
        aria-label={t('solar_plant.next')}
        disabled={!canNext}
        onClick={() => onChange(next)}
        className="rounded-r-lg p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-30 dark:hover:bg-white/5"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

export function useChartBase(): (o: ApexOptions) => ApexOptions {
  const { theme } = useTheme();
  const dark = theme === 'dark';
  return useCallback(
    (o: ApexOptions): ApexOptions => ({
      ...o,
      chart: {
        toolbar: { show: false },
        zoom: { enabled: false },
        fontFamily: 'inherit',
        background: 'transparent',
        animations: { enabled: false },
        ...o.chart,
      },
      theme: { mode: dark ? 'dark' : 'light' },
      grid: { borderColor: dark ? '#344054' : '#f1f5f9', strokeDashArray: 4, ...o.grid },
      dataLabels: { enabled: false },
      legend: { position: 'bottom', horizontalAlign: 'center', fontSize: '12px', markers: { size: 5 }, itemMargin: { horizontal: 10, vertical: 2 }, ...o.legend },
    }),
    [dark]
  );
}

const bucketLabel = (iso: string, p: Period, lang: string) => {
  const d = new Date(iso);
  const loc = lang === 'en' ? 'en-GB' : 'th-TH';
  if (p === 'month') return pad(d.getDate());
  if (p === 'year') return d.toLocaleDateString(loc, { month: 'short' });
  return String(d.getFullYear());
};

/** แถบสัดส่วน 2 ส่วน (เหมือน "PV yield" / "Consumed by appliances" ของ FusionSolar) */
function SplitBar({
  title,
  total,
  a,
  b,
}: {
  title: string;
  total: number | null;
  a: { label: string; v: number | null; color: string };
  b: { label: string; v: number | null; color: string };
}) {
  const sum = (a.v ?? 0) + (b.v ?? 0);
  const pa = sum > 0 ? ((a.v ?? 0) / sum) * 100 : null;
  return (
    <div className="min-w-0">
      <div className="text-sm text-gray-700 dark:text-gray-300">
        {title}: <span className="font-bold text-gray-900 dark:text-white">{fmtNum(total, 2)}</span>{' '}
        <span className="text-xs text-gray-400">kWh</span>
      </div>
      <div className="mt-1 flex justify-between text-[11px] tabular-nums text-gray-400">
        <span>{pa === null ? '—' : `${pa.toFixed(2)}%`}</span>
        <span>{pa === null ? '—' : `${(100 - pa).toFixed(2)}%`}</span>
      </div>
      <div className="mt-0.5 flex h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
        {pa !== null && (
          <>
            <div style={{ width: `${pa}%`, background: a.color }} />
            <div style={{ width: `${100 - pa}%`, background: b.color }} />
          </>
        )}
      </div>
      <div className="mt-1 flex justify-between gap-2 text-[11px] text-gray-500 dark:text-gray-400">
        <span>
          {a.label}:{' '}
          <span className="tabular-nums" style={{ color: a.color }}>
            {fmtNum(a.v, 2)}
          </span>{' '}
          kWh
        </span>
        <span className="text-right">
          {b.label}:{' '}
          <span className="tabular-nums" style={{ color: b.color }}>
            {fmtNum(b.v, 2)}
          </span>{' '}
          kWh
        </span>
      </div>
    </div>
  );
}

/** legend แบบกดซ่อน/แสดงเส้นได้ (แทน legend ของ ApexCharts) */
export function ToggleLegend({ chartId, items }: { chartId: string; items: { name: string; color: string }[] }) {
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const toggle = (name: string) => {
    try {
      ApexCharts.exec(chartId, 'toggleSeries', name);
    } catch {
      return;
    }
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(name)) n.delete(name);
      else n.add(name);
      return n;
    });
  };
  return (
    <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
      {items.map((x) => (
        <button
          key={x.name}
          type="button"
          aria-pressed={!hidden.has(x.name)}
          onClick={() => toggle(x.name)}
          className={`inline-flex items-center gap-1.5 rounded px-1 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${hidden.has(x.name) ? 'text-gray-300 dark:text-gray-600' : 'text-gray-600 dark:text-gray-300'}`}
        >
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: hidden.has(x.name) ? '#d1d5db' : x.color }} />
          {x.name}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- แนวโน้มพลังงาน
function EnergyTrend({ u, className = '' }: { u: PointConfig; className?: string }) {
  const { t, i18n } = useTranslation();
  const base = useChartBase();
  const { theme } = useTheme();
  const [boxRef, boxH] = useBoxHeight<HTMLDivElement>(220);
  const [period, setPeriod] = useState<Period>('day');
  const [start, setStart] = useState(() => startOf(new Date(), 'day'));
  const changePeriod = (p: Period) => {
    setPeriod(p);
    setStart(startOf(new Date(), p));
  };
  const on = (k: string) => u.fields.some((f) => f.key === k && f.enabled);
  const end = useMemo(() => endOf(start, period), [start, period]);
  const hasIrr = on('irradiance');

  // ยอดพลังงานของช่วง (วัน / เดือน / ปี): ขอย้อนไป 1 ช่วงย่อยเพื่อหาผลต่างของมิเตอร์ช่วงแรก
  const energyMetrics = useMemo(
    () =>
      ['kwh_total', 'kwh_today', 'kw', 'grid_import_kwh', 'grid_export_kwh', 'grid_import_today', 'grid_export_today', 'grid_kw']
        .filter(on)
        .map((metric) => ({ id: u.id, metric })),
    [u.id, u.fields] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const sub = PERIOD_AGG[period];
  const prevStart = useMemo(() => {
    const x = new Date(start);
    if (sub === '1d') x.setDate(x.getDate() - 1);
    else if (sub === '1mo') x.setMonth(x.getMonth() - 1, 1);
    else x.setFullYear(x.getFullYear() - 1, 0, 1);
    return x;
  }, [start, sub]);
  const { data: eData, loading } = useRangeHistory(energyMetrics, sub, prevStart, end);
  const rows = useMemo(() => energyRows(eData, end, period), [eData, end, period]);

  // กราฟกำลัง (รายวัน ทุก 5 นาที)
  const powerMetrics = useMemo(
    () => (period === 'day' ? ['kw', 'grid_kw', 'load_kw', ...(hasIrr ? ['irradiance'] : [])].map((metric) => ({ id: u.id, metric })) : []),
    [period, u.id, hasIrr]
  );
  const { data: pData } = useRangeHistory(powerMetrics, '5m', start, end);

  const totals = {
    pv: rows ? sumOf(rows.pv) : null,
    imp: rows ? sumOf(rows.imp) : null,
    exp: rows ? sumOf(rows.exp) : null,
    load: rows ? sumOf(rows.load) : null,
  };
  const selfUse = totals.pv === null ? null : Math.max(0, totals.pv - (totals.exp ?? 0));

  const chart = useMemo(() => {
    if (period === 'day') {
      const b = pData?.buckets ?? [];
      const avg = (m: string) => (seriesOf(pData, m)?.avg ?? []).map((x) => (x === null ? null : Number(x.toFixed(2))));
      const kw = avg('kw');
      const grid = avg('grid_kw');
      let load = avg('load_kw');
      if (!load.some((x) => x !== null) && kw.length && grid.length)
        load = kw.map((p, i) => (p === null || grid[i] === null ? null : Math.max(0, p + (grid[i] as number))));
      const series: ApexAxisChartSeries = [
        { name: t('solar_plant.series.pv'), type: 'area', data: b.map((x, i) => ({ x: new Date(x).getTime(), y: kw[i] ?? null })) },
        { name: t('solar_plant.series.grid'), type: 'line', data: b.map((x, i) => ({ x: new Date(x).getTime(), y: grid[i] ?? null })) },
        // ใช้ไฟ = ค่าลบ (แบบเดียวกับ FusionSolar: ผลิต/รับเข้าอยู่บนแกน ใช้ออกอยู่ใต้แกน)
        {
          name: t('solar_plant.series.load'),
          type: 'line',
          data: b.map((x, i) => ({ x: new Date(x).getTime(), y: load[i] === null || load[i] === undefined ? null : -(load[i] as number) })),
        },
      ];
      const colors = [C.pv, C.grid, C.load];
      const yaxis: ApexYAxis[] = [
        {
          seriesName: [t('solar_plant.series.pv'), t('solar_plant.series.grid'), t('solar_plant.series.load')],
          title: { text: 'kW' },
          labels: { formatter: (x) => fmtNum(x, 0) },
        },
      ];
      if (hasIrr) {
        const irr = avg('irradiance');
        series.push({
          name: t('solar_plant.series.irradiance'),
          type: 'line',
          data: b.map((x, i) => ({ x: new Date(x).getTime(), y: irr[i] ?? null })),
        });
        colors.push(C.irr);
        yaxis.push({
          seriesName: t('solar_plant.series.irradiance'),
          opposite: true,
          title: { text: 'W/m²' },
          labels: { formatter: (x) => fmtNum(x, 0) },
        });
      }
      const options = base({
        chart: { type: 'line', id: `solar-day-${u.id}` },
        // legend ของ ApexCharts จัดเรียงผิด (ซ้อนแนวตั้ง) เมื่อมีแกน y 2 แกน — ใช้ legend ของเราเองด้านล่าง
        legend: { show: false },
        colors,
        stroke: { width: [2, 1.5, 2, 1.5], curve: 'smooth', dashArray: [0, 0, 0, 4] },
        fill: { type: ['gradient', 'solid', 'solid', 'solid'], gradient: { opacityFrom: 0.35, opacityTo: 0.05 } },
        xaxis: { type: 'datetime', min: start.getTime(), max: end.getTime(), labels: { datetimeUTC: false, format: 'HH:mm' } },
        yaxis,
        tooltip: {
          shared: true,
          x: { format: 'HH:mm' },
          y: {
            formatter: (x, o) =>
              x === null || x === undefined ? '—' : o?.seriesIndex === 3 ? `${fmtNum(x, 0)} W/m²` : `${fmtNum(Math.abs(x), 2)} kW`,
          },
        },
        annotations: { yaxis: [{ y: 0, borderColor: theme === 'dark' ? '#4b5563' : '#cbd5e1' }] },
        noData: { text: t('points.no_history') },
      });
      return { type: 'line' as const, series, options };
    }
    const labels = (rows?.labels ?? []).map((x) => bucketLabel(x, period, i18n.language));
    const r2 = (a: (number | null)[]) => a.map((x) => (x === null ? null : Number(x.toFixed(2))));
    const series: ApexAxisChartSeries = [
      { name: t('solar_plant.series.pv_yield'), data: r2(rows?.pv ?? []) },
      { name: t('solar_plant.series.grid_supply'), data: r2(rows?.imp ?? []) },
      { name: t('solar_plant.series.consumed'), data: r2(rows?.load ?? []) },
    ];
    const options = base({
      chart: { type: 'bar', id: `solar-${period}-${u.id}` },
      colors: [C.pv, C.grid, C.load],
      plotOptions: { bar: { columnWidth: '70%', borderRadius: 2 } },
      xaxis: { categories: labels },
      yaxis: { title: { text: 'kWh' }, labels: { formatter: (x) => fmtNum(x, 0) } },
      tooltip: { shared: true, intersect: false, y: { formatter: (x) => (x === null || x === undefined ? '—' : `${fmtNum(x, 2)} kWh`) } },
      noData: { text: t('points.no_history') },
    });
    return { type: 'bar' as const, series, options };
  }, [period, pData, rows, start, end, hasIrr, base, t, i18n.language, theme, u.id]);

  return (
    <section className={`flex flex-col rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03] ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-bold text-gray-900 dark:text-white">
          <TrendingUp className="h-4 w-4 text-gray-400" />
          {t('solar_plant.energy_trend')}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodTabs value={period} options={['day', 'month', 'year', 'lifetime']} onChange={changePeriod} />
          <DateNav period={period} start={start} onChange={setStart} />
        </div>
      </div>
      <div className="mt-4 grid gap-5 sm:grid-cols-2">
        <SplitBar
          title={t('solar_plant.pv_yield')}
          total={totals.pv}
          a={{ label: t('solar_plant.self_consumed'), v: selfUse, color: C.pv }}
          b={{ label: t('solar_plant.fed_to_grid'), v: totals.exp, color: '#16a34a80' }}
        />
        <SplitBar
          title={t('solar_plant.consumed')}
          total={totals.load}
          a={{ label: t('solar_plant.from_pv'), v: selfUse, color: C.load }}
          b={{ label: t('solar_plant.from_grid'), v: totals.imp, color: '#fdba74' }}
        />
      </div>
      <div ref={boxRef} className="relative mt-3 min-h-[220px] flex-1">
        {loading && !eData && (
          <div className="absolute inset-0 z-10 flex items-center justify-center text-xs text-gray-400">{t('points.loading')}</div>
        )}
        <div className="absolute inset-0">
          <Chart key={`${period}-${theme}`} type={chart.type} height={boxH - 12} series={chart.series} options={chart.options} />
        </div>
      </div>
      {period === 'day' && <ToggleLegend chartId={`solar-day-${u.id}`} items={chart.series.map((x, i) => ({ name: x.name ?? '', color: [C.pv, C.grid, C.load, C.irr][i] }))} />}
    </section>
  );
}

// ---------------------------------------------------------------- แนวโน้มรายได้
function RevenueTrend({ u, tariff, className = '' }: { u: PointConfig; tariff: number; className?: string }) {
  const { t, i18n } = useTranslation();
  const base = useChartBase();
  const { theme } = useTheme();
  const [boxRef, boxH] = useBoxHeight<HTMLDivElement>(170);
  const [period, setPeriod] = useState<Period>('month');
  const [start, setStart] = useState(() => startOf(new Date(), 'month'));
  const changePeriod = (p: Period) => {
    setPeriod(p);
    setStart(startOf(new Date(), p));
  };
  const on = (k: string) => u.fields.some((f) => f.key === k && f.enabled);
  const end = useMemo(() => endOf(start, period), [start, period]);
  const metrics = useMemo(() => ['kwh_total', 'kwh_today', 'kw'].filter(on).map((metric) => ({ id: u.id, metric })), [u.id, u.fields]); // eslint-disable-line react-hooks/exhaustive-deps
  const sub = PERIOD_AGG[period];
  const prevStart = useMemo(() => {
    const x = new Date(start);
    if (sub === '1d') x.setDate(x.getDate() - 1);
    else if (sub === '1mo') x.setMonth(x.getMonth() - 1, 1);
    else x.setFullYear(x.getFullYear() - 1, 0, 1);
    return x;
  }, [start, sub]);
  const { data } = useRangeHistory(tariff > 0 ? metrics : [], sub, prevStart, end);
  const rows = useMemo(() => energyRows(data, end, period), [data, end, period]);
  const revenue = (rows?.pv ?? []).map((x) => (x === null ? null : Number((x * tariff).toFixed(2))));
  const total = sumOf(revenue);
  const options = base({
    chart: { type: 'bar', id: `solar-rev-${u.id}` },
    colors: [C.revenue],
    plotOptions: { bar: { columnWidth: '60%', borderRadius: 2 } },
    xaxis: { categories: (rows?.labels ?? []).map((x) => bucketLabel(x, period, i18n.language)) },
    yaxis: { title: { text: '฿' }, labels: { formatter: (x) => (x >= 1000 ? `${fmtNum(x / 1000, 1)}k` : fmtNum(x, 0)) } },
    tooltip: { y: { formatter: (x) => (x === null || x === undefined ? '—' : `${fmtNum(x, 2)} ฿`) } },
    noData: { text: t('points.no_history') },
  });
  const fmtTotal = total === null ? '—' : total >= 1000 ? `${fmtNum(total / 1000, 2)}K` : fmtNum(total, 2);
  return (
    <section className={`flex flex-col rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03] ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-bold text-gray-900 dark:text-white">
          <BarChart3 className="h-4 w-4 text-gray-400" />
          {t('solar_plant.revenue_trend')}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodTabs value={period} options={['month', 'year', 'lifetime']} onChange={changePeriod} />
          <DateNav period={period} start={start} onChange={setStart} />
        </div>
      </div>
      {tariff > 0 ? (
        <>
          <div className="mt-3 text-sm text-gray-600 dark:text-gray-300">
            {t('solar_plant.total_revenue')} <span className="text-lg font-black tabular-nums text-gray-900 dark:text-white">{fmtTotal}</span>{' '}
            <span className="text-xs text-gray-400">฿</span>
            <span className="ml-2 text-xs text-gray-400">({fmtNum(tariff, 2)} ฿/kWh)</span>
          </div>
          <div ref={boxRef} className="relative min-h-[170px] flex-1">
            <div className="absolute inset-0">
              <Chart key={`${period}-${theme}`} type="bar" height={boxH - 12} series={[{ name: t('solar_plant.series.revenue'), data: revenue }]} options={options} />
            </div>
          </div>
        </>
      ) : (
        <div className="mt-4 flex flex-1 items-center justify-center rounded-xl border border-dashed border-gray-300 px-4 py-10 text-center text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
          {t('solar_plant.no_tariff')}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- อินเวอร์เตอร์ (key inv<n>_*)
function Inverters({ u, l, cardHeight }: { u: PointConfig; l: PointLatest | undefined; cardHeight?: number | null }) {
  const { t } = useTranslation();
  const ids = useMemo(() => {
    const s = new Set<number>();
    for (const f of u.fields) {
      const m = /^inv(\d+)_/.exec(f.key);
      if (m && f.enabled) s.add(Number(m[1]));
    }
    return [...s].sort((a, b) => a - b);
  }, [u.fields]);
  if (!ids.length) return null;
  const v = (k: string) => valueOf(l, k);
  return (
    <section className="flex flex-col rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03]">
      <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-gray-900 dark:text-white">
        <Cpu className="h-4 w-4 text-gray-400" />
        {t('solar_plant.inverters')}
      </h2>
      <div className="grid flex-1 grid-cols-1 content-start gap-4 sm:grid-cols-2 2xl:grid-cols-3">
        {ids.map((n) => {
          const kw = v(`inv${n}_kw`);
          const fault = v(`inv${n}_fault`);
          const code = v(`inv${n}_status`);
          // Huawei DEVICE_STATUS: 0x0200–0x02FF = เชื่อมกริด (กำลังผลิต), 0xA000 = Standby (ไม่มีแสง)
          const onGrid = code !== null && code >= 0x200 && code <= 0x2ff;
          const tone: Tone = fault ? 'error' : kw !== null && kw > 0 ? 'ok' : onGrid ? 'ok' : 'idle';
          const label = fault
            ? t('solar_plant.inv.fault')
            : kw !== null && kw > 0
              ? t('solar_plant.inv.producing')
              : code === 0xa000
                ? t('solar_plant.inv.standby')
                : code !== null
                  ? `0x${code.toString(16).toUpperCase().padStart(4, '0')}`
                  : '—';
          return (
            <div
              key={n}
              className="flex flex-col justify-between overflow-hidden rounded-2xl border border-gray-200 p-4 dark:border-gray-700"
              style={cardHeight ? { height: cardHeight } : undefined}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">{t('solar_plant.inv.name', { n })}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${toneBadgeCls[tone]}`}>{label}</span>
              </div>
              <div className="mt-2 text-2xl font-black tabular-nums text-gray-900 dark:text-white">
                {fmtNum(kw, 2)}
                <span className="ml-1 text-xs font-semibold text-gray-400">kW</span>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                <dt className="text-gray-500 dark:text-gray-400">{t('solar_plant.inv.today')}</dt>
                <dd className="text-right tabular-nums text-gray-800 dark:text-gray-100">{fmtNum(v(`inv${n}_kwh_today`), 2)} kWh</dd>
                <dt className="text-gray-500 dark:text-gray-400">{t('solar_plant.inv.temp')}</dt>
                <dd className="text-right tabular-nums text-gray-800 dark:text-gray-100">{fmtNum(v(`inv${n}_temp`), 1)} °C</dd>
              </dl>
            </div>
          );
        })}
      </div>
    </section>
  );
}
