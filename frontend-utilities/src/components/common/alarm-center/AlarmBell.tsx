import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import dayjs from 'dayjs';
import { Bell, BellRing, Check, CheckCheck, CircleCheck, Map as MapIcon, Volume2, VolumeX } from 'lucide-react';
import { Dropdown } from '@/components/ui/dropdown/Dropdown';
import { LevelBadge, SeverityPill } from '@/components/common/utility-alarms/shared';
import { useFmtDuration } from '@/components/common/utility-alarms/meta';
import { SEV_TONE, SOURCE_ICON, alarmValueText, mapLinkOf, topSeverity, useSourceName } from '@/components/common/alarm-center/alarmMeta';
import { useAlarmDisplay } from '@/lib/alarmDisplay';
import { useHasPermission } from '@/hooks/usePermission';
import useSwalAlert from '@/hooks/useSwalAlert';
import { URL } from '@/api';
import { acknowledgeAlarms, SOURCE_ALARMS_PATH, useActiveAlarms, type CenterAlarm } from '@/lib/alarmCenter';
import { setAlarmMuted, useAlarmMuted } from '@/lib/alarmSound';

/**
 * กระดิ่ง Alarm รวมทุกระบบ — ที่ header และแถบควบคุมของโหมด HMI
 *   badge = จำนวน alarm ที่ยังไม่จบ ; ยังมีรายการที่ไม่รับทราบ → ปุ่มแดงกะพริบ + เสียงเตือน (ถ้าเปิดเสียง)
 */
