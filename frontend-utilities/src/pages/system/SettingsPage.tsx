import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Shield, Database, Headset, BellRing, Cpu } from 'lucide-react';
import { useSearchParams } from 'react-router';
import PageBreadcrumb from '@/components/common/navigation/PageBreadCrumb';
import PageMeta from '@/components/common/page/PageMeta';
import Badge from '@/components/ui/badge/Badge';
import { useBackupJobStore } from '@/store/backupJob';
import PermissionsSettingsPanel from '@/components/system/settings/PermissionsSettingsPanel';
import BackupSettingsPanel from '@/components/system/settings/BackupSettingsPanel';
import SupportTeamSettingsPanel from '@/components/system/settings/SupportTeamSettingsPanel';
import AlarmDisplaySettingsPanel from '@/components/system/settings/AlarmDisplaySettingsPanel';
import ModbusTemplatesSettingsPanel from '@/components/system/settings/ModbusTemplatesSettingsPanel';
import { useHasPermission } from '@/hooks/usePermission';
import { PermissionConfig } from '@/config/permission.config';

type SettingsTab = 'permissions' | 'backup' | 'support' | 'alarm' | 'modbus';
const TABS: SettingsTab[] = ['permissions', 'backup', 'support', 'alarm', 'modbus'];

export default function SettingsPage() {
  const { t } = useTranslation();
  // แท็บแสดงตามสิทธิ์: สิทธิ์การใช้งาน = permissions:read / edit, สำรองข้อมูล = system:backup_restore,
  // ทีม Support = support:create / edit / delete
  const canPermissions = useHasPermission(PermissionConfig.Modules.Settings.permissionsTab);
  const canBackup = useHasPermission(PermissionConfig.Modules.Settings.backupTab);
  const canSupport = useHasPermission(PermissionConfig.Modules.Settings.supportTab);
  // แท็บการแจ้งเตือน Alarm: ทุกคนที่เข้าหน้านี้ดูได้ (แก้ได้เมื่อมีสิทธิ์ alarm:display_settings — ตรวจในแผง)
  const canAlarm = true;
  // แท็บชุด register (Modbus): ดูได้เมื่อมีสิทธิ์ตั้งค่าการรับข้อมูลของระบบใดระบบหนึ่ง (แก้ได้เฉพาะระบบที่มีสิทธิ์ — ตรวจในแผง)
  const canModbus = useHasPermission(PermissionConfig.Modules.Settings.modbusTemplatesTab);
  // เปิดแท็บจากลิงก์ได้ (?tab=alarm จากหน้า Alarm รวม)
  const [params] = useSearchParams();
  const initialTab = params.get('tab') as SettingsTab | null;
  const [selectedTab, setActiveTab] = useState<SettingsTab>(initialTab && TABS.includes(initialTab) ? initialTab : 'permissions');
  const allowedTabs: SettingsTab[] = [
    ...(canPermissions ? (['permissions'] as const) : []),
    ...(canBackup ? (['backup'] as const) : []),
    ...(canSupport ? (['support'] as const) : []),
    ...(canAlarm ? (['alarm'] as const) : []),
    ...(canModbus ? (['modbus'] as const) : []),
  ];
  const activeTab: SettingsTab | null = allowedTabs.includes(selectedTab) ? selectedTab : allowedTabs[0] ?? null;

  const currentJob = useBackupJobStore((state) => state.currentJob);
  const initWs = useBackupJobStore((state) => state.initWs);

  useEffect(() => {
    const cleanup = initWs();
    return () => cleanup();
  }, [initWs]);

  const isRunning = currentJob?.status === 'running' || currentJob?.status === 'cancelling';
  const isCompleted = currentJob?.status === 'completed';

  return (
    <>
      <PageMeta title={t('page.settings.meta_title')} description={t('page.settings.meta_description')} />
      <PageBreadcrumb pageTitle={t('page.settings.title')} pageSubTitle={t('page.settings.subtitle')} />

      {/* Tabs Navigation */}
      <div className="flex border-b border-gray-200 dark:border-gray-700 mb-6 gap-2">
        {canPermissions && (
        <button
          onClick={() => setActiveTab('permissions')}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-all ${
            activeTab === 'permissions'
              ? 'border-brand-500 text-brand-500 dark:border-brand-400 dark:text-brand-400 font-semibold'
              : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'
          }`}
        >
          <Shield className="w-4 h-4" />
          {t('page.settings.tabs.permissions')}
        </button>
        )}

        {canBackup && (
        <button
          onClick={() => setActiveTab('backup')}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-all ${
            activeTab === 'backup'
              ? 'border-brand-500 text-brand-500 dark:border-brand-400 dark:text-brand-400 font-semibold'
              : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'
          }`}
        >
          <Database className="w-4 h-4" />
          <span>{t('page.settings.tabs.backup')}</span>
          {isRunning && (
            <Badge color="warning" size="sm" variant="solid" className="animate-pulse font-mono text-[10px] ml-1">
              {currentJob?.progress_percent || 0}%
            </Badge>
          )}
          {isCompleted && (
            <Badge color="success" size="sm" variant="solid" className="font-mono text-[10px] ml-1">
              ✓ 100%
            </Badge>
          )}
        </button>
        )}

        {canSupport && (
        <button
          onClick={() => setActiveTab('support')}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-all ${
            activeTab === 'support'
              ? 'border-brand-500 text-brand-500 dark:border-brand-400 dark:text-brand-400 font-semibold'
              : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'
          }`}
        >
          <Headset className="w-4 h-4" />
          {t('page.settings.tabs.support')}
        </button>
        )}

        {canAlarm && (
        <button
          onClick={() => setActiveTab('alarm')}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-all ${
            activeTab === 'alarm'
              ? 'border-brand-500 text-brand-500 dark:border-brand-400 dark:text-brand-400 font-semibold'
              : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'
          }`}
        >
          <BellRing className="w-4 h-4" />
          {t('page.settings.tabs.alarm')}
        </button>
        )}

        {canModbus && (
        <button
          onClick={() => setActiveTab('modbus')}
          className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-all ${
            activeTab === 'modbus'
              ? 'border-brand-500 text-brand-500 dark:border-brand-400 dark:text-brand-400 font-semibold'
              : 'border-transparent text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'
          }`}
        >
          <Cpu className="w-4 h-4" />
          {t('page.settings.tabs.modbus_templates')}
        </button>
        )}
      </div>

      {/* Tab Panels */}
      {activeTab === 'permissions' && canPermissions && <PermissionsSettingsPanel />}
      {activeTab === 'backup' && canBackup && <BackupSettingsPanel />}
      {activeTab === 'support' && canSupport && <SupportTeamSettingsPanel />}
      {activeTab === 'alarm' && canAlarm && <AlarmDisplaySettingsPanel />}
      {activeTab === 'modbus' && canModbus && <ModbusTemplatesSettingsPanel />}
      {activeTab === null && (
        <div className="rounded-xl border border-dashed border-gray-300 p-8 text-center text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
          {t('permission_guard.message')}
        </div>
      )}
    </>
  );
}
