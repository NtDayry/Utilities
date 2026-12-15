import { locEn, locTh } from '@/lib/locText';
// รายการเซ็นเซอร์บนแผนผังโรงงาน 3 มิติ + ช่องรายละเอียดที่แต่ละจุดแสดงได้ (ใช้ร่วมกันระหว่างหน้าแผนผังและหน้าตั้งค่า)
// key = ตัวเดียวกับที่ส่งให้ scene.setMeter()

export type MeterKey =
  | 'water' | 'power' | 'tr1' | 'tr2' | 'tr3' | 'tr4' | 'tr5'
  | 'tank14' | 'b5tank' | 'pump' | 'pool' | 'b5chiller' | 'chiller' | 'cda'
  | 'pwtank' | 'whtank'
  | 'ww_final' | 'ww_sbr' | 'ww_sand' | 'ww_eq'   // ระบบบำบัดน้ำเสีย (บ่อ Final Sump / บ่อเติมอากาศ SBR / บ่อกรองทราย / บ่อ EQ)
  | 'gen'                                          // เครื่องปั่นไฟ (ระบบไฟฟ้า)
  | 'boiler'                                       // Boiler (น้ำมันดีเซล)
  | 'solar_fac' | 'solar_wh';                      // โซลาร์เซลล์ หลังคาโรงงาน / โกดัง

export type SensorGroup = 'power' | 'transformer' | 'water' | 'pw' | 'wastewater' | 'boiler' | 'solar' | 'chiller';
// also = key อื่นที่รวมอยู่ในแถวเดียวกัน (เปิด/ปิด, alarm, ช่องรายละเอียด ตั้งค่าร่วมกันผ่าน key หลัก)
export type SensorInfo = { key: MeterKey; also?: MeterKey[]; group: SensorGroup; th: string; en: string; unit: string };

export const SENSOR_GROUPS: { id: SensorGroup; th: string; en: string }[] = [
  { id: 'power', th: locTh('data.factory_sensors.sensor_groups.power.name'), en: locEn('data.factory_sensors.sensor_groups.power.name') },
  { id: 'transformer', th: locTh('data.factory_sensors.sensor_groups.transformer.name'), en: locEn('data.factory_sensors.sensor_groups.transformer.name') },
  { id: 'water', th: locTh('data.factory_sensors.sensor_groups.water.name'), en: locEn('data.factory_sensors.sensor_groups.water.name') },
  { id: 'pw', th: locTh('data.factory_sensors.sensor_groups.pw.name'), en: locEn('data.factory_sensors.sensor_groups.pw.name') },
  { id: 'wastewater', th: locTh('data.factory_sensors.sensor_groups.wastewater.name'), en: locEn('data.factory_sensors.sensor_groups.wastewater.name') },
  { id: 'boiler', th: locTh('data.factory_sensors.sensor_groups.boiler.name'), en: locEn('data.factory_sensors.sensor_groups.boiler.name') },
  { id: 'solar', th: locTh('data.factory_sensors.sensor_groups.solar.name'), en: locEn('data.factory_sensors.sensor_groups.solar.name') },
  { id: 'chiller', th: locTh('data.factory_sensors.sensor_groups.chiller.name'), en: locEn('data.factory_sensors.sensor_groups.chiller.name') },
];

