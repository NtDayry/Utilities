import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

/**
 * ข้อความบรรทัดเดียวที่ยาวเกินกล่อง: ปกติตัดด้วย "…" — เมื่อ hover (หรือ active = true) เลื่อนให้อ่านจนจบแล้วเลื่อนกลับ
 * ข้อความที่พอดีกล่องไม่ขยับ
 */
export default function HoverMarquee({ children, active, className = '', speed = 40 }: { children: ReactNode; active?: boolean; className?: string; speed?: number }) {
  const boxRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [dist, setDist] = useState(0);
  const [hover, setHover] = useState(false);

  useLayoutEffect(() => {
    const box = boxRef.current, text = textRef.current;
    if (!box || !text) return;
    const measure = () => setDist(Math.max(0, text.scrollWidth - box.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    ro.observe(text);
    return () => ro.disconnect();
  }, [children]);

  const run = (active ?? hover) && dist > 0;
  // เวลาไป-กลับตามความยาวส่วนที่เกิน (speed = px/วินาที) + ช่วงหยุดที่หัว/ท้าย
  const dur = Math.max(2, dist / speed + 1);
  return (
    <span
      ref={boxRef}
      className={`block min-w-0 overflow-hidden whitespace-nowrap ${className}`}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <span
        ref={textRef}
        className={`inline-block ${run ? '' : 'max-w-full overflow-hidden text-ellipsis align-bottom'}`}
        style={run ? ({ '--marquee-dist': `-${dist}px`, animation: `hover-marquee ${dur}s linear infinite alternate` } as CSSProperties) : undefined}
      >
        {children}
      </span>
    </span>
  );
}
