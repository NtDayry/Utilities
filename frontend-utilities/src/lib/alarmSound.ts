/**
 * เสียงเตือน alarm — สร้างเสียงเองด้วย Web Audio (ไม่ต้องมีไฟล์เสียง)
 *   เสียงที่เลือกได้: SOUND_IDS ใน lib/alarmDisplay.ts ; เลือกเสียง / ความดัง / ดังซ้ำ แยกตามความรุนแรงในหน้าตั้งค่า
 *   ปิดเสียงเฉพาะเครื่อง (เช่นเครื่องในสำนักงาน) ได้ที่ปุ่มลำโพงในกระดิ่ง — เก็บในเครื่องนั้น (localStorage)
 * เบราว์เซอร์อนุญาตให้เล่นเสียงหลังผู้ใช้คลิก/กดปุ่มบนหน้าเว็บอย่างน้อยหนึ่งครั้งเท่านั้น → รอการคลิกแรกแล้วค่อยดัง
 */
import { useSyncExternalStore } from 'react';
import type { SoundId } from '@/lib/alarmDisplay';

const MUTE_KEY = 'utilities.alarmMute';

let muted = (() => {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
})();
const listeners = new Set<() => void>();
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
}

/** ปลดล็อกเสียงของเบราว์เซอร์ (ต้องเรียกจากการคลิก / กดปุ่ม) */
export function unlockAudio() {
  audio();
}
// คลิกแรกบนหน้าเว็บ → ปลดล็อกเสียงไว้ล่วงหน้า (alarm ที่เกิดทีหลังจะดังได้ทันที)
if (typeof window !== 'undefined') {
  const once = () => unlockAudio();
  window.addEventListener('pointerdown', once, { once: true, capture: true });
  window.addEventListener('keydown', once, { once: true, capture: true });
}

export const audioReady = () => ctx?.state === 'running';

/** ปิดเสียงเฉพาะเครื่องนี้ */
export function setAlarmMuted(v: boolean) {
  muted = v;
  try {
    localStorage.setItem(MUTE_KEY, v ? '1' : '0');
  } catch {
    /* ใช้ได้เฉพาะรอบนี้ */
  }
  if (!v) unlockAudio();
  listeners.forEach((fn) => fn());
}
export const isAlarmMuted = () => muted;
export const useAlarmMuted = () =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => muted,
  );

/* ---------------------------------- เสียงแต่ละแบบ ---------------------------------- */

type Wave = OscillatorType;
/** โทนเดียว: ความถี่เริ่ม → ความถี่จบ (สไลด์) */
function tone(a: AudioContext, out: AudioNode, t: number, dur: number, f0: number, f1 = f0, wave: Wave = 'square', peak = 1) {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = wave;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.linearRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + Math.min(0.02, dur / 4));
  g.gain.setValueAtTime(peak, t + Math.max(0.02, dur - 0.04));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
}
/** เสียงกระดิ่ง/ระฆัง: เสียงหลัก + ฮาร์มอนิก ค่อย ๆ จางยาว */
function ring(a: AudioContext, out: AudioNode, t: number, f: number, decay: number, peak = 1) {
  for (const [mul, amp] of [
    [1, 1],
    [2.76, 0.4],
    [5.4, 0.15],
  ]) {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = 'sine';
    o.frequency.value = f * mul;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak * amp, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + decay + 0.05);
  }
}

/** เสียงดีด/มาริมบา (แจ้งข้อความ): โทนใส ขึ้นเร็ว จางเร็ว + ฮาร์มอนิกเบา ๆ */
function pluck(a: AudioContext, out: AudioNode, t: number, f: number, decay: number, peak = 1) {
  for (const [mul, amp, wave] of [
    [1, 1, 'sine'],
    [2, 0.25, 'sine'],
    [4, 0.08, 'triangle'],
  ] as [number, number, Wave][]) {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = wave;
    o.frequency.value = f * mul;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak * amp, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay / mul ** 0.3);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + decay + 0.05);
  }
}

