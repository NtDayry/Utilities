import { Suspense, lazy, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import Chart from '../../components/common/charts/ApexChart';
import type { ApexOptions } from 'apexcharts';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  BatteryCharging,
  CircleDot,
  CircleOff,
  Cpu,
  Droplet,
  Fuel,
  Gauge,
  Lock,
  Network,
  Power,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Square,
  Thermometer,
  WifiOff,
  Zap,
} from 'lucide-react';
import PageMeta from '@/components/common/page/PageMeta';
import BackNav from '@/components/common/navigation/BackNav';
import { Panel, toneBadgeCls, type Tone } from '@/components/common/widgets/StatusWidgets';
import { Modal } from '@/components/ui/modal';
import PointEditorModal from '@/components/points/PointEditorModal';
import GeneratorSet3D from '@/components/generator/GeneratorSet3D';
import useSwalAlert from '@/hooks/useSwalAlert';
import GeneratorSettingsModal from '@/components/generator/GeneratorSettingsModal';

// ตารางรายงานท้ายหน้า (ApexCharts + ตัวเลือกวันที่) โหลดแยกหลังส่วนบนของหน้าแสดงแล้ว
const GeneratorReport = lazy(() => import('@/components/generator/GeneratorReport'));
const GeneratorEventLog = lazy(() => import('@/components/generator/GeneratorEventLog'));
import { URL } from '@/api';
import { fmtNum } from '@/utils/format';
import { useHistory, usePoints, usePointsLatest } from '@/hooks/usePoints';
import { useHasPermission } from '@/hooks/usePermission';
import { usePointsStore } from '@/store/points';
import { isConnected, isOn, pointLocation, pointName, sourceAddress } from '@/lib/points/model';
import { GEN_MODES, readingOf, type ElectricalReading } from '@/lib/points/electrical';
import {
  ATS_COMMANDS,
  ATS_DANGEROUS,
  DANGEROUS,
  GEN_COMMANDS,
  atsAlarmKeys,
  atsBlockedReason,
  atsReadingOf,
  loadSource,
  sendAtsCommand,
  sendGenCommand,
  setGenControlEnabled,
  type AtsCommand,
  type AtsReading,
  type GenCommand,
  type Source,
} from '@/lib/points/generator';
import type { PointConfig } from '@/types/point.types';

const DAY_MS = 24 * 3600 * 1000;
const card = 'rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03]';

/** หน้าระบบเครื่องปั่นไฟ + ATS — route: URL.GENERATOR (/generator?id=<จุด>) ; ข้อมูลจากจุดวัดไฟฟ้าชนิด generator / ats
 *  เข้าจาก "ดูรายละเอียด" ของจุดชนิด generator / ats (หน้า /electricity/meters/:id ส่งต่อมาที่นี่) — เครื่องปั่นไฟและ ATS ใช้ Modbus คนละ IP ได้ (จุดละ IP) */
