/**
 * เครื่องมือจัดวางวัตถุในฉาก 3 มิติ (/factory-layout/placement)
 * ดึงโมเดลจากคลัง asset มาวางซ้ำ ปรับตำแหน่ง/หมุน/ขนาด/สี แล้วบันทึกเป็น JSON (asset id + ตำแหน่ง + การหมุน) ลงฐานข้อมูล
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  BookmarkCheck,
  Box,
  Copy,
  Crosshair,
  Download,
  Gauge,
  Grid3x3,
  Layers,
  Magnet,
  Move,
  Redo2,
  RotateCw,
  Route,
  RotateCcw,
  Save,
  Scaling,
  Search,
  Trash2,
  Undo2,
  Upload,
  Rows3,
} from 'lucide-react';
import PageMeta from '@/components/common/page/PageMeta';
import { URL } from '@/api';
import { acquireFactoryScene, releaseFactoryScene } from '@/lib/factorySceneLoader';
import { useFactorySensorSettings } from '@/store/factorySensorSettings';
import { deleteModel, exportAssetGlb, listAssets, onAssetsChanged, uploadModel, type AssetCategory, type AssetDef } from '@/lib/scene3d/assetLibrary';
import { nextPointId, POINT_ID_RE, SYSTEM_BY_KEY, SYSTEMS, type SystemKey } from '@/lib/scene3d/systems';
import { iconDataUrl } from '@/lib/scene3d/sceneIcons';
import { cleanLayout, emptyLayout, loadDefaultLayout, saveDefaultLayout, useSceneLayout, type LayoutItem, type PieceMove, type SceneLayout, type Vec3, type WallCfg } from '@/lib/scene3d/sceneLayout';
import type { FactorySceneApi, ScenePieceInfo } from '@/lib/factoryScene3d';
import { DataSourceBox, PlacementLive } from '@/components/factory-layout/PlacedPointPanel';
import { useSceneQuality } from '@/lib/scene3d/quality';
import { PIECE, PlacementEditor, type GizmoMode } from '@/lib/scene3d/placementEditor';

const CATS: { id: AssetCategory | 'all'; th: string; en: string }[] = [
  { id: 'all', th: 'ทั้งหมด', en: 'All' },
  { id: 'factory', th: 'อาคารโรงงาน', en: 'Factory' },
  { id: 'equipment', th: 'อุปกรณ์ระบบ', en: 'Equipment' },
  { id: 'vehicle', th: 'ยานพาหนะ', en: 'Vehicles' },
  { id: 'nature', th: 'ต้นไม้', en: 'Nature' },
  { id: 'street', th: 'ถนน', en: 'Street' },
  { id: 'structure', th: 'สิ่งก่อสร้าง', en: 'Structures' },
  { id: 'prop', th: 'อุปกรณ์', en: 'Props' },
  { id: 'custom', th: 'นำเข้า .glb', en: 'Imported .glb' },
];
const GRIDS = [0, 0.5, 1, 2, 5, 10];

const tb = 'inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition disabled:opacity-40';
const tbOff = 'bg-white/10 text-white border-white/20 hover:bg-white/25';
const tbOn = 'bg-sky-500/40 text-white border-sky-300/70';
const field =
  'w-full h-8 rounded-md border border-gray-300 bg-white px-2 text-xs text-gray-800 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 focus:outline-none focus:ring-1 focus:ring-brand-500';

function download(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = window.URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => window.URL.revokeObjectURL(a.href), 2000);
}

export default function ScenePlacementPage() {
  const { i18n } = useTranslation();
  const th = i18n.language?.startsWith('th') ?? true;
  const L = (t: string, e: string) => (th ? t : e);
  const navigate = useNavigate();
  const landscape = useFactorySensorSettings((s) => s.scene.landscape);
  const quality = useSceneQuality((s) => s.q);
  const { layout, dirty, saving, error, loaded, save, revert, load } = useSceneLayout();

  const hostRef = useRef<HTMLDivElement>(null);
  const edRef = useRef<PlacementEditor | null>(null);
  const [ready, setReady] = useState(false);
  const [scene, setScene] = useState<FactorySceneApi | null>(null);
  const [icons, setIcons] = useState(true); // ไอคอน + ค่าสดของทุกจุด (แบบเดียวกับหน้าแผนผัง)
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [assets, setAssets] = useState<AssetDef[]>([]);
  const [cat, setCat] = useState<AssetCategory | 'all'>('all');
  const [q, setQ] = useState('');
  const [placing, setPlacing] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [pieces, setPieces] = useState<ScenePieceInfo[]>([]);
  const [gizmo, setGizmo] = useState<GizmoMode>('translate');
  const [grid, setGrid] = useState(1);
  const [surface, setSurface] = useState(true);
  const [road, setRoad] = useState(true);
  const [angle, setAngle] = useState(15);
  const [hist, setHist] = useState<[boolean, boolean]>([false, false]);
  const [rowN, setRowN] = useState(5);
  const [rowStep, setRowStep] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dragAsset = useRef<string | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    load();
    const refresh = () => listAssets().then(setAssets);
    refresh();
    return onAssetsChanged(refresh);
  }, [load]);

  // ฉาก 3 มิติ (ใช้ฉากเดียวกับหน้าแผนผัง) + เครื่องมือจัดวาง
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    setReady(false);
    // เริ่มในเฟรมถัดไป: StrictMode (dev) mount → unmount → mount ทันที ; ถ้าเริ่มทันที รอบแรกที่ถูกยกเลิกจะไปถอดฉาก
    // ออกจาก host เดียวกันหลังรอบที่สองแสดงแล้ว (ฉากค้าง ไม่วาดภาพ — วางโมเดลแล้วไม่เห็น)
    const raf = requestAnimationFrame(() => {
      if (cancelled) return;
      acquireFactoryScene(host, { landscape, quality, initialLabels: false, initialAutoRotate: false })
        .then(({ scene }) => {
          if (cancelled) {
            releaseFactoryScene(host, scene);
            return;
          }
          scene.setAutoRotate(false);
          setScene(scene);
          edRef.current = new PlacementEditor(scene.editor(), {
            onSelect: setSel,
            onPlaceMode: setPlacing,
            onHistory: (u, r) => setHist([u, r]),
          });
          {
            // อาคารก่อน ตามด้วยจุดที่อยู่ในอาคารนั้น แล้วจุดอื่น ๆ
            const all = scene.editor().pieces(), top = all.filter((p) => !p.parent || !all.some((x) => x.id === p.parent));
            setPieces(top.flatMap((t) => [t, ...all.filter((c) => c.parent === t.id)]));
          }
          if (import.meta.env.DEV) (window as unknown as { __placement?: unknown }).__placement = { ed: edRef.current, scene }; // dev: ตรวจจาก console
          setReady(true);
        })
        .catch((e) => !cancelled && setLoadErr(e instanceof Error ? e.message : String(e)));
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      edRef.current?.dispose();
      edRef.current = null;
      setScene(null);
      releaseFactoryScene(host);
    };
  }, [landscape, quality]);

  useEffect(() => edRef.current?.setSnap({ grid, surface, road, angle }), [grid, surface, road, angle, ready]);
  useEffect(() => edRef.current?.setGizmo(gizmo), [gizmo, ready]);
  useEffect(() => scene?.setIcons(icons), [scene, icons]);
  // ออกจากหน้าโดยยังไม่บันทึก → เตือน
  useEffect(() => {
    if (!dirty) return;
    const f = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', f);
    return () => window.removeEventListener('beforeunload', f);
  }, [dirty]);

  const byId = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of layout.items) m.set(it.a, (m.get(it.a) || 0) + 1);
    return m;
  }, [layout]);
  const missing = useMemo(() => [...counts.keys()].filter((a) => assets.length && !byId.has(a)), [counts, byId, assets.length]);
  const shown = assets.filter(
    (a) =>
      (cat === 'all' || a.category === cat) && (!q || a.id.includes(q.toLowerCase()) || a.name.some((n) => n.toLowerCase().includes(q.toLowerCase())))
  );
  const item = sel ? layout.items.find((i) => i.id === sel) : undefined;
  const pieceId = sel?.startsWith(PIECE) ? sel.slice(PIECE.length) : null;
  const piece = pieceId ? pieces.find((p) => p.id === pieceId) : undefined;
  const moves = layout.pieces || {};
  const pmove: PieceMove = (pieceId && moves[pieceId]) || {};
  const pname = (p: ScenePieceInfo) => (th ? p.name : p.en) || p.id;
  const wall: WallCfg = layout.wall || {};
  const setWall = (patch: Partial<WallCfg>) => ed?.setWall({ ...wall, ...patch });
  const wallSides: { k: keyof NonNullable<WallCfg['hide']>; th: string; en: string; off?: 'left' | 'right' | 'back' }[] = [
    { k: 'front', th: 'ด้านหน้า (ริมถนน)', en: 'Front (road side)' },
    { k: 'left', th: 'ด้านซ้าย', en: 'Left side', off: 'left' },
    { k: 'back', th: 'ด้านหลัง', en: 'Back', off: 'back' },
    { k: 'right', th: 'ด้านขวา', en: 'Right side', off: 'right' },
  ];
  const setPieceVal = (patch: Partial<PieceMove>) => {
    if (!pieceId) return;
    const m: PieceMove = { ...pmove, ...patch };
    ed?.setPieceMove(pieceId, m);
  };
  const itemDef = item ? byId.get(item.a) : undefined;
  const ed = edRef.current;

  const flash = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(null), 3000);
  };
  const onSave = async () => {
    if (await save()) flash(L('บันทึกฉากแล้ว', 'Layout saved'));
  };
  const [busyDefault, setBusyDefault] = useState(false);
  const layoutInfo = (l: SceneLayout) =>
    L(
      `ชิ้นที่วาง ${l.items.length} · อาคารเดิมที่ย้าย ${Object.keys(l.pieces || {}).length}${l.wall ? ' · ปรับกำแพง' : ''}`,
      `${l.items.length} placed · ${Object.keys(l.pieces || {}).length} moved buildings${l.wall ? ' · wall edited' : ''}`,
    );
  const setAsDefault = async () => {
    setBusyDefault(true);
    try {
      const old = await loadDefaultLayout();
      const ask = L(`เก็บฉากที่เห็นตอนนี้เป็นค่าเริ่มต้น ?\n${layoutInfo(layout)}`, `Keep the current scene as the default?\n${layoutInfo(layout)}`);
      const warn = old ? L(`\n\nค่าเริ่มต้นเดิมจะถูกแทนที่: ${layoutInfo(old)}`, `\n\nThis replaces the previous default: ${layoutInfo(old)}`) : '';
      if (!window.confirm(ask + warn)) return;
      await saveDefaultLayout(layout);
      flash(L('ตั้งเป็นค่าเริ่มต้นแล้ว', 'Saved as default'));
    } catch {
      window.alert(L('ตั้งค่าเริ่มต้นไม่สำเร็จ', 'Could not save the default'));
    } finally {
      setBusyDefault(false);
    }
  };
  const restoreDefault = async () => {
    setBusyDefault(true);
    try {
      const l = await loadDefaultLayout();
      const what = l ? layoutInfo(l) : L('โรงงานตามแบบเดิม ไม่มีชิ้นที่วางเพิ่ม', 'the original factory with nothing added');
      if (!window.confirm(L(`คืนฉากเป็นค่าเริ่มต้น ?\n${what}\n\nกดย้อนกลับได้ และยังไม่มีผลจนกว่าจะกด "บันทึกฉาก"`, `Restore the default scene?\n${what}\n\nYou can undo, and nothing changes until you press "Save layout".`))) return;
      ed?.replaceLayout(l ?? emptyLayout());
      flash(L('คืนค่าเริ่มต้นแล้ว (ยังไม่บันทึก)', 'Default restored (not saved)'));
    } catch {
      window.alert(L('โหลดค่าเริ่มต้นไม่สำเร็จ', 'Could not load the default'));
    } finally {
      setBusyDefault(false);
    }
  };
  const exportJson = () => download('scene-layout.json', new Blob([JSON.stringify(cleanLayout(layout), null, 1)], { type: 'application/json' }));
  const importJson = async (f: File) => {
    try {
      const l = cleanLayout(JSON.parse(await f.text()));
      ed?.replaceLayout(l);
      flash(L(`นำเข้า ${l.items.length} ชิ้น (ยังไม่บันทึก)`, `Imported ${l.items.length} items (not saved)`));
    } catch {
      flash(L('ไฟล์ JSON ไม่ถูกต้อง', 'Invalid JSON file'));
    }
  };
  const setVec = (k: 'p' | 'r' | 's', i: number, v: number) => {
    if (!item || !Number.isFinite(v)) return;
    const base: Vec3 = [...(item[k] || (k === 's' ? [1, 1, 1] : [0, 0, 0]))] as Vec3;
    base[i] = k === 's' ? Math.min(50, Math.max(0.05, v)) : v;
    ed?.update(item.id, { [k]: base } as Partial<LayoutItem>);
  };

  return (
    <div className="flex h-[calc(100vh-96px)] min-h-[520px] flex-col gap-2 pb-2">
      <PageMeta title={L('จัดวางวัตถุ 3 มิติ', '3D placement tool')} description="" />
      {/* แถบบน */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 dark:border-gray-800 dark:bg-white/[0.03]">
        <button
          className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-800 dark:hover:text-gray-200"
          onClick={() => navigate(URL.FACTORY_LAYOUT_SETTINGS)}
        >
          <ArrowLeft className="h-4 w-4" />
          {L('ตั้งค่าแผนผัง', 'Layout settings')}
        </button>
        <span className="text-sm font-bold text-gray-900 dark:text-white">{L('จัดวางวัตถุ 3 มิติ', '3D placement tool')}</span>
        <span className="text-xs text-gray-400">
          {layout.items.length} {L('ชิ้น', 'items')}
          {Object.keys(moves).length > 0 && ` · ${L('ย้ายอาคารเดิม', 'moved buildings')} ${Object.keys(moves).length}`}
          {layout.wall && ` · ${L('ปรับกำแพง', 'wall edited')}`}
          {dirty && <span className="ml-2 font-semibold text-amber-500">● {L('ยังไม่บันทึก', 'unsaved')}</span>}
        </span>
        {msg && <span className="text-xs font-semibold text-emerald-600">{msg}</span>}
        {error && <span className="text-xs font-semibold text-red-500">{error}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])}
          />
          <SmallBtn onClick={() => fileRef.current?.click()} icon={<Upload className="h-3.5 w-3.5" />}>
            {L('นำเข้า JSON', 'Import JSON')}
          </SmallBtn>
          <SmallBtn onClick={exportJson} icon={<Download className="h-3.5 w-3.5" />}>
            {L('ส่งออก JSON', 'Export JSON')}
          </SmallBtn>
          <SmallBtn disabled={busyDefault || !loaded || !ready} onClick={setAsDefault} icon={<BookmarkCheck className="h-3.5 w-3.5" />}>
            {L('ตั้งเป็นค่าเริ่มต้น', 'Set as default')}
          </SmallBtn>
          <SmallBtn disabled={busyDefault || saving || !loaded || !ready} onClick={restoreDefault} icon={<RotateCcw className="h-3.5 w-3.5" />}>
            {L('คืนค่าเริ่มต้น', 'Restore default')}
          </SmallBtn>
          <SmallBtn disabled={!dirty || saving} onClick={revert}>
            {L('ยกเลิกการแก้ไข', 'Discard')}
          </SmallBtn>
          <button
            disabled={!dirty || saving || !loaded}
            onClick={onSave}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand-500 px-3 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? L('กำลังบันทึก…', 'Saving…') : L('บันทึกฉาก', 'Save layout')}
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 gap-2">
        {/* คลัง asset */}
        <aside className="flex w-60 shrink-0 flex-col rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="border-b border-gray-100 p-2 dark:border-gray-800">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-gray-700 dark:text-gray-200">
              <Layers className="h-4 w-4 text-brand-500" /> {L('คลังโมเดล', 'Asset library')}
              <button
                className="ml-auto inline-flex items-center gap-1 rounded-md border border-gray-200 px-1.5 py-0.5 text-[11px] font-medium text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-white/5"
                onClick={() => setImporting(true)}
              >
                <Upload className="h-3.5 w-3.5" /> {L('นำเข้าโมเดล', 'Import')}
              </button>
            </div>
            <div className="relative">
              <Search className="absolute left-2 top-2 h-4 w-4 text-gray-400" />
              <input className={`${field} pl-7`} placeholder={L('ค้นหา', 'Search')} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {CATS.filter((c) => c.id === 'all' || assets.some((a) => a.category === c.id)).map((c) => (
                <button
                  key={c.id}
                  onClick={() => setCat(c.id)}
                  className={`rounded-full px-2 py-0.5 text-[11px] ${cat === c.id ? 'bg-brand-500 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-white/10 dark:text-gray-300'}`}
                >
                  {th ? c.th : c.en}
                </button>
              ))}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {shown.map((a) => {
              const on = placing === a.id;
              return (
                <div
                  key={a.id}
                  draggable={ready}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-asset', a.id);
                    e.dataTransfer.effectAllowed = 'copy';
                    dragAsset.current = a.id;
                  }}
                  onDragEnd={() => {
                    dragAsset.current = null;
                    ed?.dragLeave();
                  }}
                  title={L('คลิกแล้วคลิกในฉาก หรือลากไปปล่อยในฉาก', 'Click then click in the scene, or drag into the scene')}
                  className={`cursor-grab active:cursor-grabbing group mb-1 flex items-center gap-2 rounded-lg border px-2 py-1.5 ${on ? 'border-sky-400 bg-sky-50 dark:bg-sky-500/15' : 'border-transparent hover:bg-gray-50 dark:hover:bg-white/5'}`}
                >
                  <button
                    disabled={!ready}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    onClick={() => ed?.setPlaceAsset(on ? null : a.id)}
                  >
                    <span
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                      style={{ background: a.tint !== undefined ? `#${a.tint.toString(16).padStart(6, '0')}33` : 'rgba(127,127,127,.15)' }}
                    >
                      <Box className="h-4 w-4 text-gray-600 dark:text-gray-300" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium text-gray-800 dark:text-gray-100">{th ? a.name[0] : a.name[1]}</span>
                      <span className="block truncate text-[10px] text-gray-400">
                        {a.source === 'scene' ? L('จากผังโรงงาน', 'from factory') : a.source === 'upload' ? L('นำเข้า', 'imported') : a.id}
                        {counts.get(a.id) ? ` · ${counts.get(a.id)} ${L('ชิ้น', 'placed')}` : ''}
                      </span>
                    </span>
                  </button>
                  <button
                    title={L('ส่งออกเป็น .glb', 'Export .glb')}
                    className="hidden rounded p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700 group-hover:block dark:hover:bg-white/10"
                    onClick={async () => download(`${a.id}.glb`, await exportAssetGlb(a))}
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                  {a.source === 'upload' && (
                    <button
                      title={L('ลบโมเดลที่นำเข้า', 'Delete imported model')}
                      className="hidden rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600 group-hover:block dark:hover:bg-red-500/10"
                      onClick={async () => {
                        const n = counts.get(a.id) || 0;
                        if (!window.confirm(L(`ลบโมเดล "${a.name[0]}"${n ? ` (วางอยู่ ${n} ชิ้นในฉาก จะหายไป)` : ''} ? ลบแล้วกู้คืนไม่ได้`, `Delete "${a.name[1]}"${n ? ` (${n} placed will disappear)` : ''}? This cannot be undone.`))) return;
                        try {
                          await deleteModel(a.id);
                        } catch {
                          window.alert(L('ลบไม่สำเร็จ', 'Delete failed'));
                        }
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <p className="border-t border-gray-100 p-2 text-[10px] leading-snug text-gray-400 dark:border-gray-800">
            {L('นำเข้าโมเดล .glb จากโปรแกรม 3D อื่น (Blender, SketchUp ฯลฯ) ด้วยปุ่ม "นำเข้าโมเดล" ด้านบน', 'Import .glb models from other 3D tools with the Import button above')}
          </p>
        </aside>
        {importing && <ImportModelDialog th={th} onClose={() => setImporting(false)} />}

        {/* ฉาก 3 มิติ */}
        <div className="relative min-w-0 flex-1 overflow-hidden rounded-xl bg-gray-900">
          <div
            ref={hostRef}
            className="absolute inset-0"
            onDragOver={(e) => {
              if (!dragAsset.current) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              ed?.dragOver(dragAsset.current, e.clientX, e.clientY);
            }}
            onDragLeave={() => ed?.dragLeave()}
            onDrop={(e) => {
              const a = e.dataTransfer.getData('application/x-asset') || dragAsset.current;
              dragAsset.current = null;
              if (!a) return;
              e.preventDefault();
              ed?.dropAt(a, e.clientX, e.clientY);
            }}
          />
          {!ready && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-white/70">
              {loadErr ? `${L('โหลดฉากไม่สำเร็จ', 'Scene failed to load')}: ${loadErr}` : L('กำลังโหลดฉาก 3 มิติ…', 'Loading 3D scene…')}
            </div>
          )}
          {scene && <PlacementLive scene={scene} />}
          {ready && (
            <>
              <div className="absolute left-2 top-2 flex flex-wrap items-center gap-1.5 rounded-xl bg-black/45 p-1.5 backdrop-blur">
                <ToolBtn on={gizmo === 'translate'} onClick={() => setGizmo('translate')} title={L('ย้าย (W)', 'Move (W)')}>
                  <Move className="h-4 w-4" />
                </ToolBtn>
                <ToolBtn on={gizmo === 'rotate'} onClick={() => setGizmo('rotate')} title={L('หมุน (E)', 'Rotate (E)')}>
                  <RotateCw className="h-4 w-4" />
                </ToolBtn>
                <ToolBtn on={gizmo === 'scale'} onClick={() => setGizmo('scale')} title={L('ย่อ/ขยาย (S)', 'Scale (S)')}>
                  <Scaling className="h-4 w-4" />
                </ToolBtn>
                <span className="mx-1 h-5 w-px bg-white/25" />
                <label className={`${tb} ${grid ? tbOn : tbOff}`} title={L('Snap กริด', 'Grid snap')}>
                  <Grid3x3 className="h-4 w-4" />
                  <select
                    className="bg-transparent text-xs outline-none [&>option]:text-gray-900"
                    value={grid}
                    onChange={(e) => setGrid(+e.target.value)}
                  >
                    {GRIDS.map((g) => (
                      <option key={g} value={g}>
                        {g ? `${g} ${L('ม.', 'm')}` : L('ปิด', 'off')}
                      </option>
                    ))}
                  </select>
                </label>
                <ToolBtn on={surface} onClick={() => setSurface(!surface)} title={L('วางบนพื้น/หลังคา', 'Snap to ground/roof')}>
                  <Magnet className="h-4 w-4" />
                  <span>{L('ผิว', 'Surface')}</span>
                </ToolBtn>
                <ToolBtn on={road} onClick={() => setRoad(!road)} title={L('หมุนตามแนวถนน', 'Align to road')}>
                  <Route className="h-4 w-4" />
                  <span>{L('ถนน', 'Road')}</span>
                </ToolBtn>
                <ToolBtn on={angle > 0} onClick={() => setAngle(angle ? 0 : 15)} title={L('หมุนทีละ 15°', '15° rotation steps')}>
                  <span>15°</span>
                </ToolBtn>
                <ToolBtn on={icons} onClick={() => setIcons(!icons)} title={L('แสดงไอคอนและค่าของจุด', 'Show point icons and values')}>
                  <Gauge className="h-4 w-4" />
                  <span>{L('ไอคอน', 'Icons')}</span>
                </ToolBtn>
                <span className="mx-1 h-5 w-px bg-white/25" />
                <ToolBtn disabled={!hist[0]} onClick={() => ed?.undoStep()} title={L('ย้อนกลับ (Ctrl+Z)', 'Undo (Ctrl+Z)')}>
                  <Undo2 className="h-4 w-4" />
                </ToolBtn>
                <ToolBtn disabled={!hist[1]} onClick={() => ed?.redoStep()} title={L('ทำซ้ำ (Ctrl+Y)', 'Redo (Ctrl+Y)')}>
                  <Redo2 className="h-4 w-4" />
                </ToolBtn>
              </div>
              <div className="pointer-events-none absolute bottom-2 left-2 rounded-lg bg-black/45 px-2.5 py-1.5 text-[11px] leading-relaxed text-white/85 backdrop-blur">
                {placing
                  ? L('คลิกเพื่อวาง (วางต่อได้) · R หมุน 15° · Esc เลิกวาง', 'Click to place (repeatable) · R rotate 15° · Esc stop')
                  : L(
                      'ลากโมเดลจากคลังมาปล่อยในฉาก หรือคลิกโมเดลแล้วคลิกในฉาก · คลิกชิ้นที่วางเพื่อแก้ · W/E/S ย้าย/หมุน/ขยาย · Ctrl+D ทำซ้ำ · Del ลบ · F ซูมไปที่ชิ้น',
                      'Pick an asset to place · click an item to edit · W/E/S move/rotate/scale · Ctrl+D duplicate · Del delete · F focus'
                    )}
              </div>
            </>
          )}
        </div>

        {/* คุณสมบัติของชิ้นที่เลือก */}
        <aside className="w-64 shrink-0 overflow-y-auto rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-white/[0.03]">
          {missing.length > 0 && (
            <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-2 text-[11px] text-amber-700 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
              {L('ไม่พบโมเดลในคลัง (ชิ้นเหล่านี้ไม่แสดง)', 'Missing assets (not shown)')}: {missing.join(', ')}
            </div>
          )}
          {pieceId === 'wall' ? (
            <div className="flex flex-col gap-3 text-xs">
              <div>
                <div className="text-sm font-bold text-gray-900 dark:text-white">{L('กำแพงรอบโรงงาน', 'Factory perimeter wall')}</div>
                <div className="text-[10px] text-gray-400">{L('ขยับแนวกำแพงเป็นเมตร (+ = ขยายออก, − = หดเข้า)', 'Move each side in metres (+ out, − in)')}</div>
              </div>
              {wallSides.map((sd) => (
                <div key={sd.k} className="rounded-lg border border-gray-200 p-2 dark:border-gray-700">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-gray-700 dark:text-gray-200">{th ? sd.th : sd.en}</span>
                    <label className="flex items-center gap-1 text-[11px] text-gray-500">
                      <input
                        type="checkbox"
                        checked={!wall.hide?.[sd.k]}
                        onChange={(e) => setWall({ hide: { ...(wall.hide || {}), [sd.k]: !e.target.checked } })}
                      />
                      {L('แสดง', 'Show')}
                    </label>
                  </div>
                  {sd.off && (
                    <label className="mt-1.5 flex items-center gap-2">
                      <span className="w-16 text-[11px] text-gray-400">{L('ขยับ (ม.)', 'Offset (m)')}</span>
                      <input
                        type="number"
                        step={1}
                        className={field}
                        value={wall[sd.off] || 0}
                        onChange={(e) => Number.isFinite(+e.target.value) && setWall({ [sd.off!]: +e.target.value })}
                      />
                    </label>
                  )}
                </div>
              ))}
              <label className="block">
                <span className="mb-1 block text-gray-500">{L('ความสูงกำแพง (ม.)', 'Wall height (m)')}</span>
                <input
                  type="number"
                  step={0.1}
                  min={0.6}
                  max={6}
                  className={field}
                  value={wall.h || 1.8}
                  onChange={(e) => Number.isFinite(+e.target.value) && setWall({ h: +e.target.value })}
                />
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={wall.wire !== false} onChange={(e) => setWall({ wire: e.target.checked ? undefined : false })} />
                <span className="text-gray-600 dark:text-gray-300">{L('ลวดหนามบนกำแพง', 'Barbed wire on top')}</span>
              </label>
              <div className="flex flex-wrap gap-1.5">
                <SmallBtn onClick={() => ed?.focus()} icon={<Crosshair className="h-3.5 w-3.5" />}>
                  {L('ซูมไปที่กำแพง', 'Focus')}
                </SmallBtn>
                <SmallBtn disabled={!layout.wall} onClick={() => ed?.setWall(null)}>
                  {L('คืนค่าเดิม', 'Reset')}
                </SmallBtn>
              </div>
              <p className="text-[10px] leading-snug text-gray-400">
                {L('กำแพงหน้าช่วงป้ายชื่อบริษัทและเสาประตูอยู่กับที่', 'The company sign and gate pillar on the front stay in place.')}
              </p>
            </div>
          ) : piece ? (
            <div className="flex flex-col gap-3 text-xs">
              <div>
                <div className="text-sm font-bold text-gray-900 dark:text-white">{pname(piece)}</div>
                <div className="text-[10px] text-gray-400">
                  {L('ชิ้นของโรงงานเดิม', 'Built-in factory piece')} · {piece.id}
                  {piece.parent && ` · ${L('อยู่ใน', 'inside')} ${pname(pieces.find((p) => p.id === piece.parent) || piece)}`}
                </div>
              </div>
              <VecRow
                label={L('เลื่อนจากตำแหน่งเดิม (ม.)', 'Offset from original (m)')}
                v={pmove.p || [0, 0, 0]}
                step={0.5}
                onSet={(i, v) => {
                  if (!Number.isFinite(v)) return;
                  const p = [...(pmove.p || [0, 0, 0])] as Vec3;
                  p[i] = v;
                  setPieceVal({ p });
                }}
              />
              <label className="block">
                <span className="mb-1 block text-gray-500">{L('หมุนรอบแกนตั้ง (องศา)', 'Rotate around vertical (°)')}</span>
                <input
                  type="number"
                  step={15}
                  className={field}
                  value={pmove.r || 0}
                  onChange={(e) => Number.isFinite(+e.target.value) && setPieceVal({ r: +e.target.value || undefined })}
                />
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={!!pmove.h} onChange={(e) => setPieceVal({ h: e.target.checked || undefined })} />
                <span className="text-gray-600 dark:text-gray-300">{L('ซ่อนชิ้นนี้', 'Hide this piece')}</span>
              </label>
              <div className="flex flex-wrap gap-1.5">
                <SmallBtn onClick={() => ed?.focus()} icon={<Crosshair className="h-3.5 w-3.5" />}>
                  {L('ซูมไปที่ชิ้น', 'Focus')}
                </SmallBtn>
                <SmallBtn disabled={!moves[piece.id]} onClick={() => ed?.setPieceMove(piece.id, null)}>
                  {L('คืนตำแหน่งเดิม', 'Reset')}
                </SmallBtn>
                {piece.parent && (
                  <SmallBtn onClick={() => ed?.select(PIECE + piece.parent)}>{L('เลือกอาคารที่อยู่', 'Select parent')}</SmallBtn>
                )}
              </div>
              <p className="text-[10px] leading-snug text-gray-400">
                {L(
                  'ลากลูกศรเพื่อย้าย/หมุนทั้งอาคาร (ย่อขยายไม่ได้) · Del = ซ่อน · R = หมุน 15° · Alt+คลิก = เลือกอาคารที่อยู่ของจุดนั้น',
                  'Drag the gizmo to move/rotate the whole piece (no scaling) · Del hides · R rotates 15° · Alt+click selects the parent'
                )}
              </p>
            </div>
          ) : !item ? (
            <div className="text-xs leading-relaxed text-gray-500 dark:text-gray-400">
              <p className="mb-2 font-semibold text-gray-700 dark:text-gray-200">{L('ยังไม่ได้เลือกชิ้นใด', 'Nothing selected')}</p>
              <p>
                {L(
                  'คลิกวัตถุที่จัดวางไว้ในฉากเพื่อแก้ตำแหน่ง มุม ขนาด และสี',
                  'Click a placed object to edit its position, rotation, scale and color.'
                )}
              </p>
              <p className="mt-2">
                {L(
                  'อาคารและจุดต่าง ๆ ของโรงงานเดิมแยกเป็นชิ้นแล้ว คลิกในฉากหรือเลือกจากรายการด้านล่าง เพื่อย้าย หมุน หรือซ่อน',
                  'Built-in factory buildings and points are separate pieces: click one in the scene or pick below to move, rotate or hide it.'
                )}
              </p>
              <div className="mt-3 font-semibold text-gray-700 dark:text-gray-200">
                {L('ชิ้นของโรงงาน', 'Factory pieces')} ({pieces.length})
              </div>
              <ul className="mt-1">
                <li>
                  <button
                    className="flex w-full items-center gap-1 rounded px-1.5 py-1 text-left font-medium text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-white/5"
                    onClick={() => ed?.select(PIECE + 'wall')}
                  >
                    <span className="min-w-0 flex-1 truncate">{L('กำแพงรอบโรงงาน', 'Perimeter wall')}</span>
                    {layout.wall && <span className="text-[10px] text-amber-500">{L('ปรับแล้ว', 'edited')}</span>}
                  </button>
                </li>
                {pieces.map((p) => (
                  <li key={p.id}>
                    <button
                      className={`flex w-full items-center gap-1 rounded px-1.5 py-1 text-left hover:bg-gray-100 dark:hover:bg-white/5 ${p.parent ? 'pl-4' : 'font-medium text-gray-700 dark:text-gray-200'}`}
                      onClick={() => ed?.select(PIECE + p.id)}
                    >
                      <span className="min-w-0 flex-1 truncate">{pname(p)}</span>
                      {moves[p.id]?.h ? (
                        <span className="text-[10px] text-gray-400">{L('ซ่อน', 'hidden')}</span>
                      ) : moves[p.id] ? (
                        <span className="text-[10px] text-amber-500">{L('ย้ายแล้ว', 'moved')}</span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="flex flex-col gap-3 text-xs">
              <div>
                <div className="text-sm font-bold text-gray-900 dark:text-white">{itemDef ? (th ? itemDef.name[0] : itemDef.name[1]) : item.a}</div>
                <div className="text-[10px] text-gray-400">
                  {item.a} · id {item.id}
                </div>
              </div>
              <label className="block">
                <span className="mb-1 block text-gray-500">{L('ป้ายชื่อ', 'Label')}</span>
                <input
                  className={field}
                  defaultValue={item.n || ''}
                  key={item.id + 'n'}
                  onBlur={(e) => e.target.value !== (item.n || '') && ed?.update(item.id, { n: e.target.value || undefined })}
                />
              </label>
              <SystemTagBox
                key={item.id + 'sys'}
                th={th}
                sys={item.sys}
                pid={item.pid}
                used={ed ? ed.usedPids(item.id) : new Set()}
                onSet={(patch) => ed?.update(item.id, patch)}
              />
              {item.sys && <DataSourceBox key={item.id + 'src'} th={th} item={item} onSet={(src) => ed?.update(item.id, { src })} />}
              <VecRow label={L('ตำแหน่ง (ม.)', 'Position (m)')} v={item.p} step={0.1} onSet={(i, v) => setVec('p', i, v)} />
              <VecRow label={L('หมุน (องศา)', 'Rotation (°)')} v={item.r || [0, 0, 0]} step={5} onSet={(i, v) => setVec('r', i, v)} />
              <VecRow label={L('ย่อ/ขยาย', 'Scale')} v={item.s || [1, 1, 1]} step={0.1} onSet={(i, v) => setVec('s', i, v)} />
              {itemDef?.tint !== undefined && (
                <label className="flex items-center gap-2">
                  <span className="text-gray-500">{L('สีหลัก', 'Color')}</span>
                  <input
                    type="color"
                    className="h-7 w-12 cursor-pointer rounded border border-gray-300 dark:border-gray-600"
                    value={item.c || `#${itemDef.tint.toString(16).padStart(6, '0')}`}
                    onChange={(e) => ed?.update(item.id, { c: e.target.value })}
                  />
                  {item.c && (
                    <button className="text-[11px] text-gray-400 underline" onClick={() => ed?.update(item.id, { c: undefined })}>
                      {L('สีตั้งต้น', 'default')}
                    </button>
                  )}
                </label>
              )}
              <div className="flex flex-wrap gap-1.5">
                <SmallBtn onClick={() => ed?.focus()} icon={<Crosshair className="h-3.5 w-3.5" />}>
                  {L('ซูมไปที่ชิ้น', 'Focus')}
                </SmallBtn>
                <SmallBtn onClick={() => ed?.duplicate(1)} icon={<Copy className="h-3.5 w-3.5" />}>
                  {L('ทำซ้ำ', 'Duplicate')}
                </SmallBtn>
                <SmallBtn danger onClick={() => ed?.remove()} icon={<Trash2 className="h-3.5 w-3.5" />}>
                  {L('ลบ', 'Delete')}
                </SmallBtn>
              </div>
              <div className="rounded-lg border border-gray-200 p-2 dark:border-gray-700">
                <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-gray-700 dark:text-gray-200">
                  <Rows3 className="h-4 w-4" />
                  {L('ทำซ้ำเป็นแถว', 'Repeat in a row')}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <label>
                    <span className="text-[10px] text-gray-400">{L('จำนวน', 'Count')}</span>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      className={field}
                      value={rowN}
                      onChange={(e) => setRowN(Math.max(1, Math.min(200, +e.target.value || 1)))}
                    />
                  </label>
                  <label>
                    <span className="text-[10px] text-gray-400">{L('ระยะห่าง ม. (0=อัตโนมัติ)', 'Spacing m (0=auto)')}</span>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      className={field}
                      value={rowStep}
                      onChange={(e) => setRowStep(Math.max(0, +e.target.value || 0))}
                    />
                  </label>
                </div>
                <button
                  className="mt-1.5 w-full rounded-md bg-gray-100 py-1.5 text-[11px] font-medium text-gray-700 hover:bg-gray-200 dark:bg-white/10 dark:text-gray-200"
                  onClick={() => ed?.duplicate(rowN, rowStep)}
                >
                  {L('สร้างแถวตามแกนหน้าของชิ้น', 'Repeat along the item’s front axis')}
                </button>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function ToolBtn({
  on,
  disabled,
  onClick,
  title,
  children,
}: {
  on?: boolean;
  disabled?: boolean;
  onClick: () => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <button type="button" title={title} disabled={disabled} onClick={onClick} className={`${tb} ${on ? tbOn : tbOff}`}>
      {children}
    </button>
  );
}
function SmallBtn({
  onClick,
  disabled,
  icon,
  danger,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  icon?: ReactNode;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium disabled:opacity-40 ${
        danger
          ? 'border-red-200 text-red-600 hover:bg-red-50 dark:border-red-500/40 dark:text-red-400 dark:hover:bg-red-500/10'
          : 'border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-white/5'
      }`}
    >
      {icon}
      {children}
    </button>
  );
}
function VecRow({ label, v, step, onSet }: { label: string; v: Vec3; step: number; onSet: (i: number, v: number) => void }) {
  return (
    <div>
      <span className="mb-1 block text-gray-500">{label}</span>
      <div className="grid grid-cols-3 gap-1">
        {(['x', 'y', 'z'] as const).map((ax, i) => (
          <label key={ax} className="relative">
            <span className="pointer-events-none absolute left-1.5 top-1.5 text-[10px] font-bold uppercase text-gray-400">{ax}</span>
            <input
              type="number"
              step={step}
              className={`${field} pl-4`}
              key={`${ax}${v[i]}`}
              defaultValue={v[i]}
              onBlur={(e) => +e.target.value !== v[i] && onSet(i, +e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
          </label>
        ))}
      </div>
    </div>
  );
}

/** กำหนดระบบ (ไอคอน) + ไอดีจุดของชิ้น */
function SystemTagBox({
  th,
  sys,
  pid,
  used,
  onSet,
}: {
  th: boolean;
  sys?: SystemKey;
  pid?: string;
  used: Set<string>;
  onSet: (patch: { sys?: SystemKey; pid?: string }) => void;
}) {
  const L = (a: string, b: string) => (th ? a : b);
  const [draft, setDraft] = useState(pid || '');
  useEffect(() => setDraft(pid || ''), [pid]);
  const v = draft.trim();
  const err = !v ? '' : !POINT_ID_RE.test(v) ? L('ใช้ได้เฉพาะ A–Z 0–9 - _ . (ไม่เกิน 40 ตัว)', 'Only A–Z 0–9 - _ . (max 40)') : used.has(v) ? L('ไอดีนี้ถูกใช้แล้ว', 'ID already used') : '';
  const def = sys ? SYSTEM_BY_KEY[sys] : undefined;
  const commit = () => {
    if (err || v === (pid || '')) return;
    onSet({ pid: v || undefined });
  };
  return (
    <div className="rounded-lg border border-gray-200 p-2 dark:border-gray-700">
      <div className="mb-1.5 font-semibold text-gray-700 dark:text-gray-200">{L('ระบบและไอดีจุด', 'System & point ID')}</div>
      <div className="mb-2 grid grid-cols-5 gap-1">
        {SYSTEMS.map((s) => (
          <button
            key={s.key}
            title={th ? s.th : s.en}
            onClick={() => {
              if (s.key === sys) return onSet({ sys: undefined });
              onSet(pid ? { sys: s.key } : { sys: s.key, pid: nextPointId(s.key, used) });
            }}
            className={`flex h-9 items-center justify-center rounded-md border-2 transition ${
              s.key === sys ? '' : 'border-transparent hover:bg-gray-50 dark:hover:bg-gray-800'
            }`}
            style={s.key === sys ? { borderColor: s.color, background: `${s.color}22` } : undefined}
          >
            <img src={iconDataUrl(s.icon)} alt="" className="h-8 w-8 object-contain" draggable={false} />
          </button>
        ))}
      </div>
      <div className="mb-1 text-[11px] text-gray-500">{def ? (th ? def.th : def.en) : L('ยังไม่กำหนดระบบ (ไม่แสดงสัญลักษณ์)', 'No system (no tag shown)')}</div>
      <label className="block">
        <span className="mb-1 block text-gray-500">{L('ไอดีจุด', 'Point ID')}</span>
        <input
          className={`h-8 w-full rounded-lg border bg-white px-2 font-mono text-xs text-gray-800 outline-none dark:bg-gray-900 dark:text-white ${
            err ? 'border-red-400' : 'border-gray-300 focus:border-brand-500 dark:border-gray-600'
          }`}
          placeholder={def ? `${def.prefix}-01` : 'PT-01'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </label>
      {err ? (
        <div className="mt-1 text-[11px] text-red-500">{err}</div>
      ) : (
        <div className="mt-1 text-[10px] text-gray-400">{L('ไอดีไม่ซ้ำกันทั้งผัง', 'Unique in the layout')}</div>
      )}
    </div>
  );
}

/** นำเข้าไฟล์ .glb เข้าคลังโมเดล (เก็บที่ server ใช้ได้ทุกเครื่อง) */
function ImportModelDialog({ th, onClose }: { th: boolean; onClose: () => void }) {
  const L = (a: string, b: string) => (th ? a : b);
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [sys, setSys] = useState<SystemKey | ''>('');
  const [scale, setScale] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fieldCls = 'h-8 w-full rounded-lg border border-gray-300 bg-white px-2 text-xs text-gray-800 outline-none focus:border-brand-500 dark:border-gray-600 dark:bg-gray-900 dark:text-white';
  const submit = async () => {
    if (!file || !name.trim()) return;
    setBusy(true);
    setErr('');
    try {
      await uploadModel(file, { name: name.trim(), nameEn: nameEn.trim(), sys: sys || undefined, scale });
      onClose();
    } catch (e) {
      const st = (e as { response?: { status?: number } })?.response?.status;
      setErr(
        st === 403
          ? L('ไม่มีสิทธิ์นำเข้าโมเดล', 'No permission to import models')
          : st === 413
            ? L('ไฟล์ใหญ่เกิน 40 MB', 'File larger than 40 MB')
            : st === 400
              ? L('ไฟล์ไม่ใช่ .glb ที่ถูกต้อง', 'Not a valid .glb file')
              : L('นำเข้าไม่สำเร็จ', 'Import failed'),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="w-full max-w-sm rounded-xl bg-white p-4 text-xs shadow-xl dark:bg-gray-900">
        <div className="mb-3 flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white">
          <Upload className="h-4 w-4 text-brand-500" /> {L('นำเข้าโมเดล 3 มิติ', 'Import 3D model')}
        </div>
        <label className="mb-2 block">
          <span className="mb-1 block text-gray-500">{L('ไฟล์ .glb (ไม่เกิน 40 MB)', '.glb file (max 40 MB)')}</span>
          <input
            type="file"
            accept=".glb,model/gltf-binary"
            className="block w-full text-xs text-gray-600 file:mr-2 file:rounded-md file:border-0 file:bg-gray-100 file:px-2 file:py-1 dark:text-gray-300 dark:file:bg-white/10"
            onChange={(e) => {
              const f = e.target.files?.[0] || null;
              setFile(f);
              if (f && !name) setName(f.name.replace(/\.glb$/i, ''));
            }}
          />
        </label>
        <label className="mb-2 block">
          <span className="mb-1 block text-gray-500">{L('ชื่อ (ไทย)', 'Name (Thai)')}</span>
          <input className={fieldCls} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="mb-2 block">
          <span className="mb-1 block text-gray-500">{L('ชื่อ (อังกฤษ)', 'Name (English)')}</span>
          <input className={fieldCls} value={nameEn} maxLength={60} onChange={(e) => setNameEn(e.target.value)} />
        </label>
        <div className="mb-2 grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-1 block text-gray-500">{L('ระบบ', 'System')}</span>
            <select className={fieldCls} value={sys} onChange={(e) => setSys(e.target.value as SystemKey | '')}>
              <option value="">{L('— ไม่กำหนด —', '— none —')}</option>
              {SYSTEMS.map((s) => (
                <option key={s.key} value={s.key}>
                  {th ? s.th : s.en}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-gray-500">{L('ย่อ/ขยาย (1 = เมตร)', 'Scale (1 = metres)')}</span>
            <input type="number" min={0.001} step={0.1} className={fieldCls} value={scale} onChange={(e) => setScale(Math.max(0.001, +e.target.value || 1))} />
          </label>
        </div>
        <p className="mb-3 text-[10px] text-gray-400">
          {L('ไฟล์ส่งออกจาก Blender / SketchUp ฯลฯ เป็น .glb ; ถ้าโมเดลเป็นหน่วยเซนติเมตรให้ใส่ 0.01', 'Export from Blender / SketchUp etc. as .glb; use 0.01 if the model is in centimetres')}
        </p>
        {err && <div className="mb-2 text-red-500">{err}</div>}
        <div className="flex justify-end gap-2">
          <button className="h-8 rounded-lg border border-gray-300 px-3 text-gray-600 dark:border-gray-600 dark:text-gray-300" disabled={busy} onClick={onClose}>
            {L('ยกเลิก', 'Cancel')}
          </button>
          <button className="h-8 rounded-lg bg-brand-500 px-3 font-medium text-white disabled:opacity-40" disabled={busy || !file || !name.trim()} onClick={submit}>
            {busy ? L('กำลังนำเข้า…', 'Importing…') : L('นำเข้า', 'Import')}
          </button>
        </div>
      </div>
    </div>
  );
}