const PATTERNS: Record<SoundId, (a: AudioContext, out: AudioNode, t: number) => number> = {
  /** ไซเรน: เสียงขึ้น-ลง 2 รอบ */
  siren: (a, o, t) => {
    tone(a, o, t, 0.55, 650, 1250, 'sawtooth', 0.55);
    tone(a, o, t + 0.55, 0.55, 1250, 650, 'sawtooth', 0.55);
    tone(a, o, t + 1.1, 0.55, 650, 1250, 'sawtooth', 0.55);
    tone(a, o, t + 1.65, 0.55, 1250, 650, 'sawtooth', 0.55);
    return 2.2;
  },
  /** แตรเตือนโรงงาน: เสียงทุ้มหนา 2 ครั้ง */
  klaxon: (a, o, t) => {
    for (const s of [0, 0.7]) {
      tone(a, o, t + s, 0.5, 220, 220, 'sawtooth', 0.5);
      tone(a, o, t + s, 0.5, 277, 277, 'square', 0.3);
    }
    return 1.2;
  },
  /** กระดิ่งไฟไหม้ (กระดิ่งไฟฟ้า): ตีถี่ ~20 ครั้ง/วินาที ต่อเนื่อง 2 วินาที */
  fire: (a, o, t) => {
    for (let i = 0; i < 40; i++) ring(a, o, t + i * 0.05, 1450, 0.22, 0.55);
    return 2.1;
  },
  /** สัญญาณอพยพ Temporal-3 (ISO 8201 / NFPA 72): ดัง 0.5 วิ เว้น 0.5 วิ × 3 แล้วเงียบ 1.5 วิ */
  evac: (a, o, t) => {
    for (const s of [0, 1, 2]) {
      tone(a, o, t + s, 0.5, 520, 520, 'square', 0.5);
      tone(a, o, t + s, 0.5, 1040, 1040, 'sawtooth', 0.25);
    }
    return 3.75; // + 0.25 ระหว่างรอบ = เงียบ 1.5 วิ ก่อนรอบถัดไป
  },
  /** หวูดเตือนภัย (whoop): เสียงกวาดขึ้นเร็ว 2 ครั้ง */
  whoop: (a, o, t) => {
    tone(a, o, t, 0.85, 450, 1300, 'sawtooth', 0.55);
    tone(a, o, t + 1.0, 0.85, 450, 1300, 'sawtooth', 0.55);
    return 1.9;
  },
  /** เตือนภัยสลับสูง-ต่ำ (hi-lo) แบบสัญญาณโรงงาน/รถฉุกเฉิน */
  hilo: (a, o, t) => {
    for (let i = 0; i < 8; i++) tone(a, o, t + i * 0.25, 0.25, i % 2 ? 800 : 970, i % 2 ? 800 : 970, 'square', 0.6);
    return 2.0;
  },
  /** เตือนความสำคัญสูงตาม IEC 60601-1-8: 10 จังหวะ (3 + 2 … 3 + 2) โน้ต C-E-G-G-C */
  priority: (a, o, t) => {
    const notes = [523, 659, 784, 784, 1047];
    const at = [0, 0.18, 0.36, 0.7, 0.88];
    for (const burst of [0, 1.35]) notes.forEach((f, i) => tone(a, o, t + burst + at[i], 0.14, f, f, 'square', 0.7));
    return 2.4;
  },
  /** ข้อความเข้า: ติ๊ง-ติ๊ง 2 โน้ตขึ้น (โทนใสแบบแอปแชต) */
  message: (a, o, t) => {
    pluck(a, o, t, 1319, 0.35, 0.9);
    pluck(a, o, t + 0.13, 1760, 0.5, 0.9);
    return 0.65;
  },
  /** ป๊อปข้อความ: เสียงฟองป๊อปสั้น 2 ครั้ง */
  bubble: (a, o, t) => {
    tone(a, o, t, 0.07, 500, 1200, 'sine', 1);
    tone(a, o, t + 0.11, 0.08, 700, 1600, 'sine', 1);
    return 0.25;
  },
  /** บี๊บสองโทน */
  beep2: (a, o, t) => {
    tone(a, o, t, 0.18, 880);
    tone(a, o, t + 0.22, 0.18, 660);
    return 0.45;
  },
  /** บี๊บเร็ว 3 ครั้ง */
  triple: (a, o, t) => {
    for (const s of [0, 0.16, 0.32]) tone(a, o, t + s, 0.1, 1500, 1500, 'square', 0.8);
    return 0.45;
  },
  /** พัลส์ทุ้ม 2 ครั้ง */
  pulse: (a, o, t) => {
    tone(a, o, t, 0.25, 440, 440, 'triangle', 1);
    tone(a, o, t + 0.4, 0.25, 440, 440, 'triangle', 1);
    return 0.7;
  },
  /** เสียงชาม 3 โน้ตขึ้น */
  chime: (a, o, t) => {
    ring(a, o, t, 784, 0.9, 0.7);
    ring(a, o, t + 0.18, 988, 0.9, 0.7);
    ring(a, o, t + 0.36, 1319, 1.2, 0.7);
    return 1.6;
  },
  /** ระฆังลงต่ำ 2 ครั้ง */
  bell: (a, o, t) => {
    ring(a, o, t, 660, 1.4, 0.9);
    ring(a, o, t + 0.6, 523, 1.6, 0.9);
    return 2.2;
  },
  /** ติ๊งสั้น ๆ ครั้งเดียว */
  ping: (a, o, t) => {
    ring(a, o, t, 1760, 0.5, 0.8);
    return 0.5;
  },
};

