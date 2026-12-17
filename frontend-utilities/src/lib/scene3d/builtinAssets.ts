/**
 * คลังโมเดลต้นแบบในตัว (สร้างด้วยโค้ด ไม่ต้องโหลดไฟล์) — ระยะที่ 1 ของการแยก "ส่วนสร้างโมเดล" ออกจาก "ส่วนจัดวางฉาก"
 *
 * ต้นแบบแต่ละชิ้นสร้างที่จุดกำเนิด (0,0,0) ฐานวางบนพื้น y = 0 หน่วยเป็นเมตร ด้านหน้าหันไปทาง +X
 * ฉากจะนำต้นแบบไปวางซ้ำตามตำแหน่งใน JSON (ดู sceneLayout.ts) ด้วย InstancedMesh — ไม่สร้าง mesh ซ้ำต่อชิ้น
 *
 * วัสดุที่ตั้ง userData.tint = true คือ "สีหลัก" ของชิ้นนั้น (เช่นสีตัวรถ) ปรับสีได้ต่อชิ้นจากเครื่องมือจัดวาง
 * โมเดลที่ AI สร้าง (.glb) ให้ใส่ไว้ใน public/models/ แล้วลงทะเบียนใน public/models/library.json (ดู assetLibrary.ts)
 */
import * as THREE from 'three';

import type { SystemKey } from './systems';

export type AssetCategory = 'factory' | 'equipment' | 'vehicle' | 'nature' | 'street' | 'structure' | 'prop' | 'custom';

export interface AssetDef {
  id: string;
  /** ชื่อที่แสดง [ไทย, อังกฤษ] */
  name: [string, string];
  category: AssetCategory;
  /** สีหลักตั้งต้นของวัสดุที่ปรับสีได้ (hex) — ไม่มี = ชิ้นนี้ปรับสีไม่ได้ */
  tint?: number;
  /** สร้างโมเดล (เรียกครั้งเดียวต่อฉาก แล้วใช้เป็นต้นแบบของ instance ทั้งหมด) */
  build: () => THREE.Object3D;
  /** ไฟล์ .glb (เฉพาะโมเดลจากคลังไฟล์) */
  file?: string;
  /** ระบบตั้งต้นเมื่อวางชิ้นนี้ (กำหนดสัญลักษณ์/ไอดีจุดให้อัตโนมัติ) */
  sys?: SystemKey;
}

// ---------- วัสดุ (ใช้ร่วมกันเมื่อค่าเหมือนกัน → instance ของหลายต้นแบบรวมวัสดุเดียวกันได้) ----------
const _mc = new Map<string, THREE.MeshStandardMaterial>();
function M(color: number, o: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const k = color + '|' + JSON.stringify(o);
  let m = _mc.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...o });
    _mc.set(k, m);
  }
  return m;
}
/** วัสดุสีหลักของชิ้น (ปรับสีต่อ instance ได้) — แยกต่อต้นแบบ */
function tintM(color: number, o: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...o });
  m.userData.tint = true;
  return m;
}

type Adder = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx?: number, ry?: number, rz?: number) => THREE.Mesh;
function group(): [THREE.Group, Adder] {
  const g = new THREE.Group();
  const add: Adder = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    o.castShadow = true;
    o.receiveShadow = true;
    g.add(o);
    return o;
  };
  return [g, add];
}
const Bx = (a: number, b: number, c: number) => new THREE.BoxGeometry(a, b, c);
const Cy = (rt: number, rb: number, h: number, s = 12) => new THREE.CylinderGeometry(rt, rb, h, s);

// วัสดุทั่วไป
const glassM = () => M(0x1b2733, { metalness: 0.9, roughness: 0.08 });
const tyreM = () => M(0x15171a, { roughness: 0.9 });
const darkM = () => M(0x1a1d22, { roughness: 0.6 });
const chromeM = () => M(0xf2f4f7, { metalness: 0.5, roughness: 0.22 });
const steelM = () => M(0xb8bcc4, { metalness: 0.8, roughness: 0.3 });
const headLM = () => M(0xffffff, { emissive: 0xf2f6ff, emissiveIntensity: 0.6 });
const tailLM = () => M(0xaa1111, { emissive: 0xcc1111, emissiveIntensity: 0.5 });
const concreteM = () => M(0xb9bab6, { roughness: 0.95 });
const trunkM = () => M(0x6b4a32);

// ---------- ยานพาหนะ (รูปทรงเดียวกับรถในฉากเดิม factoryScene3d.ts) ----------
function extrude(pts: [number, number][], depth: number, bevel: boolean) {
  const s = new THREE.Shape();
  pts.forEach((q, i) => (i ? s.lineTo(q[0], q[1]) : s.moveTo(q[0], q[1])));
  return new THREE.ExtrudeGeometry(
    s,
    bevel ? { depth, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 2 } : { depth, bevelEnabled: false },
  ).translate(0, 0, -depth / 2);
}

function buildCar(): THREE.Object3D {
  const [g, add] = group();
  const body = tintM(0xf2f2f2, { metalness: 0.55, roughness: 0.28 });
  add(extrude([[-2.25, 0.3], [-2.25, 0.85], [-1.5, 0.95], [-0.95, 1.42], [0.55, 1.42], [1.25, 0.97], [2.2, 0.85], [2.3, 0.65], [2.3, 0.3]], 1.8, true), body, 0, 0, 0);
  add(extrude([[-1.4, 0.99], [-0.92, 1.38], [0.5, 1.38], [1.12, 0.99]], 1.96, false), glassM(), 0, 0, 0);
  const wh = Cy(0.34, 0.34, 0.24, 20).rotateX(Math.PI / 2), rim = Cy(0.22, 0.22, 0.02, 20).rotateX(Math.PI / 2), hub = Cy(0.19, 0.19, 0.26, 12).rotateX(Math.PI / 2);
  for (const sx of [-1.4, 1.4])
    for (const sz of [-0.86, 0.86]) {
      const s = Math.sign(sz);
      add(wh, tyreM(), sx, 0.34, sz);
      add(rim, steelM(), sx, 0.34, sz + s * 0.125);
      add(hub, darkM(), sx, 0.34, sz);
    }
  for (const s of [-1, 1]) {
    add(Bx(0.14, 0.1, 0.16), body, 0.62, 1.02, s * 1.04);
    add(Bx(4.3, 0.06, 0.012), darkM(), 0, 0.4, s * 0.975);
    for (const dx of [0.25, -0.72]) add(Bx(0.15, 0.03, 0.02), chromeM(), dx, 0.86, s * 0.98);
  }
  add(Bx(0.04, 0.16, 0.92), darkM(), 2.37, 0.58, 0);
  add(Bx(0.1, 0.12, 1.8), darkM(), 2.33, 0.36, 0);
  add(Bx(0.1, 0.12, 1.8), darkM(), -2.28, 0.38, 0);
  const lamp = Bx(0.06, 0.14, 0.34);
  for (const sz of [-0.62, 0.62]) {
    add(lamp, headLM(), 2.36, 0.72, sz);
    add(lamp, tailLM(), -2.32, 0.7, sz * 1.05);
  }
  g.position.y = 0.04;
  return wrap(g);
}

