# ขึ้น GitHub และ deploy

คู่มือนี้พาไปตั้งแต่ `git init` จนเว็บออนไลน์จริง — เลือกใช้ทางเดียวในหัวข้อ deploy
ก็พอ (Render เป็นทางที่สั้นที่สุด) ทุกคำสั่งเขียนให้ใช้ได้บน Windows PowerShell

> ก่อนขึ้น GitHub ตรวจว่า `.env` (มี `JWT_SECRET` จริง) และ `data/app.db` ไม่ถูก commit
> `.gitignore` กันไว้ให้แล้ว — `git status` ต้องไม่เห็นสองอย่างนี้

## 1. ขึ้น GitHub

### 1.1 สร้าง git repo ในเครื่อง (ครั้งแรกครั้งเดียว)

```powershell
git init -b main
git add .
git status                 # ดูรายการที่จะ commit
git commit -m "ระบบจองคิว: NestJS + SQLite + หน้าเว็บไทย"
```

ถ้า `git status` มี `data/`, `dist/`, `node_modules/`, `.env` หลุดมา แปลว่า `.gitignore`
ไม่ได้ถูกอ่าน — อย่าเพิ่ง commit ให้ตรวจก่อน

### 1.2 สร้าง repo ปลายทางแล้ว push

เลือกทางใดทางหนึ่ง

**A. GitHub CLI (เร็วสุด)**

```powershell
gh auth login
gh repo create appointment-booking --private --source=. --remote=origin --push
```

**B. สร้าง repo บนเว็บแล้ว push เอง**

1. github.com → **New repository** → ตั้งชื่อ → **ห้าม**ติ๊ก "Add a README" /
   "Add .gitignore" / "Choose a license" (repo ต้องว่าง)
2. แล้วรัน

```powershell
git remote add origin https://github.com/<username>/appointment-booking.git
git push -u origin main
```

**C. GitHub → "Import repository"** ใช้เมื่อโค้ดอยู่บน GitLab/Bitbucket/URL สาธารณะ
ไม่ใช่กรณีนี้ (โค้ดอยู่บนเครื่อง) จึงใช้ A หรือ B

หลัง push แล้ว ทุกครั้งที่แก้โค้ด:

```powershell
git add .
git commit -m "อธิบายสิ่งเปลี่ยน"
git push
```

### 1.3 CI ที่ได้ฟรีจาก GitHub Actions

`.github/workflows/ci.yml` รันเมื่อ push เข้า `main` และเมื่อเปิด PR:

| Job | ทำอะไร |
| --- | --- |
| `checks` | `npm ci` → `npm run lint` → `npm test` → `npm run test:e2e` → `npm run build` |
| `api` | สร้าง `.env` ชั่วคราว + ฐานข้อมูลทิ้ง, build, seed, เปิดเซิร์ฟเวอร์จริง แล้วรัน Bruno (`npm run test:api`) |

ดูผลที่แท็บ **Actions** ของ repo — ถ้าอยากกัน push ตรงเข้า `main`
ให้เปิด branch protection แล้วบังคับให้ `checks` ผ่านก่อน merge

## 2. ตัวแปร environment สำหรับ production

| ตัวแปร | จำเป็น | ค่าแนะนำ |
| --- | --- | --- |
| `JWT_SECRET` | **ใช่** | สุ่มใหม่ ห้ามใช้ค่าใน `.env` เครื่อง dev (≥ 32 bytes) |
| `DATABASE_URL` | ใช่ | `file:./data/app.db` (มี disk) หรือ `libsql://…` (Turso) |
| `DATABASE_AUTH_TOKEN` | เมื่อใช้ Turso | token จาก `turso db tokens create` |
| `PORT` | ไม่ | platform ส่วนใหญ่ส่งมาให้ ปล่อยว่างได้ (Docker ใช้ 3000) |
| `NODE_ENV` | ไม่ | `production` |
| `BUSINESS_TIMEZONE` | ไม่ | `Asia/Bangkok` |
| `BUSINESS_OPEN` / `BUSINESS_CLOSE` | ไม่ | `09:00` / `18:00` |
| `SLOT_MINUTES` | ไม่ | `15` |
| `BOOKING_HORIZON_DAYS` | ไม่ | `60` |
| `CANCEL_CUTOFF_HOURS` | ไม่ | `2` |
| `OBSERVE_APP_KEY` / `OBSERVE_APP_SECRET` | ไม่ | จาก `npx @nestjs/observe link` |

