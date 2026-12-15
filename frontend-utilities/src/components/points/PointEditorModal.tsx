import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  BatteryCharging,
  Check,
  CheckCircle2,
  ChevronDown,
  Cpu,
  Database,
  Droplets,
  FileDown,
  Network,
  Flame,
  Fuel,
  Loader2,
  Plus,
  PlugZap,
  Server,
  ShieldCheck,
  Snowflake,
  Sun,
  Trash2,
  Wind,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import Button from '@/components/ui/button/Button';
import { NumInput, PathPicker } from '@/components/water-supply/water-system/WaterSystemFormParts';
import { Toggle } from '@/components/common/utility-alarms/shared';
import RecordingSettings from '@/components/common/RecordingSettings';
import { RegFields } from '@/components/common/modbus/ModbusParts';
import WwUnitIcon from '@/components/wastewater/WwUnitIcon';
import { useFeeds, useNow } from '@/hooks/useWaterSystemTopics';
import { DEFAULT_BROKER, feedKey, type Feed, type FeedSnapshot } from '@/lib/waterSystems/mqttTopics';
import { isValidBrokerUrl, isValidPath, isValidTopic, readPath, scanPayload, slugify, toBool, toNum, uniqueId, type ScannedPoint } from '@/lib/waterSystems/model';
import {
  EL_GENERATOR_KEYS,
  EL_ATS_KEYS,
  EL_GENERATOR_ON,
  FIELD_KEY,
  FIELD_KINDS,
  HOST_PATTERN,
  MAX_FIELDS,
  POINT_TYPES,
  WW_ICONS,
  defaultModbus,
  inverterStringKwp,
  isFreeDomain,
  newPoint,
  solarInverterIds,
  stringKwpTotal,
  sourceOf,
  validatePoint,
  wwField,
} from '@/lib/points/model';
import { BROKER_PASSWORD_MASK, getModbusTemplates, probeMqtt, testModbus } from '@/api/utilities/utilitiesApi';
import { usePointsStore } from '@/store/points';
import useSwalAlert from '@/hooks/useSwalAlert';
import type { BrokerConfig } from '@/types/waterSystem.types';
import type { ModbusConfig, ModbusReg, ModbusTemplate, ModbusTestResult, PointConfig, PointDomain, PointField, PointSource } from '@/types/point.types';

/** slave id ของค่าที่เท่ากับ `from` → `to` (ค่าที่ไม่ได้ตั้ง slave id ใช้ของจุดอยู่แล้ว) */
const remapUnit = (fields: PointField[], from: number, to: number): PointField[] =>
  fields.map((f) => (f.reg && f.reg.unit === from ? { ...f, reg: { ...f.reg, unit: to } } : f));

/**
 * ตั้งค่าการรับข้อมูลของจุดวัดไฟฟ้า / หน่วยบำบัดน้ำเสีย / Boiler / โซลาร์เซลล์ (เพิ่มใหม่ หรือแก้จุดเดิม) — admin
 *  1) ข้อมูลทั่วไป: ชื่อ (ไทย/อังกฤษ), ที่ตั้ง, ชนิด (+ พิกัด kVA / ลำดับขั้นตอน / ไอคอน / ค่าไฟต่อหน่วยของโซลาร์)
 *  2) แหล่งข้อมูล: MQTT  = Broker (ค่าพื้นฐาน หรือกำหนดเอง) + Topic → "เชื่อมต่อ / สแกน" = รอข้อความแรกแล้วแสดงตำแหน่งข้อมูลที่เลือกได้
 *                 Modbus TCP = IP / Port / Unit ID / รอบการอ่าน → "ทดสอบอ่าน" = backend อ่าน register ของทุกแถว ; ใช้ชุด register สำเร็จรูปได้
 *  3) ค่าที่อ่าน: เปิด/ปิด + ตำแหน่งข้อมูล (path หรือ register) + ตัวคูณ/ค่าชดเชย + ค่าที่อ่านได้ตอนนี้
 *     ไฟฟ้า = ค่ามาตรฐานของมิเตอร์ไฟฟ้า (จัดเป็นหมวด) ; น้ำเสีย = เพิ่ม/ลบได้ พร้อมหน่วย ช่วงเหมาะสม และค่ามาตรฐาน
 * เพิ่มจุดใหม่ต้องเชื่อมต่อสำเร็จก่อน (เหมือนการเพิ่มระบบน้ำ) ; แก้จุดเดิมบันทึกได้ทันที
 */

const SLOW_CONNECT_MS = 8_000;
/** จำนวนแถวค่าที่อ่านที่วาดต่อรอบ — จุดที่มีค่าหลายร้อยแถว (เช่น โซลาร์ 200 แถว) เปิดหน้าต่างได้ทันที แล้วเติมแถวที่เหลือทีละชุด */
const ROW_CHUNK = 40;
const numOrNull = (v: number) => (Number.isFinite(v) ? v : null);

/** สีประจำระบบ ใช้เฉพาะไอคอนหัวหน้าต่างและวงกลมขั้นตอนที่เสร็จแล้ว */
const ACCENT: Record<PointDomain, { tile: string; step: string }> = {
  electrical: { tile: 'bg-amber-500', step: 'bg-amber-500 text-white' },
  wastewater: { tile: 'bg-teal-500', step: 'bg-teal-500 text-white' },
  boiler: { tile: 'bg-orange-500', step: 'bg-orange-500 text-white' },
  solar: { tile: 'bg-yellow-500', step: 'bg-yellow-500 text-white' },
  chiller: { tile: 'bg-cyan-500', step: 'bg-cyan-500 text-white' },
};
/** ตัวอย่างในช่องกรอก (ชื่อ / topic) */
const PLACEHOLDER: Record<PointDomain, { th: string; en: string; topic: string; id: string }> = {
  electrical: { th: 'หม้อแปลงไฟฟ้า 6', en: 'Transformer 6', topic: 'power-meter/tr1', id: 'meter' },
  wastewater: { th: 'บ่อเติมอากาศ 2', en: 'Aeration Tank 2', topic: 'wwtp/eq-tank', id: 'unit' },
  boiler: { th: 'หม้อไอน้ำ 2', en: 'Steam Boiler 2', topic: 'boiler/b1', id: 'boiler' },
  solar: { th: 'โซลาร์เซลล์หลังคาอาคาร 4', en: 'Solar – Bldg 4 Roof', topic: 'solar/inverter1', id: 'solar' },
  chiller: { th: 'ชิลเลอร์ 2', en: 'Chiller 2', topic: 'chiller/ch1', id: 'chiller' },
};
type ModbusTest = { status: 'busy' | 'ok' | 'bad'; result: ModbusTestResult | null; error: string | null };
const TYPE_ICON: Record<string, ReactNode> = {
  main: <Zap className="h-4 w-4" />,
  transformer: <BatteryCharging className="h-4 w-4" />,
  chiller: <Snowflake className="h-4 w-4" />,
  utility: <Wind className="h-4 w-4" />,
  process: <Activity className="h-4 w-4" />,
  effluent: <ShieldCheck className="h-4 w-4" />,
  equipment: <Cpu className="h-4 w-4" />,
  generator: <Fuel className="h-4 w-4" />,
  ats: <Zap className="h-4 w-4" />,
  boiler: <Flame className="h-4 w-4" />,
  fuel: <Fuel className="h-4 w-4" />,
  water: <Droplets className="h-4 w-4" />,
  array: <Sun className="h-4 w-4" />,
  inverter: <BatteryCharging className="h-4 w-4" />,
};
/** หมวดของค่ามาตรฐานมิเตอร์ไฟฟ้า */
const EL_SECTIONS: { id: string; keys: string[] }[] = [
  { id: 'power', keys: ['kw', 'kva', 'kvar', 'pf', 'hz'] },
  { id: 'voltage', keys: ['v_ll', 'v_l1', 'v_l2', 'v_l3', 'v_l12', 'v_l23', 'v_l31'] },
  { id: 'current', keys: ['a_avg', 'a_l1', 'a_l2', 'a_l3'] },
  { id: 'phase_power', keys: ['kw_l1', 'kw_l2', 'kw_l3'] },
  { id: 'energy', keys: ['kwh', 'phase_loss'] },
  { id: 'generator', keys: EL_GENERATOR_KEYS },
  { id: 'ats', keys: EL_ATS_KEYS },
];

