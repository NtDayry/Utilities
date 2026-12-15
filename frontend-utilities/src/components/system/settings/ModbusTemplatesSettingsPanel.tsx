import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeftRight, ChevronDown, ChevronsDownUp, ChevronsUpDown, Copy, Cpu, Download, Droplets, Flame, Fuel, Gauge, Loader2, Pencil, Plus, RefreshCw, RotateCcw, Search, Snowflake, Sun, Trash2, Upload, X, type LucideIcon } from 'lucide-react';
import { axios } from '@/api';
import { Modal } from '@/components/ui/modal';
import Button from '@/components/ui/button/Button';
import useSwalAlert from '@/hooks/useSwalAlert';
import { usePermissionChecker } from '@/hooks/usePermission';
import { RegFields } from '@/components/common/modbus/ModbusParts';
import { NumInput } from '@/components/water-supply/water-system/WaterSystemFormParts';
import {
  createModbusTemplate,
  deleteModbusTemplate,
  getModbusTemplates,
  resetModbusTemplate,
  restoreModbusTemplates,
  updateModbusTemplate,
} from '@/api/utilities/utilitiesApi';
import { EL_FIELDS, FIELD_KEY, FIELD_KINDS, MAX_FIELDS, defaultModbus, elField } from '@/lib/points/model';
import type { FieldKind, ModbusReg, ModbusTemplate, PointDomain, PointField } from '@/types/point.types';

/**
 * แท็บ "ชุด register (Modbus)" ในหน้าตั้งค่า — จัดการชุด register สำเร็จรูปที่ปุ่ม "ใช้ชุดนี้" ในหน้าตั้งค่าการรับข้อมูลใช้
 *   ชุดตั้งต้น (จากโค้ด) แก้ / ลบได้ ; "คืนค่าเดิม" = กลับเป็นค่าจากโค้ด ; "คืนชุดตั้งต้น" = ใส่ชุดตั้งต้นที่ถูกลบกลับมา
 *   แก้ / ลบชุดของระบบไหนต้องมีสิทธิ์ตั้งค่าของระบบนั้น (<domain>:settings) — backend ตรวจซ้ำ
 */

const DOMAINS: PointDomain[] = ['electrical', 'wastewater', 'boiler', 'solar', 'chiller'];
const ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

const input =
  'h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-brand-400 focus:ring-4 focus:ring-brand-500/10 disabled:opacity-60 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90';
const cell =
  'h-9 w-full rounded-lg border border-gray-300 bg-transparent px-2 text-sm font-mono text-gray-800 outline-none focus:border-brand-300 focus:ring-2 focus:ring-brand-500/20 disabled:opacity-40 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90';
const invalidCls = 'border-red-400 focus:border-red-500 focus:ring-red-500/10';
const REG_GRID = 'grid grid-cols-[3.5rem_5rem_6.75rem_5rem_4.75rem] gap-1.5';

function errorDetail(err: unknown): string | undefined {
  if (axios.isAxiosError(err)) {
    const detail = err.response?.data?.detail;
    if (typeof detail === 'string') return detail;
    if (detail && typeof detail === 'object' && detail.errors) return Object.entries(detail.errors).map(([k, v]) => `${k}: ${v}`).join(', ');
  }
  return undefined;
}

function Field({ label, required, hint, error, className = '', children }: { label: string; required?: boolean; hint?: string; error?: string; className?: string; children: ReactNode }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-xs font-medium text-gray-600 dark:text-gray-400">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </span>
      {children}
      {error ? <span className="mt-1 block text-xs text-red-500">{error}</span> : hint ? <span className="mt-1 block text-xs text-gray-400">{hint}</span> : null}
    </label>
  );
}

