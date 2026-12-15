import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Factory, Pencil, Plus, RadioTower, Trash2 } from 'lucide-react';
import PageMeta from '@/components/common/page/PageMeta';
import PageHero from '@/components/common/page/PageHero';
import Button from '@/components/ui/button/Button';
import { toneBadgeCls, type Tone } from '@/components/common/widgets/StatusWidgets';
import PointEditorModal from '@/components/points/PointEditorModal';
import useSwalAlert from '@/hooks/useSwalAlert';
import { usePoints, usePointsLatest } from '@/hooks/usePoints';
import { usePointsStore } from '@/store/points';
import { isConnected, pointLocation, pointName, sourceOf } from '@/lib/points/model';
import type { PointConfig, PointDomain } from '@/types/point.types';
import { useHasPermission } from '@/hooks/usePermission';

/**
 * หน้า "ตั้งค่าการรับข้อมูล" ของระบบไฟฟ้า / บำบัดน้ำเสีย / Boiler / โซลาร์เซลล์ — ตารางทุกจุด (ข้อมูลจากฐานข้อมูล) + เพิ่ม / แก้ / ลบ (admin)
 * แหล่งข้อมูลต่อจุด: MQTT (broker + topic) หรือ Modbus TCP (IP:port + register)
 * สถานะ = ค่าล่าสุดที่ backend รับได้ (ไม่มี topic / IP = ยังไม่เชื่อมต่อ)
 */
