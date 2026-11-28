import type React from 'react';
import { Droplets, Waves, Sun, Zap, Recycle, Flame, type LucideIcon } from 'lucide-react';

/**
 * ฉากพื้นหลังหน้า Login / Register — ระบบสาธารณูปโภคของโรงงาน (SVG วาดเอง + แอนิเมชันเบา ๆ)
 * ซ้าย = ระบบน้ำ (ประปา, Purified Water, บำบัดน้ำเสีย) | ขวา = พลังงาน (โซลาร์, ไฟฟ้า, Boiler)
 * ถนนตรงกลางเว้นว่างไว้ให้การ์ดฟอร์มวางทับ
 * สีทั้งหมดมาจาก CSS variables (.auth-scene / .dark .auth-scene) ใน styles/others/auth-scene.css
 * เงาใช้ radialGradient (ไม่ใช้ filter blur) เพื่อไม่ให้หนักตอนแอนิเมชันวาดซ้ำ
 */

export type UtilitySceneLabels = {
  purified: string;
  water: string;
  wastewater: string;
  solar: string;
  electrical: string;
  boiler: string;
};

const V = (n: string) => `var(--sc-${n})`;
const HORIZON = 470;

/* ---------- ชิ้นส่วนย่อย ---------- */

function Shadow({ cx, cy, rx, ry, o = 1, stroke }: { cx: number; cy: number; rx: number; ry: number; o?: number; stroke?: string }) {
  return <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="url(#sc-shadow)" opacity={o} stroke={stroke} />;
}

function Cloud({ x, y, s = 1, dur, delay }: { x: number; y: number; s?: number; dur: number; delay: number }) {
  return (
    <g className="sc-cloud" style={{ animationDuration: `${dur}s`, animationDelay: `${delay}s` }}>
      <g transform={`translate(${x},${y}) scale(${s})`} fill="url(#sc-cloud)">
        <ellipse cx={0} cy={4} rx={86} ry={20} />
        <circle cx={-34} cy={-10} r={26} />
        <circle cx={4} cy={-24} r={36} />
        <circle cx={42} cy={-8} r={24} />
      </g>
    </g>
  );
}

/** เครื่องบิน (หันขวา) + ไอพ่นท้าย + ไฟนำทาง/ไฟกะพริบ — ใช้ dir=-1 ให้บินกลับทาง */
function Airplane({ y, s = 1, dur, delay, dir = 1 }: { y: number; s?: number; dur: number; delay: number; dir?: 1 | -1 }) {
  return (
    <g className={dir === 1 ? 'sc-plane' : 'sc-plane-rev'} style={{ animationDuration: `${dur}s`, animationDelay: `${delay}s` }}>
      <g className="sc-bob" style={{ animationDuration: '7s' }}>
        <g transform={`translate(0,${y}) scale(${s * dir},${s})`}>
          {/* ไอพ่น (contrail) */}
          <path d="M-46,-1 L-330,-7" stroke="url(#sc-contrail)" strokeWidth={5} strokeLinecap="round" />
          <path d="M-46,5 L-300,10" stroke="url(#sc-contrail)" strokeWidth={3.5} strokeLinecap="round" opacity={0.7} />
          {/* ปีกฝั่งไกล */}
          <path d="M6,-2 L-14,-26 L-4,-26 L22,-3Z" fill={V('plane-d')} />
          {/* ลำตัว */}
          <path d="M-44,-4 C-30,-9 20,-9 40,-6 C50,-4 54,0 50,4 C46,7 30,8 -36,7 C-44,6 -48,1 -44,-4Z" fill={V('plane')} />
          <path d="M-36,4 C0,6 30,6 50,3 C46,7 30,8 -36,7Z" fill={V('plane-d')} opacity={0.6} />
          {/* หาง */}
          <path d="M-30,-6 L-46,-30 L-36,-30 L-18,-7Z" fill={V('plane-tail')} />
          <path d="M-36,0 L-52,-6 L-46,-8 L-30,-2Z" fill={V('plane-d')} />
          {/* หน้าต่าง */}
          <g fill={V('plane-window')}>
            {Array.from({ length: 9 }).map((_, i) => (
              <circle key={i} cx={-22 + i * 6.5} cy={-2.5} r={1.4} />
            ))}
            <path d="M42,-4.5 C46,-4 49,-2 50,0 L44,0Z" />
          </g>
          {/* ปีกฝั่งใกล้ + เครื่องยนต์ */}
          <path d="M8,2 L-18,30 L-6,30 L26,3Z" fill={V('plane')} stroke={V('plane-d')} strokeWidth={0.8} />
          <rect x={-2} y={10} width={12} height={5} rx={2.5} fill={V('plane-d')} />
          {/* ไฟ: แดงปลายปีก + ขาวกะพริบที่หาง */}
          <circle cx={-17} cy={29} r={1.8} fill="#ef4444" className="sc-blink" />
          <circle cx={-45} cy={-29} r={1.8} fill="#ffffff" className="sc-strobe" />
        </g>
      </g>
    </g>
  );
}

/** พระจันทร์ (โหมดมืด): หลุมอุกกาบาต + ทะเลบนดวงจันทร์ + เงาด้านข้าง */
function Moon({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const craters: [number, number, number][] = [
    [-0.38, -0.3, 0.17], [0.2, -0.45, 0.1], [0.32, 0.12, 0.2], [-0.1, 0.42, 0.13], [-0.5, 0.18, 0.08], [0.05, -0.05, 0.07], [0.55, -0.15, 0.06],
  ];
  return (
    <g style={{ opacity: 'var(--sc-moon-op)' }}>
      <circle cx={cx} cy={cy} r={r} fill="url(#sc-moon)" />
      <g clipPath="url(#sc-moon-clip)">
        {/* ทะเลบนดวงจันทร์ (บริเวณสีเข้ม) */}
        <g fill={V('moon-mare')} opacity={0.45}>
          <ellipse cx={cx - r * 0.2} cy={cy - r * 0.15} rx={r * 0.42} ry={r * 0.3} transform={`rotate(-20 ${cx} ${cy})`} />
          <ellipse cx={cx + r * 0.35} cy={cy + r * 0.3} rx={r * 0.3} ry={r * 0.2} />
          <ellipse cx={cx - r * 0.45} cy={cy + r * 0.35} rx={r * 0.2} ry={r * 0.14} />
        </g>
        {/* หลุมอุกกาบาต */}
        {craters.map(([dx, dy, cr], i) => (
          <g key={i}>
            <circle cx={cx + dx * r} cy={cy + dy * r} r={cr * r} fill={V('moon-crater')} />
            <circle cx={cx + dx * r + cr * r * 0.25} cy={cy + dy * r + cr * r * 0.25} r={cr * r * 0.75} fill={V('moon')} opacity={0.55} />
          </g>
        ))}
        {/* เงานุ่ม ๆ ด้านขวาล่าง (ให้ดูกลมมีมิติ) */}
        <circle cx={cx} cy={cy} r={r} fill="url(#sc-moon-shade)" />
      </g>
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#ffffff" strokeOpacity={0.35} strokeWidth={1} />
    </g>
  );
}

function Tree({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x},${y}) scale(${s})`}>
      <ellipse cx={4} cy={0} rx={30} ry={6} fill="url(#sc-shadow)" />
      <rect x={-3} y={-30} width={6} height={30} rx={2} fill={V('trunk')} />
      <circle cx={-14} cy={-38} r={18} fill="url(#sc-leaf)" />
      <circle cx={13} cy={-40} r={19} fill="url(#sc-leaf)" />
      <circle cx={0} cy={-58} r={22} fill="url(#sc-leaf)" />
    </g>
  );
}

/** สนเรียวยาว (สลับกับ Tree ให้แนวต้นไม้ไม่ซ้ำ) */
function Pine({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x},${y}) scale(${s})`}>
      <ellipse cx={3} cy={0} rx={22} ry={5} fill="url(#sc-shadow)" />
      <rect x={-2.5} y={-18} width={5} height={18} rx={2} fill={V('trunk')} />
      <path d="M0,-92 L20,-46 L11,-48 L26,-14 L-26,-14 L-11,-48 L-20,-46Z" fill="url(#sc-leaf)" />
      <path d="M0,-92 L-20,-46 L-11,-48 L-26,-14 L-8,-14Z" fill="#ffffff" opacity={0.12} />
    </g>
  );
}

