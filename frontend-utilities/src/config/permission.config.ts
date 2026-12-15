import { PermissionMap as PM } from '@_types/permission.map';
import { URL } from '@/api/connection/webURL';

// Static shape of PermissionConfig keys reference PermissionMap values (strings).
// We also allow runtime population/validation from the server via setServerPermissions().
export const PermissionConfig = {
  // === 1. ส่วนควบคุมการเข้าถึงเส้นทาง (Route Guard Config) — ใช้ทั้ง App.tsx และเมนู sidebar ===
  Routes: {
    dashboard: [PM.Pages.Dashboard],
    factory_layout_settings: [PM.FactoryLayout.Settings],

    // Purified Water
    pw_dashboard: [PM.PurifiedWater.View],
    reports: [PM.PurifiedWater.Reports],
    alarm_reports: [PM.PurifiedWater.Alarms],
    device: [PM.PurifiedWater.Settings],

    // ระบบน้ำประปา
    water_view: [PM.Water.View],
    water_reports: [PM.Water.Reports],
    water_alarms: [PM.Water.Alarms],
    water_alarm_settings: [PM.Water.AlarmSettings],
    water_settings: [PM.Water.Settings],
    water_control: [PM.Water.Control],

    // ระบบไฟฟ้า
    electrical_view: [PM.Electrical.View],
    electrical_reports: [PM.Electrical.Reports],
    electrical_alarms: [PM.Electrical.Alarms],
    electrical_alarm_settings: [PM.Electrical.AlarmSettings],
    electrical_settings: [PM.Electrical.Settings],

    // ระบบบำบัดน้ำเสีย
    wastewater_view: [PM.Wastewater.View],
    wastewater_reports: [PM.Wastewater.Reports],
    wastewater_alarms: [PM.Wastewater.Alarms],
    wastewater_alarm_settings: [PM.Wastewater.AlarmSettings],
    wastewater_settings: [PM.Wastewater.Settings],

    // Boiler
    boiler_view: [PM.Boiler.View],
    boiler_reports: [PM.Boiler.Reports],
    boiler_alarms: [PM.Boiler.Alarms],
    boiler_alarm_settings: [PM.Boiler.AlarmSettings],
    boiler_settings: [PM.Boiler.Settings],

    // โซลาร์เซลล์
    solar_view: [PM.Solar.View],
    solar_reports: [PM.Solar.Reports],
    solar_alarms: [PM.Solar.Alarms],
    solar_alarm_settings: [PM.Solar.AlarmSettings],

    // ระบบชิลเลอร์
    chiller_view: [PM.Chiller.View],
    chiller_reports: [PM.Chiller.Reports],
    chiller_alarms: [PM.Chiller.Alarms],
    chiller_alarm_settings: [PM.Chiller.AlarmSettings],
    chiller_settings: [PM.Chiller.Settings],
    chiller_control: [PM.Chiller.Control],

    // Alarm รวมทุกระบบ (/alarms): มีสิทธิ์ดู alarm อย่างน้อยหนึ่งระบบ — แต่ละระบบในหน้ากรองตามสิทธิ์ของระบบนั้น
    alarm_center: [PM.PurifiedWater.Alarms, PM.Water.Alarms, PM.Electrical.Alarms, PM.Wastewater.Alarms, PM.Boiler.Alarms, PM.Solar.Alarms, PM.Chiller.Alarms],
    solar_settings: [PM.Solar.Settings],

    // ระบบส่วนกลาง
    audit_logs: [PM.Pages.AuditLog],
    users_management: [PM.Pages.UsersManagement],
    // หน้าตั้งค่าระบบ: เข้าได้ถ้ามีสิทธิ์หน้า หรือสิทธิ์ตั้งค่าการแจ้งเตือน (เห็นเฉพาะแท็บที่มีสิทธิ์)
    settings: [PM.Pages.Settings, PM.Actions.Alarm.DisplaySettings],
    system_monitor: [PM.Pages.SystemMonitor],
    backup_restore: [PM.Pages.BackupRestore],
  },

  // === 2. ส่วนควบคุม Elements / ข้อมูล / ปุ่มกด ภายในแต่ละโมดูลหน้าจอ ===
  Modules: {
    // หน้าแดชบอร์ดภาพรวม
    Dashboard: {
      view: [PM.Pages.Dashboard],
    },

    // หน้ารายงานข้อมูล (ทุกระบบ)
    Reports: {
      view: [PM.Pages.Reports],
      actions: {
        exportData: PM.Actions.Data.Export,
      },
    },

    AuditLog: {
      view: [PM.Pages.AuditLog],
      actions: {
        readAuditLog: PM.Actions.AuditLog.ReadAuditLog,
      },
    },

    // รายงานแจ้งเตือน (ทุกระบบ)
    AlarmReports: {
      view: [PM.Pages.AlarmReports],
      actions: {
        exportData: PM.Actions.Alarm.Export,
        acknowledge: PM.Actions.Alarm.Acknowledge,
      },
    },

    // หน้าจัดการผู้ใช้งาน
    UsersManagement: {
      view: [PM.Actions.User.View],
      actions: {
        create: PM.Actions.User.Create,
        editUser: PM.Actions.User.EditUser,
        deleteUser: PM.Actions.User.DeleteUser,
        editRole: PM.Actions.User.EditRole,
        editStatus: PM.Actions.User.EditStatus,
        resetPassword: PM.Actions.User.ResetPassword,
        resetAttempts: PM.Actions.User.ResetAttempts,
      },
    },

    // หน้าตั้งค่าระบบ (แท็บ)
    Settings: {
      permissionsTab: [PM.Actions.Permission.Read, PM.Actions.Permission.Edit],
      editPermissions: PM.Actions.Permission.Edit,
      backupTab: [PM.Pages.BackupRestore],
      // แท็บทีม Support: เห็นเมื่อมีสิทธิ์ใดสิทธิ์หนึ่งของ support
      supportTab: [PM.Actions.Support.Create, PM.Actions.Support.Edit, PM.Actions.Support.Delete],
      supportCreate: PM.Actions.Support.Create,
      supportEdit: PM.Actions.Support.Edit,
      supportDelete: PM.Actions.Support.Delete,
      // แท็บการแจ้งเตือน Alarm: ทุกคนที่เข้าหน้าตั้งค่าดูได้ — แก้ได้เมื่อมีสิทธิ์นี้
      alarmTab: PM.Actions.Alarm.DisplaySettings,
      // แท็บชุด register (Modbus): สิทธิ์ตั้งค่าการรับข้อมูลของระบบใดก็ได้
      modbusTemplatesTab: [PM.Electrical.Settings, PM.Wastewater.Settings, PM.Boiler.Settings, PM.Solar.Settings],
    },

    // หน้าตั้งค่าอุปกรณ์ Purified Water
    DevicesManagement: {
      view: [PM.Pages.Device],
    },
  },
} as const;

