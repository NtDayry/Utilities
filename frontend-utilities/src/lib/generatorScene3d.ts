/**
 * ฉาก 3 มิติของเครื่องปั่นไฟ (ตู้ครอบเก็บเสียงสีขาวครีม) + ตู้ ATS + เส้นจ่ายไฟไปโหลด — three.js
 * import แบบ lazy จาก components/generator/GeneratorSet3D.tsx (ไม่ถ่วงการโหลดหน้า)
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export interface GenSceneState {
  running: boolean | null;
  alarm: boolean;
  /** ฝั่งที่จ่ายโหลด */
  source: 'mains' | 'gen' | 'switching' | 'none' | null;
  mainsOk: boolean | null;
  offline: boolean;
}

const CREAM = 0xf3ecd9;
const CREAM_DARK = 0xe2d8bf;
const STEEL = 0x5b6470;
const DARK = 0x2b2f36;
const GREEN = 0x10b981;
const AMBER = 0xf59e0b;
const RED = 0xef4444;
const GREY = 0x9ca3af;

export class GeneratorScene3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private host: HTMLElement;
  private ro: ResizeObserver;
  private raf = 0;
  private clock = new THREE.Clock();
  private genBody = new THREE.Group();
  private statusLamp!: THREE.MeshStandardMaterial;
  private atsLamp!: THREE.MeshStandardMaterial;
  private mainsCable!: THREE.MeshStandardMaterial;
  private genCable!: THREE.MeshStandardMaterial;
  private loadCable!: THREE.MeshStandardMaterial;
  private fan!: THREE.Mesh;
  private smoke: THREE.Mesh[] = [];
  private flowDots: { mesh: THREE.Mesh; path: THREE.CurvePath<THREE.Vector3>; t: number; side: 'mains' | 'gen' | 'load' }[] = [];
  private state: GenSceneState = { running: null, alarm: false, source: null, mainsOk: null, offline: true };
  autoRotate = false;

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0xdfe6ee);
    this.scene.fog = new THREE.Fog(0xdfe6ee, 40, 90);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
    this.camera.position.set(9, 6.5, 11);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.5, -2.5);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 45;

    this.build();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.loop();
  }

  private mat(color: number, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1, ...opts });
  }

  private box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = this.scene) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private build() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(12, 20, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20 });
    s.add(sun);

    // พื้นคอนกรีต + ฐานเครื่อง
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), this.mat(0xb9c0c8, { roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    s.add(ground);
    const grid = new THREE.GridHelper(120, 60, 0xa9b0b8, 0xa9b0b8);
    (grid.material as THREE.Material).opacity = 0.35;
    (grid.material as THREE.Material).transparent = true;
    grid.position.y = 0.01;
    s.add(grid);
    this.box(10.5, 0.3, 5, this.mat(0xcfd4da, { roughness: 0.9 }), 0, 0.15, 0);

    // ---- เครื่องปั่นไฟ (ตู้ครอบเก็บเสียงสีขาวครีม)
    const g = this.genBody;
    g.position.set(0, 0.3, 0);
    s.add(g);
    const cream = this.mat(CREAM, { roughness: 0.45 });
    const creamDark = this.mat(CREAM_DARK, { roughness: 0.5 });
    const steel = this.mat(STEEL, { metalness: 0.5, roughness: 0.4 });
    const dark = this.mat(DARK, { roughness: 0.7 });
    // ถังน้ำมันใต้ฐาน (base tank) สีเทาเข้ม
    this.box(8.4, 0.7, 3.2, dark, 0, 0.35, 0, g);
    // ตัวตู้
    this.box(8.2, 3.0, 3.0, cream, 0, 2.2, 0, g);
    // หลังคาโค้งเล็กน้อย (ขอบ)
    this.box(8.4, 0.18, 3.2, creamDark, 0, 3.79, 0, g);
    // ประตูข้าง (เส้นแบ่ง) + มือจับ
    for (const side of [1, -1]) {
      for (let i = -1; i <= 1; i++) {
        this.box(2.3, 2.5, 0.03, creamDark, i * 2.5, 2.2, side * 1.52, g);
        this.box(0.08, 0.35, 0.06, steel, i * 2.5 + 0.9, 2.2, side * 1.55, g);
      }
    }
    // ช่องลมเข้า (louver) ด้านหน้า
    for (let k = 0; k < 9; k++) this.box(0.05, 0.12, 2.4, dark, 4.12, 1.2 + k * 0.28, 0, g);
    // ช่องลมออกด้านหลัง + พัดลม
    this.box(0.05, 2.4, 2.4, dark, -4.12, 2.2, 0, g);
    const fanGeo = new THREE.CylinderGeometry(1.0, 1.0, 0.05, 6);
    this.fan = new THREE.Mesh(fanGeo, steel);
    this.fan.rotation.z = Math.PI / 2;
    this.fan.position.set(-4.16, 2.2, 0);
    g.add(this.fan);
    // แผงหน้าคอนโทรลเลอร์ (DSE) + ไฟสถานะ
    this.box(0.9, 0.7, 0.05, dark, 2.6, 2.6, 1.56, g);
    this.box(0.5, 0.3, 0.02, this.mat(0x3a7f5a, { emissive: 0x1f5a3c, emissiveIntensity: 0.6 }), 2.5, 2.7, 1.6, g);
    this.statusLamp = this.mat(GREY, { emissive: GREY, emissiveIntensity: 0.4 });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 16), this.statusLamp);
    lamp.position.set(2.95, 2.45, 1.6);
    g.add(lamp);
    // ป้ายไฟสถานะบนหลังคา (beacon)
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.35, 16), this.statusLamp);
    beacon.position.set(3.4, 4.05, 1.1);
    g.add(beacon);
    // ท่อไอเสีย
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1.6, 16), steel);
    pipe.position.set(-2.8, 4.6, -0.6);
    pipe.castShadow = true;
    g.add(pipe);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.2, 0.15, 16), dark);
    cap.position.set(-2.8, 5.45, -0.6);
    g.add(cap);
    // ควัน
    const smokeMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, transparent: true, opacity: 0.0, roughness: 1, depthWrite: false });
    for (let i = 0; i < 8; i++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 10), smokeMat.clone());
      puff.position.set(-2.8, 5.6, -0.6);
      puff.userData.phase = i / 8;
      g.add(puff);
      this.smoke.push(puff);
    }

    // ---- ตู้ ATS
    const ats = new THREE.Group();
    ats.position.set(0, 0, -7);
    s.add(ats);
    this.box(2.4, 2.6, 1.0, this.mat(0xd8dde3, { roughness: 0.5 }), 0, 1.3, 0, ats);
    this.box(0.9, 1.2, 0.04, dark, 0, 1.6, 0.52, ats);
    this.atsLamp = this.mat(GREY, { emissive: GREY, emissiveIntensity: 0.5 });
    const al = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 12), this.atsLamp);
    al.position.set(0.7, 2.2, 0.55);
    ats.add(al);

    // ---- เสาไฟหลัก (การไฟฟ้า) และอาคารโหลด
    this.box(0.3, 5, 0.3, this.mat(0x8b8f96), 9, 2.5, -7);
    this.box(2.2, 0.15, 0.15, this.mat(0x8b8f96), 9, 4.8, -7);
    this.box(4, 3.2, 4, this.mat(0xc9d2dc, { roughness: 0.8 }), -9, 1.6, -7);
    this.box(4.2, 0.2, 4.2, this.mat(0x9aa6b2), -9, 3.3, -7);

    // ---- สายไฟ (สีเปลี่ยนตามการจ่าย)
    this.mainsCable = this.mat(GREY, { emissive: 0x000000 });
    this.genCable = this.mat(GREY, { emissive: 0x000000 });
    this.loadCable = this.mat(GREY, { emissive: 0x000000 });
    const cable = (pts: [number, number, number][], m: THREE.Material, side: 'mains' | 'gen' | 'load') => {
      const path = new THREE.CurvePath<THREE.Vector3>();
      for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(new THREE.Vector3(...pts[i]), new THREE.Vector3(...pts[i + 1])));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(path, 64, 0.08, 8, false), m);
      tube.castShadow = true;
      this.scene.add(tube);
      for (let k = 0; k < 6; k++) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), new THREE.MeshBasicMaterial({ color: 0xffffff }));
        dot.visible = false;
        this.scene.add(dot);
        this.flowDots.push({ mesh: dot, path, t: k / 6, side });
      }
    };
    cable([[9, 4.7, -7], [9, 0.15, -7], [1.2, 0.15, -7]], this.mainsCable, 'mains');
    cable([[0, 0.2, -1.6], [0, 0.15, -6.5]], this.genCable, 'gen');
    cable([[-1.2, 0.15, -7], [-7, 0.15, -7]], this.loadCable, 'load');
  }

  update(st: GenSceneState) {
    this.state = st;
    const lampColor = st.offline ? GREY : st.alarm ? RED : st.running ? GREEN : AMBER;
    this.statusLamp.color.setHex(lampColor);
    this.statusLamp.emissive.setHex(lampColor);
    this.atsLamp.color.setHex(st.source === 'gen' ? AMBER : st.source === 'mains' ? GREEN : GREY);
    this.atsLamp.emissive.copy(this.atsLamp.color);
    const on = (m: THREE.MeshStandardMaterial, active: boolean, c: number) => {
      m.color.setHex(active ? c : GREY);
      m.emissive.setHex(active ? c : 0x000000);
      m.emissiveIntensity = active ? 0.35 : 0;
    };
    on(this.mainsCable, st.mainsOk === true && st.source !== 'gen', GREEN);
    on(this.genCable, st.source === 'gen', AMBER);
    on(this.loadCable, st.source === 'gen' || st.source === 'mains', st.source === 'gen' ? AMBER : GREEN);
  }

  setAutoRotate(v: boolean) {
    this.autoRotate = v;
    this.controls.autoRotate = v;
    this.controls.autoRotateSpeed = 0.8;
  }

  resetView() {
    this.camera.position.set(9, 6.5, 11);
    this.controls.target.set(0, 1.5, -2.5);
  }

  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = this.clock.getDelta();
    const t = this.clock.elapsedTime;
    const run = !!this.state.running && !this.state.offline;
    // เครื่องเดิน: พัดลมหมุน, ตัวเครื่องสั่นเล็กน้อย, มีควัน
    this.fan.rotation.x += run ? dt * 18 : 0;
    this.genBody.position.y = 0.3 + (run ? Math.sin(t * 60) * 0.004 : 0);
    for (const p of this.smoke) {
      const m = p.material as THREE.MeshStandardMaterial;
      if (!run) {
        m.opacity = 0;
        continue;
      }
      const ph = (t * 0.35 + p.userData.phase) % 1;
      p.position.set(-2.8 + ph * 0.8, 5.6 + ph * 3, -0.6 - ph * 0.4);
      p.scale.setScalar(0.6 + ph * 2.2);
      m.opacity = 0.45 * (1 - ph);
    }
    // จุดไฟวิ่งตามสายที่จ่ายอยู่
    const active = { mains: this.state.mainsOk === true && this.state.source !== 'gen', gen: this.state.source === 'gen', load: this.state.source === 'gen' || this.state.source === 'mains' };
    for (const d of this.flowDots) {
      d.mesh.visible = !this.state.offline && active[d.side];
      if (!d.mesh.visible) continue;
      d.t = (d.t + dt * 0.25) % 1;
      d.mesh.position.copy(d.path.getPointAt(d.t));
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.controls.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
