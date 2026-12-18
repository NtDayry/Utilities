/**
 * ค่าจริงของทุกจุดบนแผนผังโรงงาน 3 มิติ (ไม่มีข้อมูลจำลอง)
 *
 * แหล่งข้อมูล
 *   ระบบน้ำประปา      GET /points/water/latest      ถัง/บ่อ/มิเตอร์ (water_systems) + บ่อประปา+ปั๊ม (__water_supply__)
 *   ระบบไฟฟ้า         GET /points/electrical/latest  มิเตอร์ / หม้อแปลง / CDA / เครื่องปั่นไฟ
 *   บำบัดน้ำเสีย       GET /points/wastewater/latest
 *   Boiler / โซลาร์    GET /points/{boiler,solar}/latest (+ summary ของโซลาร์ = พลังงานวันนี้)
 *   ชิลเลอร์          GET /points/chiller/latest (o_chiller / o_b5chiller — objectId ของจุดชิลเลอร์)
 *   Purified Water    MQTT ผ่าน backend (usePwTankLevel / usePwSensors) + สถานะเซนเซอร์ของระบบ PW
 *                     ช่องรายละเอียด = ค่าทุกตัวของระบบ PW ตามรายการเซนเซอร์ (store/pwFactoryFields)
 *   Alarm             lib/alarmCenter.ts (ร่วมกับกระดิ่ง header): เหตุการณ์จาก alarm engine ของ backend ทุกระบบ + Purified Water
 *                     แสดงตามการตั้งค่าแยกความรุนแรง (ผัง 3D) + "แจ้งเตือนบนเว็บ" ของกฎ ; ไม่ประเมินเกณฑ์ซ้ำในหน้าเว็บ
 *   (เดิม)            GET /alarms/events?active=true (เหตุการณ์ที่ยังไม่จบจาก alarm engine ของ backend) + แจ้งทันทีทาง WebSocket
 *
 * จุดบนแผนผัง ↔ จุดในฐานข้อมูล: objectId ของจุด (ตั้งในหน้า "ตั้งค่า MQTT") = id วัตถุบนแผนผัง (METER_OF)
 * ระบบน้ำ: id ของระบบ = key บนแผนผัง (tank14 / b5tank / whtank) ; มิเตอร์น้ำประปาหลัก = ระบบชนิด "มิเตอร์น้ำ" id "water" หรือระบบมิเตอร์แรก
 */
import { useEffect, useMemo, useState } from 'react';
import { getAlertRules, type AlertRule } from '@/api/alerts/alertRules';
import { WATER_SUPPLY_SYSTEM_ID } from '@/api/utilities/utilitiesApi';
import { useActiveAlarms as useAlarmCenter, type AlarmSource, type CenterAlarm } from '@/lib/alarmCenter';
import { periodTotal, usePoints, usePointsLatest, usePointsSummary } from '@/hooks/usePoints';
import { usePwTankLevel } from '@/hooks/usePwTankLevel';
import { PW_DEFAULT_DEFS, usePwFactoryFields, type PwFieldDef } from '@/store/pwFactoryFields';
import { useWaterSystems } from '@/store/waterSystems';
import { useFactorySensorSettings, type LocName } from '@/store/factorySensorSettings';
import { capacityM3, findMainMeter } from '@/lib/waterSystems/model';
import { METER_OF } from '@/lib/factoryDetailLinks';
import { CH_KEYS, EL_KEYS, SENSORS, TR_KVA, TR_PF, sensorKeys, type DetailField, type DetailId, type ExtraField, type MeterKey } from '@/lib/factorySensors';
import { locEn, locTh } from '@/lib/locText';
import { chillerReadingOf, meterReadingOf, moduleCount } from '@/lib/chiller';
import type { PointConfig, PointDomain, PointLatest } from '@/types/point.types';
import type { WaterSystemConfig } from '@/types/waterSystem.types';
import type { AlarmSeverity, UtilitySystem } from '@/lib/utilityAlarms/types';
import type { PwSensorStatus } from '@/hooks/usePwSensors';

export interface LiveValue {
  /** ค่าหลัก (null = ยังไม่มีข้อมูล) */
  value: number | null;
  unit: string;
  dp: number;
  /** ค่าของช่องรายละเอียด (ข้อความพร้อมแสดง) */
  details: Partial<Record<DetailId, string>>;
  /** ช่องที่จุดวัดไม่ได้เปิดอ่านค่า (ตั้งค่าการรับข้อมูลของมิเตอร์) → ไม่แสดงในกล่องข้อมูล */
  off?: DetailId[];
  /** alarm ของค่าหลักตั้งต้น (+ ขัดข้องของเครื่อง เช่น fault) — ไม่รวม metric ที่ไม่ได้แสดงในจุดนั้น */
  alarm: boolean;
  /** alarm ขาดการสื่อสารของจุด (metric 'comm' จาก alarm engine) */
  comm: boolean;
  /** alarm รายช่องรายละเอียด */
  fieldAlarm: Partial<Record<DetailId, boolean>>;
  /** ข้อมูลเก่ากว่าเกณฑ์ขาดการสื่อสาร */
  stale: boolean;
  /** key ของ alarm ทั้งหมดที่จุดนี้ (CenterAlarm.key) — ใช้หาจุดบนผังจากกระดิ่ง ("ดูบนผัง 3D") และรายการรับทราบในกล่องข้อมูล */
  alarmKeys: string[];
  /** ความรุนแรงสูงสุดของ alarm: main = ค่าหลักตั้งต้น, comm = ขาดการสื่อสาร, field = รายช่อง (ใช้เลือกสี แดง / เหลืองอำพัน / ฟ้า) */
  sev: { main?: AlarmSeverity; comm?: AlarmSeverity; field: Partial<Record<DetailId, AlarmSeverity>> };
  /** ทิศของ alarm: hi = สูงกว่าค่าที่กำหนด (H/HH), lo = ต่ำกว่า (L/LL) — ใช้แสดงลูกศร ▲/▼ หน้าค่าในป้ายรายละเอียด */
  dir: { main?: AlarmDir; field: Partial<Record<DetailId, AlarmDir>> };
  /** alarm ที่ไปติดช่องข้างเคียง (เช่น กระแสไม่สมดุล → ช่องกระแส) — ชื่อ/ค่าของ alarm จริง ใช้แสดงแทนในรายการ alarm */
  fieldNote?: Partial<Record<DetailId, { th: string; en: string; v: string; u: string; sev: AlarmSeverity }>>;
}

