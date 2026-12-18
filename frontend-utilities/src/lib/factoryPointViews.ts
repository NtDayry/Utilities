/**
 * รูปแบบการแสดงค่าของจุดบนผังโรงงาน 3 มิติ (ป้ายบนโมเดล + กล่องข้อมูล)
 * ใช้ร่วมกันระหว่างจุดเดิม ชิ้นที่วางเอง (lib/placedPoints) หน้าแผนผัง และเครื่องมือจัดวาง (ผ่าน hooks/useFactoryPointViews)
 */
import type { FactorySceneApi } from '@/lib/factoryScene3d';
import { SENSORS, detailFields, fieldsWithCustom, primaryOf, sensorKeys, type DetailId, type ExtraField, type MeterKey } from '@/lib/factorySensors';
import { maxSev, type AlarmDir, type LiveValue } from '@/lib/factoryLive';
import type { AlarmSeverity } from '@/lib/utilityAlarms/types';
import { locNameOf, type LocName } from '@/store/factorySensorSettings';

export type DetailRow = { id: DetailId; th: string; en: string; v: string; u: string; al: boolean; sev?: AlarmSeverity; dir?: AlarmDir };
// รายชื่อช่อง/หน่วยมาจาก detailFields() ใน lib/factorySensors — หน้าตั้งค่าเลือกได้ว่าจะแสดงช่องไหน ; labels = ชื่อช่องที่ admin ตั้งเอง
// extra / removed = รายการที่ super admin เพิ่ม/ลบในหน้าตั้งค่า (เก็บตาม key หลัก → ใส่เฉพาะ key หลักของแถว)
export function detailRows(
  k: MeterKey,
  m: LiveValue,
  hidden: DetailId[] = [],
  showAl = true,
  labels: Partial<Record<DetailId, LocName>> = {},
  extra?: ExtraField[],
  removed?: DetailId[]
): DetailRow[] {
  return fieldsWithCustom(detailFields(k), primaryOf(k) === k ? extra : undefined, removed)
    .filter((d) => !hidden.includes(d.id) && !m.off?.includes(d.id))
    .map((d) => ({
      ...d,
      th: locNameOf(labels[d.id], 'th') ?? d.th,
      en: locNameOf(labels[d.id], 'en') ?? d.en,
      v: m.details[d.id] ?? '–',
      al: showAl && !!m.fieldAlarm[d.id],
      sev: m.sev.field[d.id] ?? 'critical',
      dir: showAl && m.fieldAlarm[d.id] ? m.dir.field[d.id] : undefined,
    }));
}
export const fmtMain = (m: LiveValue) =>
  m.value === null
    ? '–'
    : m.value.toLocaleString('en-US', { minimumFractionDigits: Math.min(m.dp, m.unit === '%' ? 1 : 0), maximumFractionDigits: m.dp });
/**
 * ค่าที่แสดงของจุด (ป้ายบนโมเดล + หัวกล่องข้อมูล)
 *   ค่าหลัก: ช่องที่เลือกในหน้าตั้งค่า (หน่วยตามช่องนั้น) ไม่เช่นนั้นค่าหลักตั้งต้น
 *   alarm: เฉพาะค่าหลักที่แสดง + ขาดการสื่อสาร + ช่องรายละเอียดที่เลือกแสดง (rows กรองช่องที่ซ่อนแล้ว)
 */
export type PointView = { text: string; label: number | string; unit: string; level: number | null; mainAl: boolean; al: boolean; custom: boolean; sev: AlarmSeverity; dir?: AlarmDir };
export function pointView(m: LiveValue, rows: DetailRow[], main: DetailRow | undefined, showAl: boolean): PointView {
  const level = m.unit === '%' ? m.value : null; // ระดับน้ำของไอคอนถัง/บ่อ = ค่าหลักตั้งต้น (%) เสมอ
  const mainAl = showAl && (main ? !!m.fieldAlarm[main.id] : m.alarm);
  const al = mainAl || (showAl && m.comm) || rows.some((r) => r.al);
  // สีของจุด = ความรุนแรงสูงสุดของ alarm ที่แสดงอยู่ (ค่าหลัก / ขาดการสื่อสาร / ช่องที่แสดง)
  let sev: AlarmSeverity | undefined;
  if (mainAl) sev = maxSev(sev, main ? m.sev.field[main.id] : m.sev.main);
  if (showAl && m.comm) sev = maxSev(sev, m.sev.comm);
  for (const r of rows) if (r.al) sev = maxSev(sev, r.sev);
  const sv: AlarmSeverity = sev ?? 'critical';
  // ลูกศร ▲/▼ หน้าตัวเลขบนป้าย: ทิศของค่าหลักที่ alarm ก่อน ไม่เช่นนั้นทิศของช่องรายละเอียดที่ alarm (รุนแรงสุดก่อน)
  let dir: AlarmDir | undefined = mainAl ? (main ? m.dir.field[main.id] : m.dir.main) : undefined;
  if (!dir) {
    const rank: Record<AlarmSeverity, number> = { critical: 3, warning: 2, info: 1 };
    const r = rows.filter((x) => x.al && x.dir).sort((x, y) => rank[y.sev ?? 'critical'] - rank[x.sev ?? 'critical'])[0];
    dir = r?.dir;
  }
  if (main) return { text: main.v, label: main.v, unit: main.u, level, mainAl, al, custom: true, sev: sv, dir };
  return { text: fmtMain(m), label: m.value === null ? '–' : +m.value.toFixed(m.dp), unit: m.unit, level, mainAl, al, custom: false, sev: sv, dir };
}
export type MeterSink = Pick<FactorySceneApi, 'setMeter' | 'setLevel' | 'setAlarm'>;
/** ส่งค่าของจุดเข้าโมเดล 3 มิติ — sent = ค่าที่ส่งไปแล้วของแต่ละจุด (วาดป้ายใหม่เฉพาะจุดที่ค่าเปลี่ยน) */
export function pushView(scene: MeterSink, k: string, v: PointView, sent: Map<string, string>) {
  const sig = `${v.label}|${v.unit}|${v.level}|${v.al}|${v.sev}|${v.dir}`;
  if (sent.get(k) === sig) return;
  sent.set(k, sig);
  scene.setMeter(k, v.label, v.unit);
  if (v.custom) scene.setLevel(k, v.level);
  scene.setAlarm(k, v.al, v.sev, v.dir);
}
export const ALL_METER_KEYS: MeterKey[] = SENSORS.flatMap(sensorKeys);
