/**
 * ฉาก 3 มิติของเครื่องปั่นไฟ (ตู้ครอบเก็บเสียงสีขาว) + ตู้ ATS + หม้อแปลงบนนั่งร้านเสาคู่ (แบบเดียวกับโมเดลโรงงาน) + เส้นจ่ายไฟไปโหลด — three.js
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

const CREAM = 0xfbf9f3;
const CREAM_DARK = 0xefebe0;
const STEEL = 0x5b6470;
const DARK = 0x2b2f36;
const GREEN = 0x10b981;
const AMBER = 0xf59e0b;
const RED = 0xef4444;
const GREY = 0x9ca3af;
const CAM_POS: [number, number, number] = [11, 7.5, 13];
const CAM_TARGET: [number, number, number] = [1, 2.2, -3];
/** ตำแหน่ง/ขนาดหม้อแปลง (ย่อจากขนาดจริงในโมเดลโรงงาน) */
const TRF_POS: [number, number] = [8.5, -7.5];
const TRF_SCALE = 0.68;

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
  private hemi!: THREE.HemisphereLight;
  private sun!: THREE.DirectionalLight;
  private floorMat!: THREE.MeshStandardMaterial;
  private lamps: { head: THREE.MeshStandardMaterial; light: THREE.SpotLight }[] = [];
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
    this.camera.position.set(...CAM_POS);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(...CAM_TARGET);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 45;

    this.build();
    this.setTheme(document.documentElement.classList.contains('dark'));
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
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.1);
    s.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    this.sun = sun;
    sun.position.set(12, 20, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20 });
    s.add(sun);

    // พื้นลานแบบตาราง (กระเบื้องคอนกรีต 2 ม. + ร่องยาแนว) — สีเปลี่ยนตามธีมใน setTheme()
    const tex = this.canvasTex(256, 256, (c, w, h) => {
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#f3f4f6';
      c.fillRect(0, 0, w / 2, h / 2);
      c.fillRect(w / 2, h / 2, w / 2, h / 2);
      c.strokeStyle = '#b6bcc5';
      c.lineWidth = 4;
      c.strokeRect(0, 0, w, h);
      c.beginPath();
      c.moveTo(w / 2, 0);
      c.lineTo(w / 2, h);
      c.moveTo(0, h / 2);
      c.lineTo(w, h / 2);
      c.lineWidth = 2;
      c.stroke();
    });
    tex.repeat.set(30, 30);
    tex.anisotropy = 8;
    this.floorMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0 });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(120, 72), this.floorMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    s.add(ground);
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

    // ---- หม้อแปลงไฟหลัก (การไฟฟ้า) บนนั่งร้านเสาคู่ และอาคารโหลด
    const trfOut = this.buildTransformer();
    this.box(4, 3.2, 4, this.mat(0xc9d2dc, { roughness: 0.8 }), -9, 1.6, -7);
    this.box(4.2, 0.2, 4.2, this.mat(0x9aa6b2), -9, 3.3, -7);

    // ---- โคมไฟส่องลาน (ติดเมื่อธีม dark): แถวเดียวด้านหลังอาคารโหลด / ตู้ ATS / หม้อแปลง
    // ยาวสุดแนว (ขอบซ้ายอาคารโหลด x≈-11 ถึงหม้อแปลง x≈10) ระยะห่างเท่ากัน แขนโคมหันมาทางเครื่อง
    const LAMP_X0 = -11, LAMP_X1 = 10, LAMP_N = 4;
    for (let i = 0; i < LAMP_N; i++) this.buildLamp(LAMP_X0 + ((LAMP_X1 - LAMP_X0) * i) / (LAMP_N - 1), -11, -Math.PI / 2);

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
    cable([[trfOut.x, 0.15, trfOut.z], [trfOut.x, 0.15, -7], [1.2, 0.15, -7]], this.mainsCable, 'mains');
    cable([[0, 0.2, -1.6], [0, 0.15, -6.5]], this.genCable, 'gen');
    cable([[-1.2, 0.15, -7], [-7, 0.15, -7]], this.loadCable, 'load');
  }

  /** canvas texture เล็กๆ สำหรับครีบระบายความร้อน / ป้ายชื่อ */
  private canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d')!, w, h);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  /**
   * หม้อแปลงบนนั่งร้านเสาคู่ — แบบเดียวกับหม้อแปลงในโมเดล 3D โรงงาน (lib/factoryScene3d.ts):
   * เสาคอนกรีตสี่เหลี่ยม 2 ต้น คาดแถบขาว, คานรับหม้อแปลง, คอนสาย/ลูกถ้วย, คัทเอาท์, กับดักฟ้าผ่า, ท่อร้อยสายแรงต่ำลงดิน
   * พิกัดภายในกลุ่ม: x = ตามแนวสายแรงสูง, z+ = ด้านหน้า · คืนตำแหน่งโลกของโคนท่อร้อยสายแรงต่ำ (ต้นสายไป ATS)
   */
  private buildTransformer(): THREE.Vector3 {
    const g = new THREE.Group();
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const add = (ge: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
      const o = new THREE.Mesh(ge, m);
      o.position.set(x, y, z);
      o.rotation.set(rx, ry, rz);
      o.castShadow = true;
      o.receiveShadow = true;
      g.add(o);
      return o;
    };
    const cab = (pts: [number, number, number][], r: number, m: THREE.Material) => {
      const o = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), 24, r, 6), m);
      o.castShadow = true;
      g.add(o);
    };
    const Bx = (a: number, b: number, c: number) => new THREE.BoxGeometry(a, b, c);
    const Cy = (r1: number, r2: number, h: number, n = 12) => new THREE.CylinderGeometry(r1, r2, h, n);
    const cn = this.mat(0xcfcfc8, { roughness: 0.9 });
    const armM = this.mat(0x4a4f57);
    const blk = this.mat(0x15171a, { roughness: 0.7 });
    const whP = this.mat(0xe9e5dc, { roughness: 0.3 });
    const brn = this.mat(0x3a1f18, { roughness: 0.35 });
    const gry = this.mat(0xb0b4b8, { metalness: 0.4, roughness: 0.5 });
    const tkM = this.mat(0xc4c8cc, { metalness: 0.45, roughness: 0.45 });
    const bandM = this.mat(0xf2f2ee, { roughness: 0.4 });
    const stl = this.mat(0x8f969f, { metalness: 0.6, roughness: 0.4 });
    const cndM = this.mat(0xb7bcc2, { metalness: 0.7, roughness: 0.35 });
    const fin = (n: number) => {
      const t = this.canvasTex(16, 16, (c, w, h) => {
        c.fillStyle = '#d3d6da';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#8e9399';
        c.fillRect(0, 0, 5, h);
      });
      t.repeat.set(n, 1);
      return new THREE.MeshStandardMaterial({ map: t, metalness: 0.4, roughness: 0.5 });
    };
    const finZ = fin(16);
    const finX = fin(9);
    const plM = new THREE.MeshStandardMaterial({
      map: this.canvasTex(128, 64, (c, w, h) => {
        c.fillStyle = '#fff';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#222';
        c.font = 'bold 30px sans-serif';
        c.textAlign = 'center';
        c.fillText('PEA-TR', w / 2, 40);
      }),
    });

    const PX = 1.75, H = 13, bY = 4.2, tY = bY + 0.225, cY = 9.4, aY = 8.1, cz = 0.3;
    // เสาคอนกรีตสี่เหลี่ยมเรียว 2 ต้น + แถบขาวสะท้อนแสง + ฐาน + คอนสาย 2 ชั้น + ลูกถ้วย
    for (const sgn of [-1, 1]) {
      const px = sgn * PX;
      add(Cy(0.14, 0.21, H, 4), cn, px, H / 2, 0, 0, Math.PI / 4);
      add(Cy(0.205, 0.205, 0.8, 4), bandM, px, 3, 0, 0, Math.PI / 4);
      add(Bx(0.7, 0.3, 0.7), cn, px, 0.15, 0);
      for (const yy of [H - 0.6, H - 1.3]) add(Bx(0.12, 0.12, 3.4), armM, px, yy, 0);
      for (const iz of [-1.4, 0, 1.4]) {
        add(Cy(0.05, 0.07, 0.25, 10), brn, px, H - 0.6 + 0.19, iz);
        add(Cy(0.09, 0.09, 0.03, 10), brn, px, H - 0.6 + 0.12, iz);
        add(Cy(0.055, 0.055, 0.35, 10), brn, px, H - 1.3, iz, 0, 0, Math.PI / 2);
      }
      for (const t of [-1, 1]) add(Bx(0.05, 0.95, 0.05), armM, px, H - 1.0, t * 0.42, t * 0.85, 0, 0);
    }
    // คานคอนกรีตคู่รับหม้อแปลง + คานรองขวาง
    for (const t of [-1, 1]) add(Bx(5.2, 0.45, 0.22), cn, 0, bY, t * 0.36);
    for (const sx of [-0.45, 0.45]) add(Bx(0.22, 0.12, 0.95), cn, sx, bY + 0.17, 0);
    // ตัวหม้อแปลง: ถัง + ครีบรอบด้าน + ฝา + ป้ายชื่อ + conservator + breather + บุชชิ่ง
    add(Bx(1.2, 0.1, 0.8), tkM, 0, tY + 0.05, 0);
    add(Bx(1.1, 1.0, 0.75), tkM, 0, tY + 0.6, 0);
    for (const t of [-1, 1]) {
      add(Bx(1.05, 0.85, 0.28), [tkM, tkM, tkM, tkM, finZ, finZ], 0, tY + 0.57, t * 0.515);
      add(Bx(0.26, 0.85, 0.6), [finX, finX, tkM, tkM, tkM, tkM], t * 0.68, tY + 0.57, 0);
    }
    add(Bx(1.25, 0.08, 0.9), tkM, 0, tY + 1.14, 0);
    add(Bx(0.02, 0.2, 0.34), plM, 0.82, tY + 0.6, 0);
    for (const sx of [-0.3, 0.3]) add(Bx(0.06, 0.22, 0.06), tkM, sx, tY + 1.28, -0.25);
    add(Cy(0.22, 0.22, 0.95, 18), tkM, -0.05, tY + 1.55, -0.25, 0, 0, Math.PI / 2);
    add(Cy(0.23, 0.23, 0.04, 18), bandM, 0.44, tY + 1.55, -0.25, 0, 0, Math.PI / 2);
    add(Cy(0.05, 0.05, 0.25, 10), this.mat(0x3d8fd0, { roughness: 0.4 }), -0.62, tY + 1.25, -0.25);
    const hvX = [-0.35, 0, 0.35];
    const lvX = [-0.42, -0.14, 0.14, 0.42];
    for (const hx of hvX) {
      add(Cy(0.08, 0.08, 0.1, 10), tkM, hx, tY + 1.23, 0.15);
      add(Cy(0.045, 0.07, 0.48, 10), brn, hx, tY + 1.52, 0.15);
      for (let k = 0; k < 3; k++) add(Cy(0.085, 0.085, 0.025, 10), brn, hx, tY + 1.38 + k * 0.12, 0.15);
    }
    for (const lx of lvX) {
      add(Cy(0.04, 0.05, 0.22, 8), blk, lx, tY + 1.29, 0.38);
      add(Cy(0.05, 0.05, 0.05, 8), whP, lx, tY + 1.42, 0.38);
    }
    // คอนเหล็กระหว่างเสา 2 ระดับ: คัทเอาท์ฟิวส์ (บน) และกับดักฟ้าผ่า (ล่าง)
    for (const yy of [cY, aY]) for (const t of [-1, 1]) add(Bx(2 * PX + 0.3, 0.1, 0.08), armM, 0, yy, t * cz);
    for (const t of [-1, 1]) add(Bx(0.05, cY - aY, 0.05), armM, 0, (cY + aY) / 2, t * cz);
    [-1, 0, 1].forEach((lx, i) => {
      add(Bx(0.08, 0.12, 0.16), gry, lx, cY + 0.08, cz + 0.08);
      add(Cy(0.05, 0.05, 0.42, 10), brn, lx, cY + 0.3, cz + 0.12, 0.35);
      add(Cy(0.032, 0.032, 0.5, 8), gry, lx, cY + 0.3, cz + 0.3, 0.35);
      add(Bx(0.1, 0.06, 0.12), gry, lx, cY + 0.56, cz + 0.36);
      add(Bx(0.1, 0.06, 0.12), gry, lx, cY + 0.05, cz + 0.22);
      add(Bx(0.1, 0.06, 0.14), gry, lx, aY + 0.08, cz + 0.06);
      add(Cy(0.055, 0.06, 0.4, 10), brn, lx, aY + 0.32, cz + 0.06);
      for (let k = 0; k < 4; k++) add(Cy(0.085, 0.085, 0.02, 10), brn, lx, aY + 0.17 + k * 0.1, cz + 0.06);
      add(Cy(0.03, 0.03, 0.06, 8), gry, lx, aY + 0.55, cz + 0.06);
      const hx = hvX[i];
      cab([[lx, cY + 0.03, cz + 0.24], [lx * 1.08, (cY + aY) / 2 + 0.25, cz + 0.45], [lx, aY + 0.58, cz + 0.06]], 0.02, blk);
      cab([[lx, aY + 0.58, cz + 0.06], [lx * 0.9 + 0.1, aY - 0.6, cz + 0.5], [hx * 1.3, tY + 2.3, 0.45], [hx, tY + 1.77, 0.15]], 0.02, blk);
    });
    // ท่อร้อยสายแรงต่ำ 3 ท่อลงดินข้างเสาขวา + เข็มขัดรัด + โครงเหล็ก
    const cX = [PX + 0.32, PX + 0.45, PX + 0.58], cZ = 0.12, cTop = tY + 0.2;
    for (const xx of cX) {
      add(Cy(0.05, 0.05, cTop, 10), cndM, xx, cTop / 2, cZ);
      add(Cy(0.05, 0.05, 0.35, 10), cndM, xx - 0.1, cTop + 0.12, cZ + 0.05, 0, 0, 0.9);
    }
    for (const yy of [1, 2.2, 3.4]) add(Bx(0.5, 0.04, 0.14), stl, PX + 0.4, yy, cZ);
    add(Bx(0.06, 1.2, 0.06), stl, PX + 0.75, 0.6, cZ);
    add(Bx(0.6, 0.06, 0.06), stl, PX + 0.45, 1.15, cZ);
    lvX.forEach((lx, i) => cab([[lx, tY + 1.45, 0.38], [(lx + PX) / 2, tY + 1.6, 0.62], [cX[i % 3] - 0.2, cTop + 0.35, cZ + 0.1]], 0.03, blk));
    // แท่นเหล็กข้างเสาซ้าย
    add(Bx(1.3, 0.06, 0.8), stl, -PX - 0.75, tY + 1.0, 0);
    for (const t of [-1, 1]) add(Bx(0.05, 1.15, 0.05), stl, -PX - 0.55, tY + 0.55, t * 0.35, 0, 0, -0.75);
    g.scale.setScalar(TRF_SCALE);
    g.position.set(TRF_POS[0], 0, TRF_POS[1]);
    g.rotation.y = -0.35;
    this.scene.add(g);
    g.updateMatrixWorld(true);
    return g.localToWorld(V(cX[1], 0, cZ));
  }

  /** เสาโคมไฟส่องลาน: เสาเหล็ก + แขน + โคม LED (ไฟจริงเปิดเฉพาะธีม dark) */
  private buildLamp(x: number, z: number, ry: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    g.scale.setScalar(1.45); // เสาใหญ่ขึ้น (สูง ~9 ม.)
    this.scene.add(g);
    const pole = this.mat(0x6b7280, { metalness: 0.6, roughness: 0.4 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.4, 16), this.mat(0xc7ccd3, { roughness: 0.9 }));
    base.position.y = 0.2;
    g.add(base);
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 6, 12), pole);
    p.position.y = 3.2;
    p.castShadow = true;
    g.add(p);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6, 10), pole);
    arm.rotation.z = Math.PI / 2 - 0.12;
    arm.position.set(0.75, 6.15, 0);
    g.add(arm);
    this.box(0.8, 0.14, 0.36, this.mat(0x4b5563, { metalness: 0.5, roughness: 0.4 }), 1.55, 6.25, 0, g);
    const head = this.mat(0xf8fafc, { emissive: 0xfff4d6, emissiveIntensity: 0 });
    this.box(0.7, 0.04, 0.3, head, 1.55, 6.16, 0, g);
    const light = new THREE.SpotLight(0xfff1d0, 0, 32, Math.PI / 3.2, 0.6, 1.4);
    light.position.set(1.55, 6.1, 0);
    light.target.position.set(2.6, 0, 0);
    g.add(light, light.target);
    this.lamps.push({ head, light });
  }

  /** ธีม dark / light: ฟ้า/หมอก, สีพื้นตาราง, ความสว่างแสง และโคมไฟ */
  setTheme(isDark: boolean) {
    const bg = new THREE.Color(isDark ? 0x0f172a : 0xdfe6ee);
    this.scene.background = bg;
    (this.scene.fog as THREE.Fog).color.copy(bg);
    this.floorMat.color.set(isDark ? 0x4a5566 : 0xc9cfd6);
    this.hemi.intensity = isDark ? 0.35 : 1.1;
    this.hemi.groundColor.set(isDark ? 0x1e293b : 0x8a8f99);
    this.sun.intensity = isDark ? 0.25 : 1.6;
    for (const l of this.lamps) {
      l.light.intensity = isDark ? 110 : 0;
      l.head.emissiveIntensity = isDark ? 1.4 : 0;
    }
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
    this.camera.position.set(...CAM_POS);
    this.controls.target.set(...CAM_TARGET);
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
