/**
 * คลัง asset กลางของฉาก 3 มิติ (ระยะที่ 1)
 *
 * แหล่งโมเดล 2 แบบ:
 *  1) ต้นแบบในตัว (builtinAssets.ts) — สร้างด้วยโค้ด
 *  1b) แม่แบบจากผัง 3D โรงงาน (registerSceneAssets — คัดลอกโมเดลอุปกรณ์ในฉากเดิม ลงทะเบียนตอนสร้างฉาก)
 *  1c) ไฟล์ .glb ที่นำเข้าผ่านหน้าเว็บ (เก็บที่ backend: /utilities/settings/scene-models)
 *  2) ไฟล์ .glb / .gltf ใน public/models/ ที่ลงทะเบียนใน public/models/library.json (เช่นโมเดลที่ให้ AI สร้างทีละชิ้น)
 *     รูปแบบ library.json: { "assets": [ { "id": "kiosk", "name": ["ซุ้มขายของ", "Kiosk"], "category": "structure",
 *                                          "file": "kiosk.glb", "scale": 1, "tint": "#2f5fa8", "tintMaterial": "Paint" } ] }
 *
 * ต้นแบบแต่ละชิ้นถูก "แบน" (flatten) เป็นชุด geometry รวมตามวัสดุ (1 ชุด = 1 InstancedMesh ตอนวาง) → วางซ้ำได้หลายพันชิ้น
 * โดยใช้ draw call เท่ากับจำนวนวัสดุของต้นแบบเท่านั้น
 */
import * as THREE from 'three';
import { api, API_URL } from '@/api';
import { BUILTIN_ASSETS, type AssetCategory, type AssetDef } from './builtinAssets';
import type { SystemKey } from './systems';

export type { AssetCategory, AssetDef };

export interface AssetPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** วัสดุสีหลัก → ใช้สีต่อ instance */
  tint: boolean;
  castShadow: boolean;
}
export interface AssetProto {
  def: AssetDef;
  parts: AssetPart[];
  /** กรอบของต้นแบบ (พิกัดของต้นแบบ) */
  box: THREE.Box3;
}

interface ManifestEntry {
  id: string;
  name?: string | [string, string];
  category?: AssetCategory;
  file: string;
  scale?: number;
  tint?: string | number;
  tintMaterial?: string;
  /** วางฐานโมเดลลงพื้น y = 0 (ค่าตั้งต้น true) */
  ground?: boolean;
}

const MODELS_BASE = `${import.meta.env.BASE_URL || '/'}models/`;
let fileDefsP: Promise<AssetDef[]> | null = null;

