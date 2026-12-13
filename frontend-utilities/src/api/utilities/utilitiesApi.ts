import { api, API_URL } from '@/api';
import type { BrokerConfig, WaterSystemConfig } from '@/types/waterSystem.types';
import type { RecordingConfig } from '@/lib/recording';
import type { AlarmGroupDef, AlarmRule, AlarmSensorDef, NotifyTargets, UtilityAlarmEvent, UtilitySystem } from '@/lib/utilityAlarms/types';
import type { AggregateResponse, HistoryAggregate, ModbusConfig, ModbusTemplate, ModbusTestResult, PointConfig, PointDomain, PointField, PointLatest, PointsSummary } from '@/types/point.types';

/**
 * API ส่วน Utilities ของ backend (/api/utilities/*) — ระบบน้ำ, การแจ้งเตือน, การตั้งค่าส่วนกลาง, MQTT
 * สิทธิ์: อ่าน = ผู้ใช้ที่ login ; แก้ = admin / super admin
 */

/** backend ไม่ส่งรหัสผ่าน broker กลับมา — ส่งค่านี้แทน ; บันทึกกลับเป็นค่านี้ = ใช้รหัสผ่านเดิม */
export const BROKER_PASSWORD_MASK = '********';

const U = API_URL.UTILITIES;

// ---------------- ระบบน้ำ ----------------
export const getWaterSystems = (): Promise<WaterSystemConfig[]> => api.get(`${U}/water-systems`).then((r) => r.data);

export const putWaterSystem = (system: WaterSystemConfig): Promise<WaterSystemConfig> =>
  api.put(`${U}/water-systems/${encodeURIComponent(system.id)}`, system).then((r) => r.data);

export const deleteWaterSystem = (id: string): Promise<void> => api.delete(`${U}/water-systems/${encodeURIComponent(id)}`).then(() => undefined);

/** ใส่ถัง/บ่อตั้งต้นของโรงงานครั้งเดียวต่อ id (admin) — คืนรายการทั้งหมดหลังใส่ */
export const seedWaterSystems = (systems: WaterSystemConfig[]): Promise<WaterSystemConfig[]> =>
  api.post(`${U}/water-systems/seed`, systems).then((r) => r.data);

export interface HistoryPoint {
  t: string;
  avg: number | null;
  min: number | null;
  max: number | null;
  n: number;
}
export interface HistoryResponse {
  id: string;
  start: string;
  end: string;
  bucketSec: number;
  source: string;
  series: Record<string, HistoryPoint[]>;
}
export const getWaterSystemHistory = (id: string, params: { metrics: string[]; start?: string; end?: string; bucket?: number }): Promise<HistoryResponse> =>
  api
    .get(`${U}/water-systems/${encodeURIComponent(id)}/history`, { params: { ...params, metrics: params.metrics.join(',') }, timeout: 20_000 })
    .then((r) => r.data);

// ---------------- การบันทึก ----------------
export interface RecordingDefaults {
  sampleSec: number;
  commTimeoutSec: number;
}
let recordingDefaults: Promise<RecordingDefaults> | null = null;
/** ค่าเริ่มต้นของ server (METRIC_SAMPLE_SEC / COMM_TIMEOUT_SEC) — ใช้เมื่อระบบ/จุดไม่ได้ตั้ง recording เอง (โหลดครั้งเดียว) */
export const getRecordingDefaults = (): Promise<RecordingDefaults> =>
  (recordingDefaults ??= api
    .get(`${U}/health`)
    .then((r) => r.data.recordingDefaults as RecordingDefaults)
    .catch((e) => {
      recordingDefaults = null;
      throw e;
    }));

