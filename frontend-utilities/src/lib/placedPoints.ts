/**
 * จุดข้อมูลของชิ้นที่วางด้วยเครื่องมือจัดวาง (/factory-layout/placement)
 *
 * ชิ้นที่กำหนดระบบ (LayoutItem.sys) = จุดบนผัง 3D แบบเดียวกับจุดเดิม: ไอคอน + ป้ายค่า + alarm + กล่องข้อมูล
 * LayoutItem.src = แหล่งข้อมูล (ระบบ + จุดในฐานข้อมูล + ค่าหลัก + ค่าที่แสดงในกล่อง) — เลือกในแผงขวาของเครื่องมือจัดวาง
 * ค่าสด / alarm มาจากชุดเดียวกับจุดเดิม (useFactoryLiveCtx) ไม่ประเมินเกณฑ์ซ้ำ
 * key ของชิ้นในฉาก = 'it:<id ชิ้น>' (ใช้กับ scene.setMeter / setAlarm / select)
 */
import { URL } from '@/api';
import { WATER_SUPPLY_SYSTEM_ID } from '@/api/utilities/utilitiesApi';
import { chillerUnitPath } from '@/lib/chiller';
import { alarmDir, labelOf, maxSev, type FactoryLiveCtx, type LiveValue, type MetricOption } from '@/lib/factoryLive';
import { pointView, type DetailRow, type PointView } from '@/lib/factoryPointViews';
import type { DetailId } from '@/lib/factorySensors';
import { electricalDetailPath } from '@/lib/points/electrical';
import { boilerUnitPath, solarUnitPath } from '@/lib/points/freeSystems';
import { wwUnitPath } from '@/lib/points/wastewater';
import { waterSystemPath } from '@/lib/waterSystems/paths';
import type { ItemSource, LayoutItem, SourceDomain } from '@/lib/scene3d/sceneLayout';
import { SYSTEM_BY_KEY, type SystemKey } from '@/lib/scene3d/systems';
import type { PointDomain } from '@/types/point.types';

export const placedKey = (id: string) => `it:${id}`;

/** ค่าที่เลือกได้ของแหล่งข้อมูล (onoff = แสดง ON/OFF) */
export type SourceMetric = MetricOption & { onoff?: boolean };
export interface SourceOption {
  d: SourceDomain;
  id: string;
  th: string;
  en: string;
  metrics: SourceMetric[];
  /** หน้ารายละเอียดของจุดนี้ (ปุ่ม "ดูรายละเอียด") */
  path: string;
}

/** ระบบของชิ้น → แหล่งข้อมูลที่แสดงก่อนในรายการ (เลือกจากระบบอื่นได้) */
export const DOMAIN_OF_SYSTEM: Record<SystemKey, SourceDomain> = {
  electrical: 'electrical',
  generator: 'electrical',
  air: 'electrical',
  water: 'water',
  purified: 'purified',
  wastewater: 'wastewater',
  chiller: 'chiller',
  boiler: 'boiler',
  solar: 'solar',
};
export const SOURCE_DOMAINS: { id: SourceDomain; th: string; en: string }[] = [
  { id: 'electrical', th: 'ระบบไฟฟ้า / เครื่องปั่นไฟ', en: 'Electrical / generator' },
  { id: 'water', th: 'ระบบประปา', en: 'Water supply' },
  { id: 'purified', th: 'น้ำบริสุทธิ์', en: 'Purified water' },
  { id: 'wastewater', th: 'บำบัดน้ำเสีย', en: 'Wastewater' },
  { id: 'chiller', th: 'ชิลเลอร์', en: 'Chiller' },
  { id: 'boiler', th: 'Boiler', en: 'Boiler' },
  { id: 'solar', th: 'โซลาร์เซลล์', en: 'Solar' },
];

/** ค่าในข้อมูลล่าสุดของระบบน้ำ: ชื่อไทย, อังกฤษ, หน่วย, ทศนิยม */
const WATER_METRICS: Record<string, [string, string, string, number]> = {
  level_pct: ['ระดับน้ำ', 'Water level', '%', 1],
  level_cm: ['ความสูงน้ำ', 'Water height', 'cm', 0],
  volume_l: ['ปริมาณน้ำ', 'Volume', 'L', 0],
  flow_rate: ['อัตราการไหล', 'Flow rate', 'm³/h', 2],
  meter_total: ['เลขมิเตอร์น้ำ', 'Water meter', 'm³', 1],
  pressure_bar: ['แรงดันน้ำ', 'Pressure', 'bar', 2],
};
/** ค่าหลักที่เลือกให้ก่อนเมื่อผูกแหล่งข้อมูลใหม่ (ตรงกับค่าหลักของจุดเดิมบนผัง) */
const MAIN_PREF: Record<SourceDomain, string[]> = {
  electrical: ['kwh', 'fuel_pct', 'kw'],
  water: ['level_pct', 'meter_total', 'flow_rate'],
  purified: ['water_level_pct'],
  wastewater: ['level', 'do', 'turb'],
  chiller: ['total_owt_c'],
  boiler: ['steam_bar'],
  solar: ['kw'],
};
export const defaultMetric = (s: SourceOption): string =>
  MAIN_PREF[s.d].find((m) => s.metrics.some((x) => x.metric === m)) ?? s.metrics[0]?.metric ?? '';

