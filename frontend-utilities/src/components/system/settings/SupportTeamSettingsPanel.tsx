import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, GripVertical, Headset, ImagePlus, Loader2, Pencil, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { api, API_URL, axios } from '@/api';
import { Modal } from '@/components/ui/modal';
import Button from '@/components/ui/button/Button';
import useSwalAlert from '@/hooks/useSwalAlert';
import { useHasPermission } from '@/hooks/usePermission';
import { PermissionConfig } from '@/config/permission.config';
import { imagePath } from '@/utils/formatImagePath';
import type { SupportTeamMember } from '@_types/support_team';

type Draft = {
  name_th: string;
  name_en: string;
  role_th: string;
  role_en: string;
  profile_image: string | null;
};

const EMPTY_DRAFT: Draft = { name_th: '', name_en: '', role_th: '', role_en: '', profile_image: null };
const MAX_LEN = { name_th: 150, name_en: 150, role_th: 100, role_en: 100 } as const;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

const input =
  'h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-brand-400 focus:ring-4 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90';
const invalidCls = 'border-red-400 focus:border-red-500 focus:ring-red-500/10';

function errorDetail(err: unknown): string | undefined {
  if (axios.isAxiosError(err)) {
    const detail = err.response?.data?.detail;
    if (typeof detail === 'string') return detail;
  }
  return undefined;
}

function Field({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-gray-600 dark:text-gray-400">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </span>
      {children}
    </label>
  );
}

