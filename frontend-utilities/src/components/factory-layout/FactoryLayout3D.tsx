import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Camera, Clock, Gauge, Pause, RotateCw, Settings } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router';
import { API_URL } from '@/api/connection/apiURL';
// ข้อมูลอาคารโหลดทันที (ไฟล์เล็ก ไม่มี three.js) ส่วนฉาก 3 มิติโหลดแยกภายหลังเมื่อหน้าเว็บแสดงผลเสร็จ
import { BUILDINGS, N, OBJECTS, ROOMS } from '@/lib/factoryBuildings';
import type { FactorySceneApi } from '@/lib/factoryScene3d';
import {
  SENSORS,
  detailFields,
  fieldsWithCustom,
  hiddenOf,
  primaryOf,
  sensorKeys,
  mainValueName,
  type DetailId,
  type ExtraField,
  type MeterKey,
} from '@/lib/factorySensors';
import { maxSev, useFactoryLive, useSensorNames, type AlarmDir, type LiveValue } from '@/lib/factoryLive';
import type { AlarmSeverity } from '@/lib/utilityAlarms/types';
import { useFactorySensorSettings, buildingDims, locNameOf, sceneToneOf, type LocName } from '@/store/factorySensorSettings';
import { METER_OF, resolveDetailPath } from '@/lib/factoryDetailLinks';
import { URL } from '@/api';
import { acquireFactoryScene, releaseFactoryScene } from '@/lib/factorySceneLoader';
import { QLABEL, QUALITIES, useSceneQuality, type SceneQuality } from '@/lib/scene3d/quality';
import { useHasPermission } from '@/hooks/usePermission';
import { useSharedSettingsStatus } from '@/lib/sharedSettings';
import { acknowledgeAlarms, SOURCE_ALARMS_PATH, useActiveAlarms } from '@/lib/alarmCenter';
import { closeSelectPickers, hasOpenSelectPicker } from '@/lib/selectPicker';

type ViewKey = 'ov' | 'top' | 'side' | 'gate';
const CYCLE_MS = 5000; // ภาพรวม + หมุนอัตโนมัติ + ไม่มี alarm: ป้ายรายละเอียดวนแสดงทีละจุด จุดละ 5 วินาที
const HMI_CTL_IDLE_MS = 2500; // โหมด HMI: เมาส์นิ่งนานเท่านี้ → ซ่อนแถบควบคุม
const VIEWS: ViewKey[] = ['ov', 'top', 'side', 'gate'];

// ปุ่มบนแถบควบคุมแบบลอยโปร่งใสในแผนที่ (แสดงเมื่อ hover)
const btnOff = 'bg-white/10 text-white border-white/25 hover:bg-white/25';
const btnOn = 'bg-emerald-500/35 text-white border-emerald-300/60 hover:bg-emerald-500/45';

// เวลาของที่ตั้งโรงงาน (Asia/Bangkok) เป็นชั่วโมงทศนิยม จากนาฬิกาที่ปรับเทียบกับเซิร์ฟเวอร์แล้ว
const SITE_TZ = 'Asia/Bangkok';
function siteHours(offsetMs: number) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: SITE_TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(Date.now() + offsetMs));
  const g = (k: string) => Number(parts.find((p) => p.type === k)?.value ?? 0);
  return g('hour') + g('minute') / 60 + g('second') / 3600;
}
// อ่านเวลาเซิร์ฟเวอร์จาก HTTP header "Date" (ไม่ต้องมี endpoint เพิ่ม) แล้วคืนค่าความต่างกับนาฬิกาเครื่อง (ms)
// ใช้ fetch ตรง (ไม่ผ่าน axios interceptor) เพื่อไม่ให้สถานะ 401 พาไปหน้า login
async function fetchServerOffset(): Promise<number> {
  const t0 = Date.now();
  // GET /utilities/health: ไม่ต้อง login และตอบเร็ว (เดิมใช้ HEAD /users/me ซึ่ง backend ไม่รองรับ → 405 ทุกครั้งที่เปิดหน้าแรก)
  const res = await fetch(`${API_URL.BASE_URL}${API_URL.UTILITIES}/health`, { method: 'GET', credentials: 'include', cache: 'no-store' });
  const t1 = Date.now();
  const d = res.headers.get('date');
  const server = d ? Date.parse(d) : NaN;
  if (Number.isNaN(server)) throw new Error('no Date header');
  return server + 500 - (t0 + t1) / 2; // header ละเอียดระดับวินาที → +0.5 วินาที
}

