import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { extraFieldId, hiddenOf, type DetailId, type ExtraField, type MeterKey } from '@/lib/factorySensors';
import { useAuthStore } from '@/store/auth';
import type { FactoryBuilding } from '@/lib/factoryBuildings';

// การตั้งค่าเซ็นเซอร์บนแผนผังโรงงาน (admin) — เก็บเป็น "สิ่งที่ปิด" เพื่อให้เซ็นเซอร์/ช่องที่เพิ่มใหม่เปิดเป็นค่าเริ่มต้น
// ค่าจริงเก็บที่ backend (การตั้งค่าส่วนกลาง 'factory-sensors') — lib/sharedSettings.ts โหลดหลัง login และส่งค่าที่ admin แก้ขึ้นไป
// localStorage (persist) เป็นสำเนาไว้แสดงผลทันทีตอนเปิดหน้า
interface FactorySensorSettings {
  disabled: MeterKey[]; // เซ็นเซอร์ที่ปิดใช้งาน → ไม่แสดงไอคอน/ค่า/alarm บนแผนผัง
  hiddenFields: Partial<Record<MeterKey, DetailId[]>>; // ช่องรายละเอียดที่ไม่แสดงในกล่องข้อมูล
  alarms: boolean; // สวิตช์รวม: แสดง alarm (ไอคอน/ป้ายแดงกะพริบ) บนแผนผัง
  alarmOff: MeterKey[]; // เซ็นเซอร์ที่ไม่แสดง alarm บนแผนผัง
  // ปลายทางปุ่ม "ดูรายละเอียด" รายจุด (key หลัก): ไม่มีค่า = ค่าเริ่มต้น (lib/factoryDetailLinks) · '' = ไม่แสดงปุ่ม · อื่น ๆ = path ของระบบที่เลือก
  detailLinks: Partial<Record<MeterKey, string>>;
  setDetailLink: (k: MeterKey, path: string | undefined) => void;
  // ชื่อที่ admin ตั้งเอง แยกไทย/อังกฤษ — ภาษาที่ไม่ได้ตั้ง = ชื่อตั้งต้นของภาษานั้นจาก locales
  names: Partial<Record<MeterKey, LocName>>; // ชื่อเซ็นเซอร์ (key หลัก)
  fieldNames: Partial<Record<MeterKey, Partial<Record<DetailId, LocName>>>>; // ชื่อช่องรายละเอียด (key หลัก → ช่อง)
  setNames: (k: MeterKey, name: LocName, fields: Partial<Record<DetailId, LocName>>) => void;
  // ขนาดหม้อแปลงที่ admin กำหนด (kVA) — ไม่มีค่า = ค่าตั้งต้น (TR_KVA ใน lib/factorySensors)
  trKva: Partial<Record<MeterKey, number>>;
  // ค่าหลักที่แสดงบนป้ายแผนผัง (key หลัก → ช่องรายละเอียด) — ไม่มีค่า = ค่าหลักตั้งต้นของจุดนั้น ; หน่วยตามช่องที่เลือก
  mainField: Partial<Record<MeterKey, DetailId>>;
  setMainField: (k: MeterKey, id: DetailId | undefined) => void;
  // มุมกล้อง "ภาพรวม" ของแผนผัง 3 มิติ (admin บันทึกจากหน้าแผนผัง) — null = มุมตั้งต้นของฉาก
  overviewCam: CamPose | null;
  setOverviewCam: (v: CamPose | null) => void;
  // มุมมองฉาก 3 มิติ: ภูมิทัศน์ (เมือง/ป่าเขา) + ความแรงแสงอาทิตย์ + เวลาอาทิตย์ขึ้น-ตก (ชั่วโมงทศนิยม)
  scene: SceneView;
  setScene: (v: Partial<SceneView>) => void;
  setTrKva: (k: MeterKey, kva: number | undefined) => void;
  // ชื่อ/รายละเอียดอาคาร (id อาคารใน lib/factoryBuildings) — แก้เฉพาะข้อความที่แสดง ไม่เปลี่ยนโมเดล 3 มิติ
  buildings: Record<string, BuildingText>;
  setBuilding: (id: string, text: BuildingText) => void;
  setAlarms: (on: boolean) => void;
  setAlarm: (k: MeterKey, on: boolean) => void;
  setAllAlarm: (keys: MeterKey[], on: boolean) => void;
  setEnabled: (k: MeterKey, on: boolean) => void;
  setAllEnabled: (keys: MeterKey[], on: boolean) => void;
  setField: (k: MeterKey, f: DetailId, on: boolean) => void;
  setAllFields: (k: MeterKey, fields: DetailId[], on: boolean) => void;
  // รายการช่องรายละเอียดที่ super admin เพิ่ม/ลบ (key หลัก) — admin ทั่วไปเปิด/ปิด/ตั้งชื่อได้อย่างเดียว ; backend ตรวจสิทธิ์ซ้ำ
  extraFields: Partial<Record<MeterKey, ExtraField[]>>;
  removedFields: Partial<Record<MeterKey, DetailId[]>>; // ช่องตั้งต้นที่ลบออกจากรายการ
  addFields: (k: MeterKey, fields: ExtraField[]) => void;
  removeField: (k: MeterKey, id: DetailId) => void;
  restoreField: (k: MeterKey, id: DetailId) => void;
  reset: () => void;
}

