import { api, API_URL } from '@/api';

/** ระบบปั๊มน้ำเย็นของชิลเลอร์ — backend: app/utilities/routes/chiller_pumps.py + services/chiller_pumps.py */
export type PumpDiKey = 'mv1' | 'mv2' | 'mv3' | 'p1_run' | 'p1_ol' | 'p2_run' | 'p2_ol';

export type PlcArea = 'coil' | 'discrete' | 'holding' | 'input';
export interface PlcSig {
  area: PlcArea;
  addr: number;
  bit: number; // -1 = ทั้ง register
}
/** สัญญาณระหว่างเว็บกับ PLC (w = เว็บเขียน, r = เว็บอ่าน) — ตรงกับ backend PLC_SIGNALS */
export const PLC_SIGNALS: [string, 'w' | 'r'][] = [
  ['web_hb', 'w'],
  ['follow', 'w'],
  ['chiller_on', 'w'],
  ['duty', 'w'],
  ['p1_mode', 'w'],
  ['p2_mode', 'w'],
  ['p1_start', 'w'],
  ['p1_stop', 'w'],
  ['p2_start', 'w'],
  ['p2_stop', 'w'],
  ['reset', 'w'],
  ['swap_h', 'w'],
  ['start_mode', 'w'],
  ['pulse_t', 'w'],
  ['seq_mode', 'w'],
  ['seq_start_s', 'w'],
  ['seq_stop_s', 'w'],
  ['valve_mode', 'w'],
  ['plc_hb', 'r'],
  ['step', 'r'],
  ['alarm', 'r'],
  ['p1_run', 'r'],
  ['p1_ol', 'r'],
  ['p1_mode_fb', 'r'],
  ['p2_run', 'r'],
  ['p2_ol', 'r'],
  ['p2_mode_fb', 'r'],
  ['mv1', 'r'],
  ['mv2', 'r'],
  ['mv3', 'r'],
  ['duty_run_min', 'r'],
  ['duty_fb', 'r'],
  ['remote', 'r'],
  ['chiller_cmd_fb', 'r'],
  ['seq_fb', 'r'],
  ['delay_left', 'r'],
  ['seq_start_fb', 'r'],
  ['seq_stop_fb', 'r'],
  ['valve_fb', 'r'],
  ['runon_fb', 'r'],
  ['sched_dem', 'r'],
  ['sched_slot', 'r'],
  ['chiller_out', 'r'],
  ['runon_left', 'r'],
  ['clk_y', 'r'],
  ['clk_mo', 'r'],
  ['clk_d', 'r'],
  ['clk_h', 'r'],
  ['clk_mi', 'r'],
  ['clk_s', 'r'],
  ['clk_wd', 'r'],
];
/**
 * รุ่น PLC (template) — ลำดับ/ความหมายของ D เหมือนกันทุกยี่ห้อ (plc_interface.md) ต่างกันแค่ฐาน address และพอร์ต
 * dBase: Dn → holding dBase+n (เลข 0-based ใน PDU) ; coil/discrete: ฐานของ Y / M / S / X ตาม device assignment ตั้งต้น
 * ต้องตรงกับ backend services/chiller_pumps.py (PLC_TEMPLATES)
 */
