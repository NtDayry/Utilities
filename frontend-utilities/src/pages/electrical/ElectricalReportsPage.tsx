import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '@/i18n';
import ReportPageLayout from '@/components/common/reports/ReportPageLayout';
import DbSensorReport from '@/components/common/reports/DbSensorReport';
import { useElectricalReportsStore } from '@/store/reportsStore';
import { usePoints } from '@/hooks/usePoints';
import { isOn, pointName } from '@/lib/points/model';
import { EL_GROUPS } from '@/lib/points/electrical';
import type { ReportGroupSpec, ReportSensorSpec } from '@/lib/reports/dbReport';
import type { ElectricalType } from '@/types/point.types';

const isElChartKey = (k: string) => k.endsWith('_kwh');
const isElTableKey = (k: string) => k.endsWith('_meter') || k.endsWith('_kwh');

/**
 * รายงานระบบไฟฟ้า (ข้อมูลจากฐานข้อมูล) — หน้าตาเดียวกับรายงาน Purified Water (component ร่วม)
 * ตาราง: เลขมิเตอร์ kWh ณ ปลายช่วง + พลังงานที่ใช้ (แถวนี้ − แถวก่อนหน้า) ; จุดที่ไม่มีมิเตอร์ kWh = อินทิเกรตกำลังไฟฟ้า (kW)
 * กราฟ: พลังงานที่ใช้ต่อช่วงของแต่ละจุด
 */
export default function ElectricalReports() {
  const { t } = useTranslation();
  const { points } = usePoints('electrical');

  const buildGroups = useCallback(
    (isEn: boolean): ReportGroupSpec[] => {
      const tr = i18n.getFixedT(isEn ? 'en' : 'th');
      return EL_GROUPS.map((g) => ({
        key: g.id,
        name: tr(`points.el_group.${g.id}`),
        sensors: points
          .filter((p) => g.types.includes(p.type as ElectricalType))
          .flatMap((p): ReportSensorSpec[] => {
            const name = pointName(p, isEn);
            const energy = { key: `${p.id}_kwh`, name: `${name} — ${tr('electrical.report_mock.energy')}`, unit: 'kWh', dp: 1, columnGroup: name, columnLabel: tr('electrical.report_mock.energy_used') };
            if (isOn(p, 'kwh'))
              return [
                { key: `${p.id}_meter`, name: `${name} — ${tr('electrical.report_mock.meter')}`, unit: 'kWh', dp: 1, columnGroup: name, columnLabel: tr('electrical.report_mock.meter_reading'), summary: false, source: { id: p.id, metric: 'kwh', stat: 'last' } },
                { ...energy, source: { id: p.id, metric: 'kwh', stat: 'usage' } },
              ];
            return [{ ...energy, source: { id: p.id, metric: 'kw', stat: 'integral' } }];
          }),
      })).filter((g) => g.sensors.length > 0);
    },
    [points],
  );

  return (
    <ReportPageLayout
      metaTitle={t('electrical.report_title')}
      metaDescription="Electrical system report"
      title={t('electrical.report_title')}
      subtitle={t('electrical.report_subtitle')}
      iconCls="text-amber-500"
    >
      <DbSensorReport
        domain="electrical"
        buildGroups={buildGroups}
        useStore={useElectricalReportsStore}
        isChartKey={isElChartKey}
        isTableKey={isElTableKey}
        exportFilename="electrical_report"
        auditEntity="electrical_reports"
        resultName="electrical_report"
      />
    </ReportPageLayout>
  );
}
