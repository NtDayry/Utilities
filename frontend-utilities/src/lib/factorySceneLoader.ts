// โหลด/เก็บฉาก 3 มิติแผนผังโรงงานไว้ระดับ module
// - preloadFactoryScene(): ดาวน์โหลด + parse โค้ดฉาก (three.js) ล่วงหน้าตอนเบราว์เซอร์ว่าง หลัง login — ยังไม่สร้างฉาก
// - acquireFactoryScene(): สร้างฉากครั้งแรก หรือคืนฉากเดิมแล้วย้ายมาแสดงใน host ใหม่ (กลับมาหน้าเดิมแทบทันที)
// - releaseFactoryScene(): ถอดฉากออกจากหน้า + หยุด loop วาดภาพ (ไม่ทำลาย) ; disposeFactoryScene(): ทำลายจริง (เช่นตอน logout)
import type { FactorySceneApi, FactorySceneOptions } from '@/lib/factoryScene3d';
import { getSceneQuality } from '@/lib/scene3d/quality';

type SceneModule = typeof import('@/lib/factoryScene3d');

let modP: Promise<SceneModule> | null = null;
let scene: FactorySceneApi | null = null;
let sceneP: Promise<FactorySceneApi> | null = null;
let sceneLand: 'city' | 'nature' | 'factory' | 'mixed' = 'city'; // ภูมิทัศน์ของฉากที่สร้าง/กำลังสร้าง — เปลี่ยนในหน้าตั้งค่า = สร้างฉากใหม่
let sceneQ = ''; // คุณภาพกราฟิกของฉากที่สร้าง — เปลี่ยนระดับ = สร้างฉากใหม่
let currentHost: HTMLElement | null = null; // host ที่ฉากแสดงอยู่ตอนนี้

export function loadFactorySceneModule(): Promise<SceneModule> {
  if (!modP) {
    modP = import('@/lib/factoryScene3d');
    modP.catch(() => {
      modP = null; // โหลดไม่สำเร็จ (เช่นเน็ตหลุด) → ครั้งถัดไปลองใหม่
    });
  }
  return modP;
}

/** ดาวน์โหลดโค้ดฉากล่วงหน้าตอนเบราว์เซอร์ว่าง (ไม่สร้างฉาก ไม่ใช้ GPU) */
export function preloadFactoryScene(): () => void {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
  const ric = w.requestIdleCallback;
  const run = () => {
    loadFactorySceneModule().catch(() => {});
  };
  if (ric) {
    const id = ric.call(window, run, { timeout: 5000 });
    return () => w.cancelIdleCallback?.(id);
  }
  const t = setTimeout(run, 2000);
  return () => clearTimeout(t);
}

/** isNew = true เมื่อสร้างฉากใหม่ (ใช้ค่าเริ่มต้นจาก opts) ; false = ใช้ฉากเดิม (ผู้เรียกต้องส่งสถานะปัจจุบันเข้าไปเอง) */
export async function acquireFactoryScene(host: HTMLElement, opts: FactorySceneOptions): Promise<{ scene: FactorySceneApi; isNew: boolean }> {
  const land = opts.landscape === 'nature' || opts.landscape === 'factory' || opts.landscape === 'mixed' ? opts.landscape : 'city';
  const q = opts.quality || getSceneQuality();
  if (sceneP && (land !== sceneLand || q !== sceneQ)) {
    // ฉากเดิมเป็นภูมิทัศน์อื่น → ทิ้ง (ถ้ากำลังสร้างอยู่ รอให้เสร็จก่อนแล้วค่อยทิ้ง)
    const old = sceneP, built = scene;
    disposeFactoryScene();
    if (!built) old.then((s) => s.dispose()).catch(() => {});
  }
  if (scene) {
    scene.attach(host, { onSelect: opts.onSelect, onAutoRotateChange: opts.onAutoRotateChange, onUserCamera: opts.onUserCamera });
    currentHost = host;
    return { scene, isNew: false };
  }
  if (!sceneP) {
    sceneLand = land;
    sceneQ = q;
    sceneP = loadFactorySceneModule().then(({ createFactoryScene }) => {
      const s = createFactoryScene(host, { ...opts, quality: q });
      scene = s;
      currentHost = host;
      return s;
    });
    sceneP.catch(() => {
      sceneP = null;
    });
    const s = await sceneP;
    await s.ready;
    return { scene: s, isNew: true };
  }
  // กำลังสร้างอยู่ (เช่น StrictMode mount ซ้ำ / กลับมาหน้าเดิมก่อนสร้างเสร็จ) → รอแล้วย้ายมาที่ host นี้
  const s = await sceneP;
  currentHost = host;
  s.attach(host, { onSelect: opts.onSelect, onAutoRotateChange: opts.onAutoRotateChange, onUserCamera: opts.onUserCamera });
  await s.ready;
  return { scene: s, isNew: false };
}

/** ถอดฉากออกเฉพาะเมื่อยังแสดงอยู่ใน host นี้ — กัน mount เก่าที่ resolve ช้าไปถอดฉากออกจากหน้าใหม่ */
export function releaseFactoryScene(host: HTMLElement | null, only?: FactorySceneApi) {
  // only = ถอดเฉพาะเมื่อยังเป็นฉากนี้ (การโหลดที่ถูกยกเลิกไม่ไปถอดฉากใหม่ที่ attach ไว้แล้ว)
  if (only && only !== scene) return;
  if (scene && host && currentHost === host) {
    scene.detach();
    currentHost = null;
  }
}

export function disposeFactoryScene() {
  scene?.dispose();
  scene = null;
  sceneP = null;
  currentHost = null;
}