/* ---------------------------------- ทางออกเสียง ---------------------------------- */

/** ความดังเพิ่มต่อแบบเสียง (เสียงคลื่น sine อย่างระฆัง/ชาม เบากว่าคลื่นเหลี่ยมมาก) */
const BOOST: Partial<Record<SoundId, number>> = { chime: 2.2, bell: 2.2, ping: 2.2, pulse: 1.4, fire: 1.6, message: 2.4, bubble: 2.2 };
/** ความดังสูงสุด (volume 100) ก่อนเข้า limiter — limiter กันเสียงแตกเมื่อดังมาก */
const MAX_GAIN = 1.6;

let limiter: DynamicsCompressorNode | null = null;
function output(a: AudioContext): AudioNode {
  if (!limiter || limiter.context !== a) {
    limiter = a.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 4;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.15;
    limiter.connect(a.destination);
  }
  return limiter;
}

type Channel = 'alarm' | 'preview';
interface Playing {
  channel: Channel;
  master: GainNode;
  timers: ReturnType<typeof setTimeout>[];
}
const playing = new Set<Playing>();

function stopOne(p: Playing) {
  p.timers.forEach(clearTimeout);
  playing.delete(p);
  try {
    const a = p.master.context;
    p.master.gain.cancelScheduledValues(a.currentTime);
    p.master.gain.setTargetAtTime(0, a.currentTime, 0.01); // ลดเสียงลงเร็ว ๆ ไม่ให้มีเสียงคลิก
    setTimeout(() => p.master.disconnect(), 80);
  } catch {
    /* ปิดไปแล้ว */
  }
}

/** หยุดเสียงที่กำลังดังทันที (channel: 'alarm' = เสียงเตือนจริง ; 'preview' = ปุ่มเล่นเสียงในหน้าตั้งค่า ; ไม่ระบุ = ทั้งหมด) */
export function stopAlarmSounds(channel?: Channel) {
  [...playing].filter((p) => !channel || p.channel === channel).forEach(stopOne);
}

/** รอให้เบราว์เซอร์ปลดล็อกเสียง (เรียกจากการคลิก) */
export async function ensureAudio(): Promise<boolean> {
  const a = audio();
  if (!a) return false;
  if (a.state !== 'running') await a.resume().catch(() => {});
  return a.state === 'running';
}

function start(id: SoundId, volume: number, channel: Channel, loopSec: number): Playing | null {
  const a = audio();
  if (!a || a.state !== 'running') return null;
  const master = a.createGain();
  master.gain.value = (Math.max(0, Math.min(100, volume)) / 100) * MAX_GAIN * (BOOST[id] ?? 1);
  master.connect(output(a));
  const p: Playing = { channel, master, timers: [] };
  playing.add(p);
  const pattern = PATTERNS[id] ?? PATTERNS.beep2;
  // เล่นต่อกันจนครบ loopSec (0 = รอบเดียว)
  let t = a.currentTime + 0.03;
  const end = t + loopSec;
  do {
    t += pattern(a, master, t) + 0.25;
  } while (loopSec > 0 && t < end);
  const stopAt = (loopSec > 0 ? Math.min(t, end + 0.3) : t) - a.currentTime;
  p.timers.push(setTimeout(() => stopOne(p), stopAt * 1000 + 300));
  return p;
}

/**
 * เสียงเตือนจริง (ดังหนึ่งรอบ) — คืน false ถ้ายังเล่นไม่ได้ (เบราว์เซอร์ยังล็อกเสียง / ปิดเสียงเครื่องนี้)
 */
export function playAlarmSound(id: SoundId, volume: number): boolean {
  if (muted) return false;
  return start(id, volume, 'alarm', 0) !== null;
}

/**
 * ปุ่ม "เล่นเสียง" ในหน้าตั้งค่า: เล่นวนต่อเนื่อง seconds วินาที (เล่นแม้ปิดเสียงเครื่องนี้ไว้) ; เรียก onEnd เมื่อจบเอง
 * คืนฟังก์ชันหยุด
 */
export async function previewAlarmSound(id: SoundId, volume: number, seconds: number, onEnd: () => void): Promise<() => void> {
  stopAlarmSounds('preview');
  if (!(await ensureAudio())) {
    onEnd();
    return () => {};
  }
  const p = start(id, volume, 'preview', seconds);
  if (!p) {
    onEnd();
    return () => {};
  }
  p.timers.push(setTimeout(onEnd, seconds * 1000 + 300));
  return () => {
    stopOne(p);
    onEnd();
  };
}
