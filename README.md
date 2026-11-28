# Utilities System — คู่มือการรัน / Dev / Build

ระบบมอนิเตอร์ Utilities ของโรงงาน (Purified Water, ประปา/บ่อน้ำ, ไฟฟ้า, น้ำเสีย, Boiler, โซลาร์เซลล์, LoRaWAN)
รันทั้งหมดด้วย Docker Compose บนเครื่องเดียว

```
D:\Utilities
├─ backend-utilities\     ← stack หลัก (docker-compose.yml ที่ใช้งานจริงอยู่ที่นี่)
│   ├─ app\               FastAPI (utilities-api)
│   ├─ frontend\Dockerfile  build หน้าเว็บใน Docker → image ของ utilities-nginx
│   ├─ nginx\ mosquitto\ configuration\chirpstack\ init-db\ ...
│   └─ README.md          รายละเอียดเชิงลึก (API, schema, MQTT, Modbus, การบันทึกค่า)
├─ frontend-utilities\    React + TypeScript + Vite (หน้าเว็บ)
├─ storage\               ข้อมูลถาวร (ฐานข้อมูล, redis, mosquitto, uploads, backups) — ห้ามลบ
├─ docs\  devices\
└─ docker-compose.yml     ⚠️ stack เดิมของ PurifiedWater (เลิกใช้) — ห้ามรันพร้อม backend-utilities
```

> **สำคัญ:** คำสั่ง `docker compose ...` ทั้งหมดในคู่มือนี้ให้รันในโฟลเดอร์ `D:\Utilities\backend-utilities`
> (ถ้ารันที่ `D:\Utilities` จะเป็น stack เดิม ซึ่งใช้ฐานข้อมูลโฟลเดอร์เดียวกันและพอร์ตชนกัน)

---

## สารบัญ