const without = <T>(a: T[], x: T) => a.filter((y) => y !== x);
export const NAME_MAX = 80;
/** ชื่อที่ตั้งเอง: ตัดช่องว่างหัวท้าย จำกัดความยาว ('' = ใช้ชื่อตั้งต้น) */
export const DETAIL_MAX = 500;
export const cleanName = (v: unknown, max = NAME_MAX): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const KVA_MIN = 1;
export const KVA_MAX = 100_000;
/** ขนาดหม้อแปลงที่ใช้ได้ (kVA) — ไม่ถูกต้อง = undefined */
export const cleanKva = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= KVA_MIN && n <= KVA_MAX ? Math.round(n * 10) / 10 : undefined;
};

/** ชื่อสองภาษา (ตั้งเฉพาะภาษาที่ต้องการได้) */
export type LocName = { th?: string; en?: string };
/**
 * ทำความสะอาดชื่อสองภาษา — คืน undefined เมื่อไม่ได้ตั้งทั้งสองภาษา
 * ค่าเดิมที่เป็นข้อความเดียว (รุ่นก่อนแยกภาษา ใช้ทุกภาษา) → ใช้เป็นทั้งไทยและอังกฤษ
 */
export function cleanLocName(v: unknown, max = NAME_MAX): LocName | undefined {
  if (typeof v === 'string') {
    const n = cleanName(v, max);
    return n ? { th: n, en: n } : undefined;
  }
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const out: LocName = {};
  const th = cleanName(o.th, max),
    en = cleanName(o.en, max);
  if (th) out.th = th;
  if (en) out.en = en;
  return th || en ? out : undefined;
}
/** ข้อความอาคารที่ตั้งเอง */
/** ขนาดอาคารที่แสดง (ม. / จำนวนชั้น) — ใช้แสดงผลเท่านั้น โมเดล 3 มิติคงขนาดเดิม */
export type BuildingSize = { w?: number; l?: number; h?: number; fl?: number };
export const BUILDING_SIZE_LIMIT = { w: [0.1, 2000], l: [0.1, 2000], h: [0.1, 1000], fl: [1, 200] } as const;
/** ค่าขนาดที่ใช้ได้ — ไม่ถูกต้อง = undefined (ชั้น = จำนวนเต็ม, ม. = ทศนิยม 2 ตำแหน่ง) */
export const cleanSizeValue = (key: keyof BuildingSize, v: unknown): number | undefined => {
  const n = typeof v === 'string' ? (v.trim() === '' ? NaN : Number(v)) : v;
  const [min, max] = BUILDING_SIZE_LIMIT[key];
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) return undefined;
  if (key === 'fl') return Number.isInteger(n) ? n : undefined;
  return Math.round(n * 100) / 100;
};
export function cleanBuildingSize(v: unknown): BuildingSize | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const out: BuildingSize = {};
  for (const k of ['w', 'l', 'h', 'fl'] as const) {
    const n = cleanSizeValue(k, o[k]);
    if (n !== undefined) out[k] = n;
  }
  return Object.keys(out).length ? out : undefined;
}
export type BuildingText = { name?: LocName; detail?: LocName; size?: BuildingSize };
export function cleanBuildingText(v: unknown): BuildingText | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const out: BuildingText = {};
  const name = cleanLocName(o.name),
    detail = cleanLocName(o.detail, DETAIL_MAX),
    size = cleanBuildingSize(o.size);
  if (name) out.name = name;
  if (detail) out.detail = detail;
  if (size) out.size = size;
  return name || detail || size ? out : undefined;
}
/** ขนาดอาคารที่แสดง: ค่าที่ตั้งเอง (ถ้ามี) ไม่เช่นนั้นใช้ขนาดของโมเดล · gfa = พื้นที่ใช้สอยรวม (กว้าง × ยาว × ชั้น) */
export function buildingDims(b: FactoryBuilding, text?: BuildingText) {
  const s = text?.size ?? {};
  const w = s.w ?? b.w,
    l = s.l ?? b.l,
    h = s.h ?? b.h,
    fl = s.fl ?? b.fl;
  return { w, l, h, fl, gfa: Math.round(w * l * fl * 100) / 100, custom: !!text?.size };
}
/** ชื่อที่ตั้งเองของภาษาปัจจุบัน (ไม่มี = undefined → ใช้ชื่อตั้งต้น) */
export const EXTRA_MAX = 64; // ช่องที่เพิ่มได้ต่อจุด
const METRIC_KEY = /^[A-Za-z0-9_.-]{1,64}$/;
const UNIT_MAX = 16;
/** ช่องที่เพิ่มเอง — ตรวจชนิดเมื่อมาจาก backend (ไม่ถูกต้อง = undefined) */
export function cleanExtraField(v: unknown): ExtraField | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const metric = typeof o.metric === 'string' ? o.metric.trim() : '';
  if (!METRIC_KEY.test(metric)) return undefined;
  const th = cleanName(o.th) || cleanName(o.en) || metric;
  const en = cleanName(o.en) || cleanName(o.th) || metric;
  const dpN = typeof o.dp === 'number' ? o.dp : Number(o.dp);
  const dp = Number.isInteger(dpN) && dpN >= 0 && dpN <= 6 ? dpN : 2;
  return { id: extraFieldId(metric), metric, th, en, u: cleanName(o.u, UNIT_MAX), dp };
}
/** สิทธิ์เพิ่ม/ลบรายการ = super admin (หรือสิทธิ์ทั้งหมด '*') — ตรงกับ backend */
export const isSuperAdminRole = (role: string | null | undefined, permissions: string[] = []) =>
  (role ?? '').toLowerCase() === 'super admin' || permissions.includes('*');
