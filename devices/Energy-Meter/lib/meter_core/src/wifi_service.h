// =============================================================================
//  wifi_service.h — WiFi STA แบบไม่บล็อก + ต่อใหม่อัตโนมัติ (backoff 2 s → 60 s)
//  เรียกจาก net task (core 0) เท่านั้น
// =============================================================================
#pragma once
#include <stdint.h>

namespace WifiService {

void begin();
void loop(uint32_t nowMs);
bool connected();
int rssi(); // dBm, 0 ถ้ายังไม่ต่อ

} // namespace WifiService
