/**
 * ฉาก 3 มิติของชิลเลอร์ (หน้ารายละเอียด /chiller?id=) — ใช้แบบโมเดลเดียวกับผัง 3D โรงงาน (lib/factoryScene3d.ts):
 *  - 'yard' (o_chiller ลานข้างโรงงาน): โมดูลกล่องสีขาว 2.4 × 1.3 × 2.3 ม. ด้านหน้าเป็นคอยล์ตัว V, พัดลมบนหลังคา 1–2 ตัว/โมดูล (FAN1 = Sys1, FAN2 = Sys2),
 *            ผนังปูนเตี้ย, ตู้ควบคุม, ปั๊มน้ำ 2 ชุด, ท่อน้ำกลับ/น้ำเย็นออก
 *  - 'roof' (o_b5chiller บนดาดฟ้าอาคาร 5): เครื่องยาว คอยล์ตัว V สองด้านยาว, พัดลม 2 ตัว/เครื่อง, แผงควบคุมข้างเครื่อง, ท่อหุ้มฉนวน
 * จำนวนโมดูลตามจุดชิลเลอร์ (moduleCount) ; สถานะ: พัดลมหมุนเมื่อคอมฯ ทำงาน, ไฟสถานะคอมฯ แต่ละตัว, ไฟตู้ควบคุม, จุดน้ำไหลในท่อ
 * ธีม dark / light แบบเดียวกับเครื่องปั่นไฟ (lib/generatorScene3d.ts) — import แบบ lazy จาก components/chiller/Chiller3D.tsx
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export type ChillerVariant = 'yard' | 'roof';
/** รูปแบบเครื่อง: box = กล่องเรียบไม่มีคอยล์, fans ต่อโมดูล, length = ความยาวโมดูล */
export interface ChillerLook {
  box: boolean;
  fans: 1 | 2;
  length: 'S' | 'M' | 'L';
}
/** ความยาวโมดูล (ม.) */
const YARD_LEN = { S: 2.4, M: 3.2, L: 4 };
const ROOF_LEN = { S: 5.6, M: 6.4, L: 7.4 };
export interface ChillerSceneState {
  on: boolean | null;
  offline: boolean;
  alarm: boolean;
  /** สถานะคอมฯ ต่อโมดูล: 1 standby, 2 run */
  modules: { sys1: number | null; sys2: number | null }[];
}

