# Bruno collection — cm-nest-demo API

คอลเลกชันนี้ยิง API จริงของแอป (ไม่ใช่ mock) และเก็บ token ต่อกันระหว่าง request
ใช้แทน Postman ได้ทั้งในแอป Bruno และบน CI

## เตรียมก่อนรัน

```bash
npm run db:seed          # สร้าง admin@example.com / admin12345 + บริการ/ช่างตัวอย่าง
npm run start:prod       # หรือ npm run start:dev — ต้องมีเซิร์ฟเวอร์ที่ localhost:3000
```

ถ้าเพิ่ง build: `npm run build && npm run start:prod`

## เปิดในแอป Bruno

1. เปิด Bruno → **Open Collection** → เลือกโฟลเดอร์ `bruno/`
2. เลือก environment **local** (มุมขวาบน)
3. กด **Run** ทั้ง collection หรือเลือก folder ก็ได้

## รันด้วย CLI (ไม่ต้องเปิดแอป)

```bash
npm run test:api
```

หรือระบุ environment เอง (ต้องรันจากในโฟลเดอร์ collection):

```bash
cd bruno
npx @usebruno/cli run -r --env local
```

CLI จะรันตามลำดับ folder `00-health` → `01-auth` → `02-catalog` → `03-bookings` → `04-admin`
ถ้ามี request ไหน assertion ไม่ผ่าน จะได้ exit code 1 พร้อมบอก request ที่พัง

> คำเตือน: คอลเลกชันนี้ **เขียนข้อมูลจริง** ลงฐานข้อมูลที่เซิร์ฟเวอร์ใช้อยู่
> (สมัครลูกค้า `bruno.customer@example.com`, สร้างบริการทดสอบแล้วปิดใช้งาน,
> ตั้ง/คืนตารางช่าง, เพิ่ม/ลบวันหยุด, สร้าง/ยกเลิกการจอง)
> ห้ามชี้ไปที่ production ที่มีข้อมูลจริง

## ตัวแปร

แก้ได้ที่ `bruno/environments/local.bru`:

| ตัวแปร | ความหมาย |
| --- | --- |
| `baseUrl` | ที่อยู่เซิร์ฟเวอร์ (ค่าเริ่มต้น `http://localhost:3000`) |
| `adminEmail` / `adminPassword` | บัญชีแอดมินจาก seed |
| `customerEmail` / `customerPassword` | ลูกค้าที่ collection จะสมัคร/ล็อกอิน |
| `serviceId` / `resourceId` | ถูกเซ็ตอัตโนมัติจาก request รายการบริการ/ช่าง |

token และ id ทั้งหมดถูกเซ็ตด้วย `bru.setVar()` ระหว่างรัน ไม่ต้องคัดลอกเอง

## ลำดับการทำงาน

| Folder | สิ่งที่ทดสอบ |
| --- | --- |
| `00-health` | `/health`, `/api` |
| `01-auth` | สมัคร, ล็อกอินลูกค้า/แอดมิน, `/auth/me`, refresh rotation, sign-out |
| `02-catalog` | บริการ/ช่างสาธารณะ, admin list, สร้าง+ปิดบริการ, ตารางงาน, วันลา, วันหยุดร้าน |
| `03-bookings` | availability, จอง, การจองของฉัน, จอง+ยกเลิกอีกคิว, admin ดูตารางวัน, ปิดงานเป็น completed |
| `04-admin` | audit log (ค้นหา/stats), reminders, ประวัติลูกค้า, 401/403 |
