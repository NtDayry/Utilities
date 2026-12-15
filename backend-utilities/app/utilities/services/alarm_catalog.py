"""รายการเซนเซอร์ที่ตั้งการแจ้งเตือนได้ของแต่ละระบบ (สร้างจากข้อมูลในฐานข้อมูล ไม่มีข้อมูลจำลอง)

    water       ถัง/บ่อ/มิเตอร์ที่เพิ่มจากหน้าเว็บ (water_systems) + บ่อน้ำประปาโรงงานและระบบปั๊ม (supply_source)
    electrical  จุดวัดไฟฟ้า (el_points)
    wastewater  หน่วยบำบัดน้ำเสีย (ww_points)
    boiler      Boiler / น้ำมันดีเซล (bo_points)
    solar       โซลาร์เซลล์ (so_points)
    chiller     ชิลเลอร์ (ch_points)

โครงสร้างตรงกับ AlarmGroupDef / AlarmSensorDef ของ frontend (src/lib/utilityAlarms/types.ts)
sensor.ref = id ของระบบ/จุด (ใช้จับคู่กับค่า metric ที่ ingest อ่านได้), sensor.metricName = ชื่อ metric
"""
from __future__ import annotations

from app.utilities.config import settings
from app.utilities.points.model import EL_FIELD_MAP, is_connected

WATER_GROUP = "water-system:"
SUPPLY_ID = "__water_supply__"
COMM_METRIC = "comm"

