// ChirpStack v4 payload codec — Energy-PM5350 payload v2 (45 byte)
// วางใน Device profile → Codec → JavaScript functions
// ชื่อ key ตรงกับ JSON ที่ส่งทาง MQTT (kw, hz, v_l1..., a_l1..., kw_l1..., kwh)
// → ฝั่ง backend ใช้ field path "object.kw" ฯลฯ จาก topic ของ ChirpStack ได้เหมือนกัน

function u16(b, i) { return (b[i] << 8) | b[i + 1]; }
function u24(b, i) { return (b[i] << 16) | (b[i + 1] << 8) | b[i + 2]; }
function s24(b, i) { var v = u24(b, i); return v & 0x800000 ? v - 0x1000000 : v; }
function u32(b, i) { return ((b[i] << 24) >>> 0) + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]); }
function s32(b, i) { return (b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]; }
function r(v, dp) { var m = Math.pow(10, dp); return Math.round(v * m) / m; }

function decodeUplink(input) {
  var b = input.bytes;
  if (b.length < 1) return { errors: ["empty payload"] };
  if (b[0] !== 0x02) return { errors: ["unknown payload version " + b[0]] };
  if (b.length < 45) return { errors: ["payload too short: " + b.length] };

  var flags = b[1];
  var okA = (flags & 0x01) !== 0;
  var okB = (flags & 0x02) !== 0;
  var okC = (flags & 0x04) !== 0;
  var d = { ok: okA && okB && okC };

  if (okB) d.kwh = u32(b, 2);
  if (okA) {
    d.v_l1 = r(u16(b, 6) / 10, 1);
    d.v_l2 = r(u16(b, 8) / 10, 1);
    d.v_l3 = r(u16(b, 10) / 10, 1);
    d.v_l12 = r(u16(b, 12) / 10, 1);
    d.v_l23 = r(u16(b, 14) / 10, 1);
    d.v_l31 = r(u16(b, 16) / 10, 1);
    d.v_ll = r((d.v_l12 + d.v_l23 + d.v_l31) / 3, 1);
    d.a_l1 = r(u24(b, 18) / 1000, 3);
    d.a_l2 = r(u24(b, 21) / 1000, 3);
    d.a_l3 = r(u24(b, 24) / 1000, 3);
    d.a_n = r(u24(b, 27) / 1000, 3);
    d.a_avg = r((d.a_l1 + d.a_l2 + d.a_l3) / 3, 3);
    d.kw_l1 = r(s24(b, 30) / 1000, 3);
    d.kw_l2 = r(s24(b, 33) / 1000, 3);
    d.kw_l3 = r(s24(b, 36) / 1000, 3);
    d.kw = r(s32(b, 39) / 1000, 3);
  }
  if (okC) d.hz = r(u16(b, 43) / 100, 2);
  return { data: d };
}

// ใช้ทดสอบนอก ChirpStack (node)
if (typeof module !== "undefined") module.exports = { decodeUplink: decodeUplink };
