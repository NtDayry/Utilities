/**
 * จุดวัดไฟฟ้า / หน่วยบำบัดน้ำเสีย — ตรรกะฝั่งหน้าเว็บ (ตรงกับ backend app/utilities/points/model.py)
 * ค่าที่แสดงทั้งหมดมาจาก backend (ค่าล่าสุด / ข้อมูลย้อนหลัง) — ไม่มีข้อมูลจำลอง
 */
import type { BoilerType, ElectricalType, FieldKind, FreeDomain, ModbusConfig, ModbusRegType, PointConfig, PointDomain, PointField, SolarType, WastewaterType, WwIcon, ChillerType } from '@/types/point.types';
import { ID_PATTERN, isValidBrokerUrl, isValidPath, isValidTopic } from '@/lib/waterSystems/model';
import { defaultRecording } from '@/lib/recording';
import { ALL_REG_TYPES } from '@/lib/modbus/types';

export const EL_TYPES: ElectricalType[] = ['main', 'transformer', 'chiller', 'utility', 'generator', 'ats'];
export const WW_TYPES: WastewaterType[] = ['process', 'effluent', 'equipment'];
export const BO_TYPES: BoilerType[] = ['boiler', 'fuel', 'water', 'equipment'];
export const SO_TYPES: SolarType[] = ['array', 'inverter', 'equipment'];
export const CH_TYPES: ChillerType[] = ['chiller', 'equipment'];
export const POINT_TYPES: Record<PointDomain, string[]> = { electrical: EL_TYPES, wastewater: WW_TYPES, boiler: BO_TYPES, solar: SO_TYPES, chiller: CH_TYPES };
const DEFAULT_TYPE: Record<PointDomain, PointConfig['type']> = { electrical: 'transformer', wastewater: 'process', boiler: 'boiler', solar: 'array', chiller: 'chiller' };
export const WW_ICONS: WwIcon[] = ['eq', 'eqpump', 'aer', 'anae', 'sand', 'pool', 'panel', 'boiler', 'fuel', 'solar', 'generic'];
export const FREE_DOMAINS: FreeDomain[] = ['wastewater', 'boiler', 'solar', 'chiller'];
export const isFreeDomain = (d: PointDomain): d is FreeDomain => d !== 'electrical';
export const FIELD_KINDS: FieldKind[] = ['value', 'onoff', 'counter'];
export const FIELD_KEY = /^[a-z][a-z0-9_]{0,31}$/;
export const MAX_FIELDS = 256;
/** ชนิดข้อมูลของ register — ชุดเดียวกันทุกระบบ (lib/modbus/types.ts) */
export const REG_TYPES: ModbusRegType[] = ALL_REG_TYPES.filter((t): t is ModbusRegType => t !== 'r2');
export const HOST_PATTERN = /^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9-]{0,62}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,62}[A-Za-z0-9])?)*$/;
export const defaultModbus = (): ModbusConfig => ({ host: '', port: 502, unitId: 0, pollSec: 10, timeoutSec: 3 });
export const sourceOf = (p: Pick<PointConfig, 'source'>) => p.source ?? 'mqtt';
/** ตั้งแหล่งข้อมูลแล้ว (MQTT = มี topic ; Modbus = มี host) — ตรงกับ is_connected() ของ backend */
export const isConnected = (p: Pick<PointConfig, 'source' | 'topic' | 'modbus'>) => (sourceOf(p) === 'modbus' ? !!p.modbus?.host : !!p.topic);
/** ข้อความที่อยู่ของแหล่งข้อมูล (ตารางตั้งค่า / หน้ารายละเอียด) */
export const sourceAddress = (p: PointConfig) => (sourceOf(p) === 'modbus' ? (p.modbus?.host ? `${p.modbus.host}:${p.modbus.port}` : '') : p.topic);
/** ข้อมูลเกินเวลานี้ = ข้อมูลค้าง (เท่ากับ COMM_TIMEOUT_SEC ของ backend) — จุดที่ตั้ง recording.commTimeoutSec ใช้ค่านั้น (backend ส่ง stale มาให้) */
export const POINT_STALE_MS = 60_000;

