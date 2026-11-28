/**
 * วางบ้าน / โกดัง / ตึกแถว / ต้นไม้ รอบโรงงาน จากข้อมูลถนนและพื้นที่ใน factorySurroundings.ts (OSM)
 * ฟังก์ชันล้วน (ไม่ใช้ three.js) — ผลลัพธ์เป็นตัวเลขสำหรับ InstancedMesh ใน factoryScene3d.ts
 *
 * หลักการ (ให้ใกล้ภาพดาวเทียม ไม่ได้ลอกรูปอาคารจริง):
 *  - ตารางกันชน (ช่องละ 2 ม.) กันไม่ให้ของทับ: ถนน, คลอง, แหล่งน้ำ, อาคารจาก OSM, เขตโรงงาน, ถนนหน้าโรงงานของแบบจำลอง
 *  - บ้านเรียงสองข้างถนนซอย (กว้าง ≤ 8 ม.) ; ในเขตโรงงาน/โกดังของ OSM → โกดังหลังใหญ่ ; ในสวน/ทุ่ง → เว้นว่าง
 *  - ตึกแถว 3 ชั้นเรียงสองฝั่งถนนหน้าโรงงาน (ซอยสุขาภิบาล 6) นอกเขตโรงงาน
 *  - ต้นไม้กระจายบนที่ว่าง ความหนาแน่นตามประเภทพื้นที่ (สวน/ทุ่งหนาแน่น, หมู่บ้านบาง)
 *  - สุ่มแบบกำหนด seed → ได้ผังเดิมทุกครั้งที่เปิด
 */
import { SURR_B, SURR_C, SURR_L, SURR_R } from './factorySurroundings';

export interface SurroundLayoutOpts {
  C: number;          // กึ่งกลางแนวโรงงาน (แกน z)
  MRZ: number;        // แนวกลางถนนหน้าโรงงาน (z)
  MRH: number;        // ครึ่งความกว้างถนนหน้าโรงงาน
  radius?: number;    // รัศมีที่วางของ (ม.) จากกลางโรงงาน
  site?: [number, number, number, number];   // เขตโรงงาน [x0, x1, z0, z1] — ไม่วางอะไรเลย
  keep?: number[][];  // เส้นที่ต้องเว้นว่าง [ความกว้าง, x1, z1, x2, z2, ...]
  mainClear?: number; // ครึ่งความกว้างแนวถนนหลักหน้าโรงงาน (ผิวถนน + ทางเท้า) ที่อาคาร OSM ต้องไม่ล้ำเข้า
}
/** แต่ละรายการ: [x, z, มุม a rad, กว้าง (ตามแนวถนน), ลึก, สูง, ดัชนีสี] — แกนกว้างชี้ (cos a, sin a) ในระนาบ (x, z) ⇒ three.js rotation.y = −a */
export type Box = [number, number, number, number, number, number, number];
export interface SurroundLayout { houses: Box[]; shops: Box[]; sheds: Box[]; trees: [number, number, number, number][]; osm: number[][]; ms: number }

/**
 * อาคาร OSM ที่ฐานล้ำเข้าแนวถนนหลักหน้าโรงงาน (|z − MRZ| < clear) → เลื่อนตามแกน z ออกไปฝั่งที่ใกล้กว่า (รูปทรงเดิม)
 * เหตุ: ถนนหลักในแบบจำลองเป็นเส้นตรง ส่วนซอยจริงโค้งออกเมื่อห่างจากโรงงาน อาคารริมซอยช่วงไกลจึงไปทับถนน
 */
export function fitOutOfMainRoad(B: number[][], MRZ: number, clear: number): number[][] {
  return B.map((b) => {
    let lo = Infinity, hi = -Infinity;
    for (let k = 2; k < b.length; k += 2) { lo = Math.min(lo, b[k]); hi = Math.max(hi, b[k]); }
    if (hi <= MRZ - clear || lo >= MRZ + clear) return b;
    const dz = (lo + hi) / 2 < MRZ ? MRZ - clear - hi - .5 : MRZ + clear - lo + .5;
    return b.map((v, i) => (i > 0 && i % 2 === 0 ? v + dz : v));
  });
}

