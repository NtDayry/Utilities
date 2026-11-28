/**
 * ค่าจริงของทุกจุดบนแผนผังโรงงาน 3 มิติ (ไม่มีข้อมูลจำลอง)
 *
 * แหล่งข้อมูล
 *   ระบบน้ำประปา      GET /points/water/latest      ถัง/บ่อ/มิเตอร์ (water_systems) + บ่อประปา+ปั๊ม (__water_supply__)
 *   ระบบไฟฟ้า         GET /points/electrical/latest  มิเตอร์ / หม้อแปลง / Chiller / CDA / เครื่องปั่นไฟ
 *   บำบัดน้ำเสีย       GET /points/wastewater/latest
 *   Boiler / โซลาร์    GET /points/{boiler,solar}/latest (+ summary ของโซลาร์ = พลังงานวันนี้)
 *   Purified Water    MQTT ผ่าน backend (usePwTankLevel / usePwSensors) + สถานะเซนเซอร์ของระบบ PW
 *                     ช่องรายละเอียด = ค่าทุกตัวของระบบ PW ตามรายการเซนเซอร์ (store/pwFactoryFields)
 *   Alarm             GET /alarms/events?active=true (เหตุการณ์ที่ยังไม่จบจาก alarm engine ของ backend) + แจ้งทันทีทาง WebSocket
 *
 * จุดบนแผนผัง ↔ จุดในฐานข้อมูล: objectId ของจุด (ตั้งในหน้า "ตั้งค่า MQTT") = id วัตถุบนแผนผัง (METER_OF)
 * ระบบน้ำ: id ของระบบ = key บนแผนผัง (tank14 / b5tank / whtank) ; มิเตอร์น้ำประปาหลัก = ระบบชนิด "มิเตอร์น้ำ" id "water" หรือระบบมิเตอร์แรก
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { getUtilityAlarmEvents, WATER_SUPPLY_SYSTEM_ID } from '@/api/utilities/utilitiesApi';
import { backendBridge } from '@/lib/mqtt/backendBridge';
import { periodTotal, usePoints, usePointsLatest, usePointsSummary } from '@/hooks/usePoints';
import { usePwTankLevel } from '@/hooks/usePwTankLevel';
import { PW_DEFAULT_DEFS, usePwFactoryFields } from '@/store/pwFactoryFields';
import { useWaterSystems } from '@/store/waterSystems';
import { useFactorySensorSettings } from '@/store/factorySensorSettings';
import { capacityM3, findMainMeter } from '@/lib/waterSystems/model';
import { METER_OF } from '@/lib/factoryDetailLinks';
import { EL_KEYS, SENSORS, TR_KVA, TR_PF, sensorKeys, type DetailId, type ExtraField, type MeterKey } from '@/lib/factorySensors';
import { locEn, locTh } from '@/lib/locText';
import type { PointConfig, PointDomain, PointLatest } from '@/types/point.types';
import type { UtilityAlarmEvent, UtilitySystem } from '@/lib/utilityAlarms/types';
import type { PwSensorStatus } from '@/hooks/usePwSensors';

export interface LiveValue {
  /** ค่าหลัก (null = ยังไม่มีข้อมูล) */
  value: number | null;
  unit: string;
  dp: number;
  /** ค่าของช่องรายละเอียด (ข้อความพร้อมแสดง) */
  details: Partial<Record<DetailId, string>>;
  /** alarm ของค่าหลัก / ของจุดโดยรวม (เช่น ขาดการสื่อสาร, ขัดข้อง) */
  alarm: boolean;
  /** alarm รายช่องรายละเอียด */
  fieldAlarm: Partial<Record<DetailId, boolean>>;
  /** ข้อมูลเก่ากว่าเกณฑ์ขาดการสื่อสาร */
  stale: boolean;
}
export type LiveValues = Record<MeterKey, LiveValue>;

const ALL_KEYS: MeterKey[] = SENSORS.flatMap(sensorKeys);
const EMPTY: LiveValue = { value: null, unit: '', dp: 1, details: {}, alarm: false, fieldAlarm: {}, stale: false };
/** id วัตถุบนแผนผัง → key */
const KEY_OF_OBJECT: Record<string, MeterKey> = Object.fromEntries(Object.entries(METER_OF).map(([o, ks]) => [o, ks[0]]));
const WATER_TANK_KEYS: MeterKey[] = ['tank14', 'b5tank', 'whtank'];
/** หน่วยบำบัดน้ำเสีย: ค่าหลักของแต่ละจุดบนแผนผัง */
const WW_MAIN: Partial<Record<MeterKey, string>> = { ww_eq: 'level', ww_aer: 'do', ww_sand: 'turb', ww_anae: 'sludge', pool: 'level' };
const PIPE_A = Math.PI * (0.0657 / 2) ** 2; // ท่อ Purified Water DN65 (พื้นที่หน้าตัด m²) → อัตราการไหล = ความเร็ว × พื้นที่
const ALARM_POLL_MS = 15_000;

