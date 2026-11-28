// =============================================================================
//  meter_select.h — เลือกตารางมิเตอร์จาก build flag ใน platformio.ini
//    -DMETER_PROFILE_MPR60S  หรือ  -DMETER_PROFILE_PM5350
//  เพิ่มรุ่นใหม่: สร้าง include/profiles/<รุ่น>.h (PROFILE_ID ห้ามซ้ำ) แล้วเพิ่ม #elif ด้านล่าง
// =============================================================================
#pragma once

#if defined(METER_PROFILE_MPR60S) + defined(METER_PROFILE_PM5350) != 1
#error "กำหนดมิเตอร์ 1 รุ่นใน build_flags: -DMETER_PROFILE_MPR60S หรือ -DMETER_PROFILE_PM5350"
#endif

#if defined(METER_PROFILE_MPR60S)
#include "profiles/mpr60s.h"
#define METER_ACTIVE_PROFILE profile_mpr60s::PROFILE
#elif defined(METER_PROFILE_PM5350)
#include "profiles/pm5350.h"
#define METER_ACTIVE_PROFILE profile_pm5350::PROFILE
#endif