/** พุ่มไม้เตี้ย (แนวรั้วต้นไม้ / ริมถนน) */
function Bush({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x},${y}) scale(${s})`}>
      <ellipse cx={2} cy={0} rx={26} ry={5} fill="url(#sc-shadow)" />
      <circle cx={-12} cy={-9} r={11} fill="url(#sc-leaf)" />
      <circle cx={10} cy={-10} r={12} fill="url(#sc-leaf)" />
      <circle cx={-1} cy={-17} r={13} fill="url(#sc-leaf)" />
    </g>
  );
}

/** กอหญ้า */
function Grass({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x},${y}) scale(${s})`} fill="url(#sc-leaf)">
      <path d="M-9,0 C-10,-6 -13,-11 -17,-15 C-11,-12 -7,-7 -5,0Z" />
      <path d="M-5,0 C-5,-8 -6,-15 -9,-21 C-3,-15 -1,-8 -1,0Z" />
      <path d="M-2,0 C-1,-9 1,-17 4,-24 C4,-15 3,-7 3,0Z" />
      <path d="M2,0 C4,-7 7,-13 12,-18 C9,-11 7,-5 7,0Z" />
      <path d="M5,0 C8,-4 12,-8 17,-10 C13,-6 10,-3 10,0Z" />
    </g>
  );
}

/** ตำแหน่งกอหญ้าแบบสุ่มคงที่ (seed) บนทุ่งหญ้า — ไม่ลงถนน / ลานคอนกรีตฝั่งซ้าย */
const GRASS: [number, number, number][] = (() => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const out: [number, number, number][] = [];
  for (let n = 0; out.length < 130 && n < 2000; n++) {
    const y = 482 + rnd() * 410;
    const x = rnd() * 1600;
    const roadL = 770 - (y - 470) * (338 / 430);
    const roadR = 830 + (y - 470) * (338 / 430);
    if (x > roadL && x < roadR) continue; // ถนน + ไหล่ทาง
    if (y > 548 && x < 655 - (y - 556) * 0.24) continue; // ลานคอนกรีตโซนระบบน้ำ
    out.push([Math.round(x), Math.round(y), 0.45 + ((y - 470) / 430) * 0.9]);
  }
  return out;
})();

/* ---------- ต้นไม้ (โรงงานสีเขียว) ---------- */
const ROAD_K = 338 / 430; // ความชันขอบถนนตามมุมมอง
// แนวต้นไม้ตลอดขอบฟ้า (เว้นช่องถนน)
const TREE_BELT = Array.from({ length: 64 }, (_, i) => 6 + i * 25).filter((x) => x < 752 || x > 850);
// ต้นไม้ริมถนน (ไกล → ใกล้) ขนาดใหญ่ขึ้นตามระยะ
const ROADSIDE_Y = [486, 506, 530, 558];
// ป่าเล็ก ๆ กลางทุ่งฝั่งขวา + หลังโรงประปา [x, y, scale, pine?]
const GROVES: [number, number, number, boolean][] = [
  [868, 512, 0.42, true], [905, 500, 0.36, false], [948, 522, 0.48, false], [990, 506, 0.4, true], [1032, 528, 0.5, false],
  [925, 560, 0.55, true], [880, 590, 0.6, false], [1062, 498, 0.36, true], [1000, 568, 0.58, false],
  [70, 548, 0.42, true], [118, 542, 0.38, false], [214, 546, 0.44, true], [262, 540, 0.36, false], [395, 550, 0.42, true],
  [452, 544, 0.38, false], [585, 548, 0.46, true], [628, 540, 0.36, false],
];
// เติมต้นไม้ให้เต็มทุ่ง (ไกล → ใกล้) [x, y, scale, ชนิด 0=กลม 1=สน 2=พุ่ม]
const FILL_TREES: [number, number, number, 0 | 1 | 2][] = [
  // ทุ่งช่วงไกลหลังสถานี (ซ้าย)
  [22, 494, 0.32, 1], [48, 506, 0.3, 0], [168, 498, 0.3, 0], [300, 496, 0.33, 1], [338, 508, 0.3, 0], [430, 500, 0.32, 0],
  [500, 492, 0.3, 1], [540, 506, 0.34, 0], [670, 498, 0.34, 0], [700, 512, 0.32, 1], [160, 526, 0.36, 1], [520, 528, 0.36, 0],
  // ทุ่งช่วงไกล (ขวา)
  [890, 482, 0.3, 0], [952, 478, 0.28, 1], [1012, 486, 0.3, 0], [1100, 486, 0.32, 1], [1140, 500, 0.3, 0], [1585, 496, 0.34, 1],
  [1080, 540, 0.42, 0], [1045, 566, 0.46, 1], [960, 600, 0.6, 0],
  // ทุ่งฝั่งขวาระหว่างถนนกับระบบไฟฟ้า
  [1070, 612, 0.55, 0], [1060, 700, 0.62, 1], [1150, 760, 0.6, 2],
  [1600, 600, 0.6, 1], [1600, 820, 0.8, 0],
  [1215, 830, 0.7, 2], [1330, 870, 0.8, 0], [1500, 880, 0.75, 1], [1400, 860, 0.6, 2],
  // ฝั่งซ้ายรอบสถานี
  [600, 600, 0.45, 1], [215, 735, 0.55, 1], [150, 690, 0.5, 2], [90, 650, 0.55, 1],
  [300, 650, 0.45, 2], [20, 760, 0.7, 2],
];
// พุ่มไม้ริมถนนช่วงใกล้
const ROADSIDE_BUSH_Y = [640, 690, 745, 805, 865];

function Tower({ x, base, h }: { x: number; base: number; h: number }) {
  const top = base - h;
  const w = h * 0.18;
  const a1 = top + h * 0.12;
  const a2 = top + h * 0.3;
  const lv = [0.25, 0.45, 0.62, 0.78];
  return (
    <g stroke={V('tower')} fill="none" strokeLinejoin="round">
      <path d={`M${x - w},${base} L${x - 3},${top} L${x + 3},${top} L${x + w},${base}`} strokeWidth={1.8} />
      {lv.map((f, i) => {
        const y1 = base - h * f;
        const y0 = base - h * (i === 0 ? 0 : lv[i - 1]);
        const wx = (yy: number) => 3 + (w - 3) * ((yy - top) / h);
        return <path key={i} d={`M${x - wx(y0)},${y0} L${x + wx(y1)},${y1} M${x + wx(y0)},${y0} L${x - wx(y1)},${y1} M${x - wx(y1)},${y1} H${x + wx(y1)}`} strokeWidth={0.9} />;
      })}
      <path d={`M${x - w * 1.7},${a1} H${x + w * 1.7} M${x - w * 2.1},${a2} H${x + w * 2.1}`} strokeWidth={1.8} />
      <path d={`M${x - w * 1.7},${a1} L${x},${a1 - 8} L${x + w * 1.7},${a1} M${x - w * 2.1},${a2} L${x},${a2 - 10} L${x + w * 2.1},${a2}`} strokeWidth={0.8} />
    </g>
  );
}

/** ท่อ (มีเงาสะท้อน) + เส้นประวิ่ง */
function Pipe({ d, color = '#22d3ee', w = 11, speed = 2.4 }: { d: string; color?: string; w?: number; speed?: number }) {
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} stroke={V('stroke')} strokeWidth={w + 2} />
      <path d={d} stroke={V('metal-d')} strokeWidth={w} />
      <path d={d} stroke={V('hi')} strokeOpacity={0.8} strokeWidth={w * 0.3} transform="translate(0,-2)" />
      <path d={d} stroke={color} strokeOpacity={0.85} strokeWidth={w * 0.22} className="sc-flow" style={{ animationDuration: `${speed}s` }} />
    </g>
  );
}

/** เส้นสัญญาณเรืองแสงจากแต่ละระบบเข้าหาศูนย์กลาง */
function Link({ d, color, delay = 0 }: { d: string; color: string; delay?: number }) {
  return (
    <g fill="none" strokeLinecap="round">
      <path d={d} stroke={color} strokeOpacity={0.12} strokeWidth={5} />
      <path d={d} stroke={color} strokeOpacity={0.75} strokeWidth={1.5} className="sc-flow" style={{ animationDelay: `${delay}s` }} />
    </g>
  );
}