export const SENSORS: SensorInfo[] = [
  { key: 'power', group: 'power', th: locTh('data.factory_sensors.sensors.power.name'), en: locEn('data.factory_sensors.sensors.power.name'), unit: 'kWh' },
  { key: 'tr1', group: 'transformer', th: locTh('data.factory_sensors.sensors.tr1.name'), en: locEn('data.factory_sensors.sensors.tr1.name'), unit: 'kWh' },
  { key: 'tr2', group: 'transformer', th: locTh('data.factory_sensors.sensors.tr2.name'), en: locEn('data.factory_sensors.sensors.tr2.name'), unit: 'kWh' },
  { key: 'tr3', group: 'transformer', th: locTh('data.factory_sensors.sensors.tr3.name'), en: locEn('data.factory_sensors.sensors.tr3.name'), unit: 'kWh' },
  { key: 'tr4', group: 'transformer', th: locTh('data.factory_sensors.sensors.tr4.name'), en: locEn('data.factory_sensors.sensors.tr4.name'), unit: 'kWh' },
  { key: 'tr5', group: 'transformer', th: locTh('data.factory_sensors.sensors.tr5.name'), en: locEn('data.factory_sensors.sensors.tr5.name'), unit: 'kWh' },
  // ชิลเลอร์ = ระบบชิลเลอร์ (ไม่ใช่มิเตอร์ไฟฟ้า) — ค่าหลัก = อุณหภูมิน้ำเย็นออกรวม
  { key: 'chiller', group: 'chiller', th: locTh('data.factory_sensors.sensors.chiller.name'), en: locEn('data.factory_sensors.sensors.chiller.name'), unit: '°C' },
  { key: 'b5chiller', group: 'chiller', th: locTh('data.factory_sensors.sensors.b5chiller.name'), en: locEn('data.factory_sensors.sensors.b5chiller.name'), unit: '°C' },
  { key: 'cda', group: 'power', th: locTh('data.factory_sensors.sensors.cda.name'), en: locEn('data.factory_sensors.sensors.cda.name'), unit: 'kWh' },
  { key: 'gen', group: 'power', th: locTh('data.factory_sensors.sensors.gen.name'), en: locEn('data.factory_sensors.sensors.gen.name'), unit: '%' },
  { key: 'water', group: 'water', th: locTh('data.factory_sensors.sensors.water.name'), en: locEn('data.factory_sensors.sensors.water.name'), unit: 'm³' },
  { key: 'pump', group: 'water', th: locTh('data.factory_sensors.sensors.pump.name'), en: locEn('data.factory_sensors.sensors.pump.name'), unit: '%' },
  { key: 'tank14', group: 'water', th: locTh('data.factory_sensors.sensors.tank14.name'), en: locEn('data.factory_sensors.sensors.tank14.name'), unit: '%' },
  { key: 'b5tank', group: 'water', th: locTh('data.factory_sensors.sensors.b5tank.name'), en: locEn('data.factory_sensors.sensors.b5tank.name'), unit: '%' },
  { key: 'whtank', group: 'water', th: locTh('data.factory_sensors.sensors.whtank.name'), en: locEn('data.factory_sensors.sensors.whtank.name'), unit: '%' },
  { key: 'pool', group: 'wastewater', th: locTh('data.factory_sensors.sensors.pool.name'), en: locEn('data.factory_sensors.sensors.pool.name'), unit: '%' },
  { key: 'pwtank', group: 'pw', th: locTh('data.factory_sensors.sensors.pwtank.name'), en: locEn('data.factory_sensors.sensors.pwtank.name'), unit: '%' },
  { key: 'ww_final', group: 'wastewater', th: locTh('data.factory_sensors.sensors.ww_final.name'), en: locEn('data.factory_sensors.sensors.ww_final.name'), unit: '%' },
  { key: 'ww_sbr', group: 'wastewater', th: locTh('data.factory_sensors.sensors.ww_sbr.name'), en: locEn('data.factory_sensors.sensors.ww_sbr.name'), unit: 'mg/L' },
  { key: 'ww_sand', group: 'wastewater', th: locTh('data.factory_sensors.sensors.ww_sand.name'), en: locEn('data.factory_sensors.sensors.ww_sand.name'), unit: 'NTU' },
  { key: 'ww_eq', group: 'wastewater', th: locTh('data.factory_sensors.sensors.ww_eq.name'), en: locEn('data.factory_sensors.sensors.ww_eq.name'), unit: '%' },
  { key: 'boiler', group: 'boiler', th: locTh('data.factory_sensors.sensors.boiler.name'), en: locEn('data.factory_sensors.sensors.boiler.name'), unit: 'bar' },
  { key: 'solar_fac', group: 'solar', th: locTh('data.factory_sensors.sensors.solar_fac.name'), en: locEn('data.factory_sensors.sensors.solar_fac.name'), unit: 'kW' },
  { key: 'solar_wh', group: 'solar', th: locTh('data.factory_sensors.sensors.solar_wh.name'), en: locEn('data.factory_sensors.sensors.solar_wh.name'), unit: 'kW' },
];

