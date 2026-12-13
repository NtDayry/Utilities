"""WebSocket endpoint for real-time system monitoring.

Pushes CPU, memory, disk, network, and Docker container stats
to all connected browser clients every 2 seconds using psutil.
"""

import asyncio
import json
import logging
import os
import re
import subprocess
import time
import urllib.request
from datetime import datetime, timezone
from typing import Set

import psutil
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

logger = logging.getLogger(__name__)
router = APIRouter()
_monitor_clients: Set[WebSocket] = set()

MONITOR_INTERVAL = 2  # seconds

# =========================================================
# Collect system metrics via psutil
# =========================================================
def _get_cpu_stats() -> dict:
    return {"usage": psutil.cpu_percent(interval=None)}

# ---------------------------------------------------------
# CPU temperature
#   1) psutil (Linux host / Raspberry Pi ที่มี /sys/class/hwmon)
#   2) vcgencmd (Raspberry Pi)
#   3) LibreHardwareMonitor บน Windows host (Remote Web Server → data.json)
#      Docker Desktop บน Windows รันใน WSL2 VM ซึ่งไม่มีเซนเซอร์อุณหภูมิให้อ่าน
#      container จึงต้องถามโปรแกรมฝั่ง Windows แทน
# ---------------------------------------------------------
HOST_TEMP_URL = os.getenv("HOST_TEMP_URL", "http://host.docker.internal:8085/data.json").strip()
HOST_TEMP_RETRY_SEC = 30          # ต่อไม่ได้ → เว้น 30 วินาทีก่อนลองใหม่ (ไม่ให้ทุกรอบช้า)
_host_temp_retry_at = 0.0

_CPU_SENSOR_KEYS = ("coretemp", "k10temp", "zenpower", "cpu_thermal", "cpu-thermal",
                    "soc_thermal", "x86_pkg_temp", "acpitz")
_CPU_LABEL_PREFER = ("package", "tctl", "tdie", "core max", "core average", "cpu")


def _psutil_cpu_temp() -> float | None:
    fn = getattr(psutil, "sensors_temperatures", None)   # Windows/macOS ไม่มีฟังก์ชันนี้
    if fn is None:
        return None
    try:
        temps = fn() or {}
    except Exception:
        return None
    for key in _CPU_SENSOR_KEYS:
        entries = temps.get(key)
        if entries:
            for pref in _CPU_LABEL_PREFER:
                hit = next((e for e in entries if pref in (e.label or "").lower()), None)
                if hit:
                    return float(hit.current)
            return float(entries[0].current)
    for entries in temps.values():                        # ไม่รู้จักชื่อ → ใช้ตัวแรกที่มี
        if entries:
            return float(entries[0].current)
    return None


def _vcgencmd_cpu_temp() -> float | None:
    try:
        output = subprocess.check_output(["vcgencmd", "measure_temp"],
                                         stderr=subprocess.DEVNULL, timeout=2).decode()
        return float(output.replace("temp=", "").replace("'C", "").strip())
    except Exception:
        return None


def _parse_lhm_value(v) -> float | None:
    if isinstance(v, (int, float)):
        return float(v)
    m = re.search(r"-?\d+(?:[.,]\d+)?", str(v or ""))
    return float(m.group(0).replace(",", ".")) if m else None


def _lhm_cpu_temp() -> float | None:
    """อ่านอุณหภูมิ CPU จาก LibreHardwareMonitor (Options → Remote Web Server)."""
    global _host_temp_retry_at
    if not HOST_TEMP_URL:
        return None
    now = time.monotonic()
    if now < _host_temp_retry_at:
        return None
    try:
        with urllib.request.urlopen(HOST_TEMP_URL, timeout=1.5) as r:
            tree = json.loads(r.read().decode("utf-8", errors="replace"))
    except Exception as e:
        logger.debug("LibreHardwareMonitor not reachable (%s): %s", HOST_TEMP_URL, e)
        _host_temp_retry_at = now + HOST_TEMP_RETRY_SEC
        return None

    found: list[tuple[str, float]] = []

    def walk(node: dict, in_cpu: bool, in_temp: bool) -> None:
        text = str(node.get("Text", ""))
        low = text.lower()
        sid = str(node.get("SensorId", "")).lower()
        if "cpu" in str(node.get("ImageURL", "")).lower():
            in_cpu = True
        if low == "temperatures":
            in_temp = True
        children = node.get("Children") or []
        is_cpu_temp = ("cpu/" in sid and "/temperature/" in sid) or (in_cpu and in_temp and not children)
        if is_cpu_temp and "distance" not in low:          # "Distance to TjMax" ไม่ใช่อุณหภูมิจริง
            val = _parse_lhm_value(node.get("Value"))
            if val is not None and 0 < val < 150:
                found.append((low, val))
        for ch in children:
            if isinstance(ch, dict):
                walk(ch, in_cpu, in_temp)

    walk(tree, False, False)
    if not found:
        return None
    for pref in _CPU_LABEL_PREFER:
        for label, val in found:
            if pref in label:
                return val
    return max(v for _, v in found)