export default function GeneratorSystemPage() {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const { points, loaded } = usePoints('electrical');
  const latest = usePointsLatest('electrical');
  const gens = useMemo(() => points.filter((p) => p.type === 'generator'), [points]);
  const atss = useMemo(() => points.filter((p) => p.type === 'ats'), [points]);
  const [params, setParams] = useSearchParams();
  const qid = params.get('id');
  // ?id= เป็นเครื่องปั่นไฟ = เลือกเครื่องนั้น ; เป็น ATS = เครื่องที่คู่กับ ATS ตัวนั้น (ลำดับเดียวกัน)
  const gi = gens.findIndex((p) => p.id === qid);
  const ai = atss.findIndex((p) => p.id === qid);
  const gIdx = gi >= 0 ? gi : ai >= 0 && ai < gens.length ? ai : 0;
  const setGenId = (id: string) => setParams({ id }, { replace: true });
  const gen = gens[gIdx] ?? null;
  // ATS คู่กับเครื่องปั่นไฟตามลำดับ (เครื่องที่ 1 ↔ ATS ตัวที่ 1) — มี ATS ตัวเดียว = ใช้ร่วมกัน
  const ats = atss[gIdx] ?? atss[0] ?? null;
  // แก้จุดเดิม (point) หรือเพิ่มจุดใหม่ตามชนิด (point = null)
  const [editing, setEditing] = useState<{ point: PointConfig | null; type: 'generator' | 'ats' } | null>(null);
  // ฟอร์มตั้งค่าการเชื่อมต่อรวม (เครื่องปั่นไฟ + ATS)
  const [settingsOpen, setSettingsOpen] = useState(false);
  const canSettings = useHasPermission('electrical:settings');
  const canControl = useHasPermission('electrical:control');

  const r = readingOf(gen ? latest[gen.id] : undefined);
  const a = ats ? atsReadingOf(latest[ats.id]) : null;
  const src = loadSource(a, r.gen);
  const genOffline = !!gen && isConnected(gen) && (r.at === null || r.stale);
  const lastAt = Math.max(r.at ?? 0, a?.at ?? 0) || null;
  const mainsV = a?.ln1V ?? r.gen.mainsV;
  const mainsHz = a?.ln1Hz ?? r.gen.mainsHz;
  const mainsOk = a && a.ln1State !== null ? a.ln1State === 0 : r.gen.mainsOk;
  const genAlarm = !!(r.gen.fault || r.gen.trip);
  const atsAlarms = atsAlarmKeys(a?.alarm ?? null);

  const sceneOffline = !gen || r.at === null || r.stale;
  const sceneAlarm = genAlarm || atsAlarms.length > 0;
  const sceneState = useMemo(
    () => ({ running: r.gen.running, alarm: sceneAlarm, source: src, mainsOk, offline: sceneOffline }),
    [r.gen.running, sceneAlarm, src, mainsOk, sceneOffline],
  );

  if (loaded && gens.length === 0 && atss.length === 0) {
    return (
      <div className="space-y-6 pb-12">
        <PageMeta title={t('generator_page.title')} description="Generator & ATS" />
        <div className={card}>
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">{t('generator_page.title')}</h1>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{t('generator_page.empty')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      <PageMeta title={t('generator_page.title')} description="Generator & ATS — DSE7320 MKII / ABB ATS022" />

      {/* Header */}
      <div className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-white sm:text-2xl">{t('generator_page.title')}</h1>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              {t('water_supply.last_updated')}: <span className="font-medium text-gray-700 dark:text-gray-200">{lastAt ? new Date(lastAt).toLocaleTimeString() : '-'}</span>
              {gen && (
                <>
                  {' '}· {t('generator_page.controller')}: <span className="font-mono text-xs font-semibold text-brand-600 dark:text-brand-400">{isConnected(gen) ? sourceAddress(gen) : t('points.status.not_connected')}</span>
                </>
              )}
              {ats && (
                <>
                  {' '}· ATS: <span className="font-mono text-xs font-semibold text-brand-600 dark:text-brand-400">{isConnected(ats) ? sourceAddress(ats) : t('points.status.not_connected')}</span>
                </>
              )}
            </p>
          </div>
          {gens.length > 1 && (
            <select
              value={gen?.id ?? ''}
              onChange={(e) => setGenId(e.target.value)}
              className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-semibold text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
            >
              {gens.map((p) => (
                <option key={p.id} value={p.id}>
                  {pointName(p, isEn)}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
          <BackNav
            to={URL.ELECTRICAL_DASHBOARD}
            label={t('electrical.back_to_dashboard')}
            crumbs={[{ label: t('navbar.electrical_dashboard'), to: URL.ELECTRICAL_DASHBOARD }, { label: t('generator_page.title') }]}
            className=""
          />
          <div className="flex flex-wrap items-center gap-2">
            {genAlarm && (
              <span className="inline-flex animate-pulse items-center gap-1.5 rounded-full bg-error-600 px-3.5 py-1 text-xs font-bold text-white shadow-sm">
                <AlertTriangle className="h-3.5 w-3.5" />
                {r.gen.trip ? t('generator_page.badge.trip') : t('generator_page.badge.shutdown')}
              </span>
            )}
            {atsAlarms.length > 0 && (
              <span className="inline-flex animate-pulse items-center gap-1.5 rounded-full bg-error-600 px-3.5 py-1 text-xs font-bold text-white shadow-sm">
                <ShieldAlert className="h-3.5 w-3.5" />
                {t('generator_page.badge.ats_alarm')}
              </span>
            )}
            {mainsOk === false && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-error-300 bg-error-50 px-3 py-1 text-xs font-bold text-error-700 dark:border-error-800 dark:bg-error-500/10 dark:text-error-400">
                <Zap className="h-3.5 w-3.5" />
                {t('electrical.gen.mains_fail')}
              </span>
            )}
            {src === 'gen' && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                <Fuel className="h-3.5 w-3.5" />
                {t('electrical.gen.supply_gen')}
              </span>
            )}
            {/* ปุ่มตั้งค่าเดียว: ตั้งการเชื่อมต่อทั้งเครื่องปั่นไฟ (DSE) และ ATS ในฟอร์มเดียว (คนละจุด คนละ IP) */}
            {canSettings && (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-gray-50 px-3 py-1 text-xs font-medium text-gray-700 transition hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700"
              >
                <Settings className="h-3.5 w-3.5 text-gray-500" />
                {t('generator_page.settings.button')}
              </button>
            )}
          </div>
        </div>
      </div>

      {genOffline && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-error-200 bg-error-50 px-5 py-4 dark:border-error-800 dark:bg-error-500/10">
          <WifiOff className="mt-0.5 h-5 w-5 shrink-0 text-error-600 dark:text-error-400" />
          <div>
            <div className="text-sm font-bold text-error-700 dark:text-error-300">{t('generator_page.offline_title')}</div>
            <div className="mt-0.5 text-xs text-error-600 dark:text-error-400">
              {r.at ? t('generator_page.offline_desc', { time: new Date(r.at).toLocaleString() }) : t('water_supply.controller_no_data_yet')}
            </div>
          </div>
        </div>
      )}

      {/* สรุป: แหล่งจ่ายโหลด / ไฟหลัก / เครื่องปั่นไฟ / น้ำมัน */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          tone={src === 'gen' || src === 'switching' ? 'warn' : src === 'mains' ? 'ok' : src === 'none' ? 'error' : 'idle'}
          icon={<ArrowLeftRight className="h-5 w-5" />}
          title={t('electrical.gen.supply')}
          value={sourceText(t, src)}
          badge={a?.auto === null || a?.auto === undefined ? undefined : a.auto ? 'ATS AUTO' : 'ATS MANUAL'}
          note={a?.switching !== null && a?.switching !== undefined ? t(`generator_page.switching.${a.switching}`, { defaultValue: String(a.switching) }) : undefined}
          stats={[
            { l: 'CB1', v: a?.cb1 == null ? '—' : t(`generator_page.cb.${a.cb1}`, { defaultValue: String(a.cb1) }), on: a?.cb1 === 2 },
            { l: 'CB2', v: a?.cb2 == null ? '—' : t(`generator_page.cb.${a.cb2}`, { defaultValue: String(a.cb2) }), on: a?.cb2 === 2 },
          ]}
        />
        <SummaryCard
          tone={mainsOk === false ? 'error' : mainsOk ? 'ok' : 'idle'}
          icon={<Zap className="h-5 w-5" />}
          title={t('generator_page.mains_ln1')}
          value={mainsV === null ? '—' : fmtNum(mainsV, 1)}
          unit={mainsV === null ? undefined : 'V'}
          note={lineText(t, a?.ln1State ?? null, mainsOk)}
          stats={[
            { l: t('generator_page.card.freq'), v: mainsHz === null ? '—' : `${fmtNum(mainsHz, 1)} Hz` },
            { l: t('generator_page.card.at_dse'), v: r.gen.mainsV === null ? '—' : `${fmtNum(r.gen.mainsV, 1)} V` },
          ]}
        />
        <SummaryCard
          tone={genAlarm ? 'error' : r.gen.running ? 'warn' : 'idle'}
          icon={<Power className="h-5 w-5" />}
          title={t('generator_page.gen_ln2')}
          value={r.kw === null ? '—' : fmtNum(r.kw, 1)}
          unit={r.kw === null ? undefined : 'kW'}
          badge={modeText(t, r.gen.mode)}
          note={r.gen.running === null ? undefined : r.gen.running ? t('electrical.gen.running') : t('electrical.gen.standby')}
          pulse={!!r.gen.running}
          stats={[
            { l: t('generator_page.card.rpm'), v: r.gen.rpm === null ? '—' : `${fmtNum(r.gen.rpm, 0)}` },
            { l: t('electrical.gen.load'), v: r.gen.loadPct === null ? '—' : `${fmtNum(r.gen.loadPct, 0)} %` },
          ]}
        />
        <SummaryCard
          tone={r.gen.fuelPct === null ? 'idle' : r.gen.fuelPct < 15 ? 'error' : r.gen.fuelPct < 30 ? 'warn' : 'ok'}
          icon={<Fuel className="h-5 w-5" />}
          title={t('electrical.gen.fuel')}
          value={r.gen.fuelPct === null ? '—' : fmtNum(r.gen.fuelPct, 0)}
          unit={r.gen.fuelPct === null ? undefined : '%'}
          note={r.gen.fuelPct === null ? t('generator_page.card.no_fuel_sensor') : undefined}
          bar={r.gen.fuelPct}
          stats={[
            { l: t('electrical.gen.battery'), v: r.gen.batteryV === null ? '—' : `${fmtNum(r.gen.batteryV, 1)} V` },
            { l: t('generator_page.card.coolant'), v: r.gen.coolantC === null ? '—' : `${fmtNum(r.gen.coolantC, 0)} °C` },
          ]}
        />
      </div>

      {/* เครื่องปั่นไฟ 3 มิติ + ผังเดินสาย (single line) แบ่งครึ่ง */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <GeneratorSet3D
          title={t('generator_page.scene.title')}
          state={sceneState}
          className="h-full"
        />
        <Panel title={t('generator_page.diagram')} icon={<ArrowLeftRight className="h-4 w-4" />} className="h-full">
          <SingleLine t={t} src={src} a={a} r={r} mainsOk={mainsOk} mainsV={mainsV} />
        </Panel>
      </div>

      {/* อุปกรณ์ */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <EngineCard t={t} r={r} p={gen} />
        <OutputCard t={t} r={r} p={gen} />
        <AtsCard t={t} a={a} p={ats} alarms={atsAlarms} />
      </div>

      {/* สั่งงาน */}
      {gen && (canControl || canSettings) && <ControlPanel gen={gen} r={r} canControl={canControl} canSettings={canSettings} mainsOk={mainsOk} />}
      {ats && a && (canControl || canSettings) && <AtsControlPanel ats={ats} a={a} canControl={canControl} canSettings={canSettings} />}

      {/* สถานะการสื่อสาร */}
      <Panel title={t('generator_page.comm')} icon={<Network className="h-4 w-4" />}>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {[gen, ats].filter((p): p is PointConfig => !!p).map((p) => {
            const l = latest[p.id];
            const st = !isConnected(p) ? 'idle' : !l?.at || l.stale ? 'error' : 'ok';
            return (
              <div key={p.id} className="flex items-center justify-between rounded-lg border border-gray-100 px-3 py-2 text-sm dark:border-gray-800">
                <span className="flex items-center gap-2 text-gray-700 dark:text-gray-300">
                  <Cpu className="h-4 w-4 text-gray-400" />
                  {pointName(p, isEn)} <span className="text-xs text-gray-400">{pointLocation(p, isEn)}</span>
                </span>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${toneBadgeCls[st as Tone]}`}>
                  {st === 'idle' ? t('points.status.not_connected') : st === 'ok' ? t('generator_page.comm_ok') : t('electrical.status_offline')}
                </span>
              </div>
            );
          })}
        </div>
      </Panel>

      {/* กราฟ 24 ชม. + บันทึกเหตุการณ์ (เก็บแยกจากค่าที่วัดได้) แบ่งครึ่งจอ */}
      {gen && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <HistoryPanel gen={gen} />
          <Suspense fallback={null}>
            <GeneratorEventLog genId={gen.id} />
          </Suspense>
        </div>
      )}

      {/* ตารางรายงานของระบบ (รูปแบบเดียวกับรายงานบ่อน้ำประปาและปั๊มน้ำ) */}
      <Suspense fallback={null}>
        <GeneratorReport gen={gen ?? null} ats={ats ?? null} />
      </Suspense>

      {settingsOpen && (
        <GeneratorSettingsModal
          gen={gen}
          ats={ats}
          onClose={() => setSettingsOpen(false)}
          onAdvanced={(p) => {
            setSettingsOpen(false);
            setEditing({ point: p, type: p.type === 'ats' ? 'ats' : 'generator' });
          }}
        />
      )}
      {editing && <PointEditorModal domain="electrical" point={editing.point} initialType={editing.type} onClose={() => setEditing(null)} />}
    </div>
  );
}

type T = (k: string, o?: Record<string, unknown>) => string;

function sourceText(t: T, s: Source) {
  return s === null ? '—' : t(`generator_page.source.${s}`);
}
function modeText(t: T, mode: number | null) {
  if (mode === null) return '—';
  const k = GEN_MODES[mode];
  return k ? t(`electrical.gen.mode_${k}`) : String(mode);
}
function lineText(t: T, code: number | null, ok: boolean | null) {
  if (code !== null) return t(`generator_page.line.${code}`, { defaultValue: String(code) });
  return ok === null ? '—' : ok ? t('electrical.gen.mains_ok') : t('electrical.gen.mains_fail');
}

type CardTone = 'ok' | 'warn' | 'error' | 'idle';
const CARD_TONE: Record<CardTone, { tile: string; stripe: string; value: string; dot: string }> = {
  ok: { tile: 'bg-emerald-500', stripe: 'bg-emerald-500', value: 'text-gray-900 dark:text-white', dot: 'bg-emerald-500' },
  warn: { tile: 'bg-amber-500', stripe: 'bg-amber-500', value: 'text-gray-900 dark:text-white', dot: 'bg-amber-500' },
  error: { tile: 'bg-error-500', stripe: 'bg-error-500', value: 'text-error-600 dark:text-error-400', dot: 'bg-error-500' },
  idle: { tile: 'bg-slate-400 dark:bg-slate-600', stripe: 'bg-slate-300 dark:bg-slate-600', value: 'text-gray-900 dark:text-white', dot: 'bg-gray-400' },
};

/** การ์ดสรุปด้านบน: ไอคอนสีตามสถานะ + ค่าใหญ่ + หน่วย + ค่าย่อย 2 ช่อง (+ แถบระดับ) */
function SummaryCard({
  tone,
  icon,
  title,
  value,
  unit,
  note,
  badge,
  bar,
  pulse,
  stats,
}: {
  tone: CardTone;
  icon: ReactNode;
  title: string;
  value: string;
  unit?: string;
  note?: string;
  badge?: string;
  bar?: number | null;
  pulse?: boolean;
  stats: { l: string; v: string; on?: boolean }[];
}) {
  const c = CARD_TONE[tone];
  return (
    <div className={`relative flex h-full flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03] ${tone === 'error' ? 'ring-2 ring-error-400/40' : ''}`}>
      <div className={`absolute inset-x-0 top-0 h-1 ${c.stripe}`} />
      <div className="relative flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white ${c.tile}`}>
            {icon}
            {pulse && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 animate-ping rounded-full bg-amber-400" />}
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-gray-600 dark:text-gray-300">{title}</div>
            {note && (
              <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-gray-500 dark:text-gray-400">
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${c.dot}`} />
                {note}
              </div>
            )}
          </div>
        </div>
        {badge && <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-gray-600 dark:bg-gray-800 dark:text-gray-300">{badge}</span>}
      </div>
      <div className="relative mt-4 flex items-baseline gap-1.5">
        <span className={`truncate text-3xl font-black tabular-nums tracking-tight ${c.value}`}>{value}</span>
        {unit && <span className="text-sm font-semibold text-gray-400">{unit}</span>}
      </div>
      {bar !== undefined && (
        <div className="relative mt-3 h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
          <div className={`h-full rounded-full transition-all duration-700 ${c.stripe}`} style={{ width: `${Math.min(100, Math.max(0, bar ?? 0))}%` }} />
        </div>
      )}
      {/* ช่องค่าย่อยชิดล่างเสมอ — ทุกการ์ดอยู่ระดับเดียวกัน */}
      <div className="relative mt-auto grid grid-cols-2 gap-2 pt-4">
        {stats.map((x) => (
          <div key={x.l} className="rounded-xl bg-gray-50 px-3 py-2 dark:bg-white/[0.04]">
            <div className="truncate text-[11px] text-gray-500 dark:text-gray-400">{x.l}</div>
            <div className={`truncate text-sm font-bold tabular-nums ${x.on ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-800 dark:text-gray-100'}`}>{x.v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ ผังเดินสาย */
function SingleLine({ t, src, a, r, mainsOk, mainsV }: { t: T; src: Source; a: AtsReading | null; r: ElectricalReading; mainsOk: boolean | null; mainsV: number | null }) {
  // CB ปิด = มีเส้นต่อ ; ไม่รู้สถานะ CB → ใช้แหล่งจ่ายที่คำนวณได้
  const cb1Closed = a?.cb1 != null ? a.cb1 === 2 : src === 'mains';
  const cb2Closed = a?.cb2 != null ? a.cb2 === 2 : src === 'gen';
  const genRun = !!r.gen.running;
  const live = { mains: mainsOk === true && cb1Closed, gen: genRun && cb2Closed };
  const busOn = live.mains || live.gen;
  const busTone: 'mains' | 'gen' = live.gen ? 'gen' : 'mains';
  const known = (v: number | null | undefined, fallback: Source) => v != null || fallback !== null;
  const COL = { mains: '#10b981', gen: '#f59e0b' };
  const color = (on: boolean, tone: 'mains' | 'gen') => (on ? COL[tone] : undefined);
  const offCls = 'stroke-slate-300 dark:stroke-slate-600';
  const ln1V = a?.ln1V ?? mainsV;
  const ln2V = a?.ln2V ?? r.vLL;
  const vtxt = (v: number | null, hz: number | null) => (v === null ? '—' : `${fmtNum(v, 0)} V${hz !== null ? ` · ${fmtNum(hz, 1)} Hz` : ''}`);

  const Flow = ({ d, on, tone, w = 5 }: { d: string; on: boolean; tone: 'mains' | 'gen'; w?: number }) => (
    <g>
      {on && <path d={d} stroke={COL[tone]} strokeOpacity={0.25} strokeWidth={w + 8} fill="none" strokeLinecap="round" strokeLinejoin="round" />}
      <path d={d} stroke={color(on, tone)} className={on ? undefined : offCls} strokeWidth={w} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      {on && (
        <path d={d} stroke="#fff" strokeOpacity={0.85} strokeWidth={2} fill="none" strokeDasharray="4 16" strokeLinecap="round">
          <animate attributeName="stroke-dashoffset" from="40" to="0" dur="0.9s" repeatCount="indefinite" />
        </path>
      )}
    </g>
  );

  // แหล่งจ่าย: การ์ด + สัญลักษณ์ (หม้อแปลง = วงกลมซ้อน 2 วง, เครื่องปั่นไฟ = วงกลม G~)
  const SourceCard = ({ x, kind, on, title, line1, chip, chipOn }: { x: number; kind: 'mains' | 'gen'; on: boolean; title: string; line1: string; chip: string; chipOn: boolean | null }) => {
    const c = on ? COL[kind] : undefined;
    return (
      <g>
        <rect x={x - 130} y={14} width={260} height={92} rx={16} className="fill-white stroke-slate-200 dark:fill-slate-900 dark:stroke-slate-700" strokeWidth={1.5} filter="url(#sld-shadow)" />
        <rect x={x - 130} y={14} width={6} height={92} rx={3} fill={c} className={on ? undefined : 'fill-slate-300 dark:fill-slate-600'} />
        <g transform={`translate(${x - 82} 60)`}>
          <circle r={30} fill={on ? COL[kind] : undefined} fillOpacity={0.12} className={on ? undefined : 'fill-slate-100 dark:fill-slate-800'} />
          {kind === 'mains' ? (
            <>
              <circle cx={0} cy={-8} r={12} fill="none" stroke={c} className={on ? undefined : 'stroke-slate-400'} strokeWidth={2.5} />
              <circle cx={0} cy={8} r={12} fill="none" stroke={c} className={on ? undefined : 'stroke-slate-400'} strokeWidth={2.5} />
            </>
          ) : (
            <>
              <circle r={18} fill="none" stroke={c} className={on ? undefined : 'stroke-slate-400'} strokeWidth={2.5} />
              <text y={2} textAnchor="middle" className={`text-[15px] font-black ${on ? '' : 'fill-slate-400'}`} fill={c}>G</text>
              <path d="M-7 11 q3.5 -4 7 0 t7 0" fill="none" stroke={c} className={on ? undefined : 'stroke-slate-400'} strokeWidth={1.8} />
            </>
          )}
        </g>
        <text x={x - 38} y={44} className="fill-slate-800 text-[14px] font-bold dark:fill-slate-100">{title}</text>
        <text x={x - 38} y={66} className="fill-slate-500 font-mono text-[13px] font-semibold dark:fill-slate-400">{line1}</text>
        <g transform={`translate(${x - 38} 78)`}>
          <rect width={Math.max(64, chip.length * 7.5 + 22)} height={20} rx={10} className={chipOn === null ? 'fill-slate-100 dark:fill-slate-800' : ''} fill={chipOn === null ? undefined : chipOn ? COL[kind] : '#ef4444'} fillOpacity={chipOn === null ? 1 : 0.14} />
          <circle cx={11} cy={10} r={3.5} fill={chipOn === null ? '#94a3b8' : chipOn ? COL[kind] : '#ef4444'} />
          <text x={20} y={14} className="text-[11px] font-bold" fill={chipOn === null ? '#64748b' : chipOn ? COL[kind] : '#ef4444'}>{chip}</text>
        </g>
      </g>
    );
  };

  // เบรกเกอร์ (IEC): ขั้วบน/ล่าง + ใบมีด + เครื่องหมาย × ที่ขั้วบน ; เปิด = ใบมีดเอียง
  const Breaker = ({ x, y, closed, label, state, isKnown, tone }: { x: number; y: number; closed: boolean; label: string; state: number | null | undefined; isKnown: boolean; tone: 'mains' | 'gen' }) => {
    const stroke = !isKnown ? '#94a3b8' : closed ? COL[tone] : '#ef4444';
    const txt = state != null ? t(`generator_page.cb.${state}`, { defaultValue: String(state) }) : !isKnown ? '—' : closed ? t('generator_page.cb.2') : t('generator_page.cb.1');
    return (
      <g>
        <path d={`M${x - 6} ${y - 30} l12 12 M${x + 6} ${y - 30} l-12 12`} stroke={stroke} strokeWidth={2.5} strokeLinecap="round" />
        <circle cx={x} cy={y + 24} r={4.5} fill={stroke} />
        <line x1={x} y1={y + 24} x2={closed ? x : x - 20} y2={y - 22} stroke={stroke} strokeWidth={4.5} strokeLinecap="round" />
        <g transform={`translate(${x + 18} ${y - 14})`}>
          <rect width={Math.max(88, txt.length * 6.6 + 20)} height={40} rx={10} className="fill-white stroke-slate-200 dark:fill-slate-900 dark:stroke-slate-700" strokeWidth={1} />
          <text x={10} y={16} className="fill-slate-800 text-[12px] font-bold dark:fill-slate-100">{label}</text>
          <text x={10} y={31} className="text-[11px] font-semibold" fill={stroke}>{txt}</text>
        </g>
      </g>
    );
  };

  const swText = a?.switching != null ? t(`generator_page.switching.${a.switching}`, { defaultValue: String(a.switching) }) : null;
  const modeText = a?.auto == null ? null : a.auto ? 'AUTO' : 'MANUAL';
  const genChip = r.gen.running === null ? '—' : r.gen.running ? t('electrical.gen.running') : t('electrical.gen.standby');
  const mainsChip = mainsOk === null ? '—' : mainsOk ? t('generator_page.sld.normal') : t('generator_page.sld.no_power');

  return (
    <div className="flex h-full min-h-[420px] items-center overflow-x-auto">
      <svg viewBox="0 0 760 470" className="mx-auto h-auto w-full min-w-[520px]">
        <defs>
          <pattern id="sld-dots" width="18" height="18" patternUnits="userSpaceOnUse">
            <circle cx="1.5" cy="1.5" r="1.1" className="fill-slate-200 dark:fill-slate-800" />
          </pattern>
          <filter id="sld-shadow" x="-10%" y="-10%" width="120%" height="140%">
            <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#0f172a" floodOpacity="0.08" />
          </filter>
        </defs>
        <rect x={0} y={0} width={760} height={470} rx={18} fill="url(#sld-dots)" />

        <SourceCard x={170} kind="mains" on={mainsOk === true} title={t('generator_page.sld.utility')} line1={vtxt(ln1V, a?.ln1Hz ?? r.gen.mainsHz)} chip={mainsChip} chipOn={mainsOk} />
        <SourceCard x={590} kind="gen" on={genRun} title={t('generator_page.gen_ln2')} line1={genRun ? `${fmtNum(r.kw, 0)} kW · ${vtxt(ln2V, a?.ln2Hz ?? r.hz)}` : vtxt(ln2V, a?.ln2Hz ?? r.hz)} chip={genChip} chipOn={r.gen.running === null ? null : r.gen.trip || r.gen.fault ? false : genRun ? true : null} />

        {/* ตู้ ATS (กรอบเส้นประ) */}
        <rect x={60} y={140} width={640} height={150} rx={18} className="fill-slate-50/70 stroke-slate-300 dark:fill-slate-900/40 dark:stroke-slate-600" strokeWidth={1.5} strokeDasharray="7 6" />
        <g transform="translate(78 152)">
          <rect width={150} height={24} rx={12} className="fill-slate-800 dark:fill-slate-200" />
          <text x={75} y={16} textAnchor="middle" className="fill-white text-[11px] font-bold tracking-wide dark:fill-slate-900">ATS · ABB ATS022</text>
        </g>
        {(modeText || swText) && (
          <text x={682} y={168} textAnchor="end" className="fill-slate-500 text-[11px] font-semibold dark:fill-slate-400">
            {[modeText, swText].filter(Boolean).join(' · ')}
          </text>
        )}

        <Flow d="M170 106 V182" on={mainsOk === true} tone="mains" />
        <Flow d="M590 106 V182" on={genRun} tone="gen" />
        <Breaker x={170} y={212} closed={cb1Closed} label="CB1" state={a?.cb1} isKnown={known(a?.cb1, src)} tone="mains" />
        <Breaker x={590} y={212} closed={cb2Closed} label="CB2" state={a?.cb2} isKnown={known(a?.cb2, src)} tone="gen" />
        {/* interlock ทางกลระหว่าง CB1 / CB2 */}
        <line x1={300} y1={212} x2={460} y2={212} className="stroke-slate-400 dark:stroke-slate-500" strokeWidth={1.5} strokeDasharray="3 5" />
        <text x={380} y={206} textAnchor="middle" className="fill-slate-400 text-[10px] font-semibold uppercase tracking-wider">interlock</text>

        <Flow d="M170 236 V320" on={live.mains} tone="mains" />
        <Flow d="M590 236 V320" on={live.gen} tone="gen" />

        {/* บัสบาร์โหลด */}
        {busOn && <rect x={140} y={312} width={480} height={16} rx={8} fill={COL[busTone]} fillOpacity={0.22} />}
        <rect x={146} y={316} width={468} height={8} rx={4} fill={busOn ? COL[busTone] : undefined} className={busOn ? undefined : 'fill-slate-300 dark:fill-slate-600'} />
        <text x={150} y={344} className="fill-slate-400 text-[10px] font-semibold uppercase tracking-wider">{t('generator_page.sld.bus')}</text>

        <Flow d="M380 324 V372" on={busOn} tone={busTone} />

        {/* โหลดโรงงาน */}
        <rect x={250} y={372} width={260} height={84} rx={16} className="fill-white stroke-slate-200 dark:fill-slate-900 dark:stroke-slate-700" strokeWidth={1.5} filter="url(#sld-shadow)" />
        <g transform="translate(272 392)" className={busOn ? undefined : 'text-slate-400'}>
          <path d="M0 40 V14 l12 8 V14 l12 8 V14 l12 8 V0 h8 v40 Z" fill={busOn ? COL[busTone] : 'currentColor'} fillOpacity={busOn ? 0.85 : 0.6} />
        </g>
        <text x={334} y={404} className="fill-slate-800 text-[14px] font-bold dark:fill-slate-100">{t('generator_page.load')}</text>
        <text x={334} y={426} className="fill-slate-500 text-[12px] font-semibold dark:fill-slate-400">{sourceText(t, src)}</text>
        {live.gen && r.kw !== null && <text x={334} y={445} className="fill-amber-600 font-mono text-[12px] font-bold">{fmtNum(r.kw, 0)} kW</text>}

        {/* คำอธิบายสี */}
        <g transform="translate(560 400)" className="text-[11px] font-semibold">
          {([['mains', t('generator_page.mains_short')], ['gen', t('generator_page.gen_short')]] as const).map(([k, l], i) => (
            <g key={k} transform={`translate(0 ${i * 20})`}>
              <rect width={22} height={6} y={-5} rx={3} fill={COL[k]} />
              <text x={30} className="fill-slate-500 dark:fill-slate-400">{l}</text>
            </g>
          ))}
          <g transform="translate(0 40)">
            <rect width={22} height={6} y={-5} rx={3} className="fill-slate-300 dark:fill-slate-600" />
            <text x={30} className="fill-slate-500 dark:fill-slate-400">{t('generator_page.sld.off')}</text>
          </g>
        </g>
      </svg>
    </div>
  );
}

/* ------------------------------------------------------------------ การ์ดอุปกรณ์ */
function Rows({ rows }: { rows: { l: string; v: string; tone?: Tone; icon?: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-gray-100 text-sm dark:divide-gray-700">
      {rows.map((row) => (
        <div key={row.l} className="flex items-center justify-between gap-3 py-2">
          <dt className="flex items-center gap-1.5 text-gray-500 dark:text-gray-400">
            {row.icon}
            {row.l}
          </dt>
          <dd>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${toneBadgeCls[row.tone ?? 'idle']}`}>{row.v}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function EngineCard({ t, r, p }: { t: T; r: ElectricalReading; p: PointConfig | null }) {
  const g = r.gen;
  const ic = 'h-3.5 w-3.5';
  return (
    <Panel title={t('generator_page.engine')} icon={<Gauge className="h-4 w-4" />}>
      {!p ? (
        <p className="text-sm text-gray-500">{t('generator_page.no_gen')}</p>
      ) : (
        <Rows
          rows={[
            { l: t('electrical.gen.state'), v: g.running === null ? '—' : g.running ? t('electrical.gen.running') : t('electrical.gen.standby'), tone: g.running ? 'run' : 'idle', icon: <Power className={ic} /> },
            { l: t('electrical.gen.mode'), v: modeText(t, g.mode), tone: g.mode === 1 ? 'ok' : g.mode === null ? 'idle' : 'warn', icon: <Cpu className={ic} /> },
            { l: t('electrical.gen.rpm'), v: `${fmtNum(g.rpm, 0)} rpm`, icon: <Activity className={ic} /> },
            { l: t('electrical.gen.coolant'), v: `${fmtNum(g.coolantC, 0)} °C`, tone: g.coolantC === null ? 'idle' : g.coolantC >= 105 ? 'error' : g.coolantC >= 95 ? 'warn' : 'ok', icon: <Thermometer className={ic} /> },
            { l: t('electrical.gen.oil'), v: `${fmtNum(g.oilBar, 2)} bar`, icon: <Droplet className={ic} /> },
            { l: t('electrical.gen.battery'), v: `${fmtNum(g.batteryV, 1)} V`, tone: g.batteryV === null ? 'idle' : g.batteryV < 11.5 ? 'warn' : 'ok', icon: <BatteryCharging className={ic} /> },
            { l: t('electrical.gen.run_hours'), v: `${fmtNum(g.runHours, 1)} h` },
            { l: t('electrical.gen.starts'), v: fmtNum(g.starts, 0) },
            { l: t('generator_page.alarm_shutdown'), v: g.fault === null ? '—' : g.fault ? t('electrical.gen.active') : t('electrical.status_normal'), tone: g.fault ? 'error' : g.fault === null ? 'idle' : 'ok' },
            { l: t('electrical.gen.trip'), v: g.trip === null ? '—' : g.trip ? t('electrical.gen.active') : t('electrical.status_normal'), tone: g.trip ? 'error' : g.trip === null ? 'idle' : 'ok' },
            { l: t('electrical.gen.warning'), v: g.warning === null ? '—' : g.warning ? t('electrical.gen.active') : t('electrical.status_normal'), tone: g.warning ? 'warn' : g.warning === null ? 'idle' : 'ok' },
          ]}
        />
      )}
    </Panel>
  );
}

function OutputCard({ t, r, p }: { t: T; r: ElectricalReading; p: PointConfig | null }) {
  return (
    <Panel title={t('generator_page.output')} icon={<Zap className="h-4 w-4" />}>
      {!p ? (
        <p className="text-sm text-gray-500">{t('generator_page.no_gen')}</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ['kW', fmtNum(r.kw, 1)],
              ['kVA', fmtNum(r.kva, 1)],
              ['PF', fmtNum(r.pf, 2)],
            ].map(([u, v]) => (
              <div key={u} className="rounded-xl bg-gray-50 py-2 dark:bg-gray-800/60">
                <div className="text-lg font-black tabular-nums text-gray-900 dark:text-white">{v}</div>
                <div className="text-[11px] text-gray-500">{u}</div>
              </div>
            ))}
          </div>
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="text-xs text-gray-400">
                <th className="py-1 text-left font-medium" />
                <th className="py-1 text-right font-medium">V (L-N)</th>
                <th className="py-1 text-right font-medium">A</th>
                <th className="py-1 text-right font-medium">kW</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {r.phases.map((ph) => (
                <tr key={ph.name}>
                  <td className="py-1.5 font-semibold text-gray-600 dark:text-gray-300">{ph.name}</td>
                  <td className="py-1.5 text-right tabular-nums text-gray-800 dark:text-gray-100">{fmtNum(ph.vLN, 1)}</td>
                  <td className="py-1.5 text-right tabular-nums text-gray-800 dark:text-gray-100">{fmtNum(ph.a, 1)}</td>
                  <td className="py-1.5 text-right tabular-nums text-gray-800 dark:text-gray-100">{fmtNum(ph.kw, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 border-t border-gray-100 pt-2 text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
            <span>
              {t('electrical.voltage_ll')}: <b className="text-gray-700 dark:text-gray-200">{fmtNum(r.vLL, 1)} V</b>
            </span>
            <span>
              Hz: <b className="text-gray-700 dark:text-gray-200">{fmtNum(r.hz, 1)}</b>
            </span>
            <span>
              {t('electrical.gen.load')}: <b className="text-gray-700 dark:text-gray-200">{fmtNum(r.gen.loadPct, 0)} %</b>
            </span>
            <span>
              kWh: <b className="text-gray-700 dark:text-gray-200">{fmtNum(r.kwh, 0)}</b>
            </span>
          </div>
        </>
      )}
    </Panel>
  );
}

function AtsCard({ t, a, p, alarms }: { t: T; a: AtsReading | null; p: PointConfig | null; alarms: string[] }) {
  const lineTone = (c: number | null): Tone => (c === null ? 'idle' : c === 0 ? 'ok' : 'error');
  const cbTone = (c: number | null): Tone => (c === null ? 'idle' : c === 2 ? 'run' : c === 3 ? 'warn' : 'idle');
  return (
    <Panel title={t('generator_page.ats')} icon={<ArrowLeftRight className="h-4 w-4" />}>
      {!p || !a ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">{t('generator_page.no_ats')}</p>
      ) : (
        <>
          <Rows
            rows={[
              { l: t('generator_page.ats_mode'), v: a.auto === null ? '—' : a.auto ? 'AUTO' : 'MANUAL', tone: a.auto === null ? 'idle' : a.auto ? 'ok' : 'warn' },
              { l: t('generator_page.ats_switching'), v: a.switching === null ? '—' : t(`generator_page.switching.${a.switching}`, { defaultValue: String(a.switching) }), tone: a.switching === 4 ? 'error' : a.switching === 1 || a.switching === 3 ? 'warn' : a.switching === null ? 'idle' : 'ok' },
              { l: `LN1 (${t('generator_page.mains_short')})`, v: `${lineText(t, a.ln1State, null)}${a.ln1V !== null ? ` · ${fmtNum(a.ln1V, 1)} V` : ''}${a.ln1Hz !== null ? ` · ${fmtNum(a.ln1Hz, 1)} Hz` : ''}`, tone: lineTone(a.ln1State) },
              { l: `LN2 (${t('generator_page.gen_short')})`, v: `${lineText(t, a.ln2State, null)}${a.ln2V !== null ? ` · ${fmtNum(a.ln2V, 1)} V` : ''}${a.ln2Hz !== null ? ` · ${fmtNum(a.ln2Hz, 1)} Hz` : ''}`, tone: a.ln2State === null ? 'idle' : a.ln2State === 0 ? 'ok' : 'idle' },
              { l: 'CB1', v: a.cb1 === null ? '—' : t(`generator_page.cb.${a.cb1}`, { defaultValue: String(a.cb1) }), tone: cbTone(a.cb1) },
              { l: 'CB2', v: a.cb2 === null ? '—' : t(`generator_page.cb.${a.cb2}`, { defaultValue: String(a.cb2) }), tone: cbTone(a.cb2) },
              { l: t('generator_page.ats_gen'), v: a.gen === null ? '—' : t(`generator_page.ats_gen_state.${a.gen}`, { defaultValue: String(a.gen) }), tone: a.gen === 3 ? 'error' : a.gen === 1 ? 'run' : 'idle' },
            ]}
          />
          <div className="mt-3 border-t border-gray-100 pt-3 dark:border-gray-700">
            <div className="mb-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400">{t('generator_page.ats_alarms')}</div>
            {a.alarm === null ? (
              <span className="text-xs text-gray-400">—</span>
            ) : alarms.length === 0 ? (
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${toneBadgeCls.ok}`}>{t('generator_page.no_alarm')}</span>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {alarms.map((k) => (
                  <span key={k} className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${toneBadgeCls.error}`}>
                    {t(`generator_page.ats_alarm.${k}`)}
                  </span>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------------ สั่งงาน */
const CMD_ICON: Record<GenCommand, ReactNode> = {
  auto: <ShieldCheck className="h-4 w-4" />,
  manual: <Cpu className="h-4 w-4" />,
  start: <Power className="h-4 w-4" />,
  stop: <Square className="h-4 w-4" />,
  reset: <RotateCcw className="h-4 w-4" />,
};
const CMD_CLS: Record<GenCommand, string> = {
  auto: 'bg-emerald-600 hover:bg-emerald-700',
  manual: 'bg-gray-700 hover:bg-gray-800',
  start: 'bg-brand-500 hover:bg-brand-600',
  stop: 'bg-error-600 hover:bg-error-700',
  reset: 'bg-amber-500 hover:bg-amber-600',
};

/** เหตุผลที่สั่งไม่ได้ (ตรงกับ backend routes/generator.py check_command) */
function blockedReason(gen: PointConfig, r: ElectricalReading, cmd: GenCommand): string | null {
  if (!gen.control?.enabled) return 'control_disabled';
  if (gen.source !== 'modbus' || !gen.modbus?.host) return 'not_modbus';
  if (r.at === null || r.stale) return 'no_data';
  if (cmd === 'start') {
    if (r.gen.mode !== 2) return 'need_manual';
    if (r.gen.fault || r.gen.trip) return 'alarm_active';
  }
  if (cmd === 'stop' && r.gen.running && r.gen.mainsV !== null && r.gen.mainsV < 100) return 'mains_down';
  return null;
}

/** ปุ่มเปิด/ปิด "อนุญาตสั่งงานระยะไกล" ของจุด (generator / ats) — ยืนยันด้วย SweetAlert ; ปิด = ป้ายสีแดง */
function RemoteToggle({ point, canToggle, kind }: { point: PointConfig; canToggle: boolean; kind: 'ctl' | 'ats_ctl' }) {
  const { t } = useTranslation();
  const reload = usePointsStore((s) => s.load);
  const [toggling, setToggling] = useState(false);
  const enabled = !!point.control?.enabled;
  const swal = useSwalAlert();
  const offCls = 'bg-error-50 text-error-700 ring-1 ring-error-300 dark:bg-error-500/10 dark:text-error-400 dark:ring-error-800';

  const toggle = async () => {
    const ok = await swal.confirm({
      title: t(`generator_page.${kind}.title`),
      message: enabled ? t(`generator_page.${kind}.confirm_disable`) : t(`generator_page.${kind}.confirm_enable`),
      icon: enabled ? 'question' : 'warning',
    });
    if (!ok.isConfirmed) return;
    setToggling(true);
    try {
      await setGenControlEnabled(point.id, !enabled);
      await reload('electrical', true);
      // เปิด = ไอคอนเขียว ; ปิด = ไอคอนสีแดง
      swal.success({ title: t(`generator_page.${kind}.title`), message: !enabled ? t('generator_page.ctl.enabled_msg') : t('generator_page.ctl.disabled_msg'), iconColor: !enabled ? '#10b981' : '#ef4444' });
    } catch {
      swal.error({ title: t(`generator_page.${kind}.title`), message: t('generator_page.ctl.toggle_failed') });
    } finally {
      setToggling(false);
    }
  };

  return canToggle ? (
    <button
      type="button"
      disabled={toggling}
      onClick={toggle}
      className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold transition ${enabled ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-300 dark:bg-emerald-500/10 dark:text-emerald-400' : offCls}`}
    >
      <span className={`h-2 w-2 rounded-full ${enabled ? 'bg-emerald-500' : 'bg-error-500'}`} />
      {enabled ? t('generator_page.ctl.remote_on') : t('generator_page.ctl.remote_off')}
    </button>
  ) : (
    <span className={`rounded-full px-3 py-1 text-xs font-bold ${enabled ? toneBadgeCls.ok : offCls}`}>{enabled ? t('generator_page.ctl.remote_on') : t('generator_page.ctl.remote_off')}</span>
  );
}

function ControlPanel({ gen, r, canControl, canSettings, mainsOk }: { gen: PointConfig; r: ElectricalReading; canControl: boolean; canSettings: boolean; mainsOk: boolean | null }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<GenCommand | null>(null);
  const [msg, setMsg] = useState<{ tone: Tone; text: string } | null>(null);
  const enabled = !!gen.control?.enabled;

  return (
    <Panel title={t('generator_page.ctl.title')} icon={<Power className="h-4 w-4" />} action={<RemoteToggle point={gen} canToggle={canControl && canSettings} kind="ctl" />}>
      {!canControl ? (
        <p className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
          <Lock className="h-4 w-4" />
          {t('generator_page.ctl.no_permission')}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <span>
              {t('electrical.gen.mode')}: <b className="text-gray-800 dark:text-gray-100">{modeText(t, r.gen.mode)}</b>
            </span>
            <span>·</span>
            <span>
              {t('electrical.gen.state')}: <b className="text-gray-800 dark:text-gray-100">{r.gen.running === null ? '—' : r.gen.running ? t('electrical.gen.running') : t('electrical.gen.standby')}</b>
            </span>
            {mainsOk === false && (
              <span className="font-bold text-error-600 dark:text-error-400">· {t('electrical.gen.mains_fail')}</span>
            )}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {GEN_COMMANDS.map((c) => {
              const why = blockedReason(gen, r, c);
              return (
                <button
                  key={c}
                  type="button"
                  disabled={!!why}
                  title={why ? t(`generator_page.blocked.${why}`) : t(`generator_page.cmd_desc.${c}`)}
                  onClick={() => setPending(c)}
                  className={`flex flex-col items-center gap-1 rounded-xl px-3 py-3 text-sm font-bold text-white shadow-sm transition disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-500 dark:disabled:bg-gray-700 ${CMD_CLS[c]}`}
                >
                  {CMD_ICON[c]}
                  {t(`generator_page.cmd.${c}`)}
                </button>
              );
            })}
          </div>
          {!enabled && <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">{t('generator_page.blocked.control_disabled')}</p>}
          <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            {t('generator_page.ctl.safety')}
          </p>
        </>
      )}
      {msg && <p className={`mt-3 inline-block rounded-lg px-3 py-1.5 text-xs font-semibold ${toneBadgeCls[msg.tone]}`}>{msg.text}</p>}
      {pending && (
        <ConfirmCommand
          point={gen}
          label={t(`generator_page.cmd.${pending}`)}
          desc={t(`generator_page.cmd_desc.${pending}`)}
          icon={CMD_ICON[pending]}
          cls={CMD_CLS[pending]}
          word={pending.toUpperCase()}
          needWord={DANGEROUS.includes(pending)}
          send={() => sendGenCommand(gen.id, pending)}
          onClose={() => setPending(null)}
          onDone={(ok, text) => {
            setPending(null);
            setMsg({ tone: ok ? 'ok' : 'error', text });
          }}
        />
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------------ สั่งงาน ATS022 */
const ATS_ICON: Record<AtsCommand, ReactNode> = {
  cb1_close: <CircleDot className="h-4 w-4" />,
  cb1_open: <CircleOff className="h-4 w-4" />,
  cb2_close: <CircleDot className="h-4 w-4" />,
  cb2_open: <CircleOff className="h-4 w-4" />,
  gen_start: <Power className="h-4 w-4" />,
  gen_stop: <Square className="h-4 w-4" />,
  reset: <RotateCcw className="h-4 w-4" />,
};
const ATS_CLS: Record<AtsCommand, string> = {
  cb1_close: 'bg-emerald-600 hover:bg-emerald-700',
  cb1_open: 'bg-error-600 hover:bg-error-700',
  cb2_close: 'bg-emerald-600 hover:bg-emerald-700',
  cb2_open: 'bg-error-600 hover:bg-error-700',
  gen_start: 'bg-brand-500 hover:bg-brand-600',
  gen_stop: 'bg-error-600 hover:bg-error-700',
  reset: 'bg-amber-500 hover:bg-amber-600',
};
/** คำยืนยันที่ต้องพิมพ์ เช่น CB1 OFF, GEN START */
const atsWord = (c: AtsCommand) => c.replace('_', ' ').replace('close', 'on').replace('open', 'off').toUpperCase();

function AtsControlPanel({ ats, a, canControl, canSettings }: { ats: PointConfig; a: AtsReading; canControl: boolean; canSettings: boolean }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<AtsCommand | null>(null);
  const [msg, setMsg] = useState<{ tone: Tone; text: string } | null>(null);
  const enabled = !!ats.control?.enabled;

  return (
    <Panel title={t('generator_page.ats_ctl.title')} icon={<ArrowLeftRight className="h-4 w-4" />} action={<RemoteToggle point={ats} canToggle={canControl && canSettings} kind="ats_ctl" />}>
      {!canControl ? (
        <p className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
          <Lock className="h-4 w-4" />
          {t('generator_page.ctl.no_permission')}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <span>
              CB1: <b className="text-gray-800 dark:text-gray-100">{a.cb1 === null ? '—' : t(`generator_page.cb.${a.cb1}`, { defaultValue: String(a.cb1) })}</b>
            </span>
            <span>·</span>
            <span>
              CB2: <b className="text-gray-800 dark:text-gray-100">{a.cb2 === null ? '—' : t(`generator_page.cb.${a.cb2}`, { defaultValue: String(a.cb2) })}</b>
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
            {ATS_COMMANDS.map((c) => {
              const why = atsBlockedReason(ats, a, c);
              return (
                <button
                  key={c}
                  type="button"
                  disabled={!!why}
                  title={why ? t(`generator_page.blocked.${why}`) : t(`generator_page.ats_cmd_desc.${c}`)}
                  onClick={() => setPending(c)}
                  className={`flex flex-col items-center gap-1 rounded-xl px-3 py-3 text-sm font-bold text-white shadow-sm transition disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-500 dark:disabled:bg-gray-700 ${ATS_CLS[c]}`}
                >
                  {ATS_ICON[c]}
                  {t(`generator_page.ats_cmd.${c}`)}
                </button>
              );
            })}
          </div>
          {!enabled && <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">{t('generator_page.blocked.control_disabled')}</p>}
          <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            {t('generator_page.ats_ctl.safety')}
          </p>
        </>
      )}
      {msg && <p className={`mt-3 inline-block rounded-lg px-3 py-1.5 text-xs font-semibold ${toneBadgeCls[msg.tone]}`}>{msg.text}</p>}
      {pending && (
        <ConfirmCommand
          point={ats}
          label={t(`generator_page.ats_cmd.${pending}`)}
          desc={t(`generator_page.ats_cmd_desc.${pending}`)}
          icon={ATS_ICON[pending]}
          cls={ATS_CLS[pending]}
          word={atsWord(pending)}
          needWord={ATS_DANGEROUS.includes(pending)}
          send={() => sendAtsCommand(ats.id, pending)}
          onClose={() => setPending(null)}
          onDone={(ok, text) => {
            setPending(null);
            setMsg({ tone: ok ? 'ok' : 'error', text });
          }}
        />
      )}
    </Panel>
  );
}

/** ยืนยัน 2 ชั้น: (1) อ่านผลของคำสั่ง + ยืนยันว่าตรวจหน้างานแล้ว (2) พิมพ์ชื่อคำสั่ง (คำสั่งที่มีผลกับการจ่ายไฟ) แล้วกดส่ง */
function ConfirmCommand({
  point,
  label,
  desc,
  icon,
  cls,
  word,
  needWord,
  send: doSend,
  onClose,
  onDone,
}: {
  point: PointConfig;
  label: string;
  desc: string;
  icon: ReactNode;
  cls: string;
  word: string;
  needWord: boolean;
  send: () => Promise<unknown>;
  onClose: () => void;
  onDone: (ok: boolean, text: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [step, setStep] = useState<1 | 2>(1);
  const [checked, setChecked] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(3);
  useEffect(() => {
    if (step !== 2) return;
    setWait(3);
    const id = setInterval(() => setWait((w) => (w > 0 ? w - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [step]);

  const send = async () => {
    setBusy(true);
    try {
      await doSend();
      onDone(true, t('generator_page.ctl.sent', { cmd: label }));
    } catch (e) {
      const reason = (e as { response?: { data?: { detail?: { reason?: string } } } })?.response?.data?.detail?.reason;
      onDone(false, reason ? t(`generator_page.blocked.${reason}`, { defaultValue: reason }) : t('generator_page.ctl.send_failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={busy ? () => undefined : onClose} size="lg">
      <div className="p-6">
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">
          {t('generator_page.ctl.step', { n: step })} · {pointName(point, i18n.language?.startsWith('en'))}
        </div>
        <h3 className="flex items-center gap-2 text-lg font-bold text-gray-900 dark:text-white">
          {icon}
          {label}
        </h3>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{desc}</p>
        {step === 1 ? (
          <>
            <label className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
              <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              {t('generator_page.ctl.check_site')}
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 dark:border-gray-700 dark:text-gray-300">
                {t('generator_page.ctl.cancel')}
              </button>
              <button type="button" disabled={!checked} onClick={() => setStep(2)} className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                {t('generator_page.ctl.next')}
              </button>
            </div>
          </>
        ) : (
          <>
            {needWord && (
              <div className="mt-4">
                <label className="text-sm text-gray-700 dark:text-gray-300">{t('generator_page.ctl.type_word', { word })}</label>
                <input
                  autoFocus
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-gray-300 px-3 font-mono text-sm uppercase dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                />
              </div>
            )}
            <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">{t('generator_page.ctl.audit_note')}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 dark:border-gray-700 dark:text-gray-300">
                {t('generator_page.ctl.cancel')}
              </button>
              <button
                type="button"
                disabled={busy || wait > 0 || (needWord && typed.trim().toUpperCase().replace(/\s+/g, ' ') !== word)}
                onClick={send}
                className={`rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-50 ${cls}`}
              >
                {busy ? t('generator_page.ctl.sending') : wait > 0 ? `${t('generator_page.ctl.send')} (${wait})` : t('generator_page.ctl.send')}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ กราฟ 24 ชม. */
function HistoryPanel({ gen }: { gen: PointConfig }) {
  const { t } = useTranslation();
  // gen เป็นอ็อบเจ็กต์ใหม่ทุกครั้งที่โพลข้อมูล: ใช้คีย์ข้อความเพื่อไม่ให้กราฟวาดใหม่ (แอนิเมชันวนซ้ำ)
  const metricKey = ['kw', 'fuel_pct', 'mains_v'].filter((k) => isOn(gen, k)).join(',');
  const series = useMemo(
    () => (metricKey ? metricKey.split(',') : []).map((metric) => ({ id: gen.id, metric })),
    [gen.id, metricKey],
  );
  const { data } = useHistory('electrical', series, '15m', DAY_MS);
  const chart = useMemo(() => {
    const cats = data?.buckets ?? [];
    const byMetric = (m: string) => data?.series.find((s) => s.metric === m)?.avg.map((v) => (v === null ? null : Number(v.toFixed(1)))) ?? [];
    const s = series.map(({ metric }) => ({
      name: metric === 'kw' ? `${t('electrical.kpi_power')} (kW)` : metric === 'fuel_pct' ? `${t('electrical.gen.fuel')} (%)` : `${t('electrical.gen.mains')} (V)`,
      data: byMetric(metric),
    }));
    return { cats, s };
  }, [data, series, t]);
  const options = useMemo<ApexOptions>(() => ({
    chart: {
      type: 'line', toolbar: { show: false }, zoom: { enabled: false }, fontFamily: 'inherit',
      animations: { enabled: true, dynamicAnimation: { enabled: false } },
    },
    stroke: { width: 2, curve: 'smooth' },
    colors: ['#f59e0b', '#10b981', '#3b82f6'],
    xaxis: { type: 'datetime', categories: chart.cats, labels: { datetimeUTC: false } },
    yaxis: chart.s.map((s, i) => ({ seriesName: s.name, opposite: i > 0, decimalsInFloat: 0, title: { text: s.name } })),
    tooltip: { x: { format: 'dd MMM HH:mm' } },
    legend: { position: 'top' },
    dataLabels: { enabled: false },
  }), [chart]);
  if (series.length === 0) return null;
  return (
    <Panel title={t('generator_page.history')} icon={<Activity className="h-4 w-4" />}>
      <Chart options={options} series={chart.s} type="line" height={300} />
    </Panel>
  );
}
