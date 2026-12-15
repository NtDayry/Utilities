/**
 * ช่องทาง MQTT ผ่าน backend: WebSocket /ws/utilities/mqtt (login ด้วย cookie เดียวกับ API)
 *
 * - เบราว์เซอร์ไม่ต่อ broker เอง และไม่มีรหัสผ่าน broker อยู่ในไฟล์ JS
 * - การส่งคำสั่ง (<topic>/set) ตรวจสิทธิ์ admin ที่ backend
 * - การเชื่อมต่อเดียวใช้ร่วมกันทุกหน้า: เปิดเมื่อมีผู้ฟังคนแรก ปิดเมื่อไม่มีผู้ฟัง, หลุดแล้วต่อใหม่เอง + subscribe ซ้ำ
 *
 * systemId: ใช้ broker ที่บันทึกไว้ของระบบนั้น (ระบบที่กำหนด broker เอง) ; ไม่ระบุ = broker พื้นฐานของเซิร์ฟเวอร์
 *
 * ค่าล่าสุดของจุดวัด (watchPoints): backend ส่ง snapshot ทั้ง domain ตอนเริ่มฟัง/ต่อใหม่ แล้วส่งเฉพาะจุดที่เปลี่ยน (รวมทุก 1 วินาที)
 * heartbeat: ส่ง ping ทุก 20 วินาที — ไม่ได้รับอะไรเลยเกิน 45 วินาที = การเชื่อมต่อตายเงียบ → ตัดแล้วต่อใหม่
 */
import type { UtilityAlarmEvent } from '@/lib/utilityAlarms/types';
import { refreshSession } from '@/api/connection/http';
import { isServerUnavailable } from '@/lib/connectionHealth';
import { useAuthStore } from '@/store/auth';
import type { PointLatest } from '@/types/point.types';

export interface BridgeMessage {
  topic: string;
  systemId: string | null;
  data: Record<string, unknown>;
  /** เวลาที่ได้รับ (ms ตามนาฬิกาของเบราว์เซอร์) */
  at: number;
}
/** null = ยังไม่รู้ (กำลังต่อ) ; true/false = backend ต่อ broker ได้ / ไม่ได้ */
export type BridgeStatus = { ws: 'connecting' | 'open' | 'closed'; broker: boolean | null; error: string | null };
export interface BridgeAlarm {
  action: 'raised' | 'cleared' | 'acknowledged';
  event: UtilityAlarmEvent;
}

type MsgFn = (m: BridgeMessage) => void;

/** สถานะการเชื่อมต่อโดยรวม (ใช้กับตัวเฝ้าการเชื่อมต่อ / ตัดสินใจว่าจะ poll สำรองหรือไม่) */
export interface BridgeHealth {
  ws: BridgeStatus['ws'];
  /** เวลาที่เข้าสถานะปัจจุบัน (ms) */
  since: number;
  /** มีหน้าเว็บที่ต้องใช้การเชื่อมต่ออยู่หรือไม่ (ไม่มี = ปิดไว้ตามปกติ ไม่ใช่ปัญหา) */
  wanted: boolean;
  /** เวลาที่ได้รับข้อความล่าสุดจาก backend (ms) ; null = ยังไม่เคย */
  lastRxAt: number | null;
}
export type PointsDomain = 'water' | 'electrical' | 'wastewater' | 'boiler' | 'solar' | 'chiller';
export type PointsMap = Record<string, PointLatest>;
type PointsFn = (items: PointsMap) => void;

/** ข้อความจาก backend (ws.py) */
interface ServerMsg {
  type?: string;
  topic?: string;
  systemId?: string | null;
  data?: Record<string, unknown>;
  ageMs?: number;
  connected?: boolean;
  isAdmin?: boolean;
  id?: string;
  ok?: boolean;
  error?: string;
  action?: BridgeAlarm['action'];
  event?: UtilityAlarmEvent;
  domain?: PointsDomain;
  items?: PointsMap;
  reset?: boolean;
}
type StatusFn = (s: BridgeStatus) => void;

interface Sub {
  topic: string;
  systemId: string | null;
  onMsg: Set<MsgFn>;
  onStatus: Set<StatusFn>;
  status: BridgeStatus;
  last: BridgeMessage | null;
}

