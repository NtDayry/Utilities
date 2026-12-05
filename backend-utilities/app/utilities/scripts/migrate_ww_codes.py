"""ย้ายรหัสบ่อบำบัดน้ำเสียในฐานข้อมูล (พ.ย. 2026) — รันครั้งเดียว

    eq   → final  บ่อ Final Sump         (ตำแหน่งบ่อ EQ เดิม)      o_wt_eq   → o_wt_final   ww_eq   → ww_final
    anae → eq     บ่อปรับเสมอ (EQ Tank)  (ตำแหน่งบ่อหมักเดิม)     o_wt_anae → o_wt_eq      ww_anae → ww_eq
    aer  → sbr    บ่อเติมอากาศ SBR                                o_wt_aer  → o_wt_sbr     ww_aer  → ww_sbr

แต่ละบ่อคงประวัติ/การตั้งค่าของตัวเองไว้ (ข้อมูลตามตัวบ่อจริง ไม่ใช่ตามชื่อ):
  wastewater.ww_points     id, objectId ; ชื่อ/ไอคอน/ช่องข้อมูล เปลี่ยนเป็นค่าตั้งต้นใหม่เฉพาะที่ยังเป็นค่าตั้งต้นเดิม
                           (ช่องข้อมูลเปลี่ยนเฉพาะจุดที่ยังไม่ได้เชื่อมต่อ — ที่ตั้ง topic / Modbus แล้วคงไว้)
  wastewater.ww_readings   system_id (+ refresh continuous aggregate _1m / _1h หลัง commit)
  core.alarm_settings      rules ของ wastewater (key "<id>.<metric>")
  core.alarm_events        group_id, sensor_key, device_name (+ ชื่อจุด ถ้ายังเป็นชื่อเดิม)
  core.app_settings        'factory-sensors' (key ของเซนเซอร์ ww_* / วัตถุ o_wt_* / ลิงก์ /wastewater/units/<id>)

วิธีใช้ (หยุด utilities-api ก่อน เพื่อไม่ให้ระบบสร้างจุดตั้งต้นใหม่ซ้อนหรือเขียนข้อมูลระหว่างย้าย):
    docker compose stop utilities-api
    docker compose run --rm --no-deps utilities-api python -m app.utilities.scripts.migrate_ww_codes          # ดูสิ่งที่จะเปลี่ยน
    docker compose run --rm --no-deps utilities-api python -m app.utilities.scripts.migrate_ww_codes --apply  # ย้ายจริง
"""
from __future__ import annotations

import argparse
import asyncio
import copy
import json
import re
import sys

POINT = {"eq": "final", "anae": "eq", "aer": "sbr"}
OBJECT = {"o_wt_eq": "o_wt_final", "o_wt_anae": "o_wt_eq", "o_wt_aer": "o_wt_sbr"}
SENSOR = {"ww_eq": "ww_final", "ww_anae": "ww_eq", "ww_aer": "ww_sbr"}  # key บนแผนผัง = group id ของ alarm ("ww_" + id)
GROUP = {f"ww_{a}": f"ww_{b}" for a, b in POINT.items()}
TMP = "__mig_"

# ชื่อ/ไอคอนตั้งต้นเดิม (ค่าที่ admin ไม่ได้แก้) → ค่าตั้งต้นใหม่
OLD_NAMES = {
    "eq": ("บ่อปรับเสมอ (EQ Tank)", "Equalization Tank"),
    "anae": ("บ่อหมักไม่ใช้อากาศ / บ่อพักตะกอน", "Anaerobic / Sludge Tank"),
    "aer": ("บ่อเติมอากาศ (Aeration Tank)", "Aeration Tank"),
}
OLD_ICON = {"eq": "eq", "anae": "anae", "aer": "aer"}
OLD_FIELD_KEYS = {"eq": {"level", "inflow", "ph", "inflow_total"}, "anae": {"sludge", "h2s", "ph"}}
PUMP = ("eqpump", ("ปั๊มน้ำบ่อ EQ", "EQ Transfer Pumps"))  # ปั๊มข้างบ่อ Final Sump: เปลี่ยนชื่ออย่างเดียว (รหัสเดิม)


