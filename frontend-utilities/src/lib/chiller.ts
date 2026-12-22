/**
 * ระบบชิลเลอร์ (domain chiller) — Carrier / TICA modular air-cooled scroll chiller ผ่าน Modbus (template tica_modular_chiller)
 * key ของค่าที่อ่านตาม backend-utilities/app/utilities/modbus/templates.py (tica_chiller_fields)
 * สั่งงาน: backend-utilities/app/utilities/routes/chiller.py (FC16 ทีละ 1 register + อ่านกลับยืนยัน)
 */
import { api, API_URL, URL } from '@/api';
import type { PointConfig, PointLatest, ChillerModel3d } from '@/types/point.types';

export const CHILLER_TPL = 'tica_modular_chiller';

/** หน้ารายละเอียดชิลเลอร์ 1 เครื่อง */
export const chillerUnitPath = (id: string) => `${URL.CHILLER}?id=${encodeURIComponent(id)}`;
export const CHILLER_MODULES = 3;

/** setpoint ที่ปรับได้ + ช่วงที่อนุญาต (°C จำนวนเต็ม) — ตรงกับ SETPOINTS ของ backend */
export type SetpointKey = 'sp_cool_owt' | 'sp_cool_rwt' | 'sp_heat_owt' | 'sp_heat_rwt';
export const CHILLER_SETPOINTS: Record<SetpointKey, { min: number; max: number }> = {
  sp_cool_owt: { min: 5, max: 20 },
  sp_cool_rwt: { min: 8, max: 25 },
  sp_heat_owt: { min: 30, max: 55 },
  sp_heat_rwt: { min: 30, max: 55 },
};
export const SETPOINT_KEYS = Object.keys(CHILLER_SETPOINTS) as SetpointKey[];

/** พารามิเตอร์หน้า Service (FC03 reg 15–48) — ตรงกับ SERVICE ของ backend (routes/chiller.py)
 *  verified = ยืนยันตำแหน่ง register แล้ว (เปลี่ยนค่าที่ HMI แล้วค่าบนเว็บเปลี่ยนตาม) → เปิดให้ปรับจากเว็บ ; ต้องตั้งทั้ง 2 ฝั่ง */
export type ServiceKey =
  | 'svc_elec_ambient'
  | 'svc_amb_fin_diff'
  | 'svc_owt_high'
  | 'svc_defrost_end'
  | 'svc_low_limit_21'
  | 'svc_defrost_start'
  | 'svc_defrost_interval'
  | 'svc_low_limit_30';
export const CHILLER_SERVICE: Record<ServiceKey, { min: number; max: number; unit: string; verified: boolean }> = {
  // ยืนยันแล้ว 2026-12-15 (เปลี่ยนค่าที่ HMI แล้วค่าบนเว็บเปลี่ยนตาม) ; Defrost Interval = reg 24 หน่วยวินาที (backend แปลงนาที ↔ วินาที)
  svc_owt_high: { min: 40, max: 60, unit: '°C', verified: true },
  svc_low_limit_21: { min: 2, max: 10, unit: '°C', verified: true },
  svc_low_limit_30: { min: 2, max: 10, unit: '°C', verified: true },
  svc_defrost_start: { min: -10, max: 5, unit: '°C', verified: true },
  svc_defrost_end: { min: 5, max: 25, unit: '°C', verified: true },
  svc_defrost_interval: { min: 20, max: 90, unit: 'min', verified: true },
  svc_amb_fin_diff: { min: 5, max: 20, unit: '°C', verified: true },
  svc_elec_ambient: { min: 0, max: 20, unit: '°C', verified: true },
};
export const SERVICE_KEYS = Object.keys(CHILLER_SERVICE) as ServiceKey[];
/** ค่าแบบตัวเลือก (หน้า Service) — ตรงกับ CHOICES ของ backend ; เลือกได้เฉพาะค่าเหล่านี้ */
export type ChoiceKey = 'svc_control_basis' | 'svc_rwt_owt_diff' | 'svc_power_memory';
export const CHILLER_CHOICES: Record<ChoiceKey, number[]> = {
  svc_control_basis: [0, 1], // reg 13: 0 = Inlet Water (น้ำกลับ), 1 = Outlet Water (น้ำออก)
  svc_rwt_owt_diff: [5, 10], // reg 39 ไบต์สูง (°C)
  svc_power_memory: [0, 1], // reg 12: 0 = Disable, 1 = Enable
};
export const CHOICE_KEYS = Object.keys(CHILLER_CHOICES) as ChoiceKey[];
export type ParamKey = SetpointKey | ServiceKey | ChoiceKey;

