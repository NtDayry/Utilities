/**
 * เครื่องมือจัดวาง (Placement Tool) — ระยะที่ 3
 *
 * - โหมดวาง: เลือก asset จากคลัง → เงาตัวอย่างตามเมาส์ → คลิกวาง (วางต่อได้เรื่อย ๆ จนกด Esc)
 * - โหมดเลือก: คลิกชิ้นที่วางไว้ → ลูกศร ย้าย / หมุน / ย่อขยาย (TransformControls)
 * - ตัวช่วย snap: กริด (0.5–10 ม.), วางบนผิวบนสุด (พื้น/หลังคา), หมุนตามแนวถนน, หมุนทีละ 15°
 * - ข้อมูลอยู่ใน useSceneLayout (sceneLayout.ts) ; ฉากวาดผ่าน layoutLayer (InstancedMesh) ; มี undo/redo
 */
import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import type { FactorySceneEditorCtx, RoadSeg } from '@/lib/factoryScene3d';
import { assetSys, loadProto, peekProto } from './assetLibrary';
import { itemMatrix } from './layoutLayer';
import { nextPointId } from './systems';
import { MAX_ITEMS, newItemId, useSceneLayout, type LayoutItem, type PieceMove, type SceneLayout, type Vec3, type WallCfg } from './sceneLayout';

/** id ที่ส่งให้ onSelect เมื่อเลือกชิ้นอาคารเดิม = PIECE + id อาคาร */
export const PIECE = 'piece:';

export type GizmoMode = 'translate' | 'rotate' | 'scale';
export interface SnapOptions {
  /** ระยะกริด (เมตร) 0 = ปิด */
  grid: number;
  /** วางบนผิวบนสุด (พื้น / หลังคา) */
  surface: boolean;
  /** หมุนตามแนวถนนเมื่อวางใกล้ถนน */
  road: boolean;
  /** หมุนทีละ (องศา) 0 = อิสระ */
  angle: number;
}
export interface EditorEvents {
  onSelect?: (id: string | null) => void;
  onPlaceMode?: (assetId: string | null) => void;
  onHistory?: (canUndo: boolean, canRedo: boolean) => void;
}

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r1 = (v: number) => Math.round(v * 10) / 10;
const norm = (d: number) => {
  let a = d % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return r1(a);
};

export class PlacementEditor {
  readonly snap: SnapOptions = { grid: 1, surface: true, road: true, angle: 15 };
  private tc: TransformControls;
  private helper: THREE.Object3D;
  private proxy = new THREE.Object3D();
  private boxHelper = new THREE.Box3Helper(new THREE.Box3(), 0xffc400);
  private ghost: THREE.Group | null = null;
  private ghostAsset: string | null = null;
  private ghostRot = 0;
  private selected: string | null = null;
  private placeAsset: string | null = null;
  private undo: SceneLayout[] = [];
  private redo: SceneLayout[] = [];
  private piece: string | null = null;
  private rc = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private down: [number, number] | null = null;
  private dragging = false;
  private disposed = false;
  private mvT = 0;

  constructor(private ctx: FactorySceneEditorCtx, private ev: EditorEvents = {}) {
    ctx.setEditing(true);
    this.tc = new TransformControls(ctx.camera, ctx.dom);
    this.tc.setSize(0.9);
    this.helper = this.tc.getHelper();
    ctx.scene.add(this.helper, this.proxy, this.boxHelper);
    this.boxHelper.visible = false;
    this.applySnapToGizmo();
    this.tc.addEventListener('dragging-changed', (e) => {
      const on = !!(e as unknown as { value: boolean }).value;
      this.dragging = on;
      ctx.controls.enabled = !on;
      if (on) this.pushHistory();
      else this.commitProxy(true);
    });
    this.tc.addEventListener('objectChange', () => this.commitProxy(false));
    ctx.dom.addEventListener('pointerdown', this.onDown);
    ctx.dom.addEventListener('pointerup', this.onUp);
    ctx.dom.addEventListener('pointermove', this.onMove);
    window.addEventListener('keydown', this.onKey);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.ctx.dom.removeEventListener('pointerdown', this.onDown);
    this.ctx.dom.removeEventListener('pointerup', this.onUp);
    this.ctx.dom.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('keydown', this.onKey);
    this.tc.detach();
    this.tc.dispose();
    this.ctx.scene.remove(this.helper, this.proxy, this.boxHelper);
    this.clearGhost();
    this.ctx.controls.enabled = true;
    this.ctx.setEditing(false);
  }

