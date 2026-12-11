import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** ช่วงของกราฟหน้า Solar dashboard */
export type ChartPeriod = 'day' | 'week' | 'month' | 'year';

interface SolarChartPrefs {
  /** กราฟกำลังผลิต: วันนี้ / 7 วัน / 30 วัน / 12 เดือน */
  powerPeriod: ChartPeriod;
  /** กราฟพลังงานผลิต: รายวัน 30 วัน / รายสัปดาห์ 12 สัปดาห์ / รายเดือน 12 เดือน / รายปี 5 ปี */
  yieldPeriod: ChartPeriod;
  setPowerPeriod: (p: ChartPeriod) => void;
  setYieldPeriod: (p: ChartPeriod) => void;
}

/** ตัวเลือกกราฟของหน้า /solar/dashboard — จำไว้ใน localStorage */
export const useSolarChartPrefs = create<SolarChartPrefs>()(
  persist(
    (set) => ({
      powerPeriod: 'day',
      yieldPeriod: 'day',
      setPowerPeriod: (powerPeriod) => set({ powerPeriod }),
      setYieldPeriod: (yieldPeriod) => set({ yieldPeriod }),
    }),
    { name: 'solar-chart-prefs' },
  ),
);
