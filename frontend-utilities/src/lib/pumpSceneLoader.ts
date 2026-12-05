// โหลด/เก็บฉาก 3 มิติระบบบ่อประปา + ปั๊มน้ำไว้ระดับ module (แบบเดียวกับ factorySceneLoader)
// - preloadPumpScene(): ดาวน์โหลดโค้ดฉากล่วงหน้าตอนเบราว์เซอร์ว่างหลัง login — ยังไม่สร้างฉาก
// - acquirePumpScene(): สร้างฉากครั้งแรก หรือคืนฉากเดิมแล้วย้ายมาแสดงใน host ใหม่ (กลับมาหน้าเดิมไม่ต้องสร้าง/คอมไพล์ shader ใหม่)
// - releasePumpScene(): ถอดฉากออกจากหน้า + หยุด loop (ไม่ทำลาย) ; disposePumpScene(): ทำลายจริง (ตอน logout)
import type { PumpScene3D } from '@/lib/pumpScene3d';

type SceneModule = typeof import('@/lib/pumpScene3d');

let modP: Promise<SceneModule> | null = null;
let scene: PumpScene3D | null = null;

export function loadPumpSceneModule(): Promise<SceneModule> {
  if (!modP) {
    modP = import('@/lib/pumpScene3d');
    modP.catch(() => {
      modP = null; // โหลดไม่สำเร็จ → ครั้งถัดไปลองใหม่
    });
  }
  return modP;
}

/** ดาวน์โหลดโค้ดฉากล่วงหน้าตอนเบราว์เซอร์ว่าง (ไม่สร้างฉาก ไม่ใช้ GPU) */
export function preloadPumpScene(): () => void {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
  const run = () => {
    loadPumpSceneModule().catch(() => {});
  };
  if (w.requestIdleCallback) {
    const id = w.requestIdleCallback.call(window, run, { timeout: 6000 });
    return () => w.cancelIdleCallback?.(id);
  }
  const t = setTimeout(run, 2500);
  return () => clearTimeout(t);
}

/** มีฉากที่สร้างไว้แล้วหรือไม่ (กลับมาหน้าเดิม → แสดงได้ทันที ไม่ต้องรอ) */
export const hasPumpScene = () => scene !== null;

/**
 * รอให้หน้าแสดงข้อมูลก่อนแล้วค่อยสร้างฉาก 3 มิติ: 2 เฟรม (ข้อมูลถูกวาดแล้ว) + ช่วงที่เบราว์เซอร์ว่าง
 * — การสร้างฉากครั้งแรกเป็นงาน sync ที่หนัก ถ้าทำพร้อมกับการ render ข้อมูลจะทำให้ค่าสดค้าง
 * คืนฟังก์ชันยกเลิก
 */
export function whenPageIdle(cb: () => void, timeout = 2500): () => void {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
  let raf = 0;
  let idle = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  raf = requestAnimationFrame(() => {
    raf = requestAnimationFrame(() => {
      if (w.requestIdleCallback) idle = w.requestIdleCallback.call(window, cb, { timeout });
      else timer = setTimeout(cb, 300);
    });
  });
  return () => {
    cancelAnimationFrame(raf);
    if (idle) w.cancelIdleCallback?.(idle);
    if (timer) clearTimeout(timer);
  };
}

export async function acquirePumpScene(host: HTMLElement): Promise<PumpScene3D> {
  const { PumpScene3D: Scene } = await loadPumpSceneModule();
  if (!scene) scene = new Scene(host);
  else scene.attach(host);
  return scene;
}

/** ถอดฉากเฉพาะเมื่อยังแสดงอยู่ใน host นี้ — กัน mount เก่าไปถอดฉากออกจากหน้าใหม่ */
export function releasePumpScene(host: HTMLElement | null) {
  if (scene && host && scene.isAttachedTo(host)) scene.detach();
}

export function disposePumpScene() {
  scene?.dispose();
  scene = null;
}