// ===== ค่าตั้งต้นของแต่ละจุด (ใช้คำนวณค่าที่อนุมานได้ / ค่าจำลอง) =====
export const POWER_KW: Partial<Record<MeterKey, number>> = { power: 320, tr1: 420, tr2: 280, tr3: 350, tr4: 190, tr5: 240, b5chiller: 110, chiller: 85, cda: 55 };   // กำลังไฟฟ้าเฉลี่ย (kW)
export const TR_KVA: Partial<Record<MeterKey, number>> = { tr1: 1000, tr2: 800, tr3: 1000, tr4: 630, tr5: 800 };   // พิกัดหม้อแปลง (kVA)
export const TANK: Partial<Record<MeterKey, { cap: number; h: number }>> = {   // ความจุ (m³) + ความสูงถัง (m) → ปริมาตร/ความสูงน้ำ
  tank14: { cap: 120, h: 3 }, pool: { cap: 350, h: 1.5 }, b5tank: { cap: 10, h: 2 }, pump: { cap: 80, h: 2.5 }, pwtank: { cap: 2, h: 2.2 } /* ถัง PW 2,000 L = ช่วงเซนเซอร์ distribution_loop.water_level 0–2000 Liter */, whtank: { cap: 9, h: 2.4 },
};
export const PIPE_DN = 65;
export const TR_PF = 0.8;   // ตัวประกอบกำลังมาตรฐานที่ใช้แปลงพิกัด kVA → kW ของหม้อแปลง

// ===== ช่องรายละเอียด (แสดงในกล่องข้อมูลเมื่อคลิกจุดนั้น) =====
export type DetailId =
  | 'size' | 'kw' | 'a' | 'v' | 'pf' | 'hz'                   // มิเตอร์ไฟ / หม้อแปลง (หม้อแปลงเพิ่ม size)
  | 'kva' | 'kvar' | 'v_l1' | 'v_l2' | 'v_l3' | 'a_l1' | 'a_l2' | 'a_l3' | 'kw_l1' | 'kw_l2' | 'kw_l3' | 'kwh'   // มิเตอร์ไฟ: ค่าครบชุดตามมิเตอร์ (เช่น PM2230)
  | 'flow' | 'meter' | 'press' | 'vol' | 'height'            // ระบบน้ำ (ทุกจุดใช้ชุดเดียวกัน เลือกเปิด/ปิดในหน้าตั้งค่า)
  | 'liters' | 'vel' | 'uv' | 'toc' | 'cond'                // Purified Water
  | 'gen_state' | 'fuel' | 'run_hours' | 'battery' | 'coolant'   // เครื่องปั่นไฟ (fuel ใช้ร่วมกับ Boiler)
  | 'feed' | 'drum' | 'burner' | 'stack' | 'steam_flow' | 'fuel_rate'   // Boiler
  | 'energy_today' | 'energy_total' | 'inv_state' | 'irradiance' | 'panel_temp'   // โซลาร์เซลล์
  | 'ch_state' | 'ch_iwt' | 'ch_dt' | 'ch_sp' | 'ch_comp' | 'ch_ambient' | 'ch_kw' | 'ch_a'   // ชิลเลอร์ (ch_kw / ch_a = จากมิเตอร์ไฟที่ผูกไว้)
  | `pw:${string}`
  | `x:${string}`;                                                                    // รายการที่ super admin เพิ่มเอง (x:<metric>) — หน้าตั้งค่าแผนผัง                                                                   // Purified Water: เซนเซอร์อื่นของระบบ (pw:<metric_name>) — สร้างจากรายการเซนเซอร์ (store/pwFactoryFields)
export type DetailField = { id: DetailId; th: string; en: string; u: string };

