# ระบบจองคิว / Appointment Booking

ระบบจองคิวออนไลน์พร้อมหน้าเว็บภาษาไทย ใช้ได้ทันที — ลูกค้าเลือกบริการ ช่าง วันและเวลา
จองเสร็จเห็นผลทันที ส่วนหลังบ้านดูตารางนัดรายวัน จัดการบริการ/ช่าง/วันหยุด
ติดตามการแจ้งเตือน และเปิด **ประวัติการทำงาน** ดูได้ว่าครั้งหนึ่งใครทำอะไรลงฐานข้อมูล

- **Backend:** NestJS 12 (ESM + TypeScript), Zod, Vitest
- **Database:** SQLite ผ่าน [`@nestjs/drizzle`](https://docs.nestjs.com/data/drizzle) + `@libsql/client`
  (ไฟล์ `data/app.db` ไม่ต้องติดตั้งเซิร์ฟเวอร์) — migration รันอัตโนมัติตอนบูต
- **Auth:** [`@nestjs/authentication`](https://docs.nestjs.com/security/authentication) — JWT access token (15 นาที)
  - refresh token แบบหมุน (single-use, อายุ 30 วัน/สูงสุด 90 วัน) เก็บในฐานข้อมูล
- **สิทธิ์:** [`@nestjs/authorization`](https://docs.nestjs.com/security/authorization) — policy `AdminPolicy`
- **Validation:** Zod ผ่าน `StandardSchemaValidationPipe` (`@Body({ schema })`, `@Query({ schema })`)
- **เวลา:** เก็บเป็น UTC ทั้งหมด แต่คิดช่องเวลาตามเขตเวลาร้าน (`BUSINESS_TIMEZONE`)
- **ตัวช่วยเสริม:** rate limiting (`@nestjs/throttler`), health check (`@nestjs/terminus`),
  cron แจ้งเตือน (`@nestjs/schedule`)
- **Audit log:** ทุกการกระทำสำคัญถูกบันทึกลงตาราง `audit_logs` ใน SQLite
  (ใคร อะไร เมื่อไร จาก IP/อุปกรณ์ไหน) และดูได้จากหลังบ้าน

## เริ่มใช้งาน

```bash
npm install
cp .env.example .env        # แล้วแก้ JWT_SECRET (ต้องยาว ≥ 32 ตัวอักษร)
npm run db:seed             # สร้างตาราง (migration) + ข้อมูลตัวอย่าง
npm run start:dev           # http://localhost:3000
```

เปิด http://localhost:3000 จะเจอหน้าเว็บจองคิว (ไฟล์ static ใน `public/`)

ข้อมูลตัวอย่างจาก seed:

| บทบาท | อีเมล                | รหัสผ่าน       |
| ----- | ------------------- | ------------ |
| admin | `admin@example.com` | `admin12345` |

บริการ: ตัดผมชาย (30 นาที), สระ + เป่า (45 นาที), ทำสีผม (120 นาที) — ช่าง: ช่างหนึ่ง, ช่างสอง

## หน้าเว็บ

- **จองคิว** — เลือกบริการ → ช่าง → วัน (แถบ 21 วัน) → ช่องเวลาที่ว่างจริง → ยืนยัน
  ถ้ายังไม่ล็อกอิน ระบบเปิดหน้าต่างล็อกอินให้แล้วจองต่อทันที
- **การจองของฉัน** — แยก "กำลังจะมาถึง" กับ "ประวัติ" ยกเลิกได้ตามกติกา `CANCEL_CUTOFF_HOURS`
- **หลังบ้าน** (เฉพาะ admin) — ตารางนัดรายวัน + สถิติ, ทำเครื่องหมายเสร็จสิ้น/ไม่มา,
  เพิ่ม/ปิดบริการ, ตั้งตารางงานรายสัปดาห์และวันลาของช่าง, วันหยุดร้าน, คิวแจ้งเตือน,
  แท็บ **ลูกค้า** ที่ค้นหาชื่อ/อีเมลและเปิดดูประวัติการจอง + กิจกรรมของแต่ละคน,
  และแท็บ **ประวัติการทำงาน** ที่ค้นหา/กรอง/โหลดเพิ่มได้
- **บัญชีของฉัน** (เมนูมุมขวาบน) — เปลี่ยนรหัสผ่าน (อุปกรณ์อื่นถูกออกจากระบบทันที)
  และออกจากระบบทุกอุปกรณ์
- Access token หมดอายุแล้วหน้าเว็บจะ refresh ให้เองอัตโนมัติ และพากลับไปล็อกอินเมื่อ refresh ถูกยกเลิก

## Environment variables

| ตัวแปร                              | ค่าเริ่มต้น              | ความหมาย                                                 |
| ---------------------------------- | -------------------- | -------------------------------------------------------- |
| `DATABASE_URL`                     | `file:./data/app.db` | ไฟล์ SQLite, `:memory:` ในเทสต์ หรือ `libsql://…` ของ Turso |
| `DATABASE_AUTH_TOKEN`              | —                    | token ของ Turso/libSQL Cloud (ไม่ต้องใส่เมื่อใช้ `file:`)      |
| `JWT_SECRET`                       | — (จำเป็น)            | คีย์เซ็น JWT อย่างน้อย 32 bytes                               |
| `BUSINESS_TIMEZONE`                | `Asia/Bangkok`       | เขตเวลาของเวลาทำการ                                      |
| `BUSINESS_OPEN` / `BUSINESS_CLOSE` | `09:00` / `18:00`    | เวลาทำการ (นาฬิกาในเขตเวลาข้างบน)                          |
| `SLOT_MINUTES`                     | `15`                 | ขนาดช่องเวลา และตัวคูณของระยะเวลาบริการ                      |
| `BOOKING_HORIZON_DAYS`             | `60`                 | จองล่วงหน้าได้กี่วัน                                           |
| `CANCEL_CUTOFF_HOURS`              | `2`                  | ลูกค้ายกเลิกได้ก่อนนัดอย่างน้อยกี่ชั่วโมง (admin ยกเลิกได้เสมอ)        |
| `PORT`                             | `3000`               | พอร์ต                                                     |

## API

> สรุปทุก endpoint พร้อมตัวอย่าง curl/PowerShell และรหัสสถานะ: [`docs/API.md`](docs/API.md)
> ลองยิงจริงแบบไม่ต้องเขียนโค้ด: คอลเลกชัน Bruno ใน [`bruno/`](bruno/README.md)

สาธารณะ (ไม่ต้องล็อกอิน): `GET /api`, `GET /health`, `GET /services`, `GET /resources`,
`GET /bookings/availability`, `POST /auth/*`

| Method | Path                                                              | สิทธิ์          | คำอธิบาย                                                                      |
| ------ | ----------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------- |
| POST   | `/auth/sign-up`                                                   | สาธารณะ      | สมัครสมาชิก (role `customer`) → คืน user + tokens                               |
| POST   | `/auth/sign-in`                                                   | สาธารณะ      | ล็อกอิน → `{ user, accessToken, refreshToken, expiresIn }`                     |
| POST   | `/auth/refresh`                                                   | สาธารณะ      | แลก refresh token เป็นชุดใหม่ (ใช้ซ้ำ = 401 และยกเลิกทั้ง family)                    |
| POST   | `/auth/sign-out`                                                  | สาธารณะ      | ยกเลิก refresh token (204)                                                    |
| POST   | `/auth/sign-out-all`                                              | ล็อกอิน        | ออกจากระบบทุกอุปกรณ์ของบัญชีนี้ (204)                                               |
| PATCH  | `/auth/password`                                                  | ล็อกอิน        | เปลี่ยนรหัสผ่าน `{ currentPassword, newPassword }` → ชุด token ใหม่ + ยกเลิกอุปกรณ์อื่น |
| GET    | `/auth/me`                                                        | ล็อกอิน        | ผู้ใช้ปัจจุบัน                                                                     |
| GET    | `/services`                                                       | สาธารณะ      | รายการบริการที่เปิดใช้งาน                                                         |
| POST   | `/services`                                                       | admin        | เพิ่มบริการ                                                                     |
| PATCH  | `/services/:id`                                                   | admin        | แก้ชื่อ/ระยะเวลา/ราคา หรือเปิด-ปิดบริการ                                            |
| GET    | `/resources`                                                      | สาธารณะ      | รายการช่าง/ห้อง/เก้าอี้                                                           |
| POST   | `/resources`                                                      | admin        | เพิ่มช่าง/ห้อง                                                                   |
| GET    | `/resources/:id/schedule`                                         | admin        | ตารางงานรายสัปดาห์ + วันลา                                                      |
| PUT    | `/resources/:id/schedule`                                         | admin        | ตั้งตารางงาน (หรือ `followBusinessHours: true`)                                 |
| POST   | `/resources/:id/days-off`                                         | admin        | เพิ่มวันลา `{ day, reason? }`                                                   |
| DELETE | `/resources/:id/days-off/:day`                                    | admin        | ลบวันลา                                                                       |
| GET    | `/bookings/availability?serviceId=1&resourceId=1&date=2026-12-15` | สาธารณะ      | ช่องเวลาว่าง (ISO UTC) พร้อม `closed`/`reason`/`windows`                        |
| GET    | `/bookings`                                                       | ล็อกอิน        | การจองของฉัน                                                                  |
| POST   | `/bookings`                                                       | ล็อกอิน        | จอง `{ serviceId, resourceId, startAt }`                                     |
| DELETE | `/bookings/:id`                                                   | เจ้าของ/admin | ยกเลิกการจอง (คืนช่องเวลา)                                                      |
| GET    | `/admin/bookings?date=2026-12-15`                                 | admin        | การจองทั้งวัน (default = วันนี้)                                                   |
| PATCH  | `/admin/bookings/:id`                                             | admin        | ปิดงาน `{ status: "completed" \| "no_show" }` (คืนช่องเวลา)                     |
| GET    | `/admin/services`                                                 | admin        | บริการทั้งหมด (รวมที่ปิดอยู่)                                                        |
| GET    | `/admin/resources`                                                | admin        | ช่างทั้งหมด (รวมที่ปิดอยู่)                                                          |
| GET    | `/admin/closures`                                                 | admin        | วันหยุดร้านที่ตั้งไว้                                                                |
| POST   | `/admin/closures`                                                 | admin        | ปิดร้านทั้งวัน `{ day, reason? }`                                                 |
| DELETE | `/admin/closures/:day`                                            | admin        | เปิดร้านอีกครั้ง                                                                  |
| GET    | `/admin/reminders`                                                | admin        | คิวแจ้งเตือน 7 วันข้างหน้า                                                         |
| GET    | `/admin/audit-logs?limit=30&offset=0&action=&q=`                  | admin        | ประวัติการทำงาน (กรองตาม action/คำค้น, แบ่งหน้าใน SQL)                            |
| GET    | `/admin/audit-logs/stats`                                         | admin        | ยอดรวม/วันนี้/จำนวนตาม action (GROUP BY ใน SQLite)                              |
| GET    | `/admin/customers?limit=20&offset=0&q=`                           | admin        | รายชื่อลูกค้า + สถิติต่อคน (COUNT/SUM/CASE ใน SQL)                                  |
| GET    | `/admin/customers/:id`                                            | admin        | ประวัติการจองทั้งหมด + กิจกรรมในระบบของลูกค้าคนนั้น                                   |
| GET    | `/health`                                                         | สาธารณะ      | liveness/readiness (ตรวจ DB)                                                 |

### ตัวอย่าง

```bash
# ล็อกอิน
curl -s -X POST http://localhost:3000/auth/sign-in \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"admin12345"}'

# ดูช่องว่าง (วันที่ตีความในเขตเวลาร้าน)
curl -s "http://localhost:3000/bookings/availability?serviceId=1&resourceId=1&date=2026-12-15"

# จอง (startAt เป็น ISO ที่มี timezone/UTC)
curl -s -X POST http://localhost:3000/bookings \
  -H "Authorization: Bearer <accessToken>" \
  -H "Content-Type: application/json" \
  -d '{"serviceId":1,"resourceId":1,"startAt":"2026-12-15T02:00:00.000Z"}'

# ปิดร้านทั้งวัน
curl -s -X POST http://localhost:3000/admin/closures \
  -H "Authorization: Bearer <adminToken>" \
  -H "Content-Type: application/json" \
  -d '{"day":"2026-12-31","reason":"วันสิ้นปี"}'
```

## ตารางเวลาและการจอง

- **เวลาทำการร้าน** มาจาก `BUSINESS_OPEN`/`BUSINESS_CLOSE` ในเขตเวลา `BUSINESS_TIMEZONE`
- **ช่าง** ใช้เวลาทำการร้านโดยค่าเริ่มต้น หรือตั้งตารางรายสัปดาห์ของตัวเองได้
  (ถ้าตั้งเอง จะถูกตัดให้อยู่ภายในเวลาทำการร้านเสมอ)
- **วันหยุดร้าน** ปิดทุกช่างในวันนั้น, **วันลาช่าง** ปิดเฉพาะช่างคนนั้น
- ช่องเวลาที่แสดงจะถูกตัดช่องที่ผ่านมาแล้ว จองได้ไม่เกิน `BOOKING_HORIZON_DAYS`
- การจองหนึ่งครั้งกินหลายช่องตามระยะเวลาบริการ (เช่น 45 นาที = 3 ช่อง × 15 นาที)
- ยกเลิกได้ก่อนนัด `CANCEL_CUTOFF_HOURS`; admin ยกเลิก/ปิดงานได้ทุกเมื่อ
- **แจ้งเตือน**: สร้างคิวอัตโนมัติเมื่อจอง (ก่อนนัด 24 ชม. และ 2 ชม.) cron ตรวจทุกนาที
  แล้วส่งผ่าน `NotificationSender` — ตอนนี้เป็น console sender สลับเป็นอีเมลจริงได้ที่
  `src/notifications/notification.sender.ts`

## ทำไมการจองซ้อนจึงเป็นไปไม่ได้

ตาราง `booking_slots` เก็บหนึ่งแถวต่อหนึ่งช่องเวลา (เช่น 15 นาที) ของการจอง
โดยมี **primary key `(resource_id, slot_start)`** — สองคำขอที่แย่งช่องเดียวกันจะ insert
พร้อมกันได้ แต่ฐานข้อมูลจะปฏิเสธอันที่สอง และทั้ง transaction (รวมแถว `bookings`) จะ rollback
จากนั้น service แปลงเป็น **409 Conflict** การเช็ก "ว่างไหม" ก่อน insert อย่างเดียวจึงไม่จำเป็น
และไม่มีการ race ที่หลุดได้

เวลาเก็บเป็น UTC (epoch ms) แต่การคิดช่องเวลา/เวลาทำการใช้ `Intl.DateTimeFormat`
ตาม `BUSINESS_TIMEZONE` ฟังก์ชันทั้งหมดอยู่ใน `src/bookings/availability.ts` และมี unit test แยก

Refresh token เก็บในฐานข้อมูลเป็น SHA-256 (ไม่เก็บตัว token) พร้อม family ที่ถูกยกเลิก —
รีสตาร์ตแล้วยังใช้ต่อได้ และถ้ามีการใช้ token เก่าซ้ำ ระบบยกเลิกทั้ง family ทันที

## ความปลอดภัย

- **รหัสผ่าน** เก็บเป็น hash (scrypt ของ `@nestjs/authentication`), เช็กแบบ timing-safe
  และต้องยาว ≥ 8 ตัวอักษรพร้อมตัวอักษรและตัวเลข
- **Token** — access token อายุ 15 นาที, refresh token หมุนทุกครั้งและใช้ได้ครั้งเดียว
  เก็บเฉพาะ SHA-256 ในฐานข้อมูล; ใช้ซ้ำเมื่อไรยกเลิกทั้ง family
- **Headers** — ทุก response มี CSP แบบเข้ม (`script-src 'self'`, ห้าม inline, ห้ามฝัง iframe),
  `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`,
  `Permissions-Policy` และ `Cache-Control: no-store` บนเส้น API
  (โค้ดอยู่ที่ `src/app.setup.ts` ใช้ร่วมกันระหว่าง `main.ts` กับ e2e test)
- **Body limit** — JSON 64 KB, form 16 KB กันคำขอใหญ่ผิดปกติ
- **Rate limit** — 240 คำขอ/นาทีต่อ IP โดยรวม, sign-in 10/นาที, sign-up 5/นาที,
  refresh 30/นาที; อยู่หลัง proxy อ่าน IP จาก `X-Forwarded-For` (`trust proxy`)
- **สิทธิ์** — route ที่ไม่มี `@Public()`/`@Can()` ถูกปฏิเสธโดย global guard;
  งานหลังบ้านทุกตัวตรวจ `AdminPolicy`
- **เปลี่ยนรหัสผ่าน** ยกเลิก refresh token ทุกอุปกรณ์ทันที แล้วออกชุดใหม่ให้เครื่องที่เปลี่ยน

## ประวัติการทำงาน (Audit log)

ตาราง `audit_logs` เก็บประวัติแบบเพิ่มอย่างเดียว (ไม่มีการแก้/ลบจากแอป):

| คอลัมน์                                     | ความหมาย                                              |
| ----------------------------------------- | ----------------------------------------------------- |
| `actor_id` / `actor_email` / `actor_role` | ผู้ทำ (ว่างได้ เช่น ล็อกอินไม่สำเร็จ)                          |
| `action`                                  | ชื่อเหตุการณ์ เช่น `booking.create`, `auth.sign_in_failed` |
| `entity_type` / `entity_id`               | สิ่งที่ถูกกระทำ เช่น `booking` #12                          |
| `summary`                                 | ข้อความภาษาไทยที่อ่านรู้เรื่อง                                |
| `metadata`                                | JSON ค่า before/after หรือรายละเอียดเพิ่มเติม               |
| `ip` / `user_agent`                       | มาจากคำขอจริง                                          |
| `created_at`                              | epoch ms (UTC)                                        |

สิ่งที่บันทึก: สมัคร/เข้าสู่ระบบ/เข้าสู่ระบบไม่สำเร็จ/ออกจากระบบ/ต่ออายุไม่สำเร็จ/
เปลี่ยนรหัสผ่าน/ออกทุกอุปกรณ์, จอง/ยกเลิก/ปิดงานนัด, เพิ่ม/แก้บริการ, เพิ่มช่าง,
แก้ตารางงาน, เพิ่ม/ลบวันลา, ปิด/เปิดร้าน

`GET /admin/audit-logs` กรองและแบ่งหน้าใน SQL (`ORDER BY created_at DESC LIMIT/OFFSET`)
ค้นหาด้วย `instr(lower(...), ?)` แบบ parameterized — คำค้นถูกตีความเป็นข้อความ literal
ไม่ใช่ wildcard และไม่มีทาง SQL injection; `/stats` ใช้ `GROUP BY action` ในฐานข้อมูล

## ประวัติลูกค้า

แท็บ **ลูกค้า** ในหลังบ้านแสดงหนึ่งการ์ดต่อลูกค้า พร้อมตัวเลขที่คำนวณใน SQLite:

| ตัวเลข                            | ที่มา                                                |
| -------------------------------- | -------------------------------------------------- |
| จำนวนครั้ง / เสร็จสิ้น / ไม่มา / ยกเลิก | `COUNT` + `SUM(CASE WHEN status …)`                |
| นัดถัดไป                           | `MIN(start_at)` ของนัด `confirmed` ที่ยังไม่ถึง          |
| ครั้งล่าสุด                          | `MAX(start_at)` ของนัด `completed`                  |
| ยอดรวม                           | `SUM(price_cents)` ของนัด `completed` + `confirmed` |

กดการ์ดแล้วเรียก `GET /admin/customers/:id` ซึ่งคืนประวัติการจองทั้งหมด (ทุกสถานะ เรียงใหม่→เก่า)
และกิจกรรม 50 รายการล่าสุดจาก `audit_logs` ของคนนั้น ค้นหาชื่อ/อีเมลด้วย `instr()` แบบ literal
เช่นเดียวกับ audit — ไม่คืน `password_hash` ออกไปเด็ดขาด และ admin ไม่มีโปรไฟล์ลูกค้า (404)

## เทสต์

```bash
npm test          # unit tests (เวลา/ช่องเวลา/ตารางช่าง/วันหยุด)
npm run test:e2e  # e2e: สมัคร → ล็อกอิน → จอง → 409 → วันหยุด → ตารางช่าง → horizon
                  #       → refresh rotation → admin ปิดงาน → security headers/body limit
                  #       → audit log (สิทธิ์/กรอง/ค้นหา/stats)
                  #       → customer history (สิทธิ์/สถิติ/ค้นหา/404)
                  #       → เปลี่ยนรหัสผ่าน/ออกทุกอุปกรณ์
npm run lint
```

### ทดสอบ API ด้วย Bruno (แทน Postman)

คอลเลกชันอยู่ใน [`bruno/`](bruno/README.md) — เปิดในแอป Bruno หรือรันด้วย CLI:

```bash
npm run db:seed        # ครั้งแรก: ให้มี admin + บริการ/ช่างตัวอย่าง
npm run start:prod     # เปิดเซิร์ฟเวอร์ที่ http://localhost:3000
npm run test:api       # อีกหน้าต่าง: รัน collection ทั้งชุด
```

collection จะเก็บ token/ไอดีต่อกันระหว่าง request และ assert สถานะ/เนื้อหาทุกตัว
(ต้องมีเซิร์ฟเวอร์จริงรันอยู่ และควรชี้เฉพาะฐานข้อมูลทดสอบ เพราะมันเขียนข้อมูลจริง)
CI รันชุดนี้ทุก push อยู่แล้วใน job `api`

## เมนูอื่น

```bash
npm run db:generate   # สร้าง migration ใหม่หลังแก้ src/db/schema.ts
npm run db:seed       # build แล้ว seed ข้อมูลตัวอย่าง (idempotent)
npm run build
npm run start:prod    # รันไฟล์ build
```

## Production

> วิธี push GitHub, deploy บน Vercel/Render/Fly/VPS/Turso และ checklist หลัง deploy:
> [`docs/DEPLOY.md`](docs/DEPLOY.md)

- ตั้ง `JWT_SECRET` ที่แข็งแรง และ `DATABASE_URL` ชี้ไฟล์ที่สำรองข้อมูล
  (หรือ `libsql://…` + `DATABASE_AUTH_TOKEN` เมื่อใช้ Turso)
- **Vercel:** ใช้ Turso (ไม่มีดิสก์ถาวร) — `api/index.mjs` เป็น ESM handler (ไม่ใช้
  NestJS preset เพื่อเลี่ยง CJS wrapper) และ `vercel-build` จะ migrate + seed
  ฐานข้อมูลให้; Vercel เสิร์ฟ `public/` ผ่าน CDN (cron แจ้งเตือนในโปรเซสจะไม่ทำงาน)
- Render: Blueprint `render.yaml` (paid + disk 1 GB) หรือ `render.free.yaml` (free + Turso)
  — ทั้งคู่ seed ข้อมูลครั้งแรกให้อัตโนมัติ
- Docker: `docker compose up --build` แล้ว `docker compose run --rm app node dist/db/seed.js`
  image มี entrypoint ที่ `chown` volume `/app/data` ให้ก่อนลดสิทธิ์เป็น user `node`
- ตัวแอปเชื่อม [NestJS Observe](https://observe.nestjs.com) ผ่าน `ObserveModule` ใน `src/app.module.ts`
  เมื่อมี `OBSERVE_APP_KEY`/`OBSERVE_APP_SECRET` ใน `.env` — รัน `npx @nestjs/observe link` เพื่อเชื่อม
- อยู่หลัง load balancer ต้องให้ proxy ส่ง `X-Forwarded-For` (แอปตั้ง `trust proxy` ไว้แล้ว)
- แจ้งเตือนเริ่มจาก console sender: ต่ออีเมล/SMS จริงโดย implement `NotificationSender`
  แล้วผูก provider ใน `src/notifications/notifications.module.ts`
