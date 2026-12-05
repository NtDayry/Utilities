import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BellRing, Box, CircleStop, Lock, Megaphone, MonitorUp, Play, RotateCcw, Save, Siren, Square, Volume2, VolumeX, Zap } from 'lucide-react';
import { SeverityPill, Toggle } from '@/components/common/utility-alarms/shared';
import { card, inputCls } from '@/components/common/utility-alarms/meta';
import { useHasPermission } from '@/hooks/usePermission';
import useSwalAlert from '@/hooks/useSwalAlert';
import {
  DEFAULT_ALARM_DISPLAY,
  SEVERITY_ORDER,
  SOUND_GROUPS,
  saveAlarmDisplay,
  useAlarmDisplay,
  type AlarmDisplaySettings,
  type SeverityDisplay,
  type SoundId,
} from '@/lib/alarmDisplay';
import { audioReady, previewAlarmSound, setAlarmMuted, stopAlarmSounds, useAlarmMuted } from '@/lib/alarmSound';
import type { AlarmSeverity } from '@/lib/utilityAlarms/types';

const REPEAT_OPTIONS = [0, 3, 5, 10, 15, 20, 30, 60, 120, 300];
/** ปุ่ม "เล่นเสียง": เล่นวนต่อเนื่องกี่วินาที */
const PREVIEW_SEC = 5;

type BoolKey = 'bell' | 'blink' | 'map3d' | 'latch' | 'toast' | 'desktop';
const OPTION_ROWS: { key: BoolKey; icon: ReactNode }[] = [
  { key: 'bell', icon: <BellRing className="size-4" /> },
  { key: 'blink', icon: <Zap className="size-4" /> },
  { key: 'map3d', icon: <Box className="size-4" /> },
  { key: 'latch', icon: <Lock className="size-4" /> },
  { key: 'toast', icon: <Megaphone className="size-4" /> },
  { key: 'desktop', icon: <MonitorUp className="size-4" /> },
];

const SEV_HEAD: Record<AlarmSeverity, string> = {
  critical: 'border-t-error-500',
  warning: 'border-t-warning-400',
  info: 'border-t-sky-400',
};

/**
 * แท็บ "การแจ้งเตือน Alarm" ในหน้าตั้งค่าระบบ — การแจ้งเตือนบนหน้าจอแยกตามความรุนแรง (critical / warning / info)
 * ทุกความรุนแรงเลือกได้ทุกตัวเลือก ; บันทึกลงฐานข้อมูล ใช้กับทุกเครื่อง (แก้ได้เมื่อมีสิทธิ์ alarm:display_settings)
 * ส่วน "เครื่องนี้" (ปิดเสียง / อนุญาตการแจ้งเตือนของ Windows) เป็นของแต่ละเครื่อง
 */
