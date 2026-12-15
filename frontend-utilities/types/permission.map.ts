/**
 * รายการ permission key ทั้งหมด — ต้องตรงกับ backend-utilities/assets/sql/default/permissions.csv
 * การแบ่งหมวดหมู่สำหรับหน้าตั้งค่าสิทธิ์อยู่ที่ src/config/permission.catalog.ts
 */

/** ระบบ Utilities ที่มีชุดสิทธิ์ของตัวเอง (ชื่อตรงกับ domain / system ของ backend) */
export const UTILITY_SYSTEMS = ['water', 'electrical', 'wastewater', 'boiler', 'solar', 'chiller'] as const;
export type UtilitySystemKey = (typeof UTILITY_SYSTEMS)[number];

/** ชุดสิทธิ์ของแต่ละระบบ: ดูหน้า / รายงาน / รายงานแจ้งเตือน / ตั้งค่าเกณฑ์แจ้งเตือน / ตั้งค่าการรับข้อมูล+เพิ่ม-แก้ไข-ลบจุด */
export const systemPerm = (sys: UtilitySystemKey) =>
  ({
    View: `${sys}:view`,
    Reports: `${sys}:reports`,
    Alarms: `${sys}:alarms`,
    AlarmSettings: `${sys}:alarm_settings`,
    Settings: `${sys}:settings`,
  }) as const;

export const PermissionMap = {
  FullAccess: '*',

  // === 1. ระดับเมนูหลัก / หน้าเว็บ (Route Guard & Sidebar Menu) ===
  Pages: {
    Dashboard: 'page:dashboard', // แผนผังโรงงาน (หน้าแรก)
    Reports: 'page:reports', // รายงาน Purified Water
    UsersManagement: 'page:users_management',
    Settings: 'page:settings',
    AuditLog: 'page:audit_log',
    Device: 'page:device', // ตั้งค่าการรับข้อมูล Purified Water
    SystemMonitor: 'page:system_monitor',
    AlarmReports: 'page:alarm_reports', // รายงานแจ้งเตือน Purified Water
    BackupRestore: 'system:backup_restore',
  },

  FactoryLayout: {
    Settings: 'factory_layout:settings',
  },

  PurifiedWater: {
    View: 'pw:view',
    Reports: 'page:reports',
    Alarms: 'page:alarm_reports',
    Settings: 'page:device',
  },

  Water: { ...systemPerm('water'), Control: 'water:control' },
  Electrical: systemPerm('electrical'),
  Wastewater: systemPerm('wastewater'),
  Boiler: systemPerm('boiler'),
  Solar: systemPerm('solar'),
  Chiller: { ...systemPerm('chiller'), Control: 'chiller:control' },

  // === 2. ระดับข้อมูล/การทำงาน (API Protection & UI Element Control) ===
  Actions: {
    AuditLog: {
      ReadAuditLog: 'audit_log:read',
    },

    Data: {
      Export: 'data:export',
    },

    Alarm: {
      Export: 'alarm:export',
      Acknowledge: 'alarm:acknowledge',
      /** ตั้งค่าการแจ้งเตือนบนหน้าจอแยกความรุนแรง (กระดิ่ง / เสียง / ผัง 3D) */
      DisplaySettings: 'alarm:display_settings',
    },

    User: {
      View: 'user:read',
      Create: 'user:create',
      EditUser: 'user:edit',
      DeleteUser: 'user:delete',
      EditRole: 'role:edit',
      EditStatus: 'status:edit',
      ResetPassword: 'password:reset',
      ResetAttempts: 'attempts:reset',
    },

    Support: {
      Create: 'support:create',
      Edit: 'support:edit',
      Delete: 'support:delete',
    },

    Role: {
      Read: 'role:read',
    },

    Permission: {
      Read: 'permissions:read',
      Edit: 'permissions:edit',
    },
  },
} as const;

type JoinValues<T> = T extends string ? T : { [K in keyof T]: JoinValues<T[K]> }[keyof T];

export type Permission = JoinValues<typeof PermissionMap>;