/** ค่ามาตรฐานของมิเตอร์ไฟฟ้า: [key, unit, dp, kind] — ลำดับเดียวกับ EL_FIELDS ของ backend */
export const EL_FIELDS: [string, string, number, FieldKind][] = [
  ['kw', 'kW', 1, 'value'],
  ['kva', 'kVA', 1, 'value'],
  ['kvar', 'kVAR', 1, 'value'],
  ['pf', '', 2, 'value'],
  ['hz', 'Hz', 2, 'value'],
  ['v_ll', 'V', 1, 'value'],
  ['v_l1', 'V', 1, 'value'],
  ['v_l2', 'V', 1, 'value'],
  ['v_l3', 'V', 1, 'value'],
  ['v_l12', 'V', 1, 'value'],
  ['v_l23', 'V', 1, 'value'],
  ['v_l31', 'V', 1, 'value'],
  ['a_avg', 'A', 1, 'value'],
  ['a_l1', 'A', 1, 'value'],
  ['a_l2', 'A', 1, 'value'],
  ['a_l3', 'A', 1, 'value'],
  ['kw_l1', 'kW', 1, 'value'],
  ['kw_l2', 'kW', 1, 'value'],
  ['kw_l3', 'kW', 1, 'value'],
  ['kwh', 'kWh', 1, 'counter'],
  ['phase_loss', '', 0, 'onoff'],
  // เครื่องปั่นไฟ (generator)
  ['running', '', 0, 'onoff'],
  ['fuel_pct', '%', 1, 'value'],
  ['fuel_l', 'L', 0, 'value'],
  ['run_hours', 'h', 1, 'counter'],
  ['battery_v', 'V', 1, 'value'],
  ['coolant_c', '°C', 1, 'value'],
  ['oil_bar', 'bar', 2, 'value'],
  ['gen_fault', '', 0, 'onoff'],
  // เครื่องปั่นไฟ — ค่าจากคอนโทรลเลอร์ (เช่น Deep Sea DSE7320 MKII)
  ['gen_warning', '', 0, 'onoff'],
  ['gen_trip', '', 0, 'onoff'],
  ['rpm', 'rpm', 0, 'value'],
  ['gen_load_pct', '%', 1, 'value'],
  ['control_mode', '', 0, 'value'],
  ['starts', '', 0, 'counter'],
  ['mains_v', 'V', 1, 'value'],
  ['mains_hz', 'Hz', 2, 'value'],
  // ATS (เช่น ABB ATS022) — LN1 = ไฟหลัก, LN2 = เครื่องปั่นไฟ
  ['ln1_v', 'V', 1, 'value'],
  ['ln1_hz', 'Hz', 2, 'value'],
  ['ln2_v', 'V', 1, 'value'],
  ['ln2_hz', 'Hz', 2, 'value'],
  ['ln1_state', '', 0, 'value'],
  ['ln2_state', '', 0, 'value'],
  ['ats_switch', '', 0, 'value'],
  ['cb1_state', '', 0, 'value'],
  ['cb2_state', '', 0, 'value'],
  ['ats_gen', '', 0, 'value'],
  ['ats_alarm', '', 0, 'value'],
  ['ats_auto', '', 0, 'onoff'],
];
export const EL_ATS_KEYS = ['ln1_v', 'ln1_hz', 'ln2_v', 'ln2_hz', 'ln1_state', 'ln2_state', 'ats_switch', 'cb1_state', 'cb2_state', 'ats_gen', 'ats_alarm', 'ats_auto'];
export const EL_DEFAULT_ON = ['kw', 'pf', 'hz', 'v_l1', 'v_l2', 'v_l3', 'a_l1', 'a_l2', 'a_l3', 'kwh'];
/** ค่าที่เปิดเพิ่มเมื่อเป็นเครื่องปั่นไฟ */
export const EL_GENERATOR_ON = ['running', 'fuel_pct', 'run_hours', 'battery_v', 'coolant_c', 'gen_fault'];
export const EL_GENERATOR_KEYS = [
  'running', 'fuel_pct', 'fuel_l', 'run_hours', 'battery_v', 'coolant_c', 'oil_bar', 'gen_fault',
  'gen_warning', 'gen_trip', 'rpm', 'gen_load_pct', 'control_mode', 'starts', 'mains_v', 'mains_hz',
];