export interface StatePeriod {
  start: string;
  end: string | null;
  durationSec: number;
  startExact: boolean;
  endExact: boolean;
  ongoing: boolean;
}
export interface StateEventsSeries {
  id: string;
  metric: string;
  periods: StatePeriod[];
  unknown: { start: string; end: string; durationSec: number }[];
  onSec: number;
  starts: number;
  stops: number;
  gapSec: number;
}
/** ช่วงเดิน/เปิด (ค่า = 1) + ช่วงขาดข้อมูล ของค่าเปิด/ปิด — ช่วงไม่เกิน 93 วัน */
export const getStateEvents = (body: { domain: PointDomain | 'water'; series: { id: string; metric: string }[]; start: string; stop: string }): Promise<{ start: string; stop: string; series: StateEventsSeries[] }> =>
  api.post(`${U}/state-events`, body, { timeout: 30_000 }).then((r) => r.data);

// ---------------- MQTT ----------------
export interface ProbePoint {
  path: string;
  type: 'number' | 'boolean' | 'object';
  preview: string;
}
export type ProbeResult =
  | { ok: true; connectedMs: number; topic: string; payload: Record<string, unknown>; points: ProbePoint[]; guessedLevelPath: string }
  | { ok: false; stage: 'connect' | 'message'; error: string; connectedMs?: number };

/** ให้ backend เชื่อมต่อ broker แล้วรอข้อความแรกของ topic (ใช้กับ broker ที่กำหนดเอง ตอนเพิ่มระบบ) */
/** broker = modbus://... : backend อ่าน register 1 ครั้งแทนการรอข้อความ — registers = {ตำแหน่งใน payload: "@unit:addr:type[:fn][/gain]"} */
export const probeMqtt = (body: { broker: BrokerConfig | null; topic: string; timeout_sec?: number; system_id?: string; registers?: Record<string, string> }): Promise<ProbeResult> =>
  api.post(`${U}/mqtt/probe`, body, { timeout: ((body.timeout_sec ?? 10) + 10) * 1000 }).then((r) => r.data);

// ---------------- จุดวัดไฟฟ้า / หน่วยบำบัดน้ำเสีย ----------------
export const getPoints = (domain: PointDomain): Promise<PointConfig[]> => api.get(`${U}/points/${domain}`).then((r) => r.data);
export const putPoint = (domain: PointDomain, point: PointConfig): Promise<PointConfig> =>
  api.put(`${U}/points/${domain}/${encodeURIComponent(point.id)}`, point).then((r) => r.data);
export const deletePoint = (domain: PointDomain, id: string): Promise<void> =>
  api.delete(`${U}/points/${domain}/${encodeURIComponent(id)}`).then(() => undefined);
/** admin: สร้างจุดตั้งต้นตามแผนผังโรงงานที่ยังไม่มี (รวมที่เคยลบ) — คืน id ที่เพิ่ม + รายการทั้งหมด */
export const restoreBuiltinPoints = (domain: PointDomain): Promise<{ added: string[]; points: PointConfig[] }> =>
  api.post(`${U}/points/${domain}/builtins`).then((r) => r.data);
/** ชุด register สำเร็จรูป (เช่น Huawei SmartLogger 3000) */
export const getModbusTemplates = (): Promise<ModbusTemplate[]> => api.get(`${U}/points/modbus/templates`).then((r) => r.data);
/** จัดการชุด register (หน้าตั้งค่า) — ต้องมีสิทธิ์ตั้งค่าของระบบนั้น */
const TPL = `${U}/points/modbus/templates`;
export const createModbusTemplate = (tpl: ModbusTemplate): Promise<ModbusTemplate> => api.post(TPL, tpl).then((r) => r.data);
export const updateModbusTemplate = (tpl: ModbusTemplate): Promise<ModbusTemplate> => api.put(`${TPL}/${encodeURIComponent(tpl.id)}`, tpl).then((r) => r.data);
export const deleteModbusTemplate = (id: string): Promise<void> => api.delete(`${TPL}/${encodeURIComponent(id)}`).then(() => undefined);
export const resetModbusTemplate = (id: string): Promise<ModbusTemplate> => api.post(`${TPL}/${encodeURIComponent(id)}/reset`).then((r) => r.data);
export const restoreModbusTemplates = (): Promise<{ added: string[]; templates: ModbusTemplate[] }> => api.post(`${TPL}/builtins`).then((r) => r.data);
export const reorderModbusTemplates = (ids: string[]): Promise<ModbusTemplate[]> => api.put(`${TPL}/order`, ids).then((r) => r.data);
/** admin: ให้ backend ทดสอบอ่าน Modbus TCP ตาม register ของ field (ไม่บันทึก) */
export const testModbus = (domain: PointDomain, body: { modbus: ModbusConfig; fields: PointField[] }): Promise<ModbusTestResult> =>
  // backend จบการทดสอบภายใน 4 × timeout (5–45 วินาที) → รอเผื่ออีก 10 วินาทีแล้วเลิก
  api
    .post(`${U}/points/${domain}/modbus/test`, body, { timeout: (Math.min(45, Math.max(5, (body.modbus.timeoutSec || 3) * 4)) + 10) * 1000 })
    .then((r) => r.data);