const WATER_FIELDS: DetailField[] = [
  { id: 'flow', th: locTh('data.factory_sensors.water_fields.flow.name'), en: locEn('data.factory_sensors.water_fields.flow.name'), u: 'm³/h' },
  { id: 'meter', th: locTh('data.factory_sensors.water_fields.meter.name'), en: locEn('data.factory_sensors.water_fields.meter.name'), u: 'm³' },
  { id: 'press', th: locTh('data.factory_sensors.water_fields.press.name'), en: locEn('data.factory_sensors.water_fields.press.name'), u: 'bar' },
  { id: 'vol', th: locTh('data.factory_sensors.water_fields.vol.name'), en: locEn('data.factory_sensors.water_fields.vol.name'), u: 'm³' },
  { id: 'height', th: locTh('data.factory_sensors.water_fields.height.name'), en: locEn('data.factory_sensors.water_fields.height.name'), u: 'm' },
];

const F = (id: DetailId, u: string, key: string = id): DetailField => ({ id, th: locTh(`data.factory_sensors.${key}.name`), en: locEn(`data.factory_sensors.${key}.name`), u });
// ครบทุกค่ามาตรฐานของมิเตอร์ไฟฟ้า (ตรงกับ EL_FIELDS ใน lib/points/model) — ค่าที่มิเตอร์ไม่ได้ส่งจะแสดง '–' และซ่อนได้ในหน้าตั้งค่า
const EL_FIELDS: DetailField[] = [
  F('kw', 'kW'), F('kva', 'kVA'), F('kvar', 'kVAR'), F('pf', ''), F('hz', 'Hz'),
  F('v', 'V'), F('v_l1', 'V'), F('v_l2', 'V'), F('v_l3', 'V'),
  F('a', 'A'), F('a_l1', 'A'), F('a_l2', 'A'), F('a_l3', 'A'),
  F('kw_l1', 'kW'), F('kw_l2', 'kW'), F('kw_l3', 'kW'),
  F('kwh', 'kWh'),
];
/** จุดวัดไฟฟ้าบนแผนผัง (ค่าหลัก = เลขมิเตอร์ kWh) */
export const EL_KEYS: MeterKey[] = ['power', 'tr1', 'tr2', 'tr3', 'tr4', 'tr5', 'cda'];
/** ชิลเลอร์บนแผนผัง (ระบบชิลเลอร์): o_chiller = ลานโหลดโกดัง, o_b5chiller = ดาดฟ้าอาคาร 5 */
export const CH_KEYS: MeterKey[] = ['chiller', 'b5chiller'];

/** ช่องรายละเอียดของ Purified Water จากรายการเซนเซอร์ของระบบ (ตั้งโดย store/pwFactoryFields) — null = ยังไม่โหลด */
let PW_FIELDS: DetailField[] | null = null;
export const setPwDetailFields = (list: DetailField[] | null) => {
  PW_FIELDS = list;
};

export function detailFields(k: MeterKey): DetailField[] {
  if (EL_KEYS.includes(k)) return [...(TR_KVA[k] ? [F('size', '')] : []), ...EL_FIELDS];
  if (k === 'gen') return [F('gen_state', ''), F('fuel', 'L'), F('kw', 'kW'), F('v', 'V'), F('a', 'A'), F('hz', 'Hz'), F('run_hours', 'h'), F('battery', 'V'), F('coolant', '°C')];
  if (k === 'pwtank') {
    const flow: DetailField = { id: 'flow', th: locTh('data.factory_sensors.flow_dn.name', { dn: PIPE_DN }), en: locEn('data.factory_sensors.flow_dn.name', { dn: PIPE_DN }), u: 'm³/h' };
    // ค่าทั้งหมดของระบบ PW (ตามรายการเซนเซอร์ใน backend) ; ยังโหลดไม่ได้ → ชุดตั้งต้น
    return PW_FIELDS ? [F('liters', 'L'), flow, ...PW_FIELDS] : [F('liters', 'L'), F('vel', 'm/s'), flow, F('uv', ''), F('toc', 'ppb'), F('cond', 'µS/cm')];
  }
  if (k === 'boiler') return [F('fuel', '%', 'boiler_fuel'), F('feed', '%'), F('drum', '%'), F('burner', ''), F('stack', '°C'), F('steam_flow', 'kg/h'), F('fuel_rate', 'L/h')];
  if (CH_KEYS.includes(k)) return [F('ch_state', ''), F('ch_iwt', '°C'), F('ch_dt', '°C'), F('ch_sp', '°C'), F('ch_comp', ''), F('ch_ambient', '°C'), F('ch_kw', 'kW'), F('ch_a', 'A')];
  if (k === 'solar_fac' || k === 'solar_wh') return [F('energy_today', 'kWh'), F('energy_total', 'kWh'), F('inv_state', ''), F('irradiance', 'W/m²'), F('panel_temp', '°C')];
  if (SENSORS.find((s) => s.key === k)?.group === 'water' || k === 'pool') return WATER_FIELDS;
  return [];
}

