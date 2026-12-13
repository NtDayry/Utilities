import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BTN_OUTLINE, BTN_SAVE, INPUT_CLS } from '@/components/purified-water/settings/pwMqttStyles';
import useSwalAlert from '@/hooks/useSwalAlert';
import { ModbusDeviceInputs, SourceSwitch, SpecHeader, SpecInput } from '@/components/common/modbus/ModbusParts';
import { formatRegValue, modbusErrorText } from '@/lib/modbus/format';
import { NumInput } from '@/components/water-supply/water-system/WaterSystemFormParts';
import { DEFAULT_DEVICE, formatSpec, isModbusUrl, isSpec, isValidDevice, modbusUrl, parseModbusUrl, parseSpec, type ModbusDevice } from '@/lib/modbus/spec';
import {
  PW_MQTT_PASSWORD_MASK,
  apiErrorDetail,
  probePwMqtt,
  putPwMqttBroker,
  type PwMqttBroker,
  type PwMqttConfig,
  type PwMqttStatus,
} from '@/api/purifiedWater/pwMqttApi';

interface Props {
  config: PwMqttConfig | null;
  status: PwMqttStatus | null;
  canEdit: boolean;
  onSaved: () => void;
}

type Tone = 'ok' | 'warn' | 'error';

const EMPTY: PwMqttBroker = { url: '', username: '', password: '', enabled: true };

// input แบบกระชับ (เตี้ยกว่า INPUT_CLS เดิม) + เว้นที่ซ้ายให้ไอคอน
const INPUT = INPUT_CLS.replace('h-11', 'h-9').replace('py-2.5', 'py-1.5');
const WITH_ICON = 'pl-9';
const MB_CELL =
  'h-9 w-full rounded-lg border border-gray-300 bg-transparent px-2 text-sm font-mono text-gray-800 outline-none focus:border-brand-300 focus:ring-2 focus:ring-brand-500/20 disabled:opacity-40 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90';

/** ผลทดสอบอ่านของ 1 register */
type RegResult = { value: unknown } | { error: string };

const Icon = ({ d, className = 'w-4 h-4' }: { d: string; className?: string }) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
  </svg>
);

const ICONS = {
  wifi: 'M8.111 16.404a5.5 5.5 0 017.778 0M12 20h.01m-7.08-7.071c3.904-3.905 10.236-3.905 14.141 0M1.394 9.393c5.857-5.857 15.355-5.857 21.213 0',
  server: 'M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01',
  user: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z',
  lock: 'M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z',
  eye: 'M15 12a3 3 0 11-6 0 3 3 0 016 0z M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z',
  eyeOff: 'M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21',
  hash: 'M7 20l4-16m2 16l4-16M6 9h14M4 15h14',
  bolt: 'M13 10V3L4 14h7v7l9-11h-7z',
  check: 'M5 13l4 4L19 7',
  warn: 'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z',
  x: 'M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z',
  clock: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z',
  chip: 'M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z',
  info: 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
};

const Spinner = () => (
  <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
  </svg>
);

function Field({ label, hint, icon, extra, children, className = '' }: { label: string; hint?: ReactNode; icon: string; extra?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`block space-y-1.5 ${className}`}>
      <span className="flex items-center justify-between text-xs font-semibold text-gray-700 dark:text-gray-200">
        {label}
        {extra}
      </span>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-gray-400 dark:text-gray-500">
          <Icon d={icon} className="w-3.5 h-3.5" />
        </span>
        {children}
      </div>
      {hint && <span className="block text-[11px] leading-relaxed text-gray-400">{hint}</span>}
    </label>
  );
}

