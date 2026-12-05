/**
 * ตัวช่วยสำหรับ <select> แบบ appearance: base-select (styles/others/select.css)
 * รายการ (picker) อยู่ใน top layer → ไม่หายตาม opacity ของ parent และ blur() ก็ไม่ปิด
 * ทางที่ปิดได้จริง (ทดสอบบน Chrome): สลับ appearance เป็น auto ชั่วขณะ แล้วคืนค่าเดิม
 */
const isOpen = (s: HTMLSelectElement) => {
  try {
    return s.matches(':open');
  } catch {
    return false; // เบราว์เซอร์ที่ไม่รู้จัก :open (ไม่มี base-select) → ไม่มี picker ให้ปิด
  }
};

/** มี select ที่เปิดรายการค้างอยู่ใน root หรือไม่ */
export function hasOpenSelectPicker(root: ParentNode | null | undefined): boolean {
  if (!root) return false;
  return Array.from(root.querySelectorAll('select')).some(isOpen);
}

/** ปิดรายการของ select ทุกตัวใน root ที่เปิดอยู่ */
export function closeSelectPickers(root: ParentNode | null | undefined) {
  if (!root) return;
  root.querySelectorAll('select').forEach((s) => {
    if (!isOpen(s)) return;
    const prev = s.style.appearance;
    s.style.appearance = 'auto';
    void s.getBoundingClientRect(); // บังคับคำนวณสไตล์ → picker ถูกปิด
    s.style.appearance = prev;
    s.blur();
  });
}