/** ชื่อของค่าหลักตั้งต้นของแต่ละจุด (ตรงกับค่าที่ factoryLive ใช้เป็นค่าหลัก) */
const MAIN_KIND: Partial<Record<MeterKey, string>> = {
  gen: 'gen_fuel', water: 'water_meter', ww_sbr: 'do', ww_sand: 'turb', boiler: 'steam', solar_fac: 'solar_kw', solar_wh: 'solar_kw', chiller: 'chiller_owt', b5chiller: 'chiller_owt',
};
export function mainValueName(k: MeterKey): { th: string; en: string } {
  const kind = MAIN_KIND[k] ?? (EL_KEYS.includes(k) ? 'energy' : 'level');
  return { th: locTh(`data.factory_sensors.main_value.${kind}.name`), en: locEn(`data.factory_sensors.main_value.${kind}.name`) };
}

// ช่องที่ซ่อนเป็นค่าเริ่มต้น (ไม่มีข้อมูลสำหรับจุดนั้น) — เปิดเองได้ในหน้าตั้งค่า
export const DEFAULT_HIDDEN: Partial<Record<MeterKey, DetailId[]>> = {
  water: ['vol', 'height'],
  pool: ['press', 'vol', 'height'],
  gen: ['v', 'a', 'hz'],
  boiler: ['steam_flow', 'fuel_rate'],
  solar_fac: ['irradiance', 'panel_temp'],
  solar_wh: ['irradiance', 'panel_temp'],
};
export const hiddenOf = (hf: Partial<Record<MeterKey, DetailId[]>>, k: MeterKey): DetailId[] => hf[k] ?? DEFAULT_HIDDEN[k] ?? [];

// แถวในหน้าตั้งค่า ↔ key ของมิเตอร์ (also = key อื่นที่รวมในแถวเดียวกัน)
export const sensorKeys = (s: SensorInfo): MeterKey[] => [s.key, ...(s.also ?? [])];
export const primaryOf = (k: MeterKey): MeterKey => SENSORS.find((s) => s.key === k || s.also?.includes(k))?.key ?? k;
export const sensorFields = (s: SensorInfo): DetailField[] => sensorKeys(s).flatMap(detailFields);

// ===== รายการที่ super admin เพิ่ม/ลบเอง (หน้าตั้งค่าแผนผัง) — เก็บตาม key หลักของแถว =====
/** ช่องที่เพิ่มเอง: metric = ชื่อค่าในข้อมูลล่าสุดของจุดนั้น (เช่น kvar, ph, ro1_conduct) */
export type ExtraField = DetailField & { id: `x:${string}`; metric: string; dp: number };
export const extraFieldId = (metric: string): `x:${string}` => `x:${metric}`;

/** รายการช่องของแถว = ช่องตั้งต้น − ช่องที่ลบ + ช่องที่เพิ่ม */
export function fieldsWithCustom(base: DetailField[], extra: ExtraField[] | undefined, removed: DetailId[] | undefined): DetailField[] {
  const out = removed?.length ? base.filter((f) => !removed.includes(f.id)) : base;
  return extra?.length ? [...out, ...extra.filter((x) => !out.some((f) => f.id === x.id))] : out;
}