  // ---------------- state ----------------
  private get items() {
    return useSceneLayout.getState().layout.items;
  }
  private setItems(items: LayoutItem[]) {
    useSceneLayout.getState().setItems(items);
  }
  private get pieces() {
    return useSceneLayout.getState().layout.pieces || {};
  }
  private get layoutNow() {
    return useSceneLayout.getState().layout;
  }
  private pushHistory() {
    this.undo.push(this.layoutNow);
    if (this.undo.length > 80) this.undo.shift();
    this.redo = [];
    this.ev.onHistory?.(true, false);
  }
  undoStep() {
    const prev = this.undo.pop();
    if (!prev) return;
    this.redo.push(this.layoutNow);
    useSceneLayout.getState().setAll(prev);
    this.afterHistory();
  }
  redoStep() {
    const next = this.redo.pop();
    if (!next) return;
    this.undo.push(this.layoutNow);
    useSceneLayout.getState().setAll(next);
    this.afterHistory();
  }
  private afterHistory() {
    if (this.piece) {
      this.selectPiece(this.piece);
      this.ev.onHistory?.(this.undo.length > 0, this.redo.length > 0);
      return;
    }
    if (this.selected && !this.items.some((i) => i.id === this.selected)) this.select(null);
    else if (this.selected) this.select(this.selected);
    this.ev.onHistory?.(this.undo.length > 0, this.redo.length > 0);
  }
  /** แก้ชิ้นเดียว (จากแผงคุณสมบัติ) */
  update(id: string, patch: Partial<LayoutItem>) {
    this.pushHistory();
    this.setItems(this.items.map((i) => (i.id === id ? clean({ ...i, ...patch }) : i)));
    if (id === this.selected) this.select(id);
  }
  /** แทนที่ทั้งฉาก (นำเข้า JSON / ล้างฉาก) */
  replaceAll(items: LayoutItem[], pieces?: Record<string, PieceMove>) {
    this.pushHistory();
    if (pieces === undefined) this.setItems(items);
    else useSceneLayout.getState().setAll(Object.keys(pieces).length ? { version: 1, items, pieces } : { version: 1, items });
    this.select(null);
  }
  /** แทนที่ทั้งฉากรวมชิ้นอาคารเดิมและกำแพง (นำเข้า JSON) */
  replaceLayout(l: SceneLayout) {
    this.pushHistory();
    useSceneLayout.getState().setAll(l);
    this.select(null);
  }
  remove(id = this.selected) {
    if (!id && this.piece === 'wall') return;
    if (!id && this.piece) {
      this.setPieceMove(this.piece, { ...(this.pieces[this.piece] || {}), h: true });
      return;
    }
    if (!id) return;
    this.pushHistory();
    this.setItems(this.items.filter((i) => i.id !== id));
    if (id === this.selected) this.select(null);
  }
  /** ไอดีจุดที่ใช้แล้วทั้ง layout */
  usedPids(except?: string): Set<string> {
    return new Set(this.items.filter((i) => i.pid && i.id !== except).map((i) => i.pid!));
  }
  /** ทำซ้ำชิ้นที่เลือก n ชิ้น เรียงเป็นแถวตามแกน x ของชิ้น (ระยะ step เมตร) */
  duplicate(count = 1, step = 0, id = this.selected) {
    const src = this.items.find((i) => i.id === id);
    if (!src) return;
    const left = MAX_ITEMS - this.items.length;
    const n = Math.max(0, Math.min(count, left));
    if (!n) return;
    const pr = peekProto(src.a), box = pr ? pr.box.clone().applyMatrix4(new THREE.Matrix4().makeScale(...((src.s || [1, 1, 1]) as Vec3))) : null;
    const yaw = (src.r?.[1] ?? 0) * D2R;
    const d = step || (box ? Math.max(1, box.max.x - box.min.x, box.max.z - box.min.z) + 0.5 : 2);
    const dx = Math.cos(yaw) * d, dz = -Math.sin(yaw) * d;
    const out: LayoutItem[] = [];
    for (let k = 1; k <= n; k++) {
      const it: LayoutItem = { ...src, id: newItemId(), p: [r3(src.p[0] + dx * k), src.p[1], r3(src.p[2] + dz * k)] };
      if (src.pid) {
        const used = this.usedPids();
        for (const o of out) if (o.pid) used.add(o.pid);
        it.pid = src.sys ? nextPointId(src.sys, used) : undefined;
      }
      delete it.src; // จุดใหม่ = เลือกแหล่งข้อมูลใหม่ (ไม่ให้ 2 จุดแสดงค่าเดียวกันโดยไม่ตั้งใจ)
      if (this.snap.surface) it.p[1] = r3(this.ctx.surfaceY(it.p[0], it.p[2]));
      out.push(it);
    }
    this.pushHistory();
    this.setItems([...this.items, ...out]);
    this.select(out[out.length - 1].id);
  }