export interface ModuleReading {
  n: number;
  /** สถานะที่แสดง: 2 = เดิน, 1 = หยุด/พัก — คำนวณจาก unit_on + nibble + Discharge (ดู compState) */
  sys1: number | null;
  sys2: number | null;
  /** ค่าดิบ nibble ของ FC04 off10 (1 / 2) — ไม่ใช่สถานะเดินโดยตรง: ชิลเลอร์ OFF ก็ยังเป็น 2 */
  sys1Raw: number | null;
  sys2Raw: number | null;
  ambient: number | null;
  dis1: number | null;
  dis2: number | null;
  coilIn1: number | null;
  coilIn2: number | null;
  coilOut1: number | null;
  coilOut2: number | null;
  iwt: number | null;
  owt: number | null;
  exv1: number | null;
  exv2: number | null;
  antifreeze: number | null;
  /** ชั่วโมงเดินคอมเพรสเซอร์ (FC04 offset 38/39 — ยังไม่ยืนยัน) */
  run1: number | null;
  run2: number | null;
}

export interface ChillerReading {
  at: number | null;
  stale: boolean;
  on: boolean | null;
  mode: number | null;
  sp: Record<SetpointKey, number | null>;
  svc: Record<ServiceKey, number | null>;
  /** Control Basis (reg 13: 0 = น้ำกลับ / Inlet, 1 = น้ำออก / Outlet) + Power down memory (reg 12) — แสดงอย่างเดียว */
  basis: { control: number | null; memory: number | null };
  choice: Record<ChoiceKey, number | null>;
  totalIwt: number | null;
  totalOwt: number | null;
  modules: ModuleReading[];
  /** จำนวนคอมเพรสเซอร์ที่ทำงาน (สถานะ = 2) */
  running: number;
}

/** Discharge สูงกว่านี้ = คอมเพรสเซอร์เดิน (ข้อมูล 3 วัน: สถานะ 1 แทบไม่เคยเกิน 45 °C ; เดินจริง 60–80 °C) */
export const COMP_RUN_DISCHARGE_C = 45;
/** สถานะคอมเพรสเซอร์ที่แสดง (2 = เดิน, 1 = หยุด):
 * มี off7 (m<n>_comp_on): เดิน = off7 = 1 และ nibble = 2 (ตรวจกับหน้าเครื่องแล้ว)
 * ไม่มี off7: ชิลเลอร์ OFF = หยุด ; ON = เดินเมื่อ nibble = 2 และ Discharge > 45 °C (Discharge อ่านไม่ได้ = ตาม nibble) */
export function compState(raw: number | null, on: number | null, dis: number | null, modRun: number | null = null): number | null {
  if (raw === null) return null;
  if (raw !== 1 && raw !== 2) return raw;
  if (modRun !== null) return modRun >= 0.5 && raw === 2 ? 2 : 1;
  if (on !== null && on < 0.5) return 1;
  if (raw === 2 && dis !== null && dis <= COMP_RUN_DISCHARGE_C) return 1;
  return raw;
}

const num = (m: Record<string, number>, k: string): number | null => (typeof m[k] === 'number' && Number.isFinite(m[k]) ? m[k] : null);

