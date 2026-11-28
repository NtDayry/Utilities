/**
 * ติดตามว่าเรียก API สำเร็จล่าสุดเมื่อไร / ล้มเหลวต่อเนื่องมาตั้งแต่เมื่อไร (ใช้กับตัวเฝ้าการเชื่อมต่อของจอมอนิเตอร์)
 *
 * ล้มเหลว = ติดต่อเซิร์ฟเวอร์ไม่ได้ (network / timeout) หรือเซิร์ฟเวอร์ตอบ 5xx
 * 4xx ไม่นับ (เซิร์ฟเวอร์ยังตอบได้ปกติ แค่คำขอไม่ถูกต้อง / ไม่มีสิทธิ์)
 */
let lastOkAt: number | null = null;
let failingSince: number | null = null;

export function recordApiOk(): void {
  lastOkAt = Date.now();
  failingSince = null;
}

export function recordApiFailure(): void {
  if (failingSince === null) failingSince = Date.now();
}

/** เรียก API ไม่สำเร็จต่อเนื่องมาตั้งแต่เมื่อไร (null = ตอนนี้ปกติ) */
export function apiFailingSince(): number | null {
  return failingSince;
}

export function apiLastOkAt(): number | null {
  return lastOkAt;
}

/** error ของ axios นี้หมายถึงติดต่อเซิร์ฟเวอร์ไม่ได้ / เซิร์ฟเวอร์มีปัญหา (ไม่ใช่ 4xx) */
export function isServerUnavailable(error: unknown): boolean {
  const e = error as { response?: { status?: number }; code?: string } | null;
  if (e?.code === 'ERR_CANCELED') return false; // หน้าเว็บยกเลิกเอง (เช่น เปลี่ยนหน้า)
  const status = e?.response?.status;
  return status === undefined || status >= 500;
}
