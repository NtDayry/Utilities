import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Map as MapIcon, X } from 'lucide-react';
import { LevelBadge, SeverityPill } from '@/components/common/utility-alarms/shared';
import { SOURCE_ICON, alarmValueText, mapLinkOf, useSourceName } from '@/components/common/alarm-center/alarmMeta';
import { useHasPermission } from '@/hooks/usePermission';
import { acknowledgeAlarms, SOURCE_ALARMS_PATH, useActiveAlarms, type CenterAlarm } from '@/lib/alarmCenter';
import { SEVERITY_ORDER, useAlarmDisplay } from '@/lib/alarmDisplay';
import { playAlarmSound, stopAlarmSounds, useAlarmMuted } from '@/lib/alarmSound';

/** popup มุมจอ: warning/info ปิดเองหลังเวลานี้ — critical ค้างจนกว่าจะปิด/รับทราบ */
const TOAST_MS = 12_000;
const MAX_TOASTS = 4;

/**
 * แจ้งเตือนเมื่อมี alarm (วางครั้งเดียวทั้งแอป — ใน AppLayout ทั้งโหมดปกติและ HMI)
 *   เสียง: ดังทันทีเมื่อเกิดใหม่ + ดังซ้ำตามความรุนแรงสูงสุดที่ยังไม่รับทราบ (ทุก repeatSec วินาที) ; ปิดเสียงเฉพาะเครื่องได้
 *   popup มุมจอ / การแจ้งเตือนของ Windows: เฉพาะ alarm ที่เกิดใหม่หลังเปิดหน้าเว็บ (ไม่แจ้งของเดิมที่ค้างอยู่ซ้ำทุกครั้งที่โหลดหน้า)
 * ใช้เฉพาะ alarm ที่กฎตั้ง "แจ้งเตือนบนเว็บ" ไว้ และตามการตั้งค่าแยกความรุนแรง (lib/alarmDisplay.ts)
 */