export type AlarmDir = 'hi' | 'lo';
/** ทิศของ alarm จากระดับ (H/HH/L/LL) หรือเทียบค่ากับเกณฑ์ (Purified Water ไม่มีระดับ) ; STATE/COMM → ไม่มีทิศ */
export function alarmDir(e: CenterAlarm): AlarmDir | undefined {
  if (e.level === 'H' || e.level === 'HH') return 'hi';
  if (e.level === 'L' || e.level === 'LL') return 'lo';
  if (e.level === 'STATE' || e.level === 'COMM') return undefined;
  if (e.value !== null && e.limit !== null && e.value !== e.limit) return e.value > e.limit ? 'hi' : 'lo';
  return undefined;
}

const SEV_RANK: Record<AlarmSeverity, number> = { critical: 3, warning: 2, info: 1 };
/** ความรุนแรงที่สูงกว่า */
export const maxSev = (a?: AlarmSeverity, b?: AlarmSeverity): AlarmSeverity | undefined => (!a ? b : !b ? a : SEV_RANK[a] >= SEV_RANK[b] ? a : b);
export type LiveValues = Record<MeterKey, LiveValue>;

const ALL_KEYS: MeterKey[] = SENSORS.flatMap(sensorKeys);
const EMPTY: LiveValue = { value: null, unit: '', dp: 1, details: {}, alarm: false, comm: false, fieldAlarm: {}, stale: false, alarmKeys: [], sev: { field: {} }, dir: { field: {} } };
const COMM_METRIC = 'comm';
/** id วัตถุบนแผนผัง → key */
const KEY_OF_OBJECT: Record<string, MeterKey> = Object.fromEntries(Object.entries(METER_OF).map(([o, ks]) => [o, ks[0]]));
const WATER_TANK_KEYS: MeterKey[] = ['tank14', 'b5tank', 'whtank'];
/** หน่วยบำบัดน้ำเสีย: ค่าหลักของแต่ละจุดบนแผนผัง */
const WW_MAIN: Partial<Record<MeterKey, string>> = { ww_final: 'level', ww_sbr: 'do', ww_sand: 'turb', ww_eq: 'level', pool: 'level' };
const PIPE_A = Math.PI * (0.0657 / 2) ** 2; // ท่อ Purified Water DN65 (พื้นที่หน้าตัด m²) → อัตราการไหล = ความเร็ว × พื้นที่

