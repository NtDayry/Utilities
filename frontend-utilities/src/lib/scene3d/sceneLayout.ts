/**
 * ข้อมูลฉากแบบ JSON (ระยะที่ 2): เก็บเฉพาะ "ชื่อโมเดลอ้างอิง + ตำแหน่ง + การหมุน + ขนาด + สี" ไม่เก็บข้อมูล 3D ซ้ำ
 *
 * ตัวอย่าง:
 *   { "version": 1, "items": [
 *       { "id": "k3f9a", "a": "tree_round", "p": [12.5, 0, 40], "r": [0, 35, 0], "s": [1, 1.2, 1], "c": "#5fae3c" },
 *       { "id": "k3f9b", "a": "car_sedan",  "p": [20, 0.12, 51.5], "r": [0, 90, 0] } ] }
 *   a = id ของ asset ในคลัง (assetLibrary.ts) · p = ตำแหน่ง (เมตร) · r = มุมหมุนรอบแกน x/y/z (องศา) · s = ย่อ/ขยาย · c = สีหลัก
 *
 * เก็บในฐานข้อมูลเป็นการตั้งค่าส่วนกลาง key 'scene-layout' (/api/utilities/settings/scene-layout) — ทุกเครื่องเห็นฉากเดียวกัน
 * แก้ได้เฉพาะผู้มีสิทธิ์ factory_layout:settings
 */
import { POINT_ID_RE, SYSTEM_BY_KEY, type SystemKey } from './systems';
import { create } from 'zustand';
import { api, API_URL } from '@/api';

export type Vec3 = [number, number, number];
/** ระบบของแหล่งข้อมูล (ตรงกับ source ของ alarm) */
export type SourceDomain = 'electrical' | 'water' | 'purified' | 'wastewater' | 'chiller' | 'boiler' | 'solar';
const SOURCE_DOMAIN_IDS: SourceDomain[] = ['electrical', 'water', 'purified', 'wastewater', 'chiller', 'boiler', 'solar'];
/** แหล่งข้อมูลสดของชิ้น (lib/placedPoints.ts) */
export interface ItemSource {
  d: SourceDomain;
  /** id ของจุด/ระบบน้ำในฐานข้อมูล ('pw' = ระบบน้ำบริสุทธิ์) */
  id: string;
  /** ค่าหลัก (metric) ที่แสดงบนป้าย */
  m: string;
  /** ค่าอื่นที่แสดงในกล่องข้อมูล */
  f?: string[];
  /** false = ไม่แสดง alarm ของจุดนี้บนผัง */
  al?: false;
}
export const MAX_SOURCE_FIELDS = 24;
export interface LayoutItem {
  id: string;
  /** asset id */
  a: string;
  p: Vec3;
  /** องศา (ค่าตั้งต้น 0,0,0) */
  r?: Vec3;
  /** ค่าตั้งต้น 1,1,1 */
  s?: Vec3;
  /** สีหลัก '#rrggbb' (เฉพาะ asset ที่ปรับสีได้) */
  c?: string;
  /** ป้ายชื่อ (ไม่บังคับ) */
  n?: string;
  /** ระบบที่ชิ้นนี้สังกัด (systems.ts) → สัญลักษณ์ลอยเหนือชิ้น */
  sys?: SystemKey;
  /** ไอดีจุด — ไม่ซ้ำกันทั้ง layout */
  pid?: string;
  /** แหล่งข้อมูลสด → ป้ายค่า / alarm / กล่องข้อมูลบนผัง 3D */
  src?: ItemSource;
}
/** การย้ายชิ้นอาคาร/จุดของโรงงานเดิม: p = ระยะเลื่อนจากตำแหน่งเดิม (เมตร), r = หมุนรอบแกนตั้ง (องศา), h = ซ่อน */
export interface PieceMove {
  p?: Vec3;
  r?: number;
  h?: boolean;
}
/** กำแพงล้อมรอบโรงงาน: ขยับแนว (เมตร, + = ขยายออก), ความสูง, ลวดหนาม, ซ่อนบางด้าน */
export interface WallCfg {
  left?: number;
  right?: number;
  back?: number;
  h?: number;
  wire?: boolean;
  hide?: { front?: boolean; left?: boolean; back?: boolean; right?: boolean };
}
export interface SceneLayout {
  version: 1;
  items: LayoutItem[];
  /** id ชิ้น (อาคาร wh/fac/b5/b4/b1, จุด o_*) → การย้าย */
  pieces?: Record<string, PieceMove>;
  wall?: WallCfg;
}