// ---------- แม่แบบจากผัง 3D โรงงาน ----------
let SCENE_DEFS: AssetDef[] = [];
const listeners = new Set<() => void>();
/** แจ้งเมื่อรายการ asset เปลี่ยน (ลงทะเบียนแม่แบบจากฉาก / นำเข้า / ลบโมเดล) */
export function onAssetsChanged(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
const emit = () => listeners.forEach((f) => f());
/** ลงทะเบียนแม่แบบที่คัดลอกจากโมเดลในผัง 3D โรงงาน (เรียกจาก factoryScene3d ทุกครั้งที่สร้างฉาก) */
export function registerSceneAssets(defs: AssetDef[]) {
  SCENE_DEFS = defs;
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__assetLib = { listAssets, loadProto }; // dev: ตรวจคลังจาก console
  for (const d of defs) {
    // ต้นแบบที่โหลดไม่สำเร็จก่อนลงทะเบียน (null) → ลองใหม่
    if (!protoReady.has(d.id)) protoCache.delete(d.id);
  }
  emit();
}

// ---------- โมเดล .glb ที่นำเข้าผ่านหน้าเว็บ ----------
const MODELS_API = () => `${API_URL.UTILITIES}/settings/scene-models`;
interface UploadEntry {
  id: string;
  name: [string, string];
  scale?: number;
  sys?: SystemKey;
  bytes?: number;
}
let uploadP: Promise<AssetDef[]> | null = null;
let uploadDefs: AssetDef[] = [];
const UPLOAD = new WeakMap<AssetDef, UploadEntry>();
function loadUploadDefs(): Promise<AssetDef[]> {
  if (!uploadP)
    uploadP = api
      .get(MODELS_API(), { _skipAuthRedirect: true } as object)
      .then((r) =>
        (Array.isArray(r.data?.assets) ? (r.data.assets as UploadEntry[]) : [])
          .filter((e) => e && typeof e.id === 'string' && Array.isArray(e.name))
          .map((e) => {
            const def: AssetDef = {
              id: e.id,
              name: e.name,
              category: 'custom',
              sys: e.sys,
              source: 'upload',
              build: () => {
                throw new Error('upload asset: use loadProto()');
              },
            };
            UPLOAD.set(def, e);
            return def;
          }),
      )
      .then((d) => (uploadDefs = d))
      .catch(() => []);
  return uploadP;
}
/** นำเข้าไฟล์ .glb (ต้องมีสิทธิ์ factory_layout:settings) */
export async function uploadModel(file: File, meta: { name: string; nameEn?: string; sys?: SystemKey; scale?: number }): Promise<void> {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('name', meta.name);
  fd.append('name_en', meta.nameEn || '');
  fd.append('sys', meta.sys || '');
  fd.append('scale', String(meta.scale || 1));
  await api.post(MODELS_API(), fd);
  uploadP = null;
  emit();
}
/** ลบโมเดลที่นำเข้า (ชิ้นที่วางไว้แล้วจะหายจากฉาก) */
export async function deleteModel(id: string): Promise<void> {
  await api.delete(`${MODELS_API()}/${id}`);
  uploadP = null;
  protoCache.delete(id);
  protoReady.delete(id);
  gltfCache.delete(id);
  emit();
}

/** ระบบตั้งต้นของ asset (ไม่รอโหลด — ใช้ตอนวางชิ้นใหม่) */
export function assetSys(id: string): SystemKey | undefined {
  return (SCENE_DEFS.find((d) => d.id === id) || BUILTIN_ASSETS.find((d) => d.id === id) || uploadDefs.find((d) => d.id === id))?.sys;
}

/** รายการ asset ทั้งหมด (ในตัว + จากผัง 3D โรงงาน + ที่นำเข้า + จากไฟล์ library.json) */
export async function listAssets(): Promise<AssetDef[]> {
  const [up, files] = await Promise.all([loadUploadDefs(), loadFileDefs()]);
  return [...SCENE_DEFS, ...BUILTIN_ASSETS, ...up, ...files];
}
export function listBuiltinAssets(): AssetDef[] {
  return BUILTIN_ASSETS;
}

function loadFileDefs(): Promise<AssetDef[]> {
  if (!fileDefsP) {
    fileDefsP = fetch(`${MODELS_BASE}library.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : { assets: [] }))
      .then((j: { assets?: ManifestEntry[] }) =>
        (Array.isArray(j?.assets) ? j.assets : [])
          .filter((e) => e && typeof e.id === 'string' && typeof e.file === 'string' && !BUILTIN_ASSETS.some((b) => b.id === e.id))
          .map(fileDef),
      )
      .catch((e) => {
        console.warn('[assetLibrary] models/library.json load failed', e);
        return [];
      });
  }
  return fileDefsP;
}

const gltfCache = new Map<string, Promise<THREE.Object3D>>();
const MANIFEST = new WeakMap<AssetDef, ManifestEntry>();
function fileDef(e: ManifestEntry): AssetDef {
  const name: [string, string] = Array.isArray(e.name) ? e.name : [e.name || e.id, e.name || e.id];
  const tint = e.tint === undefined ? undefined : typeof e.tint === 'number' ? e.tint : parseInt(String(e.tint).replace('#', ''), 16);
  const def: AssetDef = {
    id: e.id,
    name,
    category: e.category || 'custom',
    tint: Number.isFinite(tint) ? tint : undefined,
    file: e.file,
    build: () => {
      throw new Error('file asset: use loadProto()');
    },
  };
  MANIFEST.set(def, e);
  return def;
}

async function loadGltf(def: AssetDef): Promise<THREE.Object3D> {
  const up = UPLOAD.get(def);
  const e: ManifestEntry = MANIFEST.get(def) || { id: def.id, file: '', scale: up?.scale };
  let p = gltfCache.get(def.id);
  if (!p) {
    p = import('three/examples/jsm/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
      const g = up
        ? await new GLTFLoader().parseAsync((await api.get(`${MODELS_API()}/${def.id}.glb`, { responseType: 'arraybuffer' })).data as ArrayBuffer, '')
        : await new GLTFLoader().loadAsync(MODELS_BASE + e.file);
      const root = new THREE.Group();
      const s = g.scene;
      if (e.scale && Number.isFinite(e.scale)) s.scale.setScalar(e.scale);
      root.add(s);
      root.updateMatrixWorld(true);
      if (e.ground !== false) {
        const b = new THREE.Box3().setFromObject(s);
        if (!b.isEmpty()) s.position.y -= b.min.y;
      }
      if (e.tintMaterial)
        s.traverse((o) => {
          const ms = (o as THREE.Mesh).material;
          for (const m of Array.isArray(ms) ? ms : ms ? [ms] : []) if (m.name === e.tintMaterial) m.userData.tint = true;
        });
      s.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      return root;
    });
    p.catch(() => gltfCache.delete(def.id));
    gltfCache.set(def.id, p);
  }
  return p;
}

/** สร้าง Object3D ของต้นแบบ (ใช้แสดงตัวอย่าง / ส่งออก .glb) — สร้างใหม่ทุกครั้ง */
export async function buildAssetObject(def: AssetDef): Promise<THREE.Object3D> {
  if (def.file || def.source === 'upload') return (await loadGltf(def)).clone(true);
  return def.build();
}

const protoCache = new Map<string, Promise<AssetProto | null>>();
const protoReady = new Map<string, AssetProto>();
/** ต้นแบบที่โหลดเสร็จแล้ว (ไม่รอ) */
export function peekProto(id: string): AssetProto | null {
  return protoReady.get(id) ?? null;
}
/** ต้นแบบที่แบนแล้ว (cache ต่อ id) — null = ไม่มี asset นี้ในคลัง */
export function loadProto(id: string): Promise<AssetProto | null> {
  let p = protoCache.get(id);
  if (!p) {
    p = listAssets().then(async (all) => {
      const def = all.find((d) => d.id === id);
      if (!def) return null;
      const pr = flatten(def, def.file || def.source === 'upload' ? await loadGltf(def) : def.build());
      protoReady.set(id, pr);
      return pr;
    });
    p.catch(() => protoCache.delete(id));
    protoCache.set(id, p);
  }
  return p;
}

/** ส่งออกต้นแบบเป็นไฟล์ .glb (เก็บเข้าคลังกลาง / ส่งต่อให้โปรแกรม 3D อื่น) */
export async function exportAssetGlb(def: AssetDef): Promise<Blob> {
  const obj = await buildAssetObject(def);
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
  const out = await new GLTFExporter().parseAsync(obj, { binary: true });
  return new Blob([out as ArrayBuffer], { type: 'model/gltf-binary' });
}

// ---------------- flatten: Object3D → ชุด geometry รวมตามวัสดุ ----------------
const KEEP = ['position', 'normal', 'uv'] as const;

function flatten(def: AssetDef, root: THREE.Object3D): AssetProto {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const byMat = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean }>();
  const m4 = new THREE.Matrix4();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible || (mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
    if ((Array.isArray(mesh.material) ? mesh.material : [mesh.material]).every((m) => !m || m.visible === false)) return;
    m4.multiplyMatrices(rootInv, mesh.matrixWorld);
    let g = mesh.geometry.clone().applyMatrix4(m4);
    if (g.index) g = g.toNonIndexed();
    if (!g.attributes.normal) g.computeVertexNormals();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const ranges = Array.isArray(mesh.material) && g.groups.length ? g.groups : [{ start: 0, count: g.attributes.position.count, materialIndex: 0 }];
    for (const r of ranges) {
      const mat = mats[r.materialIndex ?? 0];
      if (!mat) continue;
      const sub = slice(g, r.start, r.count);
      const e = byMat.get(mat) || { geos: [], cast: false };
      e.geos.push(sub);
      e.cast ||= mesh.castShadow;
      byMat.set(mat, e);
    }
  });
  const parts: AssetPart[] = [];
  const box = new THREE.Box3();
  for (const [mat, { geos, cast }] of byMat) {
    const vc = !!(mat as THREE.MeshStandardMaterial).vertexColors;
    const geometry = merge(geos, vc);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    box.union(geometry.boundingBox!);
    parts.push({ geometry, material: mat, tint: !!mat.userData.tint, castShadow: cast });
  }
  return { def, parts, box };
}

function slice(g: THREE.BufferGeometry, start: number, count: number): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  const n = Math.min(count, g.attributes.position.count - start);
  for (const name of [...KEEP, 'color', 'rm']) {   // rm = ความหยาบ/โลหะต่อจุด (วัสดุรวมของชิ้นจากผังโรงงาน)
    const a = g.attributes[name] as THREE.BufferAttribute | undefined;
    if (!a) continue;
    const arr = new Float32Array(n * a.itemSize);
    for (let i = 0; i < n; i++) for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a.getComponent(start + i, k);
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  return out;
}

function merge(gs: THREE.BufferGeometry[], withColor: boolean): THREE.BufferGeometry {
  const total = gs.reduce((s, g) => s + g.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  const names: string[] = [...KEEP];
  if (withColor) names.push('color');
  if (gs.some((g) => g.attributes.rm)) names.push('rm');
  for (const name of names) {
    const sz = name === 'uv' || name === 'rm' ? 2 : 3;
    const arr = new Float32Array(total * sz);
    if (name === 'color') arr.fill(1);
    let off = 0;
    for (const g of gs) {
      const a = g.attributes[name] as THREE.BufferAttribute | undefined;
      const cnt = g.attributes.position.count;
      if (a && a.itemSize === sz) arr.set(a.array as Float32Array, off);
      else if (a && name === 'color') for (let i = 0; i < cnt; i++) for (let k = 0; k < 3; k++) arr[off + i * 3 + k] = a.getComponent(i, k);
      off += cnt * sz;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, sz));
  }
  return out;
}
