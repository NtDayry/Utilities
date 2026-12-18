import { useMemo } from 'react';
import { useFactoryLiveCtx } from '@/lib/factoryLive';
import { ALL_METER_KEYS, detailRows, pointView, pushView, type MeterSink } from '@/lib/factoryPointViews';
import { hiddenOf, primaryOf, type MeterKey } from '@/lib/factorySensors';
import { placedPoints, placedSources } from '@/lib/placedPoints';
import { useSceneLayout } from '@/lib/scene3d/sceneLayout';
import { useFactorySensorSettings } from '@/store/factorySensorSettings';

/** ค่าสดของจุดเดิม + ชิ้นที่วางเอง ตามการตั้งค่าแผนผัง (ซ่อนช่อง / ค่าหลัก / ปิด alarm / ปิดจุด) */
export function useFactoryPointViews() {
  const disabled = useFactorySensorSettings((s) => s.disabled);
  const hiddenFields = useFactorySensorSettings((s) => s.hiddenFields);
  const alarmsOn = useFactorySensorSettings((s) => s.alarms);
  const alarmOff = useFactorySensorSettings((s) => s.alarmOff);
  const customFieldNames = useFactorySensorSettings((s) => s.fieldNames);
  const extraFields = useFactorySensorSettings((s) => s.extraFields);
  const removedFields = useFactorySensorSettings((s) => s.removedFields);
  const mainField = useFactorySensorSettings((s) => s.mainField);
  const { meters, ctx } = useFactoryLiveCtx();
  const items = useSceneLayout((s) => s.layout.items);
  const sources = useMemo(() => placedSources(ctx), [ctx]);
  const placed = useMemo(() => placedPoints(items, sources, ctx, alarmsOn), [items, sources, ctx, alarmsOn]);
  const showAlarm = (k: MeterKey) => alarmsOn && !alarmOff.includes(primaryOf(k)); // หน้าตั้งค่า: สวิตช์ alarm รวม + รายจุด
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
  const offKeys = ALL_METER_KEYS.filter((k) => disabled.includes(primaryOf(k))); // key ที่ปิด (รวม key ย่อยของแถวเดียวกัน)
  /** ส่งค่าของทุกจุดเข้าฉาก (เฉพาะจุดที่ค่าเปลี่ยนจาก sent) */
  const pushAll = (scene: MeterSink, sent: Map<string, string>) => {
    for (const k of ALL_METER_KEYS) pushView(scene, k, viewOf(k), sent);
    for (const p of placed) pushView(scene, p.key, p.view, sent);
  };
  // อ้างอิงเปลี่ยนเมื่อการตั้งค่าที่มีผลกับค่าบนผังเปลี่ยน (ใช้เป็น dependency ของ effect)
  const settingsKey = useMemo(
    () => ({ alarmsOn, alarmOff, mainField, hiddenFields, extraFields, removedFields, customFieldNames }),
    [alarmsOn, alarmOff, mainField, hiddenFields, extraFields, removedFields, customFieldNames],
  );
  return { meters, placed, sources, rowsOf, mainRowOf, viewOf, showAlarm, offKeys, offSig: offKeys.join(','), pushAll, settingsKey };
}
