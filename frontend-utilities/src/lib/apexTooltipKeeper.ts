/**
 * ApexCharts ซ่อนป้าย tooltip ทุกครั้งที่กราฟวาดใหม่ (updateSeries / updateOptions) แม้เมาส์ยังชี้อยู่
 * ตัวช่วยนี้จำตำแหน่งเมาส์บนกราฟไว้ แล้วหลังกราฟอัปเดตเสร็จจะส่ง mousemove จำลองที่ตำแหน่งเดิม
 * → ป้ายกลับมาแสดงค่าใหม่ ณ จุดเดิมทันที
 */
export function trackChartPointer(host: HTMLElement) {
  let pos: { x: number; y: number } | null = null;
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || e.pointerType === 'pen') pos = { x: e.clientX, y: e.clientY };
  };
  const onLeave = () => {
    pos = null;
  };
  host.addEventListener('pointermove', onMove);
  host.addEventListener('pointerleave', onLeave);

  let frame = 0;
  return {
    /** เรียกหลังกราฟอัปเดตเสร็จ (event `updated` หรือหลัง promise ของ updateSeries) */
    replay() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!pos) return;
        const svg = host.querySelector('svg.apexcharts-svg');
        if (!svg) return;
        svg.dispatchEvent(new MouseEvent('mousemove', { clientX: pos.x, clientY: pos.y, bubbles: true, cancelable: true, view: window }));
      });
    },
    dispose() {
      cancelAnimationFrame(frame);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
    },
  };
}