const input =
  'h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-brand-400 focus:ring-4 focus:ring-brand-500/10 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90';
const inputSm = input.replace('h-10', 'h-9');
const invalidCls = 'border-red-400 focus:border-red-500 focus:ring-red-500/10';

type ConnTone = 'idle' | 'busy' | 'ok' | 'bad';
const CONN_PILL: Record<ConnTone, string> = {
  idle: 'bg-gray-100 text-gray-600 dark:bg-white/5 dark:text-gray-400',
  busy: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300',
  ok: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  bad: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300',
};
const CONN_ICON: Record<ConnTone, ReactNode> = {
  idle: <PlugZap className="h-3.5 w-3.5" />,
  busy: <Loader2 className="h-3.5 w-3.5 animate-spin" />,
  ok: <CheckCircle2 className="h-3.5 w-3.5" />,
  bad: <XCircle className="h-3.5 w-3.5" />,
};

interface Props {
  domain: PointDomain;
  /** null = เพิ่มจุดใหม่ */
  point: PointConfig | null;
  onClose: () => void;
  onSaved?: (p: PointConfig) => void;
  /** เพิ่มจุดใหม่: ชนิดเริ่มต้น (เช่น ปุ่ม "ตั้งค่า ATS" ในหน้าเครื่องปั่นไฟ) */
  initialType?: PointConfig['type'];
}

/** จุดใหม่ตามชนิดเริ่มต้น — เครื่องปั่นไฟ/ATS เปิดค่าของชนิดนั้นให้ (ATS ใช้ Modbus เป็นค่าเริ่มต้น) */
function initialDraft(domain: PointDomain, type?: PointConfig['type']): PointConfig {
  const p = newPoint(domain);
  if (domain !== 'electrical' || !type) return p;
  if (type === 'generator') return { ...p, type, fields: p.fields.map((f) => (EL_GENERATOR_ON.includes(f.key) ? { ...f, enabled: true } : f)) };
  if (type === 'ats') return { ...p, type, source: 'modbus', fields: p.fields.map((f) => ({ ...f, enabled: EL_ATS_KEYS.includes(f.key) })) };
  return { ...p, type };
}