function buildTruck(): THREE.Object3D {
  const [g, add] = group();
  add(Bx(5.65, 2.5, 2.5), M(0xeeeeee, { roughness: 0.5, metalness: 0.2 }), -0.88, 2.13, 0);
  add(Bx(1.7, 2.2, 2.4), tintM(0x2f5fa8, { metalness: 0.5, roughness: 0.3 }), 2.9, 1.68, 0);
  add(Bx(0.05, 0.9, 2), glassM(), 3.78, 2.18, 0);
  add(Bx(1, 0.8, 2.44), glassM(), 2.9, 2.18, 0);
  add(Bx(7.4, 0.3, 2), M(0x23262b, { roughness: 0.8 }), 0, 0.73, 0);
  const wh = Cy(0.5, 0.5, 0.3, 18).rotateX(Math.PI / 2);
  for (const wx of [-2.6, -1.4, 2.9]) for (const wz of [-1.05, 1.05]) add(wh, tyreM(), wx, 0.5, wz);
  for (const lz of [-0.9, 0.9]) add(Bx(0.06, 0.2, 0.3), tailLM(), -3.72, 1.18, lz);
  return wrap(g);
}

function buildMotorbike(): THREE.Object3D {
  const [g, add] = group();
  const paint = tintM(0xcc2222, { metalness: 0.5, roughness: 0.3 }), bm = M(0x2a2d33, { roughness: 0.6, metalness: 0.4 });
  const wh = Cy(0.3, 0.3, 0.1, 16).rotateX(Math.PI / 2);
  add(wh, tyreM(), 0.62, 0.3, 0);
  add(wh, tyreM(), -0.62, 0.3, 0);
  add(Bx(0.9, 0.16, 0.2), bm, -0.05, 0.5, 0);
  add(Bx(0.3, 0.25, 0.2), steelM(), 0, 0.35, 0);
  const tank = add(new THREE.SphereGeometry(0.2, 10, 8), paint, 0.15, 0.72, 0);
  tank.scale.set(1.4, 0.8, 1);
  add(Bx(0.5, 0.1, 0.24), bm, -0.3, 0.7, 0);
  add(Bx(0.35, 0.12, 0.2), paint, -0.62, 0.78, 0, 0, 0, 0.15);
  add(Cy(0.025, 0.025, 0.7, 6), steelM(), 0.56, 0.6, 0, 0, 0, 0.3);
  add(Cy(0.02, 0.02, 0.6, 6).rotateX(Math.PI / 2), bm, 0.5, 0.95, 0);
  add(new THREE.SphereGeometry(0.09, 8, 6), headLM(), 0.6, 0.85, 0);
  return wrap(g);
}

// ---------- ธรรมชาติ ----------
/** พุ่มกลมฟู low-poly (ก้อนกลม 3–4 ก้อนรวมกัน) แบบเดียวกับต้นไม้ในฉากเดิม */
function puff(detail: number) {
  const parts = [[0, 0.12, 0, 1], [0.56, -0.16, 0.28, 0.72], [-0.52, -0.12, -0.32, 0.76], [0.04, -0.22, -0.6, 0.66]].slice(0, detail ? 4 : 3);
  const gs = parts.map(([x, y, z, r]) => new THREE.IcosahedronGeometry(r, detail).translate(x, y, z));
  return mergeSimple(gs);
}
function buildTreeRound(): THREE.Object3D {
  const [g, add] = group();
  add(Cy(0.16, 0.24, 2.6, 6), trunkM(), 0, 1.3, 0);
  const c = add(puff(1), tintM(0x5fae3c, { roughness: 0.88, flatShading: true }), 0, 3.25, 0);
  c.scale.set(1.8, 1.64, 1.8);
  return wrap(g);
}
function buildTreeCone(): THREE.Object3D {
  const [g, add] = group();
  add(Cy(0.14, 0.2, 1.6, 6), trunkM(), 0, 0.8, 0);
  const leaf = tintM(0x2f7a3a, { roughness: 0.9, flatShading: true });
  add(new THREE.ConeGeometry(1.7, 3, 8), leaf, 0, 2.6, 0);
  add(new THREE.ConeGeometry(1.3, 2.4, 8), leaf, 0, 3.9, 0);
  add(new THREE.ConeGeometry(0.85, 1.8, 8), leaf, 0, 5, 0);
  return wrap(g);
}
function buildPalm(): THREE.Object3D {
  const [g, add] = group();
  const tr = M(0x8a6a48, { roughness: 0.95 });
  for (let i = 0; i < 6; i++) add(Cy(0.17 - i * 0.012, 0.2 - i * 0.012, 1.05, 7), tr, Math.sin(i * 0.35) * 0.12 * i * 0.3, 0.5 + i, 0);
  const leaf = tintM(0x4f9a3a, { roughness: 0.85, side: THREE.DoubleSide, flatShading: true });
  const fg = new THREE.ConeGeometry(0.35, 3, 4, 1).rotateZ(-Math.PI / 2).translate(1.5, 0, 0).scale(1, 0.3, 1);
  for (let k = 0; k < 8; k++) add(fg, leaf, 0.18, 6.1, 0, 0, (k * Math.PI * 2) / 8, -0.35);
  add(new THREE.SphereGeometry(0.28, 8, 6), M(0x6b5a2a), 0.18, 6, 0);
  return wrap(g);
}
function buildBush(): THREE.Object3D {
  const [g, add] = group();
  const c = add(puff(1), tintM(0x6dbb45, { roughness: 0.9, flatShading: true }), 0, 0.55, 0);
  c.scale.set(0.9, 0.62, 0.9);
  return wrap(g);
}
function buildFlowerBed(): THREE.Object3D {
  const [g, add] = group();
  add(Bx(3, 0.35, 1.2), concreteM(), 0, 0.175, 0);
  add(Bx(2.8, 0.06, 1), M(0x5a3d2a, { roughness: 1 }), 0, 0.36, 0);
  const fl = tintM(0xf2c230, { roughness: 0.7 }), lf = M(0x4e9e38, { roughness: 0.9, flatShading: true });
  const s = new THREE.IcosahedronGeometry(0.16, 0);
  for (let i = 0; i < 12; i++) {
    const x = -1.2 + (i % 6) * 0.48, z = i < 6 ? -0.25 : 0.25;
    add(s, lf, x, 0.48, z);
    add(new THREE.SphereGeometry(0.07, 6, 4), fl, x + 0.04, 0.62, z);
  }
  return wrap(g);
}