EL_GROUPS = {
    "main": ("el_main", "bolt", "มิเตอร์ไฟฟ้าหลัก", "Main power meter", "จุดรับไฟจากการไฟฟ้า", "Utility intake"),
    "transformer": ("el_tr", "transformer", "หม้อแปลงไฟฟ้า", "Transformers", "โหลด แรงดัน และคุณภาพไฟฟ้า", "Load, voltage and power quality"),
    "chiller": ("el_chiller", "chiller", "Chiller", "Chillers", "โหลดเครื่องทำน้ำเย็น", "Chiller loads"),
    "utility": ("el_utility", "air", "ระบบสาธารณูปโภค", "Utilities", "โหลดงานระบบอื่นๆ", "Other utility loads"),
    "generator": ("el_gen", "generator", "เครื่องปั่นไฟ", "Generators", "ไฟสำรอง น้ำมัน และสถานะเครื่อง", "Standby power, fuel and engine status"),
    "ats": ("el_gen", "generator", "เครื่องปั่นไฟ", "Generators", "ไฟสำรอง น้ำมัน และสถานะเครื่อง", "Standby power, fuel and engine status"),
}
EL_NAMES: dict[str, tuple[str, str]] = {
    # แรงดัน
    "v_ll": ("แรงดันไฟฟ้าเฉลี่ย (L-L)", "Average voltage (L-L)"),
    "v_l12": ("แรงดัน L1-L2", "Voltage L1-L2"),
    "v_l23": ("แรงดัน L2-L3", "Voltage L2-L3"),
    "v_l31": ("แรงดัน L3-L1", "Voltage L3-L1"),
    "v_l1": ("แรงดัน L1-N", "Voltage L1-N"),
    "v_l2": ("แรงดัน L2-N", "Voltage L2-N"),
    "v_l3": ("แรงดัน L3-N", "Voltage L3-N"),
    "v_unbalance_pct": ("แรงดันไม่สมดุล", "Voltage unbalance"),
    "phase_loss": ("ไฟตกเฟส / เฟสขาด", "Phase loss"),
    # กระแส
    "a_avg": ("กระแสเฉลี่ย", "Average current"),
    "a_l1": ("กระแส L1", "Current L1"),
    "a_l2": ("กระแส L2", "Current L2"),
    "a_l3": ("กระแส L3", "Current L3"),
    "unbalance_pct": ("กระแสไม่สมดุล", "Current unbalance"),
    # กำลังไฟฟ้า
    "kw": ("กำลังไฟฟ้า", "Demand"),
    "kva": ("กำลังไฟฟ้าปรากฏ", "Apparent power"),
    "kvar": ("กำลังไฟฟ้ารีแอคทีฟ", "Reactive power"),
    "load_pct": ("โหลดเทียบพิกัด kVA", "Load vs. kVA rating"),
    "gen_load_pct": ("โหลดเครื่องปั่นไฟ", "Generator load"),
    # คุณภาพไฟฟ้า
    "pf": ("ตัวประกอบกำลัง (PF)", "Power factor"),
    "hz": ("ความถี่", "Frequency"),
    # เครื่องยนต์
    "fuel_pct": ("ระดับน้ำมัน", "Fuel level"),
    "fuel_l": ("ปริมาณน้ำมัน", "Fuel volume"),
    "coolant_c": ("อุณหภูมิน้ำหล่อเย็น", "Coolant temperature"),
    "oil_bar": ("แรงดันน้ำมันเครื่อง", "Oil pressure"),
    "battery_v": ("แรงดันแบตเตอรี่", "Battery voltage"),
    "rpm": ("ความเร็วรอบเครื่องยนต์", "Engine speed"),
    # สถานะเครื่องปั่นไฟ
    "running": ("เครื่องปั่นไฟเดินเครื่อง", "Generator running"),
    "gen_fault": ("เครื่องปั่นไฟขัดข้อง (Shutdown)", "Generator fault (shutdown)"),
    "gen_trip": ("เครื่องปั่นไฟตัดวงจร (Electrical trip)", "Generator electrical trip"),
    "gen_warning": ("เครื่องปั่นไฟแจ้งเตือน (Warning)", "Generator warning"),
    # ไฟหลักที่คอนโทรลเลอร์เครื่องปั่นไฟวัด
    "mains_v": ("แรงดันไฟหลัก", "Mains voltage"),
    "mains_hz": ("ความถี่ไฟหลัก", "Mains frequency"),
    # ATS
    "ln1_state": ("ATS: สถานะไฟหลัก (LN1) ผิดปกติ", "ATS: mains line (LN1) abnormal"),
    "ln2_state": ("ATS: สถานะไฟปั่นไฟ (LN2) ผิดปกติ", "ATS: generator line (LN2) abnormal"),
    "ln1_v": ("ATS: แรงดันไฟหลัก (LN1)", "ATS: mains voltage (LN1)"),
    "ln1_hz": ("ATS: ความถี่ไฟหลัก (LN1)", "ATS: mains frequency (LN1)"),
    "ln2_v": ("ATS: แรงดันไฟปั่นไฟ (LN2)", "ATS: generator voltage (LN2)"),
    "ln2_hz": ("ATS: ความถี่ไฟปั่นไฟ (LN2)", "ATS: generator frequency (LN2)"),
    "ats_switch": ("ATS: สลับแหล่งจ่ายไม่สำเร็จ", "ATS: transfer failed"),
    "ats_alarm": ("ATS: มี alarm", "ATS: alarm active"),
    "cb1_trip": ("ATS: เบรกเกอร์ไฟหลัก (CB1) Trip", "ATS: mains breaker (CB1) tripped"),
    "cb2_trip": ("ATS: เบรกเกอร์ปั่นไฟ (CB2) Trip", "ATS: generator breaker (CB2) tripped"),
    "ats_auto": ("ATS: ไม่อยู่โหมด Auto", "ATS: not in Auto mode"),
}
# หมวดย่อยของแต่ละ metric (หน้าตั้งค่าแจ้งเตือนจัดกลุ่มย่อยตามนี้ — ลำดับ = ลำดับที่แสดง)
EL_CATEGORY: dict[str, str] = {
    **dict.fromkeys(("v_ll", "v_l12", "v_l23", "v_l31", "v_l1", "v_l2", "v_l3", "v_unbalance_pct", "phase_loss"), "voltage"),
    **dict.fromkeys(("a_avg", "a_l1", "a_l2", "a_l3", "unbalance_pct"), "current"),
    **dict.fromkeys(("kw", "kva", "kvar", "load_pct", "gen_load_pct"), "power"),
    **dict.fromkeys(("pf", "hz"), "quality"),
    **dict.fromkeys(("running", "gen_fault", "gen_trip", "gen_warning"), "gen_status"),
    **dict.fromkeys(("fuel_pct", "fuel_l", "coolant_c", "oil_bar", "battery_v", "rpm"), "engine"),
    **dict.fromkeys(("mains_v", "mains_hz"), "mains"),
    **dict.fromkeys(("ln1_state", "ln2_state", "ats_switch", "ats_alarm", "cb1_trip", "cb2_trip", "ats_auto", "ln1_v", "ln1_hz", "ln2_v", "ln2_hz"), "ats"),
    "comm": "comm",
}
WW_ICON = {"eq": "pond", "eqpump": "pump", "aer": "process", "anae": "process", "sand": "process", "pool": "quality", "panel": "panel",
           "boiler": "boiler", "fuel": "fuel", "solar": "solar"}
