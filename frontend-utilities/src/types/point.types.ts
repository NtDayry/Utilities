import type { BrokerConfig } from '@/types/waterSystem.types';
import type { ModbusFn, RegType } from '@/lib/modbus/types';
import type { RecordingConfig } from '@/lib/recording';

/** จุดวัดไฟฟ้า / หน่วยบำบัดน้ำเสีย / Boiler / โซลาร์เซลล์ ที่ตั้งค่า MQTT ได้ — โครงสร้างเดียวกับ backend (app/utilities/points/model.py) */
export type PointDomain = 'electrical' | 'wastewater' | 'boiler' | 'solar' | 'chiller';
/** domain ที่ใช้ค่าที่อ่านแบบตั้งเอง (key / ชื่อ / หน่วย / ช่วงเหมาะสม / ค่ามาตรฐาน) */
export type FreeDomain = Exclude<PointDomain, 'electrical'>;
export type ElectricalType = 'main' | 'transformer' | 'chiller' | 'utility' | 'generator' | 'ats';
export type WastewaterType = 'process' | 'effluent' | 'equipment';
export type BoilerType = 'boiler' | 'fuel' | 'water' | 'equipment';
export type SolarType = 'array' | 'inverter' | 'equipment';
export type ChillerType = 'chiller' | 'equipment';
export type WwIcon = 'eq' | 'eqpump' | 'aer' | 'anae' | 'sand' | 'pool' | 'panel' | 'boiler' | 'fuel' | 'solar' | 'generic';
/** แหล่งข้อมูลของจุด: MQTT (อุปกรณ์ส่งเข้ามา) หรือ Modbus TCP (backend อ่านตามรอบ) */
export type PointSource = 'mqtt' | 'modbus';
/** ชนิดข้อมูลของ register — ชุดเดียวกันทุกระบบ (lib/modbus/types.ts ; r2 ใช้เฉพาะ Purified Water) */
export type ModbusRegType = Exclude<RegType, 'r2'>;
export interface ModbusReg {
  /** Unit ID / Slave ID ของอุปกรณ์ปลายทาง (เช่น SmartLogger = 0, อินเวอร์เตอร์ = 1..n) */
  unit: number;
  /** ที่อยู่ register ตามเอกสารของอุปกรณ์ (เริ่มที่ 0) */
  addr: number;
  type: ModbusRegType;
  /** 1 = Coils, 2 = Discrete Inputs (ชนิด bit) ; 3 = Holding Registers, 4 = Input Registers */
  fn: ModbusFn;
}
export interface ModbusConfig {
  host: string;
  port: number;
  /** Unit ID ตั้งต้นของ field ใหม่ */
  unitId: number;
  /** อ่านทุกกี่วินาที */
  pollSec: number;
  timeoutSec: number;
}
export interface ModbusTemplate {
  id: string;
  name: string;
  /** ชื่อภาษาอังกฤษ (backend เก่าไม่มี) */
  nameEn?: string;
  domains: PointDomain[];
  modbus: Omit<ModbusConfig, 'unitId'> & { unitId?: number };
  fields: PointField[];
  /** หมายเหตุ (เช่น เอกสารอ้างอิง / ค่าที่ต้องตั้งที่มิเตอร์) */
  notes?: string;
  /** ชุดตั้งต้นจากโค้ด (คืนค่าเดิมได้) */
  builtin?: boolean;
  updatedAt?: string | null;
  updatedBy?: string | null;
}
export interface ModbusTestResult {
  ok: boolean;
  ms: number;
  error: string | null;
  /** ค่าที่ถอดจาก register แล้ว (ยังไม่คูณตัวคูณ) */
  values: Record<string, number | null>;
  errors: Record<string, string>;
}

/** value = ค่าทั่วไป · onoff = เปิด/ปิด (1/0) · counter = มิเตอร์สะสม (ยอดใช้ = ผลต่าง) */
export type FieldKind = 'value' | 'onoff' | 'counter';

