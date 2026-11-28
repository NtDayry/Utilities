import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/modal';
import useSwalAlert from '@/hooks/useSwalAlert';
import type { SensorConfig } from '@/api';
import {
  previewPwMqtt,
  probePwMqtt,
  putPwMqttMappings,
  pwSensorKey,
  readPayloadPath as readPath,
  apiErrorDetail,
  type PwMqttField,
  type PwMqttMapping,
  type PwMqttPreview,
  type PwMqttStatus,
} from '@/api/purifiedWater/pwMqttApi';
import { BTN_OUTLINE, BTN_SAVE, INPUT_CLS, INPUT_SM_CLS } from '@/components/purified-water/settings/pwMqttStyles';
import { SpecHeader, SpecInput } from '@/components/common/modbus/ModbusParts';
import { formatRegValue, modbusErrorText } from '@/lib/modbus/format';
import { NumInput } from '@/components/water-supply/water-system/WaterSystemFormParts';
import { formatSpec, isSpec, parseSpec } from '@/lib/modbus/spec';

/** topic ภายในของเซนเซอร์ที่อ่านจาก Modbus TCP (broker เสมือน) */
const MODBUS_TOPIC = 'modbus';

interface Row {
  config: SensorConfig;
  label: string;
  topic: string;
  field: string;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  groupName: string;
  /** เซนเซอร์ทุกตัวของอุปกรณ์นี้ (ตั้ง topic/field ทีละอุปกรณ์ เพราะอุปกรณ์มักส่งหลายค่าใน topic เดียว) */
  configs: SensorConfig[];
  labels: Record<string, string>;
  focusMetric?: string;
  mappings: PwMqttMapping[];
  status: PwMqttStatus | null;
  brokerReady: boolean;
  /** broker ของ Purified Water เป็นอุปกรณ์ Modbus TCP (modbus://...) — field = ตำแหน่ง register */
  modbus?: boolean;
  /** Unit ID ตั้งต้นของอุปกรณ์ Modbus (จาก broker URL &unit=) */
  defaultUnit?: number;
  onSaved: () => void;
}

const fmt = (v: unknown) => (v === undefined ? '—' : typeof v === 'string' ? v : JSON.stringify(v));

