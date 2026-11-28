/**
 * การตั้งค่าการบันทึกของแต่ละระบบ / จุดวัด (config.recording) — ตรงกับ backend app/utilities/recording.py
 *
 *   sampleSec       บันทึกค่าตามรอบทุกกี่วินาที (null = ค่าเริ่มต้นของ server: METRIC_SAMPLE_SEC)
 *   commTimeoutSec  ไม่มีข้อความเกินกี่วินาที = ขาดการสื่อสาร (null = COMM_TIMEOUT_SEC)
 *   logStateChange  ค่าเปิด/ปิดบันทึกทันทีเมื่อสถานะเปลี่ยน
 *   stateHoldSec    สถานะใหม่ต้องค้างอย่างน้อยกี่วินาทีจึงนับว่าเปลี่ยน (กันสัญญาณกระพริบ)
 */
export interface RecordingConfig {
  sampleSec: number | null;
  commTimeoutSec: number | null;
  logStateChange: boolean;
  stateHoldSec: number;
}

export const SAMPLE_RANGE = [1, 3600] as const;
export const COMM_RANGE = [10, 86400] as const;
export const HOLD_RANGE = [0, 60] as const;
export const DEFAULT_HOLD = 2;
/** ตัวเลือกที่แสดงในหน้าตั้งค่า (พิมพ์ค่าอื่นได้) */
export const SAMPLE_PRESETS = [5, 10, 30, 60, 300, 900];
export const COMM_PRESETS = [60, 120, 300, 900, 1800];

export const defaultRecording = (): RecordingConfig => ({ sampleSec: null, commTimeoutSec: null, logStateChange: true, stateHoldSec: DEFAULT_HOLD });

function intIn(v: unknown, [lo, hi]: readonly [number, number]): number | null {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = typeof v === 'string' ? Number(v.trim()) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return Math.min(hi, Math.max(lo, Math.round(n)));
}

export function normalizeRecording(input: unknown): RecordingConfig {
  const d = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const hold = intIn(d.stateHoldSec, HOLD_RANGE);
  return {
    sampleSec: intIn(d.sampleSec, SAMPLE_RANGE),
    commTimeoutSec: intIn(d.commTimeoutSec, COMM_RANGE),
    logStateChange: typeof d.logStateChange === 'boolean' ? d.logStateChange : true,
    stateHoldSec: hold ?? DEFAULT_HOLD,
  };
}

/** ค่าเริ่มต้นของ server (GET /api/utilities/health → recordingDefaults) — ใช้ค่านี้ถ้ายังโหลดไม่ได้ */
export const FALLBACK_DEFAULTS = { sampleSec: 10, commTimeoutSec: 60 };