export type PlcModel = 'samkoon_fas' | 'mitsubishi_fx3u' | 'mitsubishi_fx5u';
export interface PlcTemplate {
  /** D แรกของตารางขา I/O ที่ PLC ใช้ (ladder v12: D170–D185 ค่าตายตัว เว็บอ่านอย่างเดียว) */
  ioMapD?: number;
  brand: string;
  label: string;
  port: number;
  unit: number;
  serial: string;
  dBase: number;
  /** coil base ของ Y (ฐาน 8), M, S ; discrete base ของ X (ฐาน 8) — null = ไม่มี */
  y: number;
  m: number;
  s: number | null;
  x: number;
  noteKey: string;
}
export const PLC_TEMPLATES: Record<PlcModel, PlcTemplate> = {
  samkoon_fas: {
    brand: 'Samkoon',
    label: 'Samkoon FAs (FAs-16/24/32/48/64 MT/MR, AC/DC)',
    port: 2000,
    unit: 1,
    serial: '9600 8N1 (COM0)',
    dBase: 40000,
    y: 10000,
    m: 30000,
    s: 50000,
    x: 0,
    noteKey: 'samkoon_fas',
    ioMapD: 170,
  },
  mitsubishi_fx3u: {
    brand: 'Mitsubishi',
    label: 'Mitsubishi FX3U / FX3UC / FX3G / FX3GE / FX3S',
    port: 502,
    unit: 1,
    serial: '9600 / 19200, 8E1 / 8N1',
    dBase: 0,
    y: 0,
    m: 8192,
    s: null,
    x: 0,
    noteKey: 'mitsubishi_fx3u',
    ioMapD: 170,
  },
  mitsubishi_fx5u: {
    brand: 'Mitsubishi',
    label: 'Mitsubishi FX5U / FX5UC / FX5UJ / FX5S',
    port: 502,
    unit: 1,
    serial: 'GX Works3 (FX5-485ADP / 485-BD)',
    dBase: 0,
    y: 0,
    m: 8192,
    s: null,
    x: 0,
    noteKey: 'mitsubishi_fx5u',
    ioMapD: 170,
  },
};
export const DEFAULT_PLC_MODEL: PlcModel = 'samkoon_fas';
export const plcTemplate = (m: string | undefined): PlcTemplate =>
  PLC_TEMPLATES[(m ?? DEFAULT_PLC_MODEL) as PlcModel] ?? PLC_TEMPLATES[DEFAULT_PLC_MODEL];
const PLC_DEFAULT_D: Record<string, number> = {
  web_hb: 100,
  follow: 101,
  chiller_on: 102,
  duty: 103,
  p1_mode: 104,
  p2_mode: 105,
  p1_start: 106,
  p1_stop: 107,
  p2_start: 108,
  p2_stop: 109,
  reset: 110,
  swap_h: 111,
  start_mode: 112,
  pulse_t: 113,
  /** ลำดับเปิด/ปิด: D187 0 = แบบ 1 ตามวาล์ว, 1 = แบบ 2 หน่วงเวลา ; D188 / D189 วินาที */
  seq_mode: 187,
  seq_start_s: 188,
  seq_stop_s: 189,
  /** เงื่อนไขวาล์ว (ladder v10): 0 = รอทุกโหมด, 1 = MANUAL ไม่รอ, 2 = ไม่มีวาล์ว */
  valve_mode: 190,
  /** D228 = สำเนาของ D190 (ladder v10) */
  valve_fb: 228,
  seq_fb: 187,
  chiller_cmd_fb: 102,
  delay_left: 219,
  seq_start_fb: 188,
  seq_stop_fb: 189,
  runon_fb: 124,
  plc_hb: 200,
  step: 201,
  alarm: 202,
  p1_run: 203,
  p1_ol: 204,
  p1_mode_fb: 205,
  p2_run: 206,
  p2_ol: 207,
  p2_mode_fb: 208,
  mv1: 209,
  mv2: 210,
  mv3: 211,
  duty_run_min: 212,
  duty_fb: 103,
  remote: 213,
  sched_dem: 214,
  sched_slot: 215,
  chiller_out: 216,
  runon_left: 217,
  clk_y: 220,
  clk_mo: 221,
  clk_d: 222,
  clk_h: 223,
  clk_mi: 224,
  clk_s: 225,
  clk_wd: 227,
};
export const plcDefaultMap = (dBase: number): Record<string, PlcSig> =>
  Object.fromEntries(PLC_SIGNALS.map(([k]) => [k, { area: 'holding' as PlcArea, addr: dBase + PLC_DEFAULT_D[k], bit: -1 }]));
