/**
 * ชนิดข้อมูล + Function code ของ Modbus — ชุดเดียวที่ทุกระบบใช้ร่วมกัน
 * (ระบบประปา / ถัง / บ่อ, บ่อประปา + ปั๊ม, Purified Water, ไฟฟ้า / น้ำเสีย / Boiler / โซลาร์)
 * ตรงกับ backend app/utilities/modbus/datatypes.py — ถ้าแก้ฝั่งใดให้แก้อีกฝั่งด้วย
 *
 * ชื่อชนิด = <ชนิดหลัก>[<ลำดับ>] ; ไม่มีลำดับ = ABCD (big-endian, word แรกเป็น word สูง)
 *   16 บิต  u16 i16 bcd16                ลำดับ: AB | _ba
 *   32 บิต  u32 i32 f32 bcd32 ifrac bcdfrac pf4q ลำดับ: ABCD | _cdab (สลับ word) | _badc (สลับ byte) | _dcba
 *   64 บิต  u64 i64 f64                   ลำดับเหมือน 32 บิต
 *   b0…b15  บิตที่ n ของ 1 register (0/1) ; b<s>_<e> = ค่าจำนวนเต็มของบิต s…e (เช่น b3_5 รหัสสถานะ ATS022) ; bit = coil / discrete input (FC01 / FC02) ; r2 = register ดิบ 2 ตัว
 *   ifrac   reg0 = จำนวนเต็ม, reg1 = ทศนิยม 4 หลัก — [8793, 1912] → 8793.1912
 *   bcdfrac reg0 = จำนวนเต็ม BCD, reg1 = ทศนิยม BCD — 0x2259 0x8373 → 2259.8373
 *   pf4q    Float32 แบบ 4Q FP PF ของ Schneider → PF จริง −1…+1 (+1…+2 → 2 − x ; −2…−1 → −2 − x)
 */

export type RegBase = 'u16' | 'i16' | 'bcd16' | 'u32' | 'i32' | 'f32' | 'bcd32' | 'ifrac' | 'bcdfrac' | 'pf4q' | 'u64' | 'i64' | 'f64';
export type RegOrder16 = '' | '_ba';
export type RegOrder = '' | '_cdab' | '_badc' | '_dcba';
type Bit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15;
export type RegType =
  | `${'u16' | 'i16' | 'bcd16'}${RegOrder16}`
  | `${'u32' | 'i32' | 'f32' | 'bcd32' | 'ifrac' | 'bcdfrac' | 'pf4q' | 'u64' | 'i64' | 'f64'}${RegOrder}`
  | `b${Bit}`
  | `b${Bit}_${Bit}`
  | 'bit'
  | 'r2';
/** 1 = Coils, 2 = Discrete Inputs (ชนิด bit) ; 3 = Holding Registers, 4 = Input Registers */
export type ModbusFn = 1 | 2 | 3 | 4;

export const BASE_SIZE: Record<RegBase, number> = { u16: 1, i16: 1, bcd16: 1, u32: 2, i32: 2, f32: 2, bcd32: 2, ifrac: 2, bcdfrac: 2, pf4q: 2, u64: 4, i64: 4, f64: 4 };
export const ORDERS_16: RegOrder16[] = ['', '_ba'];
export const ORDERS_32: RegOrder[] = ['', '_cdab', '_badc', '_dcba'];
export const BIT_FNS: ModbusFn[] = [1, 2];
export const REG_FNS: ModbusFn[] = [3, 4];

/** ตัวเลือก "ชนิดหลัก" ของหน้าเว็บ (ลำดับ / บิต เลือกในช่องถัดไป) */
export type RegKind = RegBase | 'bN' | 'bR' | 'bit' | 'r2';
export const REG_KINDS: RegKind[] = ['u16', 'i16', 'bcd16', 'u32', 'i32', 'f32', 'bcd32', 'ifrac', 'bcdfrac', 'pf4q', 'u64', 'i64', 'f64', 'bN', 'bR', 'bit', 'r2'];
export const KIND_LABEL: Record<RegKind, string> = {
  u16: 'U16', i16: 'I16', bcd16: 'BCD16', u32: 'U32', i32: 'I32', f32: 'F32', bcd32: 'BCD32', ifrac: 'INT.FRAC', bcdfrac: 'BCD.FRAC', pf4q: 'PF 4Q',
  u64: 'U64', i64: 'I64', f64: 'F64', bN: 'BIT/REG', bR: 'BITS/REG', bit: 'COIL', r2: 'RAW×2',
};