1. [สิ่งที่ต้องมี](#1-สิ่งที่ต้องมี)
2. [ตั้งค่าครั้งแรก](#2-ตั้งค่าครั้งแรก)
3. [รันทั้งระบบ (รวมทุก service)](#3-รันทั้งระบบ-รวมทุก-service)
4. [รายชื่อ service และพอร์ต](#4-รายชื่อ-service-และพอร์ต)
5. [คำสั่งแยกตาม service](#5-คำสั่งแยกตาม-service)
6. [พัฒนาหน้าเว็บ (frontend-utilities)](#6-พัฒนาหน้าเว็บ-frontend-utilities)
7. [พัฒนา backend (backend-utilities)](#7-พัฒนา-backend-backend-utilities)
8. [ทดสอบ](#8-ทดสอบ)
9. [งานดูแลระบบ](#9-งานดูแลระบบ)
10. [แก้ปัญหาที่พบบ่อย](#10-แก้ปัญหาที่พบบ่อย)
11. [สรุปคำสั่งที่ใช้บ่อย](#11-สรุปคำสั่งที่ใช้บ่อย)

---

## 1. สิ่งที่ต้องมี

| เครื่องมือ | ใช้ทำอะไร | จำเป็นเมื่อ |
|---|---|---|
| Docker Desktop (Compose v2) | รันทั้ง stack | ทุกกรณี |
| Node.js 22 + npm | `npm run dev` / `npm run build` ของหน้าเว็บนอก Docker | เฉพาะตอนพัฒนาหน้าเว็บ (build ใน Docker ไม่ต้องมี Node.js) |
| Python 3.11 | รันชุดทดสอบ backend บนเครื่อง | เฉพาะตอนรันทดสอบ |
| openssl | สร้างค่า `CHIRPSTACK_API_SECRET` | ตั้งค่าครั้งแรก |
| mkcert (ไม่บังคับ) | สร้าง certificate ที่เบราว์เซอร์เชื่อถือ | ถ้าไม่อยากเห็นคำเตือน HTTPS |

ตรวจเวอร์ชัน:

```powershell
docker --version
docker compose version
node -v      # ควรเป็น v22.x
python --version
```

---

## 2. ตั้งค่าครั้งแรก

### 2.1 หยุด stack เดิม (PurifiedWater) ถ้ายังรันอยู่

```powershell
cd D:\Utilities
docker compose down
```

### 2.2 สร้างไฟล์ `.env` ของ backend

```powershell
cd D:\Utilities\backend-utilities
copy .env.example .env
notepad .env
```

ค่าที่ต้องแก้ (ห้ามปล่อย `change-me`):

| ตัวแปร | หมายเหตุ |
|---|---|
| `SECRET_KEY` | ใช้ค่าเดิมจาก `D:\Utilities\.env` → ผู้ใช้ไม่ต้อง login ใหม่ |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | ถ้าใช้ข้อมูลเดิมใน `../storage` ต้อง**ตรงกับค่าเดิม** — รหัสผ่านห้ามมี `@ : / #` |
| `APP_ADMIN_USERNAME` / `APP_ADMIN_PASSWORD` | ใช้เฉพาะตอนตาราง users ว่าง (ติดตั้งใหม่) |
| `MQTT_USERNAME` / `MQTT_PASSWORD` | บัญชีของ broker `utilities-mqtt` |
| `MQTT_BRIDGE_*` | bridge ไป broker เดิม (เว้น `MQTT_BRIDGE_ADDRESS` ว่าง = ไม่ทำ bridge) |
| `CHIRPSTACK_DB_PASSWORD` | ห้ามมี `@ : / #` |
| `CHIRPSTACK_API_SECRET` | สร้างด้วย `openssl rand -base64 32` |
| `SMTP_*` | อีเมลแจ้งเตือน |

ตรวจว่า `.env` ครบและ compose อ่านได้ (ถ้าขาดตัวแปรที่บังคับจะ error บอกชื่อ):

```powershell
docker compose config --quiet
```

### 2.3 Certificate HTTPS

nginx ใช้ `backend-utilities\nginx\ssl\server.crt` และ `server.key` (มีอยู่แล้ว)
ถ้าต้องการสร้างใหม่ให้เบราว์เซอร์เชื่อถือ (แนะนำ mkcert):

```powershell
mkcert -install
cd D:\Utilities\backend-utilities\nginx\ssl
mkcert -cert-file server.crt -key-file server.key localhost 127.0.0.1 <IP-ของเครื่อง>
```

Vite (`npm run dev`) ใช้ certificate คู่เดียวกันนี้อัตโนมัติ

### 2.4 ไฟล์ตั้งค่า ChirpStack

ไฟล์อยู่ที่ `backend-utilities\configuration\chirpstack\` (`chirpstack.toml` + `region_*.toml`) และ
`backend-utilities\configuration\chirpstack-gateway-bridge\` — ต้องมีก่อน `up` ไม่เช่นนั้น container `chirpstack` จะ restart วน

---

## 3. รันทั้งระบบ (รวมทุก service)

ทุกคำสั่งรันที่ `D:\Utilities\backend-utilities`

```powershell
cd D:\Utilities\backend-utilities

# build image (utilities-api + หน้าเว็บใน utilities-nginx) แล้วเริ่มทุก service
docker compose up -d --build

# ดูสถานะ — ทุกตัวควรเป็น running / healthy (chirpstack-db-init = exited (0) เป็นปกติ)
docker compose ps

# ดู log ของ API จนเห็น "Database initialization completed" และ "utilities started"
docker compose logs -f utilities-api
```

เปิดใช้งาน:

| | URL |
|---|---|
| หน้าเว็บ | https://localhost |
| สถานะ API | https://localhost/api/utilities/health |
| ChirpStack | http://localhost:8080 |
| Portainer | https://localhost:9443 (หรือ https://localhost/portainer/) |

> Swagger (`/docs`, `/redoc`) ของ FastAPI **ไม่ได้** ถูก proxy ผ่าน nginx (path นี้ตกไปที่หน้าเว็บ) — ถ้าต้องการเปิดใช้ ให้เพิ่ม `location ~ ^/(docs|redoc|openapi\.json)` ใน `nginx/templates/default.conf.template`

### คำสั่งรวมอื่นๆ

```powershell
docker compose build                  # build ทุก image (ยังไม่เริ่ม)
docker compose build --no-cache       # build ใหม่หมดไม่ใช้ cache
docker compose up -d                  # เริ่มโดยไม่ build ใหม่
docker compose restart                # restart ทุก service
docker compose stop                   # หยุด (container ยังอยู่)
docker compose start                  # เริ่มกลับจาก stop
docker compose down                   # หยุดและลบ container + network (ข้อมูลใน storage ยังอยู่)
docker compose logs -f --tail 200     # log ทุก service
docker compose pull                   # ดึง image เวอร์ชันใหม่ (postgres, redis, mosquitto, chirpstack, portainer)
```

> ⚠️ ห้ามใช้ `docker compose down -v` เพราะจะลบ volume `portainer_data`
> (ข้อมูลฐานข้อมูลอยู่ใน `${STORAGE_ROOT}` = `D:\Utilities\storage` ไม่ได้อยู่ใน volume แต่ก็อย่าลบโฟลเดอร์นั้น)

### ลำดับการเริ่ม (จัดการอัตโนมัติด้วย `depends_on`)

```
utilities-db ─┬─► chirpstack-db-init (รันครั้งเดียวแล้วจบ) ─► chirpstack
utilities-redis ┤
utilities-mqtt ─┴─► utilities-api (healthy) ─► utilities-nginx
utilities-mqtt ───► chirpstack-gateway-bridge
portainer (อิสระ)
```

---

## 4. รายชื่อ service และพอร์ต

| service | หน้าที่ | พอร์ตบนเครื่อง | โค้ด / ตั้งค่า |
|---|---|---|---|
| `utilities-api` | FastAPI: login, ผู้ใช้, ระบบน้ำ, MQTT, Modbus TCP, แจ้งเตือน, backup | ไม่เปิดออก (8000 ภายใน network) | `app\`, `.env`, `Dockerfile` |
| `utilities-nginx` | HTTPS + หน้าเว็บ (build จาก `..\frontend-utilities`) + reverse proxy | `80`, `443` | `nginx\templates\`, `nginx\ssl\`, `frontend\Dockerfile` |
| `utilities-db` | PostgreSQL 16 + TimescaleDB | `5432` (`DB_PORT`) | `init-db\`, `storage\database\postgres\data` |
| `utilities-redis` | cache login / สิทธิ์ (db 0) + ChirpStack (db 1) | ไม่เปิดออก | `storage\redis` |
| `utilities-mqtt` | Mosquitto (+ bridge ไป broker เดิม) | `1883` (`MQTT_PORT`) | `mosquitto\config\`, `mosquitto\docker-entrypoint.sh` |
| `chirpstack-db-init` | สร้าง role/database `chirpstack` (รันครั้งเดียวทุกครั้งที่ up) | - | `chirpstack\init-db.sh` |
| `chirpstack` | LoRaWAN Network Server v4 | `8080` (`CHIRPSTACK_PORT`) | `configuration\chirpstack\` |
| `chirpstack-gateway-bridge` | รับ Semtech UDP จาก Dragino gateway → MQTT | `1700/udp` (`LORA_UDP_PORT`) | `configuration\chirpstack-gateway-bridge\` |
| `modbus-reader` | ตัวอ่าน RS485 เดิม (**ปิดอยู่**, profile `modbus`) | - | `modbus_service\` |
| `portainer` | จัดการ Docker ผ่านเว็บ | `9443` | volume `purifiedwater_portainer_data` |

---

## 5. คำสั่งแยกตาม service

รูปแบบทั่วไป (แทน `<service>` ด้วยชื่อในตารางข้างบน):

```powershell
docker compose build <service>              # build image ของ service นั้น
docker compose up -d <service>              # เริ่ม / สร้าง container ใหม่ถ้าค่าเปลี่ยน (เริ่ม dependency ให้ด้วย)
docker compose up -d --build <service>      # build + เริ่มในคำสั่งเดียว
docker compose up -d --no-deps <service>    # เริ่มเฉพาะตัวนี้ ไม่แตะ dependency
docker compose restart <service>            # restart (ไม่อ่าน .env / compose ใหม่)
docker compose up -d --force-recreate <service>   # สร้าง container ใหม่ (อ่าน .env ใหม่)
docker compose stop <service>
docker compose logs -f --tail 200 <service>
docker compose exec <service> sh            # เข้า shell ใน container
```

> `restart` ไม่อ่านค่าใน `.env` ใหม่ — ถ้าแก้ `.env` ให้ใช้ `docker compose up -d <service>` (compose จะสร้าง container ใหม่ให้เอง)

### 5.1 utilities-api (FastAPI)

| แก้อะไร | คำสั่ง |
|---|---|
| โค้ดใน `app\` หรือ `assets\` (mount แบบ read-only เข้า container) | `docker compose restart utilities-api` |
| `requirements.txt` หรือ `Dockerfile` | `docker compose up -d --build utilities-api` |
| ค่าใน `.env` | `docker compose up -d utilities-api` |

```powershell
docker compose logs -f utilities-api
docker compose exec utilities-api python -c "import urllib.request;print(urllib.request.urlopen('http://127.0.0.1:8000/health').read().decode())"
```

> ห้ามเพิ่ม `--workers` ให้ uvicorn — MQTT / บันทึกข้อมูล / แจ้งเตือน / backup scheduler ต้องอยู่ใน process เดียว

### 5.2 utilities-nginx (หน้าเว็บ + HTTPS)

| แก้อะไร | คำสั่ง |
|---|---|
| โค้ดหน้าเว็บใน `frontend-utilities\src` | `docker compose up -d --build utilities-nginx` |
| `nginx\templates\default.conf.template` | `docker compose restart utilities-nginx` |
| certificate ใน `nginx\ssl\` | `docker compose restart utilities-nginx` |
| ชื่อโปรเจกต์ / broker ที่แสดงบนหน้าเว็บ (`FRONTEND_PROJECT_NAME`, `DEFAULT_MQTT_URL` ใน `.env`) | `docker compose up -d --build utilities-nginx` (เป็น build arg) |

```powershell
# build หน้าเว็บอย่างเดียว (ดู error ของ tsc / vite) ยังไม่เปลี่ยน container ที่รันอยู่
docker compose build utilities-nginx

# build ใหม่หมดเมื่อ dependency ใน package.json เปลี่ยนแล้ว cache ค้าง
docker compose build --no-cache utilities-nginx
docker compose up -d utilities-nginx

# ตรวจ config nginx
docker compose exec utilities-nginx nginx -t
```

> ไฟล์ `.env*` ของ `frontend-utilities` **ไม่ถูกคัดลอก**เข้า image — ค่าในหน้าเว็บที่ build ใน Docker มาจาก `backend-utilities\.env` และ `frontend\Dockerfile` (`VITE_BASE_URL=/api`)

### 5.3 utilities-db (PostgreSQL + TimescaleDB)

```powershell
docker compose up -d utilities-db
docker compose logs -f utilities-db

# เข้า psql (ใช้ค่า POSTGRES_USER / POSTGRES_DB จาก .env)
docker compose exec utilities-db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

- เชื่อมจาก pgAdmin / DBeaver บนเครื่อง: `localhost:5432`
- ไฟล์ใน `init-db\` ทำงาน**เฉพาะตอนสร้างฐานข้อมูลใหม่** (โฟลเดอร์ data ว่าง) เท่านั้น
- schema แยกต่อระบบ (`core`, `purified_water`, `water_supply`, `electrical`, `wastewater`, `boiler`, `solar`) — สร้าง/ย้ายอัตโนมัติตอน API เริ่ม

### 5.4 utilities-redis

```powershell
docker compose up -d utilities-redis
docker compose exec utilities-redis redis-cli ping          # → PONG
docker compose exec utilities-redis redis-cli -n 0 dbsize   # cache ของ API
```

### 5.5 utilities-mqtt (Mosquitto)

| แก้อะไร | คำสั่ง |
|---|---|
| `mosquitto\config\mosquitto.conf` หรือ `docker-entrypoint.sh` | `docker compose restart utilities-mqtt` |
| `MQTT_USERNAME/PASSWORD`, `MQTT_BRIDGE_*` ใน `.env` | `docker compose up -d utilities-mqtt` แล้ว `docker compose restart utilities-api chirpstack chirpstack-gateway-bridge` |

```powershell
docker compose logs -f utilities-mqtt

# ดูข้อความทุก topic (แทน <user>/<pass> ด้วยค่าใน .env)
docker compose exec utilities-mqtt mosquitto_sub -h 127.0.0.1 -p 1883 -u <user> -P <pass> -t "#" -v

# ส่งข้อความทดสอบ
docker compose exec utilities-mqtt mosquitto_pub -h 127.0.0.1 -p 1883 -u <user> -P <pass> -t test/topic -m "{\"value\":1}"
```

> topic ที่อยู่บน broker เดิม ต้องอยู่ใน `MQTT_BRIDGE_TOPICS` จึงจะไหลเข้ามาที่ `utilities-mqtt`

### 5.6 chirpstack + chirpstack-gateway-bridge (LoRaWAN)

```powershell
# เริ่มเฉพาะส่วน LoRaWAN (db-init จะรันก่อนอัตโนมัติ)
docker compose up -d chirpstack chirpstack-gateway-bridge

# แก้ไฟล์ .toml ใน configuration\chirpstack หรือ configuration\chirpstack-gateway-bridge
docker compose restart chirpstack
docker compose restart chirpstack-gateway-bridge

docker compose logs -f chirpstack
docker compose logs -f chirpstack-gateway-bridge
docker compose logs chirpstack-db-init        # ดูผลการสร้าง database chirpstack
```

- เว็บ ChirpStack: http://localhost:8080
- ตั้งค่าที่ Dragino gateway: Service Provider = Custom/Private LoRaWAN, Server = IP เครื่องนี้, Uplink/Downlink port = `1700`
- ถ้าเปิด Windows Firewall ต้องอนุญาต UDP 1700 ขาเข้า

### 5.7 modbus-reader (เลิกใช้ — ปิดอยู่)

Purified Water รับค่าทาง MQTT / Modbus TCP แล้ว **ห้ามเปิดพร้อมกัน** (ค่าจะบันทึกซ้ำ) — ถ้าจำเป็นต้องเปิดกลับ:

```powershell
docker compose --profile modbus up -d --build modbus-reader
docker compose --profile modbus logs -f modbus-reader
docker compose --profile modbus stop modbus-reader
```

(หรือใส่ `COMPOSE_PROFILES=modbus` ใน `.env` — ต้องรันบนเครื่องที่มี serial device `SERIAL_DEVICE` เช่น Linux / Raspberry Pi)

### 5.8 portainer

```powershell
docker compose up -d portainer
```

เปิด https://localhost:9443 — ใช้ volume เดิม `purifiedwater_portainer_data` จึงได้บัญชีเดิม

---

## 6. พัฒนาหน้าเว็บ (frontend-utilities)

หน้าเว็บตอน dev ใช้ **ข้อมูลจริงจาก backend ที่รันใน Docker** — Vite ส่งต่อ `/api` `/ws` `/storage` `/static` ไปที่ `VITE_BASE_URL`

### 6.1 เตรียม

```powershell
# 1) ให้ backend ทำงานก่อน (อย่างน้อย utilities-nginx + utilities-api)
cd D:\Utilities\backend-utilities
docker compose up -d

# 2) ติดตั้ง package (ครั้งแรก / เมื่อ package.json เปลี่ยน)
cd D:\Utilities\frontend-utilities
npm install          # หรือ npm ci เพื่อติดตั้งตาม package-lock.json เป๊ะๆ
```

ไฟล์ env ของหน้าเว็บ:

| ไฟล์ | ใช้เมื่อ | ค่าหลัก |
|---|---|---|
| `.env` | ทุกโหมด | `VITE_PROJECT_NAME`, `VITE_COPYRIGHT`, `VITE_CREDITE` |
| `.env.development` | `npm run dev` | `VITE_BASE_URL=https://localhost` (origin ของ nginx, ไม่ใส่ path) ; `VITE_WS_TARGET` ถ้า WebSocket อยู่คนละ host ; `SSL_CERT`/`SSL_KEY` ถ้า cert อยู่ที่อื่น |
| `.env.production` | `npm run build` นอก Docker | `VITE_BASE_URL=/api` |

ชี้ไป backend เครื่องอื่น: แก้ `.env.development` เป็น `VITE_BASE_URL=https://<IP-เซิร์ฟเวอร์>`

### 6.2 Dev server

```powershell
cd D:\Utilities\frontend-utilities
npm run dev
```

- เปิด https://localhost:3040 (เปิดจากเครื่องอื่นใน LAN ได้ที่ `https://<IP>:3040` เพราะตั้ง `host: true`)
- ใช้ certificate `..\backend-utilities\nginx\ssl\server.crt|key` ถ้ามี ไม่มีจะใช้ cert ชั่วคราว (เบราว์เซอร์เตือน)
- แก้โค้ดแล้วหน้าเว็บอัปเดตเอง (HMR) — แก้ `vite.config.ts` หรือ `.env*` ต้องหยุด (Ctrl+C) แล้ว `npm run dev` ใหม่

### 6.3 Build / ตรวจโค้ด

```powershell
npm run build        # tsc -b (ตรวจ type) + vite build → โฟลเดอร์ dist\
npm run preview      # เปิด dist\ ที่ https://localhost:3040 (proxy ไป https://localhost)
npm run lint         # ESLint
npx prettier --write src   # จัดรูปแบบโค้ด
npx tsc -b           # ตรวจ type อย่างเดียว
```

> `dist\` บนเครื่องใช้ตรวจเท่านั้น — หน้าเว็บที่ใช้งานจริงมาจาก `docker compose up -d --build utilities-nginx` (build ใหม่ใน Docker)

### 6.4 Deploy หน้าเว็บที่แก้แล้ว

```powershell
cd D:\Utilities\frontend-utilities
npm run build                              # (แนะนำ) ตรวจ error ก่อน — เร็วกว่ารอ build ใน Docker
cd D:\Utilities\backend-utilities
docker compose up -d --build utilities-nginx
```

แล้วกด Ctrl+F5 ในเบราว์เซอร์ (จอมอนิเตอร์ที่เปิด 24/7 ต้อง refresh ด้วย)

---

## 7. พัฒนา backend (backend-utilities)

โค้ด `app\` ถูก mount เข้า container (read-only) และ uvicorn **ไม่ได้** เปิด `--reload` จึงต้อง restart หลังแก้

```powershell
cd D:\Utilities\backend-utilities

# แก้โค้ด Python
docker compose restart utilities-api
docker compose logs -f --tail 100 utilities-api

# เพิ่ม/เปลี่ยน package ใน requirements.txt
docker compose up -d --build utilities-api
```

### 7.1 virtualenv สำหรับ editor / ทดสอบบนเครื่อง

```powershell
cd D:\Utilities\backend-utilities
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
```

### 7.2 ตรวจ syntax ใน container ก่อน restart (ไม่บังคับ)

```powershell
docker compose exec utilities-api python -m compileall -q app
```

รายละเอียด API / schema / MQTT / Modbus TCP / การบันทึกค่า: ดู [`backend-utilities/README.md`](backend-utilities/README.md)

---

## 8. ทดสอบ

รันใน `D:\Utilities\backend-utilities` (เปิด venv ตามข้อ 7.1 ก่อน)

| ชุดทดสอบ | คำสั่ง | หมายเหตุ |
|---|---|---|
| Modbus TCP (SmartLogger 3000) | `python tests\modbus_smartlogger.py` | ต้องมี `openpyxl` (`pip install openpyxl`) — ใช้ fake server จาก `docs\SmartLogger3000_Register_Map.xlsx` |
| Parity model ระบบน้ำ (Python ↔ TypeScript) | ดูด้านล่าง | เทียบ `app/utilities/water/model.py` กับ `src/lib/waterSystems/model.ts` |
| Parity การแปลงค่า Purified Water | ดูด้านล่าง | เทียบ backend กับ `src/lib/purifiedWater/pwConvert.ts` |
| End-to-end ระบบน้ำ/MQTT/แจ้งเตือน | `python tests\e2e_local.py` | ต้องมี API ที่ `API` (ค่าเริ่มต้น `http://127.0.0.1:8000/api/utilities`), broker 1883 / 1884 และผู้ใช้ทดสอบ `E2E_ADMIN_USER/PASSWORD`, `E2E_OPERATOR_USER/PASSWORD` |

Parity model ระบบน้ำ:

```powershell
cd D:\Utilities\frontend-utilities
npx tsx ..\backend-utilities\tests\parity\run.ts > $env:TEMP\ts_out.json

cd D:\Utilities\backend-utilities
python tests\parity\compare.py $env:TEMP\ts_out.json
```

Parity การแปลงค่า Purified Water (ต้องได้ `0 differences`):

```powershell
cd D:\Utilities\backend-utilities\tests\parity\pw_convert
npx esbuild ..\..\..\..\frontend-utilities\src\lib\purifiedWater\pwConvert.ts --format=esm --outfile=pwConvert.mjs
python gen.py 1
node run.mjs
```

---

## 9. งานดูแลระบบ

### ดูการใช้ทรัพยากร

```powershell
docker compose ps
docker stats
docker system df
```

### Log

- log ของ container หมุนไฟล์อัตโนมัติ: `LOG_MAX_SIZE` × `LOG_MAX_FILE` ต่อ service (ค่าเริ่มต้น 20 MB × 5)
- log ไฟล์: `backend-utilities\logs\api`, `logs\nginx`, `logs\mosquitto`

### Backup / Restore

ทำผ่านหน้าเว็บ (เมนู Backup) — ไฟล์อยู่ใน `D:\Utilities\storage\backups`
สำรองระดับไฟล์ทั้งหมด: หยุด stack (`docker compose stop`) แล้วคัดลอกโฟลเดอร์ `D:\Utilities\storage`

### อัปเดต image

```powershell
docker compose pull
docker compose up -d --build
docker image prune -f        # ลบ image เก่าที่ไม่ใช้
```

> `timescale/timescaledb:latest-pg16` — ก่อน pull ควร backup เพราะเวอร์ชัน extension จะเปลี่ยน

### กลับไปใช้ stack เดิม (PurifiedWater)

```powershell
cd D:\Utilities\backend-utilities
docker compose down
cd D:\Utilities
docker compose up -d
```

---

## 10. แก้ปัญหาที่พบบ่อย

| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| `required variable ... is missing a value` | ตัวแปรบังคับใน `.env` ว่าง (`POSTGRES_*`, `CHIRPSTACK_DB_PASSWORD`, `CHIRPSTACK_API_SECRET`) — `docker compose config --quiet` เพื่อตรวจ |
| `port is already allocated` (80/443/5432/1883) | stack เดิมยังรันอยู่ → `cd D:\Utilities; docker compose down` หรือมีโปรแกรมอื่นใช้พอร์ต (เปลี่ยน `HTTP_PORT`/`HTTPS_PORT`/`DB_PORT`/`MQTT_PORT` ใน `.env`) |
| `utilities-nginx` ไม่เริ่ม (รอ) | รอ `utilities-api` healthy — ดู `docker compose logs utilities-api` |
| API ต่อฐานข้อมูลไม่ได้ (password authentication failed) | `POSTGRES_USER/PASSWORD/DB` ไม่ตรงกับข้อมูลเดิมใน `storage\database\postgres\data` (ค่าใน `.env` ใช้ตอนสร้างฐานข้อมูลใหม่เท่านั้น) |
| หน้าเว็บไม่เปลี่ยนหลังแก้โค้ด | ต้อง `docker compose up -d --build utilities-nginx` แล้ว Ctrl+F5 — `restart` อย่างเดียวไม่ build ใหม่ |
| แก้ `.env` แล้วไม่มีผล | ใช้ `docker compose up -d <service>` ไม่ใช่ `restart` ; ค่า `VITE_*`/`FRONTEND_*` ต้อง `--build utilities-nginx` |
| `npm run dev` แล้ว API error / ECONNREFUSED | backend ไม่ได้รัน หรือ `VITE_BASE_URL` ใน `.env.development` ผิด (ต้องเป็น origin เช่น `https://localhost` ไม่ใส่ `/api`) |
| เบราว์เซอร์เตือน certificate | สร้าง cert ด้วย mkcert (ข้อ 2.3) |
| `chirpstack` restart วน | ไฟล์ `.toml` ไม่ครบ/ผิด หรือ `chirpstack-db-init` ล้ม → `docker compose logs chirpstack-db-init chirpstack` |
| Dragino gateway ไม่ขึ้นใน ChirpStack | ตรวจ IP/พอร์ต 1700 ที่ gateway, Windows Firewall UDP 1700, `docker compose logs chirpstack-gateway-bridge` |
| ไม่มีข้อมูลจาก broker เดิม | topic ไม่อยู่ใน `MQTT_BRIDGE_TOPICS` หรือ `MQTT_BRIDGE_ADDRESS` ไม่ใช่พอร์ต MQTT TCP |
| อ่าน Modbus TCP ไม่ได้ | container ต้องเข้าถึง IP อุปกรณ์ได้ (เช่น SmartLogger 192.168.1.37 / .39) — ตรวจ route ของเครื่อง host (`docs\Static Route Configuration (Windows & Raspberry Pi).md`) |

---

## 11. สรุปคำสั่งที่ใช้บ่อย

```powershell
# ===== ทั้งระบบ (ที่ D:\Utilities\backend-utilities) =====
docker compose up -d --build            # build + เริ่มทั้งหมด
docker compose ps                       # สถานะ
docker compose logs -f utilities-api    # log API
docker compose down                     # หยุดทั้งหมด

# ===== แก้ backend =====
docker compose restart utilities-api              # แก้โค้ด app\
docker compose up -d --build utilities-api        # แก้ requirements.txt / Dockerfile

# ===== แก้หน้าเว็บ =====
cd D:\Utilities\frontend-utilities
npm run dev                                       # dev: https://localhost:3040
npm run build                                     # ตรวจ build
cd D:\Utilities\backend-utilities
docker compose up -d --build utilities-nginx      # deploy หน้าเว็บ

# ===== อื่นๆ =====
docker compose restart utilities-nginx            # แก้ nginx template / ssl
docker compose restart utilities-mqtt             # แก้ mosquitto.conf
docker compose restart chirpstack                 # แก้ chirpstack.toml
```
