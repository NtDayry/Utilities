/**
 * ล็อกความกว้างของ <select> ให้คงที่เหมือนแบบเดิมของเบราว์เซอร์
 *
 * styles/others/select.css ใช้ appearance: base-select (Chrome/Edge 135+) เพื่อออกแบบการ์ดรายการเองได้
 * แต่ select แบบนี้กว้างตามตัวเลือกที่เลือกอยู่ → เปลี่ยนตัวเลือกแล้วกล่องยืด/หด ดันของข้าง ๆ
 * ตัวช่วยนี้ตั้ง min-width = ความกว้างของตัวเลือกที่ยาวที่สุด "เฉพาะ select ที่ความกว้างมาจากเนื้อหา"
 * (select ที่กำหนดกว้างเอง เช่น w-36 / w-full / flex-1 ไม่แตะ)
 */
const PROBE = 'data-select-width-probe';
const LOCKED = 'data-select-width-locked';

const supported = () => typeof CSS !== 'undefined' && CSS.supports('appearance', 'base-select');
const isSingle = (s: HTMLSelectElement) => !s.multiple && s.size <= 1;

// วัดความกว้างของ select เมื่อกว้างตามเนื้อหา โดยใช้สำเนาที่มองไม่เห็นวางในตำแหน่งเดียวกัน (สไตล์จาก class เหมือนกัน)
function probe(sel: HTMLSelectElement, indexes: number[]): number {
  const parent = sel.parentElement;
  if (!parent) return 0;
  const c = sel.cloneNode(true) as HTMLSelectElement;
  c.removeAttribute('id');
  c.removeAttribute('name');
  c.setAttribute(PROBE, '');
  c.setAttribute('aria-hidden', 'true');
  c.tabIndex = -1;
  Object.assign(c.style, {
    position: 'absolute',
    visibility: 'hidden',
    pointerEvents: 'none',
    left: '0',
    top: '0',
    right: 'auto',
    bottom: 'auto',
    width: 'max-content', // ไม่ใช้ auto: absolute + auto จะถูกจำกัดด้วยความกว้างของ parent
    minWidth: '0',
    maxWidth: 'none',
    flex: 'none',
  });
  parent.appendChild(c);
  let w = 0;
  for (const i of indexes) {
    c.selectedIndex = i;
    w = Math.max(w, c.getBoundingClientRect().width);
  }
  c.remove();
  return w;
}

function lock(sel: HTMLSelectElement) {
  if (!isSingle(sel) || sel.hasAttribute(PROBE) || !sel.isConnected) return;
  const prev = sel.style.minWidth;
  if (sel.hasAttribute(LOCKED)) sel.style.minWidth = '';
  const cur = sel.getBoundingClientRect().width;
  if (cur === 0) {
    // ยังไม่แสดงผล (อยู่ในส่วนที่ซ่อน) → ลองใหม่ตอนผู้ใช้กด/โฟกัส
    if (sel.hasAttribute(LOCKED)) sel.style.minWidth = prev;
    return;
  }
  const asContent = probe(sel, [sel.selectedIndex]);
  if (Math.abs(cur - asContent) > 1) {
    // ความกว้างมาจาก class/layout (w-36, w-full, flex-1 ...) → ไม่ต้องล็อก
    sel.removeAttribute(LOCKED);
    return;
  }
  const widest = probe(sel, Array.from(sel.options, (_, i) => i));
  if (widest > 0) {
    sel.style.minWidth = `${Math.ceil(widest)}px`;
    sel.setAttribute(LOCKED, '');
  }
}

const lockAll = (root: ParentNode = document) => root.querySelectorAll('select').forEach((s) => lock(s));

let started = false;
export function installSelectWidthLock() {
  if (started || !supported()) return;
  started = true;

  let queued = new Set<HTMLSelectElement>();
  let raf = 0;
  const queue = (s: HTMLSelectElement) => {
    queued.add(s);
    if (!raf)
      raf = requestAnimationFrame(() => {
        const list = queued;
        queued = new Set();
        raf = 0;
        list.forEach(lock);
      });
  };

  new MutationObserver((records) => {
    for (const r of records) {
      const t = r.target instanceof Element ? r.target : r.target.parentElement;
      // ตัวเลือก/ข้อความใน select เปลี่ยน
      const owner = t?.closest('select');
      if (owner && !owner.hasAttribute(PROBE)) queue(owner);
      // select ใหม่ถูกเพิ่มเข้ามา
      r.addedNodes.forEach((n) => {
        if (!(n instanceof Element) || n.hasAttribute(PROBE)) return;
        if (n instanceof HTMLSelectElement) queue(n);
        else n.querySelectorAll('select').forEach(queue);
      });
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });

  // select ที่ตอนแรกยังไม่แสดงผล: ล็อกก่อนเปิดรายการ
  const onUser = (e: Event) => {
    if (e.target instanceof HTMLSelectElement) lock(e.target);
  };
  document.addEventListener('pointerdown', onUser, true);
  document.addEventListener('focusin', onUser, true);

  lockAll();
  document.fonts?.ready.then(() => lockAll()).catch(() => {});
}
