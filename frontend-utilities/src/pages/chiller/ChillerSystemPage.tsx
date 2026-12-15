import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { ApexOptions } from 'apexcharts';
import { Activity, AlertTriangle, ChevronRight, Fan, Gauge, Loader2, Lock, Pencil, Plus, Power, PowerOff, RotateCcw, Info, Settings2, ShieldAlert, Snowflake, Thermometer, Wifi, WifiOff } from 'lucide-react';
import PageMeta from '@/components/common/page/PageMeta';
import BackNav from '@/components/common/navigation/BackNav';
import { Panel, toneBadgeCls, type Tone } from '@/components/common/widgets/StatusWidgets';
import { Modal } from '@/components/ui/modal';
import PointEditorModal from '@/components/points/PointEditorModal';
import ChillerSettingsModal from '@/components/chiller/ChillerSettingsModal';
import ChillerDashboardSummary, { ChillerDashboardCharts } from '@/components/chiller/ChillerDashboardSummary';
import { MeterPanel, MeterStrip, useChillerMeters } from '@/components/chiller/ChillerMeter';
import { CHART_H, DischargePanel, EnergyPanel, LoadPanel, Tile } from '@/components/chiller/ChillerEfficiency';
import Chiller3D from '@/components/chiller/Chiller3D';
import LegendChart from '@/components/chiller/LegendChart';
import type { ChillerSceneState } from '@/lib/chillerScene3d';
import useSwalAlert from '@/hooks/useSwalAlert';
import { fmtNum } from '@/utils/format';
import { usePoints, usePointsLatest } from '@/hooks/usePoints';
import { PeriodPicker } from '@/components/solar/SolarDashboardView';
import { useChartBase } from '@/components/solar/SolarPlantView';
import { TREND, useDetailHistory } from '@/lib/chillerTrend';
import { useChillerChartPrefs } from '@/store/chillerChartPrefs';
import { useHasPermission } from '@/hooks/usePermission';
import { usePointsStore } from '@/store/points';
import { defaultModbus, isConnected, isOn, newPoint, pointName, sourceAddress } from '@/lib/points/model';
import { uniqueId } from '@/lib/waterSystems/model';
import { useActiveAlarms } from '@/lib/alarmCenter';
import { getModbusTemplates } from '@/api/utilities/utilitiesApi';
import { URL } from '@/api';
import {
  CHILLER_CHOICES,
  CHILLER_SERVICE,
  CHILLER_SETPOINTS,
  CHILLER_TPL,
  CHOICE_KEYS,
  SERVICE_KEYS,
  chillerReadingOf,
  moduleCount,
  sendChillerCommand,
  setChillerControlEnabled,
  type ChillerCommand,
  type ChillerMeter,
  type ChillerReading,
  type ModuleReading,
  type ChoiceKey,
  type ServiceKey,
  type SetpointKey,
} from '@/lib/chiller';
import type { PointConfig } from '@/types/point.types';

const card = 'rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03]';
type T = (k: string, o?: Record<string, unknown>) => string;

/** หน้าระบบชิลเลอร์ — route: URL.CHILLER
 *   /chiller           ภาพรวมชิลเลอร์ทุกเครื่อง (การ์ดละเครื่อง + ปุ่มเพิ่มชิลเลอร์)
 *   /chiller?id=<จุด>  รายละเอียดเครื่องนั้น (โมดูล / กราฟ / สั่งงาน / ตั้งค่า) — แบบเดียวกับ /generator?id=
 *  ข้อมูลจากจุดของ domain chiller (Modbus ผ่าน gateway RS-485) ; จำนวนโมดูลต่อเครื่องนับจาก field m<n>_* ของจุดนั้น */
export default function ChillerSystemPage() {
  const { points, loaded } = usePoints('chiller');
  const units = useMemo(() => points.filter((p) => p.type === 'chiller'), [points]);
  const [params] = useSearchParams();
  const id = params.get('id');
  const unit = id ? (units.find((p) => p.id === id) ?? null) : null;
  if (unit) return <ChillerDetail unit={unit} />;
  return <ChillerOverview units={units} loaded={loaded} missingId={id && loaded ? id : null} />;
}

