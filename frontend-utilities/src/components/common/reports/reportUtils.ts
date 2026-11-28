// ==========================
// Store (Real-time)
// ==========================
export const sensorStore = {
  data: {} as any,
  listeners: new Set<() => void>(),
  set(newData: any) {
    this.data = { ...this.data, ...newData };
    this.listeners.forEach((l) => l());
  },
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  },
  getSnapshot(key: string) {
    return this.data[key];
  },
};

// ==========================
// Sensor Color
// ==========================
/**
 * สีของ sensor: `colors` = สีที่ resolve แล้ว (สีที่ผู้ใช้กำหนด > สีเริ่มต้นตามกลุ่มจาก lib/reports/chartColors)
 * ไม่มีใน map → สีจาก API → สีสำรอง
 */
export const getSensorColor = (sensorKey: string, colors: Record<string, string>, sensorColorFromApi?: string | null) => {
  return colors[sensorKey] || sensorColorFromApi || '#3b82f6';
};

// ==========================
// Color Picker Presets
// ==========================
export const COLOR_PRESETS = [
  '#2b4aff', // Brand Blue
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#ef4444', // Red
  '#8b5cf6', // Purple
  '#06b6d4', // Cyan
  '#ec4899', // Pink
  '#f97316', // Orange
  '#14b8a6', // Teal
  '#6366f1', // Indigo
];

// ==========================
// Group Tree Sorting Helper
// ==========================
export const sortGroupTree = (group: any): any => {
  return {
    ...group,
    children: group.children ? [...group.children].map(sortGroupTree).sort((a: any, b: any) => a.group_index - b.group_index) : [],
    sensors: group.sensors ? [...group.sensors].sort((a: any, b: any) => (a.id ?? 0) - (b.id ?? 0)) : [],
  };
};

// ==========================
// Summary (MIN/MAX/AVG) per column
// ==========================
/** กำหนดว่าคอลัมน์ไหนแสดงสรุป: ใช้กับข้อมูลจาก API ที่ไม่ได้ระบุ summary มาเอง (ค่า summary ในข้อมูลมีผลก่อน) */
export type SummaryRule = (sensorKey: string) => boolean;

export const applySummaryRule = <T extends { data?: any[] }>(res: T, rule?: SummaryRule): T => {
  if (!rule || !res?.data) return res;
  const walk = (g: any): any => ({
    ...g,
    sensors: (g.sensors ?? []).map((s: any) => (s.summary === undefined ? { ...s, summary: rule(s.key) } : s)),
    children: (g.children ?? []).map(walk),
  });
  return { ...res, data: res.data.map(walk) };
};

/** แสดงสรุปของคอลัมน์นี้หรือไม่ (ค่าเริ่มต้น = แสดง) */
export const showSummary = (s: { summary?: boolean | null }) => s.summary !== false;
