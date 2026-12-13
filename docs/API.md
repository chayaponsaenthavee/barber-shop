# API cheat sheet — http://localhost:3000

เอกสารนี้สรุปว่าเปิด URL ไหนได้อะไร และเรียก API แต่ละตัวอย่างไร
ของจริงใช้ได้ทันทีเมื่อรัน `npm run start:dev` หรือ `npm run start:prod`

> อยากกดลองแบบไม่เขียนโค้ด: เปิดคอลเลกชัน `bruno/` (ดู [`bruno/README.md`](../bruno/README.md))
> หรือเปิดหน้าเว็บที่ http://localhost:3000

## 1. เปิดอะไรได้บ้าง

| เปิด URL | ได้อะไร | ต้องล็อกอิน |
| --- | --- | --- |
| `http://localhost:3000/` | หน้าเว็บจองคิว (ภาษาไทย) | ไม่ |
| `http://localhost:3000/api` | JSON บอกชื่อแอป/สถานะ/ทางเข้า | ไม่ |
| `http://localhost:3000/health` | health check + สถานะฐานข้อมูล | ไม่ |
| `http://localhost:3000/services` | รายการบริการที่เปิดขาย | ไม่ |
| `http://localhost:3000/resources` | รายการช่าง/ห้องที่เปิดจอง | ไม่ |
| `/bookings/availability?serviceId=1&resourceId=1&date=2026-12-15` | ช่องเวลาว่างของวันนั้น | ไม่ |
| `/auth/*` | สมัคร/ล็อกอิน/ต่ออายุ token | แล้วแต่ route |
| `/bookings` | การจองของฉัน / สร้างการจอง | ใช่ |
| `/admin/*` | ข้อมูลหลังบ้านทั้งหมด | ใช่ + role `admin` |

หน้าเว็บและ API อยู่ origin เดียวกัน (พอร์ต 3000) ไม่ต้องตั้ง CORS

## 2. กติกากลางของ API

- **รูปแบบข้อมูล:** JSON (`Content-Type: application/json`) ทุก endpoint
- **เวลา:** ส่ง/รับเป็น ISO 8601 UTC เช่น `2026-12-15T02:00:00.000Z`
  แต่ `date` ที่เป็นวัน (`YYYY-MM-DD`) ตีความในเขตเวลา `BUSINESS_TIMEZONE` (ค่าเริ่มต้น `Asia/Bangkok`)
- **เงิน:** เก็บเป็นสตางค์ `priceCents` / `spendCents` (45000 = 450.00 บาท)
  บริการมี `price` เป็นข้อความบาทให้แสดงผลด้วย
- **ล็อกอิน:** ส่ง header `Authorization: Bearer <accessToken>`
- **Token:** access token อายุ 15 นาที; refresh token ใช้ครั้งเดียวและหมุนทุกครั้ง (อายุ 30 วัน สูงสุด 90 วัน)
- **Error:** ใช้ HTTP status มาตรฐาน พร้อม body ประมาณ
  `{"statusCode":400,"message":["..."],"error":"Bad Request"}`

| Status | ความหมายในระบบนี้ |
| --- | --- |
| `200` / `201` / `204` | สำเร็จ (204 = ไม่มี body) |
| `400` | ข้อมูลผิดรูป/ช่วงเวลาไม่อยู่ในเวลาทำการ/วันที่ผิด |
| `401` | ไม่มี token, token หมดอายุ, refresh token ใช้ซ้ำ |
| `403` | ล็อกอินแล้วแต่ไม่มีสิทธิ์ (ไม่ใช่ admin) |
| `404` | ไม่พบข้อมูล หรือไม่ได้เป็นเจ้าของการจอง |
| `409` | ช่องเวลาถูกจองแล้ว / สถานะการจองเปลี่ยนไปแล้ว / อีเมลซ้ำ |
| `413` | body ใหญ่เกิน (JSON 64 KB, form 16 KB) |
| `429` | เรียกถี่เกิน rate limit |

## 3. Auth