export function PwMqttMappingModal({ isOpen, onClose, groupName, configs, labels, focusMetric, mappings, status, brokerReady, modbus = false, defaultUnit = 1, onSaved }: Props) {
  const { t } = useTranslation();
  const swal = useSwalAlert();
  const [rows, setRows] = useState<Row[]>([]);
  const [groupTopic, setGroupTopic] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scan, setScan] = useState<{ topic: string; payload: unknown; fields: PwMqttField[]; errors: Record<string, string> } | null>(null);
  const [groupUnit, setGroupUnit] = useState(defaultUnit);
  const [previews, setPreviews] = useState<Record<string, PwMqttPreview | null>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const byKey = new Map(mappings.map((m) => [pwSensorKey(m.device_name, m.metric_name), m]));
    const next = configs.map((c) => {
      const m = byKey.get(pwSensorKey(c.device_name, c.metric_name));
      return { config: c, label: labels[c.metric_name] ?? c.metric_name, topic: m?.topic ?? '', field: m?.field ?? '' };
    });
    setRows(next);
    const topics = [...new Set(next.map((r) => r.topic).filter(Boolean))];
    setGroupTopic(topics[0] ?? '');
    setScan(null);
    setScanError(null);
    setPreviews({});
    // Unit ID ของอุปกรณ์นี้ = ของ register ที่ตั้งไว้แล้ว (ถ้ามี) ไม่งั้นใช้ค่าตั้งต้นของ broker
    setGroupUnit(next.map((r) => parseSpec(r.field)?.unit).find((u) => u !== undefined) ?? defaultUnit);
    // โหลดค่าเริ่มต้นเฉพาะตอนเปิดหน้าต่าง / เปลี่ยนอุปกรณ์ — หน้าแม่ render ใหม่ทุกวินาที (ค่าสด) ห้ามล้างสิ่งที่กำลังแก้
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, configs[0]?.device_name]);

  const initial = useMemo(() => {
    const byKey = new Map(mappings.map((m) => [pwSensorKey(m.device_name, m.metric_name), m]));
    return JSON.stringify(configs.map((c) => {
      const m = byKey.get(pwSensorKey(c.device_name, c.metric_name));
      return [m?.topic ?? '', m?.field ?? ''];
    }));
  }, [configs, mappings]);
  const dirty = JSON.stringify(rows.map((r) => [r.topic.trim(), r.field.trim()])) !== initial;

  // ตัวอย่างค่าที่แปลงแล้ว จาก payload ที่สแกนได้ (ใช้สูตรของ sensor config จริงที่ backend)
  useEffect(() => {
    if (!scan) return;
    let alive = true;
    const timer = setTimeout(async () => {
      const out: Record<string, PwMqttPreview | null> = {};
      await Promise.all(
        rows.map(async (r) => {
          const key = r.config.metric_name;
          if (r.topic.trim() !== scan.topic) return;
          const raw = readPath(scan.payload, r.field.trim());
          if (raw === undefined) {
            out[key] = { ok: false, error: 'field_missing' };
            return;
          }
          try {
            out[key] = await previewPwMqtt(r.config.device_name, r.config.metric_name, raw);
          } catch {
            out[key] = null;
          }
        }),
      );
      if (alive) setPreviews(out);
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [scan, rows]);

  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const applyTopicToAll = () => setRows((rs) => rs.map((r) => ({ ...r, topic: groupTopic.trim() })));

  /** Modbus: ใช้ Unit ID เดียวกันกับทุกแถวที่ตั้ง register แล้ว */
  const applyUnitToAll = () => {
    setRows((rs) => rs.map((r) => {
      const sp = parseSpec(r.field);
      return sp ? { ...r, field: formatSpec({ ...sp, unit: groupUnit }) } : r;
    }));
    setScan(null);
  };

  const handleScan = async () => {
    const topic = modbus ? MODBUS_TOPIC : groupTopic.trim();
    if (!topic) return;
    setScanning(true);
    setScanError(null);
    try {
      const res = await probePwMqtt(topic, undefined, 10, modbus ? rows.map((r) => r.field.trim()).filter(isSpec) : undefined);
      if (res.ok) {
        setScan({ topic: res.topic, payload: res.payload, fields: res.fields, errors: res.errors ?? {} });
        // เซนเซอร์ที่ยังไม่มี topic → ใช้ topic ที่สแกน
        setRows((rs) => rs.map((r) => (r.topic.trim() ? r : { ...r, topic })));
      } else {
        setScan(null);
        setScanError(
          modbus
            ? `${t('points.modbus.failed')} — ${modbusErrorText(t, res.error)}`
            : res.stage === 'connect'
              ? t('page.settings_devices.mqtt.test_connect_failed', { error: res.error })
              : t('page.settings_devices.mqtt.test_no_message'),
        );
      }
    } catch {
      setScanError(t('page.settings_devices.mqtt.test_failed'));
    } finally {
      setScanning(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await putPwMqttMappings(
        rows.map((r) => ({ device_name: r.config.device_name, metric_name: r.config.metric_name, topic: r.topic.trim(), field: r.field.trim(), enabled: true })),
      );
      swal.Toast({ title: t('page.settings_devices.mqtt.saved'), icon: 'success' });
      onSaved();
      onClose();
    } catch (err) {
      const errors = apiErrorDetail(err)?.errors;
      swal.error({
        title: t('page.settings_devices.mqtt.save_failed'),
        message: errors ? t('page.settings_devices.mqtt.topic_invalid') : t('page.settings_devices.mqtt.save_failed'),
      });
    } finally {
      setSaving(false);
    }
  };

  const errorText = (code: string | null | undefined) =>
    code ? t(`page.settings_devices.mqtt.err_${code}`, { defaultValue: code }) : '';

  const K = 'page.settings_devices.mqtt';
  const specCount = rows.filter((r) => isSpec(r.field)).length;
  const scanOk = scan ? rows.filter((r) => isSpec(r.field) && readPath(scan.payload, r.field.trim()) !== undefined).length : 0;
  /** คอลัมน์: เซนเซอร์ · (topic) · ตำแหน่งข้อมูล · ค่า — หัวตารางกับแถวใช้ template เดียวกัน คอลัมน์จึงตรงกันเสมอ */
  const GRID = modbus
    ? 'grid grid-cols-[minmax(10rem,1fr)_32.5rem_minmax(9.5rem,12rem)] items-center gap-x-4'
    : 'grid grid-cols-[minmax(10rem,1fr)_minmax(9rem,13rem)_minmax(9rem,13rem)_minmax(9.5rem,12rem)] items-center gap-x-4';

  /** ค่าในคอลัมน์สุดท้าย: ผลทดสอบ/สแกน (ถ้ามี) ไม่งั้นค่าสดล่าสุดจาก backend */
  const renderValue = (r: Row) => {
    const key = r.config.metric_name;
    const field = r.field.trim();
    const mbErr = modbus && scan ? scan.errors[field] : undefined;
    if (mbErr) return <Bad text={modbusErrorText(t, mbErr)} />;
    if (scan && r.topic.trim() === scan.topic) {
      const pv = previews[key];
      if (pv === undefined) return <span className="text-gray-400">…</span>;
      if (pv === null) return <span className="text-gray-400">—</span>;
      if (!pv.ok) {
        const raw = modbus && isSpec(r.field) ? readPath(scan.payload, field) : undefined;
        return <Bad text={modbus && pv.error === 'field_missing' ? modbusErrorText(t, 'no_value') : errorText(pv.error)} sub={raw !== undefined ? formatRegValue(raw) : undefined} />;
      }
      return <Good raw={fmt(pv.raw)} value={pv.value} unit={pv.unit ?? r.config.unit ?? ''} status={pv.status} />;
    }
    const live = status?.sensors[pwSensorKey(r.config.device_name, r.config.metric_name)];
    if (live && (r.topic.trim() || isSpec(r.field))) {
      if (live.error) return <Bad text={errorText(live.error)} />;
      return <Good raw={fmt(live.raw)} value={live.value} unit={r.config.unit ?? ''} status={live.status} live />;
    }
    return <span className="text-[11px] text-gray-400">{r.topic.trim() || isSpec(r.field) ? t(`${K}.not_read`) : '—'}</span>;
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size={modbus ? '6xl' : '5xl'} animation="zoom">
      <div className="w-full overflow-hidden bg-white dark:bg-gray-900" data-testid="pw-mqtt-modal">
        {/* ─── หัว ─── */}
        <div className="flex items-start gap-3.5 border-b border-gray-100 px-6 pb-4 pt-5 pr-16 dark:border-gray-800">
          <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 ring-1 ring-inset ring-sky-500/20 dark:text-sky-400">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
              {modbus ? (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.111 16.404a5.5 5.5 0 017.778 0M12 20h.01m-7.08-7.071c3.904-3.905 10.236-3.905 14.141 0M1.394 9.393c5.857-5.857 15.355-5.857 21.213 0" />
              )}
            </svg>
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold leading-tight text-gray-900 dark:text-white">{t(`${K}.modal_title`, { group: groupName })}</h3>
              <span className="inline-flex items-center rounded-full border border-sky-500/20 bg-sky-500/10 px-2 py-0.5 text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                {modbus ? 'Modbus TCP' : 'MQTT'}
              </span>
            </div>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-gray-500 dark:text-gray-400">{t(modbus ? `${K}.modal_desc_modbus` : `${K}.modal_desc`)}</p>
          </div>
        </div>

        <div className="space-y-4 px-6 py-5">
          {!brokerReady && (
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">{t(`${K}.broker_required`)}</div>
          )}

          {/* ─── แถบเครื่องมือ ─── */}
          <div className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-gray-50/70 px-4 py-3 dark:border-gray-700 dark:bg-white/[0.02]">
            {modbus ? (
              <>
                <label className="block w-32">
                  <span className="mb-1 block text-[11px] font-semibold text-gray-600 dark:text-gray-300">{t(`${K}.device_unit`)}</span>
                  <NumInput
                    className={`${INPUT_SM_CLS} text-center`}
                    value={groupUnit}
                    min={0}
                    aria-label={t(`${K}.device_unit`)}
                    onChange={(n) => setGroupUnit(Number.isFinite(n) ? Math.max(0, Math.min(255, Math.round(n))) : defaultUnit)}
                  />
                </label>
                <button type="button" className={`${BTN_OUTLINE} h-9!`} disabled={!specCount} onClick={applyUnitToAll} data-testid="pw-mqtt-apply-unit">
                  {t(`${K}.modbus_apply_unit`)}
                </button>
                <div className="ml-auto flex items-center gap-3">
                  {scan && (
                    <span className={`text-xs font-medium ${scanOk === specCount ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                      {t(`${K}.test_summary`, { ok: scanOk, total: specCount })}
                    </span>
                  )}
                  <button
                    type="button"
                    className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-medium text-white shadow-theme-xs transition hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={scanning || !brokerReady || !specCount}
                    onClick={handleScan}
                    data-testid="pw-mqtt-scan"
                  >
                    <svg className={`h-4 w-4 ${scanning ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                      {scanning ? (
                        <path strokeLinecap="round" strokeWidth={2} d="M12 3a9 9 0 109 9" />
                      ) : (
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                      )}
                    </svg>
                    {scanning ? t('points.modbus.reading') : t('points.modbus.test_btn')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <label className="block min-w-[220px] flex-1">
                  <span className="mb-1 block text-[11px] font-semibold text-gray-600 dark:text-gray-300">{t(`${K}.topic`)}</span>
                  <input
                    className={`${INPUT_CLS} h-9! py-1.5! font-mono`}
                    value={groupTopic}
                    placeholder="purified-water/ro_system"
                    onChange={(e) => setGroupTopic(e.target.value)}
                    data-testid="pw-mqtt-group-topic"
                  />
                </label>
                <button type="button" className={`${BTN_OUTLINE} h-9!`} disabled={!groupTopic.trim()} onClick={applyTopicToAll} data-testid="pw-mqtt-apply-topic">
                  {t(`${K}.apply_topic`)}
                </button>
                <button
                  type="button"
                  className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-500 px-4 text-sm font-medium text-white shadow-theme-xs transition hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={!groupTopic.trim() || scanning || !brokerReady}
                  onClick={handleScan}
                  data-testid="pw-mqtt-scan"
                >
                  {scanning ? t(`${K}.scanning`) : t(`${K}.scan`)}
                </button>
              </>
            )}
          </div>
          {scanError && (
            <div className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300" data-testid="pw-mqtt-scan-error">
              {scanError}
            </div>
          )}
          {!modbus && scan && (
            <details className="text-xs">
              <summary className="cursor-pointer text-gray-500">{t(`${K}.payload`, { topic: scan.topic })}</summary>
              <pre className="custom-scrollbar mt-1 max-h-36 overflow-auto rounded-lg bg-gray-50 p-2 font-mono text-[11px] text-gray-700 dark:bg-gray-800/60 dark:text-gray-200">
                {JSON.stringify(scan.payload, null, 2)}
              </pre>
            </details>
          )}

          {/* ─── ตารางเซนเซอร์ ─── */}
          <div className="custom-scrollbar max-h-[50vh] overflow-auto rounded-xl border border-gray-200 dark:border-gray-700">
            <div className={modbus ? 'min-w-[57rem]' : 'min-w-[44rem]'}>
              <div className={`${GRID} sticky top-0 z-10 border-b border-gray-200 bg-gray-50 px-4 py-2 text-[11px] font-semibold text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400`}>
                <span>{t(`${K}.col_metric`)}</span>
                {!modbus && <span>{t(`${K}.col_topic`)}</span>}
                {modbus ? <SpecHeader /> : <span>{t(`${K}.col_field`)}</span>}
                <span className="text-right">{t(`${K}.col_value`)}</span>
              </div>
              <div className="divide-y divide-gray-100 dark:divide-gray-800">
                {rows.map((r, i) => {
                  const key = r.config.metric_name;
                  const listId = `pw-mqtt-fields-${r.config.device_name}`;
                  const c = r.config;
                  return (
                    <div key={key} className={`${GRID} px-4 py-2.5 transition-colors ${focusMetric === key ? 'bg-sky-500/[0.06]' : 'hover:bg-gray-50/70 dark:hover:bg-white/[0.02]'}`} data-testid={`pw-mqtt-row-${key}`}>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-gray-800 dark:text-white/90" title={r.label}>{r.label}</div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-gray-400">
                          <span className="truncate font-mono">{key}</span>
                          <span
                            className="shrink-0 rounded bg-gray-100 px-1.5 py-px font-mono text-gray-500 dark:bg-white/[0.06] dark:text-gray-400"
                            title={c.decode_type === 'analog_4_20ma' ? `raw ${c.raw_min}–${c.raw_max} → ${c.range_min}–${c.range_max}` : undefined}
                          >
                            {c.decode_type}
                          </span>
                        </div>
                      </div>
                      {!modbus && (
                        <input className={INPUT_SM_CLS} value={r.topic} onChange={(e) => setRow(i, { topic: e.target.value })} data-testid={`pw-mqtt-topic-${key}`} />
                      )}
                      {modbus ? (
                        <SpecInput
                          defaultUnit={groupUnit}
                          value={isSpec(r.field) ? r.field : ''}
                          invalid={!!scan && !!scan.errors[r.field.trim()]}
                          onChange={(spec) => setRow(i, { field: spec, topic: spec ? MODBUS_TOPIC : '' })}
                        />
                      ) : (
                        <input
                          className={INPUT_SM_CLS}
                          list={scan ? listId : undefined}
                          value={r.field}
                          placeholder={t(`${K}.field_placeholder`)}
                          onChange={(e) => setRow(i, { field: e.target.value })}
                          data-testid={`pw-mqtt-field-${key}`}
                        />
                      )}
                      <div className="flex justify-end text-right" data-testid={`pw-mqtt-value-${key}`}>
                        {renderValue(r)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            {scan && (
              <datalist id={`pw-mqtt-fields-${configs[0]?.device_name ?? ''}`}>
                {scan.fields.map((f) => (
                  <option key={f.path || '(value)'} value={f.path}>
                    {`${f.path || t(`${K}.whole_payload`)} = ${fmt(f.preview)}`}
                  </option>
                ))}
              </datalist>
            )}
          </div>

          {/* ─── คำแนะนำ ─── */}
          <div className="flex gap-2.5 rounded-xl bg-sky-500/[0.05] px-4 py-3 text-[11px] leading-relaxed text-gray-600 ring-1 ring-inset ring-sky-500/15 dark:text-gray-300">
            <svg className="mt-0.5 h-4 w-4 shrink-0 text-sky-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            {modbus ? (
              <div>
                <div className="mb-1 font-semibold text-gray-700 dark:text-gray-200">{t(`${K}.hint_title`)}</div>
                <ul className="list-disc space-y-0.5 pl-4">
                  {[1, 2, 3].map((n) => (
                    <li key={n}>{t(`${K}.modbus_hint_${n}`)}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <span>{t(`${K}.field_hint`)}</span>
            )}
          </div>
        </div>

        {/* ─── ท้าย ─── */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 bg-gray-50/70 px-6 py-3.5 dark:border-gray-800 dark:bg-white/[0.02]">
          <span className={`inline-flex items-center gap-1.5 text-xs ${dirty ? 'text-amber-600 dark:text-amber-400' : 'text-gray-400'}`}>
            {dirty ? (
              <>
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                {t(`${K}.unsaved`)}
              </>
            ) : modbus ? (
              t(`${K}.mapped_count`, { n: specCount, total: rows.length })
            ) : null}
          </span>
          <div className="flex gap-2">
            <button type="button" className={BTN_OUTLINE} onClick={onClose}>
              {t(`${K}.cancel`)}
            </button>
            <button type="button" className={BTN_SAVE} disabled={!dirty || saving} onClick={handleSave} data-testid="pw-mqtt-modal-save">
              {saving ? t(`${K}.saving`) : t(`${K}.save`)}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** ค่าที่อ่าน/แปลงได้: raw (เทา) → ค่าจริง (เขียว) + หน่วย ; สถานะไม่ใช่ OK = ป้ายสีเหลือง ; live = ค่าสดล่าสุดจาก backend (สีกลาง) */
function Good({ raw, value, unit, status, live = false }: { raw: string; value: number | null; unit: string; status: string; live?: boolean }) {
  return (
    <div className="min-w-0 leading-tight">
      <div className={`font-mono text-sm font-semibold tabular-nums ${live ? 'text-gray-800 dark:text-gray-100' : 'text-emerald-600 dark:text-emerald-400'}`}>
        {value ?? '—'}
        {unit && <span className="ml-1 text-[11px] font-normal text-gray-400">{unit}</span>}
      </div>
      <div className="mt-0.5 flex items-center justify-end gap-1.5 font-mono text-[10px] text-gray-400">
        {live && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
        <span className="truncate" title={raw}>raw {raw}</span>
        {status !== 'OK' && <span className="rounded bg-amber-500/10 px-1 text-amber-600 dark:text-amber-400">{status}</span>}
      </div>
    </div>
  );
}

function Bad({ text, sub }: { text: string; sub?: string }) {
  return (
    <div className="min-w-0 text-right leading-tight">
      <div className="text-[11px] text-rose-600 dark:text-rose-400">{text}</div>
      {sub && <div className="mt-0.5 truncate font-mono text-[10px] text-gray-400" title={sub}>{sub}</div>}
    </div>
  );
}
