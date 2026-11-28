import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { Gauge, Pencil, Plus, RadioTower, Trash2 } from 'lucide-react';
import PageMeta from '@/components/common/page/PageMeta';
import PageHero from '@/components/common/page/PageHero';
import Button from '@/components/ui/button/Button';
import { toneBadgeCls, type Tone } from '@/components/common/widgets/StatusWidgets';
import WaterSystemConnectModal from '@/components/water-supply/water-system/WaterSystemConnectModal';
import useSwalAlert from '@/hooks/useSwalAlert';
import { usePointsLatest } from '@/hooks/usePoints';
import { URL } from '@/api';
import { WATER_SUPPLY_SYSTEM_ID } from '@/api/utilities/utilitiesApi';
import { useWaterSystems } from '@/store/waterSystems';
import { useWaterSupplySource } from '@/lib/waterSupply/source';
import { isMeterKind, sensorKeysFor } from '@/lib/waterSystems/model';
import { waterSystemPath, waterSystemSettingsPath } from '@/lib/waterSystems/paths';
import type { WaterSystemConfig, WaterSystemKind } from '@/types/waterSystem.types';
import { useHasPermission } from '@/hooks/usePermission';

const KIND_ORDER: Record<WaterSystemKind, number> = { tank: 0, pond: 1, meter: 2 };

/**
 * ระบบประปาและปั๊มน้ำ → ตั้งค่า MQTT — ตารางทุกระบบ (แบบเดียวกับหน้าตั้งค่า MQTT ระบบไฟฟ้า)
 * แถวแรก = บ่อน้ำประปาโรงงาน + ระบบปั๊ม (ระบบหลัก ตั้งค่าที่หน้าคอนโทรลเลอร์) ; ที่เหลือ = ถัง / บ่อเก็บน้ำ / มิเตอร์น้ำ (เพิ่ม / แก้ / ลบ)
 * สถานะ = ค่าล่าสุดที่ backend รับได้ (ไม่มี topic = ยังไม่เชื่อมต่อ)
 */