| Method | Path | สิทธิ์ | Body / หมายเหตุ |
| --- | --- | --- | --- |
| POST | `/auth/sign-up` | สาธารณะ | `{ email, password, name }` → `201` พร้อม token pair |
| POST | `/auth/sign-in` | สาธารณะ | `{ email, password }` → `200` พร้อม token pair |
| POST | `/auth/refresh` | สาธารณะ | `{ refreshToken }` → token pair ใหม่ (ตัวเก่าใช้ไม่ได้แล้ว) |
| POST | `/auth/sign-out` | สาธารณะ | `{ refreshToken }` → `204` (เฉพาะอุปกรณ์นี้) |
| POST | `/auth/sign-out-all` | Bearer | `204` ออกจากทุกอุปกรณ์ของบัญชี |
| PATCH | `/auth/password` | Bearer | `{ currentPassword, newPassword }` → token pair ใหม่ + อุปกรณ์อื่นถูกเตะ |
| GET | `/auth/me` | Bearer | ผู้ใช้ปัจจุบัน `{ id, email, name, role }` |

กติการหัสผ่าน: 8–128 ตัวอักษร มีตัวอักษรและตัวเลขอย่างน้อยอย่างละ 1 ตัว

```bash
# ล็อกอินแล้วเก็บ token ไว้ใช้ต่อ
curl -s -X POST http://localhost:3000/auth/sign-in \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"admin12345"}'
```

```powershell
# PowerShell (Windows)
$login = Invoke-RestMethod -Method Post -Uri http://localhost:3000/auth/sign-in `
  -ContentType 'application/json' `
  -Body '{"email":"admin@example.com","password":"admin12345"}'
$headers = @{ Authorization = "Bearer $($login.accessToken)" }
```

## 4. บริการและช่าง

| Method | Path | สิทธิ์ | Body / หมายเหตุ |
| --- | --- | --- | --- |
| GET | `/services` | สาธารณะ | เฉพาะที่ `active: true` |
| POST | `/services` | admin | `{ name, durationMinutes, priceCents }` |
| PATCH | `/services/:id` | admin | ส่งเฉพาะ field ที่แก้: `name`, `durationMinutes`, `priceCents`, `active` |
| GET | `/resources` | สาธารณะ | ช่าง/ห้องที่เปิดใช้งาน |
| POST | `/resources` | admin | `{ name }` |
| GET | `/resources/:id/schedule` | admin | ตารางรายสัปดาห์ + วันลา |
| PUT | `/resources/:id/schedule` | admin | `{ followBusinessHours, weekly: [{ weekday, open, close }] }` |
| POST | `/resources/:id/days-off` | admin | `{ day, reason? }` → `204` (วันลาเฉพาะช่างคนนี้) |
| DELETE | `/resources/:id/days-off/:day` | admin | `204` |

- `durationMinutes` ต้องหารลงตัวด้วย `SLOT_MINUTES` (ค่าเริ่มต้น 15) และไม่เกิน 8 ชั่วโมง
- `weekday`: `0` = อาทิตย์ … `6` = เสาร์; เวลาเป็น `HH:mm`
- `followBusinessHours: true` = ใช้เวลาเปิด-ปิดร้าน (ไม่ต้องส่ง `weekly`)

## 5. การจอง

| Method | Path | สิทธิ์ | Body / หมายเหตุ |
| --- | --- | --- | --- |
| GET | `/bookings/availability?serviceId=&resourceId=&date=` | สาธารณะ | ไม่ส่ง `date` = วันนี้ |
| GET | `/bookings` | Bearer | การจองทั้งหมดของฉัน (ทุกสถานะ) |
| POST | `/bookings` | Bearer | `{ serviceId, resourceId, startAt }` → `201` |
| DELETE | `/bookings/:id` | เจ้าของหรือ admin | `204`; ต้องล่วงหน้า ≥ `CANCEL_CUTOFF_HOURS` (ค่าเริ่มต้น 2 ชม.) |

`GET /bookings/availability` คืน:

```json
{
  "date": "2026-12-15",
  "timeZone": "Asia/Bangkok",
  "slotMinutes": 15,
  "closed": false,
  "reason": null,
  "windows": [{ "start": "09:00", "end": "18:00" }],
  "service": { "id": 1, "name": "ตัดผมชาย", "durationMinutes": 30, "priceCents": 30000, "price": "300.00", "active": true },
  "resource": { "id": 1, "name": "ช่างหนึ่ง", "followBusinessHours": true, "active": true },
  "slots": ["2026-12-15T02:00:00.000Z", "2026-12-15T02:15:00.000Z"]
}
```

จองช่องที่เพิ่งถูกจองไปพร้อมกัน → `409` เพราะมี unique index ที่ `booking_slots`

