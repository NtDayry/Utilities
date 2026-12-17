/**
 * ระบบสาธารณูปโภคที่กำหนดให้ชิ้นในฉากได้ (สัญลักษณ์ลอยเหนือชิ้น + ใช้ผูกจุดเซ็นเซอร์ในอนาคต)
 * key ใช้เก็บใน scene-layout JSON (LayoutItem.sys) — ห้ามเปลี่ยน key เดิม เพิ่มได้อย่างเดียว
 */
export type SystemKey = 'electrical' | 'water' | 'purified' | 'wastewater' | 'chiller' | 'boiler' | 'solar' | 'air' | 'generator' | 'other';

export interface SystemDef {
  key: SystemKey;
  th: string;
  en: string;
  /** สีประจำระบบ (พื้นป้ายสัญลักษณ์) */
  color: string;
  /** สัญลักษณ์บนป้าย (วาดด้วย canvas) */
  glyph: string;
  /** อักษรย่อนำหน้าไอดีที่แนะนำ เช่น CH-01 */
  prefix: string;
}

export const SYSTEMS: SystemDef[] = [
  { key: 'electrical', th: 'ระบบไฟฟ้า', en: 'Electrical', color: '#f59e0b', glyph: '⚡', prefix: 'EL' },
  { key: 'water', th: 'ระบบประปา', en: 'Water supply', color: '#0ea5e9', glyph: '💧', prefix: 'WS' },
  { key: 'purified', th: 'น้ำบริสุทธิ์', en: 'Purified water', color: '#10b981', glyph: '💎', prefix: 'PW' },
  { key: 'wastewater', th: 'บำบัดน้ำเสีย', en: 'Wastewater', color: '#14b8a6', glyph: '♻', prefix: 'WW' },
  { key: 'chiller', th: 'ชิลเลอร์', en: 'Chiller', color: '#06b6d4', glyph: '❄', prefix: 'CH' },
  { key: 'boiler', th: 'Boiler', en: 'Boiler', color: '#ef4444', glyph: '🔥', prefix: 'BO' },
  { key: 'solar', th: 'โซลาร์เซลล์', en: 'Solar', color: '#eab308', glyph: '☀', prefix: 'PV' },
  { key: 'air', th: 'ลมอัด (CDA)', en: 'Compressed air', color: '#6366f1', glyph: '🌀', prefix: 'CA' },
  { key: 'generator', th: 'เครื่องปั่นไฟ', en: 'Generator', color: '#f97316', glyph: '⚙', prefix: 'GE' },
  { key: 'other', th: 'อื่น ๆ', en: 'Other', color: '#64748b', glyph: '●', prefix: 'PT' },
];

export const SYSTEM_BY_KEY: Record<string, SystemDef> = Object.fromEntries(SYSTEMS.map((s) => [s.key, s]));

/** รูปแบบไอดีจุดที่รับ: ตัวอักษร/ตัวเลข/ขีด/ขีดล่าง/จุด ยาว 1–40 ตัว */
export const POINT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/;

/** ไอดีถัดไปที่ยังไม่ซ้ำ เช่น CH-01, CH-02 */
export function nextPointId(sys: SystemKey, used: Set<string>): string {
  const p = SYSTEM_BY_KEY[sys]?.prefix || 'PT';
  for (let i = 1; i < 10000; i++) {
    const id = `${p}-${String(i).padStart(2, '0')}`;
    if (!used.has(id)) return id;
  }
  return `${p}-${Date.now()}`;
}
