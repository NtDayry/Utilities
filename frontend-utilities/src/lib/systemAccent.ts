/**
 * สีประจำระบบ — ใช้กับไอคอนหัวการ์ดทุกใบในหน้า dashboard ของระบบนั้น (สีเดียวทั้งหน้า ไม่เปลี่ยนตามสถานะ)
 * สถานะแจ้งเตือนแสดงด้วยป้ายสถานะ / ตัวเลข / กรอบการ์ดแทน
 *  - tile: กล่องไอคอนทึบ (KpiCard / StatusCard)
 *  - text: ไอคอนเส้นบนหัว Panel / Card
 */
export type SystemAccentKey = 'electrical' | 'wastewater' | 'water_supply' | 'purified_water' | 'solar' | 'boiler' | 'chiller';

export const SYSTEM_ACCENT: Record<SystemAccentKey, { tile: string; text: string }> = {
  electrical: { tile: 'bg-amber-500 text-white', text: 'text-amber-500' },
  wastewater: { tile: 'bg-teal-500 text-white', text: 'text-teal-500' },
  water_supply: { tile: 'bg-sky-500 text-white', text: 'text-sky-500' },
  purified_water: { tile: 'bg-emerald-500 text-white', text: 'text-emerald-500' },
  solar: { tile: 'bg-yellow-500 text-white', text: 'text-yellow-500' },
  boiler: { tile: 'bg-orange-500 text-white', text: 'text-orange-500' },
  chiller: { tile: 'bg-cyan-500 text-white', text: 'text-cyan-500' },
};
