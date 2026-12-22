import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, CheckCircle2, Loader2, Settings2, Snowflake, Wifi, XCircle } from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import Button from '@/components/ui/button/Button';
import { getModbusTemplates, testModbus } from '@/api/utilities/utilitiesApi';
import { usePointsStore } from '@/store/points';
import { usePoints } from '@/hooks/usePoints';
import useSwalAlert from '@/hooks/useSwalAlert';
import { HOST_PATTERN, pointName, sourceOf } from '@/lib/points/model';
import { connOf, fieldsFor, modbusFor, type GenConn } from '@/lib/points/generatorConn';
import { CHILLER_TPL, METER_NONE, chillerVariant, moduleCount, normalizeModel3d } from '@/lib/chiller';
import Chiller3D from '@/components/chiller/Chiller3D';
import type { ChillerSceneState } from '@/lib/chillerScene3d';
import type { ChillerModel3d, ModbusTemplate, ModbusTestResult, PointConfig } from '@/types/point.types';

/** ภาพตัวอย่างโมเดล 3D: แสดงแบบเดินเครื่อง ให้เห็นพัดลม/ไฟสถานะ (ไม่ใช่สถานะจริง) */
const PREVIEW_STATE: ChillerSceneState = { on: true, offline: false, alarm: false, modules: Array.from({ length: 8 }, () => ({ sys1: 2, sys2: 2 })) };

/**
 * ตั้งค่าการเชื่อมต่อชิลเลอร์ (gateway RS-485 → Modbus TCP: IP / Port / Slave ID) — แบบเดียวกับ GeneratorSettingsModal
 * ชิลเลอร์ TICA ตั้งจากโรงงาน Slave 1, 19200 8N1 (ตั้ง baud / parity ที่ตัว gateway)
 */
