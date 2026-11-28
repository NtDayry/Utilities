/**
 * ตัวเฝ้าการเชื่อมต่อสำหรับจอมอนิเตอร์ที่เปิด 24/7
 *
 * 1) แถบเตือนเด่นด้านบนจอ เมื่อขาดการเชื่อมต่อเกิน 1 นาที — ข้อมูลบนจออาจค้าง ไม่ใช่ค่าปัจจุบัน
 *    - WebSocket (ค่าสด / alarm) หลุดและยังต่อกลับไม่ได้ ขณะที่หน้าเว็บต้องใช้
 *    - หรือเรียก API ไม่สำเร็จต่อเนื่อง (ติดต่อไม่ได้ / 5xx)
 *    หายเองเมื่อกลับมาเชื่อมต่อได้ (ระบบต่อใหม่อัตโนมัติอยู่แล้ว)
 *
 * 2) โหลดหน้าใหม่วันละครั้งช่วงตี 3 — กันหน่วยความจำของเบราว์เซอร์ / ฉาก 3D โตสะสมเมื่อเปิดทิ้งไว้หลายวัน
 *    โหลดใหม่เฉพาะเมื่อเซิร์ฟเวอร์ตอบปกติ (ถ้าโหลดตอนเซิร์ฟเวอร์ล่ม เบราว์เซอร์จะค้างที่หน้า error และไม่กลับมาเอง)
 *    และไม่มีใครกำลังพิมพ์ในช่องกรอกข้อมูล
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '@/api';
import { backendBridge } from '@/lib/mqtt/backendBridge';
import { apiFailingSince } from '@/lib/connectionHealth';

const CHECK_EVERY_MS = 5_000;
/** หลุดสั้นๆ (เช่น restart backend) ไม่ต้องเตือน */
const WARN_AFTER_MS = 60_000;

const NIGHTLY_RELOAD_HOUR = 3;
/** เพิ่งเปิดหน้าไม่นาน ไม่ต้องโหลดใหม่ */
const MIN_UPTIME_BEFORE_RELOAD_MS = 2 * 60 * 60_000;
const RELOAD_CHECK_EVERY_MS = 60_000;
const RELOAD_KEY = 'utilities-nightly-reload';
const pageLoadedAt = Date.now();

/** เริ่มขาดการเชื่อมต่อตั้งแต่เมื่อไร (null = ปกติ หรือยังไม่นานพอที่จะเตือน) */
function problemSince(now: number): number | null {
  const candidates: number[] = [];
  const h = backendBridge.health();
  if (h.wanted && h.ws !== 'open') candidates.push(h.since);
  const apiSince = apiFailingSince();
  if (apiSince !== null) candidates.push(apiSince);
  if (candidates.length === 0) return null;
  const since = Math.min(...candidates);
  return now - since >= WARN_AFTER_MS ? since : null;
}

const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function isTyping(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

/** เซิร์ฟเวอร์พร้อมจริงไหม: หน้าเว็บ (nginx / vite) + API */
async function serverReady(): Promise<boolean> {
  try {
    const page = await fetch('/', { cache: 'no-store' });
    if (!page.ok) return false;
    await api.get('/utilities/health', { timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
}

function useNightlyReload() {
  useEffect(() => {
    let busy = false;
    const check = async () => {
      const now = new Date();
      if (busy || now.getHours() !== NIGHTLY_RELOAD_HOUR) return;
      if (Date.now() - pageLoadedAt < MIN_UPTIME_BEFORE_RELOAD_MS) return;
      const today = localDate(now);
      let done: string | null = null;
      try {
        done = localStorage.getItem(RELOAD_KEY);
      } catch {
        /* ignore */
      }
      if (done === today || isTyping()) return;
      busy = true;
      try {
        if (!(await serverReady())) return; // ลองใหม่รอบถัดไป (ภายในชั่วโมงนี้)
        try {
          localStorage.setItem(RELOAD_KEY, today);
        } catch {
          /* ignore */
        }
        window.location.reload();
      } finally {
        busy = false;
      }
    };
    const id = setInterval(() => void check(), RELOAD_CHECK_EVERY_MS);
    return () => clearInterval(id);
  }, []);
}

export default function ConnectionWatchdog() {
  const { t } = useTranslation();
  const [since, setSince] = useState<number | null>(null);

  useNightlyReload();

  useEffect(() => {
    const check = () => setSince(problemSince(Date.now()));
    check();
    const id = setInterval(check, CHECK_EVERY_MS);
    // ต่อกลับได้แล้ว → ซ่อนแถบทันที ไม่ต้องรอรอบถัดไป
    const off = backendBridge.onConnection(() => check());
    return () => {
      clearInterval(id);
      off();
    };
  }, []);

  if (since === null) return null;
  const time = new Date(since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-[100000] flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-red-600 px-4 py-3 text-center text-white shadow-lg"
    >
      <span className="relative flex h-3 w-3">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
        <span className="relative inline-flex h-3 w-3 rounded-full bg-white" />
      </span>
      <strong className="text-base font-semibold">{t('connection.lost_title')}</strong>
      <span className="text-sm opacity-90">{t('connection.lost_detail', { time })}</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-md bg-white/20 px-3 py-1 text-sm font-medium hover:bg-white/30"
      >
        {t('connection.reload')}
      </button>
    </div>
  );
}