def _get_cpu_temp() -> dict:
    """Get CPU temperature if available. source: psutil | vcgencmd | lhm | None"""
    for source, fn in (("psutil", _psutil_cpu_temp),
                       ("vcgencmd", _vcgencmd_cpu_temp),
                       ("lhm", _lhm_cpu_temp)):
        try:
            t = fn()
        except Exception:
            t = None
        if t is not None:
            return {"temp": round(t, 1), "source": source}
    return {"temp": None, "source": None}


# ---------------------------------------------------------
# GPU temperature
#   1) nvidia-smi (container ต้องเห็นการ์ดจอ: docker-compose `gpus: all`
#      — Docker Desktop/WSL2 + ไดรเวอร์ NVIDIA บน Windows จะ mount nvidia-smi ให้เอง)
#   2) LibreHardwareMonitor บน Windows host (sensor ของโหนด GPU)
# ---------------------------------------------------------
NVIDIA_SMI_RETRY_SEC = 60         # ไม่มี nvidia-smi / ไม่เห็นการ์ด → ไม่ต้องลองทุกรอบ
_nvidia_smi_retry_at = 0.0
_GPU_LABEL_PREFER = ("gpu core", "core", "gpu hot spot", "hot spot")


def _nvidia_smi_gpu_temp() -> tuple[float, str | None] | None:
    global _nvidia_smi_retry_at
    now = time.monotonic()
    if now < _nvidia_smi_retry_at:
        return None
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=temperature.gpu,name", "--format=csv,noheader,nounits"],
            stderr=subprocess.DEVNULL, timeout=3).decode("utf-8", errors="replace")
    except Exception:
        _nvidia_smi_retry_at = now + NVIDIA_SMI_RETRY_SEC
        return None
    for line in out.splitlines():                          # หลายการ์ด → ใช้การ์ดแรก
        parts = [p.strip() for p in line.split(",", 1)]
        val = _parse_lhm_value(parts[0]) if parts and parts[0] else None
        if val is not None and 0 < val < 150:
            return val, (parts[1] if len(parts) > 1 and parts[1] else None)
    return None


def _lhm_gpu_temp() -> tuple[float, str | None] | None:
    """อ่านอุณหภูมิ GPU จาก LibreHardwareMonitor (SensorId แบบ /gpu-nvidia/0/temperature/0)."""
    global _host_temp_retry_at
    if not HOST_TEMP_URL:
        return None
    now = time.monotonic()
    if now < _host_temp_retry_at:
        return None
    try:
        with urllib.request.urlopen(HOST_TEMP_URL, timeout=1.5) as r:
            tree = json.loads(r.read().decode("utf-8", errors="replace"))
    except Exception as e:
        logger.debug("LibreHardwareMonitor not reachable (%s): %s", HOST_TEMP_URL, e)
        _host_temp_retry_at = now + HOST_TEMP_RETRY_SEC
        return None

    found: list[tuple[str, float, str | None]] = []

    def walk(node: dict, gpu_name: str | None, in_temp: bool) -> None:
        text = str(node.get("Text", ""))
        low = text.lower()
        sid = str(node.get("SensorId", "")).lower()
        img = str(node.get("ImageURL", "")).lower()
        children = node.get("Children") or []
        if children and ("nvidia" in img or "ati" in img or "amd" in img or ("intel" in img and "gpu" in low)):
            gpu_name = text
        if low == "temperatures":
            in_temp = True
        is_gpu_temp = ("/gpu" in sid and "/temperature/" in sid) or (gpu_name and in_temp and not children)
        if is_gpu_temp:
            val = _parse_lhm_value(node.get("Value"))
            if val is not None and 0 < val < 150:
                found.append((low, val, gpu_name))
        for ch in children:
            if isinstance(ch, dict):
                walk(ch, gpu_name, in_temp)

    walk(tree, None, False)
    if not found:
        return None
    for pref in _GPU_LABEL_PREFER:
        for label, val, name in found:
            if pref in label:
                return val, name
    label, val, name = found[0]
    return val, name


def _get_gpu_temp() -> dict:
    """Get GPU temperature if available. source: nvidia-smi | lhm | None"""
    for source, fn in (("nvidia-smi", _nvidia_smi_gpu_temp),
                       ("lhm", _lhm_gpu_temp)):
        try:
            res = fn()
        except Exception:
            res = None
        if res is not None:
            t, name = res
            return {"temp": round(t, 1), "name": name, "source": source}
    return {"temp": None, "name": None, "source": None}