const PATH = '/ws/utilities/mqtt';
const PUBLISH_TIMEOUT_MS = 8_000;
const CLOSE_DELAY_MS = 3_000;
const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 15_000;
const PING_EVERY_MS = 20_000;
/** ไม่ได้รับข้อความใดๆ (รวม pong) นานเกินนี้ = การเชื่อมต่อตายเงียบ (เช่น เครือข่ายหลุดโดยไม่มีสัญญาณปิด) */
const DEAD_AFTER_MS = 45_000;
/**
 * ต่ออายุ session ล่วงหน้าระหว่างที่ WebSocket เปิดอยู่ — WebSocket ใช้ cookie access_token ตอน handshake
 * ซึ่งหมดอายุทุก ACCESS_TOKEN_EXPIRE_MINUTES (60 นาที) ; ต้องน้อยกว่าค่านั้น ไม่งั้นต่อใหม่หลังหลุดจะถูกปฏิเสธ
 */
const AUTH_REFRESH_EVERY_MS = 40 * 60_000;
/** handshake ล้มซ้ำๆ (เช่น เซิร์ฟเวอร์ล่ม) ไม่ต้องเรียก /auth/refresh ถี่กว่านี้ */
const AUTH_RETRY_GAP_MS = 30_000;

const subKey = (topic: string, systemId: string | null) => `${systemId ?? ''}\n${topic}`;

class BackendBridge {
  private ws: WebSocket | null = null;
  private wsState: BridgeStatus['ws'] = 'closed';
  private subs = new Map<string, Sub>();
  private alarmFns = new Set<(a: BridgeAlarm) => void>();
  private acks = new Map<string, { resolve: (err?: string) => void; timer: ReturnType<typeof setTimeout> }>();
  private retryMs = RETRY_MIN_MS;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private lastError: string | null = null;
  private stateSince = Date.now();
  private lastRxAt: number | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private authTimer: ReturnType<typeof setInterval> | null = null;
  private lastAuthRefreshAt = 0;
  private authRefreshing = false;
  private connFns = new Set<(h: BridgeHealth) => void>();
  private pointFns = new Map<PointsDomain, Set<PointsFn>>();
  /** ค่าล่าสุดของแต่ละ domain (หน้าที่เปิดทีหลังได้ค่าทันที) — ล้างเมื่อการเชื่อมต่อหลุด รอ snapshot ใหม่ */
  private pointsCache = new Map<PointsDomain, PointsMap>();
  /** ได้จากข้อความ hello ของ backend */
  isAdmin = false;

  // ------------------------------------------------------------ public
  subscribe(topic: string, systemId: string | null, onMsg: MsgFn, onStatus?: StatusFn): () => void {
    const key = subKey(topic, systemId);
    let sub = this.subs.get(key);
    const first = !sub;
    if (!sub) {
      sub = { topic, systemId, onMsg: new Set(), onStatus: new Set(), status: this.statusFor(null), last: null };
      this.subs.set(key, sub);
    }
    sub.onMsg.add(onMsg);
    if (onStatus) {
      sub.onStatus.add(onStatus);
      onStatus(sub.status);
    }
    if (sub.last) onMsg(sub.last);
    this.ensureOpen();
    if (first) this.send({ type: 'subscribe', topic, systemId });
    return () => {
      const s = this.subs.get(key);
      if (!s) return;
      s.onMsg.delete(onMsg);
      if (onStatus) s.onStatus.delete(onStatus);
      if (s.onMsg.size === 0 && s.onStatus.size === 0) {
        this.subs.delete(key);
        this.send({ type: 'unsubscribe', topic, systemId });
      }
      this.closeIfIdle();
    };
  }

  /** ส่งคำสั่งไป <base>/set — คืน undefined เมื่อ backend ส่งต่อให้ broker แล้ว, หรือรหัสข้อผิดพลาด */
  publish(topic: string, payload: Record<string, unknown>, systemId: string | null = null): Promise<string | undefined> {
    return new Promise((resolve) => {
      if (this.wsState !== 'open') return resolve('not_connected');
      const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
      const timer = setTimeout(() => {
        this.acks.delete(id);
        resolve('bridge_timeout');
      }, PUBLISH_TIMEOUT_MS);
      this.acks.set(id, { resolve, timer });
      this.send({ type: 'publish', id, topic, payload, systemId });
    });
  }