/* ------------------------------------------------------------------ ภาพรวม */
function ChillerOverview({ units, loaded, missingId }: { units: PointConfig[]; loaded: boolean; missingId: string | null }) {
  const { t, i18n } = useTranslation();
  const isEn = !!i18n.language?.startsWith('en');
  const latest = usePointsLatest('chiller');
  const all = usePointsStore((s) => s.domains.chiller.points);
  const restore = usePointsStore((s) => s.restoreBuiltins);
  const canSettings = useHasPermission('chiller:settings');
  const { active } = useActiveAlarms();
  const [, setParams] = useSearchParams();
  const [adding, setAdding] = useState<PointConfig | null>(null);
  const [editing, setEditing] = useState<PointConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const swal = useSwalAlert();

  const { byUnit } = useChillerMeters(units);
  const rows = units.map((u) => ({ u, r: chillerReadingOf(latest[u.id], moduleCount(u.fields)), alarms: active.filter((a) => a.source === 'chiller' && a.ref === u.id), meter: byUnit[u.id] ?? null }));
  const online = rows.filter(({ u, r }) => isConnected(u) && r.at !== null && !r.stale).length;
  const running = rows.filter(({ r }) => r.on === true && !r.stale).length;
  const alarmCount = rows.reduce((s, x) => s + x.alarms.length, 0);

  const add = async () => {
    setBusy(true);
    try {
      const tpl = (await getModbusTemplates()).find((x) => x.id === CHILLER_TPL);
      const n = all.length + 1;
      const base = newPoint('chiller');
      setAdding({
        ...base,
        id: uniqueId(`chiller${n}`, all.map((p) => p.id)),
        type: 'chiller',
        name: `ชิลเลอร์ ${n}`,
        nameEn: `Chiller ${n}`,
        source: 'modbus',
        modbus: { ...defaultModbus(), ...(tpl?.modbus ?? {}), host: '' },
        fields: tpl ? tpl.fields.map((f) => ({ ...f, path: f.path || '' })) : [],
      });
    } catch (e) {
      console.error('[chiller] add failed:', e);
      swal.error({ title: t('chiller_page.add'), message: t('points.error.save_failed') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      <PageMeta title={t('chiller_page.title')} description="Chiller overview" />
      <div className={`${card} flex flex-wrap items-center justify-between gap-4`}>
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-500 to-brand-500 text-white shadow">
            <Snowflake className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-white">{t('chiller_page.overview')}</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">{t('chiller_page.overview_sub', { n: units.length, online, running })}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {alarmCount > 0 && (
            <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${toneBadgeCls.error}`}>
              <AlertTriangle className="h-3.5 w-3.5" />
              {t('chiller_page.alarm_count', { n: alarmCount })}
            </span>
          )}
          {canSettings && (
            <button type="button" disabled={busy} onClick={() => void add()} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-3 py-2 text-sm font-bold text-white hover:bg-brand-600 disabled:opacity-50">
              <Plus className="h-4 w-4" />
              {t('chiller_page.add')}
            </button>
          )}
        </div>
      </div>

      {missingId && (
        <div className="rounded-2xl border border-warning-200 bg-warning-50 p-4 text-sm text-warning-800 dark:border-warning-800 dark:bg-warning-500/10 dark:text-warning-300">
          {t('chiller_page.not_found', { id: missingId })}
        </div>
      )}

      {units.length > 0 && <ChillerDashboardSummary rows={rows.map(({ u, r, alarms, meter }) => ({ u, r, alarms: alarms.length, meter }))} loaded={loaded} />}

      {loaded && units.length === 0 ? (
        <div className={card}>
          <p className="text-sm text-gray-500 dark:text-gray-400">{t('chiller_page.empty')}</p>
          {canSettings && (
            <button type="button" onClick={() => void restore('chiller')} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-gray-300 px-4 py-2 text-sm font-bold text-gray-700 dark:border-gray-700 dark:text-gray-200">
              <RotateCcw className="h-4 w-4" />
              {t('chiller_page.restore')}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 2xl:grid-cols-3">
          {rows.map(({ u, r, alarms, meter }) => (
            <ChillerCard key={u.id} unit={u} r={r} meter={meter} alarms={alarms.length} critical={alarms.some((a) => a.severity === 'critical')} isEn={isEn} onOpen={() => setParams({ id: u.id })} />
          ))}
        </div>
      )}

      {units.length > 0 && <ChillerDashboardCharts units={units} />}

      {adding && (
        <ChillerSettingsModal
          point={adding}
          isNew
          onClose={() => setAdding(null)}
          onAdvanced={(p) => {
            setAdding(null);
            setEditing(p);
          }}
        />
      )}
      {editing && <PointEditorModal domain="chiller" point={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ChillerCard({
  unit,
  r,
  meter,
  alarms,
  critical,
  isEn,
  onOpen,
}: {
  unit: PointConfig;
  r: ChillerReading;
  meter: ChillerMeter | null;
  alarms: number;
  critical: boolean;
  isEn: boolean;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const connected = isConnected(unit);
  const offline = connected && (r.at === null || r.stale);
  const dT = r.totalIwt !== null && r.totalOwt !== null ? r.totalIwt - r.totalOwt : null;
  const state = !connected
    ? { cls: toneBadgeCls.idle, text: t('points.status.not_connected') }
    : offline
      ? { cls: toneBadgeCls.warn, text: t('chiller_page.offline') }
      : r.on === null
        ? { cls: toneBadgeCls.idle, text: '—' }
        : r.on
          ? { cls: toneBadgeCls.run, text: t('chiller_page.state_on') }
          : { cls: toneBadgeCls.idle, text: t('chiller_page.state_off') };
  const loc = isEn ? unit.locationEn || unit.location : unit.location;
  const stat = (label: string, value: string, unitText?: string, tone = 'text-gray-900 dark:text-white') => (
    <div>
      <div className="text-[11px] font-semibold text-gray-500 dark:text-gray-400">{label}</div>
      <div className={`text-lg font-bold ${tone}`}>
        {value}
        {unitText && value !== '—' && <span className="ml-0.5 text-xs font-semibold text-gray-400">{unitText}</span>}
      </div>
    </div>
  );
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`${card} group text-left transition hover:border-cyan-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 dark:hover:border-cyan-700 ${alarms ? (critical ? '!border-error-300 dark:!border-error-800' : '!border-warning-300 dark:!border-warning-800') : ''}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`flex h-10 w-10 items-center justify-center rounded-xl text-white ${r.on && !offline ? 'bg-cyan-500' : 'bg-gray-400 dark:bg-gray-600'}`}>
            <Snowflake className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-bold text-gray-900 dark:text-white">{pointName(unit, isEn)}</div>
            <div className="text-xs text-gray-500 dark:text-gray-400">{loc || (connected ? sourceAddress(unit) : t('points.status.not_connected'))}</div>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${state.cls}`}>{state.text}</span>
          {alarms > 0 && (
            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${critical ? toneBadgeCls.error : toneBadgeCls.warn}`}>
              <AlertTriangle className="h-3 w-3" />
              {t('chiller_page.alarm_count', { n: alarms })}
            </span>
          )}
        </div>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3">
        {stat(t('chiller_page.kpi.total_owt'), fmtNum(r.totalOwt, 1), '°C', 'text-cyan-600 dark:text-cyan-400')}
        {stat(t('chiller_page.kpi.total_iwt'), fmtNum(r.totalIwt, 1), '°C', 'text-orange-500')}
        {stat('ΔT', fmtNum(dT, 1), '°C')}
        {stat(t('chiller_page.kpi.sp_cool'), fmtNum(r.sp.sp_cool_owt, 0), '°C')}
        {stat(t('chiller_page.kpi.compressors'), r.at ? `${r.running} / ${r.modules.length * 2}` : '—')}
        {stat(t('chiller_page.modules'), String(r.modules.length))}
      </div>
      <MeterStrip meter={meter} />
      <div className="mt-4 flex items-center justify-between border-t border-gray-100 pt-3 text-xs dark:border-gray-800">
        <span className="text-gray-400">{r.at ? t('chiller_page.updated', { time: new Date(r.at).toLocaleTimeString() }) : t('chiller_page.no_data_short')}</span>
        <span className="inline-flex items-center gap-1 font-semibold text-brand-600 group-hover:underline dark:text-brand-400">
          {t('chiller_page.open')}
          <ChevronRight className="h-3.5 w-3.5" />
        </span>
      </div>
    </button>
  );
}

/* ------------------------------------------------------------------ รายละเอียด 1 เครื่อง */
function ChillerDetail({ unit }: { unit: PointConfig }) {
  const { t, i18n } = useTranslation();
  const isEn = !!i18n.language?.startsWith('en');
  const latest = usePointsLatest('chiller');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editing, setEditing] = useState<PointConfig | null>(null);
  const canSettings = useHasPermission('chiller:settings');
  const canControl = useHasPermission('chiller:control');
  // ค่าอ่านกลับหลังสั่งงาน → แสดงทันที จนกว่าข้อมูลจาก poller ที่ใหม่กว่าคำสั่งจะมา (ปกติ ≤ 5 วินาที)
  const [applied, setApplied] = useState<{ at: number; metrics: Record<string, number> } | null>(null);
  const base = latest[unit.id];
  const fresh = !applied || (base?.at != null && Date.parse(base.at) > applied.at);
  const shown = fresh || !base ? base : { ...base, metrics: { ...base.metrics, ...applied.metrics } };
  const onApplied = useCallback((key: string, value: number) => setApplied((a) => ({ at: Date.now(), metrics: { ...(a?.metrics ?? {}), [key]: value } })), []);
  const r = chillerReadingOf(shown, moduleCount(unit.fields));
  const connected = isConnected(unit);
  const offline = connected && (r.at === null || r.stale);

  const dT = r.totalIwt !== null && r.totalOwt !== null ? r.totalIwt - r.totalOwt : null;
  const compTotal = r.modules.length * 2;
  const one = useMemo(() => [unit], [unit]);
  const meter = useChillerMeters(one).byUnit[unit.id] ?? null;
  // ฉาก 3 มิติ: แบบเครื่องตามตำแหน่งในผัง 3D โรงงาน (o_b5chiller = บนดาดฟ้าอาคาร 5 ; อื่น ๆ = ลานข้างโรงงาน)
  const { active: activeAlarms } = useActiveAlarms();
  const hasAlarm = activeAlarms.some((a) => a.source === 'chiller' && a.ref === unit.id);
  const modKey = r.modules.map((m) => `${m.sys1}-${m.sys2}`).join(',');
  const sceneState = useMemo<ChillerSceneState>(
    () => ({ on: r.on, offline: !connected || offline, alarm: hasAlarm, modules: r.modules.map((m) => ({ sys1: m.sys1, sys2: m.sys2 })) }),
    [r.on, connected, offline, hasAlarm, modKey] // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <div className="space-y-6 pb-12">
      <PageMeta title={`${pointName(unit, isEn)} — ${t('chiller_page.title')}`} description="Chiller — Carrier / TICA modular chiller" />
      <BackNav to={URL.CHILLER} label={t('chiller_page.overview')} crumbs={[{ label: t('chiller_page.overview'), to: URL.CHILLER }, { label: pointName(unit, isEn) }]} />

      {/* Header */}
      <div className={`${card} flex flex-wrap items-center justify-between gap-4`}>
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-500 to-brand-500 text-white shadow">
            <Snowflake className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-white">{t('chiller_page.title')}</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {pointName(unit, isEn)} · {t('chiller_page.gateway')}:{' '}
              <span className="font-mono text-xs font-semibold text-brand-600 dark:text-brand-400">{connected ? sourceAddress(unit) : t('points.status.not_connected')}</span>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-3 py-1 text-xs font-bold ${!connected ? toneBadgeCls.idle : offline ? toneBadgeCls.warn : r.on ? toneBadgeCls.run : toneBadgeCls.idle}`}>
            {!connected ? t('points.status.not_connected') : offline ? t('chiller_page.offline') : r.on === null ? '—' : r.on ? t('chiller_page.state_on') : t('chiller_page.state_off')}
          </span>
          {canSettings && (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
            >
              <Settings2 className="h-4 w-4" />
              {t('chiller_page.settings.button')}
            </button>
          )}
        </div>
      </div>

      {!connected && (
        <div className="flex items-start gap-3 rounded-2xl border border-dashed border-cyan-300 bg-cyan-50 p-4 text-sm text-cyan-900 dark:border-cyan-800 dark:bg-cyan-500/10 dark:text-cyan-200">
          <Settings2 className="mt-0.5 h-5 w-5 shrink-0" />
          {t('chiller_page.not_connected_desc')}
        </div>
      )}
      {offline && (
        <div className="flex items-start gap-3 rounded-2xl border border-warning-200 bg-warning-50 p-4 text-sm text-warning-800 dark:border-warning-800 dark:bg-warning-500/10 dark:text-warning-300">
          <WifiOff className="mt-0.5 h-5 w-5 shrink-0" />
          {r.at ? t('chiller_page.offline_desc', { time: new Date(r.at).toLocaleString() }) : t('chiller_page.no_data_yet')}
        </div>
      )}

      {/* KPI */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Kpi icon={<Thermometer className="h-4 w-4" />} label={t('chiller_page.kpi.total_owt')} value={fmtNum(r.totalOwt, 1)} unit="°C" tone="text-cyan-600 dark:text-cyan-400" />
        <Kpi icon={<Thermometer className="h-4 w-4" />} label={t('chiller_page.kpi.total_iwt')} value={fmtNum(r.totalIwt, 1)} unit="°C" tone="text-orange-500" />
        <Kpi icon={<Activity className="h-4 w-4" />} label={t('chiller_page.kpi.delta_t')} value={fmtNum(dT, 1)} unit="°C" />
        <Kpi icon={<Gauge className="h-4 w-4" />} label={t('chiller_page.kpi.sp_cool')} value={fmtNum(r.sp.sp_cool_owt, 0)} unit="°C" />
        <Kpi icon={<Fan className="h-4 w-4" />} label={t('chiller_page.kpi.compressors')} value={r.at ? `${r.running} / ${compTotal}` : '—'} />
        <Kpi icon={<Power className="h-4 w-4" />} label={t('chiller_page.kpi.mode')} value={modeText(t, r.mode)} />
      </div>

      {/* ชิลเลอร์ 3 มิติ + สถานะเครื่อง แบ่งครึ่ง (แบบหน้าเครื่องปั่นไฟ) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <Chiller3D
          title={t('chiller_page.scene.title')}
          variant={unit.objectId === 'o_b5chiller' ? 'roof' : 'yard'}
          modules={Math.max(1, r.modules.length)}
          state={sceneState}
          className="h-[440px] lg:h-full lg:min-h-[440px]"
        />
        <StatusInfoPanel r={r} connected={connected} offline={offline} meter={meter} alarms={activeAlarms.filter((a) => a.source === 'chiller' && a.ref === unit.id).length} />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <ControlPanel unit={unit} r={r} canControl={canControl} canSettings={canSettings} onApplied={onApplied} />
        <ParamPanel kind="sp" unit={unit} r={r} canControl={canControl} onApplied={onApplied} />
      </div>

      {/* โมดูล */}
      <div className={`grid grid-cols-1 gap-6 ${r.modules.length >= 3 ? 'lg:grid-cols-3' : r.modules.length === 2 ? 'lg:grid-cols-2' : ''}`}>
        {r.modules.map((m) => (
          <ModuleCard key={m.n} m={m} />
        ))}
      </div>

      <ParamPanel kind="svc" unit={unit} r={r} canControl={canControl} onApplied={onApplied} />

      <MeterPanel meter={meter} />

      {/* กราฟ 2 ต่อแถว (มือถือ 1 คอลัมน์) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <HistoryPanel unit={unit} />
        <LoadPanel unit={unit} meter={meter} />
        <EnergyPanel meter={meter} />
        <DischargePanel unit={unit} />
      </div>

      {settingsOpen && (
        <ChillerSettingsModal
          point={unit}
          onClose={() => setSettingsOpen(false)}
          onAdvanced={(p) => {
            setSettingsOpen(false);
            setEditing(p);
          }}
        />
      )}
      {editing && <PointEditorModal domain="chiller" point={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

function modeText(t: T, mode: number | null) {
  if (mode === null) return '—';
  return t(`chiller_page.mode.${mode}`, { defaultValue: String(mode) });
}

function Kpi({ icon, label, value, unit, tone = 'text-gray-900 dark:text-white' }: { icon: ReactNode; label: string; value: string; unit?: string; tone?: string }) {
  return (
    <div className={card}>
      <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 dark:text-gray-400">
        {icon}
        {label}
      </div>
      <div className={`mt-2 text-2xl font-bold ${tone}`}>
        {value}
        {unit && value !== '—' && <span className="ml-1 text-sm font-semibold text-gray-400">{unit}</span>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ โมดูล */
/* ------------------------------------------------------------------ การ์ดสถานะเครื่อง (คู่กับฉาก 3D) */
function StatusInfoPanel({ r, connected, offline, meter, alarms }: { r: ChillerReading; connected: boolean; offline: boolean; meter: ChillerMeter | null; alarms: number }) {
  const { t } = useTranslation();
  const spKey = controlKeyOf(r);
  const amb = r.modules.map((m) => m.ambient).filter((v): v is number => v !== null);
  const ambAvg = amb.length ? amb.reduce((a, b) => a + b, 0) / amb.length : null;
  const mr = meter?.m ?? null;
  const stateCls = !connected ? toneBadgeCls.idle : offline ? toneBadgeCls.warn : r.on ? toneBadgeCls.run : toneBadgeCls.idle;
  const stateTxt = !connected ? t('points.status.not_connected') : offline ? t('chiller_page.offline') : r.on === null ? '—' : r.on ? t('chiller_page.state_on') : t('chiller_page.state_off');
  const stat = (label: string, value: string, unit?: string, sub?: string) => (
    <div className="rounded-xl bg-gray-50 px-3 py-2 dark:bg-white/[0.04]">
      <div className="truncate text-[11px] font-semibold text-gray-500 dark:text-gray-400" title={sub ? `${label} · ${sub}` : label}>
        {label}
        {sub && <span className="ml-1 font-normal text-gray-400">({sub})</span>}
      </div>
      <div className="text-base font-bold tabular-nums text-gray-900 dark:text-white">
        {value}
        {unit && value !== '—' && <span className="ml-1 text-[11px] font-semibold text-gray-400">{unit}</span>}
      </div>
    </div>
  );
  const comp = (s: number | null, dis: number | null) => {
    const c = compTone(s);
    return (
      <td className="px-2 py-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${toneBadgeCls[c.tone]}`}>{t(`chiller_page.comp.${c.key}`, { v: s })}</span>
          <span className="font-mono text-xs font-semibold text-gray-700 dark:text-gray-200">
            {fmtNum(dis, 1)}
            {dis !== null && <span className="ml-0.5 text-[10px] text-gray-400">°C</span>}
          </span>
        </div>
      </td>
    );
  };
  return (
    <Panel title={t('chiller_page.info.title')} icon={<Info className="h-4 w-4" />} iconCls="text-cyan-500" className="flex h-full flex-col">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <span className={`rounded-full px-3 py-1 font-bold ${stateCls}`}>{stateTxt}</span>
        <span className="rounded-full bg-gray-100 px-3 py-1 font-semibold text-gray-700 dark:bg-gray-800 dark:text-gray-200">
          {t('chiller_page.kpi.mode')}: {modeText(t, r.mode)}
        </span>
        <span className="rounded-full bg-gray-100 px-3 py-1 font-semibold text-gray-700 dark:bg-gray-800 dark:text-gray-200">
          {t('chiller_page.svc.svc_control_basis')}: {r.basis.control === null ? '—' : r.basis.control === 1 ? t('chiller_page.svc.basis_owt') : t('chiller_page.svc.basis_rwt')}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {stat(t('chiller_page.info.sp_in_use'), fmtNum(r.sp[spKey], 0), '°C', t(`chiller_page.sp.${spKey}`))}
        {stat(t('chiller_page.info.ambient_avg'), fmtNum(ambAvg, 1), '°C')}
        {stat(t('chiller_page.info.alarms'), alarms ? String(alarms) : t('chiller_page.info.alarms_none'))}
        {stat(t('chiller_page.info.meter_kw'), meter ? fmtNum(mr?.kw ?? null, 1) : '—', 'kW', meter ? undefined : t('chiller_page.info.no_meter'))}
        {stat(t('chiller_page.info.meter_a'), meter ? fmtNum(mr?.aAvg ?? null, 1) : '—', 'A')}
        {stat(t('chiller_page.info.kwh_today'), meter ? fmtNum(meter.kwhToday, 1) : '—', 'kWh')}
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] font-semibold text-gray-500 dark:text-gray-400">
              <th className="px-2 py-1">{t('chiller_page.info.module_col')}</th>
              <th className="px-2 py-1">Sys1 · {t('chiller_page.discharge')}</th>
              <th className="px-2 py-1">Sys2 · {t('chiller_page.discharge')}</th>
            </tr>
          </thead>
          <tbody>
            {r.modules.map((m) => (
              <tr key={m.n} className="border-t border-gray-100 dark:border-gray-800">
                <td className="px-2 py-1.5 font-semibold text-gray-700 dark:text-gray-200">M{m.n}</td>
                {comp(m.sys1, m.dis1)}
                {comp(m.sys2, m.dis2)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
        <span className="inline-flex items-center gap-1.5">
          {connected && !offline ? <Wifi className="h-3.5 w-3.5 text-success-500" /> : <WifiOff className="h-3.5 w-3.5 text-warning-500" />}
          {t('chiller_page.info.comms')}: {!connected ? t('points.status.not_connected') : offline ? t('chiller_page.offline') : t('chiller_page.info.comms_ok')}
        </span>
        <span>{r.at ? t('chiller_page.updated', { time: new Date(r.at).toLocaleString() }) : t('chiller_page.no_data_short')}</span>
      </div>
    </Panel>
  );
}

function compTone(s: number | null): { tone: Tone; key: string } {
  if (s === 2) return { tone: 'run', key: 'run' };
  if (s === 1) return { tone: 'idle', key: 'standby' };
  return { tone: 'idle', key: s === null ? 'none' : 'other' };
}

function ModuleCard({ m }: { m: ModuleReading }) {
  const { t } = useTranslation();
  const cell = (v: number | null, dp: number, unit: string) => (
    <td className="py-1.5 text-right font-mono font-semibold text-gray-800 dark:text-gray-100">
      {fmtNum(v, dp)}
      {v !== null && <span className="ml-0.5 text-[11px] text-gray-400">{unit}</span>}
    </td>
  );
  const row = (label: string, a: number | null, b?: number | null, dp = 1, unit = '°C') => (
    <tr className="border-t border-gray-100 dark:border-gray-800">
      <td className="py-1.5 pr-2 text-gray-500 dark:text-gray-400">{label}</td>
      {cell(a, dp, unit)}
      {b !== undefined && cell(b, dp, unit)}
    </tr>
  );
  const sys = (n: 1 | 2, s: number | null) => {
    const c = compTone(s);
    return (
      <div className="flex flex-1 items-center justify-between rounded-xl bg-gray-50 px-3 py-2 dark:bg-gray-800/60">
        <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">Sys{n}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${toneBadgeCls[c.tone]}`}>{t(`chiller_page.comp.${c.key}`, { v: s })}</span>
      </div>
    );
  };
  return (
    <Panel title={t('chiller_page.module', { n: m.n })} icon={<Snowflake className="h-4 w-4" />} iconCls="text-cyan-500">
      <div className="flex gap-2">
        {sys(1, m.sys1)}
        {sys(2, m.sys2)}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-orange-50 px-3 py-2 dark:bg-orange-500/10">
          <div className="text-[11px] font-semibold text-orange-700 dark:text-orange-300">{t('chiller_page.iwt')}</div>
          <div className="text-lg font-bold text-orange-600 dark:text-orange-300">{fmtNum(m.iwt, 1)} °C</div>
        </div>
        <div className="rounded-xl bg-cyan-50 px-3 py-2 dark:bg-cyan-500/10">
          <div className="text-[11px] font-semibold text-cyan-700 dark:text-cyan-300">{t('chiller_page.owt')}</div>
          <div className="text-lg font-bold text-cyan-600 dark:text-cyan-300">{fmtNum(m.owt, 1)} °C</div>
        </div>
      </div>
      <table className="mt-3 w-full text-xs">
        <thead>
          <tr className="text-[11px] uppercase text-gray-400">
            <th />
            <th className="text-right font-semibold">Sys1</th>
            <th className="text-right font-semibold">Sys2</th>
          </tr>
        </thead>
        <tbody>
          {row(t('chiller_page.discharge'), m.dis1, m.dis2)}
          {row(t('chiller_page.coil_in'), m.coilIn1, m.coilIn2)}
          {row(t('chiller_page.coil_out'), m.coilOut1, m.coilOut2)}
          {row(t('chiller_page.exv'), m.exv1, m.exv2, 0, 'step')}
          {row(t('chiller_page.run_hours'), m.run1, m.run2, 0, 'h')}
        </tbody>
      </table>
      <table className="mt-1 w-full text-xs">
        <tbody>
          {row(t('chiller_page.ambient'), m.ambient)}
          {row(t('chiller_page.antifreeze'), m.antifreeze)}
        </tbody>
      </table>
    </Panel>
  );
}

/* ------------------------------------------------------------------ สั่งงาน */
function blockedReason(unit: PointConfig, r: ChillerReading): string | null {
  if (!unit.control?.enabled) return 'control_disabled';
  if (!isConnected(unit)) return 'not_modbus';
  if (r.at === null || r.stale) return 'no_data';
  return null;
}

/** ปุ่มเปิด/ปิด "อนุญาตสั่งงานระยะไกล" — ค่าตั้งต้น = ปิด */
function RemoteToggle({ unit, canToggle }: { unit: PointConfig; canToggle: boolean }) {
  const { t } = useTranslation();
  const reload = usePointsStore((s) => s.load);
  const swal = useSwalAlert();
  const [busy, setBusy] = useState(false);
  const enabled = !!unit.control?.enabled;
  const offCls = 'bg-error-50 text-error-700 ring-1 ring-error-300 dark:bg-error-500/10 dark:text-error-400 dark:ring-error-800';
  const toggle = async () => {
    const ok = await swal.confirm({
      title: t('chiller_page.ctl.title'),
      message: enabled ? t('chiller_page.ctl.confirm_disable') : t('chiller_page.ctl.confirm_enable'),
      icon: enabled ? 'question' : 'warning',
    });
    if (!ok.isConfirmed) return;
    setBusy(true);
    try {
      await setChillerControlEnabled(unit.id, !enabled);
      await reload('chiller', true);
      swal.success({
        title: t('chiller_page.ctl.title'),
        message: !enabled ? t('chiller_page.ctl.enabled_msg') : t('chiller_page.ctl.disabled_msg'),
        iconColor: !enabled ? '#10b981' : '#ef4444',
      });
    } catch {
      swal.error({ title: t('chiller_page.ctl.title'), message: t('chiller_page.ctl.toggle_failed') });
    } finally {
      setBusy(false);
    }
  };
  const text = enabled ? t('chiller_page.ctl.remote_on') : t('chiller_page.ctl.remote_off');
  return canToggle ? (
    <button
      type="button"
      disabled={busy}
      onClick={toggle}
      className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold transition ${enabled ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-300 dark:bg-emerald-500/10 dark:text-emerald-400' : offCls}`}
    >
      <span className={`h-2 w-2 rounded-full ${enabled ? 'bg-emerald-500' : 'bg-error-500'}`} />
      {text}
    </button>
  ) : (
    <span className={`rounded-full px-3 py-1 text-xs font-bold ${enabled ? toneBadgeCls.ok : offCls}`}>{text}</span>
  );
}

type Pending = { cmd: ChillerCommand; label: string; desc: string; word: string; cls: string; icon: ReactNode };

function ControlPanel({ unit, r, canControl, canSettings, onApplied }: { unit: PointConfig; r: ChillerReading; canControl: boolean; canSettings: boolean; onApplied: OnApplied }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<Pending | null>(null);
  const why = blockedReason(unit, r);
  const btn = (on: boolean) => {
    const cmd = on ? 'on' : 'off';
    const reason = why ?? (r.on === on ? (on ? 'already_on' : 'already_off') : null);
    const cls = on ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-error-600 hover:bg-error-700';
    const icon = on ? <Power className="h-5 w-5" /> : <PowerOff className="h-5 w-5" />;
    return (
      <button
        type="button"
        disabled={!!reason}
        title={reason ? t(`chiller_page.blocked.${reason}`) : t(`chiller_page.cmd_desc.${cmd}`)}
        onClick={() => setPending({ cmd: { command: cmd }, label: t(`chiller_page.cmd.${cmd}`), desc: t(`chiller_page.cmd_desc.${cmd}`), word: on ? 'ON' : 'OFF', cls, icon })}
        className={`flex flex-1 flex-col items-center gap-1 rounded-xl px-3 py-4 text-sm font-bold text-white shadow-sm transition disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-500 dark:disabled:bg-gray-700 ${cls}`}
      >
        {icon}
        {t(`chiller_page.cmd.${cmd}`)}
      </button>
    );
  };
  return (
    <Panel title={t('chiller_page.ctl.title')} icon={<Power className="h-4 w-4" />} action={<RemoteToggle unit={unit} canToggle={canControl && canSettings} />}>
      {!canControl ? (
        <p className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
          <Lock className="h-4 w-4" />
          {t('chiller_page.ctl.no_permission')}
        </p>
      ) : (
        <>
          <div className="text-xs text-gray-500 dark:text-gray-400">
            {t('chiller_page.ctl.state')}: <b className="text-gray-800 dark:text-gray-100">{r.on === null ? '—' : r.on ? t('chiller_page.state_on') : t('chiller_page.state_off')}</b>
          </div>
          <div className="mt-3 flex gap-2">
            {btn(true)}
            {btn(false)}
          </div>
          {why && <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">{t(`chiller_page.blocked.${why}`)}</p>}
          <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            {t('chiller_page.ctl.safety')}
          </p>
        </>
      )}
      {pending && (
        <ConfirmCommand
          unit={unit}
          p={pending}
          onClose={() => setPending(null)}
          onApplied={onApplied}
          onDone={() => setPending(null)}
        />
      )}
    </Panel>
  );
}

/** cooling: น้ำออก < น้ำกลับ ; heating: น้ำออก > น้ำกลับ (ตรวจซ้ำที่ backend) */
const SP_PAIR: Record<SetpointKey, [SetpointKey, 'lt' | 'gt']> = {
  sp_cool_owt: ['sp_cool_rwt', 'lt'],
  sp_cool_rwt: ['sp_cool_owt', 'gt'],
  sp_heat_owt: ['sp_heat_rwt', 'gt'],
  sp_heat_rwt: ['sp_heat_owt', 'lt'],
};
const isSp = (k: SetpointKey | ServiceKey): k is SetpointKey => k in CHILLER_SETPOINTS;
const limitOf = (k: SetpointKey | ServiceKey) => (isSp(k) ? { ...CHILLER_SETPOINTS[k], unit: '°C', verified: true } : CHILLER_SERVICE[k]);
const valueOf = (k: SetpointKey | ServiceKey, r: ChillerReading) => (isSp(k) ? r.sp[k] : r.svc[k]);
/** ลำดับ setpoint: น้ำกลับ cooling ก่อน (หน้า Service ตั้ง Control Basis = Inlet Water → เครื่องคุมตามน้ำกลับ) */
const SP_ORDER: SetpointKey[] = ['sp_cool_rwt', 'sp_cool_owt', 'sp_heat_rwt', 'sp_heat_owt'];
/** setpoint ที่เครื่องใช้คุม (cooling) ตาม Control Basis จริง (reg 13: 1 = น้ำออก) ; ไม่มีข้อมูล → ถือว่าน้ำกลับ (ค่าที่ตั้งไว้) */
const controlKeyOf = (r: ChillerReading): SetpointKey => (r.basis.control === 1 ? 'sp_cool_owt' : 'sp_cool_rwt');

function paramError(k: SetpointKey | ServiceKey, value: string, r: ChillerReading): string | null {
  const lim = limitOf(k);
  const v = Number(value);
  if (value.trim() === '' || !Number.isInteger(v)) return 'value_invalid';
  if (v < lim.min || v > lim.max) return 'out_of_range';
  if (v === valueOf(k, r)) return 'same_value';
  if (isSp(k)) {
    const [other, op] = SP_PAIR[k];
    const o = r.sp[other];
    if (o !== null && ((op === 'lt' && v >= o) || (op === 'gt' && v <= o))) return 'setpoint_order';
  }
  return null;
}

/** แผงค่าที่ปรับได้ — kind 'sp' = setpoint (reg 5–8) ; 'svc' = พารามิเตอร์หน้า Service (ปรับได้เมื่อยืนยันตำแหน่ง register แล้ว) */
function ParamPanel({ unit, r, canControl, onApplied, kind }: { unit: PointConfig; r: ChillerReading; canControl: boolean; onApplied: OnApplied; kind: 'sp' | 'svc' }) {
  const { t } = useTranslation();
  const [edit, setEdit] = useState<SetpointKey | ServiceKey | null>(null);
  const [value, setValue] = useState('');
  const why = blockedReason(unit, r);
  const controlKey = controlKeyOf(r);
  const keys: (SetpointKey | ServiceKey)[] = kind === 'sp' ? [controlKey, ...SP_ORDER.filter((k) => k !== controlKey)] : SERVICE_KEYS;
  const ns = kind === 'sp' ? 'chiller_page.sp' : 'chiller_page.svc';
  const lim = edit ? limitOf(edit) : null;
  const valueErr = edit ? paramError(edit, value, r) : null;
  const fmt = (v: number | null, u: string) => (v === null ? '—' : `${fmtNum(v, 0)} ${u}`);

  const { busy, run, swal } = useSendCommand(unit, onApplied);
  /** ยืนยันครั้งเดียว (SweetAlert) แล้วส่ง — backend ยังตรวจช่วงค่า / ลำดับ setpoint / การยืนยัน register / ความถี่ / สิทธิ์ / บันทึก Audit Log */
  const next = async () => {
    if (!edit || !lim || valueErr || busy) return;
    const v = Number(value);
    const label = `${t(`${ns}.${edit}`)}: ${fmt(valueOf(edit, r), lim.unit)} → ${v} ${lim.unit}`;
    const ok = await swal.confirm({ title: t('chiller_page.sp.confirm_title'), message: label, confirmButtonText: t('chiller_page.sp.apply') });
    if (!ok.isConfirmed) return;
    if (await run({ command: 'setpoint', key: edit, value: v }, label)) setEdit(null);
  };

  return (
    <Panel title={t(`${ns}.title`)} icon={kind === 'sp' ? <Gauge className="h-4 w-4" /> : <Settings2 className="h-4 w-4" />}>
      {kind === 'sp' && (
        <p className="mb-3 rounded-lg bg-cyan-50 px-3 py-2 text-xs font-semibold text-cyan-800 dark:bg-cyan-500/10 dark:text-cyan-300">{t(r.basis.control === 1 ? 'chiller_page.sp.control_basis_owt' : 'chiller_page.sp.control_basis')}</p>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {keys.map((k) => {
          const l = limitOf(k);
          const v = valueOf(k, r);
          const main = kind === 'sp' && k === controlKey;
          return (
            <div key={k} className={`flex items-center justify-between rounded-xl border px-3 py-2.5 ${main ? 'border-cyan-300 bg-cyan-50/60 dark:border-cyan-700 dark:bg-cyan-500/10' : 'border-gray-100 dark:border-gray-800'}`}>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-gray-600 dark:text-gray-300">
                  {t(`${ns}.${k}`)}
                  {main && <span className="ml-1.5 rounded-full bg-cyan-600 px-1.5 py-0.5 text-[10px] font-bold text-white">{t('chiller_page.sp.controls')}</span>}
                </div>
                <div className="text-[11px] text-gray-400">
                  {t('chiller_page.sp.range_u', { min: l.min, max: l.max, u: l.unit })}
                  {!l.verified && <span className="ml-1 text-amber-600 dark:text-amber-400">· {t('chiller_page.svc.unverified')}</span>}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xl font-bold text-gray-900 dark:text-white">
                  {fmtNum(v, 0)}
                  {v !== null && <span className="ml-0.5 text-xs text-gray-400">{l.unit}</span>}
                </span>
                {canControl && (
                  <button
                    type="button"
                    disabled={!!why || !l.verified}
                    title={!l.verified ? t('chiller_page.svc.unverified_hint') : why ? t(`chiller_page.blocked.${why}`) : t('chiller_page.sp.edit')}
                    onClick={() => {
                      setEdit(k);
                      setValue(v === null ? '' : String(v));
                    }}
                    className="rounded-lg border border-gray-300 p-1.5 text-gray-600 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-700 dark:text-gray-300"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {canControl && why && <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">{t(`chiller_page.blocked.${why}`)}</p>}
      <p className="mt-3 text-[11px] text-gray-400">{t(`${ns}.note`)}</p>
      {kind === 'svc' && <ChoiceRows unit={unit} r={r} canControl={canControl} why={why} onApplied={onApplied} />}

      {edit && lim && (
        <Modal isOpen onClose={() => !busy && setEdit(null)} size="md">
          <div className="p-6">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white">{t(`${ns}.${edit}`)}</h3>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              {t('chiller_page.sp.current')}: <b>{fmt(valueOf(edit, r), lim.unit)}</b> · {t('chiller_page.sp.range_u', { min: lim.min, max: lim.max, u: lim.unit })}
            </p>
            <input
              autoFocus
              type="number"
              step={1}
              min={lim.min}
              max={lim.max}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void next()}
              className="mt-4 h-11 w-full rounded-lg border border-gray-300 px-3 text-lg font-bold dark:border-gray-700 dark:bg-gray-900 dark:text-white"
            />
            {valueErr && value.trim() !== '' && <p className="mt-1 text-xs text-error-600">{t(`chiller_page.blocked.${valueErr}`, { min: lim.min, max: lim.max })}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setEdit(null)} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 dark:border-gray-700 dark:text-gray-300">
                {t('chiller_page.ctl.cancel')}
              </button>
              <button type="button" disabled={!!valueErr || busy} onClick={() => void next()} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {busy ? t('chiller_page.ctl.sending') : t('chiller_page.sp.apply')}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </Panel>
  );
}

/** ชื่อตัวเลือก (Control Basis / Temp-diff / Power Down Memory) */
function choiceLabel(t: (k: string) => string, k: ChoiceKey, v: number | null): string {
  if (v === null) return '—';
  if (k === 'svc_rwt_owt_diff') return `${v} °C`;
  if (k === 'svc_control_basis') return t(v === 1 ? 'chiller_page.svc.basis_owt' : 'chiller_page.svc.basis_rwt');
  return t(v ? 'chiller_page.svc.enable' : 'chiller_page.svc.disable');
}

/** ค่าแบบตัวเลือกของหน้า Service — กดตัวเลือกใหม่ → ยืนยันครั้งเดียว → ส่ง (backend ตรวจค่าซ้ำ + อ่านกลับ) */
function ChoiceRows({ unit, r, canControl, why, onApplied }: { unit: PointConfig; r: ChillerReading; canControl: boolean; why: string | null; onApplied: OnApplied }) {
  const { t } = useTranslation();
  const { busy, run, swal } = useSendCommand(unit, onApplied);
  const pick = async (k: ChoiceKey, v: number) => {
    const cur = r.choice[k];
    if (busy || why || v === cur) return;
    const label = `${t(`chiller_page.svc.${k}`)}: ${choiceLabel(t, k, cur)} → ${choiceLabel(t, k, v)}`;
    const warn =
      k === 'svc_control_basis'
        ? t(v === 1 ? 'chiller_page.svc.basis_warn_owt' : 'chiller_page.svc.basis_warn_rwt', { owt: fmtNum(r.sp.sp_cool_owt, 0), rwt: fmtNum(r.sp.sp_cool_rwt, 0) })
        : k === 'svc_power_memory' && v === 1
          ? t('chiller_page.svc.memory_hint')
          : '';
    const ok = await swal.confirm({ title: t('chiller_page.sp.confirm_title'), message: warn ? `${label} — ${warn}` : label, confirmButtonText: t('chiller_page.sp.apply') });
    if (ok.isConfirmed) await run({ command: 'setpoint', key: k, value: v }, label);
  };
  return (
    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
      {CHOICE_KEYS.map((k) => (
        <div key={k} className="rounded-xl border border-gray-100 px-3 py-2.5 dark:border-gray-800">
          <div className="text-xs font-semibold text-gray-600 dark:text-gray-300">{t(`chiller_page.svc.${k}`)}</div>
          <div className="mt-1.5 flex gap-1">
            {CHILLER_CHOICES[k].map((v) => {
              const on = r.choice[k] === v;
              return (
                <button
                  key={v}
                  type="button"
                  disabled={!canControl || on || busy || !!why}
                  title={why ? t(`chiller_page.blocked.${why}`) : undefined}
                  onClick={() => void pick(k, v)}
                  className={`flex-1 rounded-lg border px-2 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed ${
                    on
                      ? 'border-brand-500 bg-brand-500 text-white'
                      : 'border-gray-300 text-gray-600 hover:bg-gray-50 disabled:opacity-40 dark:border-gray-700 dark:text-gray-300'
                  }`}
                >
                  {choiceLabel(t, k, v)}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** ยืนยัน 2 ชั้น: (1) ยืนยันว่าตรวจหน้างานแล้ว (2) พิมพ์คำยืนยัน (ON / OFF / ค่าใหม่) แล้วกดส่ง (รอ 3 วินาที) */
type OnApplied = (key: string, value: number) => void;
const TOAST_ICON: Record<'ok' | 'warn' | 'error', 'success' | 'warning' | 'error'> = { ok: 'success', warn: 'warning', error: 'error' };

/** ส่งคำสั่ง → แสดงค่าอ่านกลับทันที + แจ้งผลด้วย toast ด้านล่าง ; คืน true ถ้าส่งถึงเครื่อง */
function useSendCommand(unit: PointConfig, onApplied: OnApplied) {
  const { t } = useTranslation();
  const reload = usePointsStore((s) => s.load);
  const swal = useSwalAlert();
  const [busy, setBusy] = useState(false);
  const toast = (tone: 'ok' | 'warn' | 'error', text: string) =>
    void swal.Toast({ icon: TOAST_ICON[tone], title: text, timer: tone === 'ok' ? 4000 : 7000, timerProgressBar: true });
  const run = async (cmd: ChillerCommand, label: string): Promise<boolean> => {
    setBusy(true);
    try {
      const res = await sendChillerCommand(unit.id, cmd);
      void reload('chiller', true);
      if (res.readBack !== null && res.readBack !== undefined) onApplied(res.key, res.readBack);
      if (res.verified) toast('ok', t('chiller_page.ctl.sent_verified', { cmd: label }));
      else toast('warn', t('chiller_page.ctl.sent_unverified', { cmd: label, v: res.readBack ?? '—' }));
      return true;
    } catch (e) {
      const reason = (e as { response?: { data?: { detail?: { reason?: string } } } })?.response?.data?.detail?.reason;
      toast('error', reason ? t(`chiller_page.blocked.${reason}`, { defaultValue: reason }) : t('chiller_page.ctl.send_failed'));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run, swal };
}

function ConfirmCommand({ unit, p, onClose, onDone, onApplied }: { unit: PointConfig; p: Pending; onClose: () => void; onDone: () => void; onApplied: OnApplied }) {
  const { t, i18n } = useTranslation();
  const [step, setStep] = useState<1 | 2>(1);
  const [checked, setChecked] = useState(false);
  const [typed, setTyped] = useState('');
  const [wait, setWait] = useState(3);
  const { busy, run } = useSendCommand(unit, onApplied);
  useEffect(() => {
    if (step !== 2) return;
    setWait(3);
    const id = setInterval(() => setWait((w) => (w > 0 ? w - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [step]);

  const send = async () => {
    await run(p.cmd, p.label);
    onDone();
  };

  return (
    <Modal isOpen onClose={busy ? () => undefined : onClose} size="lg">
      <div className="p-6">
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">
          {t('chiller_page.ctl.step', { n: step })} · {pointName(unit, !!i18n.language?.startsWith('en'))}
        </div>
        <h3 className="flex items-center gap-2 text-lg font-bold text-gray-900 dark:text-white">
          {p.icon}
          {p.label}
        </h3>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{p.desc}</p>
        {step === 1 ? (
          <>
            <label className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
              <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              {t('chiller_page.ctl.check_site')}
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 dark:border-gray-700 dark:text-gray-300">
                {t('chiller_page.ctl.cancel')}
              </button>
              <button type="button" disabled={!checked} onClick={() => setStep(2)} className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                {t('chiller_page.ctl.next')}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="mt-4">
              <label className="text-sm text-gray-700 dark:text-gray-300">{t('chiller_page.ctl.type_word', { word: p.word })}</label>
              <input
                autoFocus
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-gray-300 px-3 font-mono text-sm uppercase dark:border-gray-700 dark:bg-gray-900 dark:text-white"
              />
            </div>
            <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">{t('chiller_page.ctl.audit_note')}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 dark:border-gray-700 dark:text-gray-300">
                {t('chiller_page.ctl.cancel')}
              </button>
              <button
                type="button"
                disabled={busy || wait > 0 || typed.trim().toUpperCase() !== p.word}
                onClick={send}
                className={`rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-50 ${p.cls}`}
              >
                {busy ? t('chiller_page.ctl.sending') : wait > 0 ? `${t('chiller_page.ctl.send')} (${wait})` : t('chiller_page.ctl.send')}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ กราฟอุณหภูมิน้ำ (วัน / สัปดาห์ / เดือน / ปี) */
function HistoryPanel({ unit }: { unit: PointConfig }) {
  const { t, i18n } = useTranslation();
  const isEn = !!i18n.language?.startsWith('en');
  const base = useChartBase();
  // unit เป็นอ็อบเจ็กต์ใหม่ทุกครั้งที่โพล: ใช้คีย์ข้อความกันกราฟวาดใหม่
  const metricKey = ['total_owt_c', 'total_iwt_c', 'sp_cool_owt'].filter((k) => isOn(unit, k)).join(',');
  const series = useMemo(() => (metricKey ? metricKey.split(',') : []).map((metric) => ({ id: unit.id, metric })), [unit.id, metricKey]);
  // ใช้ช่วงเวลาเดียวกับกราฟทุกใบในหน้ารายละเอียด (effPeriod)
  const { effPeriod: period, setEffPeriod } = useChillerChartPrefs();
  // แบบกราฟกำลังผลิตของโซล่า: วัน/สัปดาห์ = เส้น (area) · เดือน/ปี = แท่งค่าเฉลี่ยรายวัน/รายปี
  const h = useDetailHistory(series, period, 'chiller', () => 'avg', 1, isEn);
  const { isBar, start, end } = h;
  const chart = useMemo(() => {
    const s = series.map(({ metric }) => ({ name: t(`chiller_page.series.${metric}`), data: h.values[metric] ?? [] }));
    return { cats: h.cats, s };
  }, [h, series, t]);
  const options = useMemo<ApexOptions>(
    () =>
      base({
        colors: ['#06b6d4', '#f97316', '#64748b'],
        yaxis: { decimalsInFloat: 1, title: { text: '°C' }, labels: { formatter: (v: number) => fmtNum(v, 1) } },
        legend: { position: 'top', horizontalAlign: 'left' },
        noData: { text: t('points.no_history') },
        ...(isBar
          ? {
              chart: { type: 'bar', id: 'chiller-detail-temp' },
              fill: { opacity: 1 },
              stroke: { show: false },
              plotOptions: { bar: { columnWidth: period === 'month' ? '75%' : '55%', borderRadius: 2 } },
              xaxis: { categories: h.labels, labels: { rotate: -45, hideOverlappingLabels: true }, tooltip: { enabled: false } },
              tooltip: { shared: true, intersect: false, y: { formatter: (v: number) => `${fmtNum(v, 1)} °C` } },
            }
          : {
              chart: { type: 'area', id: 'chiller-detail-temp' },
              stroke: { width: [2, 2, 1.5], curve: 'smooth', dashArray: [0, 0, 5] },
              fill: { type: 'gradient', gradient: { opacityFrom: 0.3, opacityTo: 0.02 } },
              xaxis: { type: 'datetime', categories: chart.cats, min: start.getTime(), max: end.getTime(), labels: { datetimeUTC: false, format: TREND[period].fmt }, tooltip: { enabled: false } },
              tooltip: { shared: true, x: { format: TREND[period].tip }, y: { formatter: (v: number) => `${fmtNum(v, 1)} °C` } },
            }),
      }),
    [base, chart, period, start, end, t, isBar, h.labels],
  );
  const sum = useMemo(() => {
    const o = h.values.total_owt_c ?? [];
    const i = h.values.total_iwt_c ?? [];
    return { owt: avg(o), iwt: avg(i), dt: avg(o.map((v, k) => (v !== null && i[k] != null ? (i[k] as number) - v : null))) };
  }, [h]);
  if (series.length === 0) return null;
  return (
    <Panel title={t(`chiller_page.history_${period}`)} icon={<Activity className="h-4 w-4" />} action={<PeriodPicker value={period} onChange={setEffPeriod} />} className="flex h-full flex-col">
      <LegendChart key={period} options={options} series={chart.s} type={isBar ? 'bar' : 'area'} height={CHART_H} />
      {/* สรุปของช่วงที่เลือก (แบบการ์ดภาระเครื่อง) */}
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Tile label={t('chiller_page.temp_sum.owt_avg')} value={fmtNum(sum.owt, 1)} unit="°C" />
        <Tile label={t('chiller_page.temp_sum.iwt_avg')} value={fmtNum(sum.iwt, 1)} unit="°C" />
        <Tile label={t('chiller_page.temp_sum.dt_avg')} value={fmtNum(sum.dt, 1)} unit="°C" />
      </div>
    </Panel>
  );
}
