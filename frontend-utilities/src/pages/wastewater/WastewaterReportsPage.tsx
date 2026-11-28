import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '@/i18n';
import ReportPageLayout from '@/components/common/reports/ReportPageLayout';
import DbSensorReport from '@/components/common/reports/DbSensorReport';
import { useWastewaterReportsStore } from '@/store/reportsStore';
import { usePoints } from '@/hooks/usePoints';
import { pointName } from '@/lib/points/model';
import { orderedUnits } from '@/lib/points/wastewater';
import type { ReportGroupSpec, ReportSensorSpec } from '@/lib/reports/dbReport';

/** กราฟ: ค่าที่ไม่ใช่มิเตอร์สะสม ; ตาราง: ทุกค่า */
const isWwChartKey = (k: string) => !k.endsWith('__meter') && !k.endsWith('__usage');
const isWwTableKey = () => true;

/**
 * รายงานระบบบำบัดน้ำเสีย (ข้อมูลจากฐานข้อมูล) — หน้าตาเดียวกับรายงาน Purified Water (component ร่วม)
 * 1 กลุ่ม = 1 หน่วยบำบัด ; ค่าทั่วไป = เฉลี่ยในช่วง · เปิด/ปิด = ชั่วโมงที่เปิด · มิเตอร์สะสม = เลขมิเตอร์ + ปริมาณในช่วง
 * อัตราการไหล (m³/h) มีคอลัมน์ปริมาณ (m³) เพิ่ม
 */
export default function WastewaterReports() {
  const { t } = useTranslation();
  const { points } = usePoints('wastewater');

  const buildGroups = useCallback(
    (isEn: boolean): ReportGroupSpec[] => {
      const tr = i18n.getFixedT(isEn ? 'en' : 'th');
      return orderedUnits(points)
        .map((u) => ({
          key: `ww_${u.id}`,
          name: pointName(u, isEn),
          sub: u.stage > 0 ? `${tr('wastewater.dashboard.stage')} ${u.stage}` : null,
          sensors: u.fields
            .filter((f) => f.enabled)
            .flatMap((f): ReportSensorSpec[] => {
              const name = (isEn && f.nameEn) || f.name || f.key;
              const base = { name, columnGroup: name, dp: f.dp };
              if (f.kind === 'counter')
                return [
                  { ...base, key: `${u.id}.${f.key}__meter`, unit: f.unit, columnLabel: tr('points.report.meter'), summary: false, source: { id: u.id, metric: f.key, stat: 'last' } },
                  { ...base, key: `${u.id}.${f.key}__usage`, unit: f.unit, columnLabel: tr('points.report.usage'), source: { id: u.id, metric: f.key, stat: 'usage' } },
                ];
              if (f.kind === 'onoff') return [{ ...base, key: `${u.id}.${f.key}__hours`, unit: 'h', dp: 2, columnLabel: tr('points.report.on_hours'), source: { id: u.id, metric: f.key, stat: 'hours' } }];
              const alert = { min: f.limitMin ?? f.normalMin ?? null, max: f.limitMax ?? f.normalMax ?? null };
              const out: ReportSensorSpec[] = [{ ...base, key: `${u.id}.${f.key}`, unit: f.unit, columnLabel: tr('points.report.avg'), alert, source: { id: u.id, metric: f.key, stat: 'avg' } }];
              if (f.unit.endsWith('/h'))
                out.push({ ...base, key: `${u.id}.${f.key}__usage`, unit: f.unit.slice(0, -2), dp: 2, columnLabel: tr('points.report.volume'), source: { id: u.id, metric: f.key, stat: 'integral' } });
              return out;
            }),
        }))
        .filter((g) => g.sensors.length > 0);
    },
    [points],
  );

  return (
    <ReportPageLayout
      metaTitle={t('wastewater.report_title')}
      metaDescription="Wastewater treatment report"
      title={t('wastewater.report_title')}
      subtitle={t('wastewater.report_subtitle')}
      iconCls="text-teal-500"
    >
      <DbSensorReport
        domain="wastewater"
        buildGroups={buildGroups}
        useStore={useWastewaterReportsStore}
        isChartKey={isWwChartKey}
        isTableKey={isWwTableKey}
        exportFilename="wastewater_report"
        auditEntity="wastewater_reports"
        resultName="wastewater_report"
      />
    </ReportPageLayout>
  );
}