# domain ที่ใช้ field อิสระ → (prefix ของ group id, ไอคอนตั้งต้น)
FREE_SYSTEMS = {"wastewater": ("ww_", "process"), "boiler": ("bo_", "boiler"), "solar": ("so_", "solar"), "chiller": ("ch_", "chiller")}
# onoff ที่เป็นสัญญาณขัดข้อง → แจ้งเตือนวิกฤตเปิดไว้ตั้งแต่ต้น
FAULT_KEYS = {"fault", "alarm", "trip"}


def _group(gid: str, system: str, icon: str, th: str, en: str, desc_th: str = "", desc_en: str = "") -> dict:
    return {"id": gid, "system": system, "icon": icon, "th": th, "en": en, "descTh": desc_th, "descEn": desc_en}


def _analog(gid: str, ref: str, metric: str, dev: tuple[str, str], name: tuple[str, str], unit: str, dp: int, defaults: dict) -> dict:
    return {
        "key": f"{ref}.{metric}", "groupId": gid, "ref": ref, "deviceName": ref, "metricName": metric,
        "deviceTh": dev[0], "deviceEn": dev[1] or dev[0], "th": name[0], "en": name[1] or name[0],
        "unit": unit, "dp": dp, "kind": "analog", "defaults": defaults,
    }


def _digital(gid: str, ref: str, metric: str, dev: tuple[str, str], name: tuple[str, str], state: tuple[str, str],
             severity: str, comm: bool = False, enabled: bool = True, notify_line: bool | None = None) -> dict:
    return {
        "key": f"{ref}.{metric}", "groupId": gid, "ref": ref, "deviceName": ref, "metricName": metric,
        "deviceTh": dev[0], "deviceEn": dev[1] or dev[0], "th": name[0], "en": name[1] or name[0],
        "unit": "", "dp": 0, "kind": "digital", "stateTh": state[0], "stateEn": state[1], "comm": comm,
        "defaults": {"enabled": enabled, "stateSeverity": severity, "triggerOn": 1, "delaySec": 0 if comm else 3,
                     "notifyLine": severity == "critical" if notify_line is None else notify_line},
    }


def _comm(gid: str, ref: str, dev: tuple[str, str]) -> dict:
    return _digital(gid, ref, COMM_METRIC, dev, ("ขาดการสื่อสาร", "Communication lost"), ("ออฟไลน์", "Offline"), "warning", comm=True)


TRIP = ("ขัดข้อง", "Trip")