export default function PointsMqttSettings({ domain, detailPath }: { domain: PointDomain; detailPath: (id: string) => string }) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const swal = useSwalAlert();
  const canEdit = useHasPermission(`${domain}:settings`);
  const { points, loaded, error } = usePoints(domain);
  const latest = usePointsLatest(domain);
  const remove = usePointsStore((s) => s.remove);
  const restoreBuiltins = usePointsStore((s) => s.restoreBuiltins);
  const [restoring, setRestoring] = useState(false);

  const onRestore = async () => {
    const res = await swal.confirm({ title: t(`points.builtins.confirm_title_${domain}`), message: t('points.builtins.confirm') });
    if (!res.isConfirmed) return;
    setRestoring(true);
    try {
      const added = await restoreBuiltins(domain);
      swal.Toast({ message: added.length ? t('points.builtins.added', { n: added.length }) : t('points.builtins.none') });
    } catch (e) {
      console.error('[points] restore builtins failed:', e);
      swal.error({ message: t('points.error.save_failed') });
    } finally {
      setRestoring(false);
    }
  };
  const [editing, setEditing] = useState<PointConfig | null | undefined>(undefined);

  const status = (p: PointConfig): { tone: Tone; label: string } => {
    if (!isConnected(p)) return { tone: 'idle', label: t('points.status.not_connected') };
    const l = latest[p.id];
    if (!l?.at) return { tone: 'warn', label: t('points.status.no_data') };
    return l.stale ? { tone: 'error', label: t('points.status.stale') } : { tone: 'ok', label: t('points.status.online') };
  };

  const onDelete = async (p: PointConfig) => {
    const res = await swal.confirm({ title: t('points.confirm.delete_title'), message: t('points.confirm.delete', { name: p.name }) });
    if (!res.isConfirmed) return;
    try {
      await remove(domain, p.id);
    } catch (e) {
      console.error('[points] delete failed:', e);
      swal.error({ message: t('points.error.delete_failed') });
    }
  };

  const ordered = domain === 'wastewater' ? [...points].sort((a, b) => (a.stage || 99) - (b.stage || 99)) : points;

  return (
    <div className="space-y-6 pb-12">
      <PageMeta title={t(`points.settings.title_${domain}`)} description={t(`points.settings.subtitle_${domain}`)} />
      <PageHero
        icon={<RadioTower className="h-5 w-5" />}
        gradientCls={
          {
            electrical: 'from-amber-400 to-brand-500',
            wastewater: 'from-teal-500 to-brand-500',
            boiler: 'from-orange-500 to-brand-500',
            solar: 'from-yellow-400 to-brand-500',
            chiller: 'from-cyan-500 to-brand-500',
          }[domain]
        }
        title={t(`points.settings.title_${domain}`)}
        subtitle={t(`points.settings.subtitle_${domain}`)}
        actions={
          canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={{ light: 'neutral-soft', dark: 'neutral-soft-outline' }}
                startIcon={<Factory className="h-4 w-4" />}
                onClick={onRestore}
                disabled={restoring}
              >
                {t('points.builtins.btn')}
              </Button>
              <Button variant="primary" startIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing(null)}>
                {t(`points.add_${domain}`)}
              </Button>
            </div>
          )
        }
      />

      {!canEdit && (
        <p className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-2.5 text-sm text-gray-600 dark:border-gray-800 dark:bg-white/[0.03] dark:text-gray-400">
          {t('points.settings.read_only')}
        </p>
      )}
      {error && (
        <p className="rounded-lg border border-red-300 bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:border-red-800 dark:bg-red-500/10 dark:text-red-400">
          {t('points.error.load_failed')}
        </p>
      )}

      <div className="overflow-x-auto custom-scrollbar rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-white/[0.03]">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs font-semibold text-gray-500 dark:border-gray-700 dark:bg-white/[0.02] dark:text-gray-400">
            <tr>
              {domain === 'wastewater' && <th className="px-4 py-3">{t('points.stage')}</th>}
              <th className="px-4 py-3">{t('points.col.name')}</th>
              <th className="px-4 py-3">{t('points.type')}</th>
              <th className="px-4 py-3">{t('points.settings.source')}</th>
              <th className="px-4 py-3">{t('points.settings.address')}</th>
              <th className="px-4 py-3 text-center">{t('points.settings.fields_on')}</th>
              <th className="px-4 py-3">{t('points.settings.status')}</th>
              <th className="px-4 py-3">{t('water_supply.last_updated')}</th>
              {canEdit && <th className="px-4 py-3 text-right" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
            {!loaded && !error && (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-gray-400">
                  {t('points.loading')}
                </td>
              </tr>
            )}
            {loaded && ordered.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-gray-400">
                  {t('points.empty')}
                </td>
              </tr>
            )}
            {ordered.map((p) => {
              const st = status(p);
              const at = latest[p.id]?.at;
              const on = p.fields.filter((f) => f.enabled).length;
              return (
                <tr key={p.id} className="hover:bg-gray-50/60 dark:hover:bg-white/[0.02]">
                  {domain === 'wastewater' && <td className="px-4 py-3 tabular-nums text-gray-500">{p.stage || '—'}</td>}
                  <td className="px-4 py-3">
                    <Link
                      to={detailPath(p.id)}
                      className="font-semibold text-gray-900 hover:text-brand-600 dark:text-white dark:hover:text-brand-400"
                    >
                      {pointName(p, isEn)}
                    </Link>
                    <div className="text-xs text-gray-500 dark:text-gray-400">
                      <span className="font-mono">{p.id}</span>
                      {pointLocation(p, isEn) && ` · ${pointLocation(p, isEn)}`}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-600 dark:text-gray-300">
                    {t(`points.type_${domain}.${p.type}`)}
                    {domain === 'electrical' && p.ratingKva > 0 && <div className="text-xs text-gray-400">{p.ratingKva.toLocaleString()} kVA</div>}
                  </td>
                  {sourceOf(p) === 'modbus' ? (
                    <>
                      <td className="px-4 py-3">
                        <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">
                          Modbus TCP
                        </span>
                        <div className="mt-1 text-xs text-gray-400">{t('points.settings.poll_every', { n: p.modbus?.pollSec ?? 10 })}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-gray-700 dark:text-gray-200">
                        {p.modbus?.host ? `${p.modbus.host}:${p.modbus.port}` : <span className="font-sans text-gray-400">—</span>}
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="px-4 py-3">
                        <span className="rounded-md bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-700 dark:bg-sky-500/10 dark:text-sky-300">
                          MQTT
                        </span>
                        <div className="mt-1 font-mono text-xs text-gray-500 dark:text-gray-400">
                          {p.broker ? p.broker.url : <span className="font-sans text-gray-400">{t('points.default_broker')}</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-gray-700 dark:text-gray-200">
                        {p.topic || <span className="font-sans text-gray-400">—</span>}
                      </td>
                    </>
                  )}
                  <td className="px-4 py-3 text-center tabular-nums text-gray-600 dark:text-gray-300">
                    {on} / {p.fields.length}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${toneBadgeCls[st.tone]}`}>{st.label}</span>
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums text-gray-500">{at ? new Date(at).toLocaleString() : '—'}</td>
                  {canEdit && (
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setEditing(p)}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-sky-600 hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-500/10"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        {t('points.edit')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(p)}
                        className="ml-1 inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {t('points.delete')}
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editing !== undefined && <PointEditorModal domain={domain} point={editing} onClose={() => setEditing(undefined)} />}
    </div>
  );
}