/** กลุ่มที่แสดงในรายการ — แยกตามชนิดอุปกรณ์ (ไฟฟ้าแตกเป็น มิเตอร์ / เครื่องปั่นไฟ / ATS จาก id + ชื่อ) */
type GroupKey = 'meter' | 'generator' | 'ats' | 'solar' | 'wastewater' | 'boiler' | 'chiller';
const GROUPS: { key: GroupKey; icon: LucideIcon; tone: string }[] = [
  { key: 'meter', icon: Gauge, tone: 'bg-brand-50 text-brand-500 dark:bg-brand-500/10' },
  { key: 'generator', icon: Fuel, tone: 'bg-orange-50 text-orange-500 dark:bg-orange-500/10' },
  { key: 'ats', icon: ArrowLeftRight, tone: 'bg-violet-50 text-violet-500 dark:bg-violet-500/10' },
  { key: 'solar', icon: Sun, tone: 'bg-amber-50 text-amber-500 dark:bg-amber-500/10' },
  { key: 'wastewater', icon: Droplets, tone: 'bg-sky-50 text-sky-500 dark:bg-sky-500/10' },
  { key: 'boiler', icon: Flame, tone: 'bg-red-50 text-red-500 dark:bg-red-500/10' },
  { key: 'chiller', icon: Snowflake, tone: 'bg-cyan-50 text-cyan-500 dark:bg-cyan-500/10' },
];
const GEN_RE = /(^|[^a-z])(dse|genset|generator|gen_)|เครื่องปั่นไฟ|เครื่องกำเนิด/i;
const ATS_RE = /(^|[^a-z])ats|transfer switch|สวิตช์สลับ/i;
function groupOf(tpl: ModbusTemplate): GroupKey {
  const d = tpl.domains[0];
  if (d !== 'electrical') return d;
  const text = `${tpl.id} ${tpl.name} ${tpl.nameEn ?? ''}`;
  if (GEN_RE.test(text)) return 'generator';
  if (ATS_RE.test(text)) return 'ats';
  return 'meter';
}
const COLLAPSE_KEY = 'modbus-templates:collapsed';
function loadCollapsed(): Set<GroupKey> {
  try {
    const x = JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '[]');
    return new Set(Array.isArray(x) ? x : []);
  } catch {
    return new Set();
  }
}

const regCount = (tpl: ModbusTemplate) => tpl.fields.filter((f) => f.reg).length;
const usedCount = (tpl: ModbusTemplate) => tpl.fields.filter((f) => f.reg && f.enabled).length;
const hex = (n: number) => `0x${n.toString(16).toUpperCase().padStart(4, '0')}`;

/** ชุดใหม่ว่าง: ไฟฟ้า = ครบทุกค่าตาม EL_FIELDS (ปิดไว้) ; ระบบอื่น = ไม่มีแถว */
function blankTemplate(domain: PointDomain): ModbusTemplate {
  return {
    id: '',
    name: '',
    nameEn: '',
    notes: '',
    domains: [domain],
    modbus: { ...defaultModbus(), unitId: 1 },
    fields: domain === 'electrical' ? EL_FIELDS.map(([key]) => ({ ...elField(key), path: '' })) : [],
  };
}

/** ไฟฟ้า: เติม key ที่ขาดให้ครบตาม EL_FIELDS (ลำดับเดียวกับหน้าแก้ไขจุด) */
function completeEl(fields: PointField[]): PointField[] {
  const by = new Map(fields.map((f) => [f.key, f]));
  return EL_FIELDS.map(([key]) => by.get(key) ?? { ...elField(key), path: '' });
}

function newFreeField(n: number): PointField {
  return { key: `value_${n}`, enabled: true, path: '', scale: 1, offset: 0, unit: '', dp: 1, kind: 'value', name: '', nameEn: '', chart: true, featured: false };
}

