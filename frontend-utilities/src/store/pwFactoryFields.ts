import { create } from 'zustand';
import { getSensorConfigs, getSensorRegistry, type SensorConfig, type SensorRegistryItem } from '@/api';
import { PW_GROUPS, PW_LEVEL } from '@/lib/purifiedWater';
import { locEn, locTh } from '@/lib/locText';
import { setPwDetailFields, type DetailField, type DetailId } from '@/lib/factorySensors';

/**
 * ช่องรายละเอียดของจุด Purified Water บนแผนผังโรงงาน = ค่าทุกตัวของระบบ PW
 * มาจากรายการเซนเซอร์ที่ใช้งานอยู่ใน backend (GET sensors/configs — ชุดเดียวกับหน้า purified-water/settings)
 * เพิ่ม/ลบเซนเซอร์ในระบบ PW แล้วช่องในหน้าตั้งค่าแผนผังเปลี่ยนตาม (ไม่ต้องแก้โค้ด)
 * - ระดับน้ำ (distribution_loop.water_level) = ค่าหลักของจุด + ช่อง "ปริมาณน้ำในถัง" → ไม่ซ้ำเป็นช่องแยก
 * - ค่าที่เคยมีช่องเดิม (vel / uv / toc / cond) ใช้ id เดิม → ค่าที่ตั้งไว้แล้ว (ซ่อนช่อง / ชื่อที่ตั้งเอง) ยังใช้ได้
 * - ค่าอื่นใช้ id `pw:<metric_name>`
 */
export interface PwFieldDef {
  id: DetailId;
  device: string;
  metric: string;
  /** ทศนิยมที่แสดง (decimal_places ของเซนเซอร์) */
  dp: number;
}

const LEGACY: Record<string, DetailId> = { fluid_velocity: 'vel', uv3: 'uv', toc: 'toc', dis_loop_conduct: 'cond' };
const LEGACY_UNIT: Partial<Record<DetailId, string>> = { vel: 'm/s', uv: '', toc: 'ppb', cond: 'µS/cm' };
export const pwFieldId = (metric: string): DetailId => LEGACY[metric] ?? `pw:${metric}`;

/** ชุดตั้งต้น (ก่อนโหลดรายการเซนเซอร์ / โหลดไม่ได้) = ช่องเดิม */
export const PW_DEFAULT_DEFS: PwFieldDef[] = [
  { id: 'vel', device: 'flow_metrics', metric: 'fluid_velocity', dp: 2 },
  { id: 'uv', device: 'distribution_loop', metric: 'uv3', dp: 1 },
  { id: 'toc', device: 'distribution_loop', metric: 'toc', dp: 0 },
  { id: 'cond', device: 'distribution_loop', metric: 'dis_loop_conduct', dp: 2 },
];

// ลำดับ + ชื่อตั้งต้นตามกลุ่มของหน้า Purified Water (ค่าหลัก แล้วจึงอุณหภูมิคู่กัน)
const ORDER = new Map<string, number>();
const GROUP_LABEL = new Map<string, string>();
PW_GROUPS.forEach((g) =>
  g.items.forEach((it) => {
    ORDER.set(it.metric, ORDER.size);
    GROUP_LABEL.set(it.metric, it.label);
    if (it.temp) {
      ORDER.set(it.temp, ORDER.size);
      GROUP_LABEL.set(it.temp, `${it.label} Temp`);
    }
  }),
);
const titleCase = (s: string) =>
  s
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

function build(configs: SensorConfig[], registry: SensorRegistryItem[]) {
  const reg = new Map(registry.filter((r) => r.is_active !== false).map((r) => [r.metric_name, r]));
  const list = configs
    .filter((c) => c.is_active !== false && c.superseded_by == null)
    .filter((c) => !(c.device_name === PW_LEVEL.device && c.metric_name === PW_LEVEL.metric))
    // metric ซ้ำ (ข้อมูลสดเก็บตาม metric) → ใช้ตัวแรก
    .filter((c, i, a) => a.findIndex((x) => x.metric_name === c.metric_name) === i)
    .sort((a, b) => {
      const oa = ORDER.get(a.metric_name) ?? Infinity;
      const ob = ORDER.get(b.metric_name) ?? Infinity;
      if (oa !== ob) return oa - ob;
      const ra = reg.get(a.metric_name)?.sort_order ?? Infinity;
      const rb = reg.get(b.metric_name)?.sort_order ?? Infinity;
      if (ra !== rb) return ra - rb;
      return a.device_name.localeCompare(b.device_name) || a.metric_name.localeCompare(b.metric_name);
    });
  const defs: PwFieldDef[] = [];
  const fields: DetailField[] = [];
  for (const c of list) {
    const id = pwFieldId(c.metric_name);
    const u = c.unit ?? LEGACY_UNIT[id] ?? '';
    defs.push({ id, device: c.device_name, metric: c.metric_name, dp: Number.isFinite(c.decimal_places) ? c.decimal_places : 2 });
    if (LEGACY[c.metric_name]) {
      fields.push({ id, th: locTh(`data.factory_sensors.${id}.name`), en: locEn(`data.factory_sensors.${id}.name`), u });
    } else {
      const label = reg.get(c.metric_name)?.display_name || GROUP_LABEL.get(c.metric_name) || titleCase(c.metric_name);
      fields.push({ id, th: label, en: label, u });
    }
  }
  return { defs, fields };
}

interface PwFactoryFieldsStore {
  loaded: boolean;
  defs: PwFieldDef[];
  fields: DetailField[];
  /** โหลดรายการเซนเซอร์ (เรียกซ้ำได้ — โหลดจริงครั้งเดียว) ; force = โหลดใหม่ */
  load: (force?: boolean) => Promise<void>;
}

let inflight: Promise<void> | null = null;

export const usePwFactoryFields = create<PwFactoryFieldsStore>()((set, get) => ({
  loaded: false,
  defs: [],
  fields: [],
  load: (force = false) => {
    if (inflight) return inflight;
    if (get().loaded && !force) return Promise.resolve();
    inflight = Promise.all([getSensorConfigs(), getSensorRegistry().catch(() => [] as SensorRegistryItem[])])
      .then(([configs, registry]) => {
        const { defs, fields } = build(configs, registry);
        // ไม่มีเซนเซอร์เลย → คงชุดตั้งต้น
        setPwDetailFields(fields.length ? fields : null);
        set({ loaded: true, defs: fields.length ? defs : [], fields });
      })
      .catch((e) => console.warn('[pw-factory-fields] load failed:', e))
      .finally(() => {
        inflight = null;
      });
    return inflight;
  },
}));
