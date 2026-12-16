import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router';
import { lazy, Suspense, useEffect } from 'react';
import { api, API_URL } from '@/api';
import Login from '@/pages/auth/LoginPage';
import Register from '@/pages/auth/RegisterPage';
import NotFound from '@/pages/other/NotFoundPage';
import RouteFallback from '@/components/common/loading/RouteFallback';

import { ScrollToTop } from '@/components/common/navigation/ScrollToTop';
import { URL } from './api';
import { useAuthStore } from '@/store/auth';

import { PermissionConfig, setServerPermissions } from './config/permission.config';
import { PermissionGuard } from '@/hooks/usePermission';
import { isServerUnavailable } from '@/lib/connectionHealth';
// โหลดเมื่อ login แล้วเท่านั้น (ไม่ต้องอยู่ในไฟล์หลักของหน้า Login)
const syncSharedSettings = () => import('@/lib/sharedSettings').then((m) => m.syncSharedSettings());

// หน้าอื่นทั้งหมดโหลดแบบ lazy (แยกไฟล์) → หน้า Login/Register ไม่ต้องโหลดโค้ดทั้งระบบ (three.js, charts ฯลฯ)
const Logout = lazy(() => import('@/pages/auth/LogoutPage'));
const UserProfiles = lazy(() => import('@/pages/account/UserProfilePage'));
const AuditLogsPage = lazy(() => import('@/pages/system/AuditLogsPage'));
const Home = lazy(() => import('@/pages/purified-water/PurifiedWaterDashboardPage'));
const SystemMonitorPage = lazy(() => import('@/pages/system/SystemMonitorPage'));
const SettingsPage = lazy(() => import('@/pages/system/SettingsPage'));
const SettingsDevicesPage = lazy(() => import('@/pages/purified-water/PurifiedWaterSettingsPage'));
const UsersManagementPage = lazy(() => import('@/pages/system/UsersManagementPage'));
const Support = lazy(() => import('@/pages/other/SupportPage'));
const AppLayout = lazy(() => import('./layout/AppLayout'));
const Reports = lazy(() => import('@/pages/purified-water/PurifiedWaterReportsPage'));
const AlarmReportsPage = lazy(() => import('@/pages/purified-water/PurifiedWaterAlarmsPage'));
const AlarmCenterPage = lazy(() => import('@/pages/alarms/AlarmCenterPage'));
const BackupRestorePage = lazy(() => import('@/pages/system/BackupRestorePage'));
const WaterSupplyDashboard = lazy(() => import('@/pages/water-supply/WaterSupplyDashboardPage'));
const WaterSupplyReports = lazy(() => import('@/pages/water-supply/WaterSupplyReportsPage'));
const WaterSupplyDetails = lazy(() => import('@/pages/water-supply/PumpStationPage'));
const WaterTankDetail = lazy(() => import('@/pages/water-supply/WaterTankDetailPage'));
const WaterSupplyControl = lazy(() => import('@/pages/water-supply/WaterSupplyControlPage'));
const ElectricalPointDetail = lazy(() => import('@/pages/electrical/ElectricalPointDetailPage'));
const ElectricalDashboard = lazy(() => import('@/pages/electrical/ElectricalDashboardPage'));
const GeneratorSystemPage = lazy(() => import('@/pages/generator/GeneratorSystemPage'));
const ChillerSystemPage = lazy(() => import('@/pages/chiller/ChillerSystemPage'));
const ChillerReportsPage = lazy(() => import('@/pages/chiller/ChillerReportsPage'));
const ChillerMqttPage = lazy(() => import('@/pages/chiller/ChillerMqttPage'));
const ElectricalReports = lazy(() => import('@/pages/electrical/ElectricalReportsPage'));
const WastewaterDashboard = lazy(() => import('@/pages/wastewater/WastewaterDashboardPage'));
const WastewaterUnitDetail = lazy(() => import('@/pages/wastewater/WastewaterUnitDetailPage'));
const WastewaterReports = lazy(() => import('@/pages/wastewater/WastewaterReportsPage'));
const ElectricalMqttPage = lazy(() => import('@/pages/electrical/ElectricalMqttPage'));
const WaterSupplyMqttPage = lazy(() => import('@/pages/water-supply/WaterSupplyMqttPage'));
const WastewaterMqttPage = lazy(() => import('@/pages/wastewater/WastewaterMqttPage'));
const FactoryLayoutPage = lazy(() => import('@/pages/factory-layout/FactoryLayoutPage'));
const FactoryLayoutSettingsPage = lazy(() => import('@/pages/factory-layout/FactoryLayoutSettingsPage'));
const ScenePlacementPage = lazy(() => import('@/pages/factory-layout/ScenePlacementPage'));
const WaterSystemPage = lazy(() => import('@/pages/water-supply/WaterSystemPage'));
const WaterSystemSettingsPage = lazy(() => import('@/pages/water-supply/WaterSystemSettingsPage'));
const UtilityAlarmReportPage = lazy(() => import('@/pages/utility-alarms/UtilityAlarmPages').then((m) => ({ default: m.UtilityAlarmReportPage })));
const UtilityAlarmSettingsPage = lazy(() => import('@/pages/utility-alarms/UtilityAlarmPages').then((m) => ({ default: m.UtilityAlarmSettingsPage })));
const BoilerDashboardPage = lazy(() => import('@/pages/boiler/BoilerDashboardPage'));
const BoilerUnitDetailPage = lazy(() => import('@/pages/boiler/BoilerUnitDetailPage'));
const BoilerReportsPage = lazy(() => import('@/pages/boiler/BoilerReportsPage'));
const BoilerMqttPage = lazy(() => import('@/pages/boiler/BoilerMqttPage'));
const SolarDashboardPage = lazy(() => import('@/pages/solar/SolarDashboardPage'));
const SolarUnitDetailPage = lazy(() => import('@/pages/solar/SolarUnitDetailPage'));
const SolarMonitoringPage = lazy(() => import('@/pages/solar/SolarMonitoringPage'));
const SolarReportsPage = lazy(() => import('@/pages/solar/SolarReportsPage'));
const SolarMqttPage = lazy(() => import('@/pages/solar/SolarMqttPage'));