  /** ฟังค่าล่าสุดของทุกจุดใน domain — fn ได้ map ทั้งก้อนทุกครั้งที่มีการเปลี่ยน */
  watchPoints(domain: PointsDomain, fn: PointsFn): () => void {
    let set = this.pointFns.get(domain);
    const first = !set;
    if (!set) {
      set = new Set();
      this.pointFns.set(domain, set);
    }
    set.add(fn);
    const cached = this.pointsCache.get(domain);
    if (cached) fn(cached);
    this.ensureOpen();
    if (first) this.sendPointDomains();
    return () => {
      const s = this.pointFns.get(domain);
      if (!s) return;
      s.delete(fn);
      if (s.size === 0) {
        this.pointFns.delete(domain);
        this.pointsCache.delete(domain);
        this.sendPointDomains();
      }
      this.closeIfIdle();
    };
  }

  /** สถานะการเชื่อมต่อตอนนี้ */
  health(): BridgeHealth {
    return { ws: this.wsState, since: this.stateSince, wanted: this.isWanted(), lastRxAt: this.lastRxAt };
  }

  /** แจ้งเมื่อสถานะการเชื่อมต่อเปลี่ยน (เรียก fn ทันทีหนึ่งครั้ง) */
  onConnection(fn: (h: BridgeHealth) => void): () => void {
    this.connFns.add(fn);
    fn(this.health());
    return () => {
      this.connFns.delete(fn);
    };
  }

  onAlarm(fn: (a: BridgeAlarm) => void): () => void {
    this.alarmFns.add(fn);
    this.ensureOpen();
    return () => {
      this.alarmFns.delete(fn);
      this.closeIfIdle();
    };
  }

