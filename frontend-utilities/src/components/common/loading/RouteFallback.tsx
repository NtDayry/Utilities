/** แสดงระหว่างโหลดโค้ดของหน้า (React.lazy) — fullScreen ใช้ตอนโหลด layout, ไม่ใส่ใช้ในพื้นที่เนื้อหา */
export default function RouteFallback({ fullScreen = false }: { fullScreen?: boolean }) {
  return (
    <div className={`flex w-full items-center justify-center ${fullScreen ? 'h-screen bg-gray-50 dark:bg-gray-950' : 'min-h-[50vh]'}`}>
      <div className="size-9 animate-spin rounded-full border-[3px] border-brand-500/25 border-t-brand-500" />
    </div>
  );
}