// ---------- ริมถนน ----------
function buildStreetLamp(): THREE.Object3D {
  const [g, add] = group();
  const galv = M(0xa9adb3, { metalness: 0.7, roughness: 0.4 });
  add(Cy(0.3, 0.35, 0.5, 10), concreteM(), 0, 0.25, 0);
  add(Cy(0.07, 0.11, 9, 10), galv, 0, 4.7, 0);
  add(Cy(0.045, 0.045, 2.2, 8).rotateZ(Math.PI / 2), galv, 1.05, 9.05, 0, 0, 0, 0.12);
  add(Bx(0.8, 0.12, 0.34), M(0x5b6068, { metalness: 0.5, roughness: 0.4 }), 2.1, 9.15, 0);
  add(Bx(0.66, 0.03, 0.26), M(0xfff6dc, { emissive: 0xffe9b0, emissiveIntensity: 0.4 }), 2.1, 9.08, 0);
  return wrap(g);
}
function buildPowerPole(): THREE.Object3D {
  const [g, add] = group();
  const con = M(0xc4c2bb, { roughness: 0.95 }), stl = M(0x6d7178, { metalness: 0.6, roughness: 0.5 });
  add(Cy(0.13, 0.2, 12, 10), con, 0, 6, 0);
  add(Bx(0.12, 0.12, 2.6), stl, 0, 11.2, 0);
  add(Bx(0.12, 0.12, 1.8), stl, 0, 10.2, 0);
  const ins = Cy(0.06, 0.06, 0.22, 8);
  for (const z of [-1.15, 0, 1.15]) add(ins, M(0x8a5a3c, { roughness: 0.4 }), 0, 11.37, z);
  for (const z of [-0.8, 0.8]) add(ins, M(0x8a5a3c, { roughness: 0.4 }), 0, 10.37, z);
  return wrap(g);
}
function buildBench(): THREE.Object3D {
  const [g, add] = group();
  const wood = tintM(0x9a6a3c, { roughness: 0.8 }), leg = M(0x34383e, { metalness: 0.5, roughness: 0.5 });
  for (const z of [-0.18, 0, 0.18]) add(Bx(1.8, 0.04, 0.14), wood, 0, 0.45, z);
  for (const y of [0.62, 0.78]) add(Bx(1.8, 0.12, 0.03), wood, 0, y, -0.3);
  for (const x of [-0.75, 0.75]) {
    add(Bx(0.05, 0.45, 0.5), leg, x, 0.225, 0);
    add(Bx(0.05, 0.45, 0.05), leg, x, 0.68, -0.3);
  }
  return wrap(g);
}
function buildCone(): THREE.Object3D {
  const [g, add] = group();
  const or = tintM(0xf06a1a, { roughness: 0.6 });
  add(Bx(0.42, 0.04, 0.42), M(0x222222), 0, 0.02, 0);
  add(new THREE.ConeGeometry(0.16, 0.66, 14), or, 0, 0.37, 0);
  add(Cy(0.105, 0.125, 0.1, 14), M(0xf2f2f2, { roughness: 0.4 }), 0, 0.36, 0);
  return wrap(g);
}
function buildBollard(): THREE.Object3D {
  const [g, add] = group();
  add(Cy(0.1, 0.1, 0.9, 12), tintM(0xf2c230, { roughness: 0.5 }), 0, 0.45, 0);
  add(Cy(0.102, 0.102, 0.12, 12), M(0x222222), 0, 0.75, 0);
  return wrap(g);
}
function buildTrafficSign(): THREE.Object3D {
  const [g, add] = group();
  add(Cy(0.04, 0.04, 2.6, 8), M(0xa9adb3, { metalness: 0.7, roughness: 0.4 }), 0, 1.3, 0);
  add(Cy(0.38, 0.38, 0.03, 24).rotateZ(Math.PI / 2), tintM(0xd22d2d, { roughness: 0.5 }), 0.03, 2.4, 0);
  add(Cy(0.3, 0.3, 0.032, 24).rotateZ(Math.PI / 2), M(0xf4f4f4, { roughness: 0.5 }), 0.035, 2.4, 0);
  return wrap(g);
}
/** ถนนแผ่นสำเร็จรูปยาว 10 × กว้าง 7 ม. พร้อมเส้นประกลาง — วางต่อกันตามแนวถนน (snap ระยะ 10 ม.) */
function buildRoadTile(): THREE.Object3D {
  const [g, add] = group();
  const asp = add(Bx(10, 0.06, 7), M(0x3a3d42, { roughness: 1 }), 0, 0.03, 0);
  asp.castShadow = false;
  const ln = M(0xf2f2f2, { roughness: 0.8 });
  add(Bx(4, 0.01, 0.15), ln, -2.5, 0.065, 0).castShadow = false;
  for (const z of [-3.3, 3.3]) add(Bx(10, 0.01, 0.12), ln, 0, 0.065, z).castShadow = false;
  return wrap(g);
}
function buildFence(): THREE.Object3D {
  const [g, add] = group();
  const p = tintM(0x5d7f5a, { metalness: 0.4, roughness: 0.5 });
  for (const x of [-1.5, 1.5]) add(Cy(0.04, 0.04, 1.9, 8), p, x, 0.95, 0);
  for (const y of [0.15, 1.8]) add(Cy(0.02, 0.02, 3, 6).rotateZ(Math.PI / 2), p, 0, y, 0);
  const mesh = new THREE.MeshStandardMaterial({ color: 0x5d7f5a, metalness: 0.3, roughness: 0.6, transparent: true, opacity: 0.45, side: THREE.DoubleSide });
  add(new THREE.PlaneGeometry(3, 1.65), mesh, 0, 0.975, 0).castShadow = false;
  return wrap(g);
}

// ---------- สิ่งปลูกสร้าง / อุปกรณ์ ----------
function buildContainer(): THREE.Object3D {
  const [g, add] = group();
  const c = tintM(0x2f6ea8, { roughness: 0.6, metalness: 0.3 });
  add(Bx(6.06, 2.59, 2.44), c, 0, 1.295, 0);
  const rib = Bx(0.05, 2.4, 2.46);
  for (let i = 0; i < 16; i++) add(rib, c, -2.8 + i * 0.373, 1.295, 0);
  add(Bx(0.04, 2.5, 2.3), M(0x264f78, { roughness: 0.6, metalness: 0.3 }), 3.04, 1.295, 0);
  return wrap(g);
}
function buildWaterTank(): THREE.Object3D {
  const [g, add] = group();
  add(Cy(1.2, 1.2, 0.3, 24), concreteM(), 0, 0.15, 0);
  add(Cy(1, 1, 2.6, 24), tintM(0x3d74b8, { roughness: 0.5 }), 0, 1.6, 0);
  add(new THREE.SphereGeometry(1, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), tintM(0x3d74b8, { roughness: 0.5 }), 0, 2.9, 0).scale.y = 0.35;
  add(Cy(0.25, 0.25, 0.12, 16), M(0x2a2d33), 0, 3.25, 0);
  return wrap(g);
}
function buildShelter(): THREE.Object3D {
  const [g, add] = group();
  const stl = M(0x8a9099, { metalness: 0.6, roughness: 0.4 });
  for (const x of [-2.8, 2.8]) for (const z of [-1.4, 1.4]) add(Bx(0.12, 2.6, 0.12), stl, x, 1.3, z);
  add(Bx(6.2, 0.08, 3.4), tintM(0x2f5fa8, { metalness: 0.3, roughness: 0.5 }), 0, 2.66, 0, 0.06, 0, 0);
  add(Bx(6, 0.08, 2.9), M(0xa5a8ae, { roughness: 1 }), 0, 0.04, 0).castShadow = false;
  return wrap(g);
}
function buildAcUnit(): THREE.Object3D {
  const [g, add] = group();
  add(Bx(0.9, 0.7, 0.35), tintM(0xe8e8e4, { roughness: 0.6 }), 0, 0.45, 0);
  add(Cy(0.24, 0.24, 0.02, 20).rotateX(Math.PI / 2), M(0x2a2d33), 0.12, 0.45, 0.18);
  for (const x of [-0.35, 0.35]) add(Bx(0.06, 0.1, 0.4), M(0x555b66), x, 0.05, 0);
  return wrap(g);
}

// ---------- อาคารโรงงาน (หลังคา/ผนังเมทัลชีท ขนาดตามจริงโดยประมาณ — ย่อ/ขยายต่อชิ้นได้) ----------
/** หลังคาจั่ว (ปริซึมสามเหลี่ยม) กว้าง w ตามแกน z ยาว L ตามแกน x สูงจั่ว rise */
function gable(w: number, L: number, rise: number) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(0, rise);
  s.lineTo(-w / 2, 0);
  return new THREE.ExtrudeGeometry(s, { depth: L, bevelEnabled: false }).translate(0, 0, -L / 2).rotateY(Math.PI / 2);
}
const metalRoofM = () => M(0x5b7fa6, { metalness: 0.45, roughness: 0.45 });
const doorM = () => M(0x9aa1aa, { metalness: 0.4, roughness: 0.5 });
const baseBlueM = () => M(0x2f5fa8, { roughness: 0.6 });

