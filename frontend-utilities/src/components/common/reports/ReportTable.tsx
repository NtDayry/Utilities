import { useState, useEffect, useMemo, memo } from 'react';
import { useTranslation } from 'react-i18next';
import { SensorReportResponse } from '@_types/sensor';
import { DateRange } from '@/store/reportsStore';
import { dateUtils } from '@/utils/DatetimeFormat';
import { api, API_URL } from '@/api';
import { useDragScroll } from '@/hooks/useScroll';
import { Table, TableBody, TableCell, TableHeader, TableRow } from '@/components/ui/table';
import { getPageNumbers } from '@/utils/getPageNumbers';
import Pagination from '@/components/common/table/Pagination';
import { getSensorColor, showSummary, sortGroupTree } from '@/components/common/reports/reportUtils';
import { SortButton, ariaSort, nextSort, sortRows, type SortState } from '@/components/common/table/sortable';

/** key ของคอลัมน์วันที่/เวลา (คอลัมน์อื่นใช้ key ของ sensor) */
const TS_KEY = '__timestamp';

// ==========================
// Combined Data Table Component (Backend Pagination)
// ==========================
export interface ReportTableProps {
  dateRange: DateRange;
  customColors: Record<string, string>;
  initialData?: SensorReportResponse;
  /** แหล่งข้อมูลแบบแบ่งหน้า (ค่าเริ่มต้น = /sensors/report ของ Purified Water) — ต้องเป็นฟังก์ชันที่ reference คงที่ */
  fetchPage?: (req: {
    start_time: string;
    stop_time: string;
    aggregate: DateRange['aggregate'];
    page: number;
    page_size: number;
  }) => Promise<SensorReportResponse>;
}

