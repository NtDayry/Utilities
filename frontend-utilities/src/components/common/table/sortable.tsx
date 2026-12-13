import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

// ==========================
// การเรียงลำดับตาราง (ใช้ร่วมกันทุกตาราง report)
// คลิกหัวคอลัมน์: น้อย→มาก → มาก→น้อย → ยกเลิก (กลับลำดับเดิม)
// ค่าว่าง (null / undefined / '' / NaN) อยู่ท้ายเสมอ ไม่ว่าจะเรียงทางไหน
// ==========================

export type SortDir = 'asc' | 'desc';
export type SortState<K extends string = string> = { key: K; dir: SortDir } | null;

export const nextSort = <K extends string>(cur: SortState<K>, key: K): SortState<K> => {
  if (!cur || cur.key !== key) return { key, dir: 'asc' };
  return cur.dir === 'asc' ? { key, dir: 'desc' } : null;
};

const isBlank = (v: unknown) => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));

const collator = new Intl.Collator(['th', 'en'], { numeric: true, sensitivity: 'base' });

/** เปรียบเทียบค่า (ตัวเลข / Date / boolean / ข้อความ ไทย-อังกฤษ) — ไม่จัดการค่าว่าง */
export const compareSortValues = (a: unknown, b: unknown): number => {
  if (a instanceof Date) a = a.getTime();
  if (b instanceof Date) b = b.getTime();
  if (typeof a === 'boolean') a = a ? 1 : 0;
  if (typeof b === 'boolean') b = b ? 1 : 0;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return collator.compare(String(a), String(b));
};

/** เรียง array ตาม sort (stable) — ค่าว่างอยู่ท้ายเสมอ */
export function sortRows<T, K extends string>(rows: readonly T[], sort: SortState<K>, getValue: (row: T, key: K) => unknown): T[] {
  if (!sort) return rows as T[];
  const sign = sort.dir === 'asc' ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i, v: getValue(row, sort.key) }))
    .sort((x, y) => {
      const bx = isBlank(x.v);
      const by = isBlank(y.v);
      if (bx || by) return bx === by ? x.i - y.i : bx ? 1 : -1;
      return compareSortValues(x.v, y.v) * sign || x.i - y.i;
    })
    .map((x) => x.row);
}

/** state + แถวที่เรียงแล้ว สำหรับตารางฝั่ง client */
export function useSortableRows<T, K extends string = string>(
  rows: readonly T[],
  getValue: (row: T, key: K) => unknown,
  initial: SortState<K> = null
) {
  const [sort, setSort] = useState<SortState<K>>(initial);
  const toggle = useCallback((key: K) => setSort((cur) => nextSort(cur, key)), []);
  // getValue มักเป็น inline function → ไม่ใส่ใน deps (ค่าที่ได้ขึ้นกับ rows/sort เท่านั้น)
  const getRef = useRef(getValue);
  getRef.current = getValue;
  const sorted = useMemo(() => sortRows(rows, sort, (r, k) => getRef.current(r, k)), [rows, sort]);
  return { sorted, sort, setSort, toggle };
}

/** ค่า aria-sort ของ <th> */
export const ariaSort = (sort: SortState, key: string): 'ascending' | 'descending' | 'none' =>
  sort?.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';

const SortIcon = ({ dir }: { dir: SortDir | null }) => (
  <svg viewBox="0 0 10 14" aria-hidden="true" className="h-3.5 w-2.5 shrink-0">
    <path d="M5 1 9 5.5H1z" className={dir === 'asc' ? 'fill-brand-500' : 'fill-current opacity-30'} />
    <path d="M5 13 1 8.5h8z" className={dir === 'desc' ? 'fill-brand-500' : 'fill-current opacity-30'} />
  </svg>
);

/**
 * ปุ่มหัวคอลัมน์ที่คลิกเพื่อเรียง — วางไว้ใน <th> (ส่ง aria-sort ที่ <th> ด้วย ariaSort())
 * ไม่ถือเป็นคลิกถ้าผู้ใช้ลากเพื่อเลื่อนตาราง (drag-scroll)
 */
export function SortButton<K extends string>({
  sortKey,
  sort,
  onSort,
  children,
  align = 'start',
  className = '',
}: {
  sortKey: K;
  sort: SortState<K>;
  onSort: (key: K) => void;
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
  className?: string;
}) {
  const { t } = useTranslation();
  const downX = useRef<number | null>(null);
  const dir = sort?.key === sortKey ? sort.dir : null;
  const title = dir === 'asc' ? t('table_sort.sorted_asc') : dir === 'desc' ? t('table_sort.sorted_desc') : t('table_sort.click_to_sort');
  const justify = align === 'end' ? 'justify-end text-end' : align === 'center' ? 'justify-center text-center' : 'justify-start text-start';
  return (
    <button
      type="button"
      title={title}
      onPointerDown={(e) => (downX.current = e.clientX)}
      onClick={(e) => {
        if (downX.current !== null && Math.abs(e.clientX - downX.current) > 5) return;
        onSort(sortKey);
      }}
      className={`group/sort inline-flex w-full items-start gap-1 ${justify} cursor-pointer select-none rounded hover:text-brand-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 dark:hover:text-brand-400 ${className}`}
    >
      {align === 'end' && (
        <span className="mt-[0.15em] text-gray-400 group-hover/sort:text-brand-500">
          <SortIcon dir={dir} />
        </span>
      )}
      <span className="min-w-0">{children}</span>
      {align !== 'end' && (
        <span className="mt-[0.15em] text-gray-400 group-hover/sort:text-brand-500">
          <SortIcon dir={dir} />
        </span>
      )}
    </button>
  );
}