function Stat({ icon, label, value, tone = 'default' }: { icon: string; label: string; value: ReactNode; tone?: 'default' | 'ok' | 'error' | 'muted' }) {
  const toneCls = {
    default: 'text-sky-600 dark:text-sky-400 bg-sky-500/10',
    ok: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10',
    error: 'text-rose-600 dark:text-rose-400 bg-rose-500/10',
    muted: 'text-gray-500 bg-gray-500/10',
  }[tone];
  return (
    <div className="flex items-center gap-3 rounded-xl border border-gray-100 dark:border-gray-700 bg-gray-50/60 dark:bg-white/[0.02] px-3.5 py-3">
      <span className={`inline-flex shrink-0 items-center justify-center w-8 h-8 rounded-lg ${toneCls}`}>
        <Icon d={icon} />
      </span>
      <div className="min-w-0">
        <span className="block text-[11px] text-gray-400 leading-tight">{label}</span>
        <span className="block text-sm font-semibold text-gray-800 dark:text-white/90 truncate">{value}</span>
      </div>
    </div>
  );
}

function SectionTitle({ icon, title, desc }: { icon: string; title: string; desc: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 text-gray-400 dark:text-gray-500">
        <Icon d={icon} />
      </span>
      <div>
        <h4 className="text-sm font-semibold text-gray-900 dark:text-white leading-tight">{title}</h4>
        <p className="text-[11px] text-gray-400 mt-0.5">{desc}</p>
      </div>
    </div>
  );
}

/**
 * การ์ด "แหล่งข้อมูล": broker ที่ backend ใช้รับค่าเซนเซอร์ Purified Water + สถานะการเชื่อมต่อ
 * Modbus TCP = broker เสมือน modbus://host:port — ตำแหน่ง register ของแต่ละเซนเซอร์ตั้งในคอลัมน์ "แหล่งข้อมูล" ของตาราง
 */