/** ป้ายชื่อระบบ (เล็ก โปร่ง ไม่แย่งความสนใจจากฟอร์ม) */
function Label({ cx, cy, text, Icon, color, delay = 0 }: { cx: number; cy: number; text: string; Icon: LucideIcon; color: string; delay?: number }) {
  return (
    <foreignObject x={cx - 130} y={cy - 16} width={260} height={32} style={{ overflow: 'visible' }}>
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
        <div
          className="sc-bob"
          style={{
            animationDelay: `${delay}s`,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            whiteSpace: 'nowrap',
            padding: '3px 9px 3px 4px',
            borderRadius: 999,
            background: V('label-bg'),
            color: V('label-text'),
            border: `1px solid ${V('label-border')}`,
            boxShadow: '0 2px 8px rgba(15,23,42,.08)',
            fontSize: 12.5,
            fontWeight: 500,
            lineHeight: 1.2,
          }}
        >
          <span style={{ display: 'inline-flex', padding: 3, borderRadius: 999, background: `${color}26`, color }}>
            <Icon size={11} strokeWidth={2.4} />
          </span>
          {text}
        </div>
      </div>
    </foreignObject>
  );
}

/* ---------- มุมมองหน้าตรง (เหมือนตู้ไฟฟ้า / Boiler ฝั่งขวา): เห็นด้านหน้า + ด้านบนเป็นแถบบาง ๆ ---------- */

/** x = แนวนอน, z = ความสูง, y = ความลึก (ลึกเข้าไป = ขยับขึ้นบนจอ k เท่า) */
type Fv = { p: (x: number, y: number, z: number) => [number, number]; s: number; k: number };
const makeFront = (ox: number, oy: number, s = 1, k = 0.3): Fv => ({
  p: (x, y, z) => [ox + x * s, oy - z * s - y * s * k],
  s,
  k,
});
const rectPts = (F: Fv, x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) =>
  [F.p(x1, y1, z1), F.p(x2, y1, z1), F.p(x2, y2, z2), F.p(x1, y2, z2)].map((q) => q.join(',')).join(' ');

/** กล่อง: หน้า (y) + หลังคา/ด้านบน */
function FBox({ F, x, y = 0, z = 0, w, d, h, kind = 'con', rx = 0 }: { F: Fv; x: number; y?: number; z?: number; w: number; d: number; h: number; kind?: 'con' | 'met' | 'roof'; rx?: number }) {
  const [fx, fy] = F.p(x, y, z + h);
  return (
    <g stroke={V('stroke')} strokeWidth={0.7} strokeLinejoin="round">
      <polygon points={rectPts(F, x, y, z + h, x + w, y + d, z + h)} fill={V(`${kind}-t`)} />
      <rect x={fx} y={fy} width={w * F.s} height={h * F.s} rx={rx} fill={kind === 'met' ? 'url(#sc-box)' : V(`${kind}-l`)} />
    </g>
  );
}

/** บ่อเปิดด้านบน: ผนังหน้า + ขอบบน + ผนังด้านในฝั่งหลัง + ผิวน้ำ */
function FBasin({ F, x, w, d, h, t = 5, water = 'url(#sc-water)', children }: { F: Fv; x: number; w: number; d: number; h: number; t?: number; water?: string; children?: React.ReactNode }) {
  const wl = h - 4;
  return (
    <g strokeLinejoin="round">
      <FBox F={F} x={x} w={w} d={d} h={h} />
      <polygon points={rectPts(F, x + t, d - t, wl, x + w - t, d - t, h)} fill={V('con-r')} />
      <polygon points={rectPts(F, x + t, t, wl, x + w - t, d - t, wl)} fill={water} />
      {/* เส้นแบ่งแผ่นผนังหน้า */}
      {Array.from({ length: Math.floor(w / 40) - 1 }).map((_, i) => {
        const [lx, ly] = F.p(x + 40 * (i + 1), 0, 0);
        return <line key={i} x1={lx} y1={ly} x2={lx} y2={ly - h * F.s} stroke={V('stroke')} strokeOpacity={0.25} />;
      })}
      {children}
    </g>
  );
}

/** ถังทรงกระบอกตั้ง (หน้าตรง) */
function FCyl({ F, x, y = 0, z = 0, r, h, fill = 'url(#sc-cyl)', top, dome = false }: { F: Fv; x: number; y?: number; z?: number; r: number; h: number; fill?: string; top?: string; dome?: boolean }) {
  const [cx, cyT] = F.p(x, y, z + h);
  const [, cyB] = F.p(x, y, z);
  const rx = r * F.s;
  const ry = r * F.s * F.k;
  return (
    <g stroke={V('stroke')} strokeWidth={0.7}>
      <Shadow cx={cx + rx * 0.3} cy={cyB + 2} rx={rx * 1.4} ry={ry * 1.6 + 3} o={0.8} stroke="none" />
      <path d={`M${cx - rx},${cyT} V${cyB} A${rx},${ry} 0 0 0 ${cx + rx},${cyB} V${cyT}Z`} fill={fill} />
      {dome ? (
        <path d={`M${cx - rx},${cyT} A${rx},${ry} 0 0 0 ${cx + rx},${cyT} A${rx},${rx * 0.75} 0 0 0 ${cx - rx},${cyT}Z`} fill={fill} />
      ) : (
        <ellipse cx={cx} cy={cyT} rx={rx} ry={ry} fill={top ?? V('met-t')} />
      )}
    </g>
  );
}

/** วงรีบนระนาบแนวนอน (วงน้ำกระเพื่อม / แขนกวาดในบ่อกลม) */
function FDisc({ F, x, y, z, children }: { F: Fv; x: number; y: number; z: number; children: React.ReactNode }) {
  const [cx, cy] = F.p(x, y, z);
  return <g transform={`translate(${cx},${cy}) scale(${F.s},${F.s * F.k})`}>{children}</g>;
}

/** ท่อทรงกระบอกนอน (เหมือนถัง Boiler): แถบไล่สีแนวตั้ง + ฝาปลายสองข้าง */
function FTube({ F, x1, x2, y = 0, z, d, fill = 'url(#sc-cyl-h)', cap = 'url(#sc-frp)' }: { F: Fv; x1: number; x2: number; y?: number; z: number; d: number; fill?: string; cap?: string }) {
  const [ax, ay] = F.p(x1, y, z + d);
  const w = (x2 - x1) * F.s;
  const hh = d * F.s;
  return (
    <g stroke={V('stroke')} strokeWidth={0.6}>
      <rect x={ax} y={ay} width={w} height={hh} rx={hh / 2} fill={fill} />
      <rect x={ax - 2 * F.s} y={ay - 1} width={6 * F.s} height={hh + 2} rx={2} fill={cap} />
      <rect x={ax + w - 4 * F.s} y={ay - 1} width={6 * F.s} height={hh + 2} rx={2} fill={cap} />
    </g>
  );
}

/* ---------- ระบบน้ำ 3 ระบบ (หน้าตรง) ---------- */

/** ระบบประปา: โรงสูบ + บ่อพักน้ำคอนกรีต + ปั๊ม 2 ตัว */
function WaterSupplyPlant({ ox, oy, s }: { ox: number; oy: number; s: number }) {
  const F = makeFront(ox, oy, s);
  const [gx, gy] = F.p(150, 0, 0);
  return (
    <g>
      <Shadow cx={gx} cy={gy + 4} rx={175 * s} ry={14 * s} />
      {/* โรงสูบ */}
      <FBox F={F} x={0} w={72} d={44} h={50} />
      <FBox F={F} x={-6} y={-4} z={50} w={84} d={52} h={6} kind="roof" />
      {(() => {
        const [dx, dy] = F.p(44, 0, 30);
        const [wx1, wy] = F.p(8, 0, 38);
        return (
          <g>
            <rect x={dx} y={dy} width={18 * s} height={30 * s} rx={1.5} fill={V('dark-l')} />
            <rect x={dx + 2 * s} y={dy + 2 * s} width={14 * s} height={10 * s} rx={1} fill={V('glass')} opacity={0.5} />
            <rect x={wx1} y={wy} width={26 * s} height={14 * s} rx={1.5} fill={V('glass')} stroke={V('stroke')} strokeWidth={0.6} />
            <line x1={wx1 + 13 * s} y1={wy} x2={wx1 + 13 * s} y2={wy + 14 * s} stroke={V('stroke')} strokeWidth={0.6} />
            <circle cx={dx + 24 * s} cy={dy + 4 * s} r={2.2 * s} fill="#12b76a" className="sc-blink" />
          </g>
        );
      })()}
      {/* บ่อพักน้ำ */}
      <FBasin F={F} x={88} w={160} d={70} h={26}>
        {[0, 1, 2].map((i) => (
          <FDisc key={i} F={F} x={168} y={35} z={22}>
            <ellipse rx={60} ry={28} fill="none" stroke="#fff" strokeOpacity={0.75} strokeWidth={1.3 / s} className="sc-ripple" style={{ animationDelay: `${i * -1.3}s` }} />
          </FDisc>
        ))}
      </FBasin>
      {/* ปั๊ม 2 ตัว + ท่อ */}
      <FTube F={F} x1={248} x2={300} z={8} d={8} fill={V('tube')} cap={V('stroke')} />
      <FCyl F={F} x={266} y={-6} r={7} h={22} fill="url(#sc-pump)" top={V('pump-t')} />
      <FCyl F={F} x={288} y={-6} r={7} h={22} fill="url(#sc-pump)" top={V('pump-t')} />
    </g>
  );
}

