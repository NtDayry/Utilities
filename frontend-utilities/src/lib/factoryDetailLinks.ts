import { URL } from '@/api';
import { primaryOf, type MeterKey } from '@/lib/factorySensors';
import { TANK_SITES } from '@/lib/waterTanks';
import { WW_UNITS, wwUnitPath } from '@/lib/wastewaterUnits';
import { ELECTRICAL_POINTS, electricalDetailPath } from '@/lib/electricalPoints';
import { boilerUnitPath, solarUnitPath } from '@/lib/points/freeSystems';
import { chillerUnitPath } from '@/lib/chiller';

// วัตถุบนแผนผังที่มีเซ็นเซอร์ -> key ของมิเตอร์ (ใช้ร่วมกันระหว่างหน้าแผนผังและหน้าตั้งค่า)
export const METER_OF: Record<string, MeterKey[]> = {
  o_wmeter: ['water'],
  o_emeter: ['power'],
  o_tr1: ['tr1'],
  o_tr2: ['tr2'],
  o_tr3: ['tr3'],
  o_tr4: ['tr4'],
  o_tr5: ['tr5'],
  o_tank14: ['tank14'],
  o_pool: ['pool'],
  o_b5tank: ['b5tank'],
  o_pump: ['pump'],
  o_b5chiller: ['b5chiller'],
  o_chiller: ['chiller'],
  r_cda: ['cda'],
  r_pw: ['pwtank'],
  o_whtank: ['whtank'],
  o_wt_final: ['ww_final'],
  o_wt_sbr: ['ww_sbr'],
  o_wt_sand: ['ww_sand'],
  o_wt_eq: ['ww_eq'],
  o_gen: ['gen'],
  r_boiler: ['boiler'],
  o_solar_fac: ['solar_fac'],
  o_solar_wh: ['solar_wh'],
};

// ปลายทางเริ่มต้นของปุ่ม "ดูรายละเอียด" (id วัตถุ -> หน้า) — หน้าตั้งค่าแผนผังเปลี่ยนเองได้รายจุด (detailLinks)
// ถัง/บ่อน้ำใช้ปลายทางเดียวกับการ์ดในหน้าภาพรวมระบบน้ำ · มิเตอร์ไฟ/หม้อแปลง/CDA → หน้ารายละเอียดจุดวัดไฟฟ้า · ชิลเลอร์ → หน้าระบบชิลเลอร์
export const DEFAULT_DETAIL_PATH_OF: Record<string, string> = {
  ...Object.fromEntries(TANK_SITES.map((s) => [s.objectId, s.detailPath])),
  ...Object.fromEntries(ELECTRICAL_POINTS.map((p) => [p.objectId, electricalDetailPath(p.key)])),
  // หน่วยบำบัดน้ำเสีย (รวมบ่อพักน้ำทิ้ง → หน้าหน่วยบำบัด ซึ่งมีคุณภาพน้ำทิ้ง)
  ...Object.fromEntries(WW_UNITS.map((u) => [u.objectId, wwUnitPath(u.key)])),
  o_wmeter: URL.WATER_SUPPLY_REPORTS, // มิเตอร์น้ำประปา → รายงาน (เลขมิเตอร์ / ปริมาณการใช้)
  r_pw: URL.PURIFIED_WATER_DASHBOARD, // ระบบ Purified Water
  o_gen: electricalDetailPath('gen'), // เครื่องปั่นไฟ → หน้ารายละเอียดจุดวัดไฟฟ้า (id gen)
  r_boiler: boilerUnitPath('boiler1'),
  o_solar_fac: solarUnitPath('solar_fac'),
  o_solar_wh: solarUnitPath('solar_wh'),
  o_chiller: chillerUnitPath('chiller1'),
  o_b5chiller: chillerUnitPath('chiller2'),
};

/** id วัตถุบนแผนผังของแถวเซ็นเซอร์ (key หลัก) */
export const objectOfSensor = (k: MeterKey): string | undefined =>
  Object.keys(METER_OF).find((o) => METER_OF[o].some((m) => primaryOf(m) === k));

/** ปลายทางเริ่มต้นของแถวเซ็นเซอร์ */
export const defaultDetailPath = (k: MeterKey): string | undefined => {
  const o = objectOfSensor(k);
  return o ? DEFAULT_DETAIL_PATH_OF[o] : undefined;
};

/**
 * ปลายทางของปุ่ม "ดูรายละเอียด" สำหรับวัตถุที่เลือก
 * detailLinks[key หลัก]: ไม่มีค่า = ค่าเริ่มต้น · '' = ไม่แสดงปุ่ม · อื่น ๆ = path ที่ admin เลือก
 */
export function resolveDetailPath(objectId: string, detailLinks: Partial<Record<MeterKey, string>>): string | undefined {
  const k = METER_OF[objectId]?.[0];
  if (k) {
    const custom = detailLinks[primaryOf(k)];
    if (custom !== undefined) return custom || undefined;
  }
  return DEFAULT_DETAIL_PATH_OF[objectId];
}