export const PLC_DEFAULT_MAP: Record<string, PlcSig> = plcDefaultMap(PLC_TEMPLATES[DEFAULT_PLC_MODEL].dBase);
/** "D100" / "M10" / "S5" / "Y10" / "X7" → area + address ตาม template ; ไม่ตรงรูปแบบ = null */
export function plcParse(txt: string, tp: PlcTemplate, dBase: number): { area: PlcArea; addr: number } | null {
  const m = /^\s*([DMSXY])\s*(\d+)\s*$/i.exec(txt);
  if (!m) return null;
  const k = m[1].toUpperCase();
  const digits = m[2];
  const ok = (addr: number) => addr >= 0 && addr <= 65535;
  if (k === 'X' || k === 'Y') {
    if (!/^[0-7]+$/.test(digits)) return null; // X/Y เป็นเลขฐาน 8
    const n = parseInt(digits, 8);
    const addr = (k === 'X' ? tp.x : tp.y) + n;
    return ok(addr) ? { area: k === 'X' ? 'discrete' : 'coil', addr } : null;
  }
  const n = parseInt(digits, 10);
  if (k === 'D') return ok(dBase + n) ? { area: 'holding', addr: dBase + n } : null;
  if (k === 'M') return ok(tp.m + n) ? { area: 'coil', addr: tp.m + n } : null;
  return tp.s != null && ok(tp.s + n) ? { area: 'coil', addr: tp.s + n } : null; // S
}
/** area + address → ชื่อ device ของ PLC (ถ้าแปลงได้) */
export function plcName(sig: PlcSig, tp: PlcTemplate, dBase: number): string {
  const a = sig.addr;
  if (sig.area === 'holding' && a >= dBase) return `D${a - dBase}`;
  if (sig.area === 'discrete' && a >= tp.x) return `X${(a - tp.x).toString(8)}`;
  if (sig.area === 'coil') {
    // เรียงจากฐานสูงไปต่ำ เพื่อแยก Y / M / S ที่อยู่ช่วงเดียวกัน
    const bases = [
      ['S', tp.s],
      ['M', tp.m],
      ['Y', tp.y],
    ].filter((b): b is [string, number] => b[1] != null && a >= (b[1] as number)) as [string, number][];
    bases.sort((p, q) => q[1] - p[1]);
    const hit = bases[0];
    if (hit) return hit[0] === 'Y' ? `Y${(a - hit[1]).toString(8)}` : `${hit[0]}${a - hit[1]}`;
  }
  return '';
}

export interface PumpConfig {
  /** ใช้ PLC เท่านั้น (Waveshare ถอดออกแล้ว) */
  device: 'plc';
  plcModel: PlcModel;
  /** Dn → holding dBase+n */
  dBase: number;
  transport: 'tcp' | 'gateway';
  plcMap: Record<string, PlcSig>;
  followChiller: boolean;
  enabled: boolean;
  dryRun: boolean;
  host: string;
  port: number;
  unit: number;
  timeoutSec: number;
  pollSec: number;
  pulseMs: number;
  valves: number;
  pumpModes: Record<'1' | '2', 'auto' | 'manual'>;
  dutyPump: 1 | 2;
  /** สลับปั๊มหลักอัตโนมัติทุก N ชั่วโมงที่เดิน (0 = ปิด) */
  swapHours: number;
  /** รูปแบบสัญญาณ START ทั้งระบบ: pulse = Trigger, hold = Interlock (ค้าง) */
  startMode: 'pulse' | 'hold';
  /** ลำดับเปิด/ปิด: 1 = ตามวาล์ว, 2 = หน่วงเวลา (ปั๊ม → รอ → ชิลเลอร์ ; ปิดชิลเลอร์ → รอ → หยุดปั๊ม) */
  seqMode: 1 | 2;
  seqStartDelaySec: number;
  seqStopDelaySec: number;
  /** D190 เงื่อนไขวาล์ว: 0 = รอวาล์วทุกโหมด, 1 = MANUAL ไม่รอ, 2 = ไม่มีวาล์ว ; undefined = api ยังไม่รองรับ */
  valveInterlock?: 0 | 1 | 2;
  /** วิธีสั่งเปิด/ปิดชิลเลอร์: server = เว็บเขียน reg 0 ตามคำสั่ง Y005 (D216) ; plc = dry contact Y5 ; undefined = api ยังไม่รองรับ */
  chillerStart?: 'server' | 'plc';
  chillerPoint?: string;
  /** ตั้งเวลาเปิด/ปิดชิลเลอร์ (เก็บที่ PLC: D114, D124, D130–D145) */
  schedule: PumpSchedule;
  /** I/O ที่เว็บสั่งล่าสุด (D170–D185) — ค่าจริงดู state.plc.io */
  ioMap: IoMap;
}