export const reorderPoints = (domain: PointDomain, ids: string[]): Promise<PointConfig[]> => api.put(`${U}/points/${domain}/order`, ids).then((r) => r.data);
/** ค่าล่าสุดที่ backend อ่านได้ของทุกจุด (domain water = ระบบน้ำ + บ่อประปา/ปั๊ม) */
export const getPointsLatest = (domain: PointDomain | 'water'): Promise<Record<string, PointLatest>> =>
  api.get(`${U}/points/${domain}/latest`, { _skipAuthRedirect: true }).then((r) => r.data);
/** ยอดวันนี้ / เมื่อวาน / เดือนนี้ (มิเตอร์สะสม + อินทิเกรตอัตรา) ตามเขตเวลาของเบราว์เซอร์ */
export const getPointsSummary = (domain: PointDomain | 'water'): Promise<PointsSummary> =>
  api.get(`${U}/points/${domain}/summary`, { params: { tz: browserTz() } }).then((r) => r.data);

export const browserTz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Bangkok';
  } catch {
    return 'Asia/Bangkok';
  }
};

/** ค่ารวมตามช่วงเวลา (รายงาน / กราฟย้อนหลัง) — series ไม่เกิน 80 ต่อครั้ง */
export const getHistoryAggregate = (body: {
  domain: PointDomain | 'water';
  series: { id: string; metric: string }[];
  start: string;
  stop: string;
  aggregate: HistoryAggregate;
}): Promise<AggregateResponse> => api.post(`${U}/history/aggregate`, { ...body, tz: browserTz() }, { timeout: 30_000 }).then((r) => r.data);

// ---------------- การแจ้งเตือน ----------------
export interface AlarmCatalogResponse {
  system: UtilitySystem;
  groups: AlarmGroupDef[];
  sensors: AlarmSensorDef[];
  values: Record<string, number | null>;
}
/** รายการเซนเซอร์ที่ตั้งการแจ้งเตือนได้ (backend สร้างจากระบบ/จุดในฐานข้อมูล) + ค่าปัจจุบัน */
export const getAlarmCatalog = (system: UtilitySystem): Promise<AlarmCatalogResponse> => api.get(`${U}/alarms/${system}/catalog`).then((r) => r.data);

export const getAlarmRules = (system: UtilitySystem): Promise<Partial<Record<string, AlarmRule>>> =>
  api.get(`${U}/alarms/${system}/rules`).then((r) => r.data);
export const putAlarmRules = (system: UtilitySystem, rules: Record<string, AlarmRule>): Promise<void> =>
  api.put(`${U}/alarms/${system}/rules`, rules).then(() => undefined);
export const getAlarmTargets = (system: UtilitySystem): Promise<Partial<NotifyTargets>> =>
  api.get(`${U}/alarms/${system}/targets`).then((r) => r.data);
export const putAlarmTargets = (system: UtilitySystem, targets: NotifyTargets): Promise<void> =>
  api.put(`${U}/alarms/${system}/targets`, targets).then(() => undefined);

