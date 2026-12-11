import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** ช่วงของกราฟพลังงานไฟฟ้า (หน้ารายละเอียดจุดวัดไฟฟ้า) */
export type EnergyPeriod = 'day' | 'week' | 'month' | 'year';

interface ElectricalChartPrefs {
  /** กลุ่มข้อมูลในกราฟโปรไฟล์โหลด 24 ชม. (เช่น power, voltage_ln, current) — จุดที่ไม่มีกลุ่มนี้จะใช้กลุ่มแรก */
  loadGroup: string;
  energyPeriod: EnergyPeriod;
  setLoadGroup: (g: string) => void;
  setEnergyPeriod: (p: EnergyPeriod) => void;
}

/** ตัวเลือกกราฟของหน้า /electricity/meters/:pointKey — จำไว้ใน localStorage (ใช้ร่วมทุกจุดวัด) */
export const useElectricalChartPrefs = create<ElectricalChartPrefs>()(
  persist(
    (set) => ({
      loadGroup: 'power',
      energyPeriod: 'day',
      setLoadGroup: (loadGroup) => set({ loadGroup }),
      setEnergyPeriod: (energyPeriod) => set({ energyPeriod }),
    }),
    { name: 'electrical-chart-prefs' },
  ),
);