/** ช่วงเวลา: days = bitmask b0 = อา. … b6 = ส. ; on/off = HHMM (off < on = ข้ามเที่ยงคืน) */
export interface SchedSlot {
  enabled: boolean;
  days: number;
  on: number;
  off: number;
}
export interface PumpSchedule {
  enabled: boolean;
  runOnMin: number;
  slots: SchedSlot[];
}
export const SCHED_DEFAULT: PumpSchedule = {
  enabled: false,
  runOnMin: 5,
  slots: Array.from({ length: 10 }, () => ({ enabled: false, days: 0, on: 730, off: 1730 })),
};

/**
 * กำหนด I/O เอง (plc_interface.md "กำหนด I/O เอง (สเปกสุดท้าย)")
 * ค่า = เลขฐาน 8 เขียนเป็นฐาน 10 (4 = X4, 10 = X10, 17 = X17) ; 99 = ไม่ใช้ (เฉพาะแถว opt) — ต้องตรงกับ backend IO_IN / IO_OUT
 */
export const IO_UNUSED = 99;
export const IO_IN = [
  { k: 'p1_run', d: 170, def: 0, opt: false },
  { k: 'p1_ol', d: 171, def: 1, opt: false },
  { k: 'p2_run', d: 172, def: 2, opt: false },
  { k: 'p2_ol', d: 173, def: 3, opt: false },
  { k: 'mv1', d: 174, def: 4, opt: false },
  { k: 'mv2', d: 175, def: 5, opt: false },
  { k: 'mv3', d: 176, def: 6, opt: false },
  { k: 'chiller', d: 177, def: 7, opt: true },
  { k: 'remote', d: 178, def: 10, opt: true },
] as const;
export const IO_OUT = [
  { k: 'p1_start', d: 180, def: 0, opt: false },
  { k: 'p1_stop', d: 181, def: 1, opt: false },
  { k: 'p2_start', d: 182, def: 2, opt: false },
  { k: 'p2_stop', d: 183, def: 3, opt: false },
  { k: 'alarm', d: 184, def: 4, opt: true },
  { k: 'chiller', d: 185, def: 5, opt: true },
] as const;
export type IoInKey = (typeof IO_IN)[number]['k'];
export type IoOutKey = (typeof IO_OUT)[number]['k'];
export interface IoMap {
  in: Record<IoInKey, number>;
  out: Record<IoOutKey, number>;
}
export const IO_DEFAULT: IoMap = {
  in: Object.fromEntries(IO_IN.map((r) => [r.k, r.def])) as Record<IoInKey, number>,
  out: Object.fromEntries(IO_OUT.map((r) => [r.k, r.def])) as Record<IoOutKey, number>,
};
/** ค่าที่เลือกได้: 0–7, 10–17 (ป้าย X0–X17 / Y0–Y17) */
export const IO_CHOICES = [0, 1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 15, 16, 17];
/** ค่า D → ป้าย "X4" ; 99 / ไม่ทราบ = '' */
export const ioLabel = (prefix: 'X' | 'Y', v: number | null | undefined) =>
  v == null || v === IO_UNUSED || !IO_CHOICES.includes(v) ? '' : `${prefix}${v}`;