function buildFactoryHall(): THREE.Object3D {
  const [g, add] = group();
  const L = 40, W = 20, H = 9;
  const wall = tintM(0xe9ecef, { roughness: 0.7 });
  add(Bx(L + 1, 0.3, W + 1), concreteM(), 0, 0.15, 0).castShadow = false;
  add(Bx(L, H, W), wall, 0, 0.3 + H / 2, 0);
  add(Bx(L + 0.04, 1, W + 0.04), baseBlueM(), 0, 0.8, 0);
  add(gable(W + 1.4, L + 1.4, 3), metalRoofM(), 0, H + 0.3, 0);
  for (let x = -L / 2 + 4; x <= L / 2 - 4; x += 6) add(Bx(2.4, 0.5, 1), M(0xc9ced6, { metalness: 0.5, roughness: 0.4 }), x, H + 3.2, 0);
  for (const z of [-1, 1]) add(Bx(L - 4, 1.2, 0.1), glassM(), 0, H - 1.6, z * (W / 2 + 0.03));
  for (const z of [-5, 5]) add(Bx(0.12, 5.5, 5), doorM(), L / 2 + 0.05, 0.3 + 2.75, z);
  add(Bx(1.4, 0.5, 16), M(0x2a2d33), L / 2 + 0.7, 6.3, 0);
  return wrap(g);
}
function buildWarehouse(): THREE.Object3D {
  const [g, add] = group();
  const L = 36, W = 24, H = 8;
  const wall = tintM(0xf1ead8, { roughness: 0.75 });
  add(Bx(L, H, W), wall, 0, H / 2, 0);
  add(Bx(L + 0.04, 1, W + 0.04), M(0x7a8088, { roughness: 0.7 }), 0, 0.5, 0);
  add(gable(W + 1.2, L + 1.2, 2.5), M(0xb8bcc4, { metalness: 0.5, roughness: 0.4 }), 0, H, 0);
  add(Bx(24, 1.2, 3.2), concreteM(), 0, 0.6, W / 2 + 1.6);
  add(Bx(26, 0.15, 4.5), metalRoofM(), 0, 5.6, W / 2 + 2.2, -0.08, 0, 0);
  for (let i = 0; i < 4; i++) {
    const x = -9 + i * 6;
    add(Bx(3.6, 3.6, 0.12), doorM(), x, 1.2 + 1.8, W / 2 + 0.05);
    add(Bx(3.2, 0.5, 0.5), M(0x222222), x, 1.0, W / 2 + 3.3);
  }
  for (const z of [-1, 1]) add(Bx(L - 6, 0.8, 0.1), glassM(), 0, H - 1.2, z * (W / 2 + 0.03));
  return wrap(g);
}
function buildSawtooth(): THREE.Object3D {
  const [g, add] = group();
  const L = 30, W = 24, H = 7, n = 4, tw = W / n, th = 3.2;
  add(Bx(L, H, W), tintM(0xe2e6ea, { roughness: 0.7 }), 0, H / 2, 0);
  add(Bx(L + 0.04, 1, W + 0.04), baseBlueM(), 0, 0.5, 0);
  const s = new THREE.Shape();
  s.moveTo(-W / 2, 0);
  for (let i = 0; i < n; i++) {
    const z0 = -W / 2 + i * tw;
    s.lineTo(z0 + tw, th);
    s.lineTo(z0 + tw, 0);
  }
  s.lineTo(-W / 2, 0);
  const roof = new THREE.ExtrudeGeometry(s, { depth: L, bevelEnabled: false }).translate(0, 0, -L / 2).rotateY(Math.PI / 2);
  add(roof, metalRoofM(), 0, H, 0);
  for (let i = 1; i <= n; i++) add(Bx(L - 1, th - 0.6, 0.08), glassM(), 0, H + (th - 0.6) / 2 + 0.2, -(-W / 2 + i * tw) - 0.06);
  add(Bx(0.12, 5, 6), doorM(), L / 2 + 0.05, 2.5, 0);
  return wrap(g);
}
function buildOfficeBlock(): THREE.Object3D {
  const [g, add] = group();
  const L = 24, W = 14, fh = 3.6, floors = 3;
  const wall = tintM(0xf4f4f2, { roughness: 0.6 });
  for (let f = 0; f < floors; f++) {
    const y = f * fh;
    add(Bx(L, 1.2, W), wall, 0, y + 0.6, 0);
    add(Bx(L - 0.3, fh - 1.2, W - 0.3), glassM(), 0, y + 1.2 + (fh - 1.2) / 2, 0);
    for (let x = -L / 2 + 3; x < L / 2; x += 3) for (const z of [-1, 1]) add(Bx(0.15, fh - 1.2, 0.2), wall, x, y + 1.2 + (fh - 1.2) / 2, z * (W / 2 - 0.1));
  }
  add(Bx(L + 0.3, 1.1, W + 0.3), wall, 0, floors * fh + 0.55, 0);
  add(Bx(6, 0.25, 3), M(0x2f5fa8, { roughness: 0.5 }), 0, 3.2, W / 2 + 1.5);
  for (const x of [-2.6, 2.6]) add(Cy(0.12, 0.12, 3.1, 10), M(0xd8dadd), x, 1.55, W / 2 + 2.7);
  return wrap(g);
}
function buildChimney(): THREE.Object3D {
  const [g, add] = group();
  add(Bx(3.4, 2, 3.4), concreteM(), 0, 1, 0);
  add(Cy(0.7, 0.95, 24, 20), M(0xd9d6cf, { roughness: 0.8 }), 0, 14, 0);
  const band = tintM(0xd22d2d, { roughness: 0.6 });
  add(Cy(0.73, 0.75, 1.6, 20), band, 0, 23.2, 0);
  add(Cy(0.75, 0.77, 1.6, 20), band, 0, 20, 0);
  add(Cy(0.8, 0.8, 0.3, 20), M(0x2a2d33), 0, 26.1, 0);
  return wrap(g);
}
function buildSilo(): THREE.Object3D {
  const [g, add] = group();
  const sm = tintM(0xc9ced6, { metalness: 0.6, roughness: 0.35 });
  add(Cy(3, 3, 12, 28), sm, 0, 2 + 6, 0);
  add(new THREE.ConeGeometry(3.1, 2.2, 28), sm, 0, 15.1, 0);
  add(new THREE.ConeGeometry(3, 2, 28).rotateX(Math.PI), sm, 0, 1.0 + 0, 0).scale.y = 0.5;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    add(Bx(0.25, 2.2, 0.25), M(0x555b66, { metalness: 0.6 }), Math.cos(a) * 2.6, 1.1, Math.sin(a) * 2.6);
  }
  add(Bx(0.08, 13, 0.6), M(0xf2c230), 3.05, 8.5, 0);
  return wrap(g);
}
function buildGatehouse(): THREE.Object3D {
  const [g, add] = group();
  const wall = tintM(0xf4f4f2, { roughness: 0.6 });
  add(Bx(3, 1, 3), wall, 0, 0.5, 0);
  add(Bx(2.9, 1.5, 2.9), glassM(), 0, 1.75, 0);
  add(Bx(3, 0.4, 3), wall, 0, 2.7, 0);
  add(Bx(4, 0.2, 4), M(0x2f5fa8, { roughness: 0.5 }), 0, 3.0, 0);
  add(Bx(0.3, 1, 0.3), M(0xf2c230), 2.2, 0.5, 0);
  add(Bx(5, 0.08, 0.08), M(0xd22d2d), 4.7, 0.95, 0);
  return wrap(g);
}