export interface PointField {
  key: string;
  enabled: boolean;
  /** MQTT: ตำแหน่งข้อมูลใน JSON เช่น power.kw */
  path: string;
  /** Modbus TCP: ตำแหน่ง register */
  reg?: ModbusReg;
  /** ค่าที่ใช้ = ค่าที่อ่าน × scale + offset */
  scale: number;
  offset: number;
  unit: string;
  dp: number;
  kind: FieldKind;
  // ---- น้ำเสีย (ไฟฟ้า: ชื่อมาจาก points.el_field.<key>) ----
  name?: string;
  nameEn?: string;
  /** ช่วงทำงานที่เหมาะสม (หลุด = เฝ้าระวัง) */
  normalMin?: number | null;
  normalMax?: number | null;
  /** ค่ามาตรฐาน/ขีดจำกัด (หลุด = เกินมาตรฐาน) */
  limitMin?: number | null;
  limitMax?: number | null;
  chart?: boolean;
  /** แสดงบนการ์ด/ผังกระบวนการในหน้าภาพรวม */
  featured?: boolean;
}

/** ชิลเลอร์: โมเดล 3D ในหน้ารายละเอียด — modules 0 = อัตโนมัติ (ตาม field ของจุด) */
export interface ChillerModel3d {
  preset: 'tica2' | 'tica1' | 'box';
  modules: number;
  fans: 1 | 2;
  length: 'S' | 'M' | 'L';
}

export interface PointConfig {
  id: string;
  name: string;
  nameEn: string;
  location: string;
  locationEn: string;
  type: ElectricalType | WastewaterType | BoilerType | SolarType | ChillerType;
  /** ชิลเลอร์: id ของจุดในระบบไฟฟ้า (มิเตอร์ของเครื่อง) ; ไม่มี/'' = อัตโนมัติตามตำแหน่ง ; '-' = ไม่ผูก */
  meterId?: string;
  /** ชิลเลอร์: โมเดล 3D (ไม่มี = ค่าตั้งต้น ดู normalizeModel3d) */
  model3d?: ChillerModel3d;
  objectId: string;
  stage: number;
  icon: WwIcon;
  ratingKva: number;
  /** ไม่มี (จุดที่บันทึกก่อนรองรับ Modbus) = mqtt */
  source?: PointSource;
  broker: BrokerConfig | null;
  topic: string;
  modbus?: ModbusConfig | null;
  /** โซลาร์เซลล์: ค่าไฟต่อหน่วย (บาท/kWh) สำหรับคำนวณรายได้ — 0 = ไม่ระบุ */
  tariff?: number;
  /** โซลาร์เซลล์: ขนาดติดตั้งแผง (kWp, DC) สำหรับ kWh/kWp — 0 = ไม่ระบุ */
  capacityKwp?: number;
  /** โซลาร์เซลล์: String Capacity (kWp) ของแต่ละอินเวอร์เตอร์ แบบหน้า Set String Capacity ของ FusionSolar
   *  key = หมายเลขอินเวอร์เตอร์ (n ของ field inv<n>_*) ; ไม่มี key / 0 = ยังไม่ได้ตั้ง — ถ้าตั้งไว้อย่างน้อย 1 ตัว ใช้ผลรวมแทน capacityKwp */
  stringKwp?: Record<string, number>;
  /** โซลาร์เซลล์: วันที่เชื่อมต่อกริด (YYYY-MM-DD) — '' = ไม่ระบุ */
  gridDate?: string;
  fields: PointField[];
  /** การบันทึก — จุดที่บันทึกก่อนมีค่านี้ไม่มี (ใช้ normalizeRecording) */
  recording?: RecordingConfig;
  /** เครื่องปั่นไฟ: สั่งงานจากหน้าเว็บ (ไม่มี = ปิด) */
  control?: { enabled: boolean };
  createdAt: string;
  updatedAt: string;
}

export interface PointLatest {
  at: string | null;
  stale: boolean;
  metrics: Record<string, number>;
}

export interface PeriodTotals {
  today: number | null;
  yesterday: number | null;
  month: number | null;
}
export interface PointsSummary {
  tz: string;
  today: string;
  yesterday: string;
  month: string;
  points: Record<string, { counter: Record<string, PeriodTotals>; integral: Record<string, PeriodTotals> }>;
}

export type HistoryAggregate = '5m' | '15m' | '30m' | '1h' | '1d' | '1mo' | '1y';
export interface AggregateSeries {
  id: string;
  metric: string;
  avg: (number | null)[];
  min: (number | null)[];
  max: (number | null)[];
  n: number[];
}
export interface AggregateResponse {
  tz: string;
  aggregate: HistoryAggregate;
  buckets: string[];
  series: AggregateSeries[];
}
