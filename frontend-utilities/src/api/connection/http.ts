import axios from 'axios';
import { API_URL } from './apiURL';
import { URL } from './webURL';
import { useAuthStore } from '@/store/auth';
import { isServerUnavailable, recordApiFailure, recordApiOk } from '@/lib/connectionHealth';
export { axios, API_URL, URL };

// ----------------------------------------------------------------------
// Disable console logs in production for Vite
if (import.meta.env.MODE === 'production') {
  console.log = () => {};
  console.error = () => {};
  console.warn = () => {};
}

// (ลบ console.log('All env vars:', import.meta.env) — การอ้างถึง import.meta.env ทั้งก้อนทำให้ Vite ฝังตัวแปร VITE_* ทุกตัว
//  รวมรหัสผ่าน broker ลงในไฟล์ JS ที่ส่งให้เบราว์เซอร์ แม้ console.log จะถูกปิดใน production)

export const api = axios.create({
  baseURL: API_URL.BASE_URL,
  withCredentials: true,
  timeout: 5000,
});

// ----------------------------------------------------------------------
// Request Interceptor
// ไม่ต้องแนบ Authorization Header แล้ว
api.interceptors.request.use((config) => {
  return config;
});

// ----------------------------------------------------------------------
// Refresh session แบบ single-flight: หลายคำขอได้ 401 พร้อมกัน → เรียก /auth/refresh ครั้งเดียว ใช้ผลร่วมกัน
let refreshInFlight: Promise<void> | null = null;

export function refreshSession(): Promise<void> {
  if (!refreshInFlight) {
    const base = API_URL.BASE_URL || '';
    // เรียกด้วย axios ตรงๆ เพื่อไม่ให้ผ่าน interceptor นี้ซ้ำ
    refreshInFlight = axios
      .post(`${base}${API_URL.REFRESH}`, {}, { withCredentials: true, timeout: 10_000 })
      .then((refreshRes) => {
        const { id, fullname, profile_image, username, role, permissions } = refreshRes.data || {};
        if (username && role) {
          useAuthStore.getState().setAuth(id, fullname, profile_image, username, role, permissions || []);
        }
      })
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

// ----------------------------------------------------------------------
// Response Interceptor
api.interceptors.response.use(
  (response) => {
    recordApiOk();
    return response;
  },

  async (error) => {
    // ตัวเฝ้าการเชื่อมต่อ (จอมอนิเตอร์): ติดต่อไม่ได้ / 5xx = มีปัญหา ; 4xx = เซิร์ฟเวอร์ยังตอบได้
    if (isServerUnavailable(error)) recordApiFailure();
    else recordApiOk();
    const status = error.response?.status;
    const url = error.config?.url || '';

    // 401 (access token หมดอายุ ทุก ACCESS_TOKEN_EXPIRE_MINUTES) → refresh ครั้งเดียวแล้วลองคำขอเดิมใหม่
    // _skipAuthRedirect = ไม่พาไปหน้า login แบบ full-page เท่านั้น — ยังต้อง refresh ก่อนตัดสินว่า session หมดอายุ
    // (เดิมคำขอแบบนี้ logout ทันทีโดยไม่ refresh: polling ค่าล่าสุด / โหลดการตั้งค่าหลัง reload ตอนตี 3
    //  ได้ 401 เพราะ access token หมดอายุ → หลุดไปหน้า login ทั้งที่ refresh token ยังใช้ได้)
    if (status === 401 && !url.includes(API_URL.LOGIN)) {
      const silent = !!error.config?._skipAuthRedirect;
      const endSession = () => {
        useAuthStore.getState().logout();
        if (!silent) window.location.href = URL.LOGIN;
      };

      // คำขอ refresh เองได้ 401 → refresh token หมดอายุ / ถูกยกเลิกจริง ไม่ต้องวนซ้ำ
      if (url.includes(API_URL.REFRESH)) {
        endSession();
        return Promise.reject(error);
      }

      // Only retry once per request
      if (error.config && !error.config._retry) {
        error.config._retry = true;

        try {
          await refreshSession();
          return api.request(error.config);
        } catch (refreshErr) {
          // refresh ไม่ผ่านเพราะเซิร์ฟเวอร์ล่ม / ยังไม่พร้อม (ไม่ใช่ session หมดอายุ) → ไม่ logout
          // จอมอนิเตอร์ 24/7 จะได้ไม่ค้างที่หน้า login หลังเซิร์ฟเวอร์ restart — คำขอถัดไปลองใหม่เอง
          if (isServerUnavailable(refreshErr)) return Promise.reject(refreshErr);
          endSession();
          return Promise.reject(refreshErr);
        }
      }

      // refresh แล้วยังได้ 401 → session ใช้ไม่ได้จริง
      endSession();
    }

    return Promise.reject(error);
  }
);
