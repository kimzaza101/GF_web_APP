# ARIA × Sparks — SVG UI Icons (P0 + P1)

เวอร์ชัน 1.0 · ไอคอนเวกเตอร์ SVG สร้างใหม่สำหรับแอป ARIA × Sparks ตามไฟล์ `ARIA_Sparks_Icon_Inventory_Mobile_V4_TH(1).md`

## เนื้อหา

- **52 แนวคิดไอคอน** ใน P0 และ P1 (P0 = 27, P1 = 25)
- **60 SVG files** เนื่องจากมีสถานะที่แยกไฟล์: bottom navigation active/inactive (+5), character show/hide (+1), speech play/pause (+1), remember/forget (+1)
- ทุกไฟล์เป็นเวกเตอร์จริง พื้นหลังโปร่งใส, `viewBox="0 0 24 24"`, stroke หลัก `1.9`, ไม่มีภาพ raster ฝัง
- `preview.html` เปิดดูได้ใน browser แบบ offline, ค้นหาและดาวน์โหลด SVG แยกรายตัว
- `manifest.json` รายการไฟล์และหมวด พร้อมใช้ทำ asset pipeline

## วางไฟล์ใน Ionic 9 + Angular 22 + Capacitor 8

คัดลอกโฟลเดอร์ `src/assets/ui/icons/` ไปยัง `src/assets/ui/icons/` ของโปรเจ็กต์ หากโปรเจ็กต์ใช้ Angular public assets ให้ปรับการชี้ path ตาม `angular.json` หรือ `public/` ตามจริง

```html
<!-- Bottom nav -->
<img src="assets/ui/icons/navigation/home-inactive.svg" alt="" width="24" height="24" aria-hidden="true" />
<img src="assets/ui/icons/navigation/home-active.svg" alt="" width="24" height="24" aria-hidden="true" />

<!-- Action -->
<button type="button" aria-label="เพิ่มงาน" class="icon-button">
  <img src="assets/ui/icons/actions/add.svg" alt="" width="20" height="20" />
</button>
```

```css
.icon-button { min-width:44px; min-height:44px; display:inline-flex; align-items:center; justify-content:center; }
.icon-button img { width:20px; height:20px; }
```

```html
<!-- Switch with Angular event/state -->
<img [src]="activeTab === 'home'
  ? 'assets/ui/icons/navigation/home-active.svg'
  : 'assets/ui/icons/navigation/home-inactive.svg'"
  alt="" width="24" height="24" />
```

## สี
- Ruby `#B5263A`
- Bright red `#E33B3A`
- Pink `#D98CA7`
- Paper `#F8F5F3`
- Charcoal `#1F1B23`
- Lavender gray `#7D7B9A`
- Cyan `#66BFD3`
- Brass `#C8A36A`

ในไฟล์ PNG/SVG อิสระที่โหลดผ่าน `<img>`, สีหลักที่กำหนดใน SVG จะไม่เปลี่ยนจาก CSS ของหน้า ให้ใช้ SVG inline / component library หรือ CSS `mask-image` หากต้องการ dynamic recoloring แบบเต็มระบบ โดยกลุ่ม navigation ส่งไฟล์ active/inactive ไว้ให้แล้ว

## Accessibility และ sizing
- Bottom navigation 24px, action 20px, system status 16–20px; button hit area อย่างน้อย 44×44 CSS px
- Icon ที่มีความหมายในปุ่ม: ต้องมี `aria-label` ที่ปุ่มหรือข้อความประกอบ อย่าอาศัยสีเพื่ออธิบาย state
- ไอคอนสถานะไม่ใช่ illustration 16 ชิ้นเดิม; ชุดนั้นควรใช้ 64–128px เป็น decorative / rich status illustration
- ปุ่ม play/pause, character show/hide และ remember/forget แยก SVG เพื่อใช้งานจริงสะดวก
- ทั้งหมดเป็น **custom handcrafted glyphs** จากแนวทาง palette/UI ไม่ใช่รูปที่ตัดแปะมาจาก contact sheet เดิม

## โครงสร้าง

```
src/assets/ui/icons/
  navigation/     10 SVG (5 active + 5 inactive)
  actions/        10 SVG
  chat/            7 SVG
  calendar-tasks/  5 SVG
  system/          7 SVG
  ai/              5 SVG
  media/           8 SVG (2 toggles split)
  memory/          8 SVG (remember/forget split)
```

`manifest.json` contains the complete asset index.