export default function AlarmNotifier() {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const navigate = useNavigate();
  const sourceName = useSourceName();
  const canAck = useHasPermission('alarm:acknowledge');
  const cfg = useAlarmDisplay();
  const muted = useAlarmMuted();
  const { all, loaded } = useActiveAlarms();
  const [toasts, setToasts] = useState<CenterAlarm[]>([]);

  // alarm ที่ยังต้องดัง: กฎเปิดแจ้งบนเว็บ + ยังไม่รับทราบ + (ยังไม่จบ หรือจบแล้วแต่ตั้งค้างจนกว่าจะรับทราบและไม่ได้ตั้ง "หยุดเสียงเมื่อ alarm หายเอง")
  const pending = all.filter((a) => a.notifyWeb && !a.acknowledged && (!a.endedAt || (cfg[a.severity].latch && !cfg[a.severity].stopOnClear)));

  /* ---------- alarm ใหม่ → เสียงทันที + popup + การแจ้งเตือนของระบบปฏิบัติการ ---------- */
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!loaded) return;
    const fresh = all.filter((a) => a.notifyWeb && !a.endedAt && !a.acknowledged);
    if (seen.current === null) {
      // โหลดครั้งแรก: ของที่ค้างอยู่ก่อนเปิดหน้า ไม่ต้องเด้งแจ้ง (เสียงซ้ำด้านล่างยังดังตามปกติ)
      seen.current = new Set(all.map((a) => a.key));
      return;
    }
    const added = fresh.filter((a) => !seen.current!.has(a.key));
    all.forEach((a) => seen.current!.add(a.key));
    if (!added.length) return;

    const top = SEVERITY_ORDER.find((s) => added.some((a) => a.severity === s && cfg[s].sound));
    if (top) playAlarmSound(cfg[top].soundId, cfg[top].volume);

    const toToast = added.filter((a) => cfg[a.severity].toast);
    if (toToast.length) setToasts((list) => [...toToast, ...list.filter((x) => !toToast.some((n) => n.key === x.key))].slice(0, MAX_TOASTS));

    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      for (const a of added.filter((x) => cfg[x.severity].desktop).slice(0, 3)) {
        try {
          const n = new Notification(`[${a.severity.toUpperCase()}] ${isEn ? a.nameEn : a.nameTh}`, {
            body: [sourceName(a.source), isEn ? a.deviceEn : a.deviceTh, alarmValueText(a)].filter(Boolean).join(' · '),
            tag: a.key,
            requireInteraction: a.severity === 'critical',
          });
          n.onclick = () => {
            window.focus();
            navigate(SOURCE_ALARMS_PATH[a.source]);
            n.close();
          };
        } catch (e) {
          console.warn('[alarm-notifier] desktop notification failed:', e);
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, loaded]);

  /* ---------- เสียงซ้ำ: ความรุนแรงสูงสุดที่ยังไม่รับทราบและตั้งให้ดังซ้ำ ---------- */
  const ringSev = SEVERITY_ORDER.find((s) => cfg[s].sound && cfg[s].repeatSec > 0 && pending.some((a) => a.severity === s));
  const ring = ringSev ? cfg[ringSev] : null;
  useEffect(() => {
    // ไม่มีอะไรต้องดังแล้ว (รับทราบครบ / alarm หายเอง / ปิดเสียง) → หยุดเสียงที่กำลังดังอยู่ทันที
    if (!ring || muted) {
      stopAlarmSounds('alarm');
      return;
    }
    const id = setInterval(() => playAlarmSound(ring.soundId, ring.volume), ring.repeatSec * 1000);
    return () => {
      clearInterval(id);
      stopAlarmSounds('alarm'); // เปลี่ยนเสียง / ระดับที่ดัง → ตัดเสียงเดิมทันที
    };
  }, [ring?.soundId, ring?.volume, ring?.repeatSec, muted]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- popup: ปิดเอง (ยกเว้น critical) / หายเมื่อรับทราบหรือ alarm หายไปแล้ว ---------- */
  useEffect(() => {
    if (!toasts.length) return;
    const live = new Map(all.map((a) => [a.key, a]));
    const next = toasts.filter((x) => {
      const cur = live.get(x.key);
      return cur && !cur.acknowledged;
    });
    if (next.length !== toasts.length) setToasts(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all]);
  useEffect(() => {
    const auto = toasts.filter((x) => x.severity !== 'critical');
    if (!auto.length) return;
    const id = setTimeout(() => setToasts((list) => list.filter((x) => !auto.some((a) => a.key === x.key))), TOAST_MS);
    return () => clearTimeout(id);
  }, [toasts]);

  if (!toasts.length) return null;
  const close = (key: string) => setToasts((list) => list.filter((x) => x.key !== key));

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[100000] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-2">
      {toasts.map((a) => {
        const crit = a.severity === 'critical';
        const map = mapLinkOf(a);
        return (
          <div
            key={a.key}
            role="alert"
            className={`pointer-events-auto overflow-hidden rounded-xl border bg-white shadow-theme-lg dark:bg-gray-900 ${crit ? 'border-error-400 ring-2 ring-error-500/40 dark:border-error-500/60' : a.severity === 'warning' ? 'border-warning-300 dark:border-warning-500/50' : 'border-gray-200 dark:border-gray-700'}`}
          >
            <div className={`h-1 ${crit ? 'animate-pulse bg-error-500' : a.severity === 'warning' ? 'bg-warning-400' : 'bg-sky-400'}`} />
            <div className="flex gap-3 p-3">
              <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${SOURCE_ICON[a.source].tone}`}>{SOURCE_ICON[a.source].icon}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  {a.level ? <LevelBadge level={a.level} /> : <SeverityPill severity={a.severity} />}
                  <span className="truncate text-sm font-semibold text-gray-800 dark:text-white/90">{isEn ? a.nameEn : a.nameTh}</span>
                </div>
                <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">
                  {sourceName(a.source)} · {isEn ? a.deviceEn : a.deviceTh}
                </p>
                {alarmValueText(a) && <p className="mt-0.5 font-mono text-xs font-semibold text-gray-700 dark:text-gray-300">{alarmValueText(a)}</p>}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {canAck && (
                    <button
                      type="button"
                      onClick={() => {
                        close(a.key);
                        acknowledgeAlarms([a]).catch((e) => console.error('[alarm-notifier] acknowledge failed:', e));
                      }}
                      className="rounded-lg bg-warning-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-warning-600"
                    >
                      {t('alarm_center.ack')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      close(a.key);
                      navigate(SOURCE_ALARMS_PATH[a.source]);
                    }}
                    className="rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                  >
                    {t('alarm_center.open')}
                  </button>
                  {map && (
                    <button
                      type="button"
                      onClick={() => {
                        close(a.key);
                        navigate(map);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                    >
                      <MapIcon className="size-3.5" />
                      {t('alarm_center.view_on_map')}
                    </button>
                  )}
                </div>
              </div>
              <button type="button" onClick={() => close(a.key)} className="self-start rounded p-0.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200" aria-label="close">
                <X className="size-4" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
