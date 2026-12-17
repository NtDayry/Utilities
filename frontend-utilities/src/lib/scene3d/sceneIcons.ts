/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck
/**
 * ไอคอนลอยของผัง 3D โรงงาน (หมุดวงกลมพาสเทล + สัญลักษณ์ระบบสีขาว + หน้ายิ้ม) — ใช้ร่วมกัน:
 *   factoryScene3d.ts (ไอคอนเหนืออุปกรณ์) และเครื่องมือจัดวาง (ป้ายระบบของชิ้นที่วาง, ปุ่มเลือกระบบ)
 * kind: drop (ประปา) · bolt (ไฟฟ้า) · level (ระดับน้ำ) · flow (การไหล) · ww (น้ำเสีย) · wwlevel (ระดับบ่อน้ำเสีย)
 *       gen · boiler · solar · pw (น้ำบริสุทธิ์) · chiller · air (ปั๊มลม/CDA)
 */
// ไอคอนของระบบที่มีสัญลักษณ์เฉพาะ: [สีหลัก, สีเข้ม, สีอ่อน, สีหน้ายิ้ม, ตำแหน่งหน้ายิ้มจากกึ่งกลาง]
// สี alarm ตามความรุนแรง: critical = แดง, warning (H / L / ขาดการสื่อสาร) = เหลืองอำพัน, info = ฟ้า
export const ALC={critical:{bg0:'#ff8f8f',bg1:'#ef1c1c',ink:'#7f1d1d',lbl:'#ff2a2a',shadow:'rgba(255,0,0,.75)',stroke:'#fff1f1',unit:'#ffe4e4',halo:0xff2828},
 warning:{bg0:'#ffd98a',bg1:'#f59e0b',ink:'#78350f',lbl:'#f59e0b',shadow:'rgba(245,158,11,.8)',stroke:'#fff7e6',unit:'#fff3dc',halo:0xffa51f},
 info:{bg0:'#a5dcff',bg1:'#0ea5e9',ink:'#0c4a6e',lbl:'#0ea5e9',shadow:'rgba(14,165,233,.75)',stroke:'#eef9ff',unit:'#e0f5ff',halo:0x38bdf8}};
