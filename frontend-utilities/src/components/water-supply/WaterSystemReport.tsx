import { memo, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { FileBarChart } from 'lucide-react';
import DbSensorReport from '@/components/common/reports/DbSensorReport';
import { sensorStore } from '@/components/common/reports/reportUtils';
import { usePointsLatest } from '@/hooks/usePoints';
import { useWaterSystemReportsStore } from '@/store/reportsStore';
import { isMeterKind } from '@/lib/waterSystems/model';
import type { WaterSystemConfig } from '@/types/waterSystem.types';
import type { ReportGroupSpec, ReportSensorSpec, ReportStat } from '@/lib/reports/dbReport';

// กราฟรายงาน: ระดับน้ำ + อัตราการไหล + ปริมาณการใช้ · ตาราง: ทุกคอลัมน์
const isWsysChartKey = (k: string) => k === 'wsys_level' || k === 'wsys_flow' || k === 'wsys_usage';
const isWsysTableKey = () => true;

/** ค่าสด (ป้าย LIVE บนกราฟรายงาน) — แยก component เพื่อไม่ให้ตาราง render ใหม่ทุกครั้งที่ค่าเปลี่ยน */
function LiveFeeder({ id }: { id: string }) {
  const latest = usePointsLatest('water');
  useEffect(() => {
    const l = latest[id];
    const m: Record<string, number> = l && !l.stale ? l.metrics : {};
    sensorStore.set({ wsys_level: m.level_pct, wsys_flow: m.flow_rate });
  }, [latest, id]);
  return null;
}

/**
 * ตารางข้อมูลเซนเซอร์รวมของถัง/บ่อ/มิเตอร์น้ำ (ท้ายหน้า /water-supply/systems/:systemId) — ข้อมูลจากฐานข้อมูล
 * แบบเดียวกับตารางของจุดวัดไฟฟ้า (/electricity/meters/:pointKey): แสดงเฉพาะค่าที่เปิดใช้ในการตั้งค่าระบบ
 *   ระดับน้ำ / ปริมาณน้ำ / อัตราการไหล / Hz / A = เฉลี่ยในช่วง
 *   เลขมิเตอร์ = ค่า ณ ปลายช่วง ; ปริมาณการใช้ = ผลต่างเลขมิเตอร์
 *   ปั๊มเดิน / วาล์วเปิด = จำนวนชั่วโมงในช่วง
 */
function WaterSystemReport({ cfg }: { cfg: WaterSystemConfig }) {
  const { t } = useTranslation();

  const buildGroups = useCallback(
    (isEn: boolean): ReportGroupSpec[] => {
      const L = (th: string, en: string) => (isEn ? en : th);
      const S = (key: string, group: string, label: string, unit: string, dp: number, metric: string, stat: ReportStat, extra: Partial<ReportSensorSpec> = {}): ReportSensorSpec => ({
        key, name: `${group} — ${label}`, unit, dp, columnGroup: group, columnLabel: label, source: { id: cfg.id, metric, stat }, ...extra,
      });
      const s = cfg.sensors;
      const G = {
        water: L('ระดับน้ำ', 'Water level'),
        meter: L('มิเตอร์น้ำ', 'Water meter'),
        valve: L('วาล์วน้ำเข้า', 'Inlet valve'),
      };
      const sensors: ReportSensorSpec[] = [];
      if (!isMeterKind(cfg.kind) && s.level.enabled) {
        sensors.push(S('wsys_level', G.water, L('ระดับน้ำเฉลี่ย', 'Avg level'), '%', 1, 'level_pct', 'avg', { alert: { min: cfg.lowPct, max: cfg.highPct } }));
        sensors.push(S('wsys_cm', G.water, L('ความสูงน้ำ', 'Water depth'), 'cm', 1, 'level_cm', 'avg'));
        sensors.push(S('wsys_vol', G.water, L('ปริมาณน้ำ', 'Volume'), 'L', 0, 'volume_l', 'avg'));
      }
      const mU = s.meterTotal.unit || 'm³';
      if (s.meterTotal.enabled) {
        sensors.push(S('wsys_meter', G.meter, L('เลขมิเตอร์', 'Meter reading'), mU, 1, 'meter_total', 'last', { summary: false }));
        sensors.push(S('wsys_usage', G.meter, L('ปริมาณการใช้', 'Usage'), mU, 1, 'meter_total', 'usage'));
      }
      if (s.flowRate.enabled) sensors.push(S('wsys_flow', G.meter, L('อัตราการไหลเฉลี่ย', 'Avg flow rate'), s.flowRate.unit || 'm³/h', 2, 'flow_rate', 'avg'));
      if (!isMeterKind(cfg.kind) && s.inletValve.enabled) sensors.push(S('wsys_valve', G.valve, L('ชั่วโมงเปิด', 'Open hours'), 'h', 2, 'valve_on', 'hours'));
      if (!isMeterKind(cfg.kind))
        cfg.pumps.forEach((p, i) => {
          const n = i + 1,
            g = p.name || `${L('ปั๊ม', 'Pump')} ${n}`;
          sensors.push(S(`wsys_p${n}_run`, g, L('ชั่วโมงทำงาน', 'Run hours'), 'h', 2, `pump${n}_running`, 'hours'));
          if (p.drive === 'inverter') {
            sensors.push(S(`wsys_p${n}_hz`, g, L('ความถี่เฉลี่ย', 'Avg frequency'), 'Hz', 1, `pump${n}_freq`, 'avg'));
            sensors.push(S(`wsys_p${n}_a`, g, L('กระแสเฉลี่ย', 'Avg current'), 'A', 1, `pump${n}_current`, 'avg'));
          }
          if (p.faultPath) sensors.push(S(`wsys_p${n}_flt`, g, L('ชั่วโมง Fault', 'Fault hours'), 'h', 2, `pump${n}_fault`, 'hours'));
        });
      return sensors.length ? [{ key: cfg.id, name: cfg.name, sub: cfg.location || null, sensors }] : [];
    },
    [cfg],
  );

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2.5 px-1">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500 text-white">
          <FileBarChart className="h-4.5 w-4.5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-gray-900 dark:text-white">{t('water_systems.report.title', { name: cfg.name })}</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">{t('water_systems.report.subtitle')}</p>
        </div>
      </div>
      <LiveFeeder id={cfg.id} />
      <DbSensorReport
        domain="water"
        buildGroups={buildGroups}
        useStore={useWaterSystemReportsStore}
        isChartKey={isWsysChartKey}
        isTableKey={isWsysTableKey}
        exportFilename={`water_system_${cfg.id}_report`}
        auditEntity="water_system_reports"
        resultName="water_system_report"
      />
    </section>
  );
}

/** memo: หน้ารายละเอียด render ใหม่ทุกครั้งที่ค่าสดเปลี่ยน — ตารางรายงานไม่ต้อง render ตาม */
export default memo(WaterSystemReport);
