import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '@/i18n';
import ReportPageLayout from '@/components/common/reports/ReportPageLayout';
import DbSensorReport from '@/components/common/reports/DbSensorReport';
import { sensorStore } from '@/components/common/reports/reportUtils';
import { usePointsLatest } from '@/hooks/usePoints';
import { useWaterSupplyReportsStore } from '@/store/reportsStore';
import { useWaterSystems } from '@/store/waterSystems';
import { WATER_SUPPLY_SYSTEM_ID } from '@/api/utilities/utilitiesApi';
import { WATER_HIGH_PCT, WATER_LOW_PCT } from '@/constants/waterSupply';
import { findMainMeter, isMeterKind } from '@/lib/waterSystems/model';
import type { ReportGroupSpec, ReportSensorSpec } from '@/lib/reports/dbReport';

const SUPPLY = WATER_SUPPLY_SYSTEM_ID;
const isWsChartKey = (k: string) => k.endsWith('__flow') || k.endsWith('__level');
const isWsTableKey = () => true;

/**
 * รายงานระบบน้ำประปา (ข้อมูลจากฐานข้อมูล) — หน้าตาเดียวกับรายงาน Purified Water (component ร่วม)
 *   บ่อน้ำประปาโรงงาน + ปั๊ม : มิเตอร์น้ำประปาหลัก = ระบบ "มิเตอร์น้ำ หน้าโรงงาน" (findMainMeter — เลขมิเตอร์ / ปริมาณ / อัตราการไหล)
 *                              + ระดับน้ำบ่อ 1 / บ่อ 2 (%)
 *   ถัง/บ่อที่เพิ่มจากหน้าเว็บ : ระดับน้ำ (%) ; มิเตอร์น้ำ : เลขมิเตอร์ / ปริมาณการใช้ / อัตราการไหล
 * ค่า LIVE บนกราฟ = ค่าล่าสุดที่ backend รับได้
 */