/** ตรวจซ้ำ / ต้องมี — คืน set ของ "in.p1_run" ที่ผิด */
/** ตารางขา I/O ที่อ่านจาก PLC ใช้ได้ไหม (ครบ ไม่ซ้ำ อยู่ในช่วง) */
export const ioReadOk = (io: { in: Record<string, number | null>; out: Record<string, number | null> } | null | undefined): io is IoMap =>
  !!io && ioErrors(io as IoMap).size === 0;
export function ioErrors(m: IoMap): Map<string, 'dup' | 'required' | 'bad'> {
  const errs = new Map<string, 'dup' | 'required' | 'bad'>();
  for (const [side, rows] of [
    ['in', IO_IN],
    ['out', IO_OUT],
  ] as const) {
    const cnt = new Map<number, number>();
    for (const r of rows) {
      const v = (m[side] as Record<string, number>)[r.k];
      if (v !== IO_UNUSED) cnt.set(v, (cnt.get(v) ?? 0) + 1);
    }
    for (const r of rows) {
      const v = (m[side] as Record<string, number>)[r.k];
      const key = `${side}.${r.k}`;
      if (v === IO_UNUSED) {
        if (!r.opt) errs.set(key, 'required');
      } else if (!IO_CHOICES.includes(v)) errs.set(key, 'bad');
      else if ((cnt.get(v) ?? 0) > 1) errs.set(key, 'dup');
    }
  }
  return errs;
}

export interface ChillerRelay {
  /** off = โหมด dry contact ; seq1 = แบบ 1 ไม่ส่งต่อ ; ready / waiting / retry / failed / blocked / dry / local / plc_lost / plc_starting / no_signal */
  state: string;
  want: 0 | 1 | null;
  tries: number;
  last: { at: string; value: 0 | 1; result: 'ok' | 'failed' | 'blocked' | 'dry' | 'already'; readBack?: number | null; error?: string | null; reason?: string | null; why?: string } | null;
  alarm: boolean;
  block: string | null;
  plcOut: number | null;
  chillerPoint: string;
  /** ซิงก์ D102 จากสถานะจริงของชิลเลอร์ล่าสุด (step 86) */
  sync?: { at: string; value: 0 | 1; result: 'ok' | 'failed' | 'dry'; why: string } | null;
}

export interface PumpView {
  config: PumpConfig;
  realWritesAllowed: boolean;
  writesActive: boolean;
  state: {
    di: Partial<Record<PumpDiKey, boolean | null>>;
    diAt: string | null;
    diError: string | null;
    simulated: boolean;
    log: { at: string; level: 'info' | 'warn' | 'error' | 'dry'; msg: string }[];
    chillerOn: boolean | null;
    /** true = พัก D102 ไว้ตอนซิงก์ เพราะจะทำให้ปั๊ม AUTO สตาร์ทเอง */
    chillerHold?: boolean;
    /** ส่งต่อคำสั่งชิลเลอร์จาก PLC (server mode) */
    relay?: ChillerRelay;
    /** นาทีที่ปั๊มหลักเดินในรอบนี้ (PLC: D212) */
    dutyRunMin: number | null;
    plc: {
      step: number | null;
      alarm: number | null;
      hb: number | null;
      hbStale: boolean | null;
      modeFb: Record<string, 'auto' | 'manual'>;
      remote?: boolean | null;
      /** นาฬิกา PLC (เวลาไทย) และส่วนต่างกับ server (วินาที, + = PLC เร็วกว่า) */
      clock?: string | null;
      clockDrift?: number | null;
      clockSyncAt?: string | null;
      clockSyncWhy?: string | null;
      /** D187 อ่านกลับ (1 / 2) — ไม่ตรงกับ config = PLC ไม่รับ */
      seqFb?: 1 | 2 | null;
      /** D219 วินาทีที่เหลือของการหน่วง (แบบ 2) */
      delayLeft?: number | null;
      /** D188 / D189 (วินาที) และ D124 (นาที) อ่านกลับ */
      seqStart?: number | null;
      seqStop?: number | null;
      runOn?: number | null;
      /** D102 อ่านกลับ — แบบ 2 = คำสั่งชิลเลอร์ ON/OFF */
      chillerCmd?: boolean | null;
      sched?: { demand: number | null; slot: number | null; out: number | null; runOnLeft: number | null };
      /**
       * I/O map: in/out = ที่ PLC ใช้จริง (D6050–D6065 ↔ D170+i), staging = ค่าพัก D170–D185, pending = staging ≠ ใช้จริง
       * status = D218: 0 ถูกต้อง, 186 = ไม่รับ (LOCAL / ปั๊มเดิน), อื่น ๆ = เลข D ที่ผิดตัวแรก
       */
      /** ขา X / Y ที่ PLC ใช้ — อ่านจาก D170–D185 (ladder v12 ตายตัว) ; valid = ค่าถูกต้องครบ */
      io?: {
        in: Record<IoInKey, number | null>;
        out: Record<IoOutKey, number | null>;
        valid?: boolean;
        base?: number;
        at: string;
      } | null;
    } | null;
  };
}

