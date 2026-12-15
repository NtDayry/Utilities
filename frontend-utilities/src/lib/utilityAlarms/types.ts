/**
 * การแจ้งเตือนระบบสาธารณูปโภค (ประปา / ไฟฟ้า / บำบัดน้ำเสีย) — โครงสร้างข้อมูลกลาง
 *
 * รูปแบบเดียวกับระบบ SCADA ทั่วไป:
 *   - เซนเซอร์แบบ analog มีขีดจำกัด 4 ระดับ  LL < L < H < HH  (LL/HH = วิกฤต, L/H = เตือน)
 *   - เซนเซอร์แบบ digital แจ้งเตือนเมื่อสถานะ = triggerOn (เช่น ปั๊ม Trip, วาล์วขัดข้อง, ขาดการสื่อสาร)
 *   - deadband กันการแจ้งเตือนกระพริบ, delaySec = ค่าต้องค้างเกินเวลานี้ก่อนแจ้ง
 *
 * รายการเซนเซอร์ (catalog) backend สร้างจากระบบ/จุดในฐานข้อมูล และเป็นผู้ประเมินกฎทุกข้อความ MQTT
 */

export type UtilitySystem = 'water' | 'electrical' | 'wastewater' | 'boiler' | 'solar' | 'chiller';
export type AlarmSeverity = 'critical' | 'warning' | 'info';
/** HH/H/L/LL = analog · STATE = digital ตรงสถานะแจ้งเตือน · COMM = ขาดการสื่อสาร */
export type AlarmLevel = 'HH' | 'H' | 'L' | 'LL' | 'STATE' | 'COMM';
export type SensorKind = 'analog' | 'digital';

export interface AlarmLimits {
  ll: number | null;
  l: number | null;
  h: number | null;
  hh: number | null;
}

export interface AlarmRule extends AlarmLimits {
  sensorKey: string;
  enabled: boolean;
  deadband: number;
  delaySec: number;
  /** digital: สถานะที่ถือว่าเป็น alarm */
  triggerOn: 0 | 1;
  /** digital: ระดับความรุนแรงเมื่อเกิด alarm */
  stateSeverity: AlarmSeverity;
  notifyWeb: boolean;
  notifyLine: boolean;
  notifyEmail: boolean;
  saveAlarm: boolean;
  /** แจ้งซ้ำทุก n นาทีถ้ายังไม่รับทราบ (0 = ไม่แจ้งซ้ำ) */
  repeatMin: number;
}

export interface AlarmSensorDef {
  key: string; // ไม่ซ้ำภายในระบบ เช่น 'tr1.v_ll'
  groupId: string;
  /** id ของระบบ/จุดวัด */
  ref: string;
  deviceName: string;
  metricName: string;
  deviceTh: string;
  deviceEn: string;
  th: string;
  en: string;
  unit: string;
  dp: number;
  kind: SensorKind;
  /** digital: ข้อความสถานะเมื่อเกิด alarm (เช่น Trip / Fault / Offline) */
  stateTh?: string;
  stateEn?: string;
  /** digital ที่หมายถึงการขาดการสื่อสาร → level COMM */
  comm?: boolean;
  /** หมวดย่อย (เช่น voltage / current / power) — หน้าตั้งค่าจัดกลุ่มย่อยตามนี้ */
  category?: string;
  /** ตรวจเฉพาะตอน metric นี้ = 1 (เช่น running ของเครื่องปั่นไฟ) */
  whenOn?: string;
  /** ค่าตั้งต้นของกฎ */
  defaults: Partial<Omit<AlarmRule, 'sensorKey'>>;
}

export interface AlarmGroupDef {
  id: string;
  system: UtilitySystem;
  th: string;
  en: string;
  descTh: string;
  descEn: string;
  icon: 'pond' | 'pump' | 'tank' | 'meter' | 'bolt' | 'transformer' | 'chiller' | 'air' | 'process' | 'panel' | 'quality' | 'generator' | 'boiler' | 'fuel' | 'solar';
}

export interface UtilityAlarmEvent {
  id: string;
  system: UtilitySystem;
  groupId: string;
  sensorKey: string;
  deviceName: string;
  metricName: string;
  deviceTh: string;
  deviceEn: string;
  th: string;
  en: string;
  unit: string;
  dp: number;
  level: AlarmLevel;
  severity: AlarmSeverity;
  value: number | null;
  limit: number | null;
  startedAt: string;
  endedAt: string | null;
  durationSec: number | null;
  acknowledged: boolean;
  ackBy: string | null;
  ackAt: string | null;
  /** "แจ้งเตือนบนเว็บ" ของกฎ ณ ตอนเกิด (false = ไม่แสดงที่กระดิ่ง / ผัง 3D) */
  notifyWeb?: boolean;
}

export interface NotifyTargets {
  emails: string;
  lineTarget: string;
  quietStart: string; // HH:mm ('' = ไม่ใช้)
  quietEnd: string;
  criticalIgnoresQuiet: boolean;
}

export const LEVEL_SEVERITY: Record<Exclude<AlarmLevel, 'STATE'>, AlarmSeverity> = {
  HH: 'critical',
  LL: 'critical',
  H: 'warning',
  L: 'warning',
  COMM: 'warning',
};
