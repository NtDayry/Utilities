/** ระบบเครื่องปั่นไฟ + ATS — ถอดค่าสถานะของ ABB ATS022 และส่งคำสั่งไปคอนโทรลเลอร์ Deep Sea (GenComm) */
import { api, API_URL } from '@/api';
import type { PointLatest } from '@/types/point.types';

export type GenCommand = 'auto' | 'manual' | 'start' | 'stop' | 'reset';
export const GEN_COMMANDS: GenCommand[] = ['auto', 'manual', 'start', 'stop', 'reset'];

/** คำสั่งที่มีผลกับการจ่ายไฟ — ต้องยืนยันด้วยการพิมพ์ชื่อคำสั่ง */
export const DANGEROUS: GenCommand[] = ['start', 'stop', 'manual'];

export const sendGenCommand = (pointId: string, command: GenCommand): Promise<{ ok: boolean }> =>
  api.post(`${API_URL.UTILITIES}/generator/${encodeURIComponent(pointId)}/command`, { command }, { timeout: 20_000 }).then((r) => r.data);

export const setGenControlEnabled = (pointId: string, enabled: boolean): Promise<{ ok: boolean; enabled: boolean }> =>
  api.put(`${API_URL.UTILITIES}/generator/${encodeURIComponent(pointId)}/control-enabled`, { enabled }).then((r) => r.data);

/** คำสั่ง ABB ATS022 (register 0 ตาม 1SDH001337R0001) — ATS ต้องอยู่โหมด Remote ที่หน้าเครื่อง */
export type AtsCommand = 'reset' | 'cb1_open' | 'cb1_close' | 'cb2_open' | 'cb2_close' | 'gen_start' | 'gen_stop';
export const ATS_COMMANDS: AtsCommand[] = ['cb1_close', 'cb1_open', 'cb2_close', 'cb2_open', 'gen_start', 'gen_stop', 'reset'];
/** ทุกคำสั่งยกเว้น reset มีผลกับการจ่ายไฟ → ต้องพิมพ์คำยืนยัน */
export const ATS_DANGEROUS: AtsCommand[] = ['cb1_open', 'cb1_close', 'cb2_open', 'cb2_close', 'gen_start', 'gen_stop'];

export const sendAtsCommand = (pointId: string, command: AtsCommand): Promise<{ ok: boolean }> =>
  api.post(`${API_URL.UTILITIES}/generator/ats/${encodeURIComponent(pointId)}/command`, { command }, { timeout: 20_000 }).then((r) => r.data);

/** เหตุผลที่สั่ง ATS ไม่ได้ (ตรงกับ backend routes/generator.py check_ats_command) ; a.cb1/cb2: 2 = ปิดอยู่ */
export function atsBlockedReason(p: { control?: { enabled?: boolean } | null; source?: string; modbus?: { host?: string } | null }, a: AtsReading, cmd: AtsCommand): string | null {
  if (!p.control?.enabled) return 'control_disabled';
  if (p.source !== 'modbus' || !p.modbus?.host) return 'not_modbus';
  if (a.at === null || a.stale) return 'no_data';
  if (cmd === 'cb1_close') {
    if (a.cb2 === 2) return 'other_cb_closed';
    if (a.ln1State !== 0) return 'line_not_ok';
  }
  if (cmd === 'cb2_close') {
    if (a.cb1 === 2) return 'other_cb_closed';
    if (a.ln2State !== 0) return 'line_not_ok';
  }
  if (cmd === 'gen_stop' && a.cb2 === 2) return 'gen_feeding';
  return null;
}

/** เหตุการณ์ของเครื่องปั่นไฟ (electrical.gen_events) — แยกจากค่าที่วัดได้ */
export interface GenEvent {
  id: number;
  time: string;
  kind: 'start' | 'stop' | 'alarm_on' | 'alarm_off' | 'mode' | 'comm_lost' | 'comm_restored' | 'offline_summary' | string;
  data: Record<string, unknown>;
}
export const getGenEvents = (pointId: string, start?: string, stop?: string): Promise<GenEvent[]> =>
  api.get(`${API_URL.UTILITIES}/generator/${encodeURIComponent(pointId)}/events`, { params: { start, stop, limit: 2000 } }).then((r) => r.data);

const num = (m: Record<string, number> | undefined, k: string) => (m && typeof m[k] === 'number' && Number.isFinite(m[k]) ? m[k] : null);