```bash
TOKEN="<accessToken>"

# ดูช่องว่าง (09:00–18:00 เวลาไทย = 02:00–11:00 UTC)
curl -s "http://localhost:3000/bookings/availability?serviceId=1&resourceId=1&date=2026-12-15"

# จอง
curl -s -X POST http://localhost:3000/bookings \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"serviceId":1,"resourceId":1,"startAt":"2026-12-15T02:00:00.000Z"}'
```

## 6. หลังบ้าน (admin)

| Method | Path | Body / Query |
| --- | --- | --- |
| GET | `/admin/bookings?date=YYYY-MM-DD` | ไม่ส่ง = วันนี้ |
| PATCH | `/admin/bookings/:id` | `{ "status": "completed" }` หรือ `"no_show"` |
| GET | `/admin/services` | รวมบริการที่ปิดอยู่ |
| GET | `/admin/resources` | รวมช่างที่ปิดอยู่ |
| GET | `/admin/closures` | วันหยุดร้านที่ยังไม่ผ่าน |
| POST | `/admin/closures` | `{ day, reason? }` → `204` (ปิดทั้งร้าน) |
| DELETE | `/admin/closures/:day` | `204` |
| GET | `/admin/reminders` | คิวแจ้งเตือน 7 วันข้างหน้า |
| GET | `/admin/audit-logs` | `limit` (1–100, default 30), `offset`, `action`, `q` |
| GET | `/admin/audit-logs/stats` | `{ total, today, byAction[] }` |
| GET | `/admin/customers` | `limit` (1–100, default 20), `offset`, `q` |
| GET | `/admin/customers/:id` | การจองทุกสถานะ + กิจกรรม 50 รายการล่าสุด |

`q` ของ audit และ customers ค้นแบบข้อความ literal (`instr()`) — `%` และ `_`
ไม่ใช่ wildcard และไม่มีการต่อ string เข้า SQL

ตัวอย่างผลลัพธ์ `/admin/customers`:

```json
{
  "items": [
    {
      "id": 2,
      "name": "Boom",
      "email": "boom@example.com",
      "createdAt": "2026-12-12T08:00:00.000Z",
      "stats": {
        "total": 3,
        "completed": 2,
        "noShow": 1,
        "cancelled": 0,
        "upcoming": 0,
        "spendCents": 60000,
        "lastVisitAt": "2026-12-12T08:30:00.000Z",
        "nextVisitAt": null,
        "lastBookingAt": "2026-12-12T08:18:27.818Z"
      }
    }
  ],
  "total": 1,
  "limit": 20,
  "offset": 0
}
```

`action` ที่พบบ่อย: `auth.sign_up`, `auth.sign_in`, `auth.sign_in_failed`,
`auth.sign_out`, `auth.password_changed`, `booking.create`, `booking.cancel`,
`booking.status`, `service.create`, `service.update`, `resource.create`,
`resource.schedule`, `resource.day_off.add`, `resource.day_off.remove`,
`closure.add`, `closure.remove`

## 7. Rate limit

| กลุ่ม | ต่อนาทีต่อ IP |
| --- | --- |
| ทั้งระบบ | 240 |
| `POST /auth/sign-in` | 10 |
| `POST /auth/sign-up` | 5 |
| `POST /auth/refresh` | 30 |
| `POST /auth/sign-out-all`, `PATCH /auth/password` | 5 |
| `/health` | ไม่จำกัด |

## 8. ตัวอย่าง flow ครบวงจร (PowerShell)

```powershell
$base = 'http://localhost:3000'

# 1) ล็อกอิน
$login = Invoke-RestMethod -Method Post -Uri "$base/auth/sign-in" -ContentType 'application/json' `
  -Body '{"email":"admin@example.com","password":"admin12345"}'
$h = @{ Authorization = "Bearer $($login.accessToken)" }

# 2) ดูบริการ/ช่าง
$services = Invoke-RestMethod "$base/services"
$resources = Invoke-RestMethod "$base/resources"

# 3) ดูช่องว่างวันพรุ่งนี้ (เวลาไทย)
$day = (Get-Date).AddDays(1).ToString('yyyy-MM-dd')
$free = Invoke-RestMethod "$base/bookings/availability?serviceId=$($services[0].id)&resourceId=$($resources[0].id)&date=$day"
$free.slots | Select-Object -First 3

# 4) ดูตารางนัดของวันนั้น + audit log
Invoke-RestMethod -Headers $h "$base/admin/bookings?date=$day"
Invoke-RestMethod -Headers $h "$base/admin/audit-logs?limit=5"
```
