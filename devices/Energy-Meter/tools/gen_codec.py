"""สร้าง codec/chirpstack-codec.js จากตารางใน include/profiles/*.h

รันเองได้:      python tools/gen_codec.py
หรือรันอัตโนมัติก่อน build ทุกครั้ง (platformio.ini: extra_scripts = pre:tools/gen_codec.py)

codec ไฟล์เดียวถอดได้ทุกรุ่น — เลือกตารางจาก byte ที่ 2 (profile id) ของ payload
"""
import json
import os
import re
import sys

ROW = re.compile(
    r'\{\s*"(?P<key>\w+)"\s*,\s*(?P<addr>0[xX][0-9a-fA-F]+|\d+)\s*,\s*(?P<type>\w+)\s*,'
    r'\s*(?P<scale>[-+0-9.eE]+)\s*,\s*(?P<dp>\d+)\s*,\s*(?P<lora>L_\w+)\s*,\s*(?P<lscale>[-+0-9.eE]+)\s*\}'
)
PID = re.compile(r"PROFILE_ID\s*=\s*(\d+)")
NAME = re.compile(r'constexpr\s+Profile\s+PROFILE\s*=\s*\{\s*PROFILE_ID\s*,\s*"([^"]+)"')
ENCODINGS = {"L_U16", "L_S16", "L_U24", "L_S24", "L_U32", "L_S32"}


def parse(path):
    src = open(path, encoding="utf-8").read()
    pid, name = PID.search(src), NAME.search(src)
    if not pid or not name:
        raise SystemExit(f"gen_codec: หา PROFILE_ID / PROFILE ใน {path} ไม่เจอ")
    fields = []
    for m in ROW.finditer(src):
        lora = m["lora"]
        if lora == "L_NONE":
            continue
        if lora not in ENCODINGS:
            raise SystemExit(f"gen_codec: {path}: ไม่รู้จัก {lora}")
        ls = float(m["lscale"])
        dp = max(0, round(__import__("math").log10(ls))) if ls > 0 else 0
        fields.append([m["key"], lora[2:], ls, dp])
    return int(pid[1]), {"name": name[1], "fields": fields}


TEMPLATE = """// สร้างอัตโนมัติจาก include/profiles/*.h โดย tools/gen_codec.py — ห้ามแก้ไฟล์นี้ตรง ๆ
// ChirpStack v4: Device profile → Codec → JavaScript functions (ใช้ไฟล์เดียวกันได้ทุกมิเตอร์)
// payload v3: [0x03][profile id][mask][ค่าเรียงตามตาราง]
var PROFILES = __PROFILES__;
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
"""


def generate(project_dir):
    pdir = os.path.join(project_dir, "include", "profiles")
    profiles = {}
    for fn in sorted(os.listdir(pdir)):
        if fn.endswith(".h"):
            pid, prof = parse(os.path.join(pdir, fn))
            if pid in profiles:
                raise SystemExit(f"gen_codec: PROFILE_ID {pid} ซ้ำ ({fn})")
            profiles[pid] = prof
    out = TEMPLATE.replace("__PROFILES__", json.dumps(profiles, ensure_ascii=False, indent=2))
    path = os.path.join(project_dir, "codec", "chirpstack-codec.js")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    old = open(path, encoding="utf-8").read() if os.path.exists(path) else None
    if old != out:  # เขียนเฉพาะเมื่อเปลี่ยน
        with open(path, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(out)
        print(f"gen_codec: updated {path}")


try:  # รันจาก PlatformIO (extra_scripts)
    Import("env")  # noqa: F821
    generate(env["PROJECT_DIR"])  # noqa: F821
except NameError:  # รันเอง
    if __name__ == "__main__":
        generate(os.path.dirname(os.path.dirname(os.path.abspath(sys.argv[0]))))