# ---------------------------------------------------------------- ประปา
def water_catalog(systems: dict[str, dict], supply_topic: str) -> tuple[list[dict], list[dict]]:
    groups: list[dict] = []
    sensors: list[dict] = []
    if supply_topic:
        gid = WATER_GROUP + SUPPLY_ID
        dev = ("บ่อน้ำประปาโรงงาน + ระบบปั๊ม", "Water-supply tanks & pumps")
        groups.append(_group(gid, "water", "pond", *dev, "คอนโทรลเลอร์ WaterLevel", "WaterLevel controller"))
        sensors += [
            _analog(gid, SUPPLY_ID, "level_pct", dev, ("ระดับน้ำรวม", "Total water level"), "%", 1,
                    {"l": 20, "h": 95, "deadband": settings.ALARM_LEVEL_DEADBAND_PCT, "delaySec": 0}),
            _analog(gid, SUPPLY_ID, "flow_rate", dev, ("อัตราการไหลน้ำเข้า", "Inflow rate"), "m³/h", 2, {"enabled": False}),
            _analog(gid, SUPPLY_ID, "pressure_bar", dev, ("แรงดันในท่อ", "Line pressure"), "bar", 2, {"enabled": False, "deadband": 0.1, "delaySec": 30}),
        ]
        for i in (1, 2):
            pump = (f"ปั๊มน้ำ {i}", f"Pump {i}")
            sensors += [
                _digital(gid, SUPPLY_ID, f"pump{i}_fault", dev, (f"{pump[0]} ขัดข้อง", f"{pump[1]} fault"), TRIP, "critical"),
                _analog(gid, SUPPLY_ID, f"pump{i}_current", dev, (f"{pump[0]} กระแส", f"{pump[1]} current"), "A", 1, {"enabled": False, "deadband": 0.2, "delaySec": 10}),
            ]
        sensors.append(_comm(gid, SUPPLY_ID, dev))

    for sid, cfg in systems.items():
        gid = WATER_GROUP + sid
        dev = (cfg["name"], cfg["name"])
        kind = cfg.get("kind")
        icon = "meter" if kind == "meter" else "pond" if kind == "pond" else "tank"
        groups.append(_group(gid, "water", icon, cfg["name"], cfg["name"], cfg.get("location") or "", cfg.get("location") or ""))
        s = cfg["sensors"]
        if s["level"]["enabled"] and kind != "meter":
            sensors.append(_analog(gid, sid, "level_pct", dev, ("ระดับน้ำ", "Water level"), "%", 1,
                                   {"l": cfg["lowPct"], "h": cfg["highPct"], "deadband": settings.ALARM_LEVEL_DEADBAND_PCT, "delaySec": 0}))
        if s["flowRate"]["enabled"]:
            sensors.append(_analog(gid, sid, "flow_rate", dev, ("อัตราการไหล", "Flow rate"), s["flowRate"]["unit"] or "m³/h", 2, {"enabled": False}))
        for i, p in enumerate(cfg.get("pumps") or [], start=1):
            sensors.append(_digital(gid, sid, f"pump{i}_fault", dev, (f"{p['name']} ขัดข้อง", f"{p['name']} fault"), TRIP, "critical"))
        if cfg.get("topic"):
            sensors.append(_comm(gid, sid, dev))
    return groups, sensors


# ---------------------------------------------------------------- ไฟฟ้า
# ค่าของเครื่องปั่นไฟที่ตรวจเฉพาะตอนเครื่องเดิน (running = 1 มาแล้ว GEN_SETTLE_SEC วินาที) — ตอนหยุดเป็น 0 / ไม่มีความหมาย
# ค่าที่ตรวจตลอด: น้ำมัน, น้ำหล่อเย็น, แบตเตอรี่, Shutdown / Trip / Warning, ไฟหลัก, ขาดการสื่อสาร
GEN_RUNNING_ONLY = {"v_ll", "v_l12", "v_l23", "v_l31", "v_l1", "v_l2", "v_l3", "v_unbalance_pct", "hz", "pf",
                    "a_l1", "a_l2", "a_l3", "unbalance_pct", "kw", "kva", "kvar", "load_pct", "gen_load_pct", "oil_bar", "rpm"}
GEN_SETTLE_SEC = 30
# แรงดันระบบ 400/230 V — เตือน ±5%, วิกฤต ±10%
V_LL = {"ll": 360, "l": 380, "h": 420, "hh": 440, "deadband": 2, "delaySec": 10}
V_LN = {"ll": 207, "l": 219, "h": 241, "hh": 253, "deadband": 1, "delaySec": 10}
V_NOMINAL_LL = 400