สร้าง `JWT_SECRET` แบบสุ่ม:

```powershell
[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
```

```bash
# macOS / Linux / Git Bash
openssl rand -base64 48
```

## 3. เลือกที่ deploy

| ทาง | ฐานข้อมูล | ค่าใช้จ่าย | เหมาะกับ |
| --- | --- | --- | --- |
| Render + Blueprint (`render.yaml`) | ไฟล์ SQLite บน persistent disk | มีค่า plan + disk | อยากได้เว็บออนไลน์เร็ว ไม่ดูแลเซิร์ฟเวอร์ |
| Render free + Turso | Turso (libSQL Cloud) | ฟรี | เดโม/ทดลอง |
| Fly.io + volume | ไฟล์ SQLite บน volume | ตาม usage | อยากคุม region/เครื่องเล็ก |
| VPS + Docker Compose | ไฟล์ SQLite บน volume | ค่า VPS | คุมเองทั้งหมด ใช้โดเมนตัวเอง |
| รันในเครื่อง | `data/app.db` | ฟรี | ทดสอบ/ใช้ใน LAN |

**ข้อจำกัดสำคัญ:** ฐานข้อมูลเป็นไฟล์ SQLite → ต้องมี disk/volume ที่ไม่หายเมื่อ redeploy
และควรมี **1 instance** เท่านั้น (migration รันอัตโนมัติตอนบูต และไฟล์เดียวเขียนพร้อมกันหลายเครื่องไม่ได้)
ถ้าอยากสเกลหลาย instance ให้เปลี่ยนไป Turso แล้วชี้ `DATABASE_URL` เป็น `libsql://…`

### 3.1 Render (แนะนำ)

repo มี `render.yaml` เป็น Blueprint พร้อมใช้: Docker, health check `/health`,
disk 1 GB ที่ `/app/data`, `JWT_SECRET` สุ่มให้อัตโนมัติ, region Singapore

1. push โค้ดขึ้น GitHub ก่อน
2. Render Dashboard → **New** → **Blueprint** → เลือก repo → **Apply**
3. รอ build/deploy แรกเสร็จ จะได้ URL `https://<ชื่อบริการ>.onrender.com`
4. เปิด **Shell** ของ service แล้ว seed ข้อมูลครั้งแรก:

   ```bash
   node dist/db/seed.js
   ```

   migration สร้างตารางให้เองตอนแอปบูตอยู่แล้ว คำสั่งนี้แค่เพิ่ม admin + บริการ/ช่างตัวอย่าง
   (รันซ้ำได้ ไม่สร้างซ้ำ)
5. เข้าเว็บด้วย `admin@example.com` / `admin12345` แล้ว **เปลี่ยนรหัสผ่านทันที**
   ที่เมนู *บัญชีของฉัน* — อย่าปล่อยรหัสจาก seed ไว้บนอินเทอร์เน็ต

หมายเหตุ: `disk` ใน `render.yaml` ต้องใช้ plan เสียเงิน ถ้าใช้ free plan ให้ลบ block `disk`
ออก แล้วไปตั้ง `DATABASE_URL` เป็น Turso ตามหัวข้อ 3.4

### 3.2 Fly.io

```powershell
fly launch --no-deploy          # สร้าง fly.toml (ตอบชื่อ app/region เอง)
fly volumes create data --region sin --size 1
fly secrets set JWT_SECRET="<ค่าที่สุ่มมา>"
fly deploy
fly ssh console -C "node dist/db/seed.js"
```

แก้ `fly.toml` ให้มี mount และ health check:

```toml
[build]
  dockerfile = "Dockerfile"

[http_service]
  internal_port = 3000
  force_https = true

[[http_service.checks]]
  path = "/health"
  interval = "30s"
  timeout = "5s"
  grace_period = "10s"

[mounts]
  source = "data"
  destination = "/app/data"
```

### 3.3 VPS + Docker Compose

บนเซิร์ฟเวอร์ (Ubuntu + Docker ติดตั้งแล้ว):

```bash
git clone https://github.com/<username>/appointment-booking.git
cd appointment-booking
cp .env.example .env
nano .env                      # ตั้ง JWT_SECRET จริง (และ DATABASE_URL ถ้าใช้ Turso)
docker compose up -d --build
docker compose run --rm app node dist/db/seed.js
```

เปิด HTTPS ด้วย Caddy (ตัวอย่าง `/etc/caddy/Caddyfile`):

```
booking.example.com {
  reverse_proxy 127.0.0.1:3000
}
```

