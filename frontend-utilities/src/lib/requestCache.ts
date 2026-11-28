/**
 * รวม GET ที่เหมือนกันให้เหลือ request เดียว + จำผลไว้สั้นๆ
 *
 * ใช้กับข้อมูลที่หลาย component โหลดพร้อมกันตอนเปิดหน้า (เช่น sensors/configs, alerts/rules)
 * - เรียกซ้ำระหว่างที่ request แรกยังไม่จบ → ได้ promise เดียวกัน
 * - เรียกซ้ำภายใน ttlMs หลังได้ผล → ใช้ผลเดิม (กัน React StrictMode / หลาย component เรียกต่อกัน)
 * - ถ้า request ล้มเหลว ไม่จำผล ครั้งถัดไปยิงใหม่
 * - หลังแก้ไขข้อมูล (PUT/POST/DELETE) ให้เรียก invalidate(prefix) เพื่อโหลดใหม่ทันที
 */
const DEFAULT_TTL_MS = 5000;

type Entry = { promise: Promise<unknown>; expires: number };
const entries = new Map<string, Entry>();

export function cachedRequest<T>(key: string, fetcher: () => Promise<T>, ttlMs = DEFAULT_TTL_MS): Promise<T> {
  const now = Date.now();
  const hit = entries.get(key);
  if (hit && hit.expires > now) return hit.promise as Promise<T>;

  // ระหว่างรอผล: ถือว่ายังไม่หมดอายุ (ทุกคนที่เรียกระหว่างนี้ได้ promise เดียวกัน)
  const entry: Entry = { promise: Promise.resolve(), expires: Number.POSITIVE_INFINITY };
  entry.promise = fetcher().then(
    (data) => {
      if (entries.get(key) === entry) entry.expires = Date.now() + ttlMs;
      return data;
    },
    (err) => {
      if (entries.get(key) === entry) entries.delete(key);
      throw err;
    },
  );
  entries.set(key, entry);
  return entry.promise as Promise<T>;
}

/** ลบผลที่จำไว้ทุก key ที่ขึ้นต้นด้วย prefix */
export function invalidateRequests(prefix: string): void {
  for (const key of [...entries.keys()]) {
    if (key.startsWith(prefix)) entries.delete(key);
  }
}
