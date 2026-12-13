import { useTranslation } from 'react-i18next';
import { Network } from 'lucide-react';
import { Toggle } from '@/components/common/utility-alarms/shared';
import { atsConnValid, type GenConn } from '@/lib/points/generatorConn';
import type { PointConfig } from '@/types/point.types';

/**
 * ส่วน "ATS ที่จับคู่" ในหน้าตั้งค่าละเอียดของเครื่องปั่นไฟ — ATS อยู่คนละที่ ใช้ IP / Slave ID ของตัวเอง
 * บันทึกพร้อมกับเครื่องปั่นไฟ (ยังไม่มีจุด ATS = เปิดสวิตช์แล้วบันทึกเพื่อสร้าง)
 */
export default function PairedAtsSection({ ats, value, onChange, tried }: { ats: PointConfig | null; value: GenConn; onChange: (c: GenConn) => void; tried: boolean }) {
  const { t } = useTranslation();
  const c = value;
  const set = (p: Partial<GenConn>) => onChange({ ...c, ...p });
  const bad = tried && !atsConnValid(c);
  const input =
    'h-10 w-full rounded-lg border border-gray-300 bg-white px-3 font-mono text-sm text-gray-800 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-500/20 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90';
  const label = 'mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-400';
  return (
    <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50/50 p-4 dark:border-sky-900 dark:bg-sky-500/5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500 text-white">
            <Network className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold text-gray-900 dark:text-white">{t('generator_page.settings.paired_title')}</div>
            <div className="text-xs text-gray-500 dark:text-gray-400">
              {ats ? `${ats.name || ats.id}${ats.modbus?.host ? ` · ${ats.modbus.host}:${ats.modbus.port}` : ''}` : t('generator_page.settings.paired_none')}
            </div>
          </div>
        </div>
        {!ats && (
          <label className="flex items-center gap-2 text-xs font-semibold text-gray-600 dark:text-gray-300">
            {t('generator_page.settings.add_ats')}
            <Toggle checked={c.enabled} onChange={(v) => set({ enabled: v })} />
          </label>
        )}
      </div>
      <div className="mt-3 grid grid-cols-6 gap-3">
        <div className="col-span-6 sm:col-span-3">
          <label className={label}>{t('generator_page.settings.host')}</label>
          <input className={`${input} ${bad ? '!border-error-400' : ''}`} placeholder="192.168.1.60" value={c.host} disabled={!c.enabled} onChange={(e) => set({ host: e.target.value })} />
          {bad && <p className="mt-1 text-xs text-error-600">{t('generator_page.settings.host_required')}</p>}
        </div>
        <div className="col-span-3 sm:col-span-1">
          <label className={label}>Port</label>
          <input className={input} type="number" min={1} max={65535} value={c.port} disabled={!c.enabled} onChange={(e) => set({ port: Math.min(65535, Math.max(1, Number(e.target.value) || 502)) })} />
        </div>
        <div className="col-span-3 sm:col-span-2">
          <label className={label}>{t('generator_page.settings.unit')}</label>
          <input className={input} type="number" min={0} max={255} value={c.unit} disabled={!c.enabled} onChange={(e) => set({ unit: Math.min(255, Math.max(0, Number(e.target.value) || 0)) })} />
        </div>
      </div>
      <p className="mt-2 text-[11px] text-gray-500 dark:text-gray-400">{t('generator_page.settings.paired_hint')}</p>
    </div>
  );
}
