// @ts-nocheck
/**
 * ฉาก 3 มิติแผนผังโรงงาน (three.js) — พอร์ตมาจากต้นแบบ factory-3d.html
 * หน่วยเป็นเมตร: แกน X = ตะวันออก(+)/ตะวันตก(-), Y = สูง, Z = เหนือ(0) -> ใต้(+) หน้าประตู  (ทิศในคอมเมนต์ = ทิศของแบบจำลอง)
 * ทิศจริงของที่ตั้ง (13°37'25.27"N 100°43'05.90"E, ตรวจจากภาพดาวเทียม): แนวอาคารวิ่งตะวันตก->ตะวันออก จากซอยสุขาภิบาล 6
 *   แกนจำลอง +Z (ฝั่งประตู/ถนนหน้า) = ทิศตะวันตกจริง, -Z (โกดัง) = ตะวันออกจริง, -X (แนวบ้าน) = เหนือจริง, +X (ถนนเข้าโรงงาน) = ใต้จริง
 * หมายเหตุ: ไฟล์นี้ปิด type-check ไว้ (ต้นฉบับเป็นโค้ดสร้างฉากแบบ imperative จำนวนมาก)
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createBakedAO } from './bakedAO';
import { createDenzaD9 } from './denzaD9Model';

import { BUILDINGS_RAW, BUILDINGS, TOTAL, C, N, ROOMS, OBJECTS, type FactoryBuilding } from './factoryBuildings';
import { locTh } from './locText';
import { SYSTEM_BY_KEY, itemIconKind } from '@/lib/scene3d/systems';
import { createLayoutLayer, type LayoutLayer } from './scene3d/layoutLayer';
import { useSceneLayout } from './scene3d/sceneLayout';
import { registerSceneAssets } from './scene3d/assetLibrary';
import { ALC, alc, ICON_PAL, paintIcon } from './scene3d/sceneIcons';
import { QUALITY_PRESETS, getSceneQuality, type SceneQuality } from './scene3d/quality';
export { BUILDINGS_RAW, BUILDINGS, TOTAL, C, N, type FactoryBuilding };

export interface FactorySceneOptions {
  quality?: SceneQuality;   // คุณภาพกราฟิก (ต่ำ/มาตรฐาน/สูง) — ค่าตั้งต้น = ค่าของเครื่องนี้ (scene3d/quality)
  onSelect?: (id: string) => void;
  onAutoRotateChange?: (on: boolean) => void;   // แจ้งเมื่อการหมุนอัตโนมัติถูกยกเลิกจากการคลิก object / หมุน-ซูมกล้องเอง
  /** ผู้ใช้ปรับมุมกล้องเองด้วยเมาส์/นิ้ว (ลากหมุน-เลื่อน / ซูม) → มุมกล้องสำเร็จรูปที่เลือกไว้ไม่ตรงแล้ว */
  onUserCamera?: () => void;
  initialId?: string;
  initialTime?: number;
  /** ทิวทัศน์รอบโรงงาน (สร้างตอนสร้างฉาก): 'city' = เมือง/สนามบิน/ห้าง/ชุมชน (ค่าตั้งต้น) · 'nature' = ป่าเขาล้วนแบบเดิม */
  landscape?: 'city' | 'nature' | 'factory' | 'mixed';
  /** แสงพระอาทิตย์ (คูณความแรง 0.3–2) และเวลาพระอาทิตย์ขึ้น/ตก (ชั่วโมง เช่น 6.25 = 06:15) */
  initialSun?: SunConfig;
  initialRotateSpeed?: number; // ตัวคูณความเร็วหมุนอัตโนมัติ (1 = ปกติ)
  initialTone?: ToneConfig | null; // โทนสีเริ่มต้น
  initialLabels?: boolean;
  initialAutoRotate?: boolean;
  /** มุมกล้อง "ภาพรวม" ที่บันทึกไว้ (null = มุมตั้งต้น) */
  initialOverview?: CamPose | null;
}
/** ตำแหน่งกล้อง p + จุดที่มอง t (เมตร) */
export type SunConfig = { intensity?: number; sunrise?: number; sunset?: number };
/** โทนสีของฉาก: sat = ความอิ่มสี (0.6–1.6), contrast = คอนทราสต์ (0–0.5), exposure = ความสว่าง (0.7–1.6) */
export type ToneConfig = { sat?: number; contrast?: number; exposure?: number };
export type CamPose = { p: [number, number, number]; t: [number, number, number] };
export interface FactorySceneApi {
  /** fly: true = บินกล้องเข้าใกล้จุดนั้น · 'ov' = รีเซ็ตกล้องกลับมุมภาพรวม · false = ไม่ขยับกล้อง (แสดงป้ายรายละเอียดอย่างเดียว) */
  select: (id: string, fly?: boolean | 'ov') => void;
  setView: (k: 'ov' | 'top' | 'side' | 'gate') => void;
  /** มุมกล้องปัจจุบัน (ใช้บันทึกเป็นมุมภาพรวม) */
  getCamera: () => CamPose;
  /** ตั้งมุมภาพรวม (null = มุมตั้งต้น) — มีผลเมื่อเลือกมุม "ภาพรวม" ครั้งถัดไป */
  setOverview: (v: CamPose | null) => void;
  setLabels: (on: boolean) => void;
  setSolar: (on: boolean) => void;
  setAutoRotate: (on: boolean) => void;
  setTime: (h: number) => void;
  /** ปรับความแรงแสงพระอาทิตย์ + เวลาขึ้น/ตก (มีผลทันที) */
  setSun: (c: SunConfig) => void;
  setRotateSpeed: (k: number) => void; // ตัวคูณความเร็วหมุนอัตโนมัติ 0.2–4
  /** โทนสี (มีผลทันที) */
  setTone: (t: ToneConfig | null) => void;
  /** ทิวทัศน์ที่ฉากนี้สร้างไว้ (เปลี่ยนต้องสร้างฉากใหม่) */
  landscape: 'city' | 'nature' | 'factory' | 'mixed';
  /** ตั้งค่าตัวเลขที่แสดงใต้ไอคอนมิเตอร์ ('water' = มิเตอร์น้ำ, 'power' = มิเตอร์ไฟฟ้า) */
  setMeter: (kind: string, value: number | string, unit?: string) => void;
  /** แจ้งเตือน (alarm) ของจุดแสดงค่า: พื้นหลังไอคอน+ป้ายตัวเลขกะพริบ สีตามความรุนแรง (critical แดง / warning เหลืองอำพัน / info ฟ้า) */
  /** ระดับน้ำของไอคอน (0–100 %) — ไม่เปลี่ยนตัวเลขบนป้าย */
  setLevel: (kind: string, pct: number | null) => void;
  /** dir: ทิศของค่าหลักที่ alarm — 'hi' ▲ สูงกว่าค่าที่กำหนด / 'lo' ▼ ต่ำกว่า (แสดงหน้าตัวเลขบนป้าย) */
  setAlarm: (kind: string, on: boolean, severity?: 'critical' | 'warning' | 'info', dir?: 'hi' | 'lo') => void;
  /** ซ่อนไอคอนของเซ็นเซอร์ที่ปิดใช้งาน (key เดียวกับ setMeter) — ที่เหลือแสดงตามปุ่ม setIcons */
  setHiddenIcons: (keys: string[]) => void;
  setIcons: (on: boolean) => void;
  /** แสดง/ซ่อนธรรมชาติรอบนอก (ภูเขา ป่า ลำธาร) — ตัวโรงงานและถนนหลักหน้าโรงงานแสดงเสมอ */
  setSurroundings: (on: boolean) => void;   // แสดง/ซ่อนไอคอนลอย + ตัวเลขมิเตอร์ทั้งหมด   // kind: water | power | tr1..tr5 | tank14 | b5tank | pump | pool (ระดับน้ำ %) | b5chiller | chiller | cda (kWh) | ww_final (%) | ww_sbr (DO mg/L) | ww_sand (NTU) | ww_eq (ตะกอน %)
  /** resolve เมื่อคอมไพล์ shader ล่วงหน้าเสร็จ (renderer.compileAsync) — loop วาดภาพเริ่มหลังจากนี้ */
  ready: Promise<void>;
  /** resolve เมื่อเติมสภาพแวดล้อมรอบนอกครบทุกส่วน (โรงงานแสดงและใช้งานได้ตั้งแต่ ready) */
  complete: Promise<void>;
  /** ย้ายฉากไปแสดงใน host ใหม่ (ใช้ฉากเดิมซ้ำเมื่อกลับมาหน้าเดิม) + เปลี่ยน callback ; loop วาดภาพเริ่มอีกครั้ง */
  attach: (host: HTMLElement, opts?: Pick<FactorySceneOptions, 'onSelect' | 'onAutoRotateChange' | 'onUserCamera'>) => void;
  /** ถอดฉากออกจากหน้า (ไม่ทำลาย) และหยุด loop วาดภาพ เพื่อไม่ใช้ CPU/GPU ขณะอยู่หน้าอื่น */
  detach: () => void;
  dispose: () => void;
  /** เครื่องมือจัดวางวัตถุ (หน้า /factory-layout/placement) — เข้าถึงฉาก กล้อง และชั้นวัตถุจาก JSON */
  editor: () => FactorySceneEditorCtx;
}
/** ถนนสำหรับ snap: แนวกึ่งกลางจาก a ถึง b (x,z) กว้าง w เมตร */
export type RoadSeg = { a: [number, number]; b: [number, number]; w: number };
export interface FactorySceneEditorCtx {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  dom: HTMLCanvasElement;
  layer: LayoutLayer;
  roads: RoadSeg[];
  /** โหมดจัดวาง: ปิดการคลิกเลือกอาคาร/ไอคอน และการหมุนอัตโนมัติ */
  setEditing: (on: boolean) => void;
  /** ความสูงผิวบนสุด (หลังคา/พื้น) ที่ตำแหน่ง x,z — ไม่นับวัตถุที่จัดวาง */
  surfaceY: (x: number, z: number) => number;
  /** จุดแรกที่รังสีจากกล้องชนฉาก (พื้น/หลังคา) — ไม่นับวัตถุที่จัดวาง */
  pickPoint: (rc: THREE.Raycaster) => THREE.Vector3 | null;
  /** ชิ้นอาคาร/จุดของโรงงานเดิม (แยกได้ในเครื่องมือจัดวาง) */
  pieces: () => ScenePieceInfo[];
  pickPiece: (rc: THREE.Raycaster) => string | null;
  /** ไอคอน/ป้ายค่าที่ชี้: item = ชิ้นที่วางเอง, piece = ชิ้นโรงงานของจุดนั้น */
  pickIcon: (rc: THREE.Raycaster) => { item?: string; piece?: string } | null;
  /** เลื่อน/หมุน/ซ่อนชิ้น ทันที (ไม่บันทึก) — null = ตำแหน่งเดิม */
  setPiece: (id: string, t: PieceTransform | null) => void;
  pieceBox: (id: string) => THREE.Box3 | null;
  pieceObject: (id: string) => THREE.Object3D | null;
}
export type PieceTransform = { p?: [number, number, number]; r?: number; h?: boolean };
export interface ScenePieceInfo { id: string; name: string; en: string; parent: string | null; base: [number, number, number] }

export function createFactoryScene(host: HTMLElement, opts: FactorySceneOptions = {}): FactorySceneApi {
const T_BUILD=performance.now();
const LAND=['nature','factory','mixed'].includes(opts.landscape)?opts.landscape:'city',CITYV=LAND==='city'||LAND==='mixed';   // CITYV = มีเมืองฝั่งตรงข้ามโรงงาน (mixed = ฝั่งโรงงานเป็นป่าเขา ฝั่งตรงข้ามเป็นเมือง)
   // ทิวทัศน์: city = เมือง/สนามบิน/ห้าง/ชุมชน ; nature = ป่าเขาล้วน   // วัดเวลาสร้างฉากทั้งหมด (แสดงใน console ตอนท้าย)
const V=(x,y,z)=>new THREE.Vector3(x,y,z);
const box=el=>el.getBoundingClientRect;
const B=BUILDINGS_RAW;
const QUAL=opts.quality&&QUALITY_PRESETS[opts.quality]?opts.quality:getSceneQuality(),QP=QUALITY_PRESETS[QUAL];   // คุณภาพกราฟิก (แยกต่อเครื่อง)
const renderer=new THREE.WebGLRenderer({antialias:QP.antialias,powerPreference:QUAL==='low'?'default':'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio,QP.dpr));renderer.shadowMap.enabled=QP.shadow>0;renderer.shadowMap.type=QP.softShadow?THREE.PCFSoftShadowMap:THREE.PCFShadowMap;renderer.outputColorSpace=THREE.SRGBColorSpace;
renderer.toneMapping=THREE.NeutralToneMapping;renderer.toneMappingExposure=1.15;
/* โทนสี (ตั้งได้จากหน้าตั้งค่า): Neutral tone mapping + ความอิ่มสี (sat) + คอนทราสต์ S-curve (contrast) + ความสว่าง (exposure)
   ใช้ CustomToneMapping จึงไม่กระทบฉาก three.js อื่น ; เปลี่ยน sat/contrast = แก้ shader chunk แล้วคอมไพล์ material ใหม่ (exposure ไม่ต้องคอมไพล์) */
let TONEK='';
function setTone(t){const cl=(v,lo,hi,d)=>Number.isFinite(+v)&&v!==null&&v!==undefined?Math.min(hi,Math.max(lo,+v)):d,s=cl(t?.sat,.6,1.6,1.22),c=cl(t?.contrast,0,.5,.18);
 renderer.toneMappingExposure=cl(t?.exposure,.7,1.6,1.15);
 const SC=THREE.ShaderChunk,k='tonemapping_pars_fragment',d='vec3 CustomToneMapping( vec3 color ) { return color; }';if(!SC||!SC[k])return;
 if(!SC.__tmBase)SC.__tmBase=SC[k].replace(/vec3 CustomToneMapping\( vec3 color \) \{ vec3 c=NeutralToneMapping[^\n]*/,d);if(!SC.__tmBase.includes(d))return;
 renderer.toneMapping=THREE.CustomToneMapping;const key=s.toFixed(3)+'|'+c.toFixed(3);if(key===TONEK&&SC[k].includes(key.split('|')[0]))return;const first=!TONEK;TONEK=key;
 SC[k]=SC.__tmBase.replace(d,`vec3 CustomToneMapping( vec3 color ) { vec3 c=NeutralToneMapping( color ); float l=dot(c,vec3(.2126,.7152,.0722)); c=clamp(mix(vec3(l),c,${s.toFixed(3)}),0.,1.); return mix(c,c*c*(3.-2.*c),${c.toFixed(3)}); }`);
 if(!first)scene.traverse(o=>{const m=o.material;if(m)for(const x of Array.isArray(m)?m:[m])x.needsUpdate=true})}
setTone(opts.initialTone||null);
host.appendChild(renderer.domElement);renderer.domElement.style.cssText="display:block;width:100%;height:100%;touch-action:none";
const scene=new THREE.Scene();scene.fog=new THREE.Fog(0xbfe0f5,450,1200);
const cam=new THREE.PerspectiveCamera(45,1,1,14000);
const ctl=new OrbitControls(cam,renderer.domElement);   /* dev: ตรวจฉากจาก console */
ctl.enableDamping=true;ctl.maxPolarAngle=1.5;ctl.minPolarAngle=0;ctl.minDistance=2.5;ctl.maxDistance=6000;
// กล้องอิสระ: ซูมเข้า-ออกตรงจุดที่เมาส์ชี้ (ไม่ต้องหมุนรอบกลางโรงงาน) ; คลิกขวา/2 นิ้ว = เลื่อนไปดูจุดอื่นตามแนวพื้น ; ลูกศรคีย์บอร์ด = เลื่อน (เมื่อคลิกที่ฉากแล้ว)
ctl.zoomToCursor=true;ctl.screenSpacePanning=false;ctl.panSpeed=1.2;ctl.zoomSpeed=1.2;ctl.keyPanSpeed=25;renderer.domElement.tabIndex=0;renderer.domElement.style.outline='none';if(ctl.listenToKeyEvents)ctl.listenToKeyEvents(renderer.domElement);
const hemi=new THREE.HemisphereLight(0xe4f1ff,0x9a8f72,.55*Math.PI);scene.add(hemi);   // แสงสะท้อนจากพื้นโทนอุ่นอ่อน (เดิมเขียวเข้ม → เงาดูหม่น)
// แสงรอบทิศ (IBL) ให้วัสดุมีแสงสะท้อนนุ่ม ๆ แบบกลางแจ้ง เงาไม่ดำทึบ ; ความแรงปรับตามเวลาใน setTime
{const pm=new THREE.PMREMGenerator(renderer);scene.environment=pm.fromScene(new RoomEnvironment(),.04).texture;pm.dispose();scene.environmentIntensity=.45}
const sun=new THREE.DirectionalLight(0xfff2dd,Math.PI);sun.castShadow=true;sun.shadow.mapSize.set(QP.shadow||512,QP.shadow||512);
const sc=sun.shadow.camera;sc.left=-230;sc.right=230;sc.top=230;sc.bottom=-230;sc.near=10;sc.far=900;sun.shadow.bias=-.0005;sun.shadow.normalBias=.35;
sun.target.position.set(0,0,C);scene.add(sun,sun.target);
// วัสดุสีพื้น (ไม่มี texture) ใช้ร่วมกันเมื่อค่าเหมือนกัน → ลดจำนวนวัสดุ/การคอมไพล์ shader และรวม mesh ได้มากขึ้น
const _mc=new Map();
const M=(c,o={})=>{const plain=Object.values(o).every(v=>v===null||typeof v!=='object');if(!plain)return new THREE.MeshStandardMaterial(Object.assign({color:c,roughness:.85,metalness:0},o));
 const k=c+'|'+JSON.stringify(o);let m=_mc.get(k);if(!m){m=new THREE.MeshStandardMaterial(Object.assign({color:c,roughness:.85,metalness:0},o));_mc.set(k,m)}return m};
const mesh=(g,m,x,y,z,sh=true)=>{const o=new THREE.Mesh(g,m);o.position.set(x,y,z);o.castShadow=sh;o.receiveShadow=true;scene.add(o);return o};
const cv=(w,h,f)=>{const c=document.createElement('canvas');c.width=w;c.height=h;f(c.getContext('2d'),w,h);const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;return t};

// ต้นไม้พุ่มกลมฟูแบบ low-poly (ก้อนกลม 3–4 ก้อนรวมเป็น geometry เดียว ใช้กับ InstancedMesh) ; สีเขียวสดตามภาพตัวอย่าง
const PUFF={},puffG=d=>PUFF[d]||(PUFF[d]=mergeGeometries([[0,.12,0,1,1.04],[.56,-.16,.28,.72,.84],[-.52,-.12,-.32,.76,.86],[.04,-.22,-.6,.66,.9]].slice(0,d?4:3).map(([x,y,z,r,c])=>{const g=new THREE.IcosahedronGeometry(r,d).translate(x,y,z);g.setAttribute('color',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count*3).fill(c),3));return g})));
const PUFFM=new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.88}),TGREEN=[0x5fae3c,0x6dbb45,0x4e9e38,0x7cc24e,0x58a842,0x8bc653,0x47963a];
// ground
const grass=cv(256,256,(g,w,h)=>{g.fillStyle='#7fae58';g.fillRect(0,0,w,h);for(let i=0;i<1400;i++){g.fillStyle=`rgba(${40+Math.random()*50|0},${100+Math.random()*60|0},40,.25)`;g.fillRect(Math.random()*w,Math.random()*h,2,2)}});
// พื้นเป็นจานกลมรัศมี GR (เดิมสี่เหลี่ยม 1400 ม. เห็นมุมตัดกับท้องฟ้า) — ขอบอยู่ไกลกว่าระยะหมอกสูงสุด จึงจางกลืนกับขอบฟ้าเป็นเส้นโค้ง
const GR=5200,GL=GR*2;   // ขยายพื้นที่รอบนอก (ภูเขาไกลขึ้น + สนามบิน)
grass.repeat.set(60*GL/1400,60*GL/1400);   // ขนาดลายหญ้าต่อเมตรเท่าเดิม
// ===== ทะเล: ฝั่งใต้–ตะวันออกเฉียงใต้ (ทิศอ่าวไทยจริง ; ใต้จริง = +X, ตะวันออกจริง = -Z) =====
//   SEA.d = ระยะตามแนวหันสู่ทะเล, SEA.p = ระยะตามแนวชายฝั่ง, SEA.cd(p) = ตำแหน่งเส้นชายฝั่ง (คดเล็กน้อย), SEA.k > 0 = ในทะเล
const SEA={ux:.77,uz:-.64,d0:520};
SEA.d=(x,z)=>x*SEA.ux+(z-C)*SEA.uz;SEA.p=(x,z)=>-x*SEA.uz+(z-C)*SEA.ux;
SEA.cd=p=>SEA.d0+40*Math.sin(p/230+.7)+25*Math.sin(p/97+1.3);SEA.k=(x,z)=>SEA.d(x,z)-SEA.cd(SEA.p(x,z));
let SEA_N=null;   // normal map คลื่น (เลื่อนทุกเฟรม)
const GND=mesh(new THREE.CircleGeometry(GR,128).rotateX(-Math.PI/2),new THREE.MeshStandardMaterial({map:grass,roughness:1}),0,-.05,C,false);
mesh(new THREE.BoxGeometry(76,.2,TOTAL+28),M(0x9ea2a8),0,0,C+2,false);           // ลานคอนกรีตในกำแพงโรงงาน (โทนเข้มขึ้น)
// ถนนหลักหน้าโรงงาน กว้าง 14 ม. (MRZ = กึ่งกลาง, MRH = ครึ่งความกว้าง) — ขอบถนนฝั่งโรงงานเริ่มหลังแนวหญ้า 0.8 ม. + ฟุตบาท 1.5 ม. + คันหิน 0.15 ม. หน้ากำแพง
const MRH=7,MRZ=TOTAL+14.81+.8+1.5+.15+MRH;
// โหมด "เฉพาะโมเดลโรงงาน": เขตที่แสดง (ถึงขอบถนนหลักหน้าโรงงาน) — นอกเขตซ่อนทั้งหมด รวมถึงรถที่วิ่งออกนอกเขต
const FBX={x0:-50,x1:45,z0:-65,z1:MRZ-MRH},inFB=(x,z)=>x>=FBX.x0&&x<=FBX.x1&&z>=FBX.z0&&z<=FBX.z1;
// ถนนหลักฝั่งใต้: ตรงถึง TUN.XC แล้วโค้งขวา 90° (รัศมี TUN.RC) เลี้ยวเข้าหาภูเขาทิศตะวันตก → ลอดอุโมงค์ที่ TUN.ZP
const TUN={XC:330,RC:120};TUN.XS=TUN.XC+TUN.RC;TUN.Z0=MRZ+TUN.RC;TUN.ZP=MRZ+260;TUN.ZB=TUN.ZP+30;TUN.ZE=TUN.ZP+140;   // XS = แนวถนนช่วงตรงเข้าอุโมงค์, ZP = หน้าปากอุโมงค์, ZB = หลังโครงปากอุโมงค์, ZE = ปลายอุโมงค์
{const ss=(a,b,t)=>{t=Math.min(1,Math.max(0,(t-a)/(b-a)));return t*t*(3-2*t)};
 TUN.dc=(x,z)=>{let d=1e9;const vx=x-TUN.XC,vz=z-(MRZ+TUN.RC),th=Math.atan2(vx,-vz);                      // ระยะถึงแนวถนนช่วงโค้ง + ช่วงตรงถึงหลังปากอุโมงค์
  if(th>=0&&th<=Math.PI/2)d=Math.abs(Math.hypot(vx,vz)-TUN.RC);else d=Math.min(Math.hypot(x-TUN.XC,z-MRZ),Math.hypot(x-TUN.XS,z-TUN.Z0));
  if(z>=TUN.Z0&&z<=TUN.ZB)d=Math.min(d,Math.abs(x-TUN.XS));return d};
 TUN.cor=(x,z)=>{if(z>TUN.ZB&&Math.abs(x-TUN.XS)<200)return 1;const t=ss(TUN.ZP-150,TUN.ZP-10,z);return ss(40-24*t,140-110*t,TUN.dc(x,z))};   // ร่องถนน: กว้างแล้วแคบลงเป็นร่องตัดเขาหน้าปากอุโมงค์
 TUN.bump=(x,z)=>{const r2=((x-TUN.XS)**2+(z-(TUN.ZP+220))**2)/(220*220);return 125*Math.exp(-r2)};                   // ภูเขาที่อุโมงค์ลอดผ่าน
 TUN.fix=(x,z,h)=>{const ax=Math.abs(x-TUN.XS),z8=TUN.ZP+8;if(z<=z8||z>TUN.ZE+10)return h;                        // หลังหน้าปากอุโมงค์ 8 ม. (ใต้หลังคาโครงปากอุโมงค์)
  if(z<z8+80&&ax<70)h=Math.min(h,17+(z-z8)*1.1+Math.max(0,ax-20)*1.4);                                              // ลาดเขาไม่ยื่นบังหน้าปากอุโมงค์
  if(ax<25)h=Math.max(h,17);return h}}                                                                               // ดินคลุมตัวอุโมงค์ (สูงกว่าหลังอุโมงค์)
const PO={x0:-252,x1:-198,z0:MRZ+MRH+.15+1.5+.3,z1:MRZ+52};   // ที่ทำการไปรษณีย์บางพลี: ฝั่งตรงข้ามถนน เลยหน้าโรงงานไปทางเหนือ 5 เสาไฟ (เสาไฟฝั่งตรงข้ามเยื้องหน้าโรงงานอยู่ที่ x ≈ -52.5, ห่างกันต้นละ 35 ม.)
const CITY={x0:-1000,x1:120,z0:MRZ+MRH+2,z1:MRZ+720},CITY2={x0:120,x1:300,z0:MRZ+MRH+2,z1:MRZ+235},CITY3={x0:-1350,x1:-1000,z0:MRZ+MRH+2,z1:MRZ+520},CITY4={x0:-1000,x1:60,z0:MRZ+720,z1:MRZ+1120};let CITYM=null,AVL2=null,AVLS=null;const RSGN=[];   // CITY3/4 = ส่วนขยาย (ทิศเหนือเลยทางแยกต่างระดับ / ลึกเข้าไปถึงก่อนสนามบิน)let CITYM=null;   // ชุมชนเมืองฝั่งตรงข้ามโรงงาน (CITY2 = ช่วงใกล้หัวโค้ง เว้นภูเขาอุโมงค์)
const BYK={x:-60,z:MRZ+480,x0:-110,x1:-10,z0:MRZ+435,z1:MRZ+525};   // ตึกใบหยก 2 (แลนด์มาร์ก): ฝั่งเมือง นอกแนวร่อนลงของเครื่องบิน
const MALL={x0:-535,x1:-285,z0:MRZ+MRH+.15+1.5+.3,z1:MRZ+300};   // ห้างสรรพสินค้า: ฝั่งตรงข้ามถนน ถัดไปรษณีย์ไปทางเหนือ (เว้นระยะจากทางลาดสะพานต่างระดับ)
// สนามบิน (แบบอย่างสุวรรณภูมิ) ฝั่งตรงข้ามโรงงาน: XA = แนวถนนเข้าสนามบิน/กึ่งกลางอาคารผู้โดยสาร, ZR = แนวกึ่งกลางทางวิ่ง ; R = กรอบพื้นที่ปรับราบ (ไกลจากภูเขาอุโมงค์ > 450 ม.) ; INT = กรอบสะพานต่างระดับ
const AP={XA:-700,XT:-1100,ZT0:MRZ+1700,RZ0:MRZ+1450,RZ1:MRZ+3650,INT:{x0:-850,x1:-550,z0:MRZ-140,z1:MRZ+180},road:[],upd:null,lt:null,ltB:null,glass:null};
AP.APC=(x,z)=>Math.abs(x-(AP.XT+760))<190&&z<AP.RZ0;   // แนวร่อนลงทางวิ่งตะวันออก (กว้าง ±190 ม.) — ห้ามตึกสูง/เสาสูง
AP.R={x0:AP.XT-1050,x1:AP.XT+1050,z0:AP.ZT0-640,z1:AP.RZ1+150};                                                           // กรอบพื้นที่ปรับราบ (ห่างภูเขาอุโมงค์ > 500 ม.)
{const P=AP.road,XA=AP.XA,XT=AP.XT,Z=AP.ZT0;for(let z=MRZ-58;z<Z-900;z+=8)P.push([XA,z]);                              // ถนนเข้าสนามบิน: ตรงจากสะพานต่างระดับ → โค้ง S → ตรง → เลี้ยวเข้าถนนหน้าอาคาร
 const b=[[XA,Z-900],[XA,Z-760],[XT,Z-700],[XT,Z-560]];for(let i=1;i<=40;i++){const t=i/40,u=1-t;P.push([u*u*u*b[0][0]+3*u*u*t*b[1][0]+3*u*t*t*b[2][0]+t*t*t*b[3][0],u*u*u*b[0][1]+3*u*u*t*b[1][1]+3*u*t*t*b[2][1]+t*t*t*b[3][1]])}
 for(let z=Z-556;z<=Z-419;z+=8)P.push([XT,z]);                                                                   // ตรงเข้าแกนอาคาร → จุดแยกวงหยดน้ำ
 let bx0=1e9,bz0=1e9,bx1=-1e9,bz1=-1e9;for(const [x,z] of P){bx0=Math.min(bx0,x);bx1=Math.max(bx1,x);bz0=Math.min(bz0,z);bz1=Math.max(bz1,z)}
 AP.edge=z=>{const q=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t)};return z<MRZ+185?7:7+4*q((z-MRZ-185)/60)+4*q((z-(AP.ZT0-720))/160)};   /* ขอบนอกถนนเข้าสนามบินห่างจากเส้นกลาง */
 AP.rd=(x,z)=>{if(x<bx0-80||x>bx1+80||z<bz0-80||z>bz1+80)return 1e9;let m=1e9;for(let k=1;k<P.length;k++){const [ax,az]=P[k-1],[cx,cz]=P[k],dx=cx-ax,dz=cz-az,t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1)));m=Math.min(m,Math.hypot(ax+dx*t-x,az+dz*t-z))}return m}}
const WAT={cx:TUN.XC+60*Math.SQRT1_2,cz:MRZ+TUN.RC-60*Math.SQRT1_2,yaw:-Math.PI/4,x0:315,x1:430,z0:MRZ+20,z1:MRZ+135};   // วัดบางพลีใหญ่ใน (วัดหลวงพ่อโต): ตรงหัวโค้ง (กึ่งกลางโค้ง 45°) ด้านในโค้ง ฝั่งตรงข้ามโรงงาน
//   ลานวัด 80 × 80 ม. หมุน 45° ให้ซุ้มประตูหันออกหาหัวโค้ง ; ศูนย์กลางห่างจุดศูนย์กลางโค้ง 60 ม. → มุมลานห่างฟุตบาทในโค้ง ~3.5 ม. ; x0..z1 = กรอบครอบ (ใช้ปรับพื้นราบ/เว้นต้นไม้)
// ถนนคอนกรีตลงชายหาด: แยกจากด้านนอกทางโค้งหลัก (ที่มุม 30°) โค้งนุ่ม ๆ (Bezier) ไปจนถึงเนินทรายหน้าหาด ; BR.pts = แนวกึ่งกลาง, BR.d(x,z) = ระยะถึงแนวถนน
const BR={W:8,pts:[]};{const t0=Math.PI/6,P={x:TUN.XC+TUN.RC*Math.sin(t0),z:MRZ+TUN.RC-TUN.RC*Math.cos(t0)},o={x:Math.sin(t0),z:-Math.cos(t0)},sd={x:SEA.ux,z:SEA.uz},pp={x:-SEA.uz,z:SEA.ux};
 const p0={x:P.x+o.x*(MRH-1),z:P.z+o.z*(MRH-1)},p1={x:p0.x+o.x*90,z:p0.z+o.z*90};
 let p3={x:p0.x+sd.x*150-pp.x*40,z:p0.z+sd.z*150-pp.z*40};for(let i=0;i<400&&SEA.k(p3.x,p3.z)<-55;i++){p3.x+=sd.x*2;p3.z+=sd.z*2}   // ปลายถนน = บนหาดทราย (k ≈ -55)
 const p2={x:p3.x-sd.x*90+pp.x*30,z:p3.z-sd.z*90+pp.z*30};
 for(let i=0;i<=60;i++){const t=i/60,a=(1-t)**3,b=3*(1-t)**2*t,c=3*(1-t)*t*t,d=t**3;BR.pts.push([a*p0.x+b*p1.x+c*p2.x+d*p3.x,a*p0.z+b*p1.z+c*p2.z+d*p3.z])}
 const [bx0,bz0]=[Math.min(...BR.pts.map(p=>p[0]))-60,Math.min(...BR.pts.map(p=>p[1]))-60],[bx1,bz1]=[Math.max(...BR.pts.map(p=>p[0]))+60,Math.max(...BR.pts.map(p=>p[1]))+60];
 BR.d=(x,z)=>{if(x<bx0||x>bx1||z<bz0||z>bz1)return 1e9;let m=1e9;for(let k=1;k<BR.pts.length;k++){const [ax,az]=BR.pts[k-1],[cx,cz]=BR.pts[k],dx=cx-ax,dz=cz-az,t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));m=Math.min(m,Math.hypot(ax+dx*t-x,az+dz*t-z))}return m}}
let WIND=[];   // ใบพัดกังหันลม (หมุนทุกเฟรม)
const ERW={a:Math.PI/4,d:TUN.RC+72};ERW.x=TUN.XC+ERW.d*Math.sin(ERW.a);ERW.z=MRZ+TUN.RC-ERW.d*Math.cos(ERW.a);Object.assign(ERW,{x0:ERW.x-42,x1:ERW.x+42,z0:ERW.z-42,z1:ERW.z+42});   // ช้างสามเศียร: หัวโค้งฝั่งนอก ตรงข้ามวัด ก่อนเข้าอุโมงค์
const GAS={x0:200,x1:290,z0:TOTAL-24,z1:TOTAL+15.4,win:null,signs:[]};   // win/signs: วัสดุกระจกร้าน/ป้ายเรืองแสง (สว่างขึ้นตอนกลางคืนใน setTime)
// แนวกึ่งกลางถนนช่วงโค้ง+ช่วงตรงเข้าอุโมงค์ ตามระยะทาง u (เริ่มที่ TUN.XC): จุด (x,z) + มุม th (0 = วิ่ง +X, π/2 = วิ่ง +Z) ; n = (-sin th, cos th) ชี้เข้าหาศูนย์กลางโค้ง
const roadCL=u=>{const La=TUN.RC*Math.PI/2;if(u<La){const t=u/TUN.RC;return {x:TUN.XC+TUN.RC*Math.sin(t),z:MRZ+TUN.RC-TUN.RC*Math.cos(t),th:t}}return {x:TUN.XS,z:TUN.Z0+(u-La),th:Math.PI/2}};
const ROADCL_L=TUN.RC*Math.PI/2+(TUN.ZP-1-TUN.Z0);   // ถึงหน้าปากอุโมงค์   // ปั๊มน้ำมัน: ฝั่งเดียวกับโรงงาน ก่อนถึงทางโค้ง (z1 = แนวหลังฟุตบาท)
mesh(new THREE.BoxGeometry(GR+TUN.XC,.25,MRH*2),M(0x45484f),(TUN.XC-GR)/2,.02,MRZ,false);     // ถนนหน้าโรงงาน (ช่วงตรง)
{const pts=[];for(let i=0;i<=36;i++){const a=i/36*Math.PI/2;pts.push([TUN.XC+TUN.RC*Math.sin(a),MRZ+TUN.RC-TUN.RC*Math.cos(a)])}   // โค้ง → ช่วงตรง → ในอุโมงค์
 for(let z=TUN.Z0+10;z<=TUN.ZE;z+=10)pts.push([TUN.XS,z]);
 const pos=[];for(let k=1;k<pts.length;k++){const tan=i=>{const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)],L=Math.hypot(b[0]-a[0],b[1]-a[1])||1;return [-(b[1]-a[1])/L*MRH,(b[0]-a[0])/L*MRH]};
  const [ax,az]=pts[k-1],[bx,bz]=pts[k],na=tan(k-1),nb=tan(k),y=.145;
  pos.push(ax+na[0],y,az+na[1],bx+nb[0],y,bz+nb[1],bx-nb[0],y,bz-nb[1], ax+na[0],y,az+na[1],bx-nb[0],y,bz-nb[1],ax-na[0],y,az-na[1])}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();
 if(g.attributes.normal.array[1]<0){const a=g.attributes.position.array;for(let i=0;i<a.length;i+=9)for(let c=0;c<3;c++){const t=a[i+3+c];a[i+3+c]=a[i+6+c];a[i+6+c]=t}g.computeVertexNormals()}
 mesh(g,M(0x45484f),0,0,0,false);
 let acc=0;for(let k=1;k<pts.length;k++){const [ax,az]=pts[k-1],[bx,bz]=pts[k],L=Math.hypot(bx-ax,bz-az);acc+=L;if(acc<14)continue;acc=0;   // เส้นประกลางถนนช่วงโค้ง
  const d=mesh(new THREE.BoxGeometry(.5,.3,6),M(0xf2f2f2),(ax+bx)/2,.05,(az+bz)/2,false);d.rotation.y=Math.atan2(bx-ax,bz-az)}}
const MRDASH=[];for(let x=-GR*.75;x<TUN.XC-4;x+=14)MRDASH.push(mesh(new THREE.BoxGeometry(6,.3,.5),M(0xf2f2f2),x,.05,MRZ,false));   // เส้นประกลางถนน (ช่วงทางม้าลายเอาออก — ดู ZBX)

// textures
const winTex=(b,rx,ry)=>{const cw=128,ch=Math.round(128*b.fh/6);
 const t=cv(cw,ch,(g,w,h)=>{g.fillStyle=b.col;g.fillRect(0,0,w,h);g.fillStyle='rgba(0,0,0,.06)';g.fillRect(0,h-4,w,4);
  const glass=(x,y,ww,hh)=>{const gr=g.createLinearGradient(x,y,x+ww,y+hh);gr.addColorStop(0,'#7fb0d4');gr.addColorStop(1,'#35597a');g.fillStyle=gr;g.fillRect(x,y,ww,hh);g.strokeStyle='rgba(255,255,255,.5)';g.strokeRect(x,y,ww,hh)};
  if(b.win==='office')glass(w*.14,h*.3,w*.72,h*.4);
  else if(b.win==='band'){glass(w*.04,h*.12,w*.92,h*.22);g.strokeStyle='rgba(0,0,0,.12)';for(let i=1;i<4;i++){g.beginPath();g.moveTo(w*i/4,h*.4);g.lineTo(w*i/4,h);g.stroke()}}
  else if(b.win!=='none')glass(w*.34,h*.38,w*.32,h*.2)});
 t.repeat.set(rx,ry);return t};
const solarTex=cv(64,128,(g,w,h)=>{g.fillStyle='#14296b';g.fillRect(0,0,w,h);g.strokeStyle='#4a6fd0';g.lineWidth=1;for(let i=0;i<=6;i++){g.beginPath();g.moveTo(i*w/6,0);g.lineTo(i*w/6,h);g.stroke()}for(let j=0;j<=12;j++){g.beginPath();g.moveTo(0,j*h/12);g.lineTo(w,j*h/12);g.stroke()}g.strokeStyle='#cfd8f0';g.lineWidth=3;g.strokeRect(0,0,w,h)});
const roofM=M(0xa9a9a4,{roughness:1});
const pick=[],outlines={},labels=[],solars=[],groups={};
// โซนคลิกเลือกวัตถุ (มองไม่เห็น): id ตรงกับ OBJECTS ใน factoryBuildings.ts — เก็บจุดศูนย์กลาง/ขนาดไว้ใช้เลื่อนกล้อง (dz = ค่าเลื่อนที่จะถูกใส่ภายหลัง)
const ICONS=[],METERS={},ICONX=[];let CDAP=null,BOILERP=null;   // BOILERP = ตำแหน่งปล่องควันห้อง Boiler (ไอคอน Boiler เยื้องหลบปล่อง)
// ไอคอน/ป้ายตัวเลขกดได้: key ของมิเตอร์ → id วัตถุที่จะเลือก (กล้องเลื่อนไปหา + แสดงข้อมูลมุมขวาบน)
const ICONID={water:'o_wmeter',power:'o_emeter',tr1:'o_tr1',tr2:'o_tr2',tr3:'o_tr3',tr4:'o_tr4',tr5:'o_tr5',tank14:'o_tank14',b5tank:'o_b5tank',pump:'o_pump',pool:'o_pool',b5chiller:'o_b5chiller',chiller:'o_chiller',cda:'r_cda',pwtank:'r_pw',whtank:'o_whtank',gen:'o_gen',boiler:'r_boiler',solar_fac:'o_solar_fac',solar_wh:'o_solar_wh',ww_final:'o_wt_final',ww_sbr:'o_wt_sbr',ww_sand:'o_wt_sand',ww_eq:'o_wt_eq'};   // ICONX = ก้านแสง/เงาของไอคอน (ซ่อน-แสดงพร้อมไอคอน)
const SHUT={},ANIMK=[],GATE={},NOMERGE=[];let NIGHTK=0;   // NIGHTK = ระดับกลางคืน 0–1 (ใช้กับไฟหน้ารถ)   // ประตูม้วนท่าโหลด (เปิด-ปิดได้), ชิ้นที่ขยับได้ (ไม่รวม mesh), ไม้กั้นทางเข้า
// ไฮไลต์ object ที่เลือก: กลางวัน = มืดลง, กลางคืน = สว่างขึ้น (HLM[id] = mesh ที่อยู่ในโซนคลิกของ object นั้น)
const HLM={};let hlOn=null,hlNight=false,isNight=false,hlC=[];                                                                         // ไอคอนลอย (ขยายตามระยะกล้อง)
const WALL0={};   // แนวกำแพงเดิม (zW = แนวหน้า, wE = ขอบป้าย, xL/xE/zB = ซ้าย/ขวา/หลัง)
const ZONES={},zoneM=new THREE.MeshBasicMaterial({visible:false});
// ===== ชิ้นของโรงงาน (อาคาร + จุดที่คลิกได้) สำหรับเครื่องมือจัดวาง: ห้องในอาคารรวมกับอาคาร, จุดที่มี parent ซ้อนอยู่ในชิ้นของ parent =====
const ROOMP={};for(const r of ROOMS)ROOMP[r.id]=r.parent;
const pieceOf=id=>ROOMP[id]||id;
let PIECE_BOXES=null;
const PIECES={},PIECE_T={};   // ชิ้น id → {g:Group,...} (สร้างหลังรวม mesh) ; PIECE_T: id → {p:[dx,dy,dz], r:องศา, h:ซ่อน}
function pieceBoxes(){return B.map(b=>{const m=4.5;return [b.id,new THREE.Box3(V(b.cx-b.ex/2-m,-1,b.cz-b.ez/2-m),V(b.cx+b.ex/2+m,b.h+8,b.cz+b.ez/2+m))]})}
const _pc=new THREE.Vector3();
/** อาคารที่วัตถุ (กรอบ bb พิกัดโลก) อยู่ภายในทั้งชิ้น (เผื่อขอบ 4.5 ม.) — '' = ไม่ใช่ส่วนของอาคาร (พื้น ถนน ต้นไม้ ...) */
function bldPiece(bb){const bs=PIECE_BOXES||(PIECE_BOXES=pieceBoxes());bb.getCenter(_pc);for(const [id,b] of bs)if(b.containsPoint(_pc)&&b.containsBox(bb))return id;return ''}
function zone(id,x,y,z,sx,sy,sz,dz=0,dir=0){const m=new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz),zoneM);m.position.set(x,y,z);m.userData.id=id;scene.add(m);pick.push(m);ZONES[id]={x,y,z:z+dz,s:Math.max(sx,sy*1.5,sz),dir,top:y+sy/2,m}}

function label(b){const w=512,h=140;const t=cv(w,h,(g)=>{g.fillStyle='rgba(20,24,32,.82)';g.beginPath();g.roundRect?g.roundRect(4,4,w-8,h-8,26):g.rect(4,4,w-8,h-8);g.fill();g.fillStyle='#fff';g.textAlign='center';g.font='bold 46px sans-serif';g.fillText(b.name,w/2,60);g.fillStyle='#ffb4b4';g.font='34px sans-serif';g.fillText(locTh('factory_layout3d.scene.building_dims',{w:b.w,l:b.l,h:b.h}),w/2,108)});
 const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,depthTest:false,transparent:true}));s.scale.set(44,12,1);s.renderOrder=10;s.position.set(b.lx!==undefined?b.lx:b.cx,b.h+(b.solar?4:b.hvac?8:6)+8,b.cz);scene.add(s);labels.push(s)}

const FY=.3;                                                                            // อาคารโรงงานยกพื้นสูง 30 ซม.
B.forEach(b=>{const _n0=scene.children.length;
 const rx=Math.max(1,Math.round(b.ez/6)),rz=Math.max(1,Math.round(b.ex/6));
 const side=()=>M(0xffffff,{map:winTex(b,rx,b.fl)}),end=()=>M(0xffffff,{map:winTex(b,rz,b.fl)});
 const mt=(n=b.l)=>{const t=cv(16,16,(g,w,h)=>{g.fillStyle='#ffffff';g.fillRect(0,0,8,h);g.fillStyle='#e9ebee';g.fillRect(8,0,8,h)});t.repeat.set(Math.round(n/.5),1);return new THREE.MeshStandardMaterial({map:t,roughness:.5,metalness:.1})};
 const cc=()=>{const t=cv(128,128,(g,w,h)=>{g.fillStyle='#f4f5f6';g.fillRect(0,0,w,h);for(let i=0;i<900;i++){g.fillStyle=`rgba(${170+Math.random()*60|0},${170+Math.random()*60|0},${170+Math.random()*60|0},.10)`;g.fillRect(Math.random()*w,Math.random()*h,3,3)}g.strokeStyle='rgba(60,60,60,.45)';g.lineWidth=2;g.strokeRect(0,0,w,h)});t.repeat.set(rz,b.fl);return M(0xffffff,{map:t,roughness:.95})};
 const fE=()=>{const t=cv(16,128,(g,w,h)=>{g.fillStyle='#eef0f2';g.fillRect(0,0,w,h);g.fillStyle='#d3d7dc';g.fillRect(0,0,6,h);g.fillStyle='#2f8a99';g.fillRect(0,0,w,h*.16);g.fillStyle='#246f7c';g.fillRect(0,h*.16,w,3)});t.repeat.set(Math.round(b.l/.5),1);return new THREE.MeshStandardMaterial({map:t,roughness:.5,metalness:.35})}; // ผนังโรงงานด้านถนน: เมทัลชีทขาว แถบบนสีเขียวน้ำทะเล
 const pnl=(w,h)=>{const t=cv(128,128,(g,W,H)=>{g.fillStyle='#eef0f1';g.fillRect(0,0,W,H);g.strokeStyle='#c8ccd0';g.lineWidth=3;g.strokeRect(1,1,W-2,H-2)});t.repeat.set(w/1.6,h/2);return M(0xffffff,{map:t,roughness:.7})}; // แผ่นผนังสีขาวมีร่องรอยต่อ (อาคาร 5)
 const brn=(w,h)=>{const t=cv(64,64,(g,W,H)=>{g.fillStyle='#71675f';g.fillRect(0,0,W,H);g.fillStyle='#665d55';g.fillRect(0,H-3,W,3)});t.repeat.set(w/4,h/4);return M(0xffffff,{map:t,roughness:.85})};
 const mats=b.id==='wh'?[mt(),mt(),roofM,roofM,end(),mt(b.ex)]:b.id==='fac'?[fE(),side(),roofM,roofM,(()=>{const m=fE();m.map.repeat.set(Math.round(b.w/.5),1);return m})(),end()]:b.id==='b5'?[pnl(b.ez,b.h),pnl(b.ez,b.h),roofM,roofM,pnl(b.ex,b.h),brn(b.ex,b.h)]:b.id==='b4'?[M(0xf1f2ef,{roughness:.92}),M(0xf1f2ef,{roughness:.92}),roofM,roofM,end(),M(0xf1f2ef,{roughness:.92})]:[side(),side(),roofM,roofM,end(),end()];
 const m=mesh(new THREE.BoxGeometry(b.ex,b.h,b.ez),mats,b.cx,b.h/2,b.cz);m.userData.id=b.id;pick.push(m);
 const lvY=i=>b.fh1?b.base+b.fh1+(i-1)*b.fh:i*b.fh;                                     // ระดับพื้น/ขอบชั้น (อาคาร 1 ชั้นแรกสูงไม่เท่าชั้นอื่น)
 if(b.id!=='b5'&&b.id!=='b4')for(let i=1;i<=b.fl;i++)mesh(new THREE.BoxGeometry(b.ex+.5,.3,b.ez+.5),M(0x8d9097),b.cx,lvY(i),b.cz,false);
 if(b.base)mesh(new THREE.BoxGeometry(b.ex+.3,b.base,b.ez+.3),M(0xd9dad6,{roughness:.9}),b.cx,b.base/2,b.cz);   // ฐานยกพื้น   // ชายคา/ขอบชั้น
 const o=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(b.ex+1,b.h+1,b.ez+1)),new THREE.LineBasicMaterial({color:0xff3b3b}));
 o.position.set(b.cx,b.h/2,b.cz);o.visible=false;scene.add(o);outlines[b.id]=o;
 if(b.solar&&b.id==='wh'){   // โกดัง: แผงโซลาร์เว้นที่ห้องลิฟต์ (ปลายฝั่งลานโหลด) + ถังเก็บน้ำ 2 ถัง (ริมฝั่งตะวันตก) — แบ่งเป็นช่วง ๆ
  const X0=b.cx-b.ex/2+1.5,X1=b.cx+b.ex/2-1.5,Z0=b.z0+2,Z1=b.z0+b.ez-2,dk=M(0x222831);
  for(const [a0,a1,c0,c1] of[[X0,X1,Z0,b.z0+30],[X0+3.4,X1,b.z0+30,b.z0+37.4],[X0,X1,b.z0+37.4,b.z0+43.3],[X0+11.5,X1,b.z0+43.3,Z1]]){
   const pw=a1-a0,pl=c1-c0,t=solarTex.clone();t.needsUpdate=true;t.repeat.set(Math.max(1,Math.round(pw/1.1)),Math.max(1,Math.round(pl/2.2)));
   const sm=new THREE.MeshStandardMaterial({map:t,roughness:.25,metalness:.55}),s=mesh(new THREE.BoxGeometry(pw,.35,pl),[dk,dk,sm,dk,dk,dk],(a0+a1)/2,b.h+.35,(c0+c1)/2);s.userData.id=b.id;pick.push(s);solars.push(s)}}
 else if(b.solar){const n=b.solar,gw=n===2?1.4:0,pw=(b.w-3-gw)/n,pl=b.l-4;
  for(let k=0;k<n;k++){const t=solarTex.clone();t.needsUpdate=true;t.repeat.set(Math.round(pw/1.1),Math.round(pl/2.2));
   const dk=M(0x222831);const sm=new THREE.MeshStandardMaterial({map:t,roughness:.25,metalness:.55});
   const x=b.cx+(n===2?(k?1:-1)*(pw/2+gw/2):0);
   const s=mesh(new THREE.BoxGeometry(pw,.35,pl),[dk,dk,sm,dk,dk,dk],x,b.h+.35,b.cz);s.userData.id=b.id;pick.push(s);solars.push(s)}}
 // ดาดฟ้าอาคาร 5 (hvac): สร้างแยกด้านล่าง ตามผังดาดฟ้า
 label(b);if(b.id==='fac')for(let i=_n0;i<scene.children.length;i++)scene.children[i].position.y+=FY});   // ยกตัวอาคารโรงงานขึ้นบนฐาน

// ===== อาคาร 5 ด้านหน้า (ฝั่งถนนเข้าโรงงาน, +X) และด้านข้าง (ฝั่งโรงงาน, -Z) ตามรูปจริง =====
{const b=B[2],H=b.h,xF=b.cx+b.ex/2,xW=b.cx-b.ex/2,z0=b.z0,z1=b.z0+b.ez,Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d),Y1=V(0,1,0);
 const chr=M(0x3f454c,{roughness:.6,metalness:.2}),gry=M(0x6f757c,{roughness:.7}),wht=M(0xf2f3f4,{roughness:.7}),rec=M(0xe1e4e7,{roughness:.8}),
  gls=M(0x252c33,{roughness:.15,metalness:.5}),frm=M(0x2b3036,{metalness:.5,roughness:.4}),rlW=M(0xe9ebed,{metalness:.4,roughness:.4}),pvc=M(0xf0f0ee,{roughness:.5}),red=M(0xd23a2a,{roughness:.45,metalness:.3});
 const pipe=(a,c,r,m)=>{const d=V(0,0,0).subVectors(c,a),o=mesh(new THREE.CylinderGeometry(r,r,d.length(),10),m,0,0,0);o.position.copy(a).addScaledVector(d,.5);o.quaternion.setFromUnitVectors(Y1,d.clone().normalize())};
 const win=(x,y,z,w,h,ax)=>{if(ax==='x'){mesh(Bx(.06,h,w),gls,x,y,z,false);mesh(Bx(.08,h+.1,.06),frm,x,y,z-w/2);mesh(Bx(.08,h+.1,.06),frm,x,y,z+w/2);mesh(Bx(.08,.06,w),frm,x,y+h/2,z);mesh(Bx(.08,.06,w),frm,x,y-h/2,z);mesh(Bx(.08,.05,w),frm,x,y,z,false)}
  else{mesh(Bx(w,h,.06),gls,x,y,z,false);mesh(Bx(.06,h+.1,.08),frm,x-w/2,y,z);mesh(Bx(.06,h+.1,.08),frm,x+w/2,y,z);mesh(Bx(w,.06,.08),frm,x,y+h/2,z);mesh(Bx(w,.06,.08),frm,x,y-h/2,z)}};
 // --- ด้านหน้า: ชั้นล่างถอยเข้า ผนังเทาเข้ม + หน้ากระจก + ประตู
 mesh(Bx(.04,4,b.ez),gry,xF+.02,2,(z0+z1)/2,false);
 for(const [a,c] of[[z0+1.2,z0+11.4],[z0+13.2,z1-.6]]){const n=Math.round((c-a)/1.6);for(let i=0;i<n;i++){const w=(c-a)/n;win(xF+.06,1.9,a+w*(i+.5),w-.05,3.1,'x')}}
 mesh(Bx(.06,2.25,1.0),M(0xc7ccd1,{metalness:.4,roughness:.4}),xF+.06,1.37,z0+12.3,false);mesh(Bx(.07,.8,.14),gls,xF+.09,1.6,z0+12.1,false);   // ประตูเหล็ก
 mesh(Bx(.5,4,.5),gry,xF-.2,2,z0+.25);                                                                         // เสามุม
 // บันไดหน้าทางเข้า + ชาน + กระถางแจกันขาว
 mesh(Bx(2.4,.45,b.ez-1.5),M(0x8f949a,{roughness:.8}),xF+1.2,.225,z0+b.ez/2+.4);
 for(let k=0;k<3;k++)mesh(Bx(.35,.15*(3-k),b.ez-3),M(0x8f949a,{roughness:.8}),xF+2.4+.175+k*.35,.075*(3-k),z0+b.ez/2+.4);
 {const u=xF+3.8,zz=z0+11.6;mesh(new THREE.CylinderGeometry(.18,.28,.45,14),pvc,u,.225,zz);mesh(new THREE.CylinderGeometry(.34,.2,.45,14),pvc,u,.67,zz);mesh(new THREE.SphereGeometry(.38,8,6),M(0x4c8a3c),u,1.0,zz)}
 // กันสาดทางเข้า: แผ่นเรียบสีเทาเข้ม ยื่น 2.6 ม. + แปใต้กันสาด
 mesh(Bx(2.6,.22,b.ez),chr,xF+1.3,3.95,(z0+z1)/2);                                   // กันสาดเสมอขอบอาคารฝั่งอาคาร 4
 for(let z=z0+.6;z<z1-.2;z+=1.4)mesh(Bx(2.5,.12,.08),M(0x9aa0a6,{metalness:.4}),xF+1.3,3.78,z,false);
 // แถบเทาเข้มใต้พื้นชั้น 2 + กรอบเทาเข้มขอบบนและมุมฝั่งโรงงาน
 mesh(Bx(.3,.5,b.ez+.1),chr,xF+.15,4.25,(z0+z1)/2);
 mesh(Bx(.6,.7,b.ez+.3),chr,xF+.1,H-.15,(z0+z1)/2);mesh(Bx(b.ex+.3,.7,.5),chr,b.cx,H-.15,z0-.05);
 mesh(Bx(.6,H-4,.55),chr,xF+.1,4+(H-4)/2,z0-.05);
 // ส่วนเหนือ (ฝั่งโรงงาน) ของหน้าอาคาร: ร่องหน้าต่างแนวตั้ง
 {const zs=z0+4.6;mesh(Bx(.05,H-6,1.3),rec,xF+.03,5+(H-6)/2,zs,false);for(let y=6.2;y<H-1;y+=4)win(xF+.07,y,zs,.65,1.4,'x')}
 mesh(Bx(.08,H-4,.35),chr,xF+.04,4+(H-4)/2,z0+9.2,false);                                                    // ร่องแบ่งเทาเข้ม
 // ส่วนใต้ (ฝั่งอาคาร 4): ชั้น 2-3 หน้าต่างกล่องยื่น, ชั้น 4-6 กล่องเทาเข้มยื่น
 for(const y of[6.1,10.1]){const zz=z0+12.6;mesh(Bx(.45,1.9,1.9),wht,xF+.22,y,zz);mesh(Bx(.06,1.3,1.3),wht,xF+.46,y,zz,false);win(xF+.47,y,zz,1.0,1.2,'x')}
 mesh(Bx(.5,H-12,b.ez-9.4+.3),chr,xF+.25,12+(H-12)/2,z0+9.4+(b.ez-9.4+.3)/2);
 for(let y=14;y<H;y+=4){const zz=z0+12.6;mesh(Bx(.3,1.7,1.9),wht,xF+.55,y,zz);win(xF+.66,y,zz,1.3,1.1,'x');mesh(Bx(.5,.06,1.9),chr,xF+.75,y+.85,zz)}
 // --- ด้านข้าง (ฝั่งโรงงาน): ระเบียงทุกชั้น ราวสีขาว, แอร์ชั้น 2, ท่อน้ำทิ้งขาว, ชั้นล่างผนังน้ำตาลหน้าต่างเล็ก + ประตูเทา + ท่อดับเพลิงแดง
 const zN=z0-.02,xb0=xW+.2,xb1=xF-3.1;
 const balcony=(y,d)=>{mesh(Bx(xb1-xb0,.22,d),wht,(xb0+xb1)/2,y-.11,zN-d/2);mesh(Bx(xb1-xb0,.18,.06),M(0xd5d8db),(xb0+xb1)/2,y-.31,zN-d+.03,false);
  const zr=zN-d+.08,n=Math.round((xb1-xb0)/.15);for(const yy of[.95,.5])mesh(Bx(xb1-xb0,.05,.05),rlW,(xb0+xb1)/2,y+yy,zr,false);
  for(let i=0;i<=n;i+=1)mesh(Bx(.03,.95,.03),rlW,xb0+(xb1-xb0)*i/n,y+.475,zr,false);for(const x of[xb0,xb1])mesh(Bx(.04,.95,d),rlW,x,y+.475,zN-d/2,false)};
 balcony(4,1.7);for(let y=8;y<H;y+=4)balcony(y,1.15);
 const acM=M(0xe6e8ea,{metalness:.3,roughness:.5}),fan=M(0x2a2d31);
 for(let x=xb0+1.2;x<xb1-.8;x+=1.6){mesh(Bx(.85,.65,.33),acM,x,4.33,zN-1.2);mesh(new THREE.CylinderGeometry(.22,.22,.02,14).rotateX(Math.PI/2),fan,x+.1,4.33,zN-1.37,false)}
 for(const [x,o] of[[xb1+.35,0],[xb1+.6,.2]]){pipe(V(x,.3,zN-.12-o),V(x,H-.2,zN-.12-o),.08,pvc);for(let y=6;y<H;y+=4)mesh(Bx(.1,.06,.25),rlW,x,y,zN-.06-o/2,false)}
 mesh(Bx(xF-xb1-.6,4,.04),gry,(xb1+.3+xF-.3)/2,2,zN-.01,false);                                               // ผนังเทาชั้นล่างใกล้มุม
 mesh(Bx(1.0,2.2,.05),M(0x7d838a,{metalness:.3,roughness:.5}),xF-1.6,1.1,zN-.03,false);win(xF-1.6,2.95,zN-.05,.6,.9,'z');
 pipe(V(xb1+1.3,0,zN-.12),V(xb1+1.3,4.3,zN-.12),.07,red);mesh(new THREE.SphereGeometry(.12,10,8),red,xb1+1.3,1.2,zN-.15);
 pipe(V(xb1+1.3,1.2,zN-.12),V(xb1+1.75,1.2,zN-.12),.05,red);mesh(new THREE.CylinderGeometry(.1,.1,.06,10).rotateZ(Math.PI/2),red,xb1+1.78,1.2,zN-.12);
 for(const x of[xW+2.2,xW+5.2,xW+8.4,xW+11.4])win(x,2.3,zN-.04,1.0,1.3,'z');
 for(const x of[xW+2.2,xW+5.2,xW+8.4,xW+11.4])mesh(Bx(1.3,.08,.3),wht,x,3.08,zN-.15);                             // กันสาดเล็กเหนือหน้าต่าง
 for(let y=8;y<H;y+=4)for(const x of[xW+3.2,xW+9.2])win(x,y+1.6,zN-.04,.7,1.3,'z');
 // --- ด้านตะวันตก: หน้าต่างแนวตั้งเรียบ ๆ
 for(let y=6;y<H;y+=4)for(const z of[z0+4,z0+9,z0+14])win(xW-.04,y,z,.9,1.4,'x');
 // --- ด้านใต้ (ฝั่งอาคาร 4, +Z) ตามรูปจริง: ผนังเมทัลชีทลอนแนวนอนสีขาว + แถบเทาหน้าต่างเล็ก/บานเกล็ดทุกชั้น,
 //     แนวผนังเทาฝั่งตะวันตก, แนวบันไดผนังน้ำตาล+หน้าต่างซ้อนที่มุมฝั่งถนน, ด้านข้างกล่องเทาเข้มชั้น 4-6 มีช่องสี่เหลี่ยม 2 ช่อง, ราวกันตกดาดฟ้า
 {const zS=z1,xS0=xW+3,xS1=xF-1.8,xBx=xF-4.6;
  const sdT=cv(64,64,(g,w,h)=>{g.fillStyle='#f4f5f3';g.fillRect(0,0,w,h);for(let j=0;j<4;j++){g.fillStyle='#d9dbd8';g.fillRect(0,j*16+12,w,4)}});sdT.repeat.set((xS1-xS0)/2,H/.8);
  const sid=M(0xffffff,{map:sdT,roughness:.6,metalness:.15}),bnd=M(0x8e959c,{roughness:.7}),gW=M(0xa3a9ae,{roughness:.8}),brw=M(0x6e5a4a,{roughness:.85});
  const lvT=cv(64,64,(g,w,h)=>{g.fillStyle='#3a3f45';g.fillRect(0,0,w,h);g.fillStyle='#24282d';for(let j=0;j<8;j++)g.fillRect(0,j*8+5,w,3)});
  const lvr=(x,y,w,h,z=zS+.16)=>{const t=lvT.clone();t.needsUpdate=true;t.repeat.set(1,h/.5);mesh(Bx(w,h,.08),[frm,frm,frm,frm,M(0xffffff,{map:t,roughness:.6}),frm],x,y,z,false)};
  const sw=(x,y,z=zS+.15)=>win(x,y,z,.55,.45,'z');                                              // หน้าต่างบานเล็ก
  mesh(Bx(xS1-xS0,H-.4,.08),sid,(xS0+xS1)/2,(H-.4)/2,zS+.04);                                     // ผนังลอนแนวนอน
  mesh(Bx(xS0-xW,H,.06),gW,(xW+xS0)/2,H/2,zS+.03,false);                                         // แนวผนังเทาฝั่งตะวันตก
  for(let y=6;y<H;y+=4)win(xW+1.5,y,zS+.08,.7,1.3,'z');
  // แถบเทาชั้น 2-6
  for(let y=4;y<H;y+=4){const xe=y>=12?xBx:xS1;mesh(Bx(xe-xS0-.6,1.5,.06),bnd,(xS0+.3+xe-.3)/2,y+1.9,zS+.1,false)}
  for(const y of[4,12,16,20])for(let x=xS0+1.2;x<(y>=12?xBx:xS1)-2.6;x+=1.1)if(((x-xS0)/1.1|0)%4!==3)sw(x,y+2.1);
  lvr(xS1-1.4,4+1.9,1.5,1.4);                                                                     // ชั้น 2: บานเกล็ดด้านขวา
  lvr(xS0+6.2,8+1.9,3.6,1.4);lvr(xS0+10.2,8+1.9,3.4,1.4);                                          // ชั้น 3: บานเกล็ดใหญ่ 2 ชุด
  for(const x of[xBx-2.2,xBx-1.2])win(x,12+1.9,zS+.15,.6,1.2,'z');                                 // ชั้น 4: หน้าต่าง 2 บาน
  // ชั้นล่าง: หน้าต่างเล็กชิดบน + บานเกล็ดสูง + ท่อน้ำฝน
  for(const x of[xS0+1.4,xS0+3.2,xS0+4.0,xS0+4.8])sw(x,3.2);
  lvr(xS1-.7,1.7,.9,2.6);mesh(Bx(.5,.35,.12),M(0xe6e8ea),xS1-1.7,2.9,zS+.12);
  pipe(V(xS1-2.4,.1,zS+.2),V(xS1-2.4,H-.3,zS+.2),.07,M(0xd2d4d6,{metalness:.4,roughness:.4}));
  // แนวบันไดที่มุมฝั่งถนน: ผนังน้ำตาล + หน้าต่างซ้อนแนวตั้ง (ชั้น 1-3) และบานกระทุ้งชั้นล่าง
  mesh(Bx(xF-xS1,12,.1),brw,(xS1+xF)/2,6,zS+.05);
  for(const y of[5.9,8.3,10.6])win((xS1+xF)/2,y,zS+.12,1.2,1.7,'z');
  for(const x of[xS1+.5,xS1+1.2]){const o=mesh(Bx(.6,1.0,.05),gls,x,2.9,zS+.3,false);o.rotation.x=-.35}
  win((xS1+xF)/2,1.4,zS+.12,1.3,1.2,'z');
  // ด้านข้างกล่องเทาเข้ม ชั้น 4-6: ยื่นออกจากผนัง + ช่องสี่เหลี่ยมลึก 2 ช่อง (มีบานเกล็ดด้านใน)
  {const bw=xF+.5-xBx,bx=(xBx+xF+.5)/2;mesh(Bx(bw,H-12+.3,.7),chr,bx,12+(H-12+.3)/2,zS+.35);
   for(let y=13;y<H;y+=1.6)mesh(Bx(bw,.02,.02),M(0x52585f),bx,y,zS+.71,false);
   for(const y of[16.6,20.4]){mesh(Bx(1.3,1.5,.04),M(0x15181b),bx-.4,y,zS+.72,false);lvr(bx-.4,y,1.0,1.1,zS+.66)}
   mesh(Bx(bw,.25,.8),M(0xd8dadc),bx,12-.1,zS+.4)}
  // ราวกันตกดาดฟ้าฝั่งใต้
  for(const yy of[.5,1.0])mesh(Bx(b.ex-5,.05,.05),rlW,b.cx-2,H+yy,zS-.15,false);
  for(let x=xW+.3;x<xF-4.5;x+=1.5)mesh(Bx(.05,1.0,.05),rlW,x,H+.5,zS-.15,false);
  // เลข 5 สีน้ำเงิน ที่ผนังเทาชั้นล่างด้านหน้า มุมฝั่งอาคาร 4
  mesh(Bx(.3,4,1.8),gry,xF+.08,2,zS-.9);
  {const t=cv(128,128,(g,w,h)=>{g.clearRect(0,0,w,h);g.fillStyle='#1f4f9f';g.font='bold 116px Arial, sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText('5',w/2,h/2+6)});
   const n=mesh(new THREE.PlaneGeometry(.75,.75),new THREE.MeshBasicMaterial({map:t,transparent:true}),xF+.24,1.5,zS-1.0,false);n.rotation.y=Math.PI/2}}
}
// ===== ดาดฟ้าอาคาร 5 ตามผัง (ด้านบนของผัง = ถนนเข้าโรงงาน = ทิศตะวันออก, ซ้ายของผัง = ทิศเหนือ) =====
// ถังเก็บน้ำ 4 ถัง (มุมถนน-ทิศเหนือ), ห้องควบคุมและปั๊มน้ำชิลเลอร์ สูง 4 ม. (มุมถนน-ทิศใต้), ชิลเลอร์ 2 ยูนิต (กลางดาดฟ้า ติดห้องควบคุม), ราวกันตกรอบดาดฟ้า
{const b=B[2],R=b.h,xW=b.cx-b.ex/2,xE=b.cx+b.ex/2,zN=b.z0,zS=b.z0+b.ez,Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d),Cy=(r1,r2,h,n=16)=>new THREE.CylinderGeometry(r1,r2,h,n),Y1=V(0,1,0);
 const PX=x=>xE-x/497*b.ex,PZ=u=>zN+u/483*b.ez;                                                      // พิกัดจากผัง (พิกเซล) -> เมตร
 const stl=M(0x8f969f,{metalness:.6,roughness:.4}),sst=M(0xe3e6ea,{metalness:.35,roughness:.3}),sstD=M(0xb9bec5,{metalness:.4,roughness:.35}),
  wallM=M(0xeeeae2,{roughness:.85}),slab=M(0xc9ccd0,{roughness:.9}),dark=M(0x3a3f47,{metalness:.4,roughness:.5}),ins=M(0xd6d9dd,{metalness:.7,roughness:.3}),
  blu=M(0x2f62b8,{metalness:.4,roughness:.45}),rlM=M(0xc9ced6,{metalness:.6,roughness:.35});
 const pipe=(a,c,r,m)=>{const d=V(0,0,0).subVectors(c,a),o=mesh(Cy(r,r,d.length(),12),m,0,0,0);o.position.copy(a).addScaledVector(d,.5);o.quaternion.setFromUnitVectors(Y1,d.clone().normalize())};
 const run=(pts,r,m)=>{for(let i=0;i<pts.length-1;i++)pipe(pts[i],pts[i+1],r,m);for(let i=1;i<pts.length-1;i++)mesh(new THREE.SphereGeometry(r*1.05,12,8),m,pts[i].x,pts[i].y,pts[i].z)};
 // --- ถังเก็บน้ำสแตนเลส 4 ถัง บนขาตั้ง (Ø2.2 ม. สูง 2 ม.)
 const tk=[[44,53],[125,53],[44,132],[125,132]].map(([u,v])=>[PX(v),PZ(u)]),tR=1.1,tB=R+.58;
 tk.forEach(([x,z])=>{for(const a of[0,1,2,3]){const t=a*Math.PI/2+Math.PI/4;mesh(Bx(.1,.54,.1),stl,x+Math.cos(t)*.8,R+.27,z+Math.sin(t)*.8)}
  mesh(Cy(tR+.05,tR+.05,.06,28),stl,x,R+.55,z);
  mesh(Cy(tR,tR,2,28),sst,x,tB+1,z);
  for(const y of[.5,1.0,1.5])mesh(Cy(tR+.012,tR+.012,.05,28),sstD,x,tB+y,z,false);                 // แถบรัดถัง
  const d=mesh(new THREE.SphereGeometry(tR,28,10,0,Math.PI*2,0,Math.PI/2),sst,x,tB+2,z);d.scale.y=.25;
  mesh(Cy(.22,.22,.08,16),sstD,x,tB+2.27,z);                                                        // ฝาถัง
  mesh(Cy(.05,.05,.25,8),sstD,x+.5,tB+2.2,z)});                                                      // ท่อระบายอากาศ
 // --- ห้องควบคุมและปั๊มน้ำชิลเลอร์ สูง 4 ม.
 const rX0=PX(196),rX1=xE,rZ0=PZ(185),rZ1=zS,rH=4,rcx=(rX0+rX1)/2,rcz=(rZ0+rZ1)/2;
 mesh(Bx(rX1-rX0,rH,rZ1-rZ0),wallM,rcx,R+rH/2,rcz);
 mesh(Bx(rX1-rX0+.3,.2,rZ1-rZ0+.3),slab,rcx,R+rH+.1,rcz);                                          // พื้นหลังคาห้อง
 mesh(Bx(rX1-rX0+.3,.35,.1),slab,rcx,R+rH+.37,rZ0-.1);mesh(Bx(.1,.35,rZ1-rZ0+.3),slab,rX0-.1,R+rH+.37,rcz); // ขอบกันซึม
 const dX=rX0+1.2;mesh(Bx(1.0,2.1,.06),dark,dX,R+1.05,rZ0-.03);mesh(Bx(1.12,.06,.08),stl,dX,R+2.13,rZ0-.03);
 mesh(Bx(.06,.04,.12),sstD,dX+.35,R+1.05,rZ0-.08,false);                                           // ประตูเหล็ก + มือจับ
 const lvT=cv(32,32,(g,w,h)=>{g.fillStyle='#9aa0a8';g.fillRect(0,0,w,h);for(let j=0;j<h;j+=8){g.fillStyle='#5d636b';g.fillRect(0,j+5,w,3)}});
 for(const xx of[rX0+3.2,rX0+5.6]){const t=lvT.clone();t.needsUpdate=true;t.repeat.set(2,4);mesh(Bx(1.5,.9,.05),new THREE.MeshStandardMaterial({map:t,metalness:.4,roughness:.5}),xx,R+2.9,rZ0-.03,false)} // บานเกล็ดระบายอากาศ
 mesh(Bx(1.2,.9,.04),M(0x6f9cc0,{metalness:.3,roughness:.2}),rX0+3.2,R+1.6,rZ0-.03,false);         // หน้าต่าง
 mesh(Bx(.04,.9,1.2),M(0x6f9cc0,{metalness:.3,roughness:.2}),rX0-.03,R+2.2,rZ1-1.6,false);
 const sgT=cv(256,64,(g,w,h)=>{g.fillStyle='#1f4f8f';g.fillRect(0,0,w,h);g.fillStyle='#fff';g.font='bold 26px sans-serif';g.textAlign='center';g.fillText('ห้องควบคุม/ปั๊มชิลเลอร์',w/2,42)});
 mesh(Bx(1.6,.4,.02),new THREE.MeshStandardMaterial({map:sgT}),dX,R+2.45,rZ0-.04,false);
 // --- ชิลเลอร์ 2 ยูนิต บนแท่นเหล็ก
 const cX0=PX(315),cX1=PX(225),cZ0=PZ(181),cZ1=PZ(370),ccx=(cX0+cX1)/2,ccz=(cZ0+cZ1)/2,uL=cX1-cX0-.4,uW=(cZ1-cZ0-.7)/2,uH=2.2;
 mesh(Bx(cX1-cX0,.25,cZ1-cZ0),dark,ccx,R+.125,ccz);
 const vT=cv(128,128,(g,w,h)=>{g.fillStyle='#eef0f2';g.fillRect(0,0,w,h);g.fillStyle='#262a31';
  g.beginPath();g.moveTo(w*.06,h*.08);g.lineTo(w*.3,h*.08);g.lineTo(w*.48,h*.92);g.lineTo(w*.4,h*.92);g.closePath();g.fill();
  g.beginPath();g.moveTo(w*.94,h*.08);g.lineTo(w*.7,h*.08);g.lineTo(w*.52,h*.92);g.lineTo(w*.6,h*.92);g.closePath();g.fill();
  g.strokeStyle='#c4c8ce';g.lineWidth=3;g.strokeRect(1,1,w-2,h-2)});vT.repeat.set(2,1);
 const vM=new THREE.MeshStandardMaterial({map:vT,roughness:.55,metalness:.25}),uM=M(0xeef0f2,{roughness:.55,metalness:.25}),fd=M(0x2b2e33);
 const uZ=[cZ0+.25+uW/2,cZ1-.25-uW/2];
 uZ.forEach(uz=>{mesh(Bx(uL,uH,uW),[uM,uM,uM,uM,vM,vM],ccx,R+.25+uH/2,uz);                         // V-coil ด้านยาว
  for(const fx of[-uL/4,uL/4]){mesh(Cy(.62,.62,.35,24),uM,ccx+fx,R+.25+uH+.175,uz);mesh(Cy(.55,.55,.02,24),fd,ccx+fx,R+.25+uH+.36,uz)}
  mesh(Bx(.06,.5,.4),M(0xd9dde2,{metalness:.3}),cX1-.2-.03,R+1.4,uz+uW/2-.4,false);                  // แผงควบคุมเครื่อง
  for(const [y,dz] of[[R+.7,-.35],[R+1.05,.35]])run([V(cX1-.2,y,uz+dz),V(rX0,y,uz+dz)],.09,ins)});   // ท่อน้ำเย็นหุ้มฉนวน เข้าห้องปั๊ม
 // โซนคลิก: ถังเก็บน้ำประปา 4 ถัง / Chiller 2 ยูนิต + ห้องควบคุม-ปั๊มชิลเลอร์ (แยกกัน)
 {let x0=1e9,x1=-1e9,z0=1e9,z1=-1e9;tk.forEach(([x,z])=>{x0=Math.min(x0,x-tR);x1=Math.max(x1,x+tR);z0=Math.min(z0,z-tR);z1=Math.max(z1,z+tR)});
  zone('o_b5tank',(x0+x1)/2,R+1.45,(z0+z1)/2,x1-x0+.2,2.9,z1-z0+.2,0,1);
  const a0=Math.min(cX0,rX0),a1=Math.max(cX1,rX1),b0=Math.min(cZ0,rZ0),b1=Math.max(cZ1,rZ1);
  zone('o_b5chiller',(a0+a1)/2,R+rH/2,(b0+b1)/2,a1-a0+.2,rH,b1-b0+.2,0,-1)}
 // --- ท่อน้ำจากถังเก็บน้ำ (แต่ละแถว) เดินบนพื้นดาดฟ้าเข้าห้องควบคุม
 [[tk[0],tk[1]],[tk[2],tk[3]]].forEach(([a,c])=>{const x=a[0],y=R+.2;
  [a,c].forEach(t=>run([V(t[0],tB,t[1]),V(t[0],y,t[1])],.06,blu));
  run([V(x,y,a[1]),V(x,y,rZ0)],.07,blu);mesh(Bx(.2,.12,.2),dark,x,R+.06,(c[1]+rZ0)/2,false)});
 // --- ราวกันตกรอบดาดฟ้า (สูง 1.1 ม. เว้นแนวห้องควบคุม)
 const rail=(x0,z0,x1,z1)=>{const L=Math.hypot(x1-x0,z1-z0),n=Math.max(1,Math.round(L/1.5));
  for(let i=0;i<=n;i++)mesh(Bx(.06,1.1,.06),rlM,x0+(x1-x0)*i/n,R+.55,z0+(z1-z0)*i/n);
  for(const y of[1.1,.55])run([V(x0,R+y,z0),V(x1,R+y,z1)],.03,rlM);
  const ax=Math.abs(x1-x0)>Math.abs(z1-z0);mesh(Bx(ax?L:.02,.12,ax?.02:L),rlM,(x0+x1)/2,R+.06,(z0+z1)/2,false)};  // ขอบกันของตก
 const e=.15;rail(xW+e,zN+e,xE-e,zN+e);rail(xW+e,zN+e,xW+e,zS-e);rail(xW+e,zS-e,rX0-.05,zS-e);rail(xE-e,zN+e,xE-e,rZ0-.05);
}

// ชายคาเมทัลชีทสีน้ำเงิน ด้านตะวันออกของโรงงาน (ยื่น 1.5 ม. สูงจากพื้น 2.5 ม.)
const fc=B[1],FXE=fc.cx+fc.ex/2,FXW=fc.cx-fc.ex/2;                                   // ขอบผนังโรงงานฝั่งถนน (ตะวันออก) / ฝั่งชิลเลอร์ (ตะวันตก)
// ถนนเข้าโรงงาน: ขอบถนนฝั่งโรงงานชิดแผงกันชนสีเหลือง (ผิวนอก x = fc.ex/2+3.5+1.55+0.05 = 17.60) เว้นห่าง 1 ฟุต (0.3048 ม.)
// RXS = ระยะที่เลื่อนถนนและทุกอย่างฝั่งขวา (รถบรรทุกบนถนน, ลานจอดมอเตอร์ไซค์, ป้อม รปภ., โคมไฟถนน, เสาไฟฟ้า/หม้อแปลง) จากตำแหน่งเดิม (ถนนเดิม rdX = 23.5)
const rdW=6,rdX=FXE+3.5+1.55+.05+.3048+rdW/2,RXS=rdX-23.5;
// ลานปูนคอนกรีตรอบโรงงาน (แทนป่าข้างโรงงาน): กว้างออกจากกำแพง ~90 ม. ทั้งซ้าย ขวา และด้านหลัง ถึงแนวฟุตบาทถนนหลัก
const YARD={x0:-130,x1:Math.min(rdX+rdW/2+8.6+90,185),z0:-150,z1:MRZ-MRH-1.7};
// ชุมชนเมืองฝั่งโรงงาน (รอบลานคอนกรีต): ตะวันตก / หลังโรงงาน / ตะวันออก — สร้างด้วยตัวสร้างเมืองเดียวกับฝั่งตรงข้าม ในพิกัดสะท้อน z' = 2·MRZ − z
const FC=[{x0:-700,x1:-140,z0:-700,z1:MRZ-MRH-2},{x0:-140,x1:185,z0:-700,z1:-165},{x0:135,x1:300,z0:MRZ-420,z1:MRZ-MRH-2}],FCV=FC.map(r=>({x0:r.x0,x1:r.x1,z0:2*MRZ-r.z1,z1:2*MRZ-r.z0}));
if(LAND==='mixed'){const far={x0:1e7,x1:1e7+1,z0:1e7,z1:1e7+1};for(const Q of[...FC,...FCV])Object.assign(Q,far)}   // ป่าผสมเมือง: ไม่มีชุมชนฝั่งโรงงาน
if(!CITYV){const far={x0:1e7,x1:1e7+1,z0:1e7,z1:1e7+1};for(const Q of[CITY,CITY2,CITY3,CITY4,MALL,YARD,...FC,...FCV,AP.INT,AP.R])Object.assign(Q,far);AP.rd=()=>1e9}   // ป่าเขา: ไม่มีเมือง/สนามบิน/ห้าง/ลานคอนกรีต
// ช่องระหว่างโกดังกับโรงงาน: พื้นยกสูง 1 ม. มุงหลังคาเสมอชั้น 1 (สูง 8 ม.)
const wh=B[0],gz0=wh.z0+wh.ez,gL=fc.z0-gz0;
// ===== ดาดฟ้าโกดัง: ห้องลิฟต์ (สูง 3.5 ม.) ปลายฝั่งลานโหลด + ถังเก็บน้ำสแตนเลส 2 ถัง ริมฝั่งตะวันตก (ตามตำแหน่งที่กำหนดในแผนผัง) =====
{const R=wh.h,Bx=(a,b,c)=>new THREE.BoxGeometry(a,b,c),Cy=(a,b,c,n=24)=>new THREE.CylinderGeometry(a,b,c,n);
 const pipe=(a,b,r,m)=>{const d=new THREE.Vector3().subVectors(b,a),o=mesh(new THREE.CylinderGeometry(r,r,d.length(),10),m,0,0,0);o.position.copy(a).addScaledVector(d,.5);o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.clone().normalize())},
  run=(pts,r,m)=>{for(let i=0;i<pts.length-1;i++)pipe(pts[i],pts[i+1],r,m);for(let i=1;i<pts.length-1;i++)mesh(new THREE.SphereGeometry(r,10,8),m,pts[i].x,pts[i].y,pts[i].z)};
 const lx0=wh.cx-wh.ex/2+2.1,lx1=lx0+10.4,lz0=wh.z0+43.8,lz1=wh.z0+51.2,LH=3.5,lcx=(lx0+lx1)/2,lcz=(lz0+lz1)/2;
 const wl=M(0xdfe1e0,{roughness:.85}),cap=M(0xc4c7c9,{roughness:.8}),drM=M(0x8a939c,{metalness:.45,roughness:.45}),lvM=M(0x4a5058,{roughness:.6});
 mesh(Bx(lx1-lx0,LH,lz1-lz0),wl,lcx,R+LH/2,lcz);                                                                     // ห้องลิฟต์ สูง 3.5 ม.
 mesh(Bx(lx1-lx0+.5,.2,lz1-lz0+.5),cap,lcx,R+LH+.1,lcz);mesh(Bx(lx1-lx0+.52,.12,lz1-lz0+.52),M(0x9ea3a6),lcx,R+.06,lcz,false);   // หลังคาพื้นยื่น + ฐาน
 mesh(Bx(1.05,2.15,.06),drM,lx0+2.2,R+1.08,lz0-.03,false);mesh(Bx(.05,.05,.14),M(0x2b2f35),lx0+2.55,R+1.05,lz0-.08,false);   // ประตูเหล็กหน้าห้อง (หันเข้าดาดฟ้า)
 {const st=cv(256,64,(g,w,h)=>{g.fillStyle='#1d4fb8';g.fillRect(0,0,w,h);g.strokeStyle='#fff';g.lineWidth=3;g.strokeRect(4,4,w-8,h-8);g.fillStyle='#fff';g.textAlign='center';g.textBaseline='middle';
   g.font='bold 26px "Leelawadee UI", "Noto Sans Thai", Tahoma, sans-serif';g.fillText('ห้องเครื่องลิฟต์',w/2,26);g.font='600 15px "Segoe UI", Arial';g.fillText('LIFT MACHINE ROOM',w/2,50)});
  mesh(new THREE.PlaneGeometry(1.6,.4),new THREE.MeshStandardMaterial({map:st,roughness:.5}),lx0+2.2,R+2.55,lz0-.02,false).rotation.y=Math.PI}
 for(const x of[lx0+5,lx0+8])mesh(Bx(1.2,.6,.05),lvM,x,R+2.6,lz0-.03,false);                                         // ช่องระบายอากาศ
 for(const z of[lz0+2,lz0+5.4])mesh(Bx(.05,.6,1.2),lvM,lx1+.03,R+2.6,z,false);
 zone('o_whlift',lcx,R+LH/2,lcz,lx1-lx0+.4,LH+.4,lz1-lz0+.4);
 // ถังเก็บน้ำสแตนเลส 2 ถัง บนขาตั้งเหล็ก + แท่นปูน, ท่อเชื่อมระหว่างถัง
 const sst=M(0xd7dbe0,{metalness:.75,roughness:.28}),sstD=M(0xb9bec4,{metalness:.7,roughness:.35}),stl=M(0x6d7278,{metalness:.5,roughness:.5}),tR=1.2,tx=wh.cx-wh.ex/2+2.9,TZ=[wh.z0+31.8,wh.z0+35.6],tB=R+.65;
 TZ.forEach(z=>{mesh(Bx(2.9,.22,2.9),cap,tx,R+.11,z);   /* แท่นปูนสูง 22 ซม. ให้ผิวบนพ้นแผ่นทางเดินดาดฟ้า (สูง 15 ซม.) ไม่ซ้อนระนาบเดียวกัน */
 for(const a of[0,1,2,3]){const t=a*Math.PI/2+Math.PI/4;mesh(Bx(.1,.5,.1),stl,tx+Math.cos(t)*.85,R+.4,z+Math.sin(t)*.85)}
  mesh(Cy(tR+.05,tR+.05,.06,28),stl,tx,tB-.03,z);mesh(Cy(tR,tR,2.4,28),sst,tx,tB+1.2,z);
  for(const y of[.6,1.2,1.8])mesh(Cy(tR+.012,tR+.012,.05,28),sstD,tx,tB+y,z,false);                                  // แถบรัดถัง
  const d=mesh(new THREE.SphereGeometry(tR,28,10,0,Math.PI*2,0,Math.PI/2),sst,tx,tB+2.4,z);d.scale.y=.25;
  mesh(Cy(.24,.24,.08,16),sstD,tx,tB+2.68,z);mesh(Cy(.05,.05,.25,8),sstD,tx+.55,tB+2.6,z)});                        // ฝาถัง + ท่อระบายอากาศ
 run([V(tx+tR*.7,tB+.25,TZ[0]),V(tx+tR+.35,tB+.25,TZ[0]),V(tx+tR+.35,tB+.25,TZ[1]),V(tx+tR*.7,tB+.25,TZ[1])],.06,sstD);    // ท่อเชื่อมถัง
 zone('o_whtank',tx,R+1.7,(TZ[0]+TZ[1])/2,2*tR+.6,3.4,TZ[1]-TZ[0]+2*tR+.4)}
{const X0=wh.cx-wh.ex/2,X1=wh.cx+wh.ex/2,Z0=gz0,Z1=fc.z0,pcM=M(0xb5b8be,{roughness:1}),pb=(x0,x1,z0,z1)=>mesh(new THREE.BoxGeometry(x1-x0,1,z1-z0),pcM,(x0+x1)/2,.5,(z0+z1)/2);
 pb(X0,X1-4,Z0,Z1);
 // ===== ลานโหลดตามรูปจริง (มองจากถนนโรงงาน) =====
 const Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d),xF=X1-4,blu=M(0x1f4fa8,{roughness:.6}),blk=M(0x1b1d20,{roughness:.8}),ylw=M(0xf2b600,{roughness:.5}),wht=M(0xf3f3f1,{roughness:.85});
 const stripeT=cv(32,64,(g,w,h)=>{g.fillStyle='#f2b600';g.fillRect(0,0,w,h);g.fillStyle='#1b1d20';for(let y=-w;y<h;y+=24){g.beginPath();g.moveTo(0,y);g.lineTo(w,y+w);g.lineTo(w,y+w+12);g.lineTo(0,y+12);g.fill()}}),
  stM=new THREE.MeshStandardMaterial({map:stripeT,roughness:.5});
 // หน้าแท่นโหลด: ทาสีน้ำเงิน + ยางกันชนดำเป็นช่วง ๆ + แถบเหลืองขอบบน
 mesh(Bx(.04,1,Z1-Z0-5),blu,xF+.02,.5,(Z0+5+Z1)/2,false);mesh(Bx(.06,.06,Z1-Z0-5),ylw,xF+.03,1.0,(Z0+5+Z1)/2,false);
 for(let z=Z0+6;z<Z1-.5;z+=1.5)mesh(Bx(.18,.45,.35),blk,xF+.09,.55,z);
 // ห้องเลข 7 อยู่ในอาคารโกดัง (ชั้นล่าง ฝั่งขวาเมื่อมองจากถนน) ข้างทางลาด: หน้าต่างกระจก + เลข 7 บนผนังโกดังด้านที่หันไปทางโรงงาน
 // ทางลาดเดินขึ้นแท่นกว้าง 1.5 ม. ชิดผนังโกดัง ลาดจากฝั่งถนนขึ้นไปถึงแท่น (ขอบเหลือง ข้างทาสีน้ำเงิน)
 {const gl=M(0x1d2a35,{roughness:.15,metalness:.5}),wz=Z0+.03;
  mesh(Bx(1.4,1.0,.06),gl,xF-1.0,2.7,wz,false);mesh(Bx(1.6,.1,.14),wht,xF-1.0,2.15,wz+.04,false);
  for(const dx of[-.75,.75])mesh(Bx(.08,1.1,.08),wht,xF-1.0+dx,2.7,wz+.02,false);mesh(Bx(1.6,.08,.08),wht,xF-1.0,3.24,wz+.02,false);
  {const t=cv(128,128,(g,w,h)=>{g.clearRect(0,0,w,h);g.fillStyle='#1f4f9f';g.font='bold 110px Arial, sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText('7',w/2,h/2+6)});
   mesh(new THREE.PlaneGeometry(.7,.7),new THREE.MeshBasicMaterial({map:t,transparent:true}),xF+.7,2.8,wz,false)}
  const rw=1.5,rl=4.5,sh=new THREE.Shape();sh.moveTo(0,0);sh.lineTo(rl,0);sh.lineTo(0,1);sh.lineTo(0,0);             // สูง 1 ม. ที่ขอบแท่น ลาดลงไปทางถนน
  mesh(new THREE.ExtrudeGeometry(sh,{depth:rw,bevelEnabled:false}).translate(xF,0,Z0),M(0x8f9399,{roughness:1}),0,0,0);
  const L=Math.hypot(rl,1),e=mesh(Bx(L,.05,.12),ylw,xF+rl/2,.52,Z0+rw-.06,false);e.rotation.z=-Math.atan2(1,rl);
  {const s2=new THREE.Shape();s2.moveTo(0,0);s2.lineTo(rl,0);s2.lineTo(0,1);s2.lineTo(0,0);mesh(new THREE.ShapeGeometry(s2),M(0x1f4fa8,{roughness:.6,side:THREE.DoubleSide}),xF,0,Z0+rw+.01,false)}}
 // ของบนแท่น: ถังพลาสติกน้ำเงิน, กล่องลัง, พาเลท
 {const dr=M(0x1f5fd0,{roughness:.4}),pl=M(0xe0b020,{roughness:.7});
  for(let z=Z0+5.6;z<Z1-2.2;z+=.68){if(Math.abs(z-(Z1-11.4))<1.1||Math.abs(z-(Z1-6.6))<1.1)continue;mesh(Bx(1.1,.12,.66),pl,xF-.6,1.06,z);mesh(new THREE.CylinderGeometry(.29,.29,.9,14),dr,xF-.6,1.57,z)}      // ถังน้ำเงินเรียงแถวบนพาเลทริมแท่น   // เว้นช่องตรงพาเลทของช่องเทียบท่า
  for(let k=0;k<4;k++)mesh(new THREE.CylinderGeometry(.29,.29,.9,14),dr,xF-3.2-(k%2)*.62,1.45+(k>>1)*.92,Z0+6.2);
  const bx=M(0xc9a777,{roughness:.9});for(const [x,z,h] of[[xF-1.4,Z0+10,.9],[xF-1.4,Z0+10.9,.6],[xF-2.3,Z0+10.4,1.2]])mesh(Bx(.8,h,.8),bx,x,1+h/2,z);
  mesh(Bx(1.2,.8,1.0),M(0xc0262c,{roughness:.6}),xF-1.3,1.4,Z0+12.6)}
 // ประตูม้วนในลานโหลด (ผนังโรงงาน) + ไฟฟลูออเรสเซนต์ใต้หลังคา
 mesh(Bx(4.2,3.6,.08),M(0x2a2d31,{metalness:.4,roughness:.5}),xF-6,1+1.8,Z1-.06,false);
 for(const z of[Z0+6,Z0+10])mesh(Bx(.12,.05,1.2),M(0xfffbe8,{emissive:0xfff3c8,emissiveIntensity:.5}),xF-1.5,wh.fh-.5,z,false);
 // ชายคาหน้าลานโหลดฝั่งถนน (ตามรูปจากถนน): แผงลาด+แผงตั้ง สีน้ำเงินเดียวกับชายคาโรงงาน ขอบนอกแนวเดียวกับชายคาโรงงานฝั่งถนน,
 // ปลายทั้งสองข้างปิดด้วยแผงสีเดียวกัน, ใต้หลังคาเป็นโครงถักเหล็ก
 {const zA=Z0,zB=Z1,L=zB-zA,zc=(zA+zB)/2,teal=M(0x2f62a8,{roughness:.45,metalness:.4}),pink=teal,
   xIn=X1-1.2,yIn=5.7,xOut=FXE+3.5+.35+1.15,yOut=7.6,yTop=10.2;                        // ขอบนอกแนวเดียวกับชายคาโรงงานฝั่งถนน
  const sl=Math.hypot(xOut-xIn,yOut-yIn),sk=mesh(Bx(.1,sl,L),teal,(xIn+xOut)/2,(yIn+yOut)/2,zc);sk.rotation.z=-Math.atan2(xOut-xIn,yOut-yIn);
  mesh(Bx(.12,yTop-yOut,L),pink,xOut,(yOut+yTop)/2,zc);mesh(Bx(xOut-X1+.1,.1,L),pink,(X1+xOut)/2,yTop,zc);                       // แผงตั้ง + ฝาบน
  mesh(Bx(.14,.1,L),M(0x244e8a),xIn,yIn-.03,zc,false);                                                                         // ขอบล่าง
  {const sh=new THREE.Shape();sh.moveTo(xIn,yIn);sh.lineTo(xOut,yOut);sh.lineTo(xOut,yTop);sh.lineTo(X1,yTop);sh.lineTo(X1,yIn);sh.lineTo(xIn,yIn);
   const cap=mesh(new THREE.ShapeGeometry(sh),M(0x2f62a8,{roughness:.45,metalness:.4,side:THREE.DoubleSide}),0,0,zB,false)}            // ปิดปลายฝั่งโรงงาน
  {const sh=new THREE.Shape();sh.moveTo(X1,yIn);sh.lineTo(xIn,yIn);sh.lineTo(xOut,yOut);sh.lineTo(xOut,yTop);sh.lineTo(X1,yTop);sh.lineTo(X1,yIn);
   mesh(new THREE.ShapeGeometry(sh),M(0x2f62a8,{roughness:.45,metalness:.4,side:THREE.DoubleSide}),0,0,zA+.02,false)}                  // ปลายฝั่งโกดัง
  }
 // ปลอกเสากันชน สีน้ำเงิน + แถบเหลือง-ดำ ที่เสาหน้าลานฝั่งถนน
 mesh(Bx(.6,1.3,.6),[stM,stM,blu,blu,stM,stM],X1-.25,.65,Z1-.4)}
// หลังคาย่อยหน้าลานโหลดฝั่งโรงงาน (ซ้ายในรูปจากถนน): ยื่นออกมาทางถนนเสมอแนวห้องงานระบบ หลังคาเมทัลชีทฟ้า ขอบลอนน้ำเงิน ฝ้าขาว
// โมเดลจักรยานแม่บ้าน/ซิตี้ไบค์ (ล้อหน้าอยู่ +x ในพิกัดกลุ่ม) — ใช้ที่หน้าแผนกวิศวกรรมและใต้หลังคาลานโหลดโกดัง
function makeBicycle(col,basket){const tube=(g,a,b,r,m)=>{const d=new THREE.Vector3().subVectors(b,a),o=new THREE.Mesh(new THREE.CylinderGeometry(r,r,d.length(),8),m);
     o.position.copy(a).addScaledVector(d,.5);o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize());o.castShadow=true;g.add(o)};
   const tyre=M(0x1a1c1e,{roughness:.8}),rim=M(0xc9ced3,{metalness:.8,roughness:.25}),blk=M(0x2a2d30,{roughness:.6}),brown=M(0x6b4a2e,{roughness:.6}),
    cream=M(0xf2ead8,{roughness:.6}),wheelG=new THREE.TorusGeometry(.34,.035,8,28),rimG=new THREE.TorusGeometry(.3,.012,6,28),hubG=new THREE.CylinderGeometry(.03,.03,.1,8).rotateX(Math.PI/2),
    spokeM=new THREE.MeshStandardMaterial({color:0xd8dde2,metalness:.7,roughness:.3,transparent:true,opacity:.35}),diskG=new THREE.CircleGeometry(.3,20);
   // จักรยานแม่บ้าน/ซิตี้ไบค์ ล้อหน้าอยู่ +x ในพิกัดกลุ่ม (หมุนให้หันเข้าผนัง)
   const bicycle=(col,basket)=>{const g=new THREE.Group(),fr=M(col,{metalness:.45,roughness:.3}),R=.34,wb=1.05,yA=R,V3=(x,y)=>new THREE.Vector3(x,y,0);
    for(const x of[-wb/2,wb/2]){const w=new THREE.Mesh(wheelG,tyre);w.position.set(x,yA,0);g.add(w);const r=new THREE.Mesh(rimG,rim);r.position.set(x,yA,0);g.add(r);
     for(const s of[-1,1]){const d=new THREE.Mesh(diskG,spokeM);d.position.set(x,yA,s*.012);if(s<0)d.rotation.y=Math.PI;g.add(d)}const h=new THREE.Mesh(hubG,rim);h.position.set(x,yA,0);g.add(h)}
    const bb=V3(-.05,.33),st=V3(-.2,.86),ht=V3(.36,.92),htb=V3(.4,.76),ra=V3(-wb/2,yA),fa=V3(wb/2,yA);
    tube(g,bb,st,.024,fr);tube(g,bb,htb,.026,fr);tube(g,V3(-.17,.74),V3(.38,.82),.022,fr);tube(g,htb,ht,.026,fr);           // เฟรมสเต็ปทรู
    tube(g,bb,ra,.016,fr);tube(g,st,ra,.016,fr);tube(g,htb,fa,.018,fr);                                                    // ตะเกียบหลัง/หน้า
    tube(g,st,V3(-.24,.98),.014,rim);const sd=new THREE.Mesh(new THREE.BoxGeometry(.24,.06,.13),brown);sd.position.set(-.26,1.0,0);g.add(sd);   // หลักอาน + เบาะหนัง
    tube(g,ht,V3(.3,1.06),.016,rim);tube(g,V3(.3,1.06,0).setZ(-.26),V3(.3,1.06,0).setZ(.26),.013,blk);                       // แฮนด์
    for(const z of[-.25,.25]){const gr=new THREE.Mesh(new THREE.CylinderGeometry(.02,.02,.1,8).rotateX(Math.PI/2),brown);gr.position.set(.3,1.06,z);g.add(gr)}
    const cr=new THREE.Mesh(new THREE.CylinderGeometry(.09,.09,.015,16).rotateX(Math.PI/2),rim);cr.position.set(-.05,.33,.05);g.add(cr);        // จานหน้า
    for(const s of[-1,1]){tube(g,V3(-.05,.33).setZ(s*.07),V3(-.05+s*.12,.33-s*.08).setZ(s*.08),.012,blk);const pd=new THREE.Mesh(new THREE.BoxGeometry(.1,.02,.06),blk);pd.position.set(-.05+s*.12,.33-s*.08,s*.12);g.add(pd)}
    for(const [x0,x1] of[[-wb/2-.05,-wb/2+.3],[wb/2-.3,wb/2+.05]]){const fd=new THREE.Mesh(new THREE.TorusGeometry(R+.05,.02,4,16,Math.PI*.55),fr);fd.position.set((x0+x1)/2>0?wb/2:-wb/2,yA,0);fd.rotation.z=(x0+x1)/2>0?.25:Math.PI*.2;g.add(fd)}  // บังโคลน
    if(basket){const bk=new THREE.Mesh(new THREE.BoxGeometry(.3,.22,.34),M(0x9a7a4e,{roughness:.9}));bk.position.set(.52,.93,0);g.add(bk);
     const bi=new THREE.Mesh(new THREE.BoxGeometry(.26,.02,.3),M(0x3a2c1e));bi.position.set(.52,1.03,0);g.add(bi)}
    const rk=new THREE.Mesh(new THREE.BoxGeometry(.32,.025,.14),rim);rk.position.set(-.42,.78,0);g.add(rk);tube(g,V3(-.28,.78),V3(-wb/2,yA),.01,rim);   // ตะแกรงหลัง
    const lt=new THREE.Mesh(new THREE.CylinderGeometry(.04,.04,.06,10).rotateZ(Math.PI/2),M(0xfff6d8,{emissive:0xfff0c0,emissiveIntensity:.3}));lt.position.set(.44,.8,0);g.add(lt);
    const ks=new THREE.Mesh(new THREE.BoxGeometry(.02,.28,.02),rim);ks.position.set(-.08,.18,.08);ks.rotation.x=.35;g.add(ks);   // ขาตั้ง
    g.traverse(o=>{if(o.isMesh)o.castShadow=true});return g};
 return bicycle(col,basket)}
// เสาหน้ามุม (ข้างช่องลานโหลด) ปลอกน้ำเงินลายเหลือง-ดำ, ใต้หลังคา: พาเลทไม้ซ้อน, จักรยาน 2 คัน, รถยกพาเลทสีแดง
{const X1=wh.cx+wh.ex/2,zR=fc.z0,xa=X1-5,xb=X1+3.5,za=zR-4.6,hy=4.8,Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d),blu=M(0x1f4fa8,{roughness:.6});
 const rT=cv(16,16,(g,w,h)=>{g.fillStyle='#5aa6d8';g.fillRect(0,0,w,h);g.fillStyle='#3d86bd';g.fillRect(0,0,w,5)});rT.repeat.set(1,12);
 const rM=new THREE.MeshStandardMaterial({map:rT,roughness:.4,metalness:.4}),sof=M(0xf2f3f4,{roughness:.7});
 // ลาดเท่าหลังคาชั้นล่างโรงงานฝั่งถนน (สูง 4.8 → 5.4 ม. ในระยะ 3.5 ม. ≈ 9.7°): ขอบต่ำฝั่งถนน สูงขึ้นไปทางโกดัง
 const ang=Math.atan2(5.4-4.8,3.5),run=xb-xa,yMid=hy+run/2*Math.tan(ang);
 mesh(Bx(run/Math.cos(ang),.14,zR-za),[rM,rM,rM,sof,rM,rM],(xa+xb)/2,yMid,(za+zR)/2).rotation.z=-ang;
 mesh(Bx(.35,.45,zR-za+.2),M(0x4f9bd6,{roughness:.4,metalness:.3}),xb+.1,hy+.1,(za+zR)/2);
 mesh(Bx(run/Math.cos(ang),.45,.3),M(0x4f9bd6,{roughness:.4,metalness:.3}),(xa+xb)/2,yMid+.1,za-.1).rotation.z=-ang;            // ขอบลอนหลังคา (ลาดตามหลังคา)
 mesh(Bx(.12,.2,zR-za+.2),blu,xb+.3,hy-.15,(za+zR)/2,false);mesh(Bx(.5,.5,.5),blu,xb+.1,hy+.05,za-.1);                                  // ปลายครอบสีน้ำเงิน
 const cx=xb-.35,cz=za+.35;mesh(new THREE.CylinderGeometry(.16,.16,hy,12),M(0x9ab0be,{metalness:.4}),cx,hy/2,cz);
 {const t=cv(32,64,(g,w,h)=>{g.fillStyle='#f2b600';g.fillRect(0,0,w,h);g.fillStyle='#1b1d20';for(let y=-w;y<h;y+=24){g.beginPath();g.moveTo(0,y);g.lineTo(w,y+w);g.lineTo(w,y+w+12);g.lineTo(0,y+12);g.fill()}});
  const m=new THREE.MeshStandardMaterial({map:t,roughness:.5});mesh(Bx(.65,1.3,.65),[m,blu,blu,blu,m,blu],cx,.65,cz)}
 const pal=M(0xc49a62,{roughness:.9});for(let s2=0;s2<2;s2++)for(let k=0;k<10;k++)mesh(Bx(1.0,.14,1.2),pal,xb-2.6-s2*1.15,.09+k*.16,zR-1.2);
 const bk=(x,z,c)=>{const m=M(c,{metalness:.4,roughness:.4}),tk=M(0x1b1d20);for(const dz of[-.55,.55]){const w=mesh(new THREE.TorusGeometry(.33,.03,6,18),tk,x,.36,z+dz);w.rotation.y=Math.PI/2}
  mesh(Bx(.04,.04,1.0),m,x,.62,z);mesh(Bx(.04,.5,.04),m,x,.55,z-.15);mesh(Bx(.18,.05,.25),M(0x222222),x,.86,z-.2);mesh(Bx(.4,.04,.04),m,x,.95,z+.45)};
 for(const [bx,c,b] of[[xb-.95,0xe8b4c4,1],[xb-1.6,0x8a8f96,0]]){const g=makeBicycle(c,b);g.position.set(bx,.12,zR-2.3);g.rotation.y=-Math.PI/2;scene.add(g)}   // จักรยาน 2 คัน (โมเดลเดียวกับหน้าแผนกวิศวกรรม)
 mesh(Bx(.7,1.6,.9),M(0xc0262c,{roughness:.5}),xb-4.2,.8,zR-2.4);mesh(Bx(.7,.08,1.4),M(0x2a2d31,{metalness:.5}),xb-4.2,.1,zR-3.2)}
mesh(new THREE.BoxGeometry(wh.ex,.12,gL-4),M(0x9a9da3,{roughness:1}),wh.cx,.06,gz0+4+(gL-4)/2,false);
const rfT=cv(16,16,(g,w,h)=>{for(let j=0;j<h;j++){g.fillStyle=j<8?'#2468d0':'#17489a';g.fillRect(0,j,w,1)}});rfT.repeat.set(1,gL/.6);
const rfM=new THREE.MeshStandardMaterial({map:rfT,roughness:.4,metalness:.5}),rfS=M(0x17489a,{metalness:.5,roughness:.35});
mesh(new THREE.BoxGeometry(wh.ex,.3,gL-1),[rfS,rfS,rfM,rfM,rfS,rfS],wh.cx,wh.fh-.15,gz0+1+(gL-1)/2);
for(const sx of[-1,1])mesh(new THREE.BoxGeometry(.3,wh.fh,.3),M(0x777d88),wh.cx+sx*(wh.ex/2-.25),wh.fh/2,fc.z0-.4);
// โครงถักเหล็กรับหลังคาลานโหลด: ถักพาดช่วงสั้นจากผนังโกดังไปผนังโรงงาน (แนว z) ทุก 3 ม. ตามแนวยาวลาน, คอร์ดบนชิดใต้หลังคา
// + แปเหล็กตามแนว x วางบนคอร์ดบน + ค้ำทแยงกากบาทระหว่างถักคู่ริม
{const tr=M(0x8f969f,{metalness:.55,roughness:.4}),Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d),X0=wh.cx-wh.ex/2,X1=wh.cx+wh.ex/2,
  z0=gz0+.15,z1=fc.z0-.15,L=z1-z0,zc=(z0+z1)/2,yT=wh.fh-.36,yB=wh.fh-1.1,dh=yT-yB;
 const bar=(a,b,t=.06)=>{const d=new THREE.Vector3().subVectors(b,a),o=mesh(Bx(t,t,d.length()),tr,0,0,0,false);o.position.copy(a).addScaledVector(d,.5);o.lookAt(b);return o};
 const xs=[];for(let x=X0+.5;x<=X1-.4;x+=3)xs.push(x);
 for(const x of xs){mesh(Bx(.1,.1,L),tr,x,yT,zc,false);mesh(Bx(.08,.08,L),tr,x,yB,zc,false);                     // คอร์ดบน/ล่าง
  const n=Math.round(L/1.5);for(let i=0;i<=n;i++){const z=z0+L*i/n;mesh(Bx(.05,dh,.05),tr,x,(yT+yB)/2,z,false);       // เสาตั้ง
   if(i<n){const zn=z0+L*(i+1)/n;bar(V(x,i%2?yT:yB,z),V(x,i%2?yB:yT,zn),.045)}}}                                     // ทแยงสลับ
 for(let z=z0+.75;z<z1;z+=1.5)mesh(Bx(X1-X0,.07,.07),tr,(X0+X1)/2,yT+.1,z,false);                                   // แป
 for(const [xa,xb] of[[xs[0],xs[1]],[xs[xs.length-2],xs[xs.length-1]]]){bar(V(xa,yT,z0),V(xb,yT,z1),.035);bar(V(xb,yT,z0),V(xa,yT,z1),.035)}}
// ชายคาโค้ง (bullnose) ฝั่ง Chiller (ทิศตะวันตก): ต่อจากขอบหลังคาลานโหลดยื่นออก 1.5 ม. สีน้ำเงินเดียวกับหลังคา
{const X0=wh.cx-wh.ex/2,EH=wh.fh,R=1.15,z0=gz0+1,L=fc.z0-z0,pts=[];
 for(let i=0;i<=16;i++){const t=i/16*Math.PI/2;pts.push([X0-.35-R*Math.sin(t),EH-R*(1-Math.cos(t))])}
 const sh=new THREE.Shape();sh.moveTo(X0+.05,EH+.02);pts.forEach(p=>sh.lineTo(p[0],p[1]));
 pts.slice().reverse().forEach(p=>{const a=Math.atan2(p[1]-(EH-R),X0-.35-p[0]);sh.lineTo(p[0]+.06*Math.sin(a),p[1]-.06*Math.cos(a)*0-.06)});sh.lineTo(X0+.05,EH-.04);
 const bT=cv(16,16,(g,w,h)=>{g.fillStyle='#2468d0';g.fillRect(0,0,w,h);g.fillStyle='#17489a';g.fillRect(0,0,w,5)});bT.wrapS=bT.wrapT=THREE.RepeatWrapping;bT.repeat.set(.6,.6);
 mesh(new THREE.ExtrudeGeometry(sh,{depth:L,bevelEnabled:false}).translate(0,0,z0),new THREE.MeshStandardMaterial({map:bT,roughness:.4,metalness:.45,side:THREE.DoubleSide}),0,0,0);
 mesh(new THREE.BoxGeometry(.06,.18,L),M(0x17489a,{metalness:.5,roughness:.35}),X0-.35-R,EH-R+.05,z0+L/2)}
// ทางลาดกว้าง 1.5 ม. ติดอาคารโกดัง เดินขึ้นแท่นโหลด
{const rw=new THREE.Shape();rw.moveTo(0,0);rw.lineTo(0,1);rw.lineTo(-4,0);rw.lineTo(0,0);
 [[rw,wh.cx-wh.ex/2]].forEach(q=>mesh(new THREE.ExtrudeGeometry(q[0],{depth:2,bevelEnabled:false}).translate(q[1],0,gz0),M(0xc4c7cc,{roughness:1}),0,0,0))}
// ทางเดินกว้าง 1 ม. รอบหลังคา พร้อมราวกันตก
const wkM=M(0x5c626b,{metalness:.5,roughness:.6}),rlM=M(0xe5b400,{metalness:.3,roughness:.5});
for(const sx of[-1,1]){const wx=wh.cx+sx*(wh.ex/2-.5),ex=wh.cx+sx*wh.ex/2;
 
 for(let k=0;k<=6;k++)mesh(new THREE.CylinderGeometry(.03,.03,1.1,6),rlM,ex-sx*.05,wh.fh+.55,gz0+.1+k*(gL-.2)/6);
 for(const hy of[1.1,.55])mesh(new THREE.BoxGeometry(.05,.05,gL),rlM,ex-sx*.05,wh.fh+hy,gz0+gL/2)}
mesh(new THREE.BoxGeometry(wh.ex,.1,1),wkM,wh.cx,wh.fh-.05,gz0+.5);
// คอมเพรสเซอร์แอร์วางประปรายบนหลังคา
const acG=new THREE.BoxGeometry(.85,.65,.35),acM=M(0xe8eaed,{metalness:.3,roughness:.5}),acF=new THREE.CylinderGeometry(.24,.24,.02,16).rotateX(Math.PI/2),acD=M(0x2b2e33);
[[-9.5,10,-Math.PI/2],[-9.5,24,-Math.PI/2],[-9.5,40,-Math.PI/2],[9.5,14,Math.PI/2],[9.5,30,Math.PI/2],[9.5,46,Math.PI/2],[-7.5,-.5,Math.PI],[7.5,-.5,Math.PI]].forEach((q,i)=>{const a=new THREE.Group(),b1=new THREE.Mesh(acG,acM),f=new THREE.Mesh(acF,acD);b1.position.y=.4;b1.castShadow=true;f.position.set(0,.4,.18);a.add(b1,f);a.position.set(wh.cx+q[0],wh.fh,q[1]);a.rotation.y=q[2];scene.add(a)});
// รถบรรทุกมารอรับ-ส่งสินค้า
const trG={cab:new THREE.BoxGeometry(1.7,2.2,2.4),cargo:new THREE.BoxGeometry(5.65,2.5,2.5),chs:new THREE.BoxGeometry(7.4,.3,2),ws:new THREE.BoxGeometry(.05,.9,2),sw:new THREE.BoxGeometry(1,.8,2.44),wh:new THREE.CylinderGeometry(.5,.5,.3,18).rotateX(Math.PI/2),lp:new THREE.BoxGeometry(.06,.2,.3)};
const trD=M(0x23262b,{roughness:.8}),trT=M(0x15171a,{roughness:.9}),trGl=new THREE.MeshStandardMaterial({color:0x1b2733,metalness:.9,roughness:.08}),trL=new THREE.MeshStandardMaterial({color:0xaa1111,emissive:0xcc1111,emissiveIntensity:.5});
function addTruck(cab,cargo,x,z,ry=-Math.PI/2){const g=new THREE.Group(),add=(ge,m,px,py,pz)=>{const o=new THREE.Mesh(ge,m);o.position.set(px,py,pz);o.castShadow=true;o.receiveShadow=true;g.add(o)};
 add(trG.cargo,M(cargo,{roughness:.5,metalness:.2}),-.88,2.25,0);add(trG.cab,M(cab,{metalness:.5,roughness:.3}),2.9,1.8,0);
 add(trG.ws,trGl,3.78,2.3,0);add(trG.sw,trGl,2.9,2.3,0);add(trG.chs,trD,0,.85,0);
 for(const wx of[-2.6,-1.4,2.9])for(const wz of[-1.05,1.05])add(trG.wh,trT,wx,.5,wz);
 for(const lz of[-.9,.9])add(trG.lp,trL,-3.72,1.3,lz);
 g.position.set(x,.12,z);g.rotation.y=ry;scene.add(g)}

// ประตูม้วนโกดัง (กว้าง 5 × สูง 4.5 ม.) กึ่งกลางผนังด้านโรงงาน บนแท่นโหลดสูง 1 ม.
{const dT=cv(16,16,(g,w,h)=>{g.fillStyle='#c4c9d0';g.fillRect(0,0,w,8);g.fillStyle='#9aa1ab';g.fillRect(0,8,w,8)});dT.repeat.set(1,22);
 const dM=new THREE.MeshStandardMaterial({map:dT,metalness:.5,roughness:.45}),dF=M(0x3b4048,{metalness:.5,roughness:.5});
 mesh(new THREE.BoxGeometry(5,4.5,.1),dM,wh.cx,3.25,gz0+.05);
 mesh(new THREE.BoxGeometry(5.5,.5,.4),dF,wh.cx,5.75,gz0+.2);
 for(const s of[-1,1])mesh(new THREE.BoxGeometry(.18,4.5,.16),dF,wh.cx+s*2.59,3.25,gz0+.08)}   // (รถบรรทุกจอดนิ่งเดิมเอาออก — มีรถบรรทุกวิ่งเข้า-ออกแทน ดู TRAF)
// ด้านหลังโกดัง (ทิศเหนือ) ตามรูปจริง: ผนังเมทัลชีทขาว + ช่องหน้าต่างแนวตั้ง, ฐานทาสีน้ำเงิน, หอบันไดหนีไฟโครงคอนกรีตสีขาว ราวเหล็ก หลังคาแผ่นพื้น
const feM=M(0x3b4048,{metalness:.6,roughness:.5}),frM=M(0xc9ced6,{metalness:.5,roughness:.4}),ccW=M(0xf1f1ee,{roughness:.85});
const stG=(()=>{const n=22,rise=4,run=6,dx=run/n,dy=rise/n,s=new THREE.Shape();s.moveTo(0,-.25);s.lineTo(0,dy);for(let i=1;i<=n;i++){s.lineTo(i*dx,i*dy);if(i<n)s.lineTo(i*dx,(i+1)*dy)}s.lineTo(run,rise-.25);s.lineTo(0,-.25);return new THREE.ExtrudeGeometry(s,{depth:1.2,bevelEnabled:false}).translate(0,0,-.6)})();
function rail(a,b){const d=new THREE.Vector3().subVectors(b,a),o=new THREE.Mesh(new THREE.CylinderGeometry(.03,.03,d.length(),6),frM);o.position.copy(a).addScaledVector(d,.5);o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.clone().normalize());o.castShadow=true;scene.add(o)}
const fxs=wh.cx-3;
{const X0=fxs-2.55,X1=fxs+8.55,Z0=-.15,Z1=-3.3,TT=wh.h+2.5,cxT=(X0+X1)/2,czT=(Z0+Z1)/2,Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d);
 // บันได 2 ช่วงต่อชั้น (ช่วงละ 4 ม.) + ชานพักกลาง/ชานพักชั้น เป็นคอนกรีต
 for(let k=0;k<4;k++){const y0=8*k;
  const sa=new THREE.Mesh(stG,ccW),sb=new THREE.Mesh(stG,ccW);sa.position.set(fxs,y0,-.8);sb.position.set(fxs+6,y0+4,-2.3);sb.rotation.y=Math.PI;sa.castShadow=sb.castShadow=sa.receiveShadow=sb.receiveShadow=true;scene.add(sa,sb);
  mesh(Bx(2.4,.2,3),ccW,fxs+7.2,y0+4-.1,-1.6);mesh(Bx(2.4,.2,3),ccW,fxs-1.2,y0+8-.1,-1.6);
  rail(V(fxs,y0+1,-1.4),V(fxs+6,y0+5,-1.4));rail(V(fxs+6,y0+5,-3),V(fxs,y0+9,-3));                      // ราวบันได
  for(const [y,xa,xb] of[[y0+4,fxs+6,X1-.15],[y0+8,X0+.15,fxs]])for(const hy of[1.0,.5])rail(V(xa,y+hy,Z1+.15),V(xb,y+hy,Z1+.15)); // ราวชานพักด้านนอก
  for(const [y,x] of[[y0+4,X1-.15],[y0+8,X0+.15]])for(const hy of[1.0,.5])rail(V(x,y+hy,Z0-.1),V(x,y+hy,Z1+.15))}
 // โครงหอบันไดคอนกรีต: เสา + คานทุกระดับ 4 ม. + หลังคาแผ่นพื้น
 for(const x of[X0,fxs,fxs+6,X1])mesh(Bx(.35,TT,.35),ccW,x,TT/2,Z1);
 for(const x of[X0,X1])mesh(Bx(.35,TT,.35),ccW,x,TT/2,Z0-.05);
 for(let y=4;y<=wh.h;y+=4){mesh(Bx(X1-X0+.35,.4,.3),ccW,cxT,y-.1,Z1);for(const x of[X0,X1])mesh(Bx(.3,.4,Z0-Z1),ccW,x,y-.1,czT)}
 mesh(Bx(X1-X0+.9,.3,Z0-Z1+.7),ccW,cxT,TT+.15,czT-.2);mesh(Bx(X1-X0+.9,.5,.12),ccW,cxT,TT+.45,Z1-.53);  // หลังคาหอบันได + ขอบ
 mesh(Bx(X1-X0,.15,Z0-Z1),M(0x9ea2a8,{roughness:1}),cxT,.075,czT,false);                           // พื้นใต้หอบันได
 // ประตูทางออกชั้นล่างใต้หอบันได + ไฟ
 mesh(Bx(1.1,2.2,.06),M(0xc9ced6,{metalness:.4,roughness:.5}),fxs+3.2,1.1,-.03);mesh(Bx(1.25,.08,.1),feM,fxs+3.2,2.25,-.03)}
// ผนังด้านหลัง: ช่องหน้าต่างแนวตั้ง (ร่องผนัง) + ประตู/หน้าต่างชั้นล่าง ข้างหอบันไดฝั่งถนน
{const xw=(fxs+8.55+wh.cx+wh.ex/2)/2,Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d);   // อยู่ฝั่งถนน (ระหว่างหอบันไดกับมุมอาคารฝั่งถนนเข้าโรงงาน)mesh(Bx(1.9,wh.h-9,.12),M(0xe7e9ec,{roughness:.6}),xw,8+(wh.h-9)/2,-.06,false);
 for(let k=1;k<4;k++)for(const yy of[2.2,5.2])mesh(Bx(1.2,1.5,.05),M(0x2c3540,{metalness:.3,roughness:.25}),xw,8*k+yy,-.13,false);
 mesh(Bx(1.5,2.4,.05),M(0x2c3540,{metalness:.3,roughness:.25}),xw,1.9,-.03,false);mesh(Bx(1.7,.1,.1),feM,xw,3.15,-.05)}
// ฐานผนังโกดังทาสีน้ำเงิน สูง 1 ม. รอบอาคาร
{const bl=M(0x2f5fb8,{roughness:.6}),x0=wh.cx-wh.ex/2,x1=wh.cx+wh.ex/2;
 mesh(new THREE.BoxGeometry(wh.ex+.06,1,.04),bl,wh.cx,.5,-.02,false);
 for(const x of[x0-.02,x1+.02])mesh(new THREE.BoxGeometry(.04,1,wh.ez),bl,x,.5,wh.cz,false)}
// ทางเดินรอบอาคารโกดังที่ระดับชั้น 1 (ซ้าย ขวา หลัง) กว้าง 1 ม. พร้อมราวกันตก
{const xoL=wh.cx-wh.ex/2-1,xoR=wh.cx+wh.ex/2+1,zz=gz0+1,
 rl=(x1,z1,x2,z2)=>{for(const hy of[1.1,.55])rail(V(x1,wh.fh+hy,z1),V(x2,wh.fh+hy,z2));const n=Math.max(1,Math.round(Math.hypot(x2-x1,z2-z1)/2));for(let i=0;i<=n;i++)mesh(new THREE.CylinderGeometry(.03,.03,1.1,6),frM,x1+(x2-x1)*i/n,wh.fh+.55,z1+(z2-z1)*i/n,false)};
 for(const sx of[-1,1]){mesh(new THREE.BoxGeometry(1,.1,zz+1),wkM,wh.cx+sx*(wh.ex/2+.5),wh.fh-.05,gz0/2);
  }
 mesh(new THREE.BoxGeometry(wh.ex+2,.1,1),wkM,wh.cx,wh.fh-.07,-.5);
 rl(xoL,-1,xoL,zz);rl(xoR,-1,xoR,zz);rl(xoL,-1,fxs-2.4,-1);rl(fxs+8.4,-1,xoR,-1);rl(xoL,zz,wh.cx-wh.ex/2,zz);rl(xoR,zz,wh.cx+wh.ex/2,zz)}
// ฐานยกพื้นโรงงาน 30 ซม. (พื้นคอนกรีต) ใต้ตัวอาคาร + ห้องงานระบบ + ส่วนยื่นฝั่งอาคาร 5
{const pm=M(0xc9cbce,{roughness:.95}),xL=FXW-.15,xR=FXE+3.5+.15,z0=fc.z0-.15,zE=fc.z0+fc.ez,xP=-1.9;
 mesh(new THREE.BoxGeometry(xR-xL,FY,zE+.15-z0),pm,(xL+xR)/2,FY/2,(z0+zE+.15)/2);
 mesh(new THREE.BoxGeometry(xR-xP+.15,FY,1.6),pm,(xP-.15+xR)/2,FY/2,zE+.15+.8)}
// ห้องงานระบบด้านข้างโรงงาน (ฝั่งถนนเข้าโรงงาน) ตามรูปจริง: ยื่น 3.5 ม. ผนังเมทัลชีทขาว ฐานทาสีน้ำเงิน 1 ม.,
// หลังคาเมทัลชีทสีฟ้า (สูง 4.8→5.4 ม.) ลาดขึ้นหาผนังโรงงาน, ชายคาโค้งเมทัลชีทสีฟ้ายื่น 1.5 ม., ประตูม้วน/ประตู/บานเกล็ด, คอมเพรสเซอร์แอร์ + เสากันชนเหลือง, ท่อระบายอากาศ, เลข 6 ที่หัวอาคาร
{const X0=FXE,X1=X0+3.5,H1=4.8,H2=5.4,Z0=fc.z0,Z1=fc.z0+fc.ez,L=fc.ez,cz=fc.cz,Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d);
 const ribT=(rep,c1,c2)=>{const t=cv(16,16,(g,w,h)=>{g.fillStyle=c1;g.fillRect(0,0,w,h);g.fillStyle=c2;g.fillRect(0,0,6,h)});t.repeat.set(rep,1);return t};
 const wallE=new THREE.MeshStandardMaterial({map:ribT(L/.3,'#f3f4f5','#d9dce0'),roughness:.5,metalness:.3}),wallN=new THREE.MeshStandardMaterial({color:0xf4f4f2,roughness:.8});
 const bluM=M(0x1f4fbf,{roughness:.6}),tealM=M(0x2f8a99,{roughness:.4,metalness:.4}),tealD=M(0x244e8a,{roughness:.45,metalness:.4}),
  roofG=(()=>{const t=cv(16,16,(g,w,h)=>{for(let j=0;j<h;j++){g.fillStyle=j<8?'#5aa6d8':'#3d86bd';g.fillRect(0,j,w,1)}});t.repeat.set(1,L/.25);return new THREE.MeshStandardMaterial({map:t,roughness:.45,metalness:.5})})(),
  stl=M(0x8f969f,{metalness:.6,roughness:.4}),sst=M(0xc8cdd3,{metalness:.7,roughness:.3}),dark=M(0x2c3540,{metalness:.3,roughness:.3});
 // ตัวห้อง + ผนังด้านถนน + ฐานน้ำเงิน + ผนังหัว-ท้าย
 // ช่องเปิดลึก (ห้องโล่ง/ช่องโหลด) [ระยะจาก Z0, กว้าง, ระดับพื้น]: เว้นตัวห้องเป็นช่องลึก RD ม.
 const OPEN=[[48.1,4.5,FY],[36.8,3.4,FY],[33.3,3.4,FY],[100.6,5.0,FY+.1,3.2,1],[107.1,3.4,FY+1.0]],RD=1.8,OH=3.2;
 {const cuts=OPEN.map(([o,w,fl,dp])=>[Z0+o-w/2,Z0+o+w/2,dp||RD]).sort((a,b)=>a[0]-b[0]);let za=Z0;
  const seg=(a,b,x0,x1,y0,y1,pk)=>{if(b-a<.01)return;const wE=new THREE.MeshStandardMaterial({map:ribT((b-a)/.3,'#f3f4f5','#d9dce0'),roughness:.5,metalness:.3}),m=mesh(Bx(x1-x0,y1-y0,b-a),[wE,wE,wallN,wallN,wallN,wallN],(x0+x1)/2,(y0+y1)/2,(a+b)/2);if(pk){m.userData.id='fac';pick.push(m)}};
  for(const [a,b,dp] of cuts){seg(za,a,X0,X1,0,H1,1);if(X1-dp>X0+.01)seg(a,b,X0,X1-dp,0,H1,1);za=b}seg(za,Z1,X0,X1,0,H1,1);
  for(const [o,w,fl,dp0,lite] of OPEN){const RD=dp0||1.8;const a=Z0+o-w/2,b=Z0+o+w/2,dk=lite?M(0xe9ebec,{roughness:.8}):M(0x2a2f34,{roughness:.9}),fm=M(o>99&&o<103?0x2f8a55:0x8a8f94,{roughness:.8});
   seg(a,b,X1-RD,X1,fl+OH,H1,1);                                                                          // ทับหลังเหนือช่อง
   mesh(Bx(RD,fl,w),M(0x9ea3a8,{roughness:.9}),X1-RD/2,fl/2,(a+b)/2);mesh(Bx(RD-.05,.02,w-.05),fm,X1-RD/2,fl+.01,(a+b)/2,false);  // พื้นช่อง
   for(const z of[a+.01,b-.01])mesh(Bx(RD,OH,.02),dk,X1-RD/2,fl+OH/2,z,false);mesh(Bx(RD,.02,w),dk,X1-RD/2,fl+OH-.01,(a+b)/2,false);
   mesh(new THREE.PlaneGeometry(w,OH).rotateY(Math.PI/2),dk,X1-RD+.01,fl+OH/2,(a+b)/2,false)}}
 {let za=Z0;for(const [o,w] of[...OPEN].sort((p,q)=>p[0]-q[0])){const a=Z0+o-w/2;if(a>za)mesh(Bx(.04,1,a-za),bluM,X1+.02,FY+.5,(za+a)/2,false);za=Z0+o+w/2}mesh(Bx(.04,1,Z1-za),bluM,X1+.02,FY+.5,(za+Z1)/2,false)}for(const z of[Z0-.02,Z1+.02])mesh(Bx(3.5,1,.04),bluM,(X0+X1)/2,FY+.5,z,false);
 // หลังคาลาด (จาก 4 ม. ที่ผนังนอก ขึ้นไป 5.2 ม. ที่ผนังโรงงาน)
 {const run=X1-X0,ang=Math.atan2(H2-H1,run),len=Math.hypot(run,H2-H1);const r=mesh(Bx(len,.1,L+.2),[roofG,roofG,roofG,roofG,roofG,roofG],(X0+X1)/2,(H1+H2)/2+.05,cz);r.rotation.z=-ang;r.userData.id='fac';pick.push(r);
  for(const z of[Z0-.08,Z1+.08]){const sh=new THREE.Shape();sh.moveTo(X0,H1);sh.lineTo(X1,H1);sh.lineTo(X0,H2);sh.lineTo(X0,H1);const g=new THREE.ShapeGeometry(sh);mesh(g,wallN,0,0,z,false).material.side=THREE.DoubleSide}}
 // ชายคาโค้ง (bullnose) สีฟ้า ระดับและสีเดียวกับชายคาชั้นล่างที่ยึดเสาโกดัง (สูง EH = 4.8 ม.) ยื่นออก 1.5 ม. + แผงปิดผนังจากหลังคาห้องถึงระดับชายคา
 {const EH=4.8,R=1.15,cv0=new THREE.Shape();const pts=[];for(let i=0;i<=16;i++){const t=i/16*Math.PI/2;pts.push([X1+.35+R*Math.sin(t)-.0,EH-R*(1-Math.cos(t))])}
  const outer=pts.map(p=>V(p[0],p[1],0)),inner=pts.map(p=>V(p[0]-.06*Math.sin(Math.atan2(p[1]-(EH-R),p[0]-(X1+.35))),p[1]-.06,0));
  const sh=new THREE.Shape();sh.moveTo(X1-.05,EH+.02);outer.forEach(p=>sh.lineTo(p.x,p.y));inner.slice().reverse().forEach(p=>sh.lineTo(p.x,p.y));sh.lineTo(X1-.05,EH-.04);
  const rT=(()=>{const t=cv(16,16,(g,w,h)=>{g.fillStyle='#5aa6d8';g.fillRect(0,0,w,h);g.fillStyle='#3d86bd';g.fillRect(0,0,w,5)});t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(.6,.6);return t})();
  const cn=mesh(new THREE.ExtrudeGeometry(sh,{depth:L,bevelEnabled:false}).translate(0,0,Z0),new THREE.MeshStandardMaterial({map:rT,roughness:.4,metalness:.45,side:THREE.DoubleSide}),0,0,0);cn.userData.id='fac';pick.push(cn);
  mesh(Bx(.06,.18,L),M(0x4f9bd6,{roughness:.4,metalness:.3}),X1+.35+R,EH-R+.05,cz)}                                                   // ขอบปลายชายคา
 // ประตู/ช่องเปิดด้านถนน (ตำแหน่งตามแนวยาว จากหัวอาคารฝั่งโกดัง)
 let fx=X1+.03;const shT=(()=>{const t=cv(16,16,(g,w,h)=>{g.fillStyle='#d8dcdf';g.fillRect(0,0,w,h);g.fillStyle='#a9afb5';g.fillRect(0,0,w,3)});t.repeat.set(1,10);return t})();
 const shutter=(z,w)=>{mesh(Bx(.06,3,w),new THREE.MeshStandardMaterial({map:shT,metalness:.5,roughness:.4}),fx,1.5,z,false);mesh(Bx(.2,.35,w+.2),sst,fx+.08,3.15,z);for(const s of[-1,1])mesh(Bx(.08,3,.08),stl,fx+.02,1.5,z+s*w/2)};
 const door=(z,dbl)=>{const w=dbl?1.6:.95;mesh(Bx(.05,2.2,w),M(0xe9ebee,{roughness:.5}),fx,1.1,z,false);mesh(Bx(.05,.5,dbl?.35:.3),dark,fx+.01,1.6,z-(dbl?.4:0),false);if(dbl)mesh(Bx(.05,.5,.35),dark,fx+.01,1.6,z+.4,false);mesh(Bx(.07,2.3,.06),stl,fx,1.15,z-w/2);mesh(Bx(.07,2.3,.06),stl,fx,1.15,z+w/2);mesh(Bx(.07,.06,w),stl,fx,2.27,z)};
 const louver=(z)=>{const t=cv(32,32,(g,w,h)=>{g.fillStyle='#dfe2e5';g.fillRect(0,0,w,h);for(let j=0;j<h;j+=6){g.fillStyle='#8f969c';g.fillRect(0,j+3,w,3)}});t.repeat.set(1,4);mesh(Bx(.05,1.4,1.2),new THREE.MeshStandardMaterial({map:t,roughness:.5,metalness:.3}),fx,2.1,z,false)};
 const open=(z,w)=>{mesh(Bx(.06,3,w),M(0x1d2228,{roughness:.9}),fx,1.5,z,false)};                     // ช่องเปิดเก็บของ (ประตูเปิดอยู่)
 // ===== ผนังห้องงานระบบด้านถนน ตามรูปจริง (ระยะ o นับจากหัวอาคารฝั่งโกดัง Z0, ยาวรวม 120 ม.) =====
 // ฝั่งโกดัง → ฝั่งอาคาร 5: โรงเก็บของเปิด 2 ช่อง, ประตูคู่+แอร์, ผนังบานเกล็ด+ตู้ใส, ประตู/ประตูม้วน, ห้องบานเกล็ด,
 // ประตูม้วนท่าโหลด, ประตูคู่+คอนเดนซิ่ง, ห้องเครื่องเปิดโล่ง (พื้นเขียว), ช่องโหลดถังน้ำเงิน, ประตูม้วนท่าโหลด, ผนังเรียบยาวถึงหัวอาคาร
 {let Zo=o=>Z0+o;const acB=M(0xdfe2e5,{metalness:.3,roughness:.5}),ylw=M(0xf2c230,{roughness:.5}),blkS=M(0x222222,{roughness:.6}),Y=FY,wd=M(0xeef0f1,{roughness:.5}),win=M(0x1b232b,{roughness:.2,metalness:.4}),blu2=M(0x1f4fbf,{roughness:.6}),
   rub=M(0x16181a,{roughness:.85}),yb=(()=>{const t=cv(64,16,(g,w,h)=>{for(let i=0;i<8;i++){g.fillStyle=i%2?'#1b1d20':'#f2b600';g.fillRect(i*8,0,8,h)}});t.repeat.set(4,1);return new THREE.MeshStandardMaterial({map:t,roughness:.5})})(),
   lvT=cv(32,32,(g,w,h)=>{g.fillStyle='#e6e8ea';g.fillRect(0,0,w,h);for(let j=0;j<h;j+=8){g.fillStyle='#9aa0a6';g.fillRect(0,j+5,w,3)}}),
   lvM=(hh,ww)=>{const t=lvT.clone();t.needsUpdate=true;t.repeat.set(Math.max(1,ww/1.2),hh/.25);return new THREE.MeshStandardMaterial({map:t,roughness:.5,metalness:.3})};
  const shM=(h)=>{const t=shT.clone();t.needsUpdate=true;t.repeat.set(1,h/.3);return new THREE.MeshStandardMaterial({map:t,metalness:.5,roughness:.4})};
  const dr=(o,dbl,y0=Y)=>{const z=Zo(o),w=dbl?1.7:.95;mesh(Bx(.05,2.15,w),wd,fx,y0+1.075,z,false);
   for(const dz of dbl?[-.42,.42]:[0])mesh(Bx(.05,.45,.14),win,fx+.01,y0+1.55,z+dz,false);if(dbl)mesh(Bx(.05,2.1,.02),stl,fx+.01,y0+1.07,z,false);
   for(const s2 of[-1,1])mesh(Bx(.07,2.25,.06),stl,fx,y0+1.12,z+s2*w/2);mesh(Bx(.07,.06,w+.06),stl,fx,y0+2.22,z)};
  const shutterD=(o,w,sill)=>{const z=Zo(o),h=3.0;SHUT[o]={m:mesh(Bx(.06,h,w),shM(h),fx,sill+h/2,z,false),z,sill,h,w,fx};mesh(Bx(.22,.4,w+.25),sst,fx+.08,sill+h+.2,z);
   for(const s2 of[-1,1])mesh(Bx(.1,h,.1),stl,fx+.02,sill+h/2,z+s2*w/2)};
  const DL=Y+1.0,dock=(o,w)=>{const z=Zo(o);mesh(Bx(.05,DL-Y,w+.4),blu2,fx+.01,Y+(DL-Y)/2,z,false);mesh(Bx(.07,.1,w+.4),yb,fx+.02,DL,z,false);   // ระดับท่าโหลด = ขอบบนแถบสีน้ำเงิน   // หน้าท่าโหลด + ขอบเหลือง-ดำ
   for(let k=0;k<Math.round(w/.75);k++){const zz=z-w/2+.35+k*.75;mesh(Bx(.14,.6,.18),rub,fx+.08,DL-.42,zz);mesh(Bx(.3,.12,.3),rub,fx+.18,.06,zz)}};  // ยางกันชน
  const openBay=(o,w,fl=Y)=>{const z=Zo(o),h=3.2;   // กรอบช่องเปิด (ตัวช่องลึกสร้างไว้ที่ตัวห้องแล้ว)
   for(const s2 of[-1,1])mesh(Bx(.12,h+.1,.12),stl,fx+.02,fl+h/2,z+s2*w/2);mesh(Bx(.12,.12,w+.1),stl,fx+.02,fl+h+.04,z)};
  const louverPanel=(o,w,h,y)=>mesh(Bx(.06,h,w),lvM(h,w),fx+.02,y,Zo(o),false);
  const vent=(o,y,aw)=>{mesh(Bx(.05,.55,.65),lvM(.55,.65),fx+.02,y,Zo(o),false);mesh(Bx(.08,.62,.72),stl,fx,y,Zo(o),false);
   if(aw){const a=mesh(Bx(.4,.04,.8),M(0x2e6fd0,{roughness:.5}),fx+.2,y+.4,Zo(o),false);a.rotation.z=-.35}};
  const split=(o,y)=>{const z=Zo(o);mesh(Bx(.32,.6,.85),acB,fx+.18,y,z);mesh(new THREE.CylinderGeometry(.22,.22,.02,20).rotateZ(Math.PI/2),blkS,fx+.35,y,z+.08,false)};
  const cond=(o,big)=>{const z=Zo(o),w=big?2.6:1.3,h=big?1.1:1.0,d=big?1.1:.75,x=X1+.25+d/2+.2;mesh(Bx(d+.3,.15,w+.3),M(0xc9ccd0,{roughness:1}),x,.075,z);   // คอนเดนซิ่งสีฟ้า
   const cm=M(0x3d7fd6,{roughness:.4,metalness:.5}),gm=M(0x1f3f63,{roughness:.6,metalness:.4});mesh(Bx(d,h,w),[gm,cm,cm,cm,gm,gm],x,.15+h/2,z);
   if(big)for(const dz of[-.6,.6])mesh(new THREE.CylinderGeometry(.42,.42,.04,20),blkS,x,.15+h+.02,z+dz,false)};
  const bol=(o)=>{const z=Zo(o);for(const s2 of[-1,1])mesh(new THREE.CylinderGeometry(.05,.05,.9,10),ylw,X1+1.4,.45,z+s2*.35);for(const y of[.4,.8])mesh(Bx(.06,.07,.75),y>.5?ylw:blkS,X1+1.4,y,z)};
  const planter=(o)=>{const z=Zo(o),pc=M(0xd8d8d2,{roughness:.95});mesh(Bx(.6,.45,1.2),pc,X1+.6,.225,z);mesh(new THREE.SphereGeometry(.42,8,6),M(0x4c8a3c),X1+.6,.75,z);
   for(const dz of[-.35,0,.35])mesh(new THREE.SphereGeometry(.13,6,5),M(0xd8337a),X1+.68,.95+Math.abs(dz)*.3,z+dz,false)};
  // --- ฝั่งโกดัง: โรงเก็บของเปิด 2 ช่อง (มีเสากลาง) + ประตูคู่ + แอร์ + ช่องระบาย, เสาสีฟ้า, ผนังบานเกล็ด + ตู้ใสเก็บของ
  // ชุดประตูฝั่งโกดัง (โรงเก็บของเปิด 2 ช่อง, ประตูคู่, แอร์, เสาฟ้า, ผนังบานเกล็ด, ตู้ใส) เอาออกตามที่สั่ง
  // ชุดประตูรูป 3-4 เลื่อนไปทางอาคาร 5 (รักษาระยะห่างเดิม) ให้ประตูคู่ตรงกับเส้นขอบโรงจอดมอเตอร์ไซค์ (ระยะ 83.5 ม.)
  const SG=3.6;                                                                     // ชุดประตูช่วงเสาหม้อแปลง เลื่อนไปทางอาคาร 5 อีก 3.6 ม. (ตามเส้นเขียว)
  Zo=o=>Z0+o+29.5+SG;
  // --- ช่วงกลาง-ฝั่งโกดัง (รูป 4): ช่องระบาย, ประตู, ประตูม้วน, ห้องบานเกล็ด (ยื่น 0.4 ม.) + ประตูคู่, ประตูม้วนท่าโหลด
  dr(25.5,false);                                                                      // เอาแผงบานเกล็ดข้างเสาไฟฟ้าออก
shutterD(29.5,4.9,Y);                                                                   // ประตูม้วนห้องระบบน้ำ Purified (ขยาย 3.4→4.9 ม.)

  {const z=Zo(35),w=5.6;mesh(Bx(.4,3.4,w),M(0xf0f1f2,{roughness:.6}),X1+.2,Y+1.7,z);                       // ห้องบานเกล็ดยื่น
   for(const dz of[-1.9,1.9])mesh(Bx(.06,2.4,1.6),lvM(2.4,1.6),X1+.43,Y+1.5,z+dz,false);
   mesh(Bx(.05,1.4,5.0),blu2,X1+.43,Y+.55,z,false);CDAP={x:X1-1.75,z};const fx0=fx;fx=X1+.49;dr(35,true,Y);                    // ประตูห้อง CDA ยื่นพ้นแถบน้ำเงิน (กันผิวซ้อนกระพริบ)
   vent(33.2,Y+3.0,true);vent(36.8,Y+3.0,true);fx=fx0}
  shutterD(42,4.2,DL);dock(42,4.2);vent(45.6,Y+2.6);
  Zo=o=>Z0+o+29.5;
  // --- ช่วงกลาง (รูป 3): คอนเดนซิ่งใหญ่ + แอร์ + ประตูคู่ + เสากันชน + กระถางเฟื่องฟ้า
  cond(49,false);bol(51);dr(54,true);cond(58.5,true);split(61.5,Y+.8);bol(64);vent(66,Y+2.8);
  Zo=o=>Z0+o+SG;
  // --- ต่อจากประตูเดี่ยว (ระยะ 55) ไปทางโกดัง ตามรูปจริง: แผงบานเกล็ดใหญ่, ประตูเดี่ยว, ท่อน้ำฟ้า,
  //     หลังคาย่อยสีน้ำเงินคลุมห้องเก็บของเปิด + บานเกล็ด, จักรยาน/สกู๊ตเตอร์, ห้องเก็บของเปิด 2 ช่อง, กระถางเฟื่องฟ้าแนวผนัง
  louverPanel(52.7,3.2,1.6,Y+1.7);dr(50.4,false);
  mesh(new THREE.CylinderGeometry(.06,.06,H1-Y,10),M(0x4aa3e0,{roughness:.4}),X1+.12,Y+(H1-Y)/2,Zo(48.6));          // ท่อน้ำสีฟ้าแนวตั้ง
  openBay(44.5,4.5);                                                                     // ช่องประตูม้วนแผนกวิศวกรรม (ขยาย 3.0→4.5 ม.)
  dr(33.2+3.4/2+.06+.3048+1.7/2+.03,true);                                             // ประตูคู่ห้อง AHU2 และโซลาร์เซลล์ ห่างกรอบประตูห้องเก็บของ 1 ฟุต
  louverPanel(40.6,2.4,1.6,Y+1.5);openBay(33.2,3.4);openBay(29.7,3.4);
  {const za=Zo(37.5),zb=Zo(47.5),cy=3.5,dx=2.3,rf=M(0x2f62a8,{roughness:.45,metalness:.4}),pst=M(0x9aa3ab,{metalness:.4});   // หลังคาย่อย
   const r=mesh(Bx(dx,.08,zb-za),rf,X1+dx/2,cy,(za+zb)/2);r.rotation.z=-.08;mesh(Bx(.06,.22,zb-za),rf,X1+dx,cy-.15,(za+zb)/2,false);
   for(const z of[za+.2,(za+zb)/2,zb-.2])mesh(Bx(.08,cy-.1,.08),pst,X1+dx-.1,(cy-.1)/2,z)}
  // (ตู้ใสหน้าห้องเอาออกตามที่ขอ)
  // จักรยาน 4 คัน จอดหันหน้าเข้าผนังแผนกวิศวกรรม ข้างประตูม้วน ขอบช่องจอดเสมอขอบซ้ายประตูม้วน + เส้นช่องจอดสีขาว
  {const bicycle=makeBicycle;   // โมเดลจักรยาน (ใช้ร่วมกับจักรยานใต้หลังคาลานโหลดโกดัง)
   const lnM=M(0xf4f4f2,{roughness:.6}),xs=X1+.25,xe=X1+2.1,pitch=.72,zc=Z0+48.1+4.5/2+.06+pitch*2,cols=[[0x2f7d6b,1],[0xe8b4c4,1],[0x1f4f9f,0],[0xf0e6c8,1]];
   for(let k=0;k<=4;k++){const z=zc+(k-2)*pitch;mesh(Bx(xe-xs,.01,.06),lnM,(xs+xe)/2,.135,z,false)}                       // เส้นแบ่งช่องจอด
   mesh(Bx(.06,.01,pitch*4+.06),lnM,xe,.135,zc,false);                                                                    // เส้นท้ายช่อง
   cols.forEach(([c,bk],k)=>{const g=bicycle(c,bk),z=zc+(k-1.5)*pitch;g.position.set(X1+.95,.13,z);g.rotation.y=Math.PI;g.rotation.x=0;scene.add(g)})}
  Zo=o=>Z0+o;
  dr(.3048+.035+1.7/2,true);
  // ===== โซนคลิกเลือกห้อง/แผนก ด้านถนน (มองไม่เห็น) — ชื่อแสดงในกล่องข้อมูลมุมขวาบน =====
  {const zm=new THREE.MeshBasicMaterial({visible:false});
   ROOMS.forEach(r=>{const m=new THREE.Mesh(new THREE.BoxGeometry(.4,H1,r.w),zm);m.position.set(X1+.25,H1/2,Zo(r.o));m.userData.id=r.id;scene.add(m);pick.push(m)})}                                                           // ประตูขาวบานคู่ ชิดขอบฝั่งโกดัง เว้น 1 ฟุต (นับจากขอบกรอบประตู)
  // --- ช่วงฝั่งอาคาร 5 (รูป 1-2): ชุดประตูม้วน/ช่องโหลด/ห้องเครื่อง เริ่มที่แผ่นผนังบล็อกที่ 3 นับจากหัวอาคารฝั่งอาคาร 5
  // คอนเดนซิ่ง/กระถางหน้าห้องเครื่อง ใช้ชุดที่เลื่อนมาจากช่วงกลางแทน (เอาประตูขาวบานเดียวออก)
  // ห้อง Boiler ตามรูปจริง: พื้นเขียว ขอบหน้าน้ำเงิน, หม้อไอน้ำ IHI (ถังเทา + แผงควบคุมน้ำเงิน + หัวเผา/พัดลม), ท่อสแตนเลสหุ้มฉนวน,
  // เฮดเดอร์ไอน้ำ + วาล์ว 4 ตัวด้านขวา, ถังเคมี/ถังกรองซ้าย, ถังพลาสติกขาว/ม่วง, กรงตะแกรงขวา, แผ่นทางลาดหน้าห้อง, ปล่องควันกลางห้องทะลุหลังคา
  {const o=100.6,w=5.0,fl=Y+.1,z=Zo(o),xb=X1-3.2,xc=X1-1.9,ss=M(0xc9ced3,{metalness:.75,roughness:.3}),gy=M(0x8e959c,{metalness:.4,roughness:.4}),
    bl=M(0x1f5fd0,{roughness:.4}),wt=M(0xf2f2ee,{roughness:.6}),pp=M(0xc9a0d8,{roughness:.5}),pipe=(a,b,r=.07,m=ss)=>{const d=V(0,0,0).subVectors(b,a),q=mesh(new THREE.CylinderGeometry(r,r,d.length(),10),m,0,0,0);q.position.copy(a).addScaledVector(d,.5);q.quaternion.setFromUnitVectors(V(0,1,0),d.normalize())};
   openBay(o,w,fl);
   mesh(Bx(.12,.1,w),M(0x1f4fbf,{roughness:.6}),X1+.06,fl-.05,z,false);                                         // ขอบหน้าน้ำเงิน
   {const r=mesh(Bx(.9,.04,.9),M(0xb9bec2,{metalness:.6,roughness:.4}),X1+.45,fl/2+.02,z+2.0,false);r.rotation.z=-.2}   // แผ่นทางลาด
   // หม้อไอน้ำ IHI
   mesh(new THREE.CylinderGeometry(.5,.5,1.7,24),gy,xc,fl+.85,z+.1);mesh(new THREE.CylinderGeometry(.52,.52,.06,24),M(0x6f767c,{metalness:.5}),xc,fl+1.72,z+.1);
   {const t=cv(64,96,(g,w2,h)=>{g.fillStyle='#2463d0';g.fillRect(0,0,w2,h);g.fillStyle='#0d1b2a';g.fillRect(8,8,w2-16,22);g.fillStyle='#fff';g.font='bold 22px Arial';g.textAlign='center';g.fillText('IHI',w2/2,62)});
    mesh(Bx(.04,.55,.38),M(0xffffff,{map:t,roughness:.5}),xc+.5,fl+1.25,z+.1,false)}
   mesh(Bx(.35,.32,.35),M(0xbfc3c6,{metalness:.6}),xc-.05,fl+1.92,z+.25);mesh(new THREE.CylinderGeometry(.16,.16,.12,16).rotateZ(Math.PI/2),ss,xc+.15,fl+1.95,z+.25);   // หัวเผา/พัดลม
   mesh(new THREE.CylinderGeometry(.08,.08,.04,14).rotateZ(Math.PI/2),M(0xf2f2f2),xc+.28,fl+2.15,z-.2);                       // เกจวัดแรงดัน
   // ปล่องควัน (สนิมน้ำตาลแดง) กลางห้อง ทะลุหลังคาโรงงานขึ้นไป
   {const rust=M(0x7a4a3a,{roughness:.7,metalness:.3});mesh(new THREE.CylinderGeometry(.13,.13,12.6-fl-1.75,14),rust,xc-.1,(fl+1.75+12.6)/2,z+.1);
    mesh(new THREE.CylinderGeometry(.22,.22,.06,14),rust,xc-.1,H1+.6,z+.1);mesh(new THREE.CylinderGeometry(.24,.13,.18,14),rust,xc-.1,12.65,z+.1);BOILERP={x:xc-.1,z:z+.1,top:12.75}}
   // ท่อสแตนเลสหุ้มฉนวน + เฮดเดอร์ + วาล์ว 4 ตัว (ฝั่งขวา)
   pipe(V(xc-.1,fl+2.0,z-.2),V(xc-.1,fl+2.6,z-.2),.09);pipe(V(xc-.1,fl+2.6,z-.2),V(xc-.1,fl+2.6,z-1.3),.09);pipe(V(xc-.1,fl+2.6,z-1.3),V(xc-.1,fl+1.0,z-1.3),.09);
   pipe(V(xc-.3,fl+.95,z-.55),V(xc-.3,fl+.95,z-2.1),.11);for(let k=0;k<4;k++){const zz=z-.75-k*.38;mesh(Bx(.18,.22,.2),M(0x3a3f44,{metalness:.5}),xc-.3,fl+1.2,zz);
    mesh(new THREE.TorusGeometry(.07,.012,6,14).rotateY(Math.PI/2),ss,xc-.18,fl+1.25,zz,false);pipe(V(xc-.3,fl+1.32,zz),V(xc-.3,fl+2.4,zz),.03)}
   mesh(Bx(.5,.45,1.6),gy,xc-.3,fl+.23,z-1.35);                                                                                // ขาตั้งเฮดเดอร์
   pipe(V(xb+.2,fl+2.3,z-1.9),V(xb+.2,fl+.2,z-1.9),.06);pipe(V(xb+.2,fl+2.3,z-1.9),V(xb+1.2,fl+2.3,z-1.9),.06);                  // ท่อชิดผนังขวา
   // ฝั่งซ้าย: ถังกรองดำ + ถังเคมี/ชุดซอฟเทนเนอร์ (คลุมผ้าใบน้ำเงิน) + ท่อ PVC ฟ้า
   mesh(new THREE.CylinderGeometry(.4,.4,2.3,18),M(0x22262a,{roughness:.6}),xb+.5,fl+1.15,z+2.0);
   mesh(Bx(.6,.55,1.0),M(0xd6d9dc,{metalness:.3}),xb+.9,fl+.9,z+1.1);mesh(Bx(.65,.35,1.05),M(0x34489a,{roughness:.9}),xb+.9,fl+1.33,z+1.1);
   for(const zz of[z+1.5,z+1.65])pipe(V(xb+1.6,fl+.1,zz),V(xb+1.6,fl+1.6,zz),.025,M(0x5aa6d8,{roughness:.5}));
   // ถังพลาสติก / แกลลอน
   mesh(new THREE.CylinderGeometry(.22,.22,.45,14),wt,xc+.6,fl+.23,z-1.0);mesh(Bx(.25,.3,.2),wt,xc+.55,fl+.15,z+.95);
   for(const zz of[z-2.0,z-1.75])mesh(Bx(.25,.35,.2),pp,xc+.65,fl+.18,zz);
   // กรงตะแกรงเหล็กฝั่งขวา
   {const mT=cv(16,16,(g,w2,h)=>{g.strokeStyle='#6a737c';g.lineWidth=2;g.strokeRect(0,0,w2,h)});mT.repeat.set(6,9);
    const mm=new THREE.MeshStandardMaterial({map:mT,transparent:true,alphaTest:.1,side:THREE.DoubleSide,metalness:.6,roughness:.4});
    mesh(Bx(1.2,2.1,.02),mm,X1-.7,fl+1.05,z-w/2+.6,false);mesh(Bx(.02,2.1,.6),mm,X1-.1,fl+1.05,z-w/2+.3,false)}
   // ถังน้ำเงินบนพาเลทหน้าห้อง
   mesh(Bx(1.1,.12,1.1),wt,X1+1.0,.08,z+.6);for(const [dx,dz] of[[-.25,-.25],[.25,-.25],[-.25,.25],[.25,.25]])mesh(new THREE.CylinderGeometry(.27,.27,.9,14),bl,X1+1.0+dx,.6,z+.6+dz)}
  {const o=107.1,w=3.4;openBay(o,w,DL);dock(o,w);const z=Zo(o),dm=M(0x1f5fd0,{roughness:.4});                // ช่องโหลดถังน้ำเงิน
   for(let k=0;k<4;k++)for(let r=0;r<2;r++)mesh(new THREE.CylinderGeometry(.28,.28,.85,14),dm,fx-.4-r*.6,DL+.43,z-1.2+k*.75)}
  // --- ฝั่งอาคาร 5 (รูป 1): ประตูม้วนท่าโหลด + ผนังเรียบสีขาว (แผ่นรอยต่อแนวตั้ง) ฐานน้ำเงินสูง ยาวถึงหัวอาคาร
  shutterD(112.1,4.0,DL);dock(112.1,4.0);
  {const b2=Zo(L-.3),a=b2-2*2.8,pnT=cv(64,64,(g,w,h)=>{g.fillStyle='#f3f3f1';g.fillRect(0,0,w,h);g.fillStyle='#dcdcd8';g.fillRect(0,0,2,h)});pnT.repeat.set(2,1);
   mesh(Bx(.05,H1-Y-.1,b2-a),[M(0xffffff,{map:pnT,roughness:.8}),wd,wd,wd,wd,wd],fx+.01,Y+(H1-Y-.1)/2,(a+b2)/2,false);
   mesh(Bx(.06,1.0,b2-a),blu2,fx+.02,Y+.5,(a+b2)/2,false)}}
 // ท่อระบายอากาศแนวตั้ง (สแตนเลส) พ้นหลังคา + หมวกครอบ
 // ท่อพ้นหลังคา: ห้องเก็บของและตู้ลมดูดฝุ่น 2 ท่อ (สแตนเลส) — ห้อง Boiler มีปล่องของตัวเอง (ดูชุดห้อง Boiler)
 [33.3,36.8].forEach(o=>{const z=Z0+o,x=X0+.7;mesh(new THREE.CylinderGeometry(.14,.14,8.8,12),sst,x,4.4,z);mesh(new THREE.CylinderGeometry(.24,.24,.12,14),sst,x,8.86,z);mesh(new THREE.CylinderGeometry(.04,.04,.25,6),sst,x,8.7,z)});
 // เลข 6 ที่หัวอาคารฝั่งประตูหน้า + ทางระบายน้ำ/ช่องตะแกรงที่ฐาน
 const nT=cv(128,128,(g,w,h)=>{g.clearRect(0,0,w,h);g.fillStyle='#1f4fbf';g.font='bold 110px sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText('6',w/2,h/2+6)});
 mesh(new THREE.PlaneGeometry(.9,.9),new THREE.MeshBasicMaterial({map:nT,transparent:true}),X1-1.0,2.6,Z1+1.53,false);
 mesh(Bx(.6,.5,.03),M(0x2a4fa8,{roughness:.6}),X1-2.6,.45,Z1+1.54,false)}
// ป้ายชื่อห้อง/ลานโหลดด้านถนนโรงงาน: แผ่นป้ายสีน้ำเงิน ตัวหนังสือสีขาว (ชื่อไทย + อังกฤษ) ติดที่ขอบหน้าชายคาโค้ง ตรงกลางแต่ละห้อง
// (เหนือประตูม้วนเหลือผนังไม่พอ จึงติดหน้าชายคาซึ่งมองเห็นจากถนนได้ชัด) — กว้างตามความยาวข้อความ ไม่เกินความกว้างห้อง
{const xs=FXE+3.5+.35+1.15+.04,yc=3.95,SH=.55;
 for(const r of ROOMS){const z=fc.z0+r.o,cH=128;
  const mg=document.createElement('canvas').getContext('2d'),fT='bold 62px "Leelawadee UI", "Noto Sans Thai", Tahoma, sans-serif',fE='600 30px "Segoe UI", Arial, sans-serif';
  mg.font=fT;const tw=mg.measureText(r.name).width;mg.font=fE;const ew=mg.measureText(r.en).width;
  let cW=Math.ceil(Math.max(tw,ew)+70),sw=SH*cW/cH;const k=Math.min(1,(r.w-.4)/sw);sw*=k;const sh=SH*k;
  const t=cv(cW,cH,(g,w,h)=>{g.fillStyle='#1d4fb8';g.fillRect(0,0,w,h);g.strokeStyle='#ffffff';g.lineWidth=5;g.strokeRect(9,9,w-18,h-18);
   g.fillStyle='#ffffff';g.textAlign='center';g.textBaseline='middle';g.font=fT;g.fillText(r.name,w/2,52);g.font=fE;g.globalAlpha=.9;g.fillText(r.en,w/2,101)});
  t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;
  const pm=new THREE.MeshStandardMaterial({map:t,emissive:0xffffff,emissiveMap:t,emissiveIntensity:.18,roughness:.5});
  mesh(new THREE.BoxGeometry(.04,sh+.06,sw+.06),M(0xb8bec6,{metalness:.6,roughness:.35}),xs-.01,yc,z,false);                 // กรอบอะลูมิเนียม
  mesh(new THREE.PlaneGeometry(sw,sh).rotateY(Math.PI/2),pm,xs+.012,yc,z,false)}}                                            // หน้าป้าย (หันออกถนน)
// ผนังโรงงานด้านที่ติดอาคาร 5 (หัวอาคาร +Z) ตามรูปจริง: เมทัลชีทขาว ฐานน้ำเงิน, ชายคายื่น 2 ม. ฝ้าขาว ขอบโค้งน้ำเงิน + โคมฟลูออเรสเซนต์,
// ประตูคู่สีขาวมีช่องกระจก, ช่องบันไดขึ้นประตูมุมฝั่งถนน (ขั้นบันไดสีเขียวน้ำทะเล), ฝาท่อ, เส้นที่จอดรถสีเหลือง
{const zE=fc.z0+fc.ez,xL=FXW,xR=FXE,eY=5,eD=2,Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d);
 const PJ=1.6,zE2=zE+PJ,xP=-1.9;                                                          // ช่วงที่มีประตู+เส้นเหลือง (x ≥ xP) ยื่นออกจากผนังเดิม 1.6 ม.
 const bluM=M(0x1f4fbf,{roughness:.6}),navy=M(0x2f62a8,{roughness:.45,metalness:.3}),sof=(()=>{const t=cv(16,16,(g,w,h)=>{g.fillStyle='#eceeee';g.fillRect(0,0,w,h);g.fillStyle='#cfd3d6';g.fillRect(0,0,w,4)});t.repeat.set(1,eD/.25);return new THREE.MeshStandardMaterial({map:t,roughness:.6,metalness:.1,emissive:0x8a8c8c})})();
 const stl=M(0x8f969f,{metalness:.6,roughness:.4}),wDoor=M(0xf1f2f3,{roughness:.5}),gls=M(0x252c33,{roughness:.15,metalness:.5}),teal=M(0x2b6f73,{roughness:.6}),ylw=M(0xe8a628,{roughness:.7});
 // ส่วนยื่น 1.6 ม.: ผนังเมทัลชีทลอนขาว สูงถึงชายคา + ฐานน้ำเงิน
 {const rT=cv(16,16,(g,w,h)=>{g.fillStyle='#eef0f2';g.fillRect(0,0,w,h);g.fillStyle='#d3d7dc';g.fillRect(0,0,6,h)}),rm=(n)=>{const t=rT.clone();t.needsUpdate=true;t.repeat.set(n,1);return new THREE.MeshStandardMaterial({map:t,roughness:.5,metalness:.3})};
  const pj=mesh(Bx(xR-xP,eY,PJ),[rm(PJ/.3),rm(PJ/.3),M(0xc9ccd0),M(0xc9ccd0),rm((xR-xP)/.3),rm((xR-xP)/.3)],(xP+xR)/2,eY/2,zE+PJ/2);pj.userData.id='fac';pick.push(pj)}
 mesh(Bx(xP-xL,1,.04),bluM,(xL+xP)/2,FY+.5,zE+.02,false);mesh(Bx(xR-xP,1,.04),bluM,(xP+xR)/2,FY+.5,zE2+.02,false);mesh(Bx(.04,1,PJ),bluM,xP-.02,FY+.5,zE+PJ/2,false); // ฐานน้ำเงิน
 // ชายคายื่น + ฝ้า + ขอบโค้งน้ำเงิน (bullnose) ตลอดแนว
 mesh(Bx(xP-xL,.08,eD),sof,(xL+xP)/2,eY,zE+eD/2);mesh(Bx(xR+3.5-xP,.08,eD+PJ),sof,(xP+xR+3.5)/2,eY,zE+(eD+PJ)/2);   // ชายคาช่วงเดิม / ช่วงยื่น
 {const R=.38,sh=new THREE.Shape();const pts=[];for(let i=0;i<=12;i++){const t=i/12*Math.PI/2;pts.push([R*Math.sin(t),R*(1-Math.cos(t))])}
  sh.moveTo(0,0);pts.forEach(p=>sh.lineTo(p[0],p[1]));sh.lineTo(R,R+.2);sh.lineTo(R-.06,R+.2);for(let i=12;i>=0;i--){const t=i/12*Math.PI/2;sh.lineTo((R-.06)*Math.sin(t),.06+(R-.06)*(1-Math.cos(t)))}sh.lineTo(0,.06);
  for(const [xa,xb,z] of[[xL,xP,zE],[xP,xR+3.5,zE2]]){const g=new THREE.ExtrudeGeometry(sh,{depth:xb-xa,bevelEnabled:false});g.rotateY(-Math.PI/2);g.translate(xb,eY-.04,z+eD-R);mesh(g,navy,0,0,0)}
  mesh(Bx(.06,.6,PJ),navy,xP,eY+.2,zE+eD+PJ/2,false)}                                                    // ปิดขอบชายคาตรงจุดหยัก
 for(const x of[xL+2,(xL+xR)/2-4,(xL+xR)/2+4,xR-1])mesh(Bx(.4,.04,.08),stl,x,eY-.06,(x>xP?zE2:zE)+eD-.2,false);       // ค้ำชายคา
 [-6,1,7].forEach(x=>{const z=(x>xP?zE2:zE)+1.1;mesh(Bx(1.25,.08,.16),M(0xe9e6d8,{roughness:.4}),x,eY-.08,z,false);mesh(Bx(1.15,.03,.1),M(0xfffbe8,{emissive:0xfff3c8,emissiveIntensity:.5}),x,eY-.13,z,false)});
 // ประตูคู่สีขาวมีช่องกระจกแคบ 2 ช่อง
 {const _d0=scene.children.length,dx=-.6;mesh(Bx(1.7,2.3,.06),wDoor,dx,1.15,zE2+.04,false);mesh(Bx(.03,2.3,.07),stl,dx,1.15,zE2+.06,false);
  for(const s of[-1,1]){mesh(Bx(.13,.55,.03),gls,dx+s*.42,1.75,zE2+.08,false);mesh(Bx(.06,.04,.04),stl,dx+s*.08,1.05,zE2+.1,false)}
  mesh(Bx(1.9,.08,.12),stl,dx,2.36,zE2+.06);for(const s of[-1,1])mesh(Bx(.08,2.36,.12),stl,dx+s*.91,1.18,zE2+.06);
  mesh(Bx(.4,.25,.03),M(0xd8d0b0),dx,2.6,zE2+.04,false);                                                   // ป้ายเหนือประตู
  mesh(new THREE.CylinderGeometry(.42,.42,.03,20),M(0x3c4046,{metalness:.5,roughness:.5}),dx+.6,.115,zE2+1.4,false);for(let i=_d0;i<scene.children.length-1;i++)scene.children[i].position.y+=FY} // ฝาท่อ (ประตูยกตามพื้นโรงงาน)
 mesh(Bx(.18,.18,.06),M(0xdadde0),-4.2,3.4,zE+.05,false);                                                    // ช่องระบายอากาศเล็ก
 // ช่องประตูทางขึ้นมุมฝั่งถนน: กล่องยื่นออกจากผนัง 1.5 ม. มาทางอาคาร 5 ผนังปูนสีขาวฐานน้ำเงิน ยาวต่อไปจนถึงขอบอาคาร (ขอบนอกห้องงานระบบ)
 // ประตูอยู่ด้านข้างของกล่องฝั่งบ่อน้ำ (ตะวันตก) บันไดสีเขียวน้ำทะเล 5 ขั้นขึ้นจากฝั่งบ่อน้ำ + ราวจับ
 {const x0=xR-2.6,x1=xR+3.5,cx=(x0+x1)/2,dp=1.5+PJ,zc=zE+dp/2,zD=zE2+.75,bH=4.8,lv=1.0;             // กล่องทางขึ้นยื่นออกตามส่วนยื่น (ประตู/บันไดอยู่ช่วงนอก zD)
  const wT=cv(16,16,(g,w,h)=>{g.fillStyle='#eef0f2';g.fillRect(0,0,w,h);g.fillStyle='#d3d7dc';g.fillRect(0,0,6,h)}),wm=(rep)=>{const t=wT.clone();t.needsUpdate=true;t.repeat.set(rep,1);return new THREE.MeshStandardMaterial({map:t,roughness:.5,metalness:.3})};
  const pl=M(0xf3f3f1,{roughness:.85});                                                                // ผนังปูนสีขาว ยาวถึงขอบอาคาร
  const box=mesh(Bx(x1-x0,bH,dp),[pl,pl,M(0xc9ccd0),M(0xc9ccd0),pl,pl],cx,bH/2,zc);box.userData.id='fac';pick.push(box);
  mesh(Bx(x1-x0+.04,1,.04),bluM,cx,.5,zE+dp+.02,false);mesh(Bx(.04,1,dp),bluM,x1+.02,.5,zc,false);mesh(Bx(.04,lv,dp),bluM,x0-.02,lv/2,zc,false); // ฐานน้ำเงิน
  mesh(Bx(x1-x0+.2,.12,dp+.15),M(0xd5d8db,{roughness:.6}),cx,bH+.06,zc+.05);                               // หลังคา/ทับหลังกล่อง
  // ประตูด้านข้าง (ฝั่งบ่อน้ำ) ที่ระดับชาน
  mesh(Bx(.06,2.15,.95),M(0x7d838a,{metalness:.3,roughness:.5}),x0-.03,lv+1.075,zD,false);
  for(const z of[zD-.5,zD+.5])mesh(Bx(.08,2.25,.06),stl,x0-.04,lv+1.12,z);mesh(Bx(.08,.06,1.06),stl,x0-.04,lv+2.25,zD);
  mesh(Bx(.04,.05,.12),M(0xc8cdd3,{metalness:.7}),x0-.08,lv+1.0,zD+.32,false);
  // ชานพักหน้าประตู + บันได 5 ขั้นขึ้นจากฝั่งบ่อน้ำ (ไล่ลงไปทางตะวันตก)
  const sw=1.25,st=.3,n=5,rise=lv/n;mesh(Bx(.9,lv,sw),teal,x0-.45,lv/2,zD);
  for(let k=0;k<n-1;k++){const h=rise*(n-1-k);mesh(Bx(st,h,sw),teal,x0-.9-st/2-k*st,h/2,zD)}
  const xs=x0-.9-(n-1)*st,zr=zD+sw/2-.05,rl=(a,c)=>{const d=V(0,0,0).subVectors(c,a),o=mesh(new THREE.CylinderGeometry(.025,.025,d.length(),6),stl,0,0,0);o.position.copy(a).addScaledVector(d,.5);o.quaternion.setFromUnitVectors(V(0,1,0),d.normalize())};
  rl(V(xs,.95,zr),V(x0-.9,lv+.95,zr));rl(V(x0-.9,lv+.95,zr),V(x0,lv+.95,zr));
  for(const [x,y] of[[xs,0],[x0-.9,lv],[x0-.05,lv]])mesh(Bx(.05,.95,.05),stl,x,y+.475,zr)}
 // เส้นที่จอดรถสีเหลือง (กรอบ + เส้นทแยงห้ามจอด) หน้าผนัง
 const ln=(x0,z0,x1,z1)=>{const L=Math.hypot(x1-x0,z1-z0),o=mesh(Bx(L,.02,.1),ylw,(x0+x1)/2,.115,(z0+z1)/2,false);o.rotation.y=-Math.atan2(z1-z0,x1-x0)};
 {const a=-1.7,c=5.6,n=zE2+.2,f=zE2+5.2;ln(a,n,c,n);ln(a,f,c,f);ln(c,n,c,f);ln(a,n,a,f);ln(a+2.2,f,c,n+.8)}
}
// อาคารปั๊มน้ำและบ่อน้ำประปา: กว้าง 2.5 ยาว 8.2 ม. อยู่ใต้โรงงาน ชิดขอบซ้าย (ตะวันตก) ห่างจากโรงงาน 1.5 ม.
// บ่อเก็บน้ำประปาเป็นบ่อใต้ดิน โผล่พ้นดิน 1 ม. ด้านบนเป็นลานวางปั๊มและตู้ควบคุม มีรั้วตาข่ายและหลังคาเมทัลชีท
const ph=3,PL=10.2,PW=2.5,px=FXW+PL/2,pz=fc.z0+fc.ez+1.5+PW/2;
const grib=cv(16,16,(g,w,h)=>{for(let j=0;j<h;j++){g.fillStyle=j<8?'#dcdfe4':'#c0c5cc';g.fillRect(0,j,w,1)}});grib.repeat.set(1,5);
const pwm=M(0xdfe2e6,{roughness:.6,metalness:.3}),prm=new THREE.MeshStandardMaterial({map:grib,roughness:.4,metalness:.5});
const mshT=cv(16,16,(g,w,h)=>{g.strokeStyle='#4a505a';g.lineWidth=3;g.beginPath();g.moveTo(0,0);g.lineTo(w,0);g.moveTo(0,0);g.lineTo(0,h);g.stroke()});
const meshM=(rx,ry)=>{const t=mshT.clone();t.needsUpdate=true;t.repeat.set(rx,ry);return new THREE.MeshStandardMaterial({map:t,transparent:true,alphaTest:.1,side:THREE.DoubleSide,roughness:.6,metalness:.6})};
// บ่อน้ำ (กว้าง 2.5 × ยาว 8.2 ม.) โผล่พ้นดิน 1 ม. ล้อมด้วยรั้วตาข่ายห่างจากขอบบ่อทุกด้าน 30 ซม. หลังคาเมทัลชีทคลุม
// ผัง: ประตูกรงเหล็ก 2 บาน กึ่งกลางด้านกว้างฝั่งซ้าย (ตะวันตก) กว้างเกือบเต็มด้าน, ปั๊มน้ำ+ตู้ควบคุมฝั่งซ้าย, ปั๊มดับเพลิงฝั่งขวา (ตะวันออก)
// ท่อทั้งหมดเดินตามแนวยาวฝั่งอาคาร 5 (ใต้) ไปทางประตู แล้วต่อลงพื้น; ผนังฝั่งถนน (ตะวันออก) และฝั่งอาคาร 5 (ใต้) มุงเมทัลชีท
{const xA=px-PL/2,xB=px+PL/2,zN=pz-PW/2,zS=pz+PW/2,TH=1,RY=TH+2.8,DH=RY-TH,zF=fc.z0+fc.ez-.1,xD=xA+.7,zO=zN-.15,dZ=pz,dW=2.7,
  G=.3,eA=xA-G,eB=xB+G,eN=zN-G,eS=zS+G,EL=PL+2*G,EW=PW+2*G,ecx=px,ecz=pz,fy=RY/2;                 // e* = แนวรั้ว (ห่างขอบบ่อ 30 ซม.)
 const gy=r=>r+.08;                                                                                // ระดับท่อวางบนพื้น
 const Bx=(a,b,c)=>new THREE.BoxGeometry(a,b,c),Y1=V(0,1,0);
 const conc=M(0xd3d5d8,{roughness:.95}),redM=M(0xb8262b,{roughness:.5,metalness:.3}),rcM=M(0xa3232a,{roughness:.55,metalness:.3}),grnM=M(0x3f9a5a,{roughness:.5,metalness:.2}),
  bluM=M(0x5fb3e0,{roughness:.6}),sstM=M(0xc3c8cf,{metalness:.8,roughness:.25}),blkM=M(0x22252a,{metalness:.4,roughness:.5}),postM=M(0x555b66,{metalness:.5,roughness:.5}),
  whtM=M(0xeeeeec,{roughness:.6}),gauM=M(0xf4f4f0,{roughness:.4});
 const pipe=(a,b,r,m)=>{const d=V(0,0,0).subVectors(b,a),o=mesh(new THREE.CylinderGeometry(r,r,d.length(),12),m,0,0,0);o.position.copy(a).addScaledVector(d,.5);o.quaternion.setFromUnitVectors(Y1,d.clone().normalize())};
 const run=(pts,r,m)=>{for(let i=0;i<pts.length-1;i++)pipe(pts[i],pts[i+1],r,m);for(let i=1;i<pts.length-1;i++)mesh(new THREE.SphereGeometry(r*1.05,12,8),m,pts[i].x,pts[i].y,pts[i].z)};
 const flange=(x,y,z,ax,r,m)=>{const g=new THREE.CylinderGeometry(r,r,.05,18);if(ax==='x')g.rotateZ(Math.PI/2);if(ax==='z')g.rotateX(Math.PI/2);mesh(g,m,x,y,z)};
 const wheel=(x,y,z,ax)=>{const g=new THREE.TorusGeometry(.12,.02,6,16);if(ax==='x')g.rotateY(Math.PI/2);if(ax==='y')g.rotateX(Math.PI/2);mesh(g,redM,x,y,z,false)};
 const gauge=(x,y,z)=>{mesh(new THREE.CylinderGeometry(.07,.07,.03,16).rotateX(Math.PI/2),gauM,x,y,z,false)};
 const lite=(x,y,z,c)=>mesh(new THREE.CylinderGeometry(.025,.025,.02,10).rotateX(Math.PI/2),M(c,{emissive:c,emissiveIntensity:.7}),x,y,z,false);
 // บ่อใต้ดิน: ส่วนที่โผล่พ้นดิน 1 ม.
 mesh(Bx(PL,TH,PW),conc,px,TH/2,pz);
 mesh(Bx(PL+.04,.12,PW+.04),M(0x9ea3aa,{roughness:1}),px,.06,pz,false);                           // คราบขอบล่าง
 mesh(Bx(EL,.04,EW),M(0xbfc2c6,{roughness:1}),ecx,.02,ecz,false);                                 // พื้นคอนกรีตในรั้ว
 for(const x of[xA+3.6,xD])mesh(Bx(.7,.04,.7),M(0x4a4f57,{metalness:.5,roughness:.6}),x,TH+.02,zN+.5,false); // ฝาบ่อ (manhole)
 mesh(new THREE.CylinderGeometry(.08,.08,.18,14),bluM,xD+.25,TH+.13,zN+.6);                         // เซนเซอร์วัดระดับน้ำ
 run([V(xB-.3,TH,zS-.3),V(xB-.3,TH+.8,zS-.3),V(xB-.3,TH+.8,zS-.48),V(xB-.3,TH+.62,zS-.48)],.05,sstM); // ท่อระบายอากาศบ่อ
 // รั้วตาข่ายรอบบ่อ (ห่างขอบบ่อ 30 ซม.) ตั้งจากพื้นถึงหลังคา + ประตูทางขึ้นด้านกว้างฝั่งซ้าย
 const dmT=cv(32,32,(g,w,h)=>{g.strokeStyle='#a3a9b1';g.lineWidth=2.5;g.beginPath();g.moveTo(0,h/2);g.lineTo(w/2,0);g.lineTo(w,h/2);g.lineTo(w/2,h);g.closePath();g.stroke()});
 const meshD=(rx,ry)=>{const t=dmT.clone();t.needsUpdate=true;t.repeat.set(rx,ry);return new THREE.MeshStandardMaterial({map:t,transparent:true,alphaTest:.1,side:THREE.DoubleSide,roughness:.6,metalness:.6})};
 const fenceZ=(z,x0,x1,y0,y1)=>mesh(new THREE.PlaneGeometry(x1-x0,y1-y0),meshD((x1-x0)/.1,(y1-y0)/.1),(x0+x1)/2,(y0+y1)/2,z,false);
 const fenceX=(x,z0,z1,y0,y1)=>mesh(new THREE.PlaneGeometry(z1-z0,y1-y0).rotateY(Math.PI/2),meshD((z1-z0)/.1,(y1-y0)/.1),x,(y0+y1)/2,(z0+z1)/2,false);
 for(const x of[eA+.06,eA+EL/3,eA+2*EL/3,eB-.06])for(const z of[eN+.06,eS-.06])mesh(Bx(.12,RY,.12),postM,x,fy,z);
 for(const z of[eN+.06,ecz,eS-.06])for(const x of[eA+.06,eB-.06])mesh(Bx(.12,RY,.12),postM,x,fy,z);
 for(const [w,d,x,z] of[[EL,.1,ecx,eN+.05],[EL,.1,ecx,eS-.05],[.1,EW,eA+.05,ecz],[.1,EW,eB-.05,ecz]])mesh(Bx(w,.15,d),conc,x,.075,z,false); // ขอบปูนฐานรั้ว
 fenceZ(eN,eA,eB,.15,RY);                                                                          // ตาข่ายด้านหน้า (ฝั่งโรงงาน)
 const shM=l=>{const t=cv(16,16,(g,w,h)=>{for(let i=0;i<w;i++){g.fillStyle=i<8?'#dcdfe4':'#bfc4cb';g.fillRect(i,0,1,h)}});t.repeat.set(l/.2,1);return new THREE.MeshStandardMaterial({map:t,roughness:.45,metalness:.5})};
 {const h=RY-.15,y=.15+h/2,mS=shM(EL),mE=shM(EW);
  mesh(Bx(EL,h,.04),[pwm,pwm,pwm,pwm,mS,mS],ecx,y,eS-.02);                                         // ผนังเมทัลชีท ฝั่งอาคาร 5 (ด้านยาว ทิศใต้)
  mesh(Bx(.04,h,EW),[mE,mE,pwm,pwm,pwm,pwm],eB-.02,y,ecz)   // ผนังเมทัลชีท ฝั่งถนน (ด้านกว้าง ทิศตะวันออก)
  // บานเกล็ดระบายอากาศสแตนเลสตามรูปจริง: ด้านยาว (ฝั่งอาคาร 5) 2 ชุด, ด้านกว้าง (ฝั่งถนน) 1 ชุด + กลอนประตู
  const lfM=M(0xc7cbcf,{metalness:.65,roughness:.35}),lfD=M(0x8d9296,{metalness:.5,roughness:.45});
  const louver=(w,hh,cx,cy,cz,ax)=>{const n=Math.round(hh/.2),fr=.06;
   if(ax==='z'){mesh(Bx(w+.12,hh+.12,.05),lfD,cx,cy,cz+.02,false);for(let i=0;i<n;i++){const b=mesh(Bx(w,.17,.03),lfM,cx,cy-hh/2+(i+.5)*hh/n,cz+.06,false);b.rotation.x=-.5}}
   else{mesh(Bx(.05,hh+.12,w+.12),lfD,cx+.02,cy,cz,false);for(let i=0;i<n;i++){const b=mesh(Bx(.03,.17,w),lfM,cx+.06,cy-hh/2+(i+.5)*hh/n,cz,false);b.rotation.z=.5}}};
  louver(2.0,1.25,ecx-.4,2.3,eS,'z');louver(1.0,1.15,ecx+2.9,2.3,eS,'z');                                 // ด้านยาว: บานใหญ่ + บานเล็ก
  louver(1.0,1.25,eB,2.3,ecz-.2,'x');                                                                // ด้านกว้าง: บานกลาง
  mesh(Bx(.06,.08,.22),M(0x555a5f,{metalness:.6}),eB+.05,1.4,ecz+.75,false);mesh(Bx(.05,.25,.05),M(0x555a5f,{metalness:.6}),eB+.05,1.4,ecz+.62,false)}  // กลอนประตู
 const dH=2.2,lW=dW/2,frM=M(0x4a4f57,{metalness:.6,roughness:.45});                                // ประตูกรงเหล็ก 2 บาน (ระดับพื้น)
 fenceX(eA,eN,dZ-dW/2,.15,RY);fenceX(eA,dZ+dW/2,eS,.15,RY);fenceX(eA,dZ-dW/2,dZ+dW/2,.15+dH,RY);    // ตาข่ายฝั่งซ้าย (เว้นช่องประตู)
 for(const s of[-1,1]){const cz=dZ+s*lW/2,y0=.15,yc=y0+dH/2;                                        // บานประตูแต่ละบาน
  mesh(new THREE.PlaneGeometry(lW-.08,dH-.08).rotateY(Math.PI/2),meshD((lW-.08)/.07,(dH-.08)/.07),eA-.03,yc,cz,false);
  for(const z of[cz-lW/2+.025,cz+lW/2-.025])mesh(Bx(.05,dH,.05),frM,eA-.03,yc,z);                   // กรอบตั้ง
  for(const y of[y0+.025,y0+dH/2,y0+dH-.025])mesh(Bx(.05,.05,lW),frM,eA-.03,y,cz);                  // กรอบนอน
  mesh(Bx(.06,.18,.03),M(0xb9bec6,{metalness:.8,roughness:.3}),eA-.09,y0+1.05,dZ+s*.07,false)}     // มือจับ
 mesh(Bx(.08,.08,.08),frM,eA-.08,.15+1.05,dZ,false);                                                 // กลอน/แม่กุญแจ
 mesh(Bx(EL+.4,.2,EW+.4),[pwm,pwm,prm,prm,pwm,pwm],ecx,RY+.1,ecz);                                 // หลังคาเมทัลชีท
 for(const z of[eN+.1,ecz,eS-.1])mesh(Bx(EL,.1,.06),postM,ecx,RY-.05,z,false);                      // แป
 mesh(Bx(PL-1.5,.05,.05),M(0xffffff,{emissive:0xffffff,emissiveIntensity:.8}),px,RY-.13,pz,false);  // หลอดไฟใต้หลังคา
 // ---- อุปกรณ์บนบ่อ: เขียนตามผังเดิมแล้วสะท้อนซ้าย-ขวา (ปั๊มดับเพลิงไปฝั่งขวา, ปั๊มน้ำ+ตู้ควบคุมมาฝั่งซ้ายใกล้ประตู)
 const n0=scene.children.length;
 // ชุดปั๊มดับเพลิง (หลังสะท้อนอยู่ฝั่งขวา/ตะวันออก) — ปั๊มหลัก (ตัวแดง มอเตอร์ดำ) + ปั๊มเติมแรงดัน (jockey สีน้ำเงิน)
 const fpX=xA+.9,fpZ=zS-.75,jpX=xA+1.75,jpZ=zS-.55,hZ=zS-1.45,hY=TH+1.9; // hZ: แนวท่อตั้ง/เฮดเดอร์ ถอยชิดปั๊ม เว้นทางเดินจากประตู
 mesh(Bx(.7,.15,.7),conc,fpX,TH+.075,fpZ);
 mesh(new THREE.CylinderGeometry(.22,.26,.55,18),redM,fpX,TH+.425,fpZ);
 mesh(new THREE.CylinderGeometry(.27,.27,.6,20),blkM,fpX,TH+1.0,fpZ);mesh(new THREE.CylinderGeometry(.22,.22,.1,20),blkM,fpX,TH+1.35,fpZ);
 run([V(fpX,TH+.45,fpZ-.2),V(fpX,TH+.45,hZ),V(fpX,hY,hZ)],.12,redM);                               // ท่อส่งปั๊มหลัก -> เฮดเดอร์
 run([V(fpX,TH+.45,fpZ+.2),V(fpX,TH+.45,fpZ+.5),V(fpX,TH,fpZ+.5)],.12,redM);                       // ท่อดูดลงบ่อ
 mesh(Bx(.26,.26,.26),redM,fpX,TH+1.3,hZ);wheel(fpX,TH+1.3,hZ-.2,'z');flange(fpX,TH+1.1,hZ,'y',.2,redM);flange(fpX,TH+1.5,hZ,'y',.2,redM); // วาล์วประตูน้ำ
 gauge(fpX+.25,TH+.75,fpZ-.33);
 mesh(Bx(.35,.15,.35),conc,jpX,TH+.075,jpZ);
 mesh(new THREE.CylinderGeometry(.09,.09,.75,14),sstM,jpX,TH+.525,jpZ);
 mesh(new THREE.CylinderGeometry(.13,.13,.3,16),M(0x2f62b8,{metalness:.4,roughness:.45}),jpX,TH+1.05,jpZ);
 run([V(jpX,TH+.35,jpZ-.1),V(jpX,TH+.35,hZ),V(jpX,hY,hZ)],.05,redM);gauge(jpX+.15,TH+.8,jpZ-.15);
 run([V(jpX,TH+.3,jpZ+.1),V(jpX,TH+.3,jpZ+.3),V(jpX,TH,jpZ+.3)],.05,redM);
 run([V(xA+.6,hY,hZ),V(xA+2.8,hY,hZ)],.14,redM);flange(xA+2.82,hY,hZ,'x',.26,redM);               // เฮดเดอร์ดับเพลิง (ปลายด้านในปิดหน้าแปลน)
 // ตู้ควบคุมปั๊มดับเพลิง (สีแดง) 2 ตู้ ชิดผนังใต้
 [[xA+3.0,1.3,TH+.45],[xA+3.85,1.8,TH]].forEach(([x,h,y0])=>{const cz=zS-.12-.175;mesh(Bx(.75,h,.35),rcM,x,y0+h/2,cz);
  if(y0>TH)for(const s of[-1,1])mesh(Bx(.05,y0-TH,.05),postM,x+s*.3,(TH+y0)/2,cz);
  [0x2fbf4a,0xf0b429,0xd83a3a].forEach((c,i)=>lite(x-.2+i*.1,y0+h-.25,cz-.18,c));mesh(Bx(.3,.4,.01),M(0xe9e2d0),x,y0+h*.5,cz-.18,false)});
 // ท่อประปาสีเขียว: จากบ่อขึ้นมา ผ่านวาล์ว ส่งเข้าโรงงาน
 const gX=px+.9,gZ=zN+.35;run([V(gX,TH,gZ),V(gX,TH+1.1,gZ)],.11,grnM);                                   // ขึ้นจากบ่อ (ต่อออกด้านล่างหลังสะท้อน)
 flange(gX,TH+.25,gZ,'y',.17,grnM);flange(gX,TH+.85,gZ,'y',.17,grnM);mesh(Bx(.22,.22,.22),sstM,gX,TH+.55,gZ);wheel(gX-.17,TH+.55,gZ,'x');
 // ระบบปั๊มน้ำประปา (หลังสะท้อนอยู่ฝั่งซ้าย/ตะวันตก ใกล้ประตู) (booster) + ตู้ควบคุม HMI + ถังแรงดัน + ระบบเติมเคมี
 const bxX=xB-2.2,bxZ=zS-.45,bhZ=zS-1.15,bhY=TH+1.1;   // (ก่อนสะท้อน: หน้าตู้/หัวปั๊มหัน +x -> หลังสะท้อนหันไปทางประตูฝั่งซ้าย)
 for(const s of[-1,1])mesh(Bx(.06,1.95,.06),postM,bxX,TH+.975,bxZ+s*.35);
 mesh(Bx(.22,.8,.6),sstM,bxX,TH+1.6,bxZ);                                                           // ตู้ควบคุมสแตนเลส
 mesh(Bx(.01,.15,.22),M(0x3b7bd8,{emissive:0x2a5fb0,emissiveIntensity:.6}),bxX+.116,TH+1.85,bxZ,false); // หน้าจอ HMI
 [[TH+1.62,[0xd83a3a,0xf0b429,0x2fbf4a]],[TH+1.5,[0xd83a3a,0xf0b429,0x2fbf4a]],[TH+1.38,[0xd83a3a]]].forEach(([y,cs])=>cs.forEach((c,i)=>mesh(new THREE.CylinderGeometry(.025,.025,.02,10).rotateZ(Math.PI/2),M(c,{emissive:c,emissiveIntensity:.7}),bxX+.12,y,bxZ+.12-i*.12,false)));
 mesh(new THREE.CylinderGeometry(.28,.28,.9,20),whtM,bxX,TH+.6,zS-.55);                              // ถังแรงดัน
 run([V(bxX,TH+1.05,zS-.55),V(bxX,bhY,zS-.55),V(bxX,bhY,bhZ)],.035,sstM);
 run([V(xB-3.3,bhY,bhZ),V(xB-1.35,bhY,bhZ)],.06,sstM);                                            // ท่อเฮดเดอร์สแตนเลส (ต่อออกด้านล่างหลังสะท้อน)
 [xB-2.9,xB-1.5].forEach(x=>{mesh(Bx(.45,.08,.25),blkM,x,TH+.04,bhZ);                                // ปั๊มบูสเตอร์ 2 ตัว
  mesh(new THREE.CylinderGeometry(.1,.1,.3,14).rotateZ(Math.PI/2),M(0x6b7a6e,{metalness:.4,roughness:.5}),x-.08,TH+.2,bhZ);
  mesh(new THREE.CylinderGeometry(.11,.11,.12,14).rotateZ(Math.PI/2),sstM,x+.15,TH+.2,bhZ);
  run([V(x+.15,TH+.31,bhZ),V(x+.15,bhY,bhZ)],.04,sstM);mesh(Bx(.05,.08,.05),M(0x2a6fd6),x+.15,TH+.8,bhZ-.06,false);
  run([V(x+.21,TH+.2,bhZ),V(x+.4,TH+.2,bhZ),V(x+.4,TH,bhZ)],.04,bluM)});                              // ท่อดูด PVC ลงบ่อ
 mesh(new THREE.CylinderGeometry(.28,.28,.8,20),whtM,xB-3.2,TH+.4,zN+.55);                            // ถังเคมี
 mesh(Bx(.04,1.15,.04),bluM,xB-2.9,TH+.575,zN+.55);mesh(Bx(.3,.04,.22),bluM,xB-3.05,TH+1.15,zN+.55);
 mesh(Bx(.18,.16,.14),M(0xd99a3a,{roughness:.5}),xB-3.1,TH+1.25,zN+.55);                              // ปั๊มเคมี (dosing)
 run([V(xB-3.2,TH+.8,zN+.55),V(xB-3.2,TH+1.17,zN+.55)],.012,M(0xe8d24a));
 run([V(xB-3.1,TH+1.33,zN+.55),V(xB-3.1,TH+1.33,bhZ),V(xB-3.1,bhY+.06,bhZ)],.015,blkM);
 mesh(Bx(.9,.04,.7),M(0x23377a,{roughness:.8}),xB-2.25,TH+.02,zN+.5,false);                              // แผ่นรองสีน้ำเงิน
 mesh(Bx(.36,.5,.26),M(0x2a6fd6,{roughness:.5}),xB-2.25,TH+.29,zN+.5);mesh(new THREE.CylinderGeometry(.05,.05,.06,10),blkM,xB-2.35,TH+.57,zN+.5); // แกลลอนเคมี
 run([V(xB-3.5,TH+.04,zN+.95),V(xB-1.75,TH+.04,zN+.95)],.035,bluM);                                    // ท่อ PVC บนลาน
 for(let i=n0;i<scene.children.length;i++){const o=scene.children[i],q=o.quaternion;o.position.x=2*px-o.position.x;q.set(q.x,-q.y,-q.z,q.w);o.scale.x*=-1}
 // ---- ท่อออก: ทุกเส้นมาที่ช่องว่างด้านยาวฝั่งอาคาร 5 (ใต้) เดินตามแนวยาวไปทางประตู แล้วต่อลงพื้น (ไม่ต่อเข้าอาคาร)
 // ท่อที่อยู่สูงกว่าลงพื้นไกลกว่า (ชิดมุมกว่า) เพื่อไม่ให้ท่อตัดกัน: แดง (2.9) -> เขียว (2.6) -> สแตนเลส (2.35)
 const zP=zS+G/2,rX=xB-.6,dR=xA+.15,dG=xA+.5,dS=xA+.85,sY=TH+1.35,gY=TH+1.6,gXm=px-.9,sXm=xA+1.35,gZm=zN+.35,bhZm=zS-1.15;
 const toGround=(x,r,m)=>flange(x,.03,zP,'y',r*1.8,m);                                            // ปลอกท่อที่พื้น
 run([V(rX,hY,hZ),V(rX,hY,zP),V(dR,hY,zP),V(dR,0,zP)],.14,redM);toGround(dR,.14,redM);             // ท่อแดงดับเพลิง
 mesh(Bx(.26,.26,.26),redM,dR,TH+.5,zP);wheel(dR+.2,TH+.5,zP,'x');flange(dR,TH+.3,zP,'y',.22,redM);flange(dR,TH+.7,zP,'y',.22,redM);
 mesh(new THREE.SphereGeometry(.11*1.05,12,8),grnM,gXm,TH+1.1,gZm);
 run([V(gXm,TH+1.1,gZm),V(gXm,gY,gZm),V(gXm,gY,zP),V(dG,gY,zP),V(dG,0,zP)],.11,grnM);toGround(dG,.11,grnM); // ท่อประปาสีเขียว
 mesh(new THREE.SphereGeometry(.06*1.05,12,8),sstM,sXm,TH+1.1,bhZm);
 run([V(sXm,TH+1.1,bhZm),V(sXm,sY,bhZm),V(sXm,sY,zP),V(dS,sY,zP),V(dS,0,zP)],.06,sstM);toGround(dS,.06,sstM); // ท่อสแตนเลสระบบประปา
}
label({name:'ปั๊มน้ำ/บ่อน้ำประปา',w:3.1,l:10.8,h:3.8,cz:pz,lx:px});zone('o_pump',px,1.95,pz,PL+.8,3.9,PW+.8);
// เครื่องทำน้ำเย็น (Chiller) ขนาด 5 × 10 ม. ขอบบน(เหนือ)เสมอขอบล่าง(ใต้)ของโกดัง, ขอบขวา(ตะวันออก)เสมอขอบซ้าย(ตะวันตก)ของโรงงาน
// ด้านหน้าหันไปทางขวา (ตะวันออก) — มองจากด้านหน้า: ซ้าย = ใต้, ขวา = เหนือ
// ประตูตาข่ายห่างจากขอบซ้าย 2 ม., ตู้ควบคุมอยู่ตรงประตู, ปั๊มน้ำอยู่ฝั่งซ้ายสุด, โมดูลชิลเลอร์ (กว้าง 1.3 ม.) อยู่ฝั่งขวา เว้นระยะห่างเท่ากัน
// ท่อน้ำกลับจากโรงงาน -> ปั๊ม -> ท่อจ่ายเข้าโมดูลชิลเลอร์แต่ละตัว -> ท่อน้ำเย็นออกจากโมดูล -> ท่อเมนส่งเข้าผนังด้านตะวันตกของโรงงาน
{const CW=5,CL=10,cx=fc.cx-fc.ex/2-CW/2,cz=wh.z0+wh.ez+CL/2,x0=cx-CW/2,x1=cx+CW/2,z0=cz-CL/2,z1=cz+CL/2,wH=1.2,fH=2.6,rH=4,gW=2,
  gZ1=z1-2,gZ0=gZ1-gW,gC=(gZ0+gZ1)/2;                                                           // ช่องประตู (ห่างขอบซ้าย/ใต้ 2 ม.)
 const wM=M(0xf2f3f4,{roughness:.9}),pM=M(0x8f969f,{metalness:.5,roughness:.45}),Bx=(a,b,c)=>new THREE.BoxGeometry(a,b,c);
 mesh(Bx(CW,.15,CL),M(0xc4c7cc,{roughness:1}),cx,.075,cz,false);                               // พื้นคอนกรีต
 mesh(Bx(.2,wH,CL),wM,x0+.1,wH/2,cz);mesh(Bx(CW,wH,.2),wM,cx,wH/2,z0+.1);mesh(Bx(CW,wH,.2),wM,cx,wH/2,z1-.1); // ผนังปูนเตี้ย หลัง/ข้าง
 const fh=fH-wH,fy=(wH+fH)/2,fx=x1-.1;                                                           // รั้วตาข่ายเหนือผนัง
 mesh(new THREE.PlaneGeometry(CL,fh).rotateY(Math.PI/2),meshM(CL/.15,fh/.15),x0+.1,fy,cz,false);
 for(const z of[z0+.1,z1-.1])mesh(new THREE.PlaneGeometry(CW,fh),meshM(CW/.15,fh/.15),cx,fy,z,false);
 for(const [a,b] of[[z0,gZ0],[gZ1,z1]]){const l=b-a,c=(a+b)/2;                                 // ผนังด้านหน้า (ตะวันออก) เว้นช่องประตู
  mesh(Bx(.2,wH,l),wM,fx,wH/2,c);mesh(new THREE.PlaneGeometry(l,fh).rotateY(Math.PI/2),meshM(l/.15,fh/.15),fx,fy,c,false)}
 mesh(new THREE.PlaneGeometry(gW,fH).rotateY(Math.PI/2),meshM(gW/.15,fH/.15),fx,fH/2,gC,false); // ประตูตาข่าย
 mesh(Bx(.08,.08,gW),pM,fx,fH,gC);for(const z of[gZ0,gZ1])mesh(Bx(.08,fH,.08),pM,fx,fH/2,z);
 for(const x of[x0+.1,x1-.1])for(const z of[z0+.1,cz,z1-.1])mesh(Bx(.15,rH,.15),pM,x,rH/2,z);     // เสา
 for(const z of[z0+.1,cz,z1-.1])mesh(Bx(CW+.6,.2,.12),pM,cx,rH-.2,z);                            // คานรับหลังคา
 const rt=grib.clone();rt.needsUpdate=true;rt.repeat.set(1,(CW+1)/.6);rt.rotation=Math.PI/2;
 const rtM=new THREE.MeshStandardMaterial({map:rt,roughness:.4,metalness:.5});
 mesh(Bx(CW+1,.12,CL+1),[pwm,pwm,rtM,rtM,pwm,pwm],cx,rH+.06,cz);                                 // หลังคาเมทัลชีท
 const vT=cv(128,128,(g,w,h)=>{g.fillStyle='#eef0f2';g.fillRect(0,0,w,h);g.fillStyle='#262a31';
  g.beginPath();g.moveTo(w*.06,h*.08);g.lineTo(w*.3,h*.08);g.lineTo(w*.48,h*.92);g.lineTo(w*.4,h*.92);g.closePath();g.fill();
  g.beginPath();g.moveTo(w*.94,h*.08);g.lineTo(w*.7,h*.08);g.lineTo(w*.52,h*.92);g.lineTo(w*.6,h*.92);g.closePath();g.fill();
  g.strokeStyle='#c4c8ce';g.lineWidth=3;g.strokeRect(1,1,w-2,h-2)});
 const vM=new THREE.MeshStandardMaterial({map:vT,roughness:.55,metalness:.25}),uM=M(0xeef0f2,{roughness:.55,metalness:.25}),fdM=M(0x2b2e33);
 const uD=2.4,uW=1.3,uH=2.3,uX=x0+.35+uD/2,uF=uX+uD/2,mZ0=z0+.3,mZ1=gZ0-.1,uG=(mZ1-mZ0-3*uW)/2;    // โมดูลชิลเลอร์ 3 ชุด กว้าง 1.3 ม. เว้นระยะ uG ระหว่างตัว
 const uZ=[0,1,2].map(k=>mZ0+uW/2+k*(uW+uG));
 uZ.forEach(uz=>{mesh(Bx(uD,uH,uW),[vM,uM,uM,uM,uM,uM],uX,.15+uH/2,uz);
  mesh(new THREE.CylinderGeometry(.55,.55,.4,20),uM,uX,.15+uH+.2,uz);mesh(new THREE.CylinderGeometry(.48,.48,.02,20),fdM,uX,.15+uH+.41,uz)});
 const cbX=x1-1.4;                                                                                // ตู้ควบคุม ตรงประตู หน้าตู้หันออกประตู
 mesh(Bx(.6,2,1.4),M(0xd9dde2,{metalness:.3,roughness:.5}),cbX,1.15,gC);
 [[-.4,0x2fbf4a],[0,0xd83a3a],[.4,0x2fbf4a]].forEach(([o,c])=>mesh(Bx(.03,.1,.1),M(c,{emissive:c,emissiveIntensity:.6}),cbX+.31,1.65,gC+o,false));
 mesh(Bx(.02,.6,.9),M(0x3a3f47),cbX+.31,1.1,gC,false);
 // ท่อ: pipe(จุดเริ่ม, จุดปลาย, รัศมี, วัสดุ) + ข้องอ
 const ipM=M(0xd6d9dd,{metalness:.7,roughness:.3}),stl=M(0xb9bec6,{metalness:.8,roughness:.25}),Y1=new THREE.Vector3(0,1,0);
 const pipe=(a,b,r,m)=>{const d=new THREE.Vector3().subVectors(b,a),o=mesh(new THREE.CylinderGeometry(r,r,d.length(),12),m,0,0,0);o.position.copy(a).addScaledVector(d,.5);o.quaternion.setFromUnitVectors(Y1,d.clone().normalize())};
 const run=(pts,r,m)=>{for(let i=0;i<pts.length-1;i++)pipe(pts[i],pts[i+1],r,m);for(let i=1;i<pts.length-1;i++)mesh(new THREE.SphereGeometry(r,12,8),m,pts[i].x,pts[i].y,pts[i].z)};
 const hX=x1-.5,rY=2.95,sY=3.35,pT=fc.z0+1.5,wX=x1+.15;                                          // wX = ในผนังโรงงาน
 // ปั๊มน้ำ 2 ชุด ฝั่งซ้ายสุด: แกนปั๊มตามแนวเหนือ-ใต้ ด้านหน้าตัวปั๊ม (volute) หันไปทางโมดูลชิลเลอร์ มอเตอร์อยู่ด้านหลัง
 const pmM=M(0x2f62b8,{metalness:.4,roughness:.45}),pbM=M(0x3b4048,{metalness:.5,roughness:.5}),cZ=(r,l)=>new THREE.CylinderGeometry(r,r,l,14).rotateX(Math.PI/2);
 const pXs=[x0+1.7,x0+2.6],pz=z1-1.1,vZ=pz-.2,mY=1.3,xm=(pXs[0]+pXs[1])/2,zJ=gZ0+1.95,dX=uF+.3,dY=.9;
 pXs.forEach(px=>{mesh(Bx(.5,.12,1.1),pbM,px,.21,pz);                                           // ฐานปั๊ม
  mesh(cZ(.17,.5),pmM,px,.5,pz+.25);mesh(cZ(.12,.06),pbM,px,.5,pz+.53);                           // มอเตอร์ (ด้านหลัง)
  mesh(cZ(.22,.18),pmM,px,.5,vZ);                                                                  // ตัวปั๊ม (ด้านหน้า หันไปทางชิลเลอร์)
  run([V(px,.72,vZ),V(px,mY,vZ)],.07,stl);                                                         // ท่อดูดด้านบนปั๊ม
  run([V(px,.5,vZ-.09),V(px,.5,zJ)],.07,stl)});                                                    // ท่อส่งออกด้านหน้าปั๊ม -> ไปทางชิลเลอร์
 run([V(pXs[0],mY,vZ),V(pXs[1],mY,vZ)],.1,stl);                                                    // ท่อร่วมดูด
 // ท่อน้ำกลับจากโรงงาน -> ปั๊ม
 run([V(wX,rY,pT),V(hX,rY,pT),V(hX,rY,vZ),V(xm,rY,vZ),V(xm,mY,vZ)],.15,ipM);
 // ท่อจ่ายจากปั๊ม -> โมดูลชิลเลอร์แต่ละตัว
 run([V(pXs[0],.5,zJ),V(dX,.5,zJ),V(dX,dY,zJ),V(dX,dY,uZ[0])],.1,stl);
 uZ.forEach(uz=>run([V(dX,dY,uz),V(uF,dY,uz)],.07,stl));
 // ท่อน้ำเย็นออกจากโมดูล -> ท่อเมนส่งเข้าโรงงาน
 uZ.forEach(uz=>run([V(uF-.2,.15+uH,uz),V(uF-.2,sY,uz),V(hX,sY,uz)],.08,ipM));
 run([V(hX,sY,uZ[0]),V(hX,sY,pT),V(wX,sY,pT)],.15,ipM);
 label({name:'Chiller ทำความเย็น',w:CW,l:CL,h:rH,cz,lx:cx});zone('o_chiller',cx,rH/2,cz,CW+.4,rH,CL+.4)}
// ===== ระบบบำบัดน้ำเสีย + ห้องน้ำคลัง (ฝั่งตะวันตกของโกดัง ถัดจากชิลเลอร์ ตามแผนผังที่กำหนด) =====
// ชื่อบ่อ (พ.ย. 2026): โซน o_wt_final = บ่อ Final Sump · o_wt_sbr = บ่อเติมอากาศ SBR · o_wt_eq = บ่อปรับเสมอ (EQ Tank, ตำแหน่งบ่อหมักเดิม)
// 1 บ่อ Final Sump (เดิมเรียกบ่อ EQ) → 2 บ่อเติมอากาศ SBR → 3 บ่อกรองทราย/ลานตากตะกอน (2 ช่อง) → น้ำทิ้งไปบ่อพักน้ำทิ้ง (สระโรงอาหาร); ตะกอนส่วนเกิน → 4 บ่อหมักไม่ใช้อากาศ (ปิดทึบ)
// 5 ห้องน้ำคลัง: ห้องน้ำชายฝั่ง +Z (ฝั่งชิลเลอร์) ห้องน้ำหญิงฝั่ง -Z, หลังคาพื้นคอนกรีตแบบดาดฟ้า, ประตูหันเข้าหาโกดัง (ทิศ +X) เว้นทางเดิน 1.8 ม.
// บ่อ 1-4 วางตามพิกัดเดิม (ผนังโรงงานเดิม x = -12.5) แล้วเลื่อนทั้งชุดตามผนังโรงงานฝั่งชิลเลอร์ (OX) — ห้องน้ำคลังยึดตามผนังโกดัง ไม่เลื่อน
{const _w0=scene.children.length,G=.1,Bx=(a,b,c)=>new THREE.BoxGeometry(a,b,c),cw=M(0xc3c6c8,{roughness:.95}),cwT=M(0xaeb2b5,{roughness:.95}),
  stl=M(0xa3aab2,{metalness:.6,roughness:.4}),pvc=M(0x55606c,{roughness:.55}),bluP=M(0x2f62b8,{metalness:.3,roughness:.5});
 const pipe=(a,b,r,m)=>{const d=new THREE.Vector3().subVectors(b,a),o=mesh(new THREE.CylinderGeometry(r,r,d.length(),10),m,0,0,0);o.position.copy(a).addScaledVector(d,.5);o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.clone().normalize())};
 const run=(pts,r,m)=>{for(let i=0;i<pts.length-1;i++)pipe(pts[i],pts[i+1],r,m);for(let i=1;i<pts.length-1;i++)mesh(new THREE.SphereGeometry(r,10,8),m,pts[i].x,pts[i].y,pts[i].z)};
 // บ่อคอนกรีต: ผนังหนา t สูง hW เหนือพื้น + บัวขอบบน
 const tank=(x0,x1,z0,z1,hW,t=.2)=>{const cx=(x0+x1)/2,cz=(z0+z1)/2,W=x1-x0,L=z1-z0,y=G+hW/2;
  mesh(Bx(W,hW,t),cw,cx,y,z0+t/2);mesh(Bx(W,hW,t),cw,cx,y,z1-t/2);mesh(Bx(t,hW,L-2*t),cw,x0+t/2,y,cz);mesh(Bx(t,hW,L-2*t),cw,x1-t/2,y,cz);
  return {x0,x1,z0,z1,cx,cz,W,L,t,top:G+hW}};
 const surf=(T,col,dy,o={})=>mesh(Bx(T.W-2*T.t,.02,T.L-2*T.t),M(col,{roughness:.3,metalness:.05,...o}),T.cx,T.top-dy,T.cz,false);
 // ราวกันตกเหล็กชุบรอบบ่อเปิด (บนขอบบ่อ)
 const guard=T=>{const a=[[T.x0+.1,T.z0+.1],[T.x1-.1,T.z0+.1],[T.x1-.1,T.z1-.1],[T.x0+.1,T.z1-.1]];
  for(let k=0;k<4;k++){const p=a[k],q=a[(k+1)%4];for(const hy of[.5,1])rail(V(p[0],T.top+hy,p[1]),V(q[0],T.top+hy,q[1]));
   const n=Math.max(1,Math.round(Math.hypot(q[0]-p[0],q[1]-p[1])/1.5));for(let i=0;i<n;i++)mesh(new THREE.CylinderGeometry(.025,.025,1,6),stl,p[0]+(q[0]-p[0])*i/n,T.top+.5,p[1]+(q[1]-p[1])*i/n,false)}};
 // ป้ายสีน้ำเงินตัวหนังสือขาว (แบบเดียวกับป้ายห้องโรงงาน) s=+1 หันไป +X, s=-1 หันไป -X; post=true → ตั้งบนเสา 2 ต้น
 const sign=(th,en,x,y,z,s,maxW,post=false,bg='#1d4fb8',fg='#ffffff')=>{const cH=128,fT='bold 62px "Leelawadee UI", "Noto Sans Thai", Tahoma, sans-serif',fE='600 30px "Segoe UI", Arial, sans-serif';
  const mg=document.createElement('canvas').getContext('2d');mg.font=fT;const tw=mg.measureText(th).width;mg.font=fE;const ew=mg.measureText(en).width,cW=Math.ceil(Math.max(tw,ew)+70);
  let sh=.46,sw=sh*cW/cH;if(sw>maxW){sh*=maxW/sw;sw=maxW}
  const t=cv(cW,cH,(g,w,h)=>{g.fillStyle=bg;g.fillRect(0,0,w,h);g.strokeStyle=fg;g.lineWidth=5;g.strokeRect(9,9,w-18,h-18);g.fillStyle=fg;g.textAlign='center';g.textBaseline='middle';
   g.font=fT;g.fillText(th,w/2,52);g.font=fE;g.globalAlpha=.9;g.fillText(en,w/2,101)});t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;
  const pm=new THREE.MeshStandardMaterial({map:t,emissive:0xffffff,emissiveMap:t,emissiveIntensity:.18,roughness:.5});
  mesh(Bx(.04,sh+.06,sw+.06),M(0xb8bec6,{metalness:.6,roughness:.35}),x,y,z,false);mesh(new THREE.PlaneGeometry(sw,sh).rotateY(s*Math.PI/2),pm,x+s*.022,y,z,false);
  if(post)for(const d of[-1,1])mesh(Bx(.06,y,.06),stl,x-s*.05,y/2,z+d*(sw/2-.08))};

 // --- 1 บ่อ Final Sump ตามรูปจริง: ขอบบ่อปูนเตี้ย คลุมตาข่ายกรองแสงสีฟ้า ราวเหล็กชุบ 2 ด้าน
 //   ปั๊มหอยโข่งแบบดูดเอง (self-priming) 2 ชุด บนแท่นเหล็กข้างบ่อ (ฝั่งบ่อเติมอากาศ) มอเตอร์หันมาทางห้องน้ำ ท่อดูดลอดผนังบ่อ
 //   ท่อส่ง HDPE ดำตั้งขึ้น + ประตูน้ำพวงมาลัยแดง → ท่อร่วมด้านบน (หน้าแปลนปิดปลาย) → ลงพื้นเลียบผนังบ่อเติมอากาศ → ขึ้นบ่อเติมอากาศ
 const T1=tank(-17.5,-12.5,48.0,50.8,.6);surf(T1,0x4f4d40,.3);
 {const nt=cv(256,128,(g,w,h)=>{g.fillStyle='rgba(40,150,190,.78)';g.fillRect(0,0,w,h);g.strokeStyle='rgba(20,90,140,.9)';g.lineWidth=3;
   for(let x=0;x<=w;x+=w/4){g.beginPath();g.moveTo(x,0);g.lineTo(x,h);g.stroke()}for(let y=0;y<=h;y+=h/2){g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke()}
   g.strokeStyle='rgba(255,255,255,.12)';g.lineWidth=1;for(let x=0;x<w;x+=4){g.beginPath();g.moveTo(x,0);g.lineTo(x,h);g.stroke()}});
  mesh(new THREE.PlaneGeometry(T1.W-.1,T1.L-.1).rotateX(-Math.PI/2),new THREE.MeshStandardMaterial({map:nt,transparent:true,roughness:.7,side:THREE.DoubleSide,depthWrite:false}),T1.cx,T1.top+.04,T1.cz,false)}
 {const y=T1.top,p=[[T1.x1-.1,T1.z1-.1],[T1.x0+.1,T1.z1-.1],[T1.x0+.1,T1.z0+.1]];                       // ราว 2 ด้าน (ฝั่งชิลเลอร์ + ท้ายบ่อ)
  for(let k=0;k<2;k++){const a=p[k],b=p[k+1];for(const hy of[.55,1.05])rail(V(a[0],y+hy,a[1]),V(b[0],y+hy,b[1]));const n=Math.max(1,Math.round(Math.hypot(b[0]-a[0],b[1]-a[1])/1.5));
   for(let i=0;i<=n;i++)mesh(new THREE.CylinderGeometry(.025,.025,1.05,6),stl,a[0]+(b[0]-a[0])*i/n,y+.525,a[1]+(b[1]-a[1])*i/n,false)}}
 // แนวท่อทั้งหมดเดินด้านหลัง (ฝั่งตรงข้ามห้องน้ำ: นอกผนังด้าน x0 ของบ่อ) — XB = แนวท่อหลัง
 const T2top=G+5.0,XB=-17.9,hd=M(0x24272b,{roughness:.55}),fr=M(0x6d6f70,{metalness:.5,roughness:.6});
 // ปั๊มหอยโข่งดูดเอง 2 ชุด เรียงตามแนวยาวบ่อ EQ (ข้างผนังบ่อฝั่งบ่อเติมอากาศ) มอเตอร์หันไปทางห้องน้ำ
 {const pw=M(0xd4d7d6,{metalness:.35,roughness:.55}),mt=M(0xb9bec2,{metalness:.45,roughness:.45}),lb=M(0x9fd3e0,{roughness:.5}),gn=M(0x7fb59a,{roughness:.5}),
   vr=M(0xc8202a,{roughness:.5}),HY=1.78,pz=47.45,pumps=[-16.6,-15.0];
  mesh(Bx(3.0,.08,.9),fr,-15.55,G+.04,pz);for(const zz of[pz-.42,pz+.42])mesh(Bx(3.0,.12,.08),fr,-15.55,G+.1,zz);          // แท่นเหล็กฐานปั๊ม
  for(const px of pumps){
   mesh(Bx(.42,.42,.36),pw,px,G+.36,pz);mesh(Bx(.5,.06,.4),pw,px,G+.12,pz);                                                   // ตัวเรือนปั๊ม (ดูดเอง)
   mesh(new THREE.CylinderGeometry(.13,.13,.18,14).rotateZ(Math.PI/2),pw,px+.3,G+.36,pz);                                     // ฝาครอบเพลา
   mesh(new THREE.CylinderGeometry(.15,.15,.42,16).rotateZ(Math.PI/2),mt,px+.6,G+.32,pz);                                     // มอเตอร์
   for(let k=-3;k<=3;k++)mesh(new THREE.TorusGeometry(.152,.008,4,16).rotateY(Math.PI/2),mt,px+.6+k*.055,G+.32,pz,false);  // ครีบระบายความร้อน
   mesh(new THREE.CylinderGeometry(.12,.12,.04,14).rotateZ(Math.PI/2),M(0x3a3e43),px+.83,G+.32,pz,false);                      // ฝาพัดลมท้าย
   mesh(Bx(.14,.1,.14),mt,px+.58,G+.52,pz);mesh(Bx(.06,.05,.06),hd,px+.58,G+.6,pz,false);                                     // กล่องต่อสาย
   for(const dx of[-.15,.15])mesh(Bx(.08,.1,.3),fr,px+.6+dx,G+.12,pz);
   // ท่อดูด: ออกด้านข้างตัวปั๊ม ลอดผนังบ่อ EQ (สีฟ้า + ข้อต่อเขียว)
   run([V(px,G+.42,pz+.18),V(px,G+.42,T1.z0+.45)],.055,lb);mesh(new THREE.CylinderGeometry(.068,.068,.16,12).rotateX(Math.PI/2),gn,px,G+.42,T1.z0-.2,false);
   // ท่อส่ง HDPE ดำตั้งขึ้น + ข้อต่อยูเนียน + ประตูน้ำพวงมาลัยแดง + เช็ควาล์ว
   mesh(new THREE.CylinderGeometry(.06,.06,.08,10),M(0xa9adb1,{metalness:.7,roughness:.3}),px,G+.62,pz);
   run([V(px,G+.57,pz),V(px,HY,pz)],.06,hd);
   mesh(Bx(.16,.22,.16),hd,px,1.0,pz);mesh(new THREE.CylinderGeometry(.012,.012,.16,6).rotateX(Math.PI/2),fr,px,1.0,pz-.16,false);
   mesh(new THREE.TorusGeometry(.065,.013,6,14),vr,px,1.0,pz-.24);                                                            // พวงมาลัยหันออกทางเดิน
   mesh(Bx(.14,.16,.14),hd,px,1.32,pz)}                                                                                       // เช็ควาล์ว
  // ท่อร่วมด้านบน: หน้าแปลนปิดปลายฝั่งห้องน้ำ → วิ่งไปด้านหลัง → ลงแนวหลังเลียบผนังบ่อเติมอากาศ → ขึ้นลงบ่อเติมอากาศ
  const e=pumps[1];run([V(e+.18,HY,pz),V(e,HY,pz),V(pumps[0],HY,pz),V(XB,HY,pz),V(XB,HY,45.0),V(XB,T2top+.35,45.0),V(-17.0,T2top+.35,45.0),V(-17.0,T2top-.2,45.0)],.075,hd);
  mesh(new THREE.CylinderGeometry(.19,.19,.06,20).rotateZ(Math.PI/2),fr,e+.21,HY,pz);
  for(let k=0;k<8;k++){const a=k*Math.PI/4;mesh(new THREE.CylinderGeometry(.018,.018,.05,6).rotateZ(Math.PI/2),M(0x4a4d50),e+.25,HY+Math.cos(a)*.15,pz+Math.sin(a)*.15,false)}
  mesh(Bx(.1,HY-.075-G,.1),fr,XB,(HY-.075+G)/2,pz);mesh(Bx(.3,.03,.3),fr,XB,G+.015,pz);mesh(Bx(.22,.03,.14),fr,XB,HY-.09,pz)}   // เสารับท่อ: ตั้งตรงใต้ข้องอท่อพอดี + แผ่นฐาน + บ่ารับท่อ
 zone('o_wt_eqpump',-15.6,G+1,47.45,3.4,2.0,1.1);
 sign('บ่อ Final Sump','Final Sump',-12.25,1.45,49.4,1,2.4,true);
 zone('o_wt_final',T1.cx,G+.6,T1.cz,T1.W+.2,1.2,T1.L+.2);

 // --- 2 บ่อเติมอากาศ SBR (Aeration Tank) สูง 5 ม.: น้ำสลัดจ์สีน้ำตาล + ฟองอากาศ + ท่อลมเมน/ท่อลมลงบ่อ (แนวหลัง) + เครื่องเติมอากาศ (Blower) ด้านหลังบ่อ
 const T2=tank(-17.5,-12.5,38.4,45.4,5.0,.3);surf(T2,0x86784a,.3);guard(T2);
 {const fM=M(0xeeeadb,{roughness:1,transparent:true,opacity:.7}),rnd=(()=>{let s=7;return()=>(s=(s*16807)%2147483647)/2147483647})();
  for(let i=0;i<110;i++){const r=.07+rnd()*.14;mesh(new THREE.CylinderGeometry(r,r*.9,.03,10),fM,T2.x0+.45+rnd()*(T2.W-.9),T2.top-.28,T2.z0+.45+rnd()*(T2.L-.9),false)}}
 const hY=T2.top+.2,hX=T2.x0+.15,bZ=(T2.z1+T1.z0)/2;run([V(hX,hY,38.75),V(hX,hY,45.3)],.07,bluP);                      // ท่อลมเมน (ขอบบ่อด้านหลัง)
 for(let z=39.2;z<45;z+=1.15)run([V(hX,hY,z),V(hX+.55,hY,z),V(hX+.55,T2.top-.6,z)],.035,bluP);                 // ท่อลมลงหัวกระจายอากาศ
 // Blower: กึ่งกลางระหว่างบ่อ EQ กับบ่อเติมอากาศ ใต้ท่อส่งจากปั๊ม EQ (แนวหลัง XB) วางตามแนวท่อ
 mesh(Bx(1.1,.15,1.6),cwT,XB,G+.075,bZ-.15);mesh(Bx(.7,.75,.9),M(0x3d6fb3,{metalness:.35,roughness:.45}),XB,G+.53,bZ);
 mesh(new THREE.CylinderGeometry(.2,.2,.45,14).rotateX(Math.PI/2),M(0x6b7380,{metalness:.5,roughness:.4}),XB,G+.5,bZ-.65);
 run([V(XB,G+.9,bZ+.2),V(XB,G+1.15,bZ+.2),V(XB-.45,G+1.15,bZ+.2),V(XB-.45,G+1.15,45.3),V(XB-.45,hY,45.3),V(hX,hY,45.3)],.07,bluP);   // ท่อลมเยื้องออกจากแนวท่อดำ 0.45 ม.
 sign('บ่อเติมอากาศ SBR','SBR Aeration Tank',-12.25,1.45,40.5,1,2.0,true);
 {const lx=T2.x1+.28,lz=44.85;for(const d of[-.22,.22])mesh(Bx(.05,T2.top+1.1,.05),stl,lx,(T2.top+1.1)/2,lz+d);   // บันไดลิงขึ้นบ่อ
  for(let y=.4;y<T2.top+.9;y+=.3)mesh(new THREE.CylinderGeometry(.018,.018,.44,6).rotateX(Math.PI/2),stl,lx,y,lz,false)}
 // ตู้ควบคุมระบบบำบัดน้ำเสีย (WWTP CONTROL PANEL) ตามรูปจริง: ตู้เทาบนขาเหล็ก ติดผนังบ่อเติมอากาศด้านที่ติดบ่อ EQ หน้าตู้หันไปทางปั๊ม/บ่อ EQ
 //   หน้าต่างกรอบยางดำ, มิเตอร์ 2 ตัว, ไฟแสดงสถานะ + สวิตช์บิด, ตู้เล็กข้างตู้ (ซ้าย), ท่อร้อยสายเหลืองแนวตั้ง (ขวา) + แถบเหลืองโคนผนัง
 {const wz=T2.z1,px=-14.3,pW=1.15,pH=1.55,pD=.32,pY=.95+pH/2,ylC=M(0xf1c40f,{roughness:.5}),grC=M(0xc9cdcf,{metalness:.35,roughness:.5});
  const ft=cv(256,344,(g,w,h)=>{g.fillStyle='#c9cdcf';g.fillRect(0,0,w,h);g.fillStyle='#1d1f22';g.beginPath();g.roundRect?g.roundRect(16,16,w-32,h-40,22):g.rect(16,16,w-32,h-40);g.fill();
   g.fillStyle='#b9bfc4';g.beginPath();g.roundRect?g.roundRect(22,22,w-44,h-52,18):g.rect(22,22,w-44,h-52);g.fill();
   g.fillStyle='#2350b8';g.font='bold 15px "Segoe UI", Arial';g.textAlign='center';g.fillText('WWTP CONTROL PANEL',w/2,42);
   for(const x of[48,w-48]){g.fillStyle='#f4f4ef';g.fillRect(x-18,48,36,32);g.strokeStyle='#222';g.lineWidth=1.5;g.beginPath();g.arc(x,74,18,Math.PI*1.2,Math.PI*1.8);g.stroke();g.beginPath();g.moveTo(x,74);g.lineTo(x+10,58);g.stroke();
    g.fillStyle='#f2b233';g.fillRect(x-14,86,28,18);g.fillStyle='#b81d24';g.beginPath();g.arc(x,96,6,0,Math.PI*2);g.fill()}
   for(const [x,c] of[[104,'#e8323c'],[128,'#e8e4dc'],[152,'#3d6fe0']]){g.fillStyle=c;g.beginPath();g.arc(x,50,5,0,Math.PI*2);g.fill()}
   for(let r=0;r<2;r++)for(let c=0;c<4;c++){g.fillStyle='#f0a62a';g.beginPath();g.arc(98+c*20,70+r*16,5,0,Math.PI*2);g.fill()}
   const row=(y,cols)=>{for(let i=0;i<8;i++){const x=40+i*25.5;g.fillStyle=cols[i%cols.length];g.beginPath();g.arc(x,y,6,0,Math.PI*2);g.fill();g.strokeStyle='rgba(0,0,0,.35)';g.lineWidth=1;g.stroke()}};
   for(const y0 of[128,226]){row(y0,['#c62a2f']);row(y0+17,['#2e8a4d','#2e8a4d','#2e8a4d','#2e8a4d','#2e8a4d','#2e8a4d','#46e070','#2e8a4d']);row(y0+34,['#c62a2f']);row(y0+51,['#2e8a4d']);row(y0+68,['#1c1c1c']);
    g.fillStyle='#f4f4f4';for(let i=0;i<8;i++)g.fillRect(32+i*25.5,y0+80,16,5)}});
  for(const dx of[-1,1])for(const dz of[0,1])mesh(Bx(.05,.95,.05),grC,px+dx*(pW/2-.04),.95/2,wz+.1+dz*(pD-.04));                  // ขาตั้งเหล็ก
  for(const yy of[.3,.9])mesh(Bx(pW-.04,.04,pD),grC,px,yy,wz+.06+pD/2);
  mesh(Bx(pW,pH,pD),[grC,grC,grC,grC,M(0xffffff,{map:ft,roughness:.45}),grC],px,pY,wz+.06+pD/2);                             // ตัวตู้ (หน้าตู้ +Z)
  mesh(Bx(pW+.05,.03,pD+.05),grC,px,.95+pH+.015,wz+.06+pD/2);                                                                // หลังคาตู้
  mesh(Bx(.4,.48,.18),M(0xc3c1b4,{metalness:.25,roughness:.55}),px-pW/2-.38,1.7,wz+.1);                                    // ตู้เล็กข้างตู้
  mesh(Bx(.12,.14,.06),M(0xb4b6b8),px-pW/2-.38,2.1,wz+.04,false);
  mesh(Bx(T2.W,.3,.03),ylC,T2.cx,G+.45,wz+.015,false);                                                                        // แถบเหลืองโคนผนัง
  for(let k=0;k<6;k++){const xx=px+pW/2+.18+k*.075;run([V(xx,G+.6,wz+.05),V(xx,3.0-k*.02,wz+.05)],.022,ylC)}                  // ท่อร้อยสายเหลืองแนวตั้ง
  for(let k=0;k<5;k++)run([V(px-pW/2-.05,2.35+k*.07,wz+.05),V(px-pW/2-.75,2.35+k*.07,wz+.05)],.02,ylC);                    // ท่อร้อยสายแนวนอนเหนือตู้เล็ก
  mesh(Bx(T2.W-.4,.06,.08),M(0x9aa0a6,{metalness:.5,roughness:.45}),T2.cx,3.05,wz+.25,false);for(let k=0;k<4;k++)run([V(T2.x0+.2,3.12,wz+.18+k*.05),V(T2.x1-.2,3.12,wz+.18+k*.05)],.024,ylC);   // รางท่อร้อยสายด้านบน
  run([V(px+pW/2+.55,G+.6,wz+.05),V(px+pW/2+.55,G+.08,wz+.05),V(px+pW/2+.55,G+.08,47.0),V(-16.0,G+.08,47.0)],.025,ylC)}  // สายไฟไปปั๊ม (เดินบนพื้นหลังแท่นปั๊ม)
 zone('o_wwtp_panel',-14.55,1.4,T2.z1+.3,2.4,2.8,.8);
 zone('o_wt_sbr',T2.cx,(T2.top+1)/2,T2.cz,T2.W+.2,T2.top+1,T2.L+.2);

 // --- 3 บ่อกรองทราย / ลานตากตะกอน 2 ช่อง สูง 2 ม.: ชั้นทรายสีน้ำตาลอ่อน ช่องหนึ่งมีตะกอนแห้งแตกระแหง
 const T3a=tank(-17.5,-12.5,33.3,35.6,2.0),T3b=tank(-17.5,-12.5,31.0,33.3,2.0);
 surf(T3a,0xd8c08a,.5,{roughness:1});surf(T3b,0xd8c08a,.5,{roughness:1});
 {const ck=cv(256,128,(g,w,h)=>{g.fillStyle='#6b5a44';g.fillRect(0,0,w,h);let r=5;const R=()=>(r=(r*16807)%2147483647)/2147483647;   // ตะกอนแห้งแตกระแหง
   for(let i=0;i<260;i++){g.fillStyle=`rgba(${120+R()*40|0},${100+R()*30|0},${70+R()*25|0},.35)`;g.fillRect(R()*w,R()*h,4+R()*10,3+R()*8)}
   g.strokeStyle='#2e241a';g.lineWidth=1.6;for(let i=0;i<70;i++){let x=R()*w,y=R()*h;g.beginPath();g.moveTo(x,y);for(let k=0;k<4;k++){x+=(R()-.5)*34;y+=(R()-.5)*34;g.lineTo(x,y)}g.stroke()}});
  mesh(Bx(T3a.W-2*T3a.t,.02,T3a.L-2*T3a.t),new THREE.MeshStandardMaterial({map:ck,roughness:1}),T3a.cx,T3a.top-.49,T3a.cz,false);
  surf({...T3b,W:T3b.W*.45,cx:T3b.x0+T3b.W*.25},0x6f6a52,.47,{metalness:.2,roughness:.15})}                      // น้ำค้างบนชั้นทราย (ช่องกรอง)
 run([V(T3a.x0+.2,G+.25,31.6),V(T3a.x0-.3,G+.25,31.6)],.06,pvc);run([V(T3a.x0+.2,G+.25,34.9),V(T3a.x0-.3,G+.25,34.9)],.06,pvc);  // ท่อระบายน้ำใต้ชั้นทราย (ด้านหลัง)
 sign('บ่อกรองทราย / ลานตากตะกอน','Sand Filter / Sludge Drying Bed',-12.25,1.45,33.3,1,2.6,true);
 zone('o_wt_sand',(T3a.x0+T3a.x1)/2,(T3a.top+.2)/2,(T3b.z0+T3a.z1)/2,T3a.W+.2,T3a.top+.2,T3a.z1-T3b.z0+.2);

 // --- 4 บ่อปรับเสมอ (EQ Tank) — โมเดลบ่อปิดทึบ (ตำแหน่งบ่อหมักเดิม): ฝาคอนกรีต + ฝาท่อเหล็ก + ท่อระบายก๊าซคอห่าน + ป้ายเตือน
 const T4=tank(-17.3,-12.9,13.3,24.8,1.0,.25);
 mesh(Bx(T4.W+.1,.16,T4.L+.1),cwT,T4.cx,T4.top+.08,T4.cz);
 for(const zz of[15.6,19.05,22.5]){mesh(new THREE.CylinderGeometry(.36,.36,.04,20),M(0x3a3f45,{metalness:.6,roughness:.5}),T4.cx,T4.top+.18,zz);
  mesh(new THREE.TorusGeometry(.3,.015,6,20).rotateX(Math.PI/2),M(0x2a2e33),T4.cx,T4.top+.2,zz,false)}
 for(const zz of[14.3,23.8]){run([V(T4.x1-.6,T4.top+.16,zz),V(T4.x1-.6,T4.top+1.5,zz)],.06,pvc);
  mesh(new THREE.TorusGeometry(.14,.06,8,12,Math.PI),pvc,T4.x1-.6,T4.top+1.5,zz+.14).rotation.y=Math.PI/2;run([V(T4.x1-.6,T4.top+1.5,zz+.28),V(T4.x1-.6,T4.top+1.3,zz+.28)],.06,pvc)}
 sign('บ่อปรับเสมอ (EQ Tank)','Equalization Tank (EQ)',-12.55,1.45,20.6,1,2.6,true);
 sign('อันตราย! ก๊าซพิษ ห้ามเข้า','DANGER: TOXIC GAS (H₂S)',-12.55,1.45,17.4,1,2.2,true,'#f2c21b','#1b1b1b');
 zone('o_wt_eq',T4.cx,G+.65,T4.cz,T4.W+.2,1.3,T4.L+.2);

 // ท่อ: EQ → บ่อเติมอากาศ → บ่อกรองทราย, ตะกอนส่วนเกินจากบ่อเติมอากาศ → บ่อหมัก (ท่อวางบนพื้นริมบ่อ)
 run([V(-17.0,T2.top-.2,39.3),V(-17.0,T2.top+.35,39.3),V(XB,T2.top+.35,39.3),V(XB,T3a.top+.35,39.3),V(XB,T3a.top+.35,35.1),V(-17.0,T3a.top+.35,35.1),V(-17.0,T3a.top-.3,35.1)],.06,pvc);
 run([V(-16.6,T2.top-.2,38.75),V(-16.6,T2.top+.65,38.75),V(XB-.55,T2.top+.65,38.75),V(XB-.55,G+.15,38.75),V(XB-.55,G+.15,24.2),V(XB-.55,T4.top+.45,24.2),V(-16.7,T4.top+.45,24.2),V(-16.7,T4.top+.16,24.2)],.06,M(0x6b5a3c,{roughness:.6}));

 {const OX=FXW+12.5;for(let i=_w0;i<scene.children.length;i++)scene.children[i].position.x+=OX;for(const id of['o_wt_final','o_wt_eqpump','o_wwtp_panel','o_wt_sbr','o_wt_sand','o_wt_eq'])ZONES[id].x+=OX}

 // --- 5 ห้องน้ำคลัง: ผนังปูนทาสีครีม ฐานกระเบื้องเทา, หลังคาพื้นคอนกรีต (ดาดฟ้า) + ผนังกันตก, ประตูอะลูมิเนียม 2 บาน + ช่องระบายอากาศ, ป้ายชาย/หญิง
 const wx1=wh.cx-wh.ex/2-1.8,wx0=wx1-3.5,wz0=41.4,wz1=50.6,wH=3,wcx=(wx0+wx1)/2,wcz=(wz0+wz1)/2,wW=wx1-wx0,wL=wz1-wz0;
 mesh(Bx(wW,wH,wL),M(0xefe6d2,{roughness:.85}),wcx,G+wH/2,wcz);
 mesh(Bx(wW+.04,.5,wL+.04),M(0x9ea3a8,{roughness:.8}),wcx,G+.25,wcz,false);                                     // ฐานกระเบื้อง
 mesh(Bx(wW+.3,.18,wL+.3),cwT,wcx,G+wH+.09,wcz);                                                                 // พื้นดาดฟ้า (คอนกรีต)
 for(const [a,b,c,d] of[[wW+.3,.12,wcx,wz0-.09],[wW+.3,.12,wcx,wz1+.09]])mesh(Bx(a,.6,b),cw,c,G+wH+.48,d);           // ผนังกันตกรอบดาดฟ้า
 for(const xx of[wx0-.09,wx1+.09])mesh(Bx(.12,.6,wL+.06),cw,xx,G+wH+.48,wcz);
 run([V(wx0-.05,G+wH+.1,wz0+.3),V(wx0-.05,G+.1,wz0+.3)],.05,pvc);run([V(wx0-.05,G+wH+.1,wz1-.3),V(wx0-.05,G+.1,wz1-.3)],.05,pvc);   // ท่อระบายน้ำฝน
 const dM=M(0xc9ced4,{metalness:.55,roughness:.35}),dG=M(0x5b6672,{metalness:.4,roughness:.3}),lvM=M(0x3b4148,{roughness:.6});
 for(const [zz,th,en,ic] of[[48.6,'ห้องน้ำชาย','MEN','#2b6fd6'],[43.4,'ห้องน้ำหญิง','WOMEN','#e0508c']]){
  mesh(Bx(.06,2.15,1.0),dM,wx1+.03,G+1.08,zz);mesh(Bx(.02,.5,.5),dG,wx1+.065,G+1.6,zz);mesh(Bx(.04,.04,.14),M(0x30353b),wx1+.08,G+1.0,zz+.36);   // ประตู + ช่องกระจกฝ้า + มือจับ
  mesh(Bx(.9,.12,1.6),cwT,wx1+.45,G+.06,zz,false);                                                            // ชานหน้าประตู
  sign(th,en,wx1+.03,G+2.5,zz,1,1.6);
  const pt=cv(64,64,(g,w,h)=>{g.fillStyle=ic;g.fillRect(0,0,w,h);g.fillStyle='#fff';g.beginPath();g.arc(32,14,8,0,Math.PI*2);g.fill();
   if(en==='MEN')g.fillRect(24,25,16,30);else{g.beginPath();g.moveTo(32,24);g.lineTo(46,54);g.lineTo(18,54);g.closePath();g.fill()}});
  mesh(new THREE.PlaneGeometry(.32,.32).rotateY(Math.PI/2),new THREE.MeshStandardMaterial({map:pt,roughness:.5}),wx1+.07,G+1.6,zz-.75,false);   // รูปสัญลักษณ์ข้างประตู
  for(const d of[-1,1])mesh(Bx(.04,.3,.6),lvM,wx1+.02,G+2.5,zz+d*1.3,false)}                                    // ช่องลมระบายอากาศ (ซ้าย/ขวาของป้าย)
 for(let z=wz0+.8;z<wz1-.5;z+=1.6)mesh(Bx(.04,.35,.9),lvM,wx0-.02,G+2.5,z,false);                               // ช่องระบายอากาศด้านหลัง
 mesh(Bx(.06,.04,wL-.2),M(0xd9cfb8),wx1+.03,G+wH-.05,wcz,false);                                                // คิ้วใต้ดาดฟ้า
 zone('o_wh_wc',wcx,G+(wH+.7)/2,wcz,wW+.4,wH+.7,wL+.4)}
// cars (ตัวเทียบสเกล)
// ลานจอดรถข้างอาคาร 4: เว้น 2 ม. กว้าง 10 ม. ยาวเท่าอาคาร ช่องจอด 2 ช่องคั่นด้วยเกาะต้นไม้
// ขยายลานไปทางถนนจนชิดขอบถนน (กว้าง 10 → LW ม.) เพิ่มระยะห่างระหว่างรถคันหน้า-คันหลัง
const pb=B[3],lx0=pb.cx+pb.ex/2+2,bx=lx0,LW=+(rdX-rdW/2-.1-bx).toFixed(2),lc=lx0+LW/2;
mesh(new THREE.BoxGeometry(LW,.06,pb.ez),M(0x3c3f46,{roughness:1}),lc,.13,pb.cz,false);
const lnM=M(0xf2f2f2),cbM=M(0xc9cbd0),gsM=M(0x5a8f45),carC=[0xf2f2f2,0xc8ccd2,0x2b2e35,0xb3262d,0x2f5fa8,0x2f6b4a,0x8a8f98,0xe7e0d0];
const carShape=(pts,depth,bev)=>{const s=new THREE.Shape();pts.forEach((q,i)=>i?s.lineTo(q[0],q[1]):s.moveTo(q[0],q[1]));return new THREE.ExtrudeGeometry(s,bev?{depth,bevelEnabled:true,bevelThickness:.06,bevelSize:.06,bevelSegments:2}:{depth,bevelEnabled:false}).translate(0,0,-depth/2)};
const carBodyG=carShape([[-2.25,.3],[-2.25,.85],[-1.5,.95],[-.95,1.42],[.55,1.42],[1.25,.97],[2.2,.85],[2.3,.65],[2.3,.3]],1.8,true);
const carGlassG=carShape([[-1.4,.99],[-.92,1.38],[.5,1.38],[1.12,.99]],1.96,false);
const whG=new THREE.CylinderGeometry(.34,.34,.24,20).rotateX(Math.PI/2),hubG=new THREE.CylinderGeometry(.19,.19,.26,12).rotateX(Math.PI/2),lampG=new THREE.BoxGeometry(.06,.14,.34);
const glM=new THREE.MeshStandardMaterial({color:0x1b2733,metalness:.9,roughness:.08}),tyM=M(0x15171a,{roughness:.9}),hbM=M(0xb8bcc4,{metalness:.8,roughness:.3});
const hlM=new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xf2f6ff,emissiveIntensity:.6}),tlM=new THREE.MeshStandardMaterial({color:0xaa1111,emissive:0xcc1111,emissiveIntensity:.5});   // ไฟหน้ารถสีขาว / ไฟท้ายสีแดง
// รายละเอียดรถเก๋ง: กระจกมองข้าง, เส้นประตู, มือจับโครเมียม, เสากลาง, กระจังหน้า, กันชนล่าง, ป้ายทะเบียน, ล้อแม็ก 5 ก้าน, ซุ้มล้อ
const dkM=M(0x1a1d22,{roughness:.6}),chM=M(0xf2f4f7,{metalness:.5,roughness:.22}),plM=M(0xf4f4ee,{roughness:.5}),
 spkG=new THREE.BoxGeometry(.035,.15,.02),rimG=new THREE.CylinderGeometry(.22,.22,.02,20).rotateX(Math.PI/2),archG=new THREE.CylinderGeometry(.4,.4,.02,20,1,false,0,Math.PI).rotateX(Math.PI/2);
function addCar(color,x,z,ry=0,sc=1){const g=new THREE.Group(),add=(ge,m,px,py,pz,rz=0)=>{const o=new THREE.Mesh(ge,m);o.position.set(px,py,pz);o.rotation.z=rz;o.castShadow=true;o.receiveShadow=true;g.add(o);return o},bm=M(color,{metalness:.55,roughness:.28}),Bx=(a,b,c)=>new THREE.BoxGeometry(a,b,c);
 add(carBodyG,bm,0,0,0);add(carGlassG,glM,0,0,0);
 for(const sx of[-1.4,1.4])for(const sz of[-.86,.86]){const s=Math.sign(sz);add(whG,tyM,sx,.34,sz);add(rimG,hbM,sx,.34,sz+s*.125);add(hubG,dkM,sx,.34,sz*1.0);   // ล้อ + แม็ก
  for(let k=0;k<5;k++){const a=k*Math.PI*2/5;add(spkG,chM,sx+Math.sin(a)*.09,.34+Math.cos(a)*.09,sz+s*.138,-a)}add(archG,dkM,sx,.34,s*.985)}             // ก้านล้อ + ซุ้มล้อสีดำ
 for(const s of[-1,1]){const zs=s*.975;
  add(Bx(.14,.1,.16),bm,.62,1.02,s*1.04);add(Bx(.02,.08,.13),glM,.55,1.02,s*1.05);                                     // กระจกมองข้าง
  for(const dx of[-.35,.62])add(Bx(.012,.48,.012),dkM,dx,.68,zs);                                                       // เส้นประตู
  for(const dx of[.25,-.72])add(Bx(.15,.03,.02),chM,dx,.86,zs*1.005);                                                   // มือจับประตู
  add(Bx(4.3,.06,.012),dkM,0,.4,zs)}                                                                                    // คิ้วล่างข้างตัวรถ
 add(Bx(.07,.37,1.97),dkM,-.2,1.19,0);                                                                                 // เสากลาง (B-pillar)
 add(Bx(.04,.16,.92),dkM,2.37,.58,0);add(Bx(.03,.025,.92),chM,2.39,.66,0);                                            // กระจังหน้า + คิ้วโครเมียม
 add(Bx(.1,.12,1.8),dkM,2.33,.36,0);add(Bx(.1,.12,1.8),dkM,-2.28,.38,0);                                             // กันชนล่างหน้า/หลัง
 add(Bx(.02,.11,.34),plM,2.39,.47,0);add(Bx(.02,.11,.34),plM,-2.33,.56,0);                                             // ป้ายทะเบียน
 for(const sz of[-.62,.62]){add(lampG,hlM,2.36,.72,sz);add(lampG,tlM,-2.32,.7,sz*1.05)}
 g.position.set(x,.16,z);g.rotation.y=ry;g.scale.setScalar(sc);scene.add(g);return g}
// ป้ายทะเบียนไทยของรถ DENZA D9 (6ขฎ 3224 กรุงเทพมหานคร)
const plateTex=cv(340,150,(g,w,h)=>{g.fillStyle='#ffffff';g.fillRect(0,0,w,h);g.strokeStyle='#111';g.lineWidth=6;g.strokeRect(5,5,w-10,h-10);
 g.fillStyle='#111';g.textAlign='center';g.textBaseline='middle';g.font='bold 74px "Leelawadee UI", "Noto Sans Thai", Tahoma, sans-serif';g.fillText('6ขฎ 3224',w/2,58);
 g.font='bold 30px "Leelawadee UI", "Noto Sans Thai", Tahoma, sans-serif';g.fillText('กรุงเทพมหานคร',w/2,122)});
plateTex.wrapS=plateTex.wrapT=THREE.ClampToEdgeWrapping;
// รถ DENZA D9 — โมเดลที่ผู้ใช้สร้างเอง (src/lib/denzaD9Model.tsx): หน้ารถ +Z → หมุนให้หน้ารถไป +X (หันหน้าออก), ป้ายทะเบียนไทย, เงาสะท้อนจาก RoomEnvironment (สร้างครั้งเดียว ใช้เฉพาะวัสดุรถ)
let D9ENV=null;
function addDenza(x,z,ry=0){if(!D9ENV){const pm=new THREE.PMREMGenerator(renderer);D9ENV=pm.fromScene(new RoomEnvironment(),.04).texture;pm.dispose()}
 const car=createDenzaD9({plateTexture:plateTex,envMap:D9ENV,envScale:.35,envScaleMetal:.9});car.rotation.y=Math.PI/2;car.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true}});
 const g=new THREE.Group();g.add(car);g.position.set(x,.16,z);g.rotation.y=ry;scene.add(g);return g}
let lz=pb.z0+.5;
for(let gi=0;gi<8;gi++){
 if(gi===7){const tz=lz+2.5+1.25,yl=M(0xf2c218,{roughness:.5});                                              // บ่อเก็บน้ำใต้ดิน อาคาร 1, 4 (พื้นปูน + กรอบเส้นเหลือง)
  mesh(new THREE.BoxGeometry(LW,.08,2.5),M(0x9ea2a8,{roughness:1}),lc,.15,tz,false);
  for(const dz of[-1.15,1.15])mesh(new THREE.BoxGeometry(LW-.2,.02,.15),yl,lc,.2,tz+dz,false);
  for(const dx of[.15,LW-.15])mesh(new THREE.BoxGeometry(.15,.02,2.45),yl,bx+dx,.2,tz,false);
  for(const dx of[2.5,LW-2.5])mesh(new THREE.BoxGeometry(.7,.03,.7),M(0x4a4f57,{metalness:.5,roughness:.6}),bx+dx,.2,tz,false);   // ฝาบ่อ
  zone('o_tank14',lc,.5,tz,LW,1,2.5)}
 for(let k=0;k<2;k++)for(let j=0;j<2;j++){const n=(gi*2+k)*2+j;if(gi===7&&k===1)continue;                         // รถทุกคันจอดหันหน้าออก (หัวรถไปทางถนนโรงงาน)
  if(gi===0&&k===0&&j===1){addDenza(bx+LW-2.72,lz+1.25,0);continue}                                                   // Denza D9 ช่องแรกติดอาคาร 5 ฝั่งถนน
  if((n*7+3)%5!==0)addCar(carC[n%8],j?bx+LW-2.4:bx+2.3,lz+2.5*k+1.25,0,.93)}
 for(let k=0;k<=2;k++)mesh(new THREE.BoxGeometry(LW,.02,.12),lnM,lc,.17,lz+2.5*k,false);
 lz+=5;
 if(gi<7){mesh(new THREE.BoxGeometry(LW,.3,2),cbM,lc,.25,lz+1,false);mesh(new THREE.BoxGeometry(LW-.4,.34,1.6),gsM,lc,.27,lz+1,false);
  [2.5,LW-2.5].forEach((o,oi)=>{mesh(new THREE.CylinderGeometry(.18,.28,3.5,8),M(0x6b4a2e),bx+o,2,lz+1);mesh(new THREE.SphereGeometry(2.1,12,10),M((gi+oi)%2?0x3f7a3a:0x4f8f45),bx+o,5,lz+1).scale.y=1.1});lz+=2}
}
// ถนนเข้าโรงงานด้านขวา (ตะวันออก) กว้าง 6 ม. ยาวจากหัวโรงงานจนถึงถนนหน้าโรงงาน
const rdZ0=-17,rdZ1=MRZ-MRH,rdL=rdZ1-rdZ0,rdC=(rdZ0+rdZ1)/2;
mesh(new THREE.BoxGeometry(rdW,.06,rdL),M(0x3c3f46,{roughness:1}),rdX,.13,rdC,false);
for(const s of[-1,1])mesh(new THREE.BoxGeometry(.15,.02,rdL),lnM,rdX+s*(rdW/2-.3),.17,rdC,false);
for(let rz=rdZ0+3;rz<rdZ1-3;rz+=8)mesh(new THREE.BoxGeometry(.15,.02,3.5),M(0xf2d21b),rdX,.17,rz+1.75,false);
// ลานจอดมอเตอร์ไซค์ 2 หลัง (กว้าง 2.65 ยาว 18 ม. ห่างกัน 0.5 ม.) ขวาของถนน เริ่มจากขอบล่างโรงงาน
const mzf=fc.z0+fc.ez,mxs=rdX+rdW/2+1,mrT=grib.clone();mrT.needsUpdate=true;mrT.repeat.set(1,30);
const mrM=new THREE.MeshStandardMaterial({map:mrT,roughness:.4,metalness:.5}),mbM=M(0x2a2d33,{roughness:.6,metalness:.4}),mpost=M(0x555b66);
const mWh=new THREE.CylinderGeometry(.3,.3,.1,16).rotateX(Math.PI/2),mFork=new THREE.CylinderGeometry(.025,.025,.7,6),mBar=new THREE.CylinderGeometry(.02,.02,.6,6).rotateX(Math.PI/2),mTank=new THREE.SphereGeometry(.2,10,8);
const mFrame=new THREE.BoxGeometry(.9,.16,.2),mEng=new THREE.BoxGeometry(.3,.25,.2),mSeat=new THREE.BoxGeometry(.5,.1,.24),mTail=new THREE.BoxGeometry(.35,.12,.2),mLamp=new THREE.SphereGeometry(.09,8,6);
const bikeC=[0xcc2222,0x1d4ea0,0x222222,0xdddddd,0xe08a1a,0x2e7d4a,0x7a2bb0];
function addBike(color,x,z){const g=new THREE.Group(),pm=M(color,{metalness:.5,roughness:.3}),add=(ge,m,px,py,pz,rz,sx,sy,sz)=>{const o=new THREE.Mesh(ge,m);o.position.set(px,py,pz);if(rz)o.rotation.z=rz;if(sx)o.scale.set(sx,sy,sz);o.castShadow=true;g.add(o)};
 add(mWh,tyM,.62,.3,0);add(mWh,tyM,-.62,.3,0);add(mFrame,mbM,-.05,.5,0);add(mEng,hbM,0,.35,0);add(mTank,pm,.15,.72,0,0,1.4,.8,1);add(mSeat,mbM,-.3,.7,0);add(mTail,pm,-.62,.78,0,.15);add(mFork,hbM,.56,.6,0,.3);add(mBar,mbM,.5,.95,0);add(mLamp,hlM,.6,.85,0);
 g.position.set(x,.16,z);g.rotation.y=Math.PI;scene.add(g)}
for(let s=0;s<2;s++){const mcx=mxs+1.325,mzc=mzf-9-s*18.5;
 mesh(new THREE.BoxGeometry(2.65,.06,18),M(0xa5a8ae,{roughness:1}),mcx,.13,mzc,false);
 mesh(new THREE.BoxGeometry(3.05,.12,18.4),[pwm,pwm,mrM,mrM,pwm,pwm],mcx,2.6,mzc);
 for(let k=0;k<=6;k++)for(const o of[-1,1])mesh(new THREE.BoxGeometry(.1,2.4,.1),mpost,mcx+o*1.2,1.36,mzc-8.8+k*(17.6/6));
 for(let i=0;i<21;i++)if((i*5+s*3)%4!==0)addBike(bikeC[(i+s*3)%7],mcx,mzc-8.4+i*.84)}
// โรงจอดมอเตอร์ไซค์หลังที่ 3 ยาว 30 ม. เริ่มจากแนวขอบล่างโรงงาน ยาวลงมาทางใต้
{const mL=30,mcx3=mxs+1.325,mzc3=fc.z0+mL/2,rT=grib.clone();rT.needsUpdate=true;rT.repeat.set(1,50);
 const rM=new THREE.MeshStandardMaterial({map:rT,roughness:.4,metalness:.5});
 mesh(new THREE.BoxGeometry(2.65,.06,mL),M(0xa5a8ae,{roughness:1}),mcx3,.13,mzc3,false);
 mesh(new THREE.BoxGeometry(3.05,.12,mL+.4),[pwm,pwm,rM,rM,pwm,pwm],mcx3,2.6,mzc3);
 for(let k=0;k<=10;k++)for(const o of[-1,1])mesh(new THREE.BoxGeometry(.1,2.4,.1),mpost,mcx3+o*1.2,1.36,mzc3-14.8+k*(29.6/10));
 for(let i=0;i<35;i++)if((i*5+3)%4!==0)addBike(bikeC[(i+1)%7],mcx3,mzc3-mL/2+.6+i*.84)}
// ป้อม รปภ. มุมล่างขวาสุดหน้าโรงงาน (ตามรูปจริง): ป้อมปูนขาว หน้าต่างบานเลื่อนใหญ่ เคาน์เตอร์หินแกรนิตดำ, แผ่นหลังคาคอนกรีตยื่นคลุมลานข้างป้อม,
// ลานยกพื้นขอบทาสีแดง-ขาว, ชั้นวางของ เก้าอี้พลาสติกขาว พัดลม, ประตูเหล็กคนเดินสีเทาข้างทางรถ, เสาธงชาติ+ธงเหลือง, กระจกโค้งจราจร, ป้ายบนหลังคา + ไม้กั้นทางเข้า
{const n0=scene.children.length,gzz=TOTAL+10,Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d),wht=M(0xf2f2f0,{roughness:.8}),gry=M(0xcfd2d5,{roughness:.8}),gra=M(0x1c1f23,{metalness:.3,roughness:.2}),
  alu=M(0xc8cdd2,{metalness:.7,roughness:.3}),gls=new THREE.MeshStandardMaterial({color:0x7aa3bd,metalness:.5,roughness:.1,transparent:true,opacity:.5}),stl=M(0x7d858d,{metalness:.5,roughness:.45});
 const X0=26.7,X1=34.2,Z0=gzz-2.6,Z1=gzz+2.2,bx0=27.9,bx1=31.0,bz0=gzz-1.4,bz1=gzz+1.4,BH=2.6;
 mesh(Bx(X1-X0,.18,Z1-Z0),M(0xbfc2c6,{roughness:1}),(X0+X1)/2,.09,(Z0+Z1)/2);                                // ลานยกพื้น
 const curb=(x0,z0,x1,z1)=>{const L=Math.hypot(x1-x0,z1-z0),n=Math.max(1,Math.round(L/.6));for(let i=0;i<n;i++){const t0=i/n,t1=(i+1)/n,o=mesh(Bx(L/n,.22,.16),M(i%2?0xf1f1ef:0xc8262c,{roughness:.6}),x0+(x1-x0)*(t0+t1)/2,.11,z0+(z1-z0)*(t0+t1)/2,false);o.rotation.y=-Math.atan2(z1-z0,x1-x0)}};
 curb(X0,Z0,X1,Z0);curb(X1,Z0,X1,Z1-1.2);curb(X0,Z0,X0,Z1);
 // ตัวป้อม
 const bk=mesh(Bx(bx1-bx0,BH,bz1-bz0),wht,(bx0+bx1)/2,.18+BH/2,gzz);
 {const wx=(bx0+bx1)/2,wz=bz0-.03;mesh(Bx(2.3,1.25,.04),gls,wx,1.95,wz,false);
  for(const x of[-1.15,-.38,.38,1.15])mesh(Bx(.06,1.3,.08),alu,wx+x,1.95,wz);for(const y of[1.3,2.6])mesh(Bx(2.36,.06,.08),alu,wx,y,wz);
  mesh(Bx(2.6,.45,.35),gra,wx,1.05,bz0-.15);mesh(Bx(2.6,.05,.45),gra,wx,1.3,bz0-.2)}                          // เคาน์เตอร์แกรนิตดำ
 mesh(Bx(.04,2.0,.85),alu,bx1+.02,1.2,gzz-.6,false);mesh(Bx(.03,1.0,.7),gls,bx1+.05,1.65,gzz-.6,false);       // ประตูอะลูมิเนียมด้านข้าง
 // แผ่นหลังคาคอนกรีต (คลุมป้อม + ลานข้างป้อม) + ระแนงเหล็กบังแดด + โคมฟลูออเรสเซนต์ใต้หลังคา
 const rY=.18+BH;mesh(Bx(bx1-bx0+.7,.5,bz1-bz0+.9),gry,(bx0+bx1)/2,rY+.25,gzz-.1);
 mesh(Bx(X1-bx1-.2,.3,3.2),gry,(bx1+X1-.2)/2,rY+.15,gzz-.2);
 for(let k=0;k<4;k++)mesh(Bx(.08,.08,3.2),stl,X1-.3-k*.7,rY+.38,gzz-.2,false);mesh(Bx(X1-bx1-.2,.08,.08),stl,(bx1+X1-.2)/2,rY+.38,gzz-1.75,false);
 for(const x of[bx1+.9,X1-1.2])mesh(Bx(1.2,.06,.12),M(0xfffbe8,{emissive:0xfff3c8,emissiveIntensity:.4}),x,rY-.04,gzz-.6,false);
 // ลานข้างป้อม: ผนังหลังขาว, ชั้นวางเหล็ก, เก้าอี้พลาสติกขาว 2 ตัว, พัดลมตั้งพื้น
 mesh(Bx(X1-bx1,2.4,.15),wht,(bx1+X1)/2,1.38,bz1);mesh(Bx(.15,2.4,1.5),wht,X1-.08,1.38,bz1-.75);
 {const sx=bx1+1.0;for(const s2 of[-.45,.45])for(const z of[bz1-.15,bz1-.6])mesh(Bx(.04,1.9,.04),stl,sx+s2,1.13,z);for(const y of[.4,.9,1.4,1.9])mesh(Bx(.95,.03,.5),stl,sx,y,bz1-.38)
  mesh(Bx(.4,.3,.35),M(0xc8a070),sx-.2,.6,bz1-.38);mesh(Bx(.35,.25,.3),M(0xe8e8e8),sx+.2,1.55,bz1-.38)}
 const chair=(x,z)=>{const c=M(0xf6f6f4,{roughness:.5});mesh(Bx(.45,.04,.42),c,x,.62,z);for(const a of[-.19,.19])for(const b2 of[-.17,.17])mesh(new THREE.CylinderGeometry(.02,.025,.44,6),c,x+a,.4,z+b2);mesh(Bx(.45,.45,.04),c,x,.86,z+.2)};
 chair(bx1+1.2,gzz-1.0);chair(bx1+2.6,gzz-1.2);
 mesh(new THREE.CylinderGeometry(.02,.02,.9,6),stl,X1-1.2,.63,gzz);mesh(new THREE.CylinderGeometry(.3,.3,.08,16).rotateX(Math.PI/2),M(0x2b2f35),X1-1.2,1.1,gzz-.05);
 // กระจกโค้งจราจร (มุมหลังคา) + ป้ายบนหลังคา
 {const mx=bx0-.2,mz=bz0-.3;mesh(Bx(.05,.4,.05),stl,mx,rY-.05,mz);mesh(new THREE.TorusGeometry(.32,.05,8,20).rotateY(Math.PI/4),M(0xd8402e),mx-.1,rY-.45,mz-.1);
  mesh(new THREE.CircleGeometry(.3,20).rotateY(Math.PI/4+Math.PI),M(0xbcd0dc,{metalness:.9,roughness:.05}),mx-.11,rY-.45,mz-.11,false)}
 mesh(Bx(1.9,1.0,.06),M(0x253c78,{roughness:.6}),(bx0+bx1)/2+.6,rY+1.0,bz1-.2);for(const x of[-.6,.6])mesh(Bx(.05,.6,.05),stl,(bx0+bx1)/2+.6+x,rY+.55,bz1-.15);
 label({name:'ป้อม รปภ.',w:3.1,l:2.8,h:BH,cz:gzz,lx:(bx0+bx1)/2});
 // หมุนป้อมทั้งชุด 90° ให้ด้านยาว (หน้าต่าง/เคาน์เตอร์) หันไปทางถนนโรงงาน (ทิศ -X) แล้ววางชิดข้างทางรถ
 {const pcx=(X0+X1)/2,pcz=(Z0+Z1)/2,ncx=29.3,ncz=gzz,q=new THREE.Quaternion().setFromAxisAngle(V(0,1,0),Math.PI/2);
  for(let i=n0;i<scene.children.length;i++){const o=scene.children[i],dx=o.position.x-pcx,dz=o.position.z-pcz;o.position.x=ncx+dz;o.position.z=ncz-dx;o.quaternion.premultiply(q)}}
 // ไม้กั้นทางเข้า (เดิม)
 // ไม้กั้นทางเข้า: เสาไม้กั้นย้ายไปฝั่งซ้าย (ตรงข้ามป้อม) แขนยื่นไปทางป้อม
 {const hx=rdX-rdW/2-.3-RXS;mesh(Bx(.35,1.2,.35),M(0x6b7078),hx,.7,gzz-1.6);mesh(Bx(.45,.35,.5),M(0xf2c218,{roughness:.5}),hx,1.15,gzz-1.6);
  {const a=new THREE.Group();a.position.set(hx+.2,1.1,gzz-1.6);for(let i=0;i<8;i++){const o=new THREE.Mesh(Bx(.7,.12,.12),M(i%2?0xd22222:0xf2f2f2));o.position.x=.35+i*.7;o.castShadow=true;a.add(o)}scene.add(a);ANIMK.push(a);GATE.arm=a;GATE.z=gzz-1.6}}   // แขนไม้กั้นยกขึ้นเมื่อรถบรรทุกเข้า-ออก
 // เลื่อนป้อม รปภ. ทั้งชุดตามถนน
 for(let i=n0;i<scene.children.length;i++)scene.children[i].position.x+=RXS;
 zone('o_guard',29.3+RXS,1.6,gzz,5,3.4,7.6);
 // แนวหน้าป้อม (มองจากหน้าบริษัท ซ้าย→ขวา): ทางรถ | เสากำแพง (เสมอขอบสีแดงของลานป้อม) + เสาธงปักบนหัวเสา | ประตูเหล็กคนเดินสีเทา | กำแพงรั้ว — แนวเดียวกับกำแพงหน้าโรงงานฝั่งซ้าย
 {const zW=TOTAL+14.7,xa=rdX+rdW/2,H=1.8,wl=M(0xeeeeea,{roughness:.85}),cp=M(0xc9ccd0,{roughness:.7}),bs=M(0x2f5fb8,{roughness:.6}),gyM=M(0x7b858f,{metalness:.4,roughness:.5});
  const cX=29.3+RXS-(Z1-Z0)/2-.08,g0=cX+.175,g1=g0+1.55,fx=g0,fz=zW;                                         // cX = ผิวนอกขอบสีแดงฝั่งทางรถ, g0 = เสากำแพงต้นแรก (เสมอขอบแดง)
  mesh(new THREE.CylinderGeometry(.03,.045,4.0,8),M(0xc9ced6,{metalness:.6}),fx,2.6+2.0,fz);mesh(new THREE.SphereGeometry(.06,10,8),M(0xd9c46a,{metalness:.7,roughness:.3}),fx,6.65,fz,false);   // เสาธงบนหัวเสากำแพง
  const th=cv(300,200,(g,w,h)=>{let y=0;[['#a51931',1],['#f4f5f8',1],['#2d2a4a',2],['#f4f5f8',1],['#a51931',1]].forEach(q=>{const hh=h*q[1]/6;g.fillStyle=q[0];g.fillRect(0,y,w,hh+1);y+=hh})});
  mesh(new THREE.PlaneGeometry(1.2,.8),new THREE.MeshStandardMaterial({map:th,side:THREE.DoubleSide}),fx+.62,6.15,fz,false);                    // ธงชาติ
  mesh(new THREE.PlaneGeometry(1.0,.66),new THREE.MeshStandardMaterial({color:0xf2c218,side:THREE.DoubleSide,roughness:.8}),fx+.52,5.15,fz,false);   // ธงเหลือง
  for(const x of[g0,g1]){mesh(Bx(.35,2.5,.35),wl,x,1.25,zW);mesh(Bx(.45,.1,.45),cp,x,2.55,zW);mesh(Bx(.37,.35,.37),bs,x,.175,zW,false)}   // เสาประตู
  {const gc=(g0+g1)/2,gw=g1-g0-.4;mesh(Bx(gw,2.0,.05),gyM,gc,1.08,zW,false);for(let i=0;i<6;i++)mesh(Bx(.03,.8,.07),M(0x5f6870,{metalness:.5}),gc-gw/2+.15+i*(gw-.3)/5,1.6,zW,false);
   mesh(Bx(gw,.05,.08),M(0x5f6870,{metalness:.5}),gc,1.18,zW,false);mesh(Bx(.04,.04,.14),M(0x2b2f35),gc+gw/2-.12,1.05,zW+.05,false)}           // ประตูเหล็กคนเดินสีเทา
  const w0=g1+.18,xe=xa+8.6;mesh(Bx(xe-w0,H,.22),wl,(w0+xe)/2,H/2,zW);mesh(Bx(xe-w0,.08,.32),cp,(w0+xe)/2,H+.04,zW,false);mesh(Bx(xe-w0+.01,.35,.24),bs,(w0+xe)/2,.175,zW,false);   // กำแพง + ทับหลัง + ฐานน้ำเงิน
  for(let x=w0+3;x<xe-.5;x+=3)mesh(Bx(.4,H+.15,.4),wl,x,(H+.15)/2,zW);mesh(Bx(.4,H+.15,.4),wl,xe,(H+.15)/2,zW)}                                  // เสากำแพง
 }
// โรงจอดรถหน้าอาคาร 1 (กว้าง 6 × ยาว 22 × สูง 3 ม. มุงหลังคา)
{const sx0=B[4].cx,sz0=B[4].z0+B[4].ez+8.5+3,                                         // ขอบโรงจอดห่างหน้าอาคาร 1 = 8.5 ม.
 shT=cv(16,16,(g,w,h)=>{for(let j=0;j<h;j++){g.fillStyle=j<8?'#d9dce1':'#bcc1c8';g.fillRect(0,j,w,1)}});shT.repeat.set(1,10);
 const shM=new THREE.MeshStandardMaterial({map:shT,roughness:.4,metalness:.5}),shS=M(0xdfe2e6);
 mesh(new THREE.BoxGeometry(22,.06,6),M(0x9a9da3,{roughness:1}),sx0,.13,sz0,false);
 mesh(new THREE.BoxGeometry(22.4,.14,6.4),[shS,shS,shM,shM,shS,shS],sx0,3.07,sz0);
 for(let k=0;k<5;k++)for(const o of[-1,1])mesh(new THREE.BoxGeometry(.14,3,.14),M(0x6b7078),sx0-10.9+k*5.45,1.6,sz0+o*2.9);
 for(let i=0;i<8;i++)if((i*3+1)%4!==0)addCar(carC[i%8],sx0-9.1+i*2.6,sz0,-Math.PI/2);                         // หันหน้าออก (ไปทางถนนหน้าโรงงาน)
 label({name:'โรงจอดรถ',w:6,l:22,h:3,cz:sz0,lx:sx0})}
// ศาลพระภูมิ ข้างโรงจอดรถหน้าอาคาร 1 ฝั่งป้อม รปภ. (ตามรูปจริง): ลานยกพื้นปูกระเบื้องสีแดงเลือดหมู, เสาศาลปูนขาวฐานย่อมุม หัวเสาบานแดง-ทอง,
// แท่นศาลขาวขอบแดงทอง + ไฟประดับรอบแท่น, เรือนศาลขาวลายแดงทอง หลังคาซ้อนชั้น ยอดเจดีย์ทอง, พวงมาลัยดาวเรือง, โต๊ะเครื่องเซ่นขาตั้งแดง,
// รูปปั้นช้าง/ม้าลายขาว, ต้นจันทน์ผาและดอกไม้สีเหลืองด้านหลัง — ศาลหันหน้าเข้าหาอาคาร 1 (ทิศ -Z)
const SHRINE_X=13.6;                                                                    // แนวศาลพระภูมิ (น้ำพุหน้าอาคาร 1 อยู่แนวเดียวกัน)
{const Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d),cs=B[4].z0+B[4].ez+8.5+3,sx=SHRINE_X,sz=cs+.6,P=.4;
 const wh=M(0xf4f2ec,{roughness:.7}),red=M(0xb5313a,{roughness:.55}),gold=M(0xd9a628,{metalness:.7,roughness:.35}),org=M(0xf08a12,{roughness:.9});
 const tT=cv(64,64,(g,w,h)=>{g.fillStyle='#8e3a44';g.fillRect(0,0,w,h);g.strokeStyle='#d9c9c4';g.lineWidth=2;g.strokeRect(0,0,w,h)});tT.repeat.set(3.4/.3,3.0/.3);
 const tile=M(0xffffff,{map:tT,roughness:.45});
 mesh(Bx(3.4,P,3.0),[tile,tile,tile,tile,tile,tile],sx,P/2,sz);                                           // ลานยกพื้นกระเบื้อง
 // เสาศาล
 const px=sx+.4,pz=sz+.4;
 mesh(Bx(.95,.25,.95),wh,px,P+.125,pz);mesh(Bx(.78,.2,.78),wh,px,P+.35,pz);mesh(Bx(.5,1.0,.5),wh,px,P+.95,pz);
 {const c=mesh(new THREE.CylinderGeometry(.62,.3,.6,4),red,px,P+1.75,pz);c.rotation.y=Math.PI/4}
 for(const [a,b] of[[1,0],[-1,0],[0,1],[0,-1]])mesh(Bx(a?.03:.35,.45,a?.35:.03),gold,px+a*.33,P+1.72,pz+b*.33,false);  // ลายทองที่หัวเสา
 mesh(Bx(.4,.6,.03),M(0x2f7d4a,{roughness:.8}),px,P+1.3,pz-.27,false);                                   // ผ้าแพรผูกเสา
 const dy=P+2.05;mesh(Bx(1.8,.12,1.8),wh,px,dy,pz);mesh(Bx(1.84,.07,1.84),red,px,dy-.09,pz,false);
 // ไฟประดับรอบแท่น
 const bulb=new THREE.MeshStandardMaterial({color:0xfff6d8,emissive:0xffe9a8,emissiveIntensity:.6,roughness:.2});
 for(let i=0;i<24;i++){const t=i/24*4,sd=t|0,f=t-sd,h=.9,[x,z]=[[-h+2*h*f,-h],[h,-h+2*h*f],[h-2*h*f,h],[-h,h-2*h*f]][sd];mesh(new THREE.SphereGeometry(.045,8,6),bulb,px+x,dy-.2,pz+z,false)}
 // เรือนศาล
 const hy=dy+.06;mesh(Bx(.95,.1,.95),gold,px,hy+.05,pz);
 mesh(Bx(.7,.7,.7),wh,px,hy+.45,pz);
 for(const a of[-1,1])for(const b of[-1,1])mesh(new THREE.CylinderGeometry(.04,.04,.75,8),red,px+a*.38,hy+.47,pz+b*.38);
 mesh(Bx(.3,.45,.03),M(0x3a2a22),px,hy+.4,pz-.36,false);                                               // ช่องประตูเรือน
 for(const [r,h,y,m] of[[.72,.35,hy+.97,red],[.55,.32,hy+1.2,wh],[.4,.3,hy+1.42,red]]){const c=mesh(new THREE.ConeGeometry(r,h,4),m,px,y,pz);c.rotation.y=Math.PI/4}
 for(const a of[-1,1]){const g=mesh(new THREE.ConeGeometry(.08,.35,4),gold,px+a*.5,hy+1.05,pz-.0);g.rotation.z=a*.5}   // ช่อฟ้า
 mesh(new THREE.CylinderGeometry(.1,.16,.25,10),gold,px,hy+1.65,pz);
 mesh(new THREE.TorusGeometry(.17,.06,8,16).rotateX(Math.PI/2),org,px,hy+1.62,pz);                       // พวงมาลัยดาวเรืองรอบยอด
 mesh(new THREE.ConeGeometry(.11,.65,10),gold,px,hy+2.08,pz);
 // เจดีย์จำลองเล็ก + พวงมาลัยดาวเรืองที่ขอบแท่นด้านหน้า
 for(const a of[-.7,-.25,.7])mesh(new THREE.ConeGeometry(.06,.25,8),gold,px+a,dy+.19,pz-.7);
 for(const a of[-.1,.25,.6]){mesh(new THREE.TorusGeometry(.12,.05,6,12).rotateX(Math.PI/2),org,px+a,dy+.1,pz-.72,false);mesh(Bx(.04,.45,.04),org,px+a,dy-.3,pz-.86,false)}
 // โต๊ะเครื่องเซ่น (หน้าศาล ด้านขวาเมื่อมองจากหน้าศาล)
 const tx=sx-.55,tz=sz-.55;
 mesh(Bx(.6,.15,.6),wh,tx,P+.075,tz);mesh(Bx(.42,.75,.42),red,tx,P+.52,tz);
 {const c=mesh(new THREE.CylinderGeometry(.45,.24,.3,4),red,tx,P+1.04,tz);c.rotation.y=Math.PI/4}
 mesh(Bx(.95,.06,.85),M(0xeeeeec,{roughness:.3}),tx,P+1.22,tz);
 mesh(new THREE.CylinderGeometry(.11,.09,.17,14),M(0xf2f4f8),tx+.1,P+1.34,tz,false);                  // กระถางธูป
 mesh(new THREE.CylinderGeometry(.13,.05,.12,12),gold,tx-.25,P+1.32,tz,false);                         // พานทอง
 // รูปปั้นช้าง/ม้า บนลาน
 const ele=(x,z,sc,m)=>{mesh(Bx(.5*sc,.32*sc,.28*sc),m,x,P+.28*sc,z);mesh(Bx(.2*sc,.24*sc,.22*sc),m,x,P+.42*sc,z-.24*sc);mesh(Bx(.06*sc,.3*sc,.06*sc),m,x,P+.24*sc,z-.36*sc);
  for(const a of[-1,1])for(const b of[-1,1])mesh(Bx(.08*sc,.16*sc,.08*sc),m,x+a*.15*sc,P+.08*sc,z+b*.1*sc,false)};
 const hrs=(x,z)=>{const m=M(0xf6f6f2,{roughness:.5});mesh(Bx(.14,.16,.38),m,x,P+.32,z);mesh(Bx(.1,.22,.12),m,x,P+.47,z-.2);for(const a of[-1,1])for(const b of[-1,1])mesh(Bx(.04,.24,.04),m,x+a*.05,P+.12,z+b*.14,false);mesh(Bx(.15,.03,.18),red,x,P+.41,z,false)};
 const eG=M(0x8c8a86,{roughness:.6}),eW=M(0xe6e3dc,{roughness:.6}),eB=M(0x5d4636,{roughness:.6});
 ele(sx+.2,sz-1.15,1.6,eW);ele(sx+.85,sz-1.1,1.0,eG);ele(sx+1.3,sz-1.05,1.0,eB);ele(sx-1.2,sz-.9,1.5,eW);ele(sx-1.35,sz-1.25,.6,eB);
 hrs(sx-.45,sz-1.15);hrs(sx-.85,sz-1.1);
 // ต้นจันทน์ผาและดอกไม้สีเหลืองด้านหลังศาล
 const trk=M(0x7b6a55,{roughness:1}),lf=M(0x4f8a3a,{roughness:.9}),yl=M(0xe8c21a,{roughness:.9}),bsh=M(0x5f8f40,{roughness:1});
 for(const [x,z,h] of[[sx-1.4,sz+1.9,5.2],[sx+.1,sz+2.1,6.4],[sx+1.6,sz+1.8,5.6],[sx+2.2,sz+.2,4.6]]){mesh(new THREE.CylinderGeometry(.06,.09,h,8),trk,x,h/2,z);
  for(let k=0;k<5;k++){const a=k/5*Math.PI*2,c=mesh(new THREE.ConeGeometry(.12,1.1,6),lf,x+Math.cos(a)*.35,h-.1,z+Math.sin(a)*.35);c.rotation.set(Math.sin(a)*1.0,0,-Math.cos(a)*1.0)}
  mesh(new THREE.SphereGeometry(.3,8,6),lf,x,h+.1,z)}
 for(let i=0;i<9;i++){const x=sx-1.9+i*.5,z=sz+1.75+(i%2)*.25;mesh(new THREE.SphereGeometry(.38,8,6),bsh,x,.35,z);for(let k=0;k<3;k++)mesh(new THREE.SphereGeometry(.06,6,4),yl,x+(k-1)*.2,.72,z-.15+k*.1,false)}
 label({name:'ศาลพระภูมิ',w:3.4,l:3.0,h:4.7,cz:sz,lx:sx})}
// ===== มิเตอร์น้ำประปา (ท่อรูปตัว C คว่ำ ∩ ต่อเข้าโรงงาน) + เสาไฟหน้าโรงงานพร้อมมิเตอร์ไฟฟ้า — ขยายใหญ่กว่าจริง (×1.6) ให้มองเห็นชัด
// มิเตอร์น้ำสีน้ำเงิน / มิเตอร์ไฟสีเหลือง + สัญลักษณ์หยดน้ำ/สายฟ้าลอยเหนือจุดติดตั้ง
let icon;   // สร้างไอคอนลอย + ป้ายตัวเลข (ใช้ทั้งมิเตอร์และหม้อแปลง)
{const SC=1.6,SW=1.2,zM=TOTAL+15.2,zW=TOTAL+10,xP=32+RXS,Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d),Cy=(a,b,h,n=16)=>new THREE.CylinderGeometry(a,b,h,n);
 // สัญลักษณ์ลอยเหนือจุดติดตั้ง: หยดน้ำ (น้ำเงิน) / สายฟ้า (เหลือง) — ป้ายกลมพื้นขาว ขอบสี
 // สัญลักษณ์แบบล้ำ ๆ: ป้ายหกเหลี่ยมกระจกสีเข้ม ขอบนีออนเรืองแสง + สัญลักษณ์เรืองแสง (หยดน้ำ/สายฟ้า), ก้านแสง และเงาทอดบนพื้น
 icon=(kind,x,y,z,sz,y0=.1,key=kind==='drop'?'water':'power',top=false)=>{const F=kind==='flow',WW=kind==='ww',WL=kind==='wwlevel',LV=kind==='level'||WL,X=ICON_PAL[kind],
  neon=X?X[0]:WW||WL?'#7c9a2e':kind==='bolt'?'#f6b73c':kind==='level'?'#2ec4b6':F?'#8b5cf6':'#4aa8f0',deep=X?X[1]:WW||WL?'#56701a':kind==='bolt'?'#e08e0b':kind==='level'?'#139e92':F?'#6d28d9':'#2b7fd4',
  lite=X?X[2]:WW||WL?'#d9e8b0':kind==='bolt'?'#ffdc85':F?'#ddd6fe':'#94d3ff',AL={on:false},                                     // flow = ความเร็วการไหล (ม่วง), AL = สถานะแจ้งเตือน
  // ไอคอนแบบมินิมอลน่ารัก: หมุดวงกลมสีพาสเทลขอบขาว + สัญลักษณ์สีขาว (หยดน้ำ/สายฟ้า) หรือระดับน้ำในวงกลม + หน้ายิ้มแก้มชมพู + หางชี้ลงหาอุปกรณ์
  lvl={p:.5},draw=(g,w,h)=>paintIcon(g,w,h,kind,AL,lvl),t=cv(256,256,draw);
  const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:t,transparent:true,depthWrite:false}));sp.position.set(x,y,z);sp.scale.set(sz,sz,1);sp.renderOrder=5;sp.userData={sz,y0:y,sh:null,lb:null,top,pickId:ICONID[key]||null,isIcon:true,key};scene.add(sp);ICONS.push(sp);
  {const hg=cv(128,128,(g,w,h)=>{const r=g.createRadialGradient(64,64,10,64,64,64);r.addColorStop(0,'rgba(255,255,255,.95)');r.addColorStop(.55,'rgba(255,255,255,.55)');r.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=r;g.fillRect(0,0,w,h)}),
   ha=new THREE.Sprite(new THREE.SpriteMaterial({map:hg,transparent:true,depthWrite:false}));ha.renderOrder=4;ha.visible=false;scene.add(ha);sp.userData.halo=ha}   // แสงกะพริบรอบไอคอนเมื่อ alarm (สีตามความรุนแรง — ตั้งใน loop)
  {const lb=new THREE.Sprite(new THREE.SpriteMaterial({transparent:true,depthWrite:false}));lb.renderOrder=6;lb.userData={side:kind==='drop'?-1:1,ar:4,pickId:ICONID[key]||null};scene.add(lb);sp.userData.lb=lb;   // ป้ายตัวเลข (ขนาดกรอบพอดีข้อความ)
   const rd=()=>{const g=t.image.getContext('2d');g.clearRect(0,0,256,256);draw(g,256,256);t.needsUpdate=true};
   METERS[key]={c:null,tx:null,lb,neon,al:AL,rd,last:'',unit:kind==='drop'?'m³':LV?'%':F?'m/s':WW?'':'kWh',
    lv:LV?p=>{lvl.p=p;rd()}:null}}   // ไอคอนระดับน้ำ: ความสูงน้ำตามค่า %
  {const st=new THREE.MeshBasicMaterial({color:deep}),m=mesh(new THREE.CylinderGeometry(.03,.03,y-sz/2-y0,10),st,x,(y-sz/2+y0)/2,z,false),   // เส้นชี้สีทึบจากหางไอคอนลงถึงอุปกรณ์
   d=mesh(new THREE.SphereGeometry(.08,14,10),st,x,y0,z,false),rg=mesh(new THREE.TorusGeometry(.13,.024,8,28).rotateX(Math.PI/2),new THREE.MeshBasicMaterial({color:0xffffff}),x,y0,z,false);   // จุด + วงแหวนที่ปลายเส้น
   for(const o of[m,d,rg]){ICONX.push(o);ANIMK.push(o)}sp.userData.st=[m,d,rg]}   // ก้านแสง
  if(top)return sp;
  const sh=cv(128,128,(g,w,h)=>{const r=g.createRadialGradient(64,64,0,64,64,64);r.addColorStop(0,'rgba(0,0,0,.45)');r.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=r;g.fillRect(0,0,w,h)});
  const sm=mesh(new THREE.PlaneGeometry(sz*1.1,sz*1.1).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({map:sh,transparent:true,depthWrite:false}),x+.25,.16,z+.25,false);sm.renderOrder=1;sp.userData.sh=sm;ICONX.push(sm);ANIMK.push(sm);return sp};   // เงาทอดบนพื้น
 // --- มิเตอร์น้ำ
 {const x=xP+.45,g=new THREE.Group(),pb=M(0x1f5fd0,{roughness:.35,metalness:.2}),ss=M(0xc9ced3,{metalness:.75,roughness:.3}),blk=M(0x1b1d20);
  const add=(geo,m,px,py,pz,rx=0,rz=0)=>{const o=new THREE.Mesh(geo,m);o.position.set(px,py,pz);o.rotation.set(rx,0,rz);o.castShadow=true;o.receiveShadow=true;g.add(o);return o};
  // ท่อรูปตัว C คว่ำ (∩): ขาท่อโผล่จากพื้น 2 ข้าง + ท่อบนแนวนอน มิเตอร์อยู่กลางท่อบน, ท่อฝั่งหนึ่งมุดดินต่อเข้าโรงงาน
  const r=.07,span=1.1,yT=.95,PI2=Math.PI/2;
  add(Bx(.6,.1,span+.6),M(0xbfc2c6,{roughness:.95}),0,.05,0);                                          // แท่นปูน
  for(const s2 of[-1,1]){add(Cy(r,r,yT-.1),pb,0,.1+(yT-.1)/2,s2*span/2);add(Cy(r*1.5,r*1.5,.05),ss,0,.12,s2*span/2);
   add(new THREE.SphereGeometry(r*1.15,12,10),pb,0,yT,s2*span/2)}                                        // ขาท่อ + ข้องอ
  add(Cy(r,r,span),pb,0,yT,0,PI2);                                                                        // ท่อบน
  add(Cy(.17,.17,.26,20),pb,0,yT,0,PI2);                                                                  // ตัวมิเตอร์
  add(Cy(.12,.12,.12,16),pb,0,yT+.14,0);add(Cy(.135,.135,.03,20),M(0xeef3f8,{roughness:.15}),0,yT+.21,0);add(Cy(.14,.14,.015,20),blk,0,yT+.23,0);   // หน้าปัด
  for(const s2 of[-1,1])add(Cy(.11,.11,.035,16),ss,0,yT,s2*.16,PI2);                                     // หน้าแปลน
  add(Cy(.04,.04,.12,8),M(0xc81e1e),0,yT+.1,-.36);add(Bx(.22,.03,.05),M(0xc81e1e),0,yT+.17,-.36);         // วาล์วแดง
  add(Cy(r,r,1.4),pb,0,.1,span/2+.7,PI2);                                                                // ท่อมุดดินต่อเข้าโรงงาน
  g.scale.setScalar(SW);g.position.set(x,.13,zW);g.rotation.y=0;scene.add(g);                       // ติดหลังป้อม รปภ. (ด้านตะวันออก)
  icon('drop',x,3.2,zW,1.1,1.45);zone('o_wmeter',x,.9,zW,1.2,1.8,2.0)}
 // --- เสาไฟฟ้าหน้าโรงงาน + มิเตอร์ไฟฟ้า
 {const x=xP,pH=12.7,ylw=M(0xf2c218,{roughness:.4,metalness:.2}),blk=M(0x1b1d20,{roughness:.6});
  const g=new THREE.Group(),add=(geo,m,px,py,pz)=>{const o=new THREE.Mesh(geo,m);o.position.set(px,py,pz);o.castShadow=true;g.add(o);return o};
  add(Bx(.42,.6,.22),ylw,0,0,0);                                                                       // ตู้มิเตอร์
  add(Bx(.3,.22,.02),M(0xeef3f8,{roughness:.15,transparent:true,opacity:.85}),0,.1,.12);               // กระจกหน้า
  add(Bx(.22,.06,.025),blk,0,.12,.125);add(Cy(.05,.05,.02),M(0x1b1d20),0,-.12,.125).rotation.x=Math.PI/2;
  add(Bx(.46,.04,.26),ylw,0,.32,0);                                                                    // หลังคาตู้
  g.scale.setScalar(SC);g.position.set(x,2.3,zM+.4);scene.add(g);

  icon('bolt',x,4.4,zM+.55,1.1,3.05);zone('o_emeter',x,2.4,zM+.4,1.4,2.2,1.2)}}
// ===== กำแพงรั้วหน้าโรงงาน + เสาประตูฝั่งซ้ายทางเข้า (ตรงข้ามป้อม รปภ.) =====
{const zW=TOTAL+14.7,xR=rdX-rdW/2-.35,xL=-38,H=1.8,Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d),wl=M(0xeeeeea,{roughness:.85}),cap=M(0xc9ccd0,{roughness:.7}),bs=M(0x2f5fb8,{roughness:.6});
 const sX1=xR-.65,sX0=sX1-7.2,wE=sX0;                                                                  // ช่วงป้ายหินแกรนิตชื่อบริษัท (ติดเสาประตู) — กำแพงสิ้นสุดที่ขอบป้าย
 WALL0.zW=zW;WALL0.wE=wE;   // กำแพงหน้า (ช่วงซ้ายของป้าย) สร้างใน buildWall() ด้านล่าง — ปรับได้ในเครื่องมือจัดวาง
 // ป้ายชื่อบริษัทหินแกรนิตดำ (ตามรูปจริง): ผนังหินดำขอบบนขาว ตัวอักษรสแตนเลส "บริษัท โปลิฟาร์ม จำกัด / POLIPHARM CO., LTD. / 109 หมู่ 2"
 //   หันออกถนนหลัก + พุ่มไม้ตัดแต่งเตี้ยหน้าป้าย บนแนวหญ้าริมรั้ว
 {const L=sX1-sX0,cx=(sX0+sX1)/2,SH=2.0,sz=zW+.02,gr=cv(512,128,(g,w,h)=>{g.fillStyle='#2c2e31';g.fillRect(0,0,w,h);for(let i=0;i<2600;i++){const v=40+Math.random()*50|0;g.fillStyle=`rgba(${v},${v+2},${v+5},.55)`;g.fillRect(Math.random()*w,Math.random()*h,1.5,1.5)}
    g.strokeStyle='rgba(15,15,17,.8)';g.lineWidth=1.2;for(let x=w/4;x<w;x+=w/4){g.beginPath();g.moveTo(x,0);g.lineTo(x,h);g.stroke()}g.beginPath();g.moveTo(0,h/2);g.lineTo(w,h/2);g.stroke()});
  gr.repeat.set(1,1);const grM=new THREE.MeshStandardMaterial({map:gr,roughness:.25,metalness:.15});
  mesh(Bx(L,SH,.5),grM,cx,SH/2,sz);mesh(Bx(L+.12,.14,.62),M(0xf4f4f1,{roughness:.6}),cx,SH+.07,sz);mesh(Bx(.3,SH+.14,.62),M(0xf4f4f1,{roughness:.6}),sX1-.15,(SH+.14)/2,sz);   // หินดำ + ขอบบนขาว + เสาปลายขาว
  const tx=cv(1536,384,(g,w,h)=>{g.clearRect(0,0,w,h);const met=(y0,y1)=>{const q=g.createLinearGradient(0,y0,0,y1);q.addColorStop(0,'#f4f6f8');q.addColorStop(.45,'#b8bec6');q.addColorStop(.55,'#8d949c');q.addColorStop(1,'#e2e6ea');return q};
   g.textBaseline='alphabetic';g.shadowColor='rgba(0,0,0,.65)';g.shadowOffsetX=4;g.shadowOffsetY=5;g.shadowBlur=3;
   g.font='bold 118px "Leelawadee UI", "Noto Sans Thai", Tahoma, sans-serif';g.fillStyle=met(30,150);g.textAlign='left';
   const t1='บริษัท   โปลิฟาร์ม   จำกัด';g.fillText(t1,(w-g.measureText(t1).width)/2,128);
   g.font='bold 112px "Times New Roman", Georgia, serif';const a='POLIPH',b2='ARM',c=' CO., LTD.',wa=g.measureText(a).width,wb=g.measureText(b2).width,wc=g.measureText(c).width;let x=(w-wa-wb-wc)/2;
   g.fillStyle=met(170,270);g.fillText(a+b2+c,x,262);   // ตัวหนังสือสีสแตนเลสเดียวกันทั้งแถว
   g.font='bold 62px "Leelawadee UI", "Noto Sans Thai", Tahoma, sans-serif';g.fillStyle=met(290,345);g.textAlign='right';g.fillText('109 หมู่ 2',w-150,340)});
  mesh(new THREE.PlaneGeometry(5.2,1.3),new THREE.MeshStandardMaterial({map:tx,transparent:true,metalness:.6,roughness:.3}),cx-.15,SH-.72,sz+.26,false);
  mesh(new THREE.BoxGeometry(L-.3,.42,.55),M(0x3f6b2e,{roughness:1}),cx,.31,zW+.62);                                                  // พุ่มไม้ตัดแต่งหน้าป้าย
  for(let i=0;i<Math.round(L/.45);i++)mesh(new THREE.SphereGeometry(.24,7,5),M(i%3?0x46762f:0x3a6528,{roughness:1}),sX0+.35+i*.45,.5,zW+.62,false);
  label({name:'ป้ายชื่อบริษัท',w:.5,l:L,h:SH,cz:sz,lx:cx})}
 mesh(Bx(.8,2.6,.8),wl,xR-.2,1.3,zW);mesh(Bx(.95,.12,.95),cap,xR-.2,2.66,zW);mesh(Bx(.82,.4,.82),bs,xR-.2,.2,zW,false);   // เสาประตูฝั่งซ้าย
 mesh(new THREE.SphereGeometry(.18,14,10),M(0xffffff,{emissive:0xfff1c8,emissiveIntensity:.35,roughness:.3}),xR-.2,2.9,zW)}   // โคมหัวเสา
// ===== วัสดุรวม: สี/ความหยาบ/ความเป็นโลหะเก็บใน vertex (color, rm) แทนที่จะเป็นวัสดุคนละตัว → ชิ้นต่างสีรวมเป็น mesh เดียวได้ หน้าตาเท่าเดิม =====
const _vm=new Map(),_plain0=new THREE.MeshStandardMaterial(),
 _hasTex=(m,but)=>{for(const k in m)if(k!==but&&m[k]&&m[k].isTexture)return true;return false};
/** วัสดุนี้แทนด้วยวัสดุรวมได้หรือไม่ (ทึบ ไม่เรืองแสง ไม่มี texture อื่นนอกจากลายสี) */
const canVM=m=>!!m&&m.type==='MeshStandardMaterial'&&!m.transparent&&m.opacity===1&&m.alphaTest===0&&m.visible&&m.depthWrite&&m.depthTest&&!m.polygonOffset&&!m.wireframe&&!m.flatShading&&!m.vertexColors
 &&m.blending===THREE.NormalBlending&&m.envMapIntensity===1&&m.emissive.getHex()===0&&m.onBeforeCompile===_plain0.onBeforeCompile&&!_hasTex(m,'map')&&(!m.map||m.map.channel===0);
const vmShader=m=>{m.defines={STANDARD:'',USE_VRM:''};const glow=!!m.userData.glow;
 m.onBeforeCompile=sh=>{sh.vertexShader=sh.vertexShader.replace('#include <common>','attribute vec2 rm;\nvarying vec2 vRM;\n#include <common>').replace('#include <begin_vertex>','#include <begin_vertex>\nvRM=rm;');
  sh.fragmentShader=sh.fragmentShader.replace('#include <common>','varying vec2 vRM;\n#include <common>').replace('#include <roughnessmap_fragment>','float roughnessFactor=vRM.x;').replace('#include <metalnessmap_fragment>','float metalnessFactor=vRM.y;');
  if(glow)sh.fragmentShader=sh.fragmentShader.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance*=vColor.rgb;')};
 m.customProgramCacheKey=()=>'vrm'+(glow?'g':'');return m};
/** วัสดุรวมที่ใช้แทน m: แยกตามด้านที่วาดและภาพลาย (ลายเดียวกันแต่ repeat ต่างกันใช้ร่วมกันได้ เพราะ repeat ถูกคูณลง uv แล้ว) */
const vmFor=m=>{const t=m.map,k=m.side+(t?'|'+[t.source.uuid,t.wrapS,t.wrapT,t.magFilter,t.minFilter,t.anisotropy,t.colorSpace,t.flipY]:'');let v=_vm.get(k);
 if(!v){v=vmShader(new THREE.MeshStandardMaterial({vertexColors:true,side:m.side,roughness:.85}));if(t){const c=t.clone();c.repeat.set(1,1);c.offset.set(0,0);c.rotation=0;c.center.set(0,0);c.needsUpdate=true;v.map=c}_vm.set(k,v)}return v};
/** ผิวของ mesh (พิกัดโลก) แยกตามวัสดุ: [{m,g}] ; วัสดุที่เข้าวัสดุรวมได้ → g มี color/rm และ uv ที่คูณ repeat แล้ว */
const _nm=new THREE.Vector3();
function skins(o){let g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();g.applyMatrix4(o.matrixWorld);
 for(const n of Object.keys(g.attributes))if(!['position','normal','uv'].includes(n))g.deleteAttribute(n);
 if(!g.attributes.normal)g.computeVertexNormals();if(!g.attributes.uv)g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));
 const N0=g.attributes.position.count,multi=Array.isArray(o.material),flip=o.matrixWorld.determinant()<0,by=new Map();
 for(const r of multi?g.groups:[{start:0,count:N0,materialIndex:0}]){const m=multi?o.material[r.materialIndex]:o.material;if(!m)continue;const n=Math.min(r.count,N0-r.start);if(n>0){if(!by.has(m))by.set(m,[]);by.get(m).push([r.start,n])}}
 const out=[];for(const [m,rs] of by){const n=rs.reduce((s,r)=>s+r[1],0),q=new THREE.BufferGeometry(),vm=canVM(m);
  for(const [nm,sz] of [['position',3],['normal',3],['uv',2]]){const a=g.attributes[nm].array,b=new Float32Array(n*sz);let k=0;for(const [s,c] of rs){b.set(a.subarray(s*sz,(s+c)*sz),k);k+=c*sz}
   if(vm&&flip)for(let i=0;i<n;i+=3)for(let j=0;j<sz;j++){const x=b[(i+1)*sz+j];b[(i+1)*sz+j]=b[(i+2)*sz+j];b[(i+2)*sz+j]=x}   // กลุ่มที่กลับด้าน (scale ติดลบ): สลับลำดับจุดให้หน้าหันออก
   q.setAttribute(nm,new THREE.BufferAttribute(b,sz))}
  if(vm){const c=new Float32Array(n*3),p=new Float32Array(n*2);for(let i=0;i<n;i++){c[i*3]=m.color.r;c[i*3+1]=m.color.g;c[i*3+2]=m.color.b;p[i*2]=m.roughness;p[i*2+1]=m.metalness}
   q.setAttribute('color',new THREE.BufferAttribute(c,3));q.setAttribute('rm',new THREE.BufferAttribute(p,2));
   if(m.map){m.map.updateMatrix();const u=q.attributes.uv;for(let i=0;i<n;i++){_nm.set(u.getX(i),u.getY(i),1).applyMatrix3(m.map.matrix);u.setXY(i,_nm.x,_nm.y)}}else q.deleteAttribute('uv')}
  out.push({m:vm?vmFor(m):m,g:q})}
 g.dispose();return out}
/** mesh หลายวัสดุที่ต้องคงไว้ (คลิกได้): เรียงผิวที่ใช้วัสดุเดียวกันติดกัน → 6 คำสั่งวาดเหลือเท่าจำนวนวัสดุจริง */
function packFaces(o){const g=o.geometry,ms=o.material,ix=g.index;if(!Array.isArray(ms)||!ix||g.groups.length<2)return;const u=[...new Set(g.groups.map(r=>ms[r.materialIndex]))];if(u.some(m=>!m)||u.length>=g.groups.length)return;
 const I=[],gr=[];u.forEach((m,k)=>{const s=I.length;for(const r of g.groups)if(ms[r.materialIndex]===m)for(let i=0;i<r.count;i++)I.push(ix.getX(r.start+i));gr.push([s,I.length-s,k])});
 const n=g.clone();n.setIndex(I);n.clearGroups();gr.forEach(r=>n.addGroup(...r));o.geometry=n;o.material=u}

// ===== กำแพงล้อมรอบโรงงาน (ต่อจากกำแพงหน้าโรงงานทั้งสองฝั่ง): ด้านข้างซ้าย-ขวาไปจนด้านหลัง ; แบบเดียวกับกำแพงหน้า (ผนังขาว ทับหลังเทา ฐานน้ำเงิน เสาทุก 3 ม.) + ลวดหนามบนสันกำแพง =====
//   ปรับได้ในเครื่องมือจัดวาง (layout.wall): ขยับแนวกำแพงซ้าย/ขวา/หลัง, ความสูง, ลวดหนาม, ซ่อนแต่ละด้าน → สร้างใหม่ทั้งกลุ่ม (รวมเป็น 2 mesh: ทอดเงา / ไม่ทอดเงา)
WALL0.xL=-38.15;WALL0.xE=rdX+rdW/2+8.6;WALL0.zB=-58.3;
const WALLG=new THREE.Group();WALLG.name='factory-wall';WALLG.userData.pieceId='wall';scene.add(WALLG);NOMERGE.push(WALLG);
const WALLM={wl:M(0xeeeeea,{roughness:.85}),cap:M(0xc9ccd0,{roughness:.7}),bs:M(0x2f5fb8,{roughness:.6}),wr:M(0x6d737b,{metalness:.6,roughness:.4})};
let WALLK='';
function buildWall(c){c=c||{};const k=JSON.stringify(c);if(k===WALLK&&WALLG.children.length)return;WALLK=k;
 for(const o of [...WALLG.children]){o.geometry&&o.geometry.dispose();WALLG.remove(o)}
 const {wl,cap,bs,wr}=WALLM,zW=WALL0.zW,wE=WALL0.wE,H=Math.min(6,Math.max(.6,+c.h||1.8)),wire=c.wire!==false,
  xL=WALL0.xL-(+c.left||0),xE=WALL0.xE+(+c.right||0),zB=WALL0.zB-(+c.back||0),hide=c.hide||{};
 const parts=[[],[]],tmp=new THREE.Mesh();
 const add=(g,m,x,y,z,sh=true)=>{tmp.geometry=g;tmp.material=m;tmp.position.set(x,y,z);tmp.updateMatrixWorld(true);parts[sh?0:1].push(...skins(tmp).map(s=>s.g));g.dispose()},Bx=(a,b,d)=>new THREE.BoxGeometry(a,b,d);
 const seg=(x0,z0,x1,z1,wireOn)=>{const L=Math.hypot(x1-x0,z1-z0);if(L<.3)return;const cx=(x0+x1)/2,cz=(z0+z1)/2,alongX=Math.abs(x1-x0)>Math.abs(z1-z0),B3=(l,h,t)=>alongX?Bx(l,h,t):Bx(t,h,l);
  add(B3(L,H,.22),wl,cx,H/2,cz);add(B3(L,.08,.32),cap,cx,H+.04,cz,false);add(B3(L+.01,.35,.24),bs,cx,.175,cz,false);
  if(wireOn)for(const o of[-.1,.1])add(B3(L,.03,.03),wr,cx+(alongX?0:o),H+.38+(o>0?.18:0),cz+(alongX?o:0),false);                                  // ลวดหนาม 2 เส้น
  for(let d=0;d<=L+.01;d+=3){const t=d/L,x=x0+(x1-x0)*t,z=z0+(z1-z0)*t;add(Bx(.4,H+.15,.4),wl,x,(H+.15)/2,z);if(wireOn)add(Bx(.04,.55,.04),wr,x,H+.4,z,false)}};   // เสากำแพง + เสาลวดหนาม
 if(!hide.front)seg(wE,zW,xL,zW,false);                       // กำแพงหน้า (ถึงขอบป้ายชื่อบริษัท ไม่มีลวดหนาม)
 if(!hide.left)seg(xL,zW,xL,zB,wire);if(!hide.back)seg(xL,zB,xE,zB,wire);if(!hide.right)seg(xE,zB,xE,zW,wire);
 parts.forEach((L,i)=>{if(!L.length)return;const o=new THREE.Mesh(mergeGeometries(L,false),vmFor(wl));o.castShadow=!i;o.receiveShadow=true;WALLG.add(o);L.forEach(g=>g.dispose())});
 WALLG.updateMatrixWorld(true)}
buildWall(null);
// ===== ทางเท้าริมถนนหลัก (มองจากหน้าบริษัท): แนวหญ้าริมรั้ว + ฟุตบาทอิฐตัวหนอนสีส้ม กว้าง 1.5 ม. + ขอบคันหิน ตลอดแนวสองข้างทาง เว้นช่องทางเข้า =====
{const zF=TOTAL+14.7+.11,vD=.8,fD=1.5,z1=zF+vD,z2=z1+fD,yT=.24,Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d),gL=rdX-rdW/2,gR=rdX+rdW/2,
  pv=cv(256,256,(g,w,h)=>{g.fillStyle='#c8623a';g.fillRect(0,0,w,h);const u=w/4;                                   // อิฐตัวหนอน (ขอบหยัก) สลับสีส้มเข้ม/อ่อน
   for(let r=0;r<8;r++)for(let c=0;c<4;c++){const x0=c*u,y0=r*h/8,hh=h/8,k=(r+c)%3;g.fillStyle=['#d0703f','#bf5a33','#d87c4a'][k];
    g.beginPath();g.moveTo(x0,y0);g.lineTo(x0+u*.25,y0+hh*.22);g.lineTo(x0+u*.5,y0);g.lineTo(x0+u*.75,y0+hh*.22);g.lineTo(x0+u,y0);g.lineTo(x0+u,y0+hh);
    g.lineTo(x0+u*.75,y0+hh+hh*.22);g.lineTo(x0+u*.5,y0+hh);g.lineTo(x0+u*.25,y0+hh+hh*.22);g.lineTo(x0,y0+hh);g.closePath();g.fill();g.strokeStyle='rgba(90,40,22,.75)';g.lineWidth=2;g.stroke()}
   for(let i=0;i<500;i++){g.fillStyle=`rgba(255,230,200,${Math.random()*.08})`;g.fillRect(Math.random()*w,Math.random()*h,2,2)}});
 pv.wrapS=pv.wrapT=THREE.RepeatWrapping;
 const cM=M(0xe6e6e2,{roughness:.8}),gM=M(0x7fae55,{roughness:1});
 const verge=(x0,x1)=>mesh(Bx(x1-x0,yT,vD),gM,(x0+x1)/2,yT/2-.02,(zF+z1)/2,false);                                                  // แนวหญ้าริมรั้ว
 const path=(x0,x1)=>{const L=x1-x0,cx=(x0+x1)/2,t=pv.clone();t.needsUpdate=true;t.repeat.set(L/.9,fD/.9);
  mesh(Bx(L,yT,fD),[M(0xb85a35),M(0xb85a35),new THREE.MeshStandardMaterial({map:t,roughness:.9}),M(0xb85a35),M(0xb85a35),M(0xb85a35)],cx,yT/2,(z1+z2)/2,false);   // ฟุตบาทอิฐตัวหนอนสีส้ม
  mesh(Bx(L,yT+.06,.15),cM,cx,(yT+.06)/2,z2+.075,false)};                                                                            // ขอบคันหินขาว (ฝั่งถนน)
 // ปากทางเข้า: ฟุตบาทเว้นกว้างกว่าถนนเข้าข้างละ ~1.8 ม. (ผายปากทางให้รถบรรทุกเลี้ยวเข้า-ออกได้ไม่ทับขอบคันหิน)
 const wP=gL-2.1,eP=gR+1.8;
 verge(-38,gL-.35);if(CITYV){path(-2140,AP.XA-54);path(AP.XA+144,wP)}else path(-2140,wP);verge(gR+.3,40);path(eP,GAS.x0+3);path(GAS.x0+17,GAS.x1-17);path(GAS.x1-3,TUN.XC);   // เว้นช่องทางเข้า-ออกปั๊มน้ำมัน                                                              // ฝั่งโรงงาน: ตลอดแนวจนสุดแผนที่
 {const zA=MRZ+MRH,t=pv.clone();t.needsUpdate=true;t.repeat.set((GR+TUN.XC)/.9,fD/.9);                                                   // ฝั่งตรงข้ามถนน: คันหิน + ฟุตบาท ตลอดแนว
  for(const [a,b] of(CITYV?[[-GR,AP.XA+98],[AP.XA+236,TUN.XC]]:[[-GR,TUN.XC]])){const tt=t.clone();tt.needsUpdate=true;tt.repeat.set((b-a)/.9,fD/.9);         // เว้นช่องทางลาดสนามบิน
   mesh(Bx(b-a,yT+.06,.15),cM,(a+b)/2,(yT+.06)/2,zA+.075,false);mesh(Bx(b-a,yT,fD),[M(0xb85a35),M(0xb85a35),new THREE.MeshStandardMaterial({map:tt,roughness:.9}),M(0xb85a35),M(0xb85a35),M(0xb85a35)],(a+b)/2,yT/2,zA+.15+fD/2,false)}}
 {const L=ROADCL_L,t=pv.clone();t.needsUpdate=true;t.repeat.set(3/.9,fD/.9);                                          // ฟุตบาท + คันหิน สองฝั่งตามทางโค้งจนถึงปากอุโมงค์ (ต่อเป็นท่อน ๆ ละ ~3 ม.)
  const pM=[M(0xb85a35),M(0xb85a35),new THREE.MeshStandardMaterial({map:t,roughness:.9}),M(0xb85a35),M(0xb85a35),M(0xb85a35)];
  for(const sd of[-1,1]){const oP=MRH+.15+fD/2,oC=MRH+.075,R0=TUN.RC-sd*oP,La=TUN.RC*Math.PI/2;                        // sd -1 = ฝั่งนอกโค้ง (ฝั่งโรงงาน) · 1 = ฝั่งในโค้ง
   for(let u=0;u<L;){const isA=u<La,du=isA?La/Math.ceil(La/3):3,seg=Math.min(du,L-u),c=roadCL(u+seg/2),nx=-Math.sin(c.th),nz=Math.cos(c.th),
     len=isA?seg*R0/TUN.RC+.12:seg+.02,lc=isA?seg*(TUN.RC-sd*oC)/TUN.RC+.12:seg+.02;
    const a=mesh(Bx(len,yT,fD),pM,c.x+sd*nx*oP,yT/2,c.z+sd*nz*oP,false);a.rotation.y=-c.th;
    const b=mesh(Bx(lc,yT+.06,.15),cM,c.x+sd*nx*oC,(yT+.06)/2,c.z+sd*nz*oC,false);b.rotation.y=-c.th;u+=seg}}}
 for(const [x,za,zb] of[[wP+.075,z1,z2+.15],[eP-.075,z1,z2+.15],[gL-.35-.075,zF,z1],[gR+.3+.075,zF,z1]])mesh(Bx(.15,yT+.06,zb-za),cM,x,(yT+.06)/2,(za+zb)/2,false);   // ขอบคันหินปลายฟุตบาท/แนวหญ้า
 mesh(Bx((gL-.35)-wP,.02,fD+.15),M(0x8d9096,{roughness:1}),(wP+gL-.35)/2,.16,(z1+z2+.15)/2,false);mesh(Bx(eP-(gR+.3),.02,fD+.15),M(0x8d9096,{roughness:1}),(eP+gR+.3)/2,.16,(z1+z2+.15)/2,false)}   // ลานคอนกรีตปากทาง
// ===== ทางม้าลายหน้าบริษัท: ข้ามถนนหลักหน้าป้ายชื่อบริษัท (ฝั่งตะวันตกของปากทางเข้า ไม่ทับแนวรถบรรทุกเลี้ยวเข้า-ออก) =====
//   แถบขาวขนานแนวถนน กว้าง 50 ซม. เว้น 50 ซม. ยาว ZBW ม. เต็มความกว้างถนน + เส้นหยุดรถ 2 ม. ก่อนทางข้ามทั้งสองทิศ
//   + เส้นทึบกลางถนน (ห้ามแซง) ช่วงก่อน-หลังทางข้าม + ป้ายทางข้ามสีน้ำเงินบนฟุตบาททั้งสองฝั่ง (หันหาทิศที่รถวิ่งเข้ามา)
const ZBX=rdX-13,ZBW=4,ZBS=2;                                                                          // กึ่งกลางทางข้าม (x), ความกว้างทางข้าม, ระยะเส้นหยุดก่อนทางข้าม
{const wM=M(0xf4f4f0,{roughness:.6}),Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d),y=.157,cl=ZBW/2+ZBS+6;
 for(const d of MRDASH)if(Math.abs(d.position.x-ZBX)<cl+3){scene.remove(d);d.geometry.dispose()}        // เส้นประกลางถนนช่วงทางข้าม
 for(let k=-6;k<=6;k++)mesh(Bx(ZBW,.02,.5),wM,ZBX,y,MRZ+k,false);                                     // แถบทางม้าลาย 13 แถบ
 mesh(Bx(.3,.02,MRH-.4),wM,ZBX-ZBW/2-ZBS,y,MRZ-MRH/2,false);                                          // เส้นหยุด: เลนฝั่งโรงงาน (รถวิ่ง +X มาจากตะวันตก)
 mesh(Bx(.3,.02,MRH-.4),wM,ZBX+ZBW/2+ZBS,y,MRZ+MRH/2,false);                                          // เส้นหยุด: เลนฝั่งตรงข้าม (รถวิ่ง -X)
 for(const s of[-1,1]){const a=ZBX+s*(ZBW/2+.6),b=ZBX+s*cl;mesh(Bx(Math.abs(b-a),.02,.15),wM,(a+b)/2,y,MRZ,false)}   // เส้นทึบกลางถนน
 const sgT=cv(128,128,(g,w,h)=>{g.fillStyle='#ffffff';g.fillRect(0,0,w,h);g.fillStyle='#1f5bb5';g.fillRect(5,5,w-10,h-10);       // ป้ายทางข้าม: พื้นน้ำเงิน สามเหลี่ยมขาว คนเดินข้ามทางม้าลาย
   g.fillStyle='#ffffff';g.beginPath();g.moveTo(w/2,16);g.lineTo(w-14,h-18);g.lineTo(14,h-18);g.closePath();g.fill();
   g.fillStyle='#111';for(let i=0;i<4;i++)g.fillRect(34+i*16,h-30,9,7);                                  // ทางม้าลาย
   g.beginPath();g.arc(w/2+3,44,7,0,Math.PI*2);g.fill();g.strokeStyle='#111';g.lineWidth=7;g.lineCap='round';
   g.beginPath();g.moveTo(w/2+1,54);g.lineTo(w/2-3,76);g.lineTo(w/2-13,94);g.moveTo(w/2-3,76);g.lineTo(w/2+11,94);g.moveTo(w/2,58);g.lineTo(w/2-12,70);g.moveTo(w/2,58);g.lineTo(w/2+13,66);g.stroke()});
 sgT.wrapS=sgT.wrapT=THREE.ClampToEdgeWrapping;
 const sgM=new THREE.MeshStandardMaterial({map:sgT,roughness:.4}),bkS=M(0x9aa0a8,{metalness:.5,roughness:.4}),poM=M(0xc9ccd0,{metalness:.5,roughness:.4});
 const zFp=MRZ-MRH-.15-.75,zFo=MRZ+MRH+.15+.75;                                                       // กึ่งกลางฟุตบาทฝั่งโรงงาน / ฝั่งตรงข้าม
 for(const [x,z,face] of[[ZBX-ZBW/2-.7,zFp,1],[ZBX+ZBW/2+.7,zFo,0]]){                                   // face: หน้าป้ายด้าน -X (1) / +X (0) = หันหารถที่วิ่งเข้ามา
  mesh(new THREE.CylinderGeometry(.04,.045,2.7,10),poM,x,.24+1.35,z);
  const mats=[bkS,bkS,bkS,bkS,bkS,bkS];mats[face]=sgM;mesh(Bx(.03,.62,.62),mats,x+(face?-.03:.03),.24+2.45,z)}}
// เสาไฟฟ้าแรงสูงริมด้านขวา ห่างต้นละ 100 ม. จนถึงหน้าอาคารโกดัง + หม้อแปลง 5 ตัว
{const px0=32+RXS,pH=13,poleM=M(0xb9b9b4,{roughness:.9}),armM=M(0x4a4f57),insM=M(0xd9d2c0,{roughness:.3}),pz=[];
 pz.push(TOTAL+15.2);                                                                   // เสาหน้าโรงงานฝั่งถนนหลัก (ติดมิเตอร์ไฟฟ้า) แนวเดียวกับเสาในโรงงาน
 for(let z=TOTAL;z>gz0+10;z-=50)pz.push(z);pz.push(gz0-8);
 pz.forEach(z=>{mesh(new THREE.CylinderGeometry(.14,.24,pH,10),poleM,px0,pH/2,z);mesh(new THREE.BoxGeometry(3.4,.14,.14),armM,px0,pH-.6,z);for(const xo of[-1.4,0,1.4])mesh(new THREE.CylinderGeometry(.05,.06,.35,8),insM,px0+xo,pH-.6+.25,z)});
 for(let i=0;i<pz.length-1;i++)for(const xo of[-1.4,0,1.4]){const pts=[];for(let j=0;j<=20;j++){const t=j/20;pts.push(V(px0+xo,pH-.15-1.4*4*t*(1-t),pz[i]+(pz[i+1]-pz[i])*t))}scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:0x222222})))}
 const cn=M(0xcfcfc8,{roughness:.9}),trB=M(0xa59a8e,{metalness:.35,roughness:.55}),trL=M(0x8d8174,{metalness:.3,roughness:.6}),blk=M(0x15171a,{roughness:.7}),whP=M(0xe9e5dc,{roughness:.3}),brn=M(0x3a1f18,{roughness:.35}),gry=M(0xb0b4b8,{metalness:.4,roughness:.5});
 const finT=cv(16,16,(g,w,h)=>{g.fillStyle='#b9ad9f';g.fillRect(0,0,w,h);g.fillStyle='#6f655a';g.fillRect(0,0,6,h)});finT.repeat.set(15,1);
 const finM=new THREE.MeshStandardMaterial({map:finT,metalness:.3,roughness:.6});
 const plT=cv(128,64,(g,w,h)=>{g.fillStyle='#fff';g.fillRect(0,0,w,h);g.fillStyle='#222';g.font='bold 30px sans-serif';g.textAlign='center';g.fillText('2PEA-TR',w/2,40)});
 const plM=new THREE.MeshStandardMaterial({map:plT});
 // หม้อแปลงบนนั่งร้านเสาคู่ (ตามรูปจริง): เสาคอนกรีตสี่เหลี่ยม 2 ต้น คาดแถบขาว, คานคอนกรีตรับหม้อแปลง, คอนสาย/คัทเอาท์/กับดักฟ้าผ่า, ท่อร้อยสายแรงต่ำลงดิน
 // พิกัดภายในกลุ่ม: x = ตามแนวสายไฟ, z+ = ด้านหน้า (หันเข้าถนน)
 const tkM=M(0xc4c8cc,{metalness:.45,roughness:.45}),bandM=M(0xf2f2ee,{roughness:.4}),stl=M(0x8f969f,{metalness:.6,roughness:.4}),cndM=M(0xb7bcc2,{metalness:.7,roughness:.35});
 const fT=(n)=>{const t=cv(16,16,(g,w,h)=>{g.fillStyle='#d3d6da';g.fillRect(0,0,w,h);g.fillStyle='#8e9399';g.fillRect(0,0,5,h)});t.repeat.set(n,1);return new THREE.MeshStandardMaterial({map:t,metalness:.4,roughness:.5})};
 const finZ=fT(16),finX=fT(9);
 const addTrf=(x,z)=>{const g=new THREE.Group(),add=(ge,m,ax,ay,az,rx=0,ry=0,rz=0)=>{const o=new THREE.Mesh(ge,m);o.position.set(ax,ay,az);o.rotation.set(rx,ry,rz);o.castShadow=true;o.receiveShadow=true;g.add(o);return o},
  cab=(pts,r,m=blk)=>{const o=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p=>V(p[0],p[1],p[2]))),24,r,6),m);o.castShadow=true;g.add(o)},
  Bx=(a,b,c)=>new THREE.BoxGeometry(a,b,c),Cy=(r1,r2,h,n=12)=>new THREE.CylinderGeometry(r1,r2,h,n);
  const PX=1.75,H=pH,bY=4.2,tY=bY+.225,cY=9.4,aY=8.1,cz=.3;
  // เสาคอนกรีตสี่เหลี่ยมเรียว 2 ต้น + แถบขาวสะท้อนแสง + ฐาน
  for(const s of[-1,1]){const px=s*PX;
   add(Cy(.14,.21,H,4),cn,px,H/2,0,0,Math.PI/4);
   add(Cy(.205,.205,.8,4),bandM,px,3,0,0,Math.PI/4);
   add(Bx(.7,.3,.7),cn,px,.15,0);
   // คอนสายบนยอดเสา (ตั้งฉากแนวสาย) 2 ชั้น + ลูกถ้วย
   for(const yy of[H-.6,H-1.3])add(Bx(.12,.12,3.4),armM,px,yy,0);
   [-1.4,0,1.4].forEach(iz=>{add(Cy(.05,.07,.25,10),brn,px,H-.6+.19,iz);add(Cy(.09,.09,.03,10),brn,px,H-.6+.12,iz);
    add(Cy(.055,.055,.35,10),brn,px,H-1.3,iz,0,0,Math.PI/2)});
   for(const t of[-1,1])add(Bx(.05,.95,.05),armM,px,H-1.0,t*.42,t*.85,0,0)}                         // เหล็กค้ำคอนสาย
  // คานคอนกรีตคู่รับหม้อแปลง (ยื่นเลยเสาเล็กน้อย) + คานรองขวาง
  for(const t of[-1,1])add(Bx(5.2,.45,.22),cn,0,bY,t*.36);
  for(const sx of[-.45,.45])add(Bx(.22,.12,.95),cn,sx,bY+.17,0);
  // ตัวหม้อแปลง: ถัง + ครีบระบายความร้อนรอบด้าน + ฝา + ถังน้ำมันสำรอง (conservator) + บุชชิ่ง
  add(Bx(1.2,.1,.8),tkM,0,tY+.05,0);
  add(Bx(1.1,1.0,.75),tkM,0,tY+.6,0);
  for(const t of[-1,1]){add(Bx(1.05,.85,.28),[tkM,tkM,tkM,tkM,finZ,finZ],0,tY+.57,t*.515);add(Bx(.26,.85,.6),[finX,finX,tkM,tkM,tkM,tkM],t*.68,tY+.57,0)}
  add(Bx(1.25,.08,.9),tkM,0,tY+1.14,0);
  add(Bx(.02,.2,.34),plM,.82,tY+.6,0);                                                           // ป้ายชื่อ
  for(const sx of[-.3,.3])add(Bx(.06,.22,.06),tkM,sx,tY+1.28,-.25);
  add(Cy(.22,.22,.95,18),tkM,-.05,tY+1.55,-.25,0,0,Math.PI/2);                                    // conservator
  add(Cy(.23,.23,.04,18),bandM,.44,tY+1.55,-.25,0,0,Math.PI/2);
  add(Cy(.05,.05,.25,10),M(0x3d8fd0,{roughness:.4}),-.62,tY+1.25,-.25);                           // ซิลิกาเจล breather
  const hvX=[-.35,0,.35],lvX=[-.42,-.14,.14,.42];
  hvX.forEach(hx=>{add(Cy(.08,.08,.1,10),tkM,hx,tY+1.23,.15);add(Cy(.045,.07,.48,10),brn,hx,tY+1.52,.15);
   for(let k=0;k<3;k++)add(Cy(.085,.085,.025,10),brn,hx,tY+1.38+k*.12,.15)});
  lvX.forEach(lx=>{add(Cy(.04,.05,.22,8),blk,lx,tY+1.29,.38);add(Cy(.05,.05,.05,8),whP,lx,tY+1.42,.38)});
  // คอนเหล็กระหว่างเสา (แนวเดียวกับสาย) 2 ระดับ: คัทเอาท์ฟิวส์ (บน) และกับดักฟ้าผ่า (ล่าง)
  for(const yy of[cY,aY])for(const t of[-1,1])add(Bx(2*PX+.3,.1,.08),armM,0,yy,t*cz);
  for(const t of[-1,1])add(Bx(.05,cY-aY,.05),armM,0,(cY+aY)/2,t*cz);
  [-1,0,1].forEach(lx=>{
   add(Bx(.08,.12,.16),gry,lx,cY+.08,cz+.08);
   add(Cy(.05,.05,.42,10),brn,lx,cY+.3,cz+.12,.35);                                               // คัทเอาท์: ฉนวน
   add(Cy(.032,.032,.5,8),gry,lx,cY+.3,cz+.3,.35);                                                // กระบอกฟิวส์
   add(Bx(.1,.06,.12),gry,lx,cY+.56,cz+.36);add(Bx(.1,.06,.12),gry,lx,cY+.05,cz+.22);
   add(Bx(.1,.06,.14),gry,lx,aY+.08,cz+.06);                                                      // กับดักฟ้าผ่า
   add(Cy(.055,.06,.4,10),brn,lx,aY+.32,cz+.06);for(let k=0;k<4;k++)add(Cy(.085,.085,.02,10),brn,lx,aY+.17+k*.1,cz+.06);
   add(Cy(.03,.03,.06,8),gry,lx,aY+.55,cz+.06);
   // สายแรงสูง: คัทเอาท์ -> กับดักฟ้าผ่า -> บุชชิ่งแรงสูงหม้อแปลง
   const hx=hvX[lx+1];
   cab([[lx,cY+.03,cz+.24],[lx*1.08,(cY+aY)/2+.25,cz+.45],[lx,aY+.58,cz+.06]],.02);
   cab([[lx,aY+.58,cz+.06],[lx*.9+.1,aY-.6,cz+.5],[hx*1.3,tY+2.3,.45],[hx,tY+1.77,.15]],.02)});
  // ท่อร้อยสายแรงต่ำ 3 ท่อ ลงดินข้างเสาขวา + เข็มขัดรัด + โครงเหล็กรองที่พื้น
  const cX=[PX+.32,PX+.45,PX+.58],cZ=.12,cTop=tY+.2;
  cX.forEach(xx=>{add(Cy(.05,.05,cTop,10),cndM,xx,cTop/2,cZ);add(Cy(.05,.05,.35,10),cndM,xx-.1,cTop+.12,cZ+.05,0,0,.9)});
  for(const yy of[1,2.2,3.4])add(Bx(.5,.04,.14),stl,PX+.4,yy,cZ);
  add(Bx(.06,1.2,.06),stl,PX+.75,.6,cZ);add(Bx(.6,.06,.06),stl,PX+.45,1.15,cZ);
  lvX.forEach((lx,i)=>cab([[lx,tY+1.45,.38],[(lx+PX)/2,tY+1.6,.62],[cX[i%3]-.2,cTop+.35,cZ+.1]],.03));
  // แท่นเหล็กข้างเสาซ้าย (ตามรูป)
  add(Bx(1.3,.06,.8),stl,-PX-.75,tY+1.0,0);for(const t of[-1,1])add(Bx(.05,1.15,.05),stl,-PX-.55,tY+.55,t*.35,0,0,-.75);
  g.position.set(x,0,z);g.rotation.y=-Math.PI/2;scene.add(g)};
 const wy=zq=>{for(let i=0;i<pz.length-1;i++){const a=pz[i],b=pz[i+1];if((zq-a)*(zq-b)<=0){const t=(zq-a)/(b-a);return pH-.15-1.4*4*t*(1-t)}}return pH-.15};
 // (หม้อแปลงหน้าแผนกวิศวกรรมฝั่งหน้าโรงงาน อยู่ตรงกลางประตูม้วนแผนกวิศวกรรม: fc.z0+48.1)
 // หม้อแปลง 5 ตัว เรียงเลข 1–5 จากด้านหน้า (ประตู) เข้าไปด้านใน: ไอคอนสายฟ้าเหนือยอดเสา + ป้ายตัวเลขเหนือไอคอน + โซนคลิก o_tr1..o_tr5
 [B[3].z0+B[3].ez,B[2].z0+B[2].ez,fc.z0+fc.ez/2-22.5,fc.z0+48.1,gz0].sort((a,b)=>b-a).forEach((z,n)=>{icon('bolt',px0,14.6,z,1.1,13.15,'tr'+(n+1),true);zone('o_tr'+(n+1),px0,8.5,z,1.8,9.4,4.2)});
 [B[3].z0+B[3].ez,B[2].z0+B[2].ez,fc.z0+fc.ez/2-22.5,fc.z0+48.1,gz0].forEach(z=>{addTrf(px0,z);[-1.4,0,1.4].forEach((xo,i)=>{const zq=z+i-1,y0=wy(zq),c=new THREE.CatmullRomCurve3([V(px0+xo,y0,zq),V(px0+xo*.5-.3,(y0+9.96)/2+.4,zq),V(px0-.66,9.96,zq)]);scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(c.getPoints(12)),new THREE.LineBasicMaterial({color:0x222222})))})})}
// ไอคอน + ตัวเลข เหนืออุปกรณ์: ระดับน้ำ (ถัง/บ่อ) และมิเตอร์ไฟ (Chiller, ห้อง CDA) — ป้ายตัวเลขอยู่เหนือไอคอน
{const at=(kind,id,key)=>{const z=ZONES[id];if(z)icon(kind,z.x,z.top+1.75,z.z,1.1,z.top+.15,key,true)};
 at('level','o_tank14','tank14');at('level','o_b5tank','b5tank');at('level','o_pump','pump');at('level','o_whtank','whtank');   // whtank = ถังเก็บน้ำดาดฟ้าโกดัง
 at('chiller','o_b5chiller','b5chiller');at('chiller','o_chiller','chiller');   // ชิลเลอร์ = ระบบชิลเลอร์ (ไอคอนเกล็ดหิมะ ค่าหลัก = น้ำเย็นออก °C)
 // ระบบบำบัดน้ำเสีย (ไอคอนสีเขียวมะกอก): บ่อ Final Sump = ระดับน้ำ, บ่อเติมอากาศ SBR = DO, บ่อกรองทราย = ความขุ่น, บ่อปรับเสมอ (EQ) = ระดับน้ำ
 // (ปั๊มบ่อ Final Sump / ตู้ควบคุม อยู่ชิดบ่อ Final Sump — ไม่ใส่ไอคอนเพื่อไม่ให้ซ้อนกัน แต่ยังคลิกเลือกได้)
 at('wwlevel','o_wt_final','ww_final');at('ww','o_wt_sbr','ww_sbr');at('ww','o_wt_sand','ww_sand');at('wwlevel','o_wt_eq','ww_eq');
 if(CDAP)icon('bolt',CDAP.x,7.4,CDAP.z,1.1,5.8,'cda',true);
 {const r=ROOMS.find(q=>q.id==='r_pw');if(r&&CDAP){const z=fc.z0+r.o;icon('pw',CDAP.x,7.4,z,1.1,5.8,'pwtank',true)}}   // ห้องระบบน้ำ Purified: ไอคอนเดียวของระบบ (ค่าหลัก = ระดับน้ำในถัง %, รายละเอียดอื่นอยู่ในกล่องข้อมูล)
 {const r=ROOMS.find(q=>q.id==='r_boiler');if(r&&CDAP)icon('boiler',CDAP.x,7.4,fc.z0+r.o+(BOILERP?2.2:0),1.1,5.8,'boiler',true)}}   // Boiler (น้ำมันดีเซล): หน้าห้อง Boiler เยื้องจากปล่องควัน (ไม่ให้ปล่องทับไอคอน)
// โคมไฟถนนด้านเสาไฟ ห่างกัน 25 ม. จากทางเข้าจนถึงท้ายโรงงาน
const lampM=new THREE.MeshStandardMaterial({color:0xfff4d0,emissive:0xffe9a8,emissiveIntensity:.15});
// ตำแหน่งเสาไฟถนน (ทุก 25 ม.) — ต้นที่ตรงหน้าลานโหลดเฟส 2 และหน้าลานโหลดโกดังเลื่อนไป 8 ม. ไม่ให้ขวางรถเทียบท่า
const LAMPZ=[];for(let z=TOTAL;z>=0;z-=25)LAMPZ.push(SHUT[42]&&Math.abs(z-SHUT[42].z)<6?SHUT[42].z+8:Math.abs(z-fc.z0)<4?fc.z0+7:z);   // ต้นหน้าลานโหลดโกดังเลื่อน 8 ม. ไม่ให้ขวางรถเลี้ยวออกจากช่องจอด
{const lpM=M(0x6b7078,{metalness:.5,roughness:.5}),lamx=rdX+rdW/2+.4;
 for(const z of LAMPZ){mesh(new THREE.CylinderGeometry(.08,.12,9,8),lpM,lamx,4.5,z);mesh(new THREE.BoxGeometry(2.4,.08,.08),lpM,lamx-1.2,9,z);mesh(new THREE.BoxGeometry(.9,.14,.34),lpM,lamx-2.4,9.05,z);mesh(new THREE.BoxGeometry(.8,.03,.28),lampM,lamx-2.4,8.96,z,false)}}
// อาคาร 4 (ฝ่ายขาย) ตามรูปจริง (มุมด้านติดอาคาร 5 กับด้านลานจอดรถ): ผนังปูนขาว, ชายคากล่องหนา 1.4 ม. ยื่น 1.2 ม. ใต้ชายคาลาดเข้าหาผนัง,
// ครีบค้ำสามเหลี่ยมใต้ชายคาด้านยาว, ท่อน้ำฝนที่มุม, เลข 4 สีน้ำเงิน, ฐานปูนยกพร้อมกระถางต้นไม้ (ฝั่งลานจอดรถ),
// ด้านติดอาคาร 5: ประตูบานคู่สีเทา + บอร์ดประกาศกระจก 3 ช่อง
{const b=B[3],xW=b.cx-b.ex/2,xE=b.cx+b.ex/2,zN=b.z0,zS=b.z0+b.ez,H=b.h,P=1.2,yB=b.eaveY,yW=3.9,Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d);
 const wh=M(0xf3f3f0,{roughness:.9}),whS=M(0xe6e7e3,{roughness:.95}),grey=M(0x9ea3a6,{roughness:.6,metalness:.2}),stl=M(0xb9bcc0,{metalness:.6,roughness:.4});
 // ชายคากล่อง: หน้าตั้ง y 4.6–6.2 รอบอาคาร + ขอบบน
 const fh=H+.2-yB,fy=yB+fh/2;
 mesh(Bx(b.ex+2*P,fh,.2),wh,b.cx,fy,zN-P+.1);mesh(Bx(b.ex+2*P,fh,.2),wh,b.cx,fy,zS+P-.1);
 mesh(Bx(.2,fh,b.ez+2*P),wh,xW-P+.1,fy,b.cz);mesh(Bx(.2,fh,b.ez+2*P),wh,xE+P-.1,fy,b.cz);
 mesh(Bx(b.ex+2*P,.12,b.ez+2*P),M(0xd9dad6),b.cx,H+.26,b.cz,false);                       // แผ่นปิดบน/ขอบหลังคา
 // ใต้ชายคาลาด: จากขอบนอก (y 4.6) ลงเข้าหาผนัง (y 3.9)
 const sl=Math.hypot(P,yB-yW),ang=Math.atan2(yB-yW,P);
 {const m=mesh(Bx(b.ex+2*P,.08,sl),whS,b.cx,(yB+yW)/2,zN-P/2,false);m.rotation.x=ang}
 {const m=mesh(Bx(b.ex+2*P,.08,sl),whS,b.cx,(yB+yW)/2,zS+P/2,false);m.rotation.x=-ang}
 {const m=mesh(Bx(sl,.08,b.ez),whS,xW-P/2,(yB+yW)/2,b.cz,false);m.rotation.z=-ang}
 {const m=mesh(Bx(sl,.08,b.ez),whS,xE+P/2,(yB+yW)/2,b.cz,false);m.rotation.z=ang}
 // ครีบค้ำสามเหลี่ยมใต้ชายคา ด้านยาวทั้งสองฝั่ง ห่างกันประมาณ 6 ม.
 const fs=new THREE.Shape();fs.moveTo(0,3.0);fs.lineTo(0,yW);fs.lineTo(P,yB);fs.lineTo(0,3.0);
 const finG=new THREE.ExtrudeGeometry(fs,{depth:.7,bevelEnabled:false}).translate(0,0,-.35);
 for(let z=zN+3;z<zS-1;z+=6.1)[[xE,0],[xW,Math.PI]].forEach(([x,r])=>{const f=mesh(finG,wh,x,0,z);f.rotation.y=r});
 // ท่อน้ำฝนที่มุมฝั่งอาคาร 5 / ลานจอดรถ
 mesh(Bx(.14,yW,.14),M(0xf7f7f5,{roughness:.6}),xE+.1,yW/2,zN+.35);
 mesh(Bx(.3,.08,.5),M(0x6b5a48,{roughness:1}),xE+.25,.15,zN+.35,false);                   // ตะแกรงรางระบายที่ฐาน
 // แนวรอยต่อผนังด้านยาว (ฝั่งลานจอดรถ)
 mesh(Bx(.02,.03,b.ez),M(0xc9cac6),xE+.01,1.5,b.cz,false);
 // เลข 4 สีน้ำเงิน ที่ผนังด้านยาว ใกล้มุมฝั่งอาคาร 5
 {const t=cv(128,128,(g,w,h)=>{g.clearRect(0,0,w,h);g.fillStyle='#1f4f9f';g.font='bold 116px Arial, sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText('4',w/2,h/2+6)});
  const n=mesh(new THREE.PlaneGeometry(.8,.8),new THREE.MeshBasicMaterial({map:t,transparent:true}),xE+.02,2.9,zN+1.6,false);n.rotation.y=Math.PI/2}
 // ฐานปูนยก + กระถางต้นไม้ ตามแนวผนังด้านยาวฝั่งลานจอดรถ
 // ประตูทางเข้ากระจก (ฝั่งลานจอดรถ) ตรงกับช่องจอดที่ 6 นับจากฝั่งอาคาร 1
 const dz=zN+.5+5*7+1.25,dg=1.6;                                                                       // ช่องจอดที่ 6 จากฝั่งอาคาร 1 = กลุ่มที่ 6 ช่องแรก
 for(const [a,c] of[[zN+.6,dz-dg],[dz+dg,zS]])mesh(Bx(.7,.45,c-a),wh,xE+.35,.225,(a+c)/2);                 // ฐานปูนยก เว้นช่องหน้าประตู
 const potM=M(0xe9e9e6,{roughness:.8}),bushM=M(0x4f7f35,{roughness:1});
 for(let z=zN+4.5;z<zS-1;z+=1.6){if(Math.abs(z-dz)<dg+.2)continue;mesh(Bx(.45,.35,.45),potM,xE+.38,.62,z);mesh(new THREE.SphereGeometry(.32,8,6),bushM,xE+.38,1.0,z)}
 {const al=M(0xc0c5ca,{metalness:.8,roughness:.3}),gl=new THREE.MeshStandardMaterial({color:0x2a3d4d,metalness:.6,roughness:.08,transparent:true,opacity:.82}),
   dw=2.0,dh=2.4,fx=xE+.03;
  mesh(Bx(.04,dh,dw),gl,fx,dh/2,dz,false);                                                               // บานกระจกคู่
  for(const o of[-dw/2,0,dw/2])mesh(Bx(.08,dh+.08,.07),al,fx+.01,dh/2,dz+o,false);mesh(Bx(.08,.1,dw+.07),al,fx+.01,dh+.04,dz,false);
  mesh(Bx(.04,.5,dw),gl,fx,dh+.38,dz,false);mesh(Bx(.08,.06,dw+.07),al,fx+.01,dh+.66,dz,false);           // ช่องแสงเหนือประตู
  for(const s2 of[-1,1])mesh(Bx(.05,.9,.04),al,fx+.07,1.1,dz+s2*.12,false);                               // มือจับยาว
  mesh(Bx(1.4,.12,2.8),M(0xb9bcbf,{roughness:.9}),xE+.7,.06,dz,false)}                                    // ชานหน้าประตู
 // ด้านตะวันตก (อีกฝั่ง): หน้าต่างบานเลื่อนคู่ 3 ชุด เฉพาะช่วงฝั่งอาคาร 1
 {const al=M(0xc9ced3,{metalness:.7,roughness:.35}),gl=new THREE.MeshStandardMaterial({color:0x2c4152,metalness:.55,roughness:.1}),
   ww=1.8,wh2=1.2,wy=1.95,fx=xW-.03;
  for(const z of[zS-2.5,zS-6.0,zS-9.5]){
   mesh(Bx(.06,wh2+.12,ww+.12),al,fx+.01,wy,z,false);                                                     // กรอบนอก
   mesh(Bx(.03,wh2-.04,ww/2+.04),gl,fx-.02,wy,z-ww/4+.02,false);mesh(Bx(.03,wh2-.04,ww/2+.04),gl,fx-.06,wy,z+ww/4-.02,false);  // บานเลื่อน 2 บาน (ซ้อนกันคนละราง)
   mesh(Bx(.05,wh2,.05),al,fx-.04,wy,z-.04,false);mesh(Bx(.05,wh2,.05),al,fx-.08,wy,z+.04,false);           // กรอบกลางบานเลื่อน
   mesh(Bx(.03,.14,.025),M(0x3a3f44),fx-.1,wy,z+.12,false);                                               // มือจับ
   mesh(Bx(.18,.05,ww+.2),al,fx-.06,wy-wh2/2-.08,z,false)}}                                               // ขอบธรณีหน้าต่าง
 // ด้านติดอาคาร 5 (หัวอาคาร -Z): ประตูบานคู่สีเทา + ธรณี, บอร์ดประกาศกระจก 3 ช่อง
 const dX=xW+6.2;
 mesh(Bx(1.7,2.3,.06),grey,dX,1.15+.12,zN-.03);mesh(Bx(.03,2.3,.07),M(0x6f7477),dX,1.27,zN-.04,false);
 mesh(Bx(.04,.25,.06),M(0x444a4e,{metalness:.6}),dX-.12,1.2,zN-.07,false);mesh(Bx(.04,.25,.06),M(0x444a4e,{metalness:.6}),dX+.12,1.2,zN-.07,false);
 mesh(Bx(2.2,.12,.6),M(0x3a3d42),dX,.06,zN-.3,false);
 {const t=cv(256,96,(g,w,h)=>{g.fillStyle='#8c9196';g.fillRect(0,0,w,h);for(let i=0;i<3;i++){g.fillStyle='#dfe6ea';g.fillRect(8+i*82,8,74,h-16);g.fillStyle='#ffffff';g.fillRect(16+i*82,16,26,34);g.fillRect(46+i*82,22,28,40)}});
  mesh(Bx(2.6,.95,.1),[grey,grey,grey,grey,grey,M(0xffffff,{map:t,roughness:.3})],dX-3.4,1.75,zN-.05,false)}
}
// ส่วนต่อเติมหลังอาคาร 1 (ฝั่งอาคาร 4): สูงเท่าชั้น 1 ของอาคาร 1, ยาวเท่าความกว้างอาคาร 4 (17 ม.), กว้าง 3 ม.
// + ทางเดินกว้าง 2 ม. ระหว่างส่วนต่อเติมกับอาคาร 4 มีหลังคาเชื่อมถึงกันที่ระดับขอบล่างชายคาอาคาร 4
{const b4=B[3],b1=B[4],Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d),x0=b4.cx-b4.ex/2,x1=b4.cx+b4.ex/2,ax=(x0+x1)/2,aw=x1-x0,
  zA1=b1.z0,zA0=zA1-3,zW0=b4.z0+b4.ez,Y=b4.eaveY,base=b1.base;
 const wh=M(0xf4f4f1,{roughness:.85}),bs=M(0xd9dad6,{roughness:.9}),gl=M(0x1d2a35,{roughness:.15,metalness:.5}),fr=M(0x2b3036,{metalness:.5,roughness:.4});
 // โถงทางเข้ากลางส่วนต่อเติม ตรงกับประตูกลางอาคาร 4: เปิดโล่งด้านทางเดิน, บันไดขึ้นระดับพื้นอาคาร 1, ประตูหลังอาคาร 1 อยู่ที่แนวผนังหลังตัวอาคาร
 const hx=b4.cx,hw=3.2,hL=hx-hw/2,hR=hx+hw/2,zc=(zA0+zA1)/2,dk=M(0xe4e5e1,{roughness:.9});
 for(const [a,c] of[[x0,hL],[hR,x1]]){const w=c-a,cx=(a+c)/2;
  mesh(Bx(w+(a===x0?.1:0)+(c===x1?.1:0),base,3.2),bs,cx+(a===x0?-.05:0)+(c===x1?.05:0),base/2,zc);         // ฐานยกพื้น (ต่อจากอาคาร 1)
  const an=mesh(Bx(w,Y-base,3),wh,cx,base+(Y-base)/2,zc);an.userData.id='b1';pick.push(an)}               // ตัวส่วนต่อเติม ซ้าย/ขวาของโถง
 mesh(Bx(hw,Y-3.5,3),wh,hx,3.5+(Y-3.5)/2,zc);                                                            // คานทับหลังเหนือโถง
 mesh(Bx(aw+.3,.3,3.3),M(0x8d9097),ax,Y,zc,false);                                                        // ขอบหลังคา
 // พื้นโถง + บันได 5 ขั้นจากทางเดินขึ้นระดับพื้นอาคาร 1
 const sr=.25,nS=5,rs=base/nS,zL=zA0+sr*nS;
 mesh(Bx(hw,base,zA1-zL),dk,hx,base/2,(zL+zA1)/2);
 for(let k=0;k<nS;k++){const h=rs*(k+1);mesh(Bx(hw,h,sr),dk,hx,h/2,zA0+sr*(k+.5))}
 mesh(Bx(hw,.02,zA1-zA0),M(0xf3f3f1),hx,3.49,zc,false);                                                    // ฝ้าโถง
 mesh(Bx(1.2,.06,.15),M(0xfffbe8,{emissive:0xfff3c8,emissiveIntensity:.4}),hx,3.45,zc,false);
 // ประตูหลังอาคาร 1 (กระจกบานคู่ กรอบอะลูมิเนียม) ที่แนวผนังหลังตัวอาคาร
 {const dw=1.8,dh=2.4,al=M(0xc0c5ca,{metalness:.8,roughness:.3});
  mesh(Bx(dw,dh,.06),gl,hx,base+dh/2,zA1-.03,false);mesh(Bx(.06,dh,.1),al,hx,base+dh/2,zA1-.06,false);
  for(const s of[-1,1]){mesh(Bx(.08,dh+.1,.12),al,hx+s*dw/2,base+dh/2,zA1-.06,false);mesh(Bx(.03,.5,.04),al,hx+s*.12,base+1.1,zA1-.1,false)}
  mesh(Bx(dw+.16,.08,.12),al,hx,base+dh+.04,zA1-.06,false);
  mesh(Bx(hw,3.5-base-dh-.08,.06),wh,hx,(base+dh+.08+3.5)/2,zA1-.03,false)}                                  // ผนังเหนือประตู
 // หน้าต่างด้านทางเดิน (ฝั่งอาคาร 4) เว้นช่องโถง และด้านถนน
 for(let x=x0+1.6;x<x1-1;x+=3.2){if(x+.85>hL-.3&&x-.85<hR+.3)continue;mesh(Bx(1.6,1.3,.06),gl,x,base+1.9,zA0-.03,false);mesh(Bx(1.7,.06,.1),fr,x,base+1.25,zA0-.05,false);mesh(Bx(1.7,.06,.1),fr,x,base+2.55,zA0-.05,false)}
 mesh(Bx(.06,1.3,1.6),gl,x1+.03,base+1.9,zc,false);
 // ประตูทางเข้ากลางอาคาร 4 ด้านที่ติดอาคาร 1 (ตรงกับโถง/ประตูหลังอาคาร 1)
 {const z4=zW0,dw=1.8,dh=2.3,gy=M(0x9ea3a6,{metalness:.3,roughness:.5}),fr2=M(0x6f7477,{metalness:.4,roughness:.5});
  mesh(Bx(dw,dh,.06),gy,hx,dh/2+.12,z4+.03,false);mesh(Bx(.04,dh,.08),fr2,hx,dh/2+.12,z4+.05,false);
  for(const s of[-1,1]){mesh(Bx(.08,dh+.1,.1),fr2,hx+s*dw/2,dh/2+.12,z4+.05,false);mesh(Bx(.4,.6,.07),gl,hx+s*.45,1.75,z4+.07,false);mesh(Bx(.04,.25,.06),M(0x444a4e,{metalness:.6}),hx+s*.12,1.2,z4+.09,false)}
  mesh(Bx(dw+.16,.08,.1),fr2,hx,dh+.16,z4+.05,false);mesh(Bx(2.4,.12,.8),M(0x3a3d42),hx,.06,z4+.4,false)}
 // ทางเดิน 2 ม. + หลังคาเชื่อม (ท็อปเสมอขอบล่างชายคาอาคาร 4 / หลังคาส่วนต่อเติม)
 const wz=(zW0+zA0)/2,wl=zA0-zW0;
 mesh(Bx(aw,.04,wl),M(0xb9bcbf,{roughness:1}),ax,.13,wz,false);
 const rz0=zW0+1.2,rl=zA0-rz0,rc=(rz0+zA0)/2;                                                          // หลังคาเริ่มที่ขอบนอกชายคาอาคาร 4 (ยื่น 1.2 ม.)
 const rf=mesh(Bx(aw+.6,.15,rl),M(0xe9eaec,{roughness:.6,metalness:.2}),ax,Y-.075,rc);rf.userData.id='b1';pick.push(rf);
 mesh(Bx(aw+.6,.02,rl),M(0xf6f6f4),ax,Y-.16,rc,false);                                                  // ฝ้าใต้หลังคา
 for(const x of[x0-.2,x1+.2])mesh(Bx(.06,.25,rl),M(0x2f8a99,{metalness:.3,roughness:.5}),x,Y-.12,rc,false);  // ขอบหลังคาสองด้าน
 // ขอบทางเดินทาสีแดง-ขาว
 for(let x=x0;x<x1;x+=.6)for(const z of[zW0+.06,zA0-.06])if(!(x+.6>hx-(z<zA0-1?1.2:hw/2)&&x<hx+(z<zA0-1?1.2:hw/2)))mesh(Bx(.6,.12,.12),M(((x-x0)/.6|0)%2?0xf1f1ef:0xc8262c,{roughness:.6}),x+.3,.19,z,false);
 // โคมไฟใต้หลังคาเชื่อม
 for(let x=x0+2;x<x1;x+=4)mesh(Bx(1.2,.06,.12),M(0xfffbe8,{emissive:0xfff3c8,emissiveIntensity:.4}),x,Y-.19,rc,false)}
// ข้างอาคาร 1 ฝั่งถนน: ทางเดินต่อจากทางเดินมีหลังคาออกไปถึงถนนโรงงาน, ทางเท้าเลียบถนน,
// สวนดอกไม้ข้างอาคาร 1 + ต้นไม้ 3 ต้นด้านหลังอาคาร 1 (ติดทางเดิน), ศาลาเรือนไทยหลังเล็ก 2×2 ม. หลังอาคาร 1 ฝั่งอาคาร 4 ข้างส่วนต่อเติม
{const b4=B[3],b1=B[4],Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d),Cy=(a,b,h,n=12)=>new THREE.CylinderGeometry(a,b,h,n);
 const zW0=b4.z0+b4.ez,zA0=b1.z0-3,xA=b4.cx+b4.ex/2,xR=b1.cx+b1.ex/2,xRd=rdX-rdW/2,zF=b1.z0+b1.ez;
 const conc=M(0xc4c6c9,{roughness:1}),curbW=M(0xf1f1ef,{roughness:.6}),curbR=M(0xc8262c,{roughness:.6});
 const curb=(xa,xb,z)=>{for(let x=xa;x<xb-.05;x+=.6)mesh(Bx(Math.min(.6,xb-x),.12,.12),((x-xa)/.6|0)%2?curbW:curbR,x+Math.min(.6,xb-x)/2,.19,z,false)};
 // ทางเดินต่อออกถนน (กว้างเท่าทางเดินเดิม 2 ม.)
 mesh(Bx(xRd-xA,.06,zA0-zW0),conc,(xA+xRd)/2,.14,(zW0+zA0)/2,false);
 curb(xA,xRd,zW0+.06);curb(xA,xA+.8,zA0-.06);curb(xA+2.0,xRd-1.6,zA0-.06);                    // เว้นขอบหน้าบันไดศาลา
 // ทางเท้าเลียบถนน กว้าง 1.5 ม. จากทางเดินถึงหน้าอาคาร 1
 const xP0=xRd-1.6,xP1=xRd-.1;mesh(Bx(xP1-xP0,.06,zF+1-zA0),conc,(xP0+xP1)/2,.14,(zA0+zF+1)/2,false);
 // พื้นสวน (หญ้า) ข้างส่วนต่อเติมและข้างอาคาร 1
 const gx0=xR+.7,gx1=xP0-.15,grs=M(0x6f9f4a,{roughness:1}),edge=M(0x8a6a4a,{roughness:1});
 mesh(Bx(gx1-xA-.2,.08,3-.2),grs,(xA+.2+gx1)/2,.15,zA0+1.5,false);                                       // ข้างส่วนต่อเติม
 mesh(Bx(gx1-gx0,.08,zF-b1.z0),grs,(gx0+gx1)/2,.15,(b1.z0+zF)/2,false);                                 // ข้างอาคาร 1
 // แปลงดอกไม้ขอบไม้ + ดอกไม้หลายสี
 const fC=[0xe0447a,0xf2c21b,0xd8342c,0x9b4fd0,0xf28a1a,0xffffff],lfM=M(0x4f8a3a,{roughness:1});
 const bed=(cx,cz,w,d,seed)=>{mesh(Bx(w,.22,d),M(0x5b4636,{roughness:1}),cx,.2,cz,false);
  for(const [x,z,ww,dd] of[[cx,cz-d/2,w,.08],[cx,cz+d/2,w,.08],[cx-w/2,cz,.08,d],[cx+w/2,cz,.08,d]])mesh(Bx(ww,.26,dd),edge,x,.22,z,false);
  let k=seed;for(let x=cx-w/2+.25;x<cx+w/2-.15;x+=.42)for(let z=cz-d/2+.25;z<cz+d/2-.15;z+=.42){k=(k*37+11)%97;
   mesh(new THREE.SphereGeometry(.2,6,5),lfM,x,.42,z,false);mesh(new THREE.SphereGeometry(.09,6,4),M(fC[k%6],{roughness:.8}),x+.05,.6,z-.04,false)}};
 bed((xA+4.2+gx1)/2,zA0+1.5,gx1-xA-4.6,1.4,3);                                                      // ถัดจากศาลา
 bed((gx0+gx1)/2,b1.z0+1.6,gx1-gx0-.6,1.6,7);
 bed(gx0+.6,b1.z0+6.5,.9,5.2,13);                                                                     // แนวดอกไม้ชิดผนังอาคาร 1
 bed((gx0+1.4+gx1)/2,b1.z0+4.6,gx1-gx0-2.2,1.6,19);bed((gx0+1.4+gx1)/2,b1.z0+7.4,gx1-gx0-2.2,1.6,29);   // แปลงดอกไม้ด้านหน้า
 // แนวต้นไม้ประดับข้างอาคาร 1 หลังน้ำพุ: ลีลาวดี 3 ต้น (ดอกขาว/ชมพู) สลับพุ่มไม้ตัดทรงกลม + ขอบพุ่มเตี้ย
 {const trk=M(0x8a7a66,{roughness:1}),lfP=M(0x3f7f35,{roughness:.9}),bx=M(0x3e7a33,{roughness:1}),fw=[M(0xfbf6e8,{roughness:.6}),M(0xf2a3c0,{roughness:.6})];
  const plumeria=(x,z,sc,fc)=>{mesh(Cy(.12*sc,.18*sc,1.3*sc,8),trk,x,.2+.65*sc,z);
   for(let k=0;k<5;k++){const a=k/5*Math.PI*2+sc,dx=Math.cos(a),dz=Math.sin(a),L=1.1*sc,br=mesh(Cy(.05*sc,.08*sc,L,6),trk,x+dx*L*.3,.2+1.3*sc+L*.38,z+dz*L*.3);
    br.rotation.set(dz*.7,0,-dx*.7);const tx=x+dx*L*.6,tz=z+dz*L*.6,ty=.2+1.3*sc+L*.78;
    mesh(new THREE.SphereGeometry(.45*sc,8,6),lfP,tx,ty,tz).scale.y=.6;
    for(let f=0;f<5;f++){const b=f/5*Math.PI*2;mesh(new THREE.SphereGeometry(.08*sc,6,4),fw[fc],tx+Math.cos(b)*.25*sc,ty+.18*sc,tz+Math.sin(b)*.25*sc,false)}}};
  const zT=zF-1.1;plumeria(gx0+1.9,zT,1.15,1);plumeria(SHRINE_X,zT,1.3,0);plumeria(gx1-1.2,zT,1.1,1);
  for(const x of[(gx0+1.9+SHRINE_X)/2,(SHRINE_X+gx1-1.2)/2])mesh(new THREE.SphereGeometry(.55,10,8),bx,x,.7,zT);
  mesh(Bx(gx1-gx0-1.2,.5,.45),bx,(gx0+.8+gx1)/2,.4,zF-.3)}                                                                 // พุ่มเตี้ยขอบสวนด้านน้ำพุ
 // ต้นไม้ 3 ต้นด้านหลังอาคาร 1 (ริมทางเดิน)
 for(const [x,z] of[[xA+5.0,zA0+.9],[(xA+4.2+gx1)/2+.8,zA0+.9],[gx1-1.2,zA0+.9]]){mesh(Cy(.16,.26,3.2,8),M(0x6b4a2e),x,1.75,z);
  const c=mesh(new THREE.SphereGeometry(1.7,12,10),M(0x4a8a40),x,4.4,z);c.scale.y=1.05}
 // ศาลาเรือนไทยหลังเล็ก 2×2 ม. ชิดส่วนต่อเติม (ไม้สัก หลังคาจั่วซ้อน 2 ชั้น กระเบื้องส้ม ปั้นลมเขียว ช่อฟ้า/หางหงส์สีทอง) ม้านั่ง 2 ข้าง บันไดลงทางเดิน
 const sw=2,sl=2,sx=xA+.4+sw/2,sz=zA0+1.5,pH=.4,cH=2.1;
 const wd=M(0x8a5a32,{roughness:.75}),wdD=M(0x6a4122,{roughness:.8}),tile=M(0xc5532c,{roughness:.6}),grn=M(0x2f6b3a,{roughness:.6}),gold=M(0xd9a628,{metalness:.7,roughness:.35}),cem=M(0xd8d2c4,{roughness:.9});
 mesh(Bx(sw+.4,pH,sl+.4),cem,sx,pH/2,sz);mesh(Bx(sw+.2,.06,sl+.2),wd,sx,pH+.03,sz);                       // ฐานปูน + พื้นไม้
 for(let k=0;k<2;k++)mesh(Bx(.9,pH*(2-k)/2,.25),cem,sx,pH*(2-k)/4,sz-sl/2-.2-.125-k*.25);                 // บันไดลงทางเดิน
 for(const a of[-1,1])for(const b of[-1,1]){const x=sx+a*(sw/2-.08),z=sz+b*(sl/2-.08);mesh(Cy(.07,.08,cH,10),wd,x,pH+cH/2,z);mesh(Bx(.2,.1,.2),wdD,x,pH+.05,z)}
 for(const a of[-1,1])mesh(Bx(.12,.18,sl),wdD,sx+a*(sw/2-.08),pH+cH,sz);for(const b of[-1,1])mesh(Bx(sw,.18,.12),wdD,sx,pH+cH,sz+b*(sl/2-.08));
 for(const a of[-1,1]){mesh(Bx(.35,.05,sl-.35),wd,sx+a*(sw/2-.3),pH+.42,sz);for(const z of[-.6,.6])mesh(Bx(.3,.4,.06),wdD,sx+a*(sw/2-.3),pH+.2,sz+z);
  mesh(Bx(.05,.06,sl-.2),wd,sx+a*(sw/2-.06),pH+.8,sz);for(let z=-sl/2+.3;z<sl/2-.2;z+=.3)mesh(Bx(.03,.34,.03),wdD,sx+a*(sw/2-.06),pH+.6,sz+z,false)}
 // หลังคาจั่วซ้อน 2 ชั้น (สันตามแกน z)
 const gable=(w,h,len,y,m)=>{const sh=new THREE.Shape();sh.moveTo(-w/2,0);sh.lineTo(0,h);sh.lineTo(w/2,0);sh.lineTo(-w/2,0);
  return mesh(new THREE.ExtrudeGeometry(sh,{depth:len,bevelEnabled:false}).translate(0,y,-len/2),m,sx,0,sz)};
 const yR=pH+cH+.09,w2=sw+.3,h2=1.25,y2=yR+.3,l2=sl+.4;
 gable(sw+1.0,.45,sl+.8,yR,tile);gable(w2,h2,l2,y2,tile);
 const ang=Math.atan2(h2,w2/2),L=Math.hypot(h2,w2/2);
 for(const zz of[-1,1]){const z=sz+zz*l2/2;
  for(const a of[-1,1]){const pl=mesh(Bx(L+.15,.1,.07),grn,sx+a*w2/4,y2+h2/2,z+zz*.02,false);pl.rotation.z=-a*ang}   // ปั้นลม
  {const sh=new THREE.Shape();sh.moveTo(-(w2-.15)/2,0);sh.lineTo(0,h2-.1);sh.lineTo((w2-.15)/2,0);sh.lineTo(-(w2-.15)/2,0);
   mesh(new THREE.ShapeGeometry(sh),M(0x7a4a26,{roughness:.8,side:THREE.DoubleSide}),sx,y2+.03,z-zz*.02,false)}         // หน้าบัน
  const cf=mesh(Cy(.015,.06,.5,6),gold,sx,y2+h2+.2,z+zz*.1);cf.rotation.x=zz*.55;                                         // ช่อฟ้า
  for(const a of[-1,1]){const hh=mesh(Cy(.015,.05,.3,6),gold,sx+a*w2/2,y2+.08,z+zz*.05);hh.rotation.z=-a*.7}}            // หางหงส์
 mesh(Bx(.1,.1,l2+.1),grn,sx,y2+h2+.02,sz,false);                                                                        // สันหลังคา
 label({name:'ศาลาเรือนไทย',w:sw,l:sl,h:+(y2+h2).toFixed(1),cz:sz,lx:sx})}
// เครื่องกำเนิดไฟฟ้าสำรองของอาคาร 5 (ตามรูปจริง): ติดผนังด้านหลัง (ตะวันตก) ฝั่งขวา (ทางอาคาร 4) ด้านยาวแนบผนังอาคาร
// ตู้ครอบเก็บเสียงสีครีม แบ่ง 2 ตอนด้วยแถบดำ, ประตูมีบานตะแกรงระบาย + มือจับดำ, ปลายด้านถนนมีตะแกรงใหญ่ + ปุ่มหยุดฉุกเฉิน,
// ฐานแชสซีเหล็กดำมีหูยก, ไฟสัญญาณแดง-เขียวบนหลังตู้, ตั้งบนแท่นคอนกรีต
{const b=B[2],xW=b.cx-b.ex/2,z1=b.z0+b.ez,Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d);
 const GL=4.2,GW=1.5,GH=1.85,pad=.22,sk=.28,gx=xW-1.6-GW/2,gz=z1-.8-GL/2,y0=pad+sk;
 const cr=M(0xe9e3d3,{roughness:.6,metalness:.15}),crD=M(0xddd6c4,{roughness:.6,metalness:.15}),bk=M(0x1e2124,{roughness:.6,metalness:.3});
 const grT=cv(64,64,(g,w,h)=>{g.fillStyle='#d9d2bf';g.fillRect(0,0,w,h);g.fillStyle='#4a4740';for(let y=4;y<h;y+=10)for(let x=4;x<w;x+=10)g.fillRect(x,y,7,6)}),
  gr=(rw,rh)=>{const t=grT.clone();t.needsUpdate=true;t.repeat.set(rw/.12,rh/.12);return M(0xffffff,{map:t,roughness:.7})};
 mesh(Bx(GW+1.2,pad,GL+1.0),M(0xc4c6c8,{roughness:.95}),gx-.2,pad/2,gz);                                       // แท่นคอนกรีต
 mesh(Bx(GW+.1,sk,GL+.1),bk,gx,pad+sk/2,gz);                                                                    // แชสซีดำ
 for(const dz of[-1,1])for(const dx of[-1,1]){const l=mesh(Bx(.12,.32,.32),bk,gx+dx*(GW/2+.08),pad+.2,gz+dz*(GL/2-.35));}   // หูยก
 const body=mesh(Bx(GW,GH,GL),[cr,cr,crD,cr,cr,cr],gx,y0+GH/2,gz);
 mesh(Bx(GW+.02,.06,GL+.02),crD,gx,y0+GH-.05,gz,false);                                                       // ขอบบน
 const zs=gz-GL/2+1.35;mesh(Bx(GW+.03,GH,.16),bk,gx,y0+GH/2,zs,false);mesh(Bx(.16,.04,.16),bk,gx,y0+GH+.02,zs,false);   // แถบดำแบ่งตอน
 // ด้านทางเดิน (ฝั่งนอก -X): ประตู + ตะแกรง + มือจับ
 const xo=gx-GW/2-.01,doors=[[gz-GL/2+.35,.6],[gz-GL/2+.95,.6],[zs+.45,.65],[zs+1.15,.75],[gz+GL/2-.75,1.0]];
 for(const [z,w] of doors){mesh(Bx(.01,GH-.25,.02),crD,xo,y0+GH/2,z-w/2,false)}
 for(const [z,h,y] of[[gz-GL/2+.65,.35,y0+1.25],[gz-GL/2+.65,.35,y0+.45],[zs+.45,.35,y0+1.25],[zs+.45,.3,y0+.35],[zs+1.15,.35,y0+1.45],[zs+1.15,.35,y0+.85],[zs+1.15,.35,y0+.3]])
  mesh(Bx(.015,h,.4),gr(.4,h),xo-.005,y,z,false);
 for(const z of[gz-GL/2+.95,zs+.8,zs+.8])mesh(Bx(.04,.18,.07),bk,xo-.02,y0+1.25,z,false);
 for(const [z,y] of[[zs+.6,y0+1.0],[zs+.6,y0+1.55],[zs+.6,y0+.4],[gz-GL/2+.95,y0+.7]])mesh(Bx(.03,.14,.06),bk,xo-.02,y,z,false);
 mesh(Bx(.012,.25,.32),M(0xf2f2f0),xo-.01,y0+.95,zs+.3,false);                                                 // ป้ายคำเตือน
 // ปลายด้านทิศอาคาร 4 (+Z): แผงตะแกรงใหญ่ + ปุ่มหยุดฉุกเฉิน + QR
 const ze=gz+GL/2+.01;mesh(Bx(GW-.2,GH-.5,.01),crD,gx,y0+GH/2-.1,ze,false);
 mesh(Bx(GW-.6,.32,.015),gr(GW-.6,.32),gx-.05,y0+GH-.55,ze+.005,false);
 {const eb=mesh(Bx(.18,.18,.05),bk,gx+GW/2-.12,y0+GH-.6,ze+.01,false);mesh(new THREE.CylinderGeometry(.045,.045,.03,14).rotateX(Math.PI/2),M(0xc81e1e),gx+GW/2-.12,y0+GH-.6,ze+.05,false)}
 mesh(Bx(.13,.15,.01),M(0xf5f5f5),gx-GW/2+.2,y0+GH-.55,ze+.01,false);
 // ไฟสัญญาณแดง-เขียวบนหลังตู้
 {const tx=gx+GW/2-.25,tz=gz+GL/2-.3,ty=y0+GH;mesh(new THREE.CylinderGeometry(.05,.05,.18,12),M(0xd8dadc),tx,ty+.09,tz);
  mesh(new THREE.CylinderGeometry(.055,.055,.09,12),M(0x1fae4b,{emissive:0x1fae4b,emissiveIntensity:.5}),tx,ty+.23,tz);
  mesh(new THREE.CylinderGeometry(.055,.055,.09,12),M(0xd8262c,{emissive:0xd8262c,emissiveIntensity:.3}),tx,ty+.32,tz);
  mesh(new THREE.CylinderGeometry(.05,.05,.02,12),M(0x9ea3a6),tx,ty+.375,tz)}
 label({name:'เครื่องกำเนิดไฟฟ้าสำรอง',w:GW,l:GL,h:+(y0+GH).toFixed(1),cz:gz,lx:gx});zone('o_gen',gx,(y0+GH)/2,gz,GW+.3,y0+GH+.4,GL+.3)}
// ===== โคมไฟรอบอาคาร (ติดผนัง/ใต้หลังคา) สว่างเมื่อเวลามืด =====
const glT=cv(128,128,(g,w,h)=>{const r=g.createRadialGradient(64,64,0,64,64,64);r.addColorStop(0,'rgba(255,236,170,1)');r.addColorStop(.35,'rgba(255,214,120,.45)');r.addColorStop(1,'rgba(255,200,100,0)');g.fillStyle=r;g.fillRect(0,0,w,h)});
glT.wrapS=glT.wrapT=THREE.ClampToEdgeWrapping;
const glowM=new THREE.SpriteMaterial({map:glT,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,opacity:0}),
 poolM=new THREE.MeshBasicMaterial({map:glT,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,opacity:0,polygonOffset:true,polygonOffsetFactor:-2}),
 // ไฟรอบอาคาร: หลอด LED T8 ยาว 1.2 ม. แสงขาว (ไฟถนนยังใช้ lampM/glowM/poolM สีโทนอุ่นเหมือนเดิม)
 glWT=cv(128,128,(g,w,h)=>{const r=g.createRadialGradient(64,64,0,64,64,64);r.addColorStop(0,'rgba(255,255,255,1)');r.addColorStop(.35,'rgba(235,244,255,.45)');r.addColorStop(1,'rgba(225,238,255,0)');g.fillStyle=r;g.fillRect(0,0,w,h)}),
 tubeM=new THREE.MeshStandardMaterial({color:0xf4f8ff,emissive:0xf2f7ff,emissiveIntensity:.1,roughness:.3}),
 glowW=new THREE.SpriteMaterial({map:glWT,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,opacity:0}),
 poolW=new THREE.MeshBasicMaterial({map:glWT,blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,opacity:0,polygonOffset:true,polygonOffsetFactor:-2}),
 batG=new THREE.BoxGeometry(1.26,.04,.07),tubeG=new THREE.CylinderGeometry(.0135,.0135,1.2,10).rotateZ(Math.PI/2),capG=new THREE.CylinderGeometry(.02,.02,.04,10).rotateZ(Math.PI/2),batM=M(0xe9ebee,{roughness:.5,metalness:.2}),
 fixM=M(0x4a4f57,{metalness:.5,roughness:.5}),lensG=new THREE.BoxGeometry(.3,.03,.22),fixG=new THREE.BoxGeometry(.38,.14,.28),poolG=new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2);
const lamp=(x,y,z,nx,nz,pr)=>{const ox=x+nx*.2,oz=z+nz*.2,ry=nx?Math.PI/2:0;
 const f=new THREE.Mesh(batG,batM);f.position.set(ox,y,oz);f.rotation.y=ry;scene.add(f);                // รางหลอด (ขนานผนัง)
 const l=new THREE.Mesh(tubeG,tubeM);l.position.set(ox,y-.045,oz);l.rotation.y=ry;scene.add(l);            // หลอด LED T8
 for(const e of[-.61,.61]){const c=new THREE.Mesh(capG,batM);c.position.set(ox+(ry?0:e),y-.045,oz+(ry?e:0));c.rotation.y=ry;scene.add(c)}  // ขั้วหลอด
 const sp=new THREE.Sprite(glowW);sp.position.set(ox+nx*.25,y-.12,oz+nz*.25);sp.scale.set(2.6,1.3,1);scene.add(sp);
 const pl=new THREE.Mesh(poolG,poolW);pl.position.set(x+nx*pr*.5,.2,z+nz*pr*.5);pl.scale.set(pr*2,1,pr*2);scene.add(pl)};
{const E=b=>b.cx+b.ex/2,Wd=b=>b.cx-b.ex/2,w0=B[0],f0=B[1],b5=B[2],b4=B[3],b1=B[4];
 // โกดัง
 [8,21,34,47].forEach(z=>{lamp(Wd(w0),6.5,z,-1,0,5);lamp(E(w0),6.5,z,1,0,5)});
 [-7,7].forEach(o=>{lamp(w0.cx+o,6.5,0,0,-1,5);lamp(w0.cx+o*.85,5.5,gz0,0,1,5)});
 [-4.5,4.5].forEach(o=>lamp(w0.cx+o,7.6,gz0+6,0,0,5));
 // โรงงาน
 for(let k=0;k<6;k++)lamp(Wd(f0),6,f0.z0+10+k*20,-1,0,5);
 for(let z=f0.z0+6;z<f0.z0+f0.ez;z+=12)lamp(16.1,3.6,z,1,0,4);
 [-5,5].forEach(o=>{lamp(f0.cx+o,7,f0.z0,0,-1,5);lamp(f0.cx+o*1.6,6.2,f0.z0+f0.ez+.05,0,1,5)});
 // อาคาร 5
 [200,206].forEach(z=>{lamp(Wd(b5),4,z,-1,0,5)});[201,207,213].forEach(z=>lamp(E(b5)+2.2,3.75,z,0,0,4));
 [-5,5].forEach(o=>{lamp(b5.cx+o,4,b5.z0,0,-1,4);lamp(b5.cx+o,4,b5.z0+b5.ez,0,1,5)});
 // อาคาร 4 (ฝั่งตะวันออกส่องลานจอดรถ) — โคมติดผนังใต้ชายคา
 [9,22,35,48].forEach(o=>{lamp(Wd(b4),3.6,b4.z0+o,-1,0,5);lamp(E(b4),3.6,b4.z0+o,1,0,6)});
 [-4,4].forEach(o=>lamp(b4.cx+o,3.6,b4.z0+b4.ez,0,1,5));lamp(b4.cx+5,3.6,b4.z0,0,-1,4);
 // อาคาร 1
 [-7,0,7].forEach(o=>lamp(b1.cx+o,3.5,b1.z0+b1.ez,0,1,5));lamp(Wd(b1),3.5,b1.z0+5,-1,0,5);lamp(E(b1),3.5,b1.z0+5,1,0,5);
 // โรงจอดมอเตอร์ไซค์ 3 หลัง
 const mlx=mxs+1.325;[mzf-15,mzf-9,mzf-3,mzf-33.5,mzf-27.5,mzf-21.5].forEach(z=>lamp(mlx,2.5,z,0,0,4));
 [-2,-1,0,1,2].forEach(k=>lamp(mlx,2.5,fc.z0+15+k*6,0,0,4));
 // โรงจอดรถหน้าอาคาร 1 และป้อม รปภ.
 [-8,-2.7,2.7,8].forEach(o=>lamp(b1.cx+o,2.95,b1.z0+b1.ez+11.5,0,0,4.5));lamp(28.05+RXS,2.72,TOTAL+10,-1,0,5);   // โคมป้อม รปภ.: ติดใต้ชายคาหลังคาเหนือหน้าต่าง (ผนังหน้าต่างอยู่ที่ x = 28.1+RXS)
 // แสงจากโคมไฟถนน
 for(const z of LAMPZ){const sp=new THREE.Sprite(glowM);sp.position.set(24.5+RXS,8.8,z);sp.scale.set(4,4,1);scene.add(sp);const pl=new THREE.Mesh(poolG,poolM);pl.position.set(24.5+RXS,.2,z);pl.scale.set(16,1,16);scene.add(pl)}}
// แสงฟุ้งของไฟถนนหลัก (กลางคืน): ไล่ระดับแบบ gaussian ไม่มีขอบ — ความเข้มตามเวลามืดใน setTime()
//   RLHALO = แสงฟุ้งรอบโคม (กว้าง ~9 ม. จางมาก) · RLCORE = จุดสว่างที่หน้าโคม · RLPOOL = แสงตกกระทบผิวถนน (จางออกช้า ๆ ต่อกันระหว่างต้น)
const _soft=(st,c)=>{const t=cv(256,256,(g,w,h)=>{const r=g.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);st.forEach(([o,a])=>r.addColorStop(o,`rgba(${c},${a})`));g.fillStyle=r;g.fillRect(0,0,w,h)});t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;return t};
const _add=o=>Object.assign({transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false},o);
const RLHALO=new THREE.SpriteMaterial(_add({map:_soft([[0,.5],[.12,.32],[.3,.13],[.55,.04],[1,0]],'255,226,170')})),
 RLCORE=new THREE.SpriteMaterial(_add({map:_soft([[0,1],[.2,.75],[.45,.22],[1,0]],'255,246,222')})),
 RLPOOL=new THREE.MeshBasicMaterial(_add({map:_soft([[0,.55],[.2,.42],[.42,.22],[.65,.08],[.85,.02],[1,0]],'255,214,150'),polygonOffset:true,polygonOffsetFactor:-2}));
// ===== ปั๊มน้ำมัน (ฝั่งโรงงาน ก่อนถึงทางโค้ง): ลานคอนกรีต + ทางเข้า/ออก 2 ช่อง + หลังคาคลุมหัวจ่าย + ตู้จ่าย 4 ตู้ + ร้านสะดวกซื้อ + ป้ายราคา + รถเติมน้ำมัน 3 คัน =====
//   สีประจำปั๊มแบบกลาง ๆ (เขียวอมฟ้า + เหลือง) ไม่อิงแบรนด์จริง ; ไฟใต้หลังคา/ป้ายใช้ lampM (สว่างขึ้นตอนกลางคืน)
{const G=GAS,cx=(G.x0+G.x1)/2,Bx=(a,b,c)=>new THREE.BoxGeometry(a,b,c),con=M(0xa9acb1,{roughness:.92}),wh=M(0xf4f4f2,{roughness:.5}),ac=M(0x14806a,{roughness:.45}),ac2=M(0xf2b632,{roughness:.45});
 mesh(Bx(G.x1-G.x0,.2,G.z1-G.z0),con,cx,.1,(G.z0+G.z1)/2,false);                                                     // ลานคอนกรีต
 const zr=MRZ-MRH;for(const [a,b] of[[G.x0+3,G.x0+17],[G.x1-17,G.x1-3]])mesh(Bx(b-a,.2,zr-G.z1+.6),con,(a+b)/2,.1,(zr+G.z1-.6)/2,false);   // ทางเข้า/ออก (ข้ามแนวฟุตบาท)
 const zc=G.z1-17,cw=38,cd=18,ch=5.6;
 mesh(Bx(cw,.9,cd),wh,cx,ch+.45,zc);mesh(Bx(cw+.12,.4,cd+.12),ac,cx,ch+.62,zc,false);mesh(Bx(cw+.14,.12,cd+.14),ac2,cx,ch+.2,zc,false);   // หลังคา + แถบสี
 for(let i=0;i<4;i++)for(const dz of[-4.5,4.5])mesh(Bx(5,.05,1.3),lampM,cx-13.5+i*9,ch-.03,zc+dz,false);                // โคมไฟใต้หลังคา
 for(const dz of[-4.5,4.5]){mesh(Bx(30,.25,1.5),M(0xd6d8da,{roughness:.8}),cx,.32,zc+dz,false);                          // เกาะตู้จ่าย
  for(const x of[cx-12,cx+12])mesh(Bx(.5,ch,.5),wh,x,ch/2,zc+dz);                                                       // เสาหลังคา
  for(const x of[cx-6,cx+6]){mesh(Bx(.95,1.9,.62),wh,x,.45+.95,zc+dz);mesh(Bx(.97,.36,.64),ac,x,2.2,zc+dz,false);       // ตู้จ่ายน้ำมัน
   for(const s of[-1,1]){mesh(Bx(.55,.38,.02),glM,x,1.62,zc+dz+s*.32,false);for(const k of[-1,1])mesh(Bx(.12,.3,.08),ac2,x+k*.32,1.05,zc+dz+s*.34,false)}}}   // หน้าจอ + หัวจ่าย
 const z0=G.z0+1.5,sd=10,sx=46;                                                                                       // ร้านสะดวกซื้อด้านหลังลาน (หน้าร้านหันออกถนน)
 mesh(Bx(sx,4.2,sd),wh,cx,2.1,z0+sd/2);G.win=new THREE.MeshStandardMaterial({color:0x26323d,metalness:.3,roughness:.1,emissive:0xfff0c8,emissiveIntensity:.1});mesh(Bx(sx-6,2.8,.12),G.win,cx,1.6,z0+sd+.02,false);   // กระจกหน้าร้าน (ไฟในร้านสว่างตอนกลางคืน)mesh(Bx(sx+.3,.9,sd+.3),ac,cx,4.6,z0+sd/2,false);
 mesh(Bx(sx+.4,.14,sd+.4),ac2,cx,4.1,z0+sd/2,false);for(const x of[cx-3,cx+3])mesh(Bx(.08,2.8,.14),wh,x,1.6,z0+sd+.05,false);   // ประตูกระจกกลาง
 {const t=cv(1024,64,(g,w,h)=>{g.fillStyle='#14806a';g.fillRect(0,0,w,h);g.fillStyle='#ffffff';g.font='bold 40px sans-serif';g.textAlign='center';g.textBaseline='middle';
   g.fillText('FUEL STATION  ·  ร้านสะดวกซื้อ 24 ชม.  ·  CAFÉ',w/2,h/2+2)});t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;
  const sm=new THREE.MeshStandardMaterial({map:t,roughness:.6,emissive:0xffffff,emissiveMap:t,emissiveIntensity:.25});G.signs.push(sm);mesh(new THREE.PlaneGeometry(32,2),sm,cx,4.6,z0+sd+.17,false)}
 {const px=cx,pz=G.z1-3.2,PH=17,BW=4.6,BH=10,fr=M(0x9aa0a6,{metalness:.55,roughness:.4});              // ป้ายราคาน้ำมันเสาสูง 17 ม. (หันหน้าหาทิศรถวิ่งมาทั้งสองทาง) ตัวเลขราคาสีแดง
  for(const dz of[-1.6,1.6])mesh(Bx(.55,PH-BH,.55),fr,px,(PH-BH)/2,pz+dz);mesh(Bx(1.4,.5,4.6),M(0xbfc2c6,{roughness:.9}),px,.25,pz,false);   // ขาเสาคู่ + ฐาน
  mesh(Bx(.7,BH+.3,BW+.3),ac,px,PH-BH/2,pz);
  const t=cv(256,560,(g,w,h)=>{g.fillStyle='#14806a';g.fillRect(0,0,w,h);g.fillStyle='#f2b632';g.fillRect(0,0,w,96);g.fillStyle='#0d3d33';g.font='bold 60px sans-serif';g.textAlign='center';g.fillText('FUEL',w/2,72);
   [['ดีเซล','32.94'],['แก๊สโซฮอล์ 95','36.05'],['แก๊สโซฮอล์ 91','35.68'],['E20','33.44'],['เบนซิน 95','43.66']].forEach(([n,v],i)=>{const y=110+i*88;g.fillStyle='#0a0a0a';g.fillRect(10,y,w-20,80);
    g.fillStyle='#ffffff';g.font='bold 20px sans-serif';g.textAlign='left';g.fillText(n,18,y+24);
    g.shadowColor='rgba(255,40,40,.9)';g.shadowBlur=10;g.fillStyle='#ff2a2a';g.font='bold 50px monospace';g.textAlign='right';g.fillText(v,w-16,y+70);g.shadowBlur=0})});
  t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;
  const sm=new THREE.MeshStandardMaterial({map:t,roughness:.55,emissive:0xffffff,emissiveMap:t,emissiveIntensity:.3});G.signs.push(sm);
  for(const s of[-1,1]){const pl=mesh(new THREE.PlaneGeometry(BW,BH),sm,px+s*.36,PH-BH/2,pz,false);pl.rotation.y=s*Math.PI/2}}
 // ไฟส่องสว่างปั๊ม: แสงตกกระทบพื้นใต้หลังคา + แสงฟุ้งรอบโคมใต้หลังคา + เสาไฟสปอตไลต์ 4 มุมลาน + หน้าร้าน (สว่างตามเวลามืด ใช้วัสดุชุดเดียวกับไฟถนน)
 {const pg=new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),pool=(x,z,sx,sz)=>{const o=mesh(pg,RLPOOL,x,.24,z,false);o.scale.set(sx,1,sz);o.renderOrder=1;o.receiveShadow=false},
   halo=(x,y,z,sz,m=RLHALO)=>{const sp=new THREE.Sprite(m);sp.position.set(x,y,z);sp.scale.set(sz,sz,1);sp.renderOrder=3;scene.add(sp)};
  pool(cx,zc,46,26);pool(cx,zc,30,16);for(let i=0;i<4;i++)for(const dz of[-4.5,4.5])halo(cx-13.5+i*9,ch-.3,zc+dz,5);
  pool(cx,z0+sd+5,48,12);                                                                                                   // หน้าร้าน
  const pm=M(0x9aa0a6,{metalness:.55,roughness:.45});
  for(const [x,z] of[[G.x0+2,G.z0+2],[G.x1-2,G.z0+2],[G.x0+20,G.z1-1.5],[G.x1-20,G.z1-1.5]]){mesh(new THREE.CylinderGeometry(.09,.15,9,10),pm,x,4.5,z);
   const hx=x+(x<cx?1:-1)*.5,hz=z+(z<zc?1:-1)*.5;mesh(Bx(.7,.35,.7),M(0x4a4f57,{metalness:.5,roughness:.5}),hx,9,hz);mesh(Bx(.6,.05,.6),lampM,hx,8.8,hz,false);
   halo(hx,8.7,hz,7);halo(hx,8.7,hz,1.4,RLCORE);pool(x+(cx-x)*.25,z+(zc-z)*.25,26,26)}}

 const wG=new THREE.CylinderGeometry(.33,.33,.22,14).rotateX(Math.PI/2),tyG=M(0x16181b,{roughness:.85});                   // รถที่จอดเติมน้ำมัน
 for(const [x,z,c] of[[cx-6,zc,0xb3242b],[cx+6,zc+7.6,0xf2f2f0],[cx+6,zc-7.6,0x2f3f5a]]){mesh(Bx(4.4,.65,1.76),M(c,{metalness:.45,roughness:.32}),x,.85,z);
  mesh(Bx(2.2,.55,1.6),glM,x-.25,1.45,z,false);mesh(Bx(1.9,.07,1.6),M(c,{metalness:.45,roughness:.32}),x-.3,1.75,z,false);
  for(const dx of[1.4,-1.4])for(const dz of[-.8,.8])mesh(wG,tyG,x+dx,.53,z+dz,false)}}
// ===== ที่ทำการไปรษณีย์บางพลี (ฝั่งตรงข้ามถนน หันหน้าเข้าถนนหลัก) — ตามภาพถ่ายอาคารจริง: อาคารคอนกรีต 2 ชั้นสีขาว หลังคาแบน =====
//   ชั้นล่าง: ผนังฐานสีแดง + หน้าร้านกระจก + ป้ายโค้งสีแดง "ไปรษณีย์บางพลี" เหนือทางเข้า + บันไดขึ้นชั้นบนผนังข้างสีแดง (ด้านขวา)
//   ชั้นบน: ยื่นคลุมด้านหน้า รับด้วยเสาเหลี่ยมสีขาวสูงสองชั้น + แนวหน้าต่างยาว ; ดาดฟ้า: ขอบกันตก + กระบะต้นไม้เขียวเรียงตามขอบ + เสาธงชาติ/ธงเหลือง + ป้ายสีน้ำเงิน
{const P=PO,cx=(P.x0+P.x1)/2,Bx=(a,b,c)=>new THREE.BoxGeometry(a,b,c),wh=M(0xf5f4ef,{roughness:.8}),rd=M(0xd0202c,{roughness:.55}),gr=M(0x8d9096,{roughness:.9}),gn=M(0x4f8f3a,{roughness:.9});
 const zP0=P.z0,zP1=P.z0+17,zf=zP1+2.5,BD=16,BW=34,F1=4.2,F2=4,y0=.2;                                                // zf = หน้าอาคารชั้นล่าง (หันไป -Z = ถนน)
 mesh(Bx(P.x1-P.x0,.2,P.z1-P.z0),M(0xaeb1b5,{roughness:.95}),cx,.1,(P.z0+P.z1)/2,false);                             // ลานคอนกรีตทั้งแปลง
 mesh(Bx(P.x1-P.x0-4,.03,zP1-zP0-2),M(0x4a4d53,{roughness:.9}),cx,.215,(zP0+zP1)/2,false);                           // ลานจอดรถยางมะตอย
 for(let i=0;i<9;i++)mesh(Bx(.12,.02,4.8),M(0xf2f2f0),P.x0+6+i*4.8,.24,zP1-3.6,false);                                // เส้นช่องจอด
 mesh(Bx(10,.08,2.2),M(0xaeb1b5,{roughness:.95}),cx+14,.28,P.z0-1.1,false);                                           // ทางรถเข้า (ทับฟุตบาท)
 // ชั้นล่าง
 mesh(Bx(BW,F1,BD),wh,cx,y0+F1/2,zf+BD/2);mesh(Bx(BW+.05,1.2,BD+.05),rd,cx,y0+.6,zf+BD/2,false);                     // ผนัง + ฐานแดง
 const win=new THREE.MeshStandardMaterial({color:0x2a3a48,metalness:.4,roughness:.12,emissive:0xfff0c8,emissiveIntensity:.1});GAS.signs.push(win);   // กระจก (ไฟในอาคารสว่างตอนกลางคืน)
 mesh(Bx(BW-12,2.4,.1),win,cx-4,y0+2.4,zf-.05,false);                                                                 // หน้าร้านกระจก (ฝั่งซ้าย-กลาง)
 // ชั้นบน (ยื่นออกด้านหน้า 3 ม.) + แนวหน้าต่าง + ขอบดาดฟ้า
 const yU=y0+F1,FD=3;mesh(Bx(BW,F2,BD+FD),wh,cx,yU+F2/2,zf+BD/2-FD/2);mesh(Bx(BW-3,1.5,.1),win,cx,yU+2.1,zf-FD-.05,false);
 for(const sd of[-1,1])mesh(Bx(.1,1.5,BD-2),win,cx+sd*(BW/2+.04),yU+2.1,zf+BD/2,false);
 mesh(Bx(BW+.4,.35,BD+FD+.4),wh,cx,yU+.1,zf+BD/2-FD/2,false);                                                         // แผ่นพื้นชั้นบน (ขอบยื่น)
 const yR=yU+F2;mesh(Bx(BW+.3,.25,BD+FD+.3),wh,cx,yR,zf+BD/2-FD/2,false);
 for(const [w,d,x,z] of[[BW+.3,.3,cx,zf-FD-.0],[BW+.3,.3,cx,zf+BD+.0],[.3,BD+FD,cx-BW/2,zf+BD/2-FD/2],[.3,BD+FD,cx+BW/2,zf+BD/2-FD/2]])mesh(Bx(w,1.1,d),wh,x,yR+.6,z);   // ขอบกันตกดาดฟ้า
 for(let i=0;i<14;i++){const x=cx-BW/2+1.4+i*(BW-2.8)/13;mesh(Bx(1.9,.5,.9),M(0xd8d6cf),x,yR+.4,zf-FD+.7,false);mesh(new THREE.IcosahedronGeometry(.75,0),gn,x,yR+1.1,zf-FD+.7,false)}   // กระบะต้นไม้บนดาดฟ้า
 for(let i=0;i<5;i++){const x=cx-BW/2+.9,z=zf-FD+2+i*3.2;mesh(new THREE.IcosahedronGeometry(.7,0),gn,x,yR+1.05,z,false)}
 // เสาเหลี่ยมสีขาวด้านหน้า (สูงสองชั้น รับชั้นบนที่ยื่นออกมา)
 for(const x of[cx-BW/2+.5,cx-6,cx+6,cx+BW/2-.5])mesh(Bx(.9,yU+F2,.9),wh,x,(yU+F2)/2,zf-FD+.45);
 // ป้ายโค้งสีแดงเหนือทางเข้า (ครึ่งทรงกระบอกนอนยื่นออกจากหน้าอาคาร) + ตัวอักษรขาว
 {const L=13,yc=y0+F1-1.1,zc=zf-.9;mesh(Bx(L,1.5,.7),rd,cx-6,yc,zc);for(const dy of[-.75,.75])mesh(new THREE.CylinderGeometry(.36,.36,L,16).rotateZ(Math.PI/2),rd,cx-6,yc+dy,zc,false);   // ขอบบน-ล่างโค้งมน
  const t=cv(1024,128,(g2,w,h)=>{g2.fillStyle='#d0202c';g2.fillRect(0,0,w,h);g2.fillStyle='#ffffff';g2.textAlign='center';g2.font='bold 62px sans-serif';g2.fillText('ไปรษณีย์บางพลี',w/2,70);g2.font='bold 30px sans-serif';g2.fillText('BANG PHLI POST OFFICE',w/2,112)});
  t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;const sm=new THREE.MeshStandardMaterial({map:t,roughness:.6,emissive:0xffffff,emissiveMap:t,emissiveIntensity:.3});GAS.signs.push(sm);
  const p=mesh(new THREE.PlaneGeometry(L-1,1.3),sm,cx-6,yc,zc-.37,false);p.rotation.y=Math.PI}
 // บันไดขึ้นชั้นบนด้านขวาหน้าอาคาร: ขั้นบันได + ผนังข้างสีแดง + ชานพัก
 {const sx=cx+11.5,SH=1.8,n=6,rH=SH/n,run=.32;for(let i=0;i<n;i++)mesh(Bx(2.4,rH*(i+1),run),wh,sx,rH*(i+1)/2,zf-FD-1-(n-1-i)*run,false);
  const L=n*run,ang=Math.atan2(SH,L);for(const sd of[-1,1]){const w=mesh(Bx(.25,1.1,Math.hypot(L,SH)),rd,sx+sd*1.3,SH/2+.5,zf-FD-1-L/2+run/2);w.rotation.x=-ang}
  mesh(Bx(4,SH,FD+.2),wh,sx,SH/2,zf-FD/2-.4,false);mesh(Bx(2.2,2.4,.1),win,sx,SH+1.25,zf-.05,false);mesh(Bx(5,1.2,.8),rd,sx+3,.8,zf-FD-.4)}                                       // ชานพัก + กระบะต้นไม้แดง
 for(const x of[cx-14,cx-9,cx+1])mesh(Bx(3.6,.7,1),rd,x,.55,zf-FD-.9);                                                 // กระบะต้นไม้สีแดงหน้าอาคาร
 for(const x of[cx-14,cx-9,cx+1])mesh(new THREE.IcosahedronGeometry(.6,0),M(0x5a9a3c,{roughness:.9}),x,1.2,zf-FD-.9,false);
 // เสาธงบนดาดฟ้า: ธงชาติ 3 ผืน + ธงเหลือง 2 ผืน + ป้ายสีน้ำเงินกลางดาดฟ้า
 {const pm=M(0xe0e2e5,{metalness:.6,roughness:.3}),fz=zf-FD+1.6;
  const thai=(x,y,z)=>{mesh(Bx(.02,1.1,1.65),M(0x2b4c9b,{roughness:.8}),x,y,z,false);for(const dy of[-.44,.44])mesh(Bx(.025,.2,1.66),M(0xc8202a,{roughness:.8}),x,y+dy,z,false);for(const dy of[-.26,.26])mesh(Bx(.025,.17,1.66),M(0xf5f5f5,{roughness:.8}),x,y+dy,z,false)};
  [[-4,'t'],[-2.2,'t'],[-.4,'t'],[1.4,'y'],[3.2,'y']].forEach(([dx,k])=>{const x=cx-6+dx;mesh(new THREE.CylinderGeometry(.04,.06,4.5,8),pm,x,yR+2.25,fz,false);
   if(k==='t')thai(x,yR+3.9,fz+.85);else mesh(Bx(.02,1.1,1.65),M(0xf2c218,{roughness:.8}),x,yR+3.9,fz+.85,false)});
  mesh(Bx(7,1.4,.2),M(0x1f4fa8,{roughness:.5}),cx+6,yR+1.6,zf-FD+1.2);for(const dx of[-3,3])mesh(Bx(.15,1,.15),gr,cx+6+dx,yR+.5,zf-FD+1.3,false)}
 {const sx=P.x1-5,sz=P.z0+1.5;for(const dx of[-1.6,1.6])mesh(Bx(.18,1.6,.18),gr,sx+dx,.9,sz);mesh(Bx(4,1.3,.25),rd,sx,2.3,sz)}   // ป้ายริมถนน
 {const bx=cx-6,bz=P.z0+1.2;mesh(new THREE.CylinderGeometry(.08,.1,.9,10),gr,bx,.65,bz);mesh(Bx(.62,.85,.48),rd,bx,1.5,bz);   // ตู้ไปรษณีย์สีแดงริมฟุตบาท
  mesh(new THREE.CylinderGeometry(.31,.31,.48,16,1,false,0,Math.PI).rotateX(Math.PI/2).rotateZ(Math.PI/2),rd,bx,1.93,bz,false);mesh(Bx(.36,.05,.02),M(0x222222),bx,1.62,bz-.25,false)}
 const wG=new THREE.CylinderGeometry(.33,.33,.22,14).rotateZ(Math.PI/2),tyG=M(0x16181b,{roughness:.85});                // รถจอดหน้าอาคาร (หันหัวเข้าอาคาร)
 for(const [i,c] of[[0,0xf2f2f0],[1,0x8a8d91],[2,0x6b7079],[4,0xb8bcc2],[6,0xc8202a],[7,0x1d1f24]]){const x=P.x0+8.4+i*4.8,z=zP1-4.2;mesh(Bx(1.76,.65,4.4),M(c,{metalness:.45,roughness:.32}),x,.85,z);
  mesh(Bx(1.6,.55,2.2),glM,x,1.45,z-.25,false);mesh(Bx(1.6,.07,1.9),M(c,{metalness:.45,roughness:.32}),x,1.75,z-.3,false);for(const dz of[1.4,-1.4])for(const dx of[-.8,.8])mesh(wG,tyG,x+dx,.53,z+dz,false)}}
// ===== วัดบางพลีใหญ่ใน (วัดหลวงพ่อโต) — แบบจำลองวัดไทยอย่างง่าย: กำแพงแก้ว + ซุ้มประตู + อุโบสถหลังคาซ้อนชั้น (ช่อฟ้า/หน้าบันทอง) + เจดีย์ + ศาลา + ป้ายชื่อวัด =====
//   ทางเข้าหันหาถนนหลัก (-Z) ; อุโบสถแกนยาวตามแนว Z
{const _n0=scene.children.length,W={x0:-40,x1:40,z0:-40,z1:40},cx=0,Bx=(a,b,c)=>new THREE.BoxGeometry(a,b,c),wh=M(0xf6f3ea,{roughness:.75}),rd=M(0xa4472f,{roughness:.6}),gn=M(0x7a3322,{roughness:.6}),   // สร้างในพิกัดลานวัด (ศูนย์กลาง 0,0 หน้า = -Z) แล้วย้ายเข้า group หมุนไปวางที่หัวโค้ง ; หลังคาสีอิฐแดง ขอบสีอิฐเข้ม
  gd=M(0xd9a441,{metalness:.65,roughness:.3}),pave=M(0xd9d4c8,{roughness:.9});
 mesh(Bx(W.x1-W.x0,.22,W.z1-W.z0),pave,cx,.11,(W.z0+W.z1)/2,false);                                                    // ลานวัด
 // กำแพงแก้วรอบวัด (เว้นช่องซุ้มประตูด้านหน้า)
 const wall=(x0,z0,x1,z1)=>{const L=Math.hypot(x1-x0,z1-z0),m=mesh(Bx(L,1.7,.45),wh,(x0+x1)/2,.95,(z0+z1)/2);m.rotation.y=-Math.atan2(z1-z0,x1-x0);
  const c=mesh(Bx(L,.18,.6),M(0xb8321f,{roughness:.55}),(x0+x1)/2,1.88,(z0+z1)/2,false);c.rotation.y=m.rotation.y};
 const gW=8;wall(W.x0,W.z0,cx-gW/2,W.z0);wall(cx+gW/2,W.z0,W.x1,W.z0);wall(W.x0,W.z1,W.x1,W.z1);wall(W.x0,W.z0,W.x0,W.z1);wall(W.x1,W.z0,W.x1,W.z1);
 for(const x of[W.x0,W.x1])for(const z of[W.z0,W.z1]){mesh(Bx(1,2.6,1),wh,x,1.3,z);mesh(new THREE.ConeGeometry(.45,1.2,4).rotateY(Math.PI/4),gd,x,3.2,z,false)}   // เสามุมกำแพง
 // หลังคาจั่ว: สามเหลี่ยม (กว้าง w สูง h) ยาว len ตามแกน Z ; ขอบป้านลมทอง + แถบเขียว
 const gable=(x,y,z,w,h,len,mat=rd)=>{const sh=new THREE.Shape();sh.moveTo(-w/2,0);sh.lineTo(w/2,0);sh.lineTo(0,h);sh.lineTo(-w/2,0);
  const g=new THREE.ExtrudeGeometry(sh,{depth:len,bevelEnabled:false}).translate(0,0,-len/2),m=new THREE.Mesh(g,mat);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;scene.add(m);
  const sl=Math.hypot(w/2,h),an=Math.atan2(h,w/2);for(const sd of[-1,1]){const e=mesh(Bx(sl+.2,.22,len+.1),gn,x+sd*w/4,y+h/2-.05,z,false);e.rotation.z=-sd*an}   // แถบเขียวชายคา (ทับขอบหลังคา)
  for(const ez of[-1,1]){const zz=z+ez*(len/2+.06);for(const sd of[-1,1]){const b=mesh(Bx(sl+.4,.28,.18),gd,x+sd*w/4,y+h/2,zz,false);b.rotation.z=-sd*an}   // ป้านลม (ใบระกา) สีทอง
   const tri=new THREE.Shape();tri.moveTo(-w/2+.6,.25);tri.lineTo(w/2-.6,.25);tri.lineTo(0,h-.5);tri.lineTo(-w/2+.6,.25);
   const pb=new THREE.Mesh(new THREE.ShapeGeometry(tri),gd);pb.position.set(x,y,zz+ez*.02);if(ez<0)pb.rotation.y=Math.PI;scene.add(pb);   // หน้าบันทอง
   const cf=mesh(new THREE.ConeGeometry(.22,1.6,8),gd,x,y+h+.55,zz+ez*.35,false);cf.rotation.x=ez*.65;                  // ช่อฟ้า
   for(const sd of[-1,1]){const hh=mesh(new THREE.ConeGeometry(.16,.9,6),gd,x+sd*(w/2+.15),y+.35,zz,false);hh.rotation.z=sd*.9}}};   // หางหงส์
 // อุโบสถ (หลวงพ่อโต): ฐานยก 2 ชั้น + ผนังขาว + เสารอบ + หลังคาซ้อน 3 ชั้น + มุขหน้า
 {const ox=cx,oz=W.z0+36,BW=13,BL=26,HB=1.6,HW=6.5;
  mesh(Bx(BW+7,.8,BL+8),wh,ox,.6,oz);mesh(Bx(BW+5,.8,BL+6),M(0xe9e3d3,{roughness:.8}),ox,1.4,oz);                      // ฐานไพที 2 ชั้น
  mesh(Bx(4,.9,4),wh,ox,.55,oz-BL/2-6);                                                                                 // บันไดหน้า
  mesh(Bx(BW,HW,BL),wh,ox,HB+.2+HW/2,oz);mesh(Bx(BW+.1,.5,BL+.1),gd,ox,HB+.2+HW-.25,oz,false);mesh(Bx(BW+.1,.35,BL+.1),M(0xb8321f,{roughness:.55}),ox,HB+.4,oz,false);   // ผนัง + คิ้วทอง + ฐานแดง
  for(const sd of[-1,1])for(let i=0;i<6;i++)mesh(Bx(.8,HW+.1,.8),wh,ox+sd*(BW/2+1.6),HB+.2+HW/2,oz-BL/2+2+i*(BL-4)/5);   // เสาระเบียงรอบ
  for(const sd of[-1,1])for(const dz of[-1,1])mesh(Bx(.8,HW+.1,.8),wh,ox+sd*3,HB+.2+HW/2,oz+dz*(BL/2+2.2));
  for(const sd of[-1,1])for(let i=0;i<4;i++)mesh(Bx(.08,2.8,1.3),M(0x7a1f14,{roughness:.6}),ox+sd*(BW/2+.05),HB+3.4,oz-BL/2+4.5+i*(BL-9)/3,false);   // หน้าต่างไม้แดง
  mesh(Bx(2.6,4,.1),M(0x7a1f14,{roughness:.6}),ox,HB+2.2,oz-BL/2-.06,false);                                             // ประตูหน้า
  const yr=HB+.2+HW;
  gable(ox,yr-1.6,oz,BW+6.4,3.4,BL+3.2);                                                                               // ชั้นล่าง (ชายคากว้างคลุมระเบียง)
  gable(ox,yr-.2,oz,BW+2.6,5.6,BL+1.2);                                                                                // ชั้นกลาง
  gable(ox,yr+1.6,oz-.5,BW-2,6.2,BL-4);                                                                                // ชั้นบน
  gable(ox,yr-.9,oz-BL/2-2.6,9,4.6,4.2);gable(ox,yr-2.1,oz-BL/2-5,10.5,3.4,2.4);                                       // มุขหน้า 2 ชั้นลดหลั่น
  gable(ox,yr-.9,oz+BL/2+2.6,9,4.6,4.2)}
 // เจดีย์ทรงระฆัง (ขาว ยอดทอง) หลังอุโบสถ
 {const jx=cx,jz=W.z0+70,pr=[[0,0],[8,0],[8,1.2],[6.8,1.2],[6.8,2.4],[5.6,2.4],[5.6,3.6],[4.6,3.8],[4.9,5.5],[4.6,7.6],[3.6,9.3],[1.9,10.3],[1.9,11.6],[0,11.6]].map(([r,y])=>new THREE.Vector2(r,y));
  const c=new THREE.Mesh(new THREE.LatheGeometry(pr,32),wh);c.position.set(jx,.2,jz);c.castShadow=true;c.receiveShadow=true;scene.add(c);
  const sp=new THREE.Mesh(new THREE.LatheGeometry([[0,0],[1.6,0],[1.4,1.2],[1.0,1.6],[.9,2.6],[.6,3.0],[.45,5.2],[.15,8.2],[0,8.6]].map(([r,y])=>new THREE.Vector2(r,y)),24),gd);sp.position.set(jx,11.8,jz);sp.castShadow=true;scene.add(sp)}
 // ศาลาการเปรียญ (ศาลาโปร่ง) ด้านซ้ายของลาน
 {const sx=W.x0+13,sz=W.z0+30;mesh(Bx(14,.6,20),wh,sx,.4,sz);for(const dx of[-1,1])for(let i=0;i<4;i++)mesh(Bx(.5,4.2,.5),wh,sx+dx*6.3,2.8,sz-9+i*6);
  gable(sx,4.9,sz,16,4.2,22);gable(sx,6.6,sz,10.5,4.6,18)}
 // ซุ้มประตูวัด + ป้ายชื่อวัด (หันออกถนน)
 {const gz=W.z0;for(const sd of[-1,1]){mesh(Bx(1.3,6,1.3),wh,cx+sd*(gW/2+.65),3,gz);mesh(Bx(1.5,.4,1.5),gd,cx+sd*(gW/2+.65),6.1,gz,false)}
  mesh(Bx(gW+2.6,1,1.4),wh,cx,6.6,gz);gable(cx,7.1,gz,gW+3.4,3.6,1.8);
  const t=cv(1024,200,(g,w,h)=>{g.fillStyle='#7a1f14';g.fillRect(0,0,w,h);g.strokeStyle='#e8c060';g.lineWidth=12;g.strokeRect(10,10,w-20,h-20);
   g.textAlign='center';g.fillStyle='#f2cf6a';g.font='bold 70px sans-serif';g.fillText('วัดบางพลีใหญ่ใน',w/2,98);g.font='bold 46px sans-serif';g.fillText('(วัดหลวงพ่อโต)',w/2,165)});
  t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;const sm=new THREE.MeshStandardMaterial({map:t,roughness:.5,emissive:0xffffff,emissiveMap:t,emissiveIntensity:.3});GAS.signs.push(sm);
  const p=mesh(new THREE.PlaneGeometry(gW+1.6,1.6),sm,cx,5.2,gz-.12,false);p.rotation.y=Math.PI;mesh(Bx(gW+1.8,1.8,.15),gd,cx,5.2,gz-.02,false);
  const p2=mesh(new THREE.PlaneGeometry(gW+1.6,1.6),sm,cx,5.2,gz+.12,false)}
 // กุฏิสงฆ์: เรือนไทยใต้ถุนสูง 5 หลัง เรียงแถวด้านขวาของลาน (ผนังไม้สีน้ำตาล หลังคาจั่วสีอิฐแดง + ชานหน้า + บันได)
 {const wd=M(0x8a5a35,{roughness:.8}),wdD=M(0x5e3b22,{roughness:.8}),kx=W.x1-9;
  for(let i=0;i<5;i++){const kz=-24+i*12,PH=1.8,KW=6,KL=7,KH=2.8;
   for(const dx of[-KW/2+.3,KW/2-.3])for(const dz of[-KL/2+.3,0,KL/2-.3])mesh(Bx(.3,PH,.3),wh,kx+dx,PH/2+.2,kz+dz,false);   // เสาใต้ถุน
   mesh(Bx(KW+1.6,.25,KL+.4),wdD,kx-.8,PH+.3,kz,false);                                                                  // พื้นเรือน + ชานหน้า (ด้าน -X)
   mesh(Bx(KW,KH,KL),wd,kx,PH+.4+KH/2,kz);for(const dz of[-1.8,1.8])mesh(Bx(.08,1.1,1),wdD,kx-KW/2-.05,PH+1.9,kz+dz,false);   // ฝาเรือน + หน้าต่าง
   mesh(Bx(.08,2,1),wdD,kx-KW/2-.05,PH+1.4,kz,false);for(let k=0;k<4;k++)mesh(Bx(.35,.12,1.1),wdD,kx-KW/2-1.6-k*.35,PH+.2-k*.45,kz,false);   // ประตู + บันได
   gable(kx,PH+.4+KH,kz,KW+1.6,2.6,KL+1)}}
 // ต้นไม้ร่มรื่นในวัด (โพธิ์/จามจุรี ทรงพุ่มกลม)
 for(const [x,z,r] of[[W.x1-8,W.z0+8,4.2],[W.x0+8,W.z0+62,4.4],[W.x1-10,W.z1-6,3.6],[W.x0+9,W.z1-9,3.8],[W.x0+9,W.z0+8,3.8]]){mesh(new THREE.CylinderGeometry(.35,.5,4,8),M(0x5e4330),x,2.2,z);
  mesh(new THREE.IcosahedronGeometry(r,1),M(0x3c7d36,{roughness:.9}),x,4+r*.8,z)}
 // ถนนเข้าวัด: จากซุ้มประตู (r=100 จากศูนย์โค้ง) ตรงออกไปชนขอบคันหินโค้งด้านใน (r≈112.9) ทับฟุตบาท + ปากทางผายออก + คันหินขอบทาง + พุ่มไม้สองข้าง
 {const zG=W.z0,zC=W.z0-12.85,L=zG-zC,con=M(0xbdbab2,{roughness:.92}),cb=M(0xd8d8d2,{roughness:.8}),cbY=M(0xe3c13a,{roughness:.7}),conD=new THREE.MeshStandardMaterial({color:0xbdbab2,roughness:.92,side:THREE.DoubleSide});
  mesh(Bx(gW+2,.3,L),con,cx,.17,(zG+zC)/2,false);                                                                     // พื้นคอนกรีต 10 ม.
  for(const sd of[-1,1]){const sh=new THREE.Shape();sh.moveTo(0,0);sh.lineTo(3.2,0);sh.lineTo(0,3.2);sh.lineTo(0,0);   // ปากทางผายออก (สามเหลี่ยม 3.2 ม.)
   const g=new THREE.ExtrudeGeometry(sh,{depth:.3,bevelEnabled:false}).rotateX(Math.PI/2).translate(0,.32,0),m=new THREE.Mesh(g,conD);m.scale.x=sd;m.position.set(cx+sd*(gW/2+1),0,zC);m.receiveShadow=true;scene.add(m);
   for(let i=0;i<7;i++)mesh(Bx(.2,.22,1.3),i%2?cbY:cb,cx+sd*(gW/2+1.1),.35,zC+3.6+i*1.3,false);                          // คันหินขาว-เหลืองขอบทาง
   for(let i=0;i<3;i++)mesh(new THREE.SphereGeometry(.75,10,8),M(0x3f7f37,{roughness:.9}),cx+sd*(gW/2+2.6),.7,zC+4+i*3,false)}   // ไม้พุ่มริมทาง
  mesh(Bx(.18,.02,L-1),M(0xf2f2ee),cx,.33,(zG+zC)/2+.3,false)}                                                         // เส้นแบ่งช่องเข้า-ออก
 {const grp=new THREE.Group();grp.name='wat';for(const o of scene.children.slice(_n0))grp.add(o);grp.rotation.y=WAT.yaw;grp.position.set(WAT.cx,0,WAT.cz);scene.add(grp)}}
// ===== ห้างสรรพสินค้าขนาดใหญ่ (ฝั่งตรงข้ามถนน ถัดจากที่ทำการไปรษณีย์ไปทางเหนือ) — แบบศูนย์การค้าชานเมืองขนาดใหญ่ (อ้างอิงภาพมุมสูงที่ผู้ใช้ส่ง ; ชื่อ/ป้ายสมมติ)
//   ห้างแนวยาวชั้นเตี้ย หลังคาขาวแบน + สกายไลต์หลังคาแหลมสีขาวเรียงบนหลังคา ; ปลายทิศเหนือเป็นอาคารกล่องสีน้ำเงินขนาดใหญ่ (ร้านเฟอร์นิเจอร์)
//   อาคารจอดรถทรงกระบอกหลายชั้น 2 หลัง ; ลานจอดรถกว้างหน้าห้างมีแนวต้นไม้ ; ซุ้มทางเข้าหลังคาผ้าใบทรงแหลมสีขาวหน้าห้าง ; ป้ายตั้งสูงริมถนน
if(CITYV){const P=MALL,Bx=(a,b,c)=>new THREE.BoxGeometry(a,b,c),cx=(P.x0+P.x1)/2,asp=M(0x45484e,{roughness:.9}),con=M(0xb5b7bb,{roughness:.92});
 const wh=M(0xf4f5f6,{roughness:.5}),cl=M(0xe3e4e2,{roughness:.6,metalness:.1}),cl2=M(0xc9ccd1,{roughness:.45,metalness:.35}),bl=M(0x1f4fa8,{roughness:.55}),bl2=M(0x2f6cc4,{roughness:.5}),
  gl=new THREE.MeshStandardMaterial({color:0x5a8aa6,metalness:.55,roughness:.08,emissive:0xfff0d0,emissiveIntensity:.08}),led=new THREE.MeshStandardMaterial({color:0x2ad0ff,emissive:0x2ad0ff,emissiveIntensity:.3}),
  tent=new THREE.MeshStandardMaterial({color:0xf7f7f5,roughness:.45,side:THREE.DoubleSide,emissive:0xfff3dc,emissiveIntensity:.05});GAS.signs.push(gl,led,tent);
 mesh(Bx(P.x1-P.x0,.2,P.z1-P.z0),M(0x8b8e93,{roughness:.92}),cx,.1,(P.z0+P.z1)/2,false);   /* ลานห้าง: คอนกรีตโทนเข้มขึ้น */
 const zF=P.z0+108,zL0=P.z0+3,zL1=zF-16;
 // ผังอาคาร: กล่องน้ำเงิน (ทิศเหนือ = −X) | ห้างแนวยาว | อาคารจอดรถทรงกระบอกหน้ากล่องน้ำเงิน + ปลายทิศใต้
 const BX0=P.x0+8,BX1=BX0+84,MX0=BX1+4,MX1=P.x1-48,MD=118,NF=6;
 // อาคารจอดรถสี่เหลี่ยม 6 ชั้น + ทางวนทรงกระบอกติดปลายอาคาร เป็นคู่ (แบบเมกาบางนา): CPB หน้ากล่องน้ำเงิน / CPA ปลายทิศใต้ข้างห้าง
 const CPB=[BX0,BX0+64,zF-40,zF-10],CPA=[P.x1-46,P.x1-8,zF+6,zF+96],G1=[BX0+20,CPB[2]-18,15],G2=[P.x1-27,CPA[3]+18,15];
 // ---- ลานจอดรถ + เส้นช่องจอด + รถ + แนวต้นไม้ ----
 mesh(Bx(P.x1-P.x0-8,.04,zL1-zL0+12),asp,cx,.22,(zL0+zL1+12)/2,false);
 const inG=(x,z,m)=>[G1,G2].some(([gx,gz,r])=>Math.hypot(x-gx,z-gz)<r+m)||[CPB,CPA].some(([a,b,c,d])=>x>a-m&&x<b+m&&z>c-m&&z<d+m)||(Math.abs(x-G1[0])<4.5+m&&z>G1[1]&&z<CPB[2]);
 const rows=[zL0+10,zL0+26,zL0+44,zL0+60,zL0+76],cars=[],trs=[];
 {const ln=[];let sd=5;const rr=()=>{sd=(sd*16807)%2147483647;return sd/2147483647};
  for(const rz of rows){for(let x=P.x0+10;x<=P.x1-10;x+=2.7)if(!inG(x,rz,4))ln.push(Bx(.12,.02,5).translate(x,.275,rz));
   for(let x=P.x0+11.35;x<P.x1-10;x+=2.7)if(!inG(x,rz,5)&&rr()<.66)cars.push([x,rz,rr()])}
  for(const rz of[zL0+18,zL0+52])for(let x=P.x0+16;x<P.x1-12;x+=13)if(!inG(x,rz,5))trs.push([x,rz]);   // แนวเกาะต้นไม้กลางลานจอด
  mesh(mergeGeometries(ln,false),M(0xf2f2f0),0,0,0,false)}
 {const n=cars.length,cm=new THREE.MeshStandardMaterial({color:0xffffff,metalness:.45,roughness:.32}),gm=M(0x26313b,{roughness:.2}),CC=[0xf5f5f5,0xf06292,0x4fc3f7,0xffd54f,0xe53935,0x81c784,0x7986cb,0xff8a65,0x90a4ae,0xffffff];
  const b=new THREE.InstancedMesh(Bx(1.76,.65,4.4),cm,n),c=new THREE.InstancedMesh(Bx(1.6,.55,2.2),gm,n),m4=new THREE.Matrix4(),col=new THREE.Color();
  cars.forEach(([x,z,r],i)=>{b.setMatrixAt(i,m4.makeTranslation(x,.75,z));c.setMatrixAt(i,m4.makeTranslation(x,1.35,z+(r<.5?.3:-.3)));b.setColorAt(i,col.setHex(CC[(r*97|0)%CC.length]))});
  for(const o of[b,c]){o.castShadow=true;o.receiveShadow=true;o.frustumCulled=false;scene.add(o)}}
 for(const [x,z] of trs){mesh(Bx(3,.3,3),M(0x6aa34e,{roughness:1}),x,.35,z,false);mesh(new THREE.CylinderGeometry(.15,.22,2.4,6),M(0x5e4330),x,1.5,z,false);mesh(new THREE.IcosahedronGeometry(1.8,0),M(0x3f7d37,{roughness:.9}),x,3.6,z)}
 for(let i=0;i<6;i++)for(const z of[zL0+35,zL0+68]){const x=P.x0+22+i*(P.x1-P.x0-44)/5;if(inG(x,z,3))continue;mesh(new THREE.CylinderGeometry(.18,.28,14,8),M(0x9aa0a6,{metalness:.55,roughness:.45}),x,7,z);   // เสาไฟลานจอด
  mesh(Bx(2.4,.5,1.2),M(0x4a4f57),x,14.1,z,false);mesh(Bx(2.2,.06,1),lampM,x,13.83,z,false);const p=new THREE.Mesh(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),RLPOOL);p.position.set(x,.3,z);p.scale.set(46,1,46);p.renderOrder=1;scene.add(p);
  const h=new THREE.Sprite(RLHALO);h.position.set(x,13.7,z);h.scale.set(9,9,1);h.renderOrder=3;scene.add(h)}
 for(const dx of[P.x0+40,P.x1-40]){mesh(Bx(14,.08,2.3),con,dx,.28,P.z0-1.15,false);mesh(Bx(14,.05,zL0-P.z0+1),asp,dx,.23,(P.z0+zL0)/2,false)}   // ทางรถเข้า-ออก 2 จุด
 // ---- อาคารกล่องสีน้ำเงิน (ร้านเฟอร์นิเจอร์/ของแต่งบ้าน) สูง 26 ม. + แถบสีฟ้าอ่อน + ป้าย ----
 {const bcx=(BX0+BX1)/2,bcz=zF+56,BW=BX1-BX0,BD=112;mesh(Bx(BW,26,BD),bl,bcx,13,bcz);mesh(Bx(BW+.4,.8,BD+.4),wh,bcx,26.4,bcz,false);mesh(Bx(BW+.2,1.2,BD+.2),bl2,bcx,4,bcz,false);
  mesh(Bx(18,5,.1),gl,bcx-20,2.6,bcz-BD/2-.06,false);
  const t=cv(1024,256,(g,w,h)=>{g.fillStyle='#1f4fa8';g.fillRect(0,0,w,h);g.fillStyle='#ffffff';g.textAlign='center';g.font='bold 130px sans-serif';g.fillText('HOME & LIVING',w/2,165)});t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;
  const sm=new THREE.MeshStandardMaterial({map:t,roughness:.5,emissive:0xffffff,emissiveMap:t,emissiveIntensity:.3});GAS.signs.push(sm);
  for(const [x,z,ry] of[[bcx+8,bcz-BD/2-.08,Math.PI],[BX0-.08,bcz,-Math.PI/2]]){const p=mesh(new THREE.PlaneGeometry(40,10),sm,x,19,z,false);p.rotation.y=ry}}
 // ---- ห้างแนวยาว: ตัวอาคาร 3 ชั้น (18 ม.) ผนังขาวเทา + กระจกชั้นล่าง + แถบ LED ; หลังคาขาวแบน + สกายไลต์ทรงแหลมเรียงแถว + เครื่องปรับอากาศ ----
 {const mcx=(MX0+MX1)/2,MW=MX1-MX0,mcz=zF+MD/2;mesh(Bx(MW,18,MD),cl,mcx,9,mcz);mesh(Bx(MW+1.2,1,MD+1.2),wh,mcx,18.5,mcz,false);mesh(Bx(MW+.3,.4,MD+.3),led,mcx,17.6,mcz,false);
  mesh(Bx(MW-6,5,.1),gl,mcx,3.4,zF-.06,false);for(let x=MX0+6;x<MX1-4;x+=6)mesh(Bx(.4,17.5,.6),cl2,x,9,zF-.3,false);
  const pyr=(x,z,w,d,h,y)=>mesh(new THREE.ConeGeometry(.7071,1,4).rotateY(Math.PI/4).scale(w,h,d),tent,x,y+h/2,z);
  for(let i=0;i<7;i++)pyr(MX0+12+i*(MW-24)/6,mcz-20,11,11,5,19);for(let i=0;i<5;i++)pyr(MX0+22+i*(MW-44)/4,mcz+24,14,14,6,19);   // สกายไลต์ทรงแหลมสีขาว
  for(let i=0;i<3;i++)mesh(Bx(MW-30,1.4,5),gl,mcx,19.2,mcz-2+i*14-14,false);
  let sd=9;const rr=()=>{sd=(sd*16807)%2147483647;return sd/2147483647};for(let i=0;i<18;i++)mesh(Bx(4+rr()*3,2,3+rr()*2),M(0x9fa3a8,{metalness:.4,roughness:.5}),MX0+8+rr()*(MW-16),20,zF+70+rr()*(MD-78))}
 // ---- ซุ้มทางเข้าหลังคาผ้าใบทรงแหลมสีขาว หน้าห้าง (ซุ้มหลัก 2 ยอด + ซุ้มรอง) ----
 {const tz=zF-9,tp=(x,w,h)=>{const g=new THREE.ConeGeometry(w*.7071,h,4,1,true).rotateY(Math.PI/4);mesh(g,tent,x,7+h/2,tz);for(const dx of[-1,1])for(const dz of[-1,1])mesh(new THREE.CylinderGeometry(.18,.18,7,8),cl2,x+dx*(w/2-.6),3.5,tz+dz*(w/2-.6));mesh(new THREE.CylinderGeometry(.08,.08,3,6),cl2,x,7+h+1.4,tz,false)};
  const mx=(MX0+MX1)/2;tp(mx-9,14,9);tp(mx+9,14,9);tp(MX0+20,11,7);tp(MX1-20,11,7);tp(BX1-10,10,6)}
 // ---- อาคารจอดรถสี่เหลี่ยม NF ชั้น (พื้นคอนกรีต + ราวกันตกขาวรอบทุกชั้น + เสากริด + รถบนดาดฟ้า) ----
 {const sl=[],pr=[],co=[],rc=[];let sd=21;const rr=()=>{sd=(sd*16807)%2147483647;return sd/2147483647};
  for(const [a,b,c,d] of[CPB,CPA]){const w=b-a,dd=d-c,x=(a+b)/2,z=(c+d)/2;
   for(let f=0;f<=NF;f++){const y=f*3.1;sl.push(Bx(w,.45,dd).translate(x,y+.3,z));if(f){pr.push(Bx(w+.1,1.1,.2).translate(x,y+.9,c),Bx(w+.1,1.1,.2).translate(x,y+.9,d),Bx(.2,1.1,dd).translate(a,y+.9,z),Bx(.2,1.1,dd).translate(b,y+.9,z))}}
   for(let xx=a+1;xx<=b-1+1e-6;xx+=(w-2)/Math.round((w-2)/8))for(let zz=c+1;zz<=d-1+1e-6;zz+=(dd-2)/Math.round((dd-2)/8))co.push(Bx(.7,NF*3.1,.7).translate(xx,NF*3.1/2+.3,zz));
   for(let xx=a+3;xx<b-3;xx+=2.7)for(const zz of[c+5,d-5])if(rr()<.55)rc.push(Bx(1.76,1.1,4.4).translate(xx,NF*3.1+1.1,zz))}   // รถจอดบนดาดฟ้า
  for(const [arr,m,sh] of[[sl,con,true],[pr,wh,false],[co,con,true],[rc,M(0x8a9099,{metalness:.45,roughness:.35}),true]]){const o=new THREE.Mesh(mergeGeometries(arr,false),m);o.castShadow=sh;o.receiveShadow=true;scene.add(o)}
  for(const [a,b,c,d] of[CPB,CPA])mesh(Bx(b-a+.4,.35,d-c+.4),led,(a+b)/2,NF*3.1+1.6,(c+d)/2,false)}   // แถบไฟ LED ขอบดาดฟ้า
 // ---- ทางวนทรงกระบอก (ทางรถขึ้น-ลง) ติดอาคารจอดรถ + สะพานเชื่อมทุกชั้น ----
 for(const [gx,gz,r,cz] of[[...G1,CPB[2]],[...G2,CPA[3]]]){const H=NF*3.1+.7;for(let f=0;f<=NF;f++){const y=f*3.1;mesh(new THREE.CylinderGeometry(r,r,.45,40),con,gx,y+.3,gz);if(f)mesh(new THREE.CylinderGeometry(r+.05,r+.05,1.1,40,1,true),wh,gx,y+.9,gz,false)
   const bz0=gz+Math.sign(cz-gz)*(r-1),L=Math.abs(cz-bz0)+.6,bz=(bz0+cz)/2;mesh(Bx(8,.45,L),con,gx,y+.3,bz,false);if(f)for(const sx of[-1,1])mesh(Bx(.2,1.1,L),wh,gx+sx*4,y+.9,bz,false)}   // สะพานเชื่อมเข้าอาคารจอดรถ
  mesh(new THREE.CylinderGeometry(r*.3,r*.3,H,20),cl2,gx,H/2,gz);for(let i=0;i<16;i++){const a=i/16*Math.PI*2;mesh(Bx(.6,H,.6),con,gx+Math.cos(a)*(r-1.2),H/2,gz+Math.sin(a)*(r-1.2),false)}
  mesh(new THREE.CylinderGeometry(r+.3,r+.3,.8,40,1,true),led,gx,H+.5,gz,false)}
 // ---- ป้ายตั้งสูงริมถนน (เสาคู่ + ป้ายสองหน้า) ----
 {const t=cv(1024,256,(g,w,h)=>{g.fillStyle='#d0202c';g.fillRect(0,0,w,h);g.fillStyle='#ffffff';g.textAlign='center';g.font='bold 120px sans-serif';g.fillText('GRAND MALL',w/2,128);g.font='bold 58px sans-serif';g.fillText('แกรนด์ มอลล์ บางพลี',w/2,212)});
  t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;const sM=new THREE.MeshStandardMaterial({map:t,roughness:.5,emissive:0xffffff,emissiveMap:t,emissiveIntensity:.3});GAS.signs.push(sM);
  const sx=P.x1-22,sz=P.z0+6;for(const s of[-1,1])mesh(Bx(1.2,27.2,1),cl2,sx+s*5,13.6,sz);mesh(Bx(14,8,1.2),cl,sx,31,sz);   /* เสาคู่หยุดใต้กล่องป้าย ไม่ทะลุหน้าป้าย */
  for(const f of[-1,1]){const p=mesh(new THREE.PlaneGeometry(13,6.4),sM,sx,31,sz+f*.62,false);if(f<0)p.rotation.y=Math.PI}
  /* ป้ายหน้าห้าง: แผงยึดลอยหน้าเสาครีบ (เสาลึกถึง zF-.6) ใต้แถบ LED/ขอบหลังคา ไม่ซ้อนโครงสร้าง */
  {const fx=(MX0+MX1)/2,fy=13.8;mesh(Bx(27,7,.4),cl,fx,fy,zF-.9,false);const p=mesh(new THREE.PlaneGeometry(26,6.5),sM,fx,fy,zF-1.12,false);p.rotation.y=Math.PI}}}
// ===== ป้ายบอกทาง (แบบป้ายทางหลวง: พื้นเขียว ตัวหนังสือขาว ขอบขาว ไทย + อังกฤษ + ลูกศร + ระยะทาง) =====
//   ป้ายแขวนบนแขนยื่น (cantilever) เหนือช่องจราจร + ป้ายเสาคู่ริมทาง ; หันหน้าเข้าหารถที่วิ่งมา ; กลางคืนสะท้อนแสงไฟรถ (emissive ต่ำใน setTime)
if(CITYV){const PX=96,gM=M(0x9aa0a6,{metalness:.55,roughness:.45}),bk=M(0x8d939a,{metalness:.4,roughness:.55});
 const arrow=(g,x,y,sz,deg)=>{g.save();g.translate(x,y);g.rotate(deg*Math.PI/180);g.fillStyle='#fff';g.beginPath();
  g.moveTo(0,-sz*.5);g.lineTo(sz*.36,-sz*.08);g.lineTo(sz*.12,-sz*.08);g.lineTo(sz*.12,sz*.5);g.lineTo(-sz*.12,sz*.5);g.lineTo(-sz*.12,-sz*.08);g.lineTo(-sz*.36,-sz*.08);g.closePath();g.fill();g.restore()};
 // rows: [ไทย, อังกฤษ, มุมลูกศร (0=ตรงไป, -45=ชิดซ้ายเฉียง, -90=ซ้าย, 90=ขวา ; null=ไม่มี), ระยะ]
 const tex=(rows,W,H,head)=>cv(Math.round(W*PX),Math.round(H*PX),(g,w,h)=>{g.fillStyle='#0b6b3a';g.fillRect(0,0,w,h);
   const r=PX*.18,b=PX*.09;g.strokeStyle='#fff';g.lineWidth=b;g.beginPath();g.roundRect?g.roundRect(b,b,w-2*b,h-2*b,r):g.rect(b,b,w-2*b,h-2*b);g.stroke();
   let y0=PX*.25;if(head){g.fillStyle='#fff';g.fillRect(PX*.25,y0,w-PX*.5,PX*.62);g.fillStyle='#0b6b3a';g.textAlign='center';g.font=`bold ${PX*.46}px sans-serif`;g.fillText(head,w/2,y0+PX*.48);y0+=PX*.78}
   const rh=(h-y0-PX*.2)/rows.length;
   rows.forEach(([th,en,ad,km],i)=>{const cy=y0+rh*i+rh/2,ax=PX*.75;g.textAlign='left';g.fillStyle='#fff';
    if(ad!==null&&ad!==undefined)arrow(g,ad>0?w-ax:ax,cy,Math.min(rh*.85,PX*1.1),ad);
    const tx=ad!==null&&ad!==undefined&&ad<=0?PX*1.45:PX*.45,kx=ad>0?w-PX*1.5:w-PX*.4;
    g.font=`bold ${rh*.4}px sans-serif`;g.fillText(th,tx,cy-rh*.04);g.font=`bold ${rh*.27}px sans-serif`;g.fillText(en,tx,cy+rh*.32);
    if(km){g.textAlign='right';g.font=`bold ${rh*.36}px sans-serif`;g.fillText(km,kx,cy+rh*.12)}
    if(i)g.fillStyle='rgba(255,255,255,.85)',g.fillRect(PX*.3,y0+rh*i-PX*.03,w-PX*.6,PX*.05)})});
 const board=(t,W,H,x,y,z,yaw)=>{const sm=new THREE.MeshStandardMaterial({map:t,roughness:.6,emissive:0xffffff,emissiveMap:t,emissiveIntensity:.04});t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;RSGN.push(sm);
  const o=mesh(new THREE.BoxGeometry(W,H,.12),[bk,bk,bk,bk,sm,bk],x,y,z);o.rotation.y=yaw;
  const fr=mesh(new THREE.BoxGeometry(W*.9,.12,.12),gM,x,y+H*.25,z,false);fr.rotation.y=yaw;const f2=fr.clone();f2.position.y=y-H*.25;scene.add(f2);   // คานยึดหลังป้าย
  const dx=-Math.sin(yaw)*.13,dz=-Math.cos(yaw)*.13;fr.position.x+=dx;fr.position.z+=dz;f2.position.x+=dx;f2.position.z+=dz;return o};
 // ป้ายเสาคู่ริมทาง: (x,z) = กึ่งกลาง, yaw หันหน้าป้าย
 const post=(rows,W,H,x,z,yaw,head)=>{const y=2.4+H/2,c=Math.cos(yaw),s_=Math.sin(yaw);board(tex(rows,W,H,head),W,H,x,y,z,yaw);
  for(const k of[-1,1]){const px=x+c*k*W*.32,pz=z-s_*k*W*.32;mesh(new THREE.CylinderGeometry(.09,.11,y+H/2,10),gM,px-s_*.2,(y+H/2)/2,pz-c*.2)}};
 // ป้ายแขนยื่นเหนือช่องจราจร: เสาที่ (x,zp), แขนยื่นไปทิศ dz (±1 ตามแกน z) ยาว L, ป้ายกึ่งกลางที่ระยะ off จากเสา, หน้าป้ายหันทิศ yaw
 const cant=(rows,W,H,x,zp,dz,L,off,yaw,head)=>{const yb=6.2+H/2,ya=yb+H/2-.35,y0=.24;
  mesh(new THREE.CylinderGeometry(.22,.3,ya+.4-y0,14),gM,x,y0+(ya+.4-y0)/2,zp);mesh(new THREE.BoxGeometry(.9,.25,.9),gM,x,y0+.12,zp,false);
  for(const yy of[ya,ya-H+.7])mesh(new THREE.BoxGeometry(.16,.16,L),gM,x+.25,yy,zp+dz*L/2,false);                 // แขนคู่ (โครงถัก)
  for(let u=1.2;u<L;u+=1.4)mesh(new THREE.BoxGeometry(.06,H-.7,.06),gM,x+.25,ya-(H-.7)/2,zp+dz*u,false);
  board(tex(rows,W,H,head),W,H,x+(Math.sin(yaw)>0?.45:.05),yb,zp+dz*off,yaw)};
 // แขนข้ามถนนเต็มความกว้าง (gantry) สำหรับถนนแนว z (ถนนเข้าสนามบิน): เสาสองข้างที่ x0/x1, ป้ายหลายแผ่น [rows,W,H,x,yaw,head]
 const gan=(z,x0,x1,y0,boards)=>{const H0=8.4;for(const x of[x0,x1])mesh(new THREE.CylinderGeometry(.25,.32,H0,14),gM,x,y0+H0/2,z);
  for(const yy of[H0-.3,H0-2.1])mesh(new THREE.BoxGeometry(x1-x0,.18,.18),gM,(x0+x1)/2,y0+yy,z+.25,false);
  for(const [rows,W,H,bx,yaw,head] of boards)board(tex(rows,W,H,head),W,H,bx,y0+H0-.2-H/2,z+(yaw===0?.45:.05),yaw)};
 const E=-Math.PI/2,Wd=Math.PI/2,zO=MRZ+MRH+1.05,zF=MRZ-MRH-1.05;   // E = ป้ายหันไป −X (รถขาไป +X ฝั่งโรงงาน) · Wd = หันไป +X (รถขาไป −X ฝั่งตรงข้าม)
 // --- ขาไป −X (ฝั่งตรงข้ามโรงงาน) : มุ่งหน้าสนามบิน/ห้าง ---
 cant([['สนามบิน','AIRPORT',0,'1.2 กม.'],['ห้างแกรนด์ มอลล์','Grand Mall',0,'800 ม.'],['ไปรษณีย์บางพลี','Bang Phli Post Office',0,'400 ม.']],7.6,4.2,150,zO,-1,8.2,4.4,Wd);
 cant([['สนามบิน','AIRPORT',-45,''],['ทางออก 500 ม.','EXIT 500 m',null,'']],6.4,3.2,-110,zO,-1,8.2,4.4,Wd,'ทางออก  EXIT 1');
 post([['ห้างแกรนด์ มอลล์','Grand Mall',-45,'']],4.6,1.5,-262,zO+.55,Wd);
 post([['สนามบิน','AIRPORT',-45,''],['ทางออก','EXIT',null,'']],4.2,2.4,AP.XA+96,zO+1.4,Wd);
 // --- ขาไป +X (ฝั่งโรงงาน) : มุ่งหน้าวัด/อุโมงค์ ---
 cant([['บางพลี','Bang Phli',0,'1 กม.'],['วัดบางพลีใหญ่ใน','Wat Bang Phli Yai Nai',0,'1.2 กม.'],['อุโมงค์','Tunnel',0,'1.5 กม.']],7.6,4.2,-980,zF,1,8.2,4.4,E);
 post([['วัดบางพลีใหญ่ใน','Wat Bang Phli Yai Nai',0,'500 ม.'],['อุโมงค์','Tunnel',0,'700 ม.']],5.4,2.6,-150,zF-.55,E);
 post([['วัดบางพลีใหญ่ใน','Wat Bang Phli Yai Nai',90,'']],5.2,1.5,TUN.XC-25,zF-.55,E);
 // --- ถนนเข้าสนามบิน: ขาเข้า (ฝั่ง +X ชิดซ้าย) หันไป −Z ; ขาออก (ฝั่ง −X) หันไป +Z ---
 gan(MRZ+330,AP.XA-13.5,AP.XA+13.5,.2,[[[['ผู้โดยสารขาออก','Departures',0,''],['ผู้โดยสารขาเข้า','Arrivals',0,'']],7.4,3.2,AP.XA+6.5,Math.PI,'สนามบิน  AIRPORT'],
  [[['บางพลี','Bang Phli',-45,''],['ห้าง / วัด','Mall / Temple',45,'']],7.4,3.2,AP.XA-6.5,0,'ถนนหลัก  MAIN ROAD']]);
 console.log('[factoryScene3d] direction signs:',RSGN.length)}
// ===== ลานปูนคอนกรีตรอบโรงงาน: แผ่นคอนกรีตมีรอยต่อทุก 6 ม. + คันหินรอบขอบ + เสาไฟส่องลาน =====
if(CITYV){const xL=-38.15,xE=rdX+rdW/2+8.6,zB=-58.3,Y=YARD,cT=cv(256,256,(g,w,h)=>{g.fillStyle='#8e8f8d';g.fillRect(0,0,w,h);for(let i=0;i<2600;i++){const c=125+Math.random()*28|0;g.fillStyle=`rgba(${c},${c},${c-4},.35)`;g.fillRect(Math.random()*w,Math.random()*h,2,2)}
   g.strokeStyle='rgba(70,71,70,.6)';g.lineWidth=3;g.strokeRect(1.5,1.5,w-3,h-3)});
 const slab=(x0,x1,z0,z1)=>{if(x1-x0<1||z1-z0<1)return;const t=cT.clone();t.needsUpdate=true;t.repeat.set((x1-x0)/6,(z1-z0)/6);const m=new THREE.MeshStandardMaterial({map:t,roughness:.95});
  const o=mesh(new THREE.BoxGeometry(x1-x0,.12,z1-z0),[m,m,m,m,m,m],(x0+x1)/2,-.005,(z0+z1)/2,false);o.receiveShadow=true};   // ผิวบน y .055 ต่ำกว่าพื้นลานโรงงาน (.10) ไม่ให้ซ้อนระนาบเดียวกัน
 slab(Y.x0,xL-.2,Y.z0,Y.z1);slab(xE+.2,Y.x1,Y.z0,Y.z1);slab(xL-.2,xE+.2,Y.z0,zB-.2);                                   // ซ้าย / ขวา / หลังกำแพง
 const kb=M(0xa9aaa7,{roughness:.8});for(const [a,b,c,d] of[[Y.x0,Y.x1,Y.z0,Y.z0],[Y.x0,Y.x0,Y.z0,Y.z1],[Y.x1,Y.x1,Y.z0,Y.z1]])mesh(new THREE.BoxGeometry(Math.max(.3,b-a),.3,Math.max(.3,d-c)),kb,(a+b)/2,.15,(c+d)/2,false);   // คันหินขอบลาน
 // เสาไฟสูง (high-mast) เรียงเป็นระเบียบเฉพาะแนวขอบนอกของลาน: ซ้าย / ขวา / หลัง (ด้านหน้าติดถนนหลักมีไฟถนนอยู่แล้ว) ระยะห่างเท่ากัน
 {const pl=[],ins=7,ln=(x0,z0,x1,z1,skip0,skip1)=>{const L=Math.hypot(x1-x0,z1-z0),n=Math.max(1,Math.round(L/78));for(let i=skip0?1:0;i<=n-(skip1?1:0);i++){const t=i/n;pl.push([x0+(x1-x0)*t,z0+(z1-z0)*t])}};
  const X0=Y.x0+ins,X1=Y.x1-ins,Z0=Y.z0+ins,Z1=Y.z1-ins-6;
  ln(X0,Z0,X1,Z0,false,false);ln(X0,Z0,X0,Z1,true,false);ln(X1,Z0,X1,Z1,true,false);   // หลัง (รวมมุม) / ซ้าย / ขวา
  const pM=M(0x9aa0a6,{metalness:.55,roughness:.45}),hM=M(0x4a4f57,{roughness:.6}),H=24,poleG=new THREE.CylinderGeometry(.22,.55,H,10),ringG=new THREE.TorusGeometry(1.5,.12,6,20).rotateX(Math.PI/2),
   fG=new THREE.BoxGeometry(1.5,1.0,.45),fL=new THREE.PlaneGeometry(1.3,.8),cx=(xL+xE)/2,cz=(zB+Y.z1)/2;
  for(const [x,z] of pl){mesh(poleG,pM,x,H/2,z);mesh(new THREE.CylinderGeometry(.9,1.1,.6,10),pM,x,.3,z,false);mesh(ringG,hM,x,H-.3,z,false);
   const yaw=Math.atan2(cx-x,cz-z);   // โคมหันเข้าหาลาน/โรงงาน
   for(const da of[-.55,-.18,.18,.55]){const a=yaw+da,dx=Math.sin(a),dz=Math.cos(a),fx=x+dx*1.6,fz=z+dz*1.6;
    const fb=mesh(fG,hM,fx,H+.2,fz,false);fb.rotation.set(-.5,a,0,'YXZ');
    const lp=new THREE.Mesh(fL,lampM);lp.position.set(fx+dx*.24,H+.2-.12,fz+dz*.24);lp.rotation.set(-.5,a,0,'YXZ');scene.add(lp)}
   const p=new THREE.Mesh(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),RLPOOL);p.position.set(x+Math.sin(yaw)*14,.2,z+Math.cos(yaw)*14);p.scale.set(75,1,75);p.renderOrder=1;scene.add(p);
   const h=new THREE.Sprite(RLHALO);h.position.set(x+Math.sin(yaw)*1.8,H,z+Math.cos(yaw)*1.8);h.scale.set(16,16,1);h.renderOrder=3;scene.add(h)}
  console.info(`[factoryScene3d] yard high-mast lights: ${pl.length}`)}
 // แนวหญ้ากว้าง 4 ม. + พุ่มไม้เตี้ยเลียบกำแพงด้านนอก: กรอบสีเขียวตัดกับลานเทาให้ตัวโรงงานเด่น
 {const gM=M(0x5f9a45,{roughness:1}),sM=M(0x3f7f37,{roughness:.9}),sh=[],o=2.6,zT=Y.z1-1;
  for(const [x0,x1,z0,z1] of[[xL-o-4,xL-o,zB-o-4,zT],[xE+o,xE+o+4,zB-o-4,zT],[xL-o,xE+o,zB-o-4,zB-o]]){mesh(new THREE.BoxGeometry(x1-x0,.1,z1-z0),gM,(x0+x1)/2,.09,(z0+z1)/2,false);
   const L=Math.max(x1-x0,z1-z0),n=Math.floor(L/3.2),vx=x1-x0>z1-z0;for(let i=0;i<n;i++)sh.push(new THREE.IcosahedronGeometry(.85,0).scale(1,.75,1).translate(vx?x0+1.6+i*3.2:(x0+x1)/2,.7,vx?(z0+z1)/2:z0+1.6+i*3.2))}
  const so=new THREE.Mesh(mergeGeometries(sh,false),sM);so.castShadow=true;so.receiveShadow=true;scene.add(so)}
 // ไฟส่องเฉพาะโรงงาน (spot จากด้านบน ไม่ทอดเงา) ให้ตัวโรงงานสว่างกว่ารอบข้างเล็กน้อย
 {const sp=new THREE.SpotLight(0xfff6e8,.55,0,Math.atan(230/900),.65,0);sp.position.set((xL+xE)/2,900,(zB+Y.z1)/2);sp.target.position.set((xL+xE)/2,0,(zB+Y.z1)/2);scene.add(sp,sp.target)}
 // โลโก้บริษัทพ่นบนพื้นลานคอนกรีต (โปร่งแสง) ใหญ่เต็มลาน — ทิศเหนือ (−X): โลโก้ภาพ POLIPHARM ลูกบอลเขียว ; ทิศใต้ (+X): ตัวอักษรแบบป้ายหน้าอาคาร 1 (โปลิฟาร์ม / POLIPHARM) หัวตัวอักษรชี้ทิศเหนือ
 {const lT=cv(2048,560,(g,w,h)=>{g.clearRect(0,0,w,h);g.textAlign='left';g.textBaseline='alphabetic';const blue='#3a6cc8',mg=110;   /* สีเดียวกับตัวอักษรโลโก้ทิศเหนือ */
   // POLIPHARM: ย่อขนาดตัวอักษรให้พอดีกรอบ (เว้นขอบซ้าย-ขวา) ; โปลิฟาร์ม: ชิดซ้ายเสมอตัว P (วางห่างขอบพอให้สระ โ ไม่ถูกตัด)
   const LS=14,OW=7;g.letterSpacing=`${LS}px`;   /* ระยะห่างตัวอักษร + ความหนาขอบขาว (เท่ากันทั้งสองบรรทัด) */
   let fs=270;g.font=`bold ${fs}px Arial Black, Arial, sans-serif`;let mP=g.measureText('POLIPHARM');const wP=m=>(m.actualBoundingBoxLeft||0)+(m.actualBoundingBoxRight||m.width||1);
   const k=Math.min(1,(w-2*mg)/wP(mP));fs=Math.floor(fs*k);g.font=`bold ${fs}px Arial Black, Arial, sans-serif`;mP=g.measureText('POLIPHARM');const inkL=(w-wP(mP))/2;
   // สองบรรทัดชิดกันเกือบติด (ช่องว่าง ~10 px) แล้วจัดทั้งก้อนให้อยู่กลางกรอบแนวตั้ง
   const fT='bold 84px Tahoma, Leelawadee UI, sans-serif',fP=g.font;g.font=fT;const mT=g.measureText('โปลิฟาร์ม');g.font=fP;
   const aT=mT.actualBoundingBoxAscent||84*.95,dT=mT.actualBoundingBoxDescent||84*.2,aP=mP.actualBoundingBoxAscent||fs*.72,dP=mP.actualBoundingBoxDescent||0,gap=22,top=(h-(aT+dT+gap+aP+dP))/2;
   /* ขอบขาวรอบตัวอักษรทุกตัว: วาดเส้นขอบก่อน แล้วเติมสีน้ำเงินทับ (เห็นขอบเฉพาะด้านนอก) */
   g.lineJoin='round';g.miterLimit=2;g.strokeStyle='#ffffff';const xP=inkL+(mP.actualBoundingBoxLeft||0),yP=top+aT+dT+gap+aP;
   g.lineWidth=OW;g.strokeText('POLIPHARM',xP,yP);g.fillStyle=blue;g.fillText('POLIPHARM',xP,yP);
   g.font=fT;g.lineWidth=OW;g.strokeText('โปลิฟาร์ม',inkL+20,top+aT);g.fillText('โปลิฟาร์ม',inkL+20,top+aT)});
  lT.wrapS=lT.wrapT=THREE.ClampToEdgeWrapping;lT.anisotropy=8;const ar=2048/560;
  const lm=new THREE.MeshStandardMaterial({map:lT,transparent:true,opacity:.9,roughness:.9,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4});
  /* ลายรอยต่อแผ่นคอนกรีต (ทุก 6 ม. ตามพื้นลาน) โผล่ผ่านสีโลโก้: ตัด alpha ตามแนวรอยต่อในพิกัดโลก (x0 = ขอบซ้ายแผ่น, z1 = ขอบบนแผ่น ตาม UV ของ BoxGeometry) */
  const joints=(m,x0,z1)=>{m.onBeforeCompile=sh=>{sh.uniforms.uJ={value:new THREE.Vector2(x0,z1)};
    sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vJW;').replace('#include <project_vertex>','#include <project_vertex>\nvJW=(modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vJW;uniform vec2 uJ;').replace('#include <map_fragment>','#include <map_fragment>\n{float jx=abs(fract((vJW.x-uJ.x)/6.+.5)-.5)*6.,jz=abs(fract((uJ.y-vJW.z)/6.+.5)-.5)*6.,fw=max(fwidth(vJW.x),fwidth(vJW.z));diffuseColor.a*=smoothstep(.07,.13+fw,min(jx,jz));}')};m.customProgramCacheKey=()=>'yardJoint'};
  joints(lm,xE+.2,Y.z1);
  const put=(m,ar,cx,w)=>{const L=Math.min(w*ar,Y.z1-Y.z0-30),hh=L/ar,o=new THREE.Mesh(new THREE.PlaneGeometry(L,hh).rotateX(-Math.PI/2),m);o.rotation.y=Math.PI/2;   // หัวตัวอักษรชี้ทิศเหนือ (−X)
   o.position.set(cx,.07,(Y.z0+Y.z1)/2+5);o.renderOrder=2;o.receiveShadow=true;scene.add(o)};
  put(lm,ar,(xE+6.8+Y.x1)/2,Y.x1-xE-6.8-4);                                                                            // ทิศใต้: ตัวอักษรแบบหน้าอาคาร 1
  /* ทิศเหนือ: โลโก้ POLIPHARM วาดใหม่แบบเวกเตอร์บน canvas ความละเอียดสูง (คมกว่าภาพ png เดิม 1080×608) — ลูกบอลเขียว + เส้นโค้ง + ตัวอักษรน้ำเงิน ตามสัดส่วนภาพเดิม */
  {const LW=4096,LH=2306,k=LW/1080,lg=cv(LW,LH,(g,w,h)=>{g.clearRect(0,0,w,h);g.save();g.scale(k,k);
    const arc=(a0,a1,c0,c1)=>{const gr=g.createLinearGradient(250,150,760,300);gr.addColorStop(0,c0);gr.addColorStop(.35,c1);gr.addColorStop(1,c1);g.strokeStyle=gr;g.lineWidth=24;g.lineCap='round';g.beginPath();g.arc(520,300,282,a0,a1);g.stroke()};
    arc(Math.PI*1.17,Math.PI*2.09,'rgba(120,180,120,.25)','#1f6e2c');
    const cap=t=>{g.font='bold 100px Arial, Helvetica, sans-serif';const m=g.measureText(t);return m.actualBoundingBoxAscent||71.6};
    const word=(t,x0,x1,yB,H)=>{const f=H/cap(t)*100;g.font=`bold ${f}px Arial, Helvetica, sans-serif`;const m=g.measureText(t),L=m.actualBoundingBoxLeft||0,W=(m.actualBoundingBoxRight||m.width)+L;g.save();g.translate(x0,yB);g.scale((x1-x0)/W,1);g.lineJoin='round';g.strokeStyle='#ffffff';g.lineWidth=7.7;g.strokeText(t,L,0);g.fillText(t,L,0);g.restore()};   /* ขอบขาว ~0.5 ม. เท่าตัวอักษรทิศใต้ */
    g.fillStyle='#3a6cc8';word('P',6,124,385,190);word('LI',363,512,385,190);word('PHARM',252,1076,596,190);
    const bx=236,by=284,br=96,rg=g.createRadialGradient(bx-34,by-40,6,bx,by,br);rg.addColorStop(0,'#d8f2d0');rg.addColorStop(.18,'#6fbf6a');rg.addColorStop(.6,'#2a7f34');rg.addColorStop(1,'#0f3f18');
    g.fillStyle=rg;g.beginPath();g.arc(bx,by,br,0,Math.PI*2);g.fill();g.restore()});
   lg.wrapS=lg.wrapT=THREE.ClampToEdgeWrapping;lg.anisotropy=renderer.capabilities.getMaxAnisotropy?.()||8;
   const nm=new THREE.MeshStandardMaterial({map:lg,transparent:true,opacity:.9,roughness:.9,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4});joints(nm,Y.x0,Y.z1);
   put(nm,LW/LH,(Y.x0+xL-6.8)/2,xL-6.8-Y.x0-6)}}
 console.info('[factoryScene3d] concrete yard',Y.x0,Y.x1.toFixed(1),Y.z0,Y.z1.toFixed(1),'xE',xE.toFixed(1))}
// ===== ไฟส่องสว่างข้างทางถนนหลัก: เสาเหล็กกัลวาไนซ์สูง 9 ม. + แขนยื่นเข้าถนน 2.2 ม. (เชิดขึ้นเล็กน้อย) + โคม LED =====
//   ทุก 35 ม. สลับฟันปลาสองฝั่ง ยาวข้างละ 420 ม. ; ตั้งบนฟุตบาทชิดคันหิน
//   เว้นปากทางเข้าโรงงาน ทางม้าลาย/ป้ายทางข้าม และเสาไฟฟ้าหน้าโรงงาน (เลื่อนต้นที่ชนไป ±6 ม.)
//   สว่างตามเวลามืด: หน้าโคม lampM (ชุดเดียวกับไฟถนนในโรงงาน) + แสงฟุ้ง RLHALO / RLCORE / RLPOOL ; เสา/แขน/โคม/แสงบนพื้นเป็น InstancedMesh (วาดครั้งเดียวต่อชิ้นส่วน)
{const SP=35,XL=420,PH=9,AR=2.2,TL=.08,yB=.24,gL0=rdX-rdW/2-2.1-1.2,gR0=rdX+rdW/2+1.8+1.2,pxE=32+RXS,list=[];
 const skip=x=>(x>gL0&&x<gR0)||Math.abs(x-MALL.x0-40)<10||Math.abs(x-MALL.x1+40)<10||Math.abs(x-MALL.x1+22)<7||(CITYV&&x>AP.XA-56&&x<AP.XA+242)||(x>GAS.x0-4&&x<GAS.x1+4)||Math.abs(x-ZBX)<ZBW/2+2.5||Math.abs(x-pxE)<3;
 for(const [side,z0,off] of[[-1,MRZ-MRH-.55,0],[1,MRZ+MRH+.55,SP/2]])                                // side -1 = ฝั่งโรงงาน (แขนยื่นไป +Z) · 1 = ฝั่งตรงข้าม
  for(let x=-2100+off;x<=TUN.XC-12;x+=SP){let xx=x;if(skip(xx))xx=x+6;if(skip(xx))xx=x-6;if(skip(xx))continue;list.push([xx,z0,side<0?0:Math.PI])}   // ช่วงตรง: ตลอดถนนจากต้นทางตะวันตก
 for(const [side,off] of[[-1,0],[1,SP/2]])for(let u0=8+off;u0<ROADCL_L-6;u0+=SP){const UW=TUN.RC*Math.PI/4,u=side>0&&Math.abs(u0-UW)<9?UW+9*Math.sign(u0-UW||1):u0,c=roadCL(u),nx=-Math.sin(c.th),nz=Math.cos(c.th),o=MRH+.55;   // ช่วงโค้ง + ช่วงตรงถึงปากอุโมงค์
  list.push(side<0?[c.x-nx*o,c.z-nz*o,-c.th]:[c.x+nx*o,c.z+nz*o,Math.PI-c.th])}
 const n=list.length,gM=M(0x9aa0a6,{metalness:.55,roughness:.45}),hM=M(0x5b6068,{metalness:.5,roughness:.5});
 const IM=(g,m,sh)=>{const o=new THREE.InstancedMesh(g,m,n);o.castShadow=sh;o.receiveShadow=false;o.frustumCulled=false;scene.add(o);return o};
 const iP=IM(new THREE.CylinderGeometry(.07,.13,PH,10),gM,true),iA=IM(new THREE.BoxGeometry(.07,.07,AR+.1),gM,true),
  iH=IM(new THREE.BoxGeometry(.36,.13,.9),hM,true),iL=IM(new THREE.BoxGeometry(.28,.02,.72),lampM,false),iG=IM(poolG,RLPOOL,false);iG.renderOrder=1;   // แสงตกกระทบผิวถนน
 const m4=new THREE.Matrix4(),q=new THREE.Quaternion(),q0=new THREE.Quaternion(),qy=new THREE.Quaternion(),qt=new THREE.Quaternion(),ax=V(1,0,0),ay=V(0,1,0),one=V(1,1,1),pool=V(30,1,19),rise=AR*Math.sin(TL);                                 // แสงบนถนนรีตามแนวถนน 30 × 19 ม. (ขอบจางมาก ต่อกันระหว่างต้น)
 list.forEach(([x,z,yaw],k)=>{const yt=yB+PH,dx=Math.sin(yaw),dz=Math.cos(yaw);qy.setFromAxisAngle(ay,yaw);q.copy(qy).multiply(qt.setFromAxisAngle(ax,-TL));   // yaw: แขนชี้ไปทาง (sin, cos) ; เอียงปลายแขนเชิดขึ้น
  const hx=x+dx*AR,zh=z+dz*AR;
  iP.setMatrixAt(k,m4.compose(V(x,yB+PH/2,z),q0,one));
  iA.setMatrixAt(k,m4.compose(V(x+dx*AR/2,yt-.1+rise/2,z+dz*AR/2),q,one));
  iH.setMatrixAt(k,m4.compose(V(hx,yt-.1+rise,zh),q,one));
  iL.setMatrixAt(k,m4.compose(V(hx,yt-.1+rise-.075,zh),q,one));
  iG.setMatrixAt(k,m4.compose(V(hx,.2,zh),qy,pool));
  const yl=yt-.22+rise;for(const [m,sz] of[[RLHALO,9],[RLCORE,1.5]]){const sp=new THREE.Sprite(m);sp.position.set(hx,yl,zh);sp.scale.set(sz,sz,1);sp.renderOrder=3;scene.add(sp)}});   // แสงฟุ้งรอบโคม + จุดสว่าง
 for(const o of[iP,iA,iH,iL,iG])o.instanceMatrix.needsUpdate=true}
// โรงอาหาร ผังตามแบบร่าง (ผัง L): แถวห้องด้านหลัง (ซักรีด/เก็บของ/ห้องน้ำ+เคาน์เตอร์) เต็มความกว้าง 15 ม. + ขาโซนนั่งกินข้าวฝั่งตะวันออกลงมาด้านหน้า, สระน้ำฝั่งตะวันตก; พื้นยก 1 ม. สูง 12 ม.
{const rx1=23.5+4.4,zS=-16,zN=-40,xL=rx1-15,bx0=xL+6.2,zB=-31.65,pc=M(0xbdbfc4,{roughness:1}),rm=M(0xb4b6ba,{roughness:.9});
  const _n0=scene.children.length,SX=(rdX+rdW/2)-rx1;const dx=rx1-4.4,Bx=(a,b,c)=>new THREE.BoxGeometry(a,b,c),Std=o=>new THREE.MeshStandardMaterial(o);
  const wT=M(0xf3f3f0,{roughness:.85}),dkM=M(0x2f4656,{roughness:.7,metalness:.25}),stM=M(0xd7dbe0,{metalness:.7,roughness:.3}),cc=M(0xe6e4de,{roughness:.9});
  const slatT=cv(64,64,(g,w,h)=>{g.fillStyle='#3a6073';g.fillRect(0,0,w,h);for(let j=0;j<h;j+=8){g.fillStyle='#1f3947';g.fillRect(0,j+5,w,3);g.fillStyle='#4b7589';g.fillRect(0,j,w,1)}});
  const slatM=(rx,ry)=>{const t=slatT.clone();t.needsUpdate=true;t.repeat.set(rx,ry);return Std({map:t,roughness:.55,metalness:.3})};
  const tileT=cv(64,64,(g,w,h)=>{g.fillStyle='#c98a63';g.fillRect(0,0,w,h);g.strokeStyle='#9e6444';g.lineWidth=2;g.strokeRect(1,1,w/2-1,h/2-1);g.strokeRect(w/2,1,w/2-1,h/2-1);g.strokeRect(1,h/2,w/2-1,h/2-1);g.strokeRect(w/2,h/2,w/2-1,h/2-1)});
  const tileM=(rx,ry)=>{const t=tileT.clone();t.needsUpdate=true;t.repeat.set(rx,ry);return Std({map:t,roughness:.6})};
  const stripeT=cv(64,16,(g,w,h)=>{for(let i=0;i<8;i++){g.fillStyle=i%2?'#f4f6f8':'#2a7fb5';g.fillRect(i*8,0,8,h)}});
  const stripeM=rep=>{const t=stripeT.clone();t.needsUpdate=true;t.repeat.set(rep,1);return Std({map:t,roughness:.6})};
  const signM=txt=>M(0xffffff,{map:cv(256,64,(g,w,h)=>{g.fillStyle='#1f5f8b';g.fillRect(0,0,w,h);g.fillStyle='#fff';g.font='bold 38px sans-serif';g.textAlign='center';g.fillText(txt,w/2,45)})});
  const edge=(x1,z1,x2,z2,solid)=>{const len=Math.hypot(x2-x1,z2-z1),cx=(x1+x2)/2,cz=(z1+z2)/2,alongX=Math.abs(x2-x1)>Math.abs(z2-z1);
   if(solid){mesh(alongX?Bx(len,4,.3):Bx(.3,4,len),wT,cx,3,cz);return}
   const n=Math.max(1,Math.ceil(len/4.2));
   for(let i=0;i<=n;i++){const t=i/n;mesh(new THREE.CylinderGeometry(.22,.22,4,14),wT,x1+(x2-x1)*t,3,z1+(z2-z1)*t)}
   for(const hy of[1.5,2.0])rail(V(x1,hy,z1),V(x2,hy,z2));
   for(let i=0;i<=n*3;i++){const t=i/(n*3);mesh(new THREE.CylinderGeometry(.025,.025,1,6),stM,x1+(x2-x1)*t,1.5,z1+(z2-z1)*t,false)}};
  const blk=(x0,x1,z0,z1)=>{const X=x1-x0,Z=z1-z0,cx=(x0+x1)/2,cz=(z0+z1)/2,sl=()=>slatM(Math.max(1,X/6),8);
   mesh(Bx(X+.6,1,Z+.6),pc,cx,.5,cz);
   mesh(Bx(X+.4,.04,Z+.4),M(0xdfe3e6,{roughness:.35}),cx,1.02,cz,false);
   mesh(Bx(X,4.5,Z),[sl(),sl(),dkM,dkM,sl(),sl()],cx,7.25,cz);
   mesh(Bx(X+1.8,.3,Z+1.8),M(0x3d5568,{roughness:.6,metalness:.4}),cx,9.65,cz)};
  blk(xL,rx1,zN,zB);blk(bx0,rx1,zB,zS);
  // ผนังรอบนอก: ด้านหน้า(ฝั่งโกดัง)โล่ง ด้านหลังทึบ
  const gx0=dx-1.7,gx1=dx+1.7;
  edge(bx0,zS,dx-3.8,zS,false);edge(dx-.8,zS,dx+.8,zS,false);edge(dx+3.8,zS,rx1,zS,false);
  edge(bx0,zB+1.6,bx0,zS,false);                                                                         // ฝั่งซ้ายโซนนั่งกิน (เว้นช่องเชื่อมระเบียงหน้าห้องซักรีด)
  // ผนังขวา (มองจากหน้าโรงงาน): เปิดโล่งตั้งแต่ด้านหน้าถึงแนวหน้าห้องน้ำ (zB) เหมือนฝั่งซ้าย, หลังจากนั้นทึบ; หน้าห้องซักรีด (แนว zB ฝั่งซ้าย) เปิดโล่ง
  // ผนังทิศเหนือ (ฝั่ง xL, ทิศเหนือจริง = -X) เปลี่ยนเป็นผนังกระจก + ระเบียงทางเดินพร้อมราวจับ + บันไดปูนลงทางทิศเหนือ
  edge(xL,zN,rx1,zN,true);edge(rx1,zN,rx1,zB,true);edge(rx1,zB,rx1,zS,false);
  for(let i=0;i<=2;i++)mesh(new THREE.CylinderGeometry(.22,.22,4,14),wT,xL+(bx0-xL)*i/2,3,zB);                         // หน้าห้องซักรีด: เปิดโล่ง (เสาอย่างเดียว) เดินต่อออกระเบียงได้
  {const L=zB-zN,cz=(zN+zB)/2,al=M(0xc9ced4,{metalness:.7,roughness:.3}),gl=Std({color:0xbfe3ee,transparent:true,opacity:.35,metalness:.5,roughness:.05}),n=Math.round(L/1.4);
   mesh(Bx(.05,3.3,L-.3),gl,xL,2.75,cz,false);for(let i=0;i<=n;i++)mesh(Bx(.1,3.4,.08),al,xL,2.75,zN+.15+(L-.3)*i/n,false);   // ผนังกระจก + เสาอะลูมิเนียม
   for(const y of[1.1,4.45])mesh(Bx(.1,.06,L-.3),al,xL,y,cz,false);mesh(Bx(.3,.55,L),wT,xL,4.73,cz);for(const z of[zN+.15,zB-.15])mesh(Bx(.3,4,.3),wT,xL,3,z);   // คานบน + เสามุม
   const bz0=zN,bz1=zB,bw=1.5,bxo=xL-.3-bw,sw=2.4,sz=zB-1.4,fz=zB+1.5;                                      // ระเบียงเต็มแนว + ต่อเลี้ยวมุมมาด้านหน้าห้องซักรีด (ถึงโซนนั่งกิน), บันไดปลายฝั่งด้านหน้า
   mesh(Bx(bw,1,fz-bz0),pc,bxo+bw/2,.5,(bz0+fz)/2);mesh(Bx(bw-.05,.04,fz-bz0-.05),M(0xdfe3e6,{roughness:.35}),bxo+bw/2,1.02,(bz0+fz)/2,false);
   mesh(Bx(bx0-xL,1,fz-zB),pc,(xL+bx0)/2,.5,(zB+fz)/2);mesh(Bx(bx0-xL,.04,fz-zB-.05),M(0xdfe3e6,{roughness:.35}),(xL+bx0)/2,1.02,(zB+fz)/2,false);   // ระเบียงหน้าห้องซักรีด
   const rl=(x1,z1,x2,z2)=>{const l=Math.hypot(x2-x1,z2-z1);if(l<.05)return;for(const hy of[1.5,2.0])rail(V(x1,hy,z1),V(x2,hy,z2));const k=Math.max(1,Math.round(l/.5));for(let i=0;i<=k;i++)mesh(new THREE.CylinderGeometry(.025,.025,1,6),stM,x1+(x2-x1)*i/k,1.5,z1+(z2-z1)*i/k,false)};
   const xr=bxo+.05;rl(xr,bz0+.05,xr,sz-sw/2);rl(xr,sz+sw/2,xr,fz-.05);rl(xr,fz-.05,bx0-.3,fz-.05);rl(xr,bz0+.05,xL-.3,bz0+.05);   // ราวจับรอบระเบียง (เว้นช่องบันได)
   for(let k=1;k<=4;k++)mesh(Bx(.35,.25*k,sw),M(0xd9dad6,{roughness:.9}),bxo-.175-(4-k)*.35,.125*k,sz);                         // บันไดปูน 4 ขั้น ลงทางทิศเหนือ
   for(const s2 of[-1,1]){const z=sz+s2*(sw/2+.05);rail(V(bxo,2.0,z),V(bxo-1.45,1.0,z));for(const [px,py] of[[0,1.5],[-1.45,.5]])mesh(new THREE.CylinderGeometry(.03,.03,1,6),stM,bxo+px,py,z,false)}}
  // ห้อง: ซักรีด / เก็บของ / ห้องน้ำ + เคาน์เตอร์
  const room=(x0,x1,z0,z1,txt)=>{const cx=(x0+x1)/2;mesh(Bx(x1-x0,4,z1-z0),wT,cx,3,(z0+z1)/2);
   mesh(Bx(1,2.1,.08),M(0x6b4a2e),cx,2.05,z1+.04);mesh(Bx(Math.min(2.6,x1-x0-.3),.5,.06),signM(txt),cx,4.2,z1+.04,false)};
  const glassRoom=(x0,x1,z0,z1,txt,noW=false)=>{const w=x1-x0,d=z1-z0,cx=(x0+x1)/2,cz=(z0+z1)/2,al=M(0xc9ced4,{metalness:.7,roughness:.3}),gl=Std({color:0xbfe3ee,transparent:true,opacity:.35,metalness:.5,roughness:.05});
   if(!noW)mesh(Bx(.2,4,d),wT,x0+.1,3,cz);mesh(Bx(.2,4,d),wT,x1-.1,3,cz);mesh(Bx(w,4,.2),wT,cx,3,z0+.1);mesh(Bx(w,.2,d),wT,cx,4.9,cz);
   mesh(Bx(w-.4,3.3,.05),gl,cx,2.75,z1,false);
   for(let i=0;i<=6;i++)mesh(Bx(.06,3.4,.08),al,x0+.2+(w-.4)*i/6,2.75,z1+.02,false);
   for(const y of[1.1,4.45])mesh(Bx(w-.4,.06,.08),al,cx,y,z1+.02,false);
   const aw2=mesh(Bx(w,.06,1.1),M(0x24304a,{roughness:.8}),cx,4.45,z1+.55);aw2.rotation.x=.25;mesh(Bx(w,.2,.05),M(0x24304a),cx,4.0,z1+1.05,false);
   mesh(Bx(2.6,.4,.05),signM(txt),cx,4.72,z1+.05,false);
   for(let i=0;i<3;i++){mesh(Bx(.8,1,.8),M(0xf4f4f4,{roughness:.4}),x0+1.2+i*1.5,1.55,z0+1);mesh(new THREE.CylinderGeometry(.28,.28,.05,16).rotateX(Math.PI/2),M(0x3b4a5a),x0+1.2+i*1.5,1.55,z0+1.42,false)}
   mesh(Bx(.06,1.3,2.2),M(0x2a2f78),x1+.03,2.8,cz,false);
   [[-.7,.5,0xffffff],[0,.4,0xf2d66b],[.7,.5,0x7fc8e8]].forEach(([oz,hh,c])=>mesh(Bx(.02,hh,.5),M(c),x1+.07,2.8,cz+oz,false))};
  glassRoom(xL+.2,bx0-.2,zN+.2,-32.7,'ห้องซักรีด',true);room(xL+7.85,xL+11.2,zN+.2,-34.4,'ห้องเก็บของ');room(xL+12.5,xL+14.85,zN+.2,zB-.1,'ห้องน้ำ');
  mesh(Bx(3.4,1.1,.7),M(0x8a5a3a),xL+9.5,1.55,-32.95);mesh(Bx(3.5,.08,.85),cc,xL+9.5,2.14,-32.95);
  // โต๊ะยาว 6 ตัว (เก้าอี้ข้างละ 3) 2 แถว × 3
  const tb=(tx,tz)=>{mesh(Bx(.8,.06,2.0),M(0xc9a47a,{roughness:.7}),tx,1.78,tz);for(const s of[-1,1])mesh(Bx(.7,.72,.08),M(0x8d9097),tx,1.4,tz+s*.85,false);
   const cm=M(0x2a7fb5,{roughness:.6});for(const sx of[-1,1])for(const sz of[-.65,0,.65]){mesh(Bx(.4,.05,.4),cm,tx+sx*.68,1.47,tz+sz,false);mesh(Bx(.05,.4,.4),cm,tx+sx*.9,1.7,tz+sz,false);mesh(Bx(.06,.45,.06),stM,tx+sx*.68,1.22,tz+sz,false)}};
  for(const tx of[dx-2,dx+2])for(const tz of[-28.2,-24.2,-20.2])tb(tx,tz);
  // บันไดทางขึ้น + ราวสแตนเลส
  const stT=M(0xf2f2f0,{roughness:.5});
  for(const fx of[dx-2.3,dx+2.3]){for(let k=1;k<=4;k++)mesh(Bx(3,.25*k,.35),stT,fx,.125*k,zS+.5+(4-k)*.35);
   for(const s of[-1,1]){rail(V(fx+s*1.55,1.9,zS+.4),V(fx+s*1.55,.9,zS+1.9));for(const pz of[.4,1.9])mesh(new THREE.CylinderGeometry(.03,.03,1,6),stM,fx+s*1.55,(pz>1?.5:1.5)+.4,zS+pz,false)}}
  mesh(Bx(1.6,.5,1.2),wT,dx,.25,zS+.7);mesh(Bx(1.4,.04,1),M(0x3f6a2e,{roughness:1}),dx,.52,zS+.7,false);
  {const jr=mesh(new THREE.SphereGeometry(.45,14,12),M(0x5a3a14,{roughness:.35,metalness:.2}),dx,1.0,zS+.7);jr.scale.y=1.15;mesh(new THREE.CylinderGeometry(.22,.3,.22,12),M(0x5a3a14,{roughness:.35}),dx,1.6,zS+.7);
   [[-.55,.25],[.55,.2]].forEach(([ox,sz])=>{const q=mesh(new THREE.SphereGeometry(sz+.15,8,6),M(0x8a6a4a,{roughness:1}),dx+ox,.65,zS+.4);q.scale.y=1.4})}
  // ชายคายื่นหน้า/ด้านสระ พร้อมผ้าใบลายขาว-ฟ้า
  const aw=2,Wd=rx1-bx0,Lz=zS-zB;
  mesh(Bx(Wd+2*aw,.5,aw),wT,(bx0+rx1)/2,5.25,zS+aw/2);
  mesh(Bx(Wd+2*aw,.14,.1),M(0x2a6fa8),(bx0+rx1)/2,4.95,zS+aw,false);
  mesh(Bx(aw,.4,Lz),wT,bx0-aw/2,5.2,(zB+zS)/2);
  mesh(Bx(.12,.55,Lz),stripeM(Lz/1.2),bx0-aw,4.85,(zB+zS)/2,false);
  mesh(Bx(aw,.4,Lz),wT,rx1+aw/2,5.2,(zB+zS)/2);mesh(Bx(.12,.55,Lz),stripeM(Lz/1.2),rx1+aw,4.85,(zB+zS)/2,false);   // ชายคาฝั่งขวา (เปิดโล่งเหมือนฝั่งซ้าย)
  // ลานกระเบื้องหน้าอาคาร โต๊ะ-ม้านั่งหินอ่อน
  mesh(Bx(8.8,.06,6),tileM(5.8,3.6),dx,.13,zS+5.2,false);
  for(const[tx,tz]of[[dx-2.2,zS+5.6],[dx+3,zS+5.2]]){
   mesh(Bx(2.2,.1,1.2),cc,tx,.78,tz);mesh(Bx(.5,.7,.5),cc,tx,.4,tz);mesh(Bx(1.2,.08,.9),cc,tx,.12,tz,false);
   for(const s of[-1,1]){mesh(Bx(.45,.06,1.8),cc,tx+s*1.2,.46,tz);for(const t of[-.7,.7])mesh(Bx(.35,.4,.1),cc,tx+s*1.2,.23,tz+t)}}
  // สระน้ำ (รูปทรงอิสระตามแบบร่าง) ด้านตะวันตก
  {const WL=(wh.cx-wh.ex/2)-SX+.45;                                                                            // ขอบสระฝั่งตะวันตก (รวมขอบหิน 0.45 ม.) เสมอแนวผนังโกดัง หลังเลื่อนชุดโรงอาหาร
   const pp=[[45,200],[70,182],[110,180],[145,190],[160,215],[175,250],[250,252],[283,262],[292,320],[285,400],[280,450],[200,448],[110,440],[60,405],[42,300]].map(([a,b])=>{const wl=WL;return new THREE.Vector3(a<167?wl+(a-40)/127*(xL-wl):xL+(a-167)*.0411,0,-40+(b-103)*(24/347))});
   const RC=[[xL-.3,rx1+.3,zN-.3,zB+.3],[xL-1.8,bx0,zN,zB+1.5],[xL-3.25,xL-1.8,zB-2.6,zB-.2],[bx0-.3,rx1+.3,zB,zS+.3]],PD=2.45;   // แนวอาคาร/ระเบียง/บันได — ขอบสระห่าง 2 ม.
   const push=p=>{for(let it=0;it<4;it++)for(const [a,b,c,d] of RC){const x=p.x,z=-p.y;if(x>a-PD&&x<b+PD&&z>c-PD&&z<d+PD){const m=[x-(a-PD),(b+PD)-x,z-(c-PD),(d+PD)-z],k=m.indexOf(Math.min(...m));
     if(k===0)p.x=a-PD;else if(k===1)p.x=b+PD;else if(k===2)p.y=-(c-PD);else p.y=-(d+PD)}}return p};
   const pts=new THREE.CatmullRomCurve3(pp,true).getPoints(90).map(v=>push(new THREE.Vector2(v.x,-v.z)));
   for(let r=0;r<3;r++){const q=pts.map(p=>p.clone());for(let i=0;i<pts.length;i++){const a=q[(i+pts.length-1)%pts.length],b=q[(i+1)%pts.length];pts[i].set((a.x+2*q[i].x+b.x)/4,(a.y+2*q[i].y+b.y)/4);push(pts[i])}}
   const cen=pts.reduce((a,p)=>a.add(p),new THREE.Vector2()).multiplyScalar(1/pts.length);
   {let x0=1e9,x1=-1e9,z0=1e9,z1=-1e9;pts.forEach(p=>{x0=Math.min(x0,p.x);x1=Math.max(x1,p.x);z0=Math.min(z0,-p.y);z1=Math.max(z1,-p.y)});zone('o_pool',(x0+x1)/2,.5,(z0+z1)/2,x1-x0,1,z1-z0,-10,-1);icon('wwlevel',(x0+x1)/2,2.95,(z0+z1)/2,1.1,.35,'pool',true)}
   const rimP=pts.map(p=>{const d=p.clone().sub(cen);return cen.clone().add(d.multiplyScalar(1+.45/d.length()))});
   mesh(new THREE.ShapeGeometry(new THREE.Shape(rimP)).rotateX(-Math.PI/2),M(0x9b8f7e,{roughness:1}),0,.14,0,false);
   mesh(new THREE.ShapeGeometry(new THREE.Shape(pts)).rotateX(-Math.PI/2),Std({color:0x2a4f8f,metalness:.15,roughness:.12}),0,.17,0,false);
   [[0,0,.5],[40,10,.4],[88,0,.6],[20,0,.35],[66,0,.45]].forEach(([i,,sz])=>{const p=pts[i%pts.length],r=mesh(new THREE.SphereGeometry(sz,8,6),M(0x8f9296,{roughness:1}),p.x,.35,-p.y);r.scale.y=.6});
   const inP=(x,y)=>{let c=false;for(let i=0,j=pts.length-1;i<pts.length;j=i++){const A=pts[i],B2=pts[j];if((A.y>y)!==(B2.y>y)&&x<(B2.x-A.x)*(y-A.y)/(B2.y-A.y)+A.x)c=!c}return c};   // น้ำพุเฉพาะจุดที่อยู่ในสระ
   [[-2,1],[1,-2],[-1,-5],[2,3],[0,5],[-3,-3],[-4,2],[3,-1]].filter(([ox,oy])=>inP(cen.x+ox,cen.y+oy)&&inP(cen.x+ox+.8,cen.y+oy)&&inP(cen.x+ox-.8,cen.y+oy)&&inP(cen.x+ox,cen.y+oy+.8)&&inP(cen.x+ox,cen.y+oy-.8)).forEach(([ox,oy])=>{const f=mesh(new THREE.ConeGeometry(.28,.8,8),new THREE.MeshStandardMaterial({color:0xffffff,transparent:true,opacity:.7}),cen.x+ox,.55,-(cen.y+oy),false)});
   const palm=(x,z,h)=>{mesh(new THREE.CylinderGeometry(.14,.24,h,8),M(0x8a7a5a),x,h/2,z);for(let i=0;i<8;i++){const a=i*Math.PI/4,o=mesh(Bx(2.8,.04,.55),M(0x2f7d32),x+Math.cos(a)*1.3,h,z+Math.sin(a)*1.3,false);o.rotation.order='YZX';o.rotation.y=-a;o.rotation.z=-.4}};
   [[-4.8,-35.6,9],[-9,-36.8,7.5],[-14,-36,8.5],[1.0,zS+2.6,6.5]].forEach(([ox,z,h])=>palm(xL+ox,z,h));   // ต้นที่ 4: ย้ายพ้นชายคา/หลังคาโซนนั่งกิน (ใบห่างชายคา > 2.7 ม.)
   [[-6.9,0xd33a3a],[-6.3,0x3a8fd3],[-5.7,0xe0b020],[-5.1,0x3aa35a]].forEach(([ox,c])=>{mesh(new THREE.ConeGeometry(.22,.5,8),M(c),xL+ox,.25,-36.6);mesh(new THREE.SphereGeometry(.12,8,6),M(0xf2c9a0),xL+ox,.58,-36.6,false)});
   mesh(new THREE.ConeGeometry(.35,1.1,10),M(0xf2cf30),xL-4.3,.55,-36.6);mesh(new THREE.SphereGeometry(.18,8,6),M(0xf2c9a0),xL-4.3,1.2,-36.6,false)
   // ===== สวนริมสระฝั่งทิศเหนือ (ทิศเหนือจริง = -X: ปลายสระฝั่งแนวโกดัง) ตามรูปตัวอย่าง: แถวรูปปั้นหันหน้าเข้าสระ, ต้นไม้ด้านหลัง — ปาล์มหางกระรอกลำต้นสูง, หมากเหลืองเป็นกอ, พุ่มไม้ยอดแดง, รูปปั้นคนแคระหมวกแหลมหลากสี, กวาง, กระต่ายขาว =====
   {const gx=WL-2.4,gz0=-31.5,gz1=-20.5,skin=M(0xf2c9a0,{roughness:.6}),wht=M(0xf3f1ea,{roughness:.6}),cyl=(r1,r2,h,n=12)=>new THREE.CylinderGeometry(r1,r2,h,n);
    const gnome=(x,z,hat,shirt,pants,ry=0)=>{const g=new THREE.Group(),a=(ge,m,px,py,pz,s)=>{const o=new THREE.Mesh(ge,m);o.position.set(px,py,pz);if(s)o.scale.set(...s);o.castShadow=true;g.add(o);return o};
      a(cyl(.3,.32,.08,14),M(0x9aa58f,{roughness:1}),0,.04,0);                                                             // ฐานหญ้าเทียม
      for(const s of[-1,1]){a(cyl(.07,.08,.28,8),M(pants,{roughness:.6}),s*.09,.22,0);a(new THREE.BoxGeometry(.14,.08,.22),M(0x3b2a1e,{roughness:.6}),s*.09,.12,.04)}   // ขา + รองเท้า
      a(cyl(.16,.2,.36,12),M(shirt,{roughness:.55}),0,.53,0);a(cyl(.205,.205,.05,12),M(0x2a2420),0,.4,0);                    // ลำตัว + เข็มขัด
      for(const s of[-1,1]){const arm=a(cyl(.05,.05,.3,8),M(shirt,{roughness:.55}),s*.2,.55,.05);arm.rotation.z=s*.5;arm.rotation.x=-.5;a(new THREE.SphereGeometry(.055,8,6),skin,s*.15,.48,.17)}
      a(new THREE.SphereGeometry(.15,14,10),skin,0,.84,0);a(new THREE.SphereGeometry(.045,8,6),M(0xe8a08a,{roughness:.5}),0,.84,.15);   // หัว + จมูก
      const bd=a(new THREE.ConeGeometry(.14,.3,12),wht,0,.66,.07);bd.rotation.x=Math.PI;                                     // เครา
      for(const s of[-1,1])a(new THREE.SphereGeometry(.022,6,4),M(0x222222),s*.055,.88,.135);                                 // ตา
      const ht=a(new THREE.ConeGeometry(.17,.42,14),M(hat,{roughness:.5}),0,1.12,-.02);ht.rotation.x=-.18;                   // หมวกแหลม
      g.position.set(x,.1,z);g.rotation.y=ry;scene.add(g)};
    const C=[[0xd8342c,0xf2c21b,0x2c6fd0],[0x5fbf4a,0xe35d8f,0x8b5a2b],[0x2f6fd0,0xd8342c,0x8b5a2b],[0x6c3fb0,0x5fbf4a,0x5fbf4a],[0xf2c21b,0xd8342c,0x2f6fd0],[0xe0802a,0x3a8fd3,0x6b4a2e],[0xd8342c,0x9b5fc0,0x5fbf4a]];   // รูปปั้นคนแคระ 7 ตัว
    const GT=[0,.125,.25,.375,.625,.8125,1];                                                                                 // ตำแหน่งตามแนวแถว (เว้นกลางแถว t = 0.5 ไว้วางรูปปั้นตรงกลาง)
    C.forEach(([h,s2,p],i)=>{const t=GT[i];gnome(gx-(i%2)*.35,gz0+(gz1-gz0)*t,h,s2,p,Math.PI/2+(Math.random()-.5)*.3)});   // หันหน้าเข้าสระ (+X)
    // ===== จุดวางรูปปั้นตรงกลางแถว (ผู้ใช้สร้างโมเดลเอง): แผ่นหินฐานรอไว้ — วางโมเดลที่ x = gx-.2, z = (gz0+gz1)/2, y = .15 หันหน้า +X (rotation.y = Math.PI/2)
    {const sx=gx-.2,sz=(gz0+gz1)/2;const st=mesh(new THREE.CylinderGeometry(.75,.8,.08,9),M(0x9a8f80,{roughness:1}),sx,.13,sz);st.scale.z=.8}
    // รูปปั้นหญิงสาวกระโปรงยาวบานถือตะกร้าผลไม้ (รูปปั้นแต่งสวนทั่วไป) ยืนบนแผ่นหินกลางแถว หันหน้าเข้าสระ
    {const sx=gx-.2,sz=(gz0+gz1)/2,g=new THREE.Group(),a=(ge,m,px,py,pz)=>{const o=new THREE.Mesh(ge,m);o.position.set(px,py,pz);o.castShadow=true;g.add(o);return o};
     const dress=M(0xe48aa8,{roughness:.5}),hem=M(0xf6eee2,{roughness:.5}),blouse=M(0xf4efe6,{roughness:.5}),hair=M(0x6a4128,{roughness:.6}),bsk=M(0xa8743c,{roughness:.8});
     a(cyl(.17,.46,.82,18),dress,0,.41,0);a(cyl(.465,.47,.06,18),hem,0,.05,0);                                              // กระโปรงยาวบาน + ชายกระโปรง
     a(cyl(.15,.17,.36,14),dress,0,1.0,0);a(cyl(.175,.175,.05,14),hem,0,.84,0);                                             // เสื้อตัว + เข็มขัดผ้า
     a(cyl(.075,.1,.08,12),blouse,0,1.2,0);a(cyl(.045,.05,.1,8),skin,0,1.27,0);                                            // คอเสื้อ + คอ
     a(new THREE.SphereGeometry(.13,16,12),skin,0,1.42,0);for(const s of[-1,1])a(new THREE.SphereGeometry(.018,6,4),M(0x2b2b2b),s*.045,1.44,.12);
     a(new THREE.SphereGeometry(.024,6,4),M(0xd4706a),0,1.37,.125);                                                          // ปาก
     const hr=a(new THREE.SphereGeometry(.142,16,12,0,Math.PI*2,0,Math.PI*.55),hair,0,1.44,-.015);hr.rotation.x=-.25;          // ผมด้านบน
     a(new THREE.BoxGeometry(.24,.42,.08),hair,0,1.25,-.1);a(new THREE.SphereGeometry(.06,10,8),hair,0,1.5,-.14);              // ผมยาวด้านหลัง + มวยผม
     for(const s of[-1,1]){const ua=a(cyl(.042,.04,.3,8),blouse,s*.2,1.03,0);ua.rotation.z=s*.25}                             // แขนเสื้อ
     const fa=a(cyl(.036,.032,.26,8),skin,.24,.84,.1);fa.rotation.x=-1.1;a(new THREE.SphereGeometry(.04,8,6),skin,.24,.78,.22);   // แขนขวายื่นถือตะกร้า
     a(cyl(.035,.03,.28,8),skin,-.24,.8,0);a(new THREE.SphereGeometry(.04,8,6),skin,-.25,.66,0);                               // แขนซ้ายแนบลำตัว
     a(cyl(.13,.1,.12,14),bsk,.25,.74,.26);const hd=a(new THREE.TorusGeometry(.1,.012,6,16,Math.PI),bsk,.25,.8,.26);hd.rotation.y=Math.PI/2;   // ตะกร้า + หูหิ้ว
     for(const [ox,oz,c] of[[-.04,-.03,0xd8342c],[.05,.02,0xf2a33a],[0,.05,0x8fbf3a],[.03,-.05,0xd8342c]])a(new THREE.SphereGeometry(.04,8,6),M(c,{roughness:.5}),.25+ox,.82,.26+oz);   // ผลไม้
     g.position.set(sx,.17,sz);g.rotation.y=Math.PI/2;g.scale.setScalar(1.05);scene.add(g)}
    {const dx2=gx-1.3,dz=gz0+(gz1-gz0)*.42,dM=M(0xe0a03a,{roughness:.5}),g=new THREE.Group(),a=(ge,m,px,py,pz)=>{const o=new THREE.Mesh(ge,m);o.position.set(px,py,pz);o.castShadow=true;g.add(o);return o};   // กวางปั้น
     const bdy=a(new THREE.SphereGeometry(.3,14,10),dM,0,.85,0);bdy.scale.set(1.6,.85,.75);
     for(const [lx,lz] of[[-.32,-.12],[-.32,.12],[.32,-.12],[.32,.12]])a(cyl(.035,.03,.75,8),dM,lx,.42,lz);
     const nk=a(cyl(.07,.1,.45,10),dM,.42,1.12,0);nk.rotation.z=-.55;a(new THREE.SphereGeometry(.1,10,8),dM,.58,1.35,0).scale.set(1.5,.9,.85);
     for(const s of[-1,1]){a(new THREE.ConeGeometry(.04,.12,6),dM,.55,1.46,s*.07).rotation.z=-.3;
      for(const [ax,ay,rz] of[[.5,1.62,.25],[.46,1.72,-.4],[.56,1.74,.6]]){const an=a(cyl(.012,.015,.26,5),M(0xf3e8cf),ax,ay,s*.09);an.rotation.z=rz;an.rotation.x=s*.25}}
     g.position.set(dx2,.1,dz);g.rotation.y=.9;scene.add(g)}
    for(const [rx,rz,sc] of[[gx+.6,gz0-1.6,1],[gx+.85,gz0-1.25,.7],[gx+.95,gz0-1.9,.65]]){const r=new THREE.Group();                // กระต่ายขาว
     const b=new THREE.Mesh(new THREE.SphereGeometry(.13,10,8),wht);b.scale.set(1,1.2,1.3);b.position.y=.13;r.add(b);const h=new THREE.Mesh(new THREE.SphereGeometry(.08,10,8),wht);h.position.set(0,.3,.08);r.add(h);
     for(const s of[-1,1]){const e=new THREE.Mesh(new THREE.CylinderGeometry(.02,.025,.18,6),wht);e.position.set(s*.035,.44,.06);e.rotation.z=s*.15;r.add(e)}
     r.scale.setScalar(sc*1.4);r.position.set(rx,.1,rz);r.traverse(o=>o.castShadow=true);scene.add(r)}
    // ปาล์มหางกระรอก: ลำต้นเทาเรียวสูง + ทางใบโค้งห้อยฟูรอบยอด
    const foxtail=(x,z,h)=>{mesh(cyl(.13,.2,h,10),M(0x9a958a,{roughness:.9}),x,h/2,z);mesh(cyl(.15,.14,.9,10),M(0x6f8f4a,{roughness:.8}),x,h+.35,z);
     for(let i=0;i<14;i++){const a=i/14*Math.PI*2+(i%2)*.2,up=i%3===0;for(let k=0;k<5;k++){const t=k/4,r=.3+t*2.0,y=h+.7+(up?.6:.25)*Math.sin(t*Math.PI*.9)-(up?.2:1.0)*t*t,o=mesh(new THREE.BoxGeometry(.5,.05,.4),M(k%2?0x3f7a35:0x4d8a3c,{roughness:.9}),x+Math.cos(a)*r,y,z+Math.sin(a)*r,false);o.rotation.y=-a;o.rotation.z=-(up?.2:.6)*t}}};
    // หมากเหลือง: กอลำต้นเล็กหลายต้น ใบเป็นแผงขนนก
    const areca=(x,z)=>{for(let j=0;j<5;j++){const ox=Math.cos(j*1.3)*.35,oz=Math.sin(j*1.3)*.35,h=2.2+j*.45;mesh(cyl(.04,.06,h,6),M(0x9db35a,{roughness:.8}),x+ox,h/2,z+oz,false);
      for(let i=0;i<5;i++){const a=i/5*Math.PI*2+j,o=mesh(new THREE.BoxGeometry(1.4,.03,.35),M(0x5f9a3e,{roughness:.9}),x+ox+Math.cos(a)*.65,h+.1,z+oz+Math.sin(a)*.65,false);o.rotation.y=-a;o.rotation.z=-.35}}};
    const shrub=(x,z,s)=>{for(let i=0;i<4;i++){const o=mesh(new THREE.SphereGeometry(.45*s,8,6),M(i===3?0xc0452e:0x3d7a33,{roughness:1}),x+(i%2-.5)*.4*s,(.55+i*.25)*s,z+(i>1?.2:-.2)*s);o.scale.y=1.1}};
    foxtail(gx-.7,gz0+(gz1-gz0)*.62,7.2);foxtail(gx-1.7,gz1+1.8,6.4);
    for(const t of[.08,.3,.52,.82])areca(gx-2.1,gz0+(gz1-gz0)*t);
    for(const t of[.18,.45,.7,.95])shrub(gx-1.4,gz0+(gz1-gz0)*t,1)}}
  const bigTree=(x,z,s)=>{mesh(new THREE.CylinderGeometry(.45*s,.7*s,6*s,8),M(0x6b4a2e),x,3*s,z);
   [[0,8.5,0,4.4,0x3f7a3a],[2.8,7.2,1,3.4,0x4f8f45],[-2.6,7.6,-1,3.6,0x468540],[.5,10.8,.5,3,0x57994b]].forEach(q=>{const f=mesh(new THREE.SphereGeometry(q[3]*s,12,10),M(q[4]),x+q[0]*s,q[1]*s,z+q[2]*s);f.scale.y=.85})};
  bigTree(dx-3.6,zS+3.8,1.2);bigTree(rx1+3.5,zS+4,1);
  // พื้นปูนต่อจากลานคอนกรีตหลักมาถึงแนวต้นไม้ใหญ่หน้าโรงอาหาร (ก่อนเลื่อนชุด: ขอบลานหลัก z=-2 → แนวต้นไม้ zS+3.8-1)
  {const za=zS+3.8-1.2,zb=-2;mesh(Bx(76,.2,zb-za),M(0x9ea2a8),-SX,0,(za+zb)/2,false)}   // -SX: ชดเชยการเลื่อนชุดโรงอาหาร (ลานปูนอยู่ที่เดิม)
  for(let i=0;i<10;i++)addBike(bikeC[i%bikeC.length],rx1+2.7,zS-1.6-i*1.15);                                        // มอเตอร์ไซค์จอดเรียงด้านข้าง 10 คัน
 const eq=M(0xdfe2e6,{metalness:.3,roughness:.5});
 [[xL+3.75,-36],[xL+10,-36],[dx,-27],[dx,-21]].forEach(([fx,z])=>{mesh(new THREE.BoxGeometry(1.6,1.2,1.6),eq,fx,10.6,z);mesh(new THREE.CylinderGeometry(.5,.5,.15,16),M(0x2b2e33),fx,11.27,z)});
 label({name:'โรงอาหาร',w:15,l:24,h:9,cz:-28,lx:xL+7.5});zone('o_canteen',xL+7.5,4.6,(zN+zS)/2,15.2,9.2,zS-zN+.2,-10);
 [-26,-20].forEach(z=>lamp(bx0,5,z,-1,0,5));lamp(xL,5,-37,-1,0,5);
 [-37,-31,-26,-20].forEach(z=>lamp(rx1,5,z,1,0,5));
 [0,3.5].forEach(o=>lamp(xL+1.5+o,5,zN,0,-1,5));
 [rx1-6.5,rx1-1].forEach(x=>lamp(x,5,zS,0,1,5));lamp(dx,4.2,zS+.9,0,0,4);
 // เลื่อนโรงอาหารทั้งชุดห่างจากโกดังเพิ่มอีก 10 ม. (ห่างรวม 26 ม.)
 for(let i=_n0;i<scene.children.length;i++)scene.children[i].position.z-=10;
 // เลื่อนโรงอาหาร (รวมต้นไม้/สระ) ไปทางซ้ายเมื่อมองจากหน้าโรงงาน ให้ขอบขวาเสมอขอบถนนเข้าโรงงาน
 for(let i=_n0;i<scene.children.length;i++)scene.children[i].position.x+=SX;for(const id of['o_canteen','o_pool'])ZONES[id].x+=SX}
// อาคาร 1 (ออฟฟิศ) ด้านหน้าตามรูปจริง: กล่องสีขาว กรอบลึก, ช่องกระจกใหญ่ 2 ชั้นซ้าย-ขวา, เสากลางมีหน้าต่างบน,
// กันสาดครึ่งวงกลมเหนือทางเข้า, ประตูกระจก, บันไดหินทรายกว้าง, ป้าย POLIPHARM / ISO 9001 CERTIFIED, โคมไฟลูกโลก, แนวพุ่มไม้สีเหลืองเขียว,
// น้ำพุหินแกรนิตดำด้านขวา, ช้างหินคู่, ราวสแตนเลส, เลข 1, ธงชาติติดผนัง
{const o1=B[4],bz=o1.z0+o1.ez,cx=o1.cx,xL=cx-o1.ex/2,xR=cx+o1.ex/2,H=o1.h,F1=o1.base+o1.fh1,UP=F1-4,D=.6,PAR=1.3,CB=F1,CT=.4,PHt=.9*.85,GB=CB+CT+PHt,GT=5.95+UP+1.35,fz=bz+D,Bx=(a,c,d)=>new THREE.BoxGeometry(a,c,d);
 const wh=M(0xf7f7f5,{roughness:.8}),whS=M(0xe9e9e6,{roughness:.85}),dk=new THREE.MeshStandardMaterial({color:0x14212c,metalness:.7,roughness:.15}),
  sand=M(0x5d6167,{roughness:.6}),hedge=M(0x4f7f35,{roughness:1}),hedgeD=M(0x3e6a2c,{roughness:1}),blkM=M(0x23272c,{metalness:.4,roughness:.5});
 const gl=(w,h,cols,rows)=>{const t=cv(256,256,(g,W,Hh)=>{const gr=g.createLinearGradient(0,0,W,Hh);gr.addColorStop(0,'#0d1720');gr.addColorStop(.5,'#25394a');gr.addColorStop(1,'#0f1a24');g.fillStyle=gr;g.fillRect(0,0,W,Hh);
   g.strokeStyle='#0a0d10';g.lineWidth=7;for(let i=0;i<=cols;i++){g.beginPath();g.moveTo(i*W/cols,0);g.lineTo(i*W/cols,Hh);g.stroke()}for(let j=0;j<=rows;j++){g.beginPath();g.moveTo(0,j*Hh/rows);g.lineTo(W,j*Hh/rows);g.stroke()}});
  return new THREE.MeshStandardMaterial({map:t,metalness:.7,roughness:.15})};
 // โครงด้านหน้า (กรอบลึก 0.6 ม.): เสาซ้าย-ขวา, เสากลาง, คานบน (ยกสูงเป็นเชิงผนัง), ขอบล่าง
 const pier=(x0,x1)=>mesh(Bx(x1-x0,H+PAR,D),wh,(x0+x1)/2,(H+PAR)/2,bz+D/2);
 const P=[[xL,xL+1.2],[cx-3.1,cx+3.1],[xR-1.3,xR]];P.forEach(([a,c])=>pier(a,c));   // เสากลาง (ทางเข้า) อยู่กึ่งกลางอาคาร
 mesh(Bx(o1.ex,PAR+.9,D),wh,cx,H+(PAR-.9)/2,bz+D/2);                                                                      // คานบน/เชิงผนังหน้า
 mesh(Bx(o1.ex+.02,PAR,o1.ez+.02),wh,cx,H+PAR/2,o1.z0+o1.ez/2);                                                         // เชิงผนังรอบหลังคา
 // ช่องกระจกซ้าย (2 ชั้น) และขวา (2 ชั้น) + กระจกหน้าต่างเสากลางชั้นบน
 [[xL+1.2,cx-3.1],[cx+3.1,xR-1.3]].forEach(([a,c])=>{const w=c-a,cxx=(a+c)/2;
  mesh(Bx(w,H-1.5-.9,.08),gl(w,H-2.4,Math.round(w/1.5),4),cxx,.9+(H-2.4)/2,bz+.06,false);
  mesh(Bx(w,.25,.5),whS,cxx,F1-.1,bz+.3,false);                                                                        // แถบพื้นชั้น 2 ในช่อง
  mesh(Bx(w,.9,D+.5),wh,cxx,.45,bz+(D+.5)/2);                                                                         // กระบะต้นไม้ใต้กระจก
  mesh(Bx(w-.3,.7,.9),hedge,cxx,1.25,bz+.55);for(let x=a+.6;x<c-.4;x+=1.1)mesh(new THREE.SphereGeometry(.55,8,6),x%2.2<1.1?hedge:hedgeD,x,1.45,bz+.6)});
 {const a=cx-2.1,c=cx+2.1;mesh(Bx(c-a,GT-GB,.08),gl(c-a,GT-GB,4,2),(a+c)/2,(GB+GT)/2,fz+.01,false);mesh(Bx(c-a+.3,.12,.15),whS,(a+c)/2,GB-.06,fz+.05,false)}
 // ทางเข้า: กันสาดครึ่งวงกลม + ผนังข้างทางเข้า + ประตูกระจก
 const ex=cx,R=2.3;                                                                   // ทางเข้ากึ่งกลางอาคาร
 {const g=new THREE.CylinderGeometry(R,R,CT,40,1,false,-Math.PI/2,Math.PI);mesh(g,wh,ex,CB+CT/2,fz);mesh(new THREE.CylinderGeometry(R-.05,R-.05,.02,40,1,false,-Math.PI/2,Math.PI),whS,ex,CB-.01,fz,false)   // ใต้ระเบียงเสมอขอบบนชั้น 1
  // ขอบปูนรอบระเบียงครึ่งวงกลม: สูงจากพื้นระเบียง (4.375) ขึ้นมาเสมอขอบล่างกระจกช่องกลางชั้นบน
  {const yB=CB+CT,yT=GB,t=.15,sh=new THREE.Shape(),n=40;
   for(let i=0;i<=n;i++){const a=-Math.PI/2+Math.PI*i/n;const x=R*Math.sin(a),y=-R*Math.cos(a);i?sh.lineTo(x,y):sh.moveTo(x,y)}
   for(let i=n;i>=0;i--){const a=-Math.PI/2+Math.PI*i/n;sh.lineTo((R-t)*Math.sin(a),-(R-t)*Math.cos(a))}
   mesh(new THREE.ExtrudeGeometry(sh,{depth:yT-yB,bevelEnabled:false,curveSegments:1}).rotateX(-Math.PI/2),wh,ex,yB,fz)}}
 // ระเบียงยื่นยึดกับตัวอาคาร (ไม่มีเสา/ผนังค้ำ)                                          // ผนังข้างช่องทางเข้า
 mesh(Bx(2.6,2.75,.08),gl(2.6,2.75,2,2),ex,.9+1.375,fz+.04,false);mesh(Bx(.05,2.75,.1),M(0xc0c5ca,{metalness:.8}),ex,2.275,fz+.08,false);
 for(const s of[-1,1])mesh(Bx(.03,.5,.04),M(0xc0c5ca,{metalness:.8}),ex+s*.12,2.0,fz+.11,false);
 // บันไดหินทรายกว้าง 5 ขั้น
 const sw=6.2,sh=.18,sr=.42;mesh(Bx(sw,.9,1.6),sand,ex,.45,fz+.8);
 for(let k=0;k<5;k++){const h=.9-sh*(k+1);if(h>0)mesh(Bx(sw+.5*(k+1),h,sr),sand,ex,h/2,fz+1.6+sr*(k+.5))}
 mesh(Bx(sw+3,.06,sr*5+.4),sand,ex,.03,fz+1.6+sr*2.5,false);
 {const pot=M(0xeeeeec,{roughness:.5});mesh(new THREE.CylinderGeometry(.22,.16,.5,12),pot,ex-1.0,1.15,fz+1.2);mesh(new THREE.SphereGeometry(.35,8,6),M(0x4c8a3c),ex-1.0,1.6,fz+1.2);
  mesh(new THREE.CylinderGeometry(.22,.16,.5,12),pot,ex+1.0,1.15,fz+1.2);mesh(new THREE.SphereGeometry(.35,8,6),M(0x4c8a3c),ex+1.0,1.6,fz+1.2)}
 // ป้ายชื่อ (วาดในผืนเดียวเพื่อจัดแนวตัวอักษร): โพลิฟาร์ม ชิดซ้ายเสมอตัว P, POLIPHARM (น้ำเงิน),
 // ISO 9001 (แดง) + CERTIFIED (น้ำเงิน) ชิดขวาให้ขอบขวาตัว D ตรงกับขอบขวาตัว M
 const sgT=cv(1024,320,(g,w,h)=>{g.clearRect(0,0,w,h);g.textAlign='left';g.textBaseline='alphabetic';
  const blue='#16418f',red='#d02a2a';
  g.font='bold 150px Arial Black, Arial, sans-serif';const mP=g.measureText('POLIPHARM'),inkW=mP.actualBoundingBoxLeft+mP.actualBoundingBoxRight,
   inkL=(w-inkW)/2,inkR=inkL+inkW;g.fillStyle=blue;g.fillText('POLIPHARM',inkL+mP.actualBoundingBoxLeft,200);
  g.font='bold 34px Tahoma, sans-serif';const mT=g.measureText('โพลิฟาร์ม');g.fillStyle=blue;g.fillText('โพลิฟาร์ม',inkL+mT.actualBoundingBoxLeft,78);
  g.font='bold 58px Arial, sans-serif';const mC=g.measureText('CERTIFIED'),xC=inkR-mC.actualBoundingBoxRight,wI=g.measureText('ISO 9001 ').width;
  g.fillStyle=blue;g.fillText('CERTIFIED',xC,270);g.fillStyle=red;g.fillText('ISO 9001 ',xC-wI,270)});
 mesh(new THREE.PlaneGeometry(6.4,2.0),new THREE.MeshStandardMaterial({map:sgT,transparent:true,roughness:.5,metalness:.2}),cx,H+.3625,fz+.09,false);
 // โคมไฟลูกโลกติดผนัง
 const glb=M(0xffffff,{emissive:0xfff1c8,emissiveIntensity:.35,roughness:.3});
 [xL+.6,cx-2.8,cx+2.8,xR-.65].forEach(x=>{mesh(Bx(.12,.12,.25),blkM,x,2.5,fz+.12,false);mesh(new THREE.SphereGeometry(.17,12,10),glb,x,2.55,fz+.32,false)});
 // ด้านข้างฝั่งถนน: ช่องหน้าต่างลึก 2 ชั้น
 {const xs=xR+.05;for(const [y,h] of[[(o1.base+F1)/2,o1.fh1-1.6],[5.6+UP,2.7]]){mesh(Bx(.08,h,4.2),gl(4.2,h,3,2),xs-.02,y,o1.z0+o1.ez/2+1.5,false)}
  mesh(Bx(.6,H+PAR,.8),wh,xR+.3,(H+PAR)/2,o1.z0+o1.ez/2-1.1);mesh(Bx(.6,H+PAR,.8),wh,xR+.3,(H+PAR)/2,o1.z0+o1.ez/2+4.1)}
 // น้ำพุหินแกรนิตดำ 2 ชั้นหน้าช่องกระจกขวา (แทนต้นปาล์มเดิม)
 {const fx=SHRINE_X,fzz=bz+(D+.5)+1.4,                // น้ำพุแนวเดียวกับศาลพระภูมิ; ขอบหลังน้ำพุ (อ่างล่างลึก 2.8 ม.) เสมอขอบหน้ากระถางต้นไม้หน้าอาคาร 1
  gra=M(0x1d2024,{metalness:.3,roughness:.25}),wat=new THREE.MeshStandardMaterial({color:0x6fa8c8,metalness:.2,roughness:.05,transparent:true,opacity:.75}),
   jet=new THREE.MeshStandardMaterial({color:0xffffff,transparent:true,opacity:.55,roughness:.1,emissive:0x9fc6dc,emissiveIntensity:.2});
  mesh(Bx(4.2,.55,2.8),gra,fx,.275,fzz);mesh(Bx(3.8,.04,2.4),wat,fx,.53,fzz,false);                          // อ่างล่าง
  mesh(Bx(2.7,.45,1.5),gra,fx,.55+.225,fzz-.15);mesh(Bx(2.4,.04,1.2),wat,fx,1.0,fzz-.15,false);             // ชั้นบน
  for(let i=0;i<6;i++)mesh(new THREE.CylinderGeometry(.03,.05,.45+(i%2)*.15,6),jet,fx-1.0+i*.4,1.25+(i%2)*.07,fzz-.15,false);
  for(const x of[-1.7,1.7])for(const z of[-.95,.95])mesh(new THREE.CylinderGeometry(.025,.04,.3,6),jet,fx+x,.7,fzz+z,false)}
 // ช้างหินคู่ข้างประตู + ราวจับสแตนเลสที่บันได
 {const st=M(0x9a9690,{roughness:.9});[-1,1].forEach(sd=>{const ex2=ex+sd*1.15,ez2=fz+1.3,g=new THREE.Group();
   const b=new THREE.Mesh(new THREE.SphereGeometry(.38,12,10),st);b.scale.set(1.35,1,1);b.position.y=.62;g.add(b);
   const h=new THREE.Mesh(new THREE.SphereGeometry(.24,10,8),st);h.position.set(.5,.82,0);g.add(h);
   const tk=new THREE.Mesh(new THREE.CylinderGeometry(.05,.08,.6,8),st);tk.position.set(.66,.55,0);tk.rotation.z=.25;g.add(tk);
   for(const e of[-1,1]){const ear=new THREE.Mesh(new THREE.BoxGeometry(.04,.3,.25),st);ear.position.set(.42,.85,e*.22);g.add(ear)}
   for(const lx of[-.3,.3])for(const lz of[-.17,.17]){const l=new THREE.Mesh(new THREE.CylinderGeometry(.08,.09,.4,8),st);l.position.set(lx,.2,lz);g.add(l)}
   const base=new THREE.Mesh(new THREE.BoxGeometry(1.0,.08,.6),st);base.position.y=.04;g.add(base);
   g.traverse(o=>{o.castShadow=true});g.position.set(ex2,.9,ez2);g.rotation.y=sd<0?-Math.PI/2:-Math.PI/2;scene.add(g)});
  const ss=M(0xd5d9de,{metalness:.85,roughness:.25}),hr=(a,c)=>{const d=V(0,0,0).subVectors(c,a),o=mesh(new THREE.CylinderGeometry(.025,.025,d.length(),8),ss,0,0,0);o.position.copy(a).addScaledVector(d,.5);o.quaternion.setFromUnitVectors(V(0,1,0),d.normalize())};
  for(const x of[ex-2.4,ex-1.5]){const z0=fz+1.6,z1=fz+1.6+sr*4.5;hr(V(x,1.85,z0),V(x,.95,z1));for(const [z,y] of[[z0,.9],[z1,.05]])mesh(new THREE.CylinderGeometry(.025,.025,.95,8),ss,x,y+.475,z)}}
 // เลข 1 สีน้ำเงินที่เสาขวา
 {const t=cv(128,128,(g,w,h)=>{g.clearRect(0,0,w,h);g.fillStyle='#2463b5';g.font='bold 120px Arial, sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText('1',w/2,h/2+6)});
  mesh(new THREE.PlaneGeometry(.75,.75),new THREE.MeshBasicMaterial({map:t,transparent:true}),xR-.65,1.75,fz+.02,false)}
 // ธงชาติปักตรงกลางระเบียงครึ่งวงกลม (บนกันสาดเหนือทางเข้า)
 {const fx=ex,fzz=fz+4*R/(3*Math.PI),y0=CB+CT,pH=2.6,pole=M(0xc9ced6,{metalness:.6,roughness:.3});
  mesh(new THREE.CylinderGeometry(.18,.22,.15,16),M(0xd5d7da,{roughness:.6}),fx,y0+.075,fzz);                                   // ฐานเสา
  mesh(new THREE.CylinderGeometry(.03,.04,pH,8),pole,fx,y0+pH/2,fzz);mesh(new THREE.SphereGeometry(.06,10,8),M(0xd4a62a,{metalness:.7,roughness:.3}),fx,y0+pH+.04,fzz);
  const tfT=cv(300,200,(g,w,h)=>{let y=0;[['#a51931',1],['#f4f5f8',1],['#2d2a4a',2],['#f4f5f8',1],['#a51931',1]].forEach(q=>{const hh=h*q[1]/6;g.fillStyle=q[0];g.fillRect(0,y,w,hh+1);y+=hh})});
  mesh(new THREE.PlaneGeometry(1.35,.9),new THREE.MeshStandardMaterial({map:tfT,side:THREE.DoubleSide,roughness:.9}),fx+.7,y0+pH-.5,fzz,false)}
}
// (บ้านฝั่งตะวันตก 11 หลังข้างโรงงาน เอาออกตามที่ผู้ใช้ขอ)
// เข็มทิศแบบ HUD มุมล่างซ้ายของจอ แสดงตลอด หมุนตามมุมกล้อง (ลูกศร N ชี้เหนือจริง = แกน -X ของแบบจำลอง)
const compassEl=document.createElement('canvas');compassEl.width=compassEl.height=256;
compassEl.style.cssText='position:absolute;left:10px;bottom:34px;width:72px;height:72px;pointer-events:none;border-radius:50%;opacity:.88;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);box-shadow:0 2px 10px rgba(0,0,0,.25);z-index:2';
// ดีไซน์โมเดิร์น: วงกระจกโปร่งแสงสีเข้ม, วงแหวนบาง + ขีดทุก 15° (ขีดยาวทุก 90°), เข็มเรียวสองสี (เหนือแดง/ใต้ขาว), ตัวอักษรทิศ
{const g=compassEl.getContext('2d'),w=256,c=w/2,R=120,TAU=Math.PI*2;
 const bg=g.createRadialGradient(c,c-30,10,c,c,R);bg.addColorStop(0,'rgba(51,65,85,.55)');bg.addColorStop(1,'rgba(15,23,42,.62)');
 g.fillStyle=bg;g.beginPath();g.arc(c,c,R,0,TAU);g.fill();
 g.strokeStyle='rgba(255,255,255,.55)';g.lineWidth=3;g.beginPath();g.arc(c,c,R-3,0,TAU);g.stroke();
 g.strokeStyle='rgba(255,255,255,.18)';g.lineWidth=2;g.beginPath();g.arc(c,c,R-40,0,TAU);g.stroke();
 for(let k=0;k<24;k++){const a=k/24*TAU,big=k%6===0,r0=R-(big?22:14),r1=R-8;g.strokeStyle=big?'rgba(255,255,255,.9)':'rgba(255,255,255,.4)';g.lineWidth=big?5:3;g.lineCap='round';
  g.beginPath();g.moveTo(c+Math.sin(a)*r0,c-Math.cos(a)*r0);g.lineTo(c+Math.sin(a)*r1,c-Math.cos(a)*r1);g.stroke()}
 const needle=(dir,col)=>{g.fillStyle=col;g.beginPath();g.moveTo(c,c+dir*72);g.lineTo(c+13,c);g.lineTo(c-13,c);g.closePath();g.fill()};
 needle(-1,'#ef4444');needle(1,'rgba(241,245,249,.92)');
 g.fillStyle='rgba(0,0,0,.18)';g.beginPath();g.moveTo(c,c-72);g.lineTo(c+13,c);g.lineTo(c,c);g.closePath();g.fill();          // เงาครึ่งซีกให้ดูมีมิติ
 g.fillStyle='#fff';g.beginPath();g.arc(c,c,9,0,TAU);g.fill();g.fillStyle='#0f172a';g.beginPath();g.arc(c,c,4,0,TAU);g.fill();
 g.textAlign='center';g.textBaseline='middle';g.font='600 30px system-ui, -apple-system, Segoe UI, sans-serif';
 g.fillStyle='#f87171';g.fillText('N',c,c-R+46);g.fillStyle='rgba(255,255,255,.75)';g.font='500 22px system-ui, -apple-system, Segoe UI, sans-serif';
 g.fillText('S',c,c+R-44);g.fillText('E',c+R-44,c);g.fillText('W',c-R+44,c)}
host.appendChild(compassEl);
const _cr=new THREE.Vector3();let _ca=1e9;
function updateCompass(){_cr.setFromMatrixColumn(cam.matrixWorld,0);const a=Math.atan2(-_cr.x,-_cr.z);   // มุมของทิศเหนือบนจอ (ตามเข็มนาฬิกาจากด้านบน)
 if(Math.abs(a-_ca)>1e-3){_ca=a;compassEl.style.transform=`rotate(${a}rad)`}}
// ต้นไม้: สร้างรวมกับสภาพแวดล้อมรอบโรงงาน (ดู "สภาพแวดล้อมรอบโรงงาน" หลังขั้นรวม mesh) — แทนต้นไม้สุ่ม 85 ต้นเดิม

// ===== รวม mesh ที่ไม่ต้องโต้ตอบและใช้วัสดุเดียวกันเป็นก้อนเดียว (ลด draw call จากหลักพันเหลือหลักร้อย → โหลด/หมุนกล้องลื่นขึ้น) =====
// ไม่รวม: ชิ้นที่คลิกเลือกได้ (pick), แผงโซลาร์ (เปิด/ปิดได้), ประตูม้วน (เลื่อนได้), sprite/เส้น ; mesh หลายวัสดุถูกแยกผิวตามวัสดุก่อนรวม
{const keep=new Set([...pick,...solars,...ANIMK,...NOMERGE,GND]),doors=new Set(Object.values(SHUT).map(s=>s.m)),groups=new Map(),CELL=240,_bs=new THREE.Vector3();scene.updateMatrixWorld(true);
 const cand=[];for(const o of scene.children){if(o.isGroup&&!keep.has(o))o.traverse(c=>{if(c!==o)cand.push(c)});else cand.push(o)}   // กลุ่ม (รถ/จักรยานยนต์/หม้อแปลง) แยกชิ้นมารวมด้วย
 const zb=Object.entries(ZONES).map(([id,z])=>[id,new THREE.Box3().setFromObject(z.m).expandByScalar(.05)]),_bb=new THREE.Box3(),_bc=new THREE.Vector3();
 PIECE_BOXES=pieceBoxes();   // ชิ้นอาคาร (แยกชิ้นในเครื่องมือจัดวาง): รวม mesh แยกตามอาคารด้วย ไม่รวมข้ามอาคาร
 for(const o of keep)if(o.isMesh)packFaces(o);
 const gone=[];for(const o of cand){if(!o.isMesh||o.isInstancedMesh||keep.has(o)||!o.visible||o.renderOrder||!o.geometry.attributes.position)continue;
  if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();_bb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld).getCenter(_bc);
  const hz=zb.find(([,b])=>b.containsPoint(_bc)),zid=hz?hz[0]:'',pid=zid?pieceOf(zid):bldPiece(_bb);o.userData.piece=pid;                     // ชิ้นส่วนของ object ที่คลิกได้ → รวมแยกตาม object (เพื่อไฮไลต์เฉพาะ object ได้)
  if(o.userData.id||doors.has(o)){packFaces(o);if(zid)(HLM[zid]||(HLM[zid]=[])).push(o);continue}
  const big=Math.max(_bb.getSize(_bs).x,_bs.z)>CELL,cell=pid?'':big?'big':Math.floor(_bc.x/CELL)+','+Math.floor(_bc.z/CELL);              // นอกอาคาร: รวมเป็นช่อง 240 ม. ส่วนที่อยู่นอกจอยังตัดทิ้งได้
  for(const s of skins(o)){const k=zid+'|'+pid+'|'+cell+'|'+s.m.uuid+(o.castShadow?'1':'0')+(o.receiveShadow?'1':'0');let g=groups.get(k);if(!g){groups.set(k,g=[]);g.zid=zid;g.pid=pid;g.m=s.m;g.cast=o.castShadow;g.recv=o.receiveShadow}g.push(s.g)}
  gone.push(o)}
 for(const o of gone)o.parent.remove(o);
 for(const list of groups.values()){const geo=list.length>1?mergeGeometries(list,false):list[0];geo.computeBoundingSphere();
  const m=new THREE.Mesh(geo,list.m);m.castShadow=list.cast;m.receiveShadow=list.recv;m.userData.piece=list.pid;scene.add(m);if(list.zid)(HLM[list.zid]||(HLM[list.zid]=[])).push(m)}
 for(const o of [...scene.children]){if(!o.isGroup)continue;let n=0;o.traverse(c=>{if(c.isMesh||c.isSprite||c.isLine)n++});if(!n)scene.remove(o)}}   // ลบกลุ่มที่ว่างแล้ว
let SURR_BLD=null;   // ธรรมชาติรอบนอก (ปุ่มเปิด/ปิด → setSurroundings)
// ===== ธรรมชาติรอบนอก: ภูเขาโอบรอบ + ป่า + ลำธาร (สร้างด้วยโค้ด สุ่มแบบกำหนด seed → ได้ภาพเดิมทุกครั้ง) =====
// ไม่แตะตัวโรงงานและถนนหลักหน้าโรงงาน: เขตโรงงานกับแนวถนนหลักเป็นที่ราบ (ภูเขา/เนินเป็นศูนย์) และไม่มีต้นไม้
// สร้างหลังขั้นรวม mesh (InstancedMesh ห้ามถูกรวม) ; ไม่ทอด/รับเงา ; ไม่อยู่ใน pick ; draw call ~8 ชิ้น
// เป็น generator: โรงงานแสดงก่อน แล้วค่อยสร้างส่วนนี้ทีละช่วงสั้น ๆ ระหว่างเฟรม (ดู buildSurroundings)
//   yield = พักให้วาดเฟรมได้ ; yield SHOW = จบหนึ่งส่วน → คอมไพล์ shader แล้วแสดงส่วนนั้น
//   พารามิเตอร์ SURR_BLD = กลุ่มพัก (ยังไม่อยู่ในฉาก) ชื่อเดียวกับกลุ่มจริงด้านนอก
SURR_BLD=new THREE.Group();SURR_BLD.name='surroundings';scene.add(SURR_BLD);
const SHOW=1;
function* buildNature(SURR_BLD){const tS=performance.now(),TAU=Math.PI*2;
 let rs=20261128;const rr=()=>(rs=(rs*16807)%2147483647)/2147483647;
 // ----- noise 2 มิติ (value noise + fbm + ridged สำหรับสันเขา) -----
 const hash=(i,j)=>{let h=(i*374761393+j*668265263)|0;h=Math.imul(h^(h>>>13),1274126177);h^=h>>>16;return (h>>>0)/4294967295};
 const sm=t=>t*t*(3-2*t);
 const vnoise=(x,z)=>{const i=Math.floor(x),j=Math.floor(z),fx=sm(x-i),fz=sm(z-j),a=hash(i,j),b=hash(i+1,j),c=hash(i,j+1),d=hash(i+1,j+1);return a+(b-a)*fx+(c-a)*fz+(a-b-c+d)*fx*fz};
 const fbm=(x,z,o=4)=>{let v=0,a=.5,f=1;for(let k=0;k<o;k++){v+=a*vnoise(x*f+k*19.1,z*f-k*7.7);f*=2.03;a*=.5}return v};
 const ridge=(x,z)=>{let v=0,a=.6,f=1;for(let k=0;k<5;k++){const n=1-Math.abs(vnoise(x*f+31.7*k,z*f-17.3*k)*2-1);v+=a*n*n;f*=2.1;a*=.5}return v};
 const sstep=(a,b,t)=>{t=Math.min(1,Math.max(0,(t-a)/(b-a)));return t*t*(3-2*t)};
 // ----- เขตที่ต้องราบ: เขตโรงงาน (สี่เหลี่ยม) + แนวถนนหลัก (ตามแกน x ที่ z = MRZ) -----
 const SX0=-50,SX1=60,SZ0=-45,SZ1=MRZ+12;
 const dSite=(x,z)=>Math.hypot(Math.max(SX0-x,0,x-SX1),Math.max(SZ0-z,0,z-SZ1));
 // ----- ลำธาร: ไหลจากภูเขาด้านตะวันตกเฉียงเหนือ คดเคี้ยวผ่านทุ่งด้านเหนือของโรงงาน แล้วลงหุบเขาด้านตะวันออก (อยู่ฝั่งเดียวของถนนหลัก ไม่ตัดผ่าน) -----
 const STR=[];{const P=[[-1950,210],[-1560,120],[-1180,175],[-860,95],[-600,20],[-380,-60],[-250,-215],[-290,-420],[-450,-610],[-590,-880],[-540,-1220],[-720,-1620]];
  for(let i=0;i<P.length-1;i++){const p0=P[Math.max(0,i-1)],p1=P[i],p2=P[i+1],p3=P[Math.min(P.length-1,i+2)],n=Math.ceil(Math.hypot(p2[0]-p1[0],p2[1]-p1[1])/8);   // Catmull-Rom ทุก ~8 ม.
   for(let k=0;k<n;k++){const t=k/n,t2=t*t,t3=t2*t,cr=(a,b,c,d)=>.5*(2*b+(-a+c)*t+(2*a-5*b+4*c-d)*t2+(-a+3*b-3*c+d)*t3);STR.push([cr(p0[0],p1[0],p2[0],p3[0]),cr(p0[1],p1[1],p2[1],p3[1])])}}
  STR.push(P[P.length-1])}
 const SG=60,sgrid=new Map(),sk=(i,j)=>i*100003+j;   // ตารางค้นระยะถึงลำธาร (ช่องละ 60 ม. เก็บเส้นช่วงที่อยู่ใกล้ ≤ 130 ม.)
 for(let k=1;k<STR.length;k++){const [ax,az]=STR[k-1],[bx,bz]=STR[k];for(let i=Math.floor((Math.min(ax,bx)-130)/SG);i<=Math.floor((Math.max(ax,bx)+130)/SG);i++)for(let j=Math.floor((Math.min(az,bz)-130)/SG);j<=Math.floor((Math.max(az,bz)+130)/SG);j++){const key=sk(i,j);let a=sgrid.get(key);if(!a)sgrid.set(key,a=[]);a.push(k)}}
 const dStr=(x,z)=>{const a=sgrid.get(sk(Math.floor(x/SG),Math.floor(z/SG)));if(!a)return 1e9;let m=1e9;for(const k of a){const [ax,az]=STR[k-1],[bx,bz]=STR[k],dx=bx-ax,dz=bz-az,t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1)));m=Math.min(m,Math.hypot(ax+dx*t-x,az+dz*t-z))}return m};
 // ----- ความสูงพื้นที่ (ม.) -----
 const Hraw=(x,z)=>{const ds=dSite(x,z),road=Math.abs(z-MRZ),r=Math.hypot(x,z-C);
  const flat=sstep(40,140,road)*(1-sstep(GR-420,GR-30,r));                                                       // หุบเขาให้ถนนหลักผ่าน + ลาดลงที่ขอบพื้น
  const hill=fbm(x/230,z/230)*16*sstep(70,320,ds)*sstep(6,160,Math.hypot(Math.max(YARD.x0-x,0,x-YARD.x1),Math.max(YARD.z0-z,0,z-YARD.z1)));   // ลานคอนกรีตต้องราบ                                                                 // เนินเตี้ยในทุ่งรอบโรงงาน
  const mtn=sstep(1100,2600,ds)*(45+ridge(x/1200,z/1200)*420);   // ภูเขาเริ่มไกลขึ้น (~1.1 กม. จากโรงงาน)                                                        // เทือกเขาโอบรอบ (เริ่มห่างโรงงาน ~300 ม.)
  const sea=1-sstep(-560,-200,SEA.k(x,z));                                                                         // ฝั่งทะเล: ภูเขาค่อย ๆ หายไป
  const rd=R=>Math.hypot(Math.max(R.x0-x,0,x-R.x1),Math.max(R.z0-z,0,z-R.z1)),gs=sstep(10,60,rd(GAS))*sstep(10,60,rd(PO))*sstep(10,60,rd(WAT))*sstep(10,60,rd(MALL))*sstep(10,60,rd(CITY))*sstep(10,60,rd(CITY2))*sstep(10,60,rd(CITY3))*sstep(10,60,rd(CITY4))*FC.reduce((a,Q)=>a*sstep(10,60,rd(Q)),1)*sstep(BR.W/2+3,45,BR.d(x,z))*sstep(30,400,rd(AP.R))*sstep(10,60,rd(AP.INT))*sstep(16,80,AP.rd(x,z));   // + สนามบิน (ตีนเขาเริ่มห่างขอบพื้นที่ ~200 ม.) + สะพานต่างระดับ   // + แนวถนนลงหาด   // พื้นราบรอบปั๊มน้ำมัน / ไปรษณีย์                  // พื้นราบรอบปั๊มน้ำมัน
  return TUN.fix(x,z,Math.max((hill+mtn)*sea,TUN.bump(x,z))*flat*TUN.cor(x,z)*gs)};                                   // + ภูเขาอุโมงค์ / ร่องถนนโค้ง
 let RIVER_M=null;
 const beach=k=>k<-100?.8*sstep(-160,-110,k):k<-20?.8-.45*(k+100)/80:.35-2.85*Math.min(1,(k+20)/120);          // เนินทราย 0.8 ม. → ลาดลงทะเล (ผิวน้ำ y = 0.25)
 const wOfR=(hr,k)=>(8+8*(1-sstep(0,250,hr)))*(1+3*sstep(-340,-40,k));                                         // ความกว้างลำธาร: ปากแม่น้ำค่อย ๆ บานออก ~4 เท่าก่อนลงทะเล
 const MOUTH=k=>sstep(-340,-60,k);                                                                                  // 0 = ต้นน้ำ → 1 = ปากแม่น้ำติดทะเล
 const H=(x,z)=>{const h=Hraw(x,z),s=dStr(x,z),k=SEA.k(x,z);let y=h*(.14+.86*sstep(9,120,s))+beach(k);
  const mz=MOUTH(k);if(mz>0&&s<300){const w=wOfR(h,k)/2,m=(1-sstep(w,w+35,s))*mz;y=y*(1-m)-1.2*m}return y};          // ปากแม่น้ำ: ร่องน้ำต่ำกว่าระดับทะเล หาดลาดลงหาลำน้ำ                                 // หุบลำธาร: ท้องน้ำต่ำลงเหลือ 14%
 // ----- ภูมิประเทศ: จานกลมรัศมี GR (วงแหวนถี่ช่วงภูเขา) สีตามความสูง/ความชัน ; ต่ำกว่าพื้นหญ้าเดิมเล็กน้อยตรงที่ราบ -----
 {const NA=640,NR=260,pos=[],col=[],idx=[],c=new THREE.Color(),cG=new THREE.Color(0x76a454),cF=new THREE.Color(0x3d6e33),cD=new THREE.Color(0x2f5a2c),cR=new THREE.Color(0x7d796c),cP=new THREE.Color(0xa7a59b),cS=new THREE.Color(0xdccca2),cW=new THREE.Color(0xb39f78);
  pos.push(0,-.4,C);col.push(cG.r,cG.g,cG.b);
  for(let k=1;k<=NR;k++){yield;const r=GR*Math.pow(k/NR,1.6);for(let a=0;a<NA;a++){const t=a/NA*TAU,x=Math.cos(t)*r,z=C+Math.sin(t)*r,h=H(x,z);
   pos.push(x,h-.15,z);
   c.copy(cG).lerp(cF,sstep(2,30,h)).lerp(cD,sstep(60,160,h)*.7).lerp(cR,sstep(170,280,h)).lerp(cP,sstep(300,370,h));
   {const k=SEA.k(x,z);c.lerp(cS,sstep(-150,-112,k)).lerp(cW,sstep(-30,5,k))}                               // หาดทราย → ทรายเปียกริมน้ำ
   const n=fbm(x/40,z/40,2);c.offsetHSL(0,0,(n-.5)*.06);col.push(c.r,c.g,c.b)}}
  for(let a=0;a<NA;a++)idx.push(0,1+((a+1)%NA),1+a);
  for(let k=1;k<NR;k++)for(let a=0;a<NA;a++){const i0=1+(k-1)*NA+a,i1=1+(k-1)*NA+(a+1)%NA,j0=i0+NA,j1=i1+NA;idx.push(i0,i1,j1,i0,j1,j0)}
  yield;
  {const f=[];for(let i=0;i<idx.length;i+=3){let mn=1e9,mx=-1e9,cx=0,cz=0;for(let c=0;c<3;c++){const v=idx[i+c]*3,y=pos[v+1];mn=Math.min(mn,y);mx=Math.max(mx,y);cx+=pos[v]/3;cz+=pos[v+2]/3}
    if(mn<1&&mx>5&&Math.abs(cx-TUN.XS)<22&&cz>TUN.ZP-20&&cz<TUN.ZB)continue;f.push(idx[i],idx[i+1],idx[i+2])}idx.length=0;for(const v of f)idx.push(v)}   // เจาะพื้นตรงปากอุโมงค์ (ไม่ให้ลาดดินบังช่องอุโมงค์) — โครงปากอุโมงค์คลุมด้านบนไว้
  yield;
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.setIndex(idx);yield;g.computeVertexNormals();
  // หันหน้าขึ้น: ตรวจ normal ตรงกลาง ถ้าคว่ำให้กลับลำดับจุด
  if(g.attributes.normal.array[1+3*(1+NA*40)]<0){for(let i=0;i<idx.length;i+=3){const t=idx[i+1];idx[i+1]=idx[i+2];idx[i+2]=t}g.setIndex(idx);g.computeVertexNormals()}
  const m=new THREE.Mesh(g,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.96}));m.matrixAutoUpdate=false;SURR_BLD.add(m)}
 yield;
 // ----- ลำธาร: ผิวน้ำ + ตลิ่งทราย/หิน + ก้อนหินริมน้ำ -----
 const ribbonY=(pts,wOf,yOf)=>{const pos=[];for(let k=1;k<pts.length;k++){const [ax,az]=pts[k-1],[bx,bz]=pts[k],L=Math.hypot(bx-ax,bz-az)||1,nx=-(bz-az)/L,nz=(bx-ax)/L,wa=wOf(ax,az)/2,wb=wOf(bx,bz)/2,ya=yOf(ax,az),yb=yOf(bx,bz);
   pos.push(ax+nx*wa,ya,az+nz*wa,bx+nx*wb,yb,bz+nz*wb,bx-nx*wb,yb,bz-nz*wb, ax+nx*wa,ya,az+nz*wa,bx-nx*wb,yb,bz-nz*wb,ax-nx*wa,ya,az-nz*wa)}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();return g};
 const inR=STR.filter(([x,z])=>Math.hypot(x,z-C)<GR-60&&SEA.k(x,z)<-35);                                    // ตัดช่วงที่ลงทะเลแล้ว (ผิวทะเลคลุมต่อ)
 const wOf=(x,z)=>wOfR(Hraw(x,z),SEA.k(x,z));                                                                  // ทุ่งกว้าง ~16 ม. ภูเขาแคบ ~8 ม.
 const bedY=(x,z)=>{const m=MOUTH(SEA.k(x,z));return (H(x,z)+.12)*(1-m)+.26*m};                                 // ผิวน้ำค่อย ๆ ลดลงเท่าระดับทะเลที่ปากแม่น้ำ
 const tint=(g,a,b)=>{const p=g.attributes.position.array,col=[],ca=new THREE.Color(a),cb=new THREE.Color(b),c=new THREE.Color();   // ไล่สีตามระยะถึงทะเล
  for(let i=0;i<p.length;i+=3){c.copy(ca).lerp(cb,MOUTH(SEA.k(p[i],p[i+2])));col.push(c.r,c.g,c.b)}g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
  const uv=[];for(let i=0;i<p.length;i+=3)uv.push(p[i]/55,p[i+2]/55);g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));return g};   // uv ตามพิกัดโลก = ลายคลื่นต่อกับทะเลพอดี
 {const bank=new THREE.Mesh(tint(ribbonY(inR,(x,z)=>wOf(x,z)+7+55*MOUTH(SEA.k(x,z)),(x,z)=>bedY(x,z)-.06),0xa59a7f,0xc9b78f),new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}));bank.matrixAutoUpdate=false;SURR_BLD.add(bank);   // ตลิ่ง → ทรายหาดที่ปากแม่น้ำ
  RIVER_M=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.15,metalness:.15,emissive:0x0a2530,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});   // สีน้ำไล่เข้าหาสีน้ำตื้นของทะเล ; ใช้ normal map คลื่นเดียวกับทะเล (ใส่ตอนสร้างทะเล)
  const water=new THREE.Mesh(tint(ribbonY(inR,wOf,bedY),0x3f93b4,0x7fd3cf),RIVER_M);water.matrixAutoUpdate=false;SURR_BLD.add(water)}
 yield;
 // ----- อุโมงค์: โครงปากอุโมงค์คอนกรีต (ช่องโค้ง) + ตัวอุโมงค์ด้านใน + ไฟเพดาน -----
 {const TG=new THREE.Group(),cM=new THREE.MeshStandardMaterial({color:0xbab6ac,roughness:.9}),W=21,HT=15,R=7.6,SP=4.6,sh=new THREE.Shape();
  sh.moveTo(-W,0);sh.lineTo(-R,0);sh.lineTo(-R,SP);sh.absarc(0,SP,R,Math.PI,0,true);sh.lineTo(R,0);sh.lineTo(W,0);sh.lineTo(W,HT);sh.lineTo(-W,HT);sh.lineTo(-W,0);
  const fr=new THREE.Mesh(new THREE.ExtrudeGeometry(sh,{depth:TUN.ZB-TUN.ZP,bevelEnabled:false,curveSegments:24}),cM);fr.position.set(TUN.XS,0,TUN.ZP);fr.castShadow=true;fr.receiveShadow=true;TG.add(fr);
  const band=new THREE.Mesh(new THREE.BoxGeometry(2*W+.4,1.1,.6),new THREE.MeshStandardMaterial({color:0x8d8a82,roughness:.85}));band.position.set(TUN.XS,HT-.55,TUN.ZP-.25);TG.add(band);   // คิ้วบนปากอุโมงค์
  for(const sd of[-1,1]){const ww=new THREE.Mesh(new THREE.BoxGeometry(1.2,8,26),cM);ww.position.set(TUN.XS+sd*(W+5),4,TUN.ZP-6);ww.rotation.y=sd*.55;ww.castShadow=true;TG.add(ww)}   // กำแพงกันดินปีกสองข้าง
  const L=TUN.ZE-TUN.ZB,tube=new THREE.Mesh(new THREE.CylinderGeometry(R,R,L,32,1,true).rotateX(Math.PI/2),new THREE.MeshStandardMaterial({color:0x55565a,roughness:.95,side:THREE.BackSide}));
  tube.position.set(TUN.XS,SP,TUN.ZB+L/2);TG.add(tube);
  const cap=new THREE.Mesh(new THREE.CircleGeometry(R,32),new THREE.MeshBasicMaterial({color:0x050505}));cap.position.set(TUN.XS,SP,TUN.ZE);cap.rotation.y=Math.PI;TG.add(cap);
  const lM=new THREE.MeshBasicMaterial({color:0xffd58a});for(let z=TUN.ZP+3;z<TUN.ZE-4;z+=8){const l=new THREE.Mesh(new THREE.BoxGeometry(.5,.15,3),lM);l.position.set(TUN.XS,SP+R-.25,z);TG.add(l)}   // ไฟเพดานอุโมงค์
  SURR_BLD.add(TG)}
 yield;
 // ----- ทะเล: ผิวน้ำไล่สีตื้น (ฟ้าอมเขียว) → ลึก (น้ำเงิน) + คลื่นจาก normal map เลื่อนช้า ๆ ; ขอบในจมใต้หาดทราย -----
 {const N=256,data=new Uint8Array(N*N*4),TP=Math.PI*2,WV=[[3,1,.5,.3],[1,4,.4,1.7],[-5,2,.25,2.9],[7,-3,.15,.8],[-2,-9,.1,4.1],[11,6,.06,5.3]];
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){let gu=0,gv=0;const u=i/N,v=j/N;for(const [a,b,amp,ph] of WV){const c=amp*TP*Math.cos(TP*(a*u+b*v)+ph);gu+=c*a;gv+=c*b}
   const nx=-gu*.035,ny=-gv*.035,l=Math.hypot(nx,ny,1),o=(j*N+i)*4;data[o]=(nx/l*.5+.5)*255;data[o+1]=(ny/l*.5+.5)*255;data[o+2]=(1/l*.5+.5)*255;data[o+3]=255}
  SEA_N=new THREE.DataTexture(data,N,N);SEA_N.wrapS=SEA_N.wrapT=THREE.RepeatWrapping;SEA_N.magFilter=THREE.LinearFilter;SEA_N.minFilter=THREE.LinearMipmapLinearFilter;SEA_N.generateMipmaps=true;SEA_N.needsUpdate=true;
  const ROWS=[[-60,0x7fd3cf],[0,0x5cbfc4],[60,0x3a9cb5],[160,0x2a7ea8],[320,0x1f6694],[9000,0x1a5785]],NP=480,P0=-7000,P1=7000,pos=[],col=[],uv=[],idx=[],cc=new THREE.Color();
  for(let a=0;a<=NP;a++){const p=P0+(P1-P0)*a/NP,cd=SEA.cd(p);for(const [r,hx] of ROWS){const d=r>1000?r:cd+r,x=d*SEA.ux-p*SEA.uz,z=C+d*SEA.uz+p*SEA.ux;
   pos.push(x,.25,z);uv.push(x/55,z/55);cc.set(hx);col.push(cc.r,cc.g,cc.b)}}
  const NR=ROWS.length;for(let a=0;a<NP;a++)for(let r=0;r<NR-1;r++){const i0=a*NR+r,i1=i0+NR;idx.push(i0,i0+1,i1,i0+1,i1+1,i1)}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
  if(g.attributes.normal.array[1]<0){for(let i=0;i<idx.length;i+=3){const t=idx[i+1];idx[i+1]=idx[i+2];idx[i+2]=t}g.setIndex(idx);g.computeVertexNormals()}
  const m=new THREE.Mesh(g,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.2,metalness:.05,normalMap:SEA_N,normalScale:new THREE.Vector2(.6,.6),envMapIntensity:1.3}));
  m.matrixAutoUpdate=false;m.updateMatrix();SURR_BLD.add(m);
  if(RIVER_M){RIVER_M.normalMap=SEA_N;RIVER_M.normalScale=new THREE.Vector2(.45,.45);RIVER_M.needsUpdate=true}}   // ลำธารใช้คลื่นชุดเดียวกับทะเล → รอยต่อกลืนกัน
 yield SHOW;   // ภูมิประเทศ + ลำธาร + ทะเล
 // ----- InstancedMesh helper -----
 const _m=new THREE.Matrix4(),_q=new THREE.Quaternion(),_p=new THREE.Vector3(),_s=new THREE.Vector3(),_y=new THREE.Vector3(0,1,0),_c=new THREE.Color();
 const inst=(geo,list,place,colorOf,rough=.9)=>{if(!list.length)return;const im=new THREE.InstancedMesh(geo,new THREE.MeshStandardMaterial({color:0xffffff,roughness:rough}),list.length);
  list.forEach((b,i)=>{place(b,i);_m.compose(_p,_q,_s);im.setMatrixAt(i,_m);im.setColorAt(i,_c.set(colorOf(b,i)))});
  im.instanceMatrix.needsUpdate=true;if(im.instanceColor)im.instanceColor.needsUpdate=true;im.castShadow=false;im.receiveShadow=false;im.frustumCulled=false;SURR_BLD.add(im);return im};
 // ก้อนหินริมลำธาร
 const rocks=[];for(let k=2;k<inR.length;k+=2){const [x,z]=inR[k];for(const sd of[-1,1]){if(rr()<.45||SEA.k(x,z)>-260)continue;const [px,pz]=inR[k-1],L=Math.hypot(x-px,z-pz)||1,o=wOf(x,z)/2+1+rr()*3;
  const rx=x+(-(z-pz)/L)*o*sd,rz=z+((x-px)/L)*o*sd;rocks.push([rx,rz,H(rx,rz),.6+rr()*1.8])}}
 inst(new THREE.IcosahedronGeometry(1,0),rocks,(b,i)=>{_q.setFromAxisAngle(_y,i*1.7);_p.set(b[0],b[2]+b[3]*.25,b[1]);_s.set(b[3],b[3]*.65,b[3]*.9)},(b,i)=>[0x8a877d,0x9c988c,0x77746b][i%3]);
 // ----- ป่า: สุ่มจุดทั่วพื้นที่ (ไม่ขึ้นในเขตโรงงาน แนวถนนหลัก และลำธาร) มีทุ่งโล่งเป็นหย่อม ; ที่สูงเป็นสน -----
 const broad=[],conif=[];
 for(let n=0;n<160000;n++){if(!(n&511))yield;const r=Math.sqrt(rr())*(GR-120),t=rr()*TAU,x=Math.cos(t)*r,z=C+Math.sin(t)*r;
  const ds=dSite(x,z);if(ds<14||Math.abs(z-MRZ)<MRH+10)continue;if(x>YARD.x0-4&&x<YARD.x1+4&&z>YARD.z0-4&&z<YARD.z1+4)continue;if(FC.some(Q=>x>Q.x0-4&&x<Q.x1+4&&z>Q.z0-4&&z<Q.z1+4)&&dStr(x,z)>=60)continue;if(LAND==='city'&&z<MRZ&&((Math.sin(x*12.9898+z*78.233)*43758.5453)%1+1)%1<.88)continue;
  const s=dStr(x,z);if(s<wOf(x,z)/2+4)continue;
  if(SEA.k(x,z)>-150)continue;if(z<TUN.ZB+5&&TUN.dc(x,z)<MRH+12)continue;if(x>GAS.x0-12&&x<GAS.x1+12&&z>GAS.z0-12&&z<GAS.z1+4)continue;if(x>PO.x0-10&&x<PO.x1+10&&z>PO.z0-4&&z<PO.z1+10)continue;if(x>MALL.x0-8&&x<MALL.x1+8&&z>MALL.z0-4&&z<MALL.z1+8)continue;if(x>CITY.x0-6&&x<CITY.x1&&z>CITY.z0-4&&z<CITY.z1+6)continue;if(x>=CITY2.x0&&x<CITY2.x1&&z>CITY2.z0-4&&z<CITY2.z1+6)continue;if(x>CITY3.x0-6&&x<CITY3.x1&&z>CITY3.z0-4&&z<CITY3.z1+6)continue;if(x>CITY4.x0-6&&x<CITY4.x1+6&&z>CITY4.z0-6&&z<CITY4.z1+6)continue;if(x>WAT.x0-8&&x<WAT.x1+8&&z>WAT.z0-4&&z<WAT.z1+8)continue;if(x>ERW.x0&&x<ERW.x1&&z>ERW.z0&&z<ERW.z1)continue;if(BR.d(x,z)<BR.W/2+8)continue;if(x>AP.R.x0-30&&x<AP.R.x1+30&&z>AP.R.z0-30&&z<AP.R.z1+40)continue;if(AP.rd(x,z)<30)continue;if(x>AP.INT.x0&&x<AP.INT.x1&&z>AP.INT.z0&&z<AP.INT.z1)continue;                                                                                   // ไม่มีต้นไม้บนหาด/ในทะเล
  const h=H(x,z);if(h>360)continue;
  let p=ds<220?.7:.9;if(fbm(x/170,z/170,3)<.36)p*=.25;if(h>300)p*=.4;                                               // ป่าทึบ มีทุ่งโล่งเป็นหย่อม / ยอดเขาโปร่ง
  if(rr()>p)continue;
  const coni=h>70?rr()<.7:rr()<.15,ht=coni?10+rr()*10:7+rr()*8;
  (coni?conif:broad).push([x,z,h,ht,Math.floor(rr()*5)])}
 // ป่าดิบชื้นเขียวขจีฝั่งโรงงาน (z < ถนนหลัก): เติมต้นไม้ใบกว้างหนาแน่นอีกชั้น ทุ่งโล่งน้อย ต้นสูงใหญ่กว่า
 for(let n=0;n<150000;n++){if(!(n&511))yield;const r=Math.sqrt(rr())*2900,t=rr()*TAU,x=Math.cos(t)*r,z=C+Math.sin(t)*r;if(z>MRZ-MRH-10)continue;
  const ds=dSite(x,z);if(ds<14||Math.abs(z-MRZ)<MRH+10)continue;if(x>YARD.x0-4&&x<YARD.x1+4&&z>YARD.z0-4&&z<YARD.z1+4)continue;if(FC.some(Q=>x>Q.x0-4&&x<Q.x1+4&&z>Q.z0-4&&z<Q.z1+4)&&dStr(x,z)>=60)continue;if(LAND==='city'&&z<MRZ&&((Math.sin(x*12.9898+z*78.233)*43758.5453)%1+1)%1<.88)continue;
  const s=dStr(x,z);if(s<wOf(x,z)/2+4)continue;
  if(SEA.k(x,z)>-150)continue;if(z<TUN.ZB+5&&TUN.dc(x,z)<MRH+12)continue;if(x>GAS.x0-12&&x<GAS.x1+12&&z>GAS.z0-12&&z<GAS.z1+4)continue;if(x>PO.x0-10&&x<PO.x1+10&&z>PO.z0-4&&z<PO.z1+10)continue;if(x>MALL.x0-8&&x<MALL.x1+8&&z>MALL.z0-4&&z<MALL.z1+8)continue;if(x>CITY.x0-6&&x<CITY.x1&&z>CITY.z0-4&&z<CITY.z1+6)continue;if(x>=CITY2.x0&&x<CITY2.x1&&z>CITY2.z0-4&&z<CITY2.z1+6)continue;if(x>CITY3.x0-6&&x<CITY3.x1&&z>CITY3.z0-4&&z<CITY3.z1+6)continue;if(x>CITY4.x0-6&&x<CITY4.x1+6&&z>CITY4.z0-6&&z<CITY4.z1+6)continue;if(x>WAT.x0-8&&x<WAT.x1+8&&z>WAT.z0-4&&z<WAT.z1+8)continue;if(x>ERW.x0&&x<ERW.x1&&z>ERW.z0&&z<ERW.z1)continue;if(BR.d(x,z)<BR.W/2+8)continue;if(x>AP.R.x0-30&&x<AP.R.x1+30&&z>AP.R.z0-30&&z<AP.R.z1+40)continue;if(AP.rd(x,z)<30)continue;if(x>AP.INT.x0&&x<AP.INT.x1&&z>AP.INT.z0&&z<AP.INT.z1)continue;                                                                                   // ไม่มีต้นไม้บนหาด/ในทะเล
  const h=H(x,z);if(h>360)continue;
  let p=ds<40?.55:.97;if(fbm(x/170,z/170,3)<.22)p*=.5;if(h>300)p*=.5;                                               // ป่าทึบ มีทุ่งโล่งเป็นหย่อม / ยอดเขาโปร่ง
  if(rr()>p)continue;
  const coni=h>120?rr()<.5:rr()<.06,ht=coni?10+rr()*10:8+rr()*11;
  (coni?conif:broad).push([x,z,h,ht,Math.floor(rr()*5)])}
 if(QP.trees<1){const keep=t=>dSite(t[0],t[1])<260||((Math.sin(t[0]*12.9898+t[1]*78.233)*43758.5453)%1+1)%1<QP.trees;   // คุณภาพต่ำ/มาตรฐาน: ลดต้นไม้ป่ารอบนอก (ใกล้โรงงานเก็บครบ)
  for(const L of [broad,conif]){let j=0;for(const t of L)if(keep(t))L[j++]=t;L.length=j}}
 const trunkG=new THREE.CylinderGeometry(.16,.26,1,5).translate(0,.5,0),crownG=new THREE.IcosahedronGeometry(1,0),coneG=new THREE.ConeGeometry(1,1,7).translate(0,.5,0);
 const greens=[0x3f8f35,0x4fa63f,0x62b347,0x3a8a3c,0x74b84a],pines=[0x24502c,0x2c5e33,0x1f4a2a,0x33673a,0x28563a];
 const all=[...broad,...conif];yield;
 inst(trunkG,all,t=>{_q.identity();_p.set(t[0],t[2]-.2,t[1]);_s.set(1,t[3]*.45,1)},()=>0x5e4330);yield;
 {const nb=broad.filter(t=>dSite(t[0],t[1])<450),fb=broad.filter(t=>dSite(t[0],t[1])>=450),pl=t=>{_q.setFromAxisAngle(_y,t[0]*.37);_p.set(t[0],t[2]+t[3]*.62,t[1]);_s.set(t[3]*.33,t[3]*.36,t[3]*.33)};   // ใกล้โรงงาน = พุ่มกลมฟู
  inst(crownG,fb,pl,t=>greens[t[4]]);const im=inst(puffG(0),nb,t=>{pl(t);_s.multiplyScalar(.85)},t=>greens[t[4]]);if(im)im.material.vertexColors=true}
 yield;
 inst(coneG,conif,t=>{_q.setFromAxisAngle(_y,t[1]*.21);_p.set(t[0],t[2]+t[3]*.22,t[1]);_s.set(t[3]*.24,t[3]*.85,t[3]*.24)},t=>pines[t[4]]);
 yield SHOW;   // ป่า
 // ----- ถนนคอนกรีตลงหาด (ระดับตามพื้นที่ปรับราบแล้ว → ไต่ขึ้นเนินทรายหน้าหาดนุ่ม ๆ) + ลานจอดปลายถนน -----
 {const pts=BR.pts,pos=[],hw=BR.W/2;for(let k=1;k<pts.length;k++){const n=i=>{const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)],L=Math.hypot(b[0]-a[0],b[1]-a[1])||1;return [-(b[1]-a[1])/L*hw,(b[0]-a[0])/L*hw]};
   const [ax,az]=pts[k-1],[bx,bz]=pts[k],na=n(k-1),nb=n(k),yy=(i,x,z)=>Math.max(i<3?.31:.17,H(x,z)+.22),ya=yy(k-1,ax,az),yb=yy(k,bx,bz);   // ช่วงต่อทางหลัก: ยกเท่าฟุตบาท (ข้ามคันหินได้เนียน)
   pos.push(ax+na[0],ya,az+na[1],bx+nb[0],yb,bz+nb[1],bx-nb[0],yb,bz-nb[1], ax+na[0],ya,az+na[1],bx-nb[0],yb,bz-nb[1],ax-na[0],ya,az-na[1])}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();
  if(g.attributes.normal.array[1]<0){const a=g.attributes.position.array;for(let i=0;i<a.length;i+=9)for(let c=0;c<3;c++){const t=a[i+3+c];a[i+3+c]=a[i+6+c];a[i+6+c]=t}g.computeVertexNormals()}
  const m=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:0xc9c6bd,roughness:.92,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));m.receiveShadow=true;SURR_BLD.add(m);
  for(let k=6;k<pts.length;k+=4){const [ax,az]=pts[k-1],[bx,bz]=pts[k],j=new THREE.Mesh(new THREE.BoxGeometry(.12,.04,BR.W),new THREE.MeshStandardMaterial({color:0x8f8c85}));   // รอยต่อแผ่นคอนกรีต
   j.position.set(bx,Math.max(.17,H(bx,bz)+.22)+.01,bz);j.rotation.y=-Math.atan2(bz-az,bx-ax);SURR_BLD.add(j)}}
 // ----- ร่มชายหาดหลากสี + เก้าอี้ผ้าใบ: เรียงตามแนวหาดสองข้างปลายถนนลงหาด -----
 {const [ex,ez]=BR.pts[BR.pts.length-1],pp0=SEA.p(ex,ez),cols=[0xe63946,0xf4a261,0x2a9d8f,0xffd166,0x457b9d,0xef476f,0x06d6a0,0x9b5de5,0xf15bb5,0x00bbf9];
  let s2=777;const r2=()=>(s2=(s2*16807)%2147483647)/2147483647;const poleM=new THREE.MeshStandardMaterial({color:0xeeeeee,roughness:.5}),canG=new THREE.ConeGeometry(1.6,.7,8),poleG=new THREE.CylinderGeometry(.04,.04,2.4,6);
  for(let i=0;i<34;i++){const p=pp0+(i-17)*9+(r2()-.5)*4,cd=SEA.cd(p),d=cd-48-r2()*28,x=d*SEA.ux-p*SEA.uz,z=C+d*SEA.uz+p*SEA.ux;if(Math.hypot(x-ex,z-ez)<12)continue;
   const y=H(x,z)-.1,c=cols[i%cols.length],gp=new THREE.Group();gp.position.set(x,y,z);gp.rotation.set((r2()-.5)*.12,r2()*6.3,(r2()-.5)*.12);
   const pl=new THREE.Mesh(poleG,poleM);pl.position.y=1.2;gp.add(pl);const cn=new THREE.Mesh(canG,new THREE.MeshStandardMaterial({color:c,roughness:.6}));cn.position.y=2.55;gp.add(cn);
   const tw=new THREE.Mesh(new THREE.BoxGeometry(.7,.12,1.9),new THREE.MeshStandardMaterial({color:cols[(i+3)%cols.length],roughness:.8}));tw.position.set(1.1,.25,.2);tw.rotation.z=-.12;gp.add(tw);   // เก้าอี้ผ้าใบ
   SURR_BLD.add(gp)}}
 // ----- เสาสัญญาณโทรศัพท์มือถือ (โครงถักเหล็ก 4 ขา) + ไฟเตือนอากาศยานสีแดงกะพริบบนยอดเสาและยอดตึกสูง (AVL2/AVLS กะพริบใน loop) -----
 AVL2=new THREE.MeshBasicMaterial({color:0x3a0606});AVLS=new THREE.SpriteMaterial({map:RLHALO.map,color:0xff2a2a,blending:THREE.AdditiveBlending,depthWrite:false,transparent:true,fog:false,opacity:0});
 const TWG=[],TWA=[],TWR=[],AVP=[];   // TWG = เหล็กเทา, TWA = อุปกรณ์สีขาว, TWR = โครงเสาช่วงสีแดง
 const beam=(a,b,r,to=TWG)=>{const d=new THREE.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]),L=d.length(),g=new THREE.CylinderGeometry(r,r,L,4);g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize()));g.translate((a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2);to.push(g)};
 // เสาโครงถักเหล็ก 4 ขาเรียวขึ้น ทาสีแดง-ขาวสลับเป็นช่วง ; ค้ำกากบาท (X) ทุกช่อง ; บันไดลิง/รางสายด้านหนึ่ง ; ช่วงบนตรงแคบ มีชานแผงเสาอากาศ 3 ทิศ + จานไมโครเวฟหลายระดับ ; ยอดเป็นเสาเล็ก + ไฟเตือนอากาศยาน
 const tower=(x,y0,z,H0,yaw)=>{const H=H0*1.35,lv=12,top=.82,q0=3.4,q1=.95,WH=[],cr=k=>{const t=k/lv,h=y0+H*t,q=t<top?q0+(q1-q0)*Math.pow(t/top,.85):q1;return [[x-q,h,z-q],[x+q,h,z-q],[x+q,h,z+q],[x-q,h,z+q]]};
  for(let k=0;k<lv;k++){const A=cr(k),B=cr(k+1),to=(Math.floor((lv-1-k)/2)%2===0)?TWR:TWA;   // ช่วงละ 2 ชั้น: แดง (บนสุด) / ขาว สลับลงมา
   for(let i=0;i<4;i++){const j=(i+1)%4;beam(A[i],B[i],.26,to);beam(A[i],B[j],.09,to);beam(A[j],B[i],.09,to);beam(B[i],B[j],.11,to);
    const m=[(A[i][0]+B[j][0])/2,(A[i][1]+B[j][1])/2,(A[i][2]+B[j][2])/2];beam([(A[i][0]+A[j][0])/2,A[i][1],(A[i][2]+A[j][2])/2],m,.06,to)}}   // ขาเสา + ค้ำกากบาท + คานรอบ + ค้ำย่อย
  {const L0=cr(0)[0],L1=cr(lv)[0];beam([L0[0]+.35,y0,L0[2]+.35],[L1[0]+.2,y0+H,L1[2]+.2],.07);beam([L0[0]+.75,y0,L0[2]+.35],[L1[0]+.5,y0+H,L1[2]+.2],.07)}   // บันไดลิง / รางสายไฟ (เทา)
  const yt=y0+H;TWG.push(new THREE.CylinderGeometry(1.9,1.9,.15,16).translate(x,yt-.1,z),new THREE.CylinderGeometry(1.9,1.9,.12,16).translate(x,yt-6.2,z));   // ชานบน 2 ชั้น
  beam([x,yt,z],[x,yt+3,z],.12,TWR);beam([x,yt+3,z],[x,yt+6,z],.09,TWA);beam([x,yt+6,z],[x,yt+7.5,z],.07,TWR);   // เสายอด (แดง-ขาว)
  for(let q=0;q<3;q++){const a=yaw+q*TAU/3;for(const dy of[-1.6,-4.6])TWA.push(new THREE.BoxGeometry(.45,2.4,.18).rotateY(Math.PI/2-a).translate(x+Math.cos(a)*1.75,yt+dy,z+Math.sin(a)*1.75))}   // แผงเสาอากาศ 3 ทิศ × 2 ชั้น
  for(const [dy,r,da] of[[-3,.75,.5],[-8.5,1.1,2.3],[-11,.85,3.9],[-15,1.25,1.3]]){const a=yaw+da,R=q1+.9+r*.4;   // จานไมโครเวฟทรงกลมขาว (หลายระดับ หลายทิศ) + ขอบจาน + ขายึด
   TWA.push(new THREE.CylinderGeometry(r,r*.92,.55,20).rotateZ(Math.PI/2).rotateY(-a).translate(x+Math.cos(a)*R,yt+dy,z+Math.sin(a)*R));
   TWG.push(new THREE.CylinderGeometry(.12,.12,R,6).rotateZ(Math.PI/2).rotateY(-a).translate(x+Math.cos(a)*R/2,yt+dy,z+Math.sin(a)*R/2))}
  TWA.push(new THREE.BoxGeometry(2.4,2.4,1.6).translate(x+5.2,y0+1.2,z));AVP.push([x,yt+7.8,z,12])};                   // ตู้อุปกรณ์ฐานเสา + ไฟแดงยอดเสา
 yield SHOW;   // ถนน/ร่มชายหาด
 // ----- ชุมชนเมืองฝั่งตรงข้ามโรงงาน: ซอยหลัก/ซอยย่อยคดเคี้ยวออกจากถนนหลัก + ตรอกแยกเชื่อมกัน ; ตึกแถวริมถนน อพาร์ทเม้นท์ คอนโด บ้านชุมชนอัดแน่นเต็มพื้นที่ -----
 //  วางบนตาราง occupancy 2 ม. (กันทับถนน/อาคารอื่น/พื้นที่ต้องเว้น: ไปรษณีย์ ห้าง วัด ทางด่วนสนามบิน อุโมงค์) ; อาคารทั้งหมดรวมเป็น 2 mesh (ผนังมีลายหน้าต่าง + หลังคา) เพื่อความเร็ว
 //  กลางคืน: หน้าต่างบางบานเปิดไฟ (CITYM.emissiveIntensity ใน setTime) + ไฟซอย
 const MIRG=new THREE.Group();MIRG.name='cityFactorySide';MIRG.scale.z=-1;MIRG.position.z=2*MRZ;   // ชุดสะท้อนแกน z รอบแนวกลางถนนหลัก
 const CITYGEN=function*(MIR){const tC=performance.now(),RA=MIR?FCV:[CITY,CITY2,CITY3,CITY4];let s5=MIR?4321:777;const OUT=MIR?MIRG:SURR_BLD,XB1=Math.max(...RA.map(r=>r.x1)),ZB1=Math.max(...RA.map(r=>r.z1)),nT0=TWG.length,nA0=TWA.length,nR0=TWR.length,nP0=AVP.length;const r5=()=>(s5=(s5*16807)%2147483647)/2147483647;
  const CS=2,X0=Math.min(...RA.map(r=>r.x0)),Z0=Math.min(...RA.map(r=>r.z0)),GW=Math.ceil((XB1-X0)/CS),GH=Math.ceil((ZB1-Z0)/CS),occ=new Uint8Array(GW*GH);   // 0 ว่าง 1 ห้าม 2 ถนน 3 อาคาร/ต้นไม้
  const inRA=(x,z)=>RA.some(R=>x>R.x0&&x<R.x1&&z>R.z0&&z<R.z1),inR=(R,x,z,m)=>x>R.x0-m&&x<R.x1+m&&z>R.z0-m&&z<R.z1+m;
  const banM=(x,zv)=>{const z=2*MRZ-zv;return !inRA(x,zv)||zv<MRZ+MRH+3||inR(YARD,x,z,14)||inR(GAS,x,z,10)||inR(AP.INT,x,z,8)||TUN.dc(x,z)<28||dStr(x,z)<60||SEA.k(x,z)>-220||BR.d(x,z)<16};   // ฝั่งโรงงาน: ตรวจด้วยพิกัดจริง
  const banF=(x,z)=>MIR?banM(x,z):!inRA(x,z)||z<MRZ+MRH+3||inR(PO,x,z,5)||inR(MALL,x,z,6)||inR(BYK,x,z,6)||inR(WAT,x,z,10)||Math.abs(x-AP.XA)<42||(x>-875&&x<-525&&z<MRZ+200)||(z>MRZ+212&&z<MRZ+232&&x>-712&&x<-518)||AP.rd(x,z)<28
   ||Math.hypot(x-TUN.XS,z-(TUN.ZP+220))<340||TUN.dc(x,z)<28||dStr(x,z)<60||SEA.k(x,z)>-220||BR.d(x,z)<16;
  for(let j=0;j<GH;j++){if(!(j&3))yield;for(let i=0;i<GW;i++)if(banF(X0+(i+.5)*CS,Z0+(j+.5)*CS))occ[j*GW+i]=1}
  const cell=(x,z)=>{const i=Math.floor((x-X0)/CS),j=Math.floor((z-Z0)/CS);return i<0||j<0||i>=GW||j>=GH?1:occ[j*GW+i]};
  const rect=(cx,cz,w,d,th,m,set)=>{const ca=Math.cos(th),sa=Math.sin(th),hw=w/2+m,hd=d/2+m,ex=Math.abs(ca)*hw+Math.abs(sa)*hd,ez=Math.abs(sa)*hw+Math.abs(ca)*hd;
   const i0=Math.floor((cx-ex-X0)/CS),i1=Math.floor((cx+ex-X0)/CS),j0=Math.floor((cz-ez-Z0)/CS),j1=Math.floor((cz+ez-Z0)/CS);
   for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){const x=X0+(i+.5)*CS-cx,z=Z0+(j+.5)*CS-cz,lx=x*ca+z*sa,lz=-x*sa+z*ca;if(Math.abs(lx)>hw||Math.abs(lz)>hd)continue;
    if(i<0||j<0||i>=GW||j>=GH){if(!set)return false;continue}const k=j*GW+i;if(set)occ[k]=set;else if(occ[k])return false}return true};
  // ---- โครงข่ายถนน: ทุกเส้นที่สร้างแล้วจองช่อง grid ทันที (rid = id ถนน, rcnt = จำนวนถนนที่ทับช่องนั้น → ทางแยก)
  //      เส้นที่สร้างทีหลังวิ่งไปชนถนนเดิม = ต่อเป็นทางแยกตัว T ที่แนวกึ่งกลางถนนนั้นแล้วหยุด (ไม่วิ่งทับ/ขนาน/ตัดผ่านกลางถนน)
  const roads=[],lx0=MIR?-2100:-2100+17.5,rid=new Int16Array(GW*GH).fill(-1),rlast=new Int16Array(GW*GH).fill(-1),rcnt=new Uint8Array(GW*GH);
  const prep=r=>{const c=[0];for(let i=1;i<r.pts.length;i++)c.push(c[i-1]+Math.hypot(r.pts[i][0]-r.pts[i-1][0],r.pts[i][1]-r.pts[i-1][1]));r.cum=c;r.L=c[c.length-1]};
  const cover=(r,id)=>{for(let i=1;i<r.pts.length;i++){const [ax,az]=r.pts[i-1],[bx,bz]=r.pts[i],L=Math.hypot(bx-ax,bz-az)||1,th=Math.atan2(bz-az,bx-ax),cx=(ax+bx)/2,cz=(az+bz)/2,ca=Math.cos(th),sa=Math.sin(th),hw=(L+r.hw)/2,hd=r.hw+.5,ex=Math.abs(ca)*hw+Math.abs(sa)*hd,ez=Math.abs(sa)*hw+Math.abs(ca)*hd;
    const i0=Math.max(0,Math.floor((cx-ex-X0)/CS)),i1=Math.min(GW-1,Math.floor((cx+ex-X0)/CS)),j0=Math.max(0,Math.floor((cz-ez-Z0)/CS)),j1=Math.min(GH-1,Math.floor((cz+ez-Z0)/CS));
    for(let j=j0;j<=j1;j++)for(let q=i0;q<=i1;q++){const x=X0+(q+.5)*CS-cx,z=Z0+(j+.5)*CS-cz,lx=x*ca+z*sa,lz=-x*sa+z*ca;if(Math.abs(lx)>hw||Math.abs(lz)>hd)continue;const k=j*GW+q;occ[k]=2;rid[k]=id;if(rlast[k]!==id){rlast[k]=id;if(rcnt[k]<255)rcnt[k]++}}}};
  const addRoad=r=>{prep(r);cover(r,roads.length);roads.push(r)};
  const gidx=(x,z)=>{const i=Math.floor((x-X0)/CS),j=Math.floor((z-Z0)/CS);return i<0||j<0||i>=GW||j>=GH?-1:j*GW+i};
  const jn=(x,z)=>{const k=gidx(x,z);return k>=0&&rcnt[k]>=2};   // อยู่ในพื้นที่ทางแยก/รอยต่อถนน
  // ชนถนนเส้นอื่นที่จุด (px,pz) → เพิ่มจุดปลายบนแนวกึ่งกลางถนนนั้น (ทางแยกตัว T) ; คืน true ถ้าต่อได้
  const snapTo=(pts,px,pz)=>{const k=gidx(px,pz),id=k<0?-1:rid[k];if(id<0)return false;const o=roads[id];let best=1e9,bp=null;
    for(let i=1;i<o.pts.length;i++){const a=o.pts[i-1],b=o.pts[i],dx=b[0]-a[0],dz=b[1]-a[1],L2=dx*dx+dz*dz||1;let t=((px-a[0])*dx+(pz-a[1])*dz)/L2;t=Math.max(0,Math.min(1,t));const qx=a[0]+dx*t,qz=a[1]+dz*t,d=Math.hypot(px-qx,pz-qz);if(d<best){best=d;bp=[qx,qz]}}
    if(!bp)return false;pts.push(bp);return true};
  // ฝั่งโรงงาน: ถนนสายรองแนวขวาง/แนวยาวผ่านหลังโรงงาน (ต่อจากถนนหลัก) — สร้างก่อน ให้ซอยจากถนนหลักมาชนเป็นทางแยก
  const coll=[],BRGL=[];   // BRGL = ช่วงสะพานข้ามลำธารของถนนสายรอง
  if(MIR){const zr=z=>2*MRZ-z,line=(x0,z0,x1,z1)=>{const L=Math.hypot(x1-x0,z1-z0),n=Math.ceil(L/6),P=[],ph=r5()*6;for(let i=0;i<=n;i++){const t=i/n,w=Math.sin(t*5+ph)*3;P.push([x0+(x1-x0)*t-(z1-z0)/L*w,z0+(z1-z0)*t+(x1-x0)/L*w])}return P};
   [line(-690,zr(-178),292,zr(-178)),line(-690,zr(-440),186,zr(-440)),line(-690,zr(-670),186,zr(-670)),line(-150,MRZ+MRH,-150,zr(-692)),line(-420,MRZ+MRH,-420,zr(-692)),line(215,MRZ+MRH,215,zr(-412))].forEach((P,li)=>{
    let cur=[],last=null;const put=()=>{if(cur.length>5){const e=last&&last[last.length-1];const gp=e?Math.hypot(cur[0][0]-e[0],cur[0][1]-e[1]):1e9,brg=gp>30&&gp<=170&&dStr((cur[0][0]+e[0])/2,2*MRZ-(cur[0][1]+e[1])/2)<60;if(gp<=30||brg){if(brg)BRGL.push([e,cur[0]]);last.push(...cur)}else{cur.li=li;coll.push(cur);last=cur}}cur=[]};   /* ช่วงห้ามสร้างแคบ (≤ 30 ม.) → ถนนวิ่งผ่านต่อเนื่อง */for(const q of P){if(cell(q[0],q[1])===1)put();else cur.push(q)}put()});
   // ปลายถนนสายรองที่ถูกตัดช่วง (เขตห้ามสร้าง) → ต่อเข้าถนนหลัก/ถนนสายรองเส้นอื่นที่อยู่ใกล้ (≤ 20 ม.) ให้เป็นทางแยกจริง ไม่ลอยค้าง
   const near=(p,self)=>{let best=20,bp=null;for(const o of coll){if(o.li===self.li)continue;for(let i=1;i<o.length;i++){const a=o[i-1],b=o[i],dx=b[0]-a[0],dz=b[1]-a[1],L2=dx*dx+dz*dz||1;let t=((p[0]-a[0])*dx+(p[1]-a[1])*dz)/L2;t=Math.max(0,Math.min(1,t));const qx=a[0]+dx*t,qz=a[1]+dz*t,d=Math.hypot(p[0]-qx,p[1]-qz);if(d<best){best=d;bp=[qx,qz]}}}return bp};
   for(const [a,b] of BRGL){const L=Math.hypot(b[0]-a[0],b[1]-a[1]),th=Math.atan2(b[1]-a[1],b[0]-a[0]),nx=-Math.sin(th),nz=Math.cos(th),mx=(a[0]+b[0])/2,mz=(a[1]+b[1])/2,cm=M(0xc4c6c8,{roughness:.85});   // สะพาน: พื้นสะพาน + ราวกันตก 2 ข้าง
    const dk=new THREE.Mesh(new THREE.BoxGeometry(L+6,.8,10.4),cm);dk.position.set(mx,-.14,mz);dk.rotation.y=-th;dk.receiveShadow=true;OUT.add(dk);
    for(const sd of[-1,1]){const rl=new THREE.Mesh(new THREE.BoxGeometry(L+6,.9,.35),cm);rl.position.set(mx+nx*sd*5,.72,mz+nz*sd*5);rl.rotation.y=-th;rl.castShadow=true;OUT.add(rl)}}
   for(const pts of coll){const a=pts[0],b=pts[pts.length-1];let y0;
    if(a[1]>MRZ+MRH-1&&a[1]-(MRZ+MRH)<16){if(a[1]>MRZ+MRH+.5)pts.unshift([a[0],MRZ+MRH]);y0=.15}else{const q=near(a,pts);if(q){pts.unshift(q);y0=.27}}
    const q=near(b,pts);if(q)pts.push(q);
    addRoad({pts,hw:4.5,kind:2,y0})}}
  for(let k=Math.ceil((X0+25-lx0-17.5)/35);;k+=2+Math.floor(r5()*3)){const sx=lx0+17.5+35*k;if(sx>XB1-12)break;if(cell(sx,MRZ+MRH+6)===1||cell(sx,MRZ+30)===1||!rect(sx,MRZ+MRH+16,22,14,0,0,0))continue;   // ปากซอยต้องไม่ชิดถนนเดิม
   const main=r5()<.32,hw=main?4.5:3,L=main?480+r5()*260:160+r5()*420,pts=[[sx,MRZ+MRH]];let x=sx,z=MRZ+MRH+6,a=Math.PI/2,da=0;pts.push([x,z]);
   for(let d=0;d<L;d+=6){da+=(r5()-.5)*.06;da*=.92;a=Math.max(Math.PI/2-.4,Math.min(Math.PI/2+.4,a+da));const nx=x+Math.cos(a)*6,nz=z+Math.sin(a)*6,c=cell(nx,nz);if(c===1)break;if(c===2){snapTo(pts,nx,nz);break}x=nx;z=nz;pts.push([x,z])}
   if(pts.length>5)addRoad({pts,hw,kind:main?2:1,y0:.15})}
  if(!MIR){const P=AP.road;for(let z=MRZ+260;z<MRZ+1100;z+=80+r5()*60)for(const s of[-1,1]){if(r5()<.2)continue;let k=1;while(k<P.length-1&&P[k][1]<z)k++;   /* ปากซอยอยู่ที่ขอบถนนจริง ตั้งฉากกับแนวถนน (รวมช่วงโค้งเข้าสนามบิน) */
   const A=P[k-1],B=P[k],dl=Math.hypot(B[0]-A[0],B[1]-A[1])||1,tx=(B[0]-A[0])/dl,tz=(B[1]-A[1])/dl,u=Math.max(0,Math.min(1,(z-A[1])/((B[1]-A[1])||1))),nx=s*tz,nz=-s*tx,e=AP.edge(z),ex=A[0]+(B[0]-A[0])*u+nx*e,ez=z+nz*e;
   let d=33;while(d<70&&cell(ex+nx*(d+6),ez+nz*(d+6))===1)d+=3;const sx=ex+nx*d,sz=ez+nz*d;if(d>=70||!rect(sx+nx*12,sz+nz*12,14,22,0,0,0))continue;   // ซอยแยกจากถนนเข้าสนามบิน (ออกซ้าย/ขวา)
   const main=r5()<.3,hw=main?4.5:3,L=220+r5()*420,a0=Math.atan2(nz,nx),pts=[[ex,ez],[sx,sz]];let x=sx,zz=sz,a=a0,da=0;
   for(let d=0;d<L;d+=6){da+=(r5()-.5)*.06;da*=.92;a=Math.max(a0-.4,Math.min(a0+.4,a+da));const nx=x+Math.cos(a)*6,nz=zz+Math.sin(a)*6,c=cell(nx,nz);if(c===1)break;if(c===2){snapTo(pts,nx,nz);break}x=nx;zz=nz;pts.push([x,zz])}
   if(pts.length>5)addRoad({pts,hw,kind:main?2:1,y0:.21})}}
  // ฝั่งโรงงาน: ซอยแยกจากถนนสายรอง ให้ชุมชนเต็มพื้นที่
  if(MIR){
   for(const c of coll)for(let k=4;k<c.length-4;k+=9+((r5()*6)|0))for(const sd of[-1,1]){if(r5()<.3)continue;const [ax,az]=c[k-1],[bx,bz]=c[k+1],L=Math.hypot(bx-ax,bz-az)||1,nx=-(bz-az)/L*sd,nz=(bx-ax)/L*sd;
    let x=c[k][0]+nx*9,z=c[k][1]+nz*9;if(cell(x,z)!==0||jn(c[k][0],c[k][1]))continue;const a0=Math.atan2(nz,nx);let a=a0,da=0;const pts=[[c[k][0]+nx*4.4,c[k][1]+nz*4.4],[x,z]],LL=70+r5()*200;
    for(let d=0;d<LL;d+=6){da+=(r5()-.5)*.06;da*=.92;a=Math.max(a0-.4,Math.min(a0+.4,a+da));const qx=x+Math.cos(a)*6,qz=z+Math.sin(a)*6,cq=cell(qx,qz);if(cq===1)break;if(cq===2){snapTo(pts,qx,qz);break}x=qx;z=qz;pts.push([x,z])}
    if(pts.length>5)addRoad({pts,hw:3,kind:1,y0:.27})}}
  const RAw=RA.map(R=>(R.x1-R.x0)*(R.z1-R.z0)),RAs=RAw.reduce((a,b)=>a+b),pickR=()=>{let t=r5()*RAs;for(let i=0;i<RA.length;i++){t-=RAw[i];if(t<=0)return RA[i]}return RA[0]};
  const pose=(r,d)=>{let i=1;while(i<r.cum.length-1&&r.cum[i]<d)i++;const a=r.pts[i-1],b=r.pts[i],t=Math.max(0,Math.min(1,(d-r.cum[i-1])/((r.cum[i]-r.cum[i-1])||1))),dx=b[0]-a[0],dz=b[1]-a[1],L=Math.hypot(dx,dz)||1;return [a[0]+dx*t,a[1]+dz*t,dx/L,dz/L]};
  yield;
  // ---- ตรอก/ซอยย่อยแยกจากซอย (กว้าง 3.6 ม.) คดเล็กน้อย ชนซอยข้างเคียงได้ ----
  const nS=roads.length;for(let q=0;q<nS;q++){const r=roads[q];for(let d=30+r5()*20;d<r.L-15;d+=32+r5()*34){if(r5()<.6)continue;const s=r5()<.5?-1:1,[px,pz,tx,tz]=pose(r,d);
    let a=Math.atan2(tz,tx)+s*(Math.PI/2+(r5()-.5)*.3),x=px-tz*s*r.hw,z=pz+tx*s*r.hw,da=0;const pts=[[x,z]],L=25+r5()*110;
    for(let e=0;e<L;e+=4){da+=(r5()-.5)*.08;da*=.9;a+=da;const nx=x+Math.cos(a)*4,nz=z+Math.sin(a)*4,c=cell(nx,nz);if(c===1||c===3)break;x=nx;z=nz;pts.push([x,z]);if(c===2&&e>6)break}
    if(pts.length>4)addRoad({pts,hw:1.8,kind:3})}}
  yield;
  // ---- ตรวจโครงข่าย: ทุกถนนต้องต่อถึงถนนหลักของเส้นนั้น (ถนนหน้าโรงงาน / ถนนเข้าสนามบิน) ผ่านถนนเส้นอื่นได้ — เส้นที่ไม่ต่อ = ตัดทิ้ง ----
  {const N=roads.length,adj=roads.map(()=>[]),sd=(p,a,b)=>{const dx=b[0]-a[0],dz=b[1]-a[1],L2=dx*dx+dz*dz||1;let t=((p[0]-a[0])*dx+(p[1]-a[1])*dz)/L2;t=Math.max(0,Math.min(1,t));return Math.hypot(p[0]-a[0]-dx*t,p[1]-a[1]-dz*t)},
    dR=(o,p)=>{let m=1e9;for(let i=1;i<o.pts.length;i++)m=Math.min(m,sd(p,o.pts[i-1],o.pts[i]));return m},
    cx=(a,b,c,d)=>{const r=(b[0]-a[0])*(d[1]-c[1])-(b[1]-a[1])*(d[0]-c[0]);if(Math.abs(r)<1e-9)return false;const t=((c[0]-a[0])*(d[1]-c[1])-(c[1]-a[1])*(d[0]-c[0]))/r,u=((c[0]-a[0])*(b[1]-a[1])-(c[1]-a[1])*(b[0]-a[0]))/r;return t>=0&&t<=1&&u>=0&&u<=1},
    bb=roads.map(r=>{let x0=1e9,x1=-1e9,z0=1e9,z1=-1e9;for(const [x,z] of r.pts){x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z)}return [x0-r.hw-2,x1+r.hw+2,z0-r.hw-2,z1+r.hw+2]});
   for(let i=0;i<N;i++)for(let j=i+1;j<N;j++){const a=bb[i],b=bb[j];if(a[1]<b[0]||b[1]<a[0]||a[3]<b[2]||b[3]<a[2])continue;const A=roads[i],B=roads[j];
    let t=[A.pts[0],A.pts[A.pts.length-1]].some(p=>dR(B,p)<B.hw+1.5)||[B.pts[0],B.pts[B.pts.length-1]].some(p=>dR(A,p)<A.hw+1.5);
    for(let p=1;!t&&p<A.pts.length;p++)for(let q=1;q<B.pts.length;q++)if(cx(A.pts[p-1],A.pts[p],B.pts[q-1],B.pts[q])){t=true;break}
    if(t){adj[i].push(j);adj[j].push(i)}}
   const end=r=>[r.pts[0],r.pts[r.pts.length-1]],seen=new Uint8Array(N),Q=[];
   roads.forEach((r,i)=>{if(end(r).some(p=>p[1]<MRZ+MRH+1.5||(!MIR&&AP.rd(p[0],p[1])<AP.edge(p[1])+2))){seen[i]=1;Q.push(i)}});
   while(Q.length){const i=Q.pop();for(const j of adj[i])if(!seen[j]){seen[j]=1;Q.push(j)}}
   const gone=new Set();for(let i=0;i<N;i++)if(!seen[i])gone.add(i);
   if(gone.size){for(let k=0;k<occ.length;k++)if(gone.has(rid[k])&&rcnt[k]<=1){occ[k]=0;rcnt[k]=0}else if(gone.has(rid[k])&&rcnt[k]>1)rcnt[k]--;
    for(let i=N-1;i>=0;i--)if(gone.has(i))roads.splice(i,1)}
   console.info(`[factoryScene3d] road network ${MIR?'factory side':'city'}: ${N} roads, removed ${gone.size} not connected to main road`)}
  yield;
  // ---- ผิวถนน (ribbon รวม mesh) ----
  // ให้ทุกสามเหลี่ยมหันหน้าขึ้น (ถ้าหันลง วัสดุสองหน้าจะกลับ normal ลง → ผิวถนนมืดเป็นสีดำ)
  const upF=a=>{for(let i=0;i<a.length;i+=9){const ux=a[i+3]-a[i],uz=a[i+5]-a[i+2],vx=a[i+6]-a[i],vz=a[i+8]-a[i+2];if(uz*vx-ux*vz<0)for(let c=0;c<3;c++){const t=a[i+3+c];a[i+3+c]=a[i+6+c];a[i+6+c]=t}}return a};
  {const mk=(list,y,m)=>{const pos=[];for(const r of list){const P=r.pts,nr=i=>{const a=P[Math.max(0,i-1)],b=P[Math.min(P.length-1,i+1)],L=Math.hypot(b[0]-a[0],b[1]-a[1])||1;return [-(b[1]-a[1])/L*r.hw,(b[0]-a[0])/L*r.hw]};
     for(let i=1;i<P.length;i++){const a=P[i-1],b=P[i],na=nr(i-1),nb=nr(i);pos.push(a[0]+na[0],y,a[1]+na[1],b[0]-nb[0],y,b[1]-nb[1],b[0]+nb[0],y,b[1]+nb[1], a[0]+na[0],y,a[1]+na[1],a[0]-na[0],y,a[1]-na[1],b[0]-nb[0],y,b[1]-nb[1])}}
    upF(pos);const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_,i)=>i%3===1?1:0),3));
    const o=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:m,roughness:.92,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));o.receiveShadow=true;OUT.add(o)};
   mk(roads.filter(r=>r.kind<3),.27,0x45484f);mk(roads.filter(r=>r.kind===3),.268,0x45484f)}   // สีเดียวกับถนนหลัก
  yield;
  // ปากซอย: ขอบโค้งรับมุม (curb return รัศมี 4.5 ม.) + ลาดจากระดับผิวถนนหลักขึ้นข้ามแนวฟุตบาท ให้รอยต่อเนียน
  {const pos=[],RC2=4.5,N=10;for(const r of roads){if(r.kind===3||r.y0===undefined)continue;const [ax,az]=r.pts[0],[bx,bz]=r.pts[1],L=Math.hypot(bx-ax,bz-az)||1,ux=(bx-ax)/L,uz=(bz-az)/L,nx=-uz,nz=ux;
    const row=k=>{const t=k/N*RC2,e=RC2-Math.sqrt(Math.max(0,RC2*RC2-(RC2-t)*(RC2-t))),h=r.hw+e,y=t<.6?r.y0+(.27-r.y0)*t/.6:.27,cx=ax+ux*t,cz=az+uz*t;return [[cx-nx*h,y,cz-nz*h],[cx+nx*h,y,cz+nz*h]]};
    for(let k=0;k<N;k++){const [a,b]=row(k),[c,d]=row(k+1);pos.push(...a,...b,...d,...a,...d,...c)}}
   upF(pos);const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();
   const o=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:0x45484f,roughness:.92,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));o.receiveShadow=true;OUT.add(o)}
  yield;
  // เส้นจราจร: ซอย = เส้นประขาวกึ่งกลาง (ยาว 3 ม. เว้น 5 ม.) ; ซอยหลัก = + เส้นขอบทางทึบ ; ทุกซอย = เส้นหยุดขาวที่ปากซอย
  {const pos=[],strip=(r,d0,d1,lat,w)=>{for(let d=d0;d<d1-.01;d+=2){const e=Math.min(d1,d+2),[ax,az,atx,atz]=pose(r,d),[bx,bz,btx,btz]=pose(r,e),y=.285,
     mx=(ax+bx)/2-(atz+btz)/2*lat,mz=(az+bz)/2+(atx+btx)/2*lat;if(jn(mx,mz))continue;const A=[ax-atz*(lat-w/2),y,az+atx*(lat-w/2)],B=[ax-atz*(lat+w/2),y,az+atx*(lat+w/2)],C2=[bx-btz*(lat+w/2),y,bz+btx*(lat+w/2)],D=[bx-btz*(lat-w/2),y,bz+btx*(lat-w/2)];pos.push(...A,...B,...C2,...A,...C2,...D)}};
   for(const r of roads){if(r.kind===3)continue;const st=r.y0!==undefined?6:2;for(let d=st+2;d<r.L-3;d+=8)strip(r,d,Math.min(d+3,r.L-3),0,.15);
    if(r.kind===2)for(const sd of[-1,1])strip(r,st,r.L-1,sd*(r.hw-.35),.15);
    if(r.y0!==undefined){const [x,z,tx,tz]=pose(r,st),y=.286,hw=r.hw-.2;pos.push(x-tz*-hw,y,z+tx*-hw, x-tz*hw,y,z+tx*hw, x-tz*hw+tx*.4,y,z+tx*hw+tz*.4, x-tz*-hw,y,z+tx*-hw, x-tz*hw+tx*.4,y,z+tx*hw+tz*.4, x-tz*-hw+tx*.4,y,z+tx*-hw+tz*.4)
     const [zx,zz,ztx,ztz]=pose(r,st-1),a0=-st+2.2,a1=-1.4;for(let l=-hw+.45;l<=hw-.45;l+=1.1){const P=(a,b)=>[zx+ztx*a-ztz*b,y,zz+ztz*a+ztx*b];pos.push(...P(a0,l-.28),...P(a1,l-.28),...P(a1,l+.28),...P(a0,l-.28),...P(a1,l+.28),...P(a0,l+.28))}}}   // เส้นหยุด + ทางม้าลายปากซอย
   upF(pos);const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_,i)=>i%3===1?1:0),3));
   OUT.add(new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:0xf2f2f2,roughness:.7,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4})))}
  yield;
  // ---- เครื่องมือสร้างอาคาร (สะสม vertex แล้วรวมเป็น mesh เดียว) ----
  const W={p:[],n:[],u:[],c:[]},R={p:[],n:[],u:[],c:[]},GB={p:[],n:[],u:[],c:[]},cl=new THREE.Color();let PUB=0,WB=W;   // GB = ผนังกระจก (curtain wall)
  const tri=(B,a,b,c,k,ua,ub,uc)=>{const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;const L=Math.hypot(nx,ny,nz)||1;
   for(const [p,uv] of[[a,ua],[b,ub],[c,uc]]){B.p.push(p[0],p[1],p[2]);B.n.push(nx/L,ny/L,nz/L);B.u.push(uv[0],uv[1]);B.c.push(k.r,k.g,k.b)}};
  const quad=(B,a,b,c,d,k,ua=[0,0],ub=[0,0],uc=[0,0],ud=[0,0])=>{tri(B,a,b,c,k,ua,ub,uc);tri(B,a,c,d,k,ua,uc,ud)};
  const U0=[.004,.004],FH=3.1;
  const box=(cx,cz,y0,w,d,h,th,wc,rc,plain)=>{const ca=Math.cos(th),sa=Math.sin(th),P=(lx,y,lz)=>[cx+lx*ca-lz*sa,y,cz+lx*sa+lz*ca],c=[[-w/2,-d/2],[w/2,-d/2],[w/2,d/2],[-w/2,d/2]];
   const wk=cl.clone().setHex(wc),rk=new THREE.Color(rc),fl=Math.max(1,Math.round(h/FH))/8,uo=Math.floor(r5()*8)/8,vo=Math.floor(r5()*8)/8;
   for(let i=0;i<4;i++){const a=c[i],b=c[(i+1)%4],u1=Math.max(1,Math.round(Math.hypot(b[0]-a[0],b[1]-a[1])/3.4))/8;
    if(plain)quad(R,P(b[0],y0,b[1]),P(a[0],y0,a[1]),P(a[0],y0+h,a[1]),P(b[0],y0+h,b[1]),wk);
    else quad(WB,P(b[0],y0,b[1]),P(a[0],y0,a[1]),P(a[0],y0+h,a[1]),P(b[0],y0+h,b[1]),wk,[uo,vo],[uo+u1,vo],[uo+u1,vo+fl],[uo,vo+fl])}
   if(rc!==null)quad(R,P(-w/2,y0+h,-d/2),P(-w/2,y0+h,d/2),P(w/2,y0+h,d/2),P(w/2,y0+h,-d/2),rk)};
  const gable=(cx,cz,y0,w,d,rh,th,wc,rc)=>{const ca=Math.cos(th),sa=Math.sin(th),P=(lx,y,lz)=>[cx+lx*ca-lz*sa,y,cz+lx*sa+lz*ca],o=.45,X=w/2+o,Z=d/2+o,wk=new THREE.Color(wc),rk=new THREE.Color(rc);
   quad(R,P(X,y0,-Z),P(-X,y0,-Z),P(-X,y0+rh,0),P(X,y0+rh,0),rk);quad(R,P(-X,y0,Z),P(X,y0,Z),P(X,y0+rh,0),P(-X,y0+rh,0),rk);
   tri(W,P(w/2,y0,d/2),P(w/2,y0,-d/2),P(w/2,y0+rh,0),wk,U0,U0,U0);tri(W,P(-w/2,y0,-d/2),P(-w/2,y0,d/2),P(-w/2,y0+rh,0),wk,U0,U0,U0)};
  const prism=(cx,cz,y0,r,h,n,th,wc,rc)=>{const wk=new THREE.Color(wc),fl=Math.max(1,Math.round(h/FH))/8,uo=Math.floor(r5()*8)/8,vo=Math.floor(r5()*8)/8,P=i=>{const a=th+i/n*Math.PI*2;return [cx+Math.cos(a)*r,cz+Math.sin(a)*r]},u1=Math.max(1,Math.round(2*r*Math.sin(Math.PI/n)/3.4))/8;
   for(let i=0;i<n;i++){const a=P(i),b=P(i+1);quad(WB,[b[0],y0,b[1]],[a[0],y0,a[1]],[a[0],y0+h,a[1]],[b[0],y0+h,b[1]],wk,[uo,vo],[uo+u1,vo],[uo+u1,vo+fl],[uo,vo+fl])}
   if(rc!==null){const rk=new THREE.Color(rc);for(let i=0;i<n;i++){const a=P(i),b=P(i+1);tri(R,[cx,y0+h,cz],[b[0],y0+h,b[1]],[a[0],y0+h,a[1]],rk,U0,U0,U0)}}};
  const HW=[0xf3eee4,0xe8dcc6,0xdfe7e9,0xf2e2cf,0xe4e9dc,0xf7f1e6,0xe9d7c9,0xd9e2ea,0xf0e6b8,0xcfe0d0],HR=[0xc8473a,0x3a78c9,0x8a939c,0xdd8a2e,0x4f9c5e,0xb5453a,0x5a9bd6,0x9aa3ab],
   SW=[0xf1e3c8,0xe5ece6,0xf3d9c4,0xe9e4f0,0xf4efd8,0xd8e6ef,0xefd3d3,0xe2e8d4],AW=[0xf2ece0,0xe6dccb,0xdde5ea,0xf1e1d2,0xe9eee6],CW=[0xf4f5f6,0xdfe8ef,0xb9ccdb,0xe9e4dc,0xcfd8de,0xf2d7b5,0xc8e0d8,0xe8c7c0,0x9fb7cf,0xd6d0e8,0xf5e6a8,0x8f99a6],GLC=[0x7fb2d9,0x6fc3c0,0x9fc4e8,0x8aa6c8,0x5fa0b8,0x9ad1b0,0xb8c4d6],RC=()=>[0xa3a29d,0x9b9a94,0xb0aea7,0x8f8e89,0x6fa8dc,0x7cc08a,0xc9ccd0,0x5c9bd1][(r5()*8)|0];
  const pk=a=>a[(r5()*a.length)|0];let nB=0;const FP=[];   /* รอยอาคาร/พื้นที่สาธารณะ (ไว้กันทางรถบ้านผ่าน) */
  const house=(cx,cz,w,d,th)=>{const f=r5()<.45?2:1,h=f*FH+.2,wc=pk(HW);if(r5()<.78){box(cx,cz,0,w,d,h,th,wc,null);gable(cx,cz,h,w,d,1+r5()*.9,th,wc,pk(HR))}else box(cx,cz,0,w,d,h,th,wc,RC());nB++};
  const TY={house:()=>({k:'house',w:6+r5()*3.5,d:7+r5()*3.5,sb:3+r5()*3,gap:6+r5()*8,m:2.5}),
   shop:()=>{const n=4+((r5()*7)|0);return {k:'shop',n,w:n*4.2,d:14,sb:1.5,gap:14+r5()*18,m:1.5,f:3+((r5()*2)|0)}},
   apt:()=>({k:'apt',w:18+r5()*18,d:12+r5()*5,sb:6+r5()*5,gap:18+r5()*16,m:4,f:5+((r5()*4)|0)}),
   condo:()=>({k:'condo',w:22+r5()*12,d:18+r5()*7,sb:10+r5()*6,gap:30+r5()*20,m:8,f:14+((r5()*24)|0)})};
  const emit=(T,cx,cz,th)=>{if(T.k==='house')return house(cx,cz,T.w,T.d,th);
   if(T.k==='shop'){const ca=Math.cos(th),sa=Math.sin(th);for(let i=0;i<T.n;i++){const lx=-T.w/2+2.1+i*4.2,h=T.f*3.4+(r5()<.2?3.4:0);box(cx+lx*ca,cz+lx*sa,0,4.15,T.d,h,th,pk(SW),RC())}nB+=T.n;return}
   if(T.k==='apt'){box(cx,cz,0,T.w,T.d,T.f*FH,th,pk(AW),RC());nB++;return}
   {const h=T.f*FH,pw=T.w+6,pd=T.d+6,y1=4*FH,v=(r5()*6)|0,cw=pk(CW),ca=Math.cos(th),sa=Math.sin(th),L=(lx,lz)=>[cx+lx*ca-lz*sa,cz+lx*sa+lz*ca];let tx=cx,tz=cz,top=h;
    box(cx,cz,0,pw,pd,y1,th,pk(AW),RC());   // โพเดียม 4 ชั้น
    if(v===1){const h1=y1+(h-y1)*.5,h2=y1+(h-y1)*.8;box(cx,cz,y1,T.w,T.d,h1-y1,th,cw,RC());box(cx,cz,h1,T.w*.78,T.d*.78,h2-h1,th,cw,RC());box(cx,cz,h2,T.w*.56,T.d*.56,h-h2,th,cw,RC())}   // ขั้นบันได 3 ช่วง
    else if(v===2){const ww=T.w*.42,[ax,az]=L(-T.w*.29,0),[bx,bz]=L(T.w*.29,0),h2=y1+(h-y1)*(.7+r5()*.2);box(ax,az,y1,ww,T.d,h-y1,th,cw,RC());box(bx,bz,y1,ww,T.d,h2-y1,th,pk(CW),RC());box(cx,cz,y1,T.w*.18,T.d*.5,Math.max(3,(h2-y1)*.45),th,cw,RC());tx=ax;tz=az}   // ตึกแฝดสูงไม่เท่ากัน
    else if(v===3){const q=Math.min(T.w,T.d)*.85;box(cx,cz,y1,q,q,h-y1-2*FH,th,cw,RC());box(cx,cz,h-2*FH,q,q,2*FH,th,0x56606c,null,true);box(cx,cz,h,q+1.6,q+1.6,.8,th,0xe9eaec,0xd5d7da,true);top=h+.8}   // ทรงสี่เหลี่ยมจัตุรัส + แถบมงกุฎเข้ม
    else if(v===4){WB=GB;box(cx,cz,y1,T.w,T.d,h-y1,th,pk(GLC),RC());WB=W;for(let k=1;k<4;k++)box(cx,cz,y1+(h-y1)*k/4-.4,T.w+.3,T.d+.3,.8,th,0xf2f3f4,null,true)}   // ผนังกระจกทั้งตึก + แถบขาว
    else if(v===5){const r=Math.min(T.w,T.d)*.62;if(r5()<.5){WB=GB;prism(cx,cz,y1,r,h-y1,8,th+Math.PI/8,pk(GLC),RC());WB=W}else prism(cx,cz,y1,r,h-y1,8,th+Math.PI/8,cw,RC())}   // ทรงแปดเหลี่ยม
    else box(cx,cz,y1,T.w,T.d,h-y1,th,cw,RC());
    box(tx,tz,top,6,5,4,th,0xb7b8b4,0x9b9a94,true);beam([tx,top+4,tz],[tx,top+11,tz],.09);beam([tx-.6,top+9,tz],[tx+.6,top+9,tz],.04);AVP.push([tx,top+11.3,tz,7]);nB++}};   // ตึกสูง 6 แบบ: เสาล่อฟ้า + ไฟเตือนอากาศยาน
  // สวนหน้าบ้าน/หน้าอาคาร + ทางเข้า: สนามหญ้าระหว่างขอบซอยกับหน้าอาคาร, ทางรถ/ทางเดินคอนกรีตถึงประตู, ประตูหน้า, รั้วเตี้ย (บ้าน), ไม้พุ่ม (InstancedMesh)
  //  f = ด้านหน้าในแกน z ของอาคาร (±1) ; hw = ครึ่งความกว้างถนนที่หันเข้า (−1 = บ้านเติมช่องว่าง ไม่มีถนน → สวนรอบตัวบ้าน + ทางเดินสั้น)
  const SHR=[],GRN=new THREE.Color(0x6fae4f),GRN2=new THREE.Color(0x5f9e45),PAV=new THREE.Color(0xc9c4b8),DRK=new THREE.Color(0x5a3b26),GLS=new THREE.Color(0x3a5568),FEN=new THREE.Color(0xe9e4da);
  const yard=(T,cx,cz,th,f,hw)=>{const ca=Math.cos(th),sa=Math.sin(th),P=(lx,y,lz)=>[cx+lx*ca-lz*sa,y,cz+lx*sa+lz*ca],w=T.w,d=T.d,z0=d/2;
   const flat=(x0,x1,a,b,y,k)=>{const za=Math.min(a,b),zb=Math.max(a,b);quad(R,P(x0,y,za),P(x0,y,zb),P(x1,y,zb),P(x1,y,za),k)};
   const door=(lx,dw,dh,k)=>{const zz=f*(z0+.04);quad(R,P(lx-dw/2,.2,zz),P(lx+dw/2,.2,zz),P(lx+dw/2,.2+dh,zz),P(lx-dw/2,.2+dh,zz),k)};
   const shrub=(lx,lz,r)=>{const [x,,z]=P(lx,0,lz);SHR.push([x,z,r])};
   if(hw<0){flat(-w/2-3,w/2+3,-z0-3,z0+3,.19,GRN2);const dx=-w*.2;door(dx,1.1,2.2,DRK);flat(dx-.6,dx+.6,f*z0,f*(z0+3),.21,PAV);shrub(w/2+1.6,f*(z0+1.6),.7);shrub(-w/2-1.6,-f*(z0+1.4),.8);return}
   const sb=T.sb,ze=f*(z0+sb);rect(...P(0,0,f*(z0+sb/2)).filter((_,i)=>i!==1),w,sb,th,0,3);   // จองพื้นที่สวนหน้าอาคาร
   if(T.k==='shop'){flat(-w/2,w/2,f*z0,ze,.21,PAV);for(let i=0;i<T.n;i++){const lx=-w/2+2.1+i*4.2;door(lx,3.4,2.6,new THREE.Color(0x8d939a))}return}   // หน้าตึกแถว: ลานคอนกรีตเต็มหน้า + ประตูม้วน
   if(T.k==='house'){const dvx=w/2-1.9,wkx=-w*.2;flat(-w/2,w/2,f*z0,ze,.2,GRN);flat(dvx-1.5,dvx+1.5,f*z0,ze,.215,PAV);flat(wkx-.6,wkx+.6,f*z0,ze,.215,PAV);door(wkx,1.1,2.2,DRK);
    const zf=f*(z0+sb-.25);for(const [a,b] of[[-w/2,wkx-.8],[wkx+.8,dvx-1.7]])if(b-a>.4)box(...P((a+b)/2,0,zf).filter((_,i)=>i!==1),0,b-a,.15,.9,th,0xe9e4da,0xd9d4ca,true);   // รั้วเตี้ยเว้นทางเข้า
    for(const lx of[-w/2+1,wkx-1.6,wkx+1.6])if(Math.abs(lx-dvx)>2.4)shrub(lx,f*(z0+.9),.55+r5()*.35);if(r5()<.6)shrub(-w/2+1.2,f*(z0+sb-1.3),.9);return}
   // อพาร์ทเม้นท์/คอนโด: สนามหญ้า + ทางเข้ากว้างกลางอาคาร + ประตูกระจก + กันสาด + แนวพุ่มไม้
   const ew=T.k==='condo'?7:4;flat(-w/2,w/2,f*z0,ze,.2,GRN);flat(-ew/2,ew/2,f*z0,ze,.215,PAV);door(0,ew-1,T.k==='condo'?3.4:2.8,GLS);
   box(...P(0,0,f*(z0+1.4)).filter((_,i)=>i!==1),T.k==='condo'?3.6:2.9,ew+1,2.8,.3,th,0xd9dbdf,0xc9ccd1,true);
   for(let lx=-w/2+1.5;lx<w/2-1;lx+=2.6)if(Math.abs(lx)>ew/2+1)shrub(lx,f*(z0+.9),.6+r5()*.3);for(const sx of[-1,1])shrub(sx*(ew/2+2),f*(z0+sb-1.4),1.1)};
  // ตึกสูง (คอนโด) รวมกลุ่มรอบห้าง ; ฝั่งทิศใต้ (+X) และหน้าโรงงาน ไม่มีตึกสูง (เหลืออาคารพาณิชย์/อพาร์ตเมนต์เตี้ย)
  const mallD=(px,pz)=>MIR?1e9:Math.hypot(Math.max(MALL.x0-px,0,px-MALL.x1),Math.max(MALL.z0-pz,0,pz-MALL.z1)),lowZ=px=>px>-200;
  const pickA=(r,px,pz)=>{const zd=pz-MRZ,x=r5(),md=mallD(px,pz),low=lowZ(px),C=()=>low?TY.apt():TY.condo();
   if(md<260&&!low&&r.kind!==3)return x<(md<120?.55:.35)?TY.condo():x<.7?TY.apt():TY.shop();   // รอบห้าง: กลุ่มตึกสูง
   if(r.kind===0)return x<.1&&!low?TY.condo():x<.28?TY.apt():TY.shop();if(r.kind===3)return TY.house();
   if(zd<160)return x<.48?TY.shop():x<.72?TY.apt():x<.84?C():TY.house();if(zd<380)return x<.14?TY.shop():x<.42?TY.apt():x<.49?C():TY.house();return x<.16?TY.apt():x<.18?C():TY.house()};
  const pick=(r,px,pz)=>{const T=pickA(r,px,pz),rz=MIR?2*MRZ-pz:pz;if(!AP.APC(px,rz)||T.k==='house'||T.k==='shop')return T;return T.k==='condo'&&rz<MRZ+700?TY.apt():TY.shop()};   // แนวร่อนลง: ไม่มีตึกสูง (ใกล้ทางวิ่ง = ไม่มีอพาร์ทเม้นท์ด้วย)
  yield;
  // ---- พื้นที่สาธารณะ (จองก่อนวางอาคาร): สวนสาธารณะมีบ่อน้ำ/ทางเดิน/ศาลา, สนามฟุตบอล, ลานกีฬาอเนกประสงค์, สนามเด็กเล่น, ลานโล่งหน้าชุมชน ----
  {const lawn=M(0x7fc05a,{roughness:1}),walk=M(0xd8cfbd,{roughness:.95}),wat=new THREE.MeshStandardMaterial({color:0x3f93b4,roughness:.1,metalness:.15}),wh=M(0xf4f4f2),tr=M(0x5e4330),lf=M(0x3f8a3a,{roughness:.9}),
    pv=M(0xc9c6bf,{roughness:.9}),cf=M(0x2f7a4f,{roughness:.8}),rf=M(0x9b3d2b,{roughness:.7}),G=[];const add=(g,m,x,y,z,ry=0)=>{const o=new THREE.Mesh(g,m);o.position.set(x,y,z);o.rotation.y=ry;o.receiveShadow=true;o.castShadow=y>.5;G.push(o)};
   const free=(x,z,w,d)=>rect(x,z,w,d,0,4,0),own=(x,z,w,d)=>rect(x,z,w,d,0,1,3),tree=(x,z,r)=>{add(new THREE.CylinderGeometry(.2,.3,2.6,6),tr,x,1.3,z);add(new THREE.IcosahedronGeometry(r,1),lf,x,2.6+r*.8,z)};
   const spots=[];for(let n=0;n<4000&&spots.length<22;n++){const kind=spots.length<6?'park':['field','court','play','plaza','park'][spots.length%5],w=kind==='park'?70+r5()*50:kind==='field'?78:kind==='court'?40:kind==='play'?30:36,d=kind==='park'?60+r5()*40:kind==='field'?52:kind==='court'?30:26;
    const RR=pickR(),x=RR.x0+20+r5()*(RR.x1-RR.x0-40),z=Math.max(MRZ+40,RR.z0+20)+r5()*(RR.z1-Math.max(MRZ+40,RR.z0+20)-20);if(!free(x,z,w,d))continue;if(spots.some(([a,b])=>Math.hypot(a-x,b-z)<150))continue;own(x,z,w,d);spots.push([x,z,w,d,kind])}
   for(const [x,z,w,d,k] of spots){FP.push([x,z,w,d,0]);add(new THREE.BoxGeometry(w,.12,d),lawn,x,.08,z);
    if(k==='park'){const pr=Math.min(w,d)*.22;add(new THREE.CylinderGeometry(pr,pr,.1,32),wat,x+w*.12,.18,z);add(new THREE.TorusGeometry(pr+2,1.1,4,40).rotateX(Math.PI/2),walk,x+w*.12,.15,z);
      add(new THREE.BoxGeometry(w-4,.05,2.4),walk,x,.17,z-d/2+6);add(new THREE.BoxGeometry(2.4,.05,d-4),walk,x-w/2+8,.17,z);
      {const sx=x-w/2+16,sz=z+d/2-12;for(const dx of[-2.5,2.5])for(const dz of[-2.5,2.5])add(new THREE.BoxGeometry(.3,3,.3),wh,sx+dx,1.5,sz+dz);add(new THREE.ConeGeometry(5,2.2,4).rotateY(Math.PI/4),rf,sx,4.1,sz)}   // ศาลา
      for(let i=0;i<14;i++){const a=r5()*Math.PI*2,rr=pr+6+r5()*(Math.min(w,d)*.5-pr-8);tree(x+w*.12+Math.cos(a)*rr,z+Math.sin(a)*rr*.8,1.8+r5()*1.6)}
      for(let i=0;i<6;i++)add(new THREE.BoxGeometry(1.8,.45,.5),M(0x8a5a35),x-w/2+14+i*((w-28)/5),.35,z-d/2+8.2)}
    else if(k==='field'){add(new THREE.BoxGeometry(68,.05,44),M(0x4f9e3f,{roughness:1}),x,.16,z);for(const [a,b,c,e] of[[68,.3,0,22],[68,.3,0,-22],[.3,44,34,0],[.3,44,-34,0],[.3,44,0,0]])add(new THREE.BoxGeometry(a,.02,b),wh,x+c,.2,z+e);
      add(new THREE.TorusGeometry(6,.15,4,32).rotateX(Math.PI/2),wh,x,.2,z);for(const s of[-1,1]){add(new THREE.BoxGeometry(.2,2.4,7.3),wh,x+s*34,1.3,z);add(new THREE.BoxGeometry(.2,.2,7.3),wh,x+s*34,2.5,z)}}
    else if(k==='court'){add(new THREE.BoxGeometry(34,.05,22),cf,x,.17,z);add(new THREE.BoxGeometry(.2,.02,22),wh,x,.2,z);for(const s of[-1,1]){add(new THREE.CylinderGeometry(.1,.1,3.2,6),wh,x+s*15,1.6,z);add(new THREE.BoxGeometry(.1,1.1,1.8),wh,x+s*14.6,3.2,z)}
      add(new THREE.BoxGeometry(14,4,.2),M(0x6f9bc4),x,2,z-d/2+1)}   // ลานกีฬาอเนกประสงค์ (บาส/ฟุตซอล) + หลังคาแดดด้านข้าง
    else if(k==='play'){add(new THREE.BoxGeometry(22,.06,18),M(0xd6b48a,{roughness:1}),x,.17,z);add(new THREE.BoxGeometry(4,2.6,4),M(0xe0412f),x-5,1.4,z);add(new THREE.ConeGeometry(3,1.8,4).rotateY(Math.PI/4),M(0xf2c21b),x-5,3.6,z);
      const sl=new THREE.Mesh(new THREE.BoxGeometry(1.2,.15,5),M(0x2b9bd8));sl.position.set(x-5,1.4,z+4.2);sl.rotation.x=-.45;G.push(sl);for(const dx of[3,6])add(new THREE.BoxGeometry(.15,2.6,.15),M(0x2b9bd8),x+dx,1.4,z-3);add(new THREE.BoxGeometry(3.5,.15,.15),M(0x2b9bd8),x+4.5,2.7,z-3);
      tree(x+9,z+7,2.2);tree(x-9,z-7,2)}
    else {add(new THREE.BoxGeometry(w-2,.06,d-2),pv,x,.17,z);add(new THREE.CylinderGeometry(.12,.14,10,8),M(0x9aa0a6),x,5,z);for(let i=0;i<8;i++){const a=i/8*Math.PI*2;tree(x+Math.cos(a)*(w/2-4),z+Math.sin(a)*(d/2-4),1.6)}   // ลานโล่งชุมชน + เสาธง
      const fl=new THREE.Mesh(new THREE.PlaneGeometry(2.4,1.6),new THREE.MeshStandardMaterial({color:0xd0202c,side:THREE.DoubleSide}));fl.position.set(x+1.25,9,z);G.push(fl)}}
   yield;
   {const by=new Map();for(const o of G){o.updateMatrixWorld(true);const k=o.material.uuid;(by.get(k)||by.set(k,[]).get(k)).push(o)}
    for(const L of by.values()){const g=mergeGeometries(L.map(o=>{const g=(o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone()).applyMatrix4(o.matrixWorld);for(const n of Object.keys(g.attributes))if(!['position','normal','uv'].includes(n))g.deleteAttribute(n);if(!g.attributes.uv)g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));return g}),false);
     if(!g)continue;const m=new THREE.Mesh(g,L[0].material);m.castShadow=L.some(o=>o.castShadow);m.receiveShadow=true;OUT.add(m)}}
   PUB=spots.length}
  yield;
  // ---- วางอาคารเรียงริมถนน (ถนนหลักฝั่งนี้ + ทุกซอย/ตรอก ทั้งสองข้าง) ----
  const front={pts:[[X0,MRZ],[XB1,MRZ]],hw:MRH+2.6,kind:0,sides:[1]};prep(front);
  for(const r of[front,...roads])for(const s of r.sides||[-1,1]){yield;let d=r.kind===0?0:r.hw+2;while(d<r.L-2){const [px,pz,tx,tz]=pose(r,d),T=pick(r,px,pz),nx=-tz*s,nz=tx*s,off=r.hw+T.sb+T.d/2,cx=px+nx*off,cz=pz+nz*off,th=Math.atan2(tz,tx);
    if(r5()<.3){d+=14+r5()*20;continue}   // เว้นที่ว่างเป็นช่วง ๆ
    if(T.k==="condo"&&lowZ(cx)){d+=4;continue}   // ตึกสูงห้ามล้ำเข้าฝั่งทิศใต้/หน้าโรงงาน
    if(rect(cx,cz,T.w,T.d,th,T.m,0)){rect(cx,cz,T.w,T.d,th,T.m,3);FP.push([cx,cz,T.w,T.d,th]);emit(T,cx,cz,th);yard(T,cx,cz,th,-s,r.hw);d+=T.w+T.gap}else d+=4}}
  yield;
  // ---- เติมบ้านชุมชนในช่องว่างระหว่างแนวถนน (หันตามแนวกริดหลักเอียงเล็กน้อย) ----
  /* หันหน้าบ้าน (ประตู + ทางเข้า) ไปทางถนนที่ใกล้ที่สุด: แกน z ท้องถิ่น (+) ชี้หาจุดใกล้สุดบนถนน → ตัวบ้านขนานกับแนวถนน */
  const SGR=[];for(const r of[front,...roads])for(let i=1;i<r.pts.length;i++)SGR.push([r.pts[i-1],r.pts[i]]);
  const faceRd=(x,z,th0)=>{let m=1e9,bx=0,bz=0;for(const [a,b] of SGR){const dx=b[0]-a[0],dz=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz||1))),qx=a[0]+dx*t,qz=a[1]+dz*t,d=(qx-x)**2+(qz-z)**2;if(d<m){m=d;bx=qx-x;bz=qz-z}}
   return m<250*250&&m>1?Math.atan2(-bx,bz):th0};
  const FHS=[];for(let n=0;n<2800;n++){if(!(n&15))yield;const R0=pickR(),x=R0.x0+r5()*(R0.x1-R0.x0),z=R0.z0+r5()*(R0.z1-R0.z0);if(cell(x,z))continue;const T=TY.house(),th=faceRd(x,z,(r5()<.5?0:Math.PI/2)+(r5()-.5)*.25);
   if(rect(x,z,T.w,T.d,th,5,0)){rect(x,z,T.w,T.d,th,5,3);house(x,z,T.w,T.d,th);r5();const f=1;yard(T,x,z,th,f,-1);FHS.push([x,z,T.w,T.d,th,f]);FP.push([x,z,T.w,T.d,th])}}
  /* ทางรถคอนกรีตจากบ้านทุกหลังที่ไม่ได้อยู่ริมถนน → ขอบถนนที่ใกล้ที่สุด: เส้นโค้ง S นุ่ม ๆ (ออกตั้งฉากจากหน้าบ้าน เข้าตั้งฉากกับถนน) ไม่ผ่านตัวบ้าน/สวนบ้านอื่น/ถนนเส้นอื่น */
  {let nP=0,nF=0;const SG=[];for(const r of[front,...roads])for(let i=1;i<r.pts.length;i++)SG.push([r.pts[i-1],r.pts[i],r]);
   const HB=new Map(),hk=(i,j)=>i*100003+j;FP.forEach((q,n)=>{const R=Math.hypot(q[2],q[3])/2+1;for(let i=Math.floor((q[0]-R)/20);i<=Math.floor((q[0]+R)/20);i++)for(let j=Math.floor((q[1]-R)/20);j<=Math.floor((q[1]+R)/20);j++){const k=hk(i,j);(HB.get(k)||HB.set(k,[]).get(k)).push(n)}});
   let HM=1.6;const hit=(x,z)=>{for(const n of HB.get(hk(Math.floor(x/20),Math.floor(z/20)))||[]){const [cx,cz,w,d,t]=FP[n],u=x-cx,v=z-cz,c=Math.cos(t),s=Math.sin(t);if(Math.abs(u*c+v*s)<w/2+HM&&Math.abs(-u*s+v*c)<d/2+HM)return true}return false};   /* ห่างผนังอาคารอื่น ≥ 1.6 ม. (รอบสุดท้าย 0.9 ม.) */
   const up=(a,b,c,d)=>{const ny=(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2]);if(ny>=0)quad(R,a,b,c,d,PAV);else quad(R,a,d,c,b,PAV)};
   /* บ้านที่อยู่ลึกเข้าไป: ต่อเข้ากับทางรถของบ้านที่ต่อถนนแล้ว (ทำเป็นรอบ ไล่จากบ้านใกล้ถนนออกไป) */
   const tryH=([hx,hz,w,d,th,f])=>{const ca=Math.cos(th),sa=Math.sin(th),loc=(x,z)=>{const u=x-hx,v=z-hz;return [u*ca+v*sa,-u*sa+v*ca]};
    const best=new Map();for(const [a,b,r] of SG){const dx=b[0]-a[0],dz=b[1]-a[1],L2=dx*dx+dz*dz||1,t=Math.max(0,Math.min(1,((hx-a[0])*dx+(hz-a[1])*dz)/L2)),qx=a[0]+dx*t,qz=a[1]+dz*t,dd=Math.hypot(hx-qx,hz-qz)-r.hw;
     if(dd<130&&(!best.has(r)||best.get(r)[0]>dd))best.set(r,[dd,qx,qz,dx,dz])}
    for(const [r,[,qx,qz,dx,dz]] of[...best.entries()].sort((p,q)=>p[1][0]-q[1][0]).slice(0,5)){const l=Math.hypot(dx,dz)||1;let nx=-dz/l,nz=dx/l;if((hx-qx)*nx+(hz-qz)*nz<0){nx=-nx;nz=-nz}
     const ex=qx+nx*(r.hw-.1),ez=qz+nz*(r.hw-.1);
     let bd=-2,fx=0,fz=0,sx=0,sz=0;for(const [lx,lz,ls] of[[0,f,-w*.2],[0,-f,0],[1,0,0],[-1,0,0]]){const wx=lx*ca-lz*sa,wz=lx*sa+lz*ca,q=(wx*(ex-hx)+wz*(ez-hz))/(Math.hypot(ex-hx,ez-hz)||1)+(lz===f?1.1:0);   /* ออกจากด้านที่หันหาถนนมากที่สุด (ด้านประตูได้เปรียบ) */
      if(q>bd){bd=q;fx=wx;fz=wz;const LX=lx?lx*(w/2+2.4):ls,LZ=lz?lz*(d/2+2.4):0;sx=hx+LX*ca-LZ*sa;sz=hz+LX*sa+LZ*ca}}
     const D=Math.hypot(ex-sx,ez-sz);if(D<2)return true;if(D>140)continue;
     for(const kf of[.42,.2,.65]){const k=Math.min(D*kf,26),c1=[sx+fx*k,sz+fz*k],c2=[ex+nx*k,ez+nz*k],n=Math.max(4,Math.ceil(D/1.6)),Pt=[];let bad=false;
      for(let i=0;i<=n;i++){const t=i/n,u=1-t,x=u*u*u*sx+3*u*u*t*c1[0]+3*u*t*t*c2[0]+t*t*t*ex,z=u*u*u*sz+3*u*u*t*c1[1]+3*u*t*t*c2[1]+t*t*t*ez;Pt.push([x,z]);
       const [lx,lz]=loc(x,z);if(Math.abs(lx)<w/2+.8&&Math.abs(lz)<d/2+.8){bad=true;break}if(Math.abs(lx)<w/2+5.5&&Math.abs(lz)<d/2+5.5)continue;
       const c=cell(x,z);if(c===1||(c===2&&!r.dw&&Math.hypot(x-ex,z-ez)>r.hw+3)||(c===2&&r.dw)||hit(x,z)){bad=true;break}}
      if(bad)continue;
      const hw2=1.3,y=.218,E=Pt.map((p,i)=>{const a=Pt[Math.max(0,i-1)],b=Pt[Math.min(Pt.length-1,i+1)],L=Math.hypot(b[0]-a[0],b[1]-a[1])||1,px=-(b[1]-a[1])/L,pz=(b[0]-a[0])/L;return [[p[0]+px*hw2,y,p[1]+pz*hw2],[p[0]-px*hw2,y,p[1]-pz*hw2]]});
      for(let i=1;i<E.length;i++)up(E[i-1][0],E[i][0],E[i][1],E[i-1][1]);
      for(const [x,z] of Pt){const i=Math.floor((x-X0)/CS),j=Math.floor((z-Z0)/CS);if(i>=0&&j>=0&&i<GW&&j<GH&&!occ[j*GW+i])occ[j*GW+i]=3}
      const dw={hw:1.3,dw:true};for(let i=1;i<Pt.length;i++)SG.push([Pt[i-1],Pt[i],dw]);nP++;return true}}
    return false};
   const dR=([hx,hz])=>{let m=1e9;for(const [a,b,r] of SG){const dx=b[0]-a[0],dz=b[1]-a[1],t=Math.max(0,Math.min(1,((hx-a[0])*dx+(hz-a[1])*dz)/(dx*dx+dz*dz||1)));m=Math.min(m,Math.hypot(a[0]+dx*t-hx,a[1]+dz*t-hz)-r.hw)}return m};
   let rest=FHS.map(h=>[dR(h),h]).sort((a,b)=>a[0]-b[0]).map(e=>e[1]);
   for(let pass=0;pass<5&&rest.length;pass++){const n0=rest.length;{const left=[];for(const h of rest){yield;if(!tryH(h))left.push(h)}rest=left}if(rest.length===n0){if(HM<1)break;HM=.9}}
   nF=rest.length;
   console.info(`[factoryScene3d] house driveways ${MIR?'factory side':'city'}: ${nP} (no route ${nF})`)}
  {const ct=[];for(let n=0;n<4000&&ct.length<5;n++){const RR=pickR(),x=RR.x0+10+r5()*(RR.x1-RR.x0-20),z=RR.z0+10+r5()*(RR.z1-RR.z0-20);if(ct.some(([a,b])=>Math.hypot(a-x,b-z)<320))continue;   // เสาสัญญาณในชุมชน 5 ต้น
    if(AP.APC(x,MIR?2*MRZ-z:z)||!rect(x+2,z,12,9,0,1,0))continue;rect(x+2,z,12,9,0,1,3);ct.push([x,z]);tower(x,0,z,34+r5()*10,r5()*TAU)}}
  if(SHR.length){const n=SHR.length,m4=new THREE.Matrix4(),q=new THREE.Quaternion(),o=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,1),M(0x5aa845,{roughness:.9}),n);
   SHR.forEach(([x,z,r],i)=>o.setMatrixAt(i,m4.compose(V(x,.2+r*.6,z),q,V(r,r*.8,r))));o.castShadow=true;o.frustumCulled=false;o.userData.small=true;OUT.add(o)}
  const mkM=(B,mat)=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(B.p,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(B.n,3));
   g.setAttribute('uv',new THREE.Float32BufferAttribute(B.u,2));g.setAttribute('color',new THREE.Float32BufferAttribute(B.c,3));g.computeBoundingSphere();const o=new THREE.Mesh(g,mat);o.castShadow=true;o.receiveShadow=true;OUT.add(o)};
  const wT=cv(512,512,(g,w,h)=>{g.fillStyle='#ffffff';g.fillRect(0,0,w,h);for(let i=0;i<8;i++)for(let j=0;j<8;j++){g.fillStyle='#3a4855';g.fillRect(i*64+12,j*64+14,40,30);g.fillStyle='#c8c9c6';g.fillRect(i*64+9,j*64+45,46,4);g.fillStyle='rgba(0,0,0,.08)';g.fillRect(i*64,j*64+60,64,4)}});
  const lT=cv(512,512,(g,w,h)=>{g.fillStyle='#000';g.fillRect(0,0,w,h);for(let i=0;i<8;i++)for(let j=0;j<8;j++)if(r5()<.24){g.fillStyle=['#c9a46a','#d6b885','#d9cfb4','#a9b8cc'][(r5()*4)|0];g.fillRect(i*64+12,j*64+14,40,30)}});
  CITYM=CITYM||new THREE.MeshStandardMaterial({map:wT,vertexColors:true,roughness:.78,emissive:0xffffff,emissiveMap:lT,emissiveIntensity:.01+.45*NIGHTK});
  yield;mkM(W,CITYM);yield;mkM(R,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.85,side:THREE.DoubleSide}));
  if(GB.p.length){const gT=cv(256,256,(g,w,h)=>{const gr=g.createLinearGradient(0,0,w,h);gr.addColorStop(0,'#f4f8fc');gr.addColorStop(1,'#c9d6e2');g.fillStyle=gr;g.fillRect(0,0,w,h);g.fillStyle='#5d6873';for(let i=0;i<8;i++){g.fillRect(i*32,0,3,h)}for(let j=0;j<8;j++)g.fillRect(0,j*32,w,4)});
   mkM(GB,new THREE.MeshStandardMaterial({map:gT,vertexColors:true,roughness:.22,metalness:.35}))}   // ตึกผนังกระจก: 1 draw call
  yield;
  // ---- ไฟซอย (สลับข้างทุก 30 ม.) + แสงตกพื้น ; ต้นไม้ริมทาง/ในช่องว่าง ----
  {const L=[];for(const r of roads){if(r.kind===3)continue;let sd=1;for(let d=12;d<r.L-4;d+=30){const [px,pz,tx,tz]=pose(r,d);sd=-sd;L.push([px-tz*sd*(r.hw+.5),pz+tx*sd*(r.hw+.5),tz*sd,-tx*sd])}}
   const n=L.length,du=new THREE.Object3D(),IM=(g,m,sh)=>{const o=new THREE.InstancedMesh(g,m,n);o.castShadow=sh;o.frustumCulled=false;OUT.add(o);return o};
   const iP=IM(new THREE.CylinderGeometry(.06,.09,6.5,6),M(0x8d939a,{metalness:.5,roughness:.45}),true),iH=IM(new THREE.BoxGeometry(.5,.12,.26),lampM,false),iG=IM(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),RLPOOL,false);iG.renderOrder=1;
   L.forEach(([x,z,dx,dz],i)=>{const set=(im,px,py,pz,s=1)=>{du.position.set(px,py,pz);du.rotation.set(0,Math.atan2(-dz,dx),0);du.scale.set(s,1,s);du.updateMatrix();im.setMatrixAt(i,du.matrix)};
    set(iP,x,3.25,z);set(iH,x+dx*.5,6.45,z+dz*.5);set(iG,x+dx*2,.32,z+dz*2,13)})}
  yield;
  // รถจอดริมขอบซอยหลัก (สีพาสเทลตามภาพตัวอย่าง) — InstancedMesh 4 ชุด ไม่ทอดเงา
  {let s7=MIR?913:517;const r7=()=>(s7=(s7*16807)%2147483647)/2147483647,P=[],CC=[0xf5f5f5,0xf06292,0x4fc3f7,0xffd54f,0xe53935,0x81c784,0x7986cb,0xff8a65,0x90a4ae,0xffffff,0x26323a];
   for(const r of roads){if(r.kind!==2)continue;for(let d=16;d<r.L-12;d+=6.2){if(r7()<.62)continue;const sd=r7()<.5?-1:1,[px,pz,tx,tz]=pose(r,d),o=sd*(r.hw-1.25),x=px-tz*o,z=pz+tx*o;if(jn(x,z)||cell(x,z)!==2)continue;P.push([x,z,Math.atan2(-tz,tx)+(r7()<.5?0:Math.PI),CC[(r7()*CC.length)|0]])}}
   if(P.length){const n=P.length,du=new THREE.Object3D(),tc=new THREE.Color(),IM=(g,m)=>{const o=new THREE.InstancedMesh(g,m,n);o.castShadow=false;o.receiveShadow=false;o.frustumCulled=false;OUT.add(o);return o},
    bm=new THREE.MeshStandardMaterial({color:0xffffff,metalness:.3,roughness:.4}),iW=IM(new THREE.BoxGeometry(3.4,.42,1.66),M(0x1c1f24,{roughness:.9})),iB=IM(new THREE.BoxGeometry(4.2,.62,1.8),bm),iG=IM(new THREE.BoxGeometry(2.2,.52,1.62),M(0xe8f3fb,{roughness:.25,metalness:.1})),iR=IM(new THREE.BoxGeometry(2,.1,1.5),bm);
    P.forEach(([x,z,a,c],i)=>{const set=(im,y,dx=0)=>{du.position.set(x+Math.cos(a)*dx,y,z-Math.sin(a)*dx);du.rotation.set(0,a,0);du.updateMatrix();im.setMatrixAt(i,du.matrix)};set(iW,.5);set(iB,.98);set(iG,1.55,-.25);set(iR,1.86,-.25);tc.setHex(c);iB.setColorAt(i,tc);iR.setColorAt(i,tc)});
    console.info(`[factoryScene3d] parked cars ${MIR?'factory side':'city'}: ${n}`)}}
  yield;
  // ต้นไม้ในชุมชน/หมู่บ้าน: แบบประปราย (ฝั่งตรงข้าม ~500 / ฝั่งโรงงาน ~250 ต้น) ห่างอาคาร/ถนน
  {const T=[];for(let n=0;n<60000&&T.length<(MIR?1100:2400);n++){if(!(n&511))yield;const x=X0+r5()*(XB1-X0),z=Z0+r5()*(ZB1-Z0);if(cell(x,z)!==0||!rect(x,z,2.5,2.5,0,3,0))continue;rect(x,z,2.5,2.5,0,6,3);T.push([x,z,1.6+r5()*1.8])}console.info(`[factoryScene3d] village trees ${MIR?"factory side":"city"}: ${T.length}`);
   const n=T.length,m4=new THREE.Matrix4(),q=new THREE.Quaternion(),tr=new THREE.InstancedMesh(new THREE.CylinderGeometry(.16,.24,2.6,6),M(0x6b4a32),n),cn=new THREE.InstancedMesh(puffG(1),PUFFM,n),qq=new THREE.Quaternion(),yA=V(0,1,0),tc=new THREE.Color();
   T.forEach(([x,z,r],i)=>{tr.setMatrixAt(i,m4.compose(V(x,1.3,z),q,V(1,1,1)));qq.setFromAxisAngle(yA,(x*7.13+z*3.71)%6.283);cn.setMatrixAt(i,m4.compose(V(x,2.5+r*.75,z),qq,V(r*.9,r*.82,r*.9)));cn.setColorAt(i,tc.setHex(TGREEN[(i*5+Math.abs(x|0))%TGREEN.length]))});tr.userData.small=true;for(const o of[tr,cn]){o.castShadow=true;o.frustumCulled=false;OUT.add(o)}}
  if(MIR){const mz=new THREE.Matrix4().makeScale(1,1,-1).setPosition(0,0,2*MRZ),fl=g=>{g.applyMatrix4(mz);const ix=g.index;if(ix){const a=ix.array;for(let k=0;k<a.length;k+=3){const t=a[k+1];a[k+1]=a[k+2];a[k+2]=t}ix.needsUpdate=true}};   // เสา/สายล่อฟ้า/ไฟแดง ที่สร้างในพิกัดสะท้อน → พิกัดจริง
   for(let k=nT0;k<TWG.length;k++)fl(TWG[k]);for(let k=nA0;k<TWA.length;k++)fl(TWA[k]);for(let k=nR0;k<TWR.length;k++)fl(TWR[k]);for(let k=nP0;k<AVP.length;k++)AVP[k][2]=2*MRZ-AVP[k][2]}
  console.info(`[factoryScene3d] city${MIR?' (factory side)':''}: ${nB} buildings, ${PUB} public spaces, ${roads.length} roads, ${(performance.now()-tC).toFixed(0)} ms`)};
 if(CITYV){yield* CITYGEN(0);yield SHOW;SURR_BLD.add(MIRG);if(LAND==='city'){yield* CITYGEN(1);yield SHOW}}   // เมืองฝั่งตรงข้าม → เมืองฝั่งโรงงาน
 // ----- ช้างสามเศียร (แบบพิพิธภัณฑ์ช้างเอราวัณ): ลานหน้า + บันได, อาคารฐานทรงกลมสีชมพูหน้าต่างโค้งยอดแหลม, ช้างสัมฤทธิ์สามเศียร (รวมเป็น mesh เดียว) หันหน้าเข้าหาถนน/วัด -----
 {const G=new THREE.Group(),{x,z}=ERW,y0=Math.max(.2,H(x,z));G.position.set(x,y0,z);G.rotation.y=Math.atan2(-Math.cos(ERW.a),-Math.sin(ERW.a));   // แกน +x ของกลุ่ม = หันเข้าหาจุดศูนย์กลางโค้ง
  const add=(g,m,px,py,pz,sh=true)=>{const o=new THREE.Mesh(g,m);o.position.set(px,py,pz);o.castShadow=sh;o.receiveShadow=true;G.add(o);return o},pk=M(0xe2928a,{roughness:.75}),pkL=M(0xf0b4a8,{roughness:.7});
  add(new THREE.CylinderGeometry(34,34,1.2,48),M(0xd9cfc0,{roughness:.9}),0,-.4,0,false);add(new THREE.CylinderGeometry(26,27,1.6,40),pkL,0,.8,0);add(new THREE.CylinderGeometry(22,22,1.2,40),pk,0,2.2,0);   // ลาน + ฐาน 2 ชั้น
  const wT=cv(512,128,(g,w,h)=>{g.fillStyle='#e2928a';g.fillRect(0,0,w,h);for(let i=0;i<6;i++){const cx=i*w/6+w/12;g.fillStyle='#c9746c';g.fillRect(cx-26,22,52,96);g.fillStyle='#2b3440';g.beginPath();g.moveTo(cx-16,118);g.lineTo(cx-16,52);g.quadraticCurveTo(cx-16,30,cx,20);g.quadraticCurveTo(cx+16,30,cx+16,52);g.lineTo(cx+16,118);g.fill();g.fillStyle='#f3c2b6';g.fillRect(cx-30,16,60,5)}g.fillStyle='#f0b4a8';g.fillRect(0,0,w,8)});wT.repeat.set(3,1);
  add(new THREE.CylinderGeometry(18,18,13,40,1,true),new THREE.MeshStandardMaterial({map:wT,roughness:.75}),0,9.3,0);add(new THREE.CylinderGeometry(20,18.4,2,40),pkL,0,16.6,0);add(new THREE.CylinderGeometry(19,19,.6,40),pk,0,17.9,0);   // ตัวอาคาร + บัวหัวเสา
  for(let i=0;i<4;i++){const s=i;add(new THREE.BoxGeometry(2.2,.5,14),pkL,26.6+s*2.2,1.4-s*.5,0,false)}   // บันไดหน้า (ฝั่งถนน)
  for(let k=0;k<8;k++){const a=k*Math.PI/4+Math.PI/8;add(new THREE.ConeGeometry(1.2,4.5,4),pkL,Math.cos(a)*20.5,20.4,Math.sin(a)*20.5,false)}   // ยอดเจดีย์เล็กรอบขอบ
  // ช้าง (ละเอียด): ลำตัวปั้นจากหลายก้อน, ขากลึง (มีเข่า+เล็บ), งวงเรียวมีรอยย่น, งาเรียวแหลม, เศียรมีโหนกหน้าผาก/แก้ม/ริมฝีปาก/คิ้ว, หูใหญ่มีติ่ง, เทริดหลายชั้น — รวมเป็น mesh เดียว
  const Y=18.2,gs=[],V3=(a,b,c)=>new THREE.Vector3(a,b,c),
   sp=(sx,sy,sz,px,py,pz,ry=0,rz=0,sg=28)=>gs.push(new THREE.SphereGeometry(1,sg,Math.round(sg*.65)).scale(sx,sy,sz).rotateZ(rz).rotateY(ry).translate(px,py,pz)),
   taper=(pts,r0,r1,rib=0,seg=44,rad=14)=>{const cu=new THREE.CatmullRomCurve3(pts.map(q=>V3(...q))),fr=cu.computeFrenetFrames(seg,false),pos=[],nor=[],uv=[],idx=[];
    for(let i=0;i<=seg;i++){const t=i/seg,P=cu.getPointAt(t),N=fr.normals[i],B=fr.binormals[i],r=(r0+(r1-r0)*t)*(1+rib*Math.sin(i*1.9));
     for(let j=0;j<=rad;j++){const q=j/rad*Math.PI*2,c=Math.cos(q),sn=Math.sin(q),nx=c*N.x+sn*B.x,ny=c*N.y+sn*B.y,nz=c*N.z+sn*B.z;pos.push(P.x+r*nx,P.y+r*ny,P.z+r*nz);nor.push(nx,ny,nz);uv.push(j/rad,t*3)}}
    for(let i=0;i<seg;i++)for(let j=0;j<rad;j++){const k=i*(rad+1)+j,m=k+rad+1;idx.push(k,k+1,m,m,k+1,m+1)}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);
    const P1=cu.getPointAt(1);gs.push(g,new THREE.SphereGeometry(Math.max(r1,.06),10,8).translate(P1.x,P1.y,P1.z))};
  // ลำตัว: อก / ท้อง / สะโพก / แนวสันหลัง / คอ
  sp(13.2,8.4,8.1,0,Y+18.6,0);sp(7.4,8.3,7.8,6.6,Y+18.4,0);sp(7.2,8.5,7.7,-7.4,Y+18.5,0);sp(10.5,5.2,7.2,0,Y+14.6,0);sp(10.5,2.8,4.2,-.5,Y+25.3,0);sp(4.5,6.2,8.4,10.5,Y+20.6,0);
  // ขา 4: กลึงโปรไฟล์ เท้าบาน เข่าโป่ง ต้นขาใหญ่ + เล็บ 3 เล็บ
  const legP=[[3.5,0],[3.65,.7],[3.2,1.5],[2.8,3.4],[2.75,5.2],[3.05,6.6],[2.9,8],[3.3,10.2],[4.1,12.6],[3.9,13.6]].map(([r,h])=>new THREE.Vector2(r,h));
  for(const [lx,lz] of[[7.2,4.3],[7.2,-4.3],[-7.4,4.3],[-7.4,-4.3]]){gs.push(new THREE.LatheGeometry(legP,24).translate(lx,Y,lz));for(const dz of[-1.6,0,1.6])sp(.7,.55,.75,lx+3.25,Y+.45,lz+dz,0,0,10)}
  taper([[-13.8,Y+22.5,0],[-15.2,Y+19,0],[-15.6,Y+15,.3],[-15.4,Y+11.5,.4]],.75,.28,0,24,8);sp(.6,1.4,.6,-15.4,Y+10.6,.4,0,0,10);   // หาง + พู่
  const head=(yaw,hx,hy,hz,tw)=>{const c=Math.cos(yaw),sn=Math.sin(yaw),L=(a,b,d)=>[hx+a*c-d*sn,hy+b,hz+a*sn+d*c],S=(sx,sy,sz,a,b,d,sg=24)=>sp(sx,sy,sz,...L(a,b,d),-yaw,0,sg);
   S(4.5,5.1,4.5,0,0,0);for(const sd of[-1,1]){S(2.6,2.7,2.4,.9,3.3,sd*1.45);S(2.3,2.6,2.2,1.9,-1.7,sd*2.3);S(.8,.55,1.1,3.4,1,sd*2.45,12);S(1.9,.35,1.1,3.2,1.75,sd*2.2,12)}   // กะโหลก / โหนกหน้าผาก / แก้ม / เบ้าตา / คิ้ว
   S(1.5,.9,1.3,2.9,-4.3,0,14);   // ริมฝีปากล่าง
   for(const sd of[-1,1]){S(.5,6.4,5.4,-1.7,-.6,sd*5.7);S(.45,3.2,3,-1.5,-5.2,sd*5.2,16)}   // หูใหญ่ + ติ่งหูล่าง
   taper([L(3.6,-1,0),L(5.2,-4.8,0),L(5.9,-8.6,tw*.4),L(6.9,-12.4,tw),L(8.8,-13.9,tw*1.6),L(10.3,-12.6,tw*2.1),L(10.4,-11,tw*2.3)],2.15,.72,.045);   // งวงเรียวมีรอยย่น ปลายม้วน
   for(const sd of[-1,1])taper([L(3,-3.4,sd*1.9),L(5.6,-4.4,sd*2.7),L(8.1,-3,sd*3.7),L(9.4,-.3,sd*4.5)],.8,.12,0,24,10);   // งาเรียวแหลม
   gs.push(new THREE.TorusGeometry(3.1,.55,8,28).rotateX(Math.PI/2).translate(...L(0,4.5,0)),new THREE.CylinderGeometry(1.9,2.8,2.2,20).translate(...L(0,5.9,0)),new THREE.TorusGeometry(2,.35,6,24).rotateX(Math.PI/2).translate(...L(0,7.1,0)),
    new THREE.ConeGeometry(1.9,3.4,20).translate(...L(0,8.8,0)),new THREE.TorusGeometry(1,.25,6,20).rotateX(Math.PI/2).translate(...L(0,10.3,0)),new THREE.ConeGeometry(.9,3.6,16).translate(...L(0,12,0)),new THREE.SphereGeometry(.45,10,8).translate(...L(0,14,0)))};   // เทริดหลายชั้น
  head(0,15.2,Y+22.6,0,0);head(.62,12,Y+21.4,6.9,1.2);head(-.62,12,Y+21.4,-6.9,-1.2);
  const nT=cv(256,256,(g,w,h)=>{const d=g.createImageData(w,h);for(let i=0;i<w*h;i++){const x=i%w,y=i/w|0,v=128+40*Math.sin(x*.21+Math.sin(y*.13)*3)*Math.sin(y*.17)+Math.random()*60-30;d.data.set([v,v,v,255],i*4)}g.putImageData(d,0,0)});nT.repeat.set(3,3);nT.colorSpace=THREE.NoColorSpace;   // ผิวสัมฤทธิ์ขรุขระ
  const ele=new THREE.Mesh(mergeGeometries(gs.map(g=>g.index?g.toNonIndexed():g)),new THREE.MeshStandardMaterial({color:0x3f4d47,metalness:.55,roughness:.42,bumpMap:nT,bumpScale:.6}));ele.castShadow=true;ele.receiveShadow=true;G.add(ele);
  // ผ้าคลุมหลัง: ลายตาข่ายข้าวหลามตัด + ดอกประดับ, ชายผ้าหยักเป็นครีบ (alphaTest) + ขอบทอง
  {const bT=cv(1024,256,(g,w,h)=>{g.clearRect(0,0,w,h);g.fillStyle='#29332f';g.fillRect(0,0,w,h*.84);for(let i=0;i<32;i++){g.beginPath();g.arc(i*32+16,h*.84,16,0,Math.PI);g.fill()}
    g.strokeStyle='#7d8a72';g.lineWidth=3;for(let i=-8;i<40;i++){g.beginPath();g.moveTo(i*32,0);g.lineTo(i*32+h*.84,h*.84);g.moveTo(i*32,0);g.lineTo(i*32-h*.84,h*.84);g.stroke()}
    g.fillStyle='#a08a52';for(let i=0;i<32;i++)for(let j=0;j<6;j++){g.beginPath();g.arc(i*32+(j%2?16:0),j*36+18,4,0,Math.PI*2);g.fill()}g.fillStyle='#b8934a';g.fillRect(0,h*.78,w,h*.05)});bT.wrapT=THREE.ClampToEdgeWrapping;
   add(new THREE.SphereGeometry(1,40,14,0,Math.PI*2,.1*Math.PI,.55*Math.PI).scale(15.4,9.8,9.1),new THREE.MeshStandardMaterial({map:bT,alphaTest:.5,metalness:.45,roughness:.5,side:THREE.DoubleSide}),-.3,Y+18.9,0)}
  G.name='erawan';SURR_BLD.add(G);console.info(`[factoryScene3d] erawan at ${x.toFixed(0)},${(z-MRZ).toFixed(0)} ground ${y0.toFixed(1)} sea ${SEA.k(x,z).toFixed(0)}`)}
 yield;
 // ----- ตึกใบหยก 2 (สูง ~304 ม. + เสาอากาศ): ฐานโพเดียม, ตัวตึกสี่เหลี่ยมตัดมุม (8 เหลี่ยม) แถบสีรุ้งแนวตั้ง, มงกุฎ, ดาดฟ้าชมวิวหมุน, เสาอากาศ + ไฟเตือนอากาศยาน -----
 if(CITYV){const G=new THREE.Group(),{x,z}=BYK,add=(g,m,y,sh=true)=>{const o=new THREE.Mesh(g,m);o.position.set(x,y,z);o.castShadow=sh;o.receiveShadow=true;G.add(o);return o};
  // ผิวตึก: ครีม + หน้าต่างเล็กถี่ ; กลางหน้าตึกเป็นแถบกระจกเข้มขอบทอง (1 รูป = กว้าง 1 ด้าน × สูง 4 ชั้น)
  const fac=(strip,cols)=>cv(512,128,(g,w,h)=>{g.fillStyle='#ead9bd';g.fillRect(0,0,w,h);const cw=w/cols;for(let j=0;j<4;j++)for(let i=0;i<cols;i++){g.fillStyle='#8a7f6e';g.fillRect(i*cw+cw*.22,j*32+9,cw*.56,16)}
   g.fillStyle='rgba(255,255,255,.25)';for(let i=0;i<=cols;i+=3)g.fillRect(i*cw-1.5,0,3,h);
   if(strip){const x0=w*.41,x1=w*.59;g.fillStyle='#2e3440';g.fillRect(x0,0,x1-x0,h);g.fillStyle='rgba(120,150,180,.25)';for(let j=0;j<4;j++)g.fillRect(x0+3,j*32+6,x1-x0-6,20);g.fillStyle='#c9a24c';g.fillRect(x0-5,0,5,h);g.fillRect(x1,0,5,h)}});
  const fm=(t,ry)=>{t.needsUpdate=true;t.repeat.set(1,ry);return new THREE.MeshStandardMaterial({map:t,roughness:.7})},ftS=fac(true,20),ftP=fac(false,20),cap=M(0xe8d8bc,{roughness:.7});
  const cross=(y0,h,W,D,ms,mp)=>{add(new THREE.BoxGeometry(W,h,D),[ms,ms,null,null,mp,mp].map(m=>m||cap),y0+h/2);add(new THREE.BoxGeometry(D,h,W),[mp,mp,null,null,ms,ms].map(m=>m||cap),y0+h/2)};   // ผังกากบาท = มุมตึกหยักขั้นบันได
  // โพเดียม: ฐานกว้าง + แถบกระจกเข้มด้านบน + ช่วงกลาง
  {const pT=cv(512,128,(g,w,h)=>{g.fillStyle='#e6d6bb';g.fillRect(0,0,w,h);g.fillStyle='#4a5260';for(let j=0;j<4;j++)for(let i=0;i<16;i++)g.fillRect(i*32+6,j*32+8,20,18)});pT.repeat.set(3,10);const pm=new THREE.MeshStandardMaterial({map:pT,roughness:.8});
   add(new THREE.BoxGeometry(104,36,78),pm,18);add(new THREE.BoxGeometry(106,4,80),M(0x343b46,{roughness:.3,metalness:.4}),38);add(new THREE.BoxGeometry(76,14,60),pm,47);add(new THREE.BoxGeometry(78,1.2,62),M(0xd9cbb0),54.6)}
  // ตัวตึก 55–252 ม. (ผังกากบาท 50×38) → ช่วงหดตัว 252–282 ม. (42×31) → มงกุฎ 282–292 ม.
  const H1=197,H2=30;cross(55,H1,50,38,fm(ftS.clone(),H1/12.4),fm(ftP.clone(),H1/12.4));add(new THREE.BoxGeometry(52,1.6,52),M(0xd8c8aa),252.8);
  cross(253.6,H2,42,31,fm(ftS.clone(),H2/12.4),fm(ftP.clone(),H2/12.4));
  for(const t of[ftS,ftP])t.dispose();
  add(new THREE.BoxGeometry(34,10,34),M(0xe8d8bc,{roughness:.7}),288.6);add(new THREE.BoxGeometry(36,1.2,36),M(0xc9a24c,{metalness:.6,roughness:.35}),294.2);   // มงกุฎครีม + ขอบทอง
  add(new THREE.CylinderGeometry(16,16,7,16),M(0x24384c,{roughness:.15,metalness:.6}),298.3);add(new THREE.CylinderGeometry(19,19,1.4,32),M(0xcfd5db,{metalness:.5,roughness:.4}),302.5);add(new THREE.TorusGeometry(18.6,.12,4,48).rotateX(Math.PI/2),M(0x9aa3ad,{metalness:.6,roughness:.4}),304.2,false);   // ชั้นชมวิว + ดาดฟ้าหมุน + ราว
  // ลายทองรูปบั้งชี้ขึ้นบนแถบกระจกกลางทั้ง 4 ด้าน (2 ระดับ) — รวมเป็น mesh เดียว
  {const gs=[];for(const [yy,sc] of[[150,1],[225,.85]])for(let k=0;k<4;k++){const a=k*Math.PI/2,r=25.3,g=new THREE.ConeGeometry(4.2*sc,13*sc,4,1).scale(1,1,.18).rotateY(a).translate(Math.sin(a)*r,yy,Math.cos(a)*r);gs.push(g)}
   const gm=mergeGeometries(gs);add(gm,M(0xd4ac52,{metalness:.7,roughness:.3}),0,false).position.set(x,0,z)}
  add(new THREE.CylinderGeometry(13,14,3.4,8).rotateY(Math.PI/8),M(0xf2f2ee,{roughness:.6}),305.3);
  {const fT=cv(512,192,(g,w,h)=>{[['#c8102e',1],['#ffffff',1],['#2d2a6e',2],['#ffffff',1],['#c8102e',1]].reduce((y,[c,k])=>{g.fillStyle=c;g.fillRect(0,y,w,h*k/6);return y+h*k/6},0);g.fillStyle='rgba(0,0,0,.28)';for(let q=0;q<w;q+=4)g.fillRect(q,0,1,h);for(let q=0;q<h;q+=4)g.fillRect(0,q,w,1)});fT.repeat.set(4,1);fT.wrapT=THREE.ClampToEdgeWrapping;
   add(new THREE.CylinderGeometry(15,15,10,32,1,true),new THREE.MeshStandardMaterial({map:fT,emissive:0xffffff,emissiveMap:fT,emissiveIntensity:.9,roughness:.35}),312,false);
   add(new THREE.CylinderGeometry(15.6,15.6,1,32),M(0x2b2f36,{metalness:.5,roughness:.4}),317.5);add(new THREE.CylinderGeometry(15.6,15.6,.6,32),M(0x2b2f36,{metalness:.5,roughness:.4}),306.8)}   // จอ LED ธงชาติไทยรอบยอดตึก
  add(new THREE.CylinderGeometry(.7,1.6,26,8),M(0x8e959d,{metalness:.5,roughness:.45}),330.5);for(let k=0;k<2;k++)add(new THREE.CylinderGeometry(1.1-k*.2,1.1-k*.2,2.2,8),M(0xd8322a),327+k*8,false);   // เสาอากาศ + แถบแดง
  AVP.push([x,344.2,z,16],[x+19,305.5,z,9],[x-19,305.5,z,9]);G.name='baiyoke';SURR_BLD.add(G)}
 yield;
 {let s6=31;const r6=()=>(s6=(s6*16807)%2147483647)/2147483647,pl=[];   // เสาสัญญาณนอกชุมชน ~10 ต้น กระจายรอบผัง (ห่างกัน ≥ 500 ม.)
  for(let n=0;n<9000&&pl.length<10;n++){const r=250+r6()*1500,t=r6()*TAU,x=Math.cos(t)*r,z=C+Math.sin(t)*r;
   if(AP.APC(x,z)||dSite(x,z)<60||Math.abs(z-MRZ)<40||dStr(x,z)<50||SEA.k(x,z)>-180||TUN.dc(x,z)<40||BR.d(x,z)<30||AP.rd(x,z)<50)continue;
   if([CITY,CITY2,CITY3,CITY4,...FC,PO,MALL,WAT,GAS,AP.INT].some(Q=>x>Q.x0-30&&x<Q.x1+30&&z>Q.z0-30&&z<Q.z1+30))continue;if(x>AP.R.x0-100&&x<AP.R.x1+100&&z>AP.R.z0-100&&z<AP.R.z1+100)continue;
   if(pl.some(([a,b])=>Math.hypot(a-x,b-z)<380))continue;if(H(x,z)>260)continue;let y=1e9;for(let i=0;i<4;i++){const a=i*Math.PI/2+.78;y=Math.min(y,H(x+Math.cos(a)*4.6,z+Math.sin(a)*4.6))}
   pl.push([x,z]);tower(x,y-.3,z,36+r6()*14,r6()*TAU)}
  const stl=M(0xb9bdc2,{metalness:.6,roughness:.4});if(TWG.length){const o=new THREE.Mesh(mergeGeometries(TWG,false),stl);o.castShadow=true;SURR_BLD.add(o)}
  if(TWA.length){const o=new THREE.Mesh(mergeGeometries(TWA,false),M(0xe8eaec,{roughness:.6}));o.castShadow=true;SURR_BLD.add(o)}
  if(TWR.length){const o=new THREE.Mesh(mergeGeometries(TWR,false),M(0xd8321e,{roughness:.55}));o.castShadow=true;SURR_BLD.add(o)}   // ช่วงสีแดงของเสาสัญญาณ
  const n=AVP.length,m4=new THREE.Matrix4(),q=new THREE.Quaternion(),im=new THREE.InstancedMesh(new THREE.SphereGeometry(.35,8,6),AVL2,n);
  AVP.forEach(([x,y,z,sz],i)=>{im.setMatrixAt(i,m4.compose(V(x,y,z),q,V(1,1,1)));const h=new THREE.Sprite(AVLS);h.position.set(x,y,z);h.scale.set(sz,sz,1);h.renderOrder=3;SURR_BLD.add(h)});im.frustumCulled=false;SURR_BLD.add(im);
  console.info(`[factoryScene3d] cell towers: ${pl.length} + in town, aviation lights: ${n}`)}
 yield SHOW;   // แลนด์มาร์ก + เสาสัญญาณ
 // ----- ฟาร์มกังหันลมผลิตไฟฟ้า 20 ต้น บนเขาฝั่งลำน้ำ -----
 //  จุดตั้ง: เลือกยอด/สันเขา (สูงกว่าพื้นรอบรัศมี 70 ม.) แล้วไล่ต่อเป็นแถวตามสันเขา ระยะห่าง 230–340 ม. (แบบฟาร์มกังหันจริง) ; ไม่พอ → เริ่มแถวใหม่บนสันเขาอื่น
 //  ฐาน: ลานลูกรังรอบเสา + ทางลูกรังเชื่อมต้นที่อยู่แถวเดียวกัน (ไต่ตามพื้น)
 //  ตัวกังหัน (ขนาดจริงโดยประมาณ ~3 MW): เสาท่อเรียวสูง 80 ม. + หน้าแปลนต่อท่อน + ประตูฐาน · ห้องเครื่องทรงแคปซูล · จมูกใบพัดทรงโค้ง · ใบพัด 3 ใบ ยาว 45 ม. หน้าตัดรูปปีก กว้างช่วงโคนแล้วเรียวไปปลาย บิดตามความยาว ปลายแดง · แกนเงยขึ้น 5° · ไฟเตือนอากาศยานกะพริบแดงตอนกลางคืน
 {let s3=4242;const r3=()=>(s3=(s3*16807)%2147483647)/2147483647;
  const rid=(x,z)=>{let m=0;for(let i=0;i<8;i++){const a=i/8*TAU;m+=H(x+Math.cos(a)*70,z+Math.sin(a)*70)}return H(x,z)-m/8};   // > 0 = ยอด/สันเขา
  const STRc=STR.filter((_,i)=>i%6===0),dRiv=(x,z)=>{let m=1e9;for(const [a,b] of STRc){const d=(a-x)*(a-x)+(b-z)*(b-z);if(d<m)m=d}return Math.sqrt(m)};   // ระยะถึงลำน้ำแบบหยาบ (dStr ให้ค่าเฉพาะใกล้ลำน้ำ ≤130 ม.)
  const ok=(x,z)=>{const r=Math.hypot(x,z-C);if(r<1100||r>GR-300)return null;const ds=dRiv(x,z);if(ds<140||ds>2800)return null;if(x>AP.R.x0-200&&x<AP.R.x1+200&&z>AP.R.z0-200&&z<AP.R.z1+200)return null;if(SEA.k(x,z)>-380)return null;
   if(Math.hypot(x-TUN.XS,z-(TUN.ZP+220))<380)return null;const h=H(x,z);if(h<25||h>450)return null;return h};
  const cand=[];for(let n=0;n<40000;n++){if(!(n&255))yield;const r=1200+r3()*3400,t=r3()*TAU,x=Math.cos(t)*r,z=C+Math.sin(t)*r,h=ok(x,z);if(h===null)continue;const g=rid(x,z);if(g>2.5)cand.push([x,z,h,g])}
  // ฟาร์มกังหัน 20 ต้น: ทุ่งเนินทางทิศเหนือของโรงงาน (−X) ห่าง ~0.75–1.3 กม. เรียง 3 แถวเหลื่อมกัน (ระยะในแถว 190 ม. ระหว่างแถว 230 ม.) ให้เห็นชัดจากโรงงาน ; เลี่ยงลำน้ำ/ทะเล/ทางแยกต่างระดับ
  const spots=[],rows=[];
  for(let k=0;k<4&&spots.length<20;k++){const row=[],xr=-760-k*230;for(let zz=-1150+(k%2)*95;zz<-50&&spots.length<20;zz+=190){const x=xr+Math.sin(zz/140+k)*18,z=zz;
    if(dRiv(x,z)<90||SEA.k(x,z)>-300||dSite(x,z)<150)continue;if(x>AP.INT.x0-60&&x<AP.INT.x1+60&&z>AP.INT.z0-60&&z<AP.INT.z1+60)continue;const h=H(x,z);if(h>200)continue;
    const p=[x,z,h,0];row.push(p);spots.push(p)}if(row.length)rows.push(row)}
  // + กังหันเดี่ยวกระจายประปรายบนยอดเขารอบทิศอีก 10 ต้น (ห่างกันและห่างฟาร์มเดิม > 450 ม., ไม่มีทางเชื่อม)
  {const ok2=(x,z)=>{const r=Math.hypot(x,z-C);if(r<1300||r>GR-350)return null;if(x>AP.R.x0-250&&x<AP.R.x1+250&&z>AP.R.z0-250&&z<AP.R.z1+250)return null;if(SEA.k(x,z)>-380)return null;
    if(Math.hypot(x-TUN.XS,z-(TUN.ZP+220))<420)return null;if(dStr(x,z)<160)return null;const h=H(x,z);if(h<60||h>520)return null;return h};
   const c2=[];for(let n=0;n<6000;n++){if(!(n&127))yield;const r=1300+r3()*3500,t=r3()*TAU,x=Math.cos(t)*r,z=C+Math.sin(t)*r,h=ok2(x,z);if(h===null)continue;const g=rid(x,z);if(g>5)c2.push([x,z,h,g,t])}
   c2.sort((p,q)=>q[3]-p[3]);const n0=spots.length,far2=(x,z)=>spots.every(([a,b])=>Math.hypot(a-x,b-z)>450);
   for(let sec=0;sec<10;sec++){const t0=sec/10*TAU,t1=t0+TAU/10,pick=c2.find(([x,z,,,t])=>t>=t0&&t<t1&&far2(x,z));if(pick)spots.push(pick)}   // หนึ่งต้นต่อหนึ่งช่วงทิศ → กระจายรอบหุบ
   for(const q of c2){if(spots.length>=n0+10)break;if(far2(q[0],q[1]))spots.push(q)}}
  // ลานฐาน + ทางลูกรังเชื่อมในแถว
  const dirt=new THREE.MeshStandardMaterial({color:0xb3a383,roughness:1,polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-3});
  for(const [x,z] of spots){const pad=new THREE.Mesh(new THREE.CircleGeometry(16,20).rotateX(-Math.PI/2),dirt);pad.position.set(x,H(x,z)+.25,z);SURR_BLD.add(pad)}
  for(const row of rows)for(let i=1;i<row.length;i++){const [ax,az]=row[i-1],[bx,bz]=row[i],L=Math.hypot(bx-ax,bz-az),n=Math.ceil(L/8),nx=-(bz-az)/L*2.5,nz=(bx-ax)/L*2.5,pos=[];
   for(let k=0;k<n;k++){const t0=k/n,t1=(k+1)/n,w=(t)=>Math.sin(t*Math.PI)*L*.08*Math.sin(i*1.7),                        // โค้งเล็กน้อยไม่ตรงเป็นไม้บรรทัด
    P=t=>{const o=w(t);const x=ax+(bx-ax)*t+nx/2.5*o,z=az+(bz-az)*t+nz/2.5*o;return [x,H(x,z)+.3,z]},[x0,y0,z0]=P(t0),[x1,y1,z1]=P(t1);
    pos.push(x0+nx,y0,z0+nz,x1+nx,y1,z1+nz,x1-nx,y1,z1-nz, x0+nx,y0,z0+nz,x1-nx,y1,z1-nz,x0-nx,y0,z0-nz)}
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.computeVertexNormals();
   const ar=g.attributes.normal.array;let up=0;for(let i=1;i<ar.length;i+=3)up+=ar[i];if(up<0){const a2=g.attributes.position.array;for(let i=0;i<a2.length;i+=9)for(let c=0;c<3;c++){const t=a2[i+3+c];a2[i+3+c]=a2[i+6+c];a2[i+6+c]=t}g.computeVertexNormals()}
   SURR_BLD.add(new THREE.Mesh(g,dirt))}
  yield;
  // ----- ชิ้นส่วนกังหัน (ใช้ร่วมกันทุกต้น) -----
  const HT=80,BL=45,wM=new THREE.MeshStandardMaterial({color:0xeef0f2,roughness:.38,metalness:.08,side:THREE.DoubleSide}),gM=new THREE.MeshStandardMaterial({color:0xc9cdd2,roughness:.5,metalness:.2}),
   tipM=new THREE.MeshStandardMaterial({color:0xd0202c,roughness:.45,side:THREE.DoubleSide}),bM=new THREE.MeshStandardMaterial({color:0xf1f3f4,roughness:.35,metalness:.05,side:THREE.DoubleSide}),conM=new THREE.MeshStandardMaterial({color:0xa9a59c,roughness:.95});
  const towG=new THREE.LatheGeometry([[2.25,0],[2.2,8],[2.0,26],[1.75,48],[1.5,68],[1.35,HT]].map(([r,y])=>new THREE.Vector2(r,y)),24);
  const flG=new THREE.TorusGeometry(1,.06,6,24).rotateX(Math.PI/2);
  const nacG=new THREE.CapsuleGeometry(1.75,8.5,6,16).rotateZ(Math.PI/2);nacG.scale(1,1.08,.95);
  const spG=new THREE.LatheGeometry([[2.0,0],[1.95,.8],[1.7,1.8],[1.2,2.8],[.6,3.5],[0,3.8]].map(([r,y])=>new THREE.Vector2(r,y)),20).rotateZ(Math.PI/2);   // จมูกชี้ -X
  const blade=()=>{const S=28,N=12,pos=[],idx=[];                                                                       // ใบพัด: แกนยาว = +Y, คอร์ดตามแกน Z, ความหนาตามแกน X
   for(let i=0;i<=S;i++){const r=i/S,R=1.6+r*BL,ch=r<.04?1.5:r<.22?1.5+1.9*(r-.04)/.18:3.4-3.0*Math.pow((r-.22)/.78,.85),th=r<.04?1.5:ch*(.34-.24*Math.min(1,r*1.4)),tw=(1-r)*.38;
    for(let j=0;j<N;j++){const a=j/N*TAU,c=Math.cos(a),sn=Math.sin(a),zc=c*.5*ch+(r<.04?0:ch*.12),xt=sn*.5*th*(sn<0?.55:1);   // หน้าตัดรูปปีก: ด้านหน้าแบนกว่าด้านหลัง ขอบหน้ามน
     pos.push(xt*Math.cos(tw)-zc*Math.sin(tw),R,xt*Math.sin(tw)+zc*Math.cos(tw))}}
   for(let i=0;i<S;i++)for(let j=0;j<N;j++){const a=i*N+j,b=i*N+(j+1)%N,c=a+N,d=b+N;idx.push(a,c,b,b,c,d)}
   const tip=pos.length/3;pos.push(0,1.6+BL+.3,0);for(let j=0;j<N;j++)idx.push(S*N+j,tip,S*N+(j+1)%N);
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();return g};
  const blG=blade();
  const tipG=new THREE.BufferGeometry().copy(blG);{const p2=tipG.attributes.position.array,keep=[];const ix=tipG.index.array;for(let i=0;i<ix.length;i+=3){if(p2[ix[i]*3+1]>1.6+BL*.86)keep.push(ix[i],ix[i+1],ix[i+2])}tipG.setIndex(keep)}   // ปลายใบพัดสีแดง (ครอบ 14% สุดท้าย)
  const bodyG=new THREE.BufferGeometry().copy(blG);{const p2=bodyG.attributes.position.array,keep=[];const ix=bodyG.index.array;for(let i=0;i<ix.length;i+=3){if(!(p2[ix[i]*3+1]>1.6+BL*.86))keep.push(ix[i],ix[i+1],ix[i+2])}bodyG.setIndex(keep)}
  WIND.avl=new THREE.MeshBasicMaterial({color:0x400808});                                                                // ไฟเตือนอากาศยาน (กะพริบใน loop)
  for(const [x,z] of spots){let y=1e9;for(let i=0;i<6;i++){const a=i/6*TAU;y=Math.min(y,H(x+Math.cos(a)*3,z+Math.sin(a)*3))}y=Math.min(y,H(x,z));   // ฐานจมพื้นลาด
   const g=new THREE.Group();g.position.set(x,y-.4,z);g.rotation.y=Math.PI*.75+(r3()-.5)*.15;                            // หันรับลมมรสุมตะวันตกเฉียงใต้ (เยื้องกันเล็กน้อย)
   const fd=new THREE.Mesh(new THREE.CylinderGeometry(4.2,4.6,1.4,20),conM);fd.position.y=.7;g.add(fd);
   const tw=new THREE.Mesh(towG,wM);tw.position.y=1.3;tw.castShadow=true;g.add(tw);
   for(const [yy,rr] of[[26,2.0],[48,1.76],[68,1.51]]){const f=new THREE.Mesh(flG,gM);f.scale.set(rr,1,rr);f.position.y=1.3+yy;g.add(f)}   // หน้าแปลนต่อท่อนเสา
   const dr=new THREE.Mesh(new THREE.BoxGeometry(.3,2.2,1),new THREE.MeshStandardMaterial({color:0x8d939a,metalness:.5,roughness:.4}));dr.position.set(-2.15,2.6,0);g.add(dr);   // ประตูฐานเสา
   const top=HT+1.3,nc=new THREE.Mesh(nacG,wM);nc.position.set(1.2,top+1.6,0);nc.castShadow=true;g.add(nc);
   const yaw=new THREE.Mesh(new THREE.CylinderGeometry(1.45,1.5,.8,20),gM);yaw.position.y=top+.2;g.add(yaw);
   const lt=new THREE.Mesh(new THREE.BoxGeometry(.35,.3,.35),WIND.avl);lt.position.set(5.6,top+3.55,0);g.add(lt);
   const tilt=new THREE.Group();tilt.position.set(-5.4,top+1.6,0);tilt.rotation.z=-.087;g.add(tilt);                    // แกนใบพัดเงยขึ้น 5°
   const rot=new THREE.Group();tilt.add(rot);const sp=new THREE.Mesh(spG,wM);sp.position.x=-.2;rot.add(sp);
   for(let b=0;b<3;b++){const arm=new THREE.Group();arm.rotation.x=b*TAU/3;const cone=new THREE.Group();cone.rotation.z=.04;arm.add(cone);   // ใบพัดเอียงเป็นกรวยเล็กน้อย
    const bb=new THREE.Mesh(bodyG,bM),bt=new THREE.Mesh(tipG,tipM);bb.castShadow=true;cone.add(bb,bt);rot.add(arm)}
   rot.userData.ph=r3()*TAU;rot.userData.sp=.55+r3()*.25;WIND.push(rot);SURR_BLD.add(g)}
  console.info(`[factoryScene3d] wind turbines: ${spots.length} (rows ${rows.map(r=>r.length).join('+')})`)}
 console.info(`[factoryScene3d] nature: ${(performance.now()-tS).toFixed(0)} ms — trees ${all.length} (pine ${conif.length}), rocks ${rocks.length}, stream pts ${inR.length}`)}
// ===== ท่าอากาศยาน (จำลองตามผังสุวรรณภูมิจริง ย่อส่วน ~0.6) ห่างโรงงาน ~1.8–3.6 กม. ตีนเขาฝั่งตรงข้ามโรงงาน + ถนนเข้าสนามบินจากสะพานต่างระดับแบบทรัมเป็ต =====
//   อ้างอิงภาพถ่ายมุมสูง: อาคารผู้โดยสารสี่เหลี่ยมใหญ่ หลังคาเทาเข้มมีโครงถักเหล็ก 8 ชุดพาดขวาง + หลังคายื่นด้านหน้า ; ด้านหลังเป็นอาคารเทียบเครื่องบินหลังคาขาวเป็นปล้องโค้ง ๆ (ทรงหนอน)
//   เรียงเป็นแนวขวางยาว + แฉกกลางยื่นออกตรง + แฉกเฉียงสองปลาย ; ทางวิ่งคู่ขนานสองข้างของกลุ่มอาคาร ; หน้าอาคารมีถนนยกระดับ 2 ชั้น อาคารจอดรถ 2 หลัง และโรงแรมทรงโค้ง ; หอบังคับการบินสูง 132 ม.
function* buildAirport(scene){const AG=new THREE.Group();AG.name='airport';const Bx=(a,b,c)=>new THREE.BoxGeometry(a,b,c),TAU=Math.PI*2,sm=t=>t*t*(3-2*t);
 const add=(g,m,x,y,z,ry=0)=>{const o=new THREE.Mesh(g,m);o.position.set(x,y,z);o.rotation.y=ry;AG.add(o);return o};
 const asp=M(0x3b3e44,{roughness:.9}),con=M(0xb9bbbf,{roughness:.92}),conD=M(0x9fa2a7,{roughness:.92}),wl=M(0xf4f4f2,{roughness:.6}),yl=M(0xf2c218,{roughness:.6}),
  roofW=new THREE.MeshStandardMaterial({color:0xf2f3f4,roughness:.45,side:THREE.DoubleSide}),roofG=new THREE.MeshStandardMaterial({color:0x6d737b,roughness:.55,metalness:.35,side:THREE.DoubleSide}),trM=M(0x4f555d,{metalness:.6,roughness:.4}),
  glass=new THREE.MeshStandardMaterial({color:0x5f8fa8,metalness:.5,roughness:.08,emissive:0xfff2d6,emissiveIntensity:.05});AP.glass=glass;
 const XT=AP.XT,ZT0=AP.ZT0,TW=270,TD=72,ZT1=ZT0+TD,ZC=ZT1+70,RW=[XT-760,XT+760],RZ0=AP.RZ0,RZ1=AP.RZ1;
 yield;
 // ---------- ทางวิ่งคู่ (แนว Z) + ทางขับขนาน + ทางขับเชื่อม ----------
 add(Bx(1900,.12,RZ1-RZ0+300),M(0x7aa45a,{roughness:1}),XT,.05,(RZ0+RZ1)/2);                                            // หญ้าเขตการบิน
 const apC=M(0x8a8d92,{roughness:.92});   /* พื้นลานจอด/ทางขับ: คอนกรีตโทนเข้มขึ้น */
 for(const rx of RW){const tx=rx+(rx<XT?95:-95);
  add(Bx(60,.24,RZ1-RZ0),asp,rx,.12,(RZ0+RZ1)/2);for(let z=RZ0+70;z<RZ1-70;z+=50)add(Bx(.9,.02,30),wl,rx,.25,z);
  for(const s of[-1,1])add(Bx(.9,.02,RZ1-RZ0),wl,rx+s*29,.25,(RZ0+RZ1)/2);
  for(const [z0,d] of[[RZ0,1],[RZ1,-1]]){for(let i=0;i<8;i++)for(const s of[-1,1])add(Bx(1.8,.02,30),wl,rx+s*(4+i*3.2),.25,z0+d*25);for(const s of[-1,1])for(let k=0;k<3;k++)add(Bx(1.6,.02,22),wl,rx+s*7,.25,z0+d*(150+k*60))}
  add(Bx(26,.2,RZ1-RZ0+60),apC,tx,.1,(RZ0+RZ1)/2);add(Bx(.4,.02,RZ1-RZ0+40),yl,tx,.21,(RZ0+RZ1)/2);
  for(const z of[RZ0+20,(RZ0+RZ1)/2-300,(RZ0+RZ1)/2+300,RZ1-20]){add(Bx(Math.abs(tx-rx),.2,26),apC,(tx+rx)/2,.1,z);add(Bx(Math.abs(tx-rx),.02,.4),yl,(tx+rx)/2,.21,z)}
  for(const z of[ZC-60,ZC+260])add(Bx(Math.abs(tx-XT)-300,.2,26),apC,(tx+XT+(rx<XT?-300:300))/2,.1,z)}                   // ทางขับจากลานจอดออกทางวิ่ง
 yield;
 // ---------- ลานจอดเครื่องบินรอบอาคารเทียบ ----------
 add(Bx(1160,.2,524),apC,XT,.1,ZT0+36+262);for(const s of[-1,1])add(Bx(392,.2,116),apC,XT+s*384,.1,ZT0-22);   // ลานจอด: หลังแนวอาคารเทียบเต็มความกว้าง + หน้าแขนสองข้าง
 yield;
 // ---------- อาคารผู้โดยสาร: ฐาน + ผนังกระจก + หลังคาเทาเข้มแผ่กว้าง (ยื่นหน้า-หลัง) + แถบช่องแสง + โครงถัก 8 ชุดพาดขวางบนหลังคา + เสารับโครงถัก ----------
 add(Bx(TW,6,TD),M(0xd9dbdf,{roughness:.7}),XT,3.2,ZT0+TD/2);add(Bx(TW-6,20,TD-6),glass,XT,15,ZT0+TD/2);
 {const Rr=320,th=.17,g=new THREE.CylinderGeometry(Rr,Rr,TW+40,48,1,true,Math.PI/2-th,2*th).rotateZ(Math.PI/2);add(g,roofG,XT,30-Rr,ZT0+TD/2-6);   // หลังคาโค้งตื้นยื่นหน้า 32 ม.
  {const tg=new THREE.MeshStandardMaterial({color:0x7cc4c0,metalness:.45,roughness:.12,emissive:0xd8fff8,emissiveIntensity:.04});AP.tg=tg;for(let i=0;i<6;i++)add(Bx(37,.5,46),tg,XT-TW/2+24+i*(TW-48)/5,30.45,ZT0+TD/2-6)}   // แผงกระจกสีฟ้าอมเขียวบนหลังคา (แบบภาพ)
  for(let i=0;i<8;i++){const x=XT-TW/2+20+i*(TW-40)/7,pts=[];for(let k=0;k<=24;k++){const a=-.2+.4*k/24;pts.push(new THREE.Vector3(x,30-Rr+(Rr+7)*Math.cos(a),ZT0+TD/2-6+(Rr+7)*Math.sin(a)))}
   add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),40,1.3,8),trM,0,0,0);
   for(let k=1;k<10;k++){const a=-.18+.36*k/10,y=30-Rr+Rr*Math.cos(a),z=ZT0+TD/2-6+Rr*Math.sin(a);const p=add(Bx(.6,7.4,.6),trM,x,y+3.6,z);p.rotation.x=-a+(k%2?.35:-.35)}   // ค้ำเฉียงโครงถัก
   for(const s of[-1,1])add(new THREE.CylinderGeometry(1.6,2.4,31,10),trM,x,15.5,ZT0+TD/2+s*30)}}                     // เสาคู่รับโครงถัก
 yield;
 // ---------- อาคารเทียบเครื่องบิน: หลังคาขาวเป็นปล้องโค้ง (ครึ่งทรงกระบอกต่อกัน มีร่องคั่น) บนตัวกระจก ----------
 // อ้างอิงภาพ: หลังคาเมมเบรนสีขาวโค้งครึ่งวงกลม ป่องออกกลางช่อง สลับโครงถักโค้งเหล็กสีเงิน 2 ชั้น (มีค้ำซี่) ขาโครงลงถึงพื้นข้างผนังกระจก
 let _wm=null;const winM0=()=>_wm||(_wm=new THREE.MeshStandardMaterial({color:0x26313b,roughness:.2,emissive:0xffe2a8,emissiveIntensity:.05}));
 const SEGL=16,steel=new THREE.MeshStandardMaterial({color:0xcdd2d8,metalness:.75,roughness:.28});roofW.emissive.setHex(0xffedd0);roofW.emissiveIntensity=.02;
 const memG=(()=>{const P=[];for(let i=0;i<=12;i++){const t=i/12;P.push(new THREE.Vector2(12.4+1.3*Math.sin(Math.PI*t),(t-.5)*SEGL))}return new THREE.LatheGeometry(P,24,Math.PI,Math.PI).rotateZ(-Math.PI/2)})();   // แกนตาม X, โค้งด้านบน
 // โครงโค้งเหล็กถัก (แบบภาพ): แถบโค้ง 2 ระนาบ ห่างกัน 1.6 ม. ระหว่างรัศมี 13.9–16.6 + ซี่ทแยงฟันปลา (Warren) + ขาโครงถักลงถึงพื้นสองข้าง
 const arG=(()=>{const gs=[],r1=13.9,r2=16.6,Y=V(0,1,0),sg=(a,b,rad)=>{const d=b.clone().sub(a),L=d.length();const g=new THREE.CylinderGeometry(rad,rad,L,5);g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y,d.normalize()));g.translate((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);gs.push(g)};
  const P=(px,r,a)=>V(px,r*Math.sin(a),-r*Math.cos(a)),N=20;
  for(const px of[-.8,.8]){for(const r of[r1,r2])gs.push(new THREE.TorusGeometry(r,.28,6,40,Math.PI).rotateY(Math.PI/2).translate(px,0,0));
   for(let k=0;k<N;k++){const a=k/N*Math.PI,b=(k+.5)/N*Math.PI,c=(k+1)/N*Math.PI;sg(P(px,r1,a),P(px,r2,b),.12);sg(P(px,r2,b),P(px,r1,c),.12)}
   for(const sd of[-1,1]){const zz=r=>-sd*r;for(const r of[r1,r2])sg(V(px,0,zz(r)),V(px,-8.2,zz(r)),.26);                       // ขาโครงถักลงพื้น
    for(let k=0;k<4;k++){const y0=-k*2.05,y1=y0-2.05;sg(V(px,y0,zz(k%2?r2:r1)),V(px,y1,zz(k%2?r1:r2)),.11)}}}
  for(let k=0;k<=N;k++){const a=k/N*Math.PI;for(const r of[r1,r2])sg(P(-.8,r,a),P(.8,r,a),.08)}                          // ค้ำเชื่อมระหว่างสองระนาบ
  return mergeGeometries(gs,false)})();
 const gD=new THREE.MeshStandardMaterial({color:0x2a3b48,metalness:.6,roughness:.1,emissive:0xfff2d6,emissiveIntensity:.03});AP.gD=gD;   // กระจกเข้มใต้หลังคาโค้ง
 const pier=(x0,z0,x1,z1,addGates)=>{const L=Math.hypot(x1-x0,z1-z0),ry=-Math.atan2(z1-z0,x1-x0),ux=(x1-x0)/L,uz=(z1-z0)/L,nx=-uz,nz=ux;   // แกนยาวตาม (ux,uz)
  const o=add(Bx(L,8,24),gD,(x0+x1)/2,4.2,(z0+z1)/2,ry);
  const n=Math.max(1,Math.round(L/SEGL)),sl=L/n;                                                                      // ผ้าใบโค้งทีละช่อง + โครงโค้งเหล็กที่รอยต่อทุกช่อง
  for(let i=0;i<n;i++){const d=(i+.5)*sl,o=add(memG,roofW,x0+ux*d,8.2,z0+uz*d,ry);o.scale.x=sl/SEGL}
  for(let i=0;i<=n;i++){const d=i*sl;add(arG,steel,x0+ux*d,8.2,z0+uz*d,ry)}
  const gates=[];if(addGates)for(let d=30;d<L-25;d+=70)for(const s of[-1,1]){const gx=x0+ux*d+nx*s*19,gz=z0+uz*d+nz*s*19;add(Bx(3,2.6,14),M(0xc9ccd0,{roughness:.6}),gx,4.6,gz,ry);gates.push([gx+nx*s*36,gz+nz*s*36,Math.atan2(nz*s,-nx*s)])}
  return gates};
 // ผังแบบภาพสุวรรณภูมิ: แขนอาคารเทียบหลังคาผ้าใบทรงจั่วแหลมสีขาวเรียงแถว ยื่นออกสองข้างอาคารผู้โดยสาร (แนว X)
 //   + อาคารเทียบหลังคาโค้งขาว (barrel vault) ตัดตั้งฉากเป็นกากบาทที่ระยะ XB สองข้าง ยื่นทั้งหน้าและหลัง
 const zA=ZT0+TD/2,XB=200,XE=560,G=[],pyrG=new THREE.ConeGeometry(.7071,1,4).rotateY(Math.PI/4).scale(15,11,22);
 const tentArm=(xa,xb,gates)=>{const x0=Math.min(xa,xb),x1=Math.max(xa,xb),L=x1-x0,cx=(x0+x1)/2,dir=Math.sign(xb-xa);add(Bx(L,8,22),glass,cx,4.2,zA);add(Bx(L,.6,24.5),wl,cx,8.5,zA);
  const n=Math.max(1,Math.round(L/17));for(let i=0;i<n;i++){const x=x0+(i+.5)*L/n;add(pyrG,roofW,x,8.8+5.5,zA);add(new THREE.CylinderGeometry(.12,.12,3,6),steel,x,8.8+11+1.4,zA)}   // ผ้าใบทรงจั่วแหลม + เสายอด
  const gt=[];if(gates)for(let d=60;d<L-20;d+=70)for(const s of[-1,1]){const gx=xa+dir*d;add(Bx(3,2.6,14),M(0xc9ccd0,{roughness:.6}),gx,4.6,zA+s*19);gt.push([gx,zA+s*55,s*Math.PI/2])}
  return gt};
 for(const s of[-1,1]){tentArm(XT+s*TW/2,XT+s*(XB-12),false);G.push(...tentArm(XT+s*(XB+12),XT+s*XE,true));
  G.push(...pier(XT+s*XB,ZT0-60,XT+s*XB,ZT0+300,true).filter(([x,z])=>Math.abs(z-zA)>40&&!(Math.sign(x-XT-s*XB)===-s&&z<ZT1+30)))}
 yield;
 // ---------- ฝั่งถนน: ถนนหน้าอาคาร 2 ระดับ (ขาเข้าพื้นดิน / ขาออกยกระดับ) + อาคารจอดรถ 2 หลัง + โรงแรมทรงโค้ง ----------
 const deck=(P,w,mat=asp)=>{const W=i=>typeof w==='function'?w(i):w;const top=[],side=[],bot=[];const nrm=i=>{const a=P[Math.max(0,i-1)],b=P[Math.min(P.length-1,i+1)],L=Math.hypot(b[0]-a[0],b[2]-a[2])||1;return [-(b[2]-a[2])/L,(b[0]-a[0])/L]};
  const q=(arr,a,b,c,d)=>arr.push(...a,...b,...c,...a,...c,...d);
  for(let k=1;k<P.length;k++){const A=P[k-1],B=P[k],na=nrm(k-1),nb=nrm(k),h=W(k-1)/2,g=W(k)/2;
   const aL=[A[0]+na[0]*h,A[1],A[2]+na[1]*h],aR=[A[0]-na[0]*h,A[1],A[2]-na[1]*h],bL=[B[0]+nb[0]*g,B[1],B[2]+nb[1]*g],bR=[B[0]-nb[0]*g,B[1],B[2]-nb[1]*g];
   q(top,aL,bL,bR,aR);
   if(A[1]>.8||B[1]>.8){for(const [p0,p1] of[[aL,bL],[bR,aR]]){const up=v=>[v[0],v[1]+1,v[2]],dn=v=>[v[0],Math.max(.05,v[1]-1.1),v[2]];q(side,dn(p0),dn(p1),up(p1),up(p0))}
    q(bot,[aR[0],aR[1]-1.1,aR[2]],[bR[0],bR[1]-1.1,bR[2]],[bL[0],bL[1]-1.1,bL[2]],[aL[0],aL[1]-1.1,aL[2]])}}
  for(const [arr,m] of[[top,mat],[side,con],[bot,conD]]){if(!arr.length)continue;const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(arr,3));g.computeVertexNormals();
   const o=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:m.color,roughness:.9,side:THREE.DoubleSide,polygonOffset:m===mat,polygonOffsetFactor:-2,polygonOffsetUnits:-2}));o.receiveShadow=true;o.castShadow=m!==mat;AG.add(o)}
  let acc=0;for(let k=1;k<P.length;k++){acc+=Math.hypot(P[k][0]-P[k-1][0],P[k][2]-P[k-1][2]);if(acc<26||P[k][1]<3||Math.abs(P[k][2]-MRZ)<MRH+4.5)continue;acc=0;   /* ไม่ตั้งตอม่อกลางถนนหลัก */
   add(new THREE.CylinderGeometry(.9,1.05,P[k][1]-1.1,12),con,P[k][0],(P[k][1]-1.1)/2,P[k][2]);add(Bx(W(k)*.7,.9,2),con,P[k][0],P[k][1]-1.5,P[k][2],Math.atan2(P[Math.min(P.length-1,k+1)][0]-P[k-1][0],P[Math.min(P.length-1,k+1)][2]-P[k-1][2]))}};
 yield;
 // ---------- หอบังคับการบินสูง 132 ม. ----------
 // แบบภาพ: ปล่องทรงกระบอกเพรียว สูง ~132 ม. คาดแถบกระจก/อะลูมิเนียมแนวนอนตลอดลำ ; ช่วงล่างหุ้มโครงเหล็กถัก ; ห้องควบคุมกระจกกว้างกว่าเล็กน้อย หลังคาแบน + ราวขาว + เสาอากาศ
 {const tx=XT+62,tz=ZT0-58,R0=7.2,HS=118,bt=cv(64,256,(g,w,h)=>{for(let k=0;k<16;k++){const y=k*h/16;g.fillStyle='#e9ecef';g.fillRect(0,y,w,h/16);g.fillStyle='#34495a';g.fillRect(0,y+h/16*.38,w,h/16*.5);g.fillStyle='#8fa3b3';g.fillRect(0,y+h/16*.38,w,1.5)}});
  bt.repeat.set(6,HS/48);const sh=new THREE.MeshStandardMaterial({map:bt,roughness:.35,metalness:.35}),wt=new THREE.MeshStandardMaterial({color:0xeef0f2,roughness:.45,metalness:.25}),stl=new THREE.MeshStandardMaterial({color:0xb7bec6,metalness:.7,roughness:.3});
  add(new THREE.CylinderGeometry(R0,R0*1.04,HS,40),sh,tx,HS/2,tz);
  {const gs=[],n=16,Y=V(0,1,0),sg=(a,b,rad)=>{const d=b.clone().sub(a),L=d.length(),g=new THREE.CylinderGeometry(rad,rad,L,5);g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y,d.normalize()));g.translate((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);gs.push(g)};
   const rr=R0+1.6,P=(i,y)=>V(tx+rr*Math.cos(i/n*Math.PI*2),y,tz+rr*Math.sin(i/n*Math.PI*2));
   for(let i=0;i<n;i++){sg(P(i,0),P(i,46),.32);for(let y=0;y<46;y+=5.75)sg(P(i,y),P(i+1,y+5.75),.14)}                   // โครงถักหุ้มช่วงล่าง 46 ม.
   for(let y=5.75;y<=46;y+=5.75)gs.push(new THREE.TorusGeometry(rr,.18,5,48).rotateX(Math.PI/2).translate(tx,y,tz));
   const o=new THREE.Mesh(mergeGeometries(gs,false),stl);o.castShadow=true;AG.add(o)}
  add(new THREE.CylinderGeometry(R0+.9,R0,3,40),wt,tx,HS+1.5,tz);                                                       // ฐานห้องควบคุม
  add(new THREE.CylinderGeometry(R0+1.5,R0+1.1,7,40,1,true),glass,tx,HS+6.5,tz);                                       // ห้องควบคุมกระจก
  for(const y of[HS+3.2,HS+6.6,HS+10])add(new THREE.CylinderGeometry(R0+1.55,R0+1.55,.35,40,1,true),wt,tx,y,tz);
  add(new THREE.CylinderGeometry(R0+1.9,R0+1.9,.8,40),wt,tx,HS+10.6,tz);add(new THREE.CylinderGeometry(R0+1.85,R0+1.85,1.1,40,1,true),wt,tx,HS+11.5,tz);   // หลังคาแบน + ราว
  add(new THREE.CylinderGeometry(3.4,3.6,3.2,20),wt,tx,HS+12.6,tz);add(new THREE.CylinderGeometry(.18,.3,9,8),stl,tx,HS+18.7,tz);
  const rl=new THREE.Sprite(RLHALO.clone());rl.material.color.setHex(0xff2a2a);rl.position.set(tx,HS+23.4,tz);rl.scale.set(6,6,1);rl.renderOrder=3;scene.add(rl);AP.twl=rl}
 yield;
 // ---------- ป้ายชื่อ ----------
 {const t=cv(1024,128,(g,w,h)=>{g.fillStyle='#1f3b6e';g.fillRect(0,0,w,h);g.fillStyle='#ffffff';g.textAlign='center';g.font='bold 58px sans-serif';g.fillText('ท่าอากาศยานสุวรรณภูมิ',w/2,62);g.font='bold 34px sans-serif';g.fillText('SUVARNABHUMI AIRPORT',w/2,108)});
  t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;const smt=new THREE.MeshStandardMaterial({map:t,roughness:.5,emissive:0xffffff,emissiveMap:t,emissiveIntensity:.3});GAS.signs.push(smt);
  const p=add(new THREE.PlaneGeometry(64,8),smt,XT,24,ZT0-1);p.rotation.y=Math.PI;
  const [sx,sz]=[AP.XA+16,MRZ+200],q=add(new THREE.PlaneGeometry(20,2.5),smt,sx,4.5,sz);q.rotation.y=Math.PI;add(Bx(20.4,2.9,.3),M(0x9aa0a6),sx,4.5,sz+.2);for(const s of[-1,1])add(Bx(.4,3.2,.4),M(0x9aa0a6),sx+s*9,1.6,sz+.3)}
 yield;
 // ---------- ถนนเข้าสนามบินจากสะพานต่างระดับ: ยกข้ามถนนหลัก → ลงพื้น → ตรงยาว → โค้ง S เข้าหน้าอาคาร ----------
 const DY=7.6,XA=AP.XA,RDM=M(0x45484f,{roughness:.9}),MKW=[],MKY=[];
 // เส้นจราจร: แถบตามแนว polyline [x,y,z] เยื้องด้านข้าง off (ค่าคงที่หรือฟังก์ชัน index) กว้าง lw ; dash>0 = เส้นประ (ยาว dash เว้น gap)
 const mkL=(P,off,lw,arr,dash=0,gap=0)=>{const nn=i=>{const a=P[Math.max(0,i-1)],b=P[Math.min(P.length-1,i+1)],L=Math.hypot(b[0]-a[0],b[2]-a[2])||1;return [-(b[2]-a[2])/L,(b[0]-a[0])/L]};
  const Q=P.map((p,i)=>{const n=nn(i),o=typeof off==='function'?off(i):off;return [p[0]+n[0]*o,p[1]+.03,p[2]+n[1]*o]});let s0=0;
  const seg=(A,B,a,b,L)=>{const ip=t=>[A[0]+(B[0]-A[0])*t,A[1]+(B[1]-A[1])*t,A[2]+(B[2]-A[2])*t],u=ip(a/L),v=ip(b/L),px=-(B[2]-A[2])/L*lw/2,pz=(B[0]-A[0])/L*lw/2;
   arr.push(u[0]+px,u[1],u[2]+pz,v[0]+px,v[1],v[2]+pz,v[0]-px,v[1],v[2]-pz,u[0]+px,u[1],u[2]+pz,v[0]-px,v[1],v[2]-pz,u[0]-px,u[1],u[2]-pz)};
  for(let k=1;k<Q.length;k++){const A=Q[k-1],B=Q[k],L=Math.hypot(B[0]-A[0],B[2]-A[2]);if(L<1e-3)continue;
   if(!dash)seg(A,B,0,L,L);else{const T=dash+gap;for(let c=Math.floor(s0/T)*T;c<s0+L;c+=T){const a=Math.max(0,c-s0),b=Math.min(L,c+dash-s0);if(b>a)seg(A,B,a,b,L)}}s0+=L}};
 // ถนนเข้าสนามบิน: ช่วงสะพานข้ามถนนหลัก = ผิวเดียว 14 ม. ; จาก MRZ+185 แยกเป็นขาเข้า/ขาออก ฝั่งละ 9 ม. ค่อยๆ ถ่างออกมีเกาะกลางกว้าง 4 ม. (คันหิน + หญ้า + พุ่มไม้)
 {const R0=AP.road,prof=z=>z<=MRZ+14?DY:z>=MRZ+115?.2:.2+(DY-.2)*sm((MRZ+115-z)/101),off=z=>z<MRZ+185?0:2.5+4*sm(Math.min(1,(z-MRZ-185)/60))+4*sm(Math.max(0,Math.min(1,(z-(AP.ZT0-720))/160)));
  AP._prof=prof;AP._off=off;
  const nr=k=>{const a=R0[Math.max(0,k-1)],b=R0[Math.min(R0.length-1,k+1)],L=Math.hypot(b[0]-a[0],b[1]-a[1])||1;return [-(b[1]-a[1])/L,(b[0]-a[0])/L]};
  const S=R0.findIndex(p=>p[1]>=MRZ+185),MS=R0.findIndex(p=>p[1]>=MRZ+240);
  {const B0=R0.slice(0,S+1).map(([x,z])=>[x,prof(z),z]);deck(B0,14,RDM);
   for(const o of[-.16,.16])mkL(B0,o,.12,MKY);for(const o of[-6.6,6.6])mkL(B0,o,.15,MKW);for(const o of[-3.4,3.4])mkL(B0,o,.12,MKW,3,6)}   // ช่วงสะพาน 4 ช่องจราจร: เส้นคู่เหลืองกลาง + เส้นประแบ่งช่อง + เส้นขอบขาว
  for(const sd of[-1,1]){const C=R0.slice(S).map(([x,z],j)=>{const n=nr(S+j),o=off(z)*sd;return [x+n[0]*o,prof(z),z+n[1]*o]});deck(C,9,RDM);
   for(const o of[-4.1,4.1])mkL(C,o,.15,MKW);mkL(C,0,.12,MKW,3,6)}                                                              // ขาเข้า/ขาออก ฝั่งละ 2 ช่อง
  {const cb=[],gr=[],sh=[];for(let k=MS+1;k<R0.length-1;k++){if(R0[k][1]>AP.ZT0-740)continue;const [ax,az]=R0[k-1],[bx,bz]=R0[k],L=Math.hypot(bx-ax,bz-az),ry=-Math.atan2(bz-az,bx-ax),cx=(ax+bx)/2,cz=(az+bz)/2;
    cb.push(new THREE.BoxGeometry(L+.15,.32,3.8).rotateY(ry).translate(cx,.36,cz));gr.push(new THREE.BoxGeometry(L+.15,.1,3.2).rotateY(ry).translate(cx,.55,cz));
    if(k%3===0)sh.push(new THREE.IcosahedronGeometry(.9,0).translate(cx,1.25,cz))}
   for(const [arr,m] of[[cb,M(0xd4d4cf,{roughness:.85})],[gr,M(0x5f9a45,{roughness:1})],[sh,M(0x3f7f37,{roughness:.9})]]){const o=new THREE.Mesh(mergeGeometries(arr,false),m);o.receiveShadow=true;o.castShadow=m!==arr;AG.add(o)}}
  // ไฟส่องข้างทางตลอดแนว: เสาสูง 10 ม. สองฝั่งสลับฟันปลาทุก 20 ม. แขนยื่นเข้าถนน + แสงตกกระทบพื้น (ชุดเดียวกับไฟถนนหลัก ติดตามเวลามืด)
  const list=[];let acc=0,sd=1;for(let k=1;k<R0.length-6;k++){const [ax,az]=R0[k-1],[bx,bz]=R0[k];acc+=Math.hypot(bx-ax,bz-az);if(bz<MRZ+195||acc<20)continue;acc=0;sd=-sd;
   const n=nr(k),e=(bz<MRZ+185?7:off(bz)+4.5)+1.1;list.push([bx+n[0]*e*sd,prof(bz),bz+n[1]*e*sd,-n[0]*sd,-n[1]*sd])}
  const cnt=list.length,du=new THREE.Object3D(),poleM=M(0x9aa0a6,{metalness:.55,roughness:.45}),hdM=M(0x5b6068,{metalness:.5,roughness:.5});
  const IMk=(g,m,sh)=>{const o=new THREE.InstancedMesh(g,m,cnt);o.castShadow=sh;o.frustumCulled=false;scene.add(o);return o};
  const iP=IMk(new THREE.CylinderGeometry(.08,.15,10,8),poleM,true),iA=IMk(new THREE.BoxGeometry(2.6,.08,.08),poleM,true),iH=IMk(new THREE.BoxGeometry(.95,.14,.42),hdM,true),
   iL=IMk(new THREE.BoxGeometry(.8,.02,.32),lampM,false),iG=IMk(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),RLPOOL,false);iG.renderOrder=1;
  list.forEach(([x,y,z,dx,dz],i)=>{const yaw=Math.atan2(-dz,dx),set=(im,px,py,pz,sx=1,sz=1)=>{du.position.set(px,py,pz);du.rotation.set(0,yaw,0);du.scale.set(sx,1,sz);du.updateMatrix();im.setMatrixAt(i,du.matrix)};
   set(iP,x,y+5,z);set(iA,x+dx*1.3,y+10,z+dz*1.3);set(iH,x+dx*2.7,y+9.95,z+dz*2.7);set(iL,x+dx*2.7,y+9.87,z+dz*2.7);set(iG,x+dx*5.5,y+.3,z+dz*5.5,24,16);
   const h=new THREE.Sprite(RLHALO);h.position.set(x+dx*2.7,y+9.6,z+dz*2.7);h.scale.set(8,8,1);h.renderOrder=3;scene.add(h)})}
 {const P=[[XA,DY,MRZ-58]],R=50,O=[XA-R,MRZ-62];for(let i=0;i<=72;i++){const t=i/72,h=-Math.PI/2-t*1.5*Math.PI,x=O[0]-R*Math.sin(h),z=O[1]+R*Math.cos(h);P.push([x,Math.max(.31,DY*(1-sm(Math.min(1,t*1.08)))),z])}
  const nL=P.length,WT=[];for(let x=XA-46;x<=XA+142;x+=4){const a=sm(Math.min(1,(x-(XA-50))/50)),b=sm(Math.max(0,Math.min(1,(x-(XA+50))/92)));P.push([x,.31-.155*a,MRZ-12+3.1*a+4.2*b]);WT.push(x<XA+50?8-3.8*a:4.2-3.2*b)}   /* ช่องเร่งความเร็วขนานถนนหลัก (ลอดใต้สะพาน) แล้วค่อย ๆ บรรจบเลนยาว ~90 ม. */         // ช่วงเบี่ยงเข้า: ค่อยๆ ลดระดับ+ขยับเข้าชิดเลนถนนหลัก ผิวเสมอถนน
  AP.rOut=P.map(([x,y,z])=>[x,y,x>XA+60?z+(MRZ-2-z)*sm(Math.min(1,(x-(XA+60))/82)):z]);const Wf=i=>i<nL?8+6*(1-sm(Math.min(1,i/12))):WT[i-nL];deck(P,Wf,RDM);{const G=[],GW=[];for(let i=nL;i<P.length;i++){const e=P[i][2]+Wf(i)/2,g=MRZ-MRH+.1-e;if(g>.02&&g<3){G.push([P[i][0],.155,(e+MRZ-MRH+.1)/2]);GW.push(g+.1)}}if(G.length>1)deck(G,i=>GW[i],RDM)}   /* เติมผิวร่องระหว่างช่องเร่งกับขอบถนนหลัก */for(const sd of[-1,1])mkL(P,i=>sd*(Wf(i)/2-.35),.15,MKW)}                                                          // ทางลาดวนลง (ฝั่งโรงงาน)
 {const P=[],WV=[],R=90,xs=XA+12+R;for(let x=XA+234;x>xs;x-=4){const u=(XA+234-x)/128,a=sm(Math.min(1,u/.55)),b=sm(Math.max(0,Math.min(1,(u-.55)/.45)));P.push([x,.155+.095*sm(Math.min(1,u)),MRZ+4.7+4.3*a+3*b]);WV.push(1+3*a+4*b)}const nT=P.length;   /* ช่องลดความเร็ว: แยกจากขอบถนนหลักยาว ~130 ม. */   // ช่วงเบี่ยงออกจากเลนถนนหลัก ผิวเสมอถนน
  for(let i=0;i<=30;i++){const h=Math.PI-i/30*Math.PI/2,O=[xs,MRZ+12+R];P.push([O[0]-R*Math.sin(h),.25,O[1]+R*Math.cos(h)])}
  for(let i=0;i<=30;i++)WV.push(8);for(let z=MRZ+12+R+4;z<=MRZ+185;z+=4){const t=sm(Math.max(0,Math.min(1,(z-(MRZ+110))/75)));P.push([XA+12-6.7*t,.25,z]);WV.push(8-4*t)}   /* บรรจบช่องขาเข้าถนนสนามบินแบบค่อยเป็นค่อยไป */
  const Wa=i=>WV[i];{const G=[],GW=[];for(let i=0;i<P.length&&P[i][2]<MRZ+40;i++){const e=P[i][2]-WV[i]/2,g=e-(MRZ+MRH-.1);if(g>.02&&g<3.2){G.push([P[i][0],.155,(e+MRZ+MRH-.1)/2]);GW.push(g+.1)}else if(G.length&&g>=3.2)break}if(G.length>1)deck(G,i=>GW[i],RDM)}   /* เติมผิวจมูกแยก (gore) ระหว่างทางลาดกับขอบถนนหลัก */
  AP.rIn=P.map(([x,y,z],i)=>{const u=(XA+234-x)/128;return [x,y,i<nT&&u<.5?MRZ+2+(z-MRZ-2)*sm(u/.5):z]});deck(P,Wa,RDM);for(const sd of[-1,1])mkL(P,i=>sd*(Wa(i)/2-.35),.15,MKW)
  for(const [arr,c] of[[MKW,0xf2f2ee],[MKY,0xf0c020]]){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(arr,3));g.computeVertexNormals();
   const o=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:c,roughness:.7,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4}));o.receiveShadow=true;o.renderOrder=1;AG.add(o)}}   // ทางลาดฝั่งสนามบิน
 yield;
 // ---------- ฝั่งถนนแบบภาพ: ทางยกระดับวงหยดน้ำ (ชั้นขาออก y 8) + วงในพื้นดิน (ชั้นขาเข้า) แยกจากถนนเข้าสนามบิน + รถไฟเชื่อมสนามบินวิ่งกลาง ----------
 //   + อาคารจอดรถ 2 หลังในวง + สถานีรถไฟใต้หน้าอาคาร + โรงเก็บสินค้าหลังคาโค้งเรียงแถว (ขวา) + โรงซ่อมเครื่องบิน (ซ้าย)
 {const Z=ZT0,RD2=M(0x45484f,{roughness:.9}),W2=[],sym=a=>[...a,...a.slice(0,-1).reverse().map(([x,z])=>[2*XT-x,z])];
  const crv=(cp,n)=>new THREE.CatmullRomCurve3(cp.map(([x,z])=>new THREE.Vector3(x,0,z)),false,'centripetal').getSpacedPoints(n).map(v=>[v.x,v.z]);
  const O=crv(sym([[XT+10.5,Z-420],[XT+14,Z-390],[XT+40,Z-350],[XT+110,Z-290],[XT+160,Z-200],[XT+170,Z-110],[XT+150,Z-40],[XT+110,Z-12],[XT+60,Z-10],[XT,Z-10]]),220)
   .map(([x,z])=>[x,z<Z-330?.2:z>Z-190?8:.2+7.8*sm((z-(Z-330))/140),z]);
  const I=crv(sym([[XT+40,Z-350],[XT+80,Z-300],[XT+115,Z-220],[XT+125,Z-130],[XT+110,Z-60],[XT+75,Z-28],[XT+40,Z-24],[XT,Z-24]]),170).map(([x,z])=>[x,.26,z]);
  deck(O,14,RD2);deck(I,12,RD2);
  for(const sd of[-1,1]){mkL(O,sd*6.6,.15,W2);mkL(I,sd*5.6,.15,W2)}mkL(O,0,.12,W2,3,6);mkL(I,0,.12,W2,3,6);
  {const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(W2,3));g.computeVertexNormals();
   const o=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:0xf2f2ee,roughness:.7,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4}));o.renderOrder=1;AG.add(o)}
  // รถไฟเชื่อมสนามบิน: คันทางหินกลางเกาะ 2 ทาง + หมอนรางเหล็ก + เสาจ่ายไฟเหนือหัว + สถานีปลายทางใต้หน้าอาคาร
  const ZR0=Z-560,ZR1=Z-60,LR=ZR1-ZR0,zc=(ZR0+ZR1)/2,rl=M(0x8a8f96,{metalness:.7,roughness:.35});add(Bx(10,.5,LR),M(0x8b8580,{roughness:1}),XT,.25,zc);
  for(const t of[-2.3,2.3]){for(const r of[-.72,.72])add(Bx(.14,.18,LR),rl,XT+t+r,.6,zc);for(let z=ZR0+1;z<ZR1;z+=2.4)add(Bx(2.6,.12,.28),M(0x9a958e),XT+t,.53,z)}
  for(let z=ZR0+10;z<ZR1;z+=50){for(const t of[-4.6,4.6])add(Bx(.3,7.2,.3),rl,XT+t,3.85,z);add(Bx(9.5,.25,.25),rl,XT,7.3,z)}
  add(Bx(18,7,22),glass,XT,3.75,Z-48);add(Bx(20,.7,24),wl,XT,7.6,Z-48);
  yield;
  // ---------- รถไฟฟ้าเชื่อมห้าง ↔ สนามบิน: ทางยกระดับสูง 14 ม. เหนือเกาะกลางถนนเข้าสนามบิน ----------
  //   สถานีห้าง (มีสกายวอล์กเข้าตึกห้าง) + สถานีระหว่างทาง 4 สถานี → ลาดลงเกาะกลางเข้าทางรถไฟเดิม → สถานีสนามบิน ; รถไฟ 2 ขบวน วิ่งไป-กลับ จอดทุกสถานี
  {const YV=14,SP=[],R0=AP.road;for(const p of R0)if(p[1]>=MRZ+180&&p[1]<Z-419.5)SP.push([p[0],p[1]]);for(let z=Z-411;z<=Z-60;z+=8)SP.push([XT,z]);
   const CU=[0];for(let i=1;i<SP.length;i++)CU.push(CU[i-1]+Math.hypot(SP[i][0]-SP[i-1][0],SP[i][1]-SP[i-1][1]));const SL=CU[CU.length-1];
   const at=sv=>{sv=Math.max(0,Math.min(SL,sv));let lo=1,hi=CU.length-1;while(lo<hi){const m=(lo+hi)>>1;if(CU[m]<sv)lo=m+1;else hi=m}const a=SP[lo-1],b=SP[lo],L=CU[lo]-CU[lo-1]||1,t=(sv-CU[lo-1])/L,tx=(b[0]-a[0])/L,tz=(b[1]-a[1])/L;return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,tx,tz]};
   const sOf=z=>{const i=SP.findIndex(p=>p[1]>=z);return CU[Math.max(0,i)]},sA=sOf(Z-780),sB=sOf(ZR0),yAt=sv=>sv<=sA?YV:sv>=sB?.55:YV+(.55-YV)*sm((sv-sA)/(sB-sA));
   const LS=92,s0=sOf(MRZ+228),stp=(sA-LS/2-6-s0)/4,ST=[0,1,2,3,4].map(i=>s0+i*stp),inST=sv=>ST.some(c=>Math.abs(sv-c)<LS/2);
   const NAMES=['แกรนด์ มอลล์','บางพลีใหญ่','กิ่งแก้ว','หนองปรือ','ราชาเทวะ'];
   const vc=M(0xcfd1d4,{roughness:.85}),RA=[];
   // ทางวิ่งยกระดับ (ผิว + กำแพงกันตก) เว้นช่วงสถานี + รางคู่ 2 ทาง
   {let run=[];const flush=()=>{if(run.length>1){deck(run,8.6,vc);for(const t of[-2.3,2.3])for(const r of[-.72,.72])mkL(run,t+r,.16,RA)}run=[]};
    const BP=[];for(let sv=0;sv<sB;sv+=4)BP.push(sv);BP.push(sB);for(const c of ST)BP.push(c-LS/2,c+LS/2);BP.sort((a,b)=>a-b);
    for(let i=0;i<BP.length;i++){const sv=BP[i];if(i&&BP[i]-BP[i-1]<.05)continue;const mid=i?(sv+BP[i-1])/2:sv;if(i&&inST(mid)){flush();}const [x,z]=at(sv);run.push([x,yAt(sv),z])}flush();
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(RA,3));g.computeVertexNormals();const o=new THREE.Mesh(g,M(0x8a8f96,{metalness:.7,roughness:.35,side:THREE.DoubleSide}));AG.add(o)}
   // ตอม่อกลางเกาะกลางถนนทุก 30 ม. (ช่วงไม่มีเกาะกลาง = ตอม่อคร่อมถนนสองข้าง)
   const pier=(sv,wide)=>{const [x,z,tx,tz]=at(sv),y=yAt(sv),ry=-Math.atan2(tz,tx),lx=tz,lz=-tx;if(y<3.2)return;
    if(z<MRZ+250){for(const sd of[-1,1])add(new THREE.CylinderGeometry(.8,.9,y-1.2,12),vc,x+lx*sd*12.5,(y-1.2)/2,z+lz*sd*12.5);add(Bx(2.2,1.4,27),vc,x,y-1.9,z,ry)}
    else{add(new THREE.CylinderGeometry(1,1.25,y-1.6,14),vc,x,(y-1.6)/2,z);add(Bx(2.4,1.2,wide?15:8.6),vc,x,y-1.7,z,ry)}};
   for(let sv=8;sv<sB;sv+=30)if(!inST(sv+0)&&!ST.some(c=>Math.abs(sv-c)<LS/2+6))pier(sv,false);
   // สถานียกระดับ: พื้นสถานี + ชานชาลาข้าง 2 ฝั่ง + ประตูกั้นชานชาลา (กระจก) + เสา + หลังคา + ป้ายชื่อ
   const RLD=[];
   ST.forEach((c,i)=>{const [x,z,tx,tz]=at(c),ry=-Math.atan2(tz,tx),lx=tz,lz=-tx,P=(u,v)=>[x+tx*u+lx*v,z+tz*u+lz*v],A=(g,m,u,v,y)=>{const [px,pz]=P(u,v);return add(g,m,px,y,pz,ry)};
    A(Bx(LS,1.2,15.4),vc,0,0,YV-.6);for(const t of[-2.3,2.3])for(const r of[-.72,.72])A(Bx(LS,.16,.14),rl,0,t+r,YV+.08);for(const sd of[-1,1]){A(Bx(LS,2.1,.4),vc,0,sd*7.5,YV+.45);A(Bx(LS-2,1,3.4),con,0,sd*5.7,YV+.5);A(Bx(LS-2,.02,.35),yl,0,sd*4.2,YV+1.01);
     for(let u=-LS/2+3;u<LS/2-2;u+=4.4)A(Bx(3.8,2.2,.1),glass,u+2.2,sd*4.15,YV+2.1);
     for(let u=-LS/2+6;u<=LS/2-5;u+=16){const [px,pz]=P(u,sd*7.2);add(new THREE.CylinderGeometry(.22,.26,6.8,8),steel,px,YV+4.4,pz)}}
    A(Bx(LS+2,.5,17.4),roofW,0,0,YV+8);A(Bx(LS+2.4,1.1,.4),wl,0,8.9,YV+7.9);A(Bx(LS+2.4,1.1,.4),wl,0,-8.9,YV+7.9);for(let u=-LS/2+4;u<LS/2;u+=8)A(Bx(.4,.3,17),steel,u,0,YV+7.6);
    for(let u=-LS/2+10;u<LS/2-5;u+=24)pier(c+u,true);
    {const t=cv(1024,192,(g,w,h)=>{g.fillStyle='#1f4fa8';g.fillRect(0,0,w,h);g.fillStyle='#fff';g.textAlign='center';g.font='bold 92px sans-serif';g.fillText('สถานี '+NAMES[i],w/2,112);g.font='bold 40px sans-serif';g.fillText('AIRPORT RAIL LINK  •  '+(i+1),w/2,170)});t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;
     const sm2=new THREE.MeshStandardMaterial({map:t,roughness:.5,emissive:0xffffff,emissiveMap:t,emissiveIntensity:.25,side:THREE.DoubleSide});GAS.signs.push(sm2);
     for(const sd of[-1,1]){const [px,pz]=P(0,sd*9.15);const o=add(new THREE.PlaneGeometry(21,3.9),sm2,px,YV+9.9,pz);o.rotation.y=Math.atan2(lx*sd,lz*sd)}}
    RLD.push(P(-LS/2,0),P(LS/2,0))});
   // สกายวอล์กจากสถานีห้าง → ตึกห้าง (เดินเชื่อมชั้นบน)
   {const [x0]=at(ST[0]),xe=MALL.x0+8,zs=MRZ+222,L=xe-(x0+9),cx=(x0+9+xe)/2;add(Bx(L,.6,5.4),vc,cx,YV+.7,zs);for(const sd of[-1,1])add(Bx(L,2.6,.1),glass,cx,YV+2.3,zs+sd*2.6);add(Bx(L,.35,6),wl,cx,YV+3.75,zs);
    for(let x=x0+22;x<xe-4;x+=28)add(new THREE.CylinderGeometry(.5,.6,YV+.4,10),vc,x,(YV+.4)/2,zs)}
   // ขบวนรถไฟฟ้า 4 ตู้ (ตู้เรียงตามแนวราง เอียงตามทางลาด)
   const bd=new THREE.MeshStandardMaterial({color:0xf4f5f6,roughness:.35,metalness:.2}),bs=M(0x1f4fa8,{roughness:.4}),bsR=M(0xd0202c,{roughness:.4}),cG=Bx(3,3.6,21),sG=Bx(3.04,.5,21),wG=Bx(3.06,.9,19),nG=Bx(2.6,1.6,.3);
   const mkTrain=(lat,ph)=>{const cars=[0,1,2,3].map(k=>{const g=new THREE.Group();for(const [ge,m,y] of[[cG,bd,2.6],[sG,k%2?bsR:bs,1.5],[wG,winM0(),3]]){const o=new THREE.Mesh(ge,m);o.position.y=y;o.castShadow=ge===cG;g.add(o)}
     if(k===0||k===3){const o=new THREE.Mesh(nG,M(0x26313b,{roughness:.2}));o.position.set(0,3.1,k===0?10.6:-10.6);g.add(o)}g.rotation.order='YXZ';scene.add(g);return g});return {cars,lat,ph}};
   const TR=[mkTrain(2.3,0),mkTrain(-2.3,.5)],sEnd=sOf(Z-110),STOPS=[...ST,sEnd],LEG=[];
   for(const dir of[1,-1]){const S=dir>0?STOPS:[...STOPS].reverse();for(let i=0;i<S.length-1;i++){LEG.push([S[i],S[i],i===0?16:9]);LEG.push([S[i],S[i+1],Math.abs(S[i+1]-S[i])/13+5])}}
   const TT=LEG.reduce((a,l)=>a+l[2],0);
   AP.rail=ts=>{for(const T of TR){let t=(ts+T.ph*TT)%TT,sv=LEG[0][0];for(const [a,b,d] of LEG){if(t<=d){sv=a+(b-a)*sm(t/d);break}t-=d}
     T.cars.forEach((g,k)=>{const sk=sv+(1.5-k)*22,[x,z,tx,tz]=at(sk),lx=tz,lz=-tx,y=yAt(sk),sl=(yAt(sk+3)-yAt(sk-3))/6;g.position.set(x+lx*T.lat,y+.05,z+lz*T.lat);g.rotation.set(-Math.atan(sl),Math.atan2(tx,tz),0)})}};
   AP.rail(0);console.info(`[factoryScene3d] rail link: ${(SL|0)} m, stations ${ST.length}+1, viaduct to s=${sB|0}`)}
  yield;
  // ---------- เส้นทางรถเข้า-ออกสนามบิน (ใช้กับรถสัญจรถนนหลักที่สุ่มเลี้ยวเข้าสนามบิน): ถนนหลักเลนขาไป -X → ทางลาดฝั่งสนามบิน → ถนนเข้าสนามบินขาเข้า (ชิดซ้าย)
  //   → วงหยดน้ำยกระดับหน้าอาคาร → ขาออก → ทางลาดวนลงฝั่งโรงงาน → กลับเข้าถนนหลักเลนขาไป +X
  if(AP._prof&&AP.rIn&&AP.rOut){const R0=AP.road,prof=AP._prof,offE=z=>Math.max(AP._off(z),z<MRZ+215?3.4*Math.min(1,Math.max(0,1-(z-MRZ-185)/30)):0),dl=1.9,P=AP.rIn.map(p=>[p[0],p[1]+.02,p[2]]);
   const lf=(A,k)=>{const a=A[Math.max(0,k-1)],b=A[Math.min(A.length-1,k+1)],L=Math.hypot(b[0]-a[0],b[1]-a[1])||1;return [(b[1]-a[1])/L,-(b[0]-a[0])/L]};
   R0.forEach((p,k)=>{if(p[1]<=MRZ+182)return;const n=lf(R0,k),o=offE(p[1])+dl;P.push([p[0]+n[0]*o,prof(p[1])+.02,p[1]+n[1]*o])});const kO=P.length;
   const O2=O.map(p=>[p[0],p[2]]);O.forEach((p,k)=>{if(k===0)return;const n=lf(O2,k);P.push([p[0]+n[0]*dl,p[1]+.02,p[2]+n[1]*dl])});
   const RR=[...R0].reverse();RR.forEach((p,k)=>{if(k===RR.length-1)return;const n=lf(RR,k),o=offE(p[1])+dl;P.push([p[0]+n[0]*o,prof(p[1])+.02,p[1]+n[1]*o])});const kR=P.length;
   AP.rOut.slice(2).forEach(p=>P.push([p[0],p[1]+.02,p[2]]));
   const C=[0];for(let i=1;i<P.length;i++)C.push(C[i-1]+Math.hypot(P[i][0]-P[i-1][0],P[i][2]-P[i-1][2]));
   AP.APP={P,C,L:C[C.length-1],sIn:C[AP.rIn.length-1],sO:[C[kO],C[kR-1]],sOut:C[kR]};console.info(`[factoryScene3d] airport traffic route: ${C[C.length-1]|0} m`)}
  // อาคารจอดรถ 5 ชั้นในวง 2 หลัง (เว้นแนวรถไฟกลาง)
  const pk=(x,z,w,d)=>{for(let f=0;f<5;f++){add(Bx(w,.5,d),con,x,f*3.2+.4,z);if(f)for(const s of[-1,1])add(Bx(w,.9,.3),M(0xd9dbdf),x,f*3.2+1,z+s*d/2)}
   for(let i=0;i<5;i++)for(const s of[-1,1])add(Bx(1,16,1),con,x-w/2+4+i*(w-8)/4,8,z+s*(d/2-4));add(Bx(w+2,1,d+2),M(0x9fa2a7),x,16.4,z)};
  pk(XT-60,Z-110,88,58);pk(XT+60,Z-110,88,58);
  add(Bx(220,.06,120),M(0x6aa34e,{roughness:1}),XT,.14,Z-230);                                                     // สนามหญ้ากลางวง
  // โรงเก็บสินค้า (cargo) หลังคาโค้ง 5 หลังเรียงแถว + โกดังใหญ่ ทางขวาของถนนเข้า
  const cw=M(0xe4e5e3,{roughness:.7}),cr=new THREE.MeshStandardMaterial({color:0xc4c8cc,roughness:.45,metalness:.35,side:THREE.DoubleSide}),Rc=25/Math.sin(.68);
  const capS=(()=>{const sh=new THREE.Shape();for(let k=0;k<=16;k++){const a=-.68+1.36*k/16;sh.lineTo(Rc*Math.sin(a),Rc*Math.cos(a)-Rc*Math.cos(.68))}sh.closePath();return sh})();
  const arch=(x,z,L,ax)=>{const g=new THREE.CylinderGeometry(Rc,Rc,L,28,1,true,Math.PI/2-.68,1.36).rotateZ(Math.PI/2);if(ax)g.rotateY(Math.PI/2);add(g,cr,x,9-Rc*Math.cos(.68),z);
   for(const s of[-1,1]){const c=new THREE.ShapeGeometry(capS);if(!ax)c.rotateY(Math.PI/2);add(c,new THREE.MeshStandardMaterial({color:0xe4e5e3,roughness:.7,side:THREE.DoubleSide}),x+(ax?0:s*L/2),9,z+(ax?s*L/2:0))}};   // ปิดหน้าจั่วโค้งสองปลาย
  for(let i=0;i<5;i++){const z=Z-480+i*62;add(Bx(150,9,50),cw,XT+345,4.5,z);arch(XT+345,z,152,false)}
  add(Bx(120,14,250),cw,XT+535,7,Z-290);add(Bx(122,.6,252),cr,XT+535,14.3,Z-290);add(Bx(300,.2,340),con,XT+400,.1,Z-320);
  // โรงซ่อมเครื่องบิน (ซ้าย) + ลานหน้าโรงซ่อม + เครื่องบินจอดซ่อม
  add(Bx(110,20,80),cw,XT-330,10,Z-320);arch(XT-330,Z-320,82,true);add(Bx(104,16,.3),cr,XT-330,8.5,Z-279.8);add(Bx(220,.2,150),con,XT-330,.1,Z-220);
  AP.mro=[XT-330,Z-205]}
 yield;
 // ---------- รายละเอียดอาคารรอบสนามบิน: โรงแรม, อาคารสำนักงาน, คลังน้ำมันอากาศยาน, สถานีดับเพลิง, รายละเอียดคลังสินค้า/โรงซ่อม, รถบริการภาคพื้น ----------
 {const Z=ZT0,wM=M(0xeceeef,{roughness:.6}),gyM=M(0x9aa0a6,{roughness:.6,metalness:.3}),dkM=M(0x3a4048,{roughness:.6}),blM=M(0x1f4fa8,{roughness:.5}),rdM=M(0xc62828,{roughness:.5}),yM=M(0xf2c218,{roughness:.5}),
   wn=winM0(),txt=(a,b,bg='#1f3b6e')=>{const t=cv(512,128,(g,w,h)=>{g.fillStyle=bg;g.fillRect(0,0,w,h);g.fillStyle='#fff';g.textAlign='center';g.font='bold 54px sans-serif';g.fillText(a,w/2,b?60:84);if(b){g.font='bold 32px sans-serif';g.fillText(b,w/2,108)}});t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;
    const m=new THREE.MeshStandardMaterial({map:t,roughness:.5,emissive:0xffffff,emissiveMap:t,emissiveIntensity:.3});GAS.signs.push(m);return m},
   sign=(m,w,h,x,y,z,ry)=>{const o=new THREE.Mesh(new THREE.PlaneGeometry(w,h),m);o.position.set(x,y,z);o.rotation.y=ry;scene.add(o)};
  // อาคารสูงแบบมีแถบหน้าต่าง: กล่อง + แถบกระจกเรืองแสงทุกชั้น
  const tower=(x,z,w,d,fl,fh=3.6,mat=wM)=>{const H=fl*fh;add(Bx(w,H,d),mat,x,H/2,z);for(let f=0;f<fl;f++)add(Bx(w+.2,fh*.5,d+.2),wn,x,f*fh+fh*.55,z);add(Bx(w+.6,.8,d+.6),gyM,x,H+.4,z);
   for(let i=0;i<3;i++)add(Bx(4,2,3),gyM,x-w/4+i*w/4,H+1.8,z);return H};
  // โรงแรมสนามบิน: ตึกสูง 16 ชั้น + โพเดียม + หลังคากันสาดทางเข้า + ป้าย
  {const x=XT-262,z=Z-480,H=tower(x,z,70,20,16,3.4);add(Bx(96,8,40),wM,x,4,z+4);add(Bx(96.4,3,40.4),glass,x,2.4,z+4);add(Bx(22,.6,12),wM,x,6.5,z+30);for(const s of[-1,1])add(Bx(.5,6,.5),gyM,x+s*10,3,z+35);
   sign(txt('AIRPORT HOTEL','โรงแรมท่าอากาศยาน'),24,6,x,H-4,z-10.15,Math.PI);add(Bx(40,.2,30),M(0x3d8fb3,{roughness:.1,metalness:.2}),x+20,8.15,z+12)}   // สระว่ายน้ำบนโพเดียม
  // อาคารสำนักงานท่าอากาศยาน 3 หลัง (กระจกฟ้า/ขาว) + ลานจอดรถ
  for(const [z,fl,m] of[[Z-540,7,wM],[Z-470,9,M(0x9fb7c8,{roughness:.2,metalness:.4})],[Z-400,6,wM]]){tower(XT-450,z,44,30,fl,3.8,m)}
  add(Bx(60,.15,200),M(0x45484e,{roughness:.9}),XT-385,.13,Z-470);
  // คลังน้ำมันอากาศยาน: ถังทรงกระบอก 6 ใบ + คันดินล้อม + ท่อ + อาคารสูบ
  {const cx=XT-520,cz=Z-200,tk=M(0xf0f1f2,{roughness:.45,metalness:.3});add(Bx(100,.2,76),con,cx,.1,cz);for(const [a,b,c] of[[100,1.4,.8],[.8,1.4,76]])for(const s of[-1,1])add(Bx(a,b,c),M(0xb0a48c,{roughness:1}),cx+(a<1?s*50:0),.8,cz+(a<1?0:s*38));
   for(let i=0;i<3;i++)for(let j=0;j<2;j++){const x=cx-28+i*28,z=cz-13+j*26;add(new THREE.CylinderGeometry(10,10,13,32),tk,x,6.7,z);add(new THREE.CylinderGeometry(10.1,10.1,.5,32),M(0x5b9bd5),x,10,z);add(new THREE.CylinderGeometry(9,10.1,1.3,32),tk,x,13.8,z);
    const st=add(Bx(.8,.1,15),gyM,x+9.6,7,z);st.rotation.x=.75}
   add(Bx(80,.8,.8),gyM,cx,1.2,cz+0);add(Bx(14,5,9),wM,cx+42,2.6,cz+30);sign(txt('FUEL FARM','คลังน้ำมันอากาศยาน','#b71c1c'),10,2.5,cx+42,4,cz+25.4,Math.PI)}
  // สถานีดับเพลิงและกู้ภัยอากาศยาน: อาคารประตูแดง 4 ช่อง + หอสังเกตการณ์ + รถดับเพลิง
  {const x=XT+615,z=Z+720;add(Bx(36,8,26),wM,x,4,z);for(let i=0;i<4;i++)add(Bx(.2,5.6,6.5),rdM,x-18.1,2.9,z-9.75+i*6.5);add(Bx(6,22,6),wM,x+12,11,z+6);add(Bx(7,3.4,7),glass,x+12,23.5,z+6);add(Bx(7.6,.5,7.6),gyM,x+12,25.4,z+6);
   add(Bx(60,.2,40),con,x-24,.1,z);sign(txt('FIRE & RESCUE','ดับเพลิงและกู้ภัย','#b71c1c'),18,4.5,x-18.2,9.6,z,-Math.PI/2);
   for(let i=0;i<3;i++){const tx=x-30,tz=z-9.75+i*6.5;add(Bx(12,3.6,3),M(0xd8e021,{roughness:.4}),tx,2.4,tz);add(Bx(3,1.2,2.6),dkM,tx-4.8,3.2,tz)}}
  // คลังสินค้า: ประตูรับส่งสินค้า + แถบสีฟ้า + ป้าย + รถบรรทุกตู้ + ตู้สินค้าอากาศ (ULD)
  for(let i=0;i<5;i++){const z=Z-480+i*62,x0=XT+270;add(Bx(150.2,1.6,50.2),blM,XT+345,7.6,z);for(let k=0;k<6;k++)add(Bx(.2,4.5,5),gyM,x0-.1,2.4,z-17.5+k*7);
   sign(txt('CARGO '+String.fromCharCode(65+i),'อาคารคลังสินค้า'),14,3.5,x0-.15,8.8,z,-Math.PI/2);
   for(let k=0;k<6;k+=2){const tz=z-17.5+k*7;add(Bx(12,3.8,2.5),M(0xdfe3e6,{roughness:.5}),x0-7.5,2.7,tz);add(Bx(3,3,2.5),[blM,rdM,yM][i%3],x0-15.2,2.3,tz)}
   for(let k=0;k<8;k++)add(Bx(3,1.6,2.4),gyM,XT+430+(k%4)*3.4,.95,z-6+Math.floor(k/4)*3)}
  // โกดังใหญ่: ช่องแสงหลังคา + ประตูรับส่งสินค้าเรียงแถว + รถบรรทุก
  {const x0=XT+475;for(let k=0;k<10;k++)add(Bx(8,.8,240),M(0x9fc4d6,{roughness:.2,metalness:.3}),XT+485+k*10,14.8,Z-290);for(let k=0;k<20;k++){const z=Z-405+k*12;add(Bx(.2,4.5,5),gyM,x0-.1,2.4,z);if(k%3===0){add(Bx(12,3.8,2.5),M(0xdfe3e6),x0-7.5,2.7,z);add(Bx(3,3,2.5),rdM,x0-15.2,2.3,z)}}
   sign(txt('CARGO CENTER','ศูนย์ขนส่งสินค้า'),30,7.5,x0-.15,10,Z-290,-Math.PI/2)}
  // โรงซ่อมเครื่องบิน: ประตูบานเลื่อนแบ่งช่อง + ช่องหาง + อาคารสำนักงานข้าง + ป้าย
  {const x=XT-330,zf=Z-279.6;for(let k=0;k<8;k++)add(Bx(12.4,15.4,.25),k%2?M(0xc9ced3,{metalness:.4,roughness:.4}):M(0xb6bcc2,{metalness:.4,roughness:.4}),x-45.5+k*13,8.2,zf);add(Bx(14,4.5,.3),dkM,x,18,zf);
   tower(x+70,Z-320,24,40,4,3.8);sign(txt('AIRCRAFT MAINTENANCE','ศูนย์ซ่อมอากาศยาน'),24,4,x,17.9,zf+.3,0)}
  // อาคารจอดรถในวง: รถจอดบนดาดฟ้า
  {const cc=[0xf2f2f0,0x2b2f36,0xb3242b,0x9aa0a6,0x2f4f7a,0x1d2024],cm=cc.map(c=>M(c,{roughness:.35,metalness:.4}));let sd=13;const rr=()=>{sd=(sd*16807)%2147483647;return sd/2147483647};
   for(const px of[XT-60,XT+60])for(let x=px-40;x<=px+40;x+=2.7)for(const z of[Z-128,Z-120,Z-100,Z-92])if(rr()<.6)add(Bx(1.8,1.3,4.4),cm[(rr()*6)|0],x,17.6,z)}
  // รถบริการภาคพื้นที่หลุมจอด: รถลากกระเป๋า + ขบวนรถพ่วงกระเป๋า + รถบันได/รถอาหาร
  G.forEach(([x,z,ry],i)=>{if(i%3===2)return;const c=Math.cos(ry),sn=-Math.sin(ry),put=(g,m,u,v,y)=>{const o=add(g,m,x+c*u-sn*v,y,z+sn*u+c*v);o.rotation.y=ry};   // u: ตามแนวลำ, v: ข้างลำ
   put(Bx(3,1.4,1.8),yM,-6,9,1);for(let k=0;k<3;k++)put(Bx(2.6,1.3,1.7),gyM,-10-k*3,9,.95);put(Bx(6,3,2.4),wM,14,-7,2);put(Bx(5,4.5,2.2),wM,-18,-6,2.6)});
  console.info('[factoryScene3d] airport detail buildings added')}
 yield;
 // ---------- ไฟทางวิ่ง/ทางขับ ----------
 AP.lt=new THREE.MeshBasicMaterial({color:0x555555});AP.ltB=new THREE.MeshBasicMaterial({color:0x223355});
 {const pts=[],ptsB=[];for(const rx of RW){for(let z=RZ0;z<=RZ1;z+=30)for(const s of[-1,1])pts.push([rx+s*31.5,z]);const tx=rx+(rx<XT?95:-95);for(let z=RZ0;z<=RZ1;z+=40)for(const s of[-1,1])ptsB.push([tx+s*14,z])}
  for(const [L,m] of[[pts,AP.lt],[ptsB,AP.ltB]]){const im=new THREE.InstancedMesh(Bx(.6,.4,.6),m,L.length),m4=new THREE.Matrix4();L.forEach(([x,z],i)=>im.setMatrixAt(i,m4.makeTranslation(x,.35,z)));im.frustumCulled=false;scene.add(im)}}
 yield;
 // ---------- ไฟทางวิ่งกลางคืน: ไฟขอบ (ขาว ทุก 30 ม.) / ไฟกึ่งกลาง (ขาว ทุก 15 ม.) / ไฟหัวทางวิ่ง (เขียว) / ไฟสุดทางวิ่ง (แดง) / ไฟนำร่อน 300 ม. + ไฟวิ่งกะพริบนำร่อน ----------
 {AP.rwL=[];const mkP=(L,c,sz,b=1)=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(L.flatMap(([x,z,y])=>[x,y??.8,z]),3));
   const m=new THREE.PointsMaterial({map:RLHALO.map,color:c,size:sz,sizeAttenuation:true,transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false,fog:false});m.visible=false;
   const o=new THREE.Points(g,m);o.frustumCulled=false;o.renderOrder=3;scene.add(o);AP.rwL.push([m,b]);return o};
  const E=[],C=[],TG=[],TR=[],AL=[],box=[],boxG=[],boxR=[];
  for(const rx of RW){for(let z=RZ0;z<=RZ1;z+=30)for(const s of[-1,1])E.push([rx+s*31.5,z]);
   for(let z=RZ0+15;z<RZ1;z+=15)C.push([rx,z,.4]);
   for(let x=-30;x<=30.1;x+=3.75){TG.push([rx+x,RZ0-3]);boxG.push([rx+x,RZ0-3]);TR.push([rx+x,RZ1+3]);boxR.push([rx+x,RZ1+3])}
   for(let d=30;d<=300;d+=30){const w=d===150?18:d===300?9:6;for(let x=-w;x<=w+.1;x+=3){AL.push([rx+x,RZ0-d,1.6]);box.push([rx+x,RZ0-d])}}}
  mkP(E,0xfff6e0,16);mkP(C,0xffffff,9,.85);mkP(TG,0x30ff60,16);mkP(TR,0xff2a20,16);mkP(AL,0xfff0d0,15);
  AP.ltG=new THREE.MeshBasicMaterial({color:0x2f6b3a});AP.ltR=new THREE.MeshBasicMaterial({color:0x6b2f2f});
  const stem=new THREE.MeshStandardMaterial({color:0xd8dadc,roughness:.6});
  for(const [L,m,g] of[[boxG,AP.ltG,Bx(.8,.4,.8)],[boxR,AP.ltR,Bx(.8,.4,.8)],[box,AP.lt,Bx(.7,.5,.7)]]){const im=new THREE.InstancedMesh(g,m,L.length),m4=new THREE.Matrix4();L.forEach(([x,z],i)=>im.setMatrixAt(i,m4.makeTranslation(x,m===AP.lt?1.6:.35,z)));im.frustumCulled=false;scene.add(im)}
  {const im=new THREE.InstancedMesh(new THREE.CylinderGeometry(.08,.1,1.4,6),stem,box.length),m4=new THREE.Matrix4();box.forEach(([x,z],i)=>im.setMatrixAt(i,m4.makeTranslation(x,.7,z)));im.frustumCulled=false;scene.add(im)}   /* ขาตั้งไฟนำร่อน */
  const rm=new THREE.SpriteMaterial({map:RLHALO.map,color:0xffffff,blending:THREE.AdditiveBlending,depthWrite:false,transparent:true,fog:false,opacity:0});
  AP.rab=RW.map(rx=>{const o=new THREE.Sprite(rm);o.position.set(rx,2,RZ0-300);o.scale.set(22,22,1);o.renderOrder=3;o.visible=false;scene.add(o);return o})}
 yield;
 // ---------- เสาไฟส่องลานจอด: เสาสูง (high-mast) 35 ม. หัวโคมวงแหวน 8 ดวง เรียงเป็นตารางระยะเท่ากัน ----------
 //   2 แถวขวางทุก 140 ม. (แถวกลางพ้นปลายอาคารเทียบ / แถวหลังขอบลาน) + แนวข้างลานจอดสองฝั่ง (หน้า/หลังแขนอาคารเทียบ) ไม่ทับหลุมจอดและทางขับ
 {const H=35,pl=[];for(const z of[ZT0+340,ZT0+540])for(let i=-4;i<=4;i++)pl.push([XT+i*140,z]);for(const s of[-1,1])for(const z of[ZT0-70,ZT0+200])pl.push([XT+s*568,z]);
  const pM=M(0xa3a9b0,{metalness:.55,roughness:.4}),hM=M(0x4a4f57,{roughness:.6}),gp=[],gh=[],gl=[];
  const obs=new THREE.SpriteMaterial({map:RLHALO.map,color:0xff2a20,blending:THREE.AdditiveBlending,depthWrite:false,transparent:true,fog:false,opacity:0});AP.rwL.push([obs,1]);   /* ไฟสิ่งกีดขวางสีแดงยอดเสา */
  for(const [x,z] of pl){gp.push(new THREE.CylinderGeometry(.35,.95,H,12).translate(x,H/2,z),new THREE.CylinderGeometry(1.5,1.7,.8,12).translate(x,.4,z));
   gh.push(new THREE.TorusGeometry(2.6,.2,6,28).rotateX(Math.PI/2).translate(x,H-.5,z),new THREE.CylinderGeometry(2.8,2.8,.3,28).translate(x,H+.9,z),new THREE.CylinderGeometry(.3,.3,2,8).translate(x,H+2,z));
   for(let k=0;k<8;k++){const a=k/8*TAU;gh.push(new THREE.BoxGeometry(1.9,1.3,.55).rotateX(.6).rotateY(a).translate(x+Math.sin(a)*2.7,H+.2,z+Math.cos(a)*2.7));
    gl.push(new THREE.PlaneGeometry(1.7,1.1).rotateX(Math.PI/2).translate(0,-.36,0).rotateX(.6).rotateY(a).translate(x+Math.sin(a)*2.7,H+.2,z+Math.cos(a)*2.7))}   /* หน้าโคมหันลงลาน */
   const p=new THREE.Mesh(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),RLPOOL);p.position.set(x,.26,z);p.scale.set(170,1,170);p.renderOrder=1;scene.add(p);
   const h=new THREE.Sprite(RLHALO);h.position.set(x,H,z);h.scale.set(30,30,1);h.renderOrder=3;scene.add(h);
   const r=new THREE.Sprite(obs);r.position.set(x,H+3.2,z);r.scale.set(5,5,1);r.renderOrder=3;scene.add(r)}
  for(const [G,m] of[[gp,pM],[gh,hM],[gl,lampM]]){const o=new THREE.Mesh(mergeGeometries(G,false),m);o.castShadow=m!==lampM;AG.add(o)}
  console.info(`[factoryScene3d] apron high-mast lights: ${pl.length}`)}
 yield;
 // ---------- เครื่องบิน ----------
 const navR=new THREE.MeshBasicMaterial({color:0xff2020}),navG=new THREE.MeshBasicMaterial({color:0x20ff40}),strobe=new THREE.MeshBasicMaterial({color:0xffffff});
 // ไฟเครื่องบินตอนกลางคืน: ไฟนำทางปลายปีก (ซ้ายแดง/ขวาเขียว), ไฟกะพริบขาวปลายปีก+หาง, ไฟ beacon แดงบน/ใต้ลำตัว, ไฟลงจอดหน้าล้อ, หน้าต่างห้องโดยสารเรืองแสง
 const winM=new THREE.MeshStandardMaterial({color:0x26313b,roughness:.2,emissive:0xffe2a8,emissiveIntensity:.05});
 const SPM=c=>new THREE.SpriteMaterial({map:RLHALO.map,color:c,blending:THREE.AdditiveBlending,depthWrite:false,transparent:true,fog:false});
 const sR=SPM(0xff2a2a),sG=SPM(0x2aff5a),sW=SPM(0xffffff),sB=SPM(0xff3020),sL=SPM(0xfff2d0);
 const lights=(g,span,nose,tail,top,k)=>{const sp=(m,x,y,z,s)=>{const o=new THREE.Sprite(m);o.position.set(x,y,z);o.scale.set(s*k,s*k,1);o.renderOrder=3;g.add(o)};
  sp(sR,-span*.43,-.9*k,-span,4);sp(sG,-span*.43,-.9*k,span,4);sp(sW,tail,0,0,5);sp(sW,-span*.45,-.9*k,-span-.4,3.5);sp(sW,-span*.45,-.9*k,span+.4,3.5);sp(sB,0,top,0,4);sp(sB,0,-top,0,3.5);for(const sd of[-1,1]){const lx=nose-3*k,ly=-2.4*k,lz=sd*1.5*k;sp(sLc,lx,ly,lz,2.2);sp(sL,lx,ly,lz,9);sp(sLh,lx,ly,lz,26);   // ไฟหน้า 2 ดวง: แกนสว่าง + แสงฟุ้ง 2 ชั้น
   for(const [G,Mt] of[[BEAMG,BEAMM],[BEAMG2,BEAMM2]]){const bm=new THREE.Mesh(G,Mt);bm.scale.setScalar(k);bm.position.set(lx,ly,lz);bm.rotation.z=-.05;bm.renderOrder=3;g.add(bm)}}};   // ลำแสงนุ่ม: แกนในสว่าง + ชั้นนอกกว้างจาง ไล่จางตามระยะ
 // ลำแสงไฟหน้า: กรวยเปิดปลาย สีไล่จากโคน (สว่าง) → ปลาย (ดับ) แบบ vertex color ให้ฟุ้งนุ่ม ไม่เห็นขอบปลายกรวย
 const beamG=(r,L)=>{const g=new THREE.ConeGeometry(r,L,28,8,true).rotateZ(Math.PI/2).translate(L/2,0,0),p=g.attributes.position,c=new Float32Array(p.count*3);for(let i=0;i<p.count;i++){const t=Math.min(1,Math.max(0,p.getX(i)/L)),v=Math.pow(1-t,2.2);c[i*3]=v;c[i*3+1]=v*.96;c[i*3+2]=v*.86}g.setAttribute('color',new THREE.BufferAttribute(c,3));return g};
 const BEAMG=beamG(5,60),BEAMG2=beamG(11,85),beamM=()=>new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide}),BEAMM=beamM(),BEAMM2=beamM();
 const sLc=SPM(0xffffff),sLh=SPM(0xfff0c8);
 const fusG=new THREE.LatheGeometry([[0,0],[1.2,.6],[2.2,2.2],[2.8,5],[3,9],[3,44],[2.6,52],[1.6,58],[.5,61],[0,61.3]].map(([r,y])=>new THREE.Vector2(r,y)),24).rotateZ(Math.PI/2).translate(30,0,0);   // จมูก +X
 const wingSh=(root,tip,span,sweep)=>{const s=new THREE.Shape();s.moveTo(0,0);s.lineTo(-sweep,span);s.lineTo(-sweep-tip,span);s.lineTo(-root,0);s.lineTo(0,0);return s};
 const wingG=new THREE.ExtrudeGeometry(wingSh(11,2.6,29,16),{depth:.7,bevelEnabled:false}).rotateX(Math.PI/2),stabG=new THREE.ExtrudeGeometry(wingSh(6,2,10,6),{depth:.4,bevelEnabled:false}).rotateX(Math.PI/2),
  finG=new THREE.ExtrudeGeometry(wingSh(9,3.2,11,8),{depth:.5,bevelEnabled:false}).translate(0,0,-.25),engG=new THREE.CylinderGeometry(1.45,1.25,5.2,18).rotateZ(Math.PI/2);
 const bw=new THREE.MeshStandardMaterial({color:0xf5f6f7,roughness:.35,metalness:.15}),gy=new THREE.MeshStandardMaterial({color:0xb8bcc2,metalness:.5,roughness:.35,side:THREE.DoubleSide}),dk=M(0x26313b,{roughness:.2}),tyr=M(0x16181b);
 const plane=(tail,stripe,par)=>{const g=new THREE.Group(),tl=M(tail,{roughness:.4}),st=M(stripe,{roughness:.4});
  g.add(new THREE.Mesh(fusG,bw));
  for(const s of[-1,1]){const w=new THREE.Mesh(wingG,gy);w.position.set(6,-.9,0);if(s<0)w.scale.z=-1;g.add(w);
   const e=new THREE.Mesh(engG,bw);e.position.set(4.5,-2.6,s*10);g.add(e);
   const sb=new THREE.Mesh(stabG,gy);sb.position.set(-23,.8,0);if(s<0)sb.scale.z=-1;g.add(sb);
   if(!par){const nl=new THREE.Mesh(Bx(.4,.3,.4),s<0?navR:navG);nl.position.set(-12.6,-.9,s*29);g.add(nl)}
   const c=new THREE.Mesh(Bx(46,.45,.05),st);c.position.set(-1,.4,s*2.98);g.add(c);const wn=new THREE.Mesh(Bx(44,.35,.05),winM);wn.position.set(-1,1.1,s*2.97);g.add(wn)}
  const fin=new THREE.Mesh(finG,tl);fin.position.set(-21,2.4,0);g.add(fin);
  if(!par){const sl=new THREE.Mesh(Bx(.5,.3,.5),strobe);sl.position.set(-29,0,0);g.add(sl);lights(g,29,25,-29.6,3.2,1)}
  const gear=new THREE.Group();for(const [x,z] of[[24,0],[2,-4.5],[2,4.5]]){const l=new THREE.Mesh(Bx(.4,2.6,.4),gy);l.position.set(x,-3.6,z);gear.add(l);const w=new THREE.Mesh(new THREE.CylinderGeometry(.65,.65,.8,12).rotateX(Math.PI/2),tyr);w.position.set(x,-4.9,z);gear.add(w)}
  g.add(gear);g.userData.gear=gear;g.traverse(o=>{if(o.isMesh)o.castShadow=true});return g};
 const GY=5.6,LIV=[[0x5b2a86,0xd9a441],[0x1f4fa8,0xd0202c],[0x0f7a5a,0x1f4fa8],[0xd0202c,0x333333],[0x2b9bd8,0xf2c218],[0x14806a,0xf2b632],[0x333a45,0xd0202c]];
 {const p=plane(...LIV[3],true);p.position.set(AP.mro[0],GY,AP.mro[1]);p.rotation.y=Math.PI/2;AG.add(p)}   // จอดหน้าโรงซ่อม (จมูกเข้าโรงซ่อม)
 G.forEach(([x,z,ry],i)=>{if(i%3===2)return;const p=plane(...LIV[i%LIV.length],true);p.position.set(x,GY,z);p.rotation.y=ry;AG.add(p)});   // เครื่องบินจอดที่ประตู (หันจมูกเข้าอาคาร) — รวม geometry กับอาคาร
 yield;
 // ---------- รวม geometry ชิ้นนิ่งตามวัสดุ ----------
 {AG.updateMatrixWorld(true);const all=[];AG.traverse(o=>{if(o.isMesh)all.push(o)});const by=new Map();for(const o of all){const k=o.material.uuid;(by.get(k)||by.set(k,[]).get(k)).push(o)}
  for(const list of by.values()){if(list.length<2)continue;const gs=list.map(o=>{let g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();g.applyMatrix4(o.matrixWorld);for(const n of Object.keys(g.attributes))if(!['position','normal','uv'].includes(n))g.deleteAttribute(n);
    if(!g.attributes.uv)g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));if(!g.attributes.normal)g.computeVertexNormals();g.morphAttributes={};g.clearGroups();return g});
   const mg=mergeGeometries(gs,false);if(!mg)continue;const m=new THREE.Mesh(mg,list[0].material);m.castShadow=list.some(o=>o.castShadow);m.receiveShadow=true;list.forEach(o=>o.parent.remove(o));AG.add(m)}
  for(const o of[...AG.children])if(o.isGroup&&!o.children.length)AG.remove(o)}
 scene.add(AG);
 yield;
 // ---------- เครื่องบินเคลื่อนที่: ขึ้น (ทางวิ่งตะวันตก) / ลง (ทางวิ่งตะวันออก) / แท็กซี่ — ทิศ +Z (หมุน y = -90°) ----------
 // เที่ยวบิน: บินขึ้นทางวิ่งตะวันตกทุก 45 วิ, ลงจอดทางวิ่งตะวันออกทุก 45 วิ, แท็กซี่ 2 ลำ, บินวนรอลงจอดบนฟ้า 3 ลำ (ทิศวิ่ง +Z → หมุน y = -90°)
 const mk=l=>{const p=plane(l[0],l[1]);scene.add(p);return p},D=Math.PI/180;
 const TK=[[mk(LIV[0]),0],[mk(LIV[4]),45]],LD=[[mk(LIV[1]),0],[mk(LIV[5]),45]],TX=[[mk(LIV[2]),0,RW[0]+95,-1],[mk(LIV[6]),70,RW[1]-95,1]],CR=[[mk(LIV[3]),0,2600,650],[mk(LIV[1]),2.1,3000,900],[mk(LIV[6]),4.2,2800,1150]];
 // เครื่องบินเจ็ทส่วนตัวขนาดเล็ก (ยาว ~20 ม.): เครื่องยนต์ท้าย 2 ตัว + หางรูปตัว T ; ขึ้นทางวิ่งตะวันตก / ลงทางวิ่งตะวันออก / บินวน / จอด 3 ลำที่ลานจอดฝั่งใต้
 const jfus=new THREE.LatheGeometry([[0,0],[.5,.4],[.95,1.5],[1.2,3.2],[1.25,5],[1.25,14],[1.0,17],[.55,19.2],[0,19.6]].map(([r,y])=>new THREE.Vector2(r,y)),18).rotateZ(Math.PI/2).translate(9.6,0,0);
 const jwG=new THREE.ExtrudeGeometry(wingSh(3.6,1.1,8.5,3.2),{depth:.25,bevelEnabled:false}).rotateX(Math.PI/2),jsG=new THREE.ExtrudeGeometry(wingSh(1.8,.8,3.2,1.6),{depth:.15,bevelEnabled:false}).rotateX(Math.PI/2),
  jfG=new THREE.ExtrudeGeometry(wingSh(3.2,1.6,3.6,2.4),{depth:.2,bevelEnabled:false}).translate(0,0,-.1),jeG=new THREE.CylinderGeometry(.5,.42,2.6,12).rotateZ(Math.PI/2),GYJ=2.35;
 const jet=(c1,c2,par)=>{const g=new THREE.Group(),st=M(c2,{roughness:.4});g.add(new THREE.Mesh(jfus,bw));
  for(const s of[-1,1]){const w=new THREE.Mesh(jwG,gy);w.position.set(1.5,-.6,0);if(s<0)w.scale.z=-1;g.add(w);
   const e=new THREE.Mesh(jeG,bw);e.position.set(-6.5,.9,s*1.9);g.add(e);const py=new THREE.Mesh(Bx(1.2,.2,.8),gy);py.position.set(-6.3,.7,s*1.3);g.add(py);
   const hs=new THREE.Mesh(jsG,gy);hs.position.set(-9.6,4.5,0);if(s<0)hs.scale.z=-1;g.add(hs);
   const c=new THREE.Mesh(Bx(15,.22,.04),st);c.position.set(-.5,.1,s*1.24);g.add(c);const wn=new THREE.Mesh(Bx(7,.3,.04),winM);wn.position.set(1,.55,s*1.22);g.add(wn)}
  const fin=new THREE.Mesh(jfG,M(c1,{roughness:.4}));fin.position.set(-7.2,1,0);g.add(fin);
  const gear=new THREE.Group();for(const [x,z] of[[6.5,0],[0,-1.3],[0,1.3]]){const l=new THREE.Mesh(Bx(.2,1.2,.2),gy);l.position.set(x,-1.4,z);gear.add(l);const w=new THREE.Mesh(new THREE.CylinderGeometry(.35,.35,.3,10).rotateX(Math.PI/2),tyr);w.position.set(x,-1.95,z);gear.add(w)}
  g.add(gear);g.userData.gear=gear;if(!par)lights(g,8.6,7,-10.2,1.45,.45);g.traverse(o=>{if(o.isMesh)o.castShadow=true});return g};
 const mj=(a,b)=>{const p=jet(a,b);scene.add(p);return p};
 const JT=[[mj(0x1f2a44,0xd9a441),22]],JL=[[mj(0xd0202c,0x333333),60]],JC=mj(0x0f7a5a,0xd9a441);CR.push([JC,1.1,1900,420]);
 for(let i=0;i<3;i++){const p=jet([0x1f2a44,0x5b2a86,0x333a45][i],[0xd9a441,0xf2c218,0xd0202c][i],true);p.position.set(XT+262+i*26,GYJ,ZT1+452);p.rotation.y=Math.PI/2;scene.add(p)}
 for(const [p] of CR)p.userData.gear.visible=false;
 AP.upd=now=>{const T=90,ts=now/1000;
  if(AP.rail)AP.rail(ts);
  if(AP.trn){const [tr,a,b]=AP.trn,u=(ts%100)/100,k=u<.1?0:u<.45?sm((u-.1)/.35):u<.6?1:u<.95?1-sm((u-.6)/.35):0;tr.position.z=a+(b-a)*k}   // รถไฟวิ่งไป-กลับ จอดปลายละ ~10 วิ
  for(const [pT,o] of TK){const t1=(ts+o)%T;let s,y=0,pitch=0;const s0=RZ0+30;if(t1<8)s=s0;else if(t1<34){const t=t1-8;s=s0+1.44*t*t}else{const t=t1-34;s=s0+973+80*Math.cos(8*D)*t;y=80*Math.sin(8*D)*t*Math.min(1,t/4);pitch=Math.min(1,t/3)*11*D}
   pT.visible=t1<80;pT.position.set(RW[0],GY+y,s);pT.rotation.set(0,-Math.PI/2,pitch);pT.userData.gear.visible=y<60}
  for(const [pL,o] of LD){const t2=(ts+o)%T;let s,y=0,pitch=3*D;const sT=RZ0+180;if(t2<30){const d=70*(30-t2);s=sT-d*Math.cos(3*D);y=d*Math.sin(3*D)}else{const t=Math.min(t2-30,25);s=sT+70*t-1.1*t*t;if(t2>55)s+=15*(t2-55);pitch=Math.max(0,3*D*(1-(t2-30)/4))}
   pL.visible=t2<75;pL.position.set(RW[1],GY+y,s);pL.rotation.set(0,-Math.PI/2,pitch)}
  for(const [pX,o,tx,dir] of TX){const t3=(ts+o)%160,s=dir<0?RZ1-60-10*t3:RZ0+60+10*t3;pX.visible=s>RZ0&&s<RZ1;pX.position.set(tx,GY,s);pX.rotation.set(0,dir<0?Math.PI/2:-Math.PI/2,0)}
  for(const [pC,a0,Rc,h] of CR){const w=85/Rc,th=a0+ts*w,cx=XT,cz=(RZ0+RZ1)/2;pC.position.set(cx+Rc*Math.cos(th),h,cz+Rc*Math.sin(th));pC.rotation.set(-.12,-Math.atan2(Math.cos(th),-Math.sin(th)),0,'YXZ')}
  for(const [p,o] of JT){const t1=(ts+o)%T;let s,y=0,pitch=0;const s0=RZ0+30;if(t1<8)s=s0;else if(t1<26){const t=t1-8;s=s0+1.6*t*t}else{const t=t1-26;s=s0+518+65*t;y=65*Math.sin(12*D)*t*Math.min(1,t/3);pitch=Math.min(1,t/2)*14*D}
   p.visible=t1<75;p.position.set(RW[0],GYJ+y,s);p.rotation.set(0,-Math.PI/2,pitch);p.userData.gear.visible=y<40}
  for(const [p,o] of JL){const t2=(ts+o)%T;let s,y=0,pitch=3*D;const sT=RZ0+180;if(t2<30){const d=60*(30-t2);s=sT-d*Math.cos(3*D);y=d*Math.sin(3*D)}else{const t=Math.min(t2-30,15);s=sT+60*t-2*t*t;if(t2>45)s+=10*(t2-45);pitch=Math.max(0,3*D*(1-(t2-30)/3))}
   p.visible=t2<70;p.position.set(RW[1],GYJ+y,s);p.rotation.set(0,-Math.PI/2,pitch)}
  {const nk=NIGHTK,bl=now%1000<90,bb=now%1400<160;sR.opacity=sG.opacity=.35+.65*nk;sW.opacity=bl?.8+.2*nk:0;sB.opacity=bb?.6+.4*nk:.04*nk;sL.opacity=nk;sLc.opacity=nk;sLh.opacity=.55*nk;BEAMM.opacity=.42*nk;BEAMM2.opacity=.16*nk;BEAMM.visible=BEAMM2.visible=nk>.02;   /* ไฟกะพริบปลายปีก/หาง: เปิดตลอดทั้งกลางวัน-กลางคืน ; ไฟหน้า/ไฟลงจอด: เปิดเมื่อมืด */winM.emissiveIntensity=.05+1.1*nk}
  const n=NIGHTK;if(AP.rwL)for(const [m,b] of AP.rwL){m.opacity=b*n;m.visible=n>.02}   
  if(AP.rab){const st=Math.floor(now/70)%14;for(const o of AP.rab){o.visible=st<10&&n>.02;o.position.z=RZ0-300+st*30;o.material.opacity=n}}   /* ไฟวิ่งนำร่อนเข้าหาหัวทางวิ่ง */
  if(AP.ltG){AP.ltG.color.setRGB(.18,.4+.6*n,.22+.2*n);AP.ltR.color.setRGB(.4+.6*n,.15,.13)}AP.lt.color.setRGB(.35+.65*n,.33+.6*n,.25+.45*n);AP.ltB.color.setRGB(.13+.1*n,.2+.25*n,.35+.65*n);strobe.color.setHex(now%1200<120?0xffffff:0x333333);glass.emissiveIntensity=.05+n;if(AP.gD)AP.gD.emissiveIntensity=.03+.7*n;if(AP.twl)AP.twl.material.opacity=now%1500<500?.35+.65*n:.05;if(AP.tg)AP.tg.emissiveIntensity=.04+.5*n;if(_wm)_wm.emissiveIntensity=.05+1.1*n;roofW.emissiveIntensity=.02+.32*n};
 console.info('[factoryScene3d] airport built')}
// ===== ไอคอนที่สร้างหลังรวม mesh: เครื่องปั่นไฟ (อาคาร 5) + โซลาร์เซลล์ 2 จุด (บนแผงหลังคาโรงงาน / โกดัง) =====
// โซนของโซลาร์ไม่อยู่ใน pick (คลิกหลังคายังเลือกอาคาร) — เลือกได้จากไอคอนหรือรายการ ; ไฮไลต์ = แผงโซลาร์ของอาคารนั้น
{const zg=ZONES['o_gen'];if(zg)icon('gen',zg.x,zg.top+1.75,zg.z,1.1,zg.top+.15,'gen',true);
 const sol=(id,bid,key)=>{const ss=solars.filter(s=>s.userData.id===bid);if(!ss.length)return;
  const bb=new THREE.Box3();ss.forEach(s=>bb.expandByObject(s));const c=bb.getCenter(new THREE.Vector3()),sz=bb.getSize(new THREE.Vector3());
  const m=new THREE.Mesh(new THREE.BoxGeometry(sz.x,1,sz.z),zoneM);m.position.copy(c);
  ZONES[id]={x:c.x,y:c.y,z:c.z,s:14,dir:0,top:bb.max.y,m};HLM[id]=ss;
  icon('solar',c.x,bb.max.y+1.75,c.z,1.1,bb.max.y+.05,key,true)};
 sol('o_solar_fac','fac','solar_fac');sol('o_solar_wh','wh','solar_wh')}
// ===== การจราจรในโรงงาน (ภาพเคลื่อนไหว) =====
// รถยก (โฟล์คลิฟท์ไฟฟ้า 2 ตัน สีส้ม-เทา ตามรูปจริง) 2 คัน: ตักพาเลทจากลานโหลดโกดัง ไปส่งลานโหลดเฟส 1 (คันที่ 1) / เฟส 2 (คันที่ 2) แล้ววิ่งกลับ
// รถบรรทุกหกล้อ 2 คัน: วิ่งเข้าประตูหน้า → ถอยเทียบท่าลานโหลดโกดัง (ส่งเฉพาะลานโกดัง) รับ-ส่งสินค้า → วิ่งออกประตูหน้า (truckP สำรองไว้สำหรับลานเฟส)
// กันชน: (1) วิ่งชิดซ้ายตามเลน ขาขึ้น (ไปทางโกดัง) เลน x = rdX-1.5, ขาลง (ไปทางประตู) เลน x = rdX+1.5
//        (2) โซนเทียบท่า/กลับรถ (ลานโกดัง, หน้าเฟส 1, หน้าเฟส 2) เข้าได้ทีละคัน ต่อคิวตามลำดับที่มาถึง (รอที่จุดรอนอกโซน)
//        (3) ทุกคันตรวจกรอบรถล่วงหน้าตามระยะเบรก ถ้าจะทับคันอื่นให้หยุดรอ
const _TRAF0=scene.children.length;   // วัตถุของการจราจร (รถ/รถยก/พาเลท) ตั้งตำแหน่งเป็นพิกัดโลกทุกเฟรม → ห้ามย้ายเข้ากลุ่มชิ้นอาคาร
const TRAF=(()=>{
 const Y0=.12,LN=rdX-1.5,LS=rdX+1.5,H=Math.PI/2,Bx=(a,b,c)=>new THREE.BoxGeometry(a,b,c),Cy=(a,b,h,n=14)=>new THREE.CylinderGeometry(a,b,h,n);
 const part=(par,ge,m,x,y,z,rx=0,ry=0,rz=0)=>{const o=new THREE.Mesh(ge,m);o.position.set(x,y,z);o.rotation.set(rx,ry,rz);o.castShadow=true;o.receiveShadow=true;par.add(o);return o};
 // ---------- ไฟหน้ารถ (กลางคืน): แสงฟุ้งที่โคม + ลำแสงตกกระทบพื้นด้านหน้า (แบบเดียวกับแสงไฟถนน ไม่ใช้แหล่งแสงจริงเพื่อให้ลื่น)
 const hlTex=cv(128,128,(g,w,h)=>{const r=g.createRadialGradient(64,64,0,64,64,64);r.addColorStop(0,'rgba(255,255,255,1)');r.addColorStop(.25,'rgba(244,248,255,.55)');r.addColorStop(1,'rgba(236,243,255,0)');g.fillStyle=r;g.fillRect(0,0,w,h)});
 const bmTex=cv(256,128,(g,w,h)=>{const lg=g.createLinearGradient(0,0,w,0);lg.addColorStop(0,'rgba(250,252,255,.95)');lg.addColorStop(.35,'rgba(242,247,255,.5)');lg.addColorStop(1,'rgba(236,243,255,0)');
  g.filter='blur(6px)';g.fillStyle=lg;g.beginPath();g.moveTo(4,h*.42);g.lineTo(w,8);g.lineTo(w,h-8);g.lineTo(4,h*.58);g.closePath();g.fill()});
 hlTex.wrapS=hlTex.wrapT=bmTex.wrapS=bmTex.wrapT=THREE.ClampToEdgeWrapping;
 const carLM=new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xf2f6ff,emissiveIntensity:.4});   // หน้าโคมไฟหน้ารถสีขาว (สว่างขึ้นตอนกลางคืนใน update)
 const hlM=new THREE.SpriteMaterial({map:hlTex,color:0xffffff,transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false}),
  bmM=new THREE.MeshBasicMaterial({map:bmTex,color:0xf6f9ff,transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false});
 function headlights(g,lamps,len,wid,x0){const bg=new THREE.PlaneGeometry(len,wid).rotateX(-Math.PI/2);                // ลำแสงแยกตามโคมซ้าย-ขวา บานออกเล็กน้อย
  for(const [x,y,z,sz] of lamps){const sp=new THREE.Sprite(hlM);sp.position.set(x,y,z);sp.scale.set(sz,sz,1);sp.renderOrder=3;g.add(sp);
   const a=Math.sign(z)*.06,b=new THREE.Mesh(bg,bmM);b.position.set(x0+Math.cos(a)*len/2,.09,z+Math.sin(a)*len/2);b.rotation.y=-a;b.renderOrder=2;g.add(b)}}
 // ---------- ลานโหลด ----------
 const xWH=wh.cx+wh.ex/2-4,topWH=1.0,BAYZ=[fc.z0-11.4,fc.z0-6.6],BAY=[null,null];   // ขอบแท่นโหลดโกดัง (x), ช่องเทียบท่า 2 ช่อง (z) — ใช้ร่วมกันทั้งรถบรรทุก/รถกระบะ/รถยก            // ขอบแท่นโหลดโกดัง (x), จุดรถยก / จุดจอดรถบรรทุก (z)
 const reg=(s,name)=>({name,d:s.z,fx:s.fx,top:s.sill,lo:s.z-14,hi:s.z+14,door:s});
 const R1=reg(SHUT[112.1],'P1'),R2=reg(SHUT[42],'P2'),YH=fc.z0+11;              // โซนเฟส 1 / เฟส 2 (±14 ม.) และโซนลานโกดัง (z < YH)
 const REG=[R1,R2];
 // ช่องประตูม้วนเปิดแล้วเห็นด้านในมืด (แผ่นมืดซ้อนหลังบานประตู)
 for(const r of REG){const s=r.door;mesh(new THREE.PlaneGeometry(s.w,s.h).rotateY(H),M(0x15181c,{roughness:1}),s.fx-.015,s.sill+s.h/2,s.z,false);s.k=0;s.n=0}
 // ---------- พาเลท + สินค้า ----------
 const palM=M(0xc49a62,{roughness:.9}),boxM=M(0xc9a777,{roughness:.85}),drM=M(0x1f5fd0,{roughness:.4}),
  wrapM=new THREE.MeshStandardMaterial({color:0xeef3f6,transparent:true,opacity:.3,roughness:.2,depthWrite:false});
 function pallet(kind){const g=new THREE.Group();
  for(const z of[-.47,0,.47])part(g,Bx(1.0,.1,.12),palM,0,.05,z);for(let i=0;i<5;i++)part(g,Bx(.16,.03,1.1),palM,-.42+i*.21,.115,0);   // ไม้รอง (ช่องสอดงา) + ไม้ปูบน
  const Q=[[-.24,-.27],[.24,-.27],[-.24,.27],[.24,.27]];
  if(kind)Q.forEach(([x,z])=>part(g,Cy(.24,.24,.85),drM,x,.555,z));                                                              // ถังน้ำเงิน 4 ถัง
  else{for(let k=0;k<2;k++)Q.forEach(([x,z])=>part(g,Bx(.46,.4,.52),boxM,x,.33+k*.41,z));part(g,Bx(.98,.84,1.08),wrapM,0,.55,0).castShadow=false}  // กล่องกระดาษ + ฟิล์มยืด
  scene.add(g);return g}
 // พาเลทพร้อมยกที่ขอบแท่นโหลดโกดัง (หยิบแล้วเติมใหม่ใน 8 วินาที)
 // พาเลทพร้อมยกที่ขอบแท่นโหลด ตรงช่องเทียบท่าละ 1 พาเลท (หยิบแล้วเติมใหม่ใน 8 วินาที)
 const WHP=BAYZ.map(z=>({g:null,t:0,z,place(){const g=pallet(Math.random()<.5?1:0);g.position.set(xWH-.5,topWH,this.z);g.rotation.y=Math.PI;this.g=g;g.scale.setScalar(.01)}}));WHP.forEach(w=>w.place());
 const SLIDE=[];                                                                                                                      // พาเลทที่วางแล้วเลื่อนเข้าอาคาร
 // ---------- รถยก ----------
 const orM=M(0xe8542a,{roughness:.45,metalness:.15}),dgM=M(0x4b4f56,{roughness:.6,metalness:.3}),lgM=M(0x8f9399,{roughness:.5,metalness:.3}),
  bkM=M(0x1d1f23,{roughness:.55,metalness:.4}),tyF=M(0x141517,{roughness:.95}),rimM=M(0x2b2d31,{metalness:.5,roughness:.5}),rlM=M(0xb01818,{roughness:.4});
 function forklift(){const g=new THREE.Group(),p=(ge,m,x,y,z,rx,ry,rz)=>part(g,ge,m,x,y,z,rx,ry,rz);
  const wF=Cy(.33,.33,.24,18).rotateX(H),wR=Cy(.27,.27,.2,16).rotateX(H),hF=Cy(.17,.17,.25,12).rotateX(H),hR=Cy(.13,.13,.21,12).rotateX(H);
  for(const s of[-1,1]){p(wF,tyF,.35,.33,s*.43);p(hF,rimM,.35,.33,s*.435);p(wR,tyF,-1.0,.27,s*.42);p(hR,rimM,-1.0,.27,s*.425)}       // ล้อยางตัน
  p(Bx(1.5,.45,.86),orM,-.4,.45,0);                                                                                                   // ตัวถังล่าง (ส้ม)
  p(Bx(.5,.62,1.1),orM,-1.22,.62,0);p(Bx(.56,.16,1.12),lgM,-1.2,1.0,0);                                                              // ถ่วงน้ำหนักท้าย (ส้ม) + ฝาบนสีเทา
  p(Bx(1.0,.32,.96),dgM,-.5,.84,0);p(Bx(.62,.06,.96),bkM,.12,.7,0);                                                                 // ฝาครอบแบตเตอรี่ + พื้นวางเท้า
  for(const s of[-1,1])p(Bx(.55,.22,.16),dgM,.33,.72,s*.47);p(Bx(.22,.5,.72),dgM,.38,.98,0);                                       // บังโคลนหน้า + คอนโซล
  p(Cy(.025,.025,.5,8),bkM,.25,1.3,0,0,0,.45);p(new THREE.TorusGeometry(.15,.022,6,18),bkM,.16,1.52,0,H,.5,0);                     // พวงมาลัย
  p(Bx(.46,.12,.5),bkM,-.52,1.06,0);p(Bx(.1,.48,.48),bkM,-.78,1.3,0,0,0,.18);                                                       // เบาะ
  // คนขับ: นั่งเบาะ มือจับพวงมาลัย เท้าวางพื้นรถ — เสื้อกั๊กสะท้อนแสง แถบเทา, กางเกงช่างสีกรม, รองเท้าเซฟตี้, หมวกนิรภัยสีขาว
  {const lg=(a,b,r,m)=>{const A=V(...a),B=V(...b),d=B.clone().sub(A),o=new THREE.Mesh(Cy(r,r*.9,d.length(),10),m);o.position.copy(A).add(B).multiplyScalar(.5);
    o.quaternion.setFromUnitVectors(V(0,1,0),d.normalize());o.castShadow=true;g.add(o)};
   const pnt=M(0x24324f,{roughness:.85}),vst=M(0xc6e02a,{roughness:.6}),rfl=M(0xc9ccd0,{metalness:.4,roughness:.3}),skn=M(0xc98f62,{roughness:.7}),shoe=M(0x1a1b1d,{roughness:.8}),hel=M(0xf4f4f2,{roughness:.35}),sl=M(0x3a4b6e,{roughness:.8});
   p(Bx(.3,.16,.36),pnt,-.5,1.2,0);                                                                                                   // สะโพก
   for(const s of[-1,1]){lg([-.45,1.2,s*.1],[-.02,1.21,s*.11],.075,pnt);lg([-.02,1.21,s*.11],[.08,.8,s*.12],.06,pnt);p(Bx(.24,.08,.11),shoe,.13,.77,s*.12)}   // ขา + รองเท้า
   p(Bx(.24,.5,.38),vst,-.55,1.5,0,0,0,.08);for(const y of[1.38,1.56])p(Bx(.25,.04,.39),rfl,-.55,y,0,0,0,.08);                     // ลำตัว: เสื้อกั๊ก + แถบสะท้อนแสง
   for(const s of[-1,1]){lg([-.54,1.68,s*.22],[-.32,1.43,s*.25],.05,sl);lg([-.32,1.43,s*.25],[.1,1.54,s*.13],.042,sl);p(new THREE.SphereGeometry(.045,8,6),skn,.12,1.55,s*.12)}   // แขนจับพวงมาลัย
   lg([-.55,1.75,0],[-.54,1.82,0],.05,skn);p(new THREE.SphereGeometry(.105,14,10),skn,-.53,1.88,0);                                  // คอ + ศีรษะ
   p(new THREE.SphereGeometry(.125,14,8,0,Math.PI*2,0,Math.PI/2),hel,-.53,1.91,0);p(Cy(.14,.14,.02,16),hel,-.51,1.91,0)}             // หมวกนิรภัย
  for(const s of[-1,1]){p(Bx(.06,1.25,.06),bkM,.36,1.55,s*.46);p(Bx(.07,1.15,.07),dgM,-1.05,1.62,s*.46);p(Bx(.04,.12,.08),rlM,-1.49,.85,s*.45)}  // เสาหลังคา + ไฟท้าย
  p(Bx(1.55,.05,1.0),bkM,-.33,2.2,0);                                                                                                 // หลังคากันของตก
  const bcn=new THREE.MeshStandardMaterial({color:0xff9a1a,emissive:0xff7a00,emissiveIntensity:.2});p(Cy(.07,.08,.12,12),bcn,-1.02,2.29,.38);  // ไฟหมุนสีส้ม
  for(const s of[-1,1]){p(Bx(.08,2.05,.1),bkM,.62,1.305,s*.33);p(Cy(.035,.035,.62,8),lgM,.47,.78,s*.4,0,0,-.9)}                    // เสากระโดงนอก + กระบอกเอียงเสา
  p(Bx(.08,.08,.74),bkM,.62,2.29,0);p(Bx(.08,.1,.74),bkM,.62,.4,0);
  const im=new THREE.Group();g.add(im);for(const s of[-1,1])part(im,Bx(.07,1.95,.08),bkM,.67,1.275,s*.26);part(im,Bx(.07,.08,.6),bkM,.67,2.21,0);   // เสากระโดงใน
  const cg=new THREE.Group();g.add(cg);                                                                                               // ชุดงายก (ขึ้น-ลง)
  part(cg,Bx(.08,.4,.95),bkM,.76,.25,0);for(let i=0;i<5;i++)part(cg,Bx(.03,.95,.03),bkM,.74,.85,-.42+i*.21);part(cg,Bx(.03,.03,.9),bkM,.74,1.32,0);
  for(const s of[-1,1]){part(cg,Bx(.05,.55,.1),bkM,.79,.275,s*.3);part(cg,Bx(1.07,.045,.1),bkM,1.335,.0225,s*.3)}                  // งา 2 ข้าง
  for(const s of[-1,1]){p(Bx(.1,.12,.12),bkM,.42,1.92,s*.46);p(Bx(.02,.09,.09),carLM,.48,1.92,s*.46)}                             // ไฟหน้าบนเสาหลังคา
  headlights(g,[[.52,1.92,.46,.55],[.52,1.92,-.46,.55]],6,1.5,1.0);
  cg.position.y=.15;scene.add(g);return {g,cg,im,bcn}}
 // ---------- รถบรรทุก ----------
 function truck(cab,cargo){const g=new THREE.Group(),p=(ge,m,x,y,z)=>part(g,ge,m,x,y,z);
  p(trG.cargo,M(cargo,{roughness:.5,metalness:.2}),-.88,2.25,0);p(trG.cab,M(cab,{metalness:.5,roughness:.3}),2.9,1.8,0);
  p(trG.ws,trGl,3.78,2.3,0);p(trG.sw,trGl,2.9,2.3,0);p(trG.chs,trD,0,.85,0);
  for(const wx of[-2.6,-1.4,2.9])for(const wz of[-1.05,1.05])p(trG.wh,trT,wx,.5,wz);
  for(const lz of[-.9,.9])p(trG.lp,trL,-3.72,1.3,lz);for(const lz of[-.8,.8])p(trG.lp,carLM,3.76,1.0,lz);headlights(g,[[3.86,1.0,.8,1.0],[3.86,1.0,-.8,1.0]],11,2.6,3.8);
  g.visible=false;scene.add(g);return g}
 // ---------- รถกระบะตอนเดียวติดตู้ของบริษัท (ตามรูปจริง): ตัวรถขาว ตู้ขาวขอบเหลือง สติกเกอร์ชมพู POLIPHARM ----------
 const pkSide=cv(1024,620,(g,w,h)=>{g.fillStyle='#ffffff';g.fillRect(0,0,w,h);
  const pk='#ec7fb3',pk2='#f6b9d4',th='"Leelawadee UI", "Noto Sans Thai", Tahoma, sans-serif';
  g.fillStyle=pk2;g.beginPath();g.moveTo(w*.62,0);g.bezierCurveTo(w*.7,h*.18,w*.9,h*.05,w,h*.22);g.lineTo(w,0);g.closePath();g.fill();                 // คลื่นชมพูมุมขวาบน
  g.fillStyle=pk;g.beginPath();g.moveTo(0,h*.62);g.bezierCurveTo(w*.18,h*.5,w*.3,h*.78,w*.52,h*.66);g.bezierCurveTo(w*.72,h*.55,w*.85,h*.7,w,h*.6);g.lineTo(w,h);g.lineTo(0,h);g.closePath();g.fill();   // คลื่นชมพูล่าง
  g.fillStyle='#d4569a';g.fillRect(0,h*.9,w,h*.1);g.fillStyle='#fff';g.font='600 30px "Segoe UI", Arial, sans-serif';g.textBaseline='middle';
  g.textAlign='left';g.fillText('POLIPHARM CO.,LTD.',24,h*.95);g.textAlign='center';g.fillText('☎ 02 316 9419',w*.52,h*.95);g.textAlign='right';g.fillText('www.polipharm.com',w-24,h*.95);
  g.fillStyle='#4a4a52';g.textAlign='left';g.font=`bold 50px ${th}`;g.fillText('"มีปัญหาเรื่องยา  ปรึกษาเภสัชกร"',30,h*.1);
  g.fillStyle=pk;g.font='bold 34px "Segoe UI", Arial, sans-serif';g.textAlign='right';g.fillText('POLI',w-40,h*.1);g.fillText('PHARM',w-40,h*.17);
  const cloud=(cx,cy,r,txt)=>{g.fillStyle='#fff';g.strokeStyle=pk;g.lineWidth=6;g.beginPath();for(let i=0;i<9;i++){const a=i/9*Math.PI*2;g.moveTo(cx+Math.cos(a)*r*1.25+r*.38,cy+Math.sin(a)*r*.75);g.arc(cx+Math.cos(a)*r*1.25,cy+Math.sin(a)*r*.75,r*.38,0,Math.PI*2)}
   g.stroke();g.fill();g.beginPath();g.ellipse(cx,cy,r*1.3,r*.8,0,0,Math.PI*2);g.fill();for(const [dx,dy,rr] of[[r*.3,r*1.15,9],[r*.5,r*1.45,6]]){g.beginPath();g.arc(cx+dx,cy+dy,rr,0,Math.PI*2);g.fill();g.stroke()}
   g.fillStyle='#d4569a';g.font=`bold 40px ${th}`;g.textAlign='center';g.fillText(txt,cx,cy+2)};
  cloud(w*.2,h*.33,78,'สบายดีไหม');cloud(w*.74,h*.38,78,'สบายดีแล้วจ้า');
  const mon=(cx,cy,s)=>{g.save();g.translate(cx,cy);g.scale(s,s);                                                            // ตัวการ์ตูนน่ารักสีฟ้า
   g.fillStyle='#9fdcf6';for(let i=-2;i<=2;i++){g.beginPath();g.moveTo(i*22-12,-78);g.lineTo(i*22,-104+Math.abs(i)*8);g.lineTo(i*22+12,-78);g.fill()}
   g.fillStyle='#7cc8ee';g.beginPath();g.ellipse(0,0,80,86,0,0,Math.PI*2);g.fill();g.fillStyle='#e6f7fd';g.beginPath();g.ellipse(0,34,48,42,0,0,Math.PI*2);g.fill();
   for(const sx of[-1,1]){g.fillStyle='#fff';g.beginPath();g.ellipse(sx*28,-26,17,19,0,0,Math.PI*2);g.fill();g.fillStyle='#1b2433';g.beginPath();g.arc(sx*28,-23,9,0,Math.PI*2);g.fill()}
   g.fillStyle='#b8324a';g.beginPath();g.ellipse(0,8,30,22,0,0,Math.PI);g.fill();g.fillStyle='#f58aa6';g.beginPath();g.ellipse(0,20,16,9,0,0,Math.PI*2);g.fill();
   g.fillStyle='#7cc8ee';for(const sx of[-1,1]){g.beginPath();g.ellipse(sx*78,24,16,26,sx*.5,0,Math.PI*2);g.fill()}g.restore()};
  mon(w*.42,h*.7,1.05);mon(w*.66,h*.72,.9)});
 const pkBack=cv(512,460,(g,w,h)=>{g.fillStyle='#ffffff';g.fillRect(0,0,w,h);const th='"Leelawadee UI", Tahoma, sans-serif',pk='#ec7fb3';
  g.fillStyle=pk;g.beginPath();g.moveTo(0,h*.78);g.bezierCurveTo(w*.3,h*.68,w*.6,h*.86,w,h*.74);g.lineTo(w,h);g.lineTo(0,h);g.closePath();g.fill();
  g.fillStyle='#4a4a52';g.font=`bold 30px ${th}`;g.textAlign='center';g.textBaseline='middle';g.fillText('มีปัญหาเรื่องยา',w*.27,h*.1);g.fillText('ปรึกษาเภสัชกร',w*.27,h*.19);
  g.fillStyle=pk;g.font='bold 34px "Segoe UI", Arial';g.fillText('POLIPHARM',w*.74,h*.12);g.fillStyle='#4a4a52';g.font='24px "Segoe UI", Arial';g.fillText('☎ 02 316 9419',w*.74,h*.21);
  for(const [x,t] of[[.27,'สบายดีไหม'],[.74,'สบายดีแล้วจ้า']]){g.fillStyle='#fff';g.strokeStyle=pk;g.lineWidth=5;g.beginPath();g.ellipse(w*x,h*.4,w*.2,h*.08,0,0,Math.PI*2);g.fill();g.stroke();g.fillStyle='#d4569a';g.font=`bold 28px ${th}`;g.fillText(t,w*x,h*.4)}
  for(const x of[.27,.74]){g.fillStyle='#7cc8ee';g.beginPath();g.ellipse(w*x,h*.64,52,56,0,0,Math.PI*2);g.fill();g.fillStyle='#fff';for(const sx of[-1,1]){g.beginPath();g.arc(w*x+sx*18,h*.6,11,0,Math.PI*2);g.fill()}
   g.fillStyle='#1b2433';for(const sx of[-1,1]){g.beginPath();g.arc(w*x+sx*18,h*.61,6,0,Math.PI*2);g.fill()}g.fillStyle='#b8324a';g.beginPath();g.ellipse(w*x,h*.67,18,13,0,0,Math.PI);g.fill()}
  g.strokeStyle='#9aa0a8';g.lineWidth=4;g.beginPath();g.moveTo(w/2,0);g.lineTo(w/2,h);g.stroke();                                   // ร่องประตูคู่
  g.fillStyle='#fff';g.font='600 20px "Segoe UI", Arial';g.textAlign='left';g.fillText('POLIPHARM CO.,LTD.',16,h*.94);g.textAlign='right';g.fillText('www.polipharm.com',w-16,h*.94)});
 const pkDoor=cv(256,128,(g,w,h)=>{g.fillStyle='#ffffff';g.fillRect(0,0,w,h);g.fillStyle='#ec7fb3';g.font='bold 40px "Segoe UI", Arial';g.textAlign='center';g.textBaseline='middle';g.fillText('POLI',w/2,h*.33);g.fillText('PHARM',w/2,h*.72)});
 for(const t of[pkSide,pkBack,pkDoor])t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;
 const pkWh=M(0xf4f5f3,{roughness:.35,metalness:.25}),pkBx=M(0xf7f7f5,{roughness:.5}),pkYl=M(0xf2b51c,{roughness:.5}),pkGl=M(0x1c2530,{roughness:.1,metalness:.6}),
  pkBk=M(0x232527,{roughness:.6}),pkTy=M(0x161718,{roughness:.95}),pkRm=M(0xc4c8cc,{metalness:.7,roughness:.3}),pkTl=M(0xd42b2b,{emissive:0x550000}),
  pkSM=new THREE.MeshStandardMaterial({map:pkSide,roughness:.45}),pkBM=new THREE.MeshStandardMaterial({map:pkBack,roughness:.45}),pkDM=new THREE.MeshStandardMaterial({map:pkDoor,roughness:.4});
 function pickup(){const g=new THREE.Group(),p=(ge,m,x,y,z,rx,ry,rz)=>part(g,ge,m,x,y,z,rx,ry,rz);
  const wh=Cy(.36,.36,.26,18).rotateX(H),rim=Cy(.22,.22,.27,12).rotateX(H);
  for(const x of[1.55,-1.45])for(const s of[-1,1]){p(wh,pkTy,x,.36,s*.78);p(rim,pkRm,x,.36,s*.79)}                                // ล้อ
  p(Bx(5.0,.22,1.6),pkBk,-.05,.5,0);                                                                                                // แชสซี
  p(Bx(1.05,.5,1.76),pkWh,2.0,.82,0);p(Bx(.12,.28,.86),pkBk,2.54,.82,0);p(Bx(.1,.16,1.8),pkBk,2.55,.5,0);                            // ฝากระโปรง + กระจังหน้า + กันชน
  p(Bx(1.2,.72,1.76),pkWh,.95,1.0,0);p(Bx(1.0,.62,1.66),pkWh,.85,1.68,0);                                                         // ห้องโดยสาร
  p(Bx(.06,.56,1.5),pkGl,1.42,1.64,0,0,0,.5);for(const s of[-1,1]){p(Bx(.7,.42,.02),pkGl,.88,1.7,s*.835);p(new THREE.PlaneGeometry(.5,.25),pkDM,1.05,1.08,s*.882,0,s>0?0:Math.PI,0)}  // กระจก + โลโก้ประตู
  for(const s of[-1,1]){p(Bx(.08,.17,.34),pkBk,2.53,.92,s*.66);p(Bx(.03,.13,.3),carLM,2.585,.92,s*.66);p(Bx(.1,.08,.12),pkBk,1.25,1.5,s*.93)}                             // ไฟหน้าซ้าย-ขวา + กระจกข้าง
  p(Bx(2.8,1.72,1.9),pkBx,-1.15,1.82,0);                                                                                            // ตู้ทึบ
  for(const s of[-1,1])p(new THREE.PlaneGeometry(2.76,1.68),pkSM,-1.15,1.82,s*.952,0,s>0?0:Math.PI,0);                             // สติกเกอร์ข้างตู้
  p(new THREE.PlaneGeometry(1.86,1.68),pkBM,-2.552,1.82,0,0,-H,0);                                                                  // สติกเกอร์ท้ายตู้
  for(const [y,z] of[[2.69,.9],[2.69,-.9],[.97,.9],[.97,-.9]])p(Bx(2.84,.07,.07),pkYl,-1.15,y,z);for(const x of[-2.56,.26])for(const s of[-1,1])p(Bx(.07,1.76,.07),pkYl,x,1.82,s*.93);   // ขอบตู้สีเหลือง
  p(Bx(.12,.16,1.8),pkBk,-2.6,.6,0);for(const s of[-1,1])p(Bx(.04,.2,.22),pkTl,-2.62,.82,s*.72);                                   // กันชนท้าย + ไฟท้าย
  headlights(g,[[2.66,.92,.66,.75],[2.66,.92,-.66,.75]],9,2.2,2.55);
  g.visible=false;scene.add(g);return g}
 // ---------- เส้นทาง ----------
 const P=(x,z)=>({x,z});
 function Path(x,z){const pts=[P(x,z)],last=()=>pts[pts.length-1],o={pts,
  to(x2,z2){const a=last(),n=Math.max(1,Math.ceil(Math.hypot(x2-a.x,z2-a.z)/.3));for(let i=1;i<=n;i++)pts.push(P(a.x+(x2-a.x)*i/n,a.z+(z2-a.z)*i/n));return o},
  arc(cx,cz,a0,a1){const a=last(),R=Math.hypot(a.x-cx,a.z-cz),n=Math.max(2,Math.ceil(Math.abs(a1-a0)*R/.3));for(let i=1;i<=n;i++){const t=a0+(a1-a0)*i/n;pts.push(P(cx+R*Math.cos(t),cz+R*Math.sin(t)))}return o},
  shift(x2,z2){const a=last(),n=Math.max(2,Math.ceil(Math.hypot(x2-a.x,z2-a.z)/.3));for(let i=1;i<=n;i++){const t=i/n,s=(1-Math.cos(Math.PI*t))/2;pts.push(P(a.x+(x2-a.x)*s,a.z+(z2-a.z)*t))}return o}};return o}
 // ---------- คิวเข้าโซน ----------
 const LOCK={},LQ={};
 const want=(V,n)=>{if(LOCK[n]===V)return true;const q=LQ[n]||(LQ[n]=[]);if(!q.includes(V))q.push(V);if(!LOCK[n]&&q[0]===V){LOCK[n]=V;q.shift();return true}return false};
 const free=(V,n)=>{if(LOCK[n]===V)LOCK[n]=null};
 const unq=(V,n)=>{const q=LQ[n];if(q){const i=q.indexOf(V);if(i>=0)q.splice(i,1)}};
 // จุดที่จะออกจากโซนต้องว่างก่อนจึงขอคิวเข้าโซน (กันรถถือคิวโซนแล้วออกไม่ได้เพราะมีคันจอดรอคิวโซนถัดไปขวาง)
 const laneFree=(V,x,z)=>VEH.every(O=>O===V||O.ghost||Math.abs(O.x-x)>1.6||Math.abs(O.z-z)>7.5);
 // ---------- กรอบรถ (OBB) ----------
 const obb=(V,x,z,h,m,mw=m)=>{const c=Math.cos(h),s=Math.sin(h),o=(V.fx+V.rx)/2;return {x:x+c*o,z:z+s*o,ux:c,uz:s,hl:(V.fx-V.rx)/2+m,hw:V.hw+mw}};   // m = ระยะเผื่อหน้า-หลัง, mw = ด้านข้าง
 const hit=(a,b)=>{const dx=b.x-a.x,dz=b.z-a.z;for(const [ux,uz] of[[a.ux,a.uz],[-a.uz,a.ux],[b.ux,b.uz],[-b.uz,b.ux]]){
  const ra=a.hl*Math.abs(ux*a.ux+uz*a.uz)+a.hw*Math.abs(-ux*a.uz+uz*a.ux),rb=b.hl*Math.abs(ux*b.ux+uz*b.uz)+b.hw*Math.abs(-ux*b.uz+uz*b.ux);
  if(Math.abs(dx*ux+dz*uz)>ra+rb)return false}return true};
 // ---------- ตัวรถ + ตัวรันแผน ----------
 const VEH=[];
 function Veh(kind,g,ext,prog){const V={kind,g,...ext,x:0,z:0,h:0,v:0,cur:null,ghost:false,blk:null,blkT:0,id:VEH.length};V.gen=prog(V);VEH.push(V);return V}
 const go=(path,o={})=>({t:'go',pts:path.pts,...o}),lock=(n,cond)=>({t:'lock',n,cond}),wait=d=>({t:'wait',d}),act=f=>({t:'do',f}),fork=h=>({t:'fork',h}),until=f=>({t:'until',f});
 function poseAt(st,s){const L=st.L,pts=st.pts;s=Math.max(0,Math.min(st.len,s));let i=st.i;while(i>0&&L[i]>s)i--;while(i<L.length-2&&L[i+1]<s)i++;st.i=i;
  const a=pts[i],b=pts[i+1],t=L[i+1]>L[i]?(s-L[i])/(L[i+1]-L[i]):0;return P(a.x+(b.x-a.x)*t,a.z+(b.z-a.z)*t)}
 function headAt(st,s){const w=Math.min(.7,st.len),s0=Math.max(0,Math.min(st.len-w,s-w/2)),a=poseAt(st,s0),b=poseAt(st,s0+w);let h=Math.atan2(b.z-a.z,b.x-a.x);if(st.rev)h+=Math.PI;return h}   // ทิศรถจากเส้นทางช่วง ±0.35 ม. (ชิดปลายทางก็ยังได้ทิศถูก)
 function setPose(V){V.g.position.set(V.x,Y0,V.z);V.g.rotation.y=-V.h;V.g.userData.veh=1}
 function step(V,dt){
  if(!V.cur){const n=V.gen.next();if(n.done)return;const st=V.cur=n.value;
   if(st.t==='go'){st.L=[0];for(let i=1;i<st.pts.length;i++)st.L.push(st.L[i-1]+Math.hypot(st.pts[i].x-st.pts[i-1].x,st.pts[i].z-st.pts[i-1].z));st.len=st.L[st.L.length-1];st.s=0;st.i=0}
   if(st.t==='wait')st.left=st.d}
  const st=V.cur;
  if(st.t==='do'){st.f();V.cur=null;return}
  if(st.t==='wait'){V.v=0;if((st.left-=dt)<=0)V.cur=null;return}
  if(st.t==='until'){V.v=0;if(st.f())V.cur=null;return}
  if(st.t==='lock'){V.v=0;if(LOCK[st.n]!==V&&st.cond&&!st.cond()){unq(V,st.n);return}if(want(V,st.n))V.cur=null;return}
  if(st.t==='fork'){V.v=0;const c=V.cg.position,d=st.h-c.y,sp=.45*dt;c.y=Math.abs(d)<=sp?st.h:c.y+Math.sign(d)*sp;V.im.position.y=Math.max(0,c.y-1.0);if(c.y===st.h)V.cur=null;return}
  // go
  if(st.acq&&LOCK[st.acq]!==V&&st.cond&&!st.cond()){unq(V,st.acq);V.v=0;return}
  if(st.acq&&!want(V,st.acq)){V.v=0;return}
  const vmax=Math.min(st.v,Math.sqrt(2*V.dec*Math.max(0,st.len-st.s))+.25);
  const look=.6+V.v*V.v/(2*V.dec)+V.v*.4,sl=st.s+look,pa=poseAt(st,sl),ha=headAt(st,sl),A=obb(V,pa.x,pa.z,ha,.35,.12);
  let blk=null;for(const O of VEH){if(O===V||O.ghost)continue;if(hit(A,obb(O,O.x,O.z,O.h,.35,.12))){blk=O;break}}
  V.blk=blk;V.blkT=blk?V.blkT+dt:0;
  // กันค้างถาวร: รถโรงงานถูกรถสัญจรที่จอดนิ่งขวางนานเกิน 12 วิ (รอกันทั้งคู่) → ซ่อนรถสัญจรคันนั้น แล้วให้กลับมาใหม่ที่ต้นถนน
  if(blk&&blk.kind==='thru'&&V.kind!=='thru'&&V.blkT>12&&(blk.v||0)<.05){blk.ghost=true;blk.g.visible=false;blk.v=0;blk.left=3+Math.random()*10;V.blk=null;V.blkT=0}
  if(blk)V.v=0;else V.v=V.v<vmax?Math.min(vmax,V.v+V.acc*dt):Math.max(vmax,V.v-V.dec*dt);
  st.s=Math.min(st.len,st.s+V.v*dt);const p=poseAt(st,st.s);V.x=p.x;V.z=p.z;V.h=headAt(st,st.s);setPose(V);
  if(st.s>=st.len-1e-6){if(st.rel)free(V,st.rel);V.cur=null}}
 // ---------- เดินทางตามเลน (ผ่านโซนต้องได้คิว) ----------
 function* travel(V,dir,z1,v){const x=dir<0?LN:LS;let z=V.z;
  for(const r of dir<0?[R1,R2]:[R2,R1]){
   if(dir<0&&z>r.hi&&z1<r.lo){if(z>r.hi+4)yield go(Path(V.x,V.z).to(x,r.hi+4),{v});yield go(Path(V.x,V.z).to(x,r.lo-4),{v,acq:r.name,rel:r.name,cond:()=>laneFree(V,x,r.lo-4)});z=r.lo-4}
   if(dir>0&&z<r.lo&&z1>r.hi){if(z<r.lo-4)yield go(Path(V.x,V.z).to(x,r.lo-4),{v});yield go(Path(V.x,V.z).to(x,r.hi+4),{v,acq:r.name,rel:r.name,cond:()=>laneFree(V,x,r.hi+4)});z=r.hi+4}}
  if(Math.abs(V.z-z1)>.01)yield go(Path(V.x,V.z).to(x,z1),{v})}
 // ---------- ประตูม้วน ----------
 const door=(r,o)=>act(()=>{r.door.n+=o?1:-1});
 // ---------- แผนรถยก ----------
 function* forkWH(V){                                                                                 // ตักพาเลทที่ลานโหลดโกดัง ใช้ช่องเทียบท่าเดียวกับรถ (เริ่มที่จุดรอ LN, YH+4 หันขึ้นเหนือ)
  yield* takeBay(V,()=>laneFree(V,LS,YH+4));                                                          // จองช่องว่าง + คิวลาน (ถือไว้จนออกจากลาน)
  const XA=LN-3,xd=xWH+1.35,z=BAYZ[V.bay],R=LS-XA,w=WHP[V.bay];
  yield go(Path(V.x,V.z).to(LN,z+3),{v:3});
  yield go(Path(V.x,V.z).arc(XA,z+3,0,-H).to(xd+2,z),{v:1.8});
  yield until(()=>w.g&&w.g.scale.x>=1);yield fork(topWH-Y0+.03);
  yield go(Path(V.x,V.z).to(xd,z),{v:.5});
  yield act(()=>{V.cg.attach(w.g);V.load=w.g;w.g=null;w.t=8});yield fork(topWH-Y0+.13);
  yield go(Path(V.x,V.z).to(xd+2,z),{v:.5,rev:true});yield fork(.2);
  yield go(Path(V.x,V.z).to(XA,z),{v:1.6,rev:true});
  yield go(Path(V.x,V.z).arc(XA,z-R,H,0),{v:1.4,rev:true});
  yield act(()=>{BAY[V.bay]=null;V.bay=-1});
  yield go(Path(V.x,V.z).to(LS,YH+4),{v:3,rel:'YARD'})}
 function* forkP(V,r){                                                                                 // ส่งพาเลทที่ลานโหลดเฟส (เริ่มที่จุดรอ LS, r.lo-4 หันลงใต้)
  const d=r.d,xd=r.fx+1.02,xa=LS-4;
  yield go(Path(V.x,V.z).to(LS,d-4),{v:3,acq:r.name,cond:()=>laneFree(V,LN,r.lo-4)});
  yield go(Path(V.x,V.z).arc(xa,d-4,0,H),{v:1.5});
  yield door(r,1);yield until(()=>r.door.k>=1);yield fork(r.top-Y0+.13);
  yield go(Path(V.x,V.z).to(xd,d),{v:.5});
  yield fork(r.top-Y0+.03);yield act(()=>{if(V.load){scene.attach(V.load);V.load.position.y=r.top;SLIDE.push({g:V.load,t:4.5,dx:Math.cos(V.h)*.55,dz:Math.sin(V.h)*.55});V.load=null}});
  yield fork(r.top-Y0-.03);
  yield go(Path(V.x,V.z).to(xa,d),{v:.5,rev:true});yield door(r,0);yield fork(.15);
  yield go(Path(V.x,V.z).arc(xa,d+1,-H,0),{v:.8,rev:true});
  yield go(Path(V.x,V.z).to(LN,r.lo-4),{v:3,rel:r.name})}
 function forkProg(r,first){return function*(V){
  if(first==='P'){yield* travel(V,1,r.lo-4,3.2);yield* forkP(V,r)}
  while(true){yield* travel(V,-1,YH+4,3.2);yield* forkWH(V);yield* travel(V,1,r.lo-4,3.2);yield* forkP(V,r)}}}
 // ---------- แผนรถบรรทุก ----------
 const ZE=MRZ-2,ZG=TOTAL+14;                                                                            // เลนขาเข้า/ออกบนถนนหน้าโรงงาน, จุดเลี้ยวที่ประตู
 // ---------- เทียบท่าลานโหลดโกดัง 2 ช่อง: จอดรับสินค้าพร้อมกันได้ 2 คัน แต่ถอยเข้า/ออกได้ทีละคัน (คิว 'YARD' เฉพาะตอนเคลื่อนที่)
 function* takeBay(V,cond){                                                                             // ได้คิวลาน + จองช่องว่าง (ถ้าเต็มให้ปล่อยคิวแล้วรอ)
  while(true){yield until(()=>BAY.some(o=>!o));yield lock('YARD',cond);const b=BAY.findIndex(o=>!o);if(b>=0){BAY[b]=V;V.bay=b;return}free(V,'YARD')}}
 function* dockWH(V,fromS){                                                                             // fromS: มาจากเลนขาออก (LS) หันลงใต้ (รถกระบะจากที่จอด) / ไม่ใช่: มาจากเลน LN หันขึ้นเหนือ
  const z=BAYZ[V.bay],xe=xWH+.1-V.rx;                                                                    // ท้ายรถห่างขอบแท่น 10 ซม.
  if(fromS){const xa=xe+1,R=LS-xa,zs=z+R;yield go(Path(V.x,V.z).to(LS,zs),{v:3});yield go(Path(V.x,V.z).arc(xa,zs,0,-H),{v:1.5,rev:true})}
  else{const xa=xe+1,R=LN-xa,zs=z-R;yield go(Path(V.x,V.z).to(LN,zs),{v:4});yield go(Path(V.x,V.z).arc(xa,zs,0,H),{v:1.6,rev:true})}
  yield go(Path(V.x,V.z).to(xe,z),{v:.6,rev:true});
  yield act(()=>free(V,'YARD'));                                                                        // ถอยเทียบเสร็จ → คันอื่นเข้าช่องที่เหลือได้
  yield wait(V.dwell);                                                                                   // เวลาขนสินค้าตามขนาดรถ
  yield lock('YARD',()=>laneFree(V,LS,YH+4));
  yield go(Path(V.x,V.z).to(LS-4,z).arc(LS-4,z+4,-H,0),{v:2.2});
  yield act(()=>{BAY[V.bay]=null;V.bay=-1});
  yield go(Path(V.x,V.z).to(LS,YH+4),{v:4,rel:'YARD'})}
 function* truckWH(V){yield* takeBay(V);yield* dockWH(V,false)}                                        // รถหกล้อ: จากจุดรอ LN, YH+4
 function* truckP(V,r){                                                                                // ถอยเทียบท่าลานโหลดเฟส (ท้ายรถชิดยางกันชน) (เริ่มที่จุดรอ LN, r.hi+4)
  const d=r.d,xe=r.fx+.25+3.75,Rr=3.5;
  yield go(Path(V.x,V.z).to(LN,d+10),{v:3.5,acq:r.name});
  yield go(Path(V.x,V.z).shift(xe+Rr,d-Rr),{v:2});
  yield door(r,1);yield go(Path(V.x,V.z).arc(xe,d-Rr,0,H),{v:1.2,rev:true});
  yield wait(15);yield door(r,0);
  yield go(Path(V.x,V.z).arc(xe,d+(LS-xe),-H,0),{v:1.8});
  yield go(Path(V.x,V.z).to(LS,r.hi+4),{v:4,rel:r.name})}
 function* gateIn(V){                                                                                  // เข้าประตูหน้า (จากถนนด้านหน้า) ถึงจุด LN, ZG-12
  yield until(()=>{if(!VEH.every(O=>O===V||O.ghost||Math.hypot(O.x+230,O.z-ZE)>25))return false;          // รอจุดเริ่มว่าง แล้วปล่อยรถทันทีในขั้นเดียวกัน (กันปล่อยพร้อมกัน 2 คัน)
   V.x=-230;V.z=ZE;V.h=0;V.ghost=false;V.g.visible=true;setPose(V);return true});
  yield go(Path(V.x,V.z).to(LN-16,ZE),{v:9});                                                        // รอคิวเลี้ยวเข้าประตู (เลี้ยวเข้า-ออกได้ทีละคัน)
  yield go(Path(V.x,V.z).to(LN-6,ZE).arc(LN-6,ZE-6,H,0).to(LN,ZG),{v:3.5,acq:'GATE',cond:()=>turnInClear(V)});   // เลี้ยวตัดเลนมอเตอร์ไซค์ → รอเลนว่างก่อน
  yield go(Path(V.x,V.z).to(LN,ZG-12),{v:5,rel:'GATE'})}
 function* gateOut(V,idle){                                                                             // จากเลนขาออก → ออกประตูหน้า → ไปส่งของข้างนอก (ซ่อนรถ) idle วินาที
  yield* travel(V,1,ZG-12,5);
  yield go(Path(V.x,V.z).to(LS,ZE-6).arc(LS+6,ZE-6,Math.PI,H),{v:3.5,acq:'GATE',cond:()=>turnOutClear(V)});   // ตัดเลนมอเตอร์ไซค์ + เข้าเลนฝั่งโรงงาน → รอว่างก่อน
  yield go(Path(V.x,V.z).to(LS+20,ZE),{v:6,rel:'GATE'});
  yield go(Path(V.x,V.z).to(250,ZE),{v:9});
  yield act(()=>{V.ghost=true;V.g.visible=false});yield wait(idle[0]+Math.random()*(idle[1]-idle[0]))}
 function truckProg(seq,delay,idle=[20,45]){return function*(V){let k=0;yield wait(delay);
  while(true){const tg=seq[k++%seq.length];yield* gateIn(V);
   if(tg==='WH'){yield* travel(V,-1,YH+4,5);yield* truckWH(V)}else{yield* travel(V,-1,R2.hi+4,5);yield* truckP(V,R2)}
   yield* gateOut(V,idle)}}}
 // ---------- รถกระบะบริษัท: จอดรอเรียงคิวบนถนนข้างโกดัง เลนฝั่งตะวันออก หันหน้าไปทางป้อม รปภ. (ทิศใต้) ห่างกัน 3 ม.
 //  คันหน้าสุดของคิวออกก่อน (เมื่อลานโหลดมีช่องว่าง) → วิ่งตรงเลยลานโหลดแล้วถอยโค้งเข้าเทียบช่องจอด รับสินค้า → ออกประตูหน้าไปส่ง
 //  → กลับเข้ามาทางเลนฝั่งโกดัง (ผ่านข้างแถวจอด) → กลับรถ 3 จังหวะเลยแถวจอดไปทางเหนือ → วิ่งลงมาจอดต่อท้ายคิว
 //  คันในคิวขยับตามขึ้นมาเองเมื่อคันหน้าออกไป | คิว: ลานโกดัง 'YARD', จุดกลับรถ 'KT' (ทีละคัน)
 const PKL=5.32,SPOTZ=[0,1,2,3].map(i=>gz0-12-i*(PKL+3)),PQ=[];                                       // ช่องจอด (z) เรียงจากใกล้ลานโหลด
 function* pickupReturn(V){                                                                             // จาก LN, YH+4 (หันขึ้นเหนือ) → กลับรถ → เข้าคิว
  yield go(Path(V.x,V.z).to(LN,SPOTZ[0]+2.5),{v:4,acq:'YARD',rel:'YARD'});                             // ผ่านเขตลานโหลด (ถือคิวลานชั่วคราว)
  const zk=SPOTZ[2]-9.5;                                                                                // จุดกลับรถ เลยแถวจอดไปทางเหนือ
  yield go(Path(V.x,V.z).to(LN,zk+8),{v:4});
  yield go(Path(V.x,V.z).to(LN,zk).arc(LN+2.2,zk,Math.PI,1.5*Math.PI),{v:2,acq:'KT'});                 // จังหวะ 1: เดินหน้าเลี้ยวขวา
  yield go(Path(V.x,V.z).arc(V.x,V.z-2.2,H,Math.PI),{v:1.2,rev:true});                                // จังหวะ 2: ถอยเลี้ยว หันหัวลงใต้
  yield act(()=>PQ.push(V));
  yield go(Path(V.x,V.z).shift(LS,zk+6),{v:2,rel:'KT'})}                                              // จังหวะ 3: เดินหน้าเข้าเลนฝั่งจอด
 function pickupProg(delay){return function*(V){yield wait(delay);
  while(true){
   while(true){const i=PQ.indexOf(V);                                                                 // ขยับตามคิวให้ถึงช่องของตัวเอง
    if(Math.abs(V.z-SPOTZ[i])>.05||Math.abs(V.x-LS)>.05){yield go(Path(V.x,V.z).to(LS,SPOTZ[i]),{v:2.5});continue}
    if(i===0)break;yield until(()=>PQ.indexOf(V)!==i)}
   yield wait(4+Math.random()*6);
   yield* takeBay(V);yield act(()=>PQ.splice(PQ.indexOf(V),1));                                        // ได้คิวลาน + ช่องว่าง → ออกจากคิวจอด (คันหลังขยับตาม)
   yield* dockWH(V,true);
   yield* gateOut(V,[50,110]);
   yield* gateIn(V);yield* travel(V,-1,YH+4,5);
   yield* pickupReturn(V)}}}
 // ---------- สร้างรถ ----------
 const FX={fx:1.9,rx:-1.5,hw:.56,acc:1.2,dec:2.5},TX={fx:3.8,rx:-3.75,hw:1.25,acc:1.0,dec:2.5,dwell:30},PX={fx:2.68,rx:-2.64,hw:.96,acc:1.3,dec:2.8,dwell:15};   // dwell = เวลาขนสินค้า (วินาที) ตามขนาดรถ
 [[R1,LN,YH+30,-H,'WH'],[R2,LS,YH+20,H,'P']].forEach(([r,x,z,h,first])=>{const f=forklift(),V=Veh('fork',f.g,FX,forkProg(r,first));Object.assign(V,{cg:f.cg,im:f.im,bcn:f.bcn,x,z,h});setPose(V)});
 [[0x2f6b4a,0xdcdfe3,['WH'],2],[0x1f4fa8,0xf3f3f1,['WH'],38]].forEach(([c1,c2,seq,dl])=>{const V=Veh('truck',truck(c1,c2),TX,truckProg(seq,dl));V.ghost=true});
 [0,1,2].forEach(i=>{const V=Veh('truck',pickup(),PX,pickupProg(6));V.sub='pickup';PQ.push(V);Object.assign(V,{x:LS,z:SPOTZ[i],h:H});V.g.visible=true;setPose(V)});   // รถกระบะบริษัท 3 คัน เริ่มจอดเรียงคิวที่ถนนข้างโกดัง หันหน้าไปทางป้อม รปภ.
 // ---------- รถสัญจรบนถนนหลักหน้าโรงงาน: เก๋ง SUV กระบะ สองแถว ตู้ รถเมล์ หกล้อ รถน้ำมัน มอเตอร์ไซค์ ----------
 //  วิ่งชิดซ้าย 2 ทิศ: เลนฝั่งโรงงาน (ZE, เลนเดียวกับรถบรรทุกเข้า-ออกโรงงาน) ไป +X · เลนฝั่งตรงข้าม (ZO) ไป -X ; มอเตอร์ไซค์ชิดขอบซ้ายของเลน
 //  อยู่ในรายการ VEH ด้วย → รถบรรทุก/รถกระบะของโรงงานเห็นและหยุดรอได้ ; ตัวเองขับตามคันหน้าตามระยะเบรก (ชะลอนุ่ม ไม่หยุดกระชาก)
 //  เลนฝั่งโรงงาน: รอที่เส้นหยุดก่อนทางม้าลายขณะรถบรรทุกเลี้ยวออกจากประตู ; วิ่งสุดถนน (±XEND) แล้วซ่อน → รอสุ่ม → เริ่มใหม่ที่ต้นถนน
 //  เส้นทาง: ต้นถนนฝั่งตะวันตก (XW) → หน้าโรงงาน → โค้งเข้าหาภูเขา → ลอดอุโมงค์ (หายเข้าไปในอุโมงค์) ; ขากลับวิ่งออกจากอุโมงค์ย้อนทางเดิม
 //  แต่ละเลนเก็บเป็นระยะทาง s ตามแนวเลน (ln.o = ระยะเยื้องจากกึ่งกลางถนน ไปทางขวาของทิศ +X = +Z บนช่วงตรง)
 const ZO=MRZ+2,XW=-2100,XSTOP=ZBX-ZBW/2-ZBS;                                                          // XSTOP = เส้นหยุดเลนฝั่งโรงงาน
 const LANE=o=>{const L1=TUN.XC-XW,Rr=TUN.RC-o,L2=Rr*Math.PI/2,L3=TUN.ZE-8-TUN.Z0;return {o,L1,R:Rr,L2,L3,L:L1+L2+L3}};
 const lanePose=Q=>{const n=Q.ln,s=Q.s;let x,z,h;
  if(s<n.L1){x=XW+s;z=MRZ+n.o;h=0}else if(s<n.L1+n.L2){const t=(s-n.L1)/n.R;x=TUN.XC+n.R*Math.sin(t);z=MRZ+TUN.RC-n.R*Math.cos(t);h=t}
  else{x=TUN.XS-n.o;z=TUN.Z0+(s-n.L1-n.L2);h=H}
  Q.x=x;Q.z=z;Q.h=Q.dir>0?h:h+Math.PI};
 const sirR=new THREE.MeshBasicMaterial({color:0xff2020}),sirB=new THREE.MeshBasicMaterial({color:0x2060ff});   // ไฟไซเรน (กะพริบใน thru)                                                          // XSTOP = เส้นหยุดเลนฝั่งโรงงาน
 const mt=(c,o={})=>M(c,Object.assign({metalness:.45,roughness:.32},o)),tyR=M(0x16181b,{roughness:.85});
 const pt=(g,ge,m,x,y,z,sh=false,rz=0)=>{const o=new THREE.Mesh(ge,m);o.position.set(x,y,z);o.rotation.z=rz;o.castShadow=sh;o.receiveShadow=false;g.add(o);return o};
 const WHG={};const wheelG=(r,w)=>WHG[r+'|'+w]||(WHG[r+'|'+w]=Cy(r,r,w,14).rotateX(H));
 const wheels=(g,xs,zs,r=.34,w=.24)=>{for(const x of xs)for(const z of zs)pt(g,wheelG(r,w),tyR,x,r,z)};
 const lamps=(g,xf,xr,y,z,len=12,wid=2.6)=>{for(const s of[-1,1]){pt(g,Bx(.05,.14,.3),carLM,xf,y,s*z);pt(g,Bx(.05,.14,.3),tlM,xr,y,s*z)}headlights(g,[[xf+.08,y,z,.9],[xf+.08,y,-z,.9]],len,wid,xf)};
 const MK={
  sedan(c){const g=new THREE.Group(),b=mt(c);pt(g,Bx(4.5,.62,1.76),b,0,.62,0,true);pt(g,Bx(2.3,.52,1.6),glM,-.25,1.19,0);pt(g,Bx(1.9,.07,1.58),b,-.3,1.48,0);pt(g,Bx(.07,.5,1.62),b,-.25,1.19,0);
   wheels(g,[1.42,-1.38],[-.8,.8]);lamps(g,2.25,-2.25,.75,.62);return [g,{fx:2.25,rx:-2.25,hw:.88}]},
  suv(c){const g=new THREE.Group(),b=mt(c);pt(g,Bx(4.7,.85,1.86),b,0,.78,0,true);pt(g,Bx(3.0,.6,1.72),glM,-.35,1.5,0);pt(g,Bx(2.9,.08,1.74),b,-.35,1.84,0);
   for(const s of[-1,1])pt(g,Bx(2.4,.05,.05),blkM2,-.4,1.92,s*.72);wheels(g,[1.5,-1.45],[-.82,.82],.38,.26);lamps(g,2.35,-2.35,.95,.65);return [g,{fx:2.35,rx:-2.35,hw:.93}]},
  pickup(c,roof){const g=new THREE.Group(),b=mt(c);pt(g,Bx(5.3,.7,1.8),b,0,.75,0,true);pt(g,Bx(1.6,.55,1.66),glM,.7,1.38,0);pt(g,Bx(1.5,.07,1.68),b,.62,1.68,0);
   for(const s of[-1,1])pt(g,Bx(2.3,.45,.06),b,-1.45,1.32,s*.87);pt(g,Bx(.06,.45,1.8),b,-2.62,1.32,0);pt(g,Bx(.06,.5,1.8),b,-.27,1.35,0);
   if(roof){pt(g,Bx(2.55,.08,1.92),M(roof,{roughness:.5}),-1.45,2.36,0,true);for(const x of[-.35,-2.55])for(const s of[-1,1])pt(g,Cy(.03,.03,.82,6),chM2,x,1.95,s*.88);   // สองแถว: หลังคา + เสา + ราวข้าง
    for(const s of[-1,1])pt(g,Bx(2.2,.04,.04),chM2,-1.45,1.9,s*.9);pt(g,Bx(.45,.05,.6),chM2,-2.85,.55,0)}
   wheels(g,[1.65,-1.6],[-.82,.82],.36,.25);lamps(g,2.65,-2.65,.85,.66);return [g,{fx:2.65,rx:-2.65,hw:.94}]},
  van(c){const g=new THREE.Group(),b=mt(c);pt(g,Bx(5.3,1.55,1.9),b,0,1.13,0,true);pt(g,Bx(4.4,.55,1.92),glM,-.35,1.55,0);pt(g,Bx(.05,.62,1.7),glM,2.66,1.52,0);
   wheels(g,[1.75,-1.7],[-.83,.83],.36,.25);lamps(g,2.65,-2.65,.8,.7);return [g,{fx:2.65,rx:-2.65,hw:.95}]},
  bus(c,acc){const g=new THREE.Group(),b=mt(c,{metalness:.25,roughness:.45});pt(g,Bx(11,2.55,2.5),b,0,1.68,0,true);pt(g,Bx(9.6,.95,2.52),glM,-.4,2.2,0);pt(g,Bx(.05,1.25,2.2),glM,5.51,1.98,0);
   pt(g,Bx(11.02,.28,2.52),M(acc,{roughness:.5}),0,1.15,0);pt(g,Bx(11.02,.12,2.52),M(acc,{roughness:.5}),0,2.85,0);pt(g,Bx(1.1,1.85,.03),glM,4.3,1.45,-1.26);   // แถบสี + ประตูซ้าย (ฝั่ง -Z)
   wheels(g,[3.6,-3.3],[-1.05,1.05],.5,.32);lamps(g,5.5,-5.5,1.0,.95,14,3);return [g,{fx:5.5,rx:-5.5,hw:1.27}]},
  truck(c1,c2){const g=truck(c1,c2);g.visible=true;return [g,{fx:3.8,rx:-3.75,hw:1.25}]},
  tanker(c){const g=new THREE.Group();pt(g,trG.chs,trD,0,.85,0);pt(g,trG.cab,mt(c),2.9,1.8,0,true);pt(g,trG.ws,trGl,3.78,2.3,0);pt(g,trG.sw,trGl,2.9,2.3,0);
   const tk=M(0xd9dde2,{metalness:.75,roughness:.28});pt(g,Cy(1.05,1.05,5.5,20).rotateZ(H),tk,-1.0,2.05,0,true);for(const x of[-3.75,1.75])pt(g,new THREE.SphereGeometry(1.05,16,10).scale(.18,1,1),tk,x,2.05,0);
   pt(g,Cy(1.07,1.07,.35,20).rotateZ(H),M(0xd6262b,{roughness:.5}),-1.0,2.05,0);pt(g,Bx(4.6,.1,.5),M(0x8d9299,{metalness:.6}),-1.0,3.12,0);   // แถบแดง + ทางเดินบนถัง
   for(const wx of[-2.6,-1.4,2.9])for(const wz of[-1.05,1.05])pt(g,trG.wh,trT,wx,.5,wz);for(const lz of[-.9,.9])pt(g,trG.lp,trL,-3.72,1.3,lz);
   for(const lz of[-.8,.8])pt(g,trG.lp,carLM,3.76,1.0,lz);headlights(g,[[3.86,1.0,.8,1.0],[3.86,1.0,-.8,1.0]],11,2.6,3.8);return [g,{fx:3.8,rx:-3.75,hw:1.25}]},
  fire(){const g=new THREE.Group(),rd=mt(0xc8161d,{metalness:.35,roughness:.4}),wt=M(0xf4f4f2,{roughness:.5}),sl=M(0xc9ced4,{metalness:.7,roughness:.3});   // รถดับเพลิง: ห้องโดยสารแดง + ตัวถังเก็บอุปกรณ์ + บันไดบนหลังคา + ไฟไซเรน
   pt(g,Bx(8.4,.35,2.2),M(0x2a2d31,{roughness:.7}),0,.8,0);pt(g,Bx(2.3,2.3,2.45),rd,3.0,2.05,0,true);pt(g,Bx(.05,1.0,2.2),glM,4.16,2.45,0);pt(g,Bx(1.4,.8,2.47),glM,3.0,2.5,0);
   pt(g,Bx(5.6,2.2,2.5),rd,-1.25,2.05,0,true);for(const s of[-1,1]){pt(g,Bx(8.2,.22,.02),wt,-.1,1.35,s*1.26);for(const x of[-3.2,-1.9,-.6,.7])pt(g,Bx(1.15,1.3,.02),sl,x,2.2,s*1.26)}   // แถบขาว + ประตูช่องเก็บของ
   for(const s of[-1,1])pt(g,Bx(6.4,.08,.08),sl,-.9,3.45,s*.45);for(let x=-3.9;x<=2.2;x+=.45)pt(g,Bx(.05,.06,.9),sl,x,3.45,0);   // บันได
   pt(g,Bx(.45,.18,1.7),M(0x333333),3.0,3.3,0);for(const s of[-1,1])pt(g,Bx(.4,.16,.7),s<0?sirR:sirB,3.0,3.42,s*.45);   // แผงไฟไซเรน
   for(const wx of[2.9,-1.6,-2.9])for(const wz of[-1.05,1.05])pt(g,trG.wh,trT,wx,.5,wz);for(const lz of[-.9,.9])pt(g,trG.lp,trL,-4.12,1.2,lz);
   for(const lz of[-.85,.85])pt(g,trG.lp,carLM,4.17,1.15,lz);headlights(g,[[4.25,1.15,.85,1.0],[4.25,1.15,-.85,1.0]],12,2.6,4.2);return [g,{fx:4.2,rx:-4.2,hw:1.25,siren:true}]},
  police(){const [g,e]=MK.sedan(0xf4f4f2),bl=M(0x1d2f6b,{roughness:.5});for(const s of[-1,1]){pt(g,Bx(4.3,.22,.02),bl,0,.75,s*.89);pt(g,Bx(1.0,.4,.02),bl,-.25,1.0,s*.89)}   // รถตำรวจ: ขาว แถบน้ำเงิน + ไฟไซเรนแดง-น้ำเงินบนหลังคา
   pt(g,Bx(.3,.12,1.3),M(0x222222),-.3,1.56,0);for(const s of[-1,1])pt(g,Bx(.28,.14,.55),s<0?sirR:sirB,-.3,1.64,s*.36);return [g,{...e,siren:true}]},
  moto(c,shirt,helm){const g=new THREE.Group();for(const x of[.62,-.62])pt(g,wheelG(.3,.1),tyR,x,.3,0);
   pt(g,Bx(1.05,.3,.28),mt(c),.05,.6,0,true);pt(g,Bx(.62,.1,.3),blkM2,-.22,.82,0);pt(g,Bx(.05,.05,.66),chM2,.48,1.02,0);pt(g,Bx(.08,.34,.08),blkM2,.5,.82,0,false,-.35);
   pt(g,Bx(.42,.15,.3),M(0x2a3346,{roughness:.8}),-.05,.86,0);for(const s of[-1,1])pt(g,Bx(.14,.42,.1),M(0x2a3346,{roughness:.8}),.18,.62,s*.17);   // คนขี่: ขา
   pt(g,Bx(.26,.56,.38),M(shirt,{roughness:.7}),-.18,1.2,0,true,-.25);for(const s of[-1,1])pt(g,Bx(.5,.09,.09),M(shirt,{roughness:.7}),.16,1.22,s*.24,false,-.5);   // ลำตัว + แขน
   pt(g,new THREE.SphereGeometry(.15,12,9),M(helm,{roughness:.3,metalness:.2}),-.08,1.62,0,true);
   pt(g,Bx(.05,.1,.12),carLM,.58,.95,0);pt(g,Bx(.05,.08,.14),tlM,-.55,.9,0);headlights(g,[[.62,.95,.02,.5]],7,1.3,.6);return [g,{fx:.95,rx:-.95,hw:.38}]}};
 const blkM2=M(0x1a1d22,{roughness:.6}),chM2=M(0xd9dde2,{metalness:.6,roughness:.3});
 // ชนิด, สีตัวรถ (+ สีรอง), ความเร็วที่ต้องการ (ม./วิ.) — เลนฝั่งโรงงาน (+X) / ฝั่งตรงข้าม (-X) / มอเตอร์ไซค์
 const FLEET={E:[['sedan',[0xf2f2f0],13],['suv',[0x1d1f24],12.5],['pickup',[0xb8bcc2],12],['bus',[0xf4f4f2,0x1f5fb8],9],['truck',[0x2f6b4a,0xe9e6df],8.5],
   ['pickup',[0x2f6fd0,0xd6262b],10.5],['sedan',[0xb3242b],13.5],['van',[0xf0f0ee],11.5],['police',[],14],['sedan',[0x6b7079],13],['suv',[0x8a1c22],12.5],
   ['pickup',[0x1d1f24],12],['tanker',[0xe9e9e6],8.5],['sedan',[0x2f6fd0],13.5],['van',[0xf4f4f2],11.5],['fire',[],11],['sedan',[0xe8e2d0],13],['suv',[0xb8bcc2],12.5]],
  W:[['sedan',[0xc2c6cc],13],['pickup',[0xf3f3f1],12],['tanker',[0xe9e9e6],8.5],['van',[0x7d838b],11.5],['sedan',[0x1f3f8a],13.5],['suv',[0xf4f4f2],12.5],
   ['truck',[0xe36a1e,0x2f63a8],8.5],['pickup',[0xc9262b,0x1d3f8f],10.5],['fire',[],11],['sedan',[0x1d1f24],13.5],['suv',[0x2f4f3a],12.5],['bus',[0xf2c218,0x1d3f8f],9],
   ['pickup',[0xc2c6cc],12],['police',[],14],['sedan',[0xd6262b],13],['van',[0xf0f0ee],11.5],['truck',[0x1f4fa8,0xf3f3f1],8.5],['sedan',[0xf4f4f2],13]],
  M:[[0x1f1f22,0xf2f2f0,0xd6262b],[0xc9262b,0x2f6fd0,0xf2f2f0],[0x2b4f9e,0x3a3a3a,0x1d1f24],[0xf4f4f2,0x7a9e3a,0xf2c218],[0x1d1f24,0xe36a1e,0x2f6fd0],[0x8a9099,0xf4f4f2,0x1d1f24],
   [0xf2c218,0x1d1f24,0xf4f4f2],[0x2f6b4a,0xd6262b,0x1d1f24],[0xd6262b,0xf4f4f2,0x2f6fd0],[0x3a3a3a,0x2f6fd0,0xf2f2f0]]};
 {const more=f=>f.filter(([k])=>k!=='fire'&&k!=='police').map(([k,c,v],i)=>[k,c,v+(i%3-1)*.6]);FLEET.E=FLEET.E.concat(more(FLEET.E));FLEET.W=FLEET.W.concat(more(FLEET.W));FLEET.M=FLEET.M.concat(FLEET.M)}   // เส้นทางยาวขึ้น (ต้นถนน → สุดอุโมงค์) → เพิ่มรถอีกเท่าตัว
 const THRU=[];
 function thruAdd(kind,args,vd,dir,lz,s0){const [g,ext]=MK[kind](...args);scene.add(g);
  const Q={kind:'thru',sub:kind,g,...ext,ln:LANE(lz-MRZ),s:s0,x:0,z:lz,h:0,v:vd*.85,vd,dir,acc:kind==='bus'||kind==='truck'||kind==='tanker'?1.1:kind==='moto'?2.4:1.9,dec:kind==='moto'?3.5:3,
   minG:kind==='moto'?2:3.5,ghost:false,left:0,id:VEH.length,vb:vd,mode:null,as:0,apGo:Math.random()<.35};lanePose(Q);VEH.push(Q);THRU.push(Q);setPose(Q);return Q}
 {const spread=(list,dir,lz,mk)=>{const n=list.length,L=LANE(lz-MRZ).L,step=L/n;list.forEach((it,i)=>mk(it,dir,lz,step*(i+.5)+(Math.random()-.5)*step*.85))};   // กระจายตลอดเส้นทาง
  spread(FLEET.E,1,ZE,([k,a,v],d,z,x)=>thruAdd(k,a,v,d,z,x));spread(FLEET.W,-1,ZO,([k,a,v],d,z,x)=>thruAdd(k,a,v,d,z,x));
  const mE=FLEET.M.filter((_,i)=>i%2===0),mW=FLEET.M.filter((_,i)=>i%2===1);
  spread(mE,1,MRZ-5,(c,d,z,x)=>thruAdd('moto',c,10.5+Math.random()*2.5,d,z,x+10));spread(mW,-1,MRZ+5,(c,d,z,x)=>thruAdd('moto',c,10.5+Math.random()*2.5,d,z,x-10))}
 // ระยะว่างถึงคันหน้า (ตามแนวถนน): รถทุกคันใน VEH ที่กรอบ (AABB) ทับแนวเลนของคันนี้
 function gapAhead(Q){let gap=1e9,ov=0;
  for(const O of VEH){if(O===Q||O.ghost||O.mode==='ap')continue;const o=(O.fx+O.rx)/2,cx=O.x+Math.cos(O.h)*o,cz=O.z+Math.sin(O.h)*o,dx=(cx-Q.x)*Q.dir;if(dx<=0||dx>90)continue;
   const c=Math.abs(Math.cos(O.h)),sn=Math.abs(Math.sin(O.h)),hl=(O.fx-O.rx)/2,ex=hl*c+O.hw*sn,ez=hl*sn+O.hw*c;
   if(Math.abs(cz-Q.z)>ez+Q.hw+.3)continue;const g=dx-ex-Q.fx;if(g<gap){gap=g;ov=O.v||0}}
  return [gap,ov]}
 // รถบรรทุก/รถกระบะของโรงงานกำลังเลี้ยวเข้า/ออกประตู = ถือคิว GATE อยู่ในช่วงเลี้ยว (ขั้นที่ acq 'GATE')
 //  เฉพาะตอนเลี้ยวจริง — คันที่ยังรอคิวอยู่ไม่นับ (เดิมนับคันที่รออยู่หน้าประตูด้วย → รถสัญจรหยุดรอที่เส้นหยุดค้างไว้)
 const gateTurning=()=>{const O=LOCK.GATE;return !!O&&!O.ghost&&O.kind==='truck'&&O.cur?.acq==='GATE'};
 // ก่อนเลี้ยวเข้า: เลนมอเตอร์ไซค์ (อยู่ระหว่างเลนฝั่งโรงงานกับประตู) ช่วงก่อนถึงจุดเลี้ยวต้องว่าง
 //  (เดิมไม่เช็ก → มอเตอร์ไซค์วิ่งมาข้างรถบรรทุกที่กำลังเลี้ยว ชนกันแล้วต่างคนต่างรอกัน = ค้างทั้งเลน)
 const turnInClear=(V)=>VEH.every(O=>O===V||O.ghost||O.kind!=='thru'||!(O.z<ZE-1.5&&O.z>ZE-8&&O.x+O.fx>XSTOP-30&&O.x+O.rx<LN+6));
 // ก่อนเลี้ยวออก: เลนฝั่งโรงงาน + เลนมอเตอร์ไซค์ ช่วงตั้งแต่ก่อนเส้นหยุด (เผื่อระยะเบรก) ถึงเลยจุดเข้าเลน ต้องว่าง
 const turnOutClear=(V)=>VEH.every(O=>O===V||O.ghost||O.kind!=='thru'||!(O.z<ZE+1.5&&O.z>ZE-8&&O.x+O.fx>XSTOP-25&&O.x+O.rx<LS+12));
 // ระยะถึงคันหน้าในเลนเดียวกัน (ตามระยะทาง s — ใช้ได้ทั้งช่วงตรง ทางโค้ง และในอุโมงค์)
 function laneGap(Q){let gap=1e9,ov=0;for(const O of THRU){if(O===Q||O.ghost||O.mode==='ap'||O.dir!==Q.dir||Math.abs(O.ln.o-Q.ln.o)>1.5)continue;
  const ds=(O.s-Q.s)*Q.dir;if(ds<=0||ds>90)continue;const g=ds-Q.fx+O.rx;if(g<gap){gap=g;ov=O.v||0}}return [gap,ov]}
 // รถที่เลี้ยวเข้าสนามบิน: วิ่งตามเส้นทาง AP.APP (ระยะ as) ตามคันหน้า ชะลอที่ทางโค้ง/ทางลาด → ปลายทางลาดฝั่งโรงงาน รอช่องว่างแล้วเข้าเลน +X ของถนนหลัก
 let APP=null,S_DIV=0,S_MRG=0;
 // เรียกเมื่อสร้างสนามบินเสร็จ (สร้างทีหลังโรงงาน): เปิดเส้นทาง + ปล่อยรถที่อยู่บนถนนสนามบิน
 function openAirport(){if(!AP.APP)return;APP=AP.APP;S_DIV=APP.P[0][0]-XW;S_MRG=APP.P[APP.P.length-1][0]-XW;
  const AL=[['sedan',[0xf2f2f0],15],['suv',[0x1d1f24],14],['van',[0xf0f0ee],13],['sedan',[0x6b7079],15],['pickup',[0xb8bcc2],13.5],['suv',[0xb8bcc2],14],['sedan',[0x2f6fd0],15.5],
    ['van',[0xf4f4f2],13],['sedan',[0xb3242b],15],['bus',[0xf4f4f2,0x1f5fb8],11],['suv',[0x8a1c22],14],['sedan',[0xe8e2d0],15],['pickup',[0x1d1f24],13.5],['sedan',[0x1d1f24],15.5]];   /* รถที่อยู่บนถนนสนามบินตั้งแต่เริ่ม */
   AL.forEach((it,i)=>{const Q=thruAdd(it[0],it[1],it[2],-1,ZO,1);Q.mode='ap';Q.as=(i+.2+Math.random()*.55)/AL.length*AP.APP.L*.97;apPose(Q)})}
 function apPose(Q){const {P,C}=AP.APP,sv=Math.min(Q.as,AP.APP.L);let lo=1,hi=C.length-1;while(lo<hi){const m=(lo+hi)>>1;if(C[m]<sv)lo=m+1;else hi=m}
  const a=P[lo-1],b=P[lo],L=C[lo]-C[lo-1]||1,t=(sv-C[lo-1])/L;Q.x=a[0]+(b[0]-a[0])*t;Q.z=a[2]+(b[2]-a[2])*t;Q.h=Math.atan2(b[2]-a[2],b[0]-a[0]);setPose(Q);Q.g.position.y=a[1]+(b[1]-a[1])*t;
  const sl=(b[1]-a[1])/L;Q.g.rotation.z=Math.atan(sl)}
 const apLim=sv=>sv<APP.sIn?10:sv>APP.sOut?9:sv>APP.sO[0]&&sv<APP.sO[1]?12:17;
 function apStep(Q,dt){let gap=1e9,ov=0;for(const O of THRU){if(O===Q||O.ghost||O.mode!=='ap')continue;const ds=O.as-Q.as;if(ds<=0||ds>90)continue;const g=ds-Q.fx+O.rx;if(g<gap){gap=g;ov=O.v||0}}
  const end=APP.L-Q.as;if(!Q.clr&&end<75){if(!THRU.some(O=>O!==Q&&!O.ghost&&O.mode!=='ap'&&O.dir>0&&Math.abs(O.ln.o-(ZE-MRZ))<1.5&&O.s>S_MRG-95&&O.s<S_MRG+12))Q.clr=true;else if(end-62<gap){gap=end-62;ov=0}}   /* รอบนช่องเร่งความเร็วจนเลนถนนหลักว่าง แล้วจึงบรรจบ */
  const lim=Math.min(Q.vd*1.2,apLim(Q.as),apLim(Q.as+25)),tgt=gap<=Q.minG?0:Math.min(lim,Math.sqrt(2*Q.dec*(gap-Q.minG)+ov*ov));
  Q.v=Q.v>tgt?Math.max(tgt,Q.v-2*Q.dec*dt):Math.min(tgt,Q.v+Q.acc*dt);Q.as+=Q.v*dt;
  if(Q.as>=APP.L){Q.mode=null;Q.clr=false;Q.g.rotation.z=0;Q.dir=1;Q.ln=LANE(ZE-MRZ);Q.s=S_MRG+(Q.as-APP.L);Q.apGo=Math.random()<.35;lanePose(Q);setPose(Q);return}
  Q.as=Math.min(Q.as,APP.L);apPose(Q)}
 function thru(dt){const ex=gateTurning(),bl=(performance.now()/260|0)%2;sirR.color.setHex(bl?0xff2020:0x3a0606);sirB.color.setHex(bl?0x10183a:0x2a6bff);   // ไซเรนกะพริบสลับแดง-น้ำเงิน
  for(const Q of THRU){const n=Q.ln;
   if(Q.ghost){if((Q.left-=dt)>0)continue;const s0=Q.dir>0?0:n.L;
    if(THRU.some(O=>O!==Q&&!O.ghost&&O.dir===Q.dir&&Math.abs(O.ln.o-n.o)<1.5&&Math.abs(O.s-s0)<40))continue;   // ต้นทาง (ต้นถนน / ในอุโมงค์) ยังไม่ว่าง → รอ
    if(Q.dir>0&&VEH.some(O=>O!==Q&&!O.ghost&&O.kind!=='thru'&&Math.abs(O.x-XW)<40&&Math.abs(O.z-(MRZ+n.o))<2.5))continue;
    Object.assign(Q,{s:s0,v:Q.vd*.85,ghost:false});lanePose(Q);Q.g.visible=true}
   if(Q.mode==='ap'){apStep(Q,dt);continue}
   let [gap,ov]=laneGap(Q);
   if(Q.s<n.L1&&Q.x<TUN.XC-30){const [g2,o2]=gapAhead(Q);if(g2<gap){gap=g2;ov=o2}}                          // ช่วงหน้าโรงงาน: เห็นรถบรรทุก/กระบะของโรงงานด้วย
   if(Q.dir>0&&ex&&Q.s<n.L1){const g=(XSTOP-.3-(Q.x+Q.fx));if(g>-1&&g<gap){gap=g;ov=0}}                     // รอที่เส้นหยุดก่อนทางม้าลาย (รถโรงงานกำลังเลี้ยวเข้า/ออกประตู)
   const tgt=gap<=Q.minG?0:Math.min(Q.vd,Math.sqrt(2*Q.dec*(gap-Q.minG)+ov*ov));
   Q.v=Q.v>tgt?Math.max(tgt,Q.v-2*Q.dec*dt):Math.min(tgt,Q.v+Q.acc*dt);
   Q.s+=Q.dir*Q.v*dt;
   if(APP&&Q.apGo&&Q.dir<0&&Q.sub!=='moto'&&Math.abs(n.o-(ZO-MRZ))<.6&&Q.s<=S_DIV&&Q.s+Q.v*dt>S_DIV&&!THRU.some(O=>O.mode==='ap'&&O.as<14)){Q.mode='ap';Q.as=Math.max(0,S_DIV-Q.s);apPose(Q);continue}   /* สุ่มเลี้ยวเข้าทางลาดไปสนามบิน */
   if(Q.s>n.L||Q.s<0){Q.ghost=true;Q.g.visible=false;Q.v=0;Q.left=2+Math.random()*16;   /* สุ่มเวลาเกิดใหม่ ทิศทาง และความเร็ว → รถไม่วิ่งเป็นแถวเท่า ๆ กัน */
    if(Q.sub!=='moto'){const d=Math.random()<.5?1:-1;Q.dir=d;Q.ln=LANE((d>0?ZE:ZO)-MRZ)}Q.vd=Q.vb*(.82+Math.random()*.32);Q.apGo=Math.random()<.35;continue}               // เข้าอุโมงค์ลึก / สุดถนนฝั่งตะวันตก → ซ่อน แล้วสุ่มเวลากลับมาที่ต้นทาง
   lanePose(Q);setPose(Q)}}
 // ---------- อัปเดตทุกเฟรม ----------
 let T=0;
 function update(dt){T+=dt;carLM.emissiveIntensity=.4+2.6*NIGHTK;hlM.opacity=NIGHTK*.95;bmM.opacity=NIGHTK*.42;hlM.visible=bmM.visible=NIGHTK>.02;
  for(const V of VEH)if(V.kind!=='thru')step(V,dt);thru(dt);
  if(LAND==='factory')for(const V of VEH){const o=V.kind==='thru'||!inFB(V.x,V.z);if(o&&V.g.visible){V.g.visible=false;V.fh=1}else if(!o&&V.fh){V.g.visible=true;V.fh=0}}   // เฉพาะโรงงาน: ซ่อนรถนอกเขต
  for(const V of VEH)if(V.bcn)V.bcn.emissiveIntensity=V.v>.05?((T*2.5)%1<.5?2.2:.15):.15;                     // ไฟหมุนกระพริบขณะเคลื่อนที่
  for(const w of WHP){if(!w.g){if((w.t-=dt)<=0)w.place()}else if(w.g.scale.x<1)w.g.scale.setScalar(Math.min(1,w.g.scale.x+dt*1.5))}
  for(let i=SLIDE.length-1;i>=0;i--){const s=SLIDE[i];s.g.position.x+=s.dx*dt;s.g.position.z+=s.dz*dt;if((s.t-=dt)<=0){scene.remove(s.g);SLIDE.splice(i,1)}}
  for(const r of REG){const s=r.door,tk=s.n>0?1:0;s.k=tk>s.k?Math.min(1,s.k+dt*.6):Math.max(0,s.k-dt*.6);const f=1-.93*s.k;s.m.scale.y=f;s.m.position.y=s.sill+s.h-s.h*f/2}
  if(GATE.arm){let open=false;for(const V of VEH)if(V.kind==='truck'&&!V.ghost&&Math.hypot(V.x-rdX,V.z-GATE.z)<14)open=true;
   const a=GATE.arm.rotation,tg=open?1.45:0;a.z+=Math.sign(tg-a.z)*Math.min(Math.abs(tg-a.z),dt*1.2)}}
 return {update,VEH,LOCK,openAirport}})();
for(let i=_TRAF0;i<scene.children.length;i++)scene.children[i].userData.traf=1;
// ตัวเลขมิเตอร์ (ค่าจริงจากหน้าเว็บ — เรียก api.setMeter())
function setMeter(kind,value,unit){const m=METERS[kind];if(!m)return;if(unit!==undefined)m.unit=unit;m.last=value;const AL=m.al&&m.al.on,C=alc(m.al);
 const v=typeof value==='number'?value.toLocaleString('en-US',m.unit==='%'?{minimumFractionDigits:1,maximumFractionDigits:1}:{maximumFractionDigits:2}):String(value),H=128,P=40,GAP=14,fV='700 56px "Segoe UI", system-ui, sans-serif',fU='600 32px "Segoe UI", system-ui, sans-serif',DOT=30;
 const mg=(m.c||document.createElement('canvas')).getContext('2d');mg.font=fV;const vw=mg.measureText(v).width;mg.font=fU;const uw=mg.measureText(m.unit).width;
 const W=Math.ceil(DOT+vw+GAP+uw+P*2+28);                                                       // ความกว้างกรอบพอดีกับข้อความ
 if(!m.c||m.c.width!==W){const c=document.createElement('canvas');c.width=W;c.height=H;const tx=new THREE.CanvasTexture(c);tx.colorSpace=THREE.SRGBColorSpace;tx.anisotropy=8;
  if(m.tx)m.tx.dispose();m.c=c;m.tx=tx;m.lb.material.map=tx;m.lb.material.needsUpdate=true;m.lb.userData.ar=W/H}
 const g=m.c.getContext('2d');g.clearRect(0,0,W,H);
 const rr=()=>{g.beginPath();g.roundRect?g.roundRect(14,14,W-28,H-28,(H-28)/2):g.rect(14,14,W-28,H-28)};
 g.save();g.shadowColor=AL?C.shadow:'rgba(15,23,42,.3)';g.shadowBlur=AL?22:12;g.shadowOffsetY=AL?0:5;g.fillStyle=AL?C.lbl:'rgba(255,255,255,.96)';rr();g.fill();g.restore();   // ป้ายขาวมินิมอล ขอบสีตามไอคอน (alarm: พื้นสีตามความรุนแรง)
 g.lineWidth=4;g.strokeStyle=AL?C.stroke:m.neon;rr();g.stroke();
 const x0=(W-(DOT+vw+GAP+uw))/2+DOT,DIR=AL&&m.al.dir;g.textBaseline='middle';g.textAlign='left';g.fillStyle=AL?'#ffffff':m.neon;g.beginPath();
 if(DIR){const cx=x0-DOT+9,cy=H/2+2,s=DIR==='hi'?-1:1;g.save();g.strokeStyle='#ffffff';g.lineWidth=7;g.lineCap='round';g.lineJoin='round';g.moveTo(cx,cy-s*19);g.lineTo(cx,cy+s*19);g.moveTo(cx-13,cy+s*6);g.lineTo(cx,cy+s*19);g.lineTo(cx+13,cy+s*6);g.stroke();g.restore()}   // alarm: ลูกศรเส้น ↑ สูงกว่าค่าที่กำหนด / ↓ ต่ำกว่า แทนจุดหน้าตัวเลข
 else{g.arc(x0-DOT+9,H/2,9,0,Math.PI*2);g.fill()}                        // ตัวเลข + หน่วย จัดกึ่งกลางกรอบ
 g.fillStyle=AL?'#ffffff':'#1e293b';g.font=fV;g.fillText(v,x0,H/2+3);
 g.font=fU;g.fillStyle=AL?C.unit:'#64748b';g.fillText(m.unit,x0+vw+GAP,H/2+4);m.tx.needsUpdate=true}
// แจ้งเตือน: พื้นหลังไอคอน + ป้ายตัวเลขเป็นสีแดงสว่าง และกะพริบวูบวาบ (ทำใน loop)
// ระดับน้ำของไอคอน (%) แยกจากตัวเลขบนป้าย — ค่าหลักที่เลือกแสดงอาจไม่ใช่ระดับน้ำ
function setLevel(kind,pct){const m=METERS[kind];if(m&&m.lv&&typeof pct==='number'&&Number.isFinite(pct))m.lv(pct/100)}
function setAlarm(kind,on,sev,dir){const m=METERS[kind],s=on?(sev||'critical'):null,d=on?(dir||null):null;if(!m||!m.al||(m.al.on===!!on&&m.al.sev===s&&(m.al.dir||null)===d))return;const rd=m.al.on!==!!on||m.al.sev!==s;m.al.on=!!on;m.al.sev=s;m.al.dir=d;if(rd)m.rd();setMeter(kind,m.last,m.unit)}   // sev: critical / warning / info ; dir: 'hi' ▲ / 'lo' ▼ หน้าตัวเลข
for(const k of Object.keys(METERS))setMeter(k,'–');   // ยังไม่มีข้อมูล — หน้าเว็บส่งค่าจริงผ่าน api.setMeter()
let sel=null,goal=null,LAYR=null;   // LAYR = ชั้นวัตถุที่จัดวาง (สร้างท้ายไฟล์)
function hlClear(){for(const o of HLM[hlOn]||[])if(o.userData.m0){o.material=o.userData.m0;delete o.userData.m0}hlC.forEach(c=>c.dispose());hlC=[];hlOn=null}
function hlApply(id){hlClear();const L=HLM[id];if(!L)return;hlOn=id;hlNight=isNight;const cache=new Map();
 const tw=m=>{if(cache.has(m))return cache.get(m);const c=m.clone();if(m.defines&&'USE_VRM' in m.defines){c.userData.glow=isNight;vmShader(c)}   // วัสดุรวม: สีเรืองแสงตามสีของแต่ละชิ้น

  if(isNight){if(c.emissive){c.emissive.add(_hc.copy(m.color).multiplyScalar(.55));c.emissiveIntensity=Math.max(1,c.emissiveIntensity);if(m.map&&!m.emissiveMap)c.emissiveMap=m.map}else if(c.color)c.color.multiplyScalar(1.8)}   // กลางคืน: เรืองแสงขึ้น
  else if(c.color)c.color.multiplyScalar(.5);                                                                                  // กลางวัน: มืดลง
  cache.set(m,c);hlC.push(c);return c};
 for(const o of L){o.userData.m0=o.material;o.material=Array.isArray(o.material)?o.material.map(tw):tw(o.material)}}
const _hc=new THREE.Color();
function select(id,fly=true){sel=id;hlApply(id);if(fly==='ov'){setView('ov');fly=false}   // 'ov' = รีเซ็ตมุมกล้องเป็นภาพรวม (เลือกจากรายการ)                                                         // ไม่แสดงกรอบสีแดงรอบอาคารที่เลือก

 const pcm=PIECES[pieceOf(id)];if(pcm&&(PIECE_T[pcm.id]||(pcm.parent&&PIECE_T[pcm.parent]))&&!ROOMP[id]){if(fly){const bb=new THREE.Box3().setFromObject(pcm.g),c=bb.getCenter(V()),d=Math.max(bb.getSize(V()).length()*1.1,10);goal={p:V(c.x+d*.7,c.y+d*.5,c.z+d*.6),t:c}}opts.onSelect&&opts.onSelect(id);return}   // ชิ้นที่ถูกย้ายในเครื่องมือจัดวาง: บินไปตำแหน่งใหม่
 if(String(id).startsWith('it:')){const bb=LAYR&&LAYR.itemBox(id.slice(3));if(bb&&fly){const c=bb.getCenter(V()),d=Math.max(bb.getSize(V()).length()*1.6,12);goal={p:V(c.x+d*.7,c.y+d*.55,c.z+d*.6),t:c}}opts.onSelect&&opts.onSelect(id);return}   // ชิ้นที่วางด้วยเครื่องมือจัดวาง
 const zn=ZONES[id];
 if(zn){if(fly){const d=Math.max(zn.s*2.2,zn.s<5?8:26);const sx=zn.dir||(zn.x<0?-1:1);goal={p:V(zn.x+sx*d*.75,zn.y+d*.55,zn.z+d*.35),t:V(zn.x,zn.y,zn.z)}}opts.onSelect&&opts.onSelect(id);return}
 const rm=ROOMS.find(x=>x.id===id);
 if(rm){if(fly){const z=fc.z0+rm.o,x=FXE+3.5;goal={p:V(x+26,14,z+14),t:V(x,2.5,z)}}opts.onSelect&&opts.onSelect(id);return}
 const b=B.find(x=>x.id===id);if(!b)return;
 if(fly){const d=Math.max(b.l*.9,80);goal={p:V(b.cx+d*.7,b.h+d*.45,b.cz+d*.8),t:V(b.cx,b.h/2,b.cz)}}
 opts.onSelect&&opts.onSelect(id)}
ctl.addEventListener('start',()=>{goal=null});
// มุมมองสำเร็จรูป: ภาพรวม (เฉียงจากหน้า-ฝั่งถนนโรงงาน), ด้านบน/ด้านข้าง/ด้านหน้าแบบตั้งฉากกับแนวอาคารพอดี และย่อ/ขยายให้พอดีจอตามสัดส่วนจอ
const VZ0=-55,VZ1=MRZ+MRH+4,VX0=-62,VX1=40;                                                              // ขอบเขตพื้นที่ที่ต้องเห็นในมุมด้านบน/ด้านข้าง
const fitD=(w,h,mg=1.06)=>{const t=Math.tan(cam.fov*Math.PI/360);return Math.max(w/2/(t*cam.aspect),h/2/t)*mg};
let OVC=opts.initialOverview||null;                                                                     // มุมภาพรวมที่บันทึกไว้ในฐานข้อมูล (null = มุมตั้งต้นด้านล่าง)
const views={
 ov:()=>OVC?[V(...OVC.p),V(...OVC.t)]:[V(118,92,TOTAL+62),V(-4,0,C+22)],                                                              // ภาพรวม (มุมเฉียงจากหน้าโรงงาน ฝั่งถนนโรงงาน)
 top:()=>{const cx=(VX0+VX1)/2,cz=(VZ0+VZ1)/2,h=fitD(VZ1-VZ0,VX1-VX0);return [V(cx+h*1e-4,h,cz),V(cx,0,cz)]},   // มองตรงลงมา: แนวยาวโรงงานแนวนอนเต็มจอ ด้านหน้าอยู่ซ้าย
 side:()=>{const cz=(VZ0+VZ1)/2,y=8,d=fitD(VZ1-VZ0,40),pt=12*Math.PI/180;return [V(d*Math.cos(pt),y+d*Math.sin(pt),cz),V(0,y,cz)]}, // มองจากฝั่งถนนโรงงาน ตั้งฉากกับแนวอาคาร
 gate:()=>{const x=8,y=5,d=fitD(80,26),pt=7*Math.PI/180;return [V(x,y+d*Math.sin(pt),TOTAL+d*Math.cos(pt)),V(x,y,TOTAL)]}            // มองตรงเข้าหน้าอาคาร 1 จากถนนหน้าโรงงาน
};
function setView(k){const f=views[k];if(!f)return;const v=f();goal={p:v[0],t:v[1]}}
const r2=n=>Math.round(n*100)/100;
function getCamera(){const p=cam.position,t=ctl.target;return {p:[r2(p.x),r2(p.y),r2(p.z)],t:[r2(t.x),r2(t.y),r2(t.z)]}}
function setOverview(v){OVC=v&&Array.isArray(v.p)&&Array.isArray(v.t)?v:null}
function setLabels(on){labels.forEach(l=>{l.visible=on})}
function setSolar(on){solars.forEach(x=>{x.visible=on})}
let ROTK=Math.min(4,Math.max(.2,+opts.initialRotateSpeed||1));   // ตัวคูณความเร็วหมุนอัตโนมัติ (หน้าตั้งค่า)
function setAutoRotate(on){ctl.autoRotate=on;ctl.autoRotateSpeed=.8*ROTK}
function setRotateSpeed(k){ROTK=Math.min(4,Math.max(.2,+k||1));ctl.autoRotateSpeed=.8*ROTK}
function stopAuto(){if(ctl.autoRotate){setAutoRotate(false);opts.onAutoRotateChange&&opts.onAutoRotateChange(false)}}   // ผู้ใช้ควบคุมเอง → หยุดหมุนอัตโนมัติ
function userCam(){goal=null;stopAuto();opts.onUserCamera&&opts.onUserCamera()}   // ลาก/ซูมกล้องเอง → หยุดหมุน + แจ้งให้ล้างมุมกล้องที่เลือกไว้

const sky=new THREE.Color(),day=new THREE.Color(0xbfe0f5),night=new THREE.Color(0x0a0f20),dusk=new THREE.Color(0xf0b890),sunWarm=new THREE.Color(0xff9a55),sunWhite=new THREE.Color(0xfff2dd);
// ===== โดมท้องฟ้า: ไล่สีขอบฟ้า (= สีหมอก → พื้นไกล ๆ กลืนเป็นเนื้อเดียว) → กลางฟ้า + แสงฟุ้งรอบดวงอาทิตย์ + เมฆเบลอ =====
// สร้างหลังขั้นรวม mesh (ไม่ถูกรวม) ; ตามตำแหน่งกล้องทุกเฟรม (อยู่ไกลเสมอ) ; ไม่โดนหมอก/ไม่เขียน depth
// shader (ห้ามมีอักขระไทยใน source): ไล่สีขอบฟ้า→กลางฟ้า (smoothstep^.6) · แสงฟุ้งรอบดวงอาทิตย์ 3 ชั้น + ดวงอาทิตย์ขอบนุ่ม
//   · เมฆ fbm ฉายบนระนาบฟ้า (ใกล้ขอบฟ้าถูกบีบ → ดูไกล) ขอบเบลอด้วย smoothstep และจางลงใกล้ขอบฟ้า · หมอกจางตรงขอบฟ้าให้กลืนกับพื้น
const zenDay=new THREE.Color(0x4f93d9),zenDusk=new THREE.Color(0x56679f),zenNight=new THREE.Color(0x03060f),
 cloudDay=new THREE.Color(0xffffff),cloudDusk=new THREE.Color(0xffc9a8),cloudNight=new THREE.Color(0x1c2233);
const skyU={uHorizon:{value:new THREE.Color()},uZenith:{value:new THREE.Color()},uCloudCol:{value:new THREE.Color()},uSunCol:{value:new THREE.Color()},
 uSunDir:{value:new THREE.Vector3(0,1,0)},uSunK:{value:1},uCloud:{value:.5},uT:{value:0}};
const skyDome=new THREE.Mesh(new THREE.SphereGeometry(12000,48,24),new THREE.ShaderMaterial({uniforms:skyU,side:THREE.BackSide,depthWrite:false,fog:false,
 vertexShader:`varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
 fragmentShader:`uniform vec3 uHorizon,uZenith,uCloudCol,uSunCol,uSunDir;uniform float uSunK,uCloud,uT;varying vec3 vDir;
  float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
  float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
  float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*noise(p);p=p*2.03+17.;a*=.5;}return v;}
  void main(){vec3 d=normalize(vDir);float h=max(d.y,0.);
   vec3 col=mix(uHorizon,uZenith,pow(smoothstep(0.,1.,h),.6));
   float sd=max(dot(d,uSunDir),0.);
   col+=uSunCol*uSunK*(pow(sd,6.)*.22+pow(sd,48.)*.35+smoothstep(.9975,.9992,sd)*.9);
   vec2 p=d.xz/(h+.18)*1.6+vec2(uT*.004,uT*.0015);
   float c=smoothstep(.48,.86,fbm(p))*smoothstep(.02,.3,h);
   col=mix(col,uCloudCol+uSunCol*uSunK*pow(sd,4.)*.15,c*uCloud);
   col=mix(col,uHorizon,exp(-h*14.)*.6);
   gl_FragColor=vec4(col,1.);
   #include <colorspace_fragment>
  }`}));
skyDome.renderOrder=-1;skyDome.frustumCulled=false;scene.add(skyDome);
// ===== ก้อนเมฆ 3 มิติ (cumulus แบบ low-poly เข้ากับเมือง): ก้อนกลมหลายก้อนรวมเป็นเมฆ 1 ก้อน ฐานแบน ท้องเมฆเทาอ่อน ยอดขาว
//   InstancedMesh เดียว (1 draw call) ไม่ทอด/รับเงา ; ลอยเป็นวงรอบโรงงาน (รัศมี ≥ 1.1 กม. ไม่บังโรงงานตอนซูมออก) หมุนช้า ๆ ทั้งกลุ่ม
//   สีตามแสงในฉาก (กลางวันขาว เย็นส้มอมชมพู กลางคืนมืด) และจางในหมอกไกล ๆ เหมือนท้องฟ้าจริง
const CLOUDS=(()=>{let sd=9137;const rn=()=>(sd=(sd*16807)%2147483647)/2147483647;
 const g=new THREE.IcosahedronGeometry(1,2),pa=g.attributes.position,col=new Float32Array(pa.count*3);
 for(let i=0;i<pa.count;i++){const y=pa.getY(i),k=.74+.26*Math.min(1,Math.max(0,y*.5+.5))**.8;col[i*3]=k;col[i*3+1]=k;col[i*3+2]=Math.min(1,k*1.03)}   // ท้องเมฆเทาอมฟ้า → ยอดขาว
 g.setAttribute('color',new THREE.BufferAttribute(col,3));
const P=[];for(let n=0;n<QP.clouds;n++){const a=rn()*Math.PI*2,r=1400+Math.sqrt(rn())*3700,cx=Math.sin(a)*r,cz=C+Math.cos(a)*r,base=250+rn()*170+r*.02,W=150+rn()*260,np=5+(rn()*6|0);
  for(let i=0;i<np;i++){const t=np>1?i/(np-1)-.5:0,R=W*(.2+.16*(1-Math.abs(t)*1.6)+rn()*.08),x=cx+t*W*1.5+(rn()-.5)*W*.25,z=cz+(rn()-.5)*W*.55;
   P.push([x,base+R*.55+rn()*R*.35,z,R*(1+rn()*.2),R*.72,R*(.9+rn()*.25)])}   // ก้อนกลางใหญ่+สูง ปลายเล็ก ; ยุบแกน y = ฐานแบน
  if(rn()<.6)P.push([cx+(rn()-.5)*W*.4,base+W*.42,cz,W*.26,W*.22,W*.26])}           // ยอดพองด้านบน
 const m=new THREE.MeshLambertMaterial({vertexColors:true,emissive:0xffffff,emissiveIntensity:.32,fog:false});m.userData.noBao=1;
 const im=new THREE.InstancedMesh(g,m,P.length),M4=new THREE.Matrix4(),Q=new THREE.Quaternion(),S=new THREE.Vector3(),T=new THREE.Vector3();
 P.forEach(([x,y,z,sx,sy,sz],i)=>{M4.compose(T.set(x,y,z-C),Q,S.set(sx,sy,sz));im.setMatrixAt(i,M4)});
 im.castShadow=im.receiveShadow=false;im.frustumCulled=false;
 const grp=new THREE.Group();grp.position.set(0,0,C);grp.add(im);grp.userData.veh=1;scene.add(grp);
 console.info(`[factoryScene3d] clouds: ${QP.clouds}, puffs ${P.length} (quality ${QUAL})`);
 return {grp,upd:now=>{grp.rotation.y=now*1.2e-6;const cc=skyU.uCloudCol.value;m.color.copy(cc);m.emissive.copy(cc);m.emissiveIntensity=.32+.55*Math.min(1,Math.max(0,(cc.r-cc.b)*3))}}})();   // สีเมฆตามเวลา (ขาว → ส้มอมชมพู → น้ำเงินมืด) = สีเมฆบนโดมท้องฟ้า ; กลางคืนไม่สว่างลอยเด่น ; ตอนเย็นเรืองแสงส้มอมชมพูมากขึ้น (แสงอาทิตย์ตกสะท้อนท้องเมฆ)   // หมุน ~1 รอบ / 90 นาที (เมฆไกล 3 กม. เลื่อน ~3.6 ม./วินาที)

// ===== ดาวระยิบระยับ (เห็นเฉพาะกลางคืน): จุด 2,600 ดวงบนโดมรัศมี 11 กม. ตามกล้อง ; ขนาด/ความสว่างกะพริบตามเวลาแบบสุ่มเฟส ; สีขาว/ฟ้า/เหลืองอ่อนปนกัน ; จางลงใกล้ขอบฟ้า
const STARS=(()=>{const N=QP.stars,pos=new Float32Array(N*3),ph=new Float32Array(N),sz=new Float32Array(N),cc=new Float32Array(N*3);let sd=99;const r=()=>(sd=(sd*16807)%2147483647)/2147483647;
 for(let i=0;i<N;i++){const th=r()*Math.PI*2,y=Math.pow(.03+r()*.97,.8),rr=Math.sqrt(1-y*y),RS=11000;pos.set([Math.cos(th)*rr*RS,y*RS,Math.sin(th)*rr*RS],i*3);ph[i]=r()*6.283;sz[i]=1.3+Math.pow(r(),3)*3.4;const t=r();cc.set(t<.15?[.75,.85,1]:t<.3?[1,.9,.72]:[1,1,1],i*3)}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setAttribute('aPh',new THREE.BufferAttribute(ph,1));g.setAttribute('aSz',new THREE.BufferAttribute(sz,1));g.setAttribute('aC',new THREE.BufferAttribute(cc,3));
 const m=new THREE.ShaderMaterial({uniforms:{uT:{value:0},uN:{value:0},uPR:{value:Math.min(2,window.devicePixelRatio||1)}},transparent:true,depthWrite:false,fog:false,blending:THREE.AdditiveBlending,
  vertexShader:`attribute float aPh,aSz;attribute vec3 aC;uniform float uT,uPR;varying float vA;varying vec3 vC;
   void main(){float tw=.5+.5*sin(uT*(1.2+fract(aPh*7.13)*2.8)+aPh);tw=.35+.65*tw*tw;vA=tw*smoothstep(0.,.12,normalize(position).y);vC=aC;gl_PointSize=aSz*uPR*(.7+.45*tw);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`uniform float uN;varying float vA;varying vec3 vC;void main(){float a=smoothstep(.5,0.,length(gl_PointCoord-.5));gl_FragColor=vec4(vC,a*vA*uN);}`});
 const p=new THREE.Points(g,m);p.frustumCulled=false;p.renderOrder=-1;scene.add(p);return p})();
// ===== พระจันทร์ (กลางคืน): อยู่ตรงข้ามดวงอาทิตย์ (เต็มดวง) บนฟ้า ระยะ 2,300 ม. ตามกล้องทุกเฟรม — ภูเขา/อาคารบังได้ ไม่โดนหมอก
//   ดวงจันทร์ (ผิวไล่แสง + บริเวณมืด + หลุมอุกกาบาต แบบกำหนด seed) + แสงฟุ้งรอบดวงสีขาวอมฟ้า ; ความสว่างตามเวลามืดและความสูงเหนือขอบฟ้า (setTime)
const MOON={dir:new THREE.Vector3(0,1,0),k:0,D:10000},moonCol=new THREE.Color(0xaec4ff);   // moonCol = สีแสงจันทร์
{const tex=cv(256,256,(g,w,h)=>{const c=w/2,R=w*.46,TAU=Math.PI*2;
   const lg=g.createRadialGradient(c-R*.25,c-R*.25,R*.1,c,c,R);lg.addColorStop(0,'#fbfaf4');lg.addColorStop(.7,'#e8e5d9');lg.addColorStop(1,'#c4c0b0');
   g.fillStyle=lg;g.beginPath();g.arc(c,c,R,0,TAU);g.fill();g.save();g.beginPath();g.arc(c,c,R,0,TAU);g.clip();
   for(const [x,y,r,a] of[[.36,.38,.2,.26],[.58,.33,.15,.22],[.62,.58,.19,.2],[.41,.66,.12,.18],[.26,.55,.1,.15],[.7,.74,.07,.15]]){
    const q=g.createRadialGradient(x*w,y*h,0,x*w,y*h,r*w);q.addColorStop(0,`rgba(118,116,106,${a})`);q.addColorStop(1,'rgba(118,116,106,0)');g.fillStyle=q;g.fillRect(0,0,w,h)}
   let sd=7;const rnd=()=>(sd=(sd*16807)%2147483647)/2147483647;
   for(let i=0;i<46;i++){const x=c+(rnd()*2-1)*R,y=c+(rnd()*2-1)*R,r=1.5+rnd()*6;g.strokeStyle='rgba(140,136,124,.35)';g.lineWidth=1.1;g.beginPath();g.arc(x,y,r,0,TAU);g.stroke()}
   g.restore()});
 tex.wrapS=tex.wrapT=THREE.ClampToEdgeWrapping;
 const disc=new THREE.SpriteMaterial({map:tex,transparent:true,depthWrite:false,fog:false,opacity:0}),
  halo=new THREE.SpriteMaterial(_add({map:_soft([[0,.42],[.14,.24],[.38,.08],[.7,.02],[1,0]],'205,218,255'),fog:false}));
 MOON.s=[[disc,413],[halo,2262]].map(([m,sz])=>{const sp=new THREE.Sprite(m);sp.scale.set(sz,sz,1);sp.renderOrder=-.5;sp.frustumCulled=false;sp.visible=false;scene.add(sp);return sp});
 MOON.m=[disc,halo]}
// ตำแหน่งดวงอาทิตย์ตามจริง: ละติจูดที่ตั้ง + มุมเดคลิเนชันของวันนี้ (h = เวลาสุริยะโดยประมาณ)
const SITE_LAT=13.6237*Math.PI/180;
// เวลาฟ้าสาง/พระอาทิตย์ขึ้น/ตก/พลบค่ำ (เวลาท้องถิ่น ชม.) ตามตารางที่กำหนด (9–10 พ.ย. 2026: รุ่งอรุณ 05:53, ขึ้น 06:15, ตก 17:43, พลบค่ำ 18:06)
//   กลางคืนเต็ม: ก่อนรุ่งอรุณ/หลังพลบค่ำ · ช่วงสนธยา: รุ่งอรุณ→ขึ้น และ ตก→พลบค่ำ (ค่อย ๆ สว่าง/มืด) · กลางวัน: ขึ้น→ตก
const SUNT={dawn:5+53/60,rise:6+15/60,set:17+43/60,dusk:18+6/60};let SUNK=1,LASTH=14;   // SUNK = ตัวคูณแสงพระอาทิตย์ (ตั้งค่าได้)
function setSun(c){if(!c)return;if(Number.isFinite(c.intensity))SUNK=Math.max(.3,Math.min(2,c.intensity));
 const r=Number.isFinite(c.sunrise)?Math.max(4,Math.min(9,c.sunrise)):SUNT.rise,st=Number.isFinite(c.sunset)?Math.max(15,Math.min(21,c.sunset)):SUNT.set;
 if(st-r>=6){SUNT.rise=r;SUNT.set=st;SUNT.dawn=r-22/60;SUNT.dusk=st+23/60}setTime(LASTH)}   // แสงเช้า/เย็น (dawn/dusk) ห่างเวลาขึ้น/ตก ~22 นาทีตามเดิม
const dayK=h=>h<=SUNT.dawn||h>=SUNT.dusk?0:h<SUNT.rise?(h-SUNT.dawn)/(SUNT.rise-SUNT.dawn):h>SUNT.set?(SUNT.dusk-h)/(SUNT.dusk-SUNT.set):1;
function sunPos(hc){const d=new Date(),doy=Math.floor((d-new Date(d.getFullYear(),0,0))/864e5),dec=-23.44*Math.PI/180*Math.cos(2*Math.PI/365*(doy+10)),
  H0=Math.acos(Math.max(-1,Math.min(1,-Math.tan(SITE_LAT)*Math.tan(dec)))),noon=(SUNT.rise+SUNT.set)/2,H=(hc-noon)/((SUNT.set-SUNT.rise)/2)*H0;   // เวลานาฬิกา → มุมชั่วโมง (ดวงอาทิตย์แตะขอบฟ้าตรงเวลาขึ้น/ตกในตาราง)
 const sa=Math.sin(SITE_LAT)*Math.sin(dec)+Math.cos(SITE_LAT)*Math.cos(dec)*Math.cos(H),ca=Math.sqrt(Math.max(0,1-sa*sa)),
  az=Math.atan2(Math.sin(H),Math.cos(H)*Math.sin(SITE_LAT)-Math.tan(dec)*Math.cos(SITE_LAT))+Math.PI;      // มุมทิศจากเหนือจริง ตามเข็ม
 return {sa,x:-Math.cos(az)*ca,z:-Math.sin(az)*ca}}                                                         // เหนือจริง = -X, ตะวันออกจริง = -Z
function setTime(h){h=((h%24)+24)%24;LASTH=h;const sp=sunPos(h),sn=sp.sa,s=Math.min(1,Math.max(sn*1.15,0)),tw=dayK(h),nk=1-tw;lampM.emissiveIntensity=.15+2.6*nk;glowM.opacity=.9*nk;RLHALO.opacity=.9*nk;RLCORE.opacity=nk;RLPOOL.opacity=.75*nk;if(GAS.win){GAS.win.emissiveIntensity=.1+1.3*nk;for(const m of GAS.signs)m.emissiveIntensity=.3+1.1*nk}if(CITYM)CITYM.emissiveIntensity=.01+.45*nk;for(const m of RSGN)m.emissiveIntensity=.04+.32*nk;poolM.opacity=.6*nk;tubeM.emissiveIntensity=.1+2.8*nk;glowW.opacity=.85*nk;poolW.opacity=.5*nk;for(const m of[glowM,RLHALO,RLCORE,RLPOOL,poolM,glowW,poolW])m.visible=nk>0;   // กลางวันแสงฟุ้งดับสนิท → ไม่ต้องวาด
 sun.position.set(sp.x*300,Math.max(sn*300,12),C+sp.z*300);const sl=Math.sqrt(s);sun.intensity=(.04+1.22*sl)*Math.PI*SUNK;hemi.intensity=(.17+.43*Math.max(sl,.35*tw))*Math.PI*(.6+.4*SUNK);scene.environmentIntensity=.06+.44*Math.max(sl,.3*tw);   // sqrt: บ่าย/เช้ายังสว่างเป็นธรรมชาติ ไม่หรี่เร็วตามมุมแดดsun.color.copy(sunWarm).lerp(sunWhite,Math.min(s*3,1));
 const dk=Math.min(Math.max(s*2.5,0),1);sky.copy(night).lerp(dusk,tw).lerp(day,dk);scene.background=sky;scene.fog.color.copy(sky);
 skyU.uHorizon.value.copy(sky);skyU.uZenith.value.copy(zenNight).lerp(zenDusk,tw).lerp(zenDay,dk);skyU.uCloudCol.value.copy(cloudNight).lerp(cloudDusk,tw).lerp(cloudDay,dk);
 skyU.uSunDir.value.set(sp.x,sn,sp.z).normalize();skyU.uSunCol.value.copy(sun.color);skyU.uSunK.value=Math.min(1,Math.max(0,(sn+.04)*6));skyU.uCloud.value=.3+.3*tw;
 {const e=-sn;MOON.dir.set(-sp.x,e,-sp.z).normalize();MOON.k=nk*Math.min(1,Math.max(0,(e+.02)*8));MOON.m[0].opacity=MOON.k;MOON.m[1].opacity=.75*MOON.k;MOON.s.forEach(o=>{o.visible=MOON.k>.01});
  if(sn<0){const d=MOON.dir;sun.position.set(d.x*300,Math.max(d.y*300,20),C+d.z*300);sun.color.copy(moonCol);sun.intensity=(.04+.42*MOON.k)*Math.PI;   // แสงจันทร์สาดลงพื้น (เงาตามทิศพระจันทร์)
   hemi.intensity=(.18+.06*MOON.k)*Math.PI;scene.environmentIntensity=.04+.04*MOON.k}}   // พระจันทร์ตรงข้ามดวงอาทิตย์
 isNight=nk>.5;NIGHTK=nk;if(hlOn&&hlNight!==isNight)hlApply(hlOn)}   // เปลี่ยนกลางวัน/กลางคืน → สลับแบบไฮไลต์

let dn=null;const rc=new THREE.Raycaster(),pt=new THREE.Vector2();
let EDIT=false;   // โหมดเครื่องมือจัดวาง: คลิกในฉากเป็นของเครื่องมือ ไม่เลือกอาคาร
const onDown=e=>{dn=[e.clientX,e.clientY]};
const onUp=e=>{if(EDIT){dn=null;return}if(!dn)return;if(Math.hypot(e.clientX-dn[0],e.clientY-dn[1])>5){dn=null;userCam();return}dn=null;   // ลากหมุน/เลื่อนกล้องเอง → หยุดหมุนอัตโนมัติ
 const r=renderer.domElement.getBoundingClientRect();pt.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);rc.setFromCamera(pt,cam);
 const hs=rc.intersectObjects(iconTargets()),hi=hs.find(h=>h.object.userData.isIcon)||hs[0];if(hi){stopAuto();select(hi.object.userData.pickId,e.button!==2);return}   // กดไอคอน/ป้ายตัวเลข: ตัวไอคอนได้ก่อนป้าย (ป้ายอีกตัวอาจบังอยู่)
 const h=rc.intersectObjects(pick.filter(o=>o.visible))[0],lh=LAYR&&LAYR.pick(rc);
 if(lh&&METERS['it:'+lh.id]&&(!h||lh.point.distanceTo(cam.position)<=h.distance)){stopAuto();select('it:'+lh.id,e.button!==2);return}   // คลิกตัวโมเดลที่วางเอง (เฉพาะชิ้นที่กำหนดระบบ)
 if(h){stopAuto();select(h.object.userData.id,e.button!==2)}};   // คลิกซ้าย = ซูมกล้องไปที่จุด + ป้ายรายละเอียด ; คลิกขวา (ไม่ลาก) = แสดงป้ายอย่างเดียว กล้องอยู่ที่เดิม           // คลิก object → หยุดหมุนอัตโนมัติ
const _iw=new THREE.Vector3(),_iw2=new THREE.Vector3();   // ตำแหน่งโลกของไอคอน (ไอคอนอยู่ในกลุ่มชิ้นอาคาร → position เป็นพิกัดในกลุ่ม)
const iconTargets=()=>{const a=[];for(const o of ICONS)if(o.visible&&o.userData.pickId){a.push(o);if(o.userData.lb)a.push(o.userData.lb)}return a};
let mvT=0;const onMove=e=>{if(e.buttons||EDIT)return;const now=performance.now();if(now-mvT<60)return;mvT=now;              // เคอร์เซอร์รูปมือเมื่อชี้ไอคอน
 const r=renderer.domElement.getBoundingClientRect();pt.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);rc.setFromCamera(pt,cam);
 renderer.domElement.style.cursor=rc.intersectObjects(iconTargets()).length?'pointer':''};
renderer.domElement.addEventListener('pointermove',onMove);
const onWheel=()=>userCam();renderer.domElement.addEventListener('wheel',onWheel,{passive:true});   // ซูมกล้องเอง → หยุดหมุนอัตโนมัติ
renderer.domElement.addEventListener('pointerdown',onDown);
renderer.domElement.addEventListener('pointerup',onUp);
function size(){const w=host.clientWidth||1,h=host.clientHeight||1;renderer.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix()}
const ro=new ResizeObserver(size);ro.observe(host);size();
{const v=views.ov();cam.position.copy(v[0]);ctl.target.copy(v[1])}select(opts.initialId||'fac',false);setTime(opts.initialTime!==undefined?opts.initialTime:14);if(opts.initialSun)setSun(opts.initialSun);
setLabels(opts.initialLabels!==false);setAutoRotate(!!opts.initialAutoRotate);
// ===== InstancedMesh ก้อนใหญ่ (ต้นไม้/พุ่มไม้/ป่า) → แบ่งเป็นช่องตามพื้นที่ : ช่องที่อยู่นอกจอไม่ถูกวาด และช่องที่อยู่นอกบริเวณเงาไม่ถูกวาดลง shadow map =====
//   ต้นไม้ไกลใช้พุ่มแบบเหลี่ยมน้อย ; พุ่มไม้เตี้ย/ลำต้นที่เล็กเกินมองเห็นไม่วาด
const LODS=[],LODF=420,LODH=900;
function cellSplit(root){const list=[];root.traverse(o=>{if(o.isInstancedMesh&&!o.frustumCulled)list.push(o)});const m4=new THREE.Matrix4(),c3=new THREE.Color();
 for(const o of list){const g=o.geometry,tri=(g.index?g.index.count:g.attributes.position.count)/3,tot=tri*o.count,par=o.parent;if(tot<8000||o.count<40||!par)continue;
  let x0=1e9,x1=-1e9,z0=1e9,z1=-1e9;const e=o.instanceMatrix.array;for(let i=0;i<o.count;i++){const x=e[i*16+12],z=e[i*16+14];x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z)}
  const S=Math.max(160,Math.sqrt((x1-x0+1)*(z1-z0+1)/Math.max(2,tot/14000))),by=new Map();
  for(let i=0;i<o.count;i++){const k=Math.floor((e[i*16+12]-x0)/S)+'|'+Math.floor((e[i*16+14]-z0)/S);if(!by.has(k))by.set(k,[]);by.get(k).push(i)}
  const far=g===PUFF[1]?puffG(0):null,small=!!o.userData.small;
  for(const L of by.values()){const im=new THREE.InstancedMesh(g,o.material,L.length);
   L.forEach((i,j)=>{o.getMatrixAt(i,m4);im.setMatrixAt(j,m4);if(o.instanceColor){o.getColorAt(i,c3);im.setColorAt(j,c3)}});
   im.castShadow=o.castShadow;im.receiveShadow=o.receiveShadow;im.renderOrder=o.renderOrder;im.position.copy(o.position);im.quaternion.copy(o.quaternion);im.scale.copy(o.scale);im.computeBoundingSphere();par.add(im);
   if(far||small)LODS.push({o:im,near:g,far,small,c:null,r:im.boundingSphere.radius})}
  par.remove(o);o.dispose()}}
function lodTick(){const p=cam.position;for(const L of LODS){if(!L.c){L.o.updateWorldMatrix(true,false);L.c=L.o.boundingSphere.center.clone().applyMatrix4(L.o.matrixWorld)}
 const d=p.distanceTo(L.c)-L.r;if(L.small)L.o.visible=d<LODH;else L.o.geometry=d<LODF?L.near:L.far}}
let raf=0,alive=true,running=false,attached=true;
function loop(){if(!alive||!running)return;raf=requestAnimationFrame(loop);
 if(QP.fps&&loop.t&&performance.now()-loop.t<1000/QP.fps-4)return;   // คุณภาพต่ำ: จำกัด ~30 fps ลดภาระการ์ดจอ
 const now=performance.now(),dt=Math.min((now-(loop.t||now))/1000,.25);loop.t=now;
 if(goal){const k=1-Math.pow(.93,dt*60);cam.position.lerp(goal.p,k);ctl.target.lerp(goal.t,k);   // เคลื่อนกล้องตามเวลา (ไม่ขึ้นกับ fps)
 if(cam.position.distanceTo(goal.p)<.05&&ctl.target.distanceTo(goal.t)<.05){cam.position.copy(goal.p);ctl.target.copy(goal.t);goal=null}}  // จบที่ตำแหน่งตรงเป๊ะ
 ctl.update();lodTick();updateCompass();TRAF.update(dt);
 _cr.setFromMatrixColumn(cam.matrixWorld,0);
 {const sd=ICONS.filter(o=>!o.userData.top);if(sd.length===2){const a=sd[0].getWorldPosition(_iw).dot(_cr)<=sd[1].getWorldPosition(_iw2).dot(_cr);sd[0].userData.lb.userData.side=a?-1:1;sd[1].userData.lb.userData.side=a?1:-1}}   // มิเตอร์หน้าโรงงาน: ไอคอนที่อยู่ซ้ายบนจอ ป้ายอยู่ซ้าย
 for(const o of ICONS){const k=Math.min(6,Math.max(1,cam.position.distanceTo(o.parent===scene?o.position:o.getWorldPosition(_iw))/14)),s2=o.userData.sz*k;o.scale.set(s2,s2,1);o.position.y=o.userData.y0+(s2-o.userData.sz)/2;if(o.userData.sh)o.userData.sh.scale.set(k,1,k);if(o.userData.st){const [m,d,rg]=o.userData.st;m.scale.set(k,1,k);d.scale.setScalar(k);rg.scale.setScalar(k)}   // ไอคอนขยายเมื่อซูมออก
  {const mm=METERS[o.userData.key],on=!!(mm&&mm.al&&mm.al.on),ph=on?.5+.5*Math.sin(now*.0126):1,ha=o.userData.halo;o.material.opacity=on?.55+.45*ph:1;if(o.userData.lb)o.userData.lb.material.opacity=on?.5+.5*ph:1;   // alarm: กะพริบ ~2 ครั้ง/วินาที
   if(ha){ha.visible=on&&o.visible;if(on){ha.position.copy(o.position);ha.scale.set(s2*1.9,s2*1.9,1);ha.material.opacity=.25+.75*ph;ha.material.color.setHex(alc(mm.al).halo)}}}
  const lb=o.userData.lb;if(lb){const lh=s2*.42;lb.scale.set(lh*lb.userData.ar,lh,1);
   if(o.userData.top){lb.center.set(.5,0);lb.position.copy(o.position);lb.position.y+=s2*.5}                 // หม้อแปลง: ป้ายตัวเลขอยู่เหนือไอคอน
   else{lb.center.set(lb.userData.side<0?1:0,.5);lb.position.copy(o.position).addScaledVector(_cr,lb.userData.side*s2*.5)}}}   // มิเตอร์: ป้ายข้างไอคอน ไม่ทับกัน
 {const t=ctl.target,TR=LAND==='factory'?420:4800;if(t.y<0){cam.position.y-=t.y;t.y=0}const tr=Math.hypot(t.x,t.z-C);if(tr>TR){const k=TR/tr,ox=t.x*(1-k),oz=(t.z-C)*(1-k);t.x-=ox;t.z-=oz;cam.position.x-=ox;cam.position.z-=oz}}   // จุดที่มองไม่ลงใต้ดิน และไม่หลุดออกนอกฉาก
 {const d=cam.position.distanceTo(ctl.target);{const nn=Math.min(60,Math.max(1,d*.015));if(Math.abs(cam.near-nn)>cam.near*.05){cam.near=nn;cam.updateProjectionMatrix()}}   // ระยะ near ตามระยะซูม: ซูมไกลแล้วความละเอียด depth พอ ไม่เกิดผิวซ้อนกระพริบเป็นลาย (z-fighting)
  if(LAND==="factory"){scene.fog.near=d*.7+140;scene.fog.far=d+1150}else{scene.fog.near=Math.max(450,d*.9);scene.fog.far=scene.fog.near+(SURR_BLD&&SURR_BLD.visible?5000:1050)}}   // เปิดธรรมชาติ: หมอกบางลงให้เห็นเทือกเขา
 CLOUDS.upd(now);BAO.tick(now*.001);skyDome.position.copy(cam.position);skyU.uT.value=now*.001;STARS.position.copy(cam.position);STARS.material.uniforms.uT.value=now*.001;STARS.material.uniforms.uN.value=Math.max(0,NIGHTK*1.15-.15);if(SEA_N)SEA_N.offset.set(now*1.2e-5,now*.8e-5);if(AP.upd)AP.upd(now);for(const w of WIND)w.rotation.x=now*.0011*w.userData.sp+w.userData.ph;if(WIND.avl)WIND.avl.color.setHex(NIGHTK>.3&&now%1600<350?0xff2a2a:0x3a0606);if(AVL2){const on=(now+700)%1600<350;AVL2.color.setHex(on?0xff2a2a:0x3a0606);AVLS.opacity=on?.2+.8*NIGHTK:0}   // ไฟเตือนอากาศยานกะพริบตอนกลางคืน   // คลื่นทะเลเลื่อนช้า ๆ
 if(MOON.k>.01)MOON.s.forEach(o=>o.position.copy(cam.position).addScaledVector(MOON.dir,MOON.D));                                                       // โดมท้องฟ้าตามกล้อง + เมฆลอยช้า ๆ   // หมอกถอยตามระยะกล้อง (มุมด้านบนจอแคบ)
 renderer.render(scene,cam)}
function startLoop(){if(running||!alive||!attached)return;running=true;loop.t=0;raf=requestAnimationFrame(loop)}   // loop.t=0 → เฟรมแรกหลังเริ่มใหม่ dt=0 (รถไม่กระโดด)
function stopLoop(){running=false;cancelAnimationFrame(raf)}
// คอมไพล์ shader ของทุกวัสดุก่อนเฟรมแรก: ถ้าเบราว์เซอร์รองรับ KHR_parallel_shader_compile จะรอแบบไม่บล็อกหน้าเว็บ
// แทนที่จะไปค้างตอน renderer.render() ครั้งแรก — loop เริ่มหลังคอมไพล์เสร็จ (ล้มเหลว → เริ่ม loop ตามปกติ)
const ready=Promise.resolve().then(()=>renderer.compileAsync(scene,cam)).catch(e=>console.warn('[factoryScene3d] compileAsync failed',e)).then(()=>{startLoop()});
// ===== เติมสภาพแวดล้อมหลังโรงงานแสดงแล้ว: ทำทีละช่วงสั้น ๆ สลับกับการวาดเฟรม กล้อง/ปุ่มจึงยังใช้ได้ระหว่างเติม =====
// ช่วงละเท่ากับเวลาที่ใช้วาดเฟรม (12–60 ms) = แบ่งครึ่งกับการวาด: การ์ดจอเร็วภาพยังลื่น การ์ดจอช้าก็ไม่ต้องรอเติมนาน
// แต่ละส่วนสร้างในกลุ่มพัก (ไม่อยู่ในฉาก) → คอมไพล์ shader → ย้ายเข้าฉาก ; ถอดฉากออกจากหน้า = พักไว้ก่อน แล้วทำต่อเมื่อกลับมา
// โหมดเฉพาะโรงงานไม่มีส่วนรอบนอกให้เห็น จึงไม่สร้าง
let wake=null,compiling=ready;
const freeObj=root=>{const seen=new Set();root.traverse(o=>{if(o.geometry&&!seen.has(o.geometry)){seen.add(o.geometry);o.geometry.dispose()}
 const ms=Array.isArray(o.material)?o.material:o.material?[o.material]:[];ms.forEach(m=>{if(seen.has(m))return;seen.add(m);Object.values(m).forEach(v=>{if(v&&v.isTexture)v.dispose()});m.dispose()})})};
async function nextSlice(){while(alive&&!attached)await new Promise(r=>{wake=r});if(alive)await new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)))}
async function buildSurroundings(){const parts=LAND==='factory'?[]:[[buildNature,SURR_BLD]];if(CITYV)parts.push([buildAirport,scene]);
 for(const [make,into] of parts){const stage=new THREE.Group(),gen=make(stage);let r,end=performance.now();
  do{await nextSlice();if(!alive){freeObj(stage);return}
   const t=performance.now(),slice=Math.min(60,Math.max(12,t-end));do r=gen.next();while(!r.done&&r.value!==SHOW&&performance.now()-t<slice);
   if((r.done||r.value===SHOW)&&stage.children.length){if(into===SURR_BLD)cellSplit(stage);BAO.patch(stage);
    compiling=renderer.compileAsync(stage,cam,scene).catch(e=>console.warn('[factoryScene3d] compileAsync failed',e));await compiling;
    if(!alive){freeObj(stage);return}
    setTime(LASTH);while(stage.children.length)into.add(stage.children[0])}end=performance.now();   // setTime: ไฟหน้าต่าง/ป้ายที่เพิ่งสร้างตามเวลาปัจจุบัน
  }while(!r.done)}
 if(CITYV){TRAF.openAirport();BAO.patch(scene)}}
function detach(){attached=false;stopLoop();ro.disconnect();dn=null;
 if(renderer.domElement.parentNode)renderer.domElement.parentNode.removeChild(renderer.domElement);if(compassEl.parentNode)compassEl.parentNode.removeChild(compassEl)}
function attach(h,o){if(!alive)return;if(attached)detach();if(o)Object.assign(opts,o);host=h;attached=true;
 host.appendChild(renderer.domElement);host.appendChild(compassEl);ro.observe(host);size();ready.then(startLoop);if(wake){wake();wake=null}}
function dispose(){alive=false;stopLoop();clearTimeout(BAOT);clearTimeout(BAOR);unsubLayout();unsubPieces();clearTimeout(PIECE_BAO);LAYER.dispose();BAO.dispose();ro.disconnect();
 renderer.domElement.removeEventListener('pointerdown',onDown);renderer.domElement.removeEventListener('pointerup',onUp);renderer.domElement.removeEventListener('pointermove',onMove);renderer.domElement.removeEventListener('wheel',onWheel);ctl.dispose();if(wake){wake();wake=null}
 compiling.then(()=>{freeObj(scene);renderer.dispose()});   // รอ compileAsync ที่ค้างอยู่ก่อน (three ตรวจสถานะ shader ของวัสดุที่ถูกทำลายแล้วไม่ได้)
 if(renderer.domElement.parentNode===host)host.removeChild(renderer.domElement);if(compassEl.parentNode===host)host.removeChild(compassEl)}
function setSurroundings(on){if(SURR_BLD)SURR_BLD.visible=!!on&&LAND!=='factory';if(typeof BAO!=='undefined'&&BAOT&&alive)BAO.bake()}   // อบ AO ใหม่ (ตึก/ต้นไม้รอบนอกเปิด-ปิด)
let ICONS_ON=true,ICON_HIDE=new Set();   // ICONS_ON = ปุ่มไอคอน/ตัวเลข, ICON_HIDE = key เซ็นเซอร์ที่ปิดใช้งาน (หน้าตั้งค่า)
function applyIcons(){for(const sp of ICONS){const v=ICONS_ON&&!sp.userData.off&&!ICON_HIDE.has(sp.userData.key);sp.visible=v;if(sp.userData.lb)sp.userData.lb.visible=v;for(const o of sp.userData.st||[])o.visible=v;if(sp.userData.sh)sp.userData.sh.visible=v}}
function setIcons(on){ICONS_ON=!!on;applyIcons()}
function setHiddenIcons(keys){ICON_HIDE=new Set(keys||[]);applyIcons()}
if(LAND==='factory'){   // เฉพาะโมเดลโรงงาน: ซ่อนทุกอย่างนอกเขต + ตัดส่วนของ mesh รวมที่ล้นออกนอกเขต (ถนน ทางเท้า เสาไฟ ฯลฯ)
 if(SURR_BLD)SURR_BLD.visible=false;GND.visible=false;
 // ฐานรอบโรงงาน: พื้นคอนกรีตเรียบชั้นเดียว (ไม่มีลาย) ไล่สีจากเทารอบโรงงาน → เทาอ่อนที่ขอบ แล้วกลืนกับหมอก/ท้องฟ้า (ไม่เห็นขอบพื้น) + หญ้ามีลายใกล้โรงงานค่อย ๆ จางออก
 const FB=FBX,pad=(()=>{const cx=(FB.x0+FB.x1)/2,cz=(FB.z0+FB.z1)/2,R=2600,g=new THREE.Group();
  const gT=cv(1024,1024,(c,w,h)=>{const r=c.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);r.addColorStop(0,'#9a9b99');r.addColorStop(.1,'#9a9b99');r.addColorStop(.25,'#a8a9a7');r.addColorStop(.45,'#bdbfbf');r.addColorStop(1,'#cdd0d2');c.fillStyle=r;c.fillRect(0,0,w,h);});
  const d1=new THREE.Mesh(new THREE.CircleGeometry(R,96).rotateX(-Math.PI/2),new THREE.MeshStandardMaterial({map:gT,roughness:1}));d1.position.set(cx,-.12,cz);d1.receiveShadow=true;g.add(d1);
  {const xL=-38.15,xE=rdX+rdW/2+8.6,zB=-58.3,zW=TOTAL+14.7,w=xE-xL,d=zW-zB,t=grass.clone();t.needsUpdate=true;t.repeat.set(60*w/1400,60*d/1400);   // ในกำแพงโรงงาน (รอบโรงอาหาร ฯลฯ): พื้นหญ้าที่ระดับพื้นเดิม (-.05) ; พื้นคอนกรีตรอบนอกต่ำกว่า 7 ซม. ไม่ซ้อนระนาบ
   const gg=new THREE.Mesh(new THREE.PlaneGeometry(w,d).rotateX(-Math.PI/2),new THREE.MeshStandardMaterial({map:t,roughness:1}));gg.position.set((xL+xE)/2,-.05,(zB+zW)/2);gg.receiveShadow=true;g.add(gg)}
  scene.add(g);return g})();
 ctl.maxDistance=520;   // จำกัดการซูมออก (เห็นเฉพาะโรงงาน)
 const B=new THREE.Box3(),P=new THREE.Vector3(),A=new THREE.Vector3(),C3=new THREE.Vector3(),M4=new THREE.Matrix4(),Z0=new THREE.Matrix4().makeScale(0,0,0),SKIP=new Set([pad,GND,SURR_BLD]);
 const trim=o=>{o.updateWorldMatrix(true,false);const W=o.matrixWorld;
  if(o.isInstancedMesh){for(let i=0;i<o.count;i++){o.getMatrixAt(i,M4);P.setFromMatrixPosition(M4).applyMatrix4(W);if(!inFB(P.x,P.z))o.setMatrixAt(i,Z0)}o.instanceMatrix.needsUpdate=true;o.boundingSphere=null;return}
  if(o.isMesh&&o.geometry&&o.geometry.attributes.position&&!o.geometry.groups.length){const g=o.geometry.clone(),p=g.attributes.position,ix=g.index,n=ix?ix.count:p.count,I=[];
   const vi=k=>ix?ix.getX(k):k;
   for(let k=0;k<n;k+=3){const a=vi(k),b=vi(k+1),c=vi(k+2);P.fromBufferAttribute(p,a);A.fromBufferAttribute(p,b);C3.fromBufferAttribute(p,c);P.add(A).add(C3).multiplyScalar(1/3).applyMatrix4(W);if(inFB(P.x,P.z))I.push(a,b,c)}
   g.setIndex(I);o.geometry=g;return}
  if((o.isSprite||o.isLine||o.isPoints||o.isMesh)&&o.renderOrder>=0){P.setFromMatrixPosition(W);if(!inFB(P.x,P.z))o.visible=false}};
 const walk=par=>{for(const c of [...par.children]){if(SKIP.has(c)||c.isLight||c.userData.veh||c.renderOrder<0||c.isCamera)continue;
  B.setFromObject(c);if(B.isEmpty())continue;if(Math.max(B.max.x-B.min.x,B.max.z-B.min.z)>9000)continue;   // ท้องฟ้า/ดาว/ดวงอาทิตย์
  if(B.max.x<FB.x0||B.min.x>FB.x1||B.max.z<FB.z0||B.min.z>FB.z1){c.visible=false;continue}
  if(B.min.x>=FB.x0&&B.max.x<=FB.x1&&B.min.z>=FB.z0&&B.max.z<=FB.z1)continue;
  if(c.children.length&&!c.isMesh)walk(c);else trim(c)}};
 walk(scene)}
// เงาแบบอบไว้ล่วงหน้า (baked AO): ซอกมุม ผนังจรดพื้น ใต้ต้นไม้/หลังคา มืดลงนุ่ม ๆ — อบครั้งเดียวหลังเริ่มฉาก 1.5 วินาที (รถที่วิ่งอยู่ไม่ถูกอบ) ต้นทุนต่อเฟรม ≈ อ่าน texture 2 ครั้ง
const BAO=createBakedAO(renderer,scene,{cx:0,cz:C,half:LAND==='factory'?300:520,res:QP.ao});BAO.patch(scene);let BAOT=0;if(import.meta.env.DEV)(window as any).__fs3d={setTime,setView,BAO,CLOUDS};   // dev: ตรวจฉากจาก console
// ===== แยกชิ้นอาคาร/จุดของโรงงาน: ย้ายวัตถุที่เป็นส่วนของแต่ละอาคาร/จุดเข้ากลุ่ม (Group) ของชิ้นนั้น — ตำแหน่งเดิมไม่เปลี่ยน
//   เครื่องมือจัดวางเลื่อน/หมุน/ซ่อนทั้งกลุ่มได้ (ค่าใน layout.pieces) ; จุดที่มี parent (เช่นถังบนดาดฟ้าอาคาร 5) อยู่ในกลุ่มของ parent
{const objOf=id=>OBJECTS.find(o=>o.id===id);
 const add=(id,name,en,px,pz,parent)=>{if(PIECES[id])return;const g=new THREE.Group();g.name='piece:'+id;g.position.set(px,0,pz);g.userData.pieceId=id;scene.add(g);PIECES[id]={id,name,en,g,parent,base:V(px,0,pz)}};
 for(const b of B)add(b.id,b.name,b.en,b.cx,b.cz,null);
 const _zb=new THREE.Box3(),_zc=new THREE.Vector3();
 for(const [id,z] of Object.entries(ZONES)){if(ROOMP[id])continue;_zb.setFromObject(z.m).getCenter(_zc);const o=objOf(id);add(id,o?o.name:id,o?o.en:id,_zc.x,_zc.z,o&&o.parent||null)}
 for(const pc of Object.values(PIECES))if(pc.parent&&PIECES[pc.parent])PIECES[pc.parent].g.attach(pc.g);
 const skip=new Set([...Object.values(PIECES).map(p=>p.g),skyDome,STARS,GND,...ANIMK]),lbl=new Set(labels);   // ชิ้นที่เคลื่อนไหว (รถ/ไอคอน) ไม่ย้าย ยกเว้นส่วนของไอคอนที่ติดไปกับไอคอน
 const _ob=new THREE.Box3();
 const pidOf=o=>{const u=o.userData||{};let id=u.piece;if(id===undefined&&u.id)id=pieceOf(u.id);if(id===undefined&&u.pickId)id=pieceOf(u.pickId);
  if(id===undefined&&lbl.has(o)){const b=B.find(b=>Math.abs(o.position.x-b.cx)<=b.ex/2&&Math.abs(o.position.z-b.cz)<=b.ez/2);if(b)id=b.id}   // ป้ายชื่ออาคาร
  if(id===undefined&&!o.isLight&&!o.isInstancedMesh){if(o.isSprite||o.isLight)_ob.setFromCenterAndSize(o.position,V(.01,.01,.01));else _ob.setFromObject(o);if(!_ob.isEmpty())id=bldPiece(_ob)}
  return id&&PIECES[id]?id:null};
 const put=(o,id)=>{if(o&&o.parent===scene)PIECES[id].g.attach(o)};
 for(const o of [...scene.children]){if(skip.has(o)||o.isCamera||o.renderOrder<0||o.userData.traf||o.userData.veh)continue;const id=pidOf(o);if(!id)continue;put(o,id);
  if(o.userData&&o.userData.isIcon){put(o.userData.lb,id);put(o.userData.halo,id);put(o.userData.sh,id);for(const x of o.userData.st||[])put(x,id)}}
 for(const pc of Object.values(PIECES)){let n=0;pc.g.traverse(c=>{if(c.isMesh)n++});pc.n=n}}
// ===== แม่แบบอุปกรณ์จากผังนี้ (เครื่องมือจัดวาง): คัดลอกโมเดลของจุดในผัง (ไม่รวมไอคอน/ป้าย/โซนคลิก/ชิ้นลูก) วางฐานที่ y=0 กึ่งกลาง x,z
{const TPL=[['o_chiller','chiller'],['o_b5chiller','chiller'],['o_pump','water'],['o_b5tank','water'],['o_whtank','water'],['o_tank14','water'],['o_wmeter','water'],
  ['o_wt_sbr','wastewater'],['o_wt_sand','wastewater'],['o_wt_eq','wastewater'],['o_wt_final','wastewater'],['o_wt_eqpump','wastewater'],['o_wwtp_panel','wastewater'],
  ['o_tr1','electrical',['หม้อแปลงไฟฟ้าบนเสา','Pole-mounted transformer']],['o_emeter','electrical'],['o_gen','generator'],
  ['o_guard',null],['o_whlift',null],['o_canteen',null]];
 const lbl=new Set(labels);
 const capture=g=>{const root=new THREE.Group(),skip=new Set();
  for(const o of g.children){const u=o.userData||{};if(u.isIcon){skip.add(o);for(const k of['lb','halo','sh'])if(u[k])skip.add(u[k]);for(const x of u.st||[])skip.add(x)}}
  for(const o of g.children){if(skip.has(o)||lbl.has(o)||o.userData.pieceId!==undefined||o.isSprite||o.isLight||o.isInstancedMesh)continue;
   const k=o.clone(true);const rm=[];k.traverse(c=>{if(c!==k&&(c.isSprite||c.isLine||c.isPoints||c.isLight||c.userData.isIcon||lbl.has(c)))rm.push(c)});for(const c of rm)c.parent&&c.parent.remove(c);
   if(k.isSprite||k.isLine||k.isPoints)continue;root.add(k)}
  const bb=new THREE.Box3().setFromObject(root);if(!bb.isEmpty()){const c=bb.getCenter(V());for(const o of root.children)o.position.sub(V(c.x,bb.min.y,c.z))}
  return root};
 registerSceneAssets(TPL.map(([id,sys,nm])=>{const pc=PIECES[id];if(!pc||!pc.n)return null;return {id:'scene_'+id,name:nm||[pc.name,pc.en],category:sys?'equipment':'structure',sys:sys||undefined,source:'scene',build:()=>capture(pc.g)}}).filter(Boolean))}
// PIECE_T: id → {p:[dx,dy,dz], r:องศารอบแกนตั้ง, h:ซ่อน}
const _py=V(0,1,0);
function setPiece(id,t){const pc=PIECES[id];if(!pc)return;const p=t&&t.p||[0,0,0],r=t&&+t.r||0;
 const par=pc.parent&&PIECES[pc.parent]?PIECES[pc.parent]:null;   // ชิ้นลูก: ตำแหน่งฐานเทียบกับ parent (ตอนยังไม่ขยับ)
 const bx=par?pc.base.x-par.base.x:pc.base.x,bz=par?pc.base.z-par.base.z:pc.base.z;
 pc.g.position.set(bx+p[0],p[1],bz+p[2]);pc.g.quaternion.setFromAxisAngle(_py,r*Math.PI/180);pc.g.visible=!(t&&t.h);
 if(t&&(p[0]||p[1]||p[2]||r||t.h))PIECE_T[id]=t;else delete PIECE_T[id];pc.g.updateMatrixWorld(true)}
let PIECE_BAO=0;
function applyPieces(map){const m=map||{};for(const id of Object.keys(PIECES))setPiece(id,m[id]||null);
 if(BAOT&&alive){clearTimeout(PIECE_BAO);PIECE_BAO=window.setTimeout(()=>{if(alive)BAO.bake()},900)}}
function pickPiece(rc){const roots=[...Object.values(PIECES).filter(p=>!p.parent||!PIECES[p.parent]).map(p=>p.g),WALLG];
 const hs=rc.intersectObjects(roots,true);for(const h of hs){let o=h.object;if(!o.visible||o.isSprite)continue;while(o&&!o.userData.pieceId)o=o.parent;if(o)return o.userData.pieceId}return null}
function pieceInfo(){return Object.values(PIECES).filter(p=>p.n>0).map(p=>({id:p.id,name:p.name,en:p.en,parent:p.parent,base:p.base.toArray()}))}
function pieceBox(id){if(id==='wall')return new THREE.Box3().setFromObject(WALLG);const pc=PIECES[id];return pc?new THREE.Box3().setFromObject(pc.g):null}
// ===== วัตถุที่จัดวางจาก JSON (lib/scene3d): โหลดต้นแบบจากคลัง asset แล้ววาดซ้ำด้วย InstancedMesh =====
// ไอคอนลอย + ป้ายค่า + alarm ของชิ้นที่กำหนดระบบ = icon() ตัวเดียวกับจุดเดิม (key 'it:<id>') ; ย้าย/ลบตามชิ้น
const ITG=new THREE.Group(),ITI=new Map(),ITV={};ITG.userData.veh=true;scene.add(ITG);   // ITV = ค่าล่าสุดที่หน้าเว็บส่งมา (ใช้ซ้ำเมื่อสร้างไอคอนใหม่)
const isIt=k=>String(k).startsWith('it:');
function dropItemIcon(id){const e=ITI.get(id);if(!e)return;ITI.delete(id);const key='it:'+id,u=e.sp.userData,m=METERS[key];
 for(const o of e.parts){ITG.remove(o);if(o.isMesh)o.geometry.dispose();if(o.material.map)o.material.map.dispose();o.material.dispose()}
 for(const [A,L] of [[ICONS,[e.sp]],[ICONX,u.st],[ANIMK,u.st]])for(const o of L){const i=A.indexOf(o);if(i>=0)A.splice(i,1)}
 if(m&&m.tx)m.tx.dispose();delete METERS[key];delete ICONID[key]}
function writeItemIcon(it,bb,vis){if(!it.sys||!SYSTEM_BY_KEY[it.sys])return dropItemIcon(it.id);
 const kind=itemIconKind(it.sys,it.src&&it.src.m),key='it:'+it.id,x=bb?(bb.min.x+bb.max.x)/2:it.p[0],z=bb?(bb.min.z+bb.max.z)/2:it.p[2],y=bb?bb.max.y:it.p[1]+2;
 let e=ITI.get(it.id);if(e&&e.kind!==kind){dropItemIcon(it.id);e=null}
 if(!e){ICONID[key]=key;const sp=icon(kind,x,y+1.75,z,1.1,y+.1,key,true),u=sp.userData;e={sp,kind,at:[x,y,z],parts:[sp,u.lb,u.halo,...u.st]};for(const o of e.parts)ITG.add(o);ITI.set(it.id,e);
  const v=ITV[key]||{};setMeter(key,...(v.m||[it.pid||'–','']));if(v.l)setLevel(key,...v.l);if(v.a)setAlarm(key,...v.a)}
 const dx=x-e.at[0],dy=y-e.at[1],dz=z-e.at[2];if(dx||dy||dz){for(const o of e.parts){o.position.x+=dx;o.position.y+=dy;o.position.z+=dz}e.sp.userData.y0+=dy;e.at=[x,y,z]}
 e.sp.userData.off=!vis;applyIcons()}
const meterIn=(f,fn)=>(k,...a)=>{if(isIt(k))(ITV[k]=ITV[k]||{})[f]=a;fn(k,...a)};
let BAOR=0;const LAYER=LAYR=createLayoutLayer({onItem:writeItemIcon,onItemGone:dropItemIcon,visibleAt:LAND==='factory'?inFB:undefined,onChange:()=>{if(!BAOT||!alive)return;clearTimeout(BAOR);BAOR=window.setTimeout(()=>{if(alive)BAO.bake()},900)}});   // จัดวางเสร็จ → อบ AO ใหม่ (หน่วงรวมการแก้ต่อเนื่อง)
LAYER.group.userData.veh=true;scene.add(LAYER.group);
const unsubLayout=useSceneLayout.subscribe((s,p)=>{if(s.layout!==p.layout)LAYER.sync(s.layout)});
LAYER.sync(useSceneLayout.getState().layout);useSceneLayout.getState().load().catch(()=>{});
const unsubPieces=useSceneLayout.subscribe((s,p)=>{if(s.layout.pieces!==p.layout.pieces)applyPieces(s.layout.pieces);if(s.layout.wall!==p.layout.wall){buildWall(s.layout.wall);if(BAOT&&alive){clearTimeout(PIECE_BAO);PIECE_BAO=window.setTimeout(()=>{if(alive)BAO.bake()},900)}}});buildWall(useSceneLayout.getState().layout.wall);applyPieces(useSceneLayout.getState().layout.pieces);
const ROADS=[{a:[-GR*.75,MRZ],b:[TUN.XC,MRZ],w:MRH*2},{a:[rdX,-60],b:[rdX,MRZ-MRH],w:rdW}];
const _srm=new THREE.Raycaster(),_dn=new THREE.Vector3(0,-1,0),_or=new THREE.Vector3();
function castScene(rc){let best=null;   // จุดตัดแรกของรังสีกับฉาก (ไม่นับวัตถุที่จัดวาง ท้องฟ้า สไปรต์ ผิวโปร่ง)
 const walk=o=>{if(!o.visible||o===LAYER.group||o===ITG||o===skyDome||o.isSprite||o.isPoints||o.isLine||o.renderOrder<0)return;
  if(o.isMesh){const m=Array.isArray(o.material)?o.material[0]:o.material;if(m&&m.depthWrite!==false&&!(m.transparent&&m.opacity<.5)){const h=rc.intersectObject(o,false)[0];if(h&&(!best||h.distance<best.distance))best=h}}
  for(const c of o.children)walk(c)};
 for(const c of scene.children)walk(c);return best?best.point:null}
function surfaceY(x,z){_or.set(x,300,z);_srm.set(_or,_dn);_srm.far=600;const p=castScene(_srm);return p&&p.y>0?p.y:0}
function pickIcon(rc){const hs=rc.intersectObjects(iconTargets()),h=hs.find(h=>h.object.userData.isIcon)||hs[0];if(!h)return null;const id=h.object.userData.pickId;if(isIt(id))return {item:id.slice(3)};const p=pieceOf(id);return PIECES[p]?{piece:p}:null}
function pickPoint(rc){rc.far=6000;return castScene(rc)}
function editor(){return {scene,camera:cam,controls:ctl,dom:renderer.domElement,layer:LAYER,roads:ROADS,surfaceY,pickPoint,pickIcon,pieces:pieceInfo,pickPiece,setPiece,pieceBox,pieceObject:id=>PIECES[id]?PIECES[id].g:null,
 setEditing:on=>{EDIT=!!on;if(EDIT){setAutoRotate(false);goal=null}renderer.domElement.style.cursor=''}}}
const complete=ready.then(buildSurroundings);
complete.catch(e=>console.error('[factoryScene3d] surroundings failed',e)).then(()=>{if(!alive)return;console.info(`[factoryScene3d] surroundings complete: ${(performance.now()-T_BUILD).toFixed(0)} ms from start`);
 BAO.snapshot();BAOT=window.setTimeout(()=>{if(alive)console.info(`[factoryScene3d] baked AO: ${BAO.bake().toFixed(0)} ms`)},1500)});
console.info(`[factoryScene3d] scene built: ${(performance.now()-T_BUILD).toFixed(0)} ms, objects ${scene.children.length}`);
ready.then(()=>console.info(`[factoryScene3d] shaders ready: ${(performance.now()-T_BUILD).toFixed(0)} ms from start`));
return {landscape:LAND,setSun,setRotateSpeed,setTone,select,setView,getCamera,setOverview,setLabels,setSolar,setAutoRotate,setTime,setMeter:meterIn('m',setMeter),setLevel:meterIn('l',setLevel),setAlarm:meterIn('a',setAlarm),setIcons,setHiddenIcons,setSurroundings,ready,complete,attach,detach,dispose,editor}
}
