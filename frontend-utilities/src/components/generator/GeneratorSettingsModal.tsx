import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, CheckCircle2, Cpu, Loader2, Network, Plus, Settings2, Wifi, XCircle } from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import Button from '@/components/ui/button/Button';
import { Toggle } from '@/components/common/utility-alarms/shared';
import { getModbusTemplates, testModbus } from '@/api/utilities/utilitiesApi';
import { usePointsStore } from '@/store/points';
import useSwalAlert from '@/hooks/useSwalAlert';
import { EL_ATS_KEYS, HOST_PATTERN, defaultModbus, newPoint, sourceOf } from '@/lib/points/model';
import { slugify, uniqueId } from '@/lib/waterSystems/model';
import type { ModbusConfig, ModbusTemplate, ModbusTestResult, PointConfig, PointField } from '@/types/point.types';

/** ชุด register ตั้งต้นของแต่ละอุปกรณ์ */
const TPL = { generator: 'dse_7320_mkii', ats: 'abb_ats022' } as const;
type Kind = keyof typeof TPL;

interface Conn {
  /** ใช้งานอุปกรณ์นี้ (ATS ที่ยังไม่มีจุด = ปิดไว้ก่อน) */
  enabled: boolean;
  host: string;
  port: number;
  unit: number;
  /** ใช้ชุด register ตั้งต้น (แทนที่ field เดิมตอนบันทึก) */
  useTemplate: boolean;
}

const connOf = (p: PointConfig | null, fallbackUnit: number): Conn => {
  const fieldUnit = p?.fields.find((f) => f.enabled && f.reg)?.reg?.unit;
  const hasRegs = !!p?.fields.some((f) => f.enabled && f.reg);
  return {
    enabled: !!p,
    host: p?.modbus?.host ?? '',
    port: p?.modbus?.port ?? 502,
    unit: fieldUnit ?? p?.modbus?.unitId ?? fallbackUnit,
    useTemplate: !hasRegs,
  };
};

/** field ของจุด: ชุด register ตั้งต้น (ถ้าเลือก) + Slave ID เดียวกันทั้งอุปกรณ์ */
const fieldsFor = (base: PointField[], tpl: ModbusTemplate | undefined, c: Conn): PointField[] => {
  const src = c.useTemplate && tpl ? tpl.fields.map((f) => ({ ...f, path: f.path || '' })) : base;
  return src.map((f) => (f.reg ? { ...f, reg: { ...f.reg, unit: c.unit } } : f));
};

/**
 * ตั้งค่าการเชื่อมต่อของระบบเครื่องปั่นไฟ — ฟอร์มเดียว ตั้งได้ทั้งคอนโทรลเลอร์เครื่องปั่นไฟ (DSE) และ ATS
 * แต่ละตัวเป็นคนละจุดวัด คนละ IP / Slave ID (อยู่คนละที่) ; ยังไม่มีจุด ATS = เปิดสวิตช์แล้วบันทึกเพื่อสร้าง
 */
export default function GeneratorSettingsModal({
  gen,
  ats,
  onClose,
  onAdvanced,
}: {
  gen: PointConfig | null;
  ats: PointConfig | null;
  onClose: () => void;
  /** เปิดหน้าตั้งค่าแบบละเอียดของจุดนั้น (field / การบันทึก / เกณฑ์) */
  onAdvanced: (p: PointConfig) => void;
}) {
  const { t } = useTranslation();
  const swal = useSwalAlert();
  const save = usePointsStore((s) => s.save);
  const all = usePointsStore((s) => s.domains.electrical.points);
  const [templates, setTemplates] = useState<ModbusTemplate[]>([]);
  const [conn, setConn] = useState<Record<Kind, Conn>>(() => ({ generator: connOf(gen, 10), ats: connOf(ats, 1) }));
  const [test, setTest] = useState<Record<Kind, { busy: boolean; res: ModbusTestResult | null; err: string }>>({
    generator: { busy: false, res: null, err: '' },
    ats: { busy: false, res: null, err: '' },
  });
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getModbusTemplates()
      .then(setTemplates)
      .catch((e) => console.warn('[generator] templates failed:', e));
  }, []);

  const point = (k: Kind) => (k === 'generator' ? gen : ats);
  const tplOf = (k: Kind) => templates.find((x) => x.id === TPL[k]);
  const patch = (k: Kind, p: Partial<Conn>) => setConn((c) => ({ ...c, [k]: { ...c[k], ...p } }));
  const hostOk = (k: Kind) => !conn[k].enabled || HOST_PATTERN.test(conn[k].host.trim());
  const modbusOf = (k: Kind): ModbusConfig => {
    const tpl = tplOf(k);
    const c = conn[k];
    return { ...defaultModbus(), ...(tpl?.modbus ?? {}), ...(point(k)?.modbus ?? {}), host: c.host.trim(), port: c.port, unitId: c.unit };
  };

  const build = (k: Kind): PointConfig => {
    const c = conn[k];
    const p = point(k);
    const tpl = tplOf(k);
    if (p) return { ...p, source: 'modbus', modbus: modbusOf(k), fields: fieldsFor(p.fields, tpl, c) };
    // ATS ใหม่ — ชื่อ/ที่ตั้งตามเครื่องปั่นไฟ
    const base = newPoint('electrical');
    const elFields = base.fields.map((f) => ({ ...f, enabled: EL_ATS_KEYS.includes(f.key) }));
    return {
      ...base,
      id: uniqueId(slugify('ats') || 'ats', all.map((x) => x.id)),
      type: 'ats',
      name: 'ATS',
      nameEn: 'ATS',
      location: gen?.location ?? '',
      locationEn: gen?.locationEn ?? '',
      source: 'modbus',
      modbus: modbusOf(k),
      fields: fieldsFor(elFields, tpl, { ...c, useTemplate: true }),
    };
  };

  const runTest = async (k: Kind) => {
    if (!HOST_PATTERN.test(conn[k].host.trim())) {
      setTried(true);
      return;
    }
    setTest((s) => ({ ...s, [k]: { busy: true, res: null, err: '' } }));
    try {
      const p = build(k);
      const res = await testModbus('electrical', { modbus: p.modbus!, fields: p.fields.filter((f) => f.enabled && f.reg) });
      setTest((s) => ({ ...s, [k]: { busy: false, res, err: '' } }));
    } catch {
      setTest((s) => ({ ...s, [k]: { busy: false, res: null, err: t('generator_page.settings.test_failed') } }));
    }
  };

  const onSave = async () => {
    setTried(true);
    const kinds = (['generator', 'ats'] as Kind[]).filter((k) => conn[k].enabled);
    if (!kinds.length || kinds.some((k) => !hostOk(k))) return;
    setSaving(true);
    try {
      for (const k of kinds) await save('electrical', build(k));
      swal.success({ title: t('generator_page.settings.title'), message: t('generator_page.settings.saved') });
      onClose();
    } catch (e) {
      console.error('[generator] save failed:', e);
      swal.error({ title: t('generator_page.settings.title'), message: t('points.error.save_failed') });
      setSaving(false);
    }
  };

  const input =
    'h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-800 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-500/20 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90';
  const label = 'mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-400';

  // ฟังก์ชัน render (ไม่ใช่ component) — กันช่องกรอกเสีย focus ทุกครั้งที่พิมพ์
  const card = (k: Kind) => {
    const c = conn[k];
    const p = point(k);
    const tpl = tplOf(k);
    const tr = test[k];
    const okCount = tr.res ? Object.values(tr.res.values).filter((v) => v !== null).length : 0;
    const total = tr.res ? Object.keys(tr.res.values).length : 0;
    const creatingAts = k === 'ats' && !p;
    return (
      <section className={`flex flex-col rounded-2xl border p-5 ${c.enabled ? 'border-gray-200 bg-white dark:border-gray-700 dark:bg-white/[0.03]' : 'border-dashed border-gray-300 bg-gray-50/60 dark:border-gray-700 dark:bg-gray-900/40'}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className={`flex h-10 w-10 items-center justify-center rounded-xl text-white ${k === 'generator' ? 'bg-amber-500' : 'bg-sky-500'}`}>
              {k === 'generator' ? <Cpu className="h-5 w-5" /> : <Network className="h-5 w-5" />}
            </div>
            <div>
              <div className="text-sm font-bold text-gray-900 dark:text-white">{t(`generator_page.settings.${k}`)}</div>
              <div className="text-xs text-gray-500 dark:text-gray-400">
                {p ? `${p.name || p.id} · ${sourceOf(p) === 'modbus' && p.modbus?.host ? `${p.modbus.host}:${p.modbus.port}` : t('points.status.not_connected')}` : t('generator_page.settings.no_point')}
              </div>
            </div>
          </div>
          {creatingAts && (
            <label className="flex items-center gap-2 text-xs font-semibold text-gray-600 dark:text-gray-300">
              {t('generator_page.settings.add_ats')}
              <Toggle checked={c.enabled} onChange={(v: boolean) => patch(k, { enabled: v })} />
            </label>
          )}
        </div>

        <div className="mt-4 grid grid-cols-6 gap-3">
          <div className="col-span-6 sm:col-span-3">
            <label className={label}>{t('generator_page.settings.host')}</label>
            <input
              className={`${input} font-mono ${tried && !hostOk(k) ? '!border-error-400' : ''}`}
              placeholder="192.168.1.50"
              value={c.host}
              disabled={!c.enabled}
              onChange={(e) => patch(k, { host: e.target.value })}
            />
            {tried && !hostOk(k) && <p className="mt-1 text-xs text-error-600">{t('generator_page.settings.host_required')}</p>}
          </div>
          <div className="col-span-3 sm:col-span-1">
            <label className={label}>Port</label>
            <input className={`${input} font-mono`} type="number" min={1} max={65535} value={c.port} disabled={!c.enabled} onChange={(e) => patch(k, { port: Math.min(65535, Math.max(1, Number(e.target.value) || 502)) })} />
          </div>
          <div className="col-span-3 sm:col-span-2">
            <label className={label}>{t('generator_page.settings.unit')}</label>
            <input className={`${input} font-mono`} type="number" min={0} max={255} value={c.unit} disabled={!c.enabled} onChange={(e) => patch(k, { unit: Math.min(255, Math.max(0, Number(e.target.value) || 0)) })} />
          </div>
        </div>

        <label className={`mt-3 flex items-start gap-2 text-xs text-gray-600 dark:text-gray-400 ${!c.enabled || creatingAts ? 'opacity-60' : ''}`}>
          <input type="checkbox" className="mt-0.5" checked={creatingAts || c.useTemplate} disabled={!c.enabled || creatingAts} onChange={(e) => patch(k, { useTemplate: e.target.checked })} />
          <span>
            {t('generator_page.settings.use_template', { name: tpl?.name ?? TPL[k] })}
            <span className="block text-[11px] text-gray-400">{t(`generator_page.settings.hint_${k}`)}</span>
          </span>
        </label>

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
          <button
            type="button"
            disabled={!c.enabled || tr.busy}
            onClick={() => runTest(k)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
          >
            {tr.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wifi className="h-3.5 w-3.5" />}
            {t('generator_page.settings.test')}
          </button>
          {p && (
            <button type="button" onClick={() => onAdvanced(p)} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400">
              <Settings2 className="h-3.5 w-3.5" />
              {t('generator_page.settings.advanced')}
            </button>
          )}
          {tr.res && (
            <span className={`inline-flex items-center gap-1 text-xs font-semibold ${tr.res.ok && okCount > 0 ? 'text-emerald-600' : 'text-error-600'}`}>
              {tr.res.ok && okCount > 0 ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
              {tr.res.ok && okCount > 0 ? t('generator_page.settings.test_ok', { ok: okCount, total, ms: tr.res.ms }) : tr.res.error || t('generator_page.settings.test_none')}
            </span>
          )}
          {tr.err && <span className="text-xs font-semibold text-error-600">{tr.err}</span>}
        </div>
      </section>
    );
  };

  return (
    <Modal isOpen onClose={onClose} size="5xl" animation="zoom" showCloseButton={false} className="overflow-hidden">
      <div className="flex max-h-[92vh] flex-col">
        <header className="flex items-start gap-4 border-b border-gray-100 px-6 py-5 dark:border-gray-700">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500 text-white">
            <Settings2 className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white">{t('generator_page.settings.title')}</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">{t('generator_page.settings.subtitle')}</p>
          </div>
        </header>
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-6 lg:grid-cols-2">
          {card('generator')}
          {card('ats')}
        </div>
        <footer className="flex items-center justify-between gap-3 border-t border-gray-100 px-6 py-4 dark:border-gray-700">
          <p className="text-xs text-gray-500 dark:text-gray-400">{t('generator_page.settings.footer')}</p>
          <div className="flex gap-2">
            <Button variant={{ light: 'neutral-soft', dark: 'neutral-soft-outline' }} onClick={onClose} disabled={saving}>
              {t('generator_page.ctl.cancel')}
            </Button>
            <Button variant="primary" onClick={onSave} disabled={saving} startIcon={saving ? <Loader2 className="h-4 w-4 animate-spin" /> : !ats && conn.ats.enabled ? <Plus className="h-4 w-4" /> : <Check className="h-4 w-4" />}>
              {t('generator_page.settings.save')}
            </Button>
          </div>
        </footer>
      </div>
    </Modal>
  );
}