const PATH_OF: Record<PointDomain, (id: string) => string> = {
  electrical: electricalDetailPath,
  wastewater: wwUnitPath,
  chiller: chillerUnitPath,
  boiler: boilerUnitPath,
  solar: solarUnitPath,
};

/** แหล่งข้อมูลทั้งหมดที่มี: จุดที่ตั้งไว้ (MQTT / Modbus) ทุกระบบ + ระบบน้ำ + Purified Water */
export function placedSources(ctx: FactoryLiveCtx): SourceOption[] {
  const out: SourceOption[] = [];
  for (const d of Object.keys(PATH_OF) as PointDomain[])
    for (const p of ctx.points[d]) {
      const name = (m: string) => (d === 'electrical' ? labelOf(`points.el_field.${m}`, m) : { th: m, en: m });
      const metrics: SourceMetric[] = p.fields
        .filter((x) => x.enabled)
        .map((x) => ({
          metric: x.key,
          ...(d === 'electrical' ? name(x.key) : { th: x.name || x.nameEn || x.key, en: x.nameEn || x.name || x.key }),
          u: x.unit ?? '',
          dp: x.dp ?? 2,
          onoff: x.kind === 'onoff' || undefined,
        }));
      // ค่าที่ backend คำนวณเพิ่ม (ไม่อยู่ในรายการ field ของจุด)
      for (const m of Object.keys(ctx.latest[d][p.id]?.metrics ?? {}).sort())
        if (!metrics.some((x) => x.metric === m)) metrics.push({ metric: m, ...name(m), u: '', dp: 2 });
      out.push({ d, id: p.id, th: p.name || p.nameEn || p.id, en: p.nameEn || p.name || p.id, metrics, path: PATH_OF[d](p.id) });
    }
  const water = (id: string, th: string, en: string, base: string[], path: string) => {
    const keys = [...new Set([...base, ...Object.keys(ctx.latest.water[id]?.metrics ?? {}).sort()])];
    const metrics = keys.map((m) => {
      const w = WATER_METRICS[m];
      return w ? { metric: m, th: w[0], en: w[1], u: w[2], dp: w[3] } : { metric: m, th: m, en: m, u: '', dp: 2 };
    });
    out.push({ d: 'water', id, th, en, metrics, path });
  };
  water(WATER_SUPPLY_SYSTEM_ID, 'บ่อน้ำประปา + ระบบปั๊ม', 'Water pond + pump station', Object.keys(WATER_METRICS), URL.WATER_SUPPLY_DETAILS);
  for (const s of ctx.systems)
    water(s.id, s.name || s.id, s.name || s.id, s.kind === 'meter' ? ['meter_total', 'flow_rate'] : ['level_pct', 'level_cm', 'volume_l'], waterSystemPath(s.id));
  out.push({
    d: 'purified',
    id: 'pw',
    th: 'ระบบน้ำบริสุทธิ์',
    en: 'Purified water system',
    metrics: [
      { metric: 'water_level_pct', th: 'ระดับน้ำในถัง', en: 'Tank level', u: '%', dp: 1 },
      { metric: 'water_level', th: 'ปริมาณน้ำในถัง', en: 'Tank volume', u: ctx.pw.unit, dp: 0 },
      ...ctx.pw.defs.map((x, i) => ({
        metric: x.metric,
        th: ctx.pw.fields[i]?.th ?? x.metric,
        en: ctx.pw.fields[i]?.en ?? x.metric,
        u: ctx.pw.fields[i]?.u ?? '',
        dp: x.dp,
      })),
    ],
    path: URL.PURIFIED_WATER_DASHBOARD,
  });
  return out;
}

export interface PlacedPoint {
  /** 'it:<id>' */
  key: string;
  item: LayoutItem;
  th: string;
  en: string;
  sysTh: string;
  sysEn: string;
  /** แหล่งข้อมูลที่ผูกไว้ (null = ยังไม่ผูก หรือแหล่งข้อมูลถูกลบไปแล้ว) */
  source: SourceOption | null;
  live: LiveValue;
  main: DetailRow | undefined;
  rows: DetailRow[];
  view: PointView;
  showAl: boolean;
  path?: string;
}