/**
 * ลำดับเปิด/ปิดที่ใช้จริง: D187 และเวลา D188 / D189 / D124 ที่อ่านจาก PLC ; อ่านไม่ได้ = ค่าที่ตั้ง (saved = true)
 * กติกาเลือกแบบต้องตรงกับ backend PumpControl.seq_mode
 */
export function seqInfo(v: PumpView): { mode: 1 | 2; startSec: number; stopSec: number; runOnMin: number; saved: boolean } {
  const c = v.config;
  const p = c.enabled && c.host && v.state.diAt && !v.state.diError ? v.state.plc : null;
  const mode = p?.seqFb ?? c.seqMode;
  const timesRead = mode === 2 ? p?.seqStart != null && p.seqStop != null : p?.runOn != null;
  return {
    mode,
    startSec: p?.seqStart ?? c.seqStartDelaySec,
    stopSec: p?.seqStop ?? c.seqStopDelaySec,
    runOnMin: p?.runOn ?? c.schedule.runOnMin,
    saved: p?.seqFb == null || !timesRead,
  };
}

export type PumpAction =
  | { action: 'start' | 'stop' | 'abort' | 'reset' }
  | { action: 'mode'; pump: 1 | 2; mode: 'auto' | 'manual' }
  | { action: 'duty' | 'pump_start' | 'pump_stop'; pump: 1 | 2 }
  | { action: 'swap_hours'; hours: number }
  | { action: 'schedule'; schedule: PumpSchedule }
  | { action: 'clock_sync' }
  | { action: 'chiller_cmd'; on: boolean }
  | { action: 'io_map'; ioMap: IoMap };

const base = (id: string) => `${API_URL.UTILITIES}/chiller/${encodeURIComponent(id)}/pumps`;
/** api รุ่นก่อนมีโหมดเดียวทั้งระบบ (config.mode) → แปลงเป็นโหมดต่อปั๊ม */
const fix = (v: PumpView): PumpView => {
  const c = v.config as PumpConfig & { mode?: 'auto' | 'manual' };
  const m = c.mode === 'auto' ? 'auto' : 'manual';
  return {
    ...v,
    config: {
      ...c,
      pumpModes: c.pumpModes ?? { '1': m, '2': m },
      device: 'plc',
      plcModel: c.plcModel ?? DEFAULT_PLC_MODEL,
      dBase: c.dBase ?? plcTemplate(c.plcModel).dBase,
      transport: c.transport ?? 'tcp',
      followChiller: c.followChiller ?? true,
      plcMap: { ...plcDefaultMap(c.dBase ?? plcTemplate(c.plcModel).dBase), ...(c.plcMap ?? {}) },
      swapHours: c.swapHours ?? 0,
      startMode: c.startMode ?? 'pulse',
      seqMode: c.seqMode === 2 ? 2 : 1,
      seqStartDelaySec: c.seqStartDelaySec ?? 10,
      seqStopDelaySec: c.seqStopDelaySec ?? 30,
      schedule: c.schedule
        ? { ...c.schedule, slots: Array.from({ length: 10 }, (_, i) => c.schedule.slots[i] ?? SCHED_DEFAULT.slots[i]) }
        : SCHED_DEFAULT,
      ioMap: c.ioMap ?? IO_DEFAULT,
    },
    state: { ...v.state, plc: v.state.plc ?? null, dutyRunMin: v.state.dutyRunMin ?? null },
  };
};
export const getChillerPumps = (id: string): Promise<PumpView> => api.get(base(id)).then((r) => fix(r.data));
export const putChillerPumpsConfig = (id: string, cfg: PumpConfig): Promise<PumpView> => api.put(`${base(id)}/config`, cfg).then((r) => fix(r.data));
export const sendChillerPumpAction = (id: string, a: PumpAction): Promise<PumpView> =>
  api.post(`${base(id)}/action`, a, { timeout: 20_000 }).then((r) => fix(r.data));

