/**
 * การตั้งค่าส่วนกลางที่เดิมเก็บใน localStorage ของแต่ละเบราว์เซอร์ → backend (/api/utilities/settings)
 *   'factory-sensors'   : store/factorySensorSettings.ts (เซ็นเซอร์ / alarm บนแผนผังโรงงาน)
 *   'pump-station-tank' : lib/tankCalculations.ts (ขนาดบ่อประปาหลัก)
 *
 * - หลัง login: โหลดค่าจาก backend มาใช้ (localStorage เป็นแค่สำเนาไว้แสดงผลเร็ว)
 * - backend ยังไม่มีค่า แต่เบราว์เซอร์ของ admin มีค่าเดิม → ย้ายขึ้น backend ครั้งเดียว
 * - admin แก้การตั้งค่าแผนผังโรงงาน → ส่งขึ้น backend อัตโนมัติ (หน่วง 0.6 วินาที รวมการคลิกต่อเนื่อง)
 */
import { create } from 'zustand';
import { getMySettings, getSharedSettings, putMySetting, putSharedSetting } from '@/api/utilities/utilitiesApi';
import { cleanSceneView, FACTORY_SETTINGS_STORAGE_KEY, pickFactorySettings, useFactorySensorSettings } from '@/store/factorySensorSettings';
import { canNow } from '@/hooks/usePermission';
import { applyTankConfig, hasLocalTankConfig, loadTankConfig, parseTankConfig } from '@/lib/tankCalculations';
import { useAuthStore } from '@/store/auth';
import { applyTransformerSizes } from '@/lib/electricalPoints';
import { applyAlarmDisplay } from '@/lib/alarmDisplay';

interface SharedSettingsStatus {
  /** บันทึกการตั้งค่าแผนผังโรงงานขึ้น backend ไม่สำเร็จ (null = ปกติ) */
  saveError: string | null;
  /** โหลดค่าจากฐานข้อมูลแล้ว — ก่อนหน้านี้หน้าตั้งค่าห้ามแก้ (กันค่าเก่าในเบราว์เซอร์ทับค่าในฐานข้อมูล) */
  synced: boolean;
  /** โหลดจากฐานข้อมูลไม่สำเร็จ */
  loadError: boolean;
  /** มีการแก้ไขที่ยังไม่ได้บันทึกลงฐานข้อมูล / กำลังบันทึก */
  saving: boolean;
  /** เวลาที่บันทึกลงฐานข้อมูลสำเร็จล่าสุด (ms) */
  savedAt: number | null;
}
export const useSharedSettingsStatus = create<SharedSettingsStatus>()(() => ({ saveError: null, synced: false, loadError: false, saving: false, savedAt: null }));

let syncedFor: string | null = null;
let applyingRemote = false;
let pushTimer: ReturnType<typeof setTimeout> | null = null;

// สิทธิ์บันทึกลงฐานข้อมูล (ตรงกับ backend settings.py EDIT_PERMS)
const canFactory = () => canNow('factory_layout:settings');
const canTank = () => canNow('water:settings');

/** โหลดการตั้งค่าส่วนกลางจาก backend (เรียกหลัง login — ซ้ำได้ ทำจริงครั้งเดียวต่อผู้ใช้) */
export async function syncSharedSettings(): Promise<void> {
  void syncSceneView();
  const username = useAuthStore.getState().username;
  if (!username || syncedFor === username) return;
  syncedFor = username;
  let remote: Awaited<ReturnType<typeof getSharedSettings>>;
  try {
    remote = await getSharedSettings();
  } catch (err) {
    syncedFor = null; // ลองใหม่ครั้งหน้า
    useSharedSettingsStatus.setState({ loadError: true });
    console.warn('[shared-settings] load failed — using values cached in this browser:', err);
    return;
  }

  // ---- แผนผังโรงงาน ----
  const factory = remote['factory-sensors'];
  if (factory && typeof factory === 'object') {
    applyingRemote = true;
    useFactorySensorSettings.setState(pickFactorySettings(factory));
    applyingRemote = false;
  } else if (canFactory() && localStorage.getItem(FACTORY_SETTINGS_STORAGE_KEY)) {
    await putSharedSetting('factory-sensors', pickFactorySettings(useFactorySensorSettings.getState())).catch((e) =>
      console.warn('[shared-settings] migrate factory-sensors failed:', e),
    );
  }

  // ---- ขนาดบ่อประปาหลัก ----
  const tank = remote['pump-station-tank'];
  if (tank && typeof tank === 'object') applyTankConfig(parseTankConfig(tank));
  else if (canTank() && hasLocalTankConfig()) {
    await putSharedSetting('pump-station-tank', loadTankConfig()).catch((e) => console.warn('[shared-settings] migrate pump-station-tank failed:', e));
  }
  // ---- การแจ้งเตือนบนหน้าจอแยกความรุนแรง (กระดิ่ง / เสียง / ผัง 3D) ----
  const alarmDisplay = remote['alarm-display'];
  if (alarmDisplay && typeof alarmDisplay === 'object') applyAlarmDisplay(alarmDisplay);
  useSharedSettingsStatus.setState({ synced: true, loadError: false });
}

/** โหลดจากฐานข้อมูลใหม่ (ปุ่ม "ลองใหม่" เมื่อโหลดไม่สำเร็จ) */
export function retrySharedSettings(): Promise<void> {
  syncedFor = null;
  useSharedSettingsStatus.setState({ loadError: false });
  return syncSharedSettings();
}