export const useIsSuperAdmin = () => useAuthStore((s) => isSuperAdminRole(s.role, s.permissions ?? []));

export const locNameOf = (n: LocName | string | undefined, lang: string | undefined): string | undefined => {
  if (!n) return undefined;
  if (typeof n === 'string') return n || undefined; // สำเนาเก่าในเบราว์เซอร์
  return (lang?.startsWith('th') ? n.th : n.en) || undefined;
};

export const FACTORY_SETTINGS_STORAGE_KEY = 'factory-sensor-settings';
/** ตำแหน่งกล้อง p + จุดที่มอง t (เมตร) — ตรงกับ CamPose ของ lib/factoryScene3d */
export type CamPose = { p: [number, number, number]; t: [number, number, number] };
const CAM_LIMIT = 5000;
/** มุมกล้องที่ใช้ได้ (ตัวเลข 3 ค่า × 2 อยู่ในขอบเขตฉาก, กล้องไม่ทับจุดที่มอง) — ไม่ถูกต้อง = null */
export function cleanCamPose(v: unknown): CamPose | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const vec = (a: unknown) => (Array.isArray(a) && a.length === 3 && a.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= CAM_LIMIT) ? (a.map((n) => Math.round(n * 100) / 100) as [number, number, number]) : null);
  const p = vec(o.p), t = vec(o.t);
  if (!p || !t || Math.hypot(p[0] - t[0], p[1] - t[1], p[2] - t[2]) < 1) return null;
  return { p, t };
}
export type SceneTone = 'soft' | 'standard' | 'vivid' | 'custom';
/** โทนสีฉาก: sat = ความอิ่มสี, contrast = คอนทราสต์ (S-curve), exposure = ความสว่าง ; 'custom' ใช้ค่า toneSat/toneContrast/toneExposure */
export type SceneView = {
  landscape: 'city' | 'nature' | 'factory' | 'mixed';
  sun: number;
  sunrise: number;
  sunset: number;
  rotate: number;
  tone: SceneTone;
  toneSat: number;
  toneContrast: number;
  toneExposure: number;
};
export const TONE_PRESETS: Record<Exclude<SceneTone, 'custom'>, { sat: number; contrast: number; exposure: number }> = {
  soft: { sat: 0.95, contrast: 0, exposure: 1.05 },
  standard: { sat: 1.08, contrast: 0.08, exposure: 1.12 },
  vivid: { sat: 1.22, contrast: 0.18, exposure: 1.15 },
};
/** ค่าโทนสีที่ใช้จริงตามตัวเลือก */
export function sceneToneOf(v: SceneView): { sat: number; contrast: number; exposure: number } {
  return v.tone === 'custom' ? { sat: v.toneSat, contrast: v.toneContrast, exposure: v.toneExposure } : TONE_PRESETS[v.tone];
}
export const DEFAULT_SCENE_VIEW: SceneView = { landscape: 'city', sun: 1, sunrise: 6.25, sunset: 17.72, rotate: 1, tone: 'vivid', toneSat: 1.22, toneContrast: 0.18, toneExposure: 1.15 };
const clampN = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 100) / 100)) : d);
/** ตรวจค่ามุมมองฉาก — ค่าผิด/ไม่มี = ค่าตั้งต้น ; ช่วงอาทิตย์ขึ้น-ตกต้องห่างกันอย่างน้อย 6 ชม. */
export function cleanSceneView(v: unknown): SceneView {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const d = DEFAULT_SCENE_VIEW;
  let sunrise = clampN(o.sunrise, 4, 9, d.sunrise), sunset = clampN(o.sunset, 15, 21, d.sunset);
  if (sunset - sunrise < 6) {
    sunrise = d.sunrise;
    sunset = d.sunset;
  }
  return {
    landscape: o.landscape === 'nature' || o.landscape === 'factory' || o.landscape === 'mixed' ? o.landscape : 'city',
    sun: clampN(o.sun, 0.3, 2, d.sun),
    sunrise,
    sunset,
    rotate: clampN(o.rotate, 0.2, 4, d.rotate),
    tone: o.tone === 'soft' || o.tone === 'standard' || o.tone === 'vivid' || o.tone === 'custom' ? o.tone : d.tone,
    toneSat: clampN(o.toneSat, 0.6, 1.6, d.toneSat),
    toneContrast: clampN(o.toneContrast, 0, 0.5, d.toneContrast),
    toneExposure: clampN(o.toneExposure, 0.7, 1.6, d.toneExposure),
  };
}
export type FactorySettingsData = Pick<
  FactorySensorSettings,
  'disabled' | 'hiddenFields' | 'alarms' | 'alarmOff' | 'detailLinks' | 'names' | 'fieldNames' | 'trKva' | 'buildings' | 'extraFields' | 'removedFields' | 'mainField' | 'overviewCam'
