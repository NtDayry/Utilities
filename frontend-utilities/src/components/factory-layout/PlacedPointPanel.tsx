/**
 * ค่าสดในเครื่องมือจัดวาง (/factory-layout/placement)
 *   PlacementLive   ส่งค่า/alarm ของทุกจุด (จุดเดิม + ชิ้นที่วาง) เข้าฉาก แบบเดียวกับหน้าแผนผัง
 *   DataSourceBox   เลือกแหล่งข้อมูล ค่าหลัก และค่าที่แสดงในกล่องข้อมูลของชิ้นที่เลือก
 * แยกเป็น component ของตัวเอง เพราะค่าสดเปลี่ยนทุก ~1 วินาที (ไม่ให้ทั้งหน้าวาดใหม่ตาม)
 */
import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Link2, Search, Unlink } from 'lucide-react';
import { create } from 'zustand';
import type { FactorySceneApi } from '@/lib/factoryScene3d';
import { useFactoryPointViews } from '@/hooks/useFactoryPointViews';
import { defaultMetric, DOMAIN_OF_SYSTEM, placedKey, SOURCE_DOMAINS, type PlacedPoint, type SourceOption } from '@/lib/placedPoints';
import { MAX_SOURCE_FIELDS, type ItemSource, type LayoutItem } from '@/lib/scene3d/sceneLayout';

const usePlacedData = create<{ placed: PlacedPoint[]; sources: SourceOption[] }>()(() => ({ placed: [], sources: [] }));

export function PlacementLive({ scene }: { scene: FactorySceneApi }) {
  const { meters, placed, sources, offKeys, offSig, pushAll, settingsKey } = useFactoryPointViews();
  const sent = useRef(new Map<string, string>());
  const pushRef = useRef(pushAll);
  pushRef.current = pushAll;
  const offRef = useRef(offKeys);
  offRef.current = offKeys;
  useEffect(() => {
    pushRef.current(scene, sent.current);
  }, [scene, meters, placed, settingsKey]);
  useEffect(() => scene.setHiddenIcons(offRef.current), [scene, offSig]);
  useEffect(() => usePlacedData.setState({ placed, sources }), [placed, sources]);
  return null;
}

const selectCls =
  'h-8 w-full rounded-lg border border-gray-300 bg-white px-2 text-xs text-gray-800 outline-none focus:border-brand-500 dark:border-gray-600 dark:bg-gray-900 dark:text-white';
const AL_TEXT = { critical: 'text-red-600 dark:text-red-400', warning: 'text-amber-600 dark:text-amber-400', info: 'text-sky-600 dark:text-sky-400' };

