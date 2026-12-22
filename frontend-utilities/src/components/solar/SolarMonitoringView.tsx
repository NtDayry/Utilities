import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import Chart from '../common/charts/ApexChart';
import type { ApexOptions } from 'apexcharts';
import { Activity, ArrowLeft, ChevronLeft, ChevronRight, Cpu, Gauge, Grid3x3, MapPin, PanelsTopLeft, Sun, Zap } from 'lucide-react';
import PageMeta from '@/components/common/page/PageMeta';
import PageHero from '@/components/common/page/PageHero';
import BackNav from '@/components/common/navigation/BackNav';
import DateField, { useDateLocale, useDateText } from '@/components/form/DateField';
import { format } from 'date-fns';
import { toneBadgeCls, type Tone } from '@/components/common/widgets/StatusWidgets';
import { ToggleLegend, useChartBase, useRangeHistory } from '@/components/solar/SolarPlantView';
import { usePointsLatest } from '@/hooks/usePoints';
import { getHistoryAggregate } from '@/api/utilities/utilitiesApi';
import { FREE_SYSTEMS, solarUnitPath } from '@/lib/points/freeSystems';
import { inverterStringKwp, isConnected, pointLocation, pointName, solarCapacityKwp, solarInverterIds } from '@/lib/points/model';
import { isLive, valueOf } from '@/lib/points/wastewater';
import { fmtNum } from '@/utils/format';
import type { HistoryAggregate, PointConfig, PointLatest } from '@/types/point.types';

/**
 * Monitoring ของจุดโซลาร์เซลล์ (/solar/units/:unitKey/monitoring) — แบบหน้า Monitoring → PV ของ Huawei FusionSolar
 *   KPI ทั้งโรง · รายการอินเวอร์เตอร์ (เลือกได้) · ค่าจริงของอินเวอร์เตอร์ (AC / DC / ประสิทธิภาพ) · สตริง PV ตาม MPPT
 *   กราฟกำลังอินเวอร์เตอร์ / กระแสสตริงรายวัน (ข้อมูลในฐานข้อมูล ทุก 5 นาที)
 * ค่าทั้งหมดจาก backend — ไม่มีข้อมูลจำลอง
 *
 * key (ชุด register Huawei SmartLogger 3000): inv<n>_kw / _dc_kw / _kwh_today / _kwh_total / _temp / _status / _fault / _rated_kw
 *   _eff / _pf / _v_ab / _v_bc / _v_ca / _a_l1.._a_l3 / _strings / _mppt / _pv<k>_v / _pv<k>_a
 */

const SERIES_COLORS = ['#22c55e', '#0ea5e9', '#f97316', '#a855f7', '#ef4444', '#14b8a6', '#eab308', '#6366f1'];
const IRR_COLOR = '#eab308';
// สตริงที่กระแสต่ำกว่าค่ากลางของสตริงอื่นในอินเวอร์เตอร์เดียวกันเกินเกณฑ์นี้ = ผิดปกติ (คำนวณเฉพาะตอนผลิตไฟ)
const LOW_RATIO = 0.7;
const MIN_ACTIVE_A = 0.5;
// สถานะการต่อสตริงแบบ FusionSolar: สตริงที่เคยมีกระแส ≥ MIN_ACTIVE_A ในช่วงนี้ = ต่ออยู่ (Normal แม้กลางคืน) ; ไม่เคยมีเลย = Disconnected
const PRESENCE_DAYS = 7;
const PRESENCE_REFRESH_MS = 30 * 60_000;
const MAX_SERIES_PER_REQ = 80; // ตาม backend /history/aggregate

type Health = 'producing' | 'standby' | 'fault' | 'offline' | 'unknown';
const HEALTH_TONE: Record<Health, Tone> = { producing: 'ok', standby: 'idle', fault: 'error', offline: 'idle', unknown: 'idle' };

type StringFlag = 'ok' | 'low' | 'lost' | 'disconnected';
const isBadFlag = (f: StringFlag | null) => f === 'low' || f === 'lost';

interface StringRow {
  k: number;
  v: number | null;
  a: number | null;
  kw: number | null;
  /** ok = ปกติ (เขียว) · low = กระแสต่ำกว่าสตริงอื่น (เหลือง) · lost = ไม่มีกระแสขณะสตริงอื่นผลิตไฟ (แดง) · disconnected = ไม่ได้ต่อสตริง (เทา) · null = ยังไม่รู้ */
  flag: StringFlag | null;
}
interface Inv {
  n: number;
  kw: number | null;
  rated: number | null;
  health: Health;
  code: number | null;
  strings: StringRow[];
  mppt: number;
}

