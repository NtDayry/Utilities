import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Building2, Clock, Gauge, Pause, RotateCw, Settings } from 'lucide-react';
import { useNavigate } from 'react-router';
import { API_URL } from '@/api/connection/apiURL';
// ข้อมูลอาคารโหลดทันที (ไฟล์เล็ก ไม่มี three.js) ส่วนฉาก 3 มิติโหลดแยกภายหลังเมื่อหน้าเว็บแสดงผลเสร็จ
import { BUILDINGS, N, OBJECTS, ROOMS } from '@/lib/factoryBuildings';
import type { FactorySceneApi } from '@/lib/factoryScene3d';
import { SENSORS, detailFields, fieldsWithCustom, hiddenOf, primaryOf, sensorKeys, type DetailId, type ExtraField, type MeterKey } from '@/lib/factorySensors';
import { hasAlarm, useFactoryLive, type LiveValue, type LiveValues } from '@/lib/factoryLive';
import { useFactorySensorSettings, buildingDims, locNameOf, type LocName } from '@/store/factorySensorSettings';
import { METER_OF, resolveDetailPath } from '@/lib/factoryDetailLinks';
import { URL } from '@/api';
import { acquireFactoryScene, releaseFactoryScene } from '@/lib/factorySceneLoader';
import { useHasPermission } from '@/hooks/usePermission';

type ViewKey = 'ov' | 'top' | 'side' | 'gate';
const VIEWS: ViewKey[] = ['ov', 'top', 'side', 'gate'];

const btnOff =
  'bg-gray-50 text-gray-700 border-gray-300 hover:bg-gray-100 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 dark:hover:bg-slate-700';
const btnOn =
  'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/80 dark:text-emerald-400 dark:border-emerald-700';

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
type DetailRow = { id: DetailId; th: string; en: string; v: string; u: string; al: boolean };
// รายชื่อช่อง/หน่วยมาจาก detailFields() ใน lib/factorySensors — หน้าตั้งค่าเลือกได้ว่าจะแสดงช่องไหน ; labels = ชื่อช่องที่ admin ตั้งเอง
// extra / removed = รายการที่ super admin เพิ่ม/ลบในหน้าตั้งค่า (เก็บตาม key หลัก → ใส่เฉพาะ key หลักของแถว)
function detailRows(
  k: MeterKey,
  m: LiveValue,
  hidden: DetailId[] = [],
  showAl = true,
  labels: Partial<Record<DetailId, LocName>> = {},
  extra?: ExtraField[],
  removed?: DetailId[],
): DetailRow[] {
  return fieldsWithCustom(detailFields(k), primaryOf(k) === k ? extra : undefined, removed)
    .filter((d) => !hidden.includes(d.id))
    .map((d) => ({ ...d, th: locNameOf(labels[d.id], 'th') ?? d.th, en: locNameOf(labels[d.id], 'en') ?? d.en, v: m.details[d.id] ?? '–', al: showAl && !!m.fieldAlarm[d.id] }));
}
const fmtMain = (m: LiveValue) => (m.value === null ? '–' : m.value.toLocaleString('en-US', { minimumFractionDigits: Math.min(m.dp, m.unit === '%' ? 1 : 0), maximumFractionDigits: m.dp }));
// ส่งค่าเข้าโมเดล 3 มิติ — sent = ค่าที่ส่งไปแล้วของแต่ละจุด (วาดป้ายใหม่เฉพาะจุดที่ค่าเปลี่ยน)
const pushMeters = (scene: FactorySceneApi, mv: LiveValues, showAlarm: (k: MeterKey) => boolean, sent: Map<MeterKey, string>) =>
  (Object.keys(mv) as MeterKey[]).forEach((k) => {
    const m = mv[k];
    const value = m.value === null ? '–' : +m.value.toFixed(m.dp);
    const al = showAlarm(k) && hasAlarm(m);
    const sig = `${value}|${m.unit}|${al}`;
    if (sent.get(k) === sig) return;
    sent.set(k, sig);
    scene.setMeter(k, value, m.unit);
    scene.setAlarm(k, al);
  });
const ALL_METER_KEYS: MeterKey[] = SENSORS.flatMap(sensorKeys);

