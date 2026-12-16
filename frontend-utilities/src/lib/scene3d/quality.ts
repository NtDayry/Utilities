/**
 * คุณภาพกราฟิกของฉาก 3 มิติ (ต่ำ / มาตรฐาน / สูง) — เก็บแยกต่อเครื่อง (localStorage) ไม่ใช้ร่วมกันทุกเครื่อง
 * เพื่อให้เครื่องสเปคต่ำ (เช่น จอ HMI / โน้ตบุ๊กการ์ดจอออนบอร์ด) ใช้ระดับต่ำได้ ส่วนเครื่องแรงใช้ระดับสูง
 * ครั้งแรกที่เปิด (ยังไม่เคยเลือก) เดาระดับจากสเปคเครื่อง: detectQuality()
 * เปลี่ยนระดับ = สร้างฉากใหม่ (factorySceneLoader)
 */
import { create } from 'zustand';

export type SceneQuality = 'low' | 'standard' | 'high';
export const QUALITIES: SceneQuality[] = ['low', 'standard', 'high'];
export const QLABEL: Record<SceneQuality, [string, string]> = { low: ['ต่ำ', 'Low'], standard: ['มาตรฐาน', 'Standard'], high: ['สูง', 'High'] };

export interface QualityPreset {
  /** ความละเอียดสูงสุด (เท่าของพิกเซลจอ) */
  dpr: number;
  antialias: boolean;
  /** เงาแบบเรียลไทม์ 0 = ปิด, ขนาด shadow map */
  shadow: 0 | 1024 | 2048;
  softShadow: boolean;
  /** สัดส่วนต้นไม้ป่ารอบนอกที่เก็บไว้ (ต้นไม้ใกล้โรงงานเก็บครบทุกระดับ) */
  trees: number;
  clouds: number;
  stars: number;
  /** ความละเอียดภาพ AO ที่อบไว้บนพื้น */
  ao: number;
  /** จำกัดเฟรมเรต (0 = ตามจอ) */
  fps: number;
}

export const QUALITY_PRESETS: Record<SceneQuality, QualityPreset> = {
  low: { dpr: 1, antialias: false, shadow: 0, softShadow: false, trees: 0.12, clouds: 20, stars: 700, ao: 1024, fps: 30 },
  standard: { dpr: 1.5, antialias: true, shadow: 1024, softShadow: false, trees: 0.45, clouds: 45, stars: 1500, ao: 2048, fps: 0 },
  high: { dpr: 2, antialias: true, shadow: 2048, softShadow: true, trees: 1, clouds: 80, stars: 2600, ao: 2048, fps: 0 },
};

const KEY = 'scene3d.quality';

/** เดาระดับจากสเปคเครื่อง: การ์ดจอซอฟต์แวร์/ออนบอร์ดรุ่นเก่า, RAM/CPU น้อย, มือถือ → ต่ำ/มาตรฐาน */
export function detectQuality(): SceneQuality {
  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const mem = nav.deviceMemory ?? 8, cpu = nav.hardwareConcurrency ?? 8;
    const mobile = /Android|iPhone|iPad|Mobile/i.test(nav.userAgent);
    let gpu = '';
    const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
    if (!gl) return 'low';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpu = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)).toLowerCase();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (/swiftshader|llvmpipe|software|basic render|microsoft basic/.test(gpu)) return 'low';
    if (mem <= 2 || cpu <= 2) return 'low';
    const igpu = /intel.*(hd|uhd) graphics|mali|adreno [1-5]\d\d|powervr|videocore/.test(gpu) && !/arc|iris xe/.test(gpu);
    if (mobile || igpu || mem <= 4 || cpu <= 4) return 'standard';
    return 'high';
  } catch {
    return 'standard';
  }
}

function initial(): { q: SceneQuality; auto: boolean } {
  try {
    const v = localStorage.getItem(KEY);
    if (v && (QUALITIES as string[]).includes(v)) return { q: v as SceneQuality, auto: false };
  } catch {
    /* localStorage ใช้ไม่ได้ */
  }
  return { q: detectQuality(), auto: true };
}

interface QualityState {
  q: SceneQuality;
  /** true = ยังไม่เคยเลือกเอง (ใช้ค่าที่เดาจากสเปคเครื่อง) */
  auto: boolean;
  set: (q: SceneQuality) => void;
}

export const useSceneQuality = create<QualityState>((set) => ({
  ...initial(),
  set: (q) => {
    try {
      localStorage.setItem(KEY, q);
    } catch {
      /* ignore */
    }
    set({ q, auto: false });
  },
}));

export const getSceneQuality = () => useSceneQuality.getState().q;
