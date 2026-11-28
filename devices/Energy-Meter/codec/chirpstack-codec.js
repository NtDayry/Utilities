// สร้างอัตโนมัติจาก include/profiles/*.h โดย tools/gen_codec.py — ห้ามแก้ไฟล์นี้ตรง ๆ
// ChirpStack v4: Device profile → Codec → JavaScript functions (ใช้ไฟล์เดียวกันได้ทุกมิเตอร์)
// payload v3: [0x03][profile id][mask][ค่าเรียงตามตาราง]
var PROFILES = {
  "1": {
    "name": "MPR60S",
    "fields": [
      [
        "kwh",
        "U32",
        1.0,
        0
      ],
      [
        "kwh_export",
        "U32",
        1.0,
        0
      ],
      [
        "v_l1",
        "U16",
        10.0,
        1
      ],
      [
        "v_l2",
        "U16",
        10.0,
        1
      ],
      [
        "v_l3",
        "U16",
        10.0,
        1
      ],
      [
        "v_l12",
        "U16",
        10.0,
        1
      ],
      [
        "v_l23",
        "U16",
        10.0,
        1
      ],
      [
        "v_l31",
        "U16",
        10.0,
        1
      ],
      [
        "a_l1",
        "U24",
        1000.0,
        3
      ],
      [
        "a_l2",
        "U24",
        1000.0,
        3
      ],
      [
        "a_l3",
        "U24",
        1000.0,
        3
      ],
      [
        "a_n",
        "U24",
        1000.0,
        3
      ],
      [
        "kw",
        "S32",
        1000.0,
        3
      ],
      [
        "kvar",
        "S32",
        1000.0,
        3
      ],
      [
        "pf",
        "S16",
        1000.0,
        3
      ],
      [
        "hz",
        "U16",
        100.0,
        2
      ]
    ]
  },
  "2": {
    "name": "PM5350",
    "fields": [
      [
        "kwh",
        "U32",
        1.0,
        0
      ],
      [
        "v_l1",
        "U16",
        10.0,
        1
      ],
      [
        "v_l2",
        "U16",
        10.0,
        1
      ],
      [
        "v_l3",
        "U16",
        10.0,
        1
      ],
      [
        "v_l12",
        "U16",
        10.0,
        1
      ],
      [
        "v_l23",
        "U16",
        10.0,
        1
      ],
      [
        "v_l31",
        "U16",
        10.0,
        1
      ],
      [
        "a_l1",
        "U24",
        1000.0,
        3
      ],
      [
        "a_l2",
        "U24",
        1000.0,
        3
      ],
      [
        "a_l3",
        "U24",
        1000.0,
        3
      ],
      [
        "a_n",
        "U24",
        1000.0,
        3
      ],
      [
        "kw_l1",
        "S24",
        1000.0,
        3
      ],
      [
        "kw_l2",
        "S24",
        1000.0,
        3
      ],
      [
        "kw_l3",
        "S24",
        1000.0,
        3
      ],
      [
        "kw",
        "S32",
        1000.0,
        3
      ],
      [
        "hz",
        "U16",
        100.0,
        2
      ]
    ]
  }
};
var SIZE = { U16: 2, S16: 2, U24: 3, S24: 3, U32: 4, S32: 4 };

function readInt(b, i, enc) {
  var n = SIZE[enc], v = 0;
  for (var k = 0; k < n; k++) v = v * 256 + b[i + k];
  if (enc.charAt(0) === "S" && v >= Math.pow(2, 8 * n - 1)) v -= Math.pow(2, 8 * n);
  return v;
}

function decodeUplink(input) {
  var b = input.bytes;
  if (b.length < 2) return { errors: ["payload too short"] };
  if (b[0] !== 0x03) return { errors: ["unknown payload version " + b[0]] };
  var p = PROFILES[b[1]];
  if (!p) return { errors: ["unknown profile id " + b[1]] };

  var nMask = Math.ceil(p.fields.length / 8);
  var need = 2 + nMask;
  for (var i = 0; i < p.fields.length; i++) need += SIZE[p.fields[i][1]];
  if (b.length < need) return { errors: ["payload too short: " + b.length + " < " + need] };

  var d = { meter: p.name }, pos = 2 + nMask, all = true;
  for (var j = 0; j < p.fields.length; j++) {
    var f = p.fields[j];
    var ok = (b[2 + (j >> 3)] & (0x80 >> (j & 7))) !== 0;
    var raw = readInt(b, pos, f[1]);
    pos += SIZE[f[1]];
    if (!ok) { all = false; continue; }
    var m = Math.pow(10, f[3]);
    d[f[0]] = Math.round((raw / f[2]) * m) / m;
  }
  d.ok = all;
  return { data: d };
}

if (typeof module !== "undefined") module.exports = { decodeUplink: decodeUplink, PROFILES: PROFILES };