const num = (l: PointLatest | undefined, k: string): number | null => {
  const v = l?.metrics?.[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};
const f = (x: number | null | undefined, d = 1) => (x === null || x === undefined ? '–' : x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const fieldOf = (p: PointConfig | undefined, key: string) => p?.fields.find((x) => x.key === key && x.enabled);
const onOff = (v: number | null, fault?: number | null) => (fault ? 'FAULT' : v === null ? '–' : v >= 0.5 ? 'ON' : 'OFF');

/** จุดของ domain ที่ผูกกับวัตถุบนแผนผัง → key */
export function pointsByKey(points: PointConfig[]): Partial<Record<MeterKey, PointConfig>> {
  return byKey(points);
}
function byKey(points: PointConfig[]): Partial<Record<MeterKey, PointConfig>> {
  const out: Partial<Record<MeterKey, PointConfig>> = {};
  for (const p of points) {
    const k = KEY_OF_OBJECT[p.objectId];
    if (k && !out[k]) out[k] = p;
  }
  return out;
}

type AlarmIndex = Map<string, CenterAlarm[]>;
const refKey = (system: AlarmSource, ref: string) => `${system}|${ref}`;

/**
 * ใส่ alarm ของจุด
 *   metric ของค่าหลักตั้งต้น (builtinMetrics().main) / mainToo → alarm ของค่าหลัก
 *   metric ของช่องรายละเอียด (map + builtinMetrics().fields) → alarm ของช่องนั้น
 *   'comm' → ขาดการสื่อสาร
 *   metric อื่นที่ไม่ได้แสดงในจุดนี้ → ไม่แสดง (ถ้าเพิ่มเป็นรายการเองจะติดที่ช่องนั้นในขั้น "รายการที่เพิ่มเอง")
 */
function applyAlarms(k: MeterKey, v: LiveValue, events: CenterAlarm[] | undefined, map: Record<string, DetailId | DetailId[]>, mainToo: string[] = []) {
  if (!events?.length) return;
  const b = builtinMetrics(k);
  const full: Record<string, DetailId[]> = {};
  for (const [id, ms] of Object.entries(b.fields) as [DetailId, string[]][]) for (const m of ms ?? []) (full[m] ??= []).push(id);
  for (const [m, d] of Object.entries(map)) full[m] = Array.isArray(d) ? d : [d];
  for (const ev of events) {
    if (!v.alarmKeys.includes(ev.key)) v.alarmKeys.push(ev.key);
    const m = ev.metric;
    if (m === COMM_METRIC) {
      v.comm = true;
      v.sev.comm = maxSev(v.sev.comm, ev.severity);
      continue;
    }
    if (b.main.includes(m) || mainToo.includes(m)) {
      v.alarm = true;
      v.sev.main = maxSev(v.sev.main, ev.severity);
      v.dir.main ??= alarmDir(ev);
    }
    for (const id of full[m] ?? []) {
      if (!(b.fields[id] ?? []).includes(m) && (!v.fieldNote?.[id] || maxSev(v.fieldNote[id]!.sev, ev.severity) !== v.fieldNote[id]!.sev)) {
        const val = ev.value === null ? '–' : ev.value.toLocaleString('en-US', { maximumFractionDigits: Math.max(0, ev.dp ?? 1) });
        (v.fieldNote ??= {})[id] = { th: ev.nameTh, en: ev.nameEn, v: val, u: ev.unit, sev: ev.severity };
      }
      v.fieldAlarm[id] = true;
      v.sev.field[id] = maxSev(v.sev.field[id], ev.severity);
      v.dir.field[id] ??= alarmDir(ev);
    }
  }
}

/** Purified Water: สถานะเซนเซอร์ที่ถือว่าขาดการสื่อสาร (alarm ค่าเกินเกณฑ์มาจากกฎแจ้งเตือนของ PW แทนสถานะเซนเซอร์) */
const PW_COMM: PwSensorStatus[] = ['no_signal'];

/** จุดบนแผนผัง → จุด/ระบบในฐานข้อมูล (ใช้กับรายการที่ super admin เพิ่มเอง) — Purified Water ไม่อยู่ในนี้ (ค่ามาทาง MQTT ของระบบ PW) */
type Source = { system: UtilitySystem; ref: string; point?: PointConfig };
function factorySources(pts: Record<PointDomain, PointConfig[]>, systems: { id: string; kind: Parameters<typeof findMainMeter>[0][number]['kind'] }[]) {
  const out: Partial<Record<MeterKey, Source>> = {};
  for (const d of ['electrical', 'wastewater', 'boiler', 'solar', 'chiller'] as PointDomain[])
    for (const [k, p] of Object.entries(byKey(pts[d])) as [MeterKey, PointConfig][]) out[k] ??= { system: d, ref: p.id, point: p };
  out.pump = { system: 'water', ref: WATER_SUPPLY_SYSTEM_ID };
  for (const k of WATER_TANK_KEYS) if (systems.some((x) => x.id === k)) out[k] = { system: 'water', ref: k };
  const main = findMainMeter(systems);
  if (main) out.water = { system: 'water', ref: main.id };
  return out;
}

/**
 * ค่าในข้อมูล (metric) ที่แสดงอยู่แล้วในจุดนั้น — ค่าหลัก + ช่องตั้งต้นแต่ละช่อง (ตรงกับการคำนวณใน useFactoryLive ด้านล่าง)
 * หน้าตั้งค่าใช้กันไม่ให้เพิ่มค่าซ้ำกับที่มีอยู่แล้ว
 */
const WATER_BUILTIN: Partial<Record<DetailId, string[]>> = { flow: ['flow_rate'], meter: ['meter_total'], press: ['pressure_bar'], vol: ['volume_l'], height: ['level_cm'] };
/** ช่องรายละเอียดของมิเตอร์ไฟฟ้า → ค่าในข้อมูล + ทศนิยม (ช่องที่ไม่ได้ระบุ = ชื่อเดียวกับ metric) */
const EL_DETAIL: [DetailId, string, number][] = [
  ['kw', 'kw', 1], ['kva', 'kva', 1], ['kvar', 'kvar', 1], ['pf', 'pf', 2], ['hz', 'hz', 2],
  ['v', 'v_ll', 1], ['v_l1', 'v_l1', 1], ['v_l2', 'v_l2', 1], ['v_l3', 'v_l3', 1],
  ['a', 'a_avg', 1], ['a_l1', 'a_l1', 1], ['a_l2', 'a_l2', 1], ['a_l3', 'a_l3', 1],
  ['kw_l1', 'kw_l1', 1], ['kw_l2', 'kw_l2', 1], ['kw_l3', 'kw_l3', 1], ['kwh', 'kwh', 0],
];
/** alarm ของค่าที่ชื่อช่อง = ชื่อ metric (เช่น v_l1, a_l2, kvar) */
const EL_ALARM_DIRECT: Record<string, DetailId> = Object.fromEntries(EL_DETAIL.filter(([id, metric]) => id === metric && id !== 'kw' && id !== 'kwh').map(([id]) => [id, id]));
const EL_BUILTIN: Partial<Record<DetailId, string[]>> = Object.fromEntries(EL_DETAIL.map(([id, metric]) => [id, [metric]]));
/**
 * alarm ของระบบไฟฟ้า (ตามกฎในหน้าตั้งค่าการแจ้งเตือนไฟฟ้า) → ช่องบนป้ายรายละเอียด
 * metric ที่ไม่มีช่องของตัวเอง ไปติดที่ช่องที่ใกล้ที่สุด (เช่น แรงดันไม่สมดุล → แรงดัน, โหลด % → kVA/ขนาด)
 */
const EL_ALARM_MAP: Record<string, DetailId | DetailId[]> = {
  v_ll: 'v', v_l12: 'v', v_l23: 'v', v_l31: 'v', v_unbalance_pct: 'v', phase_loss: 'v',
  a_avg: 'a', unbalance_pct: 'a',
  load_pct: ['kva', 'size'], pf: 'pf', hz: 'hz',
};
const GEN_ALARM_MAP: Record<string, DetailId | DetailId[]> = {
  ...EL_ALARM_MAP,
  v_l1: 'v', v_l2: 'v', v_l3: 'v', a_l1: 'a', a_l2: 'a', a_l3: 'a', load_pct: 'kw', gen_load_pct: 'kw', kva: 'kw', kvar: 'kw',
  gen_fault: 'gen_state', gen_trip: 'gen_state', gen_warning: 'gen_state', running: 'gen_state', oil_bar: 'gen_state', rpm: 'gen_state',
  mains_v: 'gen_state', mains_hz: 'gen_state', coolant_c: 'coolant', battery_v: 'battery', fuel_l: 'fuel',
};
export function builtinMetrics(k: MeterKey, pwDefs: { id: DetailId; metric: string }[] = []): { main: string[]; fields: Partial<Record<DetailId, string[]>> } {
  if (k === 'gen')
    return {
      main: ['fuel_pct'],
      fields: { ...EL_BUILTIN, gen_state: ['gen_fault', 'running'], fuel: ['fuel_l'], run_hours: ['run_hours'], battery: ['battery_v'], coolant: ['coolant_c'] },
    };
  if (EL_KEYS.includes(k)) return { main: ['kwh'], fields: EL_BUILTIN };
  if (k === 'boiler')
    return {
      main: ['steam_bar'],
      fields: { fuel: ['fuel_pct'], feed: ['feed_tank_pct'], drum: ['water_level_pct'], burner: ['running', 'fault'], stack: ['stack_c'], steam_flow: ['steam_flow'], fuel_rate: ['fuel_rate'] },
    };
  if (CH_KEYS.includes(k))
    return {
      main: ['total_owt_c'],
      fields: { ch_state: ['unit_on'], ch_iwt: ['total_iwt_c'], ch_sp: ['sp_cool_owt'] },
    };
  if (k === 'solar_fac' || k === 'solar_wh')
    return {
      main: ['kw'],
      fields: { energy_today: ['kwh_today'], energy_total: ['kwh_total'], inv_state: ['running', 'fault'], irradiance: ['irradiance'], panel_temp: ['panel_c'] },
    };
  if (k === 'pool') return { main: ['level'], fields: { flow: ['discharge'], meter: ['discharge_total'] } };
  if (WW_MAIN[k]) return { main: [WW_MAIN[k]!], fields: {} };
  if (k === 'water') return { main: ['meter_total'], fields: WATER_BUILTIN };
  if (k === 'pump' || WATER_TANK_KEYS.includes(k)) return { main: ['level_pct'], fields: WATER_BUILTIN };
  if (k === 'pwtank') {
    const fields: Partial<Record<DetailId, string[]>> = { liters: ['water_level'] };
    for (const d of pwDefs.length ? pwDefs : PW_DEFAULT_DEFS) fields[d.id] = [d.metric];
    return { main: ['water_level'], fields };
  }
  return { main: [], fields: {} };
}

/** ค่าที่เลือกเพิ่มได้ของแต่ละจุด (หน้าตั้งค่าแผนผัง) */
export type MetricOption = { metric: string; th: string; en: string; u: string; dp: number };
export const labelOf = (key: string, ref: string) => {
  const th = locTh(key), en = locEn(key);
  return th === key ? { th: ref, en: ref } : { th, en };
};

/** รายการค่าที่มีของทุกจุด: ช่องที่ตั้งไว้ในจุดนั้น (ตั้งค่า MQTT / Modbus) + ค่าที่ได้รับจริงล่าสุด ; Purified Water = รายการเซนเซอร์ของระบบ */
export function useFactoryMetricCatalog(): Partial<Record<MeterKey, MetricOption[]>> {
  const el = usePoints('electrical').points;
  const ww = usePoints('wastewater').points;
  const bo = usePoints('boiler').points;
  const so = usePoints('solar').points;
  const ch = usePoints('chiller').points;
  const lWater = usePointsLatest('water');
  const lEl = usePointsLatest('electrical');
  const lWw = usePointsLatest('wastewater');
  const lBo = usePointsLatest('boiler');
  const lSo = usePointsLatest('solar');
  const lCh = usePointsLatest('chiller');
  const systems = useWaterSystems((s) => s.systems);
  const pwDefs = usePwFactoryFields((s) => s.defs);
  const pwFields = usePwFactoryFields((s) => s.fields);
  const loadPw = usePwFactoryFields((s) => s.load);
  useEffect(() => {
    void loadPw();
  }, [loadPw]);
  return useMemo(() => {
    const latest: Record<UtilitySystem, Record<string, PointLatest>> = { water: lWater, electrical: lEl, wastewater: lWw, boiler: lBo, solar: lSo, chiller: lCh };
    const out: Partial<Record<MeterKey, MetricOption[]>> = {};
    for (const [k, src] of Object.entries(factorySources({ electrical: el, wastewater: ww, boiler: bo, solar: so, chiller: ch }, systems)) as [MeterKey, Source][]) {
      const list: MetricOption[] = [];
      for (const fd of src.point?.fields ?? []) {
        if (!fd.enabled) continue;
        const loc = src.system === 'electrical' ? labelOf(`points.el_field.${fd.key}`, fd.key) : { th: fd.name || fd.nameEn || fd.key, en: fd.nameEn || fd.name || fd.key };
        list.push({ metric: fd.key, ...loc, u: fd.unit ?? '', dp: fd.dp ?? 2 });
      }
      for (const m of Object.keys(latest[src.system][src.ref]?.metrics ?? {}).sort())
        if (!list.some((x) => x.metric === m)) list.push({ metric: m, th: m, en: m, u: '', dp: 2 });
      out[k] = list;
    }
    out.pwtank = [
      { metric: 'water_level', th: 'Water Level', en: 'Water Level', u: '', dp: 0 },
      ...pwDefs.map((d, i) => ({ metric: d.metric, th: pwFields[i]?.th ?? d.metric, en: pwFields[i]?.en ?? d.metric, u: pwFields[i]?.u ?? '', dp: d.dp })),
    ];
    return out;
  }, [el, ww, bo, so, ch, lWater, lEl, lWw, lBo, lSo, lCh, systems, pwDefs, pwFields]);
}

/** ข้อมูลดิบชุดเดียวกับที่ใช้คำนวณจุดบนผัง — ใช้กับจุดที่เพิ่มด้วยเครื่องมือจัดวาง (lib/placedPoints) */
export interface FactoryLiveCtx {
  points: Record<PointDomain, PointConfig[]>;
  systems: WaterSystemConfig[];
  latest: Record<PointDomain | 'water', Record<string, PointLatest>>;
  alarms: CenterAlarm[];
  pw: {
    value: (metric: string) => number | null;
    percent: number | null;
    level: number | null;
    unit: string;
    offline: boolean;
    comm: boolean;
    defs: PwFieldDef[];
    fields: DetailField[];
    /** ทิศของ alarm PW จากเกณฑ์ของกฎ (เหตุการณ์ PW ไม่มีระดับ H/L) */
    dirOf: (e: CenterAlarm) => AlarmDir | undefined;
  };
}

/** ทิศของ alarm PW: เทียบค่าที่ทำให้เกิด alarm (หรือค่าปัจจุบัน) กับเกณฑ์ต่ำสุด/สูงสุดของกฎ */
function pwRuleDir(e: CenterAlarm, rules: AlertRule[], cur: number | null): AlarmDir | undefined {
  const r = rules.find((x) => x.device_name === e.ref && x.metric_name === e.metric);
  if (!r) return undefined;
  const val = e.value ?? cur;
  if (val !== null && r.threshold_max !== null && val > r.threshold_max) return 'hi';
  if (val !== null && r.threshold_min !== null && val < r.threshold_min) return 'lo';
  if (r.threshold_max !== null && r.threshold_min === null) return 'hi';
  if (r.threshold_min !== null && r.threshold_max === null) return 'lo';
  return undefined;
}

export const useFactoryLive = (): LiveValues => useFactoryLiveCtx().meters;

export function useFactoryLiveCtx(): { meters: LiveValues; ctx: FactoryLiveCtx } {
  const el = usePoints('electrical');
  const ww = usePoints('wastewater');
  const bo = usePoints('boiler');
  const so = usePoints('solar');
  const ch = usePoints('chiller');
  const lWater = usePointsLatest('water');
  const lEl = usePointsLatest('electrical');
  const lWw = usePointsLatest('wastewater');
  const lBo = usePointsLatest('boiler');
  const lSo = usePointsLatest('solar');
  const lCh = usePointsLatest('chiller');
  const solarSummary = usePointsSummary('solar');
  const systems = useWaterSystems((s) => s.systems);
  const loadSystems = useWaterSystems((s) => s.load);
  useEffect(() => {
    loadSystems().catch((e) => console.warn('[factory-live] water systems load failed:', e));
  }, [loadSystems]);
  const extraFields = useFactorySensorSettings((s) => s.extraFields);
  const pw = usePwTankLevel();
  const pwDefs = usePwFactoryFields((s) => s.defs);
  const loadPwFields = usePwFactoryFields((s) => s.load);
  useEffect(() => {
    void loadPwFields();
  }, [loadPwFields]);
  // alarm ที่แสดงบนผัง 3D (ตั้งค่าแยกความรุนแรง + "แจ้งเตือนบนเว็บ" ของกฎ) — store เดียวกับกระดิ่ง header
  const alarms = useAlarmCenter().map;
  // เกณฑ์ของกฎ Purified Water (เหตุการณ์ PW ไม่มีระดับ H/L) → ใช้หาทิศลูกศร ▲/▼ ; โหลดใหม่เมื่อชุด alarm ของ PW เปลี่ยน
  const pwAlarmSig = alarms.filter((e) => e.source === 'purified').map((e) => e.key).sort().join(',');
  const [pwRules, setPwRules] = useState<AlertRule[]>([]);
  useEffect(() => {
    if (!pwAlarmSig) return;
    let alive = true;
    getAlertRules()
      .then((r) => alive && setPwRules(r))
      .catch((e) => console.warn('[factory-live] alert rules load failed:', e));
    return () => {
      alive = false;
    };
  }, [pwAlarmSig]);

  const alarmIdx: AlarmIndex = useMemo(() => {
    const m: AlarmIndex = new Map();
    for (const ev of alarms) {
      const k = refKey(ev.source, ev.ref);
      (m.get(k) ?? m.set(k, []).get(k)!).push(ev);
    }
    return m;
  }, [alarms]);

  // คำนวณใหม่เฉพาะเมื่อข้อมูลเปลี่ยน (ค่า PW มาถี่ทาง MQTT — ไม่ต้องคำนวณทุก render)
  const { percent: pwPercent, volumeM3: pwVol, capacityM3: pwCap, level: pwLevel, unit: pwUnit, status: pwStatus } = pw;
  const { value: pwValue, has: pwHas, sensorStatus: pwSensorStatus } = pw.sensors;
  const meters = useMemo(() => {
  const latest: Record<PointDomain | 'water', Record<string, PointLatest>> = { water: lWater, electrical: lEl, wastewater: lWw, boiler: lBo, solar: lSo, chiller: lCh };
  const out = {} as LiveValues;
  for (const k of ALL_KEYS) out[k] = { ...EMPTY, details: {}, fieldAlarm: {}, alarmKeys: [], sev: { field: {} }, dir: { field: {} }, unit: SENSORS.find((s) => s.key === k)?.unit ?? '' };
  const stale = (l: PointLatest | undefined) => !!l?.at && l.stale;

  // ---------------- ระบบไฟฟ้า (มิเตอร์ / หม้อแปลง / CDA / เครื่องปั่นไฟ)
  const elBy = byKey(el.points);
  for (const k of [...EL_KEYS, 'gen'] as MeterKey[]) {
    const p = elBy[k];
    if (!p) continue;
    const l = latest.electrical[p.id];
    const v = out[k];
    const m = (key: string) => num(l, key);
    v.stale = stale(l);
    v.details = Object.fromEntries(EL_DETAIL.map(([id, metric, dp]) => [id, f(m(metric), dp)]));
    // ค่าที่ไม่ได้เปิดในการตั้งค่าการรับข้อมูลของมิเตอร์ (หน้า electricity/meters/<id>) → ไม่แสดงบนแผนผังด้วย
    // ค่าที่คำนวณได้ (เช่น แรงดันเฉลี่ยจาก L1-L3, kVA จาก kW/PF) แสดงด้วย ถึงจะไม่ได้เปิด field นั้นตรง ๆ
    if (k !== 'gen') v.off = EL_DETAIL.filter(([, metric]) => !fieldOf(p, metric) && m(metric) === null).map(([id]) => id);
    const evs = alarmIdx.get(refKey('electrical', p.id));
    if (k === 'gen') {
      Object.assign(v, { value: m('fuel_pct'), unit: '%', dp: 1 });
      Object.assign(v.details, {
        gen_state: m('gen_fault') ? 'FAULT' : m('running') === null ? '–' : m('running')! >= 0.5 ? 'RUN' : 'STANDBY',
        fuel: f(m('fuel_l'), 0),
        run_hours: f(m('run_hours'), 1),
        battery: f(m('battery_v'), 1),
        coolant: f(m('coolant_c'), 1),
      });
      applyAlarms(k, v, evs, GEN_ALARM_MAP, ['gen_fault', 'gen_trip']);
    } else {
      const hasKwh = !!fieldOf(p, 'kwh');
      Object.assign(v, hasKwh ? { value: m('kwh'), unit: 'kWh', dp: 0 } : { value: m('kw'), unit: 'kW', dp: 1 });
      // ขนาดหม้อแปลง = พิกัดของจุดวัดในฐานข้อมูล (ตั้งได้ทั้งหน้ามิเตอร์และหน้าตั้งค่าแผนผัง — ค่าเดียวกัน)
      const kva = p.ratingKva > 0 ? p.ratingKva : TR_KVA[k];
      if (kva) v.details.size = `${kva.toLocaleString('en-US')} kVA (≈ ${(kva * TR_PF).toLocaleString('en-US')} kW)`;
      applyAlarms(k, v, evs, { ...EL_ALARM_DIRECT, ...EL_ALARM_MAP }, hasKwh ? [] : ['kw']);
    }
  }

  // ---------------- บำบัดน้ำเสีย
  const wwBy = byKey(ww.points);
  for (const [k, mainKey] of Object.entries(WW_MAIN) as [MeterKey, string][]) {
    const p = wwBy[k];
    if (!p) continue;
    const l = latest.wastewater[p.id];
    const fm = fieldOf(p, mainKey);
    const v = out[k];
    Object.assign(v, { value: num(l, mainKey), unit: fm?.unit ?? v.unit, dp: fm?.dp ?? 1, stale: stale(l) });
    if (k === 'pool') v.details = { flow: f(num(l, 'discharge'), 2), meter: f(num(l, 'discharge_total'), 1) };
    applyAlarms(k, v, alarmIdx.get(refKey('wastewater', p.id)), k === 'pool' ? { discharge: 'flow' } : {});
  }

  // ---------------- Boiler (น้ำมันดีเซล)
  const boBy = byKey(bo.points);
  {
    const p = boBy.boiler;
    if (p) {
      const l = latest.boiler[p.id];
      const m = (key: string) => num(l, key);
      const dp = (key: string, d: number) => fieldOf(p, key)?.dp ?? d;
      const v = out.boiler;
      Object.assign(v, { value: m('steam_bar'), unit: fieldOf(p, 'steam_bar')?.unit || 'bar', dp: dp('steam_bar', 2), stale: stale(l) });
      v.details = {
        fuel: f(m('fuel_pct'), dp('fuel_pct', 1)),
        feed: f(m('feed_tank_pct'), dp('feed_tank_pct', 1)),
        drum: f(m('water_level_pct'), dp('water_level_pct', 1)),
        burner: onOff(m('running'), m('fault')),
        stack: f(m('stack_c'), dp('stack_c', 0)),
        steam_flow: f(m('steam_flow'), dp('steam_flow', 0)),
        fuel_rate: f(m('fuel_rate'), dp('fuel_rate', 1)),
      };
      applyAlarms('boiler', v, alarmIdx.get(refKey('boiler', p.id)), { fuel_pct: 'fuel', feed_tank_pct: 'feed', water_level_pct: 'drum', stack_c: 'stack', fault: 'burner', running: 'burner' }, ['fault']);
    }
  }

  // ---------------- ชิลเลอร์ (ระบบชิลเลอร์ — ค่าจากตัวควบคุม Modbus ; o_chiller / o_b5chiller)
  const chBy = byKey(ch.points);
  for (const k of CH_KEYS) {
    const p = chBy[k];
    if (!p) continue;
    const l = latest.chiller[p.id];
    const r = chillerReadingOf(l, moduleCount(p.fields));
    const v = out[k];
    const dt = r.totalIwt !== null && r.totalOwt !== null ? r.totalIwt - r.totalOwt : null;
    const amb = r.modules.map((x) => x.ambient).filter((x): x is number => x !== null);
    Object.assign(v, { value: r.totalOwt, unit: '°C', dp: 1, stale: stale(l) });
    v.details = {
      ch_state: onOff(num(l, 'unit_on')),
      ch_iwt: f(r.totalIwt, 1),
      ch_dt: f(dt, 1),
      ch_sp: f(r.sp.sp_cool_owt, 0),
      ch_comp: r.at ? `${r.running} / ${r.modules.length * 2}` : '–',
      ch_ambient: f(amb.length ? amb.reduce((s, x) => s + x, 0) / amb.length : null, 1),
    };
    // ค่าไฟจากมิเตอร์ที่ผูกกับชิลเลอร์ (meterId — จุดในระบบไฟฟ้า) ; ไม่ผูก → ไม่แสดง 2 ช่องนี้
    const meter = p.meterId ? el.points.find((x) => x.id === p.meterId) : undefined;
    if (meter) {
      const mr = meterReadingOf(latest.electrical[meter.id]);
      v.details.ch_kw = f(mr.kw, 1);
      v.details.ch_a = f(mr.aAvg, 1);
    } else v.off = ['ch_kw', 'ch_a'];
    applyAlarms(k, v, alarmIdx.get(refKey('chiller', p.id)), { total_iwt_c: 'ch_iwt', sp_cool_owt: 'ch_sp', unit_on: 'ch_state' });
  }

  // ---------------- โซลาร์เซลล์ (2 จุดบนหลังคา)
  const soBy = byKey(so.points);
  for (const k of ['solar_fac', 'solar_wh'] as MeterKey[]) {
    const p = soBy[k];
    if (!p) continue;
    const l = latest.solar[p.id];
    const m = (key: string) => num(l, key);
    const v = out[k];
    Object.assign(v, { value: m('kw'), unit: 'kW', dp: fieldOf(p, 'kw')?.dp ?? 1, stale: stale(l) });
    // พลังงานวันนี้: มิเตอร์สะสม (ผลต่างวันนี้) → อินทิเกรตกำลังผลิต → ค่าที่อินเวอร์เตอร์ส่งมา
    const today =
      (fieldOf(p, 'kwh_total') ? periodTotal(solarSummary, p.id, 'kwh_total', null, 'today') : null) ??
      (fieldOf(p, 'kw') ? periodTotal(solarSummary, p.id, null, 'kw', 'today') : null) ??
      m('kwh_today');
    v.details = {
      energy_today: f(today, 1),
      energy_total: f(m('kwh_total'), 0),
      inv_state: onOff(m('running'), m('fault')),
      irradiance: f(m('irradiance'), 0),
      panel_temp: f(m('panel_c'), 1),
    };
    applyAlarms(k, v, alarmIdx.get(refKey('solar', p.id)), { fault: 'inv_state', running: 'inv_state', panel_c: 'panel_temp', irradiance: 'irradiance' }, ['fault']);
  }

  // ---------------- ระบบน้ำประปา
  const W = latest.water;
  const waterMap = { flow_rate: 'flow', pressure_bar: 'press' } as Record<string, DetailId>;
  {
    // บ่อน้ำประปาโรงงาน + ระบบปั๊ม
    const l = W[WATER_SUPPLY_SYSTEM_ID];
    const m = (key: string) => num(l, key);
    const v = out.pump;
    const vol = m('volume_l');
    Object.assign(v, { value: m('level_pct'), unit: '%', dp: 1, stale: stale(l) });
    v.details = { flow: f(m('flow_rate'), 2), meter: f(m('meter_total'), 1), press: f(m('pressure_bar'), 2), vol: f(vol === null ? null : vol / 1000, 1), height: f(m('level_cm') === null ? null : m('level_cm')! / 100, 2) };
    applyAlarms('pump', v, alarmIdx.get(refKey('water', WATER_SUPPLY_SYSTEM_ID)), waterMap);
  }
  for (const k of WATER_TANK_KEYS) {
    const cfg = systems.find((s) => s.id === k);
    if (!cfg) continue;
    const l = W[cfg.id];
    const m = (key: string) => num(l, key);
    const v = out[k];
    const vol = m('volume_l');
    const cap = capacityM3(cfg);
    Object.assign(v, { value: m('level_pct'), unit: '%', dp: 1, stale: stale(l) });
    v.details = {
      flow: f(m('flow_rate'), 2),
      meter: f(m('meter_total'), 1),
      press: '–',
      vol: vol === null ? '–' : `${f(vol / 1000, 1)}${cap > 0 ? ` / ${f(cap, 1)}` : ''}`,
      height: f(m('level_cm') === null ? null : m('level_cm')! / 100, 2),
    };
    applyAlarms(k, v, alarmIdx.get(refKey('water', cfg.id)), waterMap);
  }
  {
    // มิเตอร์น้ำประปาหลัก (หน้าโรงงาน)
    const cfg = findMainMeter(systems);
    if (cfg) {
      const l = W[cfg.id];
      const m = (key: string) => num(l, key);
      const v = out.water;
      Object.assign(v, { value: m('meter_total'), unit: 'm³', dp: 1, stale: stale(l) });
      v.details = { flow: f(m('flow_rate'), 2), meter: f(m('meter_total'), 1), press: '–', vol: '–', height: '–' };
      applyAlarms('water', v, alarmIdx.get(refKey('water', cfg.id)), waterMap);
    }
  }

  // ---------------- Purified Water (ไอคอนเดียวของระบบ: ค่าหลัก = ระดับน้ำในถัง Distribution Loop)
  {
    const s = { value: pwValue, has: pwHas, sensorStatus: pwSensorStatus };
    const v = out.pwtank;
    const vel = s.value('fluid_velocity');
    Object.assign(v, { value: pwPercent === null ? null : +pwPercent.toFixed(1), unit: '%', dp: 1 });
    v.details = {
      liters: pwVol !== null ? `${Math.round(pwVol * 1000).toLocaleString('en-US')}${pwCap ? ` / ${Math.round(pwCap * 1000).toLocaleString('en-US')}` : ''}` : pwLevel !== null ? `${f(pwLevel, 0)} ${pwUnit}` : '–',
      flow: f(vel === null ? null : vel * PIPE_A * 3600, 2),
    };
    // alarm จากกฎแจ้งเตือนของ Purified Water (เหตุการณ์เดียวกับกระดิ่ง) — PW เป็นไอคอนเดียว: ทุก alarm ของ PW อยู่ที่จุดนี้
    const pwEvs = alarms.filter((e) => e.source === 'purified');
    v.alarmKeys = pwEvs.map((e) => e.key);
    const sevOf = (device: string, metric: string) =>
      pwEvs.filter((e) => e.ref === device && e.metric === metric).reduce<AlarmSeverity | undefined>((a, e) => maxSev(a, e.severity), undefined);
    const bad = (device: string, metric: string) => sevOf(device, metric) !== undefined;
    const dirOf = (device: string, metric: string): AlarmDir | undefined => {
      for (const e of pwEvs) {
        if (e.ref !== device || e.metric !== metric) continue;
        const d = alarmDir(e);
        if (d) return d;
        const rd = pwRuleDir(e, pwRules, s.value(metric));
        if (rd) return rd;
      }
      return undefined;
    };
    v.alarm = bad('distribution_loop', 'water_level');
    v.sev.main = sevOf('distribution_loop', 'water_level');
    v.dir.main = dirOf('distribution_loop', 'water_level');
    v.comm = s.has('water_level') && PW_COMM.includes(s.sensorStatus('distribution_loop', 'water_level'));
    if (v.comm) v.sev.comm = 'warning';
    v.fieldAlarm = { flow: bad('flow_metrics', 'fluid_velocity') };
    v.sev.field = { flow: sevOf('flow_metrics', 'fluid_velocity') };
    v.dir.field = { flow: dirOf('flow_metrics', 'fluid_velocity') };
    // ค่าทุกตัวของระบบ PW (ช่องละเซนเซอร์)
    for (const d of pwDefs.length ? pwDefs : PW_DEFAULT_DEFS) {
      v.details[d.id] = f(s.value(d.metric), d.dp);
      v.fieldAlarm[d.id] = bad(d.device, d.metric);
      v.sev.field[d.id] = sevOf(d.device, d.metric);
      v.dir.field[d.id] = dirOf(d.device, d.metric);
    }
    v.stale = pwStatus === 'offline';
    // รายการที่เพิ่มเอง
    for (const x of extraFields.pwtank ?? []) {
      v.details[x.id] = f(s.value(x.metric), x.dp);
      const dev = (pwDefs.find((d) => d.metric === x.metric) ?? { device: 'distribution_loop' }).device;
      v.fieldAlarm[x.id] = bad(dev, x.metric);
      v.sev.field[x.id] = sevOf(dev, x.metric);
      v.dir.field[x.id] = dirOf(dev, x.metric);
    }
  }

  // ---------------- รายการที่ super admin เพิ่มเอง (ทุกระบบยกเว้น PW): ค่าจากข้อมูลล่าสุดของจุดนั้นตาม metric + alarm ของ metric นั้น
  {
    const sources = factorySources({ electrical: el.points, wastewater: ww.points, boiler: bo.points, solar: so.points, chiller: ch.points }, systems);
    for (const [k, list] of Object.entries(extraFields) as [MeterKey, ExtraField[]][]) {
      const v = out[k];
      const src = sources[k];
      if (!v || !src || k === 'pwtank' || !list?.length) continue;
      const l = latest[src.system][src.ref];
      const evs = alarmIdx.get(refKey(src.system, src.ref));
      for (const x of list) {
        v.details[x.id] = f(num(l, x.metric), x.dp);
        for (const e of evs ?? []) {
          if (e.metric !== x.metric) continue;
          v.fieldAlarm[x.id] = true;
          v.sev.field[x.id] = maxSev(v.sev.field[x.id], e.severity);
          v.dir.field[x.id] ??= alarmDir(e);
        }
      }
    }
  }

  return out;
  }, [el.points, ww.points, bo.points, so.points, ch.points, lWater, lEl, lWw, lBo, lSo, lCh, solarSummary, systems, alarmIdx, alarms, pwPercent, pwVol, pwCap, pwLevel, pwUnit, pwStatus, pwValue, pwHas, pwSensorStatus, pwDefs, extraFields, pwRules]);

  const pwFields = usePwFactoryFields((s) => s.fields);
  const ctx = useMemo<FactoryLiveCtx>(
    () => ({
      points: { electrical: el.points, wastewater: ww.points, boiler: bo.points, solar: so.points, chiller: ch.points },
      systems,
      latest: { water: lWater, electrical: lEl, wastewater: lWw, boiler: lBo, solar: lSo, chiller: lCh },
      alarms,
      pw: {
        value: pwValue,
        percent: pwPercent === null ? null : +pwPercent.toFixed(1),
        level: pwLevel,
        unit: pwUnit,
        offline: pwStatus === 'offline',
        comm: pwHas('water_level') && PW_COMM.includes(pwSensorStatus('distribution_loop', 'water_level')),
        defs: pwDefs,
        fields: pwFields,
        dirOf: (e) => pwRuleDir(e, pwRules, pwValue(e.metric)),
      },
    }),
    [el.points, ww.points, bo.points, so.points, ch.points, systems, lWater, lEl, lWw, lBo, lSo, lCh, alarms, pwValue, pwPercent, pwLevel, pwUnit, pwStatus, pwHas, pwSensorStatus, pwDefs, pwFields, pwRules],
  );
  return { meters, ctx };
}

/** มี alarm ที่จุดนี้ (ค่าหลัก / ขาดการสื่อสาร / ช่องใดช่องหนึ่ง) — ไม่กรองตามช่องที่แสดง ; แผนผังใช้ alarm เฉพาะช่องที่เลือกแสดง (FactoryLayout3D) */
export const hasAlarm = (v: LiveValue) => v.alarm || v.comm || Object.values(v.fieldAlarm).some(Boolean);

/**
 * ชื่อเซ็นเซอร์บนแผนผัง: ชื่อที่ตั้งในหน้าตั้งค่าแผนผัง (ถ้ามี) ไม่เช่นนั้นจุดวัดไฟฟ้าใช้ชื่อของจุดในฐานข้อมูล
 * (ชื่อเดียวกับหน้า electricity/meters/<id> — แก้จากหน้าไหนก็ได้ค่าเดียวกัน)
 */
export function useSensorNames(): Partial<Record<MeterKey, LocName>> {
  const names = useFactorySensorSettings((s) => s.names);
  const el = usePoints('electrical').points;
  const ch = usePoints('chiller').points;
  return useMemo(() => {
    const out: Partial<Record<MeterKey, LocName>> = { ...names };
    for (const [keys, pts] of [[[...EL_KEYS, 'gen'], el], [CH_KEYS, ch]] as [MeterKey[], PointConfig[]][]) {
      const by = byKey(pts);
      for (const k of keys) {
        const p = by[k];
        if (p && !names[k] && (p.name || p.nameEn)) out[k] = { th: p.name || undefined, en: p.nameEn || undefined };
      }
    }
    return out;
  }, [names, el, ch]);
}