export function chillerReadingOf(l: PointLatest | undefined, modules = CHILLER_MODULES): ChillerReading {
  const m = l?.metrics ?? {};
  const mods: ModuleReading[] = [];
  const unitOn = num(m, 'unit_on');
  for (let n = 1; n <= modules; n++) {
    const g = (k: string) => num(m, `m${n}_${k}`);
    mods.push({
      n,
      sys1: compState(g('sys1_state'), unitOn, g('dis1_c'), g('comp_on')),
      sys2: compState(g('sys2_state'), unitOn, g('dis2_c'), g('comp_on')),
      sys1Raw: g('sys1_state'),
      sys2Raw: g('sys2_state'),
      ambient: g('ambient_c'),
      dis1: g('dis1_c'),
      dis2: g('dis2_c'),
      coilIn1: g('coil_in1_c'),
      coilIn2: g('coil_in2_c'),
      coilOut1: g('coil_out1_c'),
      coilOut2: g('coil_out2_c'),
      iwt: g('iwt_c'),
      owt: g('owt_c'),
      exv1: g('exv1'),
      exv2: g('exv2'),
      antifreeze: g('antifreeze_c'),
      run1: g('run1_h'),
      run2: g('run2_h'),
    });
  }
  const on = num(m, 'unit_on');
  return {
    at: l?.at ? new Date(l.at).getTime() : null,
    stale: !!l?.stale,
    on: on === null ? null : on >= 0.5,
    mode: num(m, 'mode'),
    sp: Object.fromEntries(SETPOINT_KEYS.map((k) => [k, num(m, k)])) as Record<SetpointKey, number | null>,
    svc: Object.fromEntries(SERVICE_KEYS.map((k) => [k, num(m, k)])) as Record<ServiceKey, number | null>,
    basis: { control: num(m, 'svc_control_basis'), memory: num(m, 'svc_power_memory') },
    choice: Object.fromEntries(CHOICE_KEYS.map((k) => [k, num(m, k)])) as Record<ChoiceKey, number | null>,
    totalIwt: num(m, 'total_iwt_c'),
    totalOwt: num(m, 'total_owt_c'),
    modules: mods,
    running: mods.reduce((s, x) => s + (x.sys1 === 2 ? 1 : 0) + (x.sys2 === 2 ? 1 : 0), 0),
  };
}

/** โมเดล 3D ของจุด + ค่าตั้งต้น (กติกาตรงกับ backend points/model.py _model3d) ; แบบ TICA กำหนดจำนวนพัดลมเอง */
export function normalizeModel3d(v?: Partial<ChillerModel3d> | null): ChillerModel3d {
  const preset = v?.preset === 'tica1' || v?.preset === 'box' ? v.preset : 'tica2';
  return {
    preset,
    modules: Math.min(8, Math.max(0, Math.trunc(Number(v?.modules) || 0))),
    fans: preset === 'tica2' ? 2 : preset === 'tica1' ? 1 : v?.fans === 1 ? 1 : 2,
    length: v?.length === 'S' || v?.length === 'L' ? v.length : 'M',
  };
}
/** แบบฉาก: o_b5chiller = บนดาดฟ้าอาคาร 5 ; อื่น ๆ = ลานข้างโรงงาน */
export const chillerVariant = (objectId: string): 'yard' | 'roof' => (objectId === 'o_b5chiller' ? 'roof' : 'yard');

/** จำนวนโมดูลจาก field ของจุด (m<n>_*) */
export function moduleCount(fields: { key: string }[]): number {
  let n = 0;
  for (const f of fields) {
    const x = /^m(\d+)_/.exec(f.key);
    if (x) n = Math.max(n, Number(x[1]));
  }
  return n || CHILLER_MODULES;
}

// ---------------------------------------------------------------- มิเตอร์ไฟฟ้าของชิลเลอร์
/** meterId = '-' (ค่าเดิม) → ไม่ผูกมิเตอร์ เหมือนค่าว่าง */
export const METER_NONE = '-';

/** จุดไฟฟ้าที่ผูกกับชิลเลอร์ — เฉพาะที่เลือกไว้ในหน้าตั้งค่า (ไม่จับคู่อัตโนมัติ) ; ไม่ได้เลือก = ไม่ผูก */
export function chillerMeterOf(unit: Pick<PointConfig, 'meterId'>, meters: PointConfig[]): PointConfig | null {
  const id = unit.meterId ?? '';
  if (!id || id === METER_NONE) return null;
  return meters.find((m) => m.id === id) ?? null;
}