export default function AlarmBell({ variant = 'header' }: { variant?: 'header' | 'hmi' }) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const navigate = useNavigate();
  const swal = useSwalAlert();
  const fmtDur = useFmtDuration();
  const sourceName = useSourceName();
  const canAck = useHasPermission('alarm:acknowledge');
  const { alarms, unacked, blink, bySource, error } = useActiveAlarms();
  const muted = useAlarmMuted();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const count = alarms.length;
  // กะพริบแดงเมื่อมีรายการยังไม่รับทราบของความรุนแรงที่ตั้งให้กะพริบ (เสียง / popup อยู่ใน AlarmNotifier)
  const ringing = blink;
  // สีกระดิ่ง = ความรุนแรงสูงสุด (critical แดง / warning เหลืองอำพัน / info ฟ้า)
  const cfg = useAlarmDisplay();
  const ringSev = topSeverity(alarms.filter((a) => !a.acknowledged && cfg[a.severity].blink)) ?? 'critical';
  const topSev = topSeverity(alarms) ?? 'critical';

  const ack = async (items: CenterAlarm[]) => {
    if (!items.length || busy) return;
    if (items.length > 1) {
      const res = await swal.confirm({ title: t('alarm_center.ack_all_title'), message: t('alarm_center.ack_all_text', { n: items.length }) });
      if (!res.isConfirmed) return;
    }
    setBusy(true);
    try {
      await acknowledgeAlarms(items);
    } catch (e) {
      console.error('[alarm-center] acknowledge failed:', e);
      const forbidden = (e as { response?: { status?: number } })?.response?.status === 403;
      swal.error({ message: t(forbidden ? 'utility_alarms.report.ack_forbidden' : 'utility_alarms.report.ack_failed') });
    } finally {
      setBusy(false);
    }
  };

  const btnBase = 'dropdown-toggle relative flex h-11 w-11 items-center justify-center rounded-full border transition-colors';
  const btnTone = ringing
    ? `${SEV_TONE[ringSev].ring} animate-pulse motion-reduce:animate-none`
    : count > 0
      ? SEV_TONE[topSev].soft
      : 'border-gray-200 bg-white text-gray-500 hover:bg-gray-100 hover:text-gray-700 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white';

  const unackedItems = alarms.filter((a) => !a.acknowledged);
  const shown = alarms.slice(0, 30);

  return (
    <div className="relative">
      <button
        type="button"
        className={`${btnBase} ${btnTone}`}
        onClick={() => setOpen((v) => !v)}
        aria-label={t('alarm_center.title')}
        title={count ? t('alarm_center.bell_title', { n: count, u: unacked }) : t('alarm_center.none')}
      >
        {count > 0 ? <BellRing className="size-5" /> : <Bell className="size-5" />}
        {count > 0 && (
          <span
            className={`absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold leading-none ring-2 ring-white dark:ring-gray-900 ${ringing ? SEV_TONE[ringSev].ringBadge : SEV_TONE[topSev].badge}`}
          >
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>

      <Dropdown
        isOpen={open}
        onClose={() => setOpen(false)}
        className={`absolute right-0 z-50 flex max-h-[min(560px,calc(100vh-6rem))] w-[400px] max-w-[calc(100vw-1.5rem)] flex-col rounded-2xl border border-gray-200 bg-white shadow-theme-lg dark:border-gray-800 dark:bg-gray-dark ${variant === 'hmi' ? 'mt-3' : 'mt-[17px]'}`}
      >
        {/* หัว: จำนวน + เสียง + รับทราบทั้งหมด */}
        <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-4 py-3 dark:border-gray-800">
          <div className="min-w-0">
            <h5 className="flex items-center gap-2 text-base font-semibold text-gray-800 dark:text-white/90">
              {t('alarm_center.title')}
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${count ? SEV_TONE[topSev].badge : 'bg-gray-100 text-gray-500 dark:bg-white/10 dark:text-gray-400'}`}>{count}</span>
            </h5>
            {count > 0 && <p className="text-xs text-gray-500 dark:text-gray-400">{t('alarm_center.unacked_n', { n: unacked })}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setAlarmMuted(!muted)}
              title={muted ? t('alarm_center.unmute_device') : t('alarm_center.mute_device')}
              className={`flex size-8 items-center justify-center rounded-lg border transition ${!muted ? 'border-brand-300 bg-brand-50 text-brand-600 dark:border-brand-500/40 dark:bg-brand-500/10 dark:text-brand-400' : 'border-gray-200 text-gray-500 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-white/5'}`}
            >
              {!muted ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
            </button>
            {canAck && unackedItems.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => ack(unackedItems)}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-warning-500 px-2.5 text-xs font-semibold text-white hover:bg-warning-600 disabled:opacity-60"
              >
                <CheckCheck className="size-3.5" />
                {t('alarm_center.ack_all')}
              </button>
            )}
          </div>
        </div>

        {/* สรุปตามระบบ */}
        {bySource.size > 0 && (
          <div className="flex flex-wrap gap-1.5 border-b border-gray-100 px-4 py-2.5 dark:border-gray-800">
            {[...bySource.entries()].map(([s, c]) => (
              <span key={s} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${SOURCE_ICON[s].tone}`}>
                {SOURCE_ICON[s].icon}
                {sourceName(s)} {c.active}
              </span>
            ))}
          </div>
        )}

        {/* รายการ */}
        <ul className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
          {error && (
            <li className="mx-3 mt-3 rounded-lg bg-error-50 px-3 py-2 text-xs text-error-700 dark:bg-error-500/10 dark:text-error-300">{t('alarm_center.load_failed')}</li>
          )}
          {count === 0 && (
            <li className="flex flex-col items-center gap-2 px-4 py-12 text-sm text-gray-500 dark:text-gray-400">
              <CircleCheck className="size-9 text-success-500" />
              {t('alarm_center.none')}
            </li>
          )}
          {shown.map((a) => {
            const since = a.endedAt ? a.durationSec : Math.max(0, Math.round((Date.now() - Date.parse(a.startedAt)) / 1000));
            return (
              <li key={a.key} className={`border-b border-gray-100 last:border-b-0 dark:border-gray-800 ${a.acknowledged ? '' : SEV_TONE[a.severity].row}`}>
                <div className="flex gap-3 px-4 py-3">
                  <span className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg ${SOURCE_ICON[a.source].tone}`}>{SOURCE_ICON[a.source].icon}</span>
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => {
                      setOpen(false);
                      navigate(SOURCE_ALARMS_PATH[a.source]);
                    }}
                  >
                    <span className="flex items-center gap-1.5">
                      {a.level ? <LevelBadge level={a.level} /> : <SeverityPill severity={a.severity} />}
                      <span className="truncate text-sm font-semibold text-gray-800 dark:text-white/90">{isEn ? a.nameEn : a.nameTh}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-gray-500 dark:text-gray-400">
                      {sourceName(a.source)} · {isEn ? a.deviceEn : a.deviceTh}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-gray-500 dark:text-gray-400">
                      <span className="font-mono">{dayjs(a.startedAt).format('DD/MM HH:mm')}</span>
                      <span>· {fmtDur(since)}</span>
                      {a.endedAt && <span className="rounded bg-gray-200 px-1 font-semibold text-gray-600 dark:bg-white/10 dark:text-gray-300">{t('alarm_center.cleared')}</span>}
                      {alarmValueText(a) && <span className="font-mono font-semibold text-gray-700 dark:text-gray-300">· {alarmValueText(a)}</span>}
                    </span>
                  </button>
                  <div className="flex shrink-0 flex-col items-end justify-center gap-1.5">
                    <button
                      type="button"
                      title={t('alarm_center.view_on_map')}
                      onClick={() => {
                        setOpen(false);
                        navigate(mapLinkOf(a));
                      }}
                      className="flex size-7 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:border-brand-300 hover:text-brand-600 dark:border-gray-700 dark:text-gray-400 dark:hover:text-brand-400"
                    >
                      <MapIcon className="size-3.5" />
                    </button>
                    {a.acknowledged ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success-600 dark:text-success-400" title={a.ackBy ?? ''}>
                        <Check className="size-3.5" />
                        {t('alarm_center.acked')}
                      </span>
                    ) : canAck ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => ack([a])}
                        className="rounded-lg border border-warning-300 bg-warning-50 px-2 py-1 text-[11px] font-semibold text-warning-700 hover:bg-warning-100 disabled:opacity-60 dark:border-warning-500/40 dark:bg-warning-500/10 dark:text-warning-400"
                      >
                        {t('alarm_center.ack')}
                      </button>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
          {count > shown.length && <li className="px-4 py-2 text-center text-xs text-gray-500 dark:text-gray-400">{t('alarm_center.more', { n: count - shown.length })}</li>}
        </ul>

        <Link
          to={URL.ALARMS}
          onClick={() => setOpen(false)}
          className="block border-t border-gray-100 px-4 py-3 text-center text-sm font-semibold text-brand-600 hover:bg-gray-50 dark:border-gray-800 dark:text-brand-400 dark:hover:bg-white/5"
        >
          {t('alarm_center.view_all')}
        </Link>
      </Dropdown>
    </div>
  );
}
