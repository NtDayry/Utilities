---
name: project-optimizer
description: วิเคราะห์ ตรวจสอบ และปรับปรุงประสิทธิภาพของโค้ดและโครงสร้างโปรเจกต์ (CPU, Memory, I/O, Database Queries และ Bundle Size) โดยไม่กระทบต่อ Business Logic เดิม
---

# Project Performance & Code Optimization Skill

ใช้ Skill นี้เมื่อผู้ใช้ต้องการปรับปรุงความเร็ว (Latency/Throughput), ลดการใช้ทรัพยากร (RAM/CPU), ลดขนาดไฟล์ (Bundle Size) หรือ Refactor โค้ดที่ซับซ้อนให้ทำงานได้มีประสิทธิภาพมากขึ้น

## หลักการสำคัญ (Core Rules)
1. **ห้ามทำลาย Logic เดิม (Zero Regression):** การเปลี่ยนแปลงทุกจุดต้องรักษาพฤติกรรมและผลลัพธ์เดิมของระบบไว้ 100%
2. **วัดผลก่อนและหลัง (Measure First):** หลีกเลี่ยงการทำ Premature Optimization ให้โฟกัสจุดที่เป็นคอขวด (Bottleneck) จริงก่อนเสมอ
3. **อ่านง่ายและดูแลรักษาง่าย (Maintainability):** โค้ดที่ Optimize แล้วต้องไม่อ่านยากจนเกินไป หากจำเป็นต้องเขียน Logic ที่ซับซ้อนเพื่อความเร็ว ให้เขียน Comment อธิบายเหตุผลกำกับไว้เสมอ

---

## ขั้นตอนการทำงาน (Optimization Workflow)

### ขั้นตอนที่ 1: สำรวจและวิเคราะห์คอขวด (Audit & Profiling)
ก่อนลงมือแก้ไขโค้ด ให้ตรวจสอบไฟล์เป้าหมายตามหมวดหมู่ต่อไปนี้:
- **Algorithmic Complexity:** ตรวจสอบ Loop ซ้อน Loop ($O(n^2)$ ขึ้นไป), การค้นหาข้อมูลใน Array/List แทนการใช้ Set/Map/Dictionary ($O(n) \rightarrow O(1)$)
- **Memory & Resource Management:** ตรวจสอบ Memory Leak, Event Listener หรือ Connection ที่ไม่ถูกปิด, การโหลดข้อมูลขนาดใหญ่ทั้งหมดเข้า RAM แทนการใช้ Stream/Pagination
- **I/O & Concurrency:** ตรวจสอบการทำงานแบบ Sequential (`await` ทีละตัว) ที่สามารถเปลี่ยนเป็น Parallel (`Promise.all` / `asyncio.gather`) ได้
- **Database & Network:** ตรวจสอบปัญหา N+1 Query, การดึงคอลัมน์เกินความจำเป็น (`SELECT *`), จุดที่ขาด Index และการทำ Caching
- **Frontend & Assets (ถ้ามี):** ตรวจสอบการ Re-render ที่ไม่จำเป็น, การทำ Lazy Loading / Code Splitting และ Library ขนาดใหญ่ที่สามารถเปลี่ยนไปใช้ตัวที่เบากว่าได้

### ขั้นตอนที่ 2: นำเสนอแผนการปรับปรุง (Optimization Plan)
สรุปรายการจุดที่พบปัญหาให้ผู้ใช้เห็นก่อนลงมือแก้ โดยจัดลำดับตามผลกระทบ (Impact):
1. **ระบุตำแหน่ง:** ชื่อไฟล์และบรรทัดที่มีปัญหา
2. **สาเหตุของปัญหา:** อธิบายสั้นๆ ว่าทำไมจุดนี้ถึงช้าหรือกินทรัพยากร
3. **แนวทางแก้ไข:** วิธีการที่จะใช้ Optimize และผลลัพธ์ที่คาดว่าจะดีขึ้น (เช่น ลด Complexity จาก $O(n^2)$ เหลือ $O(n)$)
4. **ความเสี่ยง (ถ้ามี):** ผลกระทบที่อาจเกิดขึ้น เช่น ใช้ RAM เพิ่มขึ้นเล็กน้อยเพื่อแลกกับความเร็ว (Space-Time Tradeoff)

### ขั้นตอนที่ 3: ลงมือแก้ไขและตรวจสอบ (Refactor & Verify)
- ปรับปรุงโค้ดทีละส่วนอย่างระมัดระวัง
- หากโปรเจกต์มี Test Suite (เช่น `pytest`, `jest`, `vitest`, `cargo test`) ให้รันทดสอบทันทีหลังแก้ไข
- หากยังไม่มี Test สำหรับส่วนที่แก้ไข ให้เสนอเขียน Unit Test หรือ Benchmark Script สั้นๆ เพื่อเปรียบเทียบผลลัพธ์และความเร็วระหว่างโค้ดเก่ากับโค้ดใหม่

---

## รูปแบบการสรุปผลหลังทำงานเสร็จ (Output Format)
เมื่อดำเนินการเสร็จสิ้น ให้สรุปผลตามโครงสร้างนี้:
- **Summary of Changes:** สรุปภาพรวมสิ่งที่แก้ไขไปทั้งหมด
- **Key Improvements:** ตารางเปรียบเทียบ Before vs After (เช่น Complexity, จำนวน Query, ขนาดไฟล์)
- **Next Steps / Recommendations:** คำแนะนำเพิ่มเติมในระดับ Infrastructure หรือ Architecture (ถ้ามี)