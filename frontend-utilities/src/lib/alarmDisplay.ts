/**
 * การแจ้งเตือนบนหน้าจอแยกตามความรุนแรง (critical / warning / info) — เก็บในฐานข้อมูล (app_settings key 'alarm-display')
 * ทุกเครื่องใช้ค่าเดียวกัน ; แก้ได้เมื่อมีสิทธิ์ alarm:display_settings (หน้า /settings → แท็บการแจ้งเตือน)
 * localStorage เป็นแค่สำเนาไว้แสดงผลเร็วก่อนโหลดจากฐานข้อมูลเสร็จ
 *
 * ใช้กับ alarm ที่กฎตั้ง "แจ้งเตือนบนเว็บ" ไว้เท่านั้น (notify_web ของเหตุการณ์) — ปิดไว้ = ไม่ขึ้นทั้งกระดิ่งและผัง 3D
 */
import { useSyncExternalStore } from 'react';
import { putSharedSetting } from '@/api/utilities/utilitiesApi';
import type { AlarmSeverity } from '@/lib/utilityAlarms/types';

/** เสียงเตือน (สร้างด้วย Web Audio ใน lib/alarmSound.ts) */
export const SOUND_IDS = [
  // เสียงเตือนภัย (แบบสัญญาณเตือนจริง)
  'siren', 'klaxon', 'fire', 'evac', 'whoop', 'hilo', 'priority',
  // เสียงเตือนทั่วไป
  'beep2', 'triple', 'pulse', 'chime', 'bell', 'ping',
  // เสียงแจ้งข้อความ (เหมาะกับ info)
  'message', 'bubble',
] as const;
export type SoundId = (typeof SOUND_IDS)[number];
/** กลุ่มของเสียงใน dropdown หน้าตั้งค่า (ชื่อกลุ่ม: alarm_display.sound_groups.<id>) */
export const SOUND_GROUPS: { id: 'alarm' | 'general' | 'message'; sounds: SoundId[] }[] = [
  { id: 'alarm', sounds: ['siren', 'klaxon', 'fire', 'evac', 'whoop', 'hilo', 'priority'] },
  { id: 'general', sounds: ['beep2', 'triple', 'pulse', 'chime', 'bell', 'ping'] },
  { id: 'message', sounds: ['message', 'bubble'] },
];

export interface SeverityDisplay {
  /** แสดงในกระดิ่ง header (นับใน badge + รายการ) */
  bell: boolean;
  /** กระดิ่งเป็นสีแดงกะพริบขณะยังไม่รับทราบ */
  blink: boolean;
  /** แสดง ALARM / กะพริบบนผังโรงงาน 3 มิติ (ตามช่องที่เลือกใน "รายละเอียดเมื่อคลิก") */
  map3d: boolean;
  /** แสดงค้างไว้จนกว่าจะรับทราบ แม้ alarm จบไปแล้ว */
  latch: boolean;
  /** popup มุมจอเมื่อเกิด alarm ใหม่ */
  toast: boolean;
  /** การแจ้งเตือนของระบบปฏิบัติการ (Windows / macOS) — เครื่องนั้นต้องกดอนุญาตก่อน */
  desktop: boolean;
  /** เสียงเตือน */
  sound: boolean;
  soundId: SoundId;
  /** ความดัง 0–100 */
  volume: number;
  /** ดังซ้ำทุก n วินาทีจนกว่าจะรับทราบ (0 = ดังครั้งเดียวตอนเกิด) */
  repeatSec: number;
  /** หยุดเสียงเองเมื่อ alarm หายเอง (ค่ากลับเข้าช่วงปกติ) แม้ยังไม่มีผู้รับทราบ — ปิด = ดังต่อจนกว่าจะรับทราบ (เมื่อเปิด "ค้างจนกว่าจะรับทราบ") */
  stopOnClear: boolean;
}

export type AlarmDisplaySettings = Record<AlarmSeverity, SeverityDisplay>;
export const SEVERITY_ORDER: AlarmSeverity[] = ['critical', 'warning', 'info'];

export const DEFAULT_ALARM_DISPLAY: AlarmDisplaySettings = {
  critical: { bell: true, blink: true, map3d: true, latch: true, toast: true, desktop: false, sound: true, soundId: 'siren', volume: 80, repeatSec: 5, stopOnClear: true },
  warning: { bell: true, blink: true, map3d: true, latch: false, toast: true, desktop: false, sound: true, soundId: 'beep2', volume: 70, repeatSec: 20, stopOnClear: true },
  info: { bell: true, blink: false, map3d: true, latch: false, toast: false, desktop: false, sound: false, soundId: 'message', volume: 60, repeatSec: 0, stopOnClear: true },
};

const CACHE_KEY = 'utilities.alarmDisplay';
const clamp = (n: unknown, lo: number, hi: number, d: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

/** ค่าจากฐานข้อมูล / localStorage → ค่าที่ครบทุกช่อง (ช่องที่ไม่มีหรือผิดรูปแบบใช้ค่าตั้งต้น) */
export function parseAlarmDisplay(raw: unknown): AlarmDisplaySettings {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, Record<string, unknown> | undefined>;
  const out = {} as AlarmDisplaySettings;
  for (const sev of SEVERITY_ORDER) {
    const d = DEFAULT_ALARM_DISPLAY[sev];
    const s = src[sev] ?? {};
    out[sev] = {
      bell: bool(s.bell, d.bell),
      blink: bool(s.blink, d.blink),
      map3d: bool(s.map3d, d.map3d),
      latch: bool(s.latch, d.latch),
      toast: bool(s.toast, d.toast),
      desktop: bool(s.desktop, d.desktop),
      sound: bool(s.sound, d.sound),
      soundId: SOUND_IDS.includes(s.soundId as SoundId) ? (s.soundId as SoundId) : d.soundId,
      volume: clamp(s.volume, 0, 100, d.volume),
      repeatSec: clamp(s.repeatSec, 0, 600, d.repeatSec),
      stopOnClear: bool(s.stopOnClear, d.stopOnClear),
    };
  }
  return out;
}

let state: AlarmDisplaySettings = (() => {
  try {
    const c = localStorage.getItem(CACHE_KEY);
    return c ? parseAlarmDisplay(JSON.parse(c)) : DEFAULT_ALARM_DISPLAY;
  } catch {
    return DEFAULT_ALARM_DISPLAY;
  }
})();
const listeners = new Set<() => void>();

function set(next: AlarmDisplaySettings) {
  state = next;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(next));
  } catch {
    /* ไม่มีสำเนาในเครื่องก็ใช้ได้ */
  }
  listeners.forEach((fn) => fn());
}

/** ค่าจากฐานข้อมูล (เรียกจาก syncSharedSettings หลัง login) */
export function applyAlarmDisplay(raw: unknown) {
  set(parseAlarmDisplay(raw));
}

/** บันทึกลงฐานข้อมูล (ต้องมีสิทธิ์ alarm:display_settings) */
export async function saveAlarmDisplay(next: AlarmDisplaySettings): Promise<void> {
  await putSharedSetting('alarm-display', next);
  set(next);
}

export const getAlarmDisplay = () => state;

export const useAlarmDisplay = (): AlarmDisplaySettings =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