  // ------------------------------------------------------------ connection
  private url(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}${PATH}`;
  }

  private ensureOpen() {
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    if (this.ws || this.retryTimer) return;
    this.connect();
  }

  private connect() {
    this.retryTimer = null;
    this.setWsState('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url());
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'ws_error';
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    let opened = false;
    ws.onopen = () => {
      opened = true;
      this.retryMs = RETRY_MIN_MS;
      this.lastError = null;
      this.setWsState('open');
      // ต่อใหม่ → subscribe ทุก topic ที่ยังมีผู้ฟัง + ขอค่าจุดวัด (backend ส่ง snapshot กลับมา)
      this.subs.forEach((s) => this.send({ type: 'subscribe', topic: s.topic, systemId: s.systemId }));
      this.sendPointDomains();
      this.startHeartbeat(ws);
      this.startAuthRefresh();
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      this.lastRxAt = Date.now();
      let m: unknown;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (m && typeof m === 'object') this.handle(m as ServerMsg);
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      // 4401 / 1008 / ปิดก่อน accept (HTTP 403 → เบราว์เซอร์เห็นเป็น 1006) = ไม่ได้ login หรือ access token หมดอายุ
      const unauthorized = ev.code === 4401 || ev.code === 1008;
      this.handleClosed(unauthorized ? 'unauthorized' : this.lastError ?? 'disconnected', unauthorized || !opened);
    };
    ws.onerror = () => {
      this.lastError = 'ws_error';
    };
  }

  /**
   * @param handshakeFailed ต่อไม่สำเร็จตั้งแต่ handshake (ยังไม่เคย open) — อาจเพราะ access token หมดอายุ
   *   → refresh session ก่อนแล้วต่อใหม่ทันที (เดิมต่อใหม่ด้วย cookie หมดอายุวนไปเรื่อยๆ แถบ "ขาดการเชื่อมต่อ" ค้าง)
   */
  private handleClosed(error: string, handshakeFailed = false) {
    this.stopHeartbeat();
    this.stopAuthRefresh();
    this.ws = null;
    this.lastError = error;
    // ค่าจุดวัดที่จำไว้อาจไม่เป็นปัจจุบันแล้ว → รอ snapshot ใหม่หลังต่อกลับ (ระหว่างนี้หน้าเว็บ poll สำรอง)
    this.pointsCache.clear();
    this.setWsState('closed');
    this.acks.forEach((a) => {
      clearTimeout(a.timer);
      a.resolve('bridge_closed');
    });
    this.acks.clear();
    if (!this.isWanted()) return;
    if (handshakeFailed && this.tryAuthRecovery()) return;
    this.scheduleRetry();
  }

  /** refresh session แล้วต่อใหม่ ; คืน false ถ้าไม่ได้ลอง (ให้ผู้เรียกต่อใหม่ตามรอบปกติ) */
  private tryAuthRecovery(): boolean {
    if (this.authRefreshing || this.retryTimer) return true;
    if (!useAuthStore.getState().isAuthenticated) return false;
    if (Date.now() - this.lastAuthRefreshAt < AUTH_RETRY_GAP_MS) return false;
    this.authRefreshing = true;
    this.refreshAuth()
      .then((result) => {
        if (result === 'expired' || !this.isWanted() || this.ws) return;
        if (result === 'ok') {
          this.retryMs = RETRY_MIN_MS;
          this.connect();
        } else {
          this.scheduleRetry();
        }
      })
      .finally(() => {
        this.authRefreshing = false;
      });
    return true;
  }

  /**
   * เรียก /auth/refresh (single-flight ร่วมกับ axios interceptor)
   * ok = ได้ cookie ใหม่ ; unavailable = เซิร์ฟเวอร์ล่ม (ไม่ logout) ; expired = session หมดอายุจริง → logout (RequireAuth พาไปหน้า login)
   */
  private async refreshAuth(): Promise<'ok' | 'unavailable' | 'expired'> {
    this.lastAuthRefreshAt = Date.now();
    try {
      await refreshSession();
      return 'ok';
    } catch (err) {
      if (isServerUnavailable(err)) return 'unavailable';
      console.warn('[bridge] session expired — logging out');
      useAuthStore.getState().logout();
      return 'expired';
    }
  }

  private startAuthRefresh() {
    this.stopAuthRefresh();
    this.authTimer = setInterval(() => {
      if (!this.ws || this.wsState !== 'open') return;
      void this.refreshAuth();
    }, AUTH_REFRESH_EVERY_MS);
  }

  private stopAuthRefresh() {
    if (this.authTimer) clearInterval(this.authTimer);
    this.authTimer = null;
  }

  private startHeartbeat(ws: WebSocket) {
    this.stopHeartbeat();
    this.lastRxAt = Date.now();
    this.heartbeat = setInterval(() => {
      if (this.ws !== ws) return this.stopHeartbeat();
      if (Date.now() - (this.lastRxAt ?? 0) > DEAD_AFTER_MS) {
        // ตายเงียบ: ไม่รอ onclose (อาจไม่มาเลย) — ตัดทิ้งแล้วต่อใหม่ทันที
        console.warn('[bridge] no data from server — reconnecting');
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        this.handleClosed('timeout');
        return;
      }
      this.send({ type: 'ping' });
    }, PING_EVERY_MS);
  }

  private stopHeartbeat() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }

  private isWanted(): boolean {
    return this.subs.size > 0 || this.alarmFns.size > 0 || this.pointFns.size > 0;
  }

  private sendPointDomains() {
    this.send({ type: 'points', domains: [...this.pointFns.keys()] });
  }

  private scheduleRetry() {
    if (this.retryTimer) return;
    const wait = this.retryMs;
    this.retryMs = Math.min(RETRY_MAX_MS, this.retryMs * 2);
    this.retryTimer = setTimeout(() => this.connect(), wait);
  }

  private closeIfIdle() {
    if (this.isWanted() || this.closeTimer) return;
    this.closeTimer = setTimeout(() => {
      this.closeTimer = null;
      if (this.isWanted()) return;
      if (this.retryTimer) {
        clearTimeout(this.retryTimer);
        this.retryTimer = null;
      }
      this.stopHeartbeat();
      this.stopAuthRefresh();
      const ws = this.ws;
      this.ws = null;
      ws?.close();
      this.setWsState('closed');
    }, CLOSE_DELAY_MS);
  }

  private send(m: Record<string, unknown>) {
    if (this.ws && this.wsState === 'open') this.ws.send(JSON.stringify(m));
  }

  // ------------------------------------------------------------ messages
  private handle(m: ServerMsg) {
    switch (m?.type) {
      case 'hello':
        this.isAdmin = Boolean(m.isAdmin);
        break;
      case 'status': {
        const sub = this.subs.get(subKey(m.topic ?? '', m.systemId ?? null));
        if (sub) this.setSubStatus(sub, Boolean(m.connected), m.connected ? null : 'broker_offline');
        break;
      }
      case 'msg': {
        const sub = this.subs.get(subKey(m.topic ?? '', m.systemId ?? null));
        if (!sub || !m.data || typeof m.data !== 'object') break;
        // เวลาตามนาฬิกาของเบราว์เซอร์ (หน้าเว็บเทียบกับ Date.now() เพื่อดูว่าข้อมูลค้างหรือไม่) ; ข้อความที่ backend เก็บไว้ส่งอายุมาด้วย
        const msg: BridgeMessage = { topic: sub.topic, systemId: sub.systemId, data: m.data, at: Date.now() - Math.max(0, Number(m.ageMs) || 0) };
        sub.last = msg;
        // มีข้อความเข้า = backend ต่อ broker ได้
        if (sub.status.broker !== true) this.setSubStatus(sub, true, null);
        sub.onMsg.forEach((fn) => fn(msg));
        break;
      }
      case 'publish-ack': {
        const a = m.id ? this.acks.get(m.id) : undefined;
        if (a && m.id) {
          this.acks.delete(m.id);
          clearTimeout(a.timer);
          a.resolve(m.ok ? undefined : String(m.error || 'publish_failed'));
        }
        break;
      }
      case 'points': {
        const fns = m.domain ? this.pointFns.get(m.domain) : undefined;
        if (!m.domain || !fns || !m.items || typeof m.items !== 'object') break;
        // reset = snapshot ทั้ง domain (แทนที่ของเดิม) ; ไม่งั้น = เฉพาะจุดที่เปลี่ยน
        const next: PointsMap = m.reset ? { ...m.items } : { ...(this.pointsCache.get(m.domain) ?? {}), ...m.items };
        this.pointsCache.set(m.domain, next);
        fns.forEach((fn) => fn(next));
        break;
      }
      case 'alarm':
        if (m.action && m.event) {
          const a: BridgeAlarm = { action: m.action, event: m.event };
          this.alarmFns.forEach((fn) => fn(a));
        }
        break;
      case 'error': {
        // unknown_system / topic_invalid ของ subscription ใด → แจ้งสถานะ offline พร้อมสาเหตุ
        const sub = m.topic !== undefined || m.systemId !== undefined ? this.subs.get(subKey(m.topic ?? '', m.systemId ?? null)) : undefined;
        if (sub) this.setSubStatus(sub, false, String(m.error));
        else if (m.systemId) this.subs.forEach((s) => s.systemId === m.systemId && this.setSubStatus(s, false, String(m.error)));
        break;
      }
    }
  }

  private statusFor(broker: boolean | null, error: string | null = null): BridgeStatus {
    return { ws: this.wsState, broker: this.wsState === 'open' ? broker : null, error: this.wsState === 'closed' ? this.lastError : error };
  }

  private setSubStatus(sub: Sub, broker: boolean | null, error: string | null) {
    sub.status = this.statusFor(broker, error);
    sub.onStatus.forEach((fn) => fn(sub.status));
  }

  private setWsState(state: BridgeStatus['ws']) {
    if (state !== this.wsState) this.stateSince = Date.now();
    this.wsState = state;
    const h = this.health();
    this.connFns.forEach((fn) => fn(h));
    // ยังไม่รู้สถานะ broker จนกว่า backend จะตอบ status ของแต่ละ topic
    this.subs.forEach((s) => this.setSubStatus(s, null, null));
  }
}

export const backendBridge = new BackendBridge();
