/**
 * ระบบที่ใช้ "หน่วย + ค่าที่อ่านแบบตั้งเอง" (Boiler / โซลาร์เซลล์) — ค่าคงที่ของแต่ละระบบ (ใช้โดย pages/boiler, pages/solar และ components/free-system)
 * ค่าที่แสดงทั้งหมดมาจาก backend (ค่าล่าสุด / ข้อมูลย้อนหลัง) — ไม่มีข้อมูลจำลอง
 */
import { URL } from '@/api';
import type { PointConfig, PointLatest } from '@/types/point.types';
import { valueOf } from '@/lib/points/wastewater';

export type FreeSystem = 'boiler' | 'solar' | 'chiller';

export interface FreeSystemDef {
  domain: FreeSystem;
  /** gradient ของ PageHero */
  gradient: string;
  /** สีพื้นไอคอนการ์ด */
  tile: string;
  /** สีกราฟ */
  chart: string[];
  dashboard: string;
  reports: string;
  mqtt: string;
  alarms: string;
  unitRoute: string;
}

export const FREE_SYSTEMS: Record<FreeSystem, FreeSystemDef> = {
  boiler: {
    domain: 'boiler',
    gradient: 'from-orange-500 to-brand-500',
    tile: 'bg-orange-500 text-white',
    chart: ['#f97316', '#0ea5e9', '#14b8a6', '#a855f7'],
    dashboard: URL.BOILER_DASHBOARD,
    reports: URL.BOILER_REPORTS,
    mqtt: URL.BOILER_MQTT,
    alarms: URL.BOILER_ALARMS,
    unitRoute: URL.BOILER_UNIT_ROUTE,
  },
  solar: {
    domain: 'solar',
    gradient: 'from-yellow-400 to-brand-500',
    tile: 'bg-yellow-500 text-white',
    chart: ['#eab308', '#f97316', '#22c55e', '#0ea5e9'],
    dashboard: URL.SOLAR_DASHBOARD,
    reports: URL.SOLAR_REPORTS,
    mqtt: URL.SOLAR_MQTT,
    alarms: URL.SOLAR_ALARMS,
    unitRoute: URL.SOLAR_UNIT_ROUTE,
  },
  chiller: {
    domain: 'chiller',
    gradient: 'from-cyan-500 to-brand-500',
    tile: 'bg-cyan-500 text-white',
    chart: ['#06b6d4', '#f97316', '#6366f1', '#22c55e'],
    dashboard: URL.CHILLER,
    reports: URL.CHILLER_REPORTS,
    mqtt: URL.CHILLER_MQTT,
    alarms: URL.CHILLER_ALARMS,
    // หน้ารายละเอียดชิลเลอร์ = /chiller?id=<จุด> (หน้าระบบชิลเลอร์)
    unitRoute: URL.CHILLER_UNIT_ROUTE,
  },
};

export const freeUnitPath = (domain: FreeSystem, id: string) => FREE_SYSTEMS[domain].unitRoute.replace(':unitKey', encodeURIComponent(id));
export const boilerUnitPath = (id: string) => freeUnitPath('boiler', id);
export const solarUnitPath = (id: string) => freeUnitPath('solar', id);
/** หน้า Monitoring ของจุดโซลาร์ (อินเวอร์เตอร์ / สตริง PV แบบ FusionSolar) */
export const solarMonitoringPath = (id: string) => URL.SOLAR_UNIT_MONITORING_ROUTE.replace(':unitKey', encodeURIComponent(id));

/** ค่าของ key ที่หน่วยแรกมี (เปิดใช้) */
export function firstValue(units: PointConfig[], latest: Record<string, PointLatest>, key: string): number | null {
  for (const u of units) {
    if (!u.fields.some((f) => f.key === key && f.enabled)) continue;
    const v = valueOf(latest[u.id], key);
    if (v !== null) return v;
  }
  return null;
}

/** ผลรวมของ key ทุกหน่วย (null = ไม่มีหน่วยใดส่งค่า) */
export function sumValue(units: PointConfig[], latest: Record<string, PointLatest>, key: string): number | null {
  let sum: number | null = null;
  for (const u of units) {
    if (!u.fields.some((f) => f.key === key && f.enabled)) continue;
    const v = valueOf(latest[u.id], key);
    if (v !== null) sum = (sum ?? 0) + v;
  }
  return sum;
}