export interface AtsReading {
  ln1V: number | null;
  ln1Hz: number | null;
  ln2V: number | null;
  ln2Hz: number | null;
  /** 0 ปกติ, 1 ไม่มีไฟ, 2 แรงดันต่ำ, 3 แรงดันเกิน, 4 เฟสหาย, 5 ไม่สมดุล, 6 ลำดับเฟสผิด, 7 ความถี่ผิด */
  ln1State: number | null;
  ln2State: number | null;
  /** 0 ไม่ต้องสลับ (ไฟหลัก), 1 กำลังสลับไปปั่นไฟ, 2 สลับแล้ว (ปั่นไฟ), 3 กำลังสลับกลับ, 4 สลับไม่สำเร็จ */
  switching: number | null;
  /** 1 เปิด, 2 ปิด, 3 ถอดออก (แปลงจาก bitfield register 58/59 ของ ATS022: b0 ปิดอยู่, b1 ถูกถอด) */
  cb1: number | null;
  cb2: number | null;
  /** 1 เดิน, 2 หยุด, 3 alarm (ATS022: register 40 b9 = ติด ; alarm เครื่องปั่นไฟ = register 54 b12) */
  gen: number | null;
  alarm: number | null;
  auto: boolean | null;
  at: number | null;
  stale: boolean;
}

/** bitfield สถานะ CB ของ ATS022 → 1 เปิด, 2 ปิด, 3 ถอดออก */
const cbCode = (raw: number | null) => (raw === null ? null : raw & 2 ? 3 : raw & 1 ? 2 : 1);

export function atsReadingOf(l: PointLatest | undefined): AtsReading {
  const m = l?.metrics;
  const auto = num(m, 'ats_auto');
  const genOn = num(m, 'ats_gen');
  const alarm = num(m, 'ats_alarm');
  return {
    ln1V: num(m, 'ln1_v'),
    ln1Hz: num(m, 'ln1_hz'),
    ln2V: num(m, 'ln2_v'),
    ln2Hz: num(m, 'ln2_hz'),
    ln1State: num(m, 'ln1_state'),
    ln2State: num(m, 'ln2_state'),
    switching: num(m, 'ats_switch'),
    cb1: cbCode(num(m, 'cb1_state')),
    cb2: cbCode(num(m, 'cb2_state')),
    gen: genOn === null ? null : alarm !== null && alarm & 0x1000 ? 3 : genOn >= 0.5 ? 1 : 2,
    alarm,
    auto: auto === null ? null : auto >= 0.5,
    at: l?.at ? Date.parse(l.at) : null,
    stale: l ? l.stale : true,
  };
}

/** bit ของ alarm ATS022 (register 54) → key คำแปล generator_page.ats_alarm.* */
export const ATS_ALARM_BITS: [number, string][] = [
  [0x0001, 'open1'],
  [0x0002, 'open2'],
  [0x0004, 'open3'],
  [0x0008, 'close1'],
  [0x0010, 'close2'],
  [0x0020, 'close3'],
  [0x0040, 'cb1_out'],
  [0x0080, 'cb2_out'],
  [0x0100, 'logic_disable'],
  [0x0200, 'external'],
  [0x0400, 'cb1_trip'],
  [0x0800, 'cb2_trip'],
  [0x1000, 'gen_alarm'],
];
export const atsAlarmKeys = (mask: number | null) => (mask ? ATS_ALARM_BITS.filter(([b]) => (mask & b) !== 0).map(([, k]) => k) : []);

export type Source = 'mains' | 'gen' | 'switching' | 'none' | null;

/**
 * แหล่งที่จ่ายโหลดตอนนี้
 * มี ATS: ดูจาก CB1/CB2 ก่อน (ปิด = จ่าย) แล้วสถานะการสลับ ; ไม่มี: ใช้ค่าจากคอนโทรลเลอร์เครื่องปั่นไฟ
 */
export function loadSource(ats: AtsReading | null, gen: { supply: 'gen' | 'mains' | null } | null): Source {
  if (ats && !ats.stale) {
    if (ats.cb2 === 2) return 'gen';
    if (ats.cb1 === 2) return 'mains';
    if (ats.switching === 1 || ats.switching === 3) return 'switching';
    if (ats.switching === 2) return 'gen';
    if (ats.switching === 0) return 'mains';
    if (ats.cb1 === 1 && ats.cb2 === 1) return 'none';
  }
  return gen?.supply ?? null;
}