/** Purified Water: แท่นสแตนเลส + ถังกรอง FRP 2 ใบ + ตู้ควบคุม + แร็คเมมเบรน RO + ถังน้ำบริสุทธิ์ */
function PurifiedSkid({ ox, oy, s }: { ox: number; oy: number; s: number }) {
  const F = makeFront(ox, oy, s);
  const [gx, gy] = F.p(95, 0, 0);
  return (
    <g>
      <Shadow cx={gx} cy={gy + 4} rx={115 * s} ry={12 * s} />
      <FBox F={F} x={0} w={192} d={50} h={7} kind="met" />
      {/* ถังกรอง FRP */}
      <FCyl F={F} x={20} y={25} z={7} r={12} h={64} fill="url(#sc-frp)" dome />
      <FCyl F={F} x={48} y={25} z={7} r={12} h={64} fill="url(#sc-frp)" dome />
      {/* แร็คเมมเบรน RO */}
      {[82, 148].map((x) => {
        const [a, b] = F.p(x, 20, 7);
        return <line key={x} x1={a} y1={b} x2={a} y2={b - 60 * s} stroke={V('stroke')} strokeWidth={2.2} />;
      })}
      {[12, 25, 38, 51].map((z) => (
        <FTube key={z} F={F} x1={80} x2={150} y={20} z={z} d={9} fill="url(#sc-cyl-h)" />
      ))}
      {/* ตู้ควบคุม */}
      <FBox F={F} x={62} y={-4} z={7} w={20} d={8} h={42} kind="met" rx={1.5} />
      {(() => {
        const [px, py] = F.p(65, -4, 44);
        return (
          <g>
            <rect x={px} y={py} width={14 * s} height={10 * s} rx={1} fill={V('screen')} />
            <circle cx={px + 4 * s} cy={py + 18 * s} r={1.8 * s} fill="#12b76a" className="sc-blink" />
            <circle cx={px + 10 * s} cy={py + 18 * s} r={1.8 * s} fill="#0ba5ec" className="sc-blink" style={{ animationDelay: '-1s' }} />
          </g>
        );
      })()}
      {/* ถังน้ำบริสุทธิ์ + หลอดแก้วดูระดับ */}
      <FCyl F={F} x={172} y={25} z={7} r={17} h={58} dome />
      {(() => {
        const [gx2, gy2] = F.p(180, 8, 14);
        return (
          <g>
            <rect x={gx2} y={gy2 - 40 * s} width={5 * s} height={40 * s} rx={2.5 * s} fill={V('glass')} stroke={V('stroke')} strokeWidth={0.5} />
            <rect x={gx2 + 1 * s} y={gy2 - 32 * s} width={3 * s} height={31 * s} rx={1.5 * s} fill="#38bdf8" className="sc-level" />
          </g>
        );
      })()}
      {/* ท่อเล็กเชื่อม */}
      <FTube F={F} x1={30} x2={62} y={24} z={18} d={4} fill={V('tube')} cap={V('stroke')} />
      <FTube F={F} x1={150} x2={160} y={20} z={30} d={4} fill={V('tube')} cap={V('stroke')} />
    </g>
  );
}

/** บำบัดน้ำเสีย: บ่อเติมอากาศ (ฟองอากาศ + ทางเดิน) + บ่อตกตะกอนกลมมีแขนกวาดหมุน */
function WastewaterPlant({ ox, oy, s }: { ox: number; oy: number; s: number }) {
  const F = makeFront(ox, oy, s);
  const [gx, gy] = F.p(170, 0, 0);
  const fizz: [number, number][] = [
    [18, 14], [40, 48], [62, 22], [86, 54], [108, 16], [130, 46], [152, 24], [174, 52], [194, 18], [28, 34], [118, 32], [182, 38], [72, 40], [160, 10],
  ];
  return (
    <g>
      <Shadow cx={gx} cy={gy + 6} rx={230 * s} ry={16 * s} />
      {/* บ่อเติมอากาศ */}
      <FBasin F={F} x={0} w={216} d={64} h={34} t={6} water="url(#sc-waste)">
        {fizz.map(([x, y], i) => {
          const [fx, fy] = F.p(x, y, 30);
          return <ellipse key={i} cx={fx} cy={fy} rx={5 * s} ry={1.8 * s} fill="#fff" fillOpacity={0.8} className="sc-fizz" style={{ animationDelay: `${(i * -0.37) % 1.8}s` }} />;
        })}
        {/* ทางเดินกลางบ่อ + ราว + เครื่องเป่าอากาศ */}
        <polygon points={rectPts(F, 0, 28, 34, 216, 36, 34)} fill={V('met-t')} stroke={V('stroke')} strokeWidth={0.6} />
        {(() => {
          const [a1, b1] = F.p(0, 28, 42);
          const [a2] = F.p(216, 28, 42);
          return <line x1={a1} y1={b1} x2={a2} y2={b1} stroke={V('stroke')} strokeWidth={1.2} />;
        })()}
        {[0, 54, 108, 162, 216].map((x) => {
          const [a, b] = F.p(x, 28, 34);
          return <line key={x} x1={a} y1={b} x2={a} y2={b - 8 * s} stroke={V('stroke')} strokeWidth={1} />;
        })}
        <FBox F={F} x={96} y={28} z={34} w={18} d={8} h={10} kind="met" />
      </FBasin>
      {/* ท่อ บ่อเติมอากาศ → บ่อตกตะกอน */}
      <FTube F={F} x1={216} x2={244} z={12} d={8} fill={V('tube')} cap={V('stroke')} />
      {/* บ่อตกตะกอน (กลม) */}
      <FCyl F={F} x={306} y={20} r={62} h={26} fill="url(#sc-cyl)" top={V('con-t')} />
      <FDisc F={F} x={306} y={20} z={26}>
        <circle r={55} fill="url(#sc-clar)" />
        <circle r={34} fill="none" stroke="#fff" strokeOpacity={0.3} strokeWidth={1} />
        <g className="sc-spin">
          <rect x={-55} y={-3} width={110} height={6} rx={1} fill={V('met-t')} stroke={V('stroke')} strokeWidth={0.6} />
        </g>
        <circle r={8} fill={V('met-t')} stroke={V('stroke')} strokeWidth={0.6} />
      </FDisc>
    </g>
  );
}

/**
 * เสาไฟ LED สีขาวประจำสถานี — หัวโคมหันเข้าหาสถานี (dir), ลำแสงส่องไปที่ target
 * โหมดสว่าง: ไฟดับ / โหมดมืด: ไฟติด (--sc-lamp-op)
 */