export default function PointEditorModal({ domain, point, onClose, onSaved, initialType }: Props) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const creating = point === null;
  const accent = ACCENT[domain];
  const all = usePointsStore((s) => s.domains[domain].points);
  const save = usePointsStore((s) => s.save);
  const [draft, setDraft] = useState<PointConfig>(() => (point ? structuredClone(point) : initialDraft(domain, initialType)));
  const [custom, setCustom] = useState(() => point?.broker != null);
  const [broker, setBroker] = useState<BrokerConfig>(() => (point?.broker ? { ...point.broker } : { url: '', username: '', password: '' }));
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const [source, setSource] = useState<PointSource>(() => (point ? sourceOf(point) : initialType === 'ats' ? 'modbus' : 'mqtt'));
  const [modbus, setModbus] = useState<ModbusConfig>(() => ({ ...defaultModbus(), ...(point?.modbus ?? {}) }));
  const [mbTest, setMbTest] = useState<ModbusTest | null>(null);
  const [templates, setTemplates] = useState<ModbusTemplate[]>([]);
  const isModbus = source === 'modbus';
  const swal = useSwalAlert();
  // เครื่องปั่นไฟ: ตั้งการเชื่อมต่อ ATS ที่จับคู่ (คนละจุด คนละ IP) ได้ในหน้านี้ด้วย — บันทึกพร้อมกัน
  useEffect(() => {
    if (!isModbus || templates.length) return;
    getModbusTemplates()
      .then((all) => setTemplates(all.filter((x) => x.domains.includes(domain))))
      .catch((e) => console.warn('[points] modbus templates failed:', e));
  }, [isModbus, domain, templates.length]);
  const set = (patch: Partial<PointConfig>) => setDraft((d) => ({ ...d, ...patch }));
  // โซลาร์เซลล์: String Capacity ต่ออินเวอร์เตอร์ (แบบ Set String Capacity ของ FusionSolar) — แสดงเมื่อจุดมี field inv<n>_*
  const draftFields = draft.fields;
  const invIds = useMemo(() => (domain === 'solar' ? solarInverterIds({ fields: draftFields }) : []), [domain, draftFields]);
  const strTotal = stringKwpTotal(draft);
  const setStringKwp = (n: number, x: number) =>
    setDraft((d) => {
      const next = { ...(d.stringKwp ?? {}) };
      if (Number.isFinite(x) && x > 0) next[String(n)] = x;
      else delete next[String(n)];
      return { ...d, stringKwp: next };
    });
  /** เปลี่ยนชนิด — จุดไฟฟ้าใหม่ที่เลือก "เครื่องปั่นไฟ" เปิดค่าของเครื่องปั่นไฟให้ด้วย (ปิดเองได้) */
  const setType = (type: PointConfig['type']) =>
    setDraft((d) => ({
      ...d,
      type,
      fields: domain === 'electrical' && !point && type === 'generator' ? d.fields.map((f) => (EL_GENERATOR_ON.includes(f.key) ? { ...f, enabled: true } : f)) : d.fields,
    }));
  const setField = useCallback((i: number, patch: Partial<PointField>) => setDraft((d) => ({ ...d, fields: d.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) })), []);
  // วาดแถวค่าที่อ่านทีละชุด (ไม่บล็อกการเปิดหน้าต่าง)
  const fieldCount = draft.fields.length;
  const [rowLimit, setRowLimit] = useState(ROW_CHUNK);
  useEffect(() => {
    if (rowLimit >= fieldCount) return;
    const id = requestAnimationFrame(() => setRowLimit((n) => n + ROW_CHUNK));
    return () => cancelAnimationFrame(id);
  }, [rowLimit, fieldCount]);

  const brokerOk = isModbus || !custom || isValidBrokerUrl(broker.url);
  const topicOk = isValidTopic(draft.topic);
  const hostOk = HOST_PATTERN.test(modbus.host);

  // ---------------- เชื่อมต่อ / สแกน ----------------
  const [target, setTarget] = useState<(Feed & { since: number }) | null>(null);
  const viaProbe = target !== null && target.broker !== null;
  const [probe, setProbe] = useState<FeedSnapshot | null>(null);
  useEffect(() => {
    if (!viaProbe || !target) {
      setProbe(null);
      return;
    }
    let alive = true;
    setProbe({ status: 'connecting', error: null, raw: undefined, at: null });
    // แก้จุดเดิม: รหัสผ่านที่ปิดบัง → backend ใช้รหัสผ่านที่บันทึกไว้ของจุดนี้
    probeMqtt({ broker: target.broker, topic: target.topic, timeout_sec: 15, system_id: point ? `${domain}:${point.id}` : undefined })
      .then((r) => {
        if (!alive) return;
        if (r.ok) setProbe({ status: 'connected', error: null, raw: r.payload, at: Date.now() });
        else setProbe({ status: 'offline', error: r.stage === 'message' ? 'probe_no_message' : `probe_failed:${r.error}`, raw: undefined, at: null });
      })
      .catch((e) => {
        if (!alive) return;
        const code = e?.response?.status;
        setProbe({ status: 'offline', error: code === 401 ? 'unauthorized' : code === 403 ? 'forbidden' : `probe_failed:${e?.message ?? ''}`, raw: undefined, at: null });
      });
    return () => {
      alive = false;
    };
  }, [target, viaProbe, domain, point]);
  const liveSnap = useFeeds(target && !viaProbe && !isModbus ? [target] : [])[target ? feedKey(target) : ''];
  const snap = isModbus ? undefined : viaProbe ? (probe ?? undefined) : liveSnap;
  const scanned = useMemo(() => scanPayload(snap?.raw), [snap?.raw]);
  const connected = isModbus ? mbTest?.status === 'ok' : snap?.status === 'connected';
  // นับเวลาเฉพาะตอนรอเชื่อมต่อ MQTT — เดิมเดินทุกวินาทีตลอดเวลา ทำให้ทั้งหน้าต่าง (หลายร้อยแถว) วาดใหม่ทุกวินาที
  const now = useNow(1000, !isModbus && target !== null && !connected);
  const hasData = isModbus ? mbTest?.status === 'ok' : snap?.raw !== undefined;
  const failed = isModbus ? mbTest?.status === 'bad' : snap?.status === 'offline';
  const slow = !isModbus && target !== null && !connected && now - target.since > SLOW_CONNECT_MS;

  // ลำดับของการกด "ทดสอบอ่าน" — คำตอบของรอบเก่า (ที่มาช้ากว่ารอบใหม่ / หลังเปลี่ยนการเชื่อมต่อ) ไม่ให้ทับสถานะปัจจุบัน
  const mbSeq = useRef(0);
  const changeConnection = (fn: () => void) => {
    fn();
    setTarget(null);
    mbSeq.current += 1;
    setMbTest(null);
  };
  /** Modbus: ให้ backend อ่าน register ของทุกแถว (ไม่บันทึก) */
  const runModbusTest = (fields: PointField[] = draft.fields, dev: ModbusConfig = modbus) => {
    const seq = ++mbSeq.current;
    setMbTest({ status: 'busy', result: null, error: null });
    testModbus(domain, { modbus: dev, fields })
      .then((r) => {
        if (seq === mbSeq.current) setMbTest({ status: r.ok ? 'ok' : 'bad', result: r, error: r.error });
      })
      .catch((e) => {
        if (seq !== mbSeq.current) return;
        const code = e?.response?.status;
        setMbTest({ status: 'bad', result: null, error: code === 401 ? t('water_systems.error.unauthorized') : code === 403 ? t('water_systems.error.forbidden') : (e?.message ?? 'error') });
      });
  };
  const connect = () => {
    setTried(true);
    if (isModbus) {
      if (hostOk) runModbusTest();
      return;
    }
    if (!brokerOk || !topicOk) return;
    setTarget({ broker: custom ? { ...broker } : null, topic: draft.topic, since: Date.now() });
  };
  const switchSource = (s: PointSource) => changeConnection(() => setSource(s));
  /** เปลี่ยน slave id ของจุด → ค่าที่ใช้ slave id เดิมของจุดเปลี่ยนตาม (ค่าที่ตั้ง slave อื่นไว้เอง เช่น inverter หลายตัว คงเดิม) */
  const changeModbus = (m: ModbusConfig) => changeConnection(() => {
    if (m.unitId !== modbus.unitId) set({ fields: remapUnit(draft.fields, modbus.unitId, m.unitId) });
    setModbus(m);
  });
  /** ใช้ชุด register สำเร็จรูป — แทนตารางค่าที่อ่านทั้งหมด (คง IP ที่กรอกไว้) */
  const applyTemplate = async (tpl: ModbusTemplate) => {
    if (draft.fields.length) {
      const res = await swal.confirm({ title: t('points.modbus.template_title'), message: t('points.modbus.template_confirm', { name: tpl.name }) });
      if (!res.isConfirmed) return;
    }
    // จุดที่ตั้ง IP + slave id ไว้แล้ว และ template ใช้ slave เดียวทั้งชุด → ใช้ slave id ของจุด (template ตั้งไว้ 1 แต่มิเตอร์หน้างานอาจเป็น 10)
    const tplUnits = new Set(tpl.fields.filter((f) => f.reg).map((f) => f.reg!.unit ?? tpl.modbus.unitId));
    const keepUnit = !!modbus.host && modbus.unitId > 0 && tplUnits.size <= 1 && modbus.unitId !== (tpl.modbus.unitId ?? 1);
    const dev: ModbusConfig = { ...defaultModbus(), ...tpl.modbus, host: modbus.host || tpl.modbus.host, ...(keepUnit ? { unitId: modbus.unitId } : {}) };
    const base = tpl.fields.map((f) => ({ ...f, path: f.path || '' }));
    const fields = keepUnit ? remapUnit(base, tpl.modbus.unitId ?? 1, modbus.unitId) : base;
    setModbus(dev);
    set({ fields });
    setOpen(new Set());
    if (HOST_PATTERN.test(dev.host)) runModbusTest(fields, dev);
    else setMbTest(null);
  };

  const errorText = (() => {
    const err = snap?.error;
    if (!err) return err;
    if (err.startsWith('probe_failed')) return `${t('water_systems.error.probe_failed')}${err.length > 13 ? ` (${err.slice(13)})` : ''}`;
    if (['probe_no_message', 'broker_offline', 'unauthorized', 'unsaved_broker'].includes(err)) return t(`water_systems.error.${err}`);
    return err;
  })();

  const preview = (f: PointField): string | null => {
    if (!hasData) return null;
    if (isModbus && !f.reg) return null;
    if (!isModbus && !isValidPath(f.path)) return null;
    const raw = isModbus ? mbTest?.result?.values[f.key] : readPath(snap?.raw, f.path);
    if (f.kind === 'onoff') {
      const b = toBool(raw);
      return b === null ? null : b ? 'ON' : 'OFF';
    }
    const n = toNum(raw);
    return n === null ? null : `${Number((n * f.scale + f.offset).toFixed(Math.max(f.dp, 2)))}${f.unit ? ` ${f.unit}` : ''}`;
  };

  // ---------------- บันทึก ----------------
  const final = (): PointConfig => {
    const id = creating ? uniqueId(slugify(draft.nameEn || draft.name) || PLACEHOLDER[domain].id, all.map((p) => p.id)) : draft.id;
    return {
      ...draft,
      id,
      name: draft.name.trim(),
      nameEn: draft.nameEn.trim(),
      source,
      broker: custom ? { ...broker } : null,
      topic: draft.topic.trim(),
      modbus: isModbus || modbus.host ? { ...modbus, host: modbus.host.trim() } : null,
    };
  };
  const errors = validatePoint(final(), { requireTopic: creating });
  const needsConnect = creating && (!target || !connected);
  const canSave = Object.keys(errors).length === 0 && brokerOk && !needsConnect;

  const onSave = async () => {
    setTried(true);
    if (!canSave) return;
    setSaving(true);
    setSaveError('');
    try {
      const saved = await save(domain, final());
      onSaved?.(saved);
      onClose();
    } catch (e) {
      console.error('[points] save failed:', e);
      setSaveError(t('points.error.save_failed'));
      setSaving(false);
    }
  };

  const fieldLabel = (f: PointField) => (domain === 'electrical' ? t(`points.el_field.${f.key}`) : (isEn && f.nameEn) || f.name || '');
  const keyUses = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of draftFields) m.set(f.key, (m.get(f.key) ?? 0) + 1);
    return m;
  }, [draftFields]);
  const onCount = draft.fields.filter((f) => f.enabled).length;
  const liveCount = draft.fields.filter((f) => f.enabled && preview(f) !== null).length;

  const addField = () => {
    const key = uniqueId('param', draft.fields.map((f) => f.key)).replace(/-/g, '_');
    setOpen((o) => new Set(o).add(draft.fields.length));
    set({ fields: [...draft.fields, wwField(key, { name: '', path: '' })] });
  };
  const regError = (f: PointField) => (isModbus ? mbTest?.result?.errors[f.key] : undefined);
  const removeField = useCallback((i: number) => {
    setDraft((d) => ({ ...d, fields: d.fields.filter((_, j) => j !== i) }));
    setOpen((o) => new Set([...o].filter((x) => x !== i).map((x) => (x > i ? x - 1 : x))));
  }, []);
  const toggleOpen = useCallback((i: number) => setOpen((o) => (o.has(i) ? new Set([...o].filter((x) => x !== i)) : new Set(o).add(i))), []);

  // ---------------- สถานะการเชื่อมต่อ (หัวหน้าต่าง + ขั้นที่ 2) ----------------
  const conn: { tone: ConnTone; text: string } = isModbus
    ? !mbTest
      ? { tone: 'idle', text: t('points.modbus.idle') }
      : mbTest.status === 'busy'
        ? { tone: 'busy', text: t('points.modbus.reading') }
        : mbTest.status === 'ok'
          ? {
              tone: 'ok',
              text: t('points.modbus.ok', {
                n: Object.values(mbTest.result?.values ?? {}).filter((v) => v !== null).length,
                total: Object.keys(mbTest.result?.values ?? {}).length,
                ms: mbTest.result?.ms ?? 0,
              }),
            }
          : { tone: 'bad', text: t('points.modbus.failed') }
    : !target
    ? { tone: 'idle', text: t('points.editor.conn_idle') }
    : hasData
      ? { tone: 'ok', text: t('water_systems.connect.st_data', { n: scanned.filter((p) => p.type !== 'object').length }) }
      : failed
        ? { tone: 'bad', text: t('water_systems.connect.st_failed') }
        : connected
          ? { tone: 'busy', text: t('water_systems.connect.st_waiting') }
          : { tone: 'busy', text: t('water_systems.connect.st_connecting') };

  const generalDone = !errors.name;
  const mqttDone = (isModbus ? hostOk : topicOk && brokerOk) && (!creating || connected);
  const fieldsDone = !errors.fields && onCount > 0;

  return (
    <Modal isOpen onClose={onClose} size="6xl" animation="zoom" showCloseButton={false} className="overflow-hidden">
      <div className="flex max-h-[92vh] flex-col">
        {/* ---------- หัวหน้าต่าง ---------- */}
        <header className="flex items-start gap-4 border-b border-gray-100 px-5 py-4 sm:px-7 sm:py-5 dark:border-gray-700">
          <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white ${accent.tile}`}>
            {isFreeDomain(domain) ? <WwUnitIcon unit={draft.icon} className="h-5 w-5" /> : (TYPE_ICON[draft.type] ?? <Zap className="h-5 w-5" />)}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-lg font-bold text-gray-900 dark:text-white">{creating ? t(`points.editor.add_title_${domain}`) : draft.name || point.name}</h3>
            <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">{creating ? t(`points.editor.intro_${domain}`) : t(`points.settings.title_${domain}`)}</p>
          </div>
          <span className={`hidden shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold sm:inline-flex ${CONN_PILL[conn.tone]}`}>
            {CONN_ICON[conn.tone]}
            {conn.tone === 'ok' ? t(isModbus ? 'points.modbus.ok_short' : 'points.editor.conn_ok_short') : conn.text}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('water_systems.cancel')}
            className="-mr-1 rounded-lg p-2 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:bg-white/5 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        {/* ---------- เนื้อหา ---------- */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-5 py-6 sm:px-7">
          {/* 1) ข้อมูลทั่วไป */}
          <Step n={1} done={generalDone} accent={accent.step} title={t('points.editor.step_general')} hint={t('points.editor.general_hint')}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Labeled label={t('points.name_th')} required error={tried && errors.name ? t(`points.error.${errors.name}`) : undefined}>
                <input
                  className={`${input} ${tried && errors.name ? invalidCls : ''}`}
                  value={draft.name}
                  onChange={(e) => set({ name: e.target.value })}
                  autoFocus={creating}
                  placeholder={PLACEHOLDER[domain].th}
                />
              </Labeled>
              <Labeled label={t('points.name_en')}>
                <input className={input} value={draft.nameEn} onChange={(e) => set({ nameEn: e.target.value })} placeholder={PLACEHOLDER[domain].en} />
              </Labeled>
              <Labeled label={t('points.location_th')}>
                <input className={input} value={draft.location} onChange={(e) => set({ location: e.target.value })} />
              </Labeled>
              <Labeled label={t('points.location_en')}>
                <input className={input} value={draft.locationEn} onChange={(e) => set({ locationEn: e.target.value })} />
              </Labeled>
            </div>

            <div className="mt-5">
              <span className="mb-2 block text-xs font-semibold text-gray-600 dark:text-gray-300">{t('points.type')}</span>
              <div className={`grid gap-2 ${POINT_TYPES[domain].length > 3 ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3'}`}>
                {POINT_TYPES[domain].map((k) => {
                  const on = draft.type === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setType(k as PointConfig['type'])}
                      className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                        on
                          ? 'border-brand-500 bg-brand-50 font-semibold text-brand-700 dark:bg-brand-500/10 dark:text-brand-300'
                          : 'border-gray-200 text-gray-600 hover:border-gray-300 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5'
                      }`}
                    >
                      <span className={on ? 'text-brand-600 dark:text-brand-400' : 'text-gray-400'}>{TYPE_ICON[k]}</span>
                      {t(`points.type_${domain}.${k}`)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-3">
              {domain === 'electrical' ? (
                <Labeled label={t('points.rating_kva')} hint={t('points.rating_kva_hint')}>
                  <div className="relative">
                    <NumInput className={`${input} pr-12`} value={draft.ratingKva} min={0} onChange={(n) => set({ ratingKva: Number.isFinite(n) && n > 0 ? n : 0 })} />
                    <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-gray-400">kVA</span>
                  </div>
                </Labeled>
              ) : domain === 'wastewater' ? (
                <Labeled label={t('points.stage')} hint={t('points.stage_hint')}>
                  <NumInput className={input} value={draft.stage} min={0} onChange={(n) => set({ stage: Number.isFinite(n) ? Math.max(0, Math.min(99, Math.round(n))) : 0 })} />
                </Labeled>
              ) : domain === 'solar' ? (
                <>
                  <Labeled label={t('points.tariff')} hint={t('points.tariff_hint')}>
                    <div className="relative">
                      <NumInput className={`${input} pr-16`} value={draft.tariff ?? 0} min={0} onChange={(n) => set({ tariff: Number.isFinite(n) && n > 0 ? n : 0 })} />
                      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-gray-400">฿/kWh</span>
                    </div>
                  </Labeled>
                  {!invIds.length && (
                    <Labeled label={t('points.capacity_kwp')} hint={t('points.capacity_kwp_hint')}>
                      <div className="relative">
                        <NumInput className={`${input} pr-14`} value={draft.capacityKwp ?? 0} min={0} onChange={(n) => set({ capacityKwp: Number.isFinite(n) && n > 0 ? n : 0 })} />
                        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-gray-400">kWp</span>
                      </div>
                    </Labeled>
                  )}
                  <Labeled label={t('points.grid_date')} hint={t('points.grid_date_hint')}>
                    <input
                      type="date"
                      className={`${input} [color-scheme:light] dark:[color-scheme:dark]`}
                      value={draft.gridDate ?? ''}
                      onChange={(e) => set({ gridDate: e.target.value })}
                    />
                  </Labeled>
                  {invIds.length > 0 && (
                    <div className="sm:col-span-3">
                      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">{t('points.string_kwp')}</span>
                        <span className="text-xs text-gray-500 dark:text-gray-400">
                          {t('points.string_kwp_total')}:{' '}
                          <span className="font-semibold tabular-nums text-gray-800 dark:text-gray-100">{strTotal !== null ? `${strTotal.toFixed(3)} kWp` : '--'}</span>
                        </span>
                      </div>
                      <div className="overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700">
                        <table className="w-full text-sm">
                          <thead className="bg-gray-50 text-xs text-gray-500 dark:bg-white/[0.03] dark:text-gray-400">
                            <tr>
                              <th className="px-3 py-2 text-left font-semibold">{t('points.string_kwp_inverter')}</th>
                              <th className="w-48 px-3 py-2 text-left font-semibold">{t('points.string_kwp_col')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                            {invIds.map((n) => (
                              <tr key={n}>
                                <td className="px-3 py-1.5 text-gray-700 dark:text-gray-200">{t('solar_plant.inv.name', { n })}</td>
                                <td className="px-3 py-1.5">
                                  <div className="relative">
                                    <NumInput
                                      className={`${input} pr-14`}
                                      value={inverterStringKwp(draft, n) ?? 0}
                                      min={0}
                                      aria-label={`${t('solar_plant.inv.name', { n })} — ${t('points.string_kwp_col')}`}
                                      onChange={(x) => setStringKwp(n, x)}
                                    />
                                    <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-gray-400">kWp</span>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <span className="mt-1 block text-xs text-gray-500 dark:text-gray-400">{t('points.string_kwp_hint')}</span>
                    </div>
                  )}
                </>
              ) : null}
              <Labeled label={t('points.object_id')} hint={t('points.object_id_hint')} className={domain === 'electrical' ? 'sm:col-span-2' : domain === 'wastewater' || domain === 'solar' ? '' : 'sm:col-span-2'}>
                <input className={`${input} font-mono`} value={draft.objectId} onChange={(e) => set({ objectId: e.target.value.trim() })} spellCheck={false} />
              </Labeled>
              {isFreeDomain(domain) && (
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-gray-600 dark:text-gray-300">{t('points.icon')}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {WW_ICONS.map((k) => (
                      <button
                        key={k}
                        type="button"
                        title={t(`points.ww_icon.${k}`)}
                        aria-label={t(`points.ww_icon.${k}`)}
                        aria-pressed={draft.icon === k}
                        onClick={() => set({ icon: k })}
                        className={`flex h-9 w-9 items-center justify-center rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                          draft.icon === k ? 'bg-teal-500 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200 dark:bg-white/5 dark:text-gray-400 dark:hover:bg-white/10'
                        }`}
                      >
                        <WwUnitIcon unit={k} className="h-4 w-4" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Step>

          {/* 2) แหล่งข้อมูล: MQTT / Modbus TCP */}
          <Step n={2} done={mqttDone} accent={accent.step} title={t('points.editor.step_source')} hint={isModbus ? t('points.modbus.hint') : t('points.editor.mqtt_hint')}>
            <div className="mb-4 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t('points.editor.step_source')}>
              {(['mqtt', 'modbus'] as PointSource[]).map((k) => {
                const on = source === k;
                return (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => switchSource(k)}
                    className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                      on ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/10' : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-white/5'
                    }`}
                  >
                    <span className={`mt-0.5 ${on ? 'text-brand-600 dark:text-brand-400' : 'text-gray-400'}`}>{k === 'mqtt' ? <Server className="h-4.5 w-4.5" /> : <Network className="h-4.5 w-4.5" />}</span>
                    <span>
                      <span className={`block text-sm font-semibold ${on ? 'text-brand-700 dark:text-brand-300' : 'text-gray-800 dark:text-gray-100'}`}>{k === 'mqtt' ? 'MQTT' : 'Modbus TCP'}</span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400">{t(`points.source_desc.${k}`)}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {isModbus ? (
              <ModbusPanel
                modbus={modbus}
                onChange={changeModbus}
                hostError={tried && (errors.modbus || !hostOk) ? t(`points.error.${errors.modbus ?? (modbus.host ? 'modbus_host_invalid' : 'modbus_host_required')}`) : undefined}
                onTest={connect}
                testing={mbTest?.status === 'busy'}
                templates={templates}
                onTemplate={applyTemplate}
              />
            ) : (
              <>
                <div className="inline-flex rounded-lg bg-gray-100 p-1 dark:bg-white/5" role="group">
                  {[false, true].map((c) => (
                    <button
                      key={String(c)}
                      type="button"
                      aria-pressed={custom === c}
                      onClick={() => changeConnection(() => setCustom(c))}
                      className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                        custom === c ? 'bg-white font-semibold text-gray-900 shadow-sm dark:bg-gray-800 dark:text-white' : 'text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-white'
                      }`}
                    >
                      <Server className="h-3.5 w-3.5" />
                      {c ? t('points.editor.broker_custom') : t('points.editor.broker_default')}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                  {custom ? t('points.editor.broker_custom_hint') : t('points.editor.broker_default_hint', { url: DEFAULT_BROKER.url })}
                </p>

                {custom && (
                  <div className="mt-4 grid gap-4 sm:grid-cols-6">
                    <Labeled label={t('points.editor.broker_url')} required error={tried && !brokerOk ? t('water_systems.error.broker_invalid') : undefined} className="sm:col-span-6">
                      <input
                        className={`${input} font-mono ${tried && !brokerOk ? invalidCls : ''}`}
                        value={broker.url}
                        onChange={(e) => changeConnection(() => setBroker({ ...broker, url: e.target.value.trim() }))}
                        placeholder="mqtt://192.168.1.10:1883"
                        spellCheck={false}
                      />
                    </Labeled>
                    <Labeled label={t('water_systems.connect.username')} className="sm:col-span-3">
                      <input className={input} value={broker.username} autoComplete="off" onChange={(e) => changeConnection(() => setBroker({ ...broker, username: e.target.value }))} />
                    </Labeled>
                    <Labeled label={t('water_systems.connect.password')} className="sm:col-span-3" hint={broker.password === BROKER_PASSWORD_MASK ? t('points.password_kept') : undefined}>
                      <input className={input} type="password" value={broker.password} autoComplete="new-password" onChange={(e) => changeConnection(() => setBroker({ ...broker, password: e.target.value }))} />
                    </Labeled>
                  </div>
                )}

                <div className="mt-4">
                  <Labeled
                    label={t('water_systems.topic')}
                    required={creating}
                    error={tried && errors.topic ? t(`water_systems.error.${errors.topic}`) : undefined}
                    hint={!creating && !draft.topic ? t('points.topic_empty_hint') : undefined}
                  >
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        className={`${input} flex-1 font-mono ${tried && errors.topic ? invalidCls : ''}`}
                        value={draft.topic}
                        onChange={(e) => changeConnection(() => set({ topic: e.target.value.trim() }))}
                        onKeyDown={(e) => e.key === 'Enter' && connect()}
                        placeholder={PLACEHOLDER[domain].topic}
                        spellCheck={false}
                      />
                      <Button variant="primary" className="h-10 shrink-0 justify-center px-4 text-sm" startIcon={<PlugZap className="h-4 w-4" />} onClick={connect}>
                        {t('points.editor.connect_btn')}
                      </Button>
                    </div>
                  </Labeled>
                </div>
              </>
            )}

            {(isModbus ? mbTest : target) && (
              <div className={`mt-3 flex items-start gap-2.5 rounded-lg px-3.5 py-3 text-sm ${CONN_PILL[conn.tone]}`} role="status">
                <span className="mt-0.5">{CONN_ICON[conn.tone]}</span>
                <span>
                  {conn.text}
                  {!hasData && (isModbus ? mbTest?.error : errorText) && <span className="mt-0.5 block font-mono text-xs opacity-80">{isModbus ? mbTest?.error : errorText}</span>}
                  {slow && !failed && <span className="mt-0.5 block text-xs opacity-80">{t('water_systems.connect.st_slow')}</span>}
                </span>
              </div>
            )}

          </Step>

          {/* 3) ค่าที่อ่าน */}
          <Step
            n={3}
            done={fieldsDone}
            accent={accent.step}
            title={t('points.editor.step_fields')}
            hint={t(`points.editor.fields_hint_${domain}`)}
            aside={
              <span className="text-xs text-gray-500 dark:text-gray-400">
                {t('points.editor.fields_count', { on: onCount, total: draft.fields.length })}
                {hasData && `, ${t('points.editor.fields_live', { n: liveCount })}`}
              </span>
            }
          >
            {tried && errors.fields && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{t(`points.error.${errors.fields}`)}</p>}
            {!hasData && <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">{t(isModbus ? 'points.modbus.scan_first' : 'points.editor.scan_first')}</p>}

            {domain === 'electrical' ? (
              <div className="space-y-5">
                {EL_SECTIONS.map((sec) => (
                  <div key={sec.id}>
                    <h5 className="mb-1.5 text-sm font-semibold text-gray-800 dark:text-gray-100">{t(`points.el_section.${sec.id}`)}</h5>
                    {isModbus && <RegHeader />}
                    <div className="divide-y divide-gray-100 rounded-xl border border-gray-200 dark:divide-gray-700 dark:border-gray-700">
                      {sec.keys.map((k) => {
                        const i = draft.fields.findIndex((f) => f.key === k);
                        if (i < 0 || i >= rowLimit) return null;
                        const f = draft.fields[i];
                        return (
                          <ValueRow
                            key={k}
                            f={f}
                            index={i}
                            label={fieldLabel(f)}
                            meta={f.unit || (f.kind === 'onoff' ? 'ON/OFF' : '')}
                            badPath={tried && f.enabled && (isModbus ? !f.reg : !isValidPath(f.path))}
                            preview={preview(f)}
                            scanned={scanned}
                            onField={setField}
                            modbusUnit={isModbus ? modbus.unitId : undefined}
                            regError={regError(f)}
                          />
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2.5">
                {isModbus && draft.fields.length > 0 && <RegHeader />}
                {draft.fields.length === 0 && (
                  <div className="rounded-xl border border-dashed border-gray-300 px-4 py-8 text-center text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">{t('points.editor.no_fields')}</div>
                )}
                {draft.fields.slice(0, rowLimit).map((f, i) => (
                  <FieldCard
                    key={i}
                    f={f}
                    index={i}
                    isOpen={open.has(i)}
                    badKey={tried && (!FIELD_KEY.test(f.key) || (keyUses.get(f.key) ?? 0) > 1)}
                    label={fieldLabel(f) || t('points.editor.unnamed')}
                    meta={[t(`points.kind.${f.kind}`), f.unit].filter(Boolean).join(', ')}
                    badPath={tried && f.enabled && (isModbus ? !f.reg : !isValidPath(f.path))}
                    preview={preview(f)}
                    scanned={scanned}
                    onField={setField}
                    onToggle={toggleOpen}
                    onRemove={removeField}
                    modbusUnit={isModbus ? modbus.unitId : undefined}
                    regError={regError(f)}
                  />
                ))}
                {rowLimit < draft.fields.length && (
                  <div className="flex items-center justify-center gap-2 py-3 text-xs text-gray-500 dark:text-gray-400">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {rowLimit} / {draft.fields.length}
                  </div>
                )}
                <button
                  type="button"
                  disabled={draft.fields.length >= MAX_FIELDS}
                  onClick={addField}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-gray-300 py-3 text-sm font-semibold text-gray-600 transition hover:border-brand-400 hover:bg-brand-50/50 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-brand-500/5"
                >
                  <Plus className="h-4 w-4" />
                  {t('points.add_field')}
                </button>
              </div>
            )}
          </Step>

          {/* 4) การบันทึกข้อมูล */}
          <Step n={4} last done accent={accent.step} title={t('recording.section')} hint={t('recording.section_hint')}>
            <RecordingSettings value={draft.recording} onChange={(recording) => set({ recording })} hasOnOff={draft.fields.some((f) => f.enabled && f.kind === 'onoff')} />
          </Step>
        </div>

        {/* ---------- ท้ายหน้าต่าง ---------- */}
        <footer className="flex flex-col-reverse gap-3 border-t border-gray-100 bg-gray-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7 dark:border-gray-700 dark:bg-white/[0.02]">
          <span className={`text-xs ${saveError ? 'font-semibold text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}>
            {saveError || (needsConnect ? t('water_systems.connect.create_needs_connect') : t('points.editor.save_note'))}
          </span>
          <div className="flex shrink-0 justify-end gap-2">
            <Button variant={{ light: 'neutral-soft', dark: 'neutral-soft-outline' }} onClick={onClose} disabled={saving}>
              {t('water_systems.cancel')}
            </Button>
            <Button variant="primary" onClick={onSave} disabled={saving || needsConnect} startIcon={saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}>
              {creating ? t('points.editor.create_btn') : t('points.editor.save_btn')}
            </Button>
          </div>
        </footer>
      </div>
    </Modal>
  );
}

/* ====================================================================== */
/* ชิ้นส่วนฟอร์ม                                                          */
/* ====================================================================== */

/** ขั้นตอน 1–3 (ลำดับจริงของการตั้งค่า): วงกลมเลข (เสร็จแล้ว = ✓) + เส้นเชื่อมด้านซ้าย */
function Step({
  n,
  title,
  hint,
  aside,
  done,
  accent,
  last = false,
  children,
}: {
  n: number;
  title: string;
  hint?: string;
  aside?: ReactNode;
  done: boolean;
  accent: string;
  last?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="flex gap-4 sm:gap-5">
      <div className="flex flex-col items-center">
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${done ? accent : 'bg-gray-100 text-gray-500 dark:bg-white/5 dark:text-gray-400'}`}>
          {done ? <Check className="h-4 w-4" /> : n}
        </span>
        {!last && <span className="mt-2 w-px flex-1 bg-gray-200 dark:bg-gray-800" />}
      </div>
      <div className={`min-w-0 flex-1 ${last ? '' : 'pb-9'}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pt-1">
          <h4 className="text-base font-bold text-gray-900 dark:text-white">{title}</h4>
          {aside}
        </div>
        {hint && <p className="mt-1 max-w-2xl text-sm text-gray-500 dark:text-gray-400">{hint}</p>}
        <div className="mt-4">{children}</div>
      </div>
    </section>
  );
}

function Labeled({ label, required, error, hint, className = '', children }: { label: string; required?: boolean; error?: string; hint?: string; className?: string; children: ReactNode }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-xs font-semibold text-gray-600 dark:text-gray-300">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </span>
      {children}
      {error ? <span className="mt-1 block text-xs text-red-600 dark:text-red-400">{error}</span> : hint ? <span className="mt-1 block text-xs text-gray-500 dark:text-gray-400">{hint}</span> : null}
    </label>
  );
}

function SwitchLabel({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
      <Toggle checked={checked} onChange={onChange} size="sm" title={label} />
      {label}
    </span>
  );
}

function RangePair({ label, hint, min, max, onMin, onMax, dot }: { label: string; hint: string; min?: number | null; max?: number | null; onMin: (n: number) => void; onMax: (n: number) => void; dot: string }) {
  return (
    <div className="lg:col-span-2">
      <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300">
        <span className={`h-2 w-2 rounded-full ${dot}`} />
        {label}
      </span>
      <div className="flex items-center gap-2">
        <NumInput className={inputSm} value={min ?? NaN} onChange={onMin} />
        <span className="text-gray-400">–</span>
        <NumInput className={inputSm} value={max ?? NaN} onChange={onMax} />
      </div>
      <span className="mt-1 block text-xs text-gray-500 dark:text-gray-400">{hint}</span>
    </div>
  );
}

/** 1 แถวค่าที่อ่าน (ระบบที่เพิ่ม/ลบค่าเองได้) + รายละเอียดที่กางออก — memo: แก้แถวหนึ่งไม่วาดแถวอื่นใหม่ */
const FieldCard = memo(function FieldCard({
  f,
  index,
  isOpen,
  badKey,
  label,
  meta,
  badPath,
  preview,
  scanned,
  onField,
  onToggle,
  onRemove,
  modbusUnit,
  regError,
}: {
  f: PointField;
  index: number;
  isOpen: boolean;
  badKey: boolean;
  label: string;
  meta: string;
  badPath: boolean;
  preview: string | null;
  scanned: ScannedPoint[];
  onField: (i: number, p: Partial<PointField>) => void;
  onToggle: (i: number) => void;
  onRemove: (i: number) => void;
  modbusUnit?: number;
  regError?: string;
}) {
  const { t } = useTranslation();
  return (
    <div className={`rounded-xl border transition ${badKey ? 'border-red-300 dark:border-red-800' : isOpen ? 'border-gray-300 dark:border-gray-700' : 'border-gray-200 dark:border-gray-700'}`}>
      <ValueRow
        f={f}
        label={label}
        meta={meta}
        badPath={badPath}
        preview={preview}
        scanned={scanned}
        index={index}
        onField={onField}
        modbusUnit={modbusUnit}
        regError={regError}
        trailing={
          <div className="flex items-center justify-end gap-0.5">
            <button
              type="button"
              onClick={() => onToggle(index)}
              aria-expanded={isOpen}
              aria-label={t('points.editor.details')}
              title={t('points.editor.details')}
              className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:bg-white/5"
            >
              <ChevronDown className={`h-4 w-4 transition-transform motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            <button
              type="button"
              aria-label={t('points.remove_field')}
              title={t('points.remove_field')}
              onClick={() => onRemove(index)}
              className="rounded-lg p-2 text-gray-400 transition hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:hover:bg-red-500/10"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        }
      />
      {isOpen && (
        <div className="grid gap-4 border-t border-gray-100 bg-gray-50/60 px-4 py-4 sm:grid-cols-2 lg:grid-cols-4 dark:border-gray-700 dark:bg-white/[0.02]">
          <Labeled label={t('points.col.key')} error={badKey ? t('points.error.field_key_invalid') : undefined}>
            <input className={`${inputSm} font-mono ${badKey ? invalidCls : ''}`} value={f.key} onChange={(e) => onField(index, { key: e.target.value.trim().toLowerCase() })} spellCheck={false} />
          </Labeled>
          <Labeled label={t('points.name_th')}>
            <input className={inputSm} value={f.name ?? ''} onChange={(e) => onField(index, { name: e.target.value })} placeholder="ออกซิเจนละลาย (DO)" />
          </Labeled>
          <Labeled label={t('points.name_en')}>
            <input className={inputSm} value={f.nameEn ?? ''} onChange={(e) => onField(index, { nameEn: e.target.value })} placeholder="Dissolved O₂ (DO)" />
          </Labeled>
          <Labeled label={t('points.col.kind')}>
            <select className={`custom-scrollbar ${inputSm}`} value={f.kind} onChange={(e) => onField(index, { kind: e.target.value as PointField['kind'] })}>
              {FIELD_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`points.kind.${k}`)}
                </option>
              ))}
            </select>
          </Labeled>
          {f.kind !== 'onoff' && (
            <>
              <Labeled label={t('points.col.unit')}>
                <input className={inputSm} value={f.unit} onChange={(e) => onField(index, { unit: e.target.value })} placeholder="mg/L" />
              </Labeled>
              <Labeled label={t('points.col.dp')}>
                <NumInput className={inputSm} value={f.dp} onChange={(n) => onField(index, { dp: Number.isFinite(n) ? Math.max(0, Math.min(4, Math.round(n))) : 1 })} />
              </Labeled>
            </>
          )}
          {f.kind === 'value' && (
            <>
              <RangePair
                label={t('points.editor.normal_range')}
                hint={t('points.editor.normal_hint')}
                min={f.normalMin}
                max={f.normalMax}
                onMin={(n) => onField(index, { normalMin: numOrNull(n) })}
                onMax={(n) => onField(index, { normalMax: numOrNull(n) })}
                dot="bg-amber-400"
              />
              <RangePair
                label={t('points.editor.limit_range')}
                hint={t('points.editor.limit_hint')}
                min={f.limitMin}
                max={f.limitMax}
                onMin={(n) => onField(index, { limitMin: numOrNull(n) })}
                onMax={(n) => onField(index, { limitMax: numOrNull(n) })}
                dot="bg-red-400"
              />
            </>
          )}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 sm:col-span-2 lg:col-span-4">
            {f.kind === 'value' && <SwitchLabel checked={!!f.chart} onChange={(v) => onField(index, { chart: v })} label={t('points.col.chart')} />}
            <SwitchLabel checked={!!f.featured} onChange={(v) => onField(index, { featured: v })} label={t('points.col.featured')} />
          </div>
        </div>
      )}
    </div>
  );
});

/** 1 ค่าที่อ่าน: เปิด/ปิด · ชื่อ · ตำแหน่งข้อมูล · ตัวคูณ / ค่าชดเชย · ค่าที่อ่านได้ตอนนี้ */
const ValueRow = memo(function ValueRow({
  f,
  index,
  label,
  meta,
  badPath,
  preview,
  scanned,
  onField,
  trailing,
  modbusUnit,
  regError,
}: {
  f: PointField;
  label: string;
  meta: string;
  badPath: boolean;
  preview: string | null;
  scanned: ScannedPoint[];
  index: number;
  onField: (i: number, p: Partial<PointField>) => void;
  trailing?: ReactNode;
  /** ตั้ง = แหล่งข้อมูล Modbus (ค่า = Unit ID ตั้งต้นของแถวที่ยังไม่มี register) */
  modbusUnit?: number;
  /** ข้อผิดพลาดของ register นี้จากการทดสอบอ่าน */
  regError?: string;
}) {
  const { t } = useTranslation();
  const onChange = (p: Partial<PointField>) => onField(index, p);
  const types: ('number' | 'boolean')[] = f.kind === 'onoff' ? ['boolean', 'number'] : ['number'];
  const live = f.enabled && preview !== null;
  const mb = modbusUnit !== undefined;
  // Modbus จอกลาง (md–xl): แถว 1 = ชื่อ · ค่าตอนนี้ · ปุ่ม ; แถว 2 = register · ตัวคูณ ; จอกว้าง (xl) = แถวเดียวตามลำดับปกติ
  const ord = (n: 2 | 3 | 4 | 5, span = '') => (mb ? `${ORDER[n]} xl:order-none ${span}` : '');
  return (
    <div className={`grid items-center gap-x-3 gap-y-2 px-3.5 py-2.5 ${modbusUnit !== undefined ? MODBUS_ROW : 'lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.5fr)_11rem_7.5rem_4.75rem]'}`}>
      <div className="flex min-w-0 items-center gap-3">
        <Toggle checked={f.enabled} onChange={(v) => onChange({ enabled: v })} size="sm" title={t('points.col.on')} />
        <div className="min-w-0">
          <div className={`truncate text-sm font-semibold ${f.enabled ? 'text-gray-900 dark:text-white' : 'text-gray-400 dark:text-gray-500'}`}>{label}</div>
          <div className="truncate text-xs text-gray-500 dark:text-gray-400">
            <span className="font-mono">{f.key}</span>
            {meta && <span>, {meta}</span>}
          </div>
        </div>
      </div>
      <div className={`${f.enabled ? '' : 'opacity-50'} ${ord(4)}`}>
        {modbusUnit !== undefined ? (
          <RegInput value={f.reg} defaultUnit={modbusUnit} onChange={(reg) => onChange({ reg })} invalid={badPath} disabled={!f.enabled} />
        ) : (
          <PathPicker value={f.path} onChange={(p) => onChange({ path: p })} points={scanned} types={types} invalid={badPath} placeholder={f.key} disabled={!f.enabled} />
        )}
        {badPath && <span className="mt-1 block text-xs text-red-600 dark:text-red-400">{t(modbusUnit !== undefined ? 'points.error.field_reg_required' : 'points.error.field_path_required')}</span>}
        {regError && <span className="mt-1 block font-mono text-xs text-red-600 dark:text-red-400">{regError}</span>}
      </div>
      <div className={`flex items-center gap-1.5 ${f.enabled ? '' : 'opacity-50'} ${ord(5, 'md:col-span-2 xl:col-span-1')}`} title={t('points.editor.scale_offset_hint')}>
        {f.kind === 'onoff' ? (
          <span className="pl-1 text-xs text-gray-400">{t('points.editor.no_scale')}</span>
        ) : (
          <>
            <span className="text-xs text-gray-400" aria-hidden>
              ×
            </span>
            <NumInput key={`s-${f.key}`} className={`${inputSm} px-2 text-right`} value={f.scale} onChange={(n) => onChange({ scale: Number.isFinite(n) && n !== 0 ? n : 1 })} />
            <span className="text-xs text-gray-400" aria-hidden>
              +
            </span>
            <NumInput key={`o-${f.key}`} className={`${inputSm} px-2 text-right`} value={f.offset} onChange={(n) => onChange({ offset: Number.isFinite(n) ? n : 0 })} />
          </>
        )}
      </div>
      <div className={`flex lg:justify-end ${mb ? 'md:justify-end' : ''} ${ord(2)}`}>
        <span
          className={`inline-flex min-w-[6.5rem] items-center justify-end gap-1.5 rounded-md px-2 py-1 font-mono text-xs tabular-nums ${
            live ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-gray-50 text-gray-400 dark:bg-white/[0.03]'
          }`}
          title={t('points.col.now')}
        >
          {live && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
          {f.enabled ? (preview ?? '—') : t('points.editor.off')}
        </span>
      </div>
      <div className={`flex justify-end ${ord(3)}`}>{trailing}</div>
    </div>
  );
});

/** Unit · Address · ชนิด · ลำดับ/บิต · Function (RegFields ร่วมทุกระบบ) */
const REG_GRID = 'grid grid-cols-[3.5rem_5rem_6.75rem_5rem_4.75rem] gap-1.5';
/** ต้องเป็นชื่อคลาสเต็ม (Tailwind สร้างเฉพาะคลาสที่เขียนไว้ตรง ๆ) */
const ORDER = { 2: 'md:order-2', 3: 'md:order-3', 4: 'md:order-4', 5: 'md:order-5' } as const;
/** แถวค่าที่อ่านแบบ Modbus: จอกว้าง (xl) = ชื่อ · register (กว้างคงที่) · ตัวคูณ · ค่าตอนนี้ · ปุ่ม ; จอแคบ = เรียงลงทีละบรรทัด (ไม่ซ้อนกัน) */
const MODBUS_ROW = 'md:grid-cols-[minmax(0,1fr)_7.5rem_4.75rem] xl:grid-cols-[minmax(0,1fr)_26.5rem_11rem_7.5rem_4.75rem] xl:gap-x-3';

/** หัวคอลัมน์ของช่อง register (จอกว้าง) */
function RegHeader() {
  const { t } = useTranslation();
  return (
    <div className={`hidden px-3.5 pb-1 text-[11px] font-semibold text-gray-500 xl:grid dark:text-gray-400 ${MODBUS_ROW}`}>
      <span />
      <span className={REG_GRID}>
        <span className="text-center">{t('points.modbus.unit')}</span>
        <span className="text-center">{t('points.modbus.addr')}</span>
        <span className="text-center">{t('points.modbus.type')}</span>
        <span className="text-center" title={t('points.modbus.order_hint')}>{t('points.modbus.order_short')}</span>
        <span className="text-center">Function</span>
      </span>
      <span>{t('points.editor.scale_offset_short')}</span>
      <span className="text-right">{t('points.col.now')}</span>
      <span />
    </div>
  );
}

/** ตำแหน่ง register ของ 1 ค่า: Unit ID · Address · ชนิดข้อมูล · ลำดับ/บิต · Function — ชุดเดียวกันทุกระบบ (RegFields) ; address ว่าง = ยังไม่กำหนด */
function RegInput({ value, defaultUnit, onChange, invalid, disabled }: { value?: ModbusReg; defaultUnit: number; onChange: (r: ModbusReg | undefined) => void; invalid: boolean; disabled: boolean }) {
  const cell = `${inputSm} px-2 font-mono ${invalid ? invalidCls : ''}`;
  return (
    <div className={REG_GRID}>
      <RegFields value={value ?? null} defaultUnit={defaultUnit} cellClass={cell} disabled={disabled} onChange={(r) => onChange(r && r.type !== 'r2' ? (r as ModbusReg) : undefined)} />
    </div>
  );
}

/** การเชื่อมต่อ Modbus TCP: IP/ชื่อเครื่อง · Port · Unit ID ตั้งต้น · รอบการอ่าน · หมดเวลา + ทดสอบอ่าน + ชุด register สำเร็จรูป */
function ModbusPanel({
  modbus,
  onChange,
  hostError,
  onTest,
  testing,
  templates,
  onTemplate,
}: {
  modbus: ModbusConfig;
  onChange: (m: ModbusConfig) => void;
  hostError?: string;
  onTest: () => void;
  testing: boolean;
  templates: ModbusTemplate[];
  onTemplate: (t: ModbusTemplate) => void;
}) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language === 'en';
  const num = (n: number, lo: number, hi: number, dflt: number, int = true) => (Number.isFinite(n) ? Math.max(lo, Math.min(hi, int ? Math.round(n) : n)) : dflt);
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-6">
        <Labeled label={t('points.modbus.host')} required error={hostError} className="sm:col-span-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              className={`${input} flex-1 font-mono ${hostError ? invalidCls : ''}`}
              value={modbus.host}
              onChange={(e) => onChange({ ...modbus, host: e.target.value.trim() })}
              onKeyDown={(e) => e.key === 'Enter' && onTest()}
              placeholder="192.168.1.37"
              spellCheck={false}
            />
            <Button variant="primary" className="h-10 shrink-0 justify-center px-4 text-sm" disabled={testing} startIcon={testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />} onClick={onTest}>
              {t('points.modbus.test_btn')}
            </Button>
          </div>
        </Labeled>
        <Labeled label="Port" className="sm:col-span-2">
          <NumInput className={`${input} font-mono`} value={modbus.port} min={1} onChange={(n) => onChange({ ...modbus, port: num(n, 1, 65535, 502) })} />
        </Labeled>
        <Labeled label={t('points.modbus.unit_default')} hint={t('points.modbus.unit_default_hint')} className="sm:col-span-2">
          <NumInput className={`${input} font-mono`} value={modbus.unitId} min={0} onChange={(n) => onChange({ ...modbus, unitId: num(n, 0, 255, 0) })} />
        </Labeled>
        <Labeled label={t('points.modbus.poll')} hint={t('points.modbus.poll_hint')} className="sm:col-span-2">
          <div className="relative">
            <NumInput className={`${input} pr-14`} value={modbus.pollSec} min={1} onChange={(n) => onChange({ ...modbus, pollSec: num(n, 1, 3600, 10, false) })} />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-gray-400">{t('points.modbus.sec')}</span>
          </div>
        </Labeled>
        <Labeled label={t('points.modbus.timeout')} className="sm:col-span-2">
          <div className="relative">
            <NumInput className={`${input} pr-14`} value={modbus.timeoutSec} min={0.5} onChange={(n) => onChange({ ...modbus, timeoutSec: num(n, 0.5, 30, 3, false) })} />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-semibold text-gray-400">{t('points.modbus.sec')}</span>
          </div>
        </Labeled>
      </div>
      {templates.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700">
          <div className="flex items-start gap-3 border-b border-gray-200 bg-gray-50 px-4 py-3 dark:border-gray-700 dark:bg-white/[0.03]">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-500/10 text-brand-600 dark:text-brand-400">
              <Database className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-gray-800 dark:text-gray-100">{t('points.modbus.template')}</div>
              <div className="text-xs text-gray-500 dark:text-gray-400">{t('points.modbus.template_hint')}</div>
            </div>
          </div>
          <ul className="grid gap-px bg-gray-200 sm:grid-cols-2 dark:bg-gray-700">
            {templates.map((tpl) => {
              const [device, site] = ((isEn && tpl.nameEn) || tpl.name).split(' — ');
              const inverters = tpl.fields.filter((f) => /^inv\d+_kw$/.test(f.key)).length;
              const match = !!modbus.host && modbus.host === tpl.modbus.host;
              return (
                <li key={tpl.id} className="flex items-center gap-3 bg-white px-4 py-3 dark:bg-gray-900">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-gray-800 dark:text-gray-100">{(site ?? device).replace(/\s*\(.*\)\s*$/, '')}</span>
                      {match && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                          {t('points.modbus.template_match')}
                        </span>
                      )}
                    </div>
                    {site && <div className="truncate text-xs text-gray-500 dark:text-gray-400">{device}</div>}
                    <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] text-gray-500 dark:text-gray-400">
                      {tpl.modbus.host && (
                        <span className="rounded bg-gray-100 px-1.5 py-0.5 font-mono dark:bg-white/5">
                          {tpl.modbus.host}:{tpl.modbus.port}
                        </span>
                      )}
                      <span className="rounded bg-gray-100 px-1.5 py-0.5 dark:bg-white/5">{t('points.modbus.template_fields', { count: tpl.fields.filter((f) => f.reg).length })}</span>
                      {inverters > 0 && <span className="rounded bg-gray-100 px-1.5 py-0.5 dark:bg-white/5">{t('points.modbus.template_inverters', { count: inverters })}</span>}
                    </div>
                  </div>
                  <Button
                    variant={match ? 'primary' : { light: 'neutral-soft', dark: 'neutral-soft-outline' }}
                    className="h-8 shrink-0 px-3 text-xs"
                    startIcon={<FileDown className="h-3.5 w-3.5" />}
                    onClick={() => onTemplate(tpl)}
                  >
                    {t('points.modbus.template_use')}
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
