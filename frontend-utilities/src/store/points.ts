import { create } from 'zustand';
import { createAuditLog } from '@/api';
import { BROKER_PASSWORD_MASK, deletePoint, getPoints, putPoint, restoreBuiltinPoints } from '@/api/utilities/utilitiesApi';
import { useAuthStore } from '@/store/auth';
import type { PointConfig, PointDomain } from '@/types/point.types';

/**
 * จุดวัดไฟฟ้า / หน่วยบำบัดน้ำเสีย (บันทึกในฐานข้อมูล) — โหลดครั้งเดียวต่อ domain, บันทึกที่ backend ก่อนแล้วจึงอัปเดตหน้าจอ
 * ทุกการเพิ่ม/แก้/ลบ ส่งเข้า Audit Log (entity: electrical_point / wastewater_unit) ไม่รวมรหัสผ่าน broker
 */
interface DomainState {
  loaded: boolean;
  loading: boolean;
  error: string | null;
  points: PointConfig[];
}
interface PointsStore {
  domains: Record<PointDomain, DomainState>;
  load: (domain: PointDomain, force?: boolean) => Promise<void>;
  save: (domain: PointDomain, point: PointConfig) => Promise<PointConfig>;
  remove: (domain: PointDomain, id: string) => Promise<void>;
  /** สร้างจุดตั้งต้นตามแผนผังโรงงานที่ยังไม่มี — คืน id ที่เพิ่ม */
  restoreBuiltins: (domain: PointDomain) => Promise<string[]>;
}

const EMPTY: DomainState = { loaded: false, loading: false, error: null, points: [] };
const ENTITY: Record<PointDomain, string> = { electrical: 'electrical_point', wastewater: 'wastewater_unit', boiler: 'boiler_unit', solar: 'solar_unit', chiller: 'chiller_unit' };
const emptyDomains = (): Record<PointDomain, DomainState> => ({ electrical: EMPTY, wastewater: EMPTY, boiler: EMPTY, solar: EMPTY, chiller: EMPTY });
const forAudit = (p: PointConfig | undefined) =>
  p && p.broker ? { ...p, broker: { ...p.broker, password: p.broker.password ? BROKER_PASSWORD_MASK : '' } } : p;
const inflight: Partial<Record<PointDomain, Promise<void>>> = {};

export const usePointsStore = create<PointsStore>()((set, get) => {
  const patch = (domain: PointDomain, fn: (d: DomainState) => Partial<DomainState>) =>
    set((st) => ({ domains: { ...st.domains, [domain]: { ...st.domains[domain], ...fn(st.domains[domain]) } } }));

  return {
    domains: emptyDomains(),

    load: async (domain, force = false) => {
      if (get().domains[domain].loaded && !force) return;
      if (inflight[domain]) return inflight[domain];
      patch(domain, () => ({ loading: true }));
      inflight[domain] = (async () => {
        try {
          const points = await getPoints(domain);
          patch(domain, () => ({ loaded: true, loading: false, error: null, points }));
        } catch (err) {
          patch(domain, () => ({ loading: false, error: err instanceof Error ? err.message : 'load_failed' }));
          throw err;
        } finally {
          delete inflight[domain];
        }
      })();
      return inflight[domain];
    },

    save: async (domain, point) => {
      const before = get().domains[domain].points.find((p) => p.id === point.id);
      const saved = await putPoint(domain, point);
      patch(domain, (d) => ({ points: d.points.some((p) => p.id === saved.id) ? d.points.map((p) => (p.id === saved.id ? saved : p)) : [...d.points, saved] }));
      void createAuditLog({
        action: `${before ? 'update' : 'create'}_${ENTITY[domain]}`,
        entity: ENTITY[domain],
        entity_id: saved.id,
        old_data: forAudit(before),
        new_data: forAudit(saved),
      });
      return saved;
    },

    remove: async (domain, id) => {
      const before = get().domains[domain].points.find((p) => p.id === id);
      if (!before) return;
      await deletePoint(domain, id);
      patch(domain, (d) => ({ points: d.points.filter((p) => p.id !== id) }));
      void createAuditLog({ action: `delete_${ENTITY[domain]}`, entity: ENTITY[domain], entity_id: id, old_data: forAudit(before) });
    },

    restoreBuiltins: async (domain) => {
      const { added, points } = await restoreBuiltinPoints(domain);
      patch(domain, () => ({ loaded: true, error: null, points }));
      if (added.length) void createAuditLog({ action: `restore_${ENTITY[domain]}s`, entity: ENTITY[domain], entity_id: added.join(','), new_data: { added } });
      return added;
    },
  };
});

// ออกจากระบบ / เปลี่ยนผู้ใช้ → ล้างรายการ
useAuthStore.subscribe((s, prev) => {
  if (s.username !== prev.username) usePointsStore.setState({ domains: emptyDomains() });
});