const startOfDay = (d: Date) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};
const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function buildInverter(u: PointConfig, l: PointLatest | undefined, n: number, live: boolean, present: Set<string> | null): Inv {
  const v = (k: string) => valueOf(l, k);
  const on = (k: string) => u.fields.some((f) => f.key === k && f.enabled);
  const kw = v(`inv${n}_kw`);
  const fault = v(`inv${n}_fault`);
  const code = v(`inv${n}_status`);
  // Huawei DEVICE_STATUS: 0x0200–0x02FF = เชื่อมกริด, 0xA000 = Standby (ไม่มีแสง)
  const onGrid = code !== null && code >= 0x200 && code <= 0x2ff;
  const health: Health = !live ? 'offline' : fault ? 'fault' : (kw ?? 0) > 0 || onGrid ? 'producing' : code === 0xa000 ? 'standby' : code === null ? 'unknown' : 'standby';

  // สตริงที่มีจริง: ตามจำนวนที่อินเวอร์เตอร์แจ้ง (ถ้ามี) และเฉพาะ field ที่เปิดใช้
  const declared = v(`inv${n}_strings`);
  const ks: number[] = [];
  for (let k = 1; k <= 24; k++) {
    if (declared !== null && declared > 0 && k > declared) break;
    if (on(`inv${n}_pv${k}_v`) || on(`inv${n}_pv${k}_a`)) ks.push(k);
  }
  const rows: StringRow[] = ks.map((k) => {
    const sv = v(`inv${n}_pv${k}_v`);
    const sa = v(`inv${n}_pv${k}_a`);
    return { k, v: sv, a: sa, kw: sv !== null && sa !== null ? (sv * sa) / 1000 : null, flag: null };
  });
  // สถานะสตริงแบบ FusionSolar
  //   ต่ออยู่ = มีกระแสตอนนี้ หรือเคยมีกระแสในช่วง PRESENCE_DAYS วัน (present) — ไม่เคยมี = disconnected (เทา)
  //   ตอนผลิตไฟ: ไม่มีกระแส = lost (แดง), ต่ำกว่า LOW_RATIO ของค่ากลางสตริงอื่น = low (เหลือง), นอกนั้น ok (เขียว)
  //   ตอนไม่ผลิตไฟ (กลางคืน/standby): สตริงที่ต่ออยู่ = ok
  const active = rows.map((r) => r.a ?? 0).filter((a) => a >= MIN_ACTIVE_A);
  const med = median(active);
  const check = health === 'producing' && med !== null && active.length >= 2;
  for (const r of rows) {
    if (r.a === null) continue;
    const connected = r.a >= MIN_ACTIVE_A || !!present?.has(`inv${n}_pv${r.k}_a`);
    if (!connected) {
      r.flag = present ? 'disconnected' : null; // ประวัติยังไม่มา → ยังไม่ตัดสิน
      continue;
    }
    r.flag = !check ? 'ok' : r.a < MIN_ACTIVE_A * 0.2 ? 'lost' : r.a < med * LOW_RATIO ? 'low' : 'ok';
  }
  const mpptDeclared = v(`inv${n}_mppt`);
  return { n, kw, rated: v(`inv${n}_rated_kw`), health, code, strings: rows, mppt: mpptDeclared && mpptDeclared > 0 ? mpptDeclared : 0 };
}