export interface MeterReading {
  at: number | null;
  /** มีค่าล่าสุดและยังไม่ขาดการสื่อสาร */
  live: boolean;
  a1: number | null;
  a2: number | null;
  a3: number | null;
  /** กระแสเฉลี่ย (a_avg หรือเฉลี่ยจาก 3 เฟส) */
  aAvg: number | null;
  kw: number | null;
  pf: number | null;
  kwh: number | null;
}

export function meterReadingOf(l: PointLatest | undefined): MeterReading {
  const m = l?.metrics ?? {};
  const a = [num(m, 'a_l1'), num(m, 'a_l2'), num(m, 'a_l3')];
  const ph = a.filter((x): x is number => x !== null);
  return {
    at: l?.at ? new Date(l.at).getTime() : null,
    live: !!l?.at && !l.stale,
    a1: a[0],
    a2: a[1],
    a3: a[2],
    aAvg: num(m, 'a_avg') ?? (ph.length ? ph.reduce((s, x) => s + x, 0) / ph.length : null),
    kw: num(m, 'kw'),
    pf: num(m, 'pf'),
    kwh: num(m, 'kwh'),
  };
}

export interface ChillerMeter {
  p: PointConfig;
  m: MeterReading;
  kwhToday: number | null;
}

export type ChillerCommand = { command: 'on' | 'off' } | { command: 'setpoint'; key: ParamKey; value: number };
export interface ChillerCommandResult {
  ok: boolean;
  command: string;
  key: string;
  value: number;
  readBack: number | null;
  verified: boolean;
}

export const sendChillerCommand = (pointId: string, body: ChillerCommand): Promise<ChillerCommandResult> =>
  api.post(`${API_URL.UTILITIES}/chiller/${encodeURIComponent(pointId)}/command`, body, { timeout: 20_000 }).then((r) => r.data);

export const setChillerControlEnabled = (pointId: string, enabled: boolean): Promise<{ ok: boolean; enabled: boolean }> =>
  api.put(`${API_URL.UTILITIES}/chiller/${encodeURIComponent(pointId)}/control-enabled`, { enabled }).then((r) => r.data);

/**
 * รหัส error ของบอร์ดชิลเลอร์ TICA (จากผังวงจรเครื่อง ดาดฟ้าอาคาร 5)
 * ยังไม่ได้ผูกกับ register — ใช้เป็นตารางอ้างอิงเท่านั้น
 */
