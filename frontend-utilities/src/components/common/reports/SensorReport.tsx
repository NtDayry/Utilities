import { useEffect, useState, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { SensorReportResponse } from '@_types/sensor';
import Select from '@/components/form/Select';
import DatePicker from '@/components/form/date-picker';
import { CsvIcon, ExcelIcon, TableIcon, PerformanceGraphIcon } from '@/icons';
import { exportCSVAll } from '@/components/common/reports/exportReportCsv';
import { dateUtils } from '@/utils/DatetimeFormat';
import { api, API_URL, createAuditLog, getAlertRules, getSensorConfigs, type AlertRule, type SensorConfig } from '@/api';
import { useHasPermission } from '@/hooks/usePermission';
import { PermissionConfig } from '@/config/permission.config';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import isoWeek from 'dayjs/plugin/isoWeek';
import { useReportsStore, PERIOD_OPTIONS, type DateRange, type ReportsState } from '@/store/reportsStore';
import { applySummaryRule, sensorStore, type SummaryRule } from '@/components/common/reports/reportUtils';
import ReportCharts from '@/components/common/reports/ReportCharts';
import ReportTable from '@/components/common/reports/ReportTable';
import { subscribePwLive } from '@/lib/purifiedWater/pwMqttLive';
import { buildReportColors } from '@/lib/reports/chartColors';
import { useCustomChartColors } from '@/store/chartColors';

dayjs.extend(customParseFormat);
dayjs.extend(isoWeek);

// ==========================
// Props — ค่าเริ่มต้นทั้งหมด = พฤติกรรมเดิมของ Purified Water
// (ระบบอื่น เช่น ระบบน้ำประปา ใช้ component นี้ร่วมได้ โดยส่งแหล่งข้อมูล/ตัวกรองของตัวเอง)
// ==========================
type ReportRequest = { start_time: string; stop_time: string; aggregate: DateRange['aggregate'] };
type PagedReportRequest = ReportRequest & { page: number; page_size: number };

export interface ReportsProps {
  /** hook ของ store ตัวกรอง (ช่วงวันที่ / มุมมอง) */
  useStore?: () => ReportsState;
  /** ดึงรายงานทั้งช่วง (ใช้กับกราฟ + export) */
  fetchReport?: (req: ReportRequest) => Promise<SensorReportResponse>;
  /** ดึงรายงานแบบแบ่งหน้าสำหรับตาราง (ต้อง reference คงที่) */
  fetchTablePage?: (req: PagedReportRequest) => Promise<SensorReportResponse>;
  /** เลือกข้อมูลที่แสดงในกราฟ / ตาราง+export */
  selectChartData?: (d: SensorReportResponse) => SensorReportResponse;
  selectTableData?: (d: SensorReportResponse) => SensorReportResponse;
  /** โหลด sensor configs + alert rules ของ PW (ใช้เส้นเตือนในกราฟ) */
  loadSensorMeta?: boolean;
  /** เชื่อม WebSocket ค่า realtime ของ PW */
  sensorWebSocket?: boolean;
  exportFilename?: string;
  auditEntity?: string;
  /**
   * กำหนดคอลัมน์ที่แสดงสรุป MIN/MAX/AVG (ตาราง + Excel): คืน false = ไม่สรุป
   * ใช้กับข้อมูลที่ไม่ได้ระบุ `summary` มาเอง เช่น ข้อมูลจาก API — ไม่ระบุ = สรุปทุกคอลัมน์
   */
  summary?: SummaryRule;
  /** ขอบเขตการจำสีกราฟที่ผู้ใช้กำหนด (แยกตามรายงาน) — ค่าเริ่มต้น = auditEntity */
  colorScope?: string;
}

const identity = (d: SensorReportResponse) => d;

// ==========================
// Main Component
// ==========================
export default function Reports({
  useStore = useReportsStore,
  fetchReport,
  fetchTablePage,
  selectChartData = identity,
  selectTableData = identity,
  loadSensorMeta = true,
  sensorWebSocket = true,
  exportFilename = 'sensor_report',
  auditEntity = 'sensor_reports',
  summary,
  colorScope = auditEntity,
}: ReportsProps = {}) {
  // ข้อมูลตาราง/ส่งออก = เลือกคอลัมน์ + ใส่ค่า summary ตามที่กำหนด
  const tableData = useCallback((d: SensorReportResponse) => applySummaryRule(selectTableData(d), summary), [selectTableData, summary]);
  // ตารางดึงข้อมูลทีละหน้าเอง → ส่งผ่านตัวเลือกคอลัมน์/summary เดียวกันทุกหน้า
  // (selectTableData, summary, fetchTablePage ต้องเป็นฟังก์ชันที่ reference คงที่ เช่น ประกาศระดับ module หรือ useCallback)
  const tablePageFetcher = useCallback(
    async (req: PagedReportRequest) =>
      tableData(
        fetchTablePage ? await fetchTablePage(req) : (await api.post<SensorReportResponse>(API_URL.SENSORS_REPORT, req)).data
      ),
    [fetchTablePage, tableData]
  );
  const { t } = useTranslation();
  const canExport = useHasPermission([PermissionConfig.Modules.Reports.actions.exportData]);
  // โหลดข้อมูลย้อนหลัง: แสดงสถานะเฉพาะในกรอบรายงาน (ไม่บังทั้งหน้าด้วย overlay เต็มจอ)
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [sensorData, setSensorData] = useState<SensorReportResponse>();
  const [sensorConfigs, setSensorConfigs] = useState<SensorConfig[]>([]);
  const [alertRules, setAlertRules] = useState<AlertRule[]>([]);

  // Zustand Store for filter & viewMode persistence (default viewMode: table)
  const { viewMode, dateRange, setViewMode, handleDateRangeChange } = useStore();

  const periodOptions = useMemo(
    () =>
      PERIOD_OPTIONS.map((opt) => ({
        ...opt,
        label: t(`page.reports.period_options.${opt.value}`, { defaultValue: opt.label }),
      })),
    [t]
  );

  // สีกราฟ: สีที่ผู้ใช้กำหนด (zustand persist แยกตามรายงาน) > สีเริ่มต้นตามกลุ่ม (ไม่ซ้ำกันในรายงาน)
  const { scoped, legacy, setColor, resetColor } = useCustomChartColors(colorScope);
  const reportColors = useMemo(() => buildReportColors(sensorData), [sensorData]);
  const customColors = useMemo(() => ({ ...reportColors.sensors, ...legacy, ...scoped }), [reportColors, legacy, scoped]);
  const handleColorChange = useCallback((sensorKey: string, newColor: string) => setColor(colorScope, sensorKey, newColor), [setColor, colorScope]);
  const handleColorReset = useCallback((sensorKey: string) => resetColor(colorScope, sensorKey), [resetColor, colorScope]);

  // ==========================
  // WebSocket
  // ==========================
  useEffect(() => {
    if (!sensorWebSocket) return;
    // ค่าสดของ Purified Water จาก MQTT (payload รูปแบบเดิมของ /ws/sensor-data)
    return subscribePwLive((res) => {
      const flatValues: Record<string, number> = {};
      Object.assign(flatValues, res.data.adjusted);
      Object.values(res.data).forEach((deviceData) => {
        if (typeof deviceData === 'object' && deviceData !== null) Object.assign(flatValues, deviceData);
      });
      sensorStore.set({ ...flatValues, timestamp: res.timestamp });
    });
  }, [sensorWebSocket]);

  // ==========================
  // Fetch History
  // ==========================
  useEffect(() => {
    let isMounted = true;

    const fetchHistory = async () => {
      setLoadingHistory(true);
      try {
        const req = { ...dateRange.api, aggregate: dateRange.aggregate };
        const [report, configs, rules] = await Promise.all([
          fetchReport
            ? fetchReport(req)
            : api.post<SensorReportResponse>(API_URL.SENSORS_REPORT, req).then((r) => r.data),
          loadSensorMeta ? getSensorConfigs().catch(() => []) : Promise.resolve([] as SensorConfig[]),
          loadSensorMeta ? getAlertRules().catch(() => []) : Promise.resolve([] as AlertRule[]),
        ]);

        if (isMounted) {
          setSensorData(report);
          setSensorConfigs(configs);
          setAlertRules(rules);
        }
      } catch (error) {
        console.error('Fetch error:', error);
      } finally {
        if (isMounted) setLoadingHistory(false);
      }
    };

    fetchHistory();

    return () => {
      isMounted = false;
    };
  }, [dateRange.api, dateRange.aggregate, fetchReport, loadSensorMeta]);

  const handleExportCSV = useCallback(() => {
    if (!sensorData) return;
    exportCSVAll(tableData(sensorData), exportFilename);
    createAuditLog({
      action: 'export_csv',
      entity: auditEntity,
      new_data: {
        format: 'csv',
        start_time: dateRange.api.start_time,
        stop_time: dateRange.api.stop_time,
        aggregate: dateRange.aggregate,
        total_data_points: sensorData?.meta?.timestamps?.length ?? 0,
      },
    });
  }, [sensorData, dateRange, tableData, exportFilename, auditEntity]);

  const handleExportExcel = useCallback(async () => {
    if (!sensorData) return;
    // โหลด exceljs (~900 KB) เฉพาะตอนกด Export — ไม่ถ่วงการเปิดหน้า
    const { exportExcelByGroup } = await import('@/components/common/reports/exportReportExcel');
    await exportExcelByGroup(tableData(sensorData), exportFilename);
    createAuditLog({
      action: 'export_excel',
      entity: auditEntity,
      new_data: {
        format: 'excel',
        start_time: dateRange.api.start_time,
        stop_time: dateRange.api.stop_time,
        aggregate: dateRange.aggregate,
        total_data_points: sensorData?.meta?.timestamps?.length ?? 0,
      },
    });
  }, [sensorData, dateRange, tableData, exportFilename, auditEntity]);

  return (
    <div
      key={`${dateRange.api.start_time}-${dateRange.api.stop_time}-${dateRange.aggregate}`}
      className="col-span-12 space-y-6 w-full"
    >
      {/* Filters & Actions Bar */}
      <div className="animate-slideDown p-5 rounded-xl bg-white border border-gray-200 dark:bg-white/[0.03] dark:border-gray-800 shadow-sm">
        <div className="flex gap-4 flex-col lg:flex-row items-stretch lg:items-end justify-between">
          <div className="w-full grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
            <DatePicker
              id="start_time"
              label={t('page.reports.filter.from')}
              value={dateUtils.formatCompactDate(dateRange?.display.start_time || '')}
              onChange={handleDateRangeChange}
            />
            <DatePicker
              id="stop_time"
              label={t('page.reports.filter.to')}
              value={dateUtils.formatCompactDate(dateRange?.display.stop_time || '')}
              options={{
                maxDate: dayjs().endOf('day').toISOString(),
              }}
              onChange={handleDateRangeChange}
            />
            <Select
              id="aggregate"
              label={t('page.reports.filter.period')}
              className="w-full"
              options={periodOptions}
              defaultValue={dateRange.aggregate}
              onChange={handleDateRangeChange}
            />
          </div>

          {/* Grouped Action Menu Toolbar */}
          <div className="flex items-center justify-end gap-2 shrink-0 flex-wrap">
            <div className="inline-flex rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-1 shadow-sm items-center flex-wrap sm:flex-nowrap">
              {/* View Toggle Group */}
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
                  viewMode === 'table'
                    ? 'bg-brand-500 text-white shadow-sm'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-700/50'
                }`}
              >
                <TableIcon className="w-4 h-4" />
                {t('page.reports.toolbar.combined_table')}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('charts')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
                  viewMode === 'charts'
                    ? 'bg-brand-500 text-white shadow-sm'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-700/50'
                }`}
              >
                <PerformanceGraphIcon className="w-4 h-4" />
                {t('page.reports.toolbar.charts')}
              </button>

              {/* Export Group */}
              {canExport && (
                <>
                  {/* Separator */}
                  <div className="hidden sm:block w-px h-5 bg-gray-200 dark:bg-gray-700 mx-1.5"></div>

                  <button
                    type="button"
                    onClick={handleExportCSV}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold text-gray-700 dark:text-gray-300 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-950/30 dark:hover:text-emerald-400 transition-all"
                    title={t('page.reports.toolbar.export_csv')}
                  >
                    <CsvIcon className="w-4 h-4" />
                    CSV
                  </button>
                  <button
                    type="button"
                    onClick={handleExportExcel}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold text-gray-700 dark:text-gray-300 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/30 dark:hover:text-blue-400 transition-all"
                    title={t('page.reports.toolbar.export_excel')}
                  >
                    <ExcelIcon className="w-4 h-4" />
                    Excel
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="relative" aria-busy={loadingHistory}>
      {sensorData?.data && loadingHistory && (
        <div className="absolute inset-0 z-10 flex items-start justify-center rounded-xl bg-white/50 pt-16 dark:bg-gray-900/50">
          <div className="size-8 animate-spin rounded-full border-[3px] border-brand-500/25 border-t-brand-500" />
        </div>
      )}
      {sensorData?.data ? (
        viewMode === 'charts' ? (
          <ReportCharts
            sensorData={selectChartData(sensorData)}
            sensorConfigs={sensorConfigs}
            alertRules={alertRules}
            customColors={customColors}
            groupColors={reportColors.groups}
            onColorChange={handleColorChange}
            onColorReset={handleColorReset}
          />
        ) : (
          <ReportTable
            dateRange={dateRange}
            customColors={customColors}
            initialData={tableData(sensorData)}
            fetchPage={tablePageFetcher}
          />
        )
      ) : (
        <div className="h-[350px] flex items-center justify-center p-12 bg-white rounded-xl border dark:bg-gray-800/[0.3] dark:border-gray-700">
          {loadingHistory ? (
            <div className="size-9 animate-spin rounded-full border-[3px] border-brand-500/25 border-t-brand-500" />
          ) : (
            <p className="text-gray-600 text-xl">{t('page.reports.waiting_for_data')}</p>
          )}
        </div>
      )}
      </div>
    </div>
  );
}
