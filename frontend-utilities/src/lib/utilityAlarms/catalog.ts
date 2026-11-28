/**
 * รายการกลุ่มเซนเซอร์ + เซนเซอร์ที่ตั้งการแจ้งเตือนได้ ของแต่ละระบบ — backend สร้างจากระบบ/จุดในฐานข้อมูล
 * (GET /api/utilities/alarms/{system}/catalog, app/utilities/services/alarm_catalog.py)
 *   ประปา  → ถัง/บ่อ/มิเตอร์ที่เพิ่มจากหน้าเว็บ + บ่อน้ำประปาโรงงานและระบบปั๊ม
 *   ไฟฟ้า  → จุดวัดไฟฟ้า (ตั้งค่า MQTT ที่เมนูระบบไฟฟ้า)
 *   น้ำเสีย → หน่วยบำบัดน้ำเสีย (ตั้งค่า MQTT ที่เมนูระบบบำบัดน้ำเสีย)
 * backend เป็นผู้ประเมินกฎ (ไม่มีข้อมูลจำลอง) — ค่าปัจจุบันของเซนเซอร์มากับ catalog (values)
 */
import { getAlarmCatalog } from '@/api/utilities/utilitiesApi';
import type { AlarmGroupDef, AlarmRule, AlarmSensorDef, UtilitySystem } from './types';

export interface SystemCatalog {
  system: UtilitySystem;
  groups: AlarmGroupDef[];
  sensors: AlarmSensorDef[];
  /** ค่าปัจจุบัน (sensorKey → ค่า ; null = ยังไม่มีข้อมูล) */
  values: Record<string, number | null>;
}

export const EMPTY_CATALOG = (system: UtilitySystem): SystemCatalog => ({ system, groups: [], sensors: [], values: {} });

export async function loadCatalog(system: UtilitySystem): Promise<SystemCatalog> {
  const r = await getAlarmCatalog(system);
  return { system, groups: r.groups ?? [], sensors: r.sensors ?? [], values: r.values ?? {} };
}

/** กฎตั้งต้นของเซนเซอร์ (ค่าที่ใช้เมื่อยังไม่เคยบันทึก / กดคืนค่าเริ่มต้น) — ตรงกับ default_rule() ของ backend */
export function defaultRule(s: AlarmSensorDef): AlarmRule {
  return {
    sensorKey: s.key,
    enabled: true,
    ll: null,
    l: null,
    h: null,
    hh: null,
    deadband: 0,
    delaySec: 60,
    triggerOn: 1,
    stateSeverity: 'critical',
    notifyWeb: true,
    notifyLine: false,
    notifyEmail: false,
    saveAlarm: true,
    repeatMin: 0,
    ...s.defaults,
  };
}
