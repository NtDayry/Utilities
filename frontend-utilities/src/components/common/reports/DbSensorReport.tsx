import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { SensorReportResponse } from '@_types/sensor';
import type { ReportsState } from '@/store/reportsStore';
import { fetchDbReport, pickKeys, type ReportGroupSpec, type ReportRequest } from '@/lib/reports/dbReport';
import type { PointDomain } from '@/types/point.types';
import SensorReport from '@/components/common/reports/SensorReport';

/**
 * รายงานจากข้อมูลในฐานข้อมูล — ใช้ SensorReport ตัวเดียวกับ Purified Water
 * ส่ง: store ตัวกรอง, โครงรายงาน (กลุ่ม/คอลัมน์ → ระบบ/metric), key ที่แสดงในกราฟ/ตาราง และชื่อไฟล์ export
 * ⚠️ `isChartKey` / `isTableKey` ควรเป็นฟังก์ชันระดับ module หรือ useCallback (reference คงที่)
 */
export default function DbSensorReport({
  domain,
  buildGroups,
  useStore,
  isChartKey,
  isTableKey,
  exportFilename,
  auditEntity,
  resultName,
}: {
  domain: PointDomain | 'water';
  /** โครงรายงานตามภาษา — เปลี่ยน reference เมื่อรายการระบบ/จุดเปลี่ยน */
  buildGroups: (isEn: boolean) => ReportGroupSpec[];
  useStore: () => ReportsState;
  isChartKey: (key: string) => boolean;
  isTableKey: (key: string) => boolean;
  exportFilename: string;
  auditEntity: string;
  resultName: string;
}) {
  const { i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const fetchReport = useCallback(
    (req: ReportRequest) => fetchDbReport(domain, buildGroups(isEn), req, resultName),
    [domain, buildGroups, isEn, resultName],
  );
  const selectChart = useMemo(() => (d: SensorReportResponse) => pickKeys(d, isChartKey), [isChartKey]);
  const selectTable = useMemo(() => (d: SensorReportResponse) => pickKeys(d, isTableKey), [isTableKey]);

  return (
    <SensorReport
      useStore={useStore}
      fetchReport={fetchReport}
      fetchTablePage={fetchReport}
      selectChartData={selectChart}
      selectTableData={selectTable}
      loadSensorMeta={false}
      sensorWebSocket={false}
      exportFilename={exportFilename}
      auditEntity={auditEntity}
    />
  );
}