/**
 * ลำดับหน้าที่จะพาไปเมื่อผู้ใช้ไม่มีสิทธิ์เข้าหน้าที่ขอ (หรือหน้าแรก) — เลือกหน้าแรกที่มีสิทธิ์
 * (กัน redirect วนที่หน้าแรกเมื่อ role ไม่มีสิทธิ์ดูแผนผังโรงงาน)
 */
export const LANDING_ROUTES: { path: string; keys: readonly string[] }[] = [
  { path: URL.HOME, keys: PermissionConfig.Routes.dashboard },
  { path: URL.PURIFIED_WATER_DASHBOARD, keys: PermissionConfig.Routes.pw_dashboard },
  { path: URL.WATER_SUPPLY_DASHBOARD, keys: PermissionConfig.Routes.water_view },
  { path: URL.ELECTRICAL_DASHBOARD, keys: PermissionConfig.Routes.electrical_view },
  { path: URL.WASTEWATER_DASHBOARD, keys: PermissionConfig.Routes.wastewater_view },
  { path: URL.BOILER_DASHBOARD, keys: PermissionConfig.Routes.boiler_view },
  { path: URL.SOLAR_DASHBOARD, keys: PermissionConfig.Routes.solar_view },
  { path: URL.PURIFIED_WATER_REPORTS, keys: PermissionConfig.Routes.reports },
  { path: URL.WATER_SUPPLY_REPORTS, keys: PermissionConfig.Routes.water_reports },
  { path: URL.ELECTRICAL_REPORTS, keys: PermissionConfig.Routes.electrical_reports },
  { path: URL.WASTEWATER_REPORTS, keys: PermissionConfig.Routes.wastewater_reports },
  { path: URL.BOILER_REPORTS, keys: PermissionConfig.Routes.boiler_reports },
  { path: URL.SOLAR_REPORTS, keys: PermissionConfig.Routes.solar_reports },
  { path: URL.SYSTEM_MONITOR, keys: PermissionConfig.Routes.system_monitor },
  { path: URL.AUDIT_LOGS, keys: PermissionConfig.Routes.audit_logs },
  { path: URL.USERS_MANAGEMENT, keys: PermissionConfig.Routes.users_management },
  { path: URL.SETTINGS, keys: PermissionConfig.Routes.settings },
];

// Runtime server-backed permission keys (if any). Populated by App init.
let _serverPermissionKeys: Set<string> | null = null;

export function setServerPermissions(keys: string[]) {
  _serverPermissionKeys = new Set(keys || []);
}

export function hasServerPermissionKey(key: string) {
  if (!_serverPermissionKeys || _serverPermissionKeys.size === 0) return null; // unknown (โหลดไม่สำเร็จ = ไม่ใช้กรอง)
  return _serverPermissionKeys.has(key);
}