export function DataSourceBox({ th, item, onSet }: { th: boolean; item: LayoutItem; onSet: (src: ItemSource | undefined) => void }) {
  const L = (a: string, b: string) => (th ? a : b);
  const sources = usePlacedData((s) => s.sources);
  const point = usePlacedData((s) => s.placed.find((p) => p.key === placedKey(item.id)));
  const [q, setQ] = useState('');
  const src = item.src;
  const source = src && sources.find((s) => s.d === src.d && s.id === src.id);
  const first = item.sys && DOMAIN_OF_SYSTEM[item.sys];
  const groups = [...SOURCE_DOMAINS].sort((a, b) => Number(b.id === first) - Number(a.id === first));
  const name = (x: { th: string; en: string }) => (th ? x.th : x.en);
  const metrics = source?.metrics ?? [];
  const shown = metrics.filter((m) => m.metric !== src?.m && (!q || `${m.th} ${m.en} ${m.metric}`.toLowerCase().includes(q.toLowerCase())));
  const fields = src?.f ?? [];
  const pick = (v: string) => {
    if (!v) return onSet(undefined);
    const i = v.indexOf('|');
    const s = sources.find((x) => x.d === v.slice(0, i) && x.id === v.slice(i + 1));
    const m = s && defaultMetric(s);
    if (s && m) onSet({ d: s.d, id: s.id, m });
  };
  const toggle = (m: string) => {
    if (!src) return;
    const f = fields.includes(m) ? fields.filter((x) => x !== m) : [...fields, m];
    onSet({ ...src, f: f.length ? f : undefined });
  };
  return (
    <div className="rounded-lg border border-gray-200 p-2 dark:border-gray-700">
      <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-gray-700 dark:text-gray-200">
        <Link2 className="h-4 w-4" /> {L('ข้อมูลสดของจุด', 'Live data')}
      </div>
      <label className="block">
        <span className="mb-1 block text-gray-500">{L('แหล่งข้อมูล', 'Data source')}</span>
        <select className={selectCls} value={src ? `${src.d}|${src.id}` : ''} onChange={(e) => pick(e.target.value)}>
          <option value="">{L('— ยังไม่เชื่อม (แสดงไอดีจุด) —', '— not linked (shows point ID) —')}</option>
          {src && !source && <option value={`${src.d}|${src.id}`}>{src.id}</option>}
          {groups.map((g) => {
            const list = sources.filter((s) => s.d === g.id);
            return list.length ? (
              <optgroup key={g.id} label={name(g)}>
                {list.map((s) => (
                  <option key={s.id} value={`${s.d}|${s.id}`} disabled={!s.metrics.length}>
                    {name(s)}
                  </option>
                ))}
              </optgroup>
            ) : null;
          })}
        </select>
      </label>
      {src && !source && (
        <div className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">{L('ไม่พบแหล่งข้อมูลนี้ในระบบ', 'This data source was not found')}</div>
      )}
      {src && source && (
        <>
          <label className="mt-2 block">
            <span className="mb-1 block text-gray-500">{L('ค่าหลัก (แสดงบนป้าย)', 'Main value (on the tag)')}</span>
            <select className={selectCls} value={src.m} onChange={(e) => onSet({ ...src, m: e.target.value })}>
              {!metrics.some((m) => m.metric === src.m) && <option value={src.m}>{src.m}</option>}
              {metrics.map((m) => (
                <option key={m.metric} value={m.metric}>
                  {name(m)}
                  {m.u && !name(m).includes(`(${m.u})`) && ` (${m.u})`}
                </option>
              ))}
            </select>
          </label>
          {point && (
            <div className="mt-1.5 flex items-baseline gap-1.5 font-mono">
              <span className={`text-base font-bold tabular-nums ${point.view.al ? AL_TEXT[point.view.sev] : 'text-gray-900 dark:text-white'}`}>{point.view.text}</span>
              <span className="text-[11px] text-gray-500">{point.view.unit}</span>
              {point.view.al && <span className={`text-[10px] font-bold ${AL_TEXT[point.view.sev]}`}>ALARM</span>}
              {point.live.stale && <span className="text-[10px] text-gray-400">{L('ข้อมูลเก่า', 'stale')}</span>}
            </div>
          )}
          <div className="mt-2 flex items-center justify-between text-gray-500">
            <span>{L('ค่าอื่นในกล่องข้อมูล', 'Other values in the info box')}</span>
            <span className="text-[10px] tabular-nums">
              {fields.length}/{MAX_SOURCE_FIELDS}
            </span>
          </div>
          {metrics.length > 12 && (
            <div className="relative mt-1">
              <Search className="absolute left-2 top-2 h-4 w-4 text-gray-400" />
              <input className={`${selectCls} pl-7`} placeholder={L('ค้นหาค่า', 'Search values')} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          )}
          <div className="mt-1 max-h-40 overflow-y-auto">
            {shown.map((m) => {
              const on = fields.includes(m.metric);
              return (
                <label key={m.metric} className="flex items-center gap-1.5 py-0.5 text-[11px] text-gray-600 dark:text-gray-300">
                  <input type="checkbox" checked={on} disabled={!on && fields.length >= MAX_SOURCE_FIELDS} onChange={() => toggle(m.metric)} />
                  <span className="min-w-0 flex-1 truncate">{name(m)}</span>
                  <span className="text-[10px] text-gray-400">{m.u}</span>
                </label>
              );
            })}
          </div>
          <label className="mt-2 flex items-center gap-2">
            <input type="checkbox" checked={src.al !== false} onChange={(e) => onSet({ ...src, al: e.target.checked ? undefined : false })} />
            <span className="text-gray-600 dark:text-gray-300">{L('แสดง alarm ของจุดนี้', 'Show alarms of this point')}</span>
          </label>
          <div className="mt-2 flex flex-wrap gap-3 text-[11px]">
            <a href={source.path} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-500 hover:underline">
              <ExternalLink className="h-3.5 w-3.5" /> {L('เปิดหน้ารายละเอียด', 'Open details')}
            </a>
            <button type="button" className="inline-flex items-center gap-1 text-gray-500 hover:underline" onClick={() => onSet(undefined)}>
              <Unlink className="h-3.5 w-3.5" /> {L('ยกเลิกการเชื่อม', 'Unlink')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
