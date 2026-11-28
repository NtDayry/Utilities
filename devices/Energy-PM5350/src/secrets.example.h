// คัดลอกไฟล์นี้เป็น src/secrets.h แล้วใส่ค่าจริง (secrets.h อยู่ใน .gitignore)
#pragma once

#define WIFI_SSID "your-ssid"
#define WIFI_PASSWORD "your-password"

// ใช้ IP ตรง ๆ ดีกว่าชื่อโดเมน (ไม่ต้องรอ DNS) — เช่น broker ที่ ChirpStack ใช้อยู่
#define MQTT_HOST "192.168.12.77"
#define MQTT_PORT 1884 // ไม่ใส่ = 1883
#define MQTT_USER "" // ว่าง = ไม่ใช้ username
#define MQTT_PASSWORD ""