// ---------- utils ----------
/** ห่อด้วย Group ราก (ตำแหน่ง 0) — ให้ instancing คำนวณ matrix ของชิ้นย่อยเทียบกับราก */
// ---------- อุปกรณ์ระบบสาธารณูปโภค (แม่แบบสำหรับผูกจุดเซ็นเซอร์) ----------
const pipeM = () => M(0x8a9099, { metalness: 0.6, roughness: 0.35 });
const waterM = () => M(0x3f86b8, { roughness: 0.15, metalness: 0.1 });
const sludgeM = () => M(0x6f7f4a, { roughness: 0.4 });
/** ฐานคอนกรีตสี่เหลี่ยม */
function pad(add: Adder, w: number, d: number, h = 0.2) {
  add(Bx(w, h, d), concreteM(), 0, h / 2, 0).castShadow = false;
}
/** ใบพัดลมระบายความร้อน (มองจากด้านบน) */
function fanTop(add: Adder, x: number, y: number, z: number, r: number) {
  add(Cy(r, r, 0.25, 20), M(0x2a2d33), x, y, z);
  add(Cy(r * 0.92, r * 0.92, 0.04, 20), M(0x5a6069, { metalness: 0.4 }), x, y + 0.14, z);
  for (let i = 0; i < 4; i++) add(Bx(r * 1.6, 0.02, r * 0.28), M(0x9aa0a8, { metalness: 0.5 }), x, y + 0.17, z, 0, (i * Math.PI) / 4, 0);
}
function buildChiller(): THREE.Object3D {
  // ชิลเลอร์ระบายความร้อนด้วยอากาศ 6 × 2.3 ม. สูง 2.4 ม. พัดลม 2 แถว × 3
  const [g, add] = group();
  pad(add, 6.6, 2.9);
  add(Bx(6, 2.2, 2.3), tintM(0xdfe3e8, { roughness: 0.55, metalness: 0.2 }), 0, 1.3, 0);
  for (const z of [-1.16, 1.16]) for (let i = 0; i < 6; i++) add(Bx(0.85, 1.4, 0.03), M(0x8d939b, { metalness: 0.6, roughness: 0.4 }), -2.5 + i, 1.35, z);   // คอยล์ระบายความร้อน
  for (const x of [-1.95, 0, 1.95]) for (const z of [-0.55, 0.55]) fanTop(add, x, 2.5, z, 0.48);
  add(Bx(0.6, 1.2, 0.5), M(0x2b3138), -3.3, 1, 0);                                   // ตู้ควบคุม
  for (const z of [-0.5, 0.5]) add(Cy(0.11, 0.11, 1.4, 12).rotateZ(Math.PI / 2), pipeM(), 3.6, 0.8, z);   // ท่อน้ำเย็นเข้า-ออก
  return wrap(g);
}
function buildCoolingTower(): THREE.Object3D {
  const [g, add] = group();
  pad(add, 4.4, 4.4);
  add(Bx(3.8, 3.2, 3.8), tintM(0x3b82c4, { roughness: 0.6 }), 0, 1.8, 0);
  for (const x of [-1.91, 1.91]) for (let i = 0; i < 7; i++) add(Bx(0.02, 2.4, 0.42), M(0x24384d), x, 1.6, -1.5 + i * 0.5);   // บานเกล็ดอากาศเข้า
  add(Cy(1.4, 1.6, 0.9, 24), tintM(0x3b82c4, { roughness: 0.6 }), 0, 3.85, 0);
  fanTop(add, 0, 4.35, 0, 1.25);
  add(Cy(0.15, 0.15, 1.2, 12).rotateZ(Math.PI / 2), pipeM(), 2.4, 0.6, 0);
  return wrap(g);
}
function buildPump(): THREE.Object3D {
  // ปั๊มหอยโข่ง + มอเตอร์บนแท่นเหล็ก
  const [g, add] = group();
  pad(add, 1.8, 0.9, 0.15);
  add(Bx(1.6, 0.12, 0.6), M(0x30353c), 0, 0.21, 0);
  add(Cy(0.26, 0.26, 0.8, 18).rotateZ(Math.PI / 2), tintM(0x2f6db5, { roughness: 0.45, metalness: 0.3 }), -0.25, 0.55, 0);   // มอเตอร์
  for (let i = 0; i < 6; i++) add(Bx(0.7, 0.03, 0.04), M(0x1f4f88), -0.25, 0.55, 0, (i * Math.PI) / 6, 0, 0);
  add(Cy(0.3, 0.3, 0.22, 20).rotateZ(Math.PI / 2), M(0x2a5d9c, { metalness: 0.4, roughness: 0.4 }), 0.42, 0.55, 0);   // ตัวหอยโข่ง
  add(Cy(0.09, 0.09, 0.45, 12), pipeM(), 0.42, 0.95, 0);                          // ท่อจ่ายขึ้น
  add(Cy(0.1, 0.1, 0.5, 12).rotateZ(Math.PI / 2), pipeM(), 0.78, 0.55, 0);         // ท่อดูด
  return wrap(g);
}
function buildTransformer(): THREE.Object3D {
  const [g, add] = group();
  pad(add, 2.4, 2, 0.25);
  add(Bx(1.5, 1.5, 1.1), tintM(0x7d8a7a, { roughness: 0.6, metalness: 0.2 }), 0, 1, 0);
  for (const z of [-0.62, 0.62]) for (let i = 0; i < 6; i++) add(Bx(0.05, 1.2, 0.2), M(0x6b7769), -0.6 + i * 0.24, 0.95, z);   // ครีบระบายความร้อน
  for (let i = 0; i < 3; i++) add(Cy(0.06, 0.09, 0.45, 10), M(0x8a5a3c, { roughness: 0.4 }), -0.4 + i * 0.4, 1.98, -0.2);   // บุชชิ่งแรงสูง
  for (let i = 0; i < 4; i++) add(Cy(0.04, 0.05, 0.25, 8), M(0xd8d8d0), -0.45 + i * 0.3, 1.87, 0.3);
  add(Cy(0.22, 0.22, 0.9, 16).rotateZ(Math.PI / 2), M(0x6b7769), 0, 2.05, 0.35);  // ถังน้ำมันสำรอง
  return wrap(g);
}
function buildGenerator(): THREE.Object3D {
  // เครื่องปั่นไฟในตู้เก็บเสียง
  const [g, add] = group();
  pad(add, 4.4, 1.8);
  add(Bx(4, 1.9, 1.4), tintM(0xe2b01e, { roughness: 0.5, metalness: 0.2 }), 0, 1.15, 0);
  for (let i = 0; i < 5; i++) add(Bx(0.5, 1.2, 0.03), M(0x3a3d42), -1.5 + i * 0.6, 1.2, 0.71);   // ช่องระบายอากาศ
  add(Bx(0.7, 0.9, 0.03), M(0x5a5d62), 1.5, 1.15, 0.71);                            // ประตูตู้
  add(Cy(0.1, 0.1, 0.8, 12), M(0x2a2d33), -1.6, 2.4, 0);                           // ท่อไอเสีย
  return wrap(g);
}
function buildBoiler(): THREE.Object3D {
  // หม้อไอน้ำแบบท่อไฟ (แนวนอน) + ปล่อง
  const [g, add] = group();
  pad(add, 5.6, 2.6);
  for (const x of [-1.8, 1.8]) add(Bx(0.4, 0.6, 1.6), M(0x30353c), x, 0.5, 0);
  add(Cy(1.05, 1.05, 4.6, 28).rotateZ(Math.PI / 2), tintM(0xc9ccd2, { metalness: 0.55, roughness: 0.3 }), 0, 1.75, 0);
  for (const x of [-2.3, 2.3]) add(Cy(1.08, 1.08, 0.1, 28).rotateZ(Math.PI / 2), M(0x6a7078, { metalness: 0.5 }), x, 1.75, 0);
  add(Bx(0.9, 1.4, 0.9), M(0xb3322a, { roughness: 0.5 }), -2.9, 1.5, 0);           // หัวเผา
  add(Cy(0.3, 0.3, 3.6, 16), M(0x6a7078, { metalness: 0.5 }), 1.8, 4.3, 0);         // ปล่อง
  add(Cy(0.12, 0.12, 0.7, 10), pipeM(), 0, 3.1, 0);                                  // ท่อไอน้ำ
  return wrap(g);
}
function buildStorageTank(): THREE.Object3D {
  // ถังสแตนเลสแนวตั้ง (น้ำบริสุทธิ์ / สารเคมี) บนขา
  const [g, add] = group();
  for (const [x, z] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) add(Cy(0.07, 0.07, 1, 8), steelM(), x, 0.5, z);
  add(Cy(1.1, 1.1, 3.2, 28), tintM(0xd8dde3, { metalness: 0.7, roughness: 0.25 }), 0, 2.6, 0);
  add(new THREE.SphereGeometry(1.1, 28, 8, 0, Math.PI * 2, 0, Math.PI / 2), tintM(0xd8dde3, { metalness: 0.7, roughness: 0.25 }), 0, 4.2, 0).scale.y = 0.3;
  add(new THREE.SphereGeometry(1.1, 28, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), tintM(0xd8dde3, { metalness: 0.7, roughness: 0.25 }), 0, 1, 0).scale.y = 0.3;
  add(Cy(0.04, 0.04, 3, 8), M(0x4aa3df, { roughness: 0.2 }), 1.13, 2.6, 0);         // หลอดวัดระดับ
  return wrap(g);
}
function buildGroundTank(): THREE.Object3D {
  // ถังเก็บน้ำประปาขนาดใหญ่ทรงเตี้ย (เหล็กเคลือบ) ⌀ 8 ม.
  const [g, add] = group();
  add(Cy(4.3, 4.3, 0.3, 40), concreteM(), 0, 0.15, 0).castShadow = false;
  add(Cy(4, 4, 4.5, 40), tintM(0x5b8fc7, { roughness: 0.5, metalness: 0.2 }), 0, 2.55, 0);
  for (let i = 1; i < 5; i++) add(Cy(4.02, 4.02, 0.04, 40), M(0x4a7aac), 0, 0.3 + i * 0.9, 0);
  add(new THREE.ConeGeometry(4.1, 0.9, 40), M(0xc9ccd2, { metalness: 0.4 }), 0, 5.25, 0);
  for (let i = 0; i < 18; i++) add(Bx(0.05, 0.05, 0.5), steelM(), 4.05, 0.3 + i * 0.27, 0, 0, 0, 0);   // บันไดลิง
  return wrap(g);
}
function buildAerationTank(): THREE.Object3D {
  // บ่อเติมอากาศ (คอนกรีต 12 × 6 ม.) + น้ำ + เครื่องเติมอากาศ 2 ตัว + ทางเดิน
  const [g, add] = group();
  const L = 12, W = 6, H = 1.6, t = 0.3;
  for (const z of [-W / 2, W / 2]) add(Bx(L + t, H, t), concreteM(), 0, H / 2, z);
  for (const x of [-L / 2, L / 2]) add(Bx(t, H, W), concreteM(), x, H / 2, 0);
  add(Bx(L - t, 0.05, W - t), tintM(0x5e8a6a, { roughness: 0.2 }), 0, H - 0.35, 0).castShadow = false;
  for (const x of [-3, 3]) {
    add(Cy(0.7, 0.7, 0.35, 16), M(0xd2d6dc, { metalness: 0.3 }), x, H - 0.25, 0);   // ทุ่นเติมอากาศ
    add(Cy(0.22, 0.25, 0.5, 12), M(0x2f6db5), x, H + 0.1, 0);
    add(Cy(1.1, 1.1, 0.02, 24), M(0xeef6f2, { roughness: 0.1, transparent: true, opacity: 0.7 }), x, H - 0.31, 0);   // ฟองน้ำ
  }
  add(Bx(L + 0.6, 0.08, 0.9), M(0x8a9099, { metalness: 0.5 }), 0, H + 0.05, -W / 2 - 0.3);   // ทางเดิน
  for (let i = 0; i <= 6; i++) add(Bx(0.05, 1, 0.05), M(0xf2c230), -L / 2 + i * 2, H + 0.55, -W / 2 - 0.72);
  add(Bx(L + 0.6, 0.05, 0.05), M(0xf2c230), 0, H + 1.05, -W / 2 - 0.72);
  return wrap(g);
}
function buildClarifier(): THREE.Object3D {
  // ถังตกตะกอนกลม ⌀ 10 ม. + สะพานกวาดตะกอน
  const [g, add] = group();
  add(Cy(5.15, 5.15, 1.8, 40), concreteM(), 0, 0.9, 0);
  add(Cy(4.85, 4.85, 0.05, 40), waterM(), 0, 1.6, 0).castShadow = false;
  add(Cy(0.8, 0.8, 0.9, 20), M(0xc9ccd2), 0, 1.9, 0);
  add(Bx(10.6, 0.25, 0.9), M(0x8a9099, { metalness: 0.5 }), 0, 2.05, 0);
  for (const s of [-1, 1]) for (const z of [-0.45, 0.45]) add(Bx(0.05, 0.9, 0.05), M(0xf2c230), s * 2.5, 2.6, z);
  add(Bx(5.4, 0.05, 0.05), M(0xf2c230), 2.6, 3.05, 0.45);
  add(Bx(5.4, 0.05, 0.05), M(0xf2c230), -2.6, 3.05, 0.45);
  return wrap(g);
}
function buildSludgePond(): THREE.Object3D {
  // บ่อพักตะกอน / บ่อปรับสภาพ (ดินขอบลาด) 10 × 8 ม.
  const [g, add] = group();
  add(Bx(10, 0.6, 8), M(0x9c8f72, { roughness: 1 }), 0, 0.3, 0).castShadow = false;
  add(Bx(8.6, 0.05, 6.6), sludgeM(), 0, 0.58, 0).castShadow = false;
  add(Cy(0.12, 0.12, 2, 10).rotateZ(Math.PI / 2), pipeM(), 5.6, 0.5, 2);
  return wrap(g);
}
function buildRoUnit(): THREE.Object3D {
  // ชุดกรอง RO บนโครงเหล็ก: ไส้กรอง 2 แถว × 4 + ถังกรองหยาบ 2 ใบ + ตู้ควบคุม
  const [g, add] = group();
  pad(add, 4.6, 1.8, 0.1);
  for (const x of [-1.8, 1.8]) for (const z of [-0.6, 0.6]) add(Bx(0.08, 1.8, 0.08), steelM(), x, 1, z);
  for (const y of [0.8, 1.4]) for (let i = 0; i < 4; i++) add(Cy(0.11, 0.11, 3.4, 14).rotateZ(Math.PI / 2), tintM(0xf2f4f7, { roughness: 0.35 }), 0, y, -0.45 + i * 0.3);
  for (const x of [-2.6, 2.6]) add(Cy(0.35, 0.35, 1.6, 18), M(0x2f6db5, { roughness: 0.4 }), x, 0.9, 0);
  add(Bx(0.7, 1.2, 0.35), M(0xe8e9eb), 0, 0.7, 0.85);
  return wrap(g);
}
function buildAirCompressor(): THREE.Object3D {
  const [g, add] = group();
  pad(add, 3.2, 1.6, 0.12);
  add(Bx(1.6, 1.7, 1.1), tintM(0x2f6db5, { roughness: 0.5 }), -0.6, 0.97, 0);
  for (let i = 0; i < 4; i++) add(Bx(0.03, 1, 0.8), M(0x1f3f66), -1.41, 1, -0.3 + i * 0.2);
  add(Cy(0.45, 0.45, 1.6, 18), M(0xd8dde3, { metalness: 0.5 }), 0.9, 1, 0);       // ถังลม
  add(Cy(0.06, 0.06, 0.8, 8).rotateZ(Math.PI / 2), pipeM(), 0.2, 1.5, 0);
  return wrap(g);
}
function buildAhu(): THREE.Object3D {
  // เครื่องส่งลมเย็น (AHU) + ท่อลม
  const [g, add] = group();
  pad(add, 5.6, 2.2, 0.12);
  add(Bx(5, 1.8, 1.8), tintM(0xe6e8eb, { roughness: 0.5, metalness: 0.2 }), 0, 1.02, 0);
  for (let i = 0; i < 4; i++) add(Bx(0.02, 1.6, 1.6), M(0xa9aeb5), -1.9 + i * 1.25, 1.02, 0);
  add(Bx(1.2, 0.9, 1.2), M(0xb8bcc4, { metalness: 0.6 }), 2.2, 2.35, 0);            // ท่อลมจ่าย
  for (const z of [-0.5, 0.5]) add(Cy(0.08, 0.08, 1, 10).rotateZ(Math.PI / 2), M(0x3d74b8), -3, 0.6, z);   // ท่อน้ำเย็น
  return wrap(g);
}
function buildSolarArray(): THREE.Object3D {
  // แผงโซลาร์บนพื้น 2 แถว × 5 แผง เอียง 15°
  const [g, add] = group();
  const pv = M(0x1d3557, { metalness: 0.5, roughness: 0.25 });
  for (let i = 0; i < 5; i++) for (const z of [-0.55, 0.55]) {
    const x = -4.4 + i * 2.2;
    add(Bx(2.1, 0.05, 1.05), pv, x, 1 + z * -0.27, z, -0.26, 0, 0);
  }
  for (let i = 0; i < 6; i++) for (const z of [-0.9, 0.9]) add(Bx(0.06, z < 0 ? 1.35 : 0.75, 0.06), steelM(), -5.5 + i * 2.2, z < 0 ? 0.68 : 0.38, z);
  return wrap(g);
}
function buildElectricPanel(): THREE.Object3D {
  // ตู้ไฟ MDB 3 ตู้ + มิเตอร์
  const [g, add] = group();
  add(Bx(2.6, 0.1, 0.9), concreteM(), 0, 0.05, 0);
  for (let i = 0; i < 3; i++) {
    add(Bx(0.82, 2, 0.6), tintM(0xd8dbdf, { roughness: 0.5, metalness: 0.3 }), -0.85 + i * 0.85, 1.1, 0);
    add(Bx(0.04, 1.8, 0.02), M(0x7a7f87), -0.85 + i * 0.85 + 0.38, 1.1, 0.31);
    add(Bx(0.3, 0.22, 0.02), M(0x1a2a3a, { emissive: 0x2a7f6a, emissiveIntensity: 0.4 }), -0.85 + i * 0.85, 1.55, 0.31);   // จอมิเตอร์
  }
  return wrap(g);
}
function buildWaterMeter(): THREE.Object3D {
  // มิเตอร์น้ำบนท่อ + บ่อพัก
  const [g, add] = group();
  add(Bx(1.6, 0.3, 0.9), concreteM(), 0, 0.15, 0);
  add(Cy(0.1, 0.1, 1.8, 12).rotateZ(Math.PI / 2), pipeM(), 0, 0.5, 0);
  add(Cy(0.2, 0.2, 0.35, 16).rotateZ(Math.PI / 2), M(0x2f6db5), 0, 0.5, 0);
  add(Cy(0.14, 0.14, 0.1, 16), M(0x1d1f23), 0, 0.72, 0);
  for (const x of [-0.55, 0.55]) add(Cy(0.04, 0.04, 0.3, 8), M(0xc42b2b), x, 0.7, 0);   // วาล์ว
  return wrap(g);
}
function buildPipeRun(): THREE.Object3D {
  // ท่อคู่บนขาตั้ง 6 ม. (ต่อกันเป็นแนวได้)
  const [g, add] = group();
  for (const x of [-2.5, 2.5]) { add(Bx(0.1, 1.2, 0.1), steelM(), x, 0.6, 0); add(Bx(0.1, 0.08, 0.9), steelM(), x, 1.2, 0); }
  for (const z of [-0.25, 0.25]) add(Cy(0.12, 0.12, 6, 14).rotateZ(Math.PI / 2), tintM(0x3d74b8, { roughness: 0.4, metalness: 0.3 }), 0, 1.36, z);
  return wrap(g);
}

