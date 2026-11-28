import { useEffect, useMemo, useState } from 'react';
import { getHistoryAggregate, getPointsLatest, getPointsSummary } from '@/api/utilities/utilitiesApi';
import { usePointsStore } from '@/store/points';
import { backendBridge } from '@/lib/mqtt/backendBridge';
import type { AggregateResponse, HistoryAggregate, PointDomain, PointLatest, PointsSummary } from '@/types/point.types';

/** รายการจุดของระบบ (โหลดจากฐานข้อมูลครั้งแรกที่ใช้) */
export function usePoints(domain: PointDomain) {
  const st = usePointsStore((s) => s.domains[domain]);
  const load = usePointsStore((s) => s.load);
  useEffect(() => {
    load(domain).catch((e) => console.error(`[points] load ${domain} failed:`, e));
  }, [domain, load]);
  return st;
}

/** เรียก fetcher ซ้ำทุก intervalMs (หยุดเมื่อ component ถูกถอด) — คืนค่าล่าสุดที่ได้ + error */
function usePolling<T>(fetcher: (() => Promise<T>) | null, intervalMs: number, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!fetcher) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const run = () => {
      fetcher()
        .then((d) => {
          if (!alive) return;
          setData(d);
          setError(null);
        })
        .catch((e) => {
          if (!alive) return;
          setError(e?.message ?? 'load_failed');
        })
        .finally(() => {
          if (alive) timer = setTimeout(run, intervalMs);
        });
    };
    run();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, intervalMs, tick]);
  return { data, error, reload: () => setTick((n) => n + 1) };
}

/**
 * ค่าล่าสุดของทุกจุด (backend อ่านจาก MQTT)
 *
 * ปกติรับผ่าน WebSocket: backend ส่ง snapshot ตอนเริ่ม แล้วส่งเฉพาะจุดที่เปลี่ยน (ภายใน ~1 วินาที) — ไม่ต้อง poll
 * สำรอง: poll GET /points/{domain}/latest ทุก intervalMs เฉพาะตอนที่ยังไม่ได้รับค่าทาง WebSocket
 * (WebSocket หลุด / กำลังต่อใหม่ / backend รุ่นเก่าที่ยังไม่รองรับ)
 */
export function usePointsLatest(domain: PointDomain | 'water', intervalMs = 5_000): Record<string, PointLatest> {
  const [data, setData] = useState<Record<string, PointLatest>>({});
  // ได้รับค่าทาง WebSocket แล้ว (และการเชื่อมต่อยังเปิดอยู่) → หยุด poll
  const [pushOk, setPushOk] = useState(false);

  useEffect(() => {
    setPushOk(false);
    const offPoints = backendBridge.watchPoints(domain, (items) => {
      setData(items);
      setPushOk(true);
    });
    const offConn = backendBridge.onConnection((h) => {
      if (h.ws !== 'open') setPushOk(false);
    });
    return () => {
      offPoints();
      offConn();
    };
  }, [domain]);

  useEffect(() => {
    if (pushOk) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const run = () => {
      getPointsLatest(domain)
        .then((d) => alive && setData(d))
        .catch((e) => console.warn(`[points] latest ${domain} failed:`, e))
        .finally(() => {
          if (alive) timer = setTimeout(run, intervalMs);
        });
    };
    run();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [domain, pushOk, intervalMs]);

  return data;
}

/** ยอดวันนี้ / เมื่อวาน / เดือนนี้ — อัปเดตทุก 1 นาที */
export function usePointsSummary(domain: PointDomain | 'water', intervalMs = 60_000): PointsSummary | null {
  return usePolling(() => getPointsSummary(domain), intervalMs, [domain]).data;
}

/**
 * ข้อมูลย้อนหลังแบบรวมช่วง (กราฟ) — ช่วงเวลาเลื่อนตามเวลาปัจจุบัน: [now − spanMs, now]
 * series ว่าง = ไม่ดึง ; refreshMs = ดึงใหม่ทุกกี่ ms
 */
export function useHistory(
  domain: PointDomain | 'water',
  series: { id: string; metric: string }[],
  aggregate: HistoryAggregate,
  spanMs: number,
  refreshMs = 300_000,
): { data: AggregateResponse | null; error: string | null } {
  const key = useMemo(() => JSON.stringify(series), [series]);
  const fetcher = series.length
    ? () => {
        const stop = Date.now();
        return getHistoryAggregate({ domain, series: JSON.parse(key), aggregate, start: new Date(stop - spanMs).toISOString(), stop: new Date(stop).toISOString() });
      }
    : null;
  const { data, error } = usePolling(fetcher, refreshMs, [domain, key, aggregate, spanMs]);
  return { data: series.length ? data : null, error };
}

/** ยอดของ metric ในช่วง: มิเตอร์สะสม (counter) ก่อน ถ้าไม่มี = อินทิเกรตอัตรา */
export function periodTotal(summary: PointsSummary | null, id: string, counter: string | null, rate: string | null, period: 'today' | 'yesterday' | 'month'): number | null {
  const p = summary?.points[id];
  if (!p) return null;
  if (counter && p.counter[counter]?.[period] != null) return p.counter[counter][period];
  if (rate && p.integral[rate]?.[period] != null) return p.integral[rate][period];
  return null;
}
