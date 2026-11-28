import { useEffect, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Lock } from 'lucide-react';
import PageMeta from '@/components/common/page/PageMeta';
import BackNav from '@/components/common/navigation/BackNav';
import WaterSystemSettings from '@/components/water-supply/water-system/WaterSystemSettings';
import { useFeeds, useNow } from '@/hooks/useWaterSystemTopics';
import { useWaterSystems } from '@/store/waterSystems';
import { URL } from '@/api';
import { feedKey } from '@/lib/waterSystems/mqttTopics';
import { evaluateSystem, scanPayload } from '@/lib/waterSystems/model';
import { waterSystemPath } from '@/lib/waterSystems/paths';
import { useHasPermission } from '@/hooks/usePermission';

const card = 'rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03]';

/**
 * ตั้งค่าระบบ (ถัง / บ่อเก็บน้ำ) — route: URL.WATER_SYSTEM_SETTINGS_ROUTE (/water-supply/systems/:systemId/settings)
 * แสดงเฉพาะแผงตั้งค่า (admin) ; บันทึก / ยกเลิก → กลับหน้าของระบบ
 */
export default function WaterSystemSettingsPage() {
  const { systemId = '' } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const isAdmin = useHasPermission('water:settings');
  const { loaded, error: loadError, systems, load } = useWaterSystems();
  useEffect(() => {
    load().catch((e) => console.error('[water-systems] load failed:', e));
  }, [load]);

  const cfg = systems.find((s) => s.id === systemId);
  // ข้อความล่าสุดของระบบนี้ → ตัวเลือกตำแหน่งของข้อมูล + ค่าระดับสำหรับตัวอย่าง 3 มิติ
  const feed = useMemo(() => ({ broker: cfg?.broker ?? null, topic: cfg?.topic ?? '', systemId: cfg?.id }), [cfg?.broker, cfg?.topic, cfg?.id]);
  const snap = useFeeds(isAdmin && feed.topic ? [feed] : [])[feedKey(feed)];
  const now = useNow();
  const points = useMemo(() => scanPayload(snap?.raw), [snap?.raw]);

  if (!isAdmin) {
    return (
      <div className={`${card} mx-auto mt-10 max-w-lg text-center`}>
        <PageMeta title={t('water_systems.settings.title')} description="water system settings" />
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-error-50 text-error-600 dark:bg-error-500/10">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-bold text-gray-900 dark:text-white">{t('water_supply.control.administrators_only')}</h1>
      </div>
    );
  }

  if (!cfg) {
    return (
      <div className="space-y-6 pb-12">
        <BackNav to={URL.WATER_SUPPLY_DASHBOARD} label={t('water_supply.overview.back_to_overview')} />
        {!loaded && loadError && <div className={`${card} text-center text-sm font-semibold text-red-600`}>{t('water_systems.error.load_failed')}</div>}
        {loaded && <div className={`${card} text-center text-sm text-gray-600 dark:text-gray-300`}>{t('water_systems.not_exist')}</div>}
      </div>
    );
  }

  const levelRaw = evaluateSystem(cfg, snap, now).reading?.levelRaw ?? null;
  const back = () => navigate(waterSystemPath(cfg.id));

  return (
    <div className="space-y-4 pb-12">
      <PageMeta title={`${t('water_systems.settings.title')} · ${cfg.name}`} description="water system settings" />
      <BackNav
        to={waterSystemPath(cfg.id)}
        label={t('water_systems.settings.back_to_system')}
        crumbs={[{ label: t('navbar.water_supply_dashboard'), to: URL.WATER_SUPPLY_DASHBOARD }, { label: cfg.name, to: waterSystemPath(cfg.id) }, { label: t('water_systems.settings.title') }]}
      />
      {/* key = เวลาที่บันทึกล่าสุด → เริ่มจากค่าที่บันทึกแล้วเสมอ */}
      <WaterSystemSettings key={cfg.updatedAt} system={cfg} points={points} levelRaw={levelRaw} onClose={back} />
    </div>
  );
}
