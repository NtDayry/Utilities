import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** ช่วงของกราฟพลังงานไฟฟ้า (หน้ารายละเอียดจุดวัดไฟฟ้า) */
export type EnergyPeriod = 'day' | 'week' | 'month' | 'year';

interface ElectricalChartPrefs {
  /** ค่าที่แสดงในกราฟโปรไฟล์โหลด 24 ชม. (key ของ field เช่น kw, kva, v_ll) — จุดที่ไม่มีค่านี้จะใช้ kw แทน */
  loadMetric: string;
  energyPeriod: EnergyPeriod;
  setLoadMetric: (m: string) => void;
  setEnergyPeriod: (p: EnergyPeriod) => void;
}

/** ตัวเลือกกราฟของหน้า /electricity/meters/:pointKey — จำไว้ใน localStorage (ใช้ร่วมทุกจุดวัด) */
export const useElectricalChartPrefs = create<ElectricalChartPrefs>()(
  persist(
    (set) => ({
      loadMetric: 'kw',
      energyPeriod: 'day',
      setLoadMetric: (loadMetric) => set({ loadMetric }),
      setEnergyPeriod: (energyPeriod) => set({ energyPeriod }),
    }),
    { name: 'electrical-chart-prefs' },
  ),
);
