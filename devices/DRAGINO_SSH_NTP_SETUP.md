# คู่มือการเข้า SSH และตั้งค่า NTP Server บน Dragino LoRaWAN Gateway

## 1. การเตรียมความพร้อม (เปิดใช้งาน SSH บน Web UI)
1. เข้าหน้า Web UI ของ Dragino ที่ `http://192.168.12.74` (หรือ `https://192.168.12.74:8000`)
2. ไปที่เมนู **System** → **General**
3. ในหัวข้อ **Port Forwarding** ให้ติ๊กถูกเลือก **Enable SSH Forward**
4. กดปุ่ม **Save & Apply** ที่ด้านล่างสุด

---

## 2. ขั้นตอนการเชื่อมต่อ SSH (ผ่าน PowerShell บน Windows)
เปิดโปรแกรม PowerShell หรือ Terminal แล้วรันคำสั่งต่อไปนี้ (ระบุพอร์ต `2222` และเปิดใช้งานอัลกอริทึม `ssh-rsa` สำหรับเฟิร์มแวร์ Dragino):

```bash
ssh -oHostKeyAlgorithms=+ssh-rsa -p 2222 root@192.168.12.74
```

* หากระบบแสดงข้อความ `Are you sure you want to continue connecting (yes/no)?` ให้พิมพ์ `yes` แล้วกด Enter
* กรอกรหัสผ่านของ `root` (ขณะพิมพ์จะไม่แสดงตัวอักษรบนหน้าจอ ให้พิมพ์ให้ถูกต้องแล้วกด Enter)

---

## 3. การตั้งค่า NTP Server (`192.168.12.75`)
เมื่อเข้าสู่หน้าจอคำสั่ง (`root@dragino-...:~#`) แล้ว ให้เลือกใช้ชุดคำสั่งตามรูปแบบที่ต้องการ:

### แบบที่ 1: ตั้งค่าให้ใช้ `192.168.12.75` เป็นหลักเพียงตัวเดียว (แทนที่รายการเดิมทั้งหมด)
```bash
uci set system.ntp.enable='1'
uci set system.ntp.server='192.168.12.75'
uci commit system
/etc/init.d/sysntpd restart
```

### แบบที่ 2: เพิ่ม `192.168.12.75` ต่อท้ายรายการเดิม (เป็นเซิร์ฟเวอร์สำรอง)
```bash
uci set system.ntp.enable='1'
uci add_list system.ntp.server='192.168.12.75'
uci commit system
/etc/init.d/sysntpd restart
```

---

## 4. การตรวจสอบผลลัพธ์และออกจากระบบ

* **ตรวจสอบรายชื่อ NTP Server ที่บันทึกไว้:**
  ```bash
  uci show system.ntp
  ```
* **ตรวจสอบเวลาปัจจุบันของตัวเครื่อง:**
  ```bash
  date
  ```
* **ทดสอบการเชื่อมต่อพอร์ต NTP (UDP 123) กับเครื่อง 192.168.12.75:**
  ```bash
  ntpd -q -n -p 192.168.12.75
  ```
* **ออกจากระบบ SSH:**
  ```bash
  exit
  ```
