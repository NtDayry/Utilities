/**
 * ชั้นวัตถุที่จัดวางจาก JSON (sceneLayout.ts) — วาดด้วย InstancedMesh (ระยะที่ 3: Instancing)
 *
 * 1 asset ที่วางกี่ชิ้นก็ตาม = InstancedMesh เท่ากับจำนวนวัสดุของต้นแบบ (รถเก๋ง ~8, ต้นไม้ 2)
 * → วางต้นไม้ 2,000 ต้นใช้ 2 draw call ; ย้าย/หมุนชิ้นเดียวแค่แก้ matrix ของ instance นั้น (ไม่สร้าง mesh ใหม่)
 */
import * as THREE from 'three';
import { loadProto, type AssetProto } from './assetLibrary';
import type { LayoutItem, SceneLayout } from './sceneLayout';
import { SYSTEM_BY_KEY } from './systems';
import { paintIcon } from './sceneIcons';

interface Batch {
  proto: AssetProto;
  meshes: THREE.InstancedMesh[];
  ids: string[];
  cap: number;
}
export interface LayoutLayer {
  group: THREE.Group;
  /** วาดตาม layout (โหลดต้นแบบที่ยังไม่มีก่อน) ; คืน asset id ที่ไม่พบในคลัง */
  sync: (layout: SceneLayout) => Promise<string[]>;
  /** อัปเดตตำแหน่ง/หมุน/ขนาด/สีของชิ้นเดียวทันที (ระหว่างลากในเครื่องมือจัดวาง) */
  setItem: (it: LayoutItem) => void;
  /** หาชิ้นที่ raycaster ชี้ */
  pick: (rc: THREE.Raycaster) => { id: string; point: THREE.Vector3 } | null;
  /** กรอบของชิ้น (พิกัดโลก) */
  itemBox: (id: string) => THREE.Box3 | null;
  protoOf: (id: string) => AssetProto | null;
  dispose: () => void;
}

const D2R = Math.PI / 180;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

// ---------- ป้ายสัญลักษณ์ระบบ + ไอดีจุด ลอยเหนือชิ้น ----------
const tagTex = new Map<string, { tex: THREE.CanvasTexture; aspect: number; users: number }>();
function tagKey(it: LayoutItem) {
  return `${it.sys}|${it.pid || ''}|${it.n || ''}`;
}
function makeTagTex(it: LayoutItem) {
  const sys = SYSTEM_BY_KEY[it.sys!];
  const H = 96, pad = 14, R = 34;
  const title = it.pid || sys.en, sub = it.n || '';
  const cv = document.createElement('canvas');
  const cx = cv.getContext('2d')!;
  cx.font = '700 40px system-ui, sans-serif';
  const tw = cx.measureText(title).width;
  cx.font = '500 26px system-ui, sans-serif';
  const sw = sub ? cx.measureText(sub).width : 0;
  const W = Math.ceil(pad + R * 2 + 14 + Math.max(tw, sw) + pad + 4);
  cv.width = W;
  cv.height = H + 18;
  const r = 22;
  cx.fillStyle = 'rgba(255,255,255,0.95)';
  cx.strokeStyle = sys.color;
  cx.lineWidth = 5;
  cx.beginPath();
  cx.roundRect(3, 3, W - 6, H - 6, r);
  cx.fill();
  cx.stroke();
  cx.fillStyle = sys.color; // หางชี้ลงหาชิ้น
  cx.beginPath();
  cx.moveTo(W / 2 - 12, H - 4);
  cx.lineTo(W / 2 + 12, H - 4);
  cx.lineTo(W / 2, H + 16);
  cx.fill();
  // ไอคอนเดียวกับผัง 3D (หมุดวงกลม) — วาดที่ 256×256 แล้วย่อลงช่องซ้ายของป้าย
  const ic = document.createElement('canvas');
  ic.width = ic.height = 256;
  paintIcon(ic.getContext('2d'), 256, 256, sys.icon);
  cx.drawImage(ic, 0, 10, 256, 196, pad - 6, 6, R * 2 + 12, ((R * 2 + 12) * 196) / 256);
  cx.textBaseline = 'middle';
  cx.textAlign = 'left';
  cx.fillStyle = '#111827';
  cx.font = '700 40px system-ui, sans-serif';
  cx.fillText(title, pad + R * 2 + 14, sub ? H / 2 - 14 : H / 2 + 1);
  if (sub) {
    cx.fillStyle = '#4b5563';
    cx.font = '500 26px system-ui, sans-serif';
    cx.fillText(sub, pad + R * 2 + 14, H / 2 + 22);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, aspect: cv.width / cv.height, users: 0 };
}
/** ความสูงป้าย (เมตร) */
const TAG_H = 1.6;

export function itemMatrix(it: LayoutItem, out = new THREE.Matrix4()): THREE.Matrix4 {
  const r = it.r || [0, 0, 0], s = it.s || [1, 1, 1];
  _e.set(r[0] * D2R, r[1] * D2R, r[2] * D2R, 'YXZ');
  return out.compose(_p.set(it.p[0], it.p[1], it.p[2]), _q.setFromEuler(_e), _s.set(s[0], s[1], s[2]));
}

export function createLayoutLayer(opts: { visibleAt?: (x: number, z: number) => boolean; onChange?: () => void } = {}): LayoutLayer {
  const group = new THREE.Group();
  group.name = 'layout-layer';
  const batches = new Map<string, Batch>();
  const index = new Map<string, { b: Batch; i: number; it: LayoutItem }>();
  const tintMats = new WeakMap<THREE.Material, THREE.Material>();
  let ver = 0;
  const tags = new THREE.Group();
  tags.name = 'layout-tags';
  group.add(tags);
  const tagOf = new Map<string, { sp: THREE.Sprite; key: string }>();
  function releaseTex(key: string) {
    const t = tagTex.get(key);
    if (t && --t.users <= 0) {
      t.tex.dispose();
      tagTex.delete(key);
    }
  }
  function dropTag(id: string) {
    const e = tagOf.get(id);
    if (!e) return;
    tags.remove(e.sp);
    (e.sp.material as THREE.SpriteMaterial).dispose();
    releaseTex(e.key);
    tagOf.delete(id);
  }
  /** วาง/อัปเดตป้ายของชิ้น (ต้องรู้กรอบต้นแบบ → ลอยเหนือหลังคาชิ้น) */
  function writeTag(it: LayoutItem, box: THREE.Box3 | null) {
    if (!it.sys || !SYSTEM_BY_KEY[it.sys]) return dropTag(it.id);
    const key = tagKey(it);
    let e = tagOf.get(it.id);
    if (e && e.key !== key) {
      dropTag(it.id);
      e = undefined;
    }
    if (!e) {
      let t = tagTex.get(key);
      if (!t) tagTex.set(key, (t = makeTagTex(it)));
      t.users++;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t.tex, depthTest: false, transparent: true }));
      sp.renderOrder = 20;
      sp.center.set(0.5, 0);
      sp.scale.set(TAG_H * t.aspect, TAG_H, 1);
      sp.userData.layoutTag = it.id;
      tags.add(sp);
      tagOf.set(it.id, (e = { sp, key }));
    }
    const top = box ? box.clone().applyMatrix4(itemMatrix(it, new THREE.Matrix4())).max.y : it.p[1] + 2;
    e.sp.position.set(it.p[0], top + 0.6, it.p[2]);
    e.sp.visible = !opts.visibleAt || opts.visibleAt(it.p[0], it.p[2]);
  }

  const tintOf = (m: THREE.Material) => {
    let t = tintMats.get(m);
    if (!t) {
      t = m.clone();
      (t as THREE.MeshStandardMaterial).color?.set(0xffffff); // สีจริงมาจาก instanceColor
      tintMats.set(m, t);
    }
    return t;
  };

  function writeInstance(b: Batch, i: number, it: LayoutItem) {
    const show = !opts.visibleAt || opts.visibleAt(it.p[0], it.p[2]);
    const m = show ? itemMatrix(it, _m) : ZERO;
    const col = it.c ? _c.set(it.c) : _c.setHex(b.proto.def.tint ?? 0xffffff);
    b.proto.parts.forEach((part, k) => {
      const im = b.meshes[k];
      im.setMatrixAt(i, m);
      if (part.tint) im.setColorAt(i, col);
    });
  }
  function finish(b: Batch) {
    for (const im of b.meshes) {
      im.count = b.ids.length;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.boundingSphere = null;
      im.boundingBox = null;
      if (b.ids.length) im.computeBoundingSphere();
    }
  }
  function disposeBatch(b: Batch) {
    for (const im of b.meshes) {
      group.remove(im);
      im.dispose();
    }
  }

  async function sync(layout: SceneLayout): Promise<string[]> {
    const my = ++ver;
    const by = new Map<string, LayoutItem[]>();
    for (const it of layout.items) {
      const a = by.get(it.a);
      if (a) a.push(it);
      else by.set(it.a, [it]);
    }
    const protos = new Map<string, AssetProto | null>();
    await Promise.all([...by.keys()].map(async (a) => protos.set(a, await loadProto(a).catch(() => null))));
    if (my !== ver) return []; // มีการ sync ใหม่กว่าระหว่างโหลด
    const missing: string[] = [];
    index.clear();
    const live = new Set(layout.items.map((i) => i.id));
    for (const id of [...tagOf.keys()]) if (!live.has(id)) dropTag(id);
    for (const it of layout.items) writeTag(it, protos.get(it.a)?.box ?? null);
    for (const [a, b] of batches)
      if (!by.has(a) || !protos.get(a)) {
        disposeBatch(b);
        batches.delete(a);
      }
    for (const [a, items] of by) {
      const proto = protos.get(a);
      if (!proto) {
        missing.push(a);
        continue;
      }
      let b = batches.get(a);
      if (!b || b.cap < items.length) {
        if (b) disposeBatch(b);
        const cap = Math.max(8, Math.ceil(items.length * 1.5));
        const meshes = proto.parts.map((part) => {
          const im = new THREE.InstancedMesh(part.geometry, part.tint ? tintOf(part.material) : part.material, cap);
          im.castShadow = part.castShadow;
          im.receiveShadow = true;
          im.userData.layoutAsset = a;
          if (part.tint) im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
          group.add(im);
          return im;
        });
        b = { proto, meshes, ids: [], cap };
        batches.set(a, b);
      }
      b.ids = items.map((it) => it.id);
      items.forEach((it, i) => {
        writeInstance(b!, i, it);
        index.set(it.id, { b: b!, i, it });
      });
      finish(b);
    }
    opts.onChange?.();
    return missing;
  }

  function setItem(it: LayoutItem) {
    const e = index.get(it.id);
    if (!e || e.it.a !== it.a) return;
    e.it = it;
    writeInstance(e.b, e.i, it);
    finish(e.b);
    writeTag(it, e.b.proto.box);
  }

  function pick(rc: THREE.Raycaster) {
    const hits = rc.intersectObjects(group.children, false);
    for (const h of hits) {
      const b = batches.get(h.object.userData.layoutAsset);
      if (b && h.instanceId !== undefined && h.instanceId < b.ids.length) return { id: b.ids[h.instanceId], point: h.point };
    }
    return null;
  }

  function itemBox(id: string) {
    const e = index.get(id);
    if (!e) return null;
    return e.b.proto.box.clone().applyMatrix4(itemMatrix(e.it, new THREE.Matrix4()));
  }

  return {
    group,
    sync,
    setItem,
    pick,
    itemBox,
    protoOf: (id) => index.get(id)?.b.proto ?? null,
    dispose: () => {
      ver++;
      for (const b of batches.values()) disposeBatch(b);
      batches.clear();
      index.clear();
      for (const id of [...tagOf.keys()]) dropTag(id);
    },
  };
}