const xid = (m: string): DetailId => `x:${m}`;
const noLive = (): LiveValue => ({
  value: null,
  unit: '',
  dp: 1,
  details: {},
  alarm: false,
  comm: false,
  fieldAlarm: {},
  stale: false,
  alarmKeys: [],
  sev: { field: {} },
  dir: { field: {} },
});

function liveOf(s: SourceOption, src: ItemSource, ctx: FactoryLiveCtx): LiveValue {
  const v = noLive();
  const pw = s.d === 'purified';
  const l = s.d === 'purified' ? undefined : ctx.latest[s.d][s.id];
  const read = (m: string): number | null => {
    if (pw) return m === 'water_level_pct' ? ctx.pw.percent : m === 'water_level' ? ctx.pw.level : ctx.pw.value(m);
    const x = l?.metrics?.[m];
    return typeof x === 'number' && Number.isFinite(x) ? x : null;
  };
  for (const m of s.metrics) {
    const x = read(m.metric);
    const text = x === null ? '–' : m.onoff ? (x >= 0.5 ? 'ON' : 'OFF') : x.toLocaleString('en-US', { minimumFractionDigits: m.dp, maximumFractionDigits: m.dp });
    v.details[xid(m.metric)] = text;
  }
  const main = s.metrics.find((m) => m.metric === src.m);
  v.value = read(src.m);
  v.unit = main?.u ?? '';
  v.dp = main?.dp ?? 1;
  v.stale = pw ? ctx.pw.offline : !!l?.at && l.stale;
  for (const e of ctx.alarms) {
    if (e.source !== s.d || (!pw && e.ref !== s.id)) continue;
    v.alarmKeys.push(e.key);
    if (e.metric === 'comm') {
      v.comm = true;
      v.sev.comm = maxSev(v.sev.comm, e.severity);
      continue;
    }
    // ระดับน้ำ PW มี 2 แบบ (ลิตร / %) จาก metric เดียวกัน
    for (const m of pw && e.metric === 'water_level' ? ['water_level', 'water_level_pct'] : [e.metric]) {
      const id = xid(m);
      v.fieldAlarm[id] = true;
      v.sev.field[id] = maxSev(v.sev.field[id], e.severity);
      v.dir.field[id] ??= alarmDir(e) ?? (pw ? ctx.pw.dirOf(e) : undefined);
    }
  }
  if (pw && ctx.pw.comm) {
    v.comm = true;
    v.sev.comm = maxSev(v.sev.comm, 'warning');
  }
  return v;
}

/** จุดของทุกชิ้นที่กำหนดระบบไว้ ; alarmsOn = สวิตช์แสดง alarm รวมของผัง (หน้าตั้งค่า) */
export function placedPoints(items: LayoutItem[], sources: SourceOption[], ctx: FactoryLiveCtx, alarmsOn: boolean): PlacedPoint[] {
  const out: PlacedPoint[] = [];
  for (const item of items) {
    const sys = item.sys && SYSTEM_BY_KEY[item.sys];
    if (!sys) continue;
    const src = item.src;
    const source = (src && sources.find((s) => s.d === src.d && s.id === src.id)) || null;
    const showAl = alarmsOn && src?.al !== false;
    const live = source && src ? liveOf(source, src, ctx) : noLive();
    const row = (m: SourceMetric): DetailRow => {
      const id = xid(m.metric);
      const al = showAl && !!live.fieldAlarm[id];
      return { id, th: m.th, en: m.en, u: m.onoff ? '' : m.u, v: live.details[id] ?? '–', al, sev: live.sev.field[id] ?? 'critical', dir: al ? live.dir.field[id] : undefined };
    };
    const metricOf = (k: string | undefined) => source?.metrics.find((m) => m.metric === k);
    const mm = metricOf(src?.m);
    const main = mm && row(mm);
    const rows = (src?.f ?? []).filter((k) => k !== src?.m).flatMap((k) => metricOf(k) ?? []).map(row);
    // ยังไม่ผูกข้อมูล → ป้ายแสดงไอดีจุดแทนค่า
    const none = item.src ? '–' : item.pid || '–';
    const view: PointView = main
      ? pointView(live, rows, main, showAl)
      : { text: none, label: none, unit: '', level: null, mainAl: false, al: false, custom: true, sev: 'critical' };
    out.push({
      key: placedKey(item.id),
      item,
      th: item.n || source?.th || item.pid || sys.th,
      en: item.n || source?.en || item.pid || sys.en,
      sysTh: sys.th,
      sysEn: sys.en,
      source,
      live,
      main,
      rows,
      view,
      showAl,
      path: source?.path,
    });
  }
  return out;
}