function wrap(inner: THREE.Object3D): THREE.Object3D {
  const root = new THREE.Group();
  root.add(inner);
  return root;
}
/** รวม geometry ที่มี attribute ชุดเดียวกัน (position/normal/uv) — ใช้กับก้อนพุ่มไม้ */
function mergeSimple(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const ni = gs.map((g) => (g.index ? g.toNonIndexed() : g));
  const total = ni.reduce((s, g) => s + g.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const sz = ni[0].attributes[name].itemSize, arr = new Float32Array(total * sz);
    let off = 0;
    for (const g of ni) {
      arr.set(g.attributes[name].array as Float32Array, off);
      off += g.attributes[name].count * sz;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, sz));
  }
  return out;
}

export const BUILTIN_ASSETS: AssetDef[] = [
  { id: 'car_sedan', name: ['รถเก๋ง', 'Sedan car'], category: 'vehicle', tint: 0xf2f2f2, build: buildCar },
  { id: 'truck_box', name: ['รถบรรทุกตู้ทึบ', 'Box truck'], category: 'vehicle', tint: 0x2f5fa8, build: buildTruck },
  { id: 'motorbike', name: ['รถจักรยานยนต์', 'Motorbike'], category: 'vehicle', tint: 0xcc2222, build: buildMotorbike },
  { id: 'tree_round', name: ['ต้นไม้พุ่มกลม', 'Round tree'], category: 'nature', tint: 0x5fae3c, build: buildTreeRound },
  { id: 'tree_cone', name: ['ต้นสน', 'Conifer'], category: 'nature', tint: 0x2f7a3a, build: buildTreeCone },
  { id: 'palm', name: ['ต้นปาล์ม', 'Palm tree'], category: 'nature', tint: 0x4f9a3a, build: buildPalm },
  { id: 'bush', name: ['พุ่มไม้', 'Bush'], category: 'nature', tint: 0x6dbb45, build: buildBush },
  { id: 'flower_bed', name: ['กระบะดอกไม้', 'Flower bed'], category: 'nature', tint: 0xf2c230, build: buildFlowerBed },
  { id: 'street_lamp', name: ['เสาไฟถนน', 'Street lamp'], category: 'street', build: buildStreetLamp },
  { id: 'power_pole', name: ['เสาไฟฟ้า', 'Power pole'], category: 'street', build: buildPowerPole },
  { id: 'road_tile', name: ['ถนน 10 ม.', 'Road tile 10 m'], category: 'street', build: buildRoadTile },
  { id: 'traffic_sign', name: ['ป้ายจราจร', 'Traffic sign'], category: 'street', tint: 0xd22d2d, build: buildTrafficSign },
  { id: 'bollard', name: ['เสากั้น', 'Bollard'], category: 'street', tint: 0xf2c230, build: buildBollard },
  { id: 'traffic_cone', name: ['กรวยจราจร', 'Traffic cone'], category: 'street', tint: 0xf06a1a, build: buildCone },
  { id: 'fence_3m', name: ['รั้วตาข่าย 3 ม.', 'Mesh fence 3 m'], category: 'structure', tint: 0x5d7f5a, build: buildFence },
  { id: 'shelter', name: ['โรงจอดหลังคา', 'Shelter'], category: 'structure', tint: 0x2f5fa8, build: buildShelter },
  { id: 'container_20ft', name: ['ตู้คอนเทนเนอร์ 20 ฟุต', '20 ft container'], category: 'structure', tint: 0x2f6ea8, build: buildContainer },
  { id: 'bench', name: ['ม้านั่ง', 'Bench'], category: 'prop', tint: 0x9a6a3c, build: buildBench },
  { id: 'factory_hall', name: ['อาคารโรงงาน 40×20 ม.', 'Factory hall 40×20 m'], category: 'factory', tint: 0xe9ecef, build: buildFactoryHall },
  { id: 'factory_sawtooth', name: ['โรงงานหลังคาฟันเลื่อย', 'Sawtooth-roof factory'], category: 'factory', tint: 0xe2e6ea, build: buildSawtooth },
  { id: 'warehouse', name: ['โกดังพร้อมลานโหลด', 'Warehouse with docks'], category: 'factory', tint: 0xf1ead8, build: buildWarehouse },
  { id: 'office_block', name: ['อาคารสำนักงาน 3 ชั้น', '3-storey office'], category: 'factory', tint: 0xf4f4f2, build: buildOfficeBlock },
  { id: 'chimney', name: ['ปล่องควัน 26 ม.', 'Chimney 26 m'], category: 'factory', tint: 0xd22d2d, build: buildChimney },
  { id: 'silo', name: ['ไซโล', 'Silo'], category: 'factory', tint: 0xc9ced6, build: buildSilo },
  { id: 'gatehouse', name: ['ป้อมยาม + ไม้กั้น', 'Gatehouse + barrier'], category: 'factory', tint: 0xf4f4f2, build: buildGatehouse },
  { id: 'chiller_unit', name: ['ชิลเลอร์ (ระบายความร้อนด้วยอากาศ)', 'Air-cooled chiller'], category: 'equipment', tint: 0xdfe3e8, sys: 'chiller', build: buildChiller },
  { id: 'cooling_tower', name: ['หอผึ่งเย็น', 'Cooling tower'], category: 'equipment', tint: 0x3b82c4, sys: 'chiller', build: buildCoolingTower },
  { id: 'ahu', name: ['เครื่องส่งลมเย็น (AHU)', 'Air handling unit'], category: 'equipment', tint: 0xe6e8eb, sys: 'chiller', build: buildAhu },
  { id: 'pump_set', name: ['ปั๊มน้ำ + มอเตอร์', 'Pump set'], category: 'equipment', tint: 0x2f6db5, sys: 'water', build: buildPump },
  { id: 'ground_tank', name: ['ถังเก็บน้ำประปา ⌀ 8 ม.', 'Water storage tank ⌀ 8 m'], category: 'equipment', tint: 0x5b8fc7, sys: 'water', build: buildGroundTank },
  { id: 'water_tank', name: ['ถังเก็บน้ำ', 'Water tank'], category: 'equipment', tint: 0x3d74b8, sys: 'water', build: buildWaterTank },
  { id: 'water_meter', name: ['มิเตอร์น้ำ', 'Water meter'], category: 'equipment', sys: 'water', build: buildWaterMeter },
  { id: 'pipe_run', name: ['แนวท่อ 6 ม.', 'Pipe run 6 m'], category: 'equipment', tint: 0x3d74b8, sys: 'water', build: buildPipeRun },
  { id: 'storage_tank', name: ['ถังสแตนเลส (น้ำบริสุทธิ์/สารเคมี)', 'Stainless tank'], category: 'equipment', tint: 0xd8dde3, sys: 'purified', build: buildStorageTank },
  { id: 'ro_unit', name: ['ชุดกรอง RO', 'RO unit'], category: 'equipment', tint: 0xf2f4f7, sys: 'purified', build: buildRoUnit },
  { id: 'aeration_tank', name: ['บ่อเติมอากาศ 12 × 6 ม.', 'Aeration tank 12 × 6 m'], category: 'equipment', tint: 0x5e8a6a, sys: 'wastewater', build: buildAerationTank },
  { id: 'clarifier', name: ['ถังตกตะกอน ⌀ 10 ม.', 'Clarifier ⌀ 10 m'], category: 'equipment', sys: 'wastewater', build: buildClarifier },
  { id: 'sludge_pond', name: ['บ่อพักตะกอน 10 × 8 ม.', 'Sludge pond 10 × 8 m'], category: 'equipment', sys: 'wastewater', build: buildSludgePond },
  { id: 'transformer', name: ['หม้อแปลงไฟฟ้า', 'Transformer'], category: 'equipment', tint: 0x7d8a7a, sys: 'electrical', build: buildTransformer },
  { id: 'electric_panel', name: ['ตู้ไฟ MDB + มิเตอร์', 'MDB panel + meter'], category: 'equipment', tint: 0xd8dbdf, sys: 'electrical', build: buildElectricPanel },
  { id: 'generator_set', name: ['เครื่องปั่นไฟ', 'Generator set'], category: 'equipment', tint: 0xe2b01e, sys: 'generator', build: buildGenerator },
  { id: 'boiler_unit', name: ['หม้อไอน้ำ (Boiler)', 'Fire-tube boiler'], category: 'equipment', tint: 0xc9ccd2, sys: 'boiler', build: buildBoiler },
  { id: 'solar_array', name: ['แผงโซลาร์บนพื้น 10 แผง', 'Ground solar array (10)'], category: 'equipment', sys: 'solar', build: buildSolarArray },
  { id: 'air_compressor', name: ['ปั๊มลม + ถังลม', 'Air compressor'], category: 'equipment', tint: 0x2f6db5, sys: 'air', build: buildAirCompressor },
  { id: 'ac_unit', name: ['คอมเพรสเซอร์แอร์', 'AC condenser'], category: 'prop', tint: 0xe8e8e4, build: buildAcUnit },
];
