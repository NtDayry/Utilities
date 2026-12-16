# คลังโมเดล 3 มิติ (.glb / .gltf)

โมเดลในโฟลเดอร์นี้ใช้กับเครื่องมือจัดวางวัตถุ (`/factory-layout/placement`) ร่วมกับโมเดลในตัวที่อยู่ใน
`src/lib/scene3d/builtinAssets.ts`

## เพิ่มโมเดลใหม่ (เช่นโมเดลที่ให้ AI สร้างทีละชิ้น)

1. สร้างโมเดลทีละชิ้น หน่วยเป็นเมตร ฐานวางที่พื้น ด้านหน้าหันไปทางแกน +X แล้วบันทึกเป็น `.glb`
2. วางไฟล์ไว้ที่ `public/models/` เช่น `public/models/kiosk.glb`
3. ลงทะเบียนใน `library.json`:

```json
{
  "assets": [
    { "id": "kiosk", "name": ["ซุ้มขายของ", "Kiosk"], "category": "structure", "file": "kiosk.glb",
      "scale": 1, "tint": "#2f5fa8", "tintMaterial": "Paint" }
  ]
}
```

- `id` ห้ามซ้ำกับโมเดลในตัว และห้ามเปลี่ยนภายหลัง (ฉากที่บันทึกไว้อ้างอิงด้วย id นี้)
- `category`: `vehicle` · `nature` · `street` · `structure` · `prop` · `custom`
- `scale` (ไม่บังคับ) ย่อ/ขยายทั้งไฟล์ · `ground: false` = ไม่ต้องยกฐานโมเดลลงพื้นอัตโนมัติ
- `tintMaterial` (ไม่บังคับ) ชื่อวัสดุในไฟล์ที่ให้ปรับสีได้ต่อชิ้น · `tint` สีตั้งต้นของวัสดุนั้น

4. โฟลเดอร์ `public` ถูก gitignore ไว้ ให้ commit ด้วย `git add -f public/models/<ไฟล์>`

โมเดลควรมีจำนวนวัสดุน้อย (1 วัสดุ = 1 draw call ต่อชนิดโมเดล ไม่ว่าวางกี่ชิ้น) และไม่ใช้ animation/skinning

โมเดลในตัวทุกชิ้นส่งออกเป็น `.glb` ได้จากปุ่มดาวน์โหลดในรายการคลังโมเดลของหน้าจัดวาง