export default function ChillerSettingsModal({
  point,
  isNew = false,
  onClose,
  onAdvanced,
}: {
  point: PointConfig;
  /** ชิลเลอร์ใหม่ (ยังไม่บันทึก) — บันทึก = สร้างจุด */
  isNew?: boolean;
  onClose: () => void;
  onAdvanced: (p: PointConfig) => void;
}) {
  const { t } = useTranslation();
  const swal = useSwalAlert();
  const save = usePointsStore((s) => s.save);
  const [templates, setTemplates] = useState<ModbusTemplate[]>([]);
  const [conn, setConn] = useState<GenConn>(() => ({ ...connOf(point, 1), enabled: true }));
  const [name, setName] = useState(point.name);
  const [nameEn, setNameEn] = useState(point.nameEn ?? '');
  const [location, setLocation] = useState(point.location ?? '');
  const [meterId, setMeterId] = useState(point.meterId === METER_NONE ? '' : (point.meterId ?? ''));
  const [model, setModel] = useState<ChillerModel3d>(() => normalizeModel3d(point.model3d));
  const patchModel = (p: Partial<ChillerModel3d>) => setModel((m) => normalizeModel3d({ ...m, ...p }));
  const autoModules = moduleCount(point.fields);
  const { points: meters } = usePoints('electrical');
  const [test, setTest] = useState<{ busy: boolean; res: ModbusTestResult | null; err: string }>({ busy: false, res: null, err: '' });
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getModbusTemplates()
      .then(setTemplates)
      .catch((e) => console.warn('[chiller] templates failed:', e));
  }, []);

  const tpl = templates.find((x) => x.id === CHILLER_TPL);
  const hostOk = HOST_PATTERN.test(conn.host.trim());
  /** จุดเดิมที่ยังไม่มี IP: บันทึกชื่อ/มิเตอร์/โมเดล 3D ได้ โดยไม่แตะการเชื่อมต่อ */
  const noConn = !isNew && !conn.host.trim() && !point.modbus?.host;
  const patch = (p: Partial<GenConn>) => setConn((c) => ({ ...c, ...p }));
  const nameOk = name.trim().length > 0;
  const build = (): PointConfig => ({
    ...point,
    name: name.trim(),
    nameEn: nameEn.trim(),
    location: location.trim(),
    meterId,
    model3d: model,
    ...(noConn ? {} : { source: 'modbus' as const, modbus: modbusFor(point, tpl, conn), fields: fieldsFor(point.fields, tpl, conn) }),
  });

  const runTest = async () => {
    setTried(true);
    if (!hostOk) return;
    setTest({ busy: true, res: null, err: '' });
    try {
      const p = build();
      const res = await testModbus('chiller', { modbus: p.modbus!, fields: p.fields.filter((f) => f.enabled && f.reg) });
      setTest({ busy: false, res, err: '' });
    } catch {
      setTest({ busy: false, res: null, err: t('chiller_page.settings.test_failed') });
    }
  };

  const onSave = async () => {
    setTried(true);
    if ((!hostOk && !noConn) || !nameOk) return;
    setSaving(true);
    try {
      await save('chiller', build());
      swal.success({
        title: isNew ? t('chiller_page.add') : t('chiller_page.settings.title'),
        message: isNew ? t('chiller_page.added') : t('chiller_page.settings.saved'),
      });
      onClose();
    } catch (e) {
      console.error('[chiller] save failed:', e);
      swal.error({ title: t('chiller_page.settings.title'), message: t('points.error.save_failed') });
      setSaving(false);
    }
  };

  const input =
    'h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-800 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-500/20 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90';
  const label = 'mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-400';
  const okCount = test.res ? Object.values(test.res.values).filter((v) => v !== null).length : 0;
  const total = test.res ? Object.keys(test.res.values).length : 0;

  return (
    <Modal isOpen onClose={onClose} size="2xl" animation="zoom" showCloseButton={false} className="overflow-hidden">
      <div className="flex max-h-[92vh] flex-col">
        <header className="flex items-start gap-4 border-b border-gray-100 px-6 py-5 dark:border-gray-700">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-cyan-500 text-white">
            <Settings2 className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white">{isNew ? t('chiller_page.add') : t('chiller_page.settings.title')}</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400">{t('chiller_page.settings.subtitle')}</p>
          </div>
        </header>
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500 text-white">
              <Snowflake className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-gray-900 dark:text-white">{point.name || point.id}</div>
              <div className="text-xs text-gray-500 dark:text-gray-400">
                {sourceOf(point) === 'modbus' && point.modbus?.host ? `${point.modbus.host}:${point.modbus.port}` : t('points.status.not_connected')}
              </div>
            </div>
          </div>
          <div className="mb-4 grid grid-cols-6 gap-3">
            <div className="col-span-6 sm:col-span-2">
              <label className={label}>{t('chiller_page.settings.name')}</label>
              <input className={`${input} ${tried && !nameOk ? '!border-error-400' : ''}`} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="col-span-6 sm:col-span-2">
              <label className={label}>{t('chiller_page.settings.name_en')}</label>
              <input className={input} value={nameEn} onChange={(e) => setNameEn(e.target.value)} />
            </div>
            <div className="col-span-6 sm:col-span-2">
              <label className={label}>{t('chiller_page.settings.location')}</label>
              <input className={input} value={location} onChange={(e) => setLocation(e.target.value)} />
            </div>
            <div className="col-span-6">
              <label className={label}>{t('chiller_meter.select')}</label>
              <select className={input} value={meterId} onChange={(e) => setMeterId(e.target.value)}>
                <option value="">{t('chiller_meter.none')}</option>
                {meters.map((m) => (
                  <option key={m.id} value={m.id}>
                    {pointName(m, false)}
                    {m.location ? ` — ${m.location}` : ''}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('chiller_meter.select_hint')}</p>
            </div>
          </div>
          <div className="grid grid-cols-6 gap-3">
            <div className="col-span-6 sm:col-span-3">
              <label className={label}>{t('chiller_page.settings.host')}</label>
              <input
                className={`${input} font-mono ${tried && !hostOk ? '!border-error-400' : ''}`}
                placeholder="192.168.1.60"
                value={conn.host}
                onChange={(e) => patch({ host: e.target.value })}
              />
              {tried && !hostOk && <p className="mt-1 text-xs text-error-600">{t('chiller_page.settings.host_required')}</p>}
            </div>
            <div className="col-span-3 sm:col-span-1">
              <label className={label}>Port</label>
              <input
                className={`${input} font-mono`}
                type="number"
                min={1}
                max={65535}
                value={conn.port}
                onChange={(e) => patch({ port: Math.min(65535, Math.max(1, Number(e.target.value) || 502)) })}
              />
            </div>
            <div className="col-span-3 sm:col-span-2">
              <label className={label}>{t('chiller_page.settings.unit')}</label>
              <input
                className={`${input} font-mono`}
                type="number"
                min={0}
                max={255}
                value={conn.unit}
                onChange={(e) => patch({ unit: Math.min(255, Math.max(0, Number(e.target.value) || 0)) })}
              />
            </div>
          </div>
          <label className="mt-3 flex items-start gap-2 text-xs text-gray-600 dark:text-gray-400">
            <input type="checkbox" className="mt-0.5" checked={conn.useTemplate} onChange={(e) => patch({ useTemplate: e.target.checked })} />
            <span>
              {t('chiller_page.settings.use_template', { name: tpl?.name ?? CHILLER_TPL })}
              <span className="block text-[11px] text-gray-400">{t('chiller_page.settings.hint')}</span>
            </span>
          </label>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={test.busy}
              onClick={runTest}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300"
            >
              {test.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wifi className="h-3.5 w-3.5" />}
              {t('chiller_page.settings.test')}
            </button>
            <button
              type="button"
              onClick={() => onAdvanced(build())}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400"
            >
              <Settings2 className="h-3.5 w-3.5" />
              {t('chiller_page.settings.advanced')}
            </button>
            {test.res && (
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold ${test.res.ok && okCount > 0 ? 'text-emerald-600' : 'text-error-600'}`}
              >
                {test.res.ok && okCount > 0 ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                {test.res.ok && okCount > 0
                  ? t('chiller_page.settings.test_ok', { ok: okCount, total, ms: test.res.ms })
                  : test.res.error || t('chiller_page.settings.test_none')}
              </span>
            )}
            {test.err && <span className="text-xs font-semibold text-error-600">{test.err}</span>}
          </div>
          {/* โมเดล 3D ในหน้ารายละเอียด */}
          <section className="mt-5 border-t border-gray-100 pt-4 dark:border-gray-700">
            <h4 className="text-sm font-bold text-gray-900 dark:text-white">{t('chiller_page.model3d.title')}</h4>
            <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">{t('chiller_page.model3d.hint')}</p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="grid grid-cols-2 content-start gap-3">
                <div className="col-span-2">
                  <label className={label}>{t('chiller_page.model3d.preset')}</label>
                  <select className={input} value={model.preset} onChange={(e) => patchModel({ preset: e.target.value as ChillerModel3d['preset'] })}>
                    {(['tica2', 'tica1', 'box'] as const).map((k) => (
                      <option key={k} value={k}>
                        {t(`chiller_page.model3d.p_${k}`)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <label className={label}>{t('chiller_page.model3d.modules')}</label>
                  <select className={input} value={model.modules} onChange={(e) => patchModel({ modules: Number(e.target.value) })}>
                    <option value={0}>{t('chiller_page.model3d.auto', { n: autoModules })}</option>
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={label}>{t('chiller_page.model3d.fans')}</label>
                  <select
                    className={input}
                    value={model.fans}
                    onChange={(e) => {
                      const fans = Number(e.target.value) === 1 ? 1 : 2;
                      patchModel({ fans, preset: model.preset === 'box' ? 'box' : fans === 1 ? 'tica1' : 'tica2' });
                    }}
                  >
                    <option value={1}>1</option>
                    <option value={2}>2</option>
                  </select>
                </div>
                <div>
                  <label className={label}>{t('chiller_page.model3d.length')}</label>
                  <select className={input} value={model.length} onChange={(e) => patchModel({ length: e.target.value as ChillerModel3d['length'] })}>
                    {(['S', 'M', 'L'] as const).map((k) => (
                      <option key={k} value={k}>
                        {t(`chiller_page.model3d.len_${k}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <Chiller3D
                  preview
                  variant={chillerVariant(point.objectId)}
                  modules={model.modules || autoModules}
                  state={PREVIEW_STATE}
                  look={{ box: model.preset === 'box', fans: model.fans, length: model.length }}
                  className="h-56"
                />
                <p className="mt-1 text-center text-[11px] text-gray-400">{t('chiller_page.model3d.preview')}</p>
              </div>
            </div>
          </section>
        </div>
        <footer className="flex items-center justify-between gap-3 border-t border-gray-100 px-6 py-4 dark:border-gray-700">
          <p className="text-xs text-gray-500 dark:text-gray-400">{t('chiller_page.settings.footer')}</p>
          <div className="flex gap-2">
            <Button variant={{ light: 'neutral-soft', dark: 'neutral-soft-outline' }} onClick={onClose} disabled={saving}>
              {t('chiller_page.ctl.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={onSave}
              disabled={saving}
              startIcon={saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            >
              {t('chiller_page.settings.save')}
            </Button>
          </div>
        </footer>
      </div>
    </Modal>
  );
}