export const TICA_ERROR_CODES: { code: string; th: string; en: string }[] = [
  { code: 'E001', th: 'ขาดน้ำ (น้ำไหลไม่พอ / flow switch)', en: 'Lack of water' },
  { code: 'E002', th: 'อินเตอร์ล็อกภายนอกตัดการทำงาน', en: 'External interlock' },
  { code: 'E003', th: 'สวิตช์รีโมตแบบมีสาย (wired remote) สั่งหยุด', en: 'Wired remote switch' },
  { code: 'E004', th: 'สื่อสารกับบอร์ดหลัก (master) ไม่ได้', en: 'Communication error with master' },
  { code: 'E005', th: 'เซนเซอร์อุณหภูมิอากาศภายนอกเสีย', en: 'Ambient temperature sensor fault' },
  { code: 'E006', th: 'เซนเซอร์อุณหภูมิกันน้ำแข็ง (anti-freezing) เสีย', en: 'Anti-freezing temperature sensor fault' },
  { code: 'E007', th: 'เซนเซอร์อุณหภูมิน้ำรวม (total water) เสีย', en: 'Total water temperature sensor fault' },
  { code: 'E008', th: 'ขาดน้ำใช้ (living water)', en: 'Lack of living water' },
  { code: 'E009', th: 'อุณหภูมิท่อจ่าย (discharge) ระบบ 1 สูงเกิน', en: 'System 1 discharge temperature too high' },
  { code: 'E010', th: 'อุณหภูมิท่อจ่าย (discharge) ระบบ 2 สูงเกิน', en: 'System 2 discharge temperature too high' },
  { code: 'E011', th: 'เซนเซอร์อุณหภูมิท่อจ่าย 1-1 เสีย', en: 'Discharge temperature sensor 1-1 fault' },
  { code: 'E012', th: 'เซนเซอร์อุณหภูมิท่อจ่าย 2-1 เสีย', en: 'Discharge temperature sensor 2-1 fault' },
  { code: 'E013', th: 'เซนเซอร์อุณหภูมิคอยล์ร้อน (ภายนอก) ระบบ 1 เสีย', en: 'System 1 external coil temperature sensor fault' },
  { code: 'E014', th: 'เซนเซอร์อุณหภูมิคอยล์ร้อน (ภายนอก) ระบบ 2 เสีย', en: 'System 2 external coil temperature sensor fault' },
  { code: 'E015', th: 'ระบบ 1 โอเวอร์โหลด', en: 'System 1 overload' },
  { code: 'E016', th: 'ระบบ 2 โอเวอร์โหลด', en: 'System 2 overload' },
  { code: 'E017', th: 'เซนเซอร์อุณหภูมิน้ำใช้เข้าเสีย', en: 'Living water inlet temperature sensor fault' },
  { code: 'E018', th: 'เซนเซอร์อุณหภูมิน้ำใช้ออกเสีย', en: 'Living water outlet temperature sensor fault' },
  { code: 'E019', th: 'เซนเซอร์อุณหภูมิถังน้ำเสีย', en: 'Water tank temperature sensor fault' },
  { code: 'E020', th: 'เซนเซอร์อุณหภูมิระบบนำความร้อนกลับมาใช้ (heat recovery) เสีย', en: 'Heat recovery temperature sensor fault' },
  { code: 'E021', th: 'เซนเซอร์อุณหภูมิคอยล์เย็น (ภายใน) ระบบ 1 เสีย', en: 'System 1 internal coil temperature sensor fault' },
  { code: 'E022', th: 'เซนเซอร์อุณหภูมิคอยล์เย็น (ภายใน) ระบบ 2 เสีย', en: 'System 2 internal coil temperature sensor fault' },
  { code: 'E023', th: 'แรงดันระบบ 1 สูงเกิน', en: 'System 1 pressure too high' },
  { code: 'E024', th: 'แรงดันระบบ 2 สูงเกิน', en: 'System 2 pressure too high' },
  { code: 'E025', th: 'เซนเซอร์อุณหภูมิน้ำเข้าเสีย', en: 'Inlet water temperature sensor fault' },
  { code: 'E026', th: 'เซนเซอร์อุณหภูมิน้ำออกเสีย', en: 'Outlet water temperature sensor fault' },
  { code: 'E027', th: 'อุณหภูมิน้ำออกต่ำเกิน', en: 'Outlet water temperature too low' },
  { code: 'E028', th: 'สำรอง (ไม่ใช้)', en: 'Reserved' },
  { code: 'E029', th: 'อุณหภูมิน้ำระบบปรับอากาศสูงเกิน', en: 'AC water temperature too high' },
  { code: 'E030', th: 'ไม่กลับมาทำงานเองอัตโนมัติ (ต้องรีเซ็ต)', en: 'No automatic recovery' },
  { code: 'E031', th: 'อุณหภูมิน้ำใช้สูงเกิน', en: 'Living water temperature too high' },
  { code: 'E032', th: 'แรงดันไฟต่ำ', en: 'Low voltage error' },
  { code: 'E033', th: 'เซนเซอร์อุณหภูมิท่อจ่าย 1-2 เสีย', en: 'Discharge temperature sensor 1-2 fault' },
  { code: 'E034', th: 'เซนเซอร์อุณหภูมิท่อจ่าย 2-2 เสีย', en: 'Discharge temperature sensor 2-2 fault' },
  { code: 'E035', th: 'ป้องกันเฟสผิด (ลำดับเฟสกลับ)', en: 'Phase sequence fault protection' },
  { code: 'E036', th: 'ป้องกันเฟสขาด', en: 'Open phase protection' },
  { code: 'E037', th: 'กระแสระบบ 1 ต่ำเกิน', en: 'System 1 current too low' },
  { code: 'E038', th: 'กระแสระบบ 2 ต่ำเกิน', en: 'System 2 current too low' },
  { code: 'E039', th: 'กระแสระบบ 1 สูงเกิน', en: 'System 1 current too high' },
  { code: 'E040', th: 'กระแสระบบ 2 สูงเกิน', en: 'System 2 current too high' },
  { code: 'E041', th: 'แรงดันต่ำ (low pressure) ระบบ 1 ขณะทำความเย็น', en: 'System 1 low pressure (cooling)' },
  { code: 'E042', th: 'แรงดันต่ำ (low pressure) ระบบ 2 ขณะทำความเย็น', en: 'System 2 low pressure (cooling)' },
  { code: 'E043', th: 'แรงดันต่ำ (low pressure) ระบบ 1 ขณะทำความร้อน', en: 'System 1 low pressure (heating)' },
  { code: 'E044', th: 'แรงดันต่ำ (low pressure) ระบบ 2 ขณะทำความร้อน', en: 'System 2 low pressure (heating)' },
  { code: 'E045', th: 'เซนเซอร์แรงดันสูง ระบบ 1 เสีย', en: 'System 1 high-pressure sensor fault' },
  { code: 'E046', th: 'เซนเซอร์แรงดันสูง ระบบ 2 เสีย', en: 'System 2 high-pressure sensor fault' },
  { code: 'E047', th: 'เซนเซอร์แรงดันต่ำ ระบบ 1 เสีย', en: 'System 1 low-pressure sensor fault' },
  { code: 'E048', th: 'เซนเซอร์แรงดันต่ำ ระบบ 2 เสีย', en: 'System 2 low-pressure sensor fault' },
  { code: 'E049', th: 'สื่อสารกับบอร์ดลูก (slave) 1 ไม่ได้', en: 'Communication error with slave 1' },
  { code: 'E050', th: 'สื่อสารกับบอร์ดลูก (slave) 2 ไม่ได้', en: 'Communication error with slave 2' },
  { code: 'E051', th: 'สื่อสารกับบอร์ดลูก (slave) 3 ไม่ได้', en: 'Communication error with slave 3' },
  { code: 'E052', th: 'สื่อสารกับบอร์ดลูก (slave) 4 ไม่ได้', en: 'Communication error with slave 4' },
  { code: 'E053', th: 'สื่อสารกับบอร์ดลูก (slave) 5 ไม่ได้', en: 'Communication error with slave 5' },
  { code: 'E054', th: 'สื่อสารกับบอร์ดลูก (slave) 6 ไม่ได้', en: 'Communication error with slave 6' },
  { code: 'E055', th: 'สื่อสารกับบอร์ดลูก (slave) 7 ไม่ได้', en: 'Communication error with slave 7' },
  { code: 'E056', th: 'สื่อสารกับบอร์ดลูก (slave) 8 ไม่ได้', en: 'Communication error with slave 8' },
  { code: 'E057', th: 'สื่อสารกับบอร์ดลูก (slave) 9 ไม่ได้', en: 'Communication error with slave 9' },
  { code: 'E058', th: 'สื่อสารกับบอร์ดลูก (slave) 10 ไม่ได้', en: 'Communication error with slave 10' },
  { code: 'E059', th: 'สื่อสารกับบอร์ดลูก (slave) 11 ไม่ได้', en: 'Communication error with slave 11' },
  { code: 'E060', th: 'สื่อสารกับบอร์ดลูก (slave) 12 ไม่ได้', en: 'Communication error with slave 12' },
  { code: 'E061', th: 'สื่อสารกับบอร์ดลูก (slave) 13 ไม่ได้', en: 'Communication error with slave 13' },
  { code: 'E062', th: 'สื่อสารกับบอร์ดลูก (slave) 14 ไม่ได้', en: 'Communication error with slave 14' },
  { code: 'E063', th: 'สื่อสารกับบอร์ดลูก (slave) 15 ไม่ได้', en: 'Communication error with slave 15' },
  { code: 'E064', th: 'ชุดโปรแกรมของบอร์ดไม่ตรงกัน (program unit mismatch)', en: 'Program unit mismatch' },
];