// ===== ค่าจริงของทุกจุด (lib/factoryLive): ค่าล่าสุดจาก backend (MQTT) + alarm ที่ยังไม่จบจาก alarm engine =====
type DetailRow = { id: DetailId; th: string; en: string; v: string; u: string; al: boolean; sev?: AlarmSeverity; dir?: AlarmDir };
// ลูกศรเส้นหน้าค่าที่ alarm: ↑ สูงกว่าค่าที่กำหนด / ↓ ต่ำกว่าค่าที่กำหนด
const DirArrow = ({ dir }: { dir?: AlarmDir }) =>
  dir ? (
    <svg
      viewBox="0 0 24 24"
      className={`mr-1 inline-block h-[1em] w-[1em] align-[-0.125em] ${dir === 'lo' ? 'rotate-180' : ''}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={3}
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label={dir === 'hi' ? 'high' : 'low'}
    >
      <path d="M12 20V4M5 11l7-7 7 7" />
    </svg>
  ) : null;
// สีของ alarm ในกล่องข้อมูลตามความรุนแรง: critical = แดง, warning (H / L / ขาดการสื่อสาร) = เหลืองอำพัน, info = ฟ้า
const AL_BG: Record<AlarmSeverity, string> = { critical: 'bg-red-600', warning: 'bg-amber-500', info: 'bg-sky-500' };
const AL_BG_SOFT: Record<AlarmSeverity, string> = { critical: 'bg-red-600/80', warning: 'bg-amber-500/85', info: 'bg-sky-500/80' };
const AL_TEXT: Record<AlarmSeverity, string> = { critical: 'text-red-400', warning: 'text-amber-300', info: 'text-sky-300' };
const AL_ACK: Record<AlarmSeverity, string> = { critical: 'text-red-700', warning: 'text-amber-800', info: 'text-sky-800' };
// รายชื่อช่อง/หน่วยมาจาก detailFields() ใน lib/factorySensors — หน้าตั้งค่าเลือกได้ว่าจะแสดงช่องไหน ; labels = ชื่อช่องที่ admin ตั้งเอง
// extra / removed = รายการที่ super admin เพิ่ม/ลบในหน้าตั้งค่า (เก็บตาม key หลัก → ใส่เฉพาะ key หลักของแถว)
function detailRows(
  k: MeterKey,
  m: LiveValue,
  hidden: DetailId[] = [],
  showAl = true,
  labels: Partial<Record<DetailId, LocName>> = {},
  extra?: ExtraField[],
  removed?: DetailId[]
): DetailRow[] {
  return fieldsWithCustom(detailFields(k), primaryOf(k) === k ? extra : undefined, removed)
    .filter((d) => !hidden.includes(d.id) && !m.off?.includes(d.id))
    .map((d) => ({
      ...d,
      th: locNameOf(labels[d.id], 'th') ?? d.th,
      en: locNameOf(labels[d.id], 'en') ?? d.en,
      v: m.details[d.id] ?? '–',
      al: showAl && !!m.fieldAlarm[d.id],
      sev: m.sev.field[d.id] ?? 'critical',
      dir: showAl && m.fieldAlarm[d.id] ? m.dir.field[d.id] : undefined,
    }));
}
const fmtMain = (m: LiveValue) =>
  m.value === null
    ? '–'
    : m.value.toLocaleString('en-US', { minimumFractionDigits: Math.min(m.dp, m.unit === '%' ? 1 : 0), maximumFractionDigits: m.dp });
/**
 * ค่าที่แสดงของจุด (ป้ายบนโมเดล + หัวกล่องข้อมูล)
 *   ค่าหลัก: ช่องที่เลือกในหน้าตั้งค่า (หน่วยตามช่องนั้น) ไม่เช่นนั้นค่าหลักตั้งต้น
 *   alarm: เฉพาะค่าหลักที่แสดง + ขาดการสื่อสาร + ช่องรายละเอียดที่เลือกแสดง (rows กรองช่องที่ซ่อนแล้ว)
 */
type PointView = { text: string; label: number | string; unit: string; level: number | null; mainAl: boolean; al: boolean; custom: boolean; sev: AlarmSeverity; dir?: AlarmDir };
function pointView(m: LiveValue, rows: DetailRow[], main: DetailRow | undefined, showAl: boolean): PointView {
  const level = m.unit === '%' ? m.value : null; // ระดับน้ำของไอคอนถัง/บ่อ = ค่าหลักตั้งต้น (%) เสมอ
  const mainAl = showAl && (main ? !!m.fieldAlarm[main.id] : m.alarm);
  const al = mainAl || (showAl && m.comm) || rows.some((r) => r.al);
  // สีของจุด = ความรุนแรงสูงสุดของ alarm ที่แสดงอยู่ (ค่าหลัก / ขาดการสื่อสาร / ช่องที่แสดง)
  let sev: AlarmSeverity | undefined;
  if (mainAl) sev = maxSev(sev, main ? m.sev.field[main.id] : m.sev.main);
  if (showAl && m.comm) sev = maxSev(sev, m.sev.comm);
  for (const r of rows) if (r.al) sev = maxSev(sev, r.sev);
  const sv: AlarmSeverity = sev ?? 'critical';
  // ลูกศร ▲/▼ หน้าตัวเลขบนป้าย: ทิศของค่าหลักที่ alarm ก่อน ไม่เช่นนั้นทิศของช่องรายละเอียดที่ alarm (รุนแรงสุดก่อน)
  let dir: AlarmDir | undefined = mainAl ? (main ? m.dir.field[main.id] : m.dir.main) : undefined;
  if (!dir) {
    const rank: Record<AlarmSeverity, number> = { critical: 3, warning: 2, info: 1 };
    const r = rows.filter((x) => x.al && x.dir).sort((x, y) => rank[y.sev ?? 'critical'] - rank[x.sev ?? 'critical'])[0];
    dir = r?.dir;
  }
  if (main) return { text: main.v, label: main.v, unit: main.u, level, mainAl, al, custom: true, sev: sv, dir };
  return { text: fmtMain(m), label: m.value === null ? '–' : +m.value.toFixed(m.dp), unit: m.unit, level, mainAl, al, custom: false, sev: sv, dir };
}
// ส่งค่าเข้าโมเดล 3 มิติ — sent = ค่าที่ส่งไปแล้วของแต่ละจุด (วาดป้ายใหม่เฉพาะจุดที่ค่าเปลี่ยน)
const pushMeters = (scene: FactorySceneApi, keys: MeterKey[], viewOf: (k: MeterKey) => PointView, sent: Map<MeterKey, string>) =>
  keys.forEach((k) => {
    const v = viewOf(k);
    const sig = `${v.label}|${v.unit}|${v.level}|${v.al}|${v.sev}|${v.dir}`;
    if (sent.get(k) === sig) return;
    sent.set(k, sig);
    scene.setMeter(k, v.label, v.unit);
    if (v.custom) scene.setLevel(k, v.level);
    scene.setAlarm(k, v.al, v.sev, v.dir);
  });
const ALL_METER_KEYS: MeterKey[] = SENSORS.flatMap(sensorKeys);

function formatTime(h: number) {
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60) % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

// hmi = โหมด HMI: ผัง 3 มิติเต็มจอแบบไร้ขอบ ; hmiBarVisible = แถบปุ่ม HMI มุมขวาบน (Alarm / เมนู / ออก) แสดงอยู่
export default function FactoryLayout3D({ hmi = false, hmiBarVisible = true }: { hmi?: boolean; hmiBarVisible?: boolean }) {
  const { t, i18n } = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<FactorySceneApi | null>(null);

  const [selected, setSelected] = useState('fac');
  // picked = ผู้ใช้กดเลือกอาคาร/จุดเอง (คลิกบนโมเดล / dropdown อาคาร / ชื่อจุดในรายการ alarm)
  // เลือกมุมกล้องจาก dropdown → กลับเป็น "ภาพรวม" (false) ; การเลือกที่โค้ดสั่งเองตอนสร้าง/คืนฉาก (progSelect) ไม่นับ
  const [picked, setPicked] = useState(false);
  const progSelect = useRef(false);
  const onSceneSelect = (id: string) => {
    setSelected(id);
    if (!progSelect.current) setPicked(true);
  };
  // ค่าเริ่มต้นเมื่อเปิดหน้า: หมุนอัตโนมัติ + ซ่อนป้ายชื่อ
  const [auto, setAuto] = useState(true);
  const [icons, setIcons] = useState(true); // แสดงไอคอน + ตัวเลขมิเตอร์
  const [time, setTime] = useState(() => siteHours(0));
  // live = เวลาเดินตามเวลาเซิร์ฟเวอร์อัตโนมัติ; เมื่อผู้ใช้เลื่อนเองจะหยุดตาม จนกดปุ่ม "เวลาปัจจุบัน"
  const [live, setLive] = useState(true);
  const offsetRef = useRef(0);
  const [loading, setLoading] = useState(true);
  const disabled = useFactorySensorSettings((s) => s.disabled);
  const hiddenFields = useFactorySensorSettings((s) => s.hiddenFields);
  const alarmsOn = useFactorySensorSettings((s) => s.alarms);
  const alarmOff = useFactorySensorSettings((s) => s.alarmOff);
  const detailLinks = useFactorySensorSettings((s) => s.detailLinks);
  const customNames = useSensorNames(); // ชื่อที่ตั้งในหน้าตั้งค่าแผนผัง / ชื่อจุดวัดไฟฟ้าในฐานข้อมูล
  const customFieldNames = useFactorySensorSettings((s) => s.fieldNames);
  const customBuildings = useFactorySensorSettings((s) => s.buildings); // ชื่อ/รายละเอียดอาคารที่ตั้งในหน้าตั้งค่า (ไม่เปลี่ยนโมเดล)
  const extraFields = useFactorySensorSettings((s) => s.extraFields);
  const removedFields = useFactorySensorSettings((s) => s.removedFields);
  const mainField = useFactorySensorSettings((s) => s.mainField);
  // มุมกล้อง "ภาพรวม" ที่ admin บันทึก (ฐานข้อมูล ใช้ร่วมกันทุกเครื่อง) — null = มุมตั้งต้นของฉาก
  const overviewCam = useFactorySensorSettings((s) => s.overviewCam);
  const setOverviewCam = useFactorySensorSettings((s) => s.setOverviewCam);
  const { synced: settingsSynced, saving: settingsSaving, saveError: settingsSaveError } = useSharedSettingsStatus();
  const [camMsg, setCamMsg] = useState<'saved' | null>(null);
  // มุมกล้องสำเร็จรูปที่เลือกใน dropdown — ล้างเป็น '' เมื่อผู้ใช้ลาก/ซูมกล้องเอง (เลือกมุมเดิมซ้ำได้)
  const [view, setViewKey] = useState<ViewKey | ''>('');
  const camMsgTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashCam = (m: 'saved') => {
    setCamMsg(m);
    if (camMsgTimer.current) clearTimeout(camMsgTimer.current);
    camMsgTimer.current = setTimeout(() => setCamMsg(null), 3000);
  };
  useEffect(
    () => () => {
      if (camMsgTimer.current) clearTimeout(camMsgTimer.current);
    },
    []
  );
  const rowsOf = (k: MeterKey) =>
    detailRows(
      k,
      meters[k],
      hiddenOf(hiddenFields, primaryOf(k)),
      showAlarm(k),
      customFieldNames[primaryOf(k)],
      extraFields[primaryOf(k)],
      removedFields[primaryOf(k)]
    );
  // ช่องที่เลือกเป็นค่าหลัก (ไม่ขึ้นกับการซ่อนช่องในกล่องข้อมูล) — ช่องถูกลบ/ไม่มีแล้ว = ใช้ค่าหลักตั้งต้น
  const mainRowOf = (k: MeterKey) => {
    const id = mainField[primaryOf(k)];
    return id
      ? detailRows(k, meters[k], [], showAlarm(k), customFieldNames[primaryOf(k)], extraFields[primaryOf(k)], removedFields[primaryOf(k)]).find(
          (r) => r.id === id
        )
      : undefined;
  };
  const viewOf = (k: MeterKey) => pointView(meters[k], rowsOf(k), mainRowOf(k), showAlarm(k));
  const viewRef = useRef(viewOf);
  viewRef.current = viewOf;
  const showAlarm = (k: MeterKey) => alarmsOn && !alarmOff.includes(primaryOf(k)); // หน้าตั้งค่า: สวิตช์ alarm รวม + รายจุด
  const offKeys = ALL_METER_KEYS.filter((k) => disabled.includes(primaryOf(k))); // key ที่ปิด (รวม key ย่อยของแถวเดียวกัน)
  const offSig = offKeys.join(',');
  const disabledRef = useRef(offKeys);
  disabledRef.current = offKeys;
  const meters = useFactoryLive();
  // ป้ายรายละเอียดเมื่อมี alarm บนผัง: แสดงเฉพาะชื่อจุดที่ alarm + ค่าที่ alarm (ทุกจุดบนผัง ไม่ขึ้นกับจุดที่เลือก)
  // ใช้เกณฑ์เดียวกับไอคอนบนโมเดล (pointView): ค่าหลัก / ช่องรายละเอียดที่เลือกแสดง / ขาดการสื่อสาร ; เซ็นเซอร์ที่ปิด หรือปิด alarm ไว้ ไม่นับ
  const thLang = i18n.language?.startsWith('th');
  type AlarmRow = { label: string; v: string; u: string; sev: AlarmSeverity; dir?: AlarmDir };
  const alarmList: { key: MeterKey; name: string; rows: AlarmRow[] }[] = [];
  for (const sn of SENSORS) {
    const rows: AlarmRow[] = [];
    const seen = new Set<string>();
    const add = (r: AlarmRow) => {
      const id = `${r.label}|${r.v}`;
      if (!seen.has(id)) rows.push(r), seen.add(id);
    };
    for (const k of sensorKeys(sn)) {
      const m = meters[k];
      if (!m || offKeys.includes(k) || !showAlarm(k)) continue;
      const pv = viewOf(k);
      if (!pv.al) continue;
      const main = mainRowOf(k);
      if (pv.mainAl) {
        if (main) add({ label: thLang ? main.th : main.en, v: main.v, u: main.u, sev: m.sev.field[main.id] ?? 'critical', dir: m.dir.field[main.id] });
        else {
          const mn = mainValueName(k);
          add({ label: thLang ? mn.th : mn.en, v: fmtMain(m), u: m.unit, sev: m.sev.main ?? 'critical', dir: m.dir.main });
        }
      }
      for (const r of rowsOf(k)) {
        if (!r.al) continue;
        const n = m.fieldNote?.[r.id];
        add(n ? { label: thLang ? n.th : n.en, v: n.v, u: n.u, sev: r.sev ?? 'critical', dir: r.dir } : { label: thLang ? r.th : r.en, v: r.v, u: r.u, sev: r.sev ?? 'critical', dir: r.dir });
      }
      if (m.comm) add({ label: t('factory_layout3d.comm_lost'), v: '', u: '', sev: m.sev.comm ?? 'warning' });
    }
    if (rows.length) alarmList.push({ key: sn.key, name: locNameOf(customNames[sn.key], i18n.language) ?? (thLang ? sn.th : sn.en), rows });
  }
  // ภาพรวม (ยังไม่ได้กดเลือกอาคาร/จุด): มี alarm → ป้ายแสดงรายการ alarm ตลอดจนกว่า alarm จะหาย (รับทราบแล้วก็ยังแสดง)
  // ไม่มี alarm + หมุนอัตโนมัติ → ป้ายวนแสดงรายละเอียดของจุดต่าง ๆ ทีละจุด จุดละ CYCLE_MS (กล้องไม่ย้ายตาม)
  const showAlarmList = !picked && alarmList.length > 0;
  const cyclePoints = Object.keys(METER_OF).filter((id) => METER_OF[id].some((k) => !offKeys.includes(k)));
  const cycling = !picked && auto && alarmList.length === 0 && !loading && cyclePoints.length > 0;
  const [cycleIdx, setCycleIdx] = useState(0);
  useEffect(() => {
    if (!cycling) return;
    const id = setInterval(() => setCycleIdx((i) => i + 1), CYCLE_MS);
    return () => clearInterval(id);
  }, [cycling]);
  const shownId = cycling ? cyclePoints[cycleIdx % cyclePoints.length] : selected; // จุด/อาคารที่ป้ายรายละเอียดแสดงอยู่
  const isAdmin = useHasPermission('factory_layout:settings');
  const navigate = useNavigate();
  const detailPath = resolveDetailPath(shownId, detailLinks); // ปุ่ม "ดูรายละเอียด": ค่าเริ่มต้น หรือระบบที่เลือกในหน้าตั้งค่า
  const selectedSensor = METER_OF[shownId]?.[0];
  const customTitle = selectedSensor ? locNameOf(customNames[primaryOf(selectedSensor)], i18n.language) : undefined; // ชื่อเซ็นเซอร์ที่ตั้งเองในหน้าตั้งค่า → หัวกล่องข้อมูล
  const meterKeys = (METER_OF[shownId] ?? []).filter((k) => !offKeys.includes(k)); // จุดที่เลือก: เฉพาะเซ็นเซอร์ที่เปิดใช้งาน
  // alarm ของจุดที่เลือก (ตามการตั้งค่าการแสดงบนผัง 3D + สวิตช์ alarm ของจุด) — รับทราบได้จากกล่องข้อมูล
  const alarmCenter = useActiveAlarms();
  const canAck = useHasPermission('alarm:acknowledge');
  const pointAlarms = useMemo(() => {
    const keys = new Set(meterKeys.filter((k) => showAlarm(k)).flatMap((k) => meters[k]?.alarmKeys ?? []));
    return alarmCenter.map.filter((a) => keys.has(a.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alarmCenter.map, meters, shownId, offSig, alarmsOn, alarmOff]);
  const [ackBusy, setAckBusy] = useState(false);
  // โหมด HMI: แผนที่เต็มจอ → เมาส์อยู่บนแผนที่ตลอด (hover ไม่มีวันจบ)
  // จึงแสดงแถบควบคุมเมื่อขยับเมาส์ แล้วซ่อนเองเมื่อเมาส์นิ่ง HMI_CTL_IDLE_MS (ยกเว้นเมาส์อยู่บนแถบ / dropdown เปิดอยู่)
  const [hmiCtl, setHmiCtl] = useState(false);
  const hmiCtlTimer = useRef<number | undefined>(undefined);
  const overCtl = useRef(false);
  const ctlRef = useRef<HTMLDivElement>(null); // แถบควบคุม (ใช้หา select ที่เปิดรายการอยู่)
  const armHmiCtl = () => {
    if (!hmi) return;
    setHmiCtl(true);
    window.clearTimeout(hmiCtlTimer.current);
    hmiCtlTimer.current = window.setTimeout(() => {
      // เมาส์อยู่บนแถบ หรือกำลังเปิดรายการ select (อาคาร/มุมกล้อง) → ยังไม่ซ่อน แล้วรอรอบถัดไป
      if (overCtl.current || hasOpenSelectPicker(ctlRef.current)) armHmiCtl();
      else setHmiCtl(false);
    }, HMI_CTL_IDLE_MS);
  };
  // เมาส์ออกจากแผนที่: ซ่อนแถบ + ปิดรายการ select ที่ค้างอยู่ด้วย (รายการอยู่ใน top layer ไม่หายตามแถบเอง)
  const leaveMap = () => {
    closeSelectPickers(ctlRef.current);
    overCtl.current = false;
    if (!hmi) return;
    window.clearTimeout(hmiCtlTimer.current);
    setHmiCtl(false);
  };
  useEffect(() => () => window.clearTimeout(hmiCtlTimer.current), []);

  // เปิดจากกระดิ่ง / popup "ดูบนผัง 3D" (?alarm=<key>): หาจุดที่มี alarm นี้ แล้วเลือก + บินกล้องไป
  const [params, setParams] = useSearchParams();
  const focusAlarm = params.get('alarm');
  const [focusMiss, setFocusMiss] = useState(false);
  useEffect(() => {
    if (!focusAlarm || loading || !sceneRef.current) return;
    const k = ALL_METER_KEYS.find((x) => meters[x]?.alarmKeys.includes(focusAlarm));
    const objId = k && Object.entries(METER_OF).find(([, ks]) => ks.includes(k))?.[0];
    if (!objId) return; // ข้อมูลจุด/alarm อาจยังโหลดไม่ครบ — รอรอบถัดไป (หมดเวลาด้านล่าง)
    sceneRef.current.setAutoRotate(false);
    setAuto(false);
    sceneRef.current.select(objId);
    setFocusMiss(false);
    setParams((p) => {
      p.delete('alarm');
      return p;
    }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusAlarm, loading, meters]);
  useEffect(() => {
    if (!focusAlarm || loading) return;
    const id = setTimeout(() => {
      // ไม่พบจุดบนผัง (เช่น จุดที่ไม่ได้วางบนผัง / ปิด alarm ของจุดนั้นไว้)
      setFocusMiss(true);
      setParams((p) => {
        p.delete('alarm');
        return p;
      }, { replace: true });
    }, 8000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusAlarm, loading]);
  useEffect(() => {
    if (!focusMiss) return;
    const id = setTimeout(() => setFocusMiss(false), 6000);
    return () => clearTimeout(id);
  }, [focusMiss]);
  const [loadError, setLoadError] = useState(false);
  const [loadErrorMsg, setLoadErrorMsg] = useState(''); // ข้อความ error จริง (ช่วยหาสาเหตุ)

  const liveRef = useRef(live);
  liveRef.current = live;
  const syncNow = () => {
    const h = siteHours(offsetRef.current);
    setTime(h);
    sceneRef.current?.setTime(h);
  };
  useEffect(() => {
    let alive = true;
    fetchServerOffset()
      .then((off) => {
        if (alive) offsetRef.current = off;
      })
      .catch(() => {
        /* อ่านเวลาเซิร์ฟเวอร์ไม่ได้ → ใช้นาฬิกาเครื่อง */
      })
      .finally(() => {
        if (alive && liveRef.current) syncNow();
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!live) return;
    syncNow();
    const id = setInterval(syncNow, 30_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  // โหลดโมเดลหลังหน้าเว็บแสดงผลเสร็จ: รอให้เบราว์เซอร์วาดหน้าก่อน (2 เฟรม + ช่วงว่าง) แล้วค่อยขอฉากจาก lib/factorySceneLoader
  // (โค้ดฉากถูกโหลดล่วงหน้าตั้งแต่หลัง login ; ฉากที่สร้างแล้วเก็บไว้ข้ามการเปลี่ยนหน้า → กลับมาหน้านี้ใช้ฉากเดิม ไม่สร้างใหม่)
  // ค่าที่ผู้ใช้ปรับระหว่างรอ (ป้าย/โซลาร์/หมุน/เวลา) จะถูกส่งเข้าโมเดลตอนพร้อม
  const sentRef = useRef(new Map<MeterKey, string>());
  useEffect(() => {
    if (sceneRef.current) pushMeters(sceneRef.current, ALL_METER_KEYS, viewRef.current, sentRef.current);
  }, [meters, alarmsOn, alarmOff, mainField, hiddenFields, extraFields, removedFields, customFieldNames]);

  useEffect(() => {
    sceneRef.current?.setHiddenIcons(disabledRef.current); // เซ็นเซอร์ที่ปิดใช้งาน (หน้าตั้งค่า) → ซ่อนไอคอน
  }, [offSig]);

  // ภูมิทัศน์ + แสงอาทิตย์จากหน้าตั้งค่า (ใช้ร่วมกันทุกเครื่อง)
  const sceneView = useFactorySensorSettings((s) => s.scene);
  const landscape = sceneView.landscape;
  const quality = useSceneQuality((s) => s.q); // คุณภาพกราฟิก (แยกต่อเครื่อง) — เปลี่ยน = สร้างฉากใหม่
  const setQuality = useSceneQuality((s) => s.set);
  const sun = useMemo(() => ({ intensity: sceneView.sun, sunrise: sceneView.sunrise, sunset: sceneView.sunset }), [sceneView.sun, sceneView.sunrise, sceneView.sunset]);
  const rotate = sceneView.rotate;
  const tone = useMemo(() => sceneToneOf(sceneView), [sceneView]);
  const stateRef = useRef({ auto, time, selected, icons, overviewCam, sun, rotate, tone });
  stateRef.current = { auto, time, selected, icons, overviewCam, sun, rotate, tone };
  useEffect(() => {
    sceneRef.current?.setTone(tone); // โทนสีจากหน้าตั้งค่า (มีผลทันที)
  }, [tone]);
  useEffect(() => {
    sceneRef.current?.setRotateSpeed(rotate); // ความเร็วหมุนอัตโนมัติจากหน้าตั้งค่า
  }, [rotate]);
  useEffect(() => {
    sceneRef.current?.setSun(sun); // ปรับแสง/เวลาอาทิตย์ขึ้น-ตกได้ทันทีไม่ต้องสร้างฉากใหม่
  }, [sun]);
  useEffect(() => {
    sceneRef.current?.setOverview(overviewCam ?? null); // มุมภาพรวมที่บันทึก (โหลดจากฐานข้อมูล / admin บันทึกใหม่)
  }, [overviewCam]);
  
  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    setLoading(true); // เปลี่ยนภูมิทัศน์ = สร้างฉากใหม่
    let idleId: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const start = () => {
          if (cancelled || !host) return;
          const st0 = stateRef.current;
          progSelect.current = true; // select ตอนสร้าง/คืนฉาก = โค้ดสั่ง ไม่ใช่ผู้ใช้เลือก
          acquireFactoryScene(host, {
            onSelect: onSceneSelect,
            onAutoRotateChange: setAuto, // คลิก object / หมุน-ซูมกล้องเอง → ปุ่มหมุนอัตโนมัติเปลี่ยนเป็นปิด
            onUserCamera: () => setViewKey(''), // ปรับมุมกล้องเองด้วยเมาส์ → ล้างมุมกล้องที่เลือกไว้
            initialId: st0.selected,
            initialTime: st0.time,
            initialLabels: false,
            initialAutoRotate: st0.auto,
            initialOverview: st0.overviewCam,
            landscape,
            quality,
            initialSun: st0.sun,
            initialRotateSpeed: st0.rotate,
            initialTone: st0.tone,
          })
            .then(({ scene, isNew }) => {
              if (cancelled) {
                progSelect.current = false;
                releaseFactoryScene(host);
                return;
              }
              const st = stateRef.current;
              scene.setOverview(st.overviewCam ?? null);
              scene.setSun(st.sun);
              scene.setRotateSpeed(st.rotate);
              scene.setTone(st.tone);
              if (!isNew) {
                // ฉากเดิม: ส่งสถานะของหน้านี้เข้าไปแทนค่าที่ค้างจากครั้งก่อน (มุมกล้องคงเดิม)
                scene.select(st.selected, false);
                scene.setAutoRotate(st.auto);
                scene.setTime(st.time);
                scene.setIcons(st.icons);
                scene.setSurroundings(true); // ภูมิทัศน์เลือกในหน้าตั้งค่าแล้ว (ปุ่มเปิด/ปิดธรรมชาติเอาออก)
              } else {
                // ระหว่างคอมไพล์ shader ผู้ใช้อาจกดปุ่มไว้แล้ว
                if (st.selected !== st0.selected) scene.select(st.selected, false);
                if (st.auto !== st0.auto) scene.setAutoRotate(st.auto);
                if (st.time !== st0.time) scene.setTime(st.time);
              }
              progSelect.current = false;
              sceneRef.current = scene;
              setLoading(false);
              sentRef.current.clear();
              pushMeters(scene, ALL_METER_KEYS, viewRef.current, sentRef.current);
              if (!st.icons) scene.setIcons(false);
              scene.setHiddenIcons(disabledRef.current);
            })
            .catch((err) => {
              progSelect.current = false;
              console.error('[FactoryLayout3D] load failed', err);
              if (!cancelled) {
                setLoadError(true);
                setLoadErrorMsg(err instanceof Error ? err.message : String(err));
              }
            });
        };
        const ric = (window as any).requestIdleCallback as undefined | ((cb: () => void, o?: { timeout: number }) => number);
        if (ric) idleId = ric(start, { timeout: 300 });
        else timer = setTimeout(start, 0);
      })
    );
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      if (idleId !== undefined) (window as any).cancelIdleCallback?.(idleId);
      if (timer) clearTimeout(timer);
      releaseFactoryScene(host); // ถอดฉากออกจากหน้า + หยุดวาดภาพ (ไม่ทำลาย — ใช้ซ้ำเมื่อกลับมา)
      sceneRef.current = null;
    };
  }, [landscape, quality]);

  const isTh = i18n.language?.startsWith('th');
  const room = ROOMS.find((x) => x.id === shownId);
  const obj = OBJECTS.find((x) => x.id === shownId);
  const b = BUILDINGS.find((x) => x.id === (room ? room.parent : obj ? obj.parent : shownId)) ?? BUILDINGS[1];
  // ชื่อ/รายละเอียดที่ตั้งเองในหน้าตั้งค่า (อาคาร / ห้อง / จุดอื่น ใช้ id เดียวกับบนแผนผัง)
  const nameOf = (x: { id: string; name: string; en: string }) => locNameOf(customBuildings[x.id]?.name, i18n.language) ?? (isTh ? x.name : x.en);
  const buildingDetail = locNameOf(customBuildings[b.id]?.detail, i18n.language);
  const placeDetail = room || obj ? locNameOf(customBuildings[(room ?? obj)!.id]?.detail, i18n.language) : undefined;
  const placeName = room || obj ? locNameOf(customBuildings[(room ?? obj)!.id]?.name, i18n.language) : undefined;
  const bd = buildingDims(b, customBuildings[b.id]); // ขนาดที่แสดง (ตั้งเองได้ในหน้าตั้งค่า — โมเดล 3 มิติคงเดิม)

  const selectCls =
    'select-icon-light h-9 rounded-lg border border-white/25 bg-black/30 pl-3 pr-8 text-sm font-medium text-white shadow-sm focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/40';
  const iconBtn = (on: boolean) =>
    `inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold shadow-sm transition active:scale-95 ${on ? btnOn : btnOff}`;

  return (
    <section
      className={
        hmi
          ? 'relative h-screen w-full overflow-hidden bg-slate-100 dark:bg-slate-950'
          : 'overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-white/[0.03]'
      }
    >
      {/* พื้นที่ 3 มิติ (เต็มความสูงจอ ; โหมด HMI = เต็มจอไร้ขอบ) */}
      <div
        className="group relative w-full bg-slate-100 dark:bg-slate-950"
        onMouseMove={hmi ? armHmiCtl : undefined}
        onMouseLeave={leaveMap}
        style={hmi ? { height: '100vh' } : { height: 'calc(100vh - 130px)', minHeight: 480 }}
      >
        <div ref={hostRef} className="absolute inset-0" style={{ cursor: 'grab' }} />
        {/* แถบควบคุมลอยโปร่งใสในแผนที่: อาคาร + มุมกล้อง | หมุน/ไอคอน/ธรรมชาติ | เวลา
            ซ่อนไว้ (คลิกทะลุไปที่ฉาก 3 มิติได้) → แสดงเมื่อ hover แผนที่ / เปิด dropdown / ใช้คีย์บอร์ด และหายเองเมื่อ unhover */}
        <div
          ref={ctlRef}
          onMouseEnter={() => (overCtl.current = true)}
          onMouseLeave={() => {
            overCtl.current = false;
            armHmiCtl();
          }}
          className={`absolute left-3 top-3 z-10 flex max-w-[calc(100%-248px)] flex-wrap items-center gap-2 rounded-xl border border-white/15 bg-black/25 p-2 shadow-lg backdrop-blur-md transition-opacity duration-300 ${
            // ห้ามใส่ pointer-events-none กับ pointer-events-auto พร้อมกัน (Tailwind v4 เรียงลำดับ CSS เอง → none ชนะ = กดไม่ได้)
            hmi
              ? hmiCtl
                ? 'pointer-events-auto opacity-100'
                : 'pointer-events-none opacity-0'
              : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100'
          } has-[select:open]:pointer-events-auto has-[select:open]:opacity-100 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100`}
        >
          <select
            aria-label={t('factory_layout3d.building')}
            className={`custom-scrollbar ${selectCls}`}
            value={selected}
            onChange={(e) => {
              sceneRef.current?.select(e.target.value, 'ov'); // เลือกจุดจากรายการ → รีเซ็ตมุมกล้องเป็นภาพรวม
              const el = e.currentTarget;
              requestAnimationFrame(() => el.blur()); // เลือกแล้วปล่อยโฟกัส (หลังเบราว์เซอร์คืนโฟกัสให้ select) → แถบหายเองเมื่อ unhover
            }}
          >
            <optgroup label={t('factory_layout3d.group_buildings')}>
              {BUILDINGS.map((x) => (
                <option key={x.id} value={x.id}>
                  {nameOf(x)}
                </option>
              ))}
            </optgroup>
            <optgroup label={t('factory_layout3d.group_rooms')}>
              {ROOMS.map((x) => (
                <option key={x.id} value={x.id}>
                  {nameOf(x)}
                </option>
              ))}
            </optgroup>
            <optgroup label={t('factory_layout3d.group_objects')}>
              {OBJECTS.map((x) => (
                <option key={x.id} value={x.id}>
                  {nameOf(x)}
                </option>
              ))}
            </optgroup>
          </select>
          <select
            aria-label={t('factory_layout3d.camera')}
            className={`custom-scrollbar ${selectCls}`}
            value={view}
            onChange={(e) => {
              const v = e.target.value as ViewKey;
              const el = e.currentTarget;
              requestAnimationFrame(() => el.blur()); // เลือกแล้วปล่อยโฟกัส (หลังเบราว์เซอร์คืนโฟกัสให้ select) → แถบหายเองเมื่อ unhover
              if (!v) return;
              setViewKey(v);
              setPicked(false); // เลือกมุมกล้อง → กลับเป็นภาพรวม (ป้ายแสดงรายการ alarm / วนแสดงจุด)
              // เลือกมุมมองแล้วหยุดการหมุนอัตโนมัติ เพื่อให้ภาพค้างที่มุมนั้น
              sceneRef.current?.setAutoRotate(false);
              setAuto(false);
              sceneRef.current?.setView(v);
            }}
          >
            <option value="" disabled>
              {t('factory_layout3d.camera')}
            </option>
            {VIEWS.map((v) => (
              <option key={v} value={v}>
                {t(`factory_layout3d.view_${v}`)}
              </option>
            ))}
          </select>

          {isAdmin && (
            <>
              <button
                type="button"
                className={iconBtn(camMsg === 'saved' && !settingsSaving && !settingsSaveError && settingsSynced)}
                title={t('factory_layout3d.save_overview_hint')}
                onClick={() => {
                  const c = sceneRef.current?.getCamera();
                  if (!c) return;
                  setOverviewCam(c);
                  flashCam('saved');
                }}
              >
                <Camera className="h-3.5 w-3.5" />
                <span className="hidden md:inline">
                  {camMsg === null
                    ? t('factory_layout3d.save_overview')
                    : !settingsSynced
                      ? t('factory_layout3d.overview_offline')
                      : settingsSaving
                        ? t('factory_layout3d.overview_saving')
                        : settingsSaveError
                          ? t('factory_layout3d.overview_failed')
                          : t('factory_layout3d.overview_saved')}
                </span>
              </button>
            </>
          )}
          <div className="mx-1 hidden h-6 w-px bg-white/25 sm:block" />
          <button
            type="button"
            className={iconBtn(auto)}
            title={t('factory_layout3d.auto_rotate')}
            onClick={() => {
              sceneRef.current?.setAutoRotate(!auto);
              setAuto(!auto);
            }}
          >
            {auto ? <Pause className="h-3.5 w-3.5" /> : <RotateCw className="h-3.5 w-3.5" />}
            <span className="hidden md:inline">{t('factory_layout3d.auto_rotate')}</span>
          </button>
          <button
            type="button"
            className={iconBtn(icons)}
            title={t('factory_layout3d.icons')}
            aria-pressed={icons}
            onClick={() => {
              sceneRef.current?.setIcons(!icons);
              setIcons(!icons);
            }}
          >
            <Gauge className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t('factory_layout3d.icons')}</span>
          </button>
          <label
            className={`${iconBtn(false)} cursor-pointer`}
            title={isTh ? 'คุณภาพกราฟิก (ตั้งแยกแต่ละเครื่อง) — เครื่องสเปคต่ำเลือก "ต่ำ"' : 'Graphics quality (per device) — choose "Low" on slower machines'}
          >
            <span className="hidden md:inline">{isTh ? 'คุณภาพ' : 'Quality'}</span>
            <select
              aria-label={isTh ? 'คุณภาพกราฟิก' : 'Graphics quality'}
              className="cursor-pointer bg-transparent text-xs font-semibold outline-none [&>option]:text-gray-900"
              value={quality}
              onChange={(e) => setQuality(e.target.value as SceneQuality)}
            >
              {QUALITIES.map((q) => (
                <option key={q} value={q}>
                  {QLABEL[q][isTh ? 0 : 1]}
                </option>
              ))}
            </select>
          </label>
          {isAdmin && (
            <button
              type="button"
              className={iconBtn(false)}
              title={t('factory_layout3d.settings')}
              onClick={() => navigate(URL.FACTORY_LAYOUT_SETTINGS)}
            >
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden md:inline">{t('factory_layout3d.settings')}</span>
            </button>
          )}

          <div className="flex w-[300px] max-w-full items-center gap-2">
            <input
              id="factory-time"
              aria-label={t('factory_layout3d.time')}
              type="range"
              min={0}
              max={24}
              step={0.05}
              value={time}
              onChange={(e) => {
                const v = Number(e.target.value);
                setLive(false);
                setTime(v);
                sceneRef.current?.setTime(v);
              }}
              className="w-full accent-emerald-500"
            />
            <span className="w-11 text-sm font-semibold tabular-nums text-white">{formatTime(time)}</span>
            <button type="button" className={iconBtn(live)} onClick={() => setLive(true)} title={t('factory_layout3d.time_live_hint')}>
              <Clock className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">{t('factory_layout3d.time_live')}</span>
            </button>
          </div>
        </div>

        {/* ข้อมูลอาคารที่เลือก (ย่อ) — กว้างคงที่ 212px ทุกจุด (= กล่องของโซลาร์เซลล์หลังคาอาคารโรงงาน + เผื่อฟอนต์ต่างเครื่อง) ; ข้อความยาวขึ้นบรรทัดใหม่ */}
        <div className={`pointer-events-none absolute right-3 ${hmi && hmiBarVisible ? 'top-[76px] max-h-[calc(100%-88px)]' : 'top-3 max-h-[calc(100%-24px)]'} flex w-[212px] flex-col transition-[top] duration-300 ease-out break-words rounded-xl bg-black/45 px-3 py-2 text-white backdrop-blur-sm`}>
          {showAlarmList ? (
            // มี alarm: เฉพาะชื่อจุด + ค่าที่ alarm (คลิกชื่อจุด → เลือกจุดนั้นบนผัง)
            <div className="pointer-events-auto custom-scrollbar -mr-2 min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain pr-2">
              {alarmList.map((p, i) => {
                const objId = Object.entries(METER_OF).find(([, ks]) => ks.includes(p.key))?.[0];
                return (
                  <div key={p.key} className={i > 0 ? 'border-t border-white/15 pt-1.5' : ''}>
                    <button
                      type="button"
                      disabled={!objId}
                      onClick={() => objId && sceneRef.current?.select(objId, 'ov')}
                      className="text-left text-sm font-bold leading-tight underline-offset-2 hover:underline disabled:no-underline"
                    >
                      {p.name}
                    </button>
                    <div className="mt-0.5 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 pl-2 text-[11px] tabular-nums">
                      {p.rows.flatMap((r) => [
                        <div key={`${r.label}-l`} className={`font-semibold ${AL_TEXT[r.sev]}`}>
                          {r.label}
                        </div>,
                        <div key={`${r.label}-v`} className={`whitespace-nowrap text-right font-bold ${AL_TEXT[r.sev]}`}>
                          <DirArrow dir={r.dir} />
                          {r.v}
                          {r.u && <span className="ml-1 font-normal">{r.u}</span>}
                        </div>,
                      ])}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : room || obj ? (
            <>
              {/* เนื้อหายาวเกินความสูงผัง → เลื่อน (scroll) ได้ในกล่อง ; ปุ่มดูรายละเอียดอยู่นอกส่วนเลื่อน (เห็นเสมอ) */}
              <div className="pointer-events-auto custom-scrollbar -mr-2 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-2">
              <div className="text-sm font-bold leading-tight">{placeName || customTitle || (isTh ? (room ?? obj)!.name : (room ?? obj)!.en)}</div>
              {(room || obj?.parent) && <div className="text-[11px] opacity-85">{nameOf(b)}</div>}
              {placeDetail ? (
                <div className="mt-1 whitespace-pre-line text-[11px] leading-snug opacity-90">{placeDetail}</div>
              ) : (
                obj?.note && <div className="mt-1 text-[11px] leading-snug opacity-90">{isTh ? obj.note : (obj.noteEn ?? obj.note)}</div>
              )}
              {meterKeys.map((k) => {
                const m = meters[k];
                const pv = viewOf(k);
                const al = pv.mainAl || (showAlarm(k) && m.comm);
                const alSev: AlarmSeverity = maxSev(pv.mainAl ? (mainRowOf(k) ? m.sev.field[mainRowOf(k)!.id] : m.sev.main) : undefined, showAlarm(k) && m.comm ? m.sev.comm : undefined) ?? 'critical';
                return (
                  <div key={k} className={`mt-1 font-mono text-lg font-bold tabular-nums ${al ? `animate-pulse rounded px-1.5 ${AL_BG[alSev]}` : ''}`}>
                    {pv.mainAl && <DirArrow dir={mainRowOf(k) ? m.dir.field[mainRowOf(k)!.id] : m.dir.main} />}
                    {pv.text} <span className="text-xs font-normal opacity-80">{pv.unit}</span>
                    {m.stale && !al && (
                      <span className="ml-1.5 rounded bg-white/20 px-1 text-[10px] font-semibold">{t('factory_layout3d.stale')}</span>
                    )}
                    {al && <span className="ml-1.5 text-[11px] font-semibold">ALARM</span>}
                  </div>
                );
              })}
              {meterKeys.some((k) => rowsOf(k).length > 0) && (
                <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 border-t border-white/20 pt-1.5 text-[11px] tabular-nums">
                  {meterKeys.flatMap((k) =>
                    rowsOf(k).map((r) => [
                      <div key={`${k}-${r.id}-l`} className={r.al ? `font-bold ${AL_TEXT[r.sev ?? 'critical']}` : 'opacity-75'}>
                        {isTh ? r.th : r.en}
                      </div>,
                      <div key={`${k}-${r.id}-v`} className={`whitespace-nowrap text-right font-semibold ${r.al ? `font-bold ${AL_TEXT[r.sev ?? 'critical']}` : ''}`}>
                        {r.al && <DirArrow dir={r.dir} />}
                        {r.v}
                        {r.u && <span className={`ml-1 font-normal ${r.al ? '' : 'opacity-75'}`}>{r.u}</span>}
                      </div>,
                    ])
                  )}
                </div>
              )}
              {pointAlarms.length > 0 && (
                <div className="mt-1.5 space-y-1 border-t border-white/20 pt-1.5">
                  {pointAlarms.map((a) => (
                    <div key={a.key} className={`rounded-md px-1.5 py-1 text-[11px] leading-snug ${a.acknowledged ? 'bg-white/10' : AL_BG_SOFT[a.severity]}`}>
                      <div className="font-semibold">
                        {a.level ? `${a.level} · ` : ''}
                        {isTh ? a.nameTh : a.nameEn}
                        {a.endedAt && <span className="ml-1 font-normal opacity-80">({t('alarm_center.cleared')})</span>}
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <button type="button" onClick={() => navigate(SOURCE_ALARMS_PATH[a.source])} className="pointer-events-auto truncate opacity-85 underline-offset-2 hover:underline">
                          {new Date(a.startedAt).toLocaleTimeString(isTh ? 'th-TH' : 'en-GB', { hour: '2-digit', minute: '2-digit' })}
                        </button>
                        {a.acknowledged ? (
                          <span className="opacity-80">✓ {t('alarm_center.acked')}</span>
                        ) : canAck ? (
                          <button
                            type="button"
                            disabled={ackBusy}
                            onClick={() => {
                              setAckBusy(true);
                              acknowledgeAlarms([a])
                                .catch((e) => console.error('[FactoryLayout3D] acknowledge failed:', e))
                                .finally(() => setAckBusy(false));
                            }}
                            className={`pointer-events-auto rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-bold hover:bg-white disabled:opacity-60 ${AL_ACK[a.severity]}`}
                          >
                            {t('alarm_center.ack')}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              </div>
              {detailPath && (
                <button
                  type="button"
                  onClick={() => navigate(detailPath)}
                  className="pointer-events-auto mt-2 inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm transition hover:bg-white"
                >
                  {t('factory_layout3d.view_details')}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </>
          ) : (
            <div className="pointer-events-auto custom-scrollbar -mr-2 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-2">
              <div className="text-sm font-bold leading-tight">{nameOf(b)}</div>
              <div className="text-[11px] opacity-85 tabular-nums">
                {bd.w} × {bd.l} {t('factory_layout3d.unit_m')} · {t('factory_layout3d.kpi_height_short')} {bd.h} {t('factory_layout3d.unit_m')} ·{' '}
                {N(bd.gfa)} {t('factory_layout3d.unit_sqm')}
              </div>
              {buildingDetail && <div className="mt-1 whitespace-pre-line text-[11px] leading-snug opacity-90">{buildingDetail}</div>}
            </div>
          )}
        </div>
        {focusMiss && (
          <div className="absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white shadow">
            {t('alarm_center.not_on_map')}
          </div>
        )}
        <span className="pointer-events-none absolute bottom-2 left-24 rounded-full bg-black/45 px-2.5 py-0.5 text-[11px] text-white">
          {t('factory_layout3d.hint')}
        </span>
        {(loading || loadError) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-100/90 dark:bg-slate-950/90">
            {loadError ? (
              <span className="flex flex-col items-center gap-1 text-center text-sm text-red-600 dark:text-red-400">
                {t('factory_layout3d.load_error')}
                {loadErrorMsg && <code className="max-w-md break-all text-xs opacity-80">{loadErrorMsg}</code>}
              </span>
            ) : (
              <>
                <span className="h-9 w-9 animate-spin rounded-full border-4 border-emerald-500/30 border-t-emerald-600" />
                <span className="text-sm text-gray-600 dark:text-slate-300">{t('factory_layout3d.loading')}</span>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