export const alc=a=>ALC[a&&a.sev]||ALC.critical;
export const ICON_PAL={gen:['#f08c3a','#c2620f','#ffd3a8','#7a3b06',6],boiler:['#ef5a2f','#b93a12','#ffc4ad','#7c2408',20],solar:['#f2b705','#c98f00','#fff0a3','#7a5c00',2],pw:['#6d74f0','#454bd0','#d6d8ff','#262a8f',16],chiller:['#06b6d4','#0e7490','#a5f3fc','#164e63',4],air:['#64748b','#475569','#dbe3ee','#1e293b',20]};
// สัญลักษณ์สีขาวกลางไอคอน (g.fillStyle/strokeStyle = ขาว)
function drawGlyph(g,kind,c,cy){
 if(kind==='gen'){   // เครื่องปั่นไฟ: ตัวเครื่อง + ท่อไอเสีย + ขาตั้ง + สายฟ้าเล็กมุมขวาบน
  const rr=(x,y,w,h,r)=>{g.beginPath();g.moveTo(x+r,y);g.arcTo(x+w,y,x+w,y+h,r);g.arcTo(x+w,y+h,x,y+h,r);g.arcTo(x,y+h,x,y,r);g.arcTo(x,y,x+w,y,r);g.closePath()};
  rr(c-50,cy-30,100,62,12);g.fill();
  g.fillRect(c-38,cy+30,14,12);g.fillRect(c+24,cy+30,14,12);                                   // ขาตั้ง
  g.lineWidth=10;g.beginPath();g.moveTo(c-30,cy-30);g.lineTo(c-30,cy-46);g.lineTo(c-14,cy-46);g.stroke();   // ท่อไอเสีย
  g.beginPath();const P=[[34,-58],[22,-38],[30,-38],[24,-22],[40,-44],[32,-44],[38,-58]];g.moveTo(c+P[0][0],cy+P[0][1]);P.slice(1).forEach(([a,b])=>g.lineTo(c+a,cy+b));g.closePath();g.fill();
  return}
 if(kind==='boiler'){   // Boiler: เปลวไฟ
  g.beginPath();g.moveTo(c+4,cy-62);g.bezierCurveTo(c+16,cy-38,c+44,cy-18,c+40,cy+18);g.bezierCurveTo(c+38,cy+44,c+18,cy+56,c,cy+56);
  g.bezierCurveTo(c-22,cy+56,c-42,cy+42,c-42,cy+16);g.bezierCurveTo(c-42,cy-6,c-28,cy-16,c-22,cy-34);g.bezierCurveTo(c-12,cy-20,c-10,cy-14,c-8,cy-10);g.bezierCurveTo(c-6,cy-30,c-2,cy-46,c+4,cy-62);g.closePath();g.fill();
  return}
 if(kind==='solar'){   // โซลาร์: ดวงอาทิตย์ + รัศมี 8 แฉก
  g.beginPath();g.arc(c,cy,30,0,Math.PI*2);g.fill();g.lineWidth=10;
  for(let i=0;i<8;i++){const a=i*Math.PI/4,r0=42,r1=58;g.beginPath();g.moveTo(c+Math.cos(a)*r0,cy+Math.sin(a)*r0);g.lineTo(c+Math.cos(a)*r1,cy+Math.sin(a)*r1);g.stroke()}
  return}
 if(kind==='chiller'){   // ชิลเลอร์: เกล็ดหิมะ 6 แฉก
  g.lineWidth=11;for(let i=0;i<6;i++){const a=i*Math.PI/3-Math.PI/2,ex=Math.cos(a),ey=Math.sin(a);g.beginPath();g.moveTo(c,cy);g.lineTo(c+ex*58,cy+ey*58);g.stroke();
   for(const s of[-1,1]){const b=a+s*Math.PI/4;g.beginPath();g.moveTo(c+ex*34,cy+ey*34);g.lineTo(c+ex*34+Math.cos(b)*18,cy+ey*34+Math.sin(b)*18);g.stroke()}}
  g.beginPath();g.arc(c,cy,10,0,Math.PI*2);g.fill();
  return}
 if(kind==='air'){   // ปั๊มลม (CDA): ถังลมนอน + ขาตั้ง + เกจวัดแรงดันด้านบน + ลมพ่น
  const rr=(x,y,w,h,r)=>{g.beginPath();g.moveTo(x+r,y);g.arcTo(x+w,y,x+w,y+h,r);g.arcTo(x+w,y+h,x,y+h,r);g.arcTo(x,y+h,x,y,r);g.arcTo(x,y,x+w,y,r);g.closePath()};
  rr(c-52,cy-2,104,42,21);g.fill();
  g.fillRect(c-36,cy+36,12,14);g.fillRect(c+24,cy+36,12,14);                                   // ขาตั้ง
  g.fillRect(c-4,cy-18,8,18);                                                                   // ก้านเกจ
  g.lineWidth=8;g.beginPath();g.arc(c,cy-32,15,0,Math.PI*2);g.stroke();                        // หน้าปัดเกจ
  g.lineWidth=6;g.beginPath();g.moveTo(c,cy-32);g.lineTo(c+8,cy-40);g.stroke();                // เข็ม
  g.lineWidth=7;for(const [y,l] of[[-38,18],[-24,26]]){g.beginPath();g.moveTo(c+26,cy+y);g.lineTo(c+26+l,cy+y);g.stroke()}   // ลมพ่น
  return}
 if(kind==='pw'){   // Purified Water: หยดน้ำ + ประกายความบริสุทธิ์
  g.beginPath();g.moveTo(c-6,cy-56);g.bezierCurveTo(c+8,cy-30,c+34,cy-6,c+34,cy+14);g.arc(c-6,cy+14,40,0,Math.PI);g.bezierCurveTo(c-46,cy-6,c-20,cy-30,c-6,cy-56);g.closePath();g.fill();
  const star=(x,y,r)=>{g.beginPath();for(let i=0;i<8;i++){const a=i*Math.PI/4-Math.PI/2,rr=i%2?r*.32:r;g.lineTo(x+Math.cos(a)*rr,y+Math.sin(a)*rr)}g.closePath();g.fill()};
  star(c+40,cy-34,18);star(c+52,cy-4,9);
 }
}

