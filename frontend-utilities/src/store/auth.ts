import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { UserRole } from '@_types/user';

interface AuthStore {
  id: number | null;
  fullname: string | null;
  profileImage: string | null;
  username: string | null;
  role: UserRole | null;
  permissions?: string[];
  isAuthenticated: boolean;
  setAuth: (id: number | null, fullname: string, profileImage: string | null, username: string, role: UserRole, permissions?: string[]) => void;
  logout: () => void;
}

// ชื่อ key ใน localStorage (เดิมชื่อ 'ocr-auth' ติดมาจาก template โปรเจกต์ OCR)
const AUTH_STORAGE_KEY = 'utilities-auth';
const LEGACY_AUTH_STORAGE_KEY = 'ocr-auth';

// ย้ายข้อมูลจาก key เก่าไป key ใหม่ครั้งเดียว ก่อน store โหลดค่า → ผู้ใช้ที่ login อยู่ไม่หลุด
try {
  const legacy = localStorage.getItem(LEGACY_AUTH_STORAGE_KEY);
  if (legacy !== null) {
    if (localStorage.getItem(AUTH_STORAGE_KEY) === null) localStorage.setItem(AUTH_STORAGE_KEY, legacy);
    localStorage.removeItem(LEGACY_AUTH_STORAGE_KEY);
  }
} catch {
  // localStorage ใช้ไม่ได้ (เช่น private mode) → ข้าม
}

export const useAuthStore = create<AuthStore>()(
  persist(
    (set) => ({
      id: null,
      fullname: null,
      profileImage: null,
      username: null,
      role: null,
      permissions: [],
      isAuthenticated: false,
      setAuth: (id, fullname, profileImage, username, role, permissions = []) =>
        set({ id, fullname, profileImage, username, role, permissions, isAuthenticated: true }),
      logout: () => set({ id: null, fullname: null, profileImage: null, username: null, role: null, permissions: [], isAuthenticated: false }),
    }),
    {
      name: AUTH_STORAGE_KEY,
    }
  )
);
