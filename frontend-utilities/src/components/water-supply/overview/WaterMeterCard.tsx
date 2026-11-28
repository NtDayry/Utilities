import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarDays, CalendarRange, Clock, Gauge, Waves } from 'lucide-react';
import { DetailsLink, StatusCard } from '@/components/common/widgets/StatusWidgets';
import { SITE_STATUS_TONE, SourceChip, useSiteStatusLabel, type SiteSource, type SiteStatus } from '@/components/water-supply/overview/TankSiteWidgets';
import { fmtNum as fmt } from '@/utils/format';
import { SYSTEM_ACCENT } from '@/lib/systemAccent';

/** ค่า 1 ช่องของมิเตอร์ (null = ยังไม่มีค่า / undefined = ไม่ได้เปิดใช้ → ไม่แสดงช่องนี้) */
export interface MeterValue {
  value: number | null | undefined;
  unit: string;
}

/**
 * การ์ดมิเตอร์น้ำในหน้าภาพรวมระบบน้ำ — รูปแบบเดียวกับ TankSiteCard (StatusCard + แหล่งข้อมูล + เวลาอัปเดต)
 * แสดงอัตราการไหลเป็นค่าหลัก และยอดสะสม / วันนี้ / เดือนนี้ เฉพาะค่าที่เปิดใช้
 */
export function WaterMeterCard({
  name,
  location,
  status,
  flow,
  total,
  today,
  month,
  updatedAt,
  detailPath,
  source,
}: {
  name: string;
  location: string;
  status: SiteStatus;
  flow: MeterValue;
  total: MeterValue;
  today: MeterValue;
  month: MeterValue;
  updatedAt: number | null;
  detailPath: string;
  source?: SiteSource;
}) {
  const { t } = useTranslation();
  const statusLabel = useSiteStatusLabel();
  const noData = status === 'no-sensor' || status === 'connecting';
  const offline = status === 'offline';
  const flowing = !offline && (flow.value ?? 0) > 0;

  const cells: { key: string; icon: ReactNode; label: string; v: MeterValue }[] = [
    { key: 'total', icon: <Gauge className="h-3.5 w-3.5" />, label: t('water_systems.meter.total'), v: total },
    { key: 'today', icon: <CalendarDays className="h-3.5 w-3.5" />, label: t('water_systems.meter.today'), v: today },
    { key: 'month', icon: <CalendarRange className="h-3.5 w-3.5" />, label: t('water_systems.meter.month'), v: month },
  ].filter((c) => c.v.value !== undefined);

  return (
    <StatusCard
      className="mt-5"
      frameCls="border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03]"
      icon={<Gauge className="h-4.5 w-4.5" />}
      iconCls={SYSTEM_ACCENT.water_supply.tile}
      title={name}
      subtitle={location}
      status={{ tone: SITE_STATUS_TONE[status], label: statusLabel(status) }}
      footerCls="mt-auto flex items-end justify-between gap-2 border-t border-gray-100 pt-4 dark:border-gray-700"
      footer={
        <>
          <div className="flex min-w-0 flex-col items-start gap-1.5">
            <SourceChip source={source ?? { label: t('water_supply.overview.no_data_source'), state: 'none' }} />
            <span className="flex items-center gap-1 text-[11px] text-gray-400 dark:text-gray-500">
              <Clock className="h-3 w-3" />
              {t('water_supply.last_updated')}: {updatedAt ? new Date(updatedAt).toLocaleTimeString() : '—'}
            </span>
          </div>
          <DetailsLink to={detailPath} />
        </>
      }
    >
      {/* อัตราการไหล (ค่าหลัก) */}
      {flow.value !== undefined && (
        <div className="mt-4 flex items-center gap-3">
          <div
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 ${
              flowing ? 'border-cyan-400 bg-cyan-50 text-cyan-600 dark:border-cyan-600 dark:bg-cyan-500/10 dark:text-cyan-300' : 'border-gray-200 bg-gray-50 text-gray-400 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-500'
            }`}
          >
            <Waves className={`h-5 w-5 ${flowing ? 'animate-pulse' : ''}`} />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] text-gray-500 dark:text-gray-400">{t('water_systems.meter.flow')}</div>
            <div className={`text-3xl font-black tabular-nums tracking-tight ${noData ? 'text-gray-300 dark:text-gray-600' : offline ? 'text-gray-400' : 'text-gray-900 dark:text-white'}`}>
              {fmt(flow.value, 2)}
              <span className="ml-1 text-sm font-semibold text-gray-400">{flow.unit}</span>
            </div>
            {flow.value !== null && !offline && (
              <div className={`text-[11px] font-semibold ${flowing ? 'text-cyan-600 dark:text-cyan-400' : 'text-gray-400'}`}>
                {flowing ? t('water_systems.meter.flowing') : t('water_systems.meter.no_flow')}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ยอดสะสม / วันนี้ / เดือนนี้ — เฉพาะที่เปิดใช้ */}
      {cells.length > 0 && (
        <div className={`mt-4 grid gap-2 ${cells.length === 1 ? 'grid-cols-1' : cells.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
          {cells.map((c) => (
            <div key={c.key} className="min-w-0 rounded-lg bg-gray-50 px-2.5 py-2 dark:bg-white/[0.03]">
              <div className="flex items-center gap-1 truncate text-[11px] text-gray-500 dark:text-gray-400">
                {c.icon}
                {c.label}
              </div>
              <div className={`truncate text-sm font-bold tabular-nums ${offline ? 'text-gray-400' : 'text-gray-800 dark:text-gray-100'}`}>
                {fmt(c.v.value, c.key === 'total' ? 1 : 2)}
                <span className="ml-1 text-[11px] font-medium text-gray-400">{c.v.unit}</span>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="min-h-4 flex-1" />
    </StatusCard>
  );
}
