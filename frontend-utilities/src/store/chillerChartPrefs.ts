import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ChartPeriod } from '@/store/solarChartPrefs';

interface ChillerChartPrefs {
  /** กราฟอุณหภูมิน้ำออก/กลับ: วันนี้ / สัปดาห์นี้ / เดือนนี้ / ปีนี้ */
  tempPeriod: ChartPeriod;
  /** กราฟ ΔT */
  dtPeriod: ChartPeriod;
  setTempPeriod: (p: ChartPeriod) => void;
  setDtPeriod: (p: ChartPeriod) => void;
  /** หน้ารายละเอียด: กราฟอุณหภูมิน้ำ / กราฟไฟฟ้า (มิเตอร์ของเครื่อง) */
  detailTempPeriod: ChartPeriod;
  detailMeterPeriod: ChartPeriod;
  setDetailTempPeriod: (p: ChartPeriod) => void;
  setDetailMeterPeriod: (p: ChartPeriod) => void;
  /** หน้ารายละเอียด: กราฟประสิทธิภาพ (ภาระเครื่อง / kWh / Discharge) ใช้ร่วมกัน */
  effPeriod: ChartPeriod;
  setEffPeriod: (p: ChartPeriod) => void;
}

/** ตัวเลือกกราฟของหน้า /chiller — จำไว้ใน localStorage */
export const useChillerChartPrefs = create<ChillerChartPrefs>()(
  persist(
    (set) => ({
      tempPeriod: 'day',
      dtPeriod: 'day',
      setTempPeriod: (tempPeriod) => set({ tempPeriod }),
      setDtPeriod: (dtPeriod) => set({ dtPeriod }),
      detailTempPeriod: 'day',
      detailMeterPeriod: 'day',
      setDetailTempPeriod: (detailTempPeriod) => set({ detailTempPeriod }),
      setDetailMeterPeriod: (detailMeterPeriod) => set({ detailMeterPeriod }),
      effPeriod: 'day',
      setEffPeriod: (effPeriod) => set({ effPeriod }),
    }),
    { name: 'chiller-chart-prefs' },
  ),
);