export default function WaterSupplyMqttPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const swal = useSwalAlert();
  const canEdit = useHasPermission('water:settings');
  const src = useWaterSupplySource();
  const latest = usePointsLatest('water');
  const systems = useWaterSystems((s) => s.systems);
  const loaded = useWaterSystems((s) => s.loaded);
  const error = useWaterSystems((s) => s.error);
  const load = useWaterSystems((s) => s.load);
  const remove = useWaterSystems((s) => s.remove);
  const [adding, setAdding] = useState<WaterSystemKind | null>(null);

  useEffect(() => {
    load().catch((e) => console.error('[water-systems] load failed:', e));
  }, [load]);

  const status = (id: string, topic: string): { tone: Tone; label: string } => {
    if (!topic) return { tone: 'idle', label: t('points.status.not_connected') };
    const l = latest[id];
    if (!l?.at) return { tone: 'warn', label: t('points.status.no_data') };
    return l.stale ? { tone: 'error', label: t('points.status.stale') } : { tone: 'ok', label: t('points.status.online') };
  };

  const onDelete = async (s: WaterSystemConfig) => {
    const res = await swal.confirm({ title: t('water_systems.confirm.delete_title'), message: t('water_systems.confirm.delete', { name: s.name }) });
    if (!res.isConfirmed) return;
    try {
      await remove(s.id);
    } catch (e) {
      console.error('[water-systems] delete failed:', e);
      swal.error({ message: t('water_systems.error.delete_failed') });
    }
  };

  const ordered = [...systems].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name, 'th'));
  const lastAt = (id: string) => latest[id]?.at;
  const fmtAt = (at: string | null | undefined) => (at ? new Date(at).toLocaleString() : '—');
  const mainSt = status(WATER_SUPPLY_SYSTEM_ID, src.topic);

  const editBtn = 'inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-sky-600 hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-500/10';
  const brokerCell = (url: string | null) =>
    url ? <span className="font-mono">{url}</span> : <span className="font-sans text-gray-400">{t('points.default_broker')}</span>;

  return (
    <div className="space-y-6 pb-12">
      <PageMeta title={t('water_supply_mqtt_page.title')} description={t('water_supply_mqtt_page.subtitle')} />
      <PageHero
        icon={<RadioTower className="h-5 w-5" />}
        gradientCls="from-sky-500 to-brand-500"
        title={t('water_supply_mqtt_page.title')}
        subtitle={t('water_supply_mqtt_page.subtitle')}
        actions={
          canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant={{ light: 'neutral-soft', dark: 'neutral-soft-outline' }} startIcon={<Gauge className="h-4 w-4" />} onClick={() => setAdding('meter')}>
                {t('water_systems.meter.add_btn')}
              </Button>
              <Button variant="primary" startIcon={<Plus className="h-4 w-4" />} onClick={() => setAdding('tank')}>
                {t('water_systems.add_btn')}
              </Button>
            </div>
          )
        }
      />

      {!canEdit && <p className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-2.5 text-sm text-gray-600 dark:border-gray-800 dark:bg-white/[0.03] dark:text-gray-400">{t('points.settings.read_only')}</p>}
      {error && <p className="rounded-lg border border-red-300 bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:border-red-800 dark:bg-red-500/10 dark:text-red-400">{t('water_systems.error.load_failed')}</p>}

      <div className="overflow-x-auto custom-scrollbar rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-white/[0.03]">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs font-semibold text-gray-500 dark:border-gray-700 dark:bg-white/[0.02] dark:text-gray-400">
            <tr>
              <th className="px-4 py-3">{t('points.col.name')}</th>
              <th className="px-4 py-3">{t('points.type')}</th>
              <th className="px-4 py-3">MQTT Broker</th>
              <th className="px-4 py-3">{t('water_systems.topic')}</th>
              <th className="px-4 py-3 text-center">{t('points.settings.fields_on')}</th>
              <th className="px-4 py-3">{t('points.settings.status')}</th>
              <th className="px-4 py-3">{t('water_supply.last_updated')}</th>
              {canEdit && <th className="px-4 py-3 text-right" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
            {/* ระบบหลัก: บ่อน้ำประปาโรงงาน + ระบบปั๊ม */}
            <tr className="bg-sky-50/40 hover:bg-sky-50/70 dark:bg-sky-500/[0.03] dark:hover:bg-sky-500/[0.06]">
              <td className="px-4 py-3">
                <Link to={URL.WATER_SUPPLY_DETAILS} className="font-semibold text-gray-900 hover:text-brand-600 dark:text-white dark:hover:text-brand-400">
                  {t('water_supply_mqtt_page.main_name')}
                </Link>
                <div className="text-xs text-gray-500 dark:text-gray-400">{t('water_supply_mqtt_page.main_fixed')}</div>
              </td>
              <td className="px-4 py-3 text-gray-600 dark:text-gray-300">{t('water_supply_mqtt_page.main_kind')}</td>
              <td className="px-4 py-3 text-xs text-gray-600 dark:text-gray-300">{brokerCell(src.customBroker ? src.brokerUrl : null)}</td>
              <td className="px-4 py-3 font-mono text-xs text-gray-700 dark:text-gray-200">{src.topic || <span className="font-sans text-gray-400">—</span>}</td>
              <td className="px-4 py-3 text-center text-xs text-gray-500 dark:text-gray-400">{t('water_supply_mqtt_page.main_fields')}</td>
              <td className="px-4 py-3">
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${toneBadgeCls[mainSt.tone]}`}>{mainSt.label}</span>
              </td>
              <td className="px-4 py-3 text-xs tabular-nums text-gray-500">{fmtAt(lastAt(WATER_SUPPLY_SYSTEM_ID))}</td>
              {canEdit && (
                <td className="whitespace-nowrap px-4 py-3 text-right">
                  <Link to={URL.WATER_SUPPLY_SETTINGS} className={editBtn}>
                    <Pencil className="h-3.5 w-3.5" />
                    {t('points.edit')}
                  </Link>
                </td>
              )}
            </tr>

            {!loaded && !error && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-gray-400">
                  {t('points.loading')}
                </td>
              </tr>
            )}
            {ordered.map((s) => {
              const st = status(s.id, s.topic);
              const keys = sensorKeysFor(s.kind);
              const on = keys.filter((k) => s.sensors[k]?.enabled).length;
              return (
                <tr key={s.id} className="hover:bg-gray-50/60 dark:hover:bg-white/[0.02]">
                  <td className="px-4 py-3">
                    <Link to={waterSystemPath(s.id)} className="font-semibold text-gray-900 hover:text-brand-600 dark:text-white dark:hover:text-brand-400">
                      {s.name}
                    </Link>
                    <div className="text-xs text-gray-500 dark:text-gray-400">
                      <span className="font-mono">{s.id}</span>
                      {s.location && ` · ${s.location}`}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-600 dark:text-gray-300">
                    {t(`water_systems.kind.${s.kind}.name`)}
                    {!isMeterKind(s.kind) && (
                      <div className="text-xs text-gray-400">
                        {t('water_supply_mqtt_page.tanks', { n: s.tanks.length, unit: t(`water_systems.kind.${s.kind}.unit`) })}
                        {s.pumps.length > 0 && ` · ${t('water_supply_mqtt_page.pumps', { n: s.pumps.length })}`}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-600 dark:text-gray-300">{brokerCell(s.broker?.url || null)}</td>
                  <td className="px-4 py-3 font-mono text-xs text-gray-700 dark:text-gray-200">{s.topic || <span className="font-sans text-gray-400">—</span>}</td>
                  <td className="px-4 py-3 text-center tabular-nums text-gray-600 dark:text-gray-300">
                    {on} / {keys.length}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${toneBadgeCls[st.tone]}`}>{st.label}</span>
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums text-gray-500">{fmtAt(lastAt(s.id))}</td>
                  {canEdit && (
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <Link to={waterSystemSettingsPath(s.id)} className={editBtn}>
                        <Pencil className="h-3.5 w-3.5" />
                        {t('points.edit')}
                      </Link>
                      <button type="button" onClick={() => onDelete(s)} className="ml-1 inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10">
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

      {adding && <WaterSystemConnectModal initialKind={adding} onClose={() => setAdding(null)} onCreated={(sys) => navigate(waterSystemSettingsPath(sys.id))} />}
    </div>
  );
}