# ---------------------------------------------------------
# Uptime
# ---------------------------------------------------------
def _parse_docker_time(s: str | None) -> datetime | None:
    """Docker ส่งเวลาแบบ nanosecond เช่น 2026-11-19T03:12:01.123456789Z"""
    if not s or s.startswith("0001-01-01"):
        return None
    m = re.match(r"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})?$", s.strip())
    if not m:
        return None
    frac = (m.group(2) or "")[:7]              # . + 6 หลัก
    tz = m.group(3) or "Z"
    tz = "+00:00" if tz == "Z" else tz
    try:
        return datetime.fromisoformat(f"{m.group(1)}{frac}{tz}")
    except ValueError:
        return None


def _uptime_fields(started: datetime | None) -> dict:
    if started is None:
        return {"started_at": None, "uptime_sec": None}
    return {
        "started_at": started.astimezone(timezone.utc).isoformat(),
        "uptime_sec": max(0, int((datetime.now(timezone.utc) - started).total_seconds())),
    }


def _get_host_stats() -> dict:
    """เวลาเปิดเครื่องของ host (Docker Desktop บน Windows = เวลาที่ WSL2/Docker VM เริ่มทำงาน)."""
    try:
        started = datetime.fromtimestamp(psutil.boot_time(), tz=timezone.utc)
    except Exception:
        started = None
    f = _uptime_fields(started)
    return {"boot_time": f["started_at"], "uptime_sec": f["uptime_sec"]}


def _get_memory_stats() -> dict:
    mem = psutil.virtual_memory()
    return {
        "usage": mem.percent,
        "used_gb": round(mem.used / (1024 ** 3), 2),
        "total_gb": round(mem.total / (1024 ** 3), 2),
    }


def _get_disk_stats() -> dict:
    disk = psutil.disk_usage("/")
    return {
        "usage": disk.percent,
        "used_gb": round(disk.used / (1024 ** 3), 1),
        "total_gb": round(disk.total / (1024 ** 3), 1),
    }


def _get_network_stats() -> dict:
    net = psutil.net_io_counters()
    return {
        "bytes_sent_mb": round(net.bytes_sent / (1024 ** 2), 2),
        "bytes_recv_mb": round(net.bytes_recv / (1024 ** 2), 2),
    }


def _docker_sock_get(path: str):
    """GET Docker Engine API ผ่าน /var/run/docker.sock แล้วคืน JSON."""
    import socket
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    s.settimeout(2.0)
    try:
        s.connect("/var/run/docker.sock")
        s.sendall(f"GET {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n".encode())
        response = b""
        while True:
            chunk = s.recv(65536)
            if not chunk:
                break
            response += chunk
    finally:
        s.close()
    head, _, body = response.partition(b"\r\n\r\n")
    if b"transfer-encoding: chunked" in head.lower():
        out, rest = b"", body
        while rest:
            size_line, _, rest = rest.partition(b"\r\n")
            try:
                size = int(size_line.split(b";")[0].strip() or b"0", 16)
            except ValueError:
                break
            if size == 0:
                break
            out += rest[:size]
            rest = rest[size + 2:]
        body = out
    return json.loads(body.decode("utf-8"))


def _instance(name: str, state: str, started_at: str | None) -> dict:
    return {
        "name": name,
        "status": "ok" if state == "running" else "error",
        "queues": {},
        **_uptime_fields(_parse_docker_time(started_at)),
    }


def _get_docker_stats() -> dict:
    """Get Docker container info (+ uptime) via Docker SDK, Unix socket, or CLI fallback.

    Falls back gracefully across multiple methods so container metrics
    work reliably in Docker Desktop (Windows), Docker on Linux, or standalone mode.
    """
    instances: list[dict] = []

    # 1. Docker SDK (containers.list() inspect ให้แล้ว → มี State.StartedAt)
    try:
        import docker
        client = docker.from_env(timeout=3)
        for c in client.containers.list():
            st = c.attrs.get("State") or {}
            started = st.get("StartedAt") if isinstance(st, dict) else None
            instances.append(_instance(c.name, c.status, started))
        if instances:
            return {"app_count": len(instances), "instances": instances}
    except Exception as e:
        logger.debug("Docker SDK query failed: %s", e)

    # 2. Unix domain socket โดยตรง
    try:
        if os.path.exists("/var/run/docker.sock"):
            for c in _docker_sock_get("/containers/json"):
                names = c.get("Names", [])
                name = names[0].lstrip("/") if names else c.get("Id", "")[:12]
                started = None
                try:
                    started = (_docker_sock_get(f"/containers/{c.get('Id')}/json").get("State") or {}).get("StartedAt")
                except Exception:
                    pass
                instances.append(_instance(name, c.get("State", ""), started))
            if instances:
                return {"app_count": len(instances), "instances": instances}
    except Exception as e:
        logger.debug("Unix socket Docker query failed: %s", e)

    # 3. docker CLI
    try:
        res = subprocess.run(["docker", "ps", "-q"], capture_output=True, text=True, timeout=3)
        ids = res.stdout.split() if res.returncode == 0 else []
        if ids:
            res = subprocess.run(
                ["docker", "inspect", "-f", "{{.Name}}|{{.State.Status}}|{{.State.StartedAt}}", *ids],
                capture_output=True, text=True, timeout=3,
            )
            for line in res.stdout.strip().splitlines():
                parts = line.split("|")
                if len(parts) == 3:
                    instances.append(_instance(parts[0].lstrip("/").strip(), parts[1].strip(), parts[2].strip()))
    except Exception as e:
        logger.debug("Subprocess Docker query failed: %s", e)

    return {"app_count": len(instances), "instances": instances}


