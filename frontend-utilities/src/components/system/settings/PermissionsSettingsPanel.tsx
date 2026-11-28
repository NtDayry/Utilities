import i18n from '@/i18n';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api, API_URL, axios } from '@/api';
import { useAuthStore } from '@/store/auth';
import useSwalAlert from '@/hooks/useSwalAlert';
import { PermissionItem } from '@_types/auth';
import {
  groupPermissions,
  MATRIX_COLUMNS,
  MATRIX_KEYS,
  MATRIX_ROWS,
  type MatrixRow,
  type PermissionCategory,
} from '@/config/permission.catalog';
import { checkPermission } from '@/hooks/usePermission';
import Button from '@/components/ui/button/Button';
import { Switch } from '@/components/ui/radixUI/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/radixUI/select';
import {
  AlertTriangle,
  Bell,
  Box,
  Check,
  ChevronDown,
  Crown,
  Droplets,
  Eraser,
  Flame,
  Headset,
  Info,
  Loader2,
  Lock,
  MoreHorizontal,
  Recycle,
  RefreshCw,
  Search,
  Server,
  Shield,
  Sun,
  Undo2,
  Users,
  Waves,
  X,
  Zap,
} from 'lucide-react';

type ApiListResponse = { roles?: string[]; permissions?: PermissionItem[] };
type RolePermissionsResponse = { role?: string; permissions?: string[] };

const CATEGORY_ICON: Record<PermissionCategory['icon'], ReactNode> = {
  layout: <Box className="size-4" />,
  droplets: <Droplets className="size-4" />,
  waves: <Waves className="size-4" />,
  zap: <Zap className="size-4" />,
  recycle: <Recycle className="size-4" />,
  flame: <Flame className="size-4" />,
  sun: <Sun className="size-4" />,
  bell: <Bell className="size-4" />,
  server: <Server className="size-4" />,
  users: <Users className="size-4" />,
  shield: <Shield className="size-4" />,
  headset: <Headset className="size-4" />,
  more: <MoreHorizontal className="size-4" />,
};

const normalizePermissions = (permissions: string[]) => Array.from(new Set(permissions.map((permission) => permission.trim()).filter(Boolean)));

const samePermissionSet = (left: string[], right: string[]) => {
  const a = normalizePermissions(left).sort();
  const b = normalizePermissions(right).sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
};

const toErrorMessage = (error: unknown, fallback: string, messages?: { forbiddenMessage?: string; notFoundMessage?: string }) => {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { detail?: string | string[]; message?: string } | undefined;
    const detail = data?.detail;
    if (Array.isArray(detail)) return detail.join(', ');
    if (typeof detail === 'string' && detail.trim()) return detail;
    if (typeof data?.message === 'string' && data.message.trim()) return data.message;
    if (error.response?.status === 403) return messages?.forbiddenMessage ?? i18n.t('page.settings.permissions.forbidden');
    if (error.response?.status === 404) return messages?.notFoundMessage ?? i18n.t('page.settings.permissions.not_found');
  }

  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
};