function Lamp({ x, y, h, dir = 1, target }: { x: number; y: number; h: number; dir?: 1 | -1; target: { x: number; y: number; w: number } }) {
  const top = y - h;
  const hx = x + dir * h * 0.3; // ปลายแขน (หัวโคม)
  const hy = top + h * 0.04;
  const hw = h * 0.16;
  const on = { opacity: 'var(--sc-lamp-op)' } as const;
  const mx = (hx + target.x) / 2;
  const my = (hy + target.y) / 2;
  const dist = Math.hypot(target.x - hx, target.y - hy);
  const ang = (Math.atan2(target.y - hy, target.x - hx) * 180) / Math.PI - 90;
  return (
    <g>
      {/* แสงฟุ้งจากหัวโคมลงไปที่สถานี (ไม่มีขอบ) — ติดเฉพาะโหมดมืด */}
      <ellipse
        cx={mx}
        cy={my}
        rx={Math.max(target.w * 0.42, h * 0.45)}
        ry={dist * 0.62}
        transform={`rotate(${ang} ${mx} ${my})`}
        fill="url(#sc-lamp-haze)"
        style={on}
        pointerEvents="none"
      />
      {/* เสา + แขน + หัวโคม (เอียงลงเล็กน้อยไปทางสถานี) */}
      <path d={`M${x},${y} V${top + 6} Q${x},${top} ${x + dir * 6},${top} L${hx},${hy - 2}`} fill="none" stroke={V('pole')} strokeWidth={Math.max(1.4, h * 0.03)} strokeLinecap="round" />
      <rect x={x - h * 0.025} y={y - h * 0.08} width={h * 0.05} height={h * 0.08} rx={1} fill={V('pole')} />
      <g transform={`rotate(${dir * 12} ${hx} ${hy})`}>
        <rect x={hx - hw / 2} y={hy - 2} width={hw} height={Math.max(3, h * 0.045)} rx={2} fill={V('pole')} />
        <rect x={hx - hw * 0.4} y={hy + Math.max(3, h * 0.045) - 3} width={hw * 0.8} height={2.2} rx={1.1} fill={V('led')} />
      </g>
      {/* วงเรืองรอบหัวโคม: ชั้นนอกนุ่ม + แกนกลางสว่าง */}
      <g style={on} pointerEvents="none">
        <circle cx={hx} cy={hy + 3} r={h * 0.26} fill="url(#sc-lamp-glow)" className="sc-lamp" />
        <circle cx={hx} cy={hy + 2} r={Math.max(1.6, h * 0.022)} fill="#ffffff" />
      </g>
    </g>
  );
}

/** แสงไฟที่ตกบนสถานี: ทำให้ตัวสถานีสว่างขึ้นในโหมดมืด (blend แบบ screen) */
function StationLight({ cx, cy, rx, ry }: { cx: number; cy: number; rx: number; ry: number }) {
  return (
    <ellipse
      cx={cx}
      cy={cy}
      rx={rx}
      ry={ry}
      fill="url(#sc-station-light)"
      pointerEvents="none"
      style={{ opacity: 'var(--sc-lamp-op)', mixBlendMode: 'screen' }}
    />
  );
}

/* ---------- ข้อมูลฉาก ---------- */

const BUILDINGS = [
  { x: 10, w: 48, h: 118 },
  { x: 62, w: 40, h: 176 },
  { x: 106, w: 54, h: 138 },
  { x: 164, w: 36, h: 214 },
  { x: 204, w: 58, h: 122 },
  { x: 266, w: 42, h: 168 },
  { x: 312, w: 52, h: 96 },
];

const STARS = [
  [120, 60], [260, 120], [420, 50], [560, 140], [700, 70], [860, 40], [980, 110], [1120, 60], [1420, 70], [1530, 140], [340, 200], [640, 210],
];

/* เสาไฟประจำสถานี: ตำแหน่งเสา + ทิศหัวโคม + จุดที่ส่อง / พื้นที่สถานีที่สว่างขึ้นในโหมดมืด */
const STATION_LAMPS: { x: number; y: number; h: number; dir: 1 | -1; target: { x: number; y: number; w: number }; light: { cx: number; cy: number; rx: number; ry: number } }[] = [
  // ระบบประปา
  { x: 8, y: 626, h: 100, dir: 1, target: { x: 150, y: 612, w: 260 }, light: { cx: 158, cy: 582, rx: 175, ry: 62 } },
  // Purified Water
  { x: 306, y: 716, h: 104, dir: 1, target: { x: 420, y: 702, w: 190 }, light: { cx: 420, cy: 655, rx: 125, ry: 72 } },
  // บำบัดน้ำเสีย
  { x: 420, y: 864, h: 118, dir: -1, target: { x: 250, y: 862, w: 330 }, light: { cx: 215, cy: 828, rx: 225, ry: 52 } },
  // โซลาร์เซลล์
  { x: 1104, y: 614, h: 108, dir: 1, target: { x: 1330, y: 604, w: 330 }, light: { cx: 1360, cy: 556, rx: 265, ry: 72 } },
  // ไฟฟ้า
  { x: 1414, y: 744, h: 104, dir: -1, target: { x: 1262, y: 742, w: 250 }, light: { cx: 1265, cy: 698, rx: 150, ry: 62 } },
  // Boiler
  { x: 1318, y: 874, h: 112, dir: 1, target: { x: 1445, y: 842, w: 230 }, light: { cx: 1442, cy: 790, rx: 135, ry: 62 } },
];

/* เส้นโยงจากจุดต่อของแต่ละระบบ → ศูนย์กลางบนถนน (ส่วนใหญ่วิ่งเข้าใต้การ์ด) */
const HUB: [number, number] = [800, 786];
const LINKS: { from: [number, number]; d: string; color: string }[] = [
  { from: [302, 596], d: 'M302,596 C450,600 610,700 788,782', color: '#0ba5ec' },
  { from: [520, 672], d: 'M520,672 C620,676 700,744 790,784', color: '#06b6d4' },
  { from: [400, 846], d: 'M400,846 C540,846 680,806 792,788', color: '#10b981' },
  { from: [1118, 590], d: 'M1118,590 C980,600 880,720 812,782', color: '#f59e0b' },
  { from: [1144, 700], d: 'M1144,700 C1020,706 900,760 810,784', color: '#eab308' },
  { from: [1324, 792], d: 'M1324,792 C1100,800 920,792 808,788', color: '#f97316' },
];


/* แผงโซลาร์ 2 แถว (มุมมองเอียง) */
function panelPts(x: number, y: number, w: number, h: number) {
  return `${x + 16},${y} ${x + w + 16},${y} ${x + w},${y + h} ${x},${y + h}`;
}
const ROW1 = Array.from({ length: 5 }, (_, i) => ({ x: 1150 + i * 84, y: 508, w: 76, h: 34 }));
const ROW2 = Array.from({ length: 5 }, (_, i) => ({ x: 1124 + i * 92, y: 558, w: 84, h: 40 }));
const PANELS = [...ROW1, ...ROW2];