const pip = (x: number, z: number, P: number[]) => {
  let c = false;
  for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) {
    const xi = P[i], zi = P[i + 1], xj = P[j], zj = P[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
};

export function buildSurroundLayout(o: SurroundLayoutOpts): SurroundLayout {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const RAD = o.radius ?? 1000, cz0 = o.C, [sx0, sx1, sz0, sz1] = o.site ?? [-50, 60, -45, o.MRZ + 12];
  let seed = 20261128;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // ===== ตารางกันชน =====
  const CS = 2, EXT = RAD + 60, N = Math.ceil((EXT * 2) / CS);
  const occ = new Uint8Array(N * N);
  const ci = (x: number) => Math.floor((x + EXT) / CS), cj = (z: number) => Math.floor((z - cz0 + EXT) / CS);
  const inGrid = (i: number, j: number) => i >= 0 && j >= 0 && i < N && j < N;
  const stampDisc = (x: number, z: number, r: number) => {
    const i0 = ci(x - r), i1 = ci(x + r), j0 = cj(z - r), j1 = cj(z + r);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      if (!inGrid(i, j)) continue;
      const cx = -EXT + (i + .5) * CS, cz = cz0 - EXT + (j + .5) * CS;
      if ((cx - x) ** 2 + (cz - z) ** 2 <= r * r) occ[i * N + j] = 1;
    }
  };
  const stampLine = (P: number[], hw: number) => {
    for (let k = 2; k < P.length; k += 2) {
      const ax = P[k - 2], az = P[k - 1], bx = P[k], bz = P[k + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 1.5));
      for (let s = 0; s <= n; s++) stampDisc(ax + ((bx - ax) * s) / n, az + ((bz - az) * s) / n, hw);
    }
  };
  const stampPoly = (P: number[], pad = 0) => {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let k = 0; k < P.length; k += 2) { x0 = Math.min(x0, P[k]); x1 = Math.max(x1, P[k]); z0 = Math.min(z0, P[k + 1]); z1 = Math.max(z1, P[k + 1]); }
    for (let i = Math.max(0, ci(x0 - pad)); i <= Math.min(N - 1, ci(x1 + pad)); i++) for (let j = Math.max(0, cj(z0 - pad)); j <= Math.min(N - 1, cj(z1 + pad)); j++) {
      const cx = -EXT + (i + .5) * CS, cz = cz0 - EXT + (j + .5) * CS;
      if (pip(cx, cz, P)) occ[i * N + j] = 1;
    }
    if (pad) for (let k = 0, m = P.length; k < m; k += 2) stampLine([P[k], P[k + 1], P[(k + 2) % m], P[(k + 3) % m]], pad);
  };
  const free = (x: number, z: number) => { const i = ci(x), j = cj(z); return inGrid(i, j) && !occ[i * N + j]; };
  const inSite = (x: number, z: number, m = 0) => x > sx0 - m && x < sx1 + m && z > sz0 - m && z < sz1 + m;
  const inRad = (x: number, z: number) => Math.hypot(x, z - cz0) < RAD;

  for (const r of SURR_R) stampLine(r.slice(1), r[0] / 2 + 1);
  for (const c of SURR_C) stampLine(c.slice(1), c[0] / 2 + 2);
  for (const p of SURR_L.water) stampPoly(p, 3);
  const OSM = o.mainClear ? fitOutOfMainRoad(SURR_B, o.MRZ, o.mainClear) : SURR_B;
  for (const b of OSM) stampPoly(b.slice(1), 2);
  stampLine([-EXT, o.MRZ, EXT, o.MRZ], o.MRH + 4);   // ถนนหน้าโรงงาน + ทางเท้า
  for (const l of o.keep ?? []) stampLine(l.slice(1), l[0] / 2 + 1);   // ถนน/ทางในแบบจำลองเดิมที่อยู่นอกเขตโรงงาน (เช่นถนนดิน)

  const zone = (x: number, z: number) => {
    for (const p of SURR_L.green) if (pip(x, z, p)) return 'green';
    for (const p of SURR_L.ind) if (pip(x, z, p)) return 'ind';
    for (const p of SURR_L.res) if (pip(x, z, p)) return 'res';
    return '';
  };

  // วางกล่องถ้าทุกจุดตัวอย่างในรูปว่าง แล้วจองที่ (เผื่อขอบ m)
  const tryPlace = (x: number, z: number, a: number, w: number, d: number, m: number) => {
    const ca = Math.cos(a), sa = Math.sin(a);
    const pts: [number, number][] = [];
    for (let u = -1; u <= 1; u += .5) for (let v = -1; v <= 1; v += .5) pts.push([x + ca * u * (w / 2 + m) - sa * v * (d / 2 + m), z + sa * u * (w / 2 + m) + ca * v * (d / 2 + m)]);
    for (const [px, pz] of pts) if (!free(px, pz) || inSite(px, pz, 4) || !inRad(px, pz)) return false;
    // จองทั้งรูป
    const n = Math.ceil(Math.max(w, d) / CS) + 1;
    for (let u = -n; u <= n; u++) for (let v = -n; v <= n; v++) {
      const uu = (u / n) * (w / 2 + m), vv = (v / n) * (d / 2 + m);
      const i = ci(x + ca * uu - sa * vv), j = cj(z + sa * uu + ca * vv);
      if (inGrid(i, j)) occ[i * N + j] = 1;
    }
    return true;
  };

  const houses: Box[] = [], shops: Box[] = [], sheds: Box[] = [];
  // ===== ตึกแถวสองฝั่งถนนหน้าโรงงาน (ก่อน เพื่อจองแนวริมถนนหลัก) =====
  for (const side of [-1, 1]) {
    let x = -RAD;
    while (x < RAD) {
      const rowN = 3 + Math.floor(rnd() * 6), w = 4.2, d = 13, h = 9.5 + Math.floor(rnd() * 2) * 3.2, col = Math.floor(rnd() * 4);
      for (let k = 0; k < rowN && x < RAD; k++, x += w) {
        const z = o.MRZ + side * (o.MRH + 5 + d / 2);
        if (tryPlace(x + w / 2, z, 0, w, d, .05)) shops.push([x + w / 2, z, 0, w, d, h, col]);   // ถนนตามแกน x → ด้านกว้างตามแกน x
      }
      x += 3 + rnd() * 25;   // ช่องว่างระหว่างแถว (ซอยย่อย/ที่ดินว่าง)
    }
  }
  // ===== บ้าน / โกดัง สองข้างถนน =====
  for (const r of SURR_R) {
    const W = r[0];
    if (W > 12) continue;   // ทางหลวง/ทางด่วน: ไม่มีบ้านติดถนน
    for (let k = 3; k < r.length; k += 2) {
      const ax = r[k - 2], az = r[k - 1], bx = r[k], bz = r[k + 1], L = Math.hypot(bx - ax, bz - az);
      if (L < 8) continue;
      const dx = (bx - ax) / L, dz = (bz - az) / L, a = Math.atan2(dz, dx);
      for (const side of [-1, 1]) {
        let t = 4 + rnd() * 3;
        while (t < L - 4) {
          const px = ax + dx * t, pz = az + dz * t, zn = zone(px, pz);
          if (zn === 'green' || (W <= 4 && zn !== 'ind' && rnd() < .35)) { t += 10 + rnd() * 20; continue; }
          if (zn === 'ind') {
            const w = 20 + rnd() * 22, d = 16 + rnd() * 16, off = W / 2 + 4 + d / 2;
            const x = px + dx * (w / 2) - dz * side * off, z = pz + dz * (w / 2) + dx * side * off;
            if (tryPlace(x, z, a, w, d, 1.5)) sheds.push([x, z, a, w, d, 9 + rnd() * 4, Math.floor(rnd() * 3)]);   // ผนังสูง 9–13 ม. (+ หลังคาจั่ว)
            t += w + 3 + rnd() * 6;
          } else {
            const w = 6 + rnd() * 3, d = 8 + rnd() * 4, off = W / 2 + 2.5 + d / 2;
            const x = px + dx * (w / 2) - dz * side * off, z = pz + dz * (w / 2) + dx * side * off;
            if (tryPlace(x, z, a, w, d, .8)) houses.push([x, z, a, w, d, rnd() < .45 ? 6.4 : 3.4, Math.floor(rnd() * 6)]);
            t += w + 1.6 + rnd() * 2.5;
          }
        }
      }
    }
  }
  // ===== ต้นไม้บนที่ว่าง =====
  const trees: [number, number, number, number][] = [];
  const G = 9;
  for (let x = -RAD; x < RAD; x += G) for (let z = cz0 - RAD; z < cz0 + RAD; z += G) {
    const px = x + rnd() * G, pz = z + rnd() * G;
    if (!inRad(px, pz) || inSite(px, pz, 3) || !free(px, pz)) continue;
    const zn = zone(px, pz), p = zn === 'green' ? .55 : zn === 'res' ? .1 : zn === 'ind' ? .05 : .2;
    if (rnd() > p) continue;
    trees.push([px, pz, 5 + rnd() * 7, Math.floor(rnd() * 4)]);
    if (rnd() < .5) { const qx = px + (rnd() - .5) * 5, qz = pz + (rnd() - .5) * 5; if (free(qx, qz)) trees.push([qx, qz, 4 + rnd() * 6, Math.floor(rnd() * 4)]); }   // กอไม้
  }
  const ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  return { houses, shops, sheds, trees, osm: OSM, ms };
}
