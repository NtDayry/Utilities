import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Toggle } from '@/components/common/utility-alarms/shared';
import { getRecordingDefaults, type RecordingDefaults } from '@/api/utilities/utilitiesApi';
import {
  COMM_PRESETS,
  COMM_RANGE,
  FALLBACK_DEFAULTS,
  HOLD_RANGE,
  SAMPLE_PRESETS,
  SAMPLE_RANGE,
  normalizeRecording,
  type RecordingConfig,
} from '@/lib/recording';

/**
 * ตั้งค่าการบันทึกของระบบ / จุดวัด 1 รายการ (config.recording) — ใช้ในหน้าต่างตั้งค่าของทุกระบบ
 * รอบบันทึก · timeout ขาดการสื่อสาร · บันทึกทันทีเมื่อสถานะเปิด/ปิดเปลี่ยน (+ เวลาที่ต้องค้าง)
 */

const field =
  'h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 outline-none transition focus:border-brand-400 focus:ring-4 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90';
const DEFAULT = 'default';
const CUSTOM = 'custom';

function useRecordingDefaults(): RecordingDefaults {
  const [d, setD] = useState<RecordingDefaults>(FALLBACK_DEFAULTS);
  useEffect(() => {
    let alive = true;
    getRecordingDefaults()
      .then((v) => alive && v && setD(v))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return d;
}

/** 5 → "5 วินาที", 300 → "5 นาที", 5400 → "1 ชม. 30 นาที" */
function useFormatSec() {
  const { t } = useTranslation();
  return (sec: number) => {
    if (sec < 60 || sec % 60 !== 0) return t('recording.sec', { n: sec });
    const m = sec / 60;
    if (m < 60 || m % 60 !== 0) return m >= 60 ? t('recording.hour_min', { h: Math.floor(m / 60), m: m % 60 }) : t('recording.min', { n: m });
    return t('recording.hour', { n: m / 60 });
  };
}

function SecSelect({
  label,
  hint,
  value,
  presets,
  range,
  serverDefault,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number | null;
  presets: number[];
  range: readonly [number, number];
  serverDefault: number;
  onChange: (v: number | null) => void;
}) {
  const { t } = useTranslation();
  const fmt = useFormatSec();
  const [custom, setCustom] = useState(() => value !== null && !presets.includes(value));
  const [text, setText] = useState(value === null ? '' : String(value));
  const mode = value === null && !custom ? DEFAULT : custom ? CUSTOM : String(value);
  const num = Number(text);
  const bad = custom && (text.trim() === '' || !Number.isFinite(num) || num < range[0] || num > range[1]);
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold text-gray-600 dark:text-gray-300">{label}</span>
      <div className="flex gap-2">
        <select
          className={`custom-scrollbar ${field}`}
          value={mode}
          onChange={(e) => {
            const v = e.target.value;
            if (v === DEFAULT) {
              setCustom(false);
              onChange(null);
            } else if (v === CUSTOM) {
              setCustom(true);
              setText(String(value ?? serverDefault));
              onChange(value ?? serverDefault);
            } else {
              setCustom(false);
              setText(v);
              onChange(Number(v));
            }
          }}
        >
          <option value={DEFAULT}>{t('recording.server_default', { v: fmt(serverDefault) })}</option>
          {presets.map((p) => (
            <option key={p} value={String(p)}>
              {fmt(p)}
            </option>
          ))}
          <option value={CUSTOM}>{t('recording.custom')}</option>
        </select>
        {custom && (
          <div className="relative w-36 shrink-0">
            <input
              className={`${field} pr-12 ${bad ? 'border-red-400 focus:border-red-500 focus:ring-red-500/10' : ''}`}
              type="number"
              min={range[0]}
              max={range[1]}
              step={1}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                const n = Number(e.target.value);
                if (e.target.value.trim() !== '' && Number.isFinite(n)) onChange(Math.min(range[1], Math.max(range[0], Math.round(n))));
              }}
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-gray-400">{t('recording.sec_unit')}</span>
          </div>
        )}
      </div>
      {bad ? (
        <span className="mt-1 block text-xs text-red-600 dark:text-red-400">{t('recording.range', { min: range[0], max: range[1] })}</span>
      ) : hint ? (
        <span className="mt-1 block text-xs text-gray-500 dark:text-gray-400">{hint}</span>
      ) : null}
    </label>
  );
}

export default function RecordingSettings({
  value,
  onChange,
  hasOnOff = true,
}: {
  /** undefined = ระบบ/จุดที่บันทึกก่อนมีค่านี้ (ใช้ค่าเริ่มต้น) */
  value: RecordingConfig | undefined;
  onChange: (v: RecordingConfig) => void;
  /** มีค่าเปิด/ปิด (ปั๊ม, วาล์ว, burner, fault ...) ให้บันทึกเมื่อเปลี่ยนสถานะหรือไม่ */
  hasOnOff?: boolean;
}) {
  const { t } = useTranslation();
  const defaults = useRecordingDefaults();
  const fmt = useFormatSec();
  const rec = normalizeRecording(value);
  const set = (patch: Partial<RecordingConfig>) => onChange({ ...rec, ...patch });
  const timeout = rec.commTimeoutSec ?? defaults.commTimeoutSec;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <SecSelect
          label={t('recording.sample')}
          hint={t('recording.sample_hint')}
          value={rec.sampleSec}
          presets={SAMPLE_PRESETS}
          range={SAMPLE_RANGE}
          serverDefault={defaults.sampleSec}
          onChange={(v) => set({ sampleSec: v })}
        />
        <SecSelect
          label={t('recording.comm_timeout')}
          hint={t('recording.comm_timeout_hint', { v: fmt(timeout) })}
          value={rec.commTimeoutSec}
          presets={COMM_PRESETS}
          range={COMM_RANGE}
          serverDefault={defaults.commTimeoutSec}
          onChange={(v) => set({ commTimeoutSec: v })}
        />
      </div>
      <div className="rounded-xl border border-gray-200 px-4 py-3 dark:border-gray-700">
        <div className="flex items-start gap-3">
          <Toggle checked={rec.logStateChange} onChange={(v) => set({ logStateChange: v })} title={t('recording.log_state')} />
          <div className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-gray-800 dark:text-white/90">{t('recording.log_state')}</span>
            <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">
              {hasOnOff ? t('recording.log_state_hint') : t('recording.log_state_none')}
            </span>
          </div>
        </div>
        {rec.logStateChange && (
          <label className="mt-3 flex flex-wrap items-center gap-2 pl-12 text-sm text-gray-700 dark:text-gray-300">
            {t('recording.hold')}
            <input
              className={`${field} h-9 w-20`}
              type="number"
              min={HOLD_RANGE[0]}
              max={HOLD_RANGE[1]}
              step={1}
              value={rec.stateHoldSec}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (e.target.value.trim() !== '' && Number.isFinite(n))
                  set({ stateHoldSec: Math.min(HOLD_RANGE[1], Math.max(HOLD_RANGE[0], Math.round(n))) });
              }}
            />
            {t('recording.sec_unit')}
            <span className="w-full text-xs text-gray-500 dark:text-gray-400">{t('recording.hold_hint')}</span>
          </label>
        )}
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400">{t('recording.note')}</p>
    </div>
  );
}
