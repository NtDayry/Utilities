import { memo, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { FileBarChart } from 'lucide-react';
import DbSensorReport from '@/components/common/reports/DbSensorReport';
import { sensorStore } from '@/components/common/reports/reportUtils';
import { usePointsLatest } from '@/hooks/usePoints';
import { usePumpStationReportsStore } from '@/store/reportsStore';
import { WATER_SUPPLY_SYSTEM_ID } from '@/api/utilities/utilitiesApi';
import { WATER_HIGH_PCT, WATER_LOW_PCT } from '@/constants/waterSupply';
import type { ReportGroupSpec, ReportSensorSpec, ReportStat } from '@/lib/reports/dbReport';

const CHART_KEYS = new Set(['ps_level_cm', 'ps_flow', 'ps_p1_hz', 'ps_p2_hz']);
const isPsChartKey = (k: string) => CHART_KEYS.has(k);
const isPsTableKey = () => true;

/**
 * ค่าสด (ป้าย LIVE บนกราฟรายงาน) = ค่าล่าสุดที่ backend รับได้ของ "__water_supply__" — แบบเดียวกับหน้ารายงานระบบน้ำประปา
 * แยกเป็น component ที่ไม่ render อะไร เพื่อไม่ให้ตาราง/กราฟรายงาน render ใหม่ทุกครั้งที่ค่าเปลี่ยน
 * ค่าค้าง (stale) / ไม่มีข้อมูล → ล้างค่า (แสดง ---)
 */
function PumpStationLiveFeeder() {
  const latest = usePointsLatest('water');
  useEffect(() => {
    const l = latest[WATER_SUPPLY_SYSTEM_ID];
    const m: Record<string, number> = l && !l.stale ? l.metrics : {};
    // backend บันทึกความถี่เฉพาะขณะปั๊มทำงาน — ปั๊มหยุด = 0 Hz
    const hz = (i: 1 | 2) => (m[`pump${i}_running`] === 0 ? 0 : m[`pump${i}_freq`]);
    sensorStore.set({ ps_level_cm: m.level_cm, ps_flow: m.flow_rate, ps_p1_hz: hz(1), ps_p2_hz: hz(2) });
  }, [latest]);
  return null;
}

/**
 * ตารางรายงานของระบบบ่อน้ำประปาโรงงานและปั๊มน้ำ (ท้ายหน้ารายละเอียด) — ข้อมูลจากฐานข้อมูล
 * (backend บันทึกค่าจากคอนโทรลเลอร์ WaterLevel: system_id "__water_supply__")
 *   ระดับน้ำ / ปริมาณน้ำในบ่อ = เฉลี่ยในช่วง · มิเตอร์ = เลขมิเตอร์ ณ ปลายช่วง + ปริมาณน้ำเข้า (ผลต่าง)
 *   ชั่วโมงเปิดวาล์ว / ชั่วโมงทำงานปั๊ม = เวลารวมที่เปิด/ทำงาน · ความถี่ / กระแส = เฉลี่ยขณะปั๊มทำงาน
 */
function PumpStationReport() {
  const { t } = useTranslation();

  const buildGroups = useCallback((isEn: boolean): ReportGroupSpec[] => {
    const L = (th: string, en: string) => (isEn ? en : th);
    const S = (key: string, group: string, label: string, unit: string, dp: number, metric: string, stat: ReportStat, extra: Partial<ReportSensorSpec> = {}): ReportSensorSpec => ({
      key, name: `${group} — ${label}`, unit, dp, columnGroup: group, columnLabel: label, source: { id: WATER_SUPPLY_SYSTEM_ID, metric, stat }, ...extra,
    });
    const G = {
      level: L('ระดับน้ำ', 'Water Level'),
      volume: L('ปริมาณน้ำในบ่อ', 'Water in Tanks'),
      meter: L('มิเตอร์น้ำเข้าบ่อ', 'Inflow Meter'),
      valve: L('วาล์วน้ำเข้า', 'Inlet Valve'),
    };
    const pump = (i: 1 | 2) => {
      const g = L(`ปั๊มน้ำ ${i}`, `Pump ${i}`);
      return [
        S(`ps_p${i}_h`, g, L('ชั่วโมงทำงาน', 'Run hours'), 'h', 2, `pump${i}_running`, 'hours'),
        S(`ps_p${i}_hz`, g, L('ความถี่เฉลี่ย', 'Avg frequency'), 'Hz', 1, `pump${i}_freq`, 'avg'),
        S(`ps_p${i}_a`, g, L('กระแสเฉลี่ย', 'Avg current'), 'A', 1, `pump${i}_current`, 'avg'),
      ];
    };
    return [
      {
        key: 'pump_station',
        name: L('บ่อน้ำประปาโรงงานและปั๊มน้ำ', 'Water-Supply Tanks & Pumps'),
        sub: L('บ่อ 1 + บ่อ 2', 'Tank 1 + 2'),
        sensors: [
          S('ps_level_cm', G.level, L('ระดับน้ำ', 'Level'), 'cm', 1, 'level_cm', 'avg'),
          S('ps_level_pct', G.level, L('ระดับน้ำ', 'Level'), '%', 1, 'level_pct', 'avg', { alert: { min: WATER_LOW_PCT, max: WATER_HIGH_PCT } }),
          S('ps_vol_t1', G.volume, L('บ่อ 1', 'Tank 1'), 'L', 0, 'vol_t1_l', 'avg'),
          S('ps_vol_t2', G.volume, L('บ่อ 2', 'Tank 2'), 'L', 0, 'vol_t2_l', 'avg'),
          S('ps_vol_total', G.volume, L('รวม', 'Total'), 'L', 0, 'volume_l', 'avg'),
          S('ps_meter', G.meter, L('เลขมิเตอร์', 'Meter reading'), 'm³', 1, 'meter_total', 'last', { summary: false }),
          S('ps_usage', G.meter, L('ปริมาณน้ำเข้า', 'Inflow'), 'm³', 1, 'meter_total', 'usage'),
          S('ps_flow', G.meter, L('อัตราการไหลเฉลี่ย', 'Avg flow rate'), 'm³/h', 2, 'flow_rate', 'avg'),
          S('ps_valve_h', G.valve, L('ชั่วโมงเปิด', 'Open hours'), 'h', 2, 'valve_on', 'hours'),
          ...pump(1),
          ...pump(2),
        ],
      },
    ];
  }, []);

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2.5 px-1">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500 text-white">
          <FileBarChart className="h-4.5 w-4.5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-gray-900 dark:text-white">{t('water_supply.station_report.title')}</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">{t('water_supply.station_report.subtitle')}</p>
        </div>
      </div>
      <PumpStationLiveFeeder />
      <DbSensorReport
        domain="water"
        buildGroups={buildGroups}
        useStore={usePumpStationReportsStore}
        isChartKey={isPsChartKey}
        isTableKey={isPsTableKey}
        exportFilename="water_supply_pump_station_report"
        auditEntity="water_supply_pump_station_reports"
        resultName="pump_station_report"
      />
    </section>
  );
}

/** memo: หน้ารายละเอียด render ทุก 1 วินาที (นาฬิกา) — ตารางรายงานไม่ต้อง render ตาม */
export default memo(PumpStationReport);