def _collect_payload() -> dict:
    return {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "cpu": _get_cpu_stats(),
        "cpu_temp": _get_cpu_temp(),
        "gpu_temp": _get_gpu_temp(),
        "host": _get_host_stats(),
        "memory": _get_memory_stats(),
        "disk": _get_disk_stats(),
        "network": _get_network_stats(),
        "docker": _get_docker_stats(),
    }


# =========================================================
# Background broadcaster
# =========================================================

async def _broadcast_loop():
    """Continuously collect metrics and broadcast to all clients."""
    # Prime the CPU percent measurement (first call always returns 0)
    psutil.cpu_percent(interval=None)

    while True:
        if _monitor_clients:
            # เก็บค่าใน thread แยก: การถาม Docker (socket/CLI) อาจใช้เวลาหลายวินาที
            # ถ้ารันใน event loop จะทำให้ API / WebSocket / MQTT ทั้งหมดค้างไปด้วย
            try:
                payload = await asyncio.to_thread(_collect_payload)
            except Exception:
                logger.exception("monitor: collect failed")
                await asyncio.sleep(MONITOR_INTERVAL)
                continue
            data = json.dumps(payload)

            disconnected: set[WebSocket] = set()
            for ws in _monitor_clients:
                try:
                    await ws.send_text(data)
                except Exception:
                    disconnected.add(ws)

            for ws in disconnected:
                _monitor_clients.discard(ws)

        await asyncio.sleep(MONITOR_INTERVAL)


# Keep a reference so we only start one background task
_broadcast_task: asyncio.Task | None = None


def _ensure_broadcast_started():
    global _broadcast_task
    if _broadcast_task is None or _broadcast_task.done():
        _broadcast_task = asyncio.get_event_loop().create_task(_broadcast_loop())


# =========================================================
# WebSocket endpoint — browser clients connect here
# =========================================================

@router.websocket("/ws/monitor")
async def ws_monitor(websocket: WebSocket):
    """WebSocket for system monitoring dashboard clients."""
    # Authenticate and check permission
    token = websocket.cookies.get("access_token") or websocket.query_params.get("token")
    if not token:
        await websocket.close(code=4003, reason="Unauthorized")
        return

    try:
        from app.core.security import decode_token
        from app.core.redis_client import get_user_cache
        from app.api.routes.auth import get_permissions_for_role
        from app.db.session import AsyncSessionLocal

        payload = decode_token(token)
        username = payload.get("sub")
        role = payload.get("role")
        if not username:
            await websocket.close(code=4003, reason="Unauthorized")
            return

        if role != "super admin":
            perms = []
            cached = await get_user_cache(username)
            if cached and isinstance(cached.get("permissions"), list):
                perms = cached["permissions"]
            else:
                async with AsyncSessionLocal() as session:
                    perms = await get_permissions_for_role(role, session)

            if "*" not in perms and "page:system_monitor" not in perms:
                await websocket.close(code=4003, reason="Forbidden")
                return
    except Exception:
        await websocket.close(code=4003, reason="Invalid token")
        return

    await websocket.accept()
    _monitor_clients.add(websocket)
    _ensure_broadcast_started()
    logger.info(f"Monitor client connected. Total: {len(_monitor_clients)}")

    try:
        while True:
            # Keep connection alive — client may send pings
            raw = await websocket.receive_text()
            try:
                msg = json.loads(raw)
                if msg.get("type") == "ping":
                    await websocket.send_json({"type": "pong"})
            except json.JSONDecodeError:
                pass
    except WebSocketDisconnect:
        pass
    finally:
        _monitor_clients.discard(websocket)
        logger.info(f"Monitor client disconnected. Total: {len(_monitor_clients)}")