async function pushFactorySettings(): Promise<void> {
  try {
    await putSharedSetting('factory-sensors', pickFactorySettings(useFactorySensorSettings.getState()));
    useSharedSettingsStatus.setState({ saveError: null, saving: false, savedAt: Date.now() });
  } catch (e) {
    const err = e as { response?: { status?: number } };
    console.error('[shared-settings] save factory-sensors failed:', e);
    useSharedSettingsStatus.setState({ saving: false, saveError: err?.response?.status === 403 ? 'forbidden' : 'failed' });
  }
}

/** บันทึกที่ค้างอยู่ทันที (ออกจากหน้าตั้งค่า) */
export function flushSharedSettings(): void {
  if (!pushTimer) return;
  clearTimeout(pushTimer);
  pushTimer = null;
  void pushFactorySettings();
}

// admin เปลี่ยนการตั้งค่าแผนผังโรงงาน → บันทึกลงฐานข้อมูล (ผ่าน backend)
// ยังไม่ได้โหลดค่าจากฐานข้อมูล → ไม่ส่ง (กันค่าเก่าที่ค้างในเบราว์เซอร์ทับค่าในฐานข้อมูล)
useFactorySensorSettings.subscribe((state, prev) => {
  if (applyingRemote || !canFactory() || !useSharedSettingsStatus.getState().synced) return;
  const next = pickFactorySettings(state);
  if (JSON.stringify(next) === JSON.stringify(pickFactorySettings(prev))) return;
  useSharedSettingsStatus.setState({ saving: true });
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void pushFactorySettings();
  }, 500);
});

// ขนาดหม้อแปลงที่กำหนดเอง → ใช้กับข้อมูลจุดวัดไฟฟ้าทันที (ทั้งค่าที่โหลดจากฐานข้อมูล และที่ admin แก้)
applyTransformerSizes(useFactorySensorSettings.getState().trKva);
useFactorySensorSettings.subscribe((s, prev) => {
  if (s.trKva !== prev.trKva) applyTransformerSizes(s.trKva);
});

// ---- การตั้งค่าส่วนตัว: มุมมองฉาก 3 มิติ (ภูมิทัศน์ / แสงอาทิตย์ / ความเร็วหมุน) แยกตามผู้ใช้ ----
// เก็บในฐานข้อมูลตามผู้ใช้ (/settings/me/scene-view) + สำเนาใน localStorage ต่อผู้ใช้ (เปิดหน้าแล้วได้ค่าทันที ไม่ต้องสร้างฉากซ้ำ)
const sceneCacheKey = (u: string) => `factory-scene-view:${u}`;
let sceneFor: string | null = null;
let sceneApplying = false;
let sceneTimer: ReturnType<typeof setTimeout> | null = null;
function applySceneView(v: unknown): void {
  sceneApplying = true;
  useFactorySensorSettings.setState({ scene: cleanSceneView(v) });
  sceneApplying = false;
}
function cachedSceneView(u: string | null): unknown {
  if (!u) return null;
  try {
    const c = localStorage.getItem(sceneCacheKey(u));
    return c ? JSON.parse(c) : null;
  } catch {
    return null;
  }
}
async function syncSceneView(): Promise<void> {
  const u = useAuthStore.getState().username;
  if (!u || sceneFor === u) return;
  sceneFor = u;
  try {
    const remote = (await getMySettings())['scene-view'];
    if (useAuthStore.getState().username !== u) return;
    if (remote && typeof remote === 'object') {
      applySceneView(remote);
      localStorage.setItem(sceneCacheKey(u), JSON.stringify(useFactorySensorSettings.getState().scene));
    }
  } catch (err) {
    sceneFor = null; // ลองใหม่ครั้งหน้า
    console.warn('[scene-view] load failed — using values cached in this browser:', err);
  }
}
applySceneView(cachedSceneView(useAuthStore.getState().username)); // เปิดแอป: ใช้สำเนาของผู้ใช้คนนี้ก่อน
// ผู้ใช้ปรับมุมมองฉาก → บันทึกของตัวเอง (ไม่ต้องมีสิทธิ์ admin)
useFactorySensorSettings.subscribe((s, prev) => {
  if (sceneApplying || s.scene === prev.scene) return;
  const u = useAuthStore.getState().username;
  if (!u) return;
  localStorage.setItem(sceneCacheKey(u), JSON.stringify(s.scene));
  if (sceneTimer) clearTimeout(sceneTimer);
  sceneTimer = setTimeout(() => {
    sceneTimer = null;
    putMySetting('scene-view', useFactorySensorSettings.getState().scene).catch((e) => console.warn('[scene-view] save failed:', e));
  }, 500);
});

// เปลี่ยนผู้ใช้ → โหลดใหม่ตามสิทธิ์ของผู้ใช้คนใหม่
useAuthStore.subscribe((s, prev) => {
  if (s.username !== prev.username) {
    if (sceneTimer) {
      clearTimeout(sceneTimer); // ค่าที่ค้างของผู้ใช้คนก่อน — สำเนาใน localStorage มีแล้ว
      sceneTimer = null;
    }
    sceneFor = null;
    applySceneView(cachedSceneView(s.username)); // ผู้ใช้คนใหม่: สำเนาของตัวเอง / ค่าตั้งต้น
    void syncSceneView();
    syncedFor = null;
    useSharedSettingsStatus.setState({ synced: false, saveError: null, loadError: false, saving: false, savedAt: null });
  }
});
