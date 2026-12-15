/**
 * หมวดหมู่ของ permission สำหรับหน้าตั้งค่าสิทธิ์ (/settings → สิทธิ์การใช้งาน)
 * - key ต้องตรงกับ backend-utilities/assets/sql/default/permissions.csv (ชื่อ/คำอธิบาย TH/EN มาจากฐานข้อมูล)
 * - kind: 'page' = เปิดเมนู/หน้า (ไม่มีสิทธิ์ = ซ่อนเมนู) ; 'action' = ปุ่ม/การทำงานภายในหน้า (ไม่มีสิทธิ์ = ซ่อนปุ่ม)
 * - key ที่ไม่อยู่ในรายการนี้จะแสดงในหมวด "อื่น ๆ" อัตโนมัติ
 */
import { UTILITY_SYSTEMS, systemPerm, type UtilitySystemKey } from '@_types/permission.map';

export type PermissionKind = 'page' | 'action';

export interface PermissionCatalogItem {
  key: string;
  kind: PermissionKind;
}

export interface PermissionCategory {
  id: string;
  th: string;
  en: string;
  /** คำอธิบายสั้นของหมวด */
  hintTh: string;
  hintEn: string;
  /** ชื่อไอคอน (lucide) — map เป็น component ในหน้าตั้งค่า */
  icon: 'layout' | 'droplets' | 'waves' | 'zap' | 'recycle' | 'flame' | 'sun' | 'snowflake' | 'bell' | 'server' | 'users' | 'shield' | 'headset' | 'more';
  items: PermissionCatalogItem[];
}

const page = (key: string): PermissionCatalogItem => ({ key, kind: 'page' });
const action = (key: string): PermissionCatalogItem => ({ key, kind: 'action' });

const SYSTEM_META: Record<UtilitySystemKey, Pick<PermissionCategory, 'th' | 'en' | 'icon'>> = {
  water: { th: 'ระบบน้ำประปา', en: 'Water Supply', icon: 'waves' },
  electrical: { th: 'ระบบไฟฟ้าและมิเตอร์', en: 'Electrical & Meters', icon: 'zap' },
  wastewater: { th: 'ระบบบำบัดน้ำเสีย', en: 'Wastewater', icon: 'recycle' },
  boiler: { th: 'Boiler', en: 'Boiler', icon: 'flame' },
  solar: { th: 'โซลาร์เซลล์', en: 'Solar', icon: 'sun' },
  chiller: { th: 'ระบบชิลเลอร์', en: 'Chiller', icon: 'snowflake' },
};

const systemCategory = (sys: UtilitySystemKey): PermissionCategory => {
  const p = systemPerm(sys);
  return {
    id: sys,
    ...SYSTEM_META[sys],
    hintTh: 'เมนูของระบบ และปุ่มเพิ่ม/แก้ไข/ลบจุดวัด',
    hintEn: 'System menus and add/edit/delete point buttons',
    items: [
      page(p.View),
      page(p.Reports),
      page(p.Alarms),
      page(p.AlarmSettings),
      page(p.Settings),
      ...(sys === 'water' ? [action('water:control')] : []),
      ...(sys === 'electrical' ? [action('electrical:control')] : []),
      ...(sys === 'chiller' ? [action('chiller:control')] : []),
    ],
  };
};

export const PERMISSION_CATEGORIES: PermissionCategory[] = [
  {
    id: 'overview',
    th: 'ภาพรวม / แผนผังโรงงาน',
    en: 'Overview / Factory layout',
    hintTh: 'หน้าแรก (แผนผังโรงงาน 3 มิติ) และหน้าตั้งค่าแผนผัง',
    hintEn: 'Home (3D factory layout) and its settings page',
    icon: 'layout',
    items: [page('page:dashboard'), page('factory_layout:settings')],
  },
  {
    id: 'purified_water',
    th: 'Purified Water',
    en: 'Purified Water',
    hintTh: 'เมนูของระบบ Purified Water',
    hintEn: 'Purified Water menus',
    icon: 'droplets',
    items: [page('pw:view'), page('page:reports'), page('page:alarm_reports'), page('page:device')],
  },
  ...UTILITY_SYSTEMS.map(systemCategory),
  {
    id: 'data_alarm',
    th: 'ข้อมูลและการแจ้งเตือน',
    en: 'Data & alarms',
    hintTh: 'ปุ่มส่งออก / รับทราบการแจ้งเตือน (ทุกระบบ)',
    hintEn: 'Export and acknowledge buttons',
    icon: 'bell',
    items: [action('data:export'), action('alarm:export'), action('alarm:acknowledge'), action('alarm:display_settings')],
  },
  {
    id: 'system',
    th: 'ระบบส่วนกลาง',
    en: 'System',
    hintTh: 'เฝ้าระบบ ประวัติการใช้งาน ตั้งค่าระบบ สำรอง/กู้คืน',
    hintEn: 'Monitor, audit log, settings, backup',
    icon: 'server',
    items: [page('page:system_monitor'), page('page:audit_log'), action('audit_log:read'), page('page:settings'), page('system:backup_restore')],
  },
  {
    id: 'users',
    th: 'จัดการผู้ใช้งาน',
    en: 'User management',
    hintTh: 'หน้าจัดการผู้ใช้ และปุ่มในตารางผู้ใช้',
    hintEn: 'Users page and its row actions',
    icon: 'users',
    items: [
      page('page:users_management'),
      action('user:read'),
      action('user:create'),
      action('user:edit'),
      action('user:delete'),
      action('role:edit'),
      action('status:edit'),
      action('password:reset'),
      action('attempts:reset'),
    ],
  },
  {
    id: 'permissions',
    th: 'Role และสิทธิ์การใช้งาน',
    en: 'Roles & permissions',
    hintTh: 'แท็บสิทธิ์การใช้งานในหน้าตั้งค่าระบบ',
    hintEn: 'Permissions tab in system settings',
    icon: 'shield',
    items: [action('role:read'), page('permissions:read'), action('permissions:edit')],
  },
  {
    id: 'support',
    th: 'ทีม Support',
    en: 'Support team',
    hintTh: 'แก้ไขรายชื่อผู้ติดต่อในหน้า Support',
    hintEn: 'Edit contacts on the Support page',
    icon: 'headset',
    items: [action('support:create'), action('support:edit'), action('support:delete')],
  },
];

export const OTHER_CATEGORY: Omit<PermissionCategory, 'items'> = {
  id: 'other',
  th: 'อื่น ๆ',
  en: 'Other',
  hintTh: 'สิทธิ์ที่ยังไม่ได้จัดหมวด',
  hintEn: 'Uncategorized permissions',
  icon: 'more',
};

/** จัดกลุ่ม key ที่ได้จาก backend ตามหมวด — key ที่ backend ไม่มีจะไม่แสดง, key ที่ไม่มีหมวดไปอยู่ "อื่น ๆ" */
export function groupPermissions(serverKeys: string[]): PermissionCategory[] {
  const available = new Set(serverKeys.filter((k) => k !== '*'));
  const used = new Set<string>();
  const groups = PERMISSION_CATEGORIES.map((c) => ({
    ...c,
    items: c.items.filter((i) => {
      if (!available.has(i.key)) return false;
      used.add(i.key);
      return true;
    }),
  })).filter((c) => c.items.length > 0);
  const rest = [...available].filter((k) => !used.has(k)).sort();
  if (rest.length) groups.push({ ...OTHER_CATEGORY, items: rest.map((key) => ({ key, kind: key.startsWith('page:') ? 'page' : 'action' })) });
  return groups;
}

/* ===================== ตารางสิทธิ์ตามระบบ (matrix) ===================== */

export type MatrixColumnId = 'view' | 'reports' | 'alarms' | 'alarm_settings' | 'settings' | 'extra';

export const MATRIX_COLUMNS: { id: MatrixColumnId; th: string; en: string; hintTh: string; hintEn: string }[] = [
  { id: 'view', th: 'ดูหน้า', en: 'View', hintTh: 'เมนูแดชบอร์ด / หน้ารายละเอียด', hintEn: 'Dashboard & detail pages' },
  { id: 'reports', th: 'รายงาน', en: 'Reports', hintTh: 'เมนูรายงานข้อมูล', hintEn: 'Data reports menu' },
  { id: 'alarms', th: 'แจ้งเตือน', en: 'Alarms', hintTh: 'เมนูรายงานการแจ้งเตือน', hintEn: 'Alarm reports menu' },
  { id: 'alarm_settings', th: 'ตั้งค่าแจ้งเตือน', en: 'Alarm setup', hintTh: 'เมนูตั้งค่าเกณฑ์แจ้งเตือน', hintEn: 'Alarm threshold settings' },
  { id: 'settings', th: 'ตั้งค่าระบบ', en: 'System setup', hintTh: 'การรับข้อมูล + ปุ่มเพิ่ม/แก้ไข/ลบจุดวัด', hintEn: 'Data source + add/edit/delete buttons' },
  { id: 'extra', th: 'ควบคุม', en: 'Control', hintTh: 'สั่งงานอุปกรณ์ (ปั๊ม)', hintEn: 'Device control (pumps)' },
];

export interface MatrixRow {
  id: string;
  th: string;
  en: string;
  icon: PermissionCategory['icon'];
  cells: Partial<Record<MatrixColumnId, string>>;
}

export const MATRIX_ROWS: MatrixRow[] = [
  { id: 'overview', th: 'แผนผังโรงงาน', en: 'Factory layout', icon: 'layout', cells: { view: 'page:dashboard', settings: 'factory_layout:settings' } },
  {
    id: 'purified_water',
    th: 'Purified Water',
    en: 'Purified Water',
    icon: 'droplets',
    cells: { view: 'pw:view', reports: 'page:reports', alarms: 'page:alarm_reports', settings: 'page:device' },
  },
  ...UTILITY_SYSTEMS.map((sys): MatrixRow => {
    const p = systemPerm(sys);
    return {
      id: sys,
      ...SYSTEM_META[sys],
      cells: {
        view: p.View,
        reports: p.Reports,
        alarms: p.Alarms,
        alarm_settings: p.AlarmSettings,
        settings: p.Settings,
        ...(sys === 'water' ? { extra: 'water:control' } : {}),
        ...(sys === 'chiller' ? { extra: 'chiller:control' } : {}),
      },
    };
  }),
];

/** key ที่อยู่ในตาราง matrix (ไม่ต้องแสดงซ้ำในส่วนสิทธิ์ทั่วไป) */
export const MATRIX_KEYS = new Set(MATRIX_ROWS.flatMap((r) => Object.values(r.cells).filter(Boolean) as string[]));