const num = (l: PointLatest | undefined, k: string): number | null => {
  const v = l?.metrics?.[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};
const f = (x: number | null | undefined, d = 1) => (x === null || x === undefined ? '–' : x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
const fieldOf = (p: PointConfig | undefined, key: string) => p?.fields.find((x) => x.key === key && x.enabled);
const onOff = (v: number | null, fault?: number | null) => (fault ? 'FAULT' : v === null ? '–' : v >= 0.5 ? 'ON' : 'OFF');

/** จุดของ domain ที่ผูกกับวัตถุบนแผนผัง → key */
function byKey(points: PointConfig[]): Partial<Record<MeterKey, PointConfig>> {
  const out: Partial<Record<MeterKey, PointConfig>> = {};
  for (const p of points) {
    const k = KEY_OF_OBJECT[p.objectId];
    if (k && !out[k]) out[k] = p;
  }
  return out;
}

/** เหตุการณ์ alarm ที่ยังไม่จบ — โหลดเป็นรอบ + โหลดใหม่ทันทีเมื่อ backend แจ้งว่ามี alarm เกิด/จบ */
function useActiveAlarms(): UtilityAlarmEvent[] {
  const [items, setItems] = useState<UtilityAlarmEvent[]>([]);
  const tick = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = () => {
      clearTimeout(timer);
      getUtilityAlarmEvents({ active: true, limit: 1000 })
        .then((r) => alive && setItems(r.items))
        .catch((e) => console.warn('[factory-live] alarms load failed:', e))
        .finally(() => {
          if (alive) timer = setTimeout(load, ALARM_POLL_MS);
        });
    };
    load();
    const off = backendBridge.onAlarm(() => {
      // หลาย alarm มาพร้อมกัน → โหลดครั้งเดียว
      if (tick.current) clearTimeout(tick.current);
      tick.current = setTimeout(load, 500);
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      if (tick.current) clearTimeout(tick.current);
      off();
    };
  }, []);
  return items;
}

type AlarmIndex = Map<string, UtilityAlarmEvent[]>;
const refKey = (system: UtilitySystem, ref: string) => `${system}|${ref}`;

/** ใส่ alarm ของจุด: metric → ช่องรายละเอียด (ไม่อยู่ในแผนที่ = alarm ของค่าหลัก) */
function applyAlarms(v: LiveValue, events: UtilityAlarmEvent[] | undefined, map: Record<string, DetailId | DetailId[]>, mainToo: string[] = []) {
  for (const ev of events ?? []) {
    const d = map[ev.metricName];
    if (d === undefined || mainToo.includes(ev.metricName)) v.alarm = true;
    for (const id of d === undefined ? [] : Array.isArray(d) ? d : [d]) v.fieldAlarm[id] = true;
  }
}

const PW_BAD: PwSensorStatus[] = ['warning', 'under_range', 'over_range', 'no_signal'];

/** จุดบนแผนผัง → จุด/ระบบในฐานข้อมูล (ใช้กับรายการที่ super admin เพิ่มเอง) — Purified Water ไม่อยู่ในนี้ (ค่ามาทาง MQTT ของระบบ PW) */
type Source = { system: UtilitySystem; ref: string; point?: PointConfig };
function factorySources(pts: Record<PointDomain, PointConfig[]>, systems: { id: string; kind: Parameters<typeof findMainMeter>[0][number]['kind'] }[]) {
  const out: Partial<Record<MeterKey, Source>> = {};
  for (const d of ['electrical', 'wastewater', 'boiler', 'solar'] as PointDomain[])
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
const EL_BUILTIN: Partial<Record<DetailId, string[]>> = { kw: ['kw'], a: ['a_avg'], v: ['v_ll'], pf: ['pf'], hz: ['hz'] };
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
const labelOf = (key: string, ref: string) => {
  const th = locTh(key), en = locEn(key);
  return th === key ? { th: ref, en: ref } : { th, en };
};

/** รายการค่าที่มีของทุกจุด: ช่องที่ตั้งไว้ในจุดนั้น (ตั้งค่า MQTT / Modbus) + ค่าที่ได้รับจริงล่าสุด ; Purified Water = รายการเซนเซอร์ของระบบ */
export function useFactoryMetricCatalog(): Partial<Record<MeterKey, MetricOption[]>> {
  const el = usePoints('electrical').points;
  const ww = usePoints('wastewater').points;
  const bo = usePoints('boiler').points;
  const so = usePoints('solar').points;
  const lWater = usePointsLatest('water');
  const lEl = usePointsLatest('electrical');
  const lWw = usePointsLatest('wastewater');
  const lBo = usePointsLatest('boiler');
  const lSo = usePointsLatest('solar');
  const systems = useWaterSystems((s) => s.systems);
  const pwDefs = usePwFactoryFields((s) => s.defs);
  const pwFields = usePwFactoryFields((s) => s.fields);
  const loadPw = usePwFactoryFields((s) => s.load);
  useEffect(() => {
    void loadPw();
  }, [loadPw]);
  return useMemo(() => {
    const latest: Record<UtilitySystem, Record<string, PointLatest>> = { water: lWater, electrical: lEl, wastewater: lWw, boiler: lBo, solar: lSo };
    const out: Partial<Record<MeterKey, MetricOption[]>> = {};
    for (const [k, src] of Object.entries(factorySources({ electrical: el, wastewater: ww, boiler: bo, solar: so }, systems)) as [MeterKey, Source][]) {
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
  }, [el, ww, bo, so, lWater, lEl, lWw, lBo, lSo, systems, pwDefs, pwFields]);
}

export function useFactoryLive(): LiveValues {
  const el = usePoints('electrical');
  const ww = usePoints('wastewater');
  const bo = usePoints('boiler');
  const so = usePoints('solar');
  const lWater = usePointsLatest('water');
  const lEl = usePointsLatest('electrical');
  const lWw = usePointsLatest('wastewater');
  const lBo = usePointsLatest('boiler');
  const lSo = usePointsLatest('solar');
  const solarSummary = usePointsSummary('solar');
  const systems = useWaterSystems((s) => s.systems);
  const loadSystems = useWaterSystems((s) => s.load);
  useEffect(() => {
    loadSystems().catch((e) => console.warn('[factory-live] water systems load failed:', e));
  }, [loadSystems]);
  const trKva = useFactorySensorSettings((s) => s.trKva);
  const extraFields = useFactorySensorSettings((s) => s.extraFields);
  const pw = usePwTankLevel();
  const pwDefs = usePwFactoryFields((s) => s.defs);
  const loadPwFields = usePwFactoryFields((s) => s.load);
  useEffect(() => {
    void loadPwFields();
  }, [loadPwFields]);
  const alarms = useActiveAlarms();

  const alarmIdx: AlarmIndex = useMemo(() => {
    const m: AlarmIndex = new Map();
    for (const ev of alarms) {
      const k = refKey(ev.system, ev.deviceName);
      (m.get(k) ?? m.set(k, []).get(k)!).push(ev);
    }
    return m;
  }, [alarms]);

  // คำนวณใหม่เฉพาะเมื่อข้อมูลเปลี่ยน (ค่า PW มาถี่ทาง MQTT — ไม่ต้องคำนวณทุก render)
  const { percent: pwPercent, volumeM3: pwVol, capacityM3: pwCap, level: pwLevel, unit: pwUnit, status: pwStatus } = pw;
  const { value: pwValue, has: pwHas, sensorStatus: pwSensorStatus } = pw.sensors;
  return useMemo(() => {
  const latest: Record<PointDomain | 'water', Record<string, PointLatest>> = { water: lWater, electrical: lEl, wastewater: lWw, boiler: lBo, solar: lSo };
  const out = {} as LiveValues;
  for (const k of ALL_KEYS) out[k] = { ...EMPTY, details: {}, fieldAlarm: {}, unit: SENSORS.find((s) => s.key === k)?.unit ?? '' };
  const stale = (l: PointLatest | undefined) => !!l?.at && l.stale;

  // ---------------- ระบบไฟฟ้า (มิเตอร์ / หม้อแปลง / Chiller / CDA / เครื่องปั่นไฟ)
  const elBy = byKey(el.points);
  for (const k of [...EL_KEYS, 'gen'] as MeterKey[]) {
    const p = elBy[k];
    if (!p) continue;
    const l = latest.electrical[p.id];
    const v = out[k];
    const m = (key: string) => num(l, key);
    v.stale = stale(l);
    v.details = { kw: f(m('kw'), 1), a: f(m('a_avg'), 1), v: f(m('v_ll'), 1), pf: f(m('pf'), 2), hz: f(m('hz'), 2) };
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
      applyAlarms(v, evs, { gen_fault: 'gen_state', coolant_c: 'coolant', battery_v: 'battery', v_ll: 'v', hz: 'hz', unbalance_pct: 'a', pf: 'pf' }, ['gen_fault']);
    } else {
      const hasKwh = !!fieldOf(p, 'kwh');
      Object.assign(v, hasKwh ? { value: m('kwh'), unit: 'kWh', dp: 0 } : { value: m('kw'), unit: 'kW', dp: 1 });
      const kva = trKva[k] ?? (p.ratingKva > 0 ? p.ratingKva : TR_KVA[k]);
      if (kva) v.details.size = `${kva.toLocaleString('en-US')} kVA (≈ ${(kva * TR_PF).toLocaleString('en-US')} kW)`;
      applyAlarms(v, evs, { v_ll: 'v', unbalance_pct: 'a', pf: 'pf', hz: 'hz' });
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
    applyAlarms(v, alarmIdx.get(refKey('wastewater', p.id)), k === 'pool' ? { discharge: 'flow' } : {});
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
      applyAlarms(v, alarmIdx.get(refKey('boiler', p.id)), { fuel_pct: 'fuel', feed_tank_pct: 'feed', water_level_pct: 'drum', stack_c: 'stack', fault: 'burner', running: 'burner' }, ['fault']);
    }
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
    applyAlarms(v, alarmIdx.get(refKey('solar', p.id)), { fault: 'inv_state', running: 'inv_state', panel_c: 'panel_temp', irradiance: 'irradiance' }, ['fault']);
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
    applyAlarms(v, alarmIdx.get(refKey('water', WATER_SUPPLY_SYSTEM_ID)), waterMap);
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
    applyAlarms(v, alarmIdx.get(refKey('water', cfg.id)), waterMap);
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
      applyAlarms(v, alarmIdx.get(refKey('water', cfg.id)), waterMap);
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
    const bad = (device: string, metric: string) => s.has(metric) && PW_BAD.includes(s.sensorStatus(device, metric));
    v.alarm = bad('distribution_loop', 'water_level');
    v.fieldAlarm = { flow: bad('flow_metrics', 'fluid_velocity') };
    // ค่าทุกตัวของระบบ PW (ช่องละเซนเซอร์)
    for (const d of pwDefs.length ? pwDefs : PW_DEFAULT_DEFS) {
      v.details[d.id] = f(s.value(d.metric), d.dp);
      v.fieldAlarm[d.id] = bad(d.device, d.metric);
    }
    v.stale = pwStatus === 'offline';
    // รายการที่เพิ่มเอง
    for (const x of extraFields.pwtank ?? []) {
      v.details[x.id] = f(s.value(x.metric), x.dp);
      v.fieldAlarm[x.id] = bad((pwDefs.find((d) => d.metric === x.metric) ?? { device: 'distribution_loop' }).device, x.metric);
    }
  }

  // ---------------- รายการที่ super admin เพิ่มเอง (ทุกระบบยกเว้น PW): ค่าจากข้อมูลล่าสุดของจุดนั้นตาม metric + alarm ของ metric นั้น
  {
    const sources = factorySources({ electrical: el.points, wastewater: ww.points, boiler: bo.points, solar: so.points }, systems);
    for (const [k, list] of Object.entries(extraFields) as [MeterKey, ExtraField[]][]) {
      const v = out[k];
      const src = sources[k];
      if (!v || !src || k === 'pwtank' || !list?.length) continue;
      const l = latest[src.system][src.ref];
      const evs = alarmIdx.get(refKey(src.system, src.ref));
      for (const x of list) {
        v.details[x.id] = f(num(l, x.metric), x.dp);
        if (evs?.some((e) => e.metricName === x.metric)) v.fieldAlarm[x.id] = true;
      }
    }
  }

  return out;
  }, [el.points, ww.points, bo.points, so.points, lWater, lEl, lWw, lBo, lSo, solarSummary, systems, trKva, alarmIdx, pwPercent, pwVol, pwCap, pwLevel, pwUnit, pwStatus, pwValue, pwHas, pwSensorStatus, pwDefs, extraFields]);
}

/** มี alarm ที่จุดนี้ (ค่าหลักหรือช่องใดช่องหนึ่ง) */
export const hasAlarm = (v: LiveValue) => v.alarm || Object.values(v.fieldAlarm).some(Boolean);