/** ข้อความของหน้านี้ (TH/EN) */
const TEXT = {
  th: {
    role: 'Role',
    heroTitle: 'สิทธิ์การใช้งาน',
    heroSubtitle: 'กำหนดเมนูและปุ่มที่แต่ละ role ใช้ได้ — ปิด = ซ่อนเมนู/ปุ่มนั้น',
    allInSystem: 'ทั้งหมด',
    enabled: 'เปิด',
    colPermission: 'สิทธิ์',
    colType: 'ประเภท',
    colEnabled: 'เปิดใช้งาน',
    kindPage: 'เมนู / หน้า',
    kindAction: 'ปุ่ม / การทำงาน',
    search: 'ค้นหาสิทธิ์ / ระบบ / key',
    selectAll: 'เลือกทั้งหมด',
    clearAll: 'ล้างทั้งหมด',
    fullAccess: 'สิทธิ์เต็ม',
    reload: 'โหลดใหม่',
    actions: 'จัดการ',
    permUnit: 'สิทธิ์',
    more: 'เพิ่มเติม',
    selected: 'เลือกแล้ว',
    of: 'จาก',
    readOnly: 'คุณดูได้อย่างเดียว — ต้องมีสิทธิ์ "แก้ไขสิทธิ์ของ role" จึงจะแก้ไขได้',
    fullAccessOn: 'role นี้มีสิทธิ์เต็ม — เห็นทุกเมนูและทุกปุ่ม',
    fullAccessOff: 'ยกเลิกสิทธิ์เต็ม',
    matrixTitle: 'สิทธิ์ตามระบบ',
    matrixHint: 'เปิดสวิตช์ = แสดงเมนู/ปุ่มของระบบนั้น · ปิด = ซ่อน',
    system: 'ระบบ',
    wholeRow: 'ทั้งแถว',
    wholeColumn: 'ทั้งคอลัมน์',
    generalTitle: 'สิทธิ์ทั่วไป',
    generalHint: 'ปุ่มที่ใช้ร่วมกันทุกระบบ และเมนูระบบส่วนกลาง',
    noMatch: 'ไม่พบสิทธิ์ที่ตรงกับคำค้น',
    unsaved: 'มีการเปลี่ยนแปลงที่ยังไม่บันทึก',
    changes: 'รายการ',
    discard: 'ยกเลิก',
    save: 'บันทึก',
    saving: 'กำลังบันทึก...',
    invalidate: 'ลบ cache ของ role นี้',
    preload: 'Preload cache ทุก role',
    applyNote: 'สิทธิ์ใหม่มีผลกับเมนูและปุ่มเมื่อผู้ใช้โหลดหน้าเว็บใหม่หรือเข้าสู่ระบบใหม่',
    loading: 'กำลังโหลด...',
  },
  en: {
    role: 'Role',
    heroTitle: 'Permissions',
    heroSubtitle: 'Choose which menus and buttons each role can use — off = hidden',
    allInSystem: 'All',
    enabled: 'On',
    colPermission: 'Permission',
    colType: 'Type',
    colEnabled: 'Enabled',
    kindPage: 'Menu / page',
    kindAction: 'Button / action',
    search: 'Search permission / system / key',
    selectAll: 'Select all',
    clearAll: 'Clear all',
    fullAccess: 'Full access',
    reload: 'Reload',
    actions: 'Actions',
    permUnit: 'permissions',
    more: 'More',
    selected: 'Selected',
    of: 'of',
    readOnly: 'Read only — the "Edit role permissions" permission is required to make changes',
    fullAccessOn: 'This role has full access — every menu and button is visible',
    fullAccessOff: 'Remove full access',
    matrixTitle: 'Permissions by system',
    matrixHint: 'Switch on = menu/button shown · off = hidden',
    system: 'System',
    wholeRow: 'Row',
    wholeColumn: 'Whole column',
    generalTitle: 'General permissions',
    generalHint: 'Buttons shared by all systems and system-wide menus',
    noMatch: 'No permissions match the search',
    unsaved: 'You have unsaved changes',
    changes: 'changes',
    discard: 'Discard',
    save: 'Save',
    saving: 'Saving...',
    invalidate: 'Invalidate cache for this role',
    preload: 'Preload cache for all roles',
    applyNote: 'New permissions apply to menus and buttons after the user reloads the page or signs in again',
    loading: 'Loading...',
  },
};

