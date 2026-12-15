/**
 * ระบบชิลเลอร์ (domain chiller) — Carrier / TICA modular air-cooled scroll chiller ผ่าน Modbus (template tica_modular_chiller)
 * key ของค่าที่อ่านตาม backend-utilities/app/utilities/modbus/templates.py (tica_chiller_fields)
 * สั่งงาน: backend-utilities/app/utilities/routes/chiller.py (FC16 ทีละ 1 register + อ่านกลับยืนยัน)
 */
import { api, API_URL, URL } from '@/api';
import type { PointConfig, PointLatest } from '@/types/point.types';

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
  | 'svc_elec_ambient' | 'svc_amb_fin_diff' | 'svc_owt_high' | 'svc_defrost_end' | 'svc_low_limit_21'
  | 'svc_defrost_start' | 'svc_defrost_interval' | 'svc_low_limit_30';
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
  sys1: number | null; // 1 standby, 2 run
  sys2: number | null;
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

const num = (m: Record<string, number>, k: string): number | null => (typeof m[k] === 'number' && Number.isFinite(m[k]) ? m[k] : null);

export function chillerReadingOf(l: PointLatest | undefined, modules = CHILLER_MODULES): ChillerReading {
  const m = l?.metrics ?? {};
  const mods: ModuleReading[] = [];
  for (let n = 1; n <= modules; n++) {
    const g = (k: string) => num(m, `m${n}_${k}`);
    mods.push({
      n,
      sys1: g('sys1_state'),
      sys2: g('sys2_state'),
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