/** วาดไอคอนลงผืน canvas ขนาด w×h (ออกแบบที่ 256×256 — หมุดกึ่งกลางที่ y=104) ; AL = สถานะ alarm, lvl.p = ระดับ 0–1 (เฉพาะ level/wwlevel) */
export function paintIcon(g,w,h,kind,AL={on:false},lvl={p:.5}){
 const F=kind==='flow',WW=kind==='ww',WL=kind==='wwlevel',LV=kind==='level'||WL,X=ICON_PAL[kind],
  neon=X?X[0]:WW||WL?'#7c9a2e':kind==='bolt'?'#f6b73c':kind==='level'?'#2ec4b6':F?'#8b5cf6':'#4aa8f0',
  deep=X?X[1]:WW||WL?'#56701a':kind==='bolt'?'#e08e0b':kind==='level'?'#139e92':F?'#6d28d9':'#2b7fd4',
  lite=X?X[2]:WW||WL?'#d9e8b0':kind==='bolt'?'#ffdc85':F?'#ddd6fe':'#94d3ff';
const c=w/2,cy=104,R=84,r=R-10;g.clearRect(0,0,w,h);
   g.save();g.shadowColor='rgba(15,23,42,.3)';g.shadowBlur=14;g.shadowOffsetY=6;g.fillStyle='#ffffff';
   g.beginPath();g.arc(c,cy,R,0,Math.PI*2);g.fill();g.beginPath();g.moveTo(c-26,cy+R-14);g.quadraticCurveTo(c-4,cy+R+30,c,h-4);g.quadraticCurveTo(c+4,cy+R+30,c+26,cy+R-14);g.closePath();g.fill();g.restore();
   const bg=g.createLinearGradient(0,cy-r,0,cy+r);if(AL.on){const C=alc(AL);bg.addColorStop(0,C.bg0);bg.addColorStop(1,C.bg1)}else if(LV){bg.addColorStop(0,WL?'#f7f9ee':'#f2fdfb');bg.addColorStop(1,WL?'#e6edcf':'#d8f6f2')}else{bg.addColorStop(0,lite);bg.addColorStop(1,neon)}   // alarm → พื้นแดงสว่าง
   g.beginPath();g.arc(c,cy,r,0,Math.PI*2);g.fillStyle=bg;g.fill();
   if(LV){g.save();g.beginPath();g.arc(c,cy,r,0,Math.PI*2);g.clip();const wy=cy+r-2*r*Math.min(1,Math.max(0,lvl.p)),wg=g.createLinearGradient(0,wy,0,cy+r);
    wg.addColorStop(0,WL?'#b8b06a':'#6fe6d9');wg.addColorStop(1,WL?'#6b6a2c':deep);g.beginPath();g.moveTo(c-R,wy);for(let i=0;i<=34;i++)g.lineTo(c-R+i*2*R/34,wy+Math.sin(i*.75+.4)*5);
    g.lineTo(c+R,cy+R);g.lineTo(c-R,cy+R);g.closePath();g.fillStyle=wg;g.fill();g.restore()}                                   // น้ำในวงกลมสูงตามค่า %
   else if(F){g.strokeStyle='#ffffff';g.lineWidth=9;g.lineCap='round';g.lineJoin='round';for(const dy of[-30,0,30]){g.beginPath();for(let i=0;i<=20;i++){const xx=c-46+i*4.2;g.lineTo(xx,cy+dy+Math.sin(i*.6)*6)}g.stroke();   // คลื่นการไหล 3 เส้น + หัวลูกศร
     g.beginPath();g.moveTo(c+30,cy+dy-12);g.lineTo(c+46,cy+dy+Math.sin(20*.6)*6);g.lineTo(c+30,cy+dy+16);g.stroke()}}
   else if(WW){g.strokeStyle='#ffffff';g.fillStyle='#ffffff';g.lineWidth=11;g.lineCap='round';   // น้ำเสีย: ลูกศรหมุนเวียน 3 ทิศ (บำบัด/รีไซเคิล)
    for(let k=0;k<3;k++){const a0=k*2*Math.PI/3-Math.PI/2+.35,a1=a0+2*Math.PI/3-.8;g.beginPath();g.arc(c,cy,46,a0,a1);g.stroke();
     const hx=c+46*Math.cos(a1),hy=cy+46*Math.sin(a1),tx=-Math.sin(a1),ty=Math.cos(a1),nx=Math.cos(a1),ny=Math.sin(a1);
     g.beginPath();g.moveTo(hx+tx*17,hy+ty*17);g.lineTo(hx+nx*13-tx*3,hy+ny*13-ty*3);g.lineTo(hx-nx*13-tx*3,hy-ny*13-ty*3);g.closePath();g.fill()}}
   else if(X){g.fillStyle='#ffffff';g.strokeStyle='#ffffff';g.lineJoin='round';g.lineCap='round';drawGlyph(g,kind,c,cy)}   // เครื่องปั่นไฟ / Boiler / โซลาร์ / Purified Water
   else{g.beginPath();if(kind==='drop'){g.moveTo(c,cy-56);g.bezierCurveTo(c+14,cy-30,c+40,cy-6,c+40,cy+14);g.arc(c,cy+14,40,0,Math.PI);g.bezierCurveTo(c-40,cy-6,c-14,cy-30,c,cy-56)}
    else{const P=[[14,-60],[-34,6],[-4,6],[-16,60],[34,-8],[4,-8],[18,-60]];g.moveTo(c+P[0][0],cy+P[0][1]);P.slice(1).forEach(([a,b])=>g.lineTo(c+a,cy+b))}
    g.closePath();g.fillStyle='#ffffff';g.lineJoin='round';g.lineWidth=8;g.strokeStyle='#ffffff';g.fill();g.stroke()}
   const B=kind==='bolt'||F,fy=X?cy+X[4]:kind==='drop'?cy+16:F?cy+46:B?cy-2:cy-4,ink=AL.on?alc(AL).ink:X?X[3]:WW||WL?'#3d5410':kind==='level'?'#0f5e57':F?'#4c1d95':B?'#9a5b00':'#1d4f8f',ex=B?9:13;   // หน้ายิ้ม
   g.fillStyle=ink;for(const sx of[-1,1]){g.beginPath();g.arc(c+sx*ex,fy,B?3.6:5,0,Math.PI*2);g.fill()}
   g.strokeStyle=ink;g.lineWidth=B?2.6:3.4;g.lineCap='round';g.beginPath();g.arc(c,fy+4,B?4:6,.15*Math.PI,.85*Math.PI);g.stroke();
   g.fillStyle='rgba(255,120,150,.55)';for(const sx of[-1,1]){g.beginPath();g.ellipse(c+sx*(ex+9),fy+7,B?4:6,B?2.6:3.6,0,0,Math.PI*2);g.fill()}}

const _urls = {};
/** รูปไอคอน (data URL) สำหรับใช้ใน HTML — แคชต่อ kind */
export function iconDataUrl(kind) {
  if (!_urls[kind]) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    paintIcon(cv.getContext('2d'), 256, 256, kind);
    _urls[kind] = cv.toDataURL();
  }
  return _urls[kind];
}