def _builtin(pid: str) -> dict:
    from app.utilities.points.builtins import WASTEWATER_BUILTINS
    from app.utilities.points.model import normalize_point
    return normalize_point("wastewater", next(b for b in WASTEWATER_BUILTINS if b["id"] == pid))


def _connected(cfg: dict) -> bool:
    if cfg.get("source") == "modbus":
        return bool((cfg.get("modbus") or {}).get("host"))
    return bool(cfg.get("topic"))


def convert_point(old_id: str, cfg: dict, new: dict | None, notes: list[str]) -> dict:
    """config ของจุดเดิม → config ใหม่ (new = ค่าตั้งต้นใหม่จาก builtins ; None = ทดสอบแบบไม่มี builtins)"""
    nid = POINT[old_id]
    out = copy.deepcopy(cfg)
    out["id"] = nid
    if out.get("objectId") in OBJECT:
        out["objectId"] = OBJECT[out["objectId"]]
    th, en = OLD_NAMES[old_id]
    if new:
        if out.get("name") == th:
            out["name"] = new["name"]
        else:
            notes.append(f"  {old_id}→{nid}: คงชื่อที่ตั้งเอง '{out.get('name')}'")
        if out.get("nameEn") in (en, "", None):
            out["nameEn"] = new["nameEn"]
        if out.get("icon") == OLD_ICON[old_id]:
            out["icon"] = new["icon"]
        if old_id in OLD_FIELD_KEYS:
            keys = {f.get("key") for f in out.get("fields") or []}
            if _connected(out):
                notes.append(f"  {old_id}→{nid}: เชื่อมต่อแล้ว → คงช่องข้อมูลเดิม {sorted(keys)}")
            elif keys <= OLD_FIELD_KEYS[old_id]:
                out["fields"] = copy.deepcopy(new["fields"])
                notes.append(f"  {old_id}→{nid}: ช่องข้อมูล {sorted(keys)} → {[f['key'] for f in new['fields']]}")
            else:
                notes.append(f"  {old_id}→{nid}: มีช่องที่เพิ่มเอง → คงช่องข้อมูลเดิม {sorted(keys)}")
    return out


def map_sensor_key(k: str) -> str:
    """'<id>.<metric>' ของ alarm"""
    pid, dot, metric = k.partition(".")
    return f"{POINT[pid]}{dot}{metric}" if dot and pid in POINT else k


def convert_rules(data: dict) -> dict:
    out = {}
    for k, r in data.items():
        nk = map_sensor_key(k)
        if isinstance(r, dict) and "sensorKey" in r:
            r = {**r, "sensorKey": map_sensor_key(r["sensorKey"])}
        out[nk] = r
    return out


_LINK = re.compile(r"^(/wastewater/units/)(eq|anae|aer)$")


def convert_factory(data: dict) -> dict:
    """การตั้งค่าแผนผังโรงงาน: key ของเซนเซอร์ / วัตถุ / ลิงก์ — ทุก mapping ทำพร้อมกัน (สลับกันได้ไม่ชน)"""
    d = copy.deepcopy(data)
    ks = lambda k: SENSOR.get(k, k)
    for name in ("disabled", "alarmOff"):
        if isinstance(d.get(name), list):
            d[name] = [ks(x) for x in d[name]]
    for name in ("hiddenFields", "detailLinks", "names", "fieldNames", "extraFields", "removedFields", "mainField", "trKva"):
        if isinstance(d.get(name), dict):
            d[name] = {ks(k): v for k, v in d[name].items()}
    if isinstance(d.get("detailLinks"), dict):
        d["detailLinks"] = {k: (_LINK.sub(lambda m: m.group(1) + POINT[m.group(2)], v) if isinstance(v, str) else v) for k, v in d["detailLinks"].items()}
    if isinstance(d.get("buildings"), dict):
        d["buildings"] = {OBJECT.get(k, k): v for k, v in d["buildings"].items()}
    return d


