/**
 * การเชื่อมต่อ Modbus ของระบบเครื่องปั่นไฟ — ใช้ร่วมกันระหว่างฟอร์มตั้งค่ารวม (GeneratorSettingsModal)
 * และส่วน "ATS ที่จับคู่" ในหน้าตั้งค่าละเอียดของเครื่องปั่นไฟ (PointEditorModal)
 */
import { EL_ATS_KEYS, HOST_PATTERN, defaultModbus, newPoint } from '@/lib/points/model';
import { slugify, uniqueId } from '@/lib/waterSystems/model';
import type { ModbusConfig, ModbusTemplate, PointConfig, PointField } from '@/types/point.types';

/** ชุด register ตั้งต้นของแต่ละอุปกรณ์ */
export const GEN_TPL = { generator: 'dse_7320_mkii', ats: 'abb_ats022' } as const;
export type GenKind = keyof typeof GEN_TPL;

export interface GenConn {
  /** ใช้งานอุปกรณ์นี้ (ATS ที่ยังไม่มีจุด = ปิดไว้ก่อน) */
  enabled: boolean;
  host: string;
  port: number;
  unit: number;
  /** ใช้ชุด register ตั้งต้น (แทนที่ field เดิมตอนบันทึก) */
  useTemplate: boolean;
}

export const connOf = (p: PointConfig | null, fallbackUnit: number): GenConn => {
  const fieldUnit = p?.fields.find((f) => f.enabled && f.reg)?.reg?.unit;
  return {
    enabled: !!p,
    host: p?.modbus?.host ?? '',
    port: p?.modbus?.port ?? 502,
    unit: fieldUnit ?? p?.modbus?.unitId ?? fallbackUnit,
    useTemplate: !p?.fields.some((f) => f.enabled && f.reg),
  };
};

/** field ของจุด: ชุด register ตั้งต้น (ถ้าเลือก) + Slave ID เดียวกันทั้งอุปกรณ์ */
export const fieldsFor = (base: PointField[], tpl: ModbusTemplate | undefined, c: GenConn): PointField[] => {
  const src = c.useTemplate && tpl ? tpl.fields.map((f) => ({ ...f, path: f.path || '' })) : base;
  return src.map((f) => (f.reg ? { ...f, reg: { ...f.reg, unit: c.unit } } : f));
};

export const modbusFor = (p: PointConfig | null, tpl: ModbusTemplate | undefined, c: GenConn): ModbusConfig => ({
  ...defaultModbus(),
  ...(tpl?.modbus ?? {}),
  ...(p?.modbus ?? {}),
  host: c.host.trim(),
  port: c.port,
  unitId: c.unit,
});

/** จุดที่จะบันทึก: แก้จุดเดิม หรือสร้าง ATS ใหม่ (ชื่อ/ที่ตั้งตามเครื่องปั่นไฟ) */
export function buildConnPoint(kind: GenKind, p: PointConfig | null, c: GenConn, tpl: ModbusTemplate | undefined, gen: PointConfig | null, takenIds: string[]): PointConfig {
  if (p) return { ...p, source: 'modbus', modbus: modbusFor(p, tpl, c), fields: fieldsFor(p.fields, tpl, c) };
  const base = newPoint('electrical');
  const fields = base.fields.map((f) => ({ ...f, enabled: kind === 'ats' ? EL_ATS_KEYS.includes(f.key) : f.enabled }));
  return {
    ...base,
    id: uniqueId(slugify(kind) || kind, takenIds),
    type: kind,
    name: kind === 'ats' ? 'ATS' : 'เครื่องปั่นไฟ',
    nameEn: kind === 'ats' ? 'ATS' : 'Generator',
    location: gen?.location ?? '',
    locationEn: gen?.locationEn ?? '',
    source: 'modbus',
    modbus: modbusFor(null, tpl, c),
    fields: fieldsFor(fields, tpl, { ...c, useTemplate: true }),
  };
}

/** ATS ที่จับคู่กับเครื่องปั่นไฟ: ลำดับเดียวกัน (เครื่องที่ n ↔ ATS ที่ n) ไม่มี = ATS ตัวแรก — แบบเดียวกับหน้า /generator */
export function pairedAts(all: PointConfig[], genId: string): PointConfig | null {
  const gens = all.filter((p) => p.type === 'generator');
  const atss = all.filter((p) => p.type === 'ats');
  const i = gens.findIndex((p) => p.id === genId);
  return atss[i] ?? atss[0] ?? null;
}

/** ปิดอยู่ = ผ่าน ; เปิด = ต้องมี IP / host ที่ถูกต้อง */
export const atsConnValid = (c: GenConn) => !c.enabled || HOST_PATTERN.test(c.host.trim());