export default function PermissionsSettingsPanel() {
  const { t, i18n: inst } = useTranslation();
  const SwalAlert = useSwalAlert();

  const authRole = useAuthStore((state) => state.role);
  const authPermissions = useAuthStore((state) => state.permissions) || [];
  const isThai = (inst.resolvedLanguage || inst.language || 'en').toLowerCase().startsWith('th');
  const L = isThai ? TEXT.th : TEXT.en;
  const canManagePermissions = checkPermission(authRole, authPermissions, 'permissions:edit');

  const [roles, setRoles] = useState<string[]>([]);
  const [allPermissions, setAllPermissions] = useState<string[]>([]);
  const [permissionMeta, setPermissionMeta] = useState<Record<string, PermissionItem>>({});
  const [selectedRole, setSelectedRole] = useState<string>('');
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
  const [originalPermissions, setOriginalPermissions] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [isRoleLoading, setIsRoleLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const menuRef = useRef<HTMLDivElement>(null);
  /** จำนวนสิทธิ์ของแต่ละ role (แสดงในตัวเลือก role) — 'full' = สิทธิ์เต็ม */
  const [roleSummary, setRoleSummary] = useState<Record<string, number | 'full'>>({});
  const summarize = (perms: string[]): number | 'full' => (perms.includes('*') ? 'full' : perms.filter((p) => p !== '*').length);

  const available = useMemo(() => new Set(allPermissions.filter((p) => p !== '*')), [allPermissions]);
  const isFullAccess = selectedPermissions.includes('*');
  const isDirty = !samePermissionSet(selectedPermissions, originalPermissions);
  const pending = isBootstrapping || isRoleLoading;
  const editable = !!selectedRole && canManagePermissions && !isFullAccess && !pending;
  const totalCount = available.size;
  const selectedCount = isFullAccess ? totalCount : selectedPermissions.filter((p) => available.has(p)).length;
  const changeCount = useMemo(() => {
    const a = new Set(selectedPermissions);
    const b = new Set(originalPermissions);
    return [...a].filter((x) => !b.has(x)).length + [...b].filter((x) => !a.has(x)).length;
  }, [selectedPermissions, originalPermissions]);

  const isOn = (key: string) => isFullAccess || selectedPermissions.includes(key);

  /** ชื่อสิทธิ์ตามภาษา — ตัดชื่อหมวดที่นำหน้าออก (เช่น "ระบบน้ำประปา: ดูรายงาน" → "ดูรายงาน") */
  const labelOf = (permission: string, prefixes: string[] = []) => {
    const meta = permissionMeta[permission];
    const raw = (isThai ? meta?.description_th || meta?.description_en : meta?.description_en || meta?.description_th) || permission;
    const prefix = prefixes.map((p) => `${p}: `).find((p) => raw.startsWith(p));
    return prefix ? raw.slice(prefix.length) : raw;
  };

  /* ---------- ค้นหา ---------- */
  const query = search.trim().toLowerCase();
  const matchKey = (key: string) => {
    if (!query) return true;
    const meta = permissionMeta[key];
    return [key, meta?.description_th ?? '', meta?.description_en ?? ''].some((v) => v.toLowerCase().includes(query));
  };

  const matrixRows = useMemo(
    () =>
      MATRIX_ROWS.map((row) => ({
        ...row,
        cells: Object.fromEntries(Object.entries(row.cells).filter(([, key]) => key && available.has(key))) as MatrixRow['cells'],
      }))
        .filter((row) => Object.keys(row.cells).length > 0)
        .filter((row) => !query || [row.th, row.en].some((v) => v.toLowerCase().includes(query)) || Object.values(row.cells).some((k) => k && matchKey(k))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [available, query, permissionMeta]
  );
  const matrixColumns = MATRIX_COLUMNS.filter((c) => matrixRows.some((r) => r.cells[c.id]));

  const generalCategories = useMemo(
    () =>
      groupPermissions([...available].filter((k) => !MATRIX_KEYS.has(k)))
        .map((c) => {
          const catHit = !query || [c.th, c.en].some((v) => v.toLowerCase().includes(query));
          return { ...c, items: catHit ? c.items : c.items.filter((i) => matchKey(i.key)) };
        })
        .filter((c) => c.items.length > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [available, query, permissionMeta]
  );

  /* ---------- โหลดข้อมูล ---------- */
  const loadRolePermissions = async (roleName: string) => {
    if (!roleName) return;
    setIsRoleLoading(true);
    setErrorMessage('');
    try {
      const response = await api.get<RolePermissionsResponse>(`${API_URL.ROLES_PERMISSIONS}/${encodeURIComponent(roleName)}`);
      const permissions = normalizePermissions(response.data?.permissions || []);
      setSelectedPermissions(permissions);
      setOriginalPermissions(permissions);
      setRoleSummary((m) => ({ ...m, [roleName]: summarize(permissions) }));
    } catch (error) {
      setErrorMessage(
        toErrorMessage(error, t('page.settings.panel.errors.load_permissions'), {
          forbiddenMessage: t('page.settings.panel.errors.forbidden'),
          notFoundMessage: t('page.settings.panel.errors.role_not_found'),
        })
      );
    } finally {
      setIsRoleLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      setIsBootstrapping(true);
      setErrorMessage('');
      try {
        const [rolesResponse, permissionsResponse] = await Promise.all([
          api.get<ApiListResponse>(API_URL.ROLES),
          api.get<ApiListResponse>(API_URL.PERMISSIONS),
        ]);
        const fetchedRoles = normalizePermissions(rolesResponse.data?.roles || []);
        const items = permissionsResponse.data?.permissions || [];
        if (!active) return;
        setRoles(fetchedRoles);
        setAllPermissions(normalizePermissions(items.map((item) => item.permission_key)));
        setPermissionMeta(Object.fromEntries(items.filter((item) => item.permission_key).map((item) => [item.permission_key, item])));
        // จำนวนสิทธิ์ของทุก role (ไม่รอ — โหลดเบื้องหลัง)
        fetchedRoles.forEach((r) => {
          api
            .get<RolePermissionsResponse>(`${API_URL.ROLES_PERMISSIONS}/${encodeURIComponent(r)}`)
            .then((res) => active && setRoleSummary((m) => ({ ...m, [r]: summarize(normalizePermissions(res.data?.permissions || [])) })))
            .catch(() => undefined);
        });
        const initialRole = fetchedRoles[0] || '';
        if (initialRole) {
          setSelectedRole(initialRole);
          await loadRolePermissions(initialRole);
        }
      } catch (error) {
        if (active) {
          setErrorMessage(
            toErrorMessage(error, t('page.settings.panel.errors.load_bootstrap'), {
              forbiddenMessage: t('page.settings.panel.errors.forbidden'),
              notFoundMessage: t('page.settings.panel.errors.role_not_found'),
            })
          );
        }
      } finally {
        if (active) setIsBootstrapping(false);
      }
    };
    void bootstrap();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ปิดเมนู "เพิ่มเติม" เมื่อคลิกนอกเมนู
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  /* ---------- การเลือก ---------- */
  const handleRoleChange = async (nextRole: string) => {
    if (nextRole === selectedRole) return;
    if (isDirty) {
      const res = await SwalAlert.confirm({ title: L.unsaved, message: isThai ? 'เปลี่ยน role โดยไม่บันทึก?' : 'Switch role without saving?' });
      if (!res.isConfirmed) return;
    }
    setSelectedRole(nextRole);
    await loadRolePermissions(nextRole);
  };

  /** เปิด/ปิดหลาย key พร้อมกัน */
  const setKeys = (keys: string[], on: boolean) => {
    setSelectedPermissions((current) => {
      const base = current.filter((value) => value !== '*');
      return on ? normalizePermissions([...base, ...keys]) : base.filter((value) => !keys.includes(value));
    });
  };
  const toggleKey = (key: string) => setKeys([key], !isOn(key));

  const handleSelectAll = () => setSelectedPermissions([...available]);
  const handleClear = () => setSelectedPermissions([]);
  const handleFullAccess = () => setSelectedPermissions(isFullAccess ? [] : ['*']);
  const handleDiscard = () => setSelectedPermissions(originalPermissions);

  const handleSave = async () => {
    if (!selectedRole) return;
    setIsSaving(true);
    setErrorMessage('');
    try {
      const payloadPermissions = isFullAccess ? ['*'] : normalizePermissions(selectedPermissions);
      const response = await api.put<RolePermissionsResponse>(`${API_URL.ROLES_PERMISSIONS}/${encodeURIComponent(selectedRole)}`, {
        permissions: payloadPermissions,
      });
      const saved = normalizePermissions(response.data?.permissions || payloadPermissions);
      setSelectedPermissions(saved);
      setOriginalPermissions(saved);
      setRoleSummary((m) => ({ ...m, [selectedRole]: summarize(saved) }));
      SwalAlert.Toast({ message: t('page.settings.panel.messages.saved_role', { role: selectedRole }) });
    } catch (error) {
      setErrorMessage(toErrorMessage(error, t('page.settings.panel.errors.save_permissions'), { forbiddenMessage: t('page.settings.panel.errors.forbidden') }));
    } finally {
      setIsSaving(false);
    }
  };

  const handleInvalidateCache = async () => {
    setMenuOpen(false);
    if (!selectedRole) return;
    try {
      await api.post(`${API_URL.ROLES_PERMISSIONS}/${encodeURIComponent(selectedRole)}/invalidate`);
      SwalAlert.Toast({ message: t('page.settings.panel.messages.invalidated_role', { role: selectedRole }) });
    } catch (error) {
      setErrorMessage(toErrorMessage(error, t('page.settings.panel.errors.invalidate_cache'), { forbiddenMessage: t('page.settings.panel.errors.forbidden') }));
    }
  };

  const handlePreloadCache = async () => {
    setMenuOpen(false);
    try {
      const response = await api.post<{ roles_loaded?: number }>(`${API_URL.ROLES_PERMISSIONS}/preload`);
      SwalAlert.Toast({ message: t('page.settings.panel.messages.preloaded_cache', { count: response.data?.roles_loaded ?? roles.length }) });
    } catch (error) {
      setErrorMessage(toErrorMessage(error, t('page.settings.panel.errors.preload_cache'), { forbiddenMessage: t('page.settings.panel.errors.forbidden') }));
    }
  };

  const nothingFound = !pending && matrixRows.length === 0 && generalCategories.length === 0;
  const pct = totalCount ? Math.round((selectedCount / totalCount) * 100) : 0;

  const roleLabel = (r: string) => {
    const s = roleSummary[r];
    return s === undefined ? '' : s === 'full' ? L.fullAccess : `${s} ${L.permUnit}`;
  };

  return (
    <div className="space-y-6 pb-12">
      {/* ===================== หัวหน้า (แบบเดียวกับหน้าตั้งค่าการรับข้อมูล) ===================== */}
      <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-500 text-white shadow-sm">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900 dark:text-white sm:text-2xl">{L.heroTitle}</h1>
              <div className="mt-1 text-sm text-gray-500 dark:text-gray-400">{L.heroSubtitle}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select value={selectedRole} onValueChange={(v) => void handleRoleChange(v)}>
              <SelectTrigger className="h-10 w-52 capitalize text-gray-700 dark:text-gray-300">
                <SelectValue placeholder={L.role} />
              </SelectTrigger>
              <SelectContent>
                {roles.map((r) => (
                  <SelectItem key={r} value={r}>
                    <span className="capitalize">{r}</span>
                    {roleLabel(r) && <span className="ml-2 text-xs text-gray-400">· {roleLabel(r)}</span>}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={L.search}
                className="h-10 w-60 rounded-lg border border-gray-300 bg-white pl-9 pr-8 text-sm text-gray-800 focus:border-brand-300 focus:outline-hidden focus:ring-3 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
              />
              {search && (
                <button type="button" onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-gray-400 hover:text-gray-600">
                  <X className="size-4" />
                </button>
              )}
            </div>

            <div className="relative" ref={menuRef}>
              <Button variant={{ light: 'neutral-soft', dark: 'neutral-soft-outline' }} endIcon={<ChevronDown className="h-4 w-4" />} onClick={() => setMenuOpen((v) => !v)}>
                {L.actions}
              </Button>
              {menuOpen && (
                <div className="absolute right-0 z-20 mt-2 w-60 overflow-hidden rounded-xl border border-gray-200 bg-white p-1 shadow-theme-lg dark:border-gray-700 dark:bg-gray-900">
                  {canManagePermissions && (
                    <>
                      <MenuItem disabled={!editable} onClick={() => { setMenuOpen(false); handleSelectAll(); }} icon={<Check className="size-4" />}>
                        {L.selectAll}
                      </MenuItem>
                      <MenuItem disabled={pending || !selectedPermissions.length} onClick={() => { setMenuOpen(false); handleClear(); }} icon={<Eraser className="size-4" />}>
                        {L.clearAll}
                      </MenuItem>
                      <MenuItem disabled={pending} onClick={() => { setMenuOpen(false); handleFullAccess(); }} icon={<Crown className="size-4" />}>
                        {isFullAccess ? L.fullAccessOff : L.fullAccess}
                      </MenuItem>
                      <div className="my-1 border-t border-gray-100 dark:border-gray-800" />
                    </>
                  )}
                  <MenuItem onClick={() => { setMenuOpen(false); void loadRolePermissions(selectedRole); }} icon={<RefreshCw className="size-4" />}>
                    {L.reload}
                  </MenuItem>
                  {canManagePermissions && (
                    <>
                      <MenuItem onClick={() => void handleInvalidateCache()} icon={<Eraser className="size-4" />}>
                        {L.invalidate}
                      </MenuItem>
                      <MenuItem onClick={() => void handlePreloadCache()} icon={<Server className="size-4" />}>
                        {L.preload}
                      </MenuItem>
                    </>
                  )}
                </div>
              )}
            </div>

            {canManagePermissions && (
              <Button variant="primary" startIcon={isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} onClick={() => void handleSave()} disabled={!isDirty || isSaving || pending}>
                {isSaving ? L.saving : L.save}
              </Button>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4 dark:border-gray-700">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="rounded-md bg-brand-50 px-2 py-0.5 text-xs font-bold capitalize text-brand-600 dark:bg-brand-500/10 dark:text-brand-400">{selectedRole || '-'}</span>
            <div className="h-1.5 w-32 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
              <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${pct}%` }} />
            </div>
            <span className="tabular-nums text-gray-600 dark:text-gray-300">
              {pending ? '–' : selectedCount} / {totalCount} {L.permUnit}
            </span>
            {pending && <Loader2 className="size-4 animate-spin text-gray-400" />}
            {isDirty && !pending && (
              <span className="rounded-full bg-warning-50 px-2.5 py-0.5 text-xs font-bold text-warning-700 dark:bg-warning-500/10 dark:text-warning-400">
                {L.unsaved} ({changeCount})
              </span>
            )}
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-gray-400 dark:text-gray-500">
            <Info className="size-3.5" /> {L.applyNote}
          </span>
        </div>
      </div>

      {/* ===================== ข้อความแจ้ง ===================== */}
      {!canManagePermissions && (
        <p className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-2.5 text-sm text-gray-600 dark:border-gray-800 dark:bg-white/[0.03] dark:text-gray-400">
          <Lock className="mr-2 inline size-4 align-[-3px]" />
          {L.readOnly}
        </p>
      )}
      {isFullAccess && !pending && (
        <p className="flex flex-wrap items-center gap-2 rounded-lg border border-warning-300 bg-warning-50 px-4 py-2.5 text-sm text-warning-700 dark:border-warning-500/30 dark:bg-warning-500/10 dark:text-warning-400">
          <Crown className="size-4" />
          <span className="flex-1">{L.fullAccessOn}</span>
          {canManagePermissions && (
            <button type="button" onClick={handleFullAccess} className="text-xs font-semibold hover:underline">
              {L.fullAccessOff}
            </button>
          )}
        </p>
      )}
      {errorMessage && (
        <p className="flex items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:border-red-800 dark:bg-red-500/10 dark:text-red-400">
          <AlertTriangle className="size-4" />
          <span className="flex-1">{errorMessage}</span>
          <button type="button" onClick={() => setErrorMessage('')} className="rounded p-0.5">
            <X className="size-4" />
          </button>
        </p>
      )}
      {nothingFound && (
        <div className="rounded-2xl border border-gray-200 bg-white px-4 py-10 text-center text-sm text-gray-400 shadow-sm dark:border-gray-800 dark:bg-white/[0.03]">{L.noMatch}</div>
      )}

      {/* ===================== ตาราง 1: สิทธิ์ตามระบบ ===================== */}
      {matrixRows.length > 0 && (
        <TableCard title={L.matrixTitle} hint={L.matrixHint} dim={pending}>
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs font-semibold text-gray-500 dark:border-gray-700 dark:bg-white/[0.02] dark:text-gray-400">
              <tr>
                <th className="px-4 py-3">{L.system}</th>
                {matrixColumns.map((col) => (
                  <th key={col.id} className="px-4 py-3 text-center" title={isThai ? col.hintTh : col.hintEn}>
                    {isThai ? col.th : col.en}
                  </th>
                ))}
                <th className="border-l border-gray-200 px-4 py-3 text-center dark:border-gray-700">{L.allInSystem}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {matrixRows.map((row) => {
                const keys = Object.values(row.cells).filter(Boolean) as string[];
                const n = keys.filter(isOn).length;
                return (
                  <tr key={row.id} className="hover:bg-gray-50/60 dark:hover:bg-white/[0.02]">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                          {CATEGORY_ICON[row.icon]}
                        </span>
                        <div>
                          <div className="font-semibold text-gray-900 dark:text-white">{isThai ? row.th : row.en}</div>
                          <div className="text-xs tabular-nums text-gray-500 dark:text-gray-400">
                            {L.enabled} {n} / {keys.length}
                          </div>
                        </div>
                      </div>
                    </td>
                    {matrixColumns.map((col) => {
                      const key = row.cells[col.id];
                      return (
                        <td key={col.id} className="px-4 py-3 text-center">
                          {key ? (
                            <Switch
                              checked={isOn(key)}
                              disabled={!editable}
                              onCheckedChange={(v) => setKeys([key], v)}
                              aria-label={`${isThai ? row.th : row.en} — ${labelOf(key, [row.th, row.en])}`}
                              title={`${labelOf(key, [row.th, row.en])} (${key})`}
                            />
                          ) : (
                            <span className="text-gray-300 dark:text-gray-600">—</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="border-l border-gray-100 px-4 py-3 text-center dark:border-gray-700">
                      <Switch
                        checked={n === keys.length}
                        disabled={!editable}
                        onCheckedChange={(v) => setKeys(keys, v)}
                        aria-label={`${L.allInSystem} ${isThai ? row.th : row.en}`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableCard>
      )}

      {/* ===================== ตาราง 2: สิทธิ์ทั่วไป ===================== */}
      {generalCategories.length > 0 && (
        <TableCard title={L.generalTitle} hint={L.generalHint} dim={pending}>
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs font-semibold text-gray-500 dark:border-gray-700 dark:bg-white/[0.02] dark:text-gray-400">
              <tr>
                <th className="px-4 py-3">{L.colPermission}</th>
                <th className="w-40 px-4 py-3">{L.colType}</th>
                <th className="w-32 px-4 py-3 text-center">{L.colEnabled}</th>
              </tr>
            </thead>
            {generalCategories.map((category) => {
              const keys = category.items.map((i) => i.key);
              const n = keys.filter(isOn).length;
              const catName = isThai ? category.th : category.en;
              return (
                <tbody key={category.id} className="divide-y divide-gray-100 border-b border-gray-200 last:border-b-0 dark:divide-gray-700 dark:border-gray-700">
                  {/* แถวหัวหมวด */}
                  <tr className="bg-gray-50/60 dark:bg-white/[0.015]">
                    <td colSpan={2} className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="text-gray-400">{CATEGORY_ICON[category.icon]}</span>
                        <span className="font-semibold text-gray-900 dark:text-white">{catName}</span>
                        <span className="text-xs tabular-nums text-gray-500 dark:text-gray-400">
                          · {L.enabled} {n} / {keys.length}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <Switch checked={n === keys.length} disabled={!editable} onCheckedChange={(v) => setKeys(keys, v)} aria-label={`${L.allInSystem} ${catName}`} />
                    </td>
                  </tr>
                  {category.items.map((item) => (
                    <tr key={item.key} className="hover:bg-gray-50/60 dark:hover:bg-white/[0.02]">
                      <td className="py-3 pl-11 pr-4">
                        <div className="font-medium text-gray-800 dark:text-gray-100">{labelOf(item.key, [category.th, category.en])}</div>
                        <div className="font-mono text-xs text-gray-500 dark:text-gray-400">{item.key}</div>
                      </td>
                      <td className="px-4 py-3">
                        {item.kind === 'page' ? (
                          <span className="rounded-md bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-700 dark:bg-sky-500/10 dark:text-sky-300">{L.kindPage}</span>
                        ) : (
                          <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">{L.kindAction}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <Switch checked={isOn(item.key)} disabled={!editable} onCheckedChange={(v) => setKeys([item.key], v)} aria-label={labelOf(item.key)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
        </TableCard>
      )}

      {/* ===================== แถบบันทึก (ลอยด้านล่างเมื่อมีการเปลี่ยนแปลง) ===================== */}
      {isDirty && canManagePermissions && (
        <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-gray-200 bg-white px-5 py-3 shadow-theme-lg dark:border-gray-700 dark:bg-gray-900">
          <span className="size-2 rounded-full bg-warning-500" />
          <span className="flex-1 text-sm text-gray-700 dark:text-gray-300">
            {L.unsaved} · <b className="capitalize">{selectedRole}</b> ({changeCount} {L.changes})
          </span>
          <Button variant={{ light: 'neutral-soft', dark: 'neutral-soft-outline' }} startIcon={<Undo2 className="h-4 w-4" />} onClick={handleDiscard} disabled={isSaving}>
            {L.discard}
          </Button>
          <Button variant="primary" startIcon={isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} onClick={() => void handleSave()} disabled={isSaving}>
            {isSaving ? L.saving : L.save}
          </Button>
        </div>
      )}
    </div>
  );
}

/* ===================== ชิ้นส่วนย่อย ===================== */

/** การ์ดตาราง — รูปแบบเดียวกับตารางในหน้าตั้งค่าการรับข้อมูล */
function TableCard({ title, hint, dim, children }: { title: string; hint: string; dim?: boolean; children: ReactNode }) {
  return (
    <div className={`overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-white/[0.03] ${dim ? 'pointer-events-none opacity-60' : ''}`}>
      <div className="border-b border-gray-200 px-4 py-3.5 dark:border-gray-700">
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">{title}</h2>
        <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{hint}</p>
      </div>
      <div className="custom-scrollbar overflow-x-auto">{children}</div>
    </div>
  );
}

function MenuItem({ children, icon, onClick, disabled }: { children: ReactNode; icon: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 dark:text-gray-300 dark:hover:bg-white/5"
    >
      <span className="text-gray-400">{icon}</span>
      {children}
    </button>
  );
}