export function cleanWall(raw: unknown): WallCfg | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>, w: WallCfg = {};
  const n = (v: unknown, lo: number, hi: number) => {
    const x = Math.round(fin(v, 0) * 100) / 100;
    return Math.min(hi, Math.max(lo, x));
  };
  for (const k of ['left', 'right', 'back'] as const) {
    const v = n(o[k], -60, 200);
    if (v) w[k] = v;
  }
  const h = n(o.h, 0, 6);
  if (h && h !== 1.8) w.h = Math.max(0.6, h);
  if (o.wire === false) w.wire = false;
  const hd = o.hide && typeof o.hide === 'object' ? (o.hide as Record<string, unknown>) : {};
  const hide: NonNullable<WallCfg['hide']> = {};
  for (const k of ['front', 'left', 'back', 'right'] as const) if (hd[k] === true) hide[k] = true;
  if (Object.keys(hide).length) w.hide = hide;
  return Object.keys(w).length ? w : undefined;
}

export const LAYOUT_KEY = 'scene-layout';
export const MAX_ITEMS = 4000;
export const emptyLayout = (): SceneLayout => ({ version: 1, items: [] });

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const fin = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const vec = (v: unknown, d: number): Vec3 => {
  const a = Array.isArray(v) ? v : [];
  return [r3(fin(a[0], d)), r3(fin(a[1], d)), r3(fin(a[2], d))];
};

export function newItemId(): string {
  return Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 6);
}

const METRIC_RE = /^[\w.:-]{1,64}$/;
function cleanSource(raw: unknown): ItemSource | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const d = SOURCE_DOMAIN_IDS.find((x) => x === o.d);
  if (!d || typeof o.id !== 'string' || !o.id || o.id.length > 64 || typeof o.m !== 'string' || !METRIC_RE.test(o.m)) return undefined;
  const src: ItemSource = { d, id: o.id, m: o.m };
  const f = Array.isArray(o.f) ? [...new Set(o.f.filter((x): x is string => typeof x === 'string' && METRIC_RE.test(x)))].slice(0, MAX_SOURCE_FIELDS) : [];
  if (f.length) src.f = f;
  if (o.al === false) src.al = false;
  return src;
}

/** ตรวจ/ทำความสะอาดข้อมูลจาก JSON (ฐานข้อมูล หรือไฟล์ที่นำเข้า) */
export function cleanLayout(raw: unknown): SceneLayout {
  const src = (raw && typeof raw === 'object' ? (raw as { items?: unknown }).items : null) as unknown[] | null;
  const pieces = cleanPieces(raw && typeof raw === 'object' ? (raw as { pieces?: unknown }).pieces : null);
  const wall = cleanWall(raw && typeof raw === 'object' ? (raw as { wall?: unknown }).wall : null);
  const extra = (l: SceneLayout): SceneLayout => {
    if (pieces) l.pieces = pieces;
    if (wall) l.wall = wall;
    return l;
  };
  if (!Array.isArray(src)) return extra(emptyLayout());
  const seen = new Set<string>(), pids = new Set<string>();
  const items: LayoutItem[] = [];
  for (const x of src.slice(0, MAX_ITEMS)) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    if (typeof o.a !== 'string' || !o.a) continue;
    let id = typeof o.id === 'string' && o.id ? o.id.slice(0, 24) : newItemId();
    while (seen.has(id)) id = newItemId();
    seen.add(id);
    const it: LayoutItem = { id, a: o.a.slice(0, 64), p: vec(o.p, 0) };
    const r = vec(o.r, 0);
    if (r.some((v) => v !== 0)) it.r = [r3(r[0] % 360), r3(r[1] % 360), r3(r[2] % 360)];
    const s = vec(o.s, 1).map((v) => Math.min(50, Math.max(0.05, v))) as Vec3;
    if (s.some((v) => v !== 1)) it.s = s;
    if (typeof o.c === 'string' && /^#[0-9a-f]{6}$/i.test(o.c)) it.c = o.c.toLowerCase();
    if (typeof o.n === 'string' && o.n.trim()) it.n = o.n.trim().slice(0, 60);
    if (typeof o.sys === 'string' && SYSTEM_BY_KEY[o.sys]) it.sys = o.sys as SystemKey;
    if (typeof o.pid === 'string' && POINT_ID_RE.test(o.pid.trim()) && !pids.has(o.pid.trim())) pids.add((it.pid = o.pid.trim()));
    const from = cleanSource(o.src);
    if (from) it.src = from;
    items.push(it);
  }
  return extra({ version: 1, items });
}

