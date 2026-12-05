import { useEffect, useState } from 'react';

/**
 * true เมื่อไม่มีข้อมูล หรือข้อมูลล่าสุดเก่ากว่า `staleMs`
 * ต่างจาก useNow(1000): re-render เฉพาะตอนสถานะเปลี่ยน (ตั้ง timer ไว้ที่เวลาที่จะเริ่มค้าง) ไม่ใช่ทุกวินาที
 */
export function useIsStale(lastUpdate: number | null, staleMs: number): boolean {
  const calc = () => lastUpdate === null || Date.now() - lastUpdate > staleMs;
  const [stale, setStale] = useState(calc);
  useEffect(() => {
    if (lastUpdate === null) {
      setStale(true);
      return;
    }
    const left = lastUpdate + staleMs - Date.now();
    if (left < 0) {
      setStale(true);
      return;
    }
    setStale(false);
    const id = setTimeout(() => setStale(true), left + 1);
    return () => clearTimeout(id);
  }, [lastUpdate, staleMs]);
  return stale;
}
