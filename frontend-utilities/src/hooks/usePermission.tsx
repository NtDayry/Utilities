import { useCallback } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ShieldOff } from 'lucide-react';
import { useAuthStore } from '@/store/auth';
import { hasServerPermissionKey, LANDING_ROUTES } from '@/config/permission.config';
import { UserRole } from '@_types/user';

interface PermissionGuardProps {
  children: React.ReactNode;
  permissionKeys: readonly string[];
}

/**
 * Pure function to evaluate permissions for a given role and permissions list.
 * ผ่านเมื่อมีสิทธิ์อย่างน้อยหนึ่ง key (OR) — super admin / '*' ผ่านเสมอ
 */
export function checkPermission(
  role: UserRole | string | null | undefined,
  userPermissions: string[] = [],
  permissionKeys?: readonly string[] | string | undefined
): boolean {
  const keys = Array.isArray(permissionKeys)
    ? permissionKeys
    : permissionKeys
    ? [permissionKeys]
    : [];

  // 1. ตรวจสอบเงื่อนไขพื้นฐาน (ไม่มีคีย์ที่ต้องการ = อนุญาตให้เข้าถึง)
  if (!keys || keys.length === 0) return true;

  // 2. Super Admin หรือ Wildcard = ได้รับสิทธิ์ทั้งหมดเสมอ
  if (role === 'super admin' || userPermissions.includes('*')) return true;

  // 3. กรองตรวจสอบกับ Server Registry (key ที่ server ไม่รู้จัก = ไม่ผ่าน)
  const validPermissionKeys = keys.filter((k) => hasServerPermissionKey(k) !== false);
  if (validPermissionKeys.length === 0) return false;

  // 4. เช็กสิทธิ์จริงของ User จาก userPermissions array
  return validPermissionKeys.some((k) => userPermissions.includes(k));
}

export function useHasPermission(permissionKeys: readonly string[] | string = []) {
  const permissions = useAuthStore((s) => s.permissions) || [];
  const role = useAuthStore((s) => s.role);

  return checkPermission(role, permissions, permissionKeys);
}

export const usePermissions = useHasPermission;

/** คืนฟังก์ชันตรวจสิทธิ์ (ใช้เมื่อ key ขึ้นกับข้อมูล เช่น `${system}:settings` หรือหลาย key ใน component เดียว) */
export function usePermissionChecker() {
  const permissions = useAuthStore((s) => s.permissions);
  const role = useAuthStore((s) => s.role);
  return useCallback((keys?: readonly string[] | string) => checkPermission(role, permissions || [], keys), [role, permissions]);
}

/** ตรวจสิทธิ์นอก React (store / lib) จากสถานะ login ปัจจุบัน */
export function canNow(keys?: readonly string[] | string) {
  const s = useAuthStore.getState();
  return checkPermission(s.role, s.permissions || [], keys);
}

/** หน้าแรกที่ผู้ใช้มีสิทธิ์เข้า (null = ไม่มีหน้าที่เข้าได้เลย) */
export function firstAllowedPath(role: string | null | undefined, permissions: string[] = []): string | null {
  return LANDING_ROUTES.find((r) => checkPermission(role, permissions, r.keys))?.path ?? null;
}

function NoAccess() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-center">
      <ShieldOff className="size-12 text-gray-400" />
      <h2 className="text-xl font-semibold text-gray-800 dark:text-white/90">{t('permission_guard.title')}</h2>
      <p className="max-w-md text-sm text-gray-500 dark:text-gray-400">{t('permission_guard.message')}</p>
    </div>
  );
}

export function PermissionGuard({ children, permissionKeys }: PermissionGuardProps) {
  const has = useHasPermission(permissionKeys);
  const role = useAuthStore((s) => s.role);
  const permissions = useAuthStore((s) => s.permissions) || [];
  const location = useLocation();
  if (has) return <>{children}</>;
  // ไม่มีสิทธิ์ → ไปหน้าแรกที่มีสิทธิ์ (ถ้าเป็นหน้าเดียวกับที่อยู่ = ไม่มีที่ไป → แสดงข้อความแทนการ redirect วน)
  const target = firstAllowedPath(role, permissions);
  if (target && target !== location.pathname) return <Navigate to={target} replace />;
  return <NoAccess />;
}
