import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Pause, RotateCcw, RotateCw } from 'lucide-react';
import type { ChillerLook, ChillerScene3D, ChillerSceneState, ChillerVariant } from '@/lib/chillerScene3d';

const LEGEND = [
  { key: 'run', color: 'bg-emerald-500' },
  { key: 'standby', color: 'bg-amber-500' },
  { key: 'alarm', color: 'bg-red-500' },
  { key: 'offline', color: 'bg-slate-400' },
] as const;

/** ชิลเลอร์ 3 มิติ (แบบโมเดลในผัง 3D โรงงาน) — ฉาก three.js โหลดแยก (lazy) ; ตามธีม dark / light เหมือนหน้าเครื่องปั่นไฟ */
export default function Chiller3D({
  variant,
  modules,
  state,
  look,
  title = '',
  className = '',
  preview = false,
}: {
  variant: ChillerVariant;
  modules: number;
  state: ChillerSceneState;
  look: ChillerLook;
  title?: string;
  className?: string;
  /** ภาพตัวอย่างในหน้าตั้งค่า: เฉพาะฉาก ไม่มีกรอบ/ปุ่ม/คำอธิบาย */
  preview?: boolean;
}) {
  const { t } = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ChillerScene3D | null>(null);
  const latest = useRef(state);
  latest.current = state;
  const [ready, setReady] = useState(false);
  const [auto, setAuto] = useState(true);
  const autoRef = useRef(auto);
  autoRef.current = auto;

  const { box, fans, length } = look;
  // สร้างฉากใหม่เมื่อแบบเครื่อง/จำนวนโมดูลเปลี่ยน
  useEffect(() => {
    let disposed = false;
    setReady(false);
    import('@/lib/chillerScene3d').then(({ ChillerScene3D }) => {
      if (disposed || !hostRef.current) return;
      const scene = new ChillerScene3D(hostRef.current, variant, modules, { box, fans, length });
      scene.update(latest.current);
      scene.setAutoRotate(autoRef.current);
      sceneRef.current = scene;
      setReady(true);
    });
    return () => {
      disposed = true;
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [variant, modules, box, fans, length]);

  useEffect(() => {
    sceneRef.current?.update(state);
  }, [state]);

  // ตามธีม Dark / Light
  useEffect(() => {
    const sync = () => sceneRef.current?.setTheme(document.documentElement.classList.contains('dark'));
    sync();
    const ob = new MutationObserver(sync);
    ob.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => ob.disconnect();
  }, [ready]);

  const btn =
    'inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300';
  if (preview)
    return (
      <div className={`relative overflow-hidden rounded-xl bg-gray-100 dark:bg-gray-900 ${className}`}>
        <div ref={hostRef} className="absolute inset-0 [&>canvas]:!h-full [&>canvas]:!w-full" />
        {!ready && <Loader2 className="absolute inset-0 m-auto h-6 w-6 animate-spin text-gray-400" />}
      </div>
    );
  return (
    <section
      className={`flex flex-col rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-white/[0.03] ${className}`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-gray-900 dark:text-white">{title}</h2>
        <div className="flex gap-2">
          <button
            type="button"
            className={btn}
            onClick={() => {
              sceneRef.current?.setAutoRotate(!auto);
              setAuto(!auto);
            }}
          >
            {auto ? <Pause className="h-3.5 w-3.5" /> : <RotateCw className="h-3.5 w-3.5" />}
            {auto ? t('chiller_page.scene.stop_rotate') : t('chiller_page.scene.rotate')}
          </button>
          <button type="button" className={btn} onClick={() => sceneRef.current?.resetView()}>
            <RotateCcw className="h-3.5 w-3.5" />
            {t('chiller_page.scene.reset')}
          </button>
        </div>
      </div>
      <div className="relative min-h-[420px] flex-1 overflow-hidden rounded-xl">
        <div ref={hostRef} className="absolute inset-0 [&>canvas]:!h-full [&>canvas]:!w-full" />
        {!ready && (
          <div className="absolute inset-0 flex items-center justify-center bg-gray-100 dark:bg-gray-900">
            <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
          </div>
        )}
        <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-3 rounded-lg bg-white/85 px-3 py-1.5 text-[11px] text-gray-600 shadow-sm dark:bg-gray-900/80 dark:text-gray-300">
          {LEGEND.map((l) => (
            <span key={l.key} className="flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${l.color}`} />
              {t(`chiller_page.scene.${l.key}`)}
            </span>
          ))}
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-cyan-400" />
            {t('chiller_page.scene.supply')}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-orange-400" />
            {t('chiller_page.scene.return')}
          </span>
        </div>
        <div className="pointer-events-none absolute bottom-3 right-3 hidden rounded-lg bg-white/85 px-3 py-1.5 text-[11px] text-gray-500 shadow-sm sm:block dark:bg-gray-900/80 dark:text-gray-400">
          {t('chiller_page.scene.hint')}
        </div>
      </div>
    </section>
  );
}