export const ReportTable = memo(({ dateRange, customColors, initialData, fetchPage }: ReportTableProps) => {
  const { t } = useTranslation();
  const [tableData, setTableData] = useState<SensorReportResponse | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(20);
  const [isLoading, setIsLoading] = useState(false);
  const [sort, setSort] = useState<SortState>(null);
  const { scrollRef, onPointerMove, onPointerUp, onPointerDown } = useDragScroll<HTMLDivElement>();
  // เรียงลำดับ: ต้องเรียงข้ามทุกหน้า → ใช้ข้อมูลทั้งช่วง (initialData) แล้วแบ่งหน้าฝั่ง client
  const sortedMode = !!sort && !!initialData;
  const handleSort = (key: string) => {
    setSort((cur) => nextSort(cur, key));
    setCurrentPage(1);
  };

  // Reset to page 1 when date range or aggregation changes
  useEffect(() => {
    setCurrentPage(1);
  }, [dateRange.api, dateRange.aggregate]);

  // Fetch paginated table data from backend
  useEffect(() => {
    if (sortedMode) return; // โหมดเรียงลำดับไม่ต้องดึงทีละหน้า
    let isMounted = true;

    const fetchTableData = async () => {
      setIsLoading(true);
      try {
        const req = {
          ...dateRange.api,
          aggregate: dateRange.aggregate,
          page: currentPage,
          page_size: rowsPerPage,
        };
        const data = fetchPage
          ? await fetchPage(req)
          : (await api.post<SensorReportResponse>(API_URL.SENSORS_REPORT, req)).data;

        if (isMounted) {
          setTableData(data);
        }
      } catch (err) {
        console.error('Failed to fetch paginated table report:', err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    fetchTableData();

    return () => {
      isMounted = false;
    };
  }, [dateRange.api, dateRange.aggregate, currentPage, rowsPerPage, fetchPage, sortedMode]);

  const activeData = sortedMode ? initialData : tableData || initialData;
  const timestamps = activeData?.meta?.timestamps ?? [];
  const groups = activeData?.data ?? [];
  const totalCount = sortedMode ? timestamps.length : activeData?.meta?.total_count ?? (timestamps.length || 0);
  const totalPages = sortedMode
    ? Math.max(1, Math.ceil(totalCount / rowsPerPage))
    : activeData?.meta?.total_pages ?? Math.max(1, Math.ceil(totalCount / rowsPerPage));

  // Flatten all sensors recursively across group hierarchy
  const allSensors = useMemo(() => {
    const list: {
      key: string;
      name: string;
      unit: string;
      decimal_places: number;
      values: (number | null)[];
      statistics: { min: number | null; max: number | null; avg?: number | null };
      color: string;
      groupName: string;
      columnGroup: string | null;
      columnLabel: string | null;
      summary: boolean;
    }[] = [];

    const collect = (group: any, parentName = '') => {
      if (!group) return;
      const gName = group.group_name || group.sub_group_name || '';
      const fullGroupName = parentName ? `${parentName} > ${gName}` : gName;

      if (group.sensors?.length) {
        group.sensors.forEach((s: any) => {
          const validVals = (s.values ?? []).filter((v: any) => v !== null && v !== undefined && !isNaN(Number(v)));
          const computedAvg = validVals.length > 0 ? validVals.reduce((a: number, b: number) => a + Number(b), 0) / validVals.length : null;

          list.push({
            key: s.key,
            name: s.name,
            unit: s.unit || '',
            decimal_places: s.decimal_places ?? 2,
            values: s.values ?? [],
            statistics: {
              min: s.statistics?.min ?? (validVals.length ? Math.min(...validVals) : null),
              max: s.statistics?.max ?? (validVals.length ? Math.max(...validVals) : null),
              avg: s.statistics?.avg ?? computedAvg,
            },
            color: getSensorColor(s.key, customColors, s.color),
            groupName: fullGroupName,
            columnGroup: s.column_group ?? null,
            columnLabel: s.column_label ?? null,
            summary: showSummary(s),
          });
        });
      }

      if (group.children?.length) {
        group.children.forEach((child: any) => collect(child, fullGroupName));
      }
    };

    [...groups]
      .map(sortGroupTree)
      .sort((a, b) => a.group_index - b.group_index)
      .forEach((g) => collect(g));
    return list;
  }, [groups, customColors]);

  // ลำดับแถว (index ใน timestamps/values) ของหน้าปัจจุบัน
  const rowIndexes = useMemo(() => {
    const all = timestamps.map((_, i) => i);
    if (!sortedMode || !sort) return all;
    const sensor = allSensors.find((s) => s.key === sort.key);
    const getValue = (i: number) => {
      if (sort.key === TS_KEY) return Date.parse(timestamps[i]);
      const v = sensor?.values[i];
      return v === null || v === undefined || isNaN(Number(v)) ? null : Number(v);
    };
    const start = (currentPage - 1) * rowsPerPage;
    return sortRows(all, sort, (i) => getValue(i)).slice(start, start + rowsPerPage);
  }, [timestamps, allSensors, sort, sortedMode, currentPage, rowsPerPage]);

  // หัวตารางแบบ 2 แถว (span) เมื่อข้อมูลระบุ column_group — รวมคอลัมน์ที่ติดกันและ column_group เดียวกัน
  const headerSpans = useMemo(() => {
    if (!allSensors.some((s) => s.columnGroup)) return null;
    const spans: { label: string; count: number; key: string }[] = [];
    allSensors.forEach((s) => {
      const label = s.columnGroup ?? s.name;
      const last = spans[spans.length - 1];
      if (last && s.columnGroup && last.label === label) last.count++;
      else spans.push({ label, count: 1, key: s.key });
    });
    return spans;
  }, [allSensors]);

  // เส้นแบ่งกลุ่มคอลัมน์ (เฉพาะโหมดหัวตารางแบบ span)
  const groupBorder = (i: number) =>
    headerSpans && (i === 0 || allSensors[i - 1].columnGroup !== allSensors[i].columnGroup)
      ? ' border-l border-gray-200 dark:border-gray-700'
      : '';

  const startEntry = totalCount > 0 ? (currentPage - 1) * rowsPerPage + 1 : 0;
  const endEntry = Math.min(currentPage * rowsPerPage, totalCount);

  if (isLoading && !activeData) {
    return (
      <div className="h-[250px] flex items-center justify-center bg-white shadow-xl rounded-xl border dark:bg-white/[0.03] dark:border-gray-800">
        <p className="text-gray-500">{t('page.reports.table.loading_data')}</p>
      </div>
    );
  }

  if (!allSensors.length && !isLoading) {
    return (
      <div className="h-[250px] flex items-center justify-center bg-white shadow-xl rounded-xl border dark:bg-white/[0.03] dark:border-gray-800">
        <p className="text-gray-500">{t('page.reports.table.no_data')}</p>
      </div>
    );
  }

  return (
    <div className="isolate bg-white shadow-xl rounded-xl border dark:bg-white/[0.03] dark:border-gray-800 relative overflow-hidden">
      {/* isolate: z-index ของหัว/ท้ายตาราง (sticky) อยู่ภายในตารางเท่านั้น → ไม่ทับเมนู/backdrop บนมือถือ-แท็บเล็ต */}
      {isLoading && (
        <div className="absolute inset-0 bg-white/50 dark:bg-gray-900/50 backdrop-blur-[1px] z-40 flex items-center justify-center rounded-xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-brand-600 bg-white dark:bg-gray-800 px-3 py-1.5 rounded-lg shadow border border-gray-200 dark:border-gray-700">
            <span className="animate-spin rounded-full h-3.5 w-3.5 border-b-2 border-brand-600"></span>
            {t('page.reports.table.loading_page', { page: currentPage })}
          </div>
        </div>
      )}

      {/* Table Header Info Bar */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center px-4 py-3.5 sm:px-6 sm:py-4 gap-2 border-b border-gray-100 dark:border-gray-700">
        <div>
          <h3 className="text-base sm:text-lg font-bold text-gray-800 dark:text-white/90">{t('page.reports.table.title')}</h3>
          <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-0.5">
            {t('page.reports.table.subtitle', {
              sensors: allSensors.length,
              start: startEntry.toLocaleString(),
              end: endEntry.toLocaleString(),
              total: totalCount.toLocaleString(),
            })}
          </p>
        </div>
      </div>

      {/* Drag Scrollable Table Container (Horizontal + Vertical Scrolling) */}
      <div
        ref={scrollRef}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerMove={onPointerMove}
        className="w-full max-w-full overflow-x-auto overflow-y-auto max-h-[560px] select-none custom-scrollbar"
      >
        <Table className="w-full min-w-[700px] border-collapse">
          {/* Table Header (Sticky Top, Timestamp Sticky Left) */}
          <TableHeader className="sticky top-0 z-20 bg-gray-100 dark:bg-gray-800 shadow-sm border-b border-gray-200 dark:border-gray-700">
            {headerSpans ? (
              <>
                {/* แถวบน: วันที่/เวลา (rowSpan 2) + ชื่อจุดวัด (colSpan) */}
                <TableRow>
                  <TableCell
                    isHeader
                    rowSpan={2}
                    className="sticky left-0 top-0 z-30 bg-gray-100 dark:bg-gray-800 px-4 py-3 font-bold text-gray-700 dark:text-gray-200 text-start align-middle text-xs sm:text-sm whitespace-nowrap min-w-[150px] sm:min-w-[170px] border-r border-gray-200 dark:border-gray-700 shadow-[2px_0_4px_rgba(0,0,0,0.06)]"
                    aria-sort={ariaSort(sort, TS_KEY)}
                  >
                    <SortButton sortKey={TS_KEY} sort={sort} onSort={handleSort}>
                      {t('page.reports.table.header.timestamp')}
                    </SortButton>
                  </TableCell>
                  {headerSpans.map((g) => (
                    <TableCell
                      key={g.key}
                      isHeader
                      colSpan={g.count}
                      className="px-3 py-2 bg-gray-100 dark:bg-gray-800 text-center align-bottom text-xs sm:text-sm font-bold leading-snug text-gray-800 dark:text-white/90 whitespace-normal border-x border-b border-gray-200 dark:border-gray-700"
                    >
                      <span className="line-clamp-3" title={g.label}>
                        {g.label}
                      </span>
                    </TableCell>
                  ))}
                </TableRow>
                {/* แถวล่าง: หัวคอลัมน์ย่อย (เช่น กำลังไฟฟ้า | พลังงานที่ใช้) */}
                <TableRow>
                  {allSensors.map((s, i) => {
                    const first = i === 0 || allSensors[i - 1].columnGroup !== s.columnGroup;
                    return (
                      <TableCell
                        key={s.key}
                        isHeader
                        className={`px-3 py-2 bg-gray-500/10 dark:bg-gray-800 text-end align-top text-xs sm:text-sm leading-snug whitespace-normal min-w-[104px] max-w-[140px] ${
                          first ? 'border-l border-gray-200 dark:border-gray-700' : ''
                        }`}
                        aria-sort={ariaSort(sort, s.key)}
                      >
                        <SortButton sortKey={s.key} sort={sort} onSort={handleSort} align="end">
                          <div className="flex items-start justify-end gap-1.5">
                            <span className="mt-[0.3em] w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: s.color }}></span>
                            <span className="line-clamp-3 font-semibold text-gray-700 dark:text-gray-200" title={s.columnLabel ?? s.name}>{s.columnLabel ?? s.name}</span>
                          </div>
                          {s.unit && <div className="text-[11px] sm:text-xs font-normal text-gray-500 dark:text-gray-400 mt-0.5">({s.unit})</div>}
                        </SortButton>
                      </TableCell>
                    );
                  })}
                </TableRow>
              </>
            ) : (
              <TableRow>
                <TableCell
                  isHeader
                  className="sticky left-0 top-0 z-30 bg-gray-100 dark:bg-gray-800 px-4 py-3 font-bold text-gray-700 dark:text-gray-200 text-start text-xs sm:text-sm whitespace-nowrap min-w-[150px] sm:min-w-[170px] border-r border-gray-200 dark:border-gray-700 shadow-[2px_0_4px_rgba(0,0,0,0.06)]"
                  aria-sort={ariaSort(sort, TS_KEY)}
                >
                  <SortButton sortKey={TS_KEY} sort={sort} onSort={handleSort}>
                    {t('page.reports.table.header.timestamp')}
                  </SortButton>
                </TableCell>
                {allSensors.map((s) => (
                  <TableCell
                    key={s.key}
                    isHeader
                    className="px-3 py-2.5 bg-gray-500/10 dark:bg-gray-800 font-medium text-gray-600 dark:text-gray-300 text-end align-top text-xs sm:text-sm leading-snug whitespace-normal min-w-[96px] max-w-[150px]"
                    aria-sort={ariaSort(sort, s.key)}
                  >
                    <SortButton sortKey={s.key} sort={sort} onSort={handleSort} align="end">
                      <div className="flex items-start justify-end gap-1.5">
                        <span className="mt-[0.3em] w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: s.color }}></span>
                        <span className="line-clamp-3 font-bold text-xs sm:text-sm text-gray-800 dark:text-white/90" title={s.name}>{s.name}</span>
                      </div>
                      <div className="text-[11px] sm:text-xs font-normal text-gray-500 dark:text-gray-400 mt-0.5">
                        {s.groupName} {s.unit ? `(${s.unit})` : ''}
                      </div>
                    </SortButton>
                  </TableCell>
                ))}
              </TableRow>
            )}
          </TableHeader>

          {/* Table Body */}
          <TableBody className="divide-y divide-gray-100 dark:divide-gray-700">
            {rowIndexes.map((idx) => (
              <TableRow key={timestamps[idx] ?? idx} className="hover:bg-primary/10 dark:hover:bg-gray-800/60 transition-colors group">
                {/* Pinned Timestamp Column */}
                <TableCell className="sticky left-0 z-10 bg-white dark:bg-gray-900 group-hover:bg-gray-100 dark:group-hover:bg-gray-800/80 px-4 py-2.5 font-mono text-xs sm:text-sm font-medium text-gray-700 dark:text-gray-300 text-start whitespace-nowrap border-r border-gray-100 dark:border-gray-700 shadow-[2px_0_4px_rgba(0,0,0,0.04)]">
                  {dateUtils.formatCompactDateTime(timestamps[idx])}
                </TableCell>
                {allSensors.map((s, si) => {
                  const val = s.values[idx];
                  const hasVal = val !== null && val !== undefined && !isNaN(Number(val));
                  return (
                    <TableCell key={s.key} className={`px-3 py-2.5 font-mono text-xs sm:text-sm font-medium text-end whitespace-nowrap text-gray-800 dark:text-gray-200${groupBorder(si)}`}>
                      {hasVal ? Number(val).toFixed(s.decimal_places) : <span className="text-gray-300 dark:text-gray-600">-</span>}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>

          {/* Sticky Footer: MIN, MAX, AVG (Sticky Bottom, Labels Sticky Left) */}
          <tfoot className="sticky bottom-0 z-20 border-t-2 border-gray-200 dark:border-gray-700 shadow-md">
            {/* MIN Row */}
            <tr className="bg-amber-50/95 dark:bg-amber-950/90 backdrop-blur-[2px] border-b border-amber-100/50 dark:border-amber-900/30">
              <td className="sticky left-0 z-30 bg-amber-50 dark:bg-amber-950 px-4 py-2.5 font-bold text-amber-600 dark:text-amber-400 text-start text-xs sm:text-sm whitespace-nowrap border-r border-gray-200 dark:border-gray-700 shadow-[2px_0_4px_rgba(0,0,0,0.06)]">
                {t('page.reports.table.footer.min')}
              </td>
              {allSensors.map((s, i) => (
                <td key={i} className={`px-3 py-2.5 font-mono text-end whitespace-nowrap font-bold text-amber-600 dark:text-amber-400 text-xs sm:text-sm${groupBorder(i)}`}>
                  {!s.summary ? '' : s.statistics.min !== null ? s.statistics.min.toFixed(s.decimal_places) : '-'}
                </td>
              ))}
            </tr>

            {/* MAX Row */}
            <tr className="bg-rose-50/95 dark:bg-rose-950/90 backdrop-blur-[2px] border-b border-rose-100/50 dark:border-rose-900/30">
              <td className="sticky left-0 z-30 bg-rose-50 dark:bg-rose-950 px-4 py-2.5 font-bold text-rose-600 dark:text-rose-400 text-start text-xs sm:text-sm whitespace-nowrap border-r border-gray-200 dark:border-gray-700 shadow-[2px_0_4px_rgba(0,0,0,0.06)]">
                {t('page.reports.table.footer.max')}
              </td>
              {allSensors.map((s, i) => (
                <td key={i} className={`px-3 py-2.5 font-mono text-end whitespace-nowrap font-bold text-rose-600 dark:text-rose-400 text-xs sm:text-sm${groupBorder(i)}`}>
                  {!s.summary ? '' : s.statistics.max !== null ? s.statistics.max.toFixed(s.decimal_places) : '-'}
                </td>
              ))}
            </tr>

            {/* AVG Row */}
            <tr className="bg-blue-50/95 dark:bg-blue-950/90 backdrop-blur-[2px]">
              <td className="sticky left-0 z-30 bg-blue-50 dark:bg-blue-950 px-4 py-2.5 font-bold text-blue-600 dark:text-blue-400 text-start text-xs sm:text-sm whitespace-nowrap border-r border-gray-200 dark:border-gray-700 shadow-[2px_0_4px_rgba(0,0,0,0.06)]">
                {t('page.reports.table.footer.avg')}
              </td>
              {allSensors.map((s, i) => {
                const avgVal = s.statistics?.avg;
                const hasAvg = avgVal !== null && avgVal !== undefined && !isNaN(Number(avgVal));
                return (
                  <td key={i} className={`px-3 py-2.5 font-mono text-end whitespace-nowrap font-bold text-blue-600 dark:text-blue-400 text-xs sm:text-sm${groupBorder(i)}`}>
                    {!s.summary ? '' : hasAvg ? Number(avgVal).toFixed(s.decimal_places) : '-'}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        </Table>
      </div>

      {/* Divider before pagination */}
      <div className="border-t border-gray-100 dark:border-gray-700"></div>

      {/* Pagination Controls */}
      <Pagination
        filteredData={Array(totalCount > 0 ? totalCount : 1)}
        totalPages={totalPages}
        currentPage={currentPage}
        setCurrentPage={setCurrentPage}
        pagesLists={getPageNumbers(currentPage, totalPages)}
        rowsPerPage={rowsPerPage}
        setRowsPerPage={(val) => {
          setRowsPerPage(val);
          setCurrentPage(1);
        }}
        rowPerPageText={{
          display: t('page.reports.table.row_per_page.display'),
          row: t('page.reports.table.row_per_page.row'),
        }}
      />
    </div>
  );
});
ReportTable.displayName = 'ReportTable';

export default ReportTable;