export default function AlarmDisplaySettingsPanel() {
  const { t } = useTranslation();
  const swal = useSwalAlert();
  const canEdit = useHasPermission('alarm:display_settings');
  const saved = useAlarmDisplay();
  const [draft, setDraft] = useState<AlarmDisplaySettings>(saved);
  const [saving, setSaving] = useState(false);
  const muted = useAlarmMuted();
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  // ค่าในฐานข้อมูลโหลดเสร็จ / มีคนบันทึกจากที่อื่น → แสดงค่าใหม่ (ถ้ายังไม่ได้แก้ในหน้านี้)
  const savedKey = JSON.stringify(saved);
  useEffect(() => {
    if (!dirty) setDraft(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);

  const patch = (sev: AlarmSeverity, p: Partial<SeverityDisplay>) => setDraft((d) => ({ ...d, [sev]: { ...d[sev], ...p } }));

  // ปุ่ม "เล่นเสียง": เล่น PREVIEW_SEC วินาที — ระหว่างเล่นเปลี่ยนเป็นปุ่ม "หยุด" (เล่นได้ทีละระดับ)
  const [playingSev, setPlayingSev] = useState<AlarmSeverity | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const tokenRef = useRef(0); // การกดเล่นแต่ละครั้ง — กดหยุด/เล่นใหม่ระหว่างรอปลดล็อกเสียง จะไม่ให้ครั้งเก่าดังต่อ
  const stopPreview = () => {
    tokenRef.current++;
    stopRef.current?.();
    stopRef.current = null;
    stopAlarmSounds('preview');
    setPlayingSev(null);
  };
  const playPreview = async (sev: AlarmSeverity, id: SoundId, volume: number) => {
    stopPreview();
    const token = tokenRef.current;
    setPlayingSev(sev);
    const stop = await previewAlarmSound(id, volume, PREVIEW_SEC, () => {
      if (tokenRef.current === token) setPlayingSev(null);
    });
    if (tokenRef.current !== token) stop(); // ถูกกดหยุดระหว่างรอ
    else stopRef.current = stop;
  };
  // ออกจากหน้า → หยุดเสียงที่ทดลองเล่นอยู่
  useEffect(() => () => stopAlarmSounds('preview'), []);

  const save = async () => {
    setSaving(true);
    try {
      await saveAlarmDisplay(draft);
      swal.Toast({ message: t('alarm_display.saved') });
    } catch (e) {
      console.error('[alarm-display] save failed:', e);
      const forbidden = (e as { response?: { status?: number } })?.response?.status === 403;
      swal.error({ message: t(forbidden ? 'alarm_display.save_forbidden' : 'alarm_display.save_failed') });
    } finally {
      setSaving(false);
    }
  };

  const askDesktop = async () => {
    if (typeof Notification === 'undefined') return;
    const p = await Notification.requestPermission();
    setNotifPerm(p);
    if (p === 'granted') new Notification(t('alarm_display.desktop_test_title'), { body: t('alarm_display.desktop_test_body') });
  };

  return (
    <div className="space-y-5">
      <div className={`${card} p-5`}>
        <h3 className="text-base font-semibold text-gray-800 dark:text-white/90">{t('alarm_display.title')}</h3>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{t('alarm_display.subtitle')}</p>
        {!canEdit && (
          <p className="mt-3 rounded-lg bg-gray-100 px-3 py-2 text-xs text-gray-600 dark:bg-white/5 dark:text-gray-400">{t('alarm_display.read_only')}</p>
        )}
      </div>

      {/* ---------- ตามความรุนแรง (ทุกความรุนแรงเลือกได้ทุกตัวเลือก) ---------- */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        {SEVERITY_ORDER.map((sev) => {
          const c = draft[sev];
          return (
            <div key={sev} className={`${card} border-t-4 ${SEV_HEAD[sev]} p-5`}>
              <div className="mb-4 flex items-center justify-between">
                <SeverityPill severity={sev} className="text-xs" />
                <span className="text-xs text-gray-400">{t(`alarm_display.sev_hint.${sev}`)}</span>
              </div>

              <ul className="space-y-3">
                {OPTION_ROWS.map(({ key, icon }) => (
                  <li key={key} className="flex items-start gap-3">
                    <span className="mt-0.5 text-gray-400">{icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-gray-800 dark:text-white/90">{t(`alarm_display.opt.${key}`)}</span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400">{t(`alarm_display.opt_hint.${key}`)}</span>
                    </span>
                    <Toggle checked={c[key]} disabled={!canEdit} onChange={(v) => patch(sev, { [key]: v })} />
                  </li>
                ))}
              </ul>

              {/* เสียง */}
              <div className="mt-5 border-t border-gray-100 pt-4 dark:border-gray-700">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 text-gray-400">
                    <Siren className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-gray-800 dark:text-white/90">{t('alarm_display.opt.sound')}</span>
                    <span className="block text-xs text-gray-500 dark:text-gray-400">{t('alarm_display.opt_hint.sound')}</span>
                  </span>
                  <Toggle checked={c.sound} disabled={!canEdit} onChange={(v) => patch(sev, { sound: v })} />
                </div>
                <div className={`mt-3 space-y-3 pl-7 ${c.sound ? '' : 'pointer-events-none opacity-50'}`}>
                  <label className="block text-xs text-gray-500 dark:text-gray-400">
                    <span className="mb-1 block font-medium">{t('alarm_display.sound_type')}</span>
                    <span className="flex gap-2">
                      <select className={`custom-scrollbar ${inputCls} flex-1`} disabled={!canEdit} value={c.soundId} onChange={(e) => patch(sev, { soundId: e.target.value as SoundId })}>
                        {SOUND_GROUPS.map((g) => (
                          <optgroup key={g.id} label={t(`alarm_display.sound_groups.${g.id}`)}>
                            {g.sounds.map((id) => (
                              <option key={id} value={id}>
                                {t(`alarm_display.sounds.${id}`)}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                      {playingSev === sev ? (
                        <button
                          type="button"
                          onClick={stopPreview}
                          className="pointer-events-auto inline-flex h-9 min-w-24 items-center justify-center gap-1 rounded-lg bg-error-500 px-2.5 text-xs font-semibold text-white hover:bg-error-600"
                        >
                          <Square className="size-3.5 fill-current" />
                          {t('alarm_display.stop')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void playPreview(sev, c.soundId, c.volume)}
                          title={t('alarm_display.play_hint', { n: PREVIEW_SEC })}
                          className="pointer-events-auto inline-flex h-9 min-w-24 items-center justify-center gap-1 rounded-lg border border-gray-300 px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                        >
                          <Play className="size-3.5" />
                          {t('alarm_display.play')}
                        </button>
                      )}
                    </span>
                  </label>
                  <label className="block text-xs text-gray-500 dark:text-gray-400">
                    <span className="mb-1 flex justify-between font-medium">
                      {t('alarm_display.volume')}
                      <span className="tabular-nums">{c.volume}%</span>
                    </span>
                    <input
                      type="range"
                      min={5}
                      max={100}
                      step={5}
                      disabled={!canEdit}
                      value={c.volume}
                      onChange={(e) => patch(sev, { volume: Number(e.target.value) })}
                      className="w-full accent-brand-500"
                    />
                  </label>
                  <label className="block text-xs text-gray-500 dark:text-gray-400">
                    <span className="mb-1 block font-medium">{t('alarm_display.repeat')}</span>
                    <select className={`custom-scrollbar ${inputCls}`} disabled={!canEdit} value={c.repeatSec} onChange={(e) => patch(sev, { repeatSec: Number(e.target.value) })}>
                      {REPEAT_OPTIONS.map((n) => (
                        <option key={n} value={n}>
                          {n === 0 ? t('alarm_display.repeat_once') : t('alarm_display.repeat_every', { n: n >= 60 ? `${n / 60} ${t('alarm_display.unit_min')}` : `${n} ${t('alarm_display.unit_sec')}` })}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 text-gray-400">
                      <CircleStop className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-gray-800 dark:text-white/90">{t('alarm_display.opt.stopOnClear')}</span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400">{t('alarm_display.opt_hint.stopOnClear')}</span>
                    </span>
                    <Toggle checked={c.stopOnClear} disabled={!canEdit} onChange={(v) => patch(sev, { stopOnClear: v })} />
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {canEdit && (
        <div className={`${card} flex flex-wrap items-center justify-between gap-3 p-4`}>
          <span className="text-sm text-gray-500 dark:text-gray-400">{dirty ? t('alarm_display.unsaved') : t('alarm_display.all_saved')}</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setDraft(DEFAULT_ALARM_DISPLAY)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-300 px-3 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
            >
              <RotateCcw className="size-4" />
              {t('alarm_display.reset_defaults')}
            </button>
            <button
              type="button"
              disabled={!dirty || saving}
              onClick={() => setDraft(saved)}
              className="inline-flex h-9 items-center rounded-lg border border-gray-300 px-3 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
            >
              {t('alarm_display.discard')}
            </button>
            <button
              type="button"
              disabled={!dirty || saving}
              onClick={save}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50"
            >
              <Save className="size-4" />
              {saving ? t('alarm_display.saving') : t('alarm_display.save')}
            </button>
          </div>
        </div>
      )}

      {/* ---------- เครื่องนี้ ---------- */}
      <div className={`${card} p-5`}>
        <h3 className="text-base font-semibold text-gray-800 dark:text-white/90">{t('alarm_display.device_title')}</h3>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('alarm_display.device_hint')}</p>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
            <span className="flex items-center gap-3">
              {muted ? <VolumeX className="size-5 text-gray-400" /> : <Volume2 className="size-5 text-brand-500" />}
              <span>
                <span className="block text-sm font-medium text-gray-800 dark:text-white/90">{t('alarm_display.device_sound')}</span>
                <span className="block text-xs text-gray-500 dark:text-gray-400">
                  {muted ? t('alarm_center.device_sound_off') : audioReady() ? t('alarm_center.device_sound_on') : t('alarm_display.audio_locked')}
                </span>
              </span>
            </span>
            <Toggle checked={!muted} onChange={(v) => setAlarmMuted(!v)} />
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
            <span className="flex items-center gap-3">
              <MonitorUp className={`size-5 ${notifPerm === 'granted' ? 'text-brand-500' : 'text-gray-400'}`} />
              <span>
                <span className="block text-sm font-medium text-gray-800 dark:text-white/90">{t('alarm_display.desktop_perm')}</span>
                <span className="block text-xs text-gray-500 dark:text-gray-400">{t(`alarm_display.desktop_state.${notifPerm}`)}</span>
              </span>
            </span>
            {notifPerm === 'default' && (
              <button type="button" onClick={askDesktop} className="h-9 rounded-lg bg-brand-500 px-3 text-sm font-medium text-white hover:bg-brand-600">
                {t('alarm_display.desktop_allow')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
