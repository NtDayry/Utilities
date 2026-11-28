import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** key เดิมที่ SensorReport เคยเก็บสีที่ผู้ใช้เลือก (ใช้ร่วมทุกระบบ) — ย้ายเข้า store ครั้งแรกที่โหลด */
const LEGACY_KEY = 'reports_custom_chart_colors';

const readLegacy = (): Record<string, string> => {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

interface ChartColorsState {
  /** สีที่ผู้ใช้กำหนดเอง แยกตามรายงาน: scope (เช่น electrical_reports) → sensor key → สี */
  colors: Record<string, Record<string, string>>;
  /** สีจาก key เดิม (ก่อนแยกตามรายงาน) — ใช้เป็นค่าสำรองเมื่อรายงานนั้นยังไม่ได้กำหนดสีของ key นี้ */
  legacy: Record<string, string>;
  legacyMigrated: boolean;
  setColor: (scope: string, key: string, color: string) => void;
  resetColor: (scope: string, key: string) => void;
  importLegacy: (legacy: Record<string, string>) => void;
}

/** สีกราฟรายงานที่ผู้ใช้กำหนดเอง — จำไว้ในเบราว์เซอร์ (persist) */
export const useChartColorsStore = create<ChartColorsState>()(
  persist(
    (set) => ({
      colors: {},
      legacy: {},
      legacyMigrated: false,
      setColor: (scope, key, color) =>
        set((s) => ({ colors: { ...s.colors, [scope]: { ...s.colors[scope], [key]: color } } })),
      resetColor: (scope, key) =>
        set((s) => {
          const scoped = { ...s.colors[scope] };
          delete scoped[key];
          const legacy = { ...s.legacy };
          delete legacy[key];
          return { colors: { ...s.colors, [scope]: scoped }, legacy };
        }),
      importLegacy: (legacy) => set({ legacy, legacyMigrated: true }),
    }),
    {
      name: 'report-chart-colors',
      version: 1,
      partialize: (s) => ({ colors: s.colors, legacy: s.legacy, legacyMigrated: s.legacyMigrated }),
      onRehydrateStorage: () => (state) => {
        if (!state || state.legacyMigrated) return;
        // บันทึกลง store ก่อน แล้วจึงลบ key เดิม (ไม่ให้สีที่เคยเลือกหาย)
        // (ใช้ action ของ state — callback นี้อาจถูกเรียกระหว่างสร้าง store)
        state.importLegacy(readLegacy());
        try {
          localStorage.removeItem(LEGACY_KEY);
        } catch {
          /* ignore */
        }
      },
    }
  )
);

const EMPTY: Record<string, string> = {};

/** สีที่ผู้ใช้กำหนดของรายงานนี้ (รวมค่าเดิมจาก key เก่า) */
export function useCustomChartColors(scope: string) {
  const scoped = useChartColorsStore((s) => s.colors[scope] ?? EMPTY);
  const legacy = useChartColorsStore((s) => s.legacy);
  const setColor = useChartColorsStore((s) => s.setColor);
  const resetColor = useChartColorsStore((s) => s.resetColor);
  return { scoped, legacy, setColor, resetColor };
}
