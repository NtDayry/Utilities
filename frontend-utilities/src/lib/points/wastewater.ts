/** ระบบบำบัดน้ำเสีย — ค่าที่ใช้แสดงผลจากค่าล่าสุดของ backend (ไม่มีข้อมูลจำลอง) */
import { URL } from '@/api';
import type { PointConfig, PointField, PointLatest, PointsSummary } from '@/types/point.types';
import { periodTotal } from '@/hooks/usePoints';
import { fieldTone, isConnected, worstTone, type Tone } from '@/lib/points/model';

export const wwUnitPath = (id: string) => URL.WASTEWATER_UNIT_ROUTE.replace(':unitKey', encodeURIComponent(id));

/** หน่วยตามลำดับกระบวนการ (ไม่รวมอุปกรณ์/ตู้ควบคุม stage 0) */
export const processUnits = (units: PointConfig[]) => units.filter((u) => u.stage > 0).sort((a, b) => a.stage - b.stage);
export const orderedUnits = (units: PointConfig[]) => [...processUnits(units), ...units.filter((u) => u.stage <= 0)];

export const valueOf = (l: PointLatest | undefined, key: string): number | null => {
  const v = l?.metrics?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};
export const isLive = (u: PointConfig, l: PointLatest | undefined) => isConnected(u) && !!l?.at && !l.stale;

export const enabledFields = (u: PointConfig) => u.fields.filter((f) => f.enabled);
/** ค่าหลักบนการ์ด (ติ๊ก "แสดงบนภาพรวม") — ไม่ได้เลือก = 3 ค่าแรก */
export const featuredFields = (u: PointConfig) => {
  const on = enabledFields(u).filter((f) => f.kind !== 'counter');
  const f = on.filter((x) => x.featured);
  return (f.length ? f : on).slice(0, 3);
};

export function unitTone(u: PointConfig, l: PointLatest | undefined): Tone {
  if (!isLive(u, l)) return 'idle';
  return worstTone(enabledFields(u).filter((f) => f.kind !== 'counter').map((f) => fieldTone(f, valueOf(l, f.key))));
}

export function valueText(f: PointField, v: number | null) {
  if (v === null) return '—';
  if (f.kind === 'onoff') return f.key === 'mode' ? (v ? 'AUTO' : 'MAN') : v ? 'ON' : 'OFF';
  return `${v.toLocaleString(undefined, { minimumFractionDigits: f.dp, maximumFractionDigits: f.dp })}${f.unit ? ` ${f.unit}` : ''}`;
}

/** หน่วยแรกที่มีค่านี้ (เปิดใช้) */
export function findField(units: PointConfig[], keys: string[]): { unit: PointConfig; field: PointField } | null {
  for (const k of keys)
    for (const u of units) {
      const f = u.fields.find((x) => x.key === k && x.enabled);
      if (f) return { unit: u, field: f };
    }
  return null;
}

/** ปริมาณน้ำ (m³) ในช่วง: มิเตอร์สะสม (<key>_total) ถ้ามี ไม่งั้นอินทิเกรตอัตราการไหล (m³/h) */
export function volumeOf(units: PointConfig[], summary: PointsSummary | null, rateKey: 'inflow' | 'discharge', period: 'today' | 'yesterday' | 'month') {
  const counter = findField(units, [`${rateKey}_total`]);
  if (counter) {
    const v = periodTotal(summary, counter.unit.id, counter.field.key, null, period);
    if (v !== null) return v;
  }
  const rate = findField(units, [rateKey]);
  return rate ? periodTotal(summary, rate.unit.id, null, rate.field.key, period) : null;
}

export function rangeOf(f: PointField): { kind: 'limit' | 'normal'; min?: number; max?: number } | null {
  const lim = f.limitMin != null || f.limitMax != null;
  const nor = f.normalMin != null || f.normalMax != null;
  if (!lim && !nor) return null;
  return lim ? { kind: 'limit', min: f.limitMin ?? undefined, max: f.limitMax ?? undefined } : { kind: 'normal', min: f.normalMin ?? undefined, max: f.normalMax ?? undefined };
}