async def run(apply: bool) -> int:
    import asyncpg
    from app.db.schemas import SEARCH_PATH
    from app.utilities.config import settings
    from app.utilities.db import _init_conn

    conn = await asyncpg.connect(settings.DATABASE_URL, server_settings={"search_path": SEARCH_PATH})
    await _init_conn(conn)
    notes: list[str] = []
    try:
        ids = {r["id"] for r in await conn.fetch("SELECT id FROM ww_points")}
        olds = [k for k in POINT if k in ids]
        if not olds:
            print("ไม่พบจุดรหัสเดิม (eq / anae / aer) — ไม่มีอะไรต้องย้าย")
            return 0
        if "anae" not in ids and "aer" not in ids and "final" in ids:
            print("ดูเหมือนย้ายไปแล้ว (มี final แต่ไม่มี anae / aer) — หยุด")
            return 1
        # จุดรหัสใหม่ที่ระบบสร้างเองระหว่างนี้ (เริ่ม backend ใหม่ก่อนย้าย): ลบได้เฉพาะที่ยังไม่เชื่อมต่อและไม่มีข้อมูล
        drop: list[str] = []
        for nid in ("final", "sbr"):
            if nid not in ids:
                continue
            cfg = await conn.fetchval("SELECT config FROM ww_points WHERE id = $1", nid)
            n = await conn.fetchval("SELECT count(*) FROM ww_readings WHERE system_id = $1", nid)
            if _connected(cfg) or n:
                print(f"มีจุด '{nid}' อยู่แล้ว (เชื่อมต่อแล้ว หรือมีข้อมูล {n} แถว) — หยุด ตรวจสอบด้วยตนเองก่อน")
                return 1
            drop.append(nid)

        async with conn.transaction():
            for nid in drop:
                await conn.execute("DELETE FROM ww_points WHERE id = $1", nid)
                notes.append(f"ลบจุดตั้งต้น '{nid}' ที่ระบบสร้างเอง (ว่าง)")

            # ---- จุด (ผ่านรหัสชั่วคราว: eq ถูกใช้ทั้งต้นทางและปลายทาง)
            rows = await conn.fetch("SELECT id, config FROM ww_points WHERE id = ANY($1::text[])", olds)
            for r in rows:
                await conn.execute("UPDATE ww_points SET id = $1 WHERE id = $2", TMP + r["id"], r["id"])
            for r in rows:
                new = _builtin(POINT[r["id"]])
                cfg = convert_point(r["id"], r["config"], new, notes)
                await conn.execute("UPDATE ww_points SET id = $1, config = $2, updated_at = now(), updated_by = 'migrate_ww_codes' WHERE id = $3",
                                   cfg["id"], cfg, TMP + r["id"])
                notes.append(f"จุด {r['id']} → {cfg['id']}  ({cfg.get('name')})")
            pump = await conn.fetchval("SELECT config FROM ww_points WHERE id = $1", PUMP[0])
            if pump and pump.get("name") == PUMP[1][0]:
                p = _builtin(PUMP[0])
                pump = {**pump, "name": p["name"], "nameEn": p["nameEn"] if pump.get("nameEn") in (PUMP[1][1], "", None) else pump.get("nameEn")}
                await conn.execute("UPDATE ww_points SET config = $1, updated_at = now(), updated_by = 'migrate_ww_codes' WHERE id = $2", pump, PUMP[0])
                notes.append(f"ปั๊ม {PUMP[0]}: ชื่อ → {p['name']}")

            # ---- ค่าที่อ่าน (unique index system_id+metric+time → ผ่านรหัสชั่วคราว)
            for old in olds:
                st = await conn.execute("UPDATE ww_readings SET system_id = $1 WHERE system_id = $2", TMP + old, old)
                notes.append(f"ww_readings {old}: {st.split()[-1]} แถว")
            for old in olds:
                await conn.execute("UPDATE ww_readings SET system_id = $1 WHERE system_id = $2", POINT[old], TMP + old)

            # ---- alarm rules
            rules = await conn.fetchval("SELECT data FROM alarm_settings WHERE system = 'wastewater' AND kind = 'rules'")
            if isinstance(rules, dict) and rules:
                new_rules = convert_rules(rules)
                await conn.execute("UPDATE alarm_settings SET data = $1, updated_at = now(), updated_by = 'migrate_ww_codes' WHERE system = 'wastewater' AND kind = 'rules'", new_rules)
                changed = sum(1 for k in rules if map_sensor_key(k) != k)
                notes.append(f"alarm rules: เปลี่ยน key {changed} รายการ")

            # ---- alarm events (CASE ใน statement เดียว — ไม่มี unique บนคอลัมน์เหล่านี้)
            case = lambda col, m: "CASE " + col + " " + " ".join(f"WHEN '{a}' THEN '{b}'" for a, b in m.items()) + f" ELSE {col} END"
            sk_case = "CASE " + " ".join(f"WHEN sensor_key LIKE '{a}.%' THEN '{b}' || substr(sensor_key, {len(a) + 1})" for a, b in POINT.items()) + " ELSE sensor_key END"
            names = {POINT[k]: v for k, v in OLD_NAMES.items()}
            st = await conn.execute(f"""UPDATE alarm_events SET group_id = {case('group_id', GROUP)}, device_name = {case('device_name', POINT)}, sensor_key = {sk_case}
                                        WHERE system = 'wastewater' AND device_name = ANY($1::text[])""", list(POINT))
            notes.append(f"alarm_events: {st.split()[-1]} แถว")
            for nid, (th, en) in names.items():
                b = _builtin(nid)
                await conn.execute("UPDATE alarm_events SET device_th = $1 WHERE system = 'wastewater' AND device_name = $2 AND device_th = $3", b["name"], nid, th)
                await conn.execute("UPDATE alarm_events SET device_en = $1 WHERE system = 'wastewater' AND device_name = $2 AND device_en = $3", b["nameEn"], nid, en)

            # ---- การตั้งค่าแผนผังโรงงาน
            fs = await conn.fetchval("SELECT data FROM app_settings WHERE key = 'factory-sensors'")
            if isinstance(fs, dict):
                nfs = convert_factory(fs)
                if nfs != fs:
                    await conn.execute("UPDATE app_settings SET data = $1, updated_at = now(), updated_by = 'migrate_ww_codes' WHERE key = 'factory-sensors'", nfs)
                    notes.append("app_settings 'factory-sensors': เปลี่ยน key แล้ว")

            print("\n".join(notes))
            if not apply:
                raise _DryRun()
        print("\n✔ ย้ายเสร็จ (commit แล้ว)")
        if await conn.fetchval("SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'timescaledb')"):
            for view in ("wastewater.ww_readings_1m", "wastewater.ww_readings_1h"):
                if await conn.fetchval("SELECT to_regclass($1) IS NOT NULL", view):
                    print(f"refresh {view} ...")
                    await conn.execute(f"CALL refresh_continuous_aggregate('{view}', NULL, NULL)")
        return 0
    except _DryRun:
        print("\n(ทดลองเท่านั้น — ยกเลิกทั้งหมดแล้ว ; ใส่ --apply เพื่อย้ายจริง)")
        return 0
    finally:
        await conn.close()


class _DryRun(Exception):
    pass


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--apply", action="store_true", help="ย้ายจริง (ไม่ใส่ = ทดลองแล้วยกเลิก)")
    sys.exit(asyncio.run(run(ap.parse_args().apply)))