export const elField = (key: string, enabled = false, path = key): PointField => {
  const [, unit, dp, kind] = EL_FIELDS.find((f) => f[0] === key)!;
  return { key, enabled, path, scale: 1, offset: 0, unit, dp, kind };
};

export const wwField = (key: string, patch: Partial<PointField> = {}): PointField => ({
  key,
  enabled: true,
  path: key,
  scale: 1,
  offset: 0,
  name: '',
  nameEn: '',
  unit: '',
  dp: 1,
  kind: 'value',
  normalMin: null,
  normalMax: null,
  limitMin: null,
  limitMax: null,
  chart: true,
  featured: false,
  ...patch,
});

export function newPoint(domain: PointDomain): PointConfig {
  const now = new Date().toISOString();
  return {
    id: '',
    name: '',
    nameEn: '',
    location: '',
    locationEn: '',
    type: DEFAULT_TYPE[domain],
    objectId: '',
    stage: 0,
    icon: 'generic',
    ratingKva: 0,
    source: 'mqtt',
    broker: null,
    topic: '',
    modbus: null,
    tariff: 0,
    capacityKwp: 0,
    stringKwp: {},
    gridDate: '',
    fields: domain === 'electrical' ? EL_FIELDS.map(([k]) => elField(k, EL_DEFAULT_ON.includes(k))) : [],
    recording: defaultRecording(),
    createdAt: now,
    updatedAt: now,
  };
}

export const pointName = (p: Pick<PointConfig, 'name' | 'nameEn'>, isEn: boolean) => (isEn && p.nameEn ? p.nameEn : p.name);
export const pointLocation = (p: Pick<PointConfig, 'location' | 'locationEn'>, isEn: boolean) => (isEn && p.locationEn ? p.locationEn : p.location);
/** โซลาร์เซลล์: หมายเลขอินเวอร์เตอร์ที่เปิดใช้ในจุดนี้ (จาก field inv<n>_*) */
export function solarInverterIds(p: Pick<PointConfig, 'fields'>): number[] {
  const s = new Set<number>();
  for (const f of p.fields) {
    const m = /^inv(\d+)_/.exec(f.key);
    if (m && f.enabled) s.add(Number(m[1]));
  }
  return [...s].sort((a, b) => a - b);
}

/** String Capacity (kWp) ของอินเวอร์เตอร์ n — null = ยังไม่ได้ตั้ง */
export function inverterStringKwp(p: Pick<PointConfig, 'stringKwp'>, n: number): number | null {
  const x = p.stringKwp?.[String(n)];
  return typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : null;
}

/** ผลรวม String Capacity ของอินเวอร์เตอร์ที่เปิดใช้ (แบบ Total plant string capacity ของ FusionSolar) — null = ยังไม่ได้ตั้งเลยสักตัว */
export function stringKwpTotal(p: Pick<PointConfig, 'fields' | 'stringKwp'>): number | null {
  let sum = 0;
  let any = false;
  for (const n of solarInverterIds(p)) {
    const x = inverterStringKwp(p, n);
    if (x !== null) {
      sum += x;
      any = true;
    }
  }
  return any ? Math.round(sum * 1000) / 1000 : null;
}