const GREEN = 0x10b981;
const AMBER = 0xf59e0b;
const RED = 0xef4444;
const GREY = 0x9ca3af;
const CYAN = 0x22d3ee;
const ORANGE = 0xfb923c;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export class ChillerScene3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private host: HTMLElement;
  private ro: ResizeObserver;
  private raf = 0;
  private clock = new THREE.Clock();
  private hemi!: THREE.HemisphereLight;
  private sun!: THREE.DirectionalLight;
  private floorMat!: THREE.MeshStandardMaterial;
  private lamps: { head: THREE.MeshStandardMaterial; light: THREE.SpotLight }[] = [];
  /** พัดลม: index โมดูล + คอมฯ ที่ผูก (0 = ตัวใดก็ได้ในโมดูล, 1/2 = sys1/sys2) */
  private fans: { mesh: THREE.Object3D; mod: number; sys: 0 | 1 | 2 }[] = [];
  private compLamps: { mat: THREE.MeshStandardMaterial; mod: number; sys: 1 | 2 }[] = [];
  private cabinetLamp!: THREE.MeshStandardMaterial;
  private flowDots: { mesh: THREE.Mesh; path: THREE.CurvePath<THREE.Vector3>; t: number; kind: 'supply' | 'return' }[] = [];
  private camPos: [number, number, number];
  private camTarget: [number, number, number];
  /** ผู้ใช้หมุน/ซูมเองแล้ว → ไม่ปรับกล้องอัตโนมัติตอนเปลี่ยนขนาด */
  private userMoved = false;
  private state: ChillerSceneState = { on: null, offline: true, alarm: false, modules: [] };

  constructor(host: HTMLElement, variant: ChillerVariant, modules: number, look: ChillerLook) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color(0xdfe6ee);
    this.scene.fog = new THREE.Fog(0xdfe6ee, 40, 90);

    const n = Math.max(1, Math.min(8, modules || 1));
    /** ส่วนที่ยาวกว่าแบบ S → ถอยกล้อง + เลื่อนจุดมองตามกลางเครื่อง */
    const ext = variant === 'yard' ? YARD_LEN[look.length] - YARD_LEN.S : ROOF_LEN[look.length] - ROOF_LEN.S;
    const span = (variant === 'yard' ? n * 1.9 + 4 : n * 3.2 + 4) + ext;
    // กรอบภาพแน่นขึ้น: ตัวเครื่องกว้างราว 70% ของภาพ
    this.camPos = variant === 'yard' ? [-(span * 0.38 + 1.6), span * 0.38 + 2.4, span * 0.32 + 4.2] : [span * 0.16 + 2.4, span * 0.42 + 2.2, -(span * 0.46 + 2)];
    this.camTarget = variant === 'yard' ? [0.6 + ext / 2, 0.4, 1.8] : [1.8, 0.6, -0.6];
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
    this.camera.position.set(...this.camPos);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(...this.camTarget);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 50;
    this.controls.addEventListener('start', () => {
      this.userMoved = true;
    });

    this.buildEnv();
    if (variant === 'yard') this.buildYard(n, look);
    else this.buildRoof(n, look);
    this.setTheme(document.documentElement.classList.contains('dark'));
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.loop();
  }

  // ---------------------------------------------------------------- ตัวช่วย
  private mat(color: number, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1, ...opts });
  }
  private mesh(geo: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], x: number, y: number, z: number, shadow = true, parent: THREE.Object3D = this.scene) {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = shadow;
    o.receiveShadow = true;
    parent.add(o);
    return o;
  }
  private box(w: number, h: number, d: number, m: THREE.Material | THREE.Material[], x: number, y: number, z: number, shadow = true) {
    return this.mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z, shadow);
  }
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
  /** ลายฟินอะลูมิเนียม (เส้นตั้งถี่) + ท่อทองแดงแนวนอน — ใช้เป็น pattern ของหน้าคอยล์ */
  private finCanvas() {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#aeb6bf';
    g.fillRect(0, 0, 64, 64);
    for (let x = 0; x < 64; x += 2) {
      g.fillStyle = x % 4 ? '#8d959f' : '#c7ced6';
      g.fillRect(x, 0, 1, 64);
    }
    g.fillStyle = 'rgba(184,115,51,0.55)'; // ท่อทองแดงผ่านฟิน
    for (let y = 6; y < 64; y += 16) g.fillRect(0, y, 64, 2);
    return c;
  }
  /** คอยล์ตัว V (แบบโมเดลโรงงาน) — แผงคอยล์ 2 แผงเอียงเข้าหากัน มีลายฟิน, หัวท่อทองแดงบน/ล่าง, กรอบเหล็ก */
  private vCoilTex() {
    const fin = this.finCanvas();
    const t = this.canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#eef0f2';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#1f2329'; // ช่องมืดหลังคอยล์
      g.fillRect(w * 0.05, h * 0.07, w * 0.9, h * 0.86);
      const pat = g.createPattern(fin, 'repeat')!;
      const panel = (pts: [number, number][]) => {
        g.beginPath();
        g.moveTo(pts[0][0] * w, pts[0][1] * h);
        for (const p of pts.slice(1)) g.lineTo(p[0] * w, p[1] * h);
        g.closePath();
        g.fillStyle = pat;
        g.fill();
        g.strokeStyle = '#6b7280';
        g.lineWidth = 2;
        g.stroke();
      };
      panel([[0.06, 0.08], [0.3, 0.08], [0.48, 0.92], [0.4, 0.92]]);
      panel([[0.94, 0.08], [0.7, 0.08], [0.52, 0.92], [0.6, 0.92]]);
      g.fillStyle = '#b87333'; // หัวท่อทองแดง (header) บน / ล่าง
      g.fillRect(w * 0.06, h * 0.07, w * 0.24, h * 0.025);
      g.fillRect(w * 0.7, h * 0.07, w * 0.24, h * 0.025);
      g.fillRect(w * 0.4, h * 0.905, w * 0.2, h * 0.02);
      g.strokeStyle = '#c4c8ce'; // กรอบ
      g.lineWidth = 6;
      g.strokeRect(3, 3, w - 6, h - 6);
    });
    t.anisotropy = 8;
    return t;
  }
  /** หน้าคอยล์ตรง (ข้างเครื่อง) — ฟินเต็มแผง + U-bend ทองแดงที่ขอบ + กรอบ */
  private finTex() {
    const fin = this.finCanvas();
    const t = this.canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#eef0f2';
      g.fillRect(0, 0, w, h);
      g.fillStyle = g.createPattern(fin, 'repeat')!;
      g.fillRect(w * 0.06, h * 0.06, w * 0.88, h * 0.82);
      g.fillStyle = '#b87333';
      for (let y = h * 0.1; y < h * 0.86; y += h * 0.0625) {
        g.beginPath();
        g.arc(w * 0.045, y, w * 0.012, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#d5d9de'; // แผงล่าง (ห้องคอมฯ)
      g.fillRect(0, h * 0.9, w, h * 0.1);
      g.strokeStyle = '#c4c8ce';
      g.lineWidth = 6;
      g.strokeRect(3, 3, w - 6, h - 6);
    });
    t.anisotropy = 8;
    return t;
  }
  /** แผงด้านหลัง: ฝาเปิดซ่อมบำรุง 2 บาน, ช่องระบายห้องคอมเพรสเซอร์ (louver), ป้ายชื่อ */
  private panelTex() {
    return this.canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#eceef1';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#b9bfc7';
      g.lineWidth = 3;
      g.strokeRect(w * 0.05, h * 0.05, w * 0.42, h * 0.9);
      g.strokeRect(w * 0.53, h * 0.05, w * 0.42, h * 0.9);
      g.fillStyle = '#4b5563'; // ช่องระบาย
      for (let y = h * 0.55; y < h * 0.9; y += h * 0.045) {
        g.fillRect(w * 0.09, y, w * 0.34, h * 0.018);
        g.fillRect(w * 0.57, y, w * 0.34, h * 0.018);
      }
      g.fillStyle = '#9ca3af'; // มือจับ
      g.fillRect(w * 0.43, h * 0.35, w * 0.02, h * 0.12);
      g.fillRect(w * 0.55, h * 0.35, w * 0.02, h * 0.12);
      g.fillStyle = '#1e3a8a'; // ป้ายชื่อ
      g.fillRect(w * 0.12, h * 0.12, w * 0.28, h * 0.1);
      g.fillStyle = '#ffffff';
      g.font = `bold ${Math.round(h * 0.05)}px sans-serif`;
      g.fillText('CHILLER', w * 0.14, h * 0.19);
    });
  }
  /** ห้องปั๊ม/ห้องท่อเล็ก ๆ: ผนัง, หลังคาพื้นเรียบยื่น + กันตก, ประตู, ช่องระบายอากาศ ; ด้าน -x = ผนังที่ท่อวิ่งเข้า */
  private pipeRoom(x0: number, y0: number, cz: number, w: number, d: number, h: number) {
    const cx = x0 + w / 2;
    const wallM = this.mat(0xe7e3da, { roughness: 0.9 });
    this.box(w, h, d, wallM, cx, y0 + h / 2, cz);
    this.box(w + 0.4, 0.15, d + 0.4, this.mat(0x9aa1a9, { roughness: 0.8 }), cx, y0 + h + 0.075, cz); // หลังคา
    this.box(w + 0.4, 0.25, 0.08, wallM, cx, y0 + h + 0.27, cz - d / 2 - 0.16); // กันตก
    this.box(w + 0.4, 0.25, 0.08, wallM, cx, y0 + h + 0.27, cz + d / 2 + 0.16);
    this.box(0.08, 0.04, d + 0.4, this.mat(0x9aa1a9), x0 - 0.16, y0 + h + 0.17, cz, false);
    const doorH = Math.min(2.1, h - 0.4);
    this.box(0.9, doorH, 0.05, this.mat(0x6b7280, { metalness: 0.4, roughness: 0.5 }), cx, y0 + doorH / 2, cz + d / 2 + 0.02); // ประตู
    this.box(0.04, 0.04, 0.12, this.mat(0xd1d5db, { metalness: 0.6 }), cx + 0.32, y0 + doorH / 2, cz + d / 2 + 0.08, false);
    const lv = this.canvasTex(64, 64, (g, cw, ch) => {
      g.fillStyle = '#9aa1a9';
      g.fillRect(0, 0, cw, ch);
      g.fillStyle = '#374151';
      for (let y = 4; y < ch; y += 8) g.fillRect(3, y, cw - 6, 3);
    });
    this.box(0.05, 0.6, 0.9, new THREE.MeshStandardMaterial({ map: lv, roughness: 0.6 }), x0 + w + 0.02, y0 + h - 0.7, cz, false); // ช่องระบายอากาศ
  }
  /** ปลอกท่อผ่านผนัง + หน้าแปลน (หันแกนตาม x) */
  private flange(x: number, y: number, z: number, r: number) {
    const m = this.mat(0x9ca3af, { metalness: 0.7, roughness: 0.35 });
    this.mesh(new THREE.CylinderGeometry(r + 0.08, r + 0.08, 0.06, 20).rotateZ(Math.PI / 2), m, x - 0.03, y, z, false);
    this.mesh(new THREE.CylinderGeometry(r + 0.03, r + 0.03, 0.2, 20).rotateZ(Math.PI / 2), m, x - 0.15, y, z, false);
  }
  /** ใบพัดลม (หมุนรอบแกน y) */
  private fan(r: number, x: number, y: number, z: number, mod: number, sys: 0 | 1 | 2) {
    const housing = this.mat(0xeef0f2, { roughness: 0.55, metalness: 0.25 });
    this.mesh(new THREE.CylinderGeometry(r + 0.07, r + 0.07, 0.4, 24), housing, x, y, z);
    this.mesh(new THREE.CylinderGeometry(r, r, 0.02, 24), this.mat(0x2b2e33), x, y + 0.21, z, false);
    const blades = new THREE.Group();
    blades.position.set(x, y + 0.23, z);
    const bm = this.mat(0x9aa3ad, { metalness: 0.5, roughness: 0.4 });
    for (let k = 0; k < 4; k++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(r * 0.9, 0.02, 0.16), bm);
      b.position.x = r * 0.45;
      const arm = new THREE.Group();
      arm.rotation.y = (k * Math.PI) / 2;
      arm.add(b);
      blades.add(arm);
    }
    blades.add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 12), this.mat(0x3a3f47)));
    this.scene.add(blades);
    // ตะแกรงพัดลม (grille) วงแหวน 3 วง + ซี่ 4 ซี่ — ไม่หมุน
    const gm = this.mat(0x3a3f47, { metalness: 0.6, roughness: 0.4 });
    for (const k of [0.35, 0.65, 0.95]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r * k, 0.012, 6, 36), gm);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, y + 0.3, z);
      this.scene.add(ring);
    }
    for (let k = 0; k < 2; k++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(r * 2, 0.02, 0.025), gm);
      bar.rotation.y = (k * Math.PI) / 2;
      bar.position.set(x, y + 0.3, z);
      this.scene.add(bar);
    }
    this.fans.push({ mesh: blades, mod, sys });
  }
  private lampMat() {
    return this.mat(GREY, { emissive: GREY, emissiveIntensity: 0.5 });
  }
  /** ป้ายชื่อโมดูล (sprite) */
  private label(text: string, x: number, y: number, z: number) {
    const tex = this.canvasTex(128, 64, (g, w, h) => {
      g.fillStyle = 'rgba(15,23,42,0.78)';
      g.beginPath();
      g.roundRect(4, 8, w - 8, h - 16, 12);
      g.fill();
      g.fillStyle = '#ffffff';
      g.font = 'bold 30px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, w / 2, h / 2 + 1);
    });
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
    s.scale.set(1.1, 0.55, 1);
    s.position.set(x, y, z);
    this.scene.add(s);
  }
  private pipe(pts: THREE.Vector3[], r: number, m: THREE.Material, flow?: 'supply' | 'return') {
    const path = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
    const tube = new THREE.Mesh(new THREE.TubeGeometry(path, Math.max(8, pts.length * 12), r, 10, false), m);
    tube.castShadow = true;
    this.scene.add(tube);
    for (let i = 1; i < pts.length - 1; i++) this.mesh(new THREE.SphereGeometry(r, 12, 8), m, pts[i].x, pts[i].y, pts[i].z);
    if (!flow) return;
    const dm = new THREE.MeshBasicMaterial({ color: flow === 'supply' ? CYAN : ORANGE });
    const count = Math.max(3, Math.round(path.getLength() / 1.6));
    for (let k = 0; k < count; k++) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(r * 0.75, 10, 10), dm);
      dot.visible = false;
      this.scene.add(dot);
      this.flowDots.push({ mesh: dot, path, t: k / count, kind: flow });
    }
  }
  private buildLamp(x: number, z: number, ry: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    this.scene.add(g);
    // ไม่มีเสา/โคม (เจ้าของขอเอาออก) — เหลือแค่แสงส่องลานตอนธีมมืด
    const head = this.mat(0xf8fafc, { emissive: 0xfff4d6, emissiveIntensity: 0 });
    const light = new THREE.SpotLight(0xfff1d0, 0, 30, Math.PI / 3, 0.6, 1.4);
    light.position.set(0.5, 6.1, 0);
    light.target.position.set(3, 0, 0);
    g.add(light, light.target);
    this.lamps.push({ head, light });
  }

  // ---------------------------------------------------------------- ฉากพื้นฐาน (แบบเครื่องปั่นไฟ)
  private buildEnv() {
    const s = this.scene;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.1);
    s.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    this.sun = sun;
    sun.position.set(12, 20, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 });
    s.add(sun);
    const tex = this.canvasTex(256, 256, (c, w, h) => {
      c.fillStyle = '#ffffff';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#f3f4f6';
      c.fillRect(0, 0, w / 2, h / 2);
      c.fillRect(w / 2, h / 2, w / 2, h / 2);
      c.strokeStyle = '#b6bcc5';
      c.lineWidth = 4;
      c.strokeRect(0, 0, w, h);
    });
    tex.repeat.set(30, 30);
    tex.anisotropy = 8;
    this.floorMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0 });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(120, 72), this.floorMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    s.add(ground);
  }

  /** ตู้ควบคุม + ไฟสถานะ */
  private cabinet(x: number, z: number, ry: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    this.scene.add(g);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 2, 1.4), this.mat(0xd9dde2, { metalness: 0.3, roughness: 0.5 }));
    body.position.y = 1.15;
    body.castShadow = true;
    g.add(body);
    const hmi = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.45, 0.7), this.mat(0x1d4ed8, { emissive: 0x1e3a8a, emissiveIntensity: 0.6 }));
    hmi.position.set(0.31, 1.45, 0);
    g.add(hmi);
    this.cabinetLamp = this.lampMat();
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 14), this.cabinetLamp);
    lamp.position.set(0.32, 1.9, 0.5);
    g.add(lamp);
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.25, 14), this.cabinetLamp);
    beacon.position.set(0, 2.28, 0.45);
    g.add(beacon);
  }

  // ---------------------------------------------------------------- ระบบท่อน้ำ (ใช้ร่วมทั้ง 2 แบบ)
  /** วาล์วผีเสื้อ: แผ่นวงกลม + ก้าน/คันโยกด้านบน (axis = แนวท่อ) */
  private valve(x: number, y: number, z: number, r: number, axis: 'x' | 'z', color = 0xb91c1c) {
    const g = new THREE.CylinderGeometry(r + 0.05, r + 0.05, 0.09, 18);
    if (axis === 'x') g.rotateZ(Math.PI / 2);
    else g.rotateX(Math.PI / 2);
    const m = this.mat(color, { metalness: 0.4, roughness: 0.5 });
    this.mesh(g, m, x, y, z, false);
    this.box(0.04, 0.18, 0.04, this.mat(0x6b7280, { metalness: 0.6 }), x, y + r + 0.12, z, false);
    this.box(axis === 'x' ? 0.04 : 0.3, 0.04, axis === 'x' ? 0.3 : 0.04, m, x, y + r + 0.22, z, false);
  }
  /** ข้อต่ออ่อน (ยาง) + แหวนสีที่หัวต่อเครื่อง (ส้ม = น้ำเข้า/กลับ, ฟ้า = น้ำออก/จ่าย) — ท่อตามแกน x, dir = ทิศจากหัวต่อไปหา header */
  private nozzle(x: number, y: number, z: number, r: number, dir: number, kind: 'supply' | 'return') {
    const ring = new THREE.CylinderGeometry(r + 0.05, r + 0.05, 0.05, 18).rotateZ(Math.PI / 2);
    this.mesh(ring, new THREE.MeshBasicMaterial({ color: kind === 'supply' ? CYAN : ORANGE }), x + dir * 0.03, y, z, false);
    const flex = new THREE.CylinderGeometry(r + 0.025, r + 0.025, 0.2, 14).rotateZ(Math.PI / 2);
    this.mesh(flex, this.mat(0x111827, { roughness: 0.9 }), x + dir * 0.18, y, z, false);
  }
  /** ปั๊มหอยโข่งแบบ inline บนท่อแนว z: ฐาน + ตัวเรือน + มอเตอร์ */
  private pump(x: number, y: number, z: number, yFloor: number) {
    const pmM = this.mat(0x2f62b8, { metalness: 0.4, roughness: 0.45 });
    this.box(0.55, 0.1, 0.9, this.mat(0x3b4048, { metalness: 0.5, roughness: 0.5 }), x, yFloor + 0.05, z);
    this.box(0.12, y - yFloor - 0.1, 0.12, this.mat(0x4b5563), x, yFloor + (y - yFloor) / 2, z, false);
    this.mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.3, 18).rotateX(Math.PI / 2), pmM, x, y, z);
    this.mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.45, 16), pmM, x, y + 0.38, z);
    this.mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 12), this.mat(0x9ca3af, { metalness: 0.6 }), x, y + 0.63, z, false);
  }
  /** ขาตั้งท่อ */
  private support(x: number, y: number, z: number, yFloor: number) {
    const m = this.mat(0x6b7280, { metalness: 0.5, roughness: 0.5 });
    this.box(0.07, y - yFloor, 0.07, m, x, yFloor + (y - yFloor) / 2, z, false);
    this.box(0.28, 0.05, 0.12, m, x, y - 0.16, z, false);
    this.box(0.2, 0.02, 0.2, m, x, yFloor + 0.01, z, false);
  }
  /**
   * วงจรน้ำของชิลเลอร์แบบโมดูล (ทุกท่อตั้งฉาก):
   *  น้ำกลับ: ห้องท่อ (xWall, zs) → header ดูด → ปั๊ม 2 ตัวขนาน (A ทำงาน / B สำรอง) + check valve + วาล์ว → header อัด (zd)
   *           → header น้ำกลับ (x = hR) วิ่งตามแถวเครื่อง → กิ่ง + วาล์ว + ข้อต่ออ่อน → หัวน้ำเข้าแต่ละโมดูล (ต่ำ)
   *  น้ำเย็น: หัวน้ำออกแต่ละโมดูล (สูง) → กิ่ง → header น้ำเย็น (x = hS, หุ้มฉนวน หนากว่า) → เลี้ยวที่ zTurn → ห้องท่อ
   */
  private waterLoop(o: {
    xb: number; xWall: number; yR: number; yS: number; yFloor: number; hR: number; hS: number;
    zs: number; zd: number; pA: number; pB: number; zTurn: number; noz: { zr: number; zs: number }[];
  }) {
    const stl = this.mat(0xb9bec6, { metalness: 0.8, roughness: 0.25 });
    const ins = this.mat(0x9aa3ad, { metalness: 0.55, roughness: 0.35 }); // หุ้มฉนวน + แผ่นอะลูมิเนียม
    const rR = 0.12, rS = 0.15;
    const far = (zs: number[], from: number) => zs.reduce((a, b) => (Math.abs(b - from) > Math.abs(a - from) ? b : a), zs[0]);
    const zREnd = far(o.noz.map((n) => n.zr), o.zd);
    const zSStart = far(o.noz.map((n) => n.zs), o.zTurn);
    // โมดูลปลายสุด: header เลี้ยวเข้ากิ่งด้วยข้องอ (ไม่ใช่ปลายท่อเปิด) แล้วลดขนาด (reducer) ลงเป็นท่อกิ่ง
    const dir = Math.sign(o.hR - o.xb) || 1;
    const EL = 0.1;
    const reducer = (x: number, y: number, z: number, rBig: number, rSmall: number, m: THREE.Material) => {
      // CylinderGeometry หมุนรอบ z → ปลาย top อยู่ด้าน -x ; ฝั่ง header อยู่ทาง +dir
      const g = new THREE.CylinderGeometry(dir < 0 ? rBig : rSmall, dir < 0 ? rSmall : rBig, 0.12, 16).rotateZ(Math.PI / 2);
      this.mesh(g, m, x, y, z, false);
    };
    // น้ำกลับ (เส้นหลักผ่านปั๊ม A) + ปั๊ม B ขนาน
    this.pipe([V(o.xWall, o.yR, o.zs), V(o.pA, o.yR, o.zs), V(o.pA, o.yR, o.zd), V(o.hR, o.yR, o.zd), V(o.hR, o.yR, zREnd), V(o.hR - dir * EL, o.yR, zREnd)], rR, stl, 'return');
    reducer(o.hR - dir * (EL + 0.06), o.yR, zREnd, rR, 0.08, stl);
    this.pipe([V(o.pA, o.yR, o.zs), V(o.pB, o.yR, o.zs), V(o.pB, o.yR, o.zd)], rR, stl);
    const zPump = o.zd + (o.zs - o.zd) * 0.6, zChk = o.zd + (o.zs - o.zd) * 0.3, zVal = o.zd + (o.zs - o.zd) * 0.12;
    for (const px of [o.pA, o.pB]) {
      this.pump(px, o.yR, zPump, o.yFloor);
      this.box(0.2, 0.2, 0.18, this.mat(0x374151, { metalness: 0.5 }), px, o.yR, zChk, false); // check valve
      this.valve(px, o.yR, zVal, rR, 'z');
      this.valve(px, o.yR, o.zs + (o.zs > o.zd ? -0.15 : 0.15), rR, 'z'); // วาล์วด้านดูด
    }
    // น้ำเย็นออก → ห้องท่อ
    this.pipe([V(o.hS - dir * EL, o.yS, zSStart), V(o.hS, o.yS, zSStart), V(o.hS, o.yS, o.zTurn), V(o.xWall, o.yS, o.zTurn)], rS, ins, 'supply');
    reducer(o.hS - dir * (EL + 0.06), o.yS, zSStart, rS, 0.09, ins);
    // กิ่งเข้า/ออกแต่ละโมดูล (โมดูลปลายสุดเริ่มจาก reducer หลังข้องอ ; ตัวอื่นเป็นสามทางที่ header)
    for (const n of o.noz) {
      const endR = n.zr === zREnd, endS = n.zs === zSStart;
      this.pipe([V(endR ? o.hR - dir * (EL + 0.12) : o.hR, o.yR, n.zr), V(o.xb, o.yR, n.zr)], 0.08, stl, 'return');
      this.pipe([V(o.xb, o.yS, n.zs), V(endS ? o.hS - dir * (EL + 0.12) : o.hS, o.yS, n.zs)], 0.09, ins, 'supply');
      // วาล์วอยู่กึ่งกลางระหว่างปลายข้อต่ออ่อน (0.28) กับจุดที่ท่อกิ่งเริ่ม (สามทาง / reducer) — ไม่ชนกัน
      const vPos = (h: number, rH: number, end: boolean) => 0.28 + (Math.abs(h - o.xb) - (end ? EL + 0.12 : rH) - 0.28) / 2;
      this.valve(o.xb + dir * vPos(o.hR, rR, endR), o.yR, n.zr, 0.08, 'x');
      this.valve(o.xb + dir * vPos(o.hS, rS, endS), o.yS, n.zs, 0.09, 'x', 0x1d4ed8);
      this.nozzle(o.xb, o.yR, n.zr, 0.08, dir, 'return');
      this.nozzle(o.xb, o.yS, n.zs, 0.09, dir, 'supply');
    }
    // ขาตั้ง header
    const zs = [zREnd, o.zd, zSStart, o.zTurn];
    const lo = Math.min(...zs), hi = Math.max(...zs);
    for (let z = lo + 0.4; z < hi; z += 1.6) {
      if ((z - zREnd) * (z - o.zd) <= 0) this.support(o.hR, o.yR - rR, z, o.yFloor);
      if ((z - zSStart) * (z - o.zTurn) <= 0) this.support(o.hS, o.yS - rS, z, o.yFloor);
    }
    // ผนังห้องท่อ
    this.flange(o.xWall, o.yR, o.zs, rR);
    this.flange(o.xWall, o.yS, o.zTurn, rS);
  }

  // ---------------------------------------------------------------- ลานข้างโรงงาน (o_chiller)
  private buildYard(n: number, look: ChillerLook) {
    const uD = YARD_LEN[look.length], uW = 1.3, uH = 2.3, uG = 0.6;
    const len = n * uW + (n - 1) * uG;
    const z0 = -len / 2;
    const ext = uD - YARD_LEN.S; // ด้านหลัง (หัวต่อน้ำ) อยู่ที่เดิม ตัวเครื่องยาวออกด้านหน้า +x
    const CW = 6.4 + ext, CL = len + 5.4, cx = 0.2 + ext / 2, cz = 1.8;
    const x0 = cx - CW / 2, x1 = cx + CW / 2, pz0 = cz - CL / 2, pz1 = cz + CL / 2;
    this.box(CW, 0.15, CL, this.mat(0xc4c7cc, { roughness: 1 }), cx, 0.075, cz, false); // พื้นคอนกรีต
    // ไม่มีผนังปูนเตี้ย / เสามุม (เจ้าของขอเอาออก ให้เห็นตัวเครื่องชัด)

    const vM = new THREE.MeshStandardMaterial({ map: this.vCoilTex(), roughness: 0.5, metalness: 0.35 });
    const fT = this.finTex();
    fT.repeat.set(Math.round(uD / 2), 1);
    const fM = new THREE.MeshStandardMaterial({ map: fT, roughness: 0.5, metalness: 0.35 });
    const bM = new THREE.MeshStandardMaterial({ map: this.panelTex(), roughness: 0.55, metalness: 0.25 });
    const uM = this.mat(0xeef0f2, { roughness: 0.55, metalness: 0.25 });
    const uX = -1.6 + uD / 2, uF = uX + uD / 2;
    const uZ = Array.from({ length: n }, (_, k) => z0 + uW / 2 + k * (uW + uG));
    uZ.forEach((uz, i) => {
      this.box(uD, uH, uW, look.box ? uM : [vM, bM, uM, uM, fM, fM], uX, 0.15 + uH / 2, uz); // หน้า (+x) = คอยล์ตัว V · หลัง = แผงซ่อม/ห้องคอมฯ · ข้าง = ฟินคอยล์
      this.box(uD + 0.06, 0.12, uW + 0.06, this.mat(0x4b5563, { metalness: 0.4 }), uX, 0.21, uz); // ฐานเหล็ก
      // พัดลม 2 ตัว/โมดูล เรียงตามความลึก: FAN1 (Sys1) ด้านหน้า +x, FAN2 (Sys2) ด้านหลัง
      if (look.fans === 1) this.fan(0.5, uX, 0.15 + uH + 0.2, uz, i, 0);
      else ([1, 2] as const).forEach((sys, k) => this.fan(0.5, uX + (k ? -1 : 1) * (uD / 4), 0.15 + uH + 0.2, uz, i, sys));
      // ไฟสถานะคอมฯ 2 ตัว ด้านหน้าโมดูล
      ([1, 2] as const).forEach((sys, k) => {
        const m = this.lampMat();
        this.mesh(new THREE.SphereGeometry(0.07, 12, 12), m, uF + 0.03, 0.15 + uH - 0.25, uz + (k ? 0.28 : -0.28), false);
        this.compLamps.push({ mat: m, mod: i, sys });
      });
      this.label(`M${i + 1}`, uX, 0.15 + uH + 1.05, uz);
    });
    this.cabinet(x1 - 1.4, z0 - 0.4, Math.PI / 2); // ฝั่งตรงข้ามกับปั๊ม/ห้องท่อ หันหน้าออก (-z)
    // หัวต่อน้ำอยู่ด้านหลังโมดูล (-x): น้ำเข้า (ต่ำ) / น้ำออก (สูง) เคียงกัน → header คู่วิ่งตามแถวเครื่อง
    const xWall = x1 + 0.8;
    this.waterLoop({
      xb: uX - uD / 2, xWall, yR: 0.65, yS: 1.1, yFloor: 0.15, hR: x0 + 0.7, hS: x0 + 0.3,
      zs: uZ[n - 1] + 2.05, zd: uZ[n - 1] + 0.95, pA: 1.7, pB: 0.5, zTurn: uZ[n - 1] + 3.0,
      noz: uZ.map((uz) => ({ zr: uz - 0.3, zs: uz + 0.3 })),
    });
    // ห้องท่อเล็ก ๆ ที่ท่อน้ำกลับ/น้ำเย็นวิ่งเข้า
    this.pipeRoom(xWall, 0, uZ[n - 1] + 2.55, 2.4, 2.6, 3.0);
    this.buildLamp(x0 - 1.2, pz0 - 1.5, 0);
    this.buildLamp(x0 - 1.2, pz1 + 1.5, 0);
  }

  // ---------------------------------------------------------------- ดาดฟ้าอาคาร 5 (o_b5chiller)
  private buildRoof(n: number, look: ChillerLook) {
    const uL = ROOF_LEN[look.length], uW = 2.1, uH = 2.2, gap = 0.7;
    const len = n * uW + (n - 1) * gap;
    const z0 = -len / 2;
    const R = 0.25;
    this.box(uL + 3.6, R, len + 3.6, this.mat(0x7b8088, { roughness: 1 }), 0.8, R / 2, 0, false); // พื้นดาดฟ้า
    const vT = this.vCoilTex();
    vT.repeat.set(Math.round(uL / 2.8), 1);
    const vM = new THREE.MeshStandardMaterial({ map: vT, roughness: 0.5, metalness: 0.35 });
    const bM = new THREE.MeshStandardMaterial({ map: this.panelTex(), roughness: 0.55, metalness: 0.25 });
    const uM = this.mat(0xeef0f2, { roughness: 0.55, metalness: 0.25 });
    const cX1 = uL / 2;
    const uZ = Array.from({ length: n }, (_, k) => z0 + uW / 2 + k * (uW + gap));
    uZ.forEach((uz, i) => {
      this.box(uL, uH, uW, look.box ? uM : [bM, bM, uM, uM, vM, vM], 0, R + uH / 2, uz); // คอยล์ตัว V ด้านยาว · หัว/ท้าย = แผงซ่อม/ห้องคอมฯ
      this.box(uL + 0.06, 0.12, uW + 0.06, this.mat(0x4b5563, { metalness: 0.4 }), 0, R + 0.06, uz); // ฐานเหล็ก
      if (look.fans === 1) this.fan(0.75, 0, R + uH + 0.2, uz, i, 0);
      else ([1, 2] as const).forEach((sys, k) => this.fan(0.55, (k ? 1 : -1) * (uL / 4), R + uH + 0.2, uz, i, sys));
      this.box(0.06, 0.5, 0.4, this.mat(0xd9dde2, { metalness: 0.3 }), cX1 + 0.03, R + 1.4, uz + uW / 2 - 0.4, false); // แผงควบคุมเครื่อง
      ([1, 2] as const).forEach((sys, k) => {
        const m = this.lampMat();
        this.mesh(new THREE.SphereGeometry(0.07, 12, 12), m, cX1 + 0.07, R + 1.75, uz + uW / 2 - 0.55 + k * 0.3, false);
        this.compLamps.push({ mat: m, mod: i, sys });
      });
      this.label(`M${i + 1}`, 0, R + uH + 1.1, uz);
    });
    // หัวต่อน้ำที่ปลายเครื่องด้าน +x: น้ำเข้า (ต่ำ) / น้ำออก (สูง)
    this.waterLoop({
      xb: cX1, xWall: cX1 + 2.4, yR: R + 0.55, yS: R + 1.0, yFloor: R, hR: cX1 + 0.6, hS: cX1 + 1.1,
      zs: z0 - 1.3, zd: z0 - 0.45, pA: cX1 + 1.9, pB: cX1 + 1.1, zTurn: uZ[n - 1] + 0.7,
      noz: uZ.map((uz) => ({ zr: uz - 0.6, zs: uz - 0.1 })),
    });
    this.pipeRoom(cX1 + 2.4, R, 0, 1.6, len + 3.2, 2.0); // ห้องปั๊ม/ห้องท่อ
    this.cabinet(cX1 + 1.2, -z0 + 1.1, -Math.PI / 2); // ฝั่งตรงข้าม หันหน้าออก (+z)
    this.buildLamp(-uL / 2 - 1.5, z0 - 1.3, 0);
    this.buildLamp(-uL / 2 - 1.5, -z0 + 1.3, 0);
  }

  // ---------------------------------------------------------------- สาธารณะ
  setTheme(isDark: boolean) {
    const bg = new THREE.Color(isDark ? 0x0f172a : 0xdfe6ee);
    this.scene.background = bg;
    (this.scene.fog as THREE.Fog).color.copy(bg);
    this.floorMat.color.set(isDark ? 0x4a5566 : 0xc9cfd6);
    this.hemi.intensity = isDark ? 0.55 : 1.1;
    this.hemi.groundColor.set(isDark ? 0x1e293b : 0x8a8f99);
    this.sun.intensity = isDark ? 0.25 : 1.6;
    for (const l of this.lamps) {
      l.light.intensity = isDark ? 90 : 0;
      l.head.emissiveIntensity = isDark ? 1.4 : 0;
    }
  }

  private running(mod: number, sys: 0 | 1 | 2) {
    const m = this.state.modules[mod];
    if (!m || this.state.offline) return false;
    if (sys === 0) return m.sys1 === 2 || m.sys2 === 2;
    return (sys === 1 ? m.sys1 : m.sys2) === 2;
  }

  update(st: ChillerSceneState) {
    this.state = st;
    const lamp = (m: THREE.MeshStandardMaterial, c: number) => {
      m.color.setHex(c);
      m.emissive.setHex(c);
      m.emissiveIntensity = c === GREY ? 0.15 : 0.8;
    };
    lamp(this.cabinetLamp, st.offline ? GREY : st.alarm ? RED : st.on ? GREEN : AMBER);
    for (const c of this.compLamps) {
      const s = st.modules[c.mod]?.[c.sys === 1 ? 'sys1' : 'sys2'];
      lamp(c.mat, st.offline || s === null || s === undefined ? GREY : s === 2 ? GREEN : AMBER);
    }
  }

  setAutoRotate(v: boolean) {
    this.controls.autoRotate = v;
    this.controls.autoRotateSpeed = 0.8;
  }

  resetView() {
    this.userMoved = false;
    this.fitCamera();
  }

  /** ตั้งกล้องตามสัดส่วนกรอบ: กรอบแคบ (ครึ่งจอ/มือถือ) ถอยกล้องออก ให้ตัวเครื่องยังพอดีภาพ */
  private fitCamera() {
    const k = Math.min(2.3, Math.max(1, Math.pow(2.7 / Math.max(0.3, this.camera.aspect), 0.8)));
    const [tx, ty, tz] = this.camTarget;
    const [px, py, pz] = this.camPos;
    this.camera.position.set(tx + (px - tx) * k, ty + (py - ty) * k, tz + (pz - tz) * k);
    this.controls.target.set(tx, ty, tz);
  }

  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (!this.userMoved) this.fitCamera();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.1);
    for (const f of this.fans) if (this.running(f.mod, f.sys)) f.mesh.rotation.y += dt * 14;
    const flowing = !this.state.offline && !!this.state.on;
    for (const d of this.flowDots) {
      d.mesh.visible = flowing;
      if (!flowing) continue;
      d.t = (d.t + dt * 0.12) % 1;
      d.mesh.position.copy(d.path.getPointAt(d.t)); // ทิศตามการวาดท่อ: น้ำกลับ → เครื่อง, น้ำเย็น → โรงงาน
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
      const all = Array.isArray(mat) ? mat : mat ? [mat] : [];
      all.forEach((x) => {
        (x as THREE.MeshStandardMaterial).map?.dispose();
        x.dispose();
      });
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