export default function SupportTeamSettingsPanel() {
  const { t, i18n } = useTranslation();
  const isEnglish = (i18n.resolvedLanguage || i18n.language || 'th').startsWith('en');
  const swal = useSwalAlert();

  const canCreate = useHasPermission(PermissionConfig.Modules.Settings.supportCreate);
  const canEdit = useHasPermission(PermissionConfig.Modules.Settings.supportEdit);
  const canDelete = useHasPermission(PermissionConfig.Modules.Settings.supportDelete);

  const [members, setMembers] = useState<SupportTeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  // จัดลำดับ (ลากวาง / ปุ่มขึ้น-ลง) — บันทึกทันทีที่เปลี่ยน
  const [dragId, setDragId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);
  const [reordering, setReordering] = useState(false);

  // ฟอร์มเพิ่ม/แก้ไข
  const [isOpen, setIsOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<SupportTeamMember[]>(API_URL.SUPPORT_TEAM);
      setMembers(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Error fetching support team:', err);
      swal.error({ message: t('support_team_settings.load_error') });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  // คืนหน่วยความจำของรูปพรีวิว
  useEffect(() => {
    return () => {
      if (previewUrl) window.URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) =>
      [m.name_th, m.name_en, m.role_th, m.role_en].some((v) => (v || '').toLowerCase().includes(q))
    );
  }, [members, query]);

  // จัดลำดับได้เมื่อมีสิทธิ์แก้ไข และไม่ได้กรองรายการด้วยการค้นหา
  const canReorder = canEdit && !query.trim() && members.length > 1;

  const saveOrder = async (next: SupportTeamMember[]) => {
    const prev = members;
    setMembers(next);
    setReordering(true);
    try {
      const res = await api.put<SupportTeamMember[]>(`${API_URL.SUPPORT_TEAM}/reorder`, { ids: next.map((m) => m.id) });
      if (Array.isArray(res.data)) setMembers(res.data);
      swal.Toast({ title: t('support_team_settings.order_saved') });
    } catch (err) {
      console.error('Error reordering support team:', err);
      setMembers(prev);
      swal.error({ message: errorDetail(err) || t('support_team_settings.order_error') });
      await load();
    } finally {
      setReordering(false);
    }
  };

  const moveMember = (fromId: number, toId: number) => {
    if (fromId === toId) return;
    const from = members.findIndex((m) => m.id === fromId);
    const to = members.findIndex((m) => m.id === toId);
    if (from < 0 || to < 0) return;
    const next = [...members];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    saveOrder(next);
  };

  const moveBy = (id: number, delta: -1 | 1) => {
    const index = members.findIndex((m) => m.id === id);
    const target = members[index + delta];
    if (index < 0 || !target) return;
    moveMember(id, target.id);
  };

  const endDrag = () => {
    setDragId(null);
    setOverId(null);
  };

  const errors = {
    name_th: !draft.name_th.trim(),
    name_en: !draft.name_en.trim(),
    role_th: !draft.role_th.trim(),
    role_en: !draft.role_en.trim(),
  };
  const hasErrors = Object.values(errors).some(Boolean);

  const resetImage = () => {
    setPendingFile(null);
    setPreviewUrl(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const openCreate = () => {
    setEditingId(null);
    setDraft(EMPTY_DRAFT);
    setTried(false);
    resetImage();
    setIsOpen(true);
  };

  const openEdit = (m: SupportTeamMember) => {
    setEditingId(m.id);
    setDraft({
      name_th: m.name_th || '',
      name_en: m.name_en || '',
      role_th: m.role_th || '',
      role_en: m.role_en || '',
      profile_image: m.profile_image || null,
    });
    setTried(false);
    resetImage();
    setIsOpen(true);
  };

  const closeModal = () => {
    if (saving) return;
    setIsOpen(false);
    resetImage();
  };

  const onPickFile = (file: File | undefined) => {
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) {
      swal.warning({ message: t('support_team_settings.image_type_error') });
      return;
    }
    if (file.size > IMAGE_MAX_BYTES) {
      swal.warning({ message: t('support_team_settings.image_size_error') });
      return;
    }
    setPendingFile(file);
    setPreviewUrl(window.URL.createObjectURL(file));
  };

  const removeImage = () => {
    resetImage();
    setDraft((d) => ({ ...d, profile_image: null }));
  };

  const save = async () => {
    setTried(true);
    if (hasErrors) return;
    setSaving(true);
    try {
      // อัปโหลดรูปตอนกดบันทึกเท่านั้น (กดยกเลิกจะไม่มีไฟล์ค้างใน storage)
      let profileImage = draft.profile_image;
      if (pendingFile) {
        const form = new FormData();
        form.append('file', pendingFile);
        const up = await api.post<{ profile_image: string }>(`${API_URL.SUPPORT_TEAM}/upload-image`, form, {
          headers: API_URL.CONTENT_TYPE_FORMDATA,
        });
        profileImage = up.data.profile_image;
      }

      const payload = {
        name_th: draft.name_th.trim(),
        name_en: draft.name_en.trim(),
        role_th: draft.role_th.trim(),
        role_en: draft.role_en.trim(),
        profile_image: profileImage || null,
      };

      if (editingId == null) {
        await api.post(API_URL.SUPPORT_TEAM, payload);
      } else {
        await api.put(`${API_URL.SUPPORT_TEAM}/${editingId}`, payload);
      }

      setIsOpen(false);
      resetImage();
      swal.Toast({ title: t('support_team_settings.saved') });
      await load();
    } catch (err) {
      console.error('Error saving support member:', err);
      swal.error({ message: errorDetail(err) || t('support_team_settings.save_error') });
    } finally {
      setSaving(false);
    }
  };

  const remove = async (m: SupportTeamMember) => {
    const name = isEnglish ? m.name_en || m.name_th : m.name_th || m.name_en;
    const res = await swal.confirm({
      title: t('support_team_settings.delete_title'),
      message: t('support_team_settings.delete_text', { name }),
      icon: 'warning',
    });
    if (!res.isConfirmed) return;
    try {
      await api.delete(`${API_URL.SUPPORT_TEAM}/${m.id}`);
      swal.Toast({ title: t('support_team_settings.deleted') });
      await load();
    } catch (err) {
      console.error('Error deleting support member:', err);
      swal.error({ message: errorDetail(err) || t('support_team_settings.delete_error') });
    }
  };

  const shownImage = previewUrl || imagePath(draft.profile_image);
  const hasImage = Boolean(previewUrl || draft.profile_image);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/10 dark:text-brand-400">
            <Headset className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-gray-800 dark:text-white/90">{t('support_team_settings.title')}</h3>
            <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">{t('support_team_settings.subtitle')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              className={`${input} w-56 pl-9`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('support_team_settings.search')}
            />
          </div>
          <Button variant="neutral-outline" onClick={load} disabled={loading} startIcon={<RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />}>
            {t('support_team_settings.reload')}
          </Button>
          {canCreate && (
            <Button variant="primary" onClick={openCreate} startIcon={<Plus className="h-4 w-4" />}>
              {t('support_team_settings.add')}
            </Button>
          )}
        </div>
      </div>

      {/* List */}
      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-3 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
          <span>{t('support_team_settings.count', { count: filtered.length })}</span>
          {canEdit && members.length > 1 && (
            <span className="flex items-center gap-1.5">
              {reordering && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {query.trim() ? t('support_team_settings.order_hint_search') : t('support_team_settings.order_hint')}
            </span>
          )}
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-sm text-gray-500 dark:text-gray-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t('support_team_settings.loading')}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-gray-500 dark:text-gray-400">
            {query ? t('support_team_settings.no_match') : t('support_team_settings.empty')}
          </div>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {filtered.map((m, index) => (
              <li
                key={m.id}
                draggable={canReorder && !reordering}
                onDragStart={(e) => {
                  setDragId(m.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  if (dragId == null) return;
                  e.preventDefault();
                  if (overId !== m.id) setOverId(m.id);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragId != null) moveMember(dragId, m.id);
                  endDrag();
                }}
                onDragEnd={endDrag}
                className={`flex items-center gap-4 px-5 py-3 transition-colors ${dragId === m.id ? 'opacity-40' : ''} ${
                  overId === m.id && dragId !== m.id ? 'bg-brand-50 dark:bg-brand-500/10' : ''
                }`}
              >
                {canReorder && (
                  <div className="flex shrink-0 items-center gap-1">
                    <GripVertical className="h-4 w-4 cursor-grab text-gray-400 active:cursor-grabbing" aria-label={t('support_team_settings.drag')} />
                    <span className="w-5 text-center text-xs font-medium text-gray-400">{index + 1}</span>
                    <div className="flex flex-col">
                      <button
                        type="button"
                        onClick={() => moveBy(m.id, -1)}
                        disabled={index === 0 || reordering}
                        title={t('support_team_settings.move_up')}
                        className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-brand-500 disabled:opacity-30 disabled:hover:bg-transparent dark:hover:bg-white/5"
                      >
                        <ChevronUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveBy(m.id, 1)}
                        disabled={index === filtered.length - 1 || reordering}
                        title={t('support_team_settings.move_down')}
                        className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-brand-500 disabled:opacity-30 disabled:hover:bg-transparent dark:hover:bg-white/5"
                      >
                        <ChevronDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
                <img
                  src={imagePath(m.profile_image)}
                  alt={m.name_en || m.name_th}
                  className="h-12 w-12 shrink-0 rounded-full border border-gray-200 object-cover dark:border-gray-700"
                  draggable={false}
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = '/polipharm.png';
                  }}
                />
                <div className="grid min-w-0 flex-1 gap-1 sm:grid-cols-2 sm:gap-4">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-gray-800 dark:text-white/90">{m.name_th}</p>
                    <p className="truncate text-sm text-gray-500 dark:text-gray-400">{m.name_en}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm text-gray-700 dark:text-gray-300">{m.role_th}</p>
                    <p className="truncate text-sm text-gray-500 dark:text-gray-400">{m.role_en}</p>
                  </div>
                </div>
                {(canEdit || canDelete) && (
                  <div className="flex shrink-0 items-center gap-1">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openEdit(m)}
                        title={t('support_team_settings.edit')}
                        className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-brand-500 dark:text-gray-400 dark:hover:bg-white/5"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => remove(m)}
                        title={t('support_team_settings.delete')}
                        className="rounded-lg p-2 text-gray-500 transition hover:bg-red-50 hover:text-red-500 dark:text-gray-400 dark:hover:bg-red-500/10"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Add / Edit modal */}
      <Modal isOpen={isOpen} onClose={closeModal} size="2xl">
        <div className="p-6">
          <h4 className="text-lg font-semibold text-gray-800 dark:text-white/90">
            {editingId == null ? t('support_team_settings.add_title') : t('support_team_settings.edit_title')}
          </h4>

          <div className="mt-5 flex flex-col gap-6 sm:flex-row">
            {/* Image */}
            <div className="flex shrink-0 flex-col items-center gap-2">
              <img
                src={shownImage}
                alt=""
                className="h-28 w-28 rounded-full border border-gray-200 object-cover dark:border-gray-700"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = '/polipharm.png';
                }}
              />
              <input
                ref={fileRef}
                type="file"
                accept={IMAGE_TYPES.join(',')}
                className="hidden"
                onChange={(e) => onPickFile(e.target.files?.[0])}
              />
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-brand-500 hover:bg-brand-50 dark:hover:bg-brand-500/10"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  {t('support_team_settings.pick_image')}
                </button>
                {hasImage && (
                  <button
                    type="button"
                    onClick={removeImage}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-white/5"
                  >
                    <X className="h-3.5 w-3.5" />
                    {t('support_team_settings.remove_image')}
                  </button>
                )}
              </div>
              <p className="text-[11px] text-gray-400">{t('support_team_settings.image_hint')}</p>
            </div>

            {/* Fields */}
            <div className="grid flex-1 gap-4 sm:grid-cols-2">
              {(['name_th', 'name_en', 'role_th', 'role_en'] as const).map((key) => (
                <Field key={key} label={t(`support_team_settings.fields.${key}`)} required>
                  <input
                    className={`${input} ${tried && errors[key] ? invalidCls : ''}`}
                    value={draft[key]}
                    maxLength={MAX_LEN[key]}
                    onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
                  />
                </Field>
              ))}
            </div>
          </div>

          {tried && hasErrors && <p className="mt-3 text-xs text-red-500">{t('support_team_settings.required')}</p>}

          <div className="mt-6 flex justify-end gap-2">
            <Button variant="neutral-outline" onClick={closeModal} disabled={saving}>
              {t('swal.buttons.cancel')}
            </Button>
            <Button variant="primary" onClick={save} disabled={saving} startIcon={saving ? <Loader2 className="h-4 w-4 animate-spin" /> : undefined}>
              {t('support_team_settings.save')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
