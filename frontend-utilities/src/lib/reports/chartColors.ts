import type { SensorReportResponse } from '@_types/sensor';
import { sortGroupTree } from '@/components/common/reports/reportUtils';

/**
 * สีเริ่มต้นของกราฟรายงาน — จัดตามกลุ่ม และไม่ซ้ำกันภายในรายงานเดียว
 *  - กลุ่มระดับบนแต่ละกลุ่มได้ "ตระกูลสี" ของตัวเอง (ฟ้า, เขียว, เหลืองอำพัน, ม่วง, ...)
 *  - sensor ในกลุ่มเดียวกันใช้เฉดต่าง ๆ ของตระกูลนั้น ตามลำดับที่แสดงในกราฟ
 *  - เฉดของกลุ่มหมด → ใช้ตระกูลสีที่ไม่มีกลุ่มไหนเป็นเจ้าของก่อน แล้วจึงสีอื่นที่ยังว่าง (12 ตระกูล × 5 เฉด = 60 สีไม่ซ้ำ)
 * สีที่ผู้ใช้กำหนดเอง (store/chartColors) มีผลก่อนเสมอ
 */
export const CHART_COLOR_FAMILIES: readonly (readonly string[])[] = [
  ['#3b82f6', '#2563eb', '#60a5fa', '#1d4ed8', '#93c5fd'], // blue
  ['#10b981', '#059669', '#34d399', '#047857', '#6ee7b7'], // emerald
  ['#f59e0b', '#d97706', '#fbbf24', '#b45309', '#fcd34d'], // amber
  ['#8b5cf6', '#7c3aed', '#a78bfa', '#6d28d9', '#c4b5fd'], // violet
  ['#f43f5e', '#e11d48', '#fb7185', '#be123c', '#fda4af'], // rose
  ['#06b6d4', '#0891b2', '#22d3ee', '#0e7490', '#67e8f9'], // cyan
  ['#f97316', '#ea580c', '#fb923c', '#c2410c', '#fdba74'], // orange
  ['#84cc16', '#65a30d', '#a3e635', '#4d7c0f', '#bef264'], // lime
  ['#d946ef', '#c026d3', '#e879f9', '#a21caf', '#f0abfc'], // fuchsia
  ['#14b8a6', '#0d9488', '#2dd4bf', '#0f766e', '#5eead4'], // teal
  ['#6366f1', '#4f46e5', '#818cf8', '#4338ca', '#a5b4fc'], // indigo
  ['#ec4899', '#db2777', '#f472b6', '#be185d', '#f9a8d4'], // pink
];

const ALL_COLORS = CHART_COLOR_FAMILIES.flat();

export interface ReportColors {
  /** sensor key → สีเริ่มต้น */
  sensors: Record<string, string>;
  /** group_key ระดับบน → สีหลักของกลุ่ม (ใช้เป็นสีหัวกลุ่มในกราฟ) */
  groups: Record<string, string>;
}

/** โครงกลุ่มขั้นต่ำที่ใช้จัดสี (ตรงกับข้อมูลรายงาน) */
interface ColorGroup {
  group_key: string;
  group_index: number;
  sensors?: { key?: string | null }[];
  children?: ColorGroup[];
}

/** ลำดับ sensor ในกลุ่ม = ลำดับที่กราฟแสดง (กลุ่มย่อยก่อน แล้วจึง sensor ของกลุ่มนั้น) */
function sensorKeysOf(group: ColorGroup, out: string[] = []): string[] {
  (group.children ?? []).forEach((c) => sensorKeysOf(c, out));
  (group.sensors ?? []).forEach((s) => s?.key && out.push(String(s.key)));
  return out;
}

export function buildReportColors(report: SensorReportResponse | undefined): ReportColors {
  const sensors: Record<string, string> = {};
  const groups: Record<string, string> = {};
  if (!report?.data) return { sensors, groups };

  const ordered: ColorGroup[] = [...report.data].map(sortGroupTree).sort((a: ColorGroup, b: ColorGroup) => a.group_index - b.group_index);
  // ตระกูลสีที่ไม่มีกลุ่มไหนเป็นเจ้าของ → ใช้ก่อนเมื่อเฉดของกลุ่มหมด (ไม่ไปแย่งสีของกลุ่มถัดไป)
  const spare = CHART_COLOR_FAMILIES.slice(Math.min(ordered.length, CHART_COLOR_FAMILIES.length)).flat();
  const used = new Set<string>();
  const take = (preferred: readonly string[]): string => {
    const free = preferred.find((c) => !used.has(c)) ?? spare.find((c) => !used.has(c)) ?? ALL_COLORS.find((c) => !used.has(c));
    // มีมากกว่า 60 เส้น → วนสีเดิม (ไม่มีทางเลือกอื่นที่ยังแยกออก)
    const color = free ?? ALL_COLORS[used.size % ALL_COLORS.length];
    used.add(color);
    return color;
  };

  ordered.forEach((group, gi) => {
    const family = CHART_COLOR_FAMILIES[gi % CHART_COLOR_FAMILIES.length];
    groups[group.group_key] = family[0];
    for (const key of sensorKeysOf(group)) {
      if (sensors[key]) continue; // key เดียวกันในหลายกลุ่ม → ใช้สีเดียว
      sensors[key] = take(family);
    }
  });
  return { sensors, groups };
}