function cleanPieces(raw: unknown): Record<string, PieceMove> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, PieceMove> = {};
  for (const [id, v] of Object.entries(raw as Record<string, unknown>).slice(0, 200)) {
    if (!/^[a-z0-9_]{1,32}$/i.test(id) || !v || typeof v !== 'object') continue;
    const o = v as Record<string, unknown>;
    const m: PieceMove = {};
    const p = vec(o.p, 0);
    if (p.some((x) => x !== 0)) m.p = p;
    const r = r3(fin(o.r, 0) % 360);
    if (r) m.r = r;
    if (o.h === true) m.h = true;
    if (m.p || m.r || m.h) out[id] = m;
  }
  return Object.keys(out).length ? out : undefined;
}

// ---------------- ค่าเริ่มต้น (ปุ่ม "คืนค่าเริ่มต้น" ในเครื่องมือจัดวาง) ----------------
const DEFAULT_URL = () => `${API_URL.UTILITIES}/settings/${LAYOUT_KEY}-default`;

/** ฉากค่าเริ่มต้นที่เก็บไว้ ; null = ยังไม่เคยตั้ง (ใช้โรงงานตามแบบเดิม) */
export async function loadDefaultLayout(): Promise<SceneLayout | null> {
  try {
    const r = await api.get(DEFAULT_URL(), { _skipAuthRedirect: true } as object);
    return cleanLayout(r.data);
  } catch (e: unknown) {
    if ((e as { response?: { status?: number } })?.response?.status === 404) return null;
    throw e;
  }
}
export const saveDefaultLayout = (l: SceneLayout) => api.put(DEFAULT_URL(), cleanLayout(l));

// ---------------- store ----------------
interface LayoutState {
  /** ฉากที่แสดงอยู่ (รวมการแก้ไขที่ยังไม่บันทึก) */
  layout: SceneLayout;
  /** ฉากที่บันทึกในฐานข้อมูลล่าสุด */
  saved: SceneLayout;
  loaded: boolean;
  loading: boolean;
  saving: boolean;
  error: string | null;
  dirty: boolean;
  load: (force?: boolean) => Promise<void>;
  /** แก้ไขฉาก (ยังไม่บันทึก) */
  setItems: (items: LayoutItem[]) => void;
  /** ย้าย/ซ่อนชิ้นอาคารเดิม (null = กลับตำแหน่งเดิม) — ยังไม่บันทึก */
  setPiece: (id: string, m: PieceMove | null) => void;
  setAll: (l: SceneLayout) => void;
  setWall: (w: WallCfg | null) => void;
  save: () => Promise<boolean>;
  revert: () => void;
}

const SETTINGS = () => `${API_URL.UTILITIES}/settings/${LAYOUT_KEY}`;

export const useSceneLayout = create<LayoutState>()((set, get) => ({
  layout: emptyLayout(),
  saved: emptyLayout(),
  loaded: false,
  loading: false,
  saving: false,
  error: null,
  dirty: false,
  load: async (force = false) => {
    const st = get();
    if (st.loading || (st.loaded && !force)) return;
    set({ loading: true, error: null });
    try {
      const r = await api.get(SETTINGS(), { _skipAuthRedirect: true } as object);
      const l = cleanLayout(r.data);
      set({ layout: l, saved: l, loaded: true, loading: false, dirty: false });
    } catch (e: unknown) {
      const status = (e as { response?: { status?: number } })?.response?.status;
      if (status === 404) set({ layout: emptyLayout(), saved: emptyLayout(), loaded: true, loading: false, dirty: false }); // ยังไม่เคยบันทึก
      else set({ loading: false, error: e instanceof Error ? e.message : String(e) });
    }
  },
  setItems: (items) => set((s) => ({ layout: { ...s.layout, items }, dirty: true })),
  setPiece: (id, m) =>
    set((s) => {
      const pieces = { ...(s.layout.pieces || {}) };
      const c = m ? cleanPieces({ [id]: m })?.[id] : undefined;
      if (c) pieces[id] = c;
      else delete pieces[id];
      return { layout: { ...s.layout, pieces: Object.keys(pieces).length ? pieces : undefined }, dirty: true };
    }),
  setAll: (l) => set({ layout: l, dirty: true }),
  setWall: (w) =>
    set((s) => {
      const wall = w ? cleanWall(w) : undefined;
      const l: SceneLayout = { ...s.layout };
      if (wall) l.wall = wall;
      else delete l.wall;
      return { layout: l, dirty: true };
    }),
  save: async () => {
    const l = cleanLayout(get().layout);
    set({ saving: true, error: null });
    try {
      await api.put(SETTINGS(), l);
      set({ layout: l, saved: l, saving: false, dirty: false });
      return true;
    } catch (e: unknown) {
      const d = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      set({ saving: false, error: d || (e instanceof Error ? e.message : String(e)) });
      return false;
    }
  },
  revert: () => set((s) => ({ layout: s.saved, dirty: false })),
}));