>;

/** เฉพาะข้อมูลที่บันทึก (ไม่รวมฟังก์ชัน) — ตรวจชนิดเมื่อมาจาก backend */
export function pickFactorySettings(input: unknown): FactorySettingsData {
  const s = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  const hidden: Record<string, string[]> = {};
  if (s.hiddenFields && typeof s.hiddenFields === 'object') for (const [k, v] of Object.entries(s.hiddenFields)) hidden[k] = arr(v);
  const links: Record<string, string> = {};
  // รับเฉพาะ path ภายในเว็บ ('/...') หรือ '' (ไม่แสดงปุ่ม)
  if (s.detailLinks && typeof s.detailLinks === 'object')
    for (const [k, v] of Object.entries(s.detailLinks))
      if (typeof v === 'string' && (v === '' || (v.startsWith('/') && !v.startsWith('//')))) links[k] = v;
  const names: Record<string, LocName> = {};
  if (s.names && typeof s.names === 'object')
    for (const [k, v] of Object.entries(s.names)) {
      const n = cleanLocName(v);
      if (n) names[k] = n;
    }
  const fieldNames: Record<string, Record<string, LocName>> = {};
  if (s.fieldNames && typeof s.fieldNames === 'object')
    for (const [k, v] of Object.entries(s.fieldNames)) {
      if (!v || typeof v !== 'object') continue;
      const m: Record<string, LocName> = {};
      for (const [f, n] of Object.entries(v)) {
        const c = cleanLocName(n);
        if (c) m[f] = c;
      }
      if (Object.keys(m).length) fieldNames[k] = m;
    }
  const trKva: Record<string, number> = {};
  if (s.trKva && typeof s.trKva === 'object')
    for (const [k, v] of Object.entries(s.trKva)) {
      const n = cleanKva(v);
      if (n !== undefined) trKva[k] = n;
    }
  const buildings: Record<string, BuildingText> = {};
  if (s.buildings && typeof s.buildings === 'object')
    for (const [k, v] of Object.entries(s.buildings)) {
      const b = cleanBuildingText(v);
      if (b) buildings[k] = b;
    }
  const extraFields: Record<string, ExtraField[]> = {};
  if (s.extraFields && typeof s.extraFields === 'object')
    for (const [k, v] of Object.entries(s.extraFields)) {
      if (!Array.isArray(v)) continue;
      const list: ExtraField[] = [];
      for (const x of v) {
        const c = cleanExtraField(x);
        if (c && !list.some((y) => y.id === c.id) && list.length < EXTRA_MAX) list.push(c);
      }
      if (list.length) extraFields[k] = list;
    }
  const mainField: Record<string, string> = {};
  if (s.mainField && typeof s.mainField === 'object')
    for (const [k, v] of Object.entries(s.mainField)) if (typeof v === 'string' && v && v.length <= 80) mainField[k] = v;
  const removedFields: Record<string, string[]> = {};
  if (s.removedFields && typeof s.removedFields === 'object')
    for (const [k, v] of Object.entries(s.removedFields)) {
      const a = arr(v);
      if (a.length) removedFields[k] = a;
    }
  return {
    extraFields: extraFields as FactorySettingsData['extraFields'],
    mainField: mainField as FactorySettingsData['mainField'],
    overviewCam: cleanCamPose(s.overviewCam),
    removedFields: removedFields as FactorySettingsData['removedFields'],
    disabled: arr(s.disabled) as MeterKey[],
    hiddenFields: hidden as FactorySettingsData['hiddenFields'],
    alarms: typeof s.alarms === 'boolean' ? s.alarms : true,
    alarmOff: arr(s.alarmOff) as MeterKey[],
    detailLinks: links as FactorySettingsData['detailLinks'],
    names: names as FactorySettingsData['names'],
    fieldNames: fieldNames as FactorySettingsData['fieldNames'],
    trKva: trKva as FactorySettingsData['trKva'],
    buildings,
  };
}