/** ช่วงบิต "s_e" (0 ≤ s < e ≤ 15) */
const BIT_RANGES: string[] = Array.from({ length: 16 }, (_, s) => Array.from({ length: 15 - s }, (_, k) => `${s}_${s + k + 1}`)).flat();

export const ALL_REG_TYPES: RegType[] = [
  ...(Object.keys(BASE_SIZE) as RegBase[]).flatMap((b) => (BASE_SIZE[b] === 1 ? ORDERS_16 : ORDERS_32).map((o) => `${b}${o}` as RegType)),
  ...Array.from({ length: 16 }, (_, i) => `b${i}` as RegType),
  ...BIT_RANGES.map((r) => `b${r}` as RegType),
  'bit',
  'r2',
];
const TYPESET = new Set<string>(ALL_REG_TYPES);

export const isRegType = (t: unknown): t is RegType => typeof t === 'string' && TYPESET.has(t);

/** "f32_cdab" → { kind: 'f32', opt: '_cdab' } ; "b3" → { kind: 'bN', opt: '3' } ; อื่น ๆ → opt '' */
export function splitRegType(t: RegType): { kind: RegKind; opt: string } {
  if (t === 'bit' || t === 'r2') return { kind: t, opt: '' };
  const m = /^b(\d{1,2})$/.exec(t);
  if (m) return { kind: 'bN', opt: m[1] };
  const r = /^b(\d{1,2}_\d{1,2})$/.exec(t);
  if (r) return { kind: 'bR', opt: r[1] };
  for (const o of ['_cdab', '_badc', '_dcba', '_ba']) {
    if (t.endsWith(o) && t.slice(0, -o.length) in BASE_SIZE) return { kind: t.slice(0, -o.length) as RegBase, opt: o };
  }
  return { kind: t as RegBase, opt: '' };
}

/** ชนิดหลัก + ลำดับ/บิต → ชื่อชนิด (ลำดับที่ใช้กับชนิดนั้นไม่ได้ = ค่าเริ่มต้น) */
export function joinRegType(kind: RegKind, opt = ''): RegType {
  if (kind === 'bit' || kind === 'r2') return kind;
  if (kind === 'bN') {
    const n = Number(opt);
    return `b${Number.isInteger(n) && n >= 0 && n <= 15 ? n : 0}` as RegType;
  }
  if (kind === 'bR') return `b${BIT_RANGES.includes(opt) ? opt : '0_2'}` as RegType;
  const orders: string[] = BASE_SIZE[kind] === 1 ? ORDERS_16 : ORDERS_32;
  return `${kind}${orders.includes(opt) ? opt : ''}` as RegType;
}

/** ตัวเลือกช่อง "ลำดับ / บิต" ของชนิดหลัก — [] = ไม่มีให้เลือก */
export function regOptions(kind: RegKind): { value: string; label: string }[] {
  if (kind === 'bN') return Array.from({ length: 16 }, (_, i) => ({ value: String(i), label: `b${i}` }));
  if (kind === 'bR') return BIT_RANGES.map((r) => ({ value: r, label: `b${r.replace('_', '–b')}` }));
  if (kind === 'bit' || kind === 'r2') return [];
  return BASE_SIZE[kind] === 1
    ? [{ value: '', label: 'AB' }, { value: '_ba', label: 'BA' }]
    : [{ value: '', label: 'ABCD' }, { value: '_cdab', label: 'CDAB' }, { value: '_badc', label: 'BADC' }, { value: '_dcba', label: 'DCBA' }];
}

/** จำนวน register (bit = จำนวนบิต) ที่ต้องอ่าน */
export function regSize(t: RegType): number {
  const { kind } = splitRegType(t);
  return kind in BASE_SIZE ? BASE_SIZE[kind as RegBase] : t === 'r2' ? 2 : 1;
}

export const isBitType = (t: RegType) => t === 'bit';
/** ค่า 0/1 หรือ register ดิบ — ไม่หาร gain / ไม่คูณ scale ที่ register */
export const isPlainType = (t: RegType) => t === 'bit' || t === 'r2' || /^b\d{1,2}(_\d{1,2})?$/.test(t);
export const fnsOf = (t: RegType): ModbusFn[] => (isBitType(t) ? BIT_FNS : REG_FNS);
export const defaultFn = (t: RegType): ModbusFn => (isBitType(t) ? 1 : 3);
export const validFn = (t: RegType, fn: unknown): ModbusFn => (fnsOf(t).includes(Number(fn) as ModbusFn) ? (Number(fn) as ModbusFn) : defaultFn(t));
export const FN_LABEL: Record<ModbusFn, string> = { 1: 'FC01', 2: 'FC02', 3: 'FC03', 4: 'FC04' };