/** ขนาดติดตั้งแผงของจุดโซลาร์ (kWp): ผลรวม String Capacity ต่ออินเวอร์เตอร์ → "ขนาดแผง (kWp)" ของจุด → ค่าใน SmartLogger (pv_kwp) ; null = ไม่ได้ตั้ง */
export function solarCapacityKwp(p: Pick<PointConfig, 'fields' | 'stringKwp' | 'capacityKwp'>, smartKwp: number | null): number | null {
  const strings = stringKwpTotal(p);
  if (strings !== null) return strings;
  if (p.capacityKwp && p.capacityKwp > 0) return p.capacityKwp;
  return smartKwp !== null && smartKwp > 0 ? smartKwp : null;
}

export const fieldOf = (p: PointConfig, key: string) => p.fields.find((f) => f.key === key);
export const isOn = (p: PointConfig, key: string) => !!fieldOf(p, key)?.enabled;

export type PointErrors = Partial<Record<'id' | 'name' | 'broker' | 'topic' | 'modbus' | 'fields', string>>;

/** ตรวจก่อนบันทึก — key ข้อความตรงกับ points.error.* */
export function validatePoint(p: PointConfig, opts: { requireTopic?: boolean } = {}): PointErrors {
  const e: PointErrors = {};
  if (!ID_PATTERN.test(p.id)) e.id = 'id_invalid';
  if (!p.name.trim()) e.name = 'name_required';
  const modbus = sourceOf(p) === 'modbus';
  if (modbus) {
    const host = p.modbus?.host ?? '';
    if (host ? !HOST_PATTERN.test(host) : opts.requireTopic) e.modbus = host ? 'modbus_host_invalid' : 'modbus_host_required';
  } else {
    if (p.broker && !isValidBrokerUrl(p.broker.url)) e.broker = 'broker_invalid';
    if (p.topic ? !isValidTopic(p.topic) : opts.requireTopic) e.topic = p.topic ? 'topic_invalid' : 'topic_required';
  }
  const keys = new Set<string>();
  for (const f of p.fields) {
    if (!FIELD_KEY.test(f.key) || keys.has(f.key)) {
      e.fields = 'field_key_invalid';
      break;
    }
    keys.add(f.key);
    if (f.enabled && (modbus ? !f.reg : !isValidPath(f.path))) {
      e.fields = modbus ? 'field_reg_required' : 'field_path_required';
      break;
    }
    const bad = (lo?: number | null, hi?: number | null) => lo !== null && lo !== undefined && hi !== null && hi !== undefined && !(lo < hi);
    if (bad(f.normalMin, f.normalMax) || bad(f.limitMin, f.limitMax)) {
      e.fields = 'field_range_invalid';
      break;
    }
  }
  return e;
}

export type Tone = 'ok' | 'warn' | 'error' | 'idle';

/** สถานะของค่า (น้ำเสีย): เกินมาตรฐาน = error · หลุดช่วงเหมาะสม หรือความเข้มข้น (mg/L) ≥ 80% ของค่ามาตรฐาน = warn */
export function fieldTone(f: PointField, v: number | null | undefined): Tone {
  if (v === null || v === undefined || Number.isNaN(v)) return 'idle';
  if (f.kind === 'onoff') return v ? 'ok' : 'idle';
  const has = (x?: number | null): x is number => x !== null && x !== undefined;
  if ((has(f.limitMin) && v < f.limitMin) || (has(f.limitMax) && v > f.limitMax)) return 'error';
  if ((has(f.normalMin) && v < f.normalMin) || (has(f.normalMax) && v > f.normalMax)) return 'warn';
  if (f.unit === 'mg/L' && has(f.limitMax) && !has(f.limitMin) && v >= 0.8 * f.limitMax) return 'warn';
  return 'ok';
}

export const worstTone = (tones: Tone[]): Tone => (tones.includes('error') ? 'error' : tones.includes('warn') ? 'warn' : tones.includes('ok') ? 'ok' : 'idle');