export default function WaterSupplyReports() {
  const { t } = useTranslation();
  const systems = useWaterSystems((s) => s.systems);
  const load = useWaterSystems((s) => s.load);
  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  // ค่าสด (ป้าย LIVE) จากค่าล่าสุดที่ backend อ่านได้
  const latest = usePointsLatest('water');
  useEffect(() => {
    const v: Record<string, number> = {};
    for (const [id, l] of Object.entries(latest)) {
      if (l.stale) continue;
      const m = l.metrics;
      if (id === SUPPLY) {
        if (m.pct_t1 !== undefined) v[`${SUPPLY}.t1__level`] = m.pct_t1;
        if (m.pct_t2 !== undefined) v[`${SUPPLY}.t2__level`] = m.pct_t2;
      } else if (m.level_pct !== undefined) v[`${id}__level`] = m.level_pct;
      if (m.flow_rate !== undefined) v[`${id}__flow`] = m.flow_rate;
    }
    sensorStore.set(v);
  }, [latest]);

  const buildGroups = useCallback(
    (isEn: boolean): ReportGroupSpec[] => {
      const tr = i18n.getFixedT(isEn ? 'en' : 'th');
      const lvl = tr('water_supply.report_mock.water_level');
      const meterCols = (id: string, group: string, flowUnit = 'm³/h', meterUnit = 'm³'): ReportSensorSpec[] => [
        { key: `${id}__meter`, name: `${group} — ${tr('water_supply.report_mock.meter_reading')}`, unit: meterUnit, dp: 1, columnGroup: group, columnLabel: tr('water_supply.report_mock.meter_reading'), summary: false, source: { id, metric: 'meter_total', stat: 'last' } },
        { key: `${id}__usage`, name: `${group} — ${tr('water_supply.report_mock.usage')}`, unit: meterUnit, dp: 1, columnGroup: group, columnLabel: tr('water_supply.report_mock.usage'), source: { id, metric: 'meter_total', stat: 'usage' } },
        { key: `${id}__flow`, name: `${group} — ${tr('water_supply.report_mock.flow_rate')}`, unit: flowUnit, dp: 2, columnGroup: group, columnLabel: tr('water_supply.report_mock.flow_rate'), source: { id, metric: 'flow_rate', stat: 'avg' } },
      ];
      const level = (key: string, id: string, metric: string, name: string, alert: { min: number; max: number }): ReportSensorSpec => ({
        key, name: `${name} — ${lvl}`, unit: '%', dp: 1, columnGroup: name, columnLabel: lvl, alert, source: { id, metric, stat: 'avg' },
      });

      const station = isEn ? 'Water-Supply Tanks & Pumps' : 'บ่อน้ำประปาโรงงาน + ระบบปั๊ม';
      // มิเตอร์น้ำประปาหลัก = มิเตอร์น้ำ หน้าโรงงาน (ไม่ใช่มิเตอร์ของคอนโทรลเลอร์บ่อประปา) — แสดงในกลุ่มนี้ ไม่แยกเป็นกลุ่มของตัวเองซ้ำ
      const main = findMainMeter(systems);
      const mainCols: ReportSensorSpec[] = [];
      if (main) {
        const cols = meterCols(main.id, tr('water_supply.report_mock.main_water_meter'), main.sensors.flowRate.unit || 'm³/h', main.sensors.meterTotal.unit || 'm³');
        if (main.sensors.meterTotal.enabled) mainCols.push(cols[0], cols[1]);
        if (main.sensors.flowRate.enabled) mainCols.push(cols[2]);
      }
      const groups: ReportGroupSpec[] = [
        {
          key: 'ws_pump',
          name: station,
          sub: tr('water_supply.report_mock.tank_1_2_interconnected'),
          sensors: [
            ...mainCols,
            level(`${SUPPLY}.t1__level`, SUPPLY, 'pct_t1', tr('water_supply.report_mock.supply_tank_1'), { min: WATER_LOW_PCT, max: WATER_HIGH_PCT }),
            level(`${SUPPLY}.t2__level`, SUPPLY, 'pct_t2', tr('water_supply.report_mock.supply_tank_2'), { min: WATER_LOW_PCT, max: WATER_HIGH_PCT }),
          ],
        },
      ];
      for (const s of systems) {
        if (s.id === main?.id) continue;
        const sensors: ReportSensorSpec[] = [];
        if (isMeterKind(s.kind)) {
          const cols = meterCols(s.id, s.name, s.sensors.flowRate.unit || 'm³/h', s.sensors.meterTotal.unit || 'm³');
          if (s.sensors.meterTotal.enabled) sensors.push(cols[0], cols[1]);
          if (s.sensors.flowRate.enabled) sensors.push(cols[2]);
        } else {
          if (s.sensors.level.enabled) sensors.push(level(`${s.id}__level`, s.id, 'level_pct', s.name, { min: s.lowPct, max: s.highPct }));
          const cols = meterCols(s.id, s.name, s.sensors.flowRate.unit || 'm³/h', s.sensors.meterTotal.unit || 'm³');
          if (s.sensors.meterTotal.enabled) sensors.push(cols[0], cols[1]);
          if (s.sensors.flowRate.enabled) sensors.push(cols[2]);
        }
        if (sensors.length) groups.push({ key: `ws_${s.id}`, name: s.name, sub: s.location || null, sensors });
      }
      return groups;
    },
    [systems],
  );

  return (
    <ReportPageLayout
      metaTitle={t('water_supply.report.meta_title')}
      metaDescription={t('water_supply.report.meta_description')}
      title={t('water_supply.report.title')}
      subtitle={t('water_supply.report.subtitle')}
      iconCls="text-sky-500"
    >
      <DbSensorReport
        domain="water"
        buildGroups={buildGroups}
        useStore={useWaterSupplyReportsStore}
        isChartKey={isWsChartKey}
        isTableKey={isWsTableKey}
        exportFilename="water_supply_report"
        auditEntity="water_supply_reports"
        resultName="water_supply_report"
      />
    </ReportPageLayout>
  );
}