function RequireAuth({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  return isAuthenticated ? <>{children}</> : <Navigate to={URL.LOGIN} replace />;
}

export default function App() {
  // login ใหม่ / เปลี่ยนผู้ใช้ → โหลดการตั้งค่าส่วนกลางจาก backend (แผนผังโรงงาน, ขนาดบ่อประปา)
  const username = useAuthStore((s) => s.username);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  useEffect(() => {
    if (isAuthenticated && username) void syncSharedSettings();
  }, [isAuthenticated, username]);

  // Silent refresh on app mount: try to restore session from refresh token cookie
  useEffect(() => {
    // ไม่เคย login ไว้ในเครื่องนี้ → ไม่ต้องลอง refresh (store โหลดค่าจาก localStorage แล้วตอนสร้าง)
    if (!useAuthStore.getState().id) return;

    let mounted = true;

    const refresh = async () => {
      try {
        const res = await api.post(API_URL.REFRESH, {}, { _skipAuthRedirect: true });
        const { id, fullname, profile_image, username, role, permissions } = res.data || {};

        if (mounted && username && role) {
          useAuthStore.getState().setAuth(id, fullname, profile_image, username, role, permissions || []);
          // session ยืนยันแล้ว → โหลดการตั้งค่าส่วนกลางจาก backend
          void syncSharedSettings();
        }
      } catch (err) {
        // เซิร์ฟเวอร์ยังไม่พร้อม (ไม่ใช่ session หมดอายุ) → คง session ไว้ คำขอถัดไปลองใหม่เอง
        // (401 ถูก logout ใน interceptor แล้ว)
        if (!isServerUnavailable(err)) useAuthStore.getState().logout();
      }

      // After refresh attempt, load server permission registry once (do not race with refresh)
      try {
        const permRes = await api.get(API_URL.PERMISSIONS, { _skipAuthRedirect: true });
        const keys = (permRes.data?.permissions || []).map((permission: { permission_key?: string } | string) =>
          typeof permission === 'string' ? permission : permission.permission_key || ''
        );
        if (mounted) setServerPermissions(keys.filter(Boolean));
      } catch (err) {
        console.warn('Failed to load server permission keys:', err);
        if (mounted) setServerPermissions([]);
      }
    };

    refresh();

    return () => {
      mounted = false;
    };
  }, []);

  return (
    <>
      <Router>
        <ScrollToTop />
        <Suspense fallback={<RouteFallback fullScreen />}>
        <Routes>
          {/* Dashboard Layout */}
          <Route
            element={
              <RequireAuth>
                <AppLayout />
              </RequireAuth>
            }
          >
            <Route
              path={URL.HOME}
              element={
                <PermissionGuard permissionKeys={PermissionConfig.Routes.dashboard}>
                  <FactoryLayoutPage />
                </PermissionGuard>
              }
            />
            <Route
              path={URL.PURIFIED_WATER_DASHBOARD}
              element={
                <PermissionGuard permissionKeys={PermissionConfig.Routes.pw_dashboard}>
                  <Home />
                </PermissionGuard>
              }
            />
            <Route
              path={URL.PURIFIED_WATER_REPORTS}
              element={
                <PermissionGuard permissionKeys={PermissionConfig.Routes.reports}>
                  <Reports />
                </PermissionGuard>
              }
            />
            {/* Alarm รวมทุกระบบ: เข้าได้เมื่อมีสิทธิ์ดู alarm อย่างน้อยหนึ่งระบบ (แต่ละระบบกรองตามสิทธิ์ในหน้า) */}
            <Route path={URL.ALARMS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.alarm_center}><AlarmCenterPage /></PermissionGuard>} />
            <Route path={URL.PURIFIED_WATER_ALARMS} element={
              <PermissionGuard permissionKeys={PermissionConfig.Routes.alarm_reports}>
                <AlarmReportsPage />
              </PermissionGuard>
            } />
            <Route
              path={URL.PURIFIED_WATER_SETTINGS}
              element={
                <PermissionGuard permissionKeys={PermissionConfig.Routes.device}>
                  <SettingsDevicesPage />
                </PermissionGuard>
              }
            />

            {/* Purified Water: /purified-water -> dashboard และ redirect ลิงก์เก่า */}
            <Route path={URL.PURIFIED_WATER} element={<Navigate to={URL.PURIFIED_WATER_DASHBOARD} replace />} />
            <Route path="/hmi" element={<Navigate to={URL.PURIFIED_WATER_DASHBOARD} replace />} />
            <Route path="/reports" element={<Navigate to={URL.PURIFIED_WATER_REPORTS} replace />} />
            <Route path="/alarm-reports" element={<Navigate to={URL.PURIFIED_WATER_ALARMS} replace />} />
            <Route path="/settings-devices" element={<Navigate to={URL.PURIFIED_WATER_SETTINGS} replace />} />

            {/* ลิงก์เก่าของแผนผังโรงงาน -> หน้า Home */}
            <Route path={URL.FACTORY_LAYOUT} element={<Navigate to={URL.HOME} replace />} />
            {/* ตั้งค่าเซ็นเซอร์บนแผนผัง (สิทธิ์ factory_layout:settings) */}
            <Route path={URL.FACTORY_LAYOUT_SETTINGS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.factory_layout_settings}><FactoryLayoutSettingsPage /></PermissionGuard>} />
            <Route path={URL.FACTORY_LAYOUT_PLACEMENT} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.factory_layout_settings}><ScenePlacementPage /></PermissionGuard>} />

            {/* Water Supply System */}
            <Route path={URL.WATER_SUPPLY} element={<Navigate to={URL.WATER_SUPPLY_DASHBOARD} replace />} />
            <Route path={URL.WATER_SUPPLY_DASHBOARD} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.water_view}><WaterSupplyDashboard /></PermissionGuard>} />
            {/* บ่อประปา + ปั๊ม (MQTT): path คงที่ /water-supply/tanks/pump มีลำดับก่อน :tankKey */}
            <Route path={URL.WATER_SUPPLY_DETAILS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.water_view}><WaterSupplyDetails /></PermissionGuard>} />
            <Route path={URL.WATER_SUPPLY_DETAILS_LEGACY} element={<Navigate to={URL.WATER_SUPPLY_DETAILS} replace />} />
            <Route path={URL.WATER_TANK_DETAIL_ROUTE} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.water_view}><WaterTankDetail /></PermissionGuard>} />
            {/* ระบบน้ำที่เพิ่มจากหน้าภาพรวมระบบน้ำ — แสดงผลตามที่ตั้งค่า */}
            <Route path={URL.WATER_SYSTEM_ROUTE} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.water_view}><WaterSystemPage /></PermissionGuard>} />
            <Route path={URL.WATER_SYSTEM_SETTINGS_ROUTE} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.water_settings}><WaterSystemSettingsPage /></PermissionGuard>} />
            {/* ควบคุม/ตั้งค่าปั๊มผ่าน MQTT (สิทธิ์ water:control) */}
            <Route path={URL.WATER_SUPPLY_SETTINGS} element={<PermissionGuard permissionKeys={[...PermissionConfig.Routes.water_control, ...PermissionConfig.Routes.water_settings]}><WaterSupplyControl /></PermissionGuard>} />
            <Route path={URL.WATER_SUPPLY_MQTT} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.water_settings}><WaterSupplyMqttPage /></PermissionGuard>} />
            {/* การแจ้งเตือนระบบประปา: รายงาน + ตั้งค่าเกณฑ์แจ้งเตือนเซนเซอร์ */}
            <Route path={URL.WATER_SUPPLY_ALARMS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.water_alarms}><UtilityAlarmReportPage system="water" /></PermissionGuard>} />
            <Route path={URL.WATER_SUPPLY_ALARM_SETTINGS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.water_alarm_settings}><UtilityAlarmSettingsPage system="water" /></PermissionGuard>} />

            {/* Electrical: รายละเอียดจุดวัดไฟฟ้า (เข้าจากปุ่มบนแผนผังโรงงาน) */}
            <Route path={URL.ELECTRICAL_POINT_ROUTE} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.electrical_view}><ElectricalPointDetail /></PermissionGuard>} />
            <Route path={URL.ELECTRICAL_DASHBOARD} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.electrical_view}><ElectricalDashboard /></PermissionGuard>} />
            <Route path={URL.ELECTRICAL_REPORTS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.electrical_reports}><ElectricalReports /></PermissionGuard>} />
            <Route path={URL.ELECTRICAL_MQTT} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.electrical_settings}><ElectricalMqttPage /></PermissionGuard>} />
            <Route path={URL.ELECTRICAL_ALARMS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.electrical_alarms}><UtilityAlarmReportPage system="electrical" /></PermissionGuard>} />
            <Route path={URL.ELECTRICAL_SETTINGS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.electrical_alarm_settings}><UtilityAlarmSettingsPage system="electrical" /></PermissionGuard>} />
            <Route path="/electricity" element={<Navigate to={URL.ELECTRICAL_DASHBOARD} replace />} />

            {/* ระบบเครื่องปั่นไฟ + ATS */}
            <Route path={URL.GENERATOR} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.electrical_view}><GeneratorSystemPage /></PermissionGuard>} />
            <Route path={URL.CHILLER} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.chiller_view}><ChillerSystemPage /></PermissionGuard>} />
            <Route path={URL.CHILLER_REPORTS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.chiller_reports}><ChillerReportsPage /></PermissionGuard>} />
            <Route path={URL.CHILLER_MQTT} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.chiller_settings}><ChillerMqttPage /></PermissionGuard>} />
            <Route path={URL.CHILLER_ALARMS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.chiller_alarms}><UtilityAlarmReportPage system="chiller" /></PermissionGuard>} />
            <Route path={URL.CHILLER_SETTINGS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.chiller_alarm_settings}><UtilityAlarmSettingsPage system="chiller" /></PermissionGuard>} />

            {/* Wastewater */}
            <Route path={URL.WASTEWATER_DASHBOARD} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.wastewater_view}><WastewaterDashboard /></PermissionGuard>} />
            <Route path={URL.WASTEWATER_UNIT_ROUTE} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.wastewater_view}><WastewaterUnitDetail /></PermissionGuard>} />
            <Route path={URL.WASTEWATER_REPORTS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.wastewater_reports}><WastewaterReports /></PermissionGuard>} />
            <Route path={URL.WASTEWATER_MQTT} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.wastewater_settings}><WastewaterMqttPage /></PermissionGuard>} />
            <Route path={URL.WASTEWATER_ALARMS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.wastewater_alarms}><UtilityAlarmReportPage system="wastewater" /></PermissionGuard>} />
            <Route path={URL.WASTEWATER_SETTINGS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.wastewater_alarm_settings}><UtilityAlarmSettingsPage system="wastewater" /></PermissionGuard>} />
            <Route path="/wastewater" element={<Navigate to={URL.WASTEWATER_DASHBOARD} replace />} />

            {/* Boiler / น้ำมันดีเซล */}
            <Route path={URL.BOILER_DASHBOARD} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.boiler_view}><BoilerDashboardPage /></PermissionGuard>} />
            <Route path={URL.BOILER_UNIT_ROUTE} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.boiler_view}><BoilerUnitDetailPage /></PermissionGuard>} />
            <Route path={URL.BOILER_REPORTS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.boiler_reports}><BoilerReportsPage /></PermissionGuard>} />
            <Route path={URL.BOILER_MQTT} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.boiler_settings}><BoilerMqttPage /></PermissionGuard>} />
            <Route path={URL.BOILER_ALARMS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.boiler_alarms}><UtilityAlarmReportPage system="boiler" /></PermissionGuard>} />
            <Route path={URL.BOILER_SETTINGS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.boiler_alarm_settings}><UtilityAlarmSettingsPage system="boiler" /></PermissionGuard>} />
            <Route path="/boiler" element={<Navigate to={URL.BOILER_DASHBOARD} replace />} />

            {/* โซลาร์เซลล์ */}
            <Route path={URL.SOLAR_DASHBOARD} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.solar_view}><SolarDashboardPage /></PermissionGuard>} />
            <Route path={URL.SOLAR_UNIT_ROUTE} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.solar_view}><SolarUnitDetailPage /></PermissionGuard>} />
            <Route path={URL.SOLAR_UNIT_MONITORING_ROUTE} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.solar_view}><SolarMonitoringPage /></PermissionGuard>} />
            <Route path={URL.SOLAR_REPORTS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.solar_reports}><SolarReportsPage /></PermissionGuard>} />
            <Route path={URL.SOLAR_MQTT} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.solar_settings}><SolarMqttPage /></PermissionGuard>} />
            <Route path={URL.SOLAR_ALARMS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.solar_alarms}><UtilityAlarmReportPage system="solar" /></PermissionGuard>} />
            <Route path={URL.SOLAR_SETTINGS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.solar_alarm_settings}><UtilityAlarmSettingsPage system="solar" /></PermissionGuard>} />
            <Route path="/solar" element={<Navigate to={URL.SOLAR_DASHBOARD} replace />} />
            <Route path={URL.WATER_SUPPLY_REPORTS} element={<PermissionGuard permissionKeys={PermissionConfig.Routes.water_reports}><WaterSupplyReports /></PermissionGuard>} />

            <Route path={URL.SYSTEM_MONITOR} element={
              <PermissionGuard permissionKeys={PermissionConfig.Routes.system_monitor}>
                <SystemMonitorPage />
              </PermissionGuard>
            } />
            <Route path={URL.BACKUP_RESTORE} element={
              <PermissionGuard permissionKeys={PermissionConfig.Routes.backup_restore}>
                <BackupRestorePage />
              </PermissionGuard>
            } />
            <Route
              path={URL.SETTINGS}
              element={
                <PermissionGuard permissionKeys={PermissionConfig.Routes.settings}>
                  <SettingsPage />
                </PermissionGuard>
              }
            />
            {/* Others Page */}
            <Route
              path={URL.AUDIT_LOGS}
              element={
                <PermissionGuard permissionKeys={PermissionConfig.Routes.audit_logs}>
                  <AuditLogsPage />
                </PermissionGuard>
              }
            />

            {/* Users management */}
            <Route
              path={URL.USERS_MANAGEMENT}
              element={
                <PermissionGuard permissionKeys={PermissionConfig.Routes.users_management}>
                  <UsersManagementPage />
                </PermissionGuard>
              }
            />

            <Route path={URL.USER_PROFILE} element={<UserProfiles />} />

            <Route path={URL.LOGOUT} element={<Logout />} />
          </Route>

          {/* Auth Layout */}
          <Route path={URL.LOGIN} element={<Login />} />
          <Route path={URL.REGISTER} element={<Register />} />

          {/* Fallback Route */}
          <Route path={URL.SUPPORT} element={<Support />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
      </Router>
    </>
  );
}