/** สตริงที่เคยมีกระแส ≥ MIN_ACTIVE_A ในช่วง PRESENCE_DAYS วันที่ผ่านมา (key inv<n>_pv<k>_a) — null = กำลังโหลด/ดึงไม่ได้ */
function useStringPresence(u: PointConfig, ids: number[]): Set<string> | null {
  const keys = useMemo(() => {
    const on = new Set(u.fields.filter((f) => f.enabled).map((f) => f.key));
    const out: string[] = [];
    for (const n of ids) for (let k = 1; k <= 24; k++) if (on.has(`inv${n}_pv${k}_a`)) out.push(`inv${n}_pv${k}_a`);
    return out;
  }, [u.fields, ids]);
  const sig = `${u.id}|${keys.join(',')}`;
  const [state, setState] = useState<{ sig: string; set: Set<string> } | null>(null);
  useEffect(() => {
    if (!keys.length) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const run = () => {
      const stop = new Date();
      const start = addDays(startOfDay(stop), -PRESENCE_DAYS);
      const chunks: string[][] = [];
      for (let i = 0; i < keys.length; i += MAX_SERIES_PER_REQ) chunks.push(keys.slice(i, i + MAX_SERIES_PER_REQ));
      Promise.all(
        chunks.map((c) =>
          getHistoryAggregate({ domain: 'solar', series: c.map((metric) => ({ id: u.id, metric })), aggregate: '1d', start: start.toISOString(), stop: stop.toISOString() }),
        ),
      )
        .then((res) => {
          if (!alive) return;
          const set = new Set<string>();
          for (const r of res) for (const x of r.series) if (x.max.some((m) => m !== null && m >= MIN_ACTIVE_A)) set.add(x.metric);
          setState({ sig, set });
        })
        .catch((err) => console.warn('[solar] string presence failed:', err))
        .finally(() => {
          if (alive) timer = setTimeout(run, PRESENCE_REFRESH_MS);
        });
    };
    run();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
  return state && state.sig === sig ? state.set : null;
}

export default function SolarMonitoringView({ u }: { u: PointConfig }) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const def = FREE_SYSTEMS.solar;
  const latest = usePointsLatest('solar');
  const l = latest[u.id];
  const live = isLive(u, l);
  const name = pointName(u, isEn);
  const v = (k: string) => valueOf(l, k);
  const on = (k: string) => u.fields.some((f) => f.key === k && f.enabled);

  const ids = useMemo(() => solarInverterIds(u), [u]);
  const present = useStringPresence(u, ids);
  const invs = ids.map((n) => buildInverter(u, l, n, live, present));
  const [sel, setSel] = useState<number | null>(null);
  const [range, setRange] = useState<Range>(() => presetRange('day'));
  const cur = invs.find((x) => x.n === sel) ?? invs[0];

  const kwp = solarCapacityKwp(u, v('pv_kwp'));
  const rated = v('rated_kw');
  const kw = v('kw');
  const producing = invs.filter((x) => x.health === 'producing').length;
  const abnormal = invs.reduce((s, x) => s + x.strings.filter((r) => isBadFlag(r.flag)).length, 0);

  const status: { tone: Tone; label: string } = !isConnected(u)
    ? { tone: 'idle', label: t('points.status.not_connected') }
    : !l?.at
      ? { tone: 'warn', label: t('points.status.no_data') }
      : l.stale
        ? { tone: 'error', label: t('points.status.stale') }
        : { tone: 'ok', label: t('points.status.online') };

  return (
    <div className="space-y-6 pb-12">
      <PageMeta title={`${name} · Monitoring`} description={t('solar_mon.meta')} />
      <PageHero
        icon={<Sun className="h-5 w-5" />}
        iconCls={def.iconCls}
        title={name}
        subtitle={
          <span className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5" />
            {pointLocation(u, isEn) || '—'}
          </span>
        }
        actions={
          <Link
            to={solarUnitPath(u.id)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-gray-50 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:border-brand-500 hover:text-brand-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:text-brand-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t('solar_mon.back_detail')}
          </Link>
        }
        footer={
          <>
            <BackNav
              to={solarUnitPath(u.id)}
              label={t('solar_mon.back_detail')}
              crumbs={[{ label: t('navbar.solar_dashboard'), to: def.dashboard }, { label: name, to: solarUnitPath(u.id) }, { label: 'Monitoring' }]}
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

      {/* KPI ทั้งโรง */}
      <section className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-gray-200 bg-gray-200 shadow-sm sm:grid-cols-3 2xl:grid-cols-6 dark:border-gray-800 dark:bg-gray-800">
        <Kpi
          icon={<Zap className="h-4 w-4 text-green-500" />}
          label={t('solar_mon.kpi.ac_power')}
          value={fmtNum(kw, 2)}
          unit="kW"
          hint={kw !== null && rated ? t('solar_dash.of_rated', { pct: fmtNum((kw / rated) * 100, 0) }) : undefined}
        />
        <Kpi icon={<Activity className="h-4 w-4 text-sky-500" />} label={t('solar_mon.kpi.dc_power')} value={fmtNum(v('dc_kw'), 2)} unit="kW" />
        <Kpi
          icon={<PanelsTopLeft className="h-4 w-4 text-violet-500" />}
          label={t('solar_dash.capacity')}
          value={fmtNum(kwp, 2)}
          unit="kWp"
          hint={kwp === null ? t('solar_mon.kpi.capacity_unset') : undefined}
        />
        <Kpi icon={<Sun className="h-4 w-4 text-yellow-500" />} label={t('solar_plant.yield_today')} value={fmtNum(v('kwh_today'), 2)} unit="kWh" />
        <Kpi
          icon={<Gauge className="h-4 w-4 text-amber-500" />}
          label={t('solar_mon.kpi.irradiance')}
          value={on('irradiance') ? fmtNum(v('irradiance'), 0) : '—'}
          unit="W/m²"
          hint={on('panel_c') && v('panel_c') !== null ? `${t('solar_mon.kpi.panel_temp')} ${fmtNum(v('panel_c'), 1)} °C` : undefined}
        />
        <Kpi
          icon={<Cpu className="h-4 w-4 text-brand-500" />}
          label={t('solar_mon.kpi.inverters')}
          value={`${producing}/${invs.length}`}
          unit=""
          hint={abnormal > 0 ? t('solar_mon.kpi.abnormal_strings', { n: abnormal }) : t('solar_mon.kpi.producing')}
          warn={abnormal > 0}
        />
      </section>

      {!invs.length ? (
        <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-700">{t('solar_mon.no_inverters')}</p>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-4">
          {/* รายการอุปกรณ์ */}
          <section className="flex flex-col rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-white/[0.03]">
            <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-gray-900 dark:text-white">
              <Cpu className="h-4 w-4 text-gray-400" />
              {t('solar_plant.inverters')}
            </h2>
            <div className="flex flex-col gap-2" role="listbox" aria-label={t('solar_plant.inverters')}>
              {invs.map((x) => {
                const active = x.n === cur?.n;
                const bad = x.strings.filter((r) => isBadFlag(r.flag)).length;
                const pct = x.kw !== null && x.rated ? Math.min(100, Math.max(0, (x.kw / x.rated) * 100)) : null;
                return (
                  <button
                    key={x.n}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => setSel(x.n)}
                    className={`rounded-xl border p-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                      active
                        ? 'border-brand-500 bg-brand-50 dark:border-brand-500 dark:bg-brand-500/10'
                        : 'border-gray-200 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">{t('solar_plant.inv.name', { n: x.n })}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${toneBadgeCls[HEALTH_TONE[x.health]]}`}>{healthLabel(t, x)}</span>
                    </div>
                    <div className="mt-1.5 flex items-baseline justify-between gap-2">
                      <span className="text-lg font-black tabular-nums text-gray-900 dark:text-white">
                        {fmtNum(x.kw, 2)}
                        <span className="ml-1 text-[11px] font-semibold text-gray-400">kW</span>
                      </span>
                      <span className="text-[11px] text-gray-500 dark:text-gray-400">
                        {x.strings.length ? t('solar_mon.n_strings', { n: x.strings.length }) : ''}
                        {bad > 0 && <span className="ml-1 font-semibold text-warning-600 dark:text-warning-400">· {t('solar_mon.n_abnormal', { n: bad })}</span>}
                      </span>
                    </div>
                    {pct !== null && (
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
                        <div className="h-full rounded-full bg-green-500" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {cur && <InverterDetail u={u} l={l} inv={cur} className="xl:col-span-3" />}
        </div>
      )}

      {invs.length > 0 && (
        // การ์ดเดียว: ช่วงเวลา (ใช้ร่วมกัน) + กราฟ 2 ใบเป็นการ์ดย่อยด้านใน
        <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white">
              <Activity className="h-4 w-4 text-gray-400" />
              {t('solar_mon.range.title')}
              <span className="text-[11px] font-normal text-gray-400 dark:text-gray-500">{t('solar_mon.range.resolution', { r: t(`solar_mon.agg.${aggregateFor(dayCount(range))}`) })}</span>
            </span>
            <RangePicker value={range} onChange={setRange} />
          </div>
          {/* กราฟ 2 ใบคู่กัน ใบละครึ่งจอ (จอเล็กกว่า xl เรียงบน-ล่าง) */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <TrendCard u={u} kind="inverters" range={range} ids={ids} inv={cur?.n ?? ids[0]} strings={[]} />
            <TrendCard u={u} kind="strings" range={range} ids={ids} inv={cur?.n ?? ids[0]} strings={cur?.strings.map((r) => r.k) ?? []} />
          </div>
        </section>
      )}
    </div>
  );
}

function healthLabel(t: (k: string, o?: Record<string, unknown>) => string, x: Inv) {
  if (x.health === 'producing') return t('solar_plant.inv.producing');
  if (x.health === 'fault') return t('solar_plant.inv.fault');
  if (x.health === 'offline') return t('points.status.stale');
  if (x.code === 0xa000) return t('solar_plant.inv.standby');
  if (x.code !== null) return `0x${x.code.toString(16).toUpperCase().padStart(4, '0')}`;
  return '—';
}

function Kpi({ icon, label, value, unit, hint, warn }: { icon: ReactNode; label: string; value: string; unit: string; hint?: string; warn?: boolean }) {
  return (
    <div className="bg-white px-4 py-3.5 dark:bg-gray-900">
      <div className="flex items-center gap-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">
        {icon}
        {label}
      </div>
      <div className="mt-1 text-xl font-black tabular-nums text-gray-900 dark:text-white">
        {value}
        {unit && <span className="ml-1 text-xs font-semibold text-gray-400">{unit}</span>}
      </div>
      {hint && <div className={`mt-0.5 text-[11px] ${warn ? 'font-semibold text-warning-600 dark:text-warning-400' : 'text-gray-400 dark:text-gray-500'}`}>{hint}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- ค่าจริงของอินเวอร์เตอร์ที่เลือก + สตริง PV
function InverterDetail({ u, l, inv, className = '' }: { u: PointConfig; l: PointLatest | undefined; inv: Inv; className?: string }) {
  const { t } = useTranslation();
  const [view, setView] = useState<'mppt' | 'chart'>('mppt');
  const p = `inv${inv.n}_`;
  const strKwp = inverterStringKwp(u, inv.n);
  const v = (k: string) => valueOf(l, p + k);
  const on = (k: string) => u.fields.some((f) => f.key === p + k && f.enabled);
  const cell = (label: string, value: number | null, unit: string, dp = 2, key?: string) =>
    key && !on(key) ? null : (
      <div key={label} className="rounded-xl bg-gray-50 px-3 py-2.5 dark:bg-white/[0.04]">
        <div className="text-[11px] text-gray-500 dark:text-gray-400">{label}</div>
        <div className="mt-0.5 text-base font-bold tabular-nums text-gray-900 dark:text-white">
          {fmtNum(value, dp)}
          {unit && <span className="ml-1 text-[11px] font-semibold text-gray-400">{unit}</span>}
        </div>
      </div>
    );

  // กลุ่ม MPPT: สตริงแบ่งเท่า ๆ กันตามจำนวน MPPT (SUN2000-100KTL: 20 สตริง / 10 MPPT = 2 สตริงต่อ MPPT)
  const groups = useMemo(() => {
    const rows = inv.strings;
    if (!rows.length) return [];
    const declared = valueOf(l, `${p}strings`);
    const total = declared && declared > 0 ? declared : rows[rows.length - 1].k;
    const per = inv.mppt > 0 ? Math.max(1, Math.ceil(total / inv.mppt)) : 2;
    const out: { m: number; rows: StringRow[] }[] = [];
    for (const r of rows) {
      const m = Math.floor((r.k - 1) / per) + 1;
      let g = out.find((x) => x.m === m);
      if (!g) out.push((g = { m, rows: [] }));
      g.rows.push(r);
    }
    return out;
  }, [inv.strings, inv.mppt, l, p]);

  return (
    <section className={`flex flex-col gap-5 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03] ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-bold text-gray-900 dark:text-white">
          <Cpu className="h-4 w-4 text-gray-400" />
          {t('solar_plant.inv.name', { n: inv.n })}
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${toneBadgeCls[HEALTH_TONE[inv.health]]}`}>{healthLabel(t, inv)}</span>
        </h2>
        {(inv.rated !== null || strKwp !== null) && (
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {[inv.rated !== null ? t('solar_mon.rated', { kw: fmtNum(inv.rated, 0) }) : null, strKwp !== null ? t('solar_mon.string_kwp', { kwp: fmtNum(strKwp, 3) }) : null]
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
      </div>

      {/* ค่าจริง */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 2xl:grid-cols-8">
        {cell(t('solar_mon.f.ac_power'), v('kw'), 'kW')}
        {cell(t('solar_mon.f.dc_power'), v('dc_kw'), 'kW', 2, 'dc_kw')}
        {cell(t('solar_mon.f.eff'), v('eff'), '%', 2, 'eff')}
        {cell(t('solar_mon.f.pf'), v('pf'), '', 3, 'pf')}
        {cell(t('solar_plant.inv.temp'), v('temp'), '°C', 1, 'temp')}
        {cell(t('solar_plant.inv.today'), v('kwh_today'), 'kWh', 2, 'kwh_today')}
        {cell(t('solar_mon.f.total'), (() => {
          const x = v('kwh_total');
          return x === null ? null : x / 1000;
        })(), 'MWh', 2, 'kwh_total')}
        {cell(t('solar_mon.f.strings'), inv.strings.length || null, '', 0)}
      </div>

      {/* ฝั่ง AC */}
      {(on('v_ab') || on('a_l1')) && (
        <div className="overflow-x-auto custom-scrollbar">
          <table className="w-full min-w-[480px] text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-500 dark:text-gray-400">
                <th className="py-1.5 pr-3 font-medium">{t('solar_mon.ac.title')}</th>
                {['A', 'B', 'C'].map((x) => (
                  <th key={x} className="px-3 py-1.5 text-right font-medium">
                    {t('solar_mon.ac.phase', { p: x })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums text-gray-800 dark:text-gray-100">
              {on('v_ab') && (
                <tr className="border-t border-gray-100 dark:border-gray-700">
                  <td className="py-1.5 pr-3 text-gray-500 dark:text-gray-400">{t('solar_mon.ac.line_v')}</td>
                  {['v_ab', 'v_bc', 'v_ca'].map((k) => (
                    <td key={k} className="px-3 py-1.5 text-right">
                      {fmtNum(v(k), 1)} V
                    </td>
                  ))}
                </tr>
              )}
              {on('a_l1') && (
                <tr className="border-t border-gray-100 dark:border-gray-700">
                  <td className="py-1.5 pr-3 text-gray-500 dark:text-gray-400">{t('solar_mon.ac.current')}</td>
                  {['a_l1', 'a_l2', 'a_l3'].map((k) => (
                    <td key={k} className="px-3 py-1.5 text-right">
                      {fmtNum(v(k), 2)} A
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* สตริง PV */}
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white">
            <Grid3x3 className="h-4 w-4 text-gray-400" />
            {t('solar_mon.strings_title')}
          </h3>
          {inv.strings.length > 0 && (
            <div className="inline-flex rounded-lg border border-gray-200 p-0.5 dark:border-gray-700" role="tablist">
              {(['mppt', 'chart'] as const).map((x) => (
                <button
                  key={x}
                  type="button"
                  role="tab"
                  aria-selected={view === x}
                  onClick={() => setView(x)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                    view === x ? 'bg-brand-500 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5'
                  }`}
                >
                  {t(`solar_mon.view.${x}`)}
                </button>
              ))}
            </div>
          )}
        </div>
        {!inv.strings.length ? (
          <p className="rounded-xl border border-dashed border-gray-300 p-4 text-center text-sm text-gray-500 dark:border-gray-700">{t('solar_mon.no_strings')}</p>
        ) : view === 'mppt' ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
              {groups.map((g) => (
                <div key={g.m} className="rounded-xl border border-gray-200 p-3 dark:border-gray-700">
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-bold text-gray-700 dark:text-gray-200">MPPT{g.m}</span>
                    <span className="tabular-nums text-gray-500 dark:text-gray-400">{fmtNum(sumKw(g.rows), 2)} kW</span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {g.rows.map((r) => (
                      <StringCell key={r.k} r={r} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-400 dark:text-gray-500">
              {LEGEND_FLAGS.map((f) => (
                <span key={f} className="inline-flex cursor-help items-center gap-1.5" title={flagHint(t, f)}>
                  <span className={`h-2.5 w-2.5 rounded-full ${FLAG_DOT[f]}`} />
                  {t(`solar_mon.flag.${f}`)}
                </span>
              ))}
            </p>
          </>
        ) : (
          <StringChart inv={inv} />
        )}
      </div>
    </section>
  );
}

const sumKw = (rows: StringRow[]) => (rows.some((r) => r.kw !== null) ? rows.reduce((s, r) => s + (r.kw ?? 0), 0) : null);

const FLAG_DOT: Record<StringFlag | 'none', string> = {
  ok: 'bg-green-500',
  low: 'bg-warning-500',
  lost: 'bg-error-500',
  disconnected: 'bg-gray-400 dark:bg-gray-500',
  none: 'bg-gray-200 dark:bg-gray-700',
};
const FLAG_BAR: Record<StringFlag | 'none', string> = { ok: '#22c55e', low: '#f59e0b', lost: '#ef4444', disconnected: '#9ca3af', none: '#0ea5e9' };

const LEGEND_FLAGS: StringFlag[] = ['ok', 'low', 'lost', 'disconnected'];
/** คำอธิบายแบบละเอียด (แสดงตอน hover) */
function flagHint(t: TFunction, f: StringFlag): string {
  if (f === 'low') return `${t('solar_mon.flag_low_hint', { pct: Math.round(LOW_RATIO * 100) })} ${t('solar_mon.flag_note')}`;
  if (f === 'lost') return `${t('solar_mon.flag_lost_hint')} ${t('solar_mon.flag_note')}`;
  if (f === 'disconnected') return t('solar_mon.flag_disc_hint', { days: PRESENCE_DAYS });
  return t('solar_mon.flag_ok_hint');
}

function StringCell({ r }: { r: StringRow }) {
  const { t } = useTranslation();
  const tone =
    r.flag === 'lost'
      ? 'border-error-300 bg-error-50 dark:border-error-800 dark:bg-error-500/10'
      : r.flag === 'low'
        ? 'border-warning-300 bg-warning-50 dark:border-warning-800 dark:bg-warning-500/10'
        : r.flag === 'disconnected'
          ? 'border-gray-100 bg-gray-50 opacity-60 dark:border-gray-700 dark:bg-white/[0.02]'
          : 'border-gray-100 bg-gray-50 dark:border-gray-700 dark:bg-white/[0.04]';
  return (
    <div className={`rounded-lg border px-2.5 py-1.5 ${tone}`} title={r.flag ? `${t(`solar_mon.flag.${r.flag}`)} — ${flagHint(t, r.flag)}` : undefined}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-gray-200">
          <span className={`h-2 w-2 rounded-full ${FLAG_DOT[r.flag ?? 'none']}`} />
          PV{r.k}
        </span>
        <span className="text-xs font-bold tabular-nums text-gray-900 dark:text-white">{fmtNum(r.kw, 2)} kW</span>
      </div>
      <div className="mt-0.5 whitespace-nowrap text-right text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
        {fmtNum(r.v, 1)} V · {fmtNum(r.a, 2)} A
      </div>
    </div>
  );
}

/** กราฟแท่งกระแส + เส้นแรงดันของทุกสตริง (ดูสตริงที่ต่ำกว่าตัวอื่นได้ทันที) */
function StringChart({ inv }: { inv: Inv }) {
  const { t } = useTranslation();
  const base = useChartBase();
  const rows = inv.strings;
  const options = base({
    chart: { type: 'line', id: `solar-strings-${inv.n}` },
    colors: ['#0ea5e9', '#f97316'],
    stroke: { width: [0, 2], curve: 'straight' },
    markers: { size: [0, 3] },
    plotOptions: {
      // สีแท่งตามสถานะของสตริง (fillColor รายแท่ง): ปกติ = เขียว, ต่ำกว่าค่ากลาง = เหลือง, Lost = แดง, Disconnected = เทา
      bar: { columnWidth: '60%', borderRadius: 3 },
    },
    fill: { opacity: [0.9, 1] },
    xaxis: { categories: rows.map((r) => `PV${r.k}`), labels: { rotate: -45, style: { fontSize: '10px' } } },
    yaxis: [
      { seriesName: t('solar_mon.chart.current'), title: { text: 'A' }, min: 0, labels: { formatter: (x) => fmtNum(x, 1) } },
      { seriesName: t('solar_mon.chart.voltage'), opposite: true, title: { text: 'V' }, min: 0, labels: { formatter: (x) => fmtNum(x, 0) } },
    ],
    tooltip: { shared: true, followCursor: true, intersect: false },
  } as ApexOptions);
  const series = [
    {
      name: t('solar_mon.chart.current'),
      type: 'bar',
      data: rows.map((r) => ({
        x: `PV${r.k}`,
        y: r.a === null ? null : Number(r.a.toFixed(2)),
        fillColor: FLAG_BAR[r.flag ?? 'none'],
      })),
    },
    { name: t('solar_mon.chart.voltage'), type: 'line', data: rows.map((r) => ({ x: `PV${r.k}`, y: r.v === null ? null : Number(r.v.toFixed(1)) })) },
  ];
  return <Chart type="line" height={300} options={options} series={series} />;
}

// ---------------------------------------------------------------- กราฟตามช่วงเวลา (กำลังอินเวอร์เตอร์ / กระแสสตริง แยกการ์ด)
type RangePreset = 'day' | '7d' | '30d' | 'custom';
const PRESET_DAYS: Record<Exclude<RangePreset, 'custom'>, number> = { day: 1, '7d': 7, '30d': 30 };
const MAX_RANGE_DAYS = 366;

/** ความละเอียดของข้อมูลตามความยาวช่วง (จำนวนจุดไม่เกินราว 300–750 ต่อเส้น) */
function aggregateFor(days: number): HistoryAggregate {
  if (days <= 1) return '5m';
  if (days <= 3) return '15m';
  if (days <= 7) return '30m';
  if (days <= 31) return '1h';
  return '1d';
}

interface Range {
  preset: RangePreset;
  start: Date; // 00:00 ของวันแรก
  end: Date; // 00:00 ของวันถัดจากวันสุดท้าย
}
const presetRange = (preset: Exclude<RangePreset, 'custom'>, lastDay = new Date()): Range => {
  const end = addDays(startOfDay(lastDay), 1);
  return { preset, start: addDays(end, -PRESET_DAYS[preset]), end };
};
const dayCount = (r: Range) => Math.round((r.end.getTime() - r.start.getTime()) / 86_400_000);

/** เลือกช่วงเวลา: วัน / 7 วัน / 30 วัน (เลื่อนก่อนหน้า-ถัดไปได้) · กำหนดเอง (จากวันที่ – ถึงวันที่) */
function RangePicker({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  const { t } = useTranslation();
  const dateText = useDateText();
  const days = dayCount(value);
  const today = startOfDay(new Date());
  const canNext = value.end.getTime() <= today.getTime();
  const move = (dir: 1 | -1) => onChange({ ...value, start: addDays(value.start, dir * days), end: addDays(value.end, dir * days) });
  const btn = (x: RangePreset) => (
    <button
      key={x}
      type="button"
      role="tab"
      aria-selected={value.preset === x}
      onClick={() => onChange(x === 'custom' ? { ...value, preset: 'custom' } : presetRange(x))}
      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
        value.preset === x ? 'bg-brand-500 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5'
      }`}
    >
      {t(`solar_mon.range.${x}`)}
    </button>
  );
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex rounded-lg border border-gray-200 p-0.5 dark:border-gray-700" role="tablist">
        {(['day', '7d', '30d', 'custom'] as RangePreset[]).map(btn)}
      </div>
      {value.preset === 'custom' ? (
        <div className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-1 dark:border-gray-700">
          <DateField
            variant="compact"
            mode="day"
            className="w-32"
            value={value.start}
            max={addDays(value.end, -1)}
            onChange={(d) => {
              const start = startOfDay(d);
              // จำกัดความยาวช่วงไม่เกิน MAX_RANGE_DAYS
              const end = value.end.getTime() - start.getTime() > MAX_RANGE_DAYS * 86_400_000 ? addDays(start, MAX_RANGE_DAYS) : value.end;
              onChange({ preset: 'custom', start, end });
            }}
            aria-label={t('solar_mon.range.from')}
          />
          <span className="text-xs text-gray-400">–</span>
          <DateField
            variant="compact"
            mode="day"
            className="w-32"
            value={addDays(value.end, -1)}
            min={value.start}
            max={new Date()}
            onChange={(d) => {
              const end = addDays(startOfDay(d), 1);
              const start = end.getTime() - value.start.getTime() > MAX_RANGE_DAYS * 86_400_000 ? addDays(end, -MAX_RANGE_DAYS) : value.start;
              onChange({ preset: 'custom', start, end });
            }}
            aria-label={t('solar_mon.range.to')}
          />
        </div>
      ) : (
        <div className="inline-flex items-center rounded-lg border border-gray-200 dark:border-gray-700">
          <button type="button" aria-label={t('solar_plant.prev')} onClick={() => move(-1)} className="rounded-l-lg p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-white/5">
            <ChevronLeft className="h-4 w-4" />
          </button>
          {/* 7 / 30 วัน: แสดงวันแรกของช่วง แล้วเลือกวันสุดท้ายได้ */}
          {days > 1 && <span className="whitespace-nowrap pl-1 text-sm text-gray-500 dark:text-gray-400">{dateText(value.start)} –</span>}
          <DateField
            variant="compact"
            mode="day"
            className="w-32"
            value={addDays(value.end, -1)}
            max={new Date()}
            onChange={(d) => onChange(presetRange(value.preset as Exclude<RangePreset, 'custom'>, d))}
            aria-label={t('solar_mon.range.to')}
          />
          <button
            type="button"
            aria-label={t('solar_plant.next')}
            disabled={!canNext}
            onClick={() => move(1)}
            className="rounded-r-lg p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-30 dark:hover:bg-white/5"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * การ์ดกราฟตามช่วงเวลา
 *   kind = inverters → กำลังผลิตของทุกอินเวอร์เตอร์ (+ ความเข้มแสงแกนขวา)
 *   kind = strings   → กระแสทุกสตริง PV ของอินเวอร์เตอร์ที่เลือกในรายการด้านบน
 * ช่วงยาว → ใช้ค่าเฉลี่ยรายชั่วโมง / รายวัน (ตาม aggregateFor)
 */
function TrendCard({ u, kind, range, ids, inv, strings }: { u: PointConfig; kind: 'inverters' | 'strings'; range: Range; ids: number[]; inv: number; strings: number[] }) {
  const { t } = useTranslation();
  const base = useChartBase();
  const locale = useDateLocale();
  const days = dayCount(range);
  const agg = aggregateFor(days);
  const on = (k: string) => u.fields.some((f) => f.key === k && f.enabled);
  const hasIrr = kind === 'inverters' && on('irradiance');

  const metrics = useMemo(() => {
    const keys = kind === 'inverters' ? [...ids.map((n) => `inv${n}_kw`).filter(on), ...(hasIrr ? ['irradiance'] : [])] : strings.map((k) => `inv${inv}_pv${k}_a`).filter(on);
    return keys.map((metric) => ({ id: u.id, metric }));
  }, [kind, ids, inv, strings, hasIrr, u.id, u.fields]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, loading } = useRangeHistory(metrics, agg, range.start, range.end);

  const { series, options, legend } = useMemo(() => {
    const b = data?.buckets ?? [];
    const pts = (m: string) => {
      const s = data?.series.find((x) => x.metric === m)?.avg ?? [];
      return b.map((x, i) => ({ x: new Date(x).getTime(), y: s[i] === null || s[i] === undefined ? null : Number((s[i] as number).toFixed(2)) }));
    };
    const ser: ApexAxisChartSeries = [];
    const colors: string[] = [];
    const yaxis: ApexYAxis[] = [];
    if (kind === 'inverters') {
      const names = ids.map((n) => t('solar_plant.inv.name', { n }));
      ids.forEach((n, i) => {
        if (!on(`inv${n}_kw`)) return;
        ser.push({ name: names[i], type: 'line', data: pts(`inv${n}_kw`) });
        colors.push(SERIES_COLORS[i % SERIES_COLORS.length]);
      });
      yaxis.push({ seriesName: names, title: { text: 'kW' }, min: 0, labels: { formatter: (x) => fmtNum(x, 0) } });
      if (hasIrr) {
        ser.push({ name: t('solar_plant.series.irradiance'), type: 'line', data: pts('irradiance') });
        colors.push(IRR_COLOR);
        yaxis.push({ seriesName: t('solar_plant.series.irradiance'), opposite: true, min: 0, title: { text: 'W/m²' }, labels: { formatter: (x) => fmtNum(x, 0) } });
      }
    } else {
      strings.forEach((k, i) => {
        ser.push({ name: `PV${k}`, type: 'line', data: pts(`inv${inv}_pv${k}_a`) });
        colors.push(SERIES_COLORS[i % SERIES_COLORS.length]);
      });
      yaxis.push({ title: { text: 'A' }, min: 0, labels: { formatter: (x) => fmtNum(x, 1) } });
    }
    const n = ser.length;
    const irrLast = (i: number) => hasIrr && i === n - 1;
    // วันที่ / เดือนบนกราฟตามภาษาของระบบ (ไทย / อังกฤษ, ปี ค.ศ.)
    const axisFmt = days <= 1 ? 'HH:mm' : days <= 3 ? 'd MMM HH:mm' : 'd MMM';
    const tipFmt = days <= 1 ? 'HH:mm' : days <= 31 ? 'd MMM yyyy HH:mm' : 'd MMM yyyy';
    const fmtTs = (ts: number, f: string) => (Number.isFinite(ts) ? format(new Date(ts), f, { locale }) : '');
    const opts = base({
      chart: { type: 'line', id: `solar-mon-${u.id}-${kind}` },
      colors,
      stroke: { width: Array.from({ length: n }, (_, i) => (irrLast(i) ? 1.5 : 2)), curve: 'smooth', dashArray: Array.from({ length: n }, (_, i) => (irrLast(i) ? 4 : 0)) },
      xaxis: {
        type: 'datetime',
        min: range.start.getTime(),
        max: range.end.getTime(),
        labels: { datetimeUTC: false, formatter: (value: string, ts?: number) => fmtTs(ts ?? Number(value), axisFmt) },
      },
      yaxis,
      tooltip: { shared: true, followCursor: true, x: { formatter: (val: number) => fmtTs(val, tipFmt) } },
      // legend ของ ApexCharts ซ้อนเป็นแนวตั้งเมื่อมีแกน y 2 แกน — ใช้ legend ของเราเอง (แนวนอน) ด้านล่าง
      legend: { show: false },
      noData: { text: loading ? t('solar_mon.loading') : t('solar_mon.no_history') },
    });
    return { series: ser, options: opts, legend: ser.map((x, i) => ({ name: x.name as string, color: colors[i] })) };
  }, [data, kind, ids, inv, strings, hasIrr, range, days, base, loading, t, u.id, locale]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="min-w-0 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white">
          {kind === 'inverters' ? <Activity className="h-4 w-4 text-gray-400" /> : <Grid3x3 className="h-4 w-4 text-gray-400" />}
          {kind === 'inverters' ? t('solar_mon.curve.inverters') : t('solar_mon.curve.strings', { n: inv })}
        </h3>
      </div>
      {kind === 'strings' && !strings.length ? (
        <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-700">{t('solar_mon.no_strings')}</p>
      ) : (
        <>
          <Chart key={`${kind}-${inv}`} type="line" height={320} options={options} series={series} />
          <ToggleLegend key={`lg-${kind}-${inv}`} chartId={`solar-mon-${u.id}-${kind}`} items={legend} />
        </>
      )}
    </div>
  );
}
