import type { TFunction } from 'i18next';

/** ข้อความข้อผิดพลาด Modbus (รหัส exception ของอุปกรณ์ / ข้อความจาก backend) พร้อมคำแนะนำ */
export function modbusErrorText(t: TFunction, code: string | null | undefined): string {
  if (!code) return '';
  const k = 'page.settings_devices.mqtt.mb_err';
  if (/^[a-z_]+$/.test(code)) return t(`${k}.${code}`, { defaultValue: code });
  if (/TimeoutError/.test(code)) return `${t(`${k}.timeout`)} (${code})`;
  if (/^connect /.test(code)) return `${t(`${k}.connect`)} (${code})`;
  return code;
}

/** ค่าที่อ่านได้ของ 1 register สำหรับแสดงผล — RAW×2 แสดงเป็นเลขฐาน 16 ด้วย */
export function formatRegValue(v: unknown): string {
  if (Array.isArray(v)) {
    // RAW×2: แสดงทั้งแบบ bcd_hex (ฐาน 16) และ int_frac (reg0 + reg1/10000) ให้เลือกชนิดถอดค่าได้ถูก
    const hex = v.map((x) => Number(x).toString(16).toUpperCase().padStart(4, '0'));
    const intFrac = v.length === 2 && Number(v[1]) <= 9999 ? ` · int_frac ${v[0]}.${String(v[1]).padStart(4, '0')}` : '';
    return `[${v.join(', ')}] · bcd_hex ${hex.join('.')}${intFrac}`;
  }
  if (typeof v === 'number') return String(Math.round(v * 1e6) / 1e6);
  return v === undefined || v === null ? '—' : String(v);
}