function formatTime(h: number) {
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60) % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export default function FactoryLayout3D() {
  const { t, i18n } = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<FactorySceneApi | null>(null);

  const [selected, setSelected] = useState('fac');
  // ค่าเริ่มต้นเมื่อเปิดหน้า: หมุนอัตโนมัติ + ซ่อนป้ายชื่อ
  const [auto, setAuto] = useState(true);
  const [icons, setIcons] = useState(true); // แสดงไอคอน + ตัวเลขมิเตอร์
  const [surround, setSurround] = useState(true); // แสดงอาคาร/ต้นไม้รอบนอก (ข้อมูล OpenStreetMap)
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
  const customNames = useFactorySensorSettings((s) => s.names);
  const customFieldNames = useFactorySensorSettings((s) => s.fieldNames);
  const customBuildings = useFactorySensorSettings((s) => s.buildings);   // ชื่อ/รายละเอียดอาคารที่ตั้งในหน้าตั้งค่า (ไม่เปลี่ยนโมเดล)
  const extraFields = useFactorySensorSettings((s) => s.extraFields);
  const removedFields = useFactorySensorSettings((s) => s.removedFields);
  const rowsOf = (k: MeterKey) =>
    detailRows(k, meters[k], hiddenOf(hiddenFields, primaryOf(k)), showAlarm(k), customFieldNames[primaryOf(k)], extraFields[primaryOf(k)], removedFields[primaryOf(k)]);
  const showAlarm = (k: MeterKey) => alarmsOn && !alarmOff.includes(primaryOf(k));   // หน้าตั้งค่า: สวิตช์ alarm รวม + รายจุด
  const showAlarmRef = useRef(showAlarm);
  showAlarmRef.current = showAlarm;
  const offKeys = ALL_METER_KEYS.filter((k) => disabled.includes(primaryOf(k)));   // key ที่ปิด (รวม key ย่อยของแถวเดียวกัน)
  const offSig = offKeys.join(',');
  const disabledRef = useRef(offKeys);
  disabledRef.current = offKeys;
  const meters = useFactoryLive();
  const isAdmin = useHasPermission('factory_layout:settings');
  const navigate = useNavigate();
  const detailPath = resolveDetailPath(selected, detailLinks);   // ปุ่ม "ดูรายละเอียด": ค่าเริ่มต้น หรือระบบที่เลือกในหน้าตั้งค่า
  const selectedSensor = METER_OF[selected]?.[0];
  const customTitle = selectedSensor ? locNameOf(customNames[primaryOf(selectedSensor)], i18n.language) : undefined;   // ชื่อเซ็นเซอร์ที่ตั้งเองในหน้าตั้งค่า → หัวกล่องข้อมูล
  const meterKeys = (METER_OF[selected] ?? []).filter((k) => !offKeys.includes(k));   // จุดที่เลือก: เฉพาะเซ็นเซอร์ที่เปิดใช้งาน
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
  const meterRef = useRef(meters);
  const sentRef = useRef(new Map<MeterKey, string>());
  meterRef.current = meters;
  useEffect(() => {
    if (sceneRef.current) pushMeters(sceneRef.current, meters, showAlarmRef.current, sentRef.current);
  }, [meters, alarmsOn, alarmOff]);
  useEffect(() => {
    sceneRef.current?.setHiddenIcons(disabledRef.current);   // เซ็นเซอร์ที่ปิดใช้งาน (หน้าตั้งค่า) → ซ่อนไอคอน
  }, [offSig]);
  const stateRef = useRef({ auto, time, selected, icons, surround });
  stateRef.current = { auto, time, selected, icons, surround };
  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    let idleId: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const start = () => {
          if (cancelled || !host) return;
          const st0 = stateRef.current;
          acquireFactoryScene(host, {
            onSelect: setSelected,
            onAutoRotateChange: setAuto, // คลิก object / หมุน-ซูมกล้องเอง → ปุ่มหมุนอัตโนมัติเปลี่ยนเป็นปิด
            initialId: st0.selected,
            initialTime: st0.time,
            initialLabels: false,
            initialAutoRotate: st0.auto,
          })
            .then(({ scene, isNew }) => {
              if (cancelled) {
                releaseFactoryScene(host);
                return;
              }
              const st = stateRef.current;
              if (!isNew) {
                // ฉากเดิม: ส่งสถานะของหน้านี้เข้าไปแทนค่าที่ค้างจากครั้งก่อน (มุมกล้องคงเดิม)
                scene.select(st.selected, false);
                scene.setAutoRotate(st.auto);
                scene.setTime(st.time);
                scene.setIcons(st.icons);
                scene.setSurroundings(st.surround);
              } else {
                // ระหว่างคอมไพล์ shader ผู้ใช้อาจกดปุ่มไว้แล้ว
                if (st.selected !== st0.selected) scene.select(st.selected, false);
                if (st.auto !== st0.auto) scene.setAutoRotate(st.auto);
                if (st.time !== st0.time) scene.setTime(st.time);
              }
              sceneRef.current = scene;
              setLoading(false);
              sentRef.current.clear();
              pushMeters(scene, meterRef.current, showAlarmRef.current, sentRef.current);
              if (!st.icons) scene.setIcons(false);
              if (!st.surround) scene.setSurroundings(false);
              scene.setHiddenIcons(disabledRef.current);
            })
            .catch((err) => {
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
      }),
    );
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      if (idleId !== undefined) (window as any).cancelIdleCallback?.(idleId);
      if (timer) clearTimeout(timer);
      releaseFactoryScene(host);   // ถอดฉากออกจากหน้า + หยุดวาดภาพ (ไม่ทำลาย — ใช้ซ้ำเมื่อกลับมา)
      sceneRef.current = null;
    };
  }, []);

  const isTh = i18n.language?.startsWith('th');
  const room = ROOMS.find((x) => x.id === selected);
  const obj = OBJECTS.find((x) => x.id === selected);
  const b = BUILDINGS.find((x) => x.id === (room ? room.parent : obj ? obj.parent : selected)) ?? BUILDINGS[1];
  const nameOf = (x: (typeof BUILDINGS)[number]) => locNameOf(customBuildings[x.id]?.name, i18n.language) ?? (isTh ? x.name : x.en);
  const buildingDetail = locNameOf(customBuildings[b.id]?.detail, i18n.language);
  const bd = buildingDims(b, customBuildings[b.id]);   // ขนาดที่แสดง (ตั้งเองได้ในหน้าตั้งค่า — โมเดล 3 มิติคงเดิม)

  const [view, setViewKey] = useState<ViewKey | ''>('');
  const selectCls =
    'h-9 rounded-lg border border-gray-300 bg-white pl-3 pr-8 text-sm font-medium text-gray-800 shadow-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200';
  const iconBtn = (on: boolean) =>
    `inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold shadow-sm transition active:scale-95 ${on ? btnOn : btnOff}`;

  return (
    <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-white/[0.03]">
      {/* แถบควบคุม: อาคาร + มุมกล้อง (dropdown) | ป้าย/โซลาร์/หมุน | เวลา */}
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-4 py-3 dark:border-gray-700">
        <select
          aria-label={t('factory_layout3d.building')}
          className={selectCls}
          value={room ? room.parent : selected}
          onChange={(e) => sceneRef.current?.select(e.target.value)}
        >
          <optgroup label={t('factory_layout3d.group_buildings')}>
            {BUILDINGS.map((x) => (
              <option key={x.id} value={x.id}>
                {nameOf(x)}
              </option>
            ))}
          </optgroup>
          <optgroup label={t('factory_layout3d.group_objects')}>
            {OBJECTS.map((x) => (
              <option key={x.id} value={x.id}>
                {isTh ? x.name : x.en}
              </option>
            ))}
          </optgroup>
        </select>
        <select
          aria-label={t('factory_layout3d.camera')}
          className={selectCls}
          value={view}
          onChange={(e) => {
            const v = e.target.value as ViewKey;
            if (!v) return;
            setViewKey(v);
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

        <div className="mx-1 hidden h-6 w-px bg-gray-200 sm:block dark:bg-slate-700" />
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
        <button
          type="button"
          className={iconBtn(surround)}
          title={t('factory_layout3d.surroundings')}
          aria-pressed={surround}
          onClick={() => {
            sceneRef.current?.setSurroundings(!surround);
            setSurround(!surround);
          }}
        >
          <Building2 className="h-3.5 w-3.5" />
          <span className="hidden md:inline">{t('factory_layout3d.surroundings')}</span>
        </button>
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

        <div className="ml-auto flex min-w-[220px] flex-1 items-center gap-2 sm:max-w-sm">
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
            className="w-full accent-emerald-600"
          />
          <span className="w-11 text-sm font-semibold tabular-nums text-gray-800 dark:text-slate-200">
            {formatTime(time)}
          </span>
          <button
            type="button"
            className={iconBtn(live)}
            onClick={() => setLive(true)}
            title={t('factory_layout3d.time_live_hint')}
          >
            <Clock className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">{t('factory_layout3d.time_live')}</span>
          </button>
        </div>
      </div>

      {/* พื้นที่ 3 มิติ (เต็มความสูงจอ) */}
      <div
        className="relative w-full bg-slate-100 dark:bg-slate-950"
        style={{ height: 'calc(100vh - 190px)', minHeight: 480 }}
      >
        <div ref={hostRef} className="absolute inset-0" style={{ cursor: 'grab' }} />
        {/* ข้อมูลอาคารที่เลือก (ย่อ) — กว้างคงที่ 212px ทุกจุด (= กล่องของโซลาร์เซลล์หลังคาอาคารโรงงาน + เผื่อฟอนต์ต่างเครื่อง) ; ข้อความยาวขึ้นบรรทัดใหม่ */}
        <div className="pointer-events-none absolute right-3 top-3 w-[212px] break-words rounded-xl bg-black/45 px-3 py-2 text-white backdrop-blur-sm">
          {room || obj ? (
            <>
              <div className="text-sm font-bold leading-tight">{customTitle || (isTh ? (room ?? obj)!.name : (room ?? obj)!.en)}</div>
              {(room || obj?.parent) && <div className="text-[11px] opacity-85">{nameOf(b)}</div>}
              {obj?.note && <div className="mt-1 text-[11px] leading-snug opacity-90">{isTh ? obj.note : obj.noteEn ?? obj.note}</div>}
              {meterKeys.map((k) => {
                const m = meters[k];
                const al = showAlarm(k) && m.alarm;
                return (
                  <div key={k} className={`mt-1 font-mono text-lg font-bold tabular-nums ${al ? 'animate-pulse rounded bg-red-600 px-1.5' : ''}`}>
                    {fmtMain(m)} <span className="text-xs font-normal opacity-80">{m.unit}</span>
                    {m.stale && !al && <span className="ml-1.5 rounded bg-white/20 px-1 text-[10px] font-semibold">{t('factory_layout3d.stale')}</span>}
                    {al && <span className="ml-1.5 text-[11px] font-semibold">ALARM</span>}
                  </div>
                );
              })}
              {meterKeys.some((k) => rowsOf(k).length > 0) && (
                <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 border-t border-white/20 pt-1.5 text-[11px] tabular-nums">
                  {meterKeys.flatMap((k) => rowsOf(k).map((r) => [
                    <div key={`${k}-${r.id}-l`} className={r.al ? 'font-bold text-red-400' : 'opacity-75'}>{isTh ? r.th : r.en}</div>,
                    <div key={`${k}-${r.id}-v`} className={`whitespace-nowrap text-right font-semibold ${r.al ? 'font-bold text-red-400' : ''}`}>{r.v}{r.u && <span className={`ml-1 font-normal ${r.al ? '' : 'opacity-75'}`}>{r.u}</span>}</div>,
                  ]))}
                </div>
              )}
              {detailPath && (
                <button
                  type="button"
                  onClick={() => navigate(detailPath)}
                  className="pointer-events-auto mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm transition hover:bg-white"
                >
                  {t('factory_layout3d.view_details')}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </>
          ) : (
            <>
              <div className="text-sm font-bold leading-tight">{nameOf(b)}</div>
              <div className="text-[11px] opacity-85 tabular-nums">
                {bd.w} × {bd.l} {t('factory_layout3d.unit_m')} · {t('factory_layout3d.kpi_height_short')} {bd.h} {t('factory_layout3d.unit_m')} ·{' '}
                {N(bd.gfa)} {t('factory_layout3d.unit_sqm')}
              </div>
              {buildingDetail && <div className="mt-1 whitespace-pre-line text-[11px] leading-snug opacity-90">{buildingDetail}</div>}
            </>
          )}
        </div>
        <span className="pointer-events-none absolute bottom-2 left-24 rounded-full bg-black/45 px-2.5 py-0.5 text-[11px] text-white">
          {t('factory_layout3d.hint')}
        </span>
        {/* เครดิตข้อมูลถนน/อาคารรอบโรงงาน (สัญญาอนุญาต ODbL กำหนดให้แสดง) */}
        <span className="pointer-events-none absolute bottom-2 right-3 rounded bg-black/35 px-1.5 py-px text-[10px] text-white/85">
          © OpenStreetMap contributors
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