export function PwMqttSourcePanel({ config, status, canEdit, onSaved }: Props) {
  const { t } = useTranslation();
  const swal = useSwalAlert();
  const [form, setForm] = useState<PwMqttBroker>(EMPTY);
  const [collapsed, setCollapsed] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [testTopic, setTestTopic] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ tone: Tone; text: string } | null>(null);
  const isModbus = isModbusUrl(form.url);
  const [device, setDevice] = useState<ModbusDevice>({ ...DEFAULT_DEVICE });
  useEffect(() => {
    const d = parseModbusUrl(config?.broker.url);
    if (d) setDevice(d);
  }, [config]);
  const setSource = (src: 'mqtt' | 'modbus') => {
    if (src === (isModbus ? 'modbus' : 'mqtt')) return;
    setForm(src === 'modbus' ? { ...form, url: modbusUrl(device), username: '', password: '' } : { ...form, url: '' });
  };
  const unitId = device.unit ?? 1;
  const changeDevice = (d: ModbusDevice) => {
    // เปลี่ยน Unit ID ตั้งต้น → register ทดสอบที่ใช้ Unit ID เดิมเปลี่ยนตาม
    if ((d.unit ?? 1) !== unitId) {
      setTestSpecs((xs) => xs.map((x) => {
        const r = parseSpec(x);
        return r && r.unit === unitId ? formatSpec({ ...r, unit: d.unit ?? 1 }) : x;
      }));
    }
    setDevice(d);
    setForm({ ...form, url: modbusUrl(d), username: '', password: '' });
    setMbResult(null);
  };
  /** Modbus: register ที่จะทดสอบอ่าน (เริ่มจาก register ของเซนเซอร์ที่บันทึกไว้ — แก้/เพิ่มได้โดยไม่ต้องบันทึก) */
  const [testSpecs, setTestSpecs] = useState<string[]>(['']);
  const [mbResult, setMbResult] = useState<Record<string, RegResult> | null>(null);
  useEffect(() => {
    const saved = [...new Set((config?.mappings ?? []).map((m) => m.field).filter(isSpec))];
    setTestSpecs(saved.length ? saved : ['']);
    setMbResult(null);
  }, [config]);
  const validTestSpecs = [...new Set(testSpecs.map((x) => x.trim()).filter((x) => parseSpec(x) !== null))];

  const saved = config?.broker.url ? config.broker : { ...(config?.broker ?? EMPTY), enabled: true };
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);

  useEffect(() => {
    // ยังไม่ได้ตั้ง broker → เปิดการ์ดไว้ให้เห็นทันที และเปิดใช้งานเป็นค่าเริ่มต้น
    if (config && !config.broker.url) {
      setForm({ ...config.broker, enabled: true });
      setCollapsed(false);
    } else {
      setForm(config?.broker ?? EMPTY);
    }
  }, [config]);

  useEffect(() => {
    if (!testTopic && config?.mappings.length) setTestTopic(config.mappings[0].topic);
  }, [config, testTopic]);

  const mappedCount = config?.mappings.filter((m) => m.topic).length ?? 0;
  const connected = !!status?.connected;
  const configured = !!saved.url && saved.enabled;
  const maskedPassword = form.password === PW_MQTT_PASSWORD_MASK;

  const ageText = (ms: number | null | undefined) => {
    if (ms == null) return t('page.settings_devices.mqtt.never');
    const s = Math.max(0, Math.round(ms / 1000));
    if (s < 60) return t('page.settings_devices.mqtt.ago_s', { n: s });
    if (s < 3600) return t('page.settings_devices.mqtt.ago_m', { n: Math.floor(s / 60) });
    return t('page.settings_devices.mqtt.ago_h', { n: Math.floor(s / 3600) });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await putPwMqttBroker({ ...form, url: form.url.trim(), username: form.username.trim() });
      swal.Toast({ title: t('page.settings_devices.mqtt.saved'), icon: 'success' });
      onSaved();
    } catch (err) {
      const msg = apiErrorDetail(err)?.errors?.url ? t('page.settings_devices.mqtt.url_invalid') : t('page.settings_devices.mqtt.save_failed');
      swal.error({ title: t('page.settings_devices.mqtt.save_failed'), message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleModbusTest = async () => {
    if (!isValidDevice(device) || !validTestSpecs.length) return;
    setTesting(true);
    setTestResult(null);
    setMbResult(null);
    try {
      const res = await probePwMqtt('modbus', { ...form, url: modbusUrl(device), username: '', password: '' }, Math.ceil(device.timeout * (validTestSpecs.length + 1)) + 5, validTestSpecs);
      if (res.ok) {
        const payload = (res.payload ?? {}) as Record<string, unknown>;
        const out: Record<string, RegResult> = {};
        for (const sp of validTestSpecs) out[sp] = sp in payload ? { value: payload[sp] } : { error: res.errors?.[sp] ?? 'no_value' };
        const n = validTestSpecs.filter((sp) => sp in payload).length;
        setMbResult(out);
        setTestResult({
          tone: n === validTestSpecs.length ? 'ok' : n ? 'warn' : 'error',
          text: t('points.modbus.ok', { n, total: validTestSpecs.length, ms: res.connectedMs }),
        });
      } else {
        setTestResult({ tone: 'error', text: `${t('points.modbus.failed')} — ${modbusErrorText(t, res.error)}` });
      }
    } catch {
      setTestResult({ tone: 'error', text: t('page.settings_devices.mqtt.test_failed') });
    } finally {
      setTesting(false);
    }
  };

  const handleTest = async () => {
    if (isModbus) return handleModbusTest();
    if (!testTopic.trim()) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await probePwMqtt(testTopic.trim(), form.url.trim() ? form : undefined, 8);
      setTestResult(
        res.ok
          ? { tone: 'ok', text: t('page.settings_devices.mqtt.test_ok', { ms: res.connectedMs, count: res.fields.length }) }
          : res.stage === 'connect'
            ? { tone: 'error', text: t('page.settings_devices.mqtt.test_connect_failed', { error: res.error }) }
            : { tone: 'warn', text: t('page.settings_devices.mqtt.test_no_message') },
      );
    } catch {
      setTestResult({ tone: 'error', text: t('page.settings_devices.mqtt.test_failed') });
    } finally {
      setTesting(false);
    }
  };

  const badge = !configured
    ? { cls: 'bg-gray-500/10 text-gray-500 border-gray-400/30', dot: 'bg-gray-400', text: t('page.settings_devices.mqtt.not_configured') }
    : connected
      ? { cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30', dot: 'bg-emerald-500 animate-pulse', text: t('page.settings_devices.mqtt.connected') }
      : { cls: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30', dot: 'bg-rose-500', text: t('page.settings_devices.mqtt.disconnected') };

  const resultCls: Record<Tone, { box: string; icon: string }> = {
    ok: { box: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25', icon: ICONS.check },
    warn: { box: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25', icon: ICONS.warn },
    error: { box: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25', icon: ICONS.x },
  };

  return (
    <div className="rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03] overflow-hidden shadow-sm" data-testid="pw-mqtt-panel">
      {/* ─── Header ─── */}
      <button
        type="button"
        onClick={() => setCollapsed(!collapsed)}
        aria-expanded={!collapsed}
        className="w-full flex items-center justify-between gap-3 px-5 py-4 md:px-6 bg-gray-50/50 dark:bg-gray-900/30 border-b border-gray-100 dark:border-gray-700 hover:bg-gray-100/60 dark:hover:bg-gray-900/50 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="inline-flex shrink-0 items-center justify-center w-10 h-10 rounded-xl bg-gradient-to-br from-sky-500/15 to-indigo-500/15 text-sky-600 dark:text-sky-400 ring-1 ring-inset ring-sky-500/20">
            <Icon d={ICONS.wifi} className="w-5 h-5" />
          </span>
          <div className="text-left min-w-0">
            <span className="text-sm font-bold text-gray-900 dark:text-white block leading-tight">{t('page.settings_devices.mqtt.title')}</span>
            <span className="text-[11px] text-gray-400 block truncate">
              {saved.url ? <span className="font-mono">{saved.url}</span> : t('page.settings_devices.mqtt.subtitle', { count: mappedCount, topics: status?.topics.length ?? 0 })}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold rounded-full border ${badge.cls}`} data-testid="pw-mqtt-badge">
            <span className={`w-2 h-2 rounded-full ${badge.dot}`} />
            {badge.text}
          </span>
          <svg className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${collapsed ? '' : 'rotate-180'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </button>

      {!collapsed && (
        <div className="divide-y divide-gray-100 dark:divide-gray-700">
          {/* ─── Status overview ─── */}
          <div className="p-5 md:px-6 space-y-3">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Stat
                icon={ICONS.wifi}
                label={t('page.settings_devices.mqtt.stat_status')}
                value={badge.text}
                tone={!configured ? 'muted' : connected ? 'ok' : 'error'}
              />
              <Stat icon={ICONS.chip} label={t('page.settings_devices.mqtt.stat_mapped')} value={mappedCount} />
              <Stat icon={ICONS.hash} label={t('page.settings_devices.mqtt.stat_topics')} value={status?.topics.length ?? 0} />
              <Stat icon={ICONS.clock} label={t('page.settings_devices.mqtt.stat_last')} value={ageText(status?.lastMessageAgeMs)} />
            </div>
            {!!status?.topics.length && (
              <div className="flex flex-wrap gap-1.5">
                {status.topics.map((tp) => (
                  <span key={tp} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono bg-gray-100 text-gray-600 dark:bg-white/[0.05] dark:text-gray-300">
                    <Icon d={ICONS.hash} className="w-3 h-3 opacity-60" />
                    {tp}
                  </span>
                ))}
              </div>
            )}
            {configured && !connected && status?.error && (
              <div className="flex items-start gap-2 text-xs rounded-lg px-3 py-2.5 bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20">
                <Icon d={ICONS.x} className="w-4 h-4 shrink-0 mt-px" />
                <span className="font-mono break-all">{status.error}</span>
              </div>
            )}
          </div>

          {/* ─── Broker connection ─── */}
          <div className="p-5 md:px-6 space-y-3.5">
            <SectionTitle icon={ICONS.server} title={t('page.settings_devices.mqtt.section_broker')} desc={t('page.settings_devices.mqtt.section_broker_desc')} />
            {!canEdit && (
              <div className="flex items-center gap-2 text-xs rounded-lg px-3 py-2 bg-gray-100 text-gray-500 dark:bg-white/[0.04] dark:text-gray-400">
                <Icon d={ICONS.info} />
                {t('page.settings_devices.mqtt.read_only')}
              </div>
            )}

            {canEdit && (
              <div className="max-w-5xl">
                <SourceSwitch value={isModbus ? 'modbus' : 'mqtt'} onChange={setSource} />
              </div>
            )}
            {isModbus ? (
              <div className="max-w-5xl space-y-2">
                <ModbusDeviceInputs value={device} onChange={changeDevice} invalid={!!device.host && !isValidDevice(device)} />
                <div className="grid gap-3 sm:grid-cols-6">
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">{t('points.modbus.unit_default')}</span>
                    <NumInput
                      className={`${MB_CELL} text-center`}
                      value={unitId}
                      min={0}
                      disabled={!canEdit}
                      aria-label={t('points.modbus.unit_default')}
                      onChange={(n) => changeDevice({ ...device, unit: Number.isFinite(n) ? Math.max(0, Math.min(255, Math.round(n))) : 1 })}
                    />
                  </label>
                  <p className="sm:col-span-5 self-end pb-2 text-[11px] text-gray-400">{t('page.settings_devices.mqtt.modbus_unit_hint')}</p>
                </div>
                <p className="text-[11px] text-gray-400">{t('page.settings_devices.mqtt.modbus_note')}</p>
              </div>
            ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)] gap-3 max-w-5xl">
              <Field className="sm:col-span-2 xl:col-span-1" label={t('page.settings_devices.mqtt.url')} icon={ICONS.server} hint={t('page.settings_devices.mqtt.url_hint')}>
                <input
                  className={`${INPUT} ${WITH_ICON} font-mono`}
                  value={form.url}
                  disabled={!canEdit}
                  placeholder="mqtt://192.168.12.77:1884"
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(e) => setForm({ ...form, url: e.target.value })}
                  data-testid="pw-mqtt-url"
                />
              </Field>
              <Field
                label={t('page.settings_devices.mqtt.username')}
                icon={ICONS.user}
                extra={<span className="text-[10px] font-normal text-gray-400">{t('page.settings_devices.mqtt.optional')}</span>}
              >
                <input
                  className={`${INPUT} ${WITH_ICON}`}
                  value={form.username}
                  disabled={!canEdit}
                  autoComplete="off"
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  data-testid="pw-mqtt-username"
                />
              </Field>
              <Field
                label={t('page.settings_devices.mqtt.password')}
                icon={ICONS.lock}
                extra={<span className="text-[10px] font-normal text-gray-400">{t('page.settings_devices.mqtt.optional')}</span>}
              >
                <input
                  className={`${INPUT} ${WITH_ICON} pr-9`}
                  type={showPassword && !maskedPassword ? 'text' : 'password'}
                  value={form.password}
                  disabled={!canEdit}
                  autoComplete="new-password"
                  placeholder={saved.password === PW_MQTT_PASSWORD_MASK ? t('page.settings_devices.mqtt.password_keep') : ''}
                  onFocus={() => form.password === PW_MQTT_PASSWORD_MASK && setForm({ ...form, password: '' })}
                  onBlur={() => !form.password && saved.password === PW_MQTT_PASSWORD_MASK && setForm({ ...form, password: PW_MQTT_PASSWORD_MASK })}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  data-testid="pw-mqtt-password"
                />
                {canEdit && !maskedPassword && !!form.password && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      setShowPassword(!showPassword);
                    }}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
                    title={showPassword ? t('page.settings_devices.mqtt.hide_password') : t('page.settings_devices.mqtt.show_password')}
                    aria-label={showPassword ? t('page.settings_devices.mqtt.hide_password') : t('page.settings_devices.mqtt.show_password')}
                  >
                    <Icon d={showPassword ? ICONS.eyeOff : ICONS.eye} />
                  </button>
                )}
              </Field>
            </div>
            )}

            {/* enabled switch */}
            <label
              className={`max-w-5xl flex items-center justify-between gap-4 rounded-xl border px-4 py-2.5 transition-colors ${
                form.enabled ? 'border-emerald-500/30 bg-emerald-500/[0.04]' : 'border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-white/[0.02]'
              } ${canEdit ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'}`}
            >
              <div>
                <span className="block text-sm font-medium text-gray-800 dark:text-white/90">{t('page.settings_devices.mqtt.enabled')}</span>
                <span className="block text-[11px] text-gray-400">{t('page.settings_devices.mqtt.enabled_desc')}</span>
              </div>
              <span className="relative inline-flex items-center shrink-0">
                <input
                  type="checkbox"
                  className="sr-only peer"
                  checked={form.enabled}
                  disabled={!canEdit}
                  onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                  data-testid="pw-mqtt-enabled"
                />
                <span className="w-11 h-6 bg-gray-200 rounded-full dark:bg-gray-700 peer-focus-visible:ring-3 peer-focus-visible:ring-emerald-500/30 peer-checked:bg-emerald-500 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border after:border-gray-300 after:rounded-full after:h-5 after:w-5 after:transition-all dark:after:border-gray-600 peer-checked:after:translate-x-full peer-checked:after:border-white" />
              </span>
            </label>
          </div>

          {/* ─── Test connection ─── */}
          {canEdit && (
            <div className="p-5 md:px-6 space-y-3 bg-gray-50/40 dark:bg-white/[0.01]">
              <SectionTitle icon={ICONS.bolt} title={t('page.settings_devices.mqtt.section_test')} desc={t('page.settings_devices.mqtt.section_test_desc')} />
              {isModbus ? (
                <div className="max-w-4xl space-y-2" data-testid="pw-modbus-test">
                  <p className="text-xs text-gray-500 dark:text-gray-400">{t('page.settings_devices.mqtt.modbus_test_hint')}</p>
                  <div className="overflow-x-auto custom-scrollbar">
                    <div className="min-w-[43rem] space-y-1.5">
                      <div className="flex gap-2">
                        <div className="flex-1">
                          <SpecHeader />
                        </div>
                        <span className="w-40 shrink-0 text-center text-[11px] font-semibold text-gray-500 dark:text-gray-400">{t('page.settings_devices.mqtt.modbus_value_col')}</span>
                        <span className="w-9 shrink-0" />
                      </div>
                      {testSpecs.map((sp, i) => {
                        const r = mbResult?.[sp.trim()];
                        return (
                          <div key={i} className="flex items-start gap-2" data-testid={`pw-modbus-reg-${i}`}>
                            <div className="flex-1">
                              <SpecInput
                                defaultUnit={unitId}
                                value={sp}
                                invalid={!!r && 'error' in r}
                                onChange={(v) => {
                                  setTestSpecs((xs) => xs.map((x, j) => (j === i ? v : x)));
                                  setMbResult(null);
                                }}
                              />
                            </div>
                            {/* ค่าที่อ่านได้จากการทดสอบ — คอลัมน์ด้านขวาของแต่ละแถว */}
                            <div
                              className={`h-9 w-40 shrink-0 flex items-center justify-center gap-1.5 rounded-lg border px-2 text-xs ${
                                r && 'value' in r
                                  ? 'border-emerald-500/30 bg-emerald-50 font-mono text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
                                  : r && 'error' in r
                                    ? 'border-rose-300/60 bg-rose-50 text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-400'
                                    : 'border-gray-200 bg-gray-50 text-gray-400 dark:border-gray-700 dark:bg-white/[0.02]'
                              }`}
                              title={r && 'error' in r ? modbusErrorText(t, r.error) : r && 'value' in r ? formatRegValue(r.value) : undefined}
                              data-testid={`pw-modbus-value-${i}`}
                            >
                              {r && 'value' in r && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />}
                              <span className="truncate">{r ? ('value' in r ? formatRegValue(r.value) : modbusErrorText(t, r.error)) : '—'}</span>
                            </div>
                            <button
                              type="button"
                              className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-lg border border-gray-200 text-gray-400 hover:text-rose-600 hover:border-rose-300 disabled:opacity-30 dark:border-gray-700"
                              disabled={testSpecs.length === 1}
                              onClick={() => setTestSpecs((xs) => xs.filter((_, j) => j !== i))}
                              title={t('page.settings_devices.mqtt.modbus_remove_reg')}
                              aria-label={t('page.settings_devices.mqtt.modbus_remove_reg')}
                            >
                              <Icon d={ICONS.x} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button type="button" className={`${BTN_OUTLINE} h-9! px-3`} onClick={() => setTestSpecs((xs) => [...xs, ''])} data-testid="pw-modbus-add-reg">
                      + {t('page.settings_devices.mqtt.modbus_add_reg')}
                    </button>
                    <button
                      type="button"
                      className={`${BTN_OUTLINE} h-9! px-4 shrink-0`}
                      disabled={testing || !isValidDevice(device) || validTestSpecs.length === 0}
                      onClick={handleTest}
                      data-testid="pw-mqtt-test"
                    >
                      {testing ? <Spinner /> : <Icon d={ICONS.bolt} />}
                      {testing ? t('points.modbus.reading') : t('points.modbus.test_btn')}
                    </button>
                    {!isValidDevice(device) && <span className="text-[11px] text-amber-600 dark:text-amber-400">{t('points.error.modbus_host_required')}</span>}
                  </div>
                </div>
              ) : (
              <div className="flex flex-col sm:flex-row gap-2 max-w-xl">
                <div className="relative flex-1">
                  <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-gray-400 dark:text-gray-500">
                    <Icon d={ICONS.hash} className="w-3.5 h-3.5" />
                  </span>
                  <input
                    className={`${INPUT} ${WITH_ICON} font-mono`}
                    value={testTopic}
                    placeholder="purified-water/ro"
                    spellCheck={false}
                    onChange={(e) => setTestTopic(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && !testing && testTopic.trim() && form.url.trim() && handleTest()}
                    data-testid="pw-mqtt-test-topic"
                  />
                </div>
                <button
                  type="button"
                  className={`${BTN_OUTLINE} h-9! px-4 shrink-0`}
                  disabled={testing || !testTopic.trim() || !form.url.trim()}
                  onClick={handleTest}
                  data-testid="pw-mqtt-test"
                >
                  {testing ? <Spinner /> : <Icon d={ICONS.bolt} />}
                  {testing ? t('page.settings_devices.mqtt.testing') : t('page.settings_devices.mqtt.test')}
                </button>
              </div>
              )}
              {testResult && (
                <div className={`max-w-xl flex items-start gap-2 text-xs rounded-lg px-3 py-2.5 border ${resultCls[testResult.tone].box}`} data-testid="pw-mqtt-test-result">
                  <Icon d={resultCls[testResult.tone].icon} className="w-4 h-4 shrink-0 mt-px" />
                  <span className="break-all">{testResult.text}</span>
                </div>
              )}
            </div>
          )}

          {/* ─── Footer actions ─── */}
          {canEdit && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 md:px-6 bg-gray-50/70 dark:bg-gray-900/30">
              <span className={`inline-flex items-center gap-1.5 text-xs ${dirty ? 'text-amber-600 dark:text-amber-400' : 'text-gray-400'}`}>
                {dirty && (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                    {t('page.settings_devices.mqtt.unsaved')}
                  </>
                )}
              </span>
              <div className="flex items-center gap-2">
                {dirty && (
                  <button type="button" className={BTN_OUTLINE} disabled={saving} onClick={() => setForm(saved)}>
                    {t('page.settings_devices.mqtt.reset')}
                  </button>
                )}
                <button type="button" className={BTN_SAVE} disabled={!dirty || saving} onClick={handleSave} data-testid="pw-mqtt-save">
                  {saving ? <Spinner /> : <Icon d={ICONS.check} />}
                  {saving ? t('page.settings_devices.mqtt.saving') : t('page.settings_devices.mqtt.save')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