export const useFactorySensorSettings = create<FactorySensorSettings>()(
  persist(
    (set) => ({
      disabled: [],
      hiddenFields: {},
      alarms: true,
      alarmOff: [],
      detailLinks: {},
      setDetailLink: (k, path) =>
        set((s) => {
          const next = { ...s.detailLinks };
          if (path === undefined) delete next[k];
          else next[k] = path;
          return { detailLinks: next };
        }),
      names: {},
      fieldNames: {},
      setNames: (k, name, fields) =>
        set((s) => {
          const names = { ...s.names };
          const n = cleanLocName(name);
          if (n) names[k] = n;
          else delete names[k];
          const f: Partial<Record<DetailId, LocName>> = {};
          for (const [id, v] of Object.entries(fields)) {
            const c = cleanLocName(v);
            if (c) f[id as DetailId] = c;
          }
          const fieldNames = { ...s.fieldNames };
          if (Object.keys(f).length) fieldNames[k] = f;
          else delete fieldNames[k];
          return { names, fieldNames };
        }),
      overviewCam: null,
      setOverviewCam: (v) => set({ overviewCam: cleanCamPose(v) }),
      scene: DEFAULT_SCENE_VIEW,
      setScene: (v) => set((st) => ({ scene: cleanSceneView({ ...st.scene, ...v }) })),
      mainField: {},
      setMainField: (k, id) =>
        set((s) => {
          const next = { ...s.mainField };
          if (id === undefined) delete next[k];
          else next[k] = id;
          return { mainField: next };
        }),
      trKva: {},
      setTrKva: (k, kva) =>
        set((s) => {
          const next = { ...s.trKva };
          const n = cleanKva(kva);
          if (n === undefined) delete next[k];
          else next[k] = n;
          return { trKva: next };
        }),
      buildings: {},
      setBuilding: (id, text) =>
        set((s) => {
          const next = { ...s.buildings };
          const b = cleanBuildingText(text);
          if (b) next[id] = b;
          else delete next[id];
          return { buildings: next };
        }),
      setAlarms: (on) => set({ alarms: on }),
      setAlarm: (k, on) => set((s) => ({ alarmOff: on ? without(s.alarmOff, k) : [...without(s.alarmOff, k), k] })),
      setAllAlarm: (keys, on) =>
        set((s) => ({ alarmOff: on ? s.alarmOff.filter((k) => !keys.includes(k)) : [...new Set([...s.alarmOff, ...keys])] })),
      setEnabled: (k, on) => set((s) => ({ disabled: on ? without(s.disabled, k) : [...without(s.disabled, k), k] })),
      setAllEnabled: (keys, on) =>
        set((s) => ({ disabled: on ? s.disabled.filter((k) => !keys.includes(k)) : [...new Set([...s.disabled, ...keys])] })),
      setField: (k, f, on) =>
        set((s) => {
          const cur = hiddenOf(s.hiddenFields, k);
          return { hiddenFields: { ...s.hiddenFields, [k]: on ? without(cur, f) : [...without(cur, f), f] } };
        }),
      setAllFields: (k, fields, on) => set((s) => ({ hiddenFields: { ...s.hiddenFields, [k]: on ? [] : [...fields] } })),
      extraFields: {},
      removedFields: {},
      addFields: (k, fields) =>
        set((s) => {
          const cur = s.extraFields[k] ?? [];
          const add = fields.map(cleanExtraField).filter((x): x is ExtraField => !!x && !cur.some((y) => y.id === x.id));
          const list = [...cur, ...add].slice(0, EXTRA_MAX);
          // ช่องที่เพิ่มแสดงทันที (เอาออกจากรายการที่ซ่อน ถ้าเคยซ่อนไว้)
          const hidden = s.hiddenFields[k];
          return {
            extraFields: { ...s.extraFields, [k]: list },
            ...(hidden ? { hiddenFields: { ...s.hiddenFields, [k]: hidden.filter((id) => !add.some((x) => x.id === id)) } } : {}),
          };
        }),
      removeField: (k, id) =>
        set((s) => {
          if (id.startsWith('x:')) {
            const extraFields = { ...s.extraFields };
            const list = (extraFields[k] ?? []).filter((x) => x.id !== id);
            if (list.length) extraFields[k] = list;
            else delete extraFields[k];
            // ชื่อที่ตั้งเองของช่องที่ลบ → ลบด้วย
            const fieldNames = { ...s.fieldNames };
            if (fieldNames[k]?.[id]) {
              const m = { ...fieldNames[k] };
              delete m[id];
              if (Object.keys(m).length) fieldNames[k] = m;
              else delete fieldNames[k];
            }
            // ช่องที่ลบเป็นค่าหลักอยู่ → กลับไปใช้ค่าหลักตั้งต้น
            const mainField = { ...s.mainField };
            if (mainField[k] === id) delete mainField[k];
            return { extraFields, fieldNames, mainField };
          }
          const mainField = { ...s.mainField };
          if (mainField[k] === id) delete mainField[k];
          return { removedFields: { ...s.removedFields, [k]: [...without(s.removedFields[k] ?? [], id), id] }, mainField };
        }),
      restoreField: (k, id) =>
        set((s) => {
          const removedFields = { ...s.removedFields };
          const list = without(removedFields[k] ?? [], id);
          if (list.length) removedFields[k] = list;
          else delete removedFields[k];
          return { removedFields };
        }),
      reset: () => set({ disabled: [], hiddenFields: {}, alarms: true, alarmOff: [], detailLinks: {} }), // ชื่อที่ตั้งเองไม่ถูกล้าง (คืนค่าได้ในหน้าต่างแก้ไขชื่อของแต่ละจุด)
    }),
    {
      name: FACTORY_SETTINGS_STORAGE_KEY,
      // มุมมองฉาก 3 มิติ (scene) เป็นค่าส่วนตัวของแต่ละผู้ใช้ — ไม่เก็บรวมในค่าส่วนกลาง (lib/sharedSettings.ts โหลด/บันทึกแยกตามผู้ใช้)
      partialize: (s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'scene')) as Partial<FactorySensorSettings>,
    }
  )
);

/** admin = role admin / super admin */
export const isAdminRole = (role: string | null | undefined) => role === 'admin' || role === 'super admin';