  // ---------------- selection / gizmo ----------------
  get selectedId() {
    return this.selected;
  }
  select(id: string | null) {
    if (id && id.startsWith(PIECE)) {
      this.selectPiece(id.slice(PIECE.length));
      return;
    }
    const it = id ? this.items.find((i) => i.id === id) : undefined;
    this.selected = it ? it.id : null;
    this.piece = null;
    if (it) {
      this.setPlaceAsset(null);
      this.proxy.position.set(it.p[0], it.p[1], it.p[2]);
      const r = it.r || [0, 0, 0];
      this.proxy.rotation.set(r[0] * D2R, r[1] * D2R, r[2] * D2R, 'YXZ');
      const s = it.s || [1, 1, 1];
      this.proxy.scale.set(s[0], s[1], s[2]);
      this.proxy.updateMatrixWorld(true);
      this.tc.attach(this.proxy);
      this.updateBox(it);
    } else {
      this.tc.detach();
      this.boxHelper.visible = false;
    }
    this.ev.onSelect?.(this.selected);
  }
  // ---------------- ชิ้นอาคาร/จุดของโรงงานเดิม ----------------
  get selectedPiece() {
    return this.piece;
  }
  /** เลือกชิ้นอาคารเดิม: ลูกศรย้าย/หมุน (ไม่ย่อขยาย) ทั้งกลุ่ม */
  selectPiece(id: string | null) {
    if (id === 'wall') {
      // กำแพงรอบโรงงาน: ไม่มีลูกศร — ปรับค่าในแผงด้านขวา
      this.setPlaceAsset(null);
      this.selected = null;
      this.piece = 'wall';
      this.tc.detach();
      this.updatePieceBox();
      this.ev.onSelect?.(PIECE + 'wall');
      return;
    }
    const g = id ? this.ctx.pieceObject(id) : null;
    this.selected = null;
    this.piece = g ? id : null;
    if (!g || !id) {
      this.tc.detach();
      this.boxHelper.visible = false;
      this.ev.onSelect?.(null);
      return;
    }
    this.setPlaceAsset(null);
    if (this.tc.mode === 'scale') this.setGizmo('translate');
    g.updateMatrixWorld(true);
    const box = this.ctx.pieceBox(id);
    const c = box && !box.isEmpty() ? box.getCenter(new THREE.Vector3()) : g.getWorldPosition(new THREE.Vector3());
    this.proxy.position.set(c.x, box && !box.isEmpty() ? box.min.y : 0, c.z);
    this.proxy.quaternion.copy(g.getWorldQuaternion(new THREE.Quaternion()));
    this.proxy.scale.set(1, 1, 1);
    this.proxy.updateMatrixWorld(true);
    // ตำแหน่ง proxy เทียบกับกลุ่ม (ใช้แปลงกลับตอนลาก)
    this.pieceAnchor = g.worldToLocal(this.proxy.position.clone());
    this.tc.attach(this.proxy);
    this.updatePieceBox();
    this.ev.onSelect?.(PIECE + id);
  }
  private pieceAnchor = new THREE.Vector3();
  private updatePieceBox() {
    const b = this.piece ? this.ctx.pieceBox(this.piece) : null;
    this.boxHelper.visible = !!b && !b.isEmpty();
    if (b) this.boxHelper.box.copy(b);
  }
  /** ค่าเลื่อน/หมุนของชิ้นจากตำแหน่ง proxy ปัจจุบัน */
  private pieceFromProxy(id: string): PieceMove {
    const g = this.ctx.pieceObject(id)!, P = g.parent!, all = this.ctx.pieces();
    const info = all.find((p) => p.id === id), pinf = info?.parent ? all.find((p) => p.id === info.parent) : undefined;
    const yaw = new THREE.Euler().setFromQuaternion(this.proxy.quaternion, 'YXZ').y;
    const parYaw = new THREE.Euler().setFromQuaternion(P.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y;
    const r = norm((yaw - parYaw) * R2D);
    // ตำแหน่งกลุ่ม (พิกัดของ parent) ที่ทำให้จุดยึด (anchor) ตรงกับ proxy
    const gp = P.worldToLocal(this.proxy.position.clone()).sub(this.pieceAnchor.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), r * D2R));
    const bx = (info?.base[0] ?? 0) - (pinf?.base[0] ?? 0), bz = (info?.base[2] ?? 0) - (pinf?.base[2] ?? 0);
    const m: PieceMove = { ...(this.pieces[id] || {}), p: [r3(gp.x - bx), r3(gp.y), r3(gp.z - bz)] };
    if (r) m.r = r;
    else delete m.r;
    return m;
  }
  /** ปรับกำแพงรอบโรงงาน (null = ค่าเดิม) */
  setWall(w: WallCfg | null) {
    this.pushHistory();
    useSceneLayout.getState().setWall(w);
    if (this.piece === 'wall') requestAnimationFrame(() => this.updatePieceBox());
  }
  /** ตั้งค่าการย้ายชิ้น (null = คืนตำแหน่งเดิม) — บันทึกลงข้อมูลฉาก + undo */
  setPieceMove(id: string, m: PieceMove | null) {
    this.pushHistory();
    useSceneLayout.getState().setPiece(id, m);
    if (this.piece === id) {
      if (m?.h) this.selectPiece(null);
      else this.selectPiece(id);
    }
  }
  private commitPiece(final: boolean) {
    const id = this.piece;
    if (!id) return;
    const m = this.pieceFromProxy(id);
    if (!final) {
      this.ctx.setPiece(id, m);
      this.updatePieceBox();
      return;
    }
    if (this.tc.mode === 'translate' && this.snap.grid > 0 && m.p) {
      const g = this.snap.grid;
      m.p = [Math.round(m.p[0] / g) * g, m.p[1], Math.round(m.p[2] / g) * g];
    }
    useSceneLayout.getState().setPiece(id, m);
    this.selectPiece(id);
  }

  setGizmo(mode: GizmoMode) {
    if (mode === 'scale' && this.piece) mode = 'translate';
    this.tc.setMode(mode);
    this.tc.setSpace(mode === 'scale' ? 'local' : 'world');
  }
  setSnap(p: Partial<SnapOptions>) {
    Object.assign(this.snap, p);
    this.applySnapToGizmo();
  }
  private applySnapToGizmo() {
    this.tc.setTranslationSnap(this.snap.grid > 0 ? this.snap.grid : null);
    this.tc.setRotationSnap(this.snap.angle > 0 ? this.snap.angle * D2R : null);
    this.tc.setScaleSnap(this.snap.grid > 0 ? 0.05 : null);
  }
  /** กล้องบินไปที่ชิ้นที่เลือก */
  focus(id = this.selected) {
    if (!id && this.piece) {
      const b = this.ctx.pieceBox(this.piece);
      if (!b || b.isEmpty()) return;
      const c = b.getCenter(new THREE.Vector3()), r = Math.max(6, b.getSize(new THREE.Vector3()).length());
      const dir = this.ctx.camera.position.clone().sub(this.ctx.controls.target).normalize();
      this.ctx.controls.target.copy(c);
      this.ctx.camera.position.copy(c).addScaledVector(dir, r * 1.4);
      return;
    }
    const it = id ? this.items.find((i) => i.id === id) : undefined, pr = it ? peekProto(it.a) : null;
    if (!it || !pr) return;
    const box = pr.box.clone().applyMatrix4(itemMatrix(it));
    const c = box.getCenter(new THREE.Vector3()), r = Math.max(4, box.getSize(new THREE.Vector3()).length());
    const dir = this.ctx.camera.position.clone().sub(this.ctx.controls.target).normalize();
    this.ctx.controls.target.copy(c);
    this.ctx.camera.position.copy(c).addScaledVector(dir, r * 2.2);
  }

  private proxyItem(base: LayoutItem): LayoutItem {
    const p = this.proxy;
    const e = new THREE.Euler().setFromQuaternion(p.quaternion, 'YXZ');
    return clean({
      ...base,
      p: [r3(p.position.x), r3(p.position.y), r3(p.position.z)],
      r: [norm(e.x * R2D), norm(e.y * R2D), norm(e.z * R2D)],
      s: [r3(p.scale.x), r3(p.scale.y), r3(p.scale.z)],
    });
  }
  /** อ่านค่าจากลูกศร: ระหว่างลาก = แสดงผลทันที ; ปล่อยเมาส์ = snap ผิว/ถนน แล้วบันทึกลงข้อมูลฉาก */
  private commitProxy(final: boolean) {
    if (this.piece) {
      this.commitPiece(final);
      return;
    }
    const id = this.selected;
    const base = id ? this.items.find((i) => i.id === id) : undefined;
    if (!base) return;
    let it = this.proxyItem(base);
    if (!final) {
      this.ctx.layer.setItem(it);
      this.updateBox(it);
      return;
    }
    if (this.tc.mode === 'translate') {
      it = this.applyPlacementSnaps(it, false);
    }
    this.setItems(this.items.map((i) => (i.id === it.id ? it : i)));
    this.select(it.id);
  }
  private updateBox(it: LayoutItem) {
    const pr = peekProto(it.a);
    if (!pr || it.id !== this.selected) {
      this.boxHelper.visible = false;
      return;
    }
    this.boxHelper.box.copy(pr.box).applyMatrix4(itemMatrix(it));
    this.boxHelper.visible = true;
  }

  // ---------------- snap ----------------
  private snapXZ(x: number, z: number): [number, number] {
    const g = this.snap.grid;
    return g > 0 ? [Math.round(x / g) * g, Math.round(z / g) * g] : [x, z];
  }
  /** ถนนที่อยู่ใกล้จุด (ภายในครึ่งความกว้าง + 4 ม.) */
  private nearRoad(x: number, z: number): { seg: RoadSeg; yaw: number; t: number; off: number } | null {
    let best: { seg: RoadSeg; yaw: number; t: number; off: number } | null = null, bd = Infinity;
    for (const seg of this.ctx.roads) {
      const [ax, az] = seg.a, [bx, bz] = seg.b, vx = bx - ax, vz = bz - az, L = Math.hypot(vx, vz);
      if (L < 1e-6) continue;
      const ux = vx / L, uz = vz / L, t = (x - ax) * ux + (z - az) * uz;
      if (t < -2 || t > L + 2) continue;
      const off = -(x - ax) * uz + (z - az) * ux, d = Math.abs(off);
      if (d <= seg.w / 2 + 4 && d < bd) {
        bd = d;
        best = { seg, yaw: Math.atan2(-uz, ux) * R2D, t, off };
      }
    }
    return best;
  }
  private applyPlacementSnaps(it: LayoutItem, isNew: boolean): LayoutItem {
    let [x, z] = this.snapXZ(it.p[0], it.p[2]);
    const r: Vec3 = [...(it.r || [0, 0, 0])] as Vec3;
    if (this.snap.road) {
      const nr = this.nearRoad(x, z);
      if (nr) {
        // หันตามแนวถนน (เลือกทิศที่ใกล้มุมเดิมที่สุด) ; ชิ้นถนน (road_tile) ให้แนวกึ่งกลางตรงกับถนนและต่อกันทุก 10 ม.
        const cands = [nr.yaw, nr.yaw + 180, nr.yaw + 90, nr.yaw - 90];
        const pick = it.a === 'road_tile' ? cands.slice(0, 2) : isNew ? [nr.yaw] : cands;
        r[1] = norm(pick.reduce((a, b) => (angDiff(b, r[1]) < angDiff(a, r[1]) ? b : a)));
        if (it.a === 'road_tile') {
          const [ax, az] = nr.seg.a, [bx, bz] = nr.seg.b, L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
          const t = Math.round(nr.t / 10) * 10;
          x = ax + ux * t;
          z = az + uz * t;
        }
      }
    }
    const y = this.snap.surface ? this.ctx.surfaceY(x, z) : it.p[1];
    return clean({ ...it, p: [r3(x), r3(y), r3(z)], r });
  }

  // ---------------- place mode ----------------
  get placing() {
    return this.placeAsset;
  }
  async setPlaceAsset(assetId: string | null) {
    this.placeAsset = assetId;
    if (assetId) {
      this.tc.detach();
      this.boxHelper.visible = false;
      if (this.selected || this.piece) {
        this.selected = null;
        this.piece = null;
        this.ev.onSelect?.(null);
      }
    }
    this.ev.onPlaceMode?.(assetId);
    if (assetId === this.ghostAsset) return;
    this.clearGhost();
    if (!assetId) return;
    this.ghostAsset = assetId;
    const proto = await loadProto(assetId);
    if (!proto || this.ghostAsset !== assetId || this.disposed) return;
    const g = new THREE.Group();
    const gm = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45, depthWrite: false });
    for (const part of proto.parts) g.add(new THREE.Mesh(part.geometry, gm));
    g.visible = false;
    g.renderOrder = 10;
    this.ghost = g;
    this.ctx.scene.add(g);
  }
  rotateGhost(deg: number) {
    this.ghostRot = norm(this.ghostRot + deg);
    if (this.ghost) this.ghost.rotation.y = this.ghostRot * D2R;
  }
  private clearGhost() {
    if (this.ghost) {
      this.ctx.scene.remove(this.ghost);
      const m = this.ghost.children[0] as THREE.Mesh | undefined;
      if (m) (m.material as THREE.Material).dispose();
    }
    this.ghost = null;
    this.ghostAsset = null;
  }

  /** จุดในฉากที่เมาส์ชี้ (ผิวบนสุดของวัตถุ / พื้น y = 0) */
  private hitPoint(precise: boolean): THREE.Vector3 | null {
    this.rc.setFromCamera(this.ndc, this.ctx.camera);
    if (precise && this.snap.surface) {
      const h = this.ctx.pickPoint(this.rc);
      if (h) return h.y < 0 ? h.setY(0) : h;
    }
    const p = new THREE.Vector3();
    return this.rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p);
  }
  private setNdc(e: PointerEvent) {
    const r = this.ctx.dom.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  private onDown = (e: PointerEvent) => {
    this.down = e.button === 0 ? [e.clientX, e.clientY] : null;
  };
  private onMove = (e: PointerEvent) => {
    if (!this.ghost || e.buttons) return;
    const now = performance.now();
    if (now - this.mvT < 30) return;
    this.mvT = now;
    this.setNdc(e);
    const p = this.hitPoint(false);
    if (!p) {
      this.ghost.visible = false;
      return;
    }
    const [x, z] = this.snapXZ(p.x, p.z);
    this.ghost.position.set(x, 0.02, z);
    this.ghost.visible = true;
  };
  private onUp = (e: PointerEvent) => {
    const d = this.down;
    this.down = null;
    if (!d || this.dragging || Math.hypot(e.clientX - d[0], e.clientY - d[1]) > 5) return;
    this.setNdc(e);
    if (this.placeAsset) {
      this.placeHere(this.placeAsset);
      return;
    }
    this.rc.setFromCamera(this.ndc, this.ctx.camera);
    // ไอคอน/ป้ายค่าก่อน (แบบเดียวกับหน้าแผนผัง): ชิ้นที่วางเอง หรือชิ้นโรงงานที่มีจุดนั้น
    const icon = this.ctx.pickIcon(this.rc);
    if (icon?.item) {
      this.select(icon.item);
      return;
    }
    if (icon?.piece) {
      this.selectPiece(icon.piece);
      return;
    }
    const h = this.ctx.layer.pick(this.rc);
    if (h) {
      this.select(h.id);
      return;
    }
    // ไม่โดนชิ้นที่วางเอง → ลองชิ้นอาคาร/จุดของโรงงานเดิม (ชิ้นลูกที่ซ้อนอยู่ เช่น ถังบนดาดฟ้า เลือกได้ด้วย Alt+คลิก → ชิ้นแม่)
    const pid = this.ctx.pickPiece(this.rc);
    const info = pid ? this.ctx.pieces().find((p) => p.id === pid) : undefined;
    this.selectPiece(info && e.altKey && info.parent ? info.parent : pid);
  };
  /** วางที่จุด ndc ปัจจุบัน ; คืน id ชิ้นใหม่ */
  private placeHere(asset: string): string | null {
    if (this.items.length >= MAX_ITEMS) return null;
    const p = this.hitPoint(true);
    if (!p) return null;
    let it: LayoutItem = { id: newItemId(), a: asset, p: [p.x, p.y, p.z], r: [0, this.ghostRot, 0] };
    const sys = assetSys(asset);
    if (sys) {
      it.sys = sys;
      it.pid = nextPointId(sys, this.usedPids());
    }
    it = this.applyPlacementSnaps(it, !this.ghostRot);
    if (!this.snap.surface) it.p[1] = r3(p.y);
    this.pushHistory();
    this.setItems([...this.items, it]);
    return it.id;
  }
  /** ลากโมเดลจากคลังมาปล่อยในฉาก (drag-and-drop) — วางแล้วเลือกชิ้นนั้นทันที */
  dropAt(asset: string, clientX: number, clientY: number) {
    const r = this.ctx.dom.getBoundingClientRect();
    this.ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.setPlaceAsset(null);
    const id = this.placeHere(asset);
    if (id) this.select(id);
  }
  /** เงาตัวอย่างระหว่างลากจากคลัง */
  dragOver(asset: string, clientX: number, clientY: number) {
    if (this.ghostAsset !== asset) void this.setPlaceAsset(asset);
    this.onMove({ clientX, clientY, buttons: 0 } as PointerEvent);
  }
  dragLeave() {
    if (this.ghost) this.ghost.visible = false;
  }
  private onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.redoStep();
      else this.undoStep();
    } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
      e.preventDefault();
      this.redoStep();
    } else if ((e.ctrlKey || e.metaKey) && k === 'd') {
      e.preventDefault();
      this.duplicate(1);
    } else if (k === 'escape') {
      if (this.placeAsset) this.setPlaceAsset(null);
      else this.select(null);
    } else if (k === 'delete' || k === 'backspace') {
      if (this.selected || this.piece) {
        e.preventDefault();
        this.remove();
      }
    } else if (k === 'r' && this.placeAsset) this.rotateGhost(e.shiftKey ? -15 : 15);
    else if (k === 'r' && this.piece && this.piece !== 'wall') {
      const cur = this.pieces[this.piece] || {};
      this.setPieceMove(this.piece, { ...cur, r: norm((cur.r || 0) + (e.shiftKey ? -15 : 15)) });
    } else if (k === 'r' && this.selected) {
      const it = this.items.find((i) => i.id === this.selected)!;
      const r = [...(it.r || [0, 0, 0])] as Vec3;
      r[1] = norm(r[1] + (e.shiftKey ? -15 : 15));
      this.update(it.id, { r });
    } else if (k === 'w') this.setGizmo('translate');
    else if (k === 'e') this.setGizmo('rotate');
    else if (k === 's' && !e.ctrlKey) this.setGizmo('scale');
    else if (k === 'f') this.focus();
  };
}

function angDiff(a: number, b: number) {
  const d = Math.abs(((a - b) % 360) + 360) % 360;
  return Math.min(d, 360 - d);
}
/** ตัดค่าที่เป็นค่าตั้งต้นออก (JSON เล็กลง) */
function clean(it: LayoutItem): LayoutItem {
  const o: LayoutItem = { id: it.id, a: it.a, p: it.p };
  if (it.r && it.r.some((v) => v !== 0)) o.r = it.r;
  if (it.s && it.s.some((v) => v !== 1)) o.s = it.s;
  if (it.c) o.c = it.c;
  if (it.n) o.n = it.n;
  if (it.sys) o.sys = it.sys;
  if (it.pid) o.pid = it.pid;
  if (it.src) o.src = it.src;
  return o;
}