export const getUtilityAlarmEvents = (params: {
  system?: UtilitySystem;
  group_id?: string;
  active?: boolean;
  acknowledged?: boolean;
  start?: string;
  end?: string;
  limit?: number;
  offset?: number;
}): Promise<{ total: number; items: UtilityAlarmEvent[] }> => api.get(`${U}/alarms/events`, { params }).then((r) => r.data);

export const ackUtilityAlarmEvents = (ids: string[]): Promise<{ updated: number; items: UtilityAlarmEvent[] }> =>
  api.post(`${U}/alarms/events/ack`, { ids }).then((r) => r.data);

// ---------------- การตั้งค่าส่วนกลาง ----------------
export type SharedSettingKey = 'factory-sensors' | 'pump-station-tank' | 'alarm-display';
// ไม่พาไปหน้า login เมื่อ 401 (เรียกตอนเปิดแอปพร้อมกับการ refresh session — ล้มได้โดยไม่รบกวนผู้ใช้)
export const getSharedSettings = (): Promise<Partial<Record<SharedSettingKey, unknown>>> =>
  api.get(`${U}/settings`, { _skipAuthRedirect: true }).then((r) => r.data);
export const putSharedSetting = (key: SharedSettingKey, data: object): Promise<void> => api.put(`${U}/settings/${key}`, data).then(() => undefined);
// การตั้งค่าส่วนตัวของผู้ใช้ที่ login (แยกตามผู้ใช้ ; ลบผู้ใช้ = ลบค่าเหล่านี้ด้วย)
export type UserSettingKey = 'scene-view';
export const getMySettings = (): Promise<Partial<Record<UserSettingKey, unknown>>> =>
  api.get(`${U}/settings/me`, { _skipAuthRedirect: true }).then((r) => r.data);
export const putMySetting = (key: UserSettingKey, data: object): Promise<void> => api.put(`${U}/settings/me/${key}`, data).then(() => undefined);

// ---------------- บ่อน้ำประปาโรงงาน + ระบบปั๊ม (คอนโทรลเลอร์ WaterLevel) ----------------
/** systemId ของ /ws/utilities/mqtt สำหรับคอนโทรลเลอร์ประปา (backend ใช้ topic / broker ที่ตั้งไว้) */
export const WATER_SUPPLY_SYSTEM_ID = '__water_supply__';

export interface WaterSupplySource {
  systemId: string;
  /** topic หลัก: <topic> ข้อมูล, <topic>/settings, <topic>/configs, ส่งคำสั่งไป <topic>/set */
  topic: string;
  /** แสดงผล — broker ที่ backend ใช้ */
  brokerUrl: string;
  /** false = broker พื้นฐานของ backend */
  customBroker: boolean;
}
/** ผู้ใช้ที่ login — ไม่มีชื่อผู้ใช้/รหัสผ่าน broker */
export const getWaterSupplySource = (): Promise<WaterSupplySource> => api.get(`${U}/water-supply/source`).then((r) => r.data);

export interface WaterSupplyMqtt {
  topic: string;
  /** null = broker พื้นฐานของ backend ; password = BROKER_PASSWORD_MASK เมื่อมีรหัสผ่านเดิม */
  broker: BrokerConfig | null;
  /** การบันทึกของบ่อประปา + ระบบปั๊ม — ไม่ส่ง = ใช้ค่าเดิม */
  recording?: RecordingConfig;
  /** broker = modbus://... : {ตำแหน่งในข้อความของคอนโทรลเลอร์: "@unit:addr:type[:fn][/gain]"} */
  registers?: Record<string, string>;
  /** (อ่านอย่างเดียว) ตำแหน่งที่ตั้ง register ได้ */
  registerPaths?: string[];
}
/** admin */
export const getWaterSupplyMqtt = (): Promise<WaterSupplyMqtt> => api.get(`${U}/water-supply/mqtt`).then((r) => r.data);
/** admin — รหัสผ่าน BROKER_PASSWORD_MASK = ใช้รหัสผ่านเดิม */
export const putWaterSupplyMqtt = (cfg: WaterSupplyMqtt): Promise<WaterSupplyMqtt> => api.put(`${U}/water-supply/mqtt`, cfg).then((r) => r.data);