export default function ModbusTemplatesSettingsPanel() {
  const { t, i18n } = useTranslation();
  const isEn = (i18n.resolvedLanguage || i18n.language || 'th').startsWith('en');
  const swal = useSwalAlert();
  const can = usePermissionChecker();
  const canDomain = useCallback((d: PointDomain) => can(`${d}:settings`), [can]);
  const canAny = DOMAINS.some(canDomain);

  const [items, setItems] = useState<ModbusTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [domainFilter, setDomainFilter] = useState<PointDomain | ''>('');
  const [editing, setEditing] = useState<{ tpl: ModbusTemplate; isNew: boolean } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<GroupKey>>(loadCollapsed);
  const saveCollapsed = (next: Set<GroupKey>) => {
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...next]));
    } catch {
      /* ignore */
    }
  };
  const toggleGroup = (g: GroupKey) => {
    const next = new Set(collapsed);
    if (next.has(g)) next.delete(g);
    else next.add(g);
    saveCollapsed(next);
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await getModbusTemplates());
    } catch (err) {
      console.error('[modbus templates] load failed', err);
      swal.error({ message: t('modbus_templates.load_error') });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  useEffect(() => {
    load();
  }, [load]);

  const name = (tpl: ModbusTemplate) => (isEn && tpl.nameEn ? tpl.nameEn : tpl.name);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(
      (x) => (!domainFilter || x.domains.includes(domainFilter)) && (!q || [x.id, x.name, x.nameEn ?? '', x.notes ?? ''].some((v) => v.toLowerCase().includes(q))),
    );
  }, [items, query, domainFilter]);
  const grouped = useMemo(
    () =>
      GROUPS.map((g) => ({
        ...g,
        items: filtered.filter((x) => groupOf(x) === g.key).sort((a, b) => name(a).localeCompare(name(b), isEn ? 'en' : 'th')),
      })).filter((g) => g.items.length > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filtered, isEn],
  );
  /** กำลังค้นหา → เปิดทุกกลุ่มที่มีผล ไม่สนสถานะพับ */
  const searching = query.trim() !== '';
  const isOpen = (g: GroupKey) => searching || !collapsed.has(g);
  const allOpen = grouped.every((g) => isOpen(g.key));

  const openNew = () => setEditing({ tpl: blankTemplate(domainFilter || 'electrical'), isNew: true });
  const openEdit = (tpl: ModbusTemplate) =>
    setEditing({ tpl: { ...tpl, fields: tpl.domains[0] === 'electrical' ? completeEl(tpl.fields) : tpl.fields }, isNew: false });
  const openCopy = (tpl: ModbusTemplate) => {
    let id = `${tpl.id}_copy`.slice(0, 64);
    for (let n = 2; items.some((x) => x.id === id); n++) id = `${tpl.id}_copy${n}`.slice(0, 64);
    setEditing({
      tpl: { ...tpl, id, builtin: false, name: `${tpl.name} (${t('modbus_templates.copy_suffix')})`, nameEn: tpl.nameEn ? `${tpl.nameEn} (copy)` : '' },
      isNew: true,
    });
  };

  const remove = async (tpl: ModbusTemplate) => {
    const res = await swal.confirm({
      title: t('modbus_templates.delete_title'),
      message: t(tpl.builtin ? 'modbus_templates.delete_builtin_text' : 'modbus_templates.delete_text', { name: name(tpl) }),
      icon: 'warning',
    });
    if (!res.isConfirmed) return;
    try {
      await deleteModbusTemplate(tpl.id);
      swal.Toast({ title: t('modbus_templates.deleted') });
      await load();
    } catch (err) {
      swal.error({ message: errorDetail(err) || t('modbus_templates.save_error') });
    }
  };

  const reset = async (tpl: ModbusTemplate) => {
    const res = await swal.confirm({ title: t('modbus_templates.reset_title'), message: t('modbus_templates.reset_text', { name: name(tpl) }), icon: 'question' });
    if (!res.isConfirmed) return;
    try {
      await resetModbusTemplate(tpl.id);
      swal.Toast({ title: t('modbus_templates.reset_done') });
      await load();
    } catch (err) {
      swal.error({ message: errorDetail(err) || t('modbus_templates.save_error') });
    }
  };

  const restore = async () => {
    try {
      const r = await restoreModbusTemplates();
      setItems(r.templates);
      swal.Toast({ title: r.added.length ? t('modbus_templates.restored', { count: r.added.length }) : t('modbus_templates.restored_none') });
    } catch (err) {
      swal.error({ message: errorDetail(err) || t('modbus_templates.save_error') });
    }
  };

  const exportJson = (tpl: ModbusTemplate) => {
    const data: Partial<ModbusTemplate> = { ...tpl };
    delete data.builtin;
    delete data.updatedAt;
    delete data.updatedBy;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = window.URL.createObjectURL(blob);
    a.download = `modbus-template-${tpl.id}.json`;
    a.click();
    window.URL.revokeObjectURL(a.href);
  };

  const onSaved = async () => {
    setEditing(null);
    await load();
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/10">
              <Cpu className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-semibold text-gray-800 dark:text-white/90">{t('modbus_templates.title')}</h3>
              <p className="text-sm text-gray-500 dark:text-gray-400">{t('modbus_templates.subtitle')}</p>
            </div>
          </div>
          {canAny && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="neutral-outline" onClick={restore} startIcon={<RotateCcw className="h-4 w-4" />}>
                {t('modbus_templates.restore_builtins')}
              </Button>
              <Button size="sm" variant="neutral-outline" onClick={() => setImportOpen(true)} startIcon={<Upload className="h-4 w-4" />}>
                {t('modbus_templates.import')}
              </Button>
              <Button size="sm" onClick={openNew} startIcon={<Plus className="h-4 w-4" />}>
                {t('modbus_templates.add')}
              </Button>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <div className="relative min-w-[14rem] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input className={`${input} pl-9`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('modbus_templates.search')} />
          </div>
          <select className={input.replace('w-full', 'w-44')} value={domainFilter} onChange={(e) => setDomainFilter(e.target.value as PointDomain | '')}>
            <option value="">{t('modbus_templates.all_domains')}</option>
            {DOMAINS.map((d) => (
              <option key={d} value={d}>
                {t(`modbus_templates.domain.${d}`)}
              </option>
            ))}
          </select>
          {grouped.length > 1 && !searching && (
            <Button
              size="sm"
              variant="neutral-outline"
              onClick={() => saveCollapsed(allOpen ? new Set(grouped.map((g) => g.key)) : new Set())}
              startIcon={allOpen ? <ChevronsDownUp className="h-4 w-4" /> : <ChevronsUpDown className="h-4 w-4" />}
            >
              {allOpen ? t('modbus_templates.collapse_all') : t('modbus_templates.expand_all')}
            </Button>
          )}
          <Button size="sm" variant="neutral-outline" onClick={load} startIcon={<RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />}>
            {t('modbus_templates.reload')}
          </Button>
        </div>
      </div>

      {loading && !items.length ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-gray-200 p-10 text-sm text-gray-500 dark:border-gray-800">
          <Loader2 className="h-4 w-4 animate-spin" /> {t('modbus_templates.loading')}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-300 p-10 text-center text-sm text-gray-500 dark:border-gray-700">{t('modbus_templates.empty')}</div>
      ) : (
        <div className="space-y-3">
          {grouped.map((g) => {
            const open = isOpen(g.key);
            const Icon = g.icon;
            return (
              <section key={g.key} className="rounded-2xl border border-gray-200 bg-gray-50/60 dark:border-gray-800 dark:bg-white/[0.02]" data-template-group={g.key}>
                <button
                  type="button"
                  onClick={() => !searching && toggleGroup(g.key)}
                  aria-expanded={open}
                  className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left hover:bg-gray-100/70 dark:hover:bg-white/[0.03]"
                >
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${g.tone}`}>
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-gray-800 dark:text-white/90">{t(`modbus_templates.group.${g.key}`)}</span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-gray-500 ring-1 ring-gray-200 dark:bg-gray-900 dark:text-gray-400 dark:ring-gray-700">{g.items.length}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-gray-500 dark:text-gray-400">{t(`modbus_templates.group_hint.${g.key}`)}</span>
                  </span>
                  {!searching && <ChevronDown className={`h-5 w-5 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />}
                </button>
                {open && (
        <div className="grid gap-3 px-3 pb-3 lg:grid-cols-2">
          {g.items.map((tpl) => {
            const d = tpl.domains[0];
            const editable = canDomain(d);
            return (
              <div key={tpl.id} className="flex flex-col rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-white/[0.03]" data-template-id={tpl.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">{t(`modbus_templates.domain.${d}`)}</span>
                      {tpl.builtin && <span className="rounded-md bg-brand-50 px-1.5 py-0.5 text-[11px] font-medium text-brand-600 dark:bg-brand-500/10 dark:text-brand-300">{t('modbus_templates.builtin')}</span>}
                      <span className="font-mono text-[11px] text-gray-400">{tpl.id}</span>
                    </div>
                    <h4 className="mt-1 text-sm font-semibold text-gray-800 dark:text-white/90">{name(tpl)}</h4>
                    {tpl.notes && <p className="mt-1 line-clamp-2 text-xs text-gray-500 dark:text-gray-400">{tpl.notes}</p>}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
                  <span>{t('modbus_templates.registers', { used: usedCount(tpl), count: regCount(tpl) })}</span>
                  <span>
                    Unit ID {tpl.modbus.unitId ?? 0} · Port {tpl.modbus.port} · {t('modbus_templates.poll_short', { sec: tpl.modbus.pollSec })}
                  </span>
                  {tpl.modbus.host && <span className="font-mono">{tpl.modbus.host}</span>}
                  {tpl.updatedBy && tpl.updatedAt && (
                    <span>{t('modbus_templates.updated', { by: tpl.updatedBy, at: new Date(tpl.updatedAt).toLocaleString(isEn ? 'en-GB' : 'th-TH') })}</span>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-gray-100 pt-3 dark:border-gray-800">
                  <Button size="sm" variant="neutral-outline" onClick={() => openEdit(tpl)} startIcon={<Pencil className="h-3.5 w-3.5" />}>
                    {editable ? t('modbus_templates.edit') : t('modbus_templates.view')}
                  </Button>
                  {canAny && (
                    <Button size="sm" variant="neutral-outline" onClick={() => openCopy(tpl)} startIcon={<Copy className="h-3.5 w-3.5" />}>
                      {t('modbus_templates.duplicate')}
                    </Button>
                  )}
                  <Button size="sm" variant="neutral-outline" onClick={() => exportJson(tpl)} startIcon={<Download className="h-3.5 w-3.5" />}>
                    JSON
                  </Button>
                  {editable && tpl.builtin && (
                    <Button size="sm" variant="neutral-outline" onClick={() => reset(tpl)} startIcon={<RotateCcw className="h-3.5 w-3.5" />}>
                      {t('modbus_templates.reset')}
                    </Button>
                  )}
                  {editable && (
                    <button
                      type="button"
                      onClick={() => remove(tpl)}
                      className="ml-auto inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> {t('modbus_templates.delete')}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {editing && (
        <TemplateEditor
          initial={editing.tpl}
          isNew={editing.isNew}
          readOnly={!canDomain(editing.tpl.domains[0])}
          canDomain={canDomain}
          existingIds={items.map((x) => x.id)}
          onClose={() => setEditing(null)}
          onSaved={onSaved}
        />
      )}
      {importOpen && (
        <ImportDialog
          onClose={() => setImportOpen(false)}
          onParsed={(tpl) => {
            setImportOpen(false);
            setEditing({ tpl: { ...tpl, builtin: false, fields: tpl.domains[0] === 'electrical' ? completeEl(tpl.fields) : tpl.fields }, isNew: true });
          }}
        />
      )}
    </div>
  );
}

/** นำเข้าจาก JSON (ไฟล์ที่กด "JSON" ส่งออก หรือวางข้อความ) → เปิดฟอร์มเพิ่มชุดใหม่ให้ตรวจก่อนบันทึก */
function ImportDialog({ onClose, onParsed }: { onClose: () => void; onParsed: (tpl: ModbusTemplate) => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const parse = () => {
    try {
      const x = JSON.parse(text);
      if (!x || typeof x !== 'object' || !Array.isArray(x.fields) || !Array.isArray(x.domains) || !DOMAINS.includes(x.domains[0])) throw new Error('shape');
      onParsed({
        id: String(x.id ?? ''),
        name: String(x.name ?? ''),
        nameEn: String(x.nameEn ?? ''),
        notes: String(x.notes ?? ''),
        domains: [x.domains[0]],
        modbus: { ...defaultModbus(), ...(x.modbus ?? {}) },
        fields: x.fields,
      });
    } catch {
      setError(t('modbus_templates.import_error'));
    }
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setText(await f.text());
    setError('');
  };
  return (
    <Modal isOpen onClose={onClose} size="2xl">
      <div className="p-6">
        <h4 className="text-lg font-semibold text-gray-800 dark:text-white/90">{t('modbus_templates.import_title')}</h4>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{t('modbus_templates.import_hint')}</p>
        <input type="file" accept="application/json,.json" className="mt-4 block text-sm" onChange={(e) => onFile(e.target.files?.[0])} />
        <textarea
          className={`${input} mt-3 h-64 py-2 font-mono text-xs`}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError('');
          }}
          placeholder='{"id": "...", "name": "...", "domains": ["electrical"], "modbus": {...}, "fields": [...]}'
        />
        {error && <p className="mt-2 text-sm text-red-500">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Button size="sm" variant="neutral-outline" onClick={onClose}>
            {t('modbus_templates.cancel')}
          </Button>
          <Button size="sm" onClick={parse} disabled={!text.trim()}>
            {t('modbus_templates.import_next')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

type Errors = Partial<Record<'id' | 'name' | 'fields', string>> & { rows?: Record<number, string> };

function validate(tpl: ModbusTemplate, isNew: boolean, existingIds: string[], t: (k: string) => string): Errors {
  const e: Errors = {};
  if (!ID_RE.test(tpl.id)) e.id = t('modbus_templates.err.id');
  else if (isNew && existingIds.includes(tpl.id)) e.id = t('modbus_templates.err.id_taken');
  if (!tpl.name.trim()) e.name = t('modbus_templates.err.name');
  if (!tpl.fields.some((f) => f.reg)) e.fields = t('modbus_templates.err.no_registers');
  if (tpl.domains[0] !== 'electrical') {
    const rows: Record<number, string> = {};
    const seen = new Set<string>();
    tpl.fields.forEach((f, i) => {
      if (!FIELD_KEY.test(f.key)) rows[i] = t('modbus_templates.err.key');
      else if (seen.has(f.key)) rows[i] = t('modbus_templates.err.key_dup');
      seen.add(f.key);
    });
    if (Object.keys(rows).length) e.rows = rows;
  }
  return e;
}

function TemplateEditor({
  initial,
  isNew,
  readOnly,
  canDomain,
  existingIds,
  onClose,
  onSaved,
}: {
  initial: ModbusTemplate;
  isNew: boolean;
  readOnly: boolean;
  canDomain: (d: PointDomain) => boolean;
  existingIds: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isEn = (i18n.resolvedLanguage || i18n.language || 'th').startsWith('en');
  const swal = useSwalAlert();
  const [tpl, setTpl] = useState<ModbusTemplate>(initial);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const domain = tpl.domains[0];
  const isEl = domain === 'electrical';
  const errors = validate(tpl, isNew, existingIds, t);
  const hasErrors = Object.keys(errors).length > 0;
  const set = (patch: Partial<ModbusTemplate>) => setTpl((x) => ({ ...x, ...patch }));
  const setModbus = (patch: Partial<ModbusTemplate['modbus']>) => setTpl((x) => ({ ...x, modbus: { ...x.modbus, ...patch } }));
  const setField = (i: number, patch: Partial<PointField>) => setTpl((x) => ({ ...x, fields: x.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) }));
  const removeField = (i: number) => setTpl((x) => ({ ...x, fields: x.fields.filter((_, j) => j !== i) }));
  const addField = () => setTpl((x) => ({ ...x, fields: [...x.fields, newFreeField(x.fields.length + 1)] }));
  const changeDomain = (d: PointDomain) => setTpl((x) => ({ ...x, domains: [d], fields: d === 'electrical' ? blankTemplate('electrical').fields : x.domains[0] === 'electrical' ? [] : x.fields }));

  const save = async () => {
    setTried(true);
    if (hasErrors || readOnly) return;
    setSaving(true);
    try {
      const body: ModbusTemplate = { ...tpl, id: tpl.id.trim(), name: tpl.name.trim(), nameEn: (tpl.nameEn ?? '').trim() };
      if (isNew) await createModbusTemplate(body);
      else await updateModbusTemplate(body);
      swal.Toast({ title: t('modbus_templates.saved') });
      onSaved();
    } catch (err) {
      swal.error({ message: errorDetail(err) || t('modbus_templates.save_error') });
    } finally {
      setSaving(false);
    }
  };

  const label = (f: PointField) => (isEl ? t(`points.el_field.${f.key}`) : (isEn && f.nameEn) || f.name || f.key);
  const defaultUnit = tpl.modbus.unitId ?? 1;

  return (
    <Modal isOpen onClose={onClose} size="6xl">
      <div className="flex max-h-[90vh] flex-col">
        <div className="border-b border-gray-100 p-6 pb-4 dark:border-gray-800">
          <h4 className="text-lg font-semibold text-gray-800 dark:text-white/90">
            {readOnly ? t('modbus_templates.view_title') : isNew ? t('modbus_templates.add_title') : t('modbus_templates.edit_title')}
          </h4>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{t('modbus_templates.editor_hint')}</p>
        </div>

        <div className="custom-scrollbar flex-1 space-y-5 overflow-y-auto p-6">
          <fieldset disabled={readOnly} className="grid gap-4 md:grid-cols-2">
            <Field label={t('modbus_templates.f.id')} required hint={t('modbus_templates.f.id_hint')} error={tried ? errors.id : undefined}>
              <input className={`${input} font-mono ${tried && errors.id ? invalidCls : ''}`} value={tpl.id} disabled={!isNew} onChange={(e) => set({ id: e.target.value.toLowerCase() })} placeholder="entes_mpr60s" />
            </Field>
            <Field label={t('modbus_templates.f.domain')} required>
              <select className={input} value={domain} disabled={!isNew} onChange={(e) => changeDomain(e.target.value as PointDomain)}>
                {DOMAINS.filter((d) => d === domain || canDomain(d)).map((d) => (
                  <option key={d} value={d}>
                    {t(`modbus_templates.domain.${d}`)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('modbus_templates.f.name')} required error={tried ? errors.name : undefined}>
              <input className={`${input} ${tried && errors.name ? invalidCls : ''}`} value={tpl.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label={t('modbus_templates.f.name_en')}>
              <input className={input} value={tpl.nameEn ?? ''} onChange={(e) => set({ nameEn: e.target.value })} />
            </Field>
            <Field label={t('modbus_templates.f.notes')} className="md:col-span-2">
              <textarea className={`${input} h-20 py-2`} value={tpl.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} />
            </Field>
          </fieldset>

          <fieldset disabled={readOnly} className="rounded-xl border border-gray-200 p-4 dark:border-gray-800">
            <legend className="px-1 text-sm font-semibold text-gray-700 dark:text-gray-300">{t('modbus_templates.f.device')}</legend>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Field label={t('modbus_templates.f.host')} hint={t('modbus_templates.f.host_hint')} className="lg:col-span-2">
                <input className={`${input} font-mono`} value={tpl.modbus.host} onChange={(e) => setModbus({ host: e.target.value.trim() })} />
              </Field>
              <Field label="Port">
                <NumInput className={input} value={tpl.modbus.port} min={1} onChange={(n) => setModbus({ port: Number.isFinite(n) ? Math.min(65535, Math.max(1, Math.round(n))) : 502 })} />
              </Field>
              <Field label={t('points.modbus.unit_default')}>
                <NumInput className={input} value={tpl.modbus.unitId ?? 0} min={0} onChange={(n) => setModbus({ unitId: Number.isFinite(n) ? Math.min(255, Math.max(0, Math.round(n))) : 0 })} />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label={t('points.modbus.poll')}>
                  <NumInput className={input} value={tpl.modbus.pollSec} min={1} onChange={(n) => setModbus({ pollSec: Number.isFinite(n) ? Math.min(3600, Math.max(1, n)) : 10 })} />
                </Field>
                <Field label={t('points.modbus.timeout')}>
                  <NumInput className={input} value={tpl.modbus.timeoutSec} min={0.5} onChange={(n) => setModbus({ timeoutSec: Number.isFinite(n) ? Math.min(30, Math.max(0.5, n)) : 3 })} />
                </Field>
              </div>
            </div>
          </fieldset>

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h5 className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                {t('modbus_templates.f.registers')}{' '}
                <span className="font-normal text-gray-400">{t('modbus_templates.registers', { used: usedCount(tpl), count: regCount(tpl) })}</span>
              </h5>
              {!isEl && !readOnly && tpl.fields.length < MAX_FIELDS && (
                <Button size="sm" variant="neutral-outline" onClick={addField} startIcon={<Plus className="h-3.5 w-3.5" />}>
                  {t('modbus_templates.add_row')}
                </Button>
              )}
            </div>
            <p className="mb-2 text-xs text-gray-400">{t('modbus_templates.registers_hint')}</p>
            {tried && errors.fields && <p className="mb-2 text-sm text-red-500">{errors.fields}</p>}
            <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
              <table className="w-full min-w-[60rem] text-sm">
                <thead className="bg-gray-50 text-[11px] font-semibold text-gray-500 dark:bg-white/[0.03] dark:text-gray-400">
                  <tr>
                    <th className="w-12 px-2 py-2 text-center">{t('modbus_templates.col.on')}</th>
                    <th className={`px-2 py-2 text-left ${isEl ? 'min-w-[12rem]' : 'min-w-[18rem]'}`}>{t('modbus_templates.col.value')}</th>
                    {!isEl && <th className="w-24 px-2 py-2 text-left">{t('modbus_templates.col.unit')}</th>}
                    {!isEl && <th className="w-28 px-2 py-2 text-left">{t('modbus_templates.col.kind')}</th>}
                    <th className="px-2 py-2">
                      <span className={REG_GRID}>
                        <span className="text-center">{t('points.modbus.unit')}</span>
                        <span className="text-center">{t('points.modbus.addr')}</span>
                        <span className="text-center">{t('points.modbus.type')}</span>
                        <span className="text-center">{t('points.modbus.order_short')}</span>
                        <span className="text-center">Function</span>
                      </span>
                    </th>
                    <th className="w-24 px-2 py-2 text-left">{t('modbus_templates.col.scale')}</th>
                    <th className="w-20 px-2 py-2 text-left">{t('modbus_templates.col.offset')}</th>
                    {!isEl && <th className="w-10" />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {tpl.fields.map((f, i) => {
                    const rowErr = tried ? errors.rows?.[i] : undefined;
                    return (
                      <tr key={isEl ? f.key : i} className={f.enabled && f.reg ? '' : 'opacity-70'}>
                        <td className="px-2 py-1.5 text-center">
                          <input type="checkbox" className="h-4 w-4 accent-brand-500" checked={f.enabled} disabled={readOnly} onChange={(e) => setField(i, { enabled: e.target.checked })} />
                        </td>
                        <td className="px-2 py-1.5">
                          {isEl ? (
                            <div>
                              <div className="font-medium text-gray-700 dark:text-gray-200">{label(f)}</div>
                              <div className="font-mono text-[11px] text-gray-400">{f.key}</div>
                            </div>
                          ) : (
                            <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-1.5">
                              <input className={`${cell} ${rowErr ? invalidCls : ''}`} value={f.key} disabled={readOnly} title={rowErr} onChange={(e) => setField(i, { key: e.target.value.toLowerCase() })} />
                              <input className={`${cell} font-sans`} value={f.name ?? ''} disabled={readOnly} placeholder={t('modbus_templates.col.name')} onChange={(e) => setField(i, { name: e.target.value })} />
                            </div>
                          )}
                        </td>
                        {!isEl && (
                          <td className="px-2 py-1.5">
                            <input className={cell} value={f.unit} disabled={readOnly} onChange={(e) => setField(i, { unit: e.target.value.slice(0, 16) })} />
                          </td>
                        )}
                        {!isEl && (
                          <td className="px-2 py-1.5">
                            <select className={`${cell} font-sans`} value={f.kind} disabled={readOnly} onChange={(e) => setField(i, { kind: e.target.value as FieldKind })}>
                              {FIELD_KINDS.map((k) => (
                                <option key={k} value={k}>
                                  {t(`points.kind.${k}`)}
                                </option>
                              ))}
                            </select>
                          </td>
                        )}
                        <td className="px-2 py-1.5">
                          <div className={REG_GRID} title={f.reg ? `${t('points.modbus.addr')} ${f.reg.addr} = ${hex(f.reg.addr)}` : undefined}>
                            <RegFields
                              value={f.reg ?? null}
                              defaultUnit={defaultUnit}
                              cellClass={cell}
                              disabled={readOnly}
                              onChange={(r) => setField(i, { reg: r && r.type !== 'r2' ? (r as ModbusReg) : undefined })}
                            />
                          </div>
                        </td>
                        <td className="px-2 py-1.5">
                          <NumInput className={cell} value={f.scale} disabled={readOnly} onChange={(n) => setField(i, { scale: Number.isFinite(n) && n !== 0 ? n : 1 })} />
                        </td>
                        <td className="px-2 py-1.5">
                          <NumInput className={cell} value={f.offset} disabled={readOnly} onChange={(n) => setField(i, { offset: Number.isFinite(n) ? n : 0 })} />
                        </td>
                        {!isEl && (
                          <td className="px-1 py-1.5 text-center">
                            {!readOnly && (
                              <button type="button" onClick={() => removeField(i)} className="rounded-md p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-500" title={t('modbus_templates.remove_row')}>
                                <X className="h-4 w-4" />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {tpl.fields.length === 0 && (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-sm text-gray-400">
                        {t('modbus_templates.no_rows')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-gray-100 p-4 dark:border-gray-800">
          <span className="text-xs text-gray-400">{tried && hasErrors ? t('modbus_templates.err.fix') : ''}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="neutral-outline" onClick={onClose}>
              {readOnly ? t('modbus_templates.close') : t('modbus_templates.cancel')}
            </Button>
            {!readOnly && (
              <Button size="sm" onClick={save} disabled={saving} startIcon={saving ? <Loader2 className="h-4 w-4 animate-spin" /> : undefined}>
                {t('modbus_templates.save')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
