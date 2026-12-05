import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { URL } from '@/api';
import dayjs from 'dayjs';
import { BellRing, CheckCheck, CircleCheck, Download, History, RotateCcw, Search, Settings2, Volume2, VolumeX } from 'lucide-react';
import PageMeta from '@/components/common/page/PageMeta';
import PageBreadcrumb from '@/components/common/navigation/PageBreadCrumb';
import DateField from '@/components/form/DateField';
import { LevelBadge, SeverityPill } from '@/components/common/utility-alarms/shared';
import { card, inputCls, useFmtDuration } from '@/components/common/utility-alarms/meta';
import { SEV_TONE, SOURCE_ICON, alarmValueText, topSeverity, useSourceName } from '@/components/common/alarm-center/alarmMeta';
import { useHasPermission } from '@/hooks/usePermission';
import useSwalAlert from '@/hooks/useSwalAlert';
import { csvField, downloadCsv } from '@/utils/export/csv';
import { getUtilityAlarmEvents } from '@/api/utilities/utilitiesApi';
import { getAlertEvents } from '@/api/alerts/alertEvents';
import { backendBridge } from '@/lib/mqtt/backendBridge';
import {
  acknowledgeAlarms,
  fromPurified,
  fromUtility,
  SOURCE_ALARMS_PATH,
  useActiveAlarms,
  useAllowedSources,
  type AlarmSource,
  type CenterAlarm,
} from '@/lib/alarmCenter';
import { setAlarmMuted, useAlarmMuted } from '@/lib/alarmSound';
import type { AlarmSeverity } from '@/lib/utilityAlarms/types';

type Tab = 'active' | 'history';
type RangePreset = '24h' | '7d' | '30d' | 'custom';
type StatusFilter = 'all' | 'active' | 'ended' | 'unack' | 'ack';
const PAGE_SIZES = [20, 50, 100];

