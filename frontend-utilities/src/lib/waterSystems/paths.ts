import { URL } from '@/api';

/** หน้าของระบบ (ถัง / บ่อเก็บน้ำ) */
export const waterSystemPath = (id: string) => URL.WATER_SYSTEM_ROUTE.replace(':systemId', encodeURIComponent(id));
/** หน้าตั้งค่าระบบ (admin) */
export const waterSystemSettingsPath = (id: string) => URL.WATER_SYSTEM_SETTINGS_ROUTE.replace(':systemId', encodeURIComponent(id));