Caddy ขอ certificate ให้เอง และส่ง `X-Forwarded-For` มาด้วย (แอปตั้ง `trust proxy` ไว้แล้ว)

สำรองฐานข้อมูล:

```bash
docker compose cp app:/app/data/app.db ./backup/app-$(date +%F).db
```

### 3.4 Turso (ฐานข้อมูล managed ใช้กับ free plan)

```bash
turso db create appointment-booking
turso db show appointment-booking --url          # libsql://…
turso db tokens create appointment-booking       # เอาไปใส่ DATABASE_AUTH_TOKEN
```

ตั้ง `DATABASE_URL=libsql://…` และ `DATABASE_AUTH_TOKEN=…` ทั้งตอน seed และตอนรันแอป
(ตอนบูต แอปจะรัน migration ให้เอง):

```powershell
$env:DATABASE_URL = "libsql://appointment-booking-<org>.turso.io"
$env:DATABASE_AUTH_TOKEN = "<token>"
npm run build
node dist/db/seed.js
```

### 3.5 ทดสอบ Docker ในเครื่องก่อน deploy

```powershell
Copy-Item .env.example .env    # ถ้ายังไม่มี แล้วแก้ JWT_SECRET
docker compose up --build
# อีกหน้าต่าง: seed ครั้งแรก
docker compose run --rm app node dist/db/seed.js
```

เปิด http://localhost:3000 — ได้สภาพเดียวกับ production (static UI + API + SQLite บน volume)

## 4. หลัง deploy ตรวจอะไรบ้าง

- [ ] `GET https://<โดเมน>/health` คืน `status: ok` และ `database: up`
- [ ] เปิดหน้าเว็บได้ และ DevTools Console ไม่มี error จาก CSP
- [ ] seed admin แล้ว และ**เปลี่ยนรหัสผ่าน**เรียบร้อย
- [ ] ล็อกอิน → จอง → ยกเลิก หนึ่งรอบ
- [ ] `/admin/audit-logs` เห็นรายการที่เพิ่งทำ
- [ ] ตั้ง backup ฐานข้อมูล (disk snapshot / `turso db dump` / ก๊อป `app.db` ตาม cron)
- [ ] (ถ้าต้องการ monitoring) ผูก NestJS Observe — `OBSERVE_APP_KEY` ใน environment

ทดสอบ API บน production ด้วย Bruno (ระวัง: **เขียนข้อมูลจริง**):

```powershell
cd bruno
# สร้าง environments/prod.bru ที่มี baseUrl = https://<โดเมน> ก่อน
npx @usebruno/cli run -r --env prod
```

หรือจะกดเล่นผ่านหน้าเว็บ/curl ตาม [`docs/API.md`](./API.md) ก็ได้

## 5. ปัญหาที่เจอบ่อย

| อาการ | สาเหตุ/แก้ |
| --- | --- |
| ข้อมูลหายทุกครั้งที่ deploy | ไม่มี disk/volume หรือใช้ free plan ที่ disk เป็นของชั่วคราว → ผูก disk ที่ `/app/data` หรือย้ายไป Turso |
| deploy แล้ว 502 / connection refused | แอปไม่ได้ฟัง `PORT` ที่ platform ให้ — อย่า hardcode 3000 ใน platform ที่ส่ง `PORT` มา (Docker ภายในยังใช้ 3000) |
| `/health` ไม่ผ่าน แต่เว็บเปิดได้ | ตรวจสิทธิ์เขียนโฟลเดอร์ `data` (container รันเป็น user `node`) และค่า `DATABASE_URL` |
| ต้องรัน migration เองไหม | ไม่ ต้อง — `src/db/database.module.ts` รันตอนบูต (ดังนั้นควรมี instance เดียว) |
| ล็อกอินเก่าใช้ไม่ได้หลัง deploy | `JWT_SECRET` เปลี่ยน (ปกติ) — ผู้ใช้ล็อกอินใหม่ หรือคง secret เดิมไว้ |
| โดน 429 บ่อย | rate limit 240/นาที/IP และ sign-in 10/นาที — เช็กว่าอยู่หลัง proxy ที่ส่ง `X-Forwarded-For` จริง |
| หน้าเว็บโหลดแต่สไตล์/สคริปต์หาย | static ต้องถูกคัดลอกเข้า image (`public/`) — Dockerfile จัดการให้แล้ว ถ้า deploy แบบอื่นให้รัน `npm run build` แล้วรันจากโฟลเดอร์โปรเจกต์ |
