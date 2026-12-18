/**
 * ระบบสาธารณูปโภคที่กำหนดให้ชิ้นในฉากได้ (สัญลักษณ์ลอยเหนือชิ้น + ใช้ผูกจุดเซ็นเซอร์ในอนาคต)
 * key ใช้เก็บใน scene-layout JSON (LayoutItem.sys) — ห้ามเปลี่ยน key เดิม เพิ่มได้อย่างเดียว
 */
export type SystemKey = 'electrical' | 'water' | 'purified' | 'wastewater' | 'chiller' | 'boiler' | 'solar' | 'air' | 'generator';
/** ชนิดไอคอนของผัง 3D (sceneIcons.ts) */
export type IconKind = 'bolt' | 'drop' | 'pw' | 'ww' | 'chiller' | 'boiler' | 'solar' | 'air' | 'gen';

export interface SystemDef {
  key: SystemKey;
  th: string;
  en: string;
  /** สีประจำระบบ (พื้นป้ายสัญลักษณ์) */
  color: string;
  /** ไอคอนของผัง 3D ที่ใช้เป็นสัญลักษณ์ระบบ */
  icon: IconKind;
  /** อักษรย่อนำหน้าไอดีที่แนะนำ เช่น CH-01 */
  prefix: string;
}

export const SYSTEMS: SystemDef[] = [
  { key: 'electrical', th: 'ระบบไฟฟ้า', en: 'Electrical', color: '#f6b73c', icon: 'bolt', prefix: 'EL' },
  { key: 'water', th: 'ระบบประปา', en: 'Water supply', color: '#4aa8f0', icon: 'drop', prefix: 'WS' },
  { key: 'purified', th: 'น้ำบริสุทธิ์', en: 'Purified water', color: '#6d74f0', icon: 'pw', prefix: 'PW' },
  { key: 'wastewater', th: 'บำบัดน้ำเสีย', en: 'Wastewater', color: '#7c9a2e', icon: 'ww', prefix: 'WW' },
  { key: 'chiller', th: 'ชิลเลอร์', en: 'Chiller', color: '#06b6d4', icon: 'chiller', prefix: 'CH' },
  { key: 'boiler', th: 'Boiler', en: 'Boiler', color: '#ef5a2f', icon: 'boiler', prefix: 'BO' },
  { key: 'solar', th: 'โซลาร์เซลล์', en: 'Solar', color: '#f2b705', icon: 'solar', prefix: 'PV' },
  { key: 'air', th: 'ปั๊มลม (CDA)', en: 'Air compressor (CDA)', color: '#64748b', icon: 'air', prefix: 'CA' },
  { key: 'generator', th: 'เครื่องปั่นไฟ', en: 'Generator', color: '#f08c3a', icon: 'gen', prefix: 'GE' },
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

/** ไอคอนของชิ้นบนผัง: ค่าหลักเป็นระดับน้ำ → ไอคอนระดับน้ำ (แบบเดียวกับถัง/บ่อเดิม) ไม่เช่นนั้นไอคอนของระบบ */
export function itemIconKind(sys: SystemKey, metric?: string): IconKind | 'level' | 'wwlevel' {
  if (metric && /^level(_pct)?$/.test(metric)) {
    if (sys === 'water') return 'level';
    if (sys === 'wastewater') return 'wwlevel';
  }
  return SYSTEM_BY_KEY[sys].icon;
}