/** โหมดปั๊มที่ PLC ใช้จริง (D205 / D208) ; ยังอ่าน PLC ไม่ได้ = ค่าที่บันทึกไว้ — กติกาต้องตรงกับ backend PumpControl.mode_of */
export function pumpMode(v: PumpView, n: 1 | 2): 'auto' | 'manual' {
  const { config: c, state: s } = v;
  const k = String(n) as '1' | '2';
  const live = c.enabled && c.host && s.diAt && !s.diError;
  return (live ? s.plc?.modeFb?.[k] : undefined) ?? c.pumpModes[k];
}

export interface PlcTestResult {
  ok: boolean;
  reason: 'bad_input' | 'connect' | 'timeout' | 'illegal_address' | 'exception' | 'bad_response' | null;
  error?: string;
  connectMs: number | null;
  readMs: number | null;
  hb: number | null;
  hbMoving: boolean | null;
  remote: boolean | null;
  alarm: number | null;
  address: number;
}
/** ทดสอบการเชื่อมต่อด้วยค่าในฟอร์ม (ยังไม่บันทึก) — อ่านอย่างเดียว */
export const testChillerPlc = (id: string, c: Pick<PumpConfig, 'host' | 'port' | 'unit' | 'dBase' | 'timeoutSec'>): Promise<PlcTestResult> =>
  api.post(`${base(id)}/test`, c, { timeout: 45_000 }).then((r) => r.data);

const BKK_OFFSET_MIN = 7 * 60;

/** เวลาไทยตอนนี้ (ไม่ขึ้นกับ timezone ของเครื่องที่เปิดเว็บ) */
export const bkkNow = () => {
  const d = new Date();
  return new Date(d.getTime() + (d.getTimezoneOffset() + BKK_OFFSET_MIN) * 60_000);
};

/** เหตุการณ์ถัดไปจากตาราง (ไล่ 8 วันข้างหน้า) */
export function nextEvent(s: PumpSchedule): { kind: 'on' | 'off'; at: Date } | null {
  if (!s.enabled) return null;
  const now = bkkNow();
  let best: { kind: 'on' | 'off'; at: Date } | null = null;
  for (const sl of s.slots) {
    if (!sl.enabled || !sl.days || sl.on === sl.off) continue;
    for (let d = -1; d <= 7; d++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
      if (!(sl.days & (1 << day.getDay()))) continue;
      const on = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(sl.on / 100), sl.on % 100);
      const offDay = sl.off < sl.on ? 1 : 0;
      const off = new Date(day.getFullYear(), day.getMonth(), day.getDate() + offDay, Math.floor(sl.off / 100), sl.off % 100);
      for (const [kind, at] of [
        ['on', on],
        ['off', off],
      ] as const) {
        if (at > now && (!best || at < best.at)) best = { kind, at };
      }
    }
  }
  return best;
}