function Panel({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const cols = 6;
  const rows = 3;
  const lines: string[] = [];
  for (let c = 1; c < cols; c++) lines.push(`M${x + 16 + (w * c) / cols},${y} L${x + (w * c) / cols},${y + h}`);
  for (let r = 1; r < rows; r++) {
    const yy = y + (h * r) / rows;
    const off = 16 * (1 - r / rows);
    lines.push(`M${x + off},${yy} H${x + w + off}`);
  }
  return (
    <g>
      <path d={`M${x + 14},${y + h} l2,15 M${x + w - 8},${y + h} l2,15 M${x + 26},${y + 4} l-4,${h + 10}`} stroke={V('stroke')} strokeWidth={2} />
      <polygon points={panelPts(x, y, w, h)} fill="url(#sc-panel)" stroke={V('panel-edge')} strokeWidth={1.6} strokeLinejoin="round" />
      <path d={lines.join(' ')} stroke={V('panel-line')} strokeOpacity={0.45} strokeWidth={0.7} />
    </g>
  );
}

export default function UtilityScene({ labels }: { labels: UtilitySceneLabels }) {
  return (
    <svg
      aria-hidden
      className="auth-scene absolute inset-0 h-full w-full"
      viewBox="0 0 1600 900"
      preserveAspectRatio="xMidYMax slice"
      style={{ fontFamily: 'inherit' }}
    >
      <defs>
        <linearGradient id="sc-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={V('sky1')} />
          <stop offset="0.62" stopColor={V('sky2')} />
          <stop offset="1" stopColor={V('sky3')} />
        </linearGradient>
        <linearGradient id="sc-haze" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={V('haze')} stopOpacity={0} />
          <stop offset="1" stopColor={V('haze')} stopOpacity={0.55} />
        </linearGradient>
        <linearGradient id="sc-cloud" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={V('cloud')} />
          <stop offset="1" stopColor={V('cloud-b')} />
        </linearGradient>
        <linearGradient id="sc-mtn-far" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={V('mtn1')} />
          <stop offset="1" stopColor={V('sky3')} />
        </linearGradient>
        <linearGradient id="sc-mtn-mid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={V('mtn2')} />
          <stop offset="1" stopColor={V('mtn2b')} />
        </linearGradient>
        <linearGradient id="sc-bld" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={V('building')} />
          <stop offset="1" stopColor={V('building-b')} />
        </linearGradient>
        <linearGradient id="sc-grass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={V('grass1')} />
          <stop offset="1" stopColor={V('grass2')} />
        </linearGradient>
        <linearGradient id="sc-pad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={V('pad1')} />
          <stop offset="1" stopColor={V('pad2')} />
        </linearGradient>
        <linearGradient id="sc-road" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={V('road1')} />
          <stop offset="1" stopColor={V('road2')} />
        </linearGradient>
        <linearGradient id="sc-cyl" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={V('metal-dd')} />
          <stop offset="0.28" stopColor={V('hi')} />
          <stop offset="0.55" stopColor={V('metal')} />
          <stop offset="1" stopColor={V('metal-dd')} />
        </linearGradient>
        <linearGradient id="sc-cyl-h" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={V('metal')} />
          <stop offset="0.3" stopColor={V('hi')} />
          <stop offset="1" stopColor={V('metal-dd')} />
        </linearGradient>
        <linearGradient id="sc-box" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={V('hi')} />
          <stop offset="1" stopColor={V('metal-d')} />
        </linearGradient>
        <linearGradient id="sc-gen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={V('gen-hi')} />
          <stop offset="1" stopColor={V('gen')} />
        </linearGradient>
        <radialGradient id="sc-water" cx="0.4" cy="0.35" r="0.75">
          <stop offset="0" stopColor={V('water-hi')} />
          <stop offset="1" stopColor={V('water')} />
        </radialGradient>
        <radialGradient id="sc-waste" cx="0.4" cy="0.35" r="0.75">
          <stop offset="0" stopColor={V('waste-hi')} />
          <stop offset="1" stopColor={V('waste')} />
        </radialGradient>
        <linearGradient id="sc-panel" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={V('panel-a')} />
          <stop offset="0.55" stopColor={V('panel-b')} />
          <stop offset="1" stopColor={V('panel-a')} />
        </linearGradient>
        <radialGradient id="sc-leaf" cx="0.35" cy="0.3" r="0.8">
          <stop offset="0" stopColor={V('leaf1')} />
          <stop offset="1" stopColor={V('leaf2')} />
        </radialGradient>
        <radialGradient id="sc-shadow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor={V('shadow')} stopOpacity={0.55} />
          <stop offset="1" stopColor={V('shadow')} stopOpacity={0} />
        </radialGradient>
        <linearGradient id="sc-shine" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity={0} />
          <stop offset="0.5" stopColor="#fff" stopOpacity={0.4} />
          <stop offset="1" stopColor="#fff" stopOpacity={0} />
        </linearGradient>
        <radialGradient id="sc-sun" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor={V('sun')} stopOpacity={0.6} />
          <stop offset="0.4" stopColor={V('sun')} stopOpacity={0.18} />
          <stop offset="1" stopColor={V('sun')} stopOpacity={0} />
        </radialGradient>
        <radialGradient id="sc-sun-disc" cx="0.45" cy="0.4" r="0.6">
          <stop offset="0" stopColor="#ffffff" stopOpacity={0.95} />
          <stop offset="1" stopColor={V('sun')} />
        </radialGradient>
        <linearGradient id="sc-frp" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={V('frp-d')} />
          <stop offset="0.3" stopColor={V('frp-hi')} />
          <stop offset="1" stopColor={V('frp-d')} />
        </linearGradient>
        <linearGradient id="sc-pump" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={V('pump-d')} />
          <stop offset="0.35" stopColor={V('pump-hi')} />
          <stop offset="1" stopColor={V('pump-d')} />
        </linearGradient>
        <radialGradient id="sc-clar" cx="0.4" cy="0.35" r="0.75">
          <stop offset="0" stopColor={V('clar-hi')} />
          <stop offset="1" stopColor={V('clar')} />
        </radialGradient>
        <radialGradient id="sc-lamp-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffffff" stopOpacity={0.7} />
          <stop offset="0.25" stopColor="#f4f7ff" stopOpacity={0.28} />
          <stop offset="0.6" stopColor="#e9efff" stopOpacity={0.07} />
          <stop offset="1" stopColor="#ffffff" stopOpacity={0} />
        </radialGradient>
        <radialGradient id="sc-lamp-haze" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#f2f6ff" stopOpacity={0.17} />
          <stop offset="0.5" stopColor="#f2f6ff" stopOpacity={0.08} />
          <stop offset="1" stopColor="#f2f6ff" stopOpacity={0} />
        </radialGradient>
        <radialGradient id="sc-station-light" cx="0.5" cy="0.45" r="0.5">
          <stop offset="0" stopColor="#ffffff" stopOpacity={0.24} />
          <stop offset="0.55" stopColor="#e8efff" stopOpacity={0.1} />
          <stop offset="1" stopColor="#ffffff" stopOpacity={0} />
        </radialGradient>
        <radialGradient id="sc-lamp-pool" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffffff" stopOpacity={0.22} />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity={0.09} />
          <stop offset="1" stopColor="#ffffff" stopOpacity={0} />
        </radialGradient>
        <radialGradient id="sc-moon" cx="0.38" cy="0.35" r="0.75">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor={V('moon')} />
        </radialGradient>
        <radialGradient id="sc-moon-shade" cx="0.3" cy="0.28" r="0.85">
          <stop offset="0.55" stopColor={V('moon-shade')} stopOpacity={0} />
          <stop offset="1" stopColor={V('moon-shade')} stopOpacity={0.38} />
        </radialGradient>
        <clipPath id="sc-moon-clip">
          <circle cx={1270} cy={215} r={44} />
        </clipPath>
        <linearGradient id="sc-contrail" x1="1" y1="0" x2="0" y2="0">
          <stop offset="0" stopColor={V('contrail')} stopOpacity={0.85} />
          <stop offset="1" stopColor={V('contrail')} stopOpacity={0} />
        </linearGradient>
        <clipPath id="sc-panels-clip">
          {PANELS.map((p, i) => (
            <polygon key={i} points={panelPts(p.x, p.y, p.w, p.h)} />
          ))}
        </clipPath>
      </defs>

      {/* ===== ท้องฟ้า ===== */}
      <rect width={1600} height={900} fill="url(#sc-sky)" />
      <g fill="#fff" style={{ opacity: 'var(--sc-star-op)' }}>
        {STARS.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 1.6 : 1} className="sc-blink" style={{ animationDelay: `${i * -0.7}s` }} />
        ))}
      </g>
      {/* ดวงอาทิตย์ (โหมดสว่าง) / พระจันทร์ (โหมดมืด) — ตำแหน่งเดียวกัน ต่ำลงมาให้เห็นชัดบนจอกว้าง */}
      <circle cx={1270} cy={215} r={210} fill="url(#sc-sun)" className="sc-glow" />
      <circle cx={1270} cy={215} r={44} fill="url(#sc-sun-disc)" style={{ opacity: 'var(--sc-sun-op)' }} />
      <Moon cx={1270} cy={215} r={44} />

      {/* เมฆชั้นไกล (เล็ก/ช้า) */}
      <Cloud x={0} y={150} s={0.42} dur={200} delay={-30} />
      <Cloud x={0} y={45} s={0.5} dur={185} delay={-120} />
      <Cloud x={0} y={235} s={0.38} dur={220} delay={-170} />
      <Cloud x={0} y={95} s={0.35} dur={240} delay={-60} />

      {/* เครื่องบิน: ลำใหญ่บินไปทางขวา, ลำเล็กไกล ๆ บินกลับทาง */}
      <Airplane y={205} s={0.42} dur={90} delay={-55} dir={-1} />

      {/* เมฆชั้นใกล้ */}
      <Cloud x={0} y={110} s={1} dur={110} delay={-20} />
      <Cloud x={0} y={190} s={0.6} dur={150} delay={-80} />
      <Cloud x={0} y={70} s={0.8} dur={130} delay={-50} />
      <Cloud x={0} y={260} s={0.7} dur={140} delay={-105} />
      <Cloud x={0} y={30} s={0.65} dur={160} delay={-140} />
      <Cloud x={0} y={175} s={0.5} dur={175} delay={-10} />
      <Cloud x={0} y={15} s={0.9} dur={145} delay={-95} />
      <Cloud x={0} y={140} s={0.55} dur={195} delay={-150} />

      {/* เครื่องบินลำใหญ่: อยู่หน้าเมฆชั้นใกล้ และต่ำลงมาให้เห็นทั้งลำบนจอกว้าง */}
      <Airplane y={228} s={0.85} dur={55} delay={-12} />

      {/* ===== ภูเขาไกล + เมือง ===== */}
      <path d="M0,470 L0,372 C150,330 260,350 380,336 C520,318 620,372 760,360 C900,345 1010,292 1160,312 C1300,330 1420,270 1600,292 L1600,470Z" fill="url(#sc-mtn-far)" />
      <g>
        {BUILDINGS.map((b, i) => (
          <g key={i}>
            <rect x={b.x} y={HORIZON - b.h} width={b.w} height={b.h} fill="url(#sc-bld)" />
            <rect x={b.x + b.w - 8} y={HORIZON - b.h} width={8} height={b.h} fill={V('building-side')} />
            {i % 2 === 0 && <rect x={b.x + b.w / 2 - 1} y={HORIZON - b.h - 14} width={2} height={14} fill={V('building-side')} />}
            {Array.from({ length: Math.floor((b.h - 18) / 16) }).map((_, r) =>
              Array.from({ length: Math.floor((b.w - 12) / 10) }).map((__, c) => (
                <rect
                  key={`${r}-${c}`}
                  x={b.x + 5 + c * 10}
                  y={HORIZON - b.h + 9 + r * 16}
                  width={5}
                  height={8}
                  fill={V('window')}
                  opacity={(r * 7 + c * 3 + i) % 5 === 0 ? 0.25 : 0.75}
                />
              )),
            )}
          </g>
        ))}
      </g>
      <path d="M0,470 C150,450 330,462 520,446 C620,438 700,452 780,470Z" fill="url(#sc-mtn-mid)" opacity={0.7} />
      <path d="M800,470 C920,430 1080,418 1250,432 C1400,446 1500,402 1600,410 L1600,470Z" fill="url(#sc-mtn-mid)" />

      {/* หอถังน้ำ + ถังสูง (ระยะกลาง) */}
      <g>
        <g stroke={V('tower')} strokeWidth={2} fill="none">
          <path d="M452,402 L440,470 M488,402 L500,470 M447,430 L493,430 M444,452 L496,452 M447,430 L496,452 M493,430 L444,452" strokeWidth={1.4} />
        </g>
        <rect x={432} y={332} width={76} height={72} rx={8} fill="url(#sc-cyl)" stroke={V('stroke')} strokeWidth={1} />
        <path d="M428,336 Q470,300 512,336 Z" fill="url(#sc-box)" stroke={V('stroke')} strokeWidth={1} />
        <rect x={444} y={350} width={52} height={40} rx={3} fill="url(#sc-water)" opacity={0.75} />
        <rect x={444} y={354} width={52} height={3} fill="#fff" opacity={0.55} className="sc-level" />
      </g>

      {/* ===== เสาไฟฟ้าแรงสูง ===== */}
      <Tower x={1170} base={HORIZON} h={110} />
      <Tower x={1340} base={HORIZON} h={175} />
      <Tower x={1510} base={HORIZON} h={215} />
      <g fill="none" stroke={V('tower')} strokeWidth={0.9}>
        <path d="M1131,373 Q1250,398 1281,381 M1209,373 Q1300,402 1399,381 M1281,381 Q1420,410 1433,367 M1399,381 Q1480,412 1587,367 M1587,367 Q1600,372 1620,370" />
      </g>
      <path d="M1209,373 Q1300,402 1399,381 Q1480,412 1587,367 Q1600,372 1620,370" fill="none" stroke="#fbbf24" strokeWidth={1.8} strokeLinecap="round" className="sc-spark" />

      {/* หมอกบรรยากาศที่เส้นขอบฟ้า → ให้ระยะลึก */}
      <rect x={0} y={250} width={1600} height={222} fill="url(#sc-haze)" />

      {/* แนวต้นไม้เตี้ยตลอดขอบฟ้า */}
      {TREE_BELT.map((x, i) =>
        i % 3 === 1 ? (
          <Pine key={`belt${x}`} x={x} y={HORIZON + 2} s={0.3 + (i % 2) * 0.05} />
        ) : (
          <Tree key={`belt${x}`} x={x} y={HORIZON + 2} s={0.24 + (i % 4) * 0.025} />
        )
      )}
      {/* ต้นไม้ไกล */}
      {[380, 560, 610, 700, 735, 905, 940, 1020, 1075, 1255, 1300, 1420, 1480, 1580].map((x, i) => (
        <Tree key={x} x={x} y={HORIZON + 2} s={0.38 + (i % 3) * 0.06} />
      ))}


      {/* ===== พื้นดิน ===== */}
      <rect x={0} y={HORIZON} width={1600} height={430} fill="url(#sc-grass)" />
      {/* ลานคอนกรีตโซนระบบน้ำ (ขอบไม่ตรง ให้ดูเป็นธรรมชาติ) */}
      <path d="M0,560 C120,548 260,560 380,552 C470,546 560,560 640,556 L560,900 L0,900Z" fill="url(#sc-pad)" opacity={0.85} />

      {/* กอหญ้าทั่วทุ่ง (อยู่ใต้ต้นไม้/สถานี) */}
      {GRASS.map(([x, y, sc]) => (
        <Grass key={`gr${x}-${y}`} x={x} y={y} s={sc} />
      ))}

      {/* ป่าเล็กกลางทุ่ง / หลังโรงประปา (อยู่หลังถนนและสถานี) */}
      {GROVES.map(([x, y, sc, pine]) => (pine ? <Pine key={`g${x}-${y}`} x={x} y={y} s={sc} /> : <Tree key={`g${x}-${y}`} x={x} y={y} s={sc} />))}

      {/* ===== ถนน ===== */}
      <path d="M778,470 L822,470 L1160,900 L440,900Z" fill={V('shoulder')} />
      <path d="M786,470 L814,470 L1120,900 L480,900Z" fill="url(#sc-road)" />
      <path d="M788,470 L496,900 M812,470 L1104,900" stroke="#ffffff" strokeOpacity={0.7} strokeWidth={2.5} fill="none" />
      <path d="M800,470 L800,900" stroke="#fde68a" strokeOpacity={0.85} strokeWidth={5} className="sc-road-line" />

      {/* ต้นไม้ริมถนนสองฝั่ง (ช่วงไกล) */}
      {ROADSIDE_Y.map((y, i) => {
        const off = 16 + (y - HORIZON) * 0.35;
        const sc = 0.26 + (y - HORIZON) * 0.0042;
        return (
          <g key={`rs${y}`}>
            {i % 2 ? <Pine x={786 - (y - HORIZON) * ROAD_K - off} y={y} s={sc * 1.1} /> : <Tree x={786 - (y - HORIZON) * ROAD_K - off} y={y} s={sc} />}
            {i % 2 ? <Tree x={814 + (y - HORIZON) * ROAD_K + off} y={y} s={sc} /> : <Pine x={814 + (y - HORIZON) * ROAD_K + off} y={y} s={sc * 1.1} />}
          </g>
        );
      })}

      {/* แสงไฟตกพื้นรอบสถานี (ใต้ตัวสถานี) */}
      {STATION_LAMPS.map((l, i) => (
        <ellipse key={`pool${i}`} cx={l.target.x} cy={l.target.y - 4} rx={l.target.w * 0.62} ry={l.target.w * 0.13} fill="url(#sc-lamp-pool)" style={{ opacity: 'var(--sc-lamp-op)' }} />
      ))}

      {/* ===== เส้นโยงจากแต่ละระบบ (โค้งเข้าหาศูนย์กลางบนถนน) ===== */}
      {LINKS.map((l, i) => (
        <Link key={i} d={l.d} color={l.color} delay={i * -0.45} />
      ))}
      {LINKS.map((l, i) => (
        <g key={`n${i}`}>
          <circle cx={l.from[0]} cy={l.from[1]} r={6} fill={l.color} opacity={0.2} />
          <circle cx={l.from[0]} cy={l.from[1]} r={3} fill="#fff" stroke={l.color} strokeWidth={1.8} />
        </g>
      ))}
      <circle cx={HUB[0]} cy={HUB[1]} r={16} fill="#465fff" opacity={0.25} className="sc-ping" />
      <circle cx={HUB[0]} cy={HUB[1]} r={7} fill="#fff" stroke="#465fff" strokeWidth={3} />

      {/* ===== ระบบน้ำ (ซ้าย) — วาดจากไกลไปใกล้ ===== */}
      {[[340, 600, 0.55], [12, 640, 0.6], [270, 760, 0.6], [470, 770, 0.75], [520, 610, 0.5]].map(([x, y, sc]) => (
        <Tree key={`l${x}`} x={x} y={y} s={sc} />
      ))}
      <WaterSupplyPlant ox={26} oy={612} s={0.88} />
      {/* ท่อประปา → Purified Water */}
      <Pipe d="M292,604 C312,612 314,660 326,688" w={7} speed={2.6} />
      <PurifiedSkid ox={322} oy={700} s={1} />
      <Tree x={540} y={700} s={0.55} />
      <Tree x={34} y={706} s={0.7} />
      <WastewaterPlant ox={28} oy={858} s={1} />

      {/* ===== พลังงาน (ขวา) ===== */}
      <Tree x={1095} y={560} s={0.5} />
      <Shadow cx={1330} cy={552} rx={220} ry={10} o={0.7} />
      <Shadow cx={1330} cy={608} rx={240} ry={12} o={0.7} />
      {PANELS.map((p, i) => (
        <Panel key={i} {...p} />
      ))}
      <g clipPath="url(#sc-panels-clip)">
        <rect x={1080} y={480} width={110} height={160} fill="url(#sc-shine)" className="sc-shine" />
      </g>

      {/* ไฟฟ้า: อินเวอร์เตอร์ + ตู้เครื่องกำเนิดไฟฟ้า */}
      <g transform="translate(-92,34)">
        <g fill="none" strokeLinecap="round">
          <path d="M1262,584 V628" stroke="#f59e0b" strokeOpacity={0.25} strokeWidth={5} />
          <path d="M1262,584 V628" stroke="#f59e0b" strokeWidth={1.6} className="sc-flow" />
          <path d="M1290,668 H1316" stroke="#f59e0b" strokeOpacity={0.25} strokeWidth={5} />
          <path d="M1290,668 H1316" stroke="#f59e0b" strokeWidth={1.6} className="sc-flow" />
        </g>
        <Shadow cx={1266} cy={704} rx={40} ry={7} />
        <rect x={1238} y={628} width={52} height={72} rx={6} fill="url(#sc-box)" stroke={V('stroke')} strokeWidth={1} />
        <rect x={1247} y={638} width={34} height={13} rx={2} fill={V('screen')} />
        <path d="M1266,659 l-8,16 h8 l-4,14 l12,-19 h-8 l4,-11z" fill="#f59e0b" className="sc-blink" />
        <Shadow cx={1396} cy={712} rx={100} ry={12} />
        <rect x={1310} y={696} width={170} height={12} rx={3} fill="url(#sc-box)" stroke={V('stroke')} strokeWidth={1} />
        <rect x={1320} y={616} width={150} height={80} rx={6} fill="url(#sc-gen)" stroke={V('gen-edge')} strokeWidth={1} />
        <rect x={1320} y={616} width={150} height={7} rx={3.5} fill={V('gen-hi')} />
        {[0, 1, 2, 3, 4].map((i) => (
          <rect key={i} x={1332} y={632 + i * 11} width={62} height={4} rx={2} fill={V('gen-edge')} opacity={0.5} />
        ))}
        <rect x={1408} y={630} width={50} height={28} rx={3} fill={V('screen')} opacity={0.9} />
        <circle cx={1420} cy={676} r={3.5} fill="#12b76a" className="sc-blink" />
        <circle cx={1433} cy={676} r={3.5} fill="#f59e0b" />
      </g>

      {/* Boiler: ถังนอน + ปล่อง + ไอน้ำ */}
      <g transform="translate(40,26)">
        <Shadow cx={1400} cy={812} rx={120} ry={14} />
        {[0, 1, 2].map((i) => (
          <circle key={i} cx={1496} cy={706} r={10} fill={V('steam')} className="sc-steam" style={{ animationDelay: `${i * -1.2}s` }} />
        ))}
        <rect x={1487} y={708} width={18} height={96} rx={2} fill="url(#sc-cyl)" stroke={V('stroke')} strokeWidth={1} />
        <rect x={1484} y={704} width={24} height={6} rx={2} fill={V('metal-dd')} />
        <path d="M1466,760 H1487" stroke={V('stroke')} strokeWidth={8} strokeLinecap="round" />
        <rect x={1300} y={730} width={170} height={72} rx={36} fill="url(#sc-cyl-h)" stroke={V('stroke')} strokeWidth={1} />
        <path d="M1356,731 v70 M1414,731 v70" stroke={V('stroke')} strokeOpacity={0.35} />
        <rect x={1318} y={800} width={12} height={16} fill={V('metal-dd')} />
        <rect x={1442} y={800} width={12} height={16} fill={V('metal-dd')} />
        <circle cx={1316} cy={766} r={14} fill="url(#sc-box)" stroke={V('stroke')} strokeWidth={1} />
        <path d="M1316,775 c-6,-4 -5,-10 0,-16 c1,5 6,6 4,12 c-1,3 -3,4 -4,4z" fill="#f97316" className="sc-flicker" />
      </g>

      {/* ===== เสาไฟประจำสถานี + แสงบนตัวสถานี (โหมดมืด) ===== */}
      {STATION_LAMPS.map((l, i) => (
        <g key={`lamp${i}`}>
          <StationLight {...l.light} />
          <Lamp x={l.x} y={l.y} h={l.h} dir={l.dir} target={l.target} />
        </g>
      ))}

      {/* พุ่มไม้ริมถนน (ช่วงใกล้) */}
      {ROADSIDE_BUSH_Y.map((y) => {
        const off = 26 + (y - HORIZON) * 0.06;
        const sc = 0.45 + (y - HORIZON) * 0.0017;
        return (
          <g key={`rb${y}`}>
            <Bush x={778 - (y - HORIZON) * ROAD_K - off} y={y} s={sc} />
            <Bush x={822 + (y - HORIZON) * ROAD_K + off} y={y} s={sc} />
          </g>
        );
      })}

      {/* ต้นไม้เติมทุ่ง */}
      {FILL_TREES.map(([x, y, sc, kind]) =>
        kind === 1 ? <Pine key={`f${x}-${y}`} x={x} y={y} s={sc} /> : kind === 2 ? <Bush key={`f${x}-${y}`} x={x} y={y} s={sc} /> : <Tree key={`f${x}-${y}`} x={x} y={y} s={sc} />
      )}

      {/* ต้นไม้ใกล้ */}
      <Pine x={1040} y={640} s={0.62} />
      <Tree x={1000} y={720} s={0.7} />
      <Pine x={1185} y={860} s={0.8} />
      <Tree x={1500} y={655} s={0.55} />
      <Bush x={1290} y={892} s={0.9} />
      <Bush x={1430} y={896} s={0.85} />
      <Pine x={580} y={668} s={0.5} />
      <Tree x={1590} y={655} s={0.8} />
      <Tree x={1248} y={880} s={0.9} />
      <Tree x={1100} y={668} s={0.6} />
      <Tree x={1560} y={760} s={0.65} />
      <Tree x={1120} y={800} s={0.75} />
      <Tree x={1575} y={885} s={1.1} />

      {/* ===== ป้ายชื่อระบบ (วางใกล้ระบบของตัวเอง) ===== */}
      <Label cx={150} cy={528} text={labels.water} Icon={Waves} color="#0ba5ec" />
      <Label cx={418} cy={588} text={labels.purified} Icon={Droplets} color="#06b6d4" delay={-1} />
      <Label cx={140} cy={770} text={labels.wastewater} Icon={Recycle} color="#10b981" delay={-2} />
      <Label cx={1330} cy={482} text={labels.solar} Icon={Sun} color="#f59e0b" delay={-0.5} />
      <Label cx={1260} cy={624} text={labels.electrical} Icon={Zap} color="#eab308" delay={-1.5} />
      <Label cx={1440} cy={870} text={labels.boiler} Icon={Flame} color="#f97316" delay={-2.5} />
    </svg>
  );
}