/** หน้า Alarm รวมทุกระบบ — route: URL.ALARMS (/alarms) */
export default function AlarmCenterPage() {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const swal = useSwalAlert();
  const fmtDur = useFmtDuration();
  const sourceName = useSourceName();
  const canAck = useHasPermission('alarm:acknowledge');
  const canExport = useHasPermission('alarm:export');
  const allowed = useAllowedSources();
  const active = useActiveAlarms();
  const muted = useAlarmMuted();
  const canDisplaySettings = useHasPermission('alarm:display_settings');
  // การ์ดสรุป = alarm ที่ยังไม่จบจริง (ไม่ขึ้นกับการตั้งค่าการแสดงผลของกระดิ่ง)
  const activeBySource = useMemo(() => {
    const m = new Map<AlarmSource, { active: number; unacked: number }>();
    for (const a of active.active) {
      const c = m.get(a.source) ?? { active: 0, unacked: 0 };
      c.active++;
      if (!a.acknowledged) c.unacked++;
      m.set(a.source, c);
    }
    return m;
  }, [active.active]);

  const [tab, setTab] = useState<Tab>('active');
  const [source, setSource] = useState<'all' | AlarmSource>('all');
  const [severity, setSeverity] = useState<'all' | AlarmSeverity>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [q, setQ] = useState('');
  const [preset, setPreset] = useState<RangePreset>('24h');
  const [fromDate, setFromDate] = useState(dayjs().subtract(6, 'day').format('YYYY-MM-DD'));
  const [toDate, setToDate] = useState(dayjs().format('YYYY-MM-DD'));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  /* ---------- ประวัติ (โหลดเมื่อเปิดแท็บประวัติ) ---------- */
  const [rangeKey, setRangeKey] = useState(0); // กดโหลดใหม่ / มี alarm เปลี่ยน → โหลดใหม่
  const [fromMs, toMs] = useMemo(() => {
    const now = Date.now();
    if (preset === '24h') return [now - 86_400_000, now];
    if (preset === '7d') return [dayjs(now).subtract(6, 'day').startOf('day').valueOf(), now];
    if (preset === '30d') return [dayjs(now).subtract(29, 'day').startOf('day').valueOf(), now];
    return [dayjs(fromDate).startOf('day').valueOf(), dayjs(toDate).endOf('day').valueOf()];
    // rangeKey: ช่วงเวลาแบบ "ล่าสุด" ขยับตามเวลาปัจจุบันทุกครั้งที่โหลดใหม่
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, fromDate, toDate, rangeKey]);
  const [history, setHistory] = useState<CenterAlarm[]>([]);
  const [histLoading, setHistLoading] = useState(false);
  const [histError, setHistError] = useState(false);
  const allowedKey = allowed.join(',');
  useEffect(() => {
    if (tab !== 'history') return;
    let alive = true;
    const ok = new Set(allowedKey.split(','));
    const start = new Date(fromMs).toISOString();
    const end = new Date(toMs).toISOString();
    setHistLoading(true);
    Promise.allSettled([
      getUtilityAlarmEvents({ start, end, limit: 2000 }).then((r) => r.items.filter((e) => ok.has(e.system)).map(fromUtility)),
      ok.has('purified') ? getAlertEvents({ start_time: start, stop_time: end, limit: 2000 }).then((r) => r.items.map(fromPurified)) : Promise.resolve([] as CenterAlarm[]),
    ]).then(([u, p]) => {
      if (!alive) return;
      const m = new Map<string, CenterAlarm>();
      for (const r of [u, p]) if (r.status === 'fulfilled') r.value.forEach((a) => m.set(a.key, a));
      setHistory([...m.values()].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)));
      setHistError(u.status === 'rejected' || p.status === 'rejected');
      setHistLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [tab, fromMs, toMs, allowedKey]);
  // alarm เกิด / จบ / รับทราบ (ระบบ utility แจ้งทาง WebSocket) → โหลดประวัติใหม่
  useEffect(() => {
    if (tab !== 'history') return;
    let tm: ReturnType<typeof setTimeout> | undefined;
    const off = backendBridge.onAlarm(() => {
      clearTimeout(tm);
      tm = setTimeout(() => setRangeKey((n) => n + 1), 800);
    });
    return () => {
      clearTimeout(tm);
      off();
    };
  }, [tab]);

  // ชุดข้อมูลของแท็บ: กำลังเกิด = alarm สด (อัปเดตทันที) ; ประวัติ = ช่วงเวลาที่เลือก + รวม alarm ที่ยังไม่จบที่เริ่มก่อนช่วงนั้น
  const all = useMemo(() => {
    if (tab === 'active') return active.active;
    const m = new Map(history.map((a) => [a.key, a]));
    for (const a of active.all) m.set(a.key, a); // สถานะล่าสุดของรายการที่ยังไม่จบ
    return [...m.values()].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  }, [tab, active.active, active.all, history]);

  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return all.filter(
      (a) =>
        (source === 'all' || a.source === source) &&
        (severity === 'all' || a.severity === severity) &&
        (status === 'all' ||
          (status === 'active' && !a.endedAt) ||
          (status === 'ended' && !!a.endedAt) ||
          (status === 'unack' && !a.acknowledged) ||
          (status === 'ack' && a.acknowledged)) &&
        (!kw || [a.nameTh, a.nameEn, a.deviceTh, a.deviceEn, sourceName(a.source)].some((x) => x.toLowerCase().includes(kw))),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, source, severity, status, q, i18n.language]);

  useEffect(() => {
    setPage(1);
    setSelected(new Set());
  }, [tab, source, severity, status, q, fromMs, toMs, pageSize]);
  useEffect(() => {
    if (tab === 'active' && (status === 'active' || status === 'ended')) setStatus('all');
  }, [tab, status]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const rows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const selectable = rows.filter((a) => !a.acknowledged);
  const byKey = useMemo(() => new Map(all.map((a) => [a.key, a])), [all]);

  const acknowledge = async (items: CenterAlarm[]) => {
    if (!items.length || busy) return;
    if (items.length > 1) {
      const res = await swal.confirm({ title: t('alarm_center.ack_all_title'), message: t('alarm_center.ack_all_text', { n: items.length }) });
      if (!res.isConfirmed) return;
    }
    setBusy(true);
    try {
      await acknowledgeAlarms(items);
      setSelected(new Set());
      if (tab === 'history') setRangeKey((n) => n + 1);
      swal.Toast({ message: t('utility_alarms.report.ack_done', { n: items.length }) });
    } catch (e) {
      console.error('[alarm-center] acknowledge failed:', e);
      const forbidden = (e as { response?: { status?: number } })?.response?.status === 403;
      swal.error({ message: t(forbidden ? 'utility_alarms.report.ack_forbidden' : 'utility_alarms.report.ack_failed') });
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    const head = ['started_at', 'ended_at', 'duration_sec', 'system', 'device', 'alarm', 'level', 'severity', 'value', 'limit', 'unit', 'acknowledged', 'ack_by', 'ack_at'];
    const lines = filtered.map((a) =>
      [
        dayjs(a.startedAt).format('YYYY-MM-DD HH:mm:ss'),
        a.endedAt ? dayjs(a.endedAt).format('YYYY-MM-DD HH:mm:ss') : '',
        a.durationSec,
        sourceName(a.source),
        isEn ? a.deviceEn : a.deviceTh,
        isEn ? a.nameEn : a.nameTh,
        a.level ?? '',
        a.severity,
        a.value,
        a.limit,
        a.unit,
        a.acknowledged ? 'yes' : 'no',
        a.ackBy,
        a.ackAt ? dayjs(a.ackAt).format('YYYY-MM-DD HH:mm:ss') : '',
      ]
        .map(csvField)
        .join(','),
    );
    const name = tab === 'active' ? `alarms_active_${dayjs().format('YYYYMMDD_HHmm')}` : `alarms_${dayjs(fromMs).format('YYYYMMDD')}-${dayjs(toMs).format('YYYYMMDD')}`;
    downloadCsv([head.join(','), ...lines].join('\n'), `${name}.csv`, { dated: false });
  };

  const resetFilters = () => {
    setSource('all');
    setSeverity('all');
    setStatus('all');
    setQ('');
  };

  const tabBtn = (k: Tab, icon: React.ReactNode, label: string) => (
    <button
      type="button"
      onClick={() => setTab(k)}
      className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-medium transition ${tab === k ? 'bg-white text-gray-900 shadow-theme-xs dark:bg-gray-800 dark:text-white' : 'text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-white'}`}
    >
      {icon}
      {label}
    </button>
  );
  const presetBtn = (p: RangePreset) => (
    <button
      key={p}
      type="button"
      onClick={() => setPreset(p)}
      className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${preset === p ? 'bg-white text-gray-900 shadow-theme-xs dark:bg-gray-800 dark:text-white' : 'text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-white'}`}
    >
      {t(`utility_alarms.report.range.${p}`)}
    </button>
  );

  return (
    <div className="space-y-5 pb-6">
      <PageMeta title={t('alarm_center.page_title')} description="All-system alarms" />
      <PageBreadcrumb pageTitle={t('alarm_center.page_title')} />

      {/* ---------- สรุปตามระบบ (กดเพื่อกรอง) ---------- */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {allowed.map((s) => {
          const c = activeBySource.get(s) ?? { active: 0, unacked: 0 };
          const on = source === s;
          const sv = topSeverity(active.active.filter((a) => a.source === s)) ?? 'critical';
          return (
            <button
              key={s}
              type="button"
              onClick={() => setSource(on ? 'all' : s)}
              className={`${card} p-4 text-left transition hover:border-brand-300 dark:hover:border-brand-500/50 ${on ? 'ring-2 ring-brand-500/60' : ''} ${c.unacked ? SEV_TONE[sv].border : ''}`}
            >
              <span className="flex items-center gap-2">
                <span className={`flex size-8 items-center justify-center rounded-lg ${SOURCE_ICON[s].tone}`}>{SOURCE_ICON[s].icon}</span>
                <span className="min-w-0 truncate text-xs font-medium text-gray-600 dark:text-gray-300">{sourceName(s)}</span>
              </span>
              <span className="mt-3 flex items-baseline gap-2">
                <span className={`text-2xl font-bold ${c.active ? SEV_TONE[sv].text : 'text-gray-800 dark:text-white/90'}`}>{c.active}</span>
                <span className="text-xs text-gray-500 dark:text-gray-400">{t('alarm_center.active_short')}</span>
              </span>
              <span className={`mt-0.5 block text-xs ${c.unacked ? 'font-semibold text-warning-600 dark:text-warning-400' : 'text-gray-400'}`}>
                {c.active ? t('alarm_center.unacked_n', { n: c.unacked }) : t('alarm_center.normal')}
              </span>
            </button>
          );
        })}
      </div>

      {/* ---------- แท็บ + ตัวกรอง ---------- */}
      <div className={`${card} p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg bg-gray-100 p-0.5 dark:bg-gray-900">
            {tabBtn('active', <BellRing className="size-4" />, `${t('alarm_center.tab_active')} (${active.active.length})`)}
            {tabBtn('history', <History className="size-4" />, t('alarm_center.tab_history'))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setAlarmMuted(!muted)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition ${!muted ? 'border-brand-300 bg-brand-50 text-brand-700 dark:border-brand-500/40 dark:bg-brand-500/10 dark:text-brand-300' : 'border-gray-300 text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5'}`}
              title={t('alarm_center.mute_hint')}
            >
              {!muted ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
              {!muted ? t('alarm_center.device_sound_on') : t('alarm_center.device_sound_off')}
            </button>
            {canDisplaySettings && (
              <Link
                to={`${URL.SETTINGS}?tab=alarm`}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-500 px-3 text-sm font-medium text-white hover:bg-brand-600"
              >
                <Settings2 className="size-4" />
                {t('alarm_center.display_settings')}
              </Link>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-gray-100 pt-4 dark:border-gray-700">
          {tab === 'history' && (
            <>
              <div>
                <p className="mb-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">{t('utility_alarms.report.range.label')}</p>
                <div className="inline-flex rounded-lg bg-gray-100 p-0.5 dark:bg-gray-900">{(['24h', '7d', '30d', 'custom'] as RangePreset[]).map(presetBtn)}</div>
              </div>
              {preset === 'custom' && (
                <div className="flex items-end gap-2">
                  <div className="text-xs text-gray-500 dark:text-gray-400">
                    <span className="mb-1.5 block font-medium">{t('utility_alarms.report.from')}</span>
                    <DateField
                      variant="sm"
                      className="w-40"
                      aria-label={t('utility_alarms.report.from')}
                      value={dayjs(fromDate).toDate()}
                      max={dayjs(toDate).toDate()}
                      onChange={(d) => setFromDate(dayjs(d).format('YYYY-MM-DD'))}
                    />
                  </div>
                  <div className="text-xs text-gray-500 dark:text-gray-400">
                    <span className="mb-1.5 block font-medium">{t('utility_alarms.report.to')}</span>
                    <DateField
                      variant="sm"
                      className="w-40"
                      aria-label={t('utility_alarms.report.to')}
                      value={dayjs(toDate).toDate()}
                      min={dayjs(fromDate).toDate()}
                      max={dayjs().toDate()}
                      onChange={(d) => setToDate(dayjs(d).format('YYYY-MM-DD'))}
                    />
                  </div>
                </div>
              )}
            </>
          )}
          <label className="text-xs text-gray-500 dark:text-gray-400">
            <span className="mb-1.5 block font-medium">{t('alarm_center.system')}</span>
            <select className={`custom-scrollbar ${inputCls} w-48`} value={source} onChange={(e) => setSource(e.target.value as 'all' | AlarmSource)}>
              <option value="all">{t('alarm_center.all_systems')}</option>
              {allowed.map((s) => (
                <option key={s} value={s}>
                  {sourceName(s)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-gray-500 dark:text-gray-400">
            <span className="mb-1.5 block font-medium">{t('utility_alarms.report.severity')}</span>
            <select className={`custom-scrollbar ${inputCls} w-36`} value={severity} onChange={(e) => setSeverity(e.target.value as 'all' | AlarmSeverity)}>
              <option value="all">{t('utility_alarms.report.all')}</option>
              {(['critical', 'warning', 'info'] as AlarmSeverity[]).map((s) => (
                <option key={s} value={s}>
                  {t(`utility_alarms.severity.${s}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-gray-500 dark:text-gray-400">
            <span className="mb-1.5 block font-medium">{t('utility_alarms.report.status')}</span>
            <select className={`custom-scrollbar ${inputCls} w-40`} value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
              {((tab === 'active' ? ['all', 'unack', 'ack'] : ['all', 'active', 'ended', 'unack', 'ack']) as StatusFilter[]).map((s) => (
                <option key={s} value={s}>
                  {t(`utility_alarms.report.status_opt.${s}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-48 flex-1 text-xs text-gray-500 dark:text-gray-400">
            <span className="mb-1.5 block font-medium">{t('utility_alarms.report.search')}</span>
            <span className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
              <input className={`${inputCls} pl-9`} value={q} placeholder={t('alarm_center.search_ph')} onChange={(e) => setQ(e.target.value)} />
            </span>
          </label>
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              onClick={resetFilters}
              title={t('utility_alarms.report.reset')}
              className="inline-flex h-9 items-center rounded-lg border border-gray-300 px-3 text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
            >
              <RotateCcw className="size-4" />
            </button>
            {canExport && (
              <button
                type="button"
                onClick={exportCsv}
                disabled={!filtered.length}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-300 px-3 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
              >
                <Download className="size-4" /> CSV
              </button>
            )}
          </div>
        </div>
      </div>

      {(active.error || (tab === 'history' && histError)) && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{t('alarm_center.load_failed')}</div>
      )}

      {/* ---------- ตาราง ---------- */}
      <div className={`${card} overflow-hidden`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-5 py-3.5 dark:border-gray-700">
          <h3 className="text-base font-semibold text-gray-800 dark:text-white/90">
            {t('alarm_center.table_title', { n: filtered.length.toLocaleString() })}
            {tab === 'history' && histLoading && <span className="ml-2 text-xs font-normal text-gray-400">{t('alarm_center.loading')}</span>}
          </h3>
          {canAck && selected.size > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => acknowledge([...selected].map((k) => byKey.get(k)).filter((a): a is CenterAlarm => !!a))}
              className="inline-flex items-center gap-1.5 rounded-lg bg-warning-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-warning-600 disabled:opacity-60"
            >
              <CheckCheck className="size-4" /> {t('utility_alarms.report.ack_selected', { n: selected.size })}
            </button>
          )}
        </div>
        <div className="custom-scrollbar max-w-full overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead className="bg-gray-50 text-left text-xs font-semibold text-gray-500 dark:bg-white/[0.02] dark:text-gray-400">
              <tr>
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    className="size-4 accent-brand-500"
                    disabled={!canAck || !selectable.length}
                    checked={selectable.length > 0 && selectable.every((a) => selected.has(a.key))}
                    onChange={(ev) => setSelected(ev.target.checked ? new Set(selectable.map((a) => a.key)) : new Set())}
                  />
                </th>
                <th className="px-3 py-3">{t('utility_alarms.report.col.start')}</th>
                <th className="px-3 py-3">{t('alarm_center.system')}</th>
                <th className="px-3 py-3">{t('utility_alarms.report.col.sensor')}</th>
                <th className="px-3 py-3">{t('utility_alarms.report.col.level')}</th>
                <th className="px-3 py-3 text-right">{t('utility_alarms.report.col.value')}</th>
                <th className="px-3 py-3">{t('utility_alarms.report.col.end')}</th>
                <th className="px-3 py-3">{t('utility_alarms.report.col.duration')}</th>
                <th className="px-3 py-3 text-center">{t('utility_alarms.report.col.ack')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {rows.map((a) => {
                const dur = a.endedAt ? a.durationSec : Math.max(0, Math.round((Date.now() - Date.parse(a.startedAt)) / 1000));
                return (
                  <tr key={a.key} className={`transition-colors hover:bg-gray-50/80 dark:hover:bg-white/[0.02] ${!a.endedAt ? SEV_TONE[a.severity].row : ''}`}>
                    <td className="px-4 py-3">
                      {canAck && !a.acknowledged && (
                        <input
                          type="checkbox"
                          className="size-4 accent-brand-500"
                          checked={selected.has(a.key)}
                          onChange={(ev) => {
                            const next = new Set(selected);
                            if (ev.target.checked) next.add(a.key);
                            else next.delete(a.key);
                            setSelected(next);
                          }}
                        />
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-xs text-gray-600 dark:text-gray-400">{dayjs(a.startedAt).format('DD/MM/YYYY HH:mm:ss')}</td>
                    <td className="px-3 py-3">
                      <Link to={SOURCE_ALARMS_PATH[a.source]} className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-gray-700 hover:text-brand-600 dark:text-gray-300 dark:hover:text-brand-400">
                        <span className={`flex size-6 items-center justify-center rounded-md ${SOURCE_ICON[a.source].tone}`}>{SOURCE_ICON[a.source].icon}</span>
                        {sourceName(a.source)}
                      </Link>
                    </td>
                    <td className="px-3 py-3">
                      <span className="block font-medium text-gray-800 dark:text-white/90">{isEn ? a.nameEn : a.nameTh}</span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400">{isEn ? a.deviceEn : a.deviceTh}</span>
                    </td>
                    <td className="px-3 py-3">
                      <span className="flex items-center gap-1.5">
                        {a.level && <LevelBadge level={a.level} />}
                        <SeverityPill severity={a.severity} />
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-mono text-xs text-gray-700 dark:text-gray-300">{alarmValueText(a) || '–'}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs">
                      {a.endedAt ? (
                        <span className="font-mono text-gray-600 dark:text-gray-400">{dayjs(a.endedAt).format('DD/MM HH:mm:ss')}</span>
                      ) : (
                        <span className={`inline-flex items-center gap-1 font-semibold ${SEV_TONE[a.severity].text}`}>
                          <span className={`size-1.5 animate-pulse rounded-full ${SEV_TONE[a.severity].dot}`} />
                          {t('utility_alarms.report.status_opt.active')}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-xs text-gray-600 dark:text-gray-400">{fmtDur(dur)}</td>
                    <td className="px-3 py-3 text-center">
                      {a.acknowledged ? (
                        <span className="inline-flex items-center gap-1 text-xs text-success-600 dark:text-success-400" title={[a.ackBy, a.ackAt && dayjs(a.ackAt).format('DD/MM HH:mm')].filter(Boolean).join(' · ')}>
                          <CircleCheck className="size-4" />
                          {a.ackBy && a.source !== 'purified' ? a.ackBy : t('alarm_center.acked')}
                        </span>
                      ) : canAck ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => acknowledge([a])}
                          className="rounded-lg border border-warning-300 bg-warning-50 px-2.5 py-1 text-xs font-semibold text-warning-700 hover:bg-warning-100 disabled:opacity-60 dark:border-warning-500/40 dark:bg-warning-500/10 dark:text-warning-400"
                        >
                          {t('alarm_center.ack')}
                        </button>
                      ) : (
                        <span className="text-xs text-gray-400">–</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-14 text-center text-sm text-gray-500 dark:text-gray-400">
                    {tab === 'active' && !all.length ? (
                      <span className="inline-flex flex-col items-center gap-2">
                        <CircleCheck className="size-9 text-success-500" />
                        {t('alarm_center.none')}
                      </span>
                    ) : (
                      t('utility_alarms.report.empty')
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {filtered.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 px-5 py-3 text-xs text-gray-500 dark:border-gray-700 dark:text-gray-400">
            <label className="flex items-center gap-2 whitespace-nowrap">
              {t('alarm_center.rows_per_page')}
              <select className={`custom-scrollbar ${inputCls} h-8 w-20`} value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-gray-300 px-3 py-1 disabled:opacity-40 dark:border-gray-700">
                ‹
              </button>
              <span>
                {page} / {pages}
              </span>
              <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-gray-300 px-3 py-1 disabled:opacity-40 dark:border-gray-700">
                ›
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