def _el_available(cfg: dict) -> set[str]:
    on = {f["key"] for f in cfg["fields"] if f["enabled"]}
    have = set(on)
    if on & {"a_l1", "a_l2", "a_l3"}:
        have.add("a_avg")
    if on & {"v_l1", "v_l2", "v_l3", "v_l12", "v_l23", "v_l31"}:
        have.add("v_ll")
    if {"v_l12", "v_l23", "v_l31"} <= on or {"v_l1", "v_l2", "v_l3"} <= on:
        have.add("v_unbalance_pct")
    if {"a_l1", "a_l2", "a_l3"} <= on:
        have.add("unbalance_pct")
    if {"kw_l1", "kw_l2", "kw_l3"} <= on:
        have.add("kw")
    if "kva" in have or ("kw" in have and "pf" in have) or ("v_ll" in have and "a_avg" in have):
        have.add("kva")
    if "kw" in have and "kva" in have:
        have.update(("pf", "kvar"))
    if cfg.get("ratingKva") and "kva" in have:
        have.add("load_pct")
    for cb in ("cb1", "cb2"):
        if f"{cb}_state" in on:
            have.add(f"{cb}_trip")
    return have


def electrical_catalog(points: dict[str, dict]) -> tuple[list[dict], list[dict]]:
    used: dict[str, dict] = {}
    sensors: list[dict] = []
    for pid, cfg in points.items():
        typ = cfg["type"]
        gid, icon, gth, gen, dth, den = EL_GROUPS[typ]
        used.setdefault(gid, _group(gid, "electrical", icon, gth, gen, dth, den))
        dev = (cfg["name"], cfg.get("nameEn") or cfg["name"])
        have = _el_available(cfg)
        rating = cfg.get("ratingKva") or 0
        # กระแสพิกัด (A) จาก kVA ที่ 400 V
        i_rated = rating * 1000 / (3 ** 0.5 * V_NOMINAL_LL) if rating else 0

        # เครื่องปั่นไฟ: ค่าที่เป็น 0 / ผิดปกติเองตอนเครื่องหยุด → ตรวจเฉพาะตอนเครื่องเดิน และเดินนิ่งแล้ว (พ้นช่วงเร่งเครื่อง)
        gated = typ == "generator" and "running" in have

        def add(s: dict) -> None:
            s["category"] = EL_CATEGORY.get(s["metricName"], "other")
            if gated and s["metricName"] in GEN_RUNNING_ONLY:
                s["whenOn"] = "running"
                s["settleSec"] = GEN_SETTLE_SEC
            sensors.append(s)

        def A(metric: str, defaults: dict, name: tuple[str, str] | None = None) -> None:
            if metric in have:
                unit, dp = ("%", 1) if metric.endswith("_pct") and metric not in EL_FIELD_MAP else EL_FIELD_MAP[metric][:2]
                add(_analog(gid, pid, metric, dev, name or EL_NAMES[metric], unit, dp, defaults))

        def D(metric: str, state: tuple[str, str], severity: str, **kw) -> None:
            if metric in have:
                trigger = kw.pop("trigger_on", 1)
                s = _digital(gid, pid, metric, dev, EL_NAMES[metric], state, severity, **kw)
                s["defaults"]["triggerOn"] = trigger
                add(s)

        off = {"enabled": False}
        # ---- แรงดัน
        A("v_ll", dict(V_LL))
        for k in ("v_l12", "v_l23", "v_l31"):
            A(k, dict(V_LL))
        for k in ("v_l1", "v_l2", "v_l3"):
            A(k, dict(V_LN))
        A("v_unbalance_pct", {"h": 2, "hh": 3, "deadband": 0.2, "delaySec": 300})
        D("phase_loss", ("เกิดเหตุ", "Active"), "critical")
        # ---- กระแส (มีพิกัด kVA → เตือน 90% / วิกฤต 100% ของกระแสพิกัด)
        A("a_avg", off)
        for k in ("a_l1", "a_l2", "a_l3"):
            A(k, {"h": round(i_rated * 0.9), "hh": round(i_rated), "deadband": 2, "delaySec": 60} if i_rated else dict(off))
        A("unbalance_pct", {"h": 10, "hh": 20, "deadband": 1, "delaySec": 300})
        # ---- กำลังไฟฟ้า
        if "load_pct" in have:
            name = EL_NAMES["load_pct"] if typ != "transformer" else ("โหลดหม้อแปลง", "Transformer loading")
            A("load_pct", {"h": 80, "hh": 95, "deadband": 2, "delaySec": 300}, name)
        A("kw", {"enabled": False, "deadband": 1, "delaySec": 900})
        A("kva", {"enabled": False, "deadband": 1, "delaySec": 900})
        A("kvar", {"enabled": False, "deadband": 1, "delaySec": 900})
        A("gen_load_pct", {"h": 80, "hh": 100, "deadband": 2, "delaySec": 60})
        # ---- คุณภาพไฟฟ้า
        A("pf", {"ll": 0.8, "l": 0.85, "deadband": 0.01, "delaySec": 900})
        if typ == "generator":
            A("hz", {"ll": 48, "l": 49, "h": 51.5, "hh": 52, "deadband": 0.1, "delaySec": 10})
        else:
            A("hz", {"ll": 49, "l": 49.5, "h": 50.5, "hh": 51, "deadband": 0.05, "delaySec": 5, "enabled": typ == "main"})
        # ---- สถานะเครื่องปั่นไฟ
        D("running", ("เดินเครื่อง", "Running"), "info", enabled=False, notify_line=False)
        D("gen_fault", TRIP, "critical")
        D("gen_trip", TRIP, "critical")
        D("gen_warning", ("เกิดเหตุ", "Active"), "warning")
        # ---- เครื่องยนต์
        A("fuel_pct", {"ll": 15, "l": 30, "deadband": 1, "delaySec": 60})
        A("fuel_l", off)
        A("coolant_c", {"h": 95, "hh": 105, "deadband": 1, "delaySec": 30})
        A("oil_bar", {"ll": 1.0, "l": 1.5, "deadband": 0.1, "delaySec": 10})
        A("battery_v", {"enabled": False, "deadband": 0.2, "delaySec": 60})
        A("rpm", {"enabled": False, "ll": 1400, "l": 1450, "h": 1550, "hh": 1600, "deadband": 5, "delaySec": 10})
        # ---- ไฟหลัก (แรงดัน L1-N ที่คอนโทรลเลอร์วัด) — ปิดไว้ก่อน เปิดในหน้าตั้งค่าแจ้งเตือน
        A("mains_v", {"enabled": False, "ll": 180, "l": 200, "deadband": 2, "delaySec": 10})
        A("mains_hz", {"enabled": False, "ll": 49, "l": 49.5, "h": 50.5, "hh": 51, "deadband": 0.05, "delaySec": 10})
        # ---- ATS — รหัสสถานะ: ไฟหลักผิดปกติ (≠ 0), สลับไม่สำเร็จ (= 4), alarm (bitmask ≠ 0)
        A("ln1_state", {"h": 0.5, "deadband": 0, "delaySec": 5})
        A("ln2_state", {"enabled": False, "h": 0.5, "deadband": 0, "delaySec": 5})
        A("ats_switch", {"hh": 3.5, "deadband": 0, "delaySec": 3})
        A("ats_alarm", {"hh": 0.5, "deadband": 0, "delaySec": 3})
        D("cb1_trip", TRIP, "critical")
        D("cb2_trip", TRIP, "critical")
        D("ats_auto", ("Manual", "Manual"), "warning", trigger_on=0)
        A("ln1_v", {"enabled": False, "ll": 180, "l": 200, "h": 250, "hh": 260, "deadband": 2, "delaySec": 10})
        A("ln1_hz", {"enabled": False, "ll": 49, "l": 49.5, "h": 50.5, "hh": 51, "deadband": 0.05, "delaySec": 10})
        A("ln2_v", {"enabled": False, "ll": 180, "l": 200, "h": 250, "hh": 260, "deadband": 2, "delaySec": 10})
        A("ln2_hz", {"enabled": False, "ll": 48, "l": 49, "h": 51.5, "hh": 52, "deadband": 0.1, "delaySec": 10})
        if is_connected(cfg):
            add(_comm(gid, pid, dev))
    order = [g[0] for g in EL_GROUPS.values()]
    groups = sorted(used.values(), key=lambda g: order.index(g["id"]))
    return groups, sensors


# ---------------------------------------------------------------- บำบัดน้ำเสีย
def _step(dp: int) -> float:
    return 10 ** -dp


def wastewater_catalog(points: dict[str, dict]) -> tuple[list[dict], list[dict]]:
    return free_catalog("wastewater", points)


def free_catalog(system: str, points: dict[str, dict]) -> tuple[list[dict], list[dict]]:
    """หน่วยที่ใช้ field อิสระ (wastewater / boiler / solar) — 1 หน่วย = 1 กลุ่ม"""
    prefix, default_icon = FREE_SYSTEMS[system]
    ww = system == "wastewater"
    units = sorted(points.values(), key=lambda u: (u["stage"] or 99, u["name"])) if ww else list(points.values())
    groups: list[dict] = []
    sensors: list[dict] = []
    for u in units:
        pid = u["id"]
        gid = f"{prefix}{pid}"
        desc = (u.get("location") or "", u.get("locationEn") or u.get("location") or "") if not ww else (f"ขั้นที่ {u['stage']} ของกระบวนการ", f"Process stage {u['stage']}") if u["stage"] > 0 else ("อุปกรณ์ / ตู้ควบคุม", "Equipment / control panel")
        groups.append(_group(gid, system, WW_ICON.get(u.get("icon") or "", default_icon), u["name"], u.get("nameEn") or u["name"], *desc))
        dev = (u["name"], u.get("nameEn") or u["name"])
        for f in u["fields"]:
            if not f["enabled"] or f["kind"] == "counter":
                continue
            name = (f.get("name") or f["key"], f.get("nameEn") or f.get("name") or f["key"])
            if f["kind"] == "onoff":
                if f["key"] in FAULT_KEYS or f["key"].endswith("_fault"):
                    sensors.append(_digital(gid, pid, f["key"], dev, name, TRIP, "critical"))
                else:
                    sensors.append(_digital(gid, pid, f["key"], dev, name, ("เกิดเหตุ", "Active"), "warning", enabled=False, notify_line=False))
                continue
            hh = f.get("limitMax")
            h = f.get("normalMax")
            # ความเข้มข้นที่มีแต่ค่ามาตรฐาน → เตือนล่วงหน้าที่ 80% ของค่ามาตรฐาน
            if h is None and hh is not None and f["unit"] == "mg/L":
                h = round(hh * 0.8, 1)
            ll, lo = f.get("limitMin"), f.get("normalMin")
            has_any = any(x is not None for x in (ll, lo, h, hh))
            step = _step(f["dp"])
            db = step * 5 if f["unit"] not in ("mg/L", "%") else (2 if f["unit"] == "mg/L" else 1)
            sensors.append(_analog(gid, pid, f["key"], dev, name, f["unit"], f["dp"], {
                "ll": ll, "l": lo, "h": h, "hh": hh, "enabled": has_any,
                "deadband": max(step, round(db / step) * step), "delaySec": 600 if f["unit"] == "mg/L" else 60,
            }))
        if is_connected(u):
            sensors.append(_comm(gid, pid, dev))
    return groups, sensors


# ---------------------------------------------------------------- rules
def default_rule(s: dict) -> dict:
    """ตรงกับ defaultRule() ของ frontend"""
    return {
        "sensorKey": s["key"], "enabled": True, "ll": None, "l": None, "h": None, "hh": None,
        "deadband": 0, "delaySec": 60, "triggerOn": 1, "stateSeverity": "critical",
        "notifyWeb": True, "notifyLine": False, "notifyEmail": False, "saveAlarm": True, "repeatMin": 0,
        **s["defaults"],
    }


def merge_rules(sensors: list[dict], saved: dict) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for s in sensors:
        r = default_rule(s)
        sv = saved.get(s["key"]) if isinstance(saved, dict) else None
        if isinstance(sv, dict):
            r.update({k: v for k, v in sv.items() if k in r})
        r["sensorKey"] = s["key"]
        out[s["key"]] = r
    return out
