# ขึ้น GitHub และ deploy

คู่มือนี้พาไปตั้งแต่ `git init` จนเว็บออนไลน์จริง — เลือกใช้ทางเดียวในหัวข้อ deploy
ก็พอ (อยากได้ URL เร็ว ๆ ใช้ **Vercel** หัวข้อ 3.2, อยากได้ SQLite ไฟล์เดียวจบใช้
**Render** หัวข้อ 3.1) ทุกคำสั่งเขียนให้ใช้ได้บน Windows PowerShell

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

| Job      | ทำอะไร                                                                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `checks` | `npm ci` → `npm run lint` → `npm test` → `npm run test:e2e` → `npm run build`                                                              |
| `api`    | สร้าง `.env` ชั่วคราว + ฐานข้อมูลทิ้ง, build, seed, เปิดเซิร์ฟเวอร์จริง แล้วรัน Bruno (`npm run test:api`)                                               |
| `docker` | `docker build` image จริง แล้วรันพร้อม volume ที่ `/app/data` — จับปัญหาเฉพาะ Docker (dependency ตอน runtime, สิทธิ์ volume, entrypoint) ก่อนถึง Render |

ดูผลที่แท็บ **Actions** ของ repo — ถ้าอยากกัน push ตรงเข้า `main`
ให้เปิด branch protection แล้วบังคับให้ `checks` ผ่านก่อน merge

## 2. ตัวแปร environment สำหรับ production

| ตัวแปร                                    | จำเป็น       | ค่าแนะนำ                                                                 |
| ---------------------------------------- | ----------- | ----------------------------------------------------------------------- |
| `JWT_SECRET`                             | **ใช่**      | สุ่มใหม่ ห้ามใช้ค่าใน `.env` เครื่อง dev (≥ 32 bytes)                           |
| `DATABASE_URL`                           | ใช่          | `file:./data/app.db` (มี disk) หรือ `libsql://…` (Turso)                  |
| `DATABASE_AUTH_TOKEN`                    | เมื่อใช้ Turso | token จาก `turso db tokens create`                                      |
| `PORT`                                   | ไม่          | platform ส่วนใหญ่ส่งมาให้ ปล่อยว่างได้ (Docker ใช้ 3000)                        |
| `NODE_ENV`                               | ไม่          | `production`                                                            |
| `BUSINESS_TIMEZONE`                      | ไม่          | `Asia/Bangkok`                                                          |
| `BUSINESS_OPEN` / `BUSINESS_CLOSE`       | ไม่          | `09:00` / `18:00`                                                       |
| `SLOT_MINUTES`                           | ไม่          | `15`                                                                    |
| `BOOKING_HORIZON_DAYS`                   | ไม่          | `60`                                                                    |
| `CANCEL_CUTOFF_HOURS`                    | ไม่          | `2`                                                                     |
| `OBSERVE_APP_KEY` / `OBSERVE_APP_SECRET` | ไม่          | จาก `npx @nestjs/observe link`                                          |
| `VERCEL`                                 | ไม่          | Vercel ใส่ `1` ให้เอง — อย่าตั้งในเครื่อง (แอปจะไม่โหลด cron และบังคับให้ใช้ Turso) |

สร้าง `JWT_SECRET` แบบสุ่ม:

```powershell
[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
```

```bash
# macOS / Linux / Git Bash
openssl rand -base64 48
```

## 3. เลือกที่ deploy

| ทาง                                | ฐานข้อมูล                       | ค่าใช้จ่าย         | เหมาะกับ                                 |
| ---------------------------------- | ----------------------------- | --------------- | --------------------------------------- |
| Vercel                             | Turso (libSQL Cloud)          | ฟรี (Hobby)      | อยากได้ URL เร็ว ๆ / แชร์เดโม (serverless) |
| Render + Blueprint (`render.yaml`) | ไฟล์ SQLite บน persistent disk | มีค่า plan + disk | อยากได้เว็บออนไลน์เร็ว ไม่ดูแลเซิร์ฟเวอร์        |
| Render free + Turso                | Turso (libSQL Cloud)          | ฟรี              | เดโม/ทดลอง                              |
| Fly.io + volume                    | ไฟล์ SQLite บน volume          | ตาม usage       | อยากคุม region/เครื่องเล็ก                  |
| VPS + Docker Compose               | ไฟล์ SQLite บน volume          | ค่า VPS          | คุมเองทั้งหมด ใช้โดเมนตัวเอง                 |
| รันในเครื่อง                          | `data/app.db`                 | ฟรี              | ทดสอบ/ใช้ใน LAN                          |

**ข้อจำกัดสำคัญ:** ฐานข้อมูลเป็นไฟล์ SQLite → ต้องมี disk/volume ที่ไม่หายเมื่อ redeploy
และควรมี **1 instance** เท่านั้น (migration รันอัตโนมัติตอนบูต และไฟล์เดียวเขียนพร้อมกันหลายเครื่องไม่ได้)
ถ้าอยากสเกลหลาย instance หรือ deploy บน Vercel ให้เปลี่ยนไป Turso แล้วชี้ `DATABASE_URL` เป็น `libsql://…`

### 3.1 Render (แนะนำ)

repo มี Blueprint 2 แบบ เลือกตาม plan ของบัญชี:

| ไฟล์                | Plan                        | ชื่อ service          | ฐานข้อมูล                 | ใช้เมื่อ                    |
| ------------------ | --------------------------- | ------------------- | ----------------------- | ------------------------ |
| `render.yaml`      | `starter` (เสียเงิน ~$7/เดือน) | `cm-nest-demo`      | ไฟล์ SQLite บน disk 1 GB | มีบัตร/อยากได้ปุ่มเดียวจบ      |
| `render.free.yaml` | `free`                      | `cm-nest-demo-free` | Turso (libSQL Cloud)    | ใช้ฟรี 100% (ทำ Turso ก่อน) |

ทั้งสองแบบมี `initialDeployHook` ที่รัน `node dist/db/seed.js` หลัง deploy แรกสำเร็จ
(ถ้าไม่ทำงาน ให้ seed เองตามข้อ 5 ของ “ถ้า Blueprint ไม่ผ่าน” — รันซ้ำได้ ไม่สร้างข้อมูลซ้ำ)

**ถ้า deploy รอบก่อนไม่ผ่าน** อ่าน error ก่อนว่าเป็นแบบไหน:

1. Render Dashboard → service (หรือหน้า Blueprint) → แท็บ **Events** และ **Logs**
   - error ตอน **Apply Blueprint** (ยังไม่ได้ build) = ปัญหา plan/disk → ดูแถวล่าง
   - **Build failed** = Dockerfile/`npm ci` → ข้อความมักบอกบรรทัดที่พัง
   - **Deploy failed / Exited with status 1** = แอปไม่ขึ้นตอนรัน → ดู Runtime log
2. ถ้า service ค้างสถานะพังอยู่ ให้ **Manual Deploy → Deploy latest commit** หลัง push โค้ดใหม่
   (Blueprint sync จะ redeploy ให้เองเมื่อไฟล์ Blueprint เปลี่ยน)

| อาการตอน Apply/Deploy                                             | สาเหตุ                                                 | ทางแก้                                                                                            |
| ----------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `persistent disks require a paid plan`, `payment method required` | ใช้ `render.yaml` (มี `disk`) บนบัญชีฟรี                   | ใช้ `render.free.yaml` + Turso ด้านล่าง หรือเพิ่ม payment method แล้วเลือก plan `starter`                |
| Deploy ขึ้นแต่ log มี `SQLITE_CANTOPEN` / `EACCES` ตอน migrate        | disk ถูก mount เป็น root แต่ container รันเป็น user `node` | โค้ดชุดนี้แก้แล้วด้วย `docker-entrypoint.sh` (chown `/app/data` แล้วค่อยลดสิทธิ์) — ต้อง deploy commit ล่าสุด   |
| `Port scan timeout`, health check ไม่ผ่าน                           | Container ไม่ได้ฟัง `PORT` ที่ Render กำหนด (ปกติ 10000)    | แอปอ่าน `process.env.PORT` อยู่แล้ว — **อย่า** ตั้ง `PORT` ใน Dashboard และอย่าแก้ Dockerfile ให้ hardcode |

**แบบเสียเงิน (disk)**

1. push โค้ดขึ้น GitHub ก่อน
2. Render Dashboard → **New** → **Blueprint** → เลือก repo → **Apply**
   (ไฟล์ default คือ `render.yaml` ไม่ต้องแก้อะไร)
3. รอ build/deploy แรกเสร็จ จะได้ URL `https://cm-nest-demo.onrender.com`
4. เข้าเว็บด้วย `admin@example.com` / `admin12345` แล้ว **เปลี่ยนรหัสผ่านทันที**

> Render ไม่ให้ attach disk กับ service plan ฟรี — ถ้าเจอ error ตอน Apply ให้ไปใช้แบบฟรีด้านล่าง
> หรือเพิ่ม payment method แล้วเลือก plan `starter`

**แบบฟรี (Turso) — ต้องสร้างฐานข้อมูลก่อน**

1. สร้าง Turso database ตามหัวข้อ 3.5 แล้วจด `libsql://…` กับ token
2. Render Dashboard → **New** → **Blueprint** → เลือก repo
3. ในหน้า setup ตั้ง **Blueprint Path** เป็น `render.free.yaml`
4. Render จะถามค่า `DATABASE_URL` และ `DATABASE_AUTH_TOKEN` — ใส่ค่าจากข้อ 1
5. Apply → รอ deploy → เปิด URL ที่ได้ → ล็อกอินด้วยบัญชี seed แล้วเปลี่ยนรหัสผ่าน

> Free instance จะ sleep เมื่อไม่มีคนใช้ คำขอแรกหลังตื่นจะช้าสัก 2–5 วินาที ถือว่าปกติ

**ถ้า Blueprint ไม่ผ่าน** ให้สมัคร service เองแทน (ได้ผลเหมือนกัน):

1. Render → **New** → **Web Service** → เลือก repo นี้
2. Language: **Docker** (Dockerfile อยู่ที่ root แล้ว)
3. ตั้งค่า:
   - Plan: `Free` (ไม่ต้องมี disk) หรือ `Starter` + **Add Disk** ที่ mount path `/app/data`
   - Health Check Path: `/health`
   - Environment: `JWT_SECRET` (สุ่มเอง), `DATABASE_URL` (ไฟล์ `file:./data/app.db`
     เมื่อมี disk หรือ `libsql://…` เมื่อใช้ Turso), `DATABASE_AUTH_TOKEN` (เฉพาะ Turso),
     `BUSINESS_TIMEZONE=Asia/Bangkok`
4. สร้าง service แล้วรอ deploy
5. seed ครั้งแรก (ถ้า `initialDeployHook` ไม่ทำงาน): Render → service → **Shell** →
   `node dist/db/seed.js` (ถ้า plan ฟรีไม่มี Shell ให้รัน seed จากเครื่องตัวเองชี้ไป Turso ตามหัวข้อ 3.5)

### 3.2 Vercel (serverless + Turso)

Vercel รันแอปเป็น **serverless function** ไม่มีโปรเซสที่รันค้าง และไม่มีดิสก์ถาวร
โค้ดแอปใช้ได้เลย แต่ **ฐานข้อมูลต้องเป็น Turso** (`libsql://…`) ไม่ใช่ไฟล์ SQLite
repo นี้เตรียม [`vercel.json`](../vercel.json) และ handler [`api/index.mjs`](../api/index.mjs) ไว้แล้ว:

- `buildCommand: "npm run vercel-build"` = `nest build` + migrate + seed กับ Turso
  **ตอน build** (function ไม่มีโฟลเดอร์ `drizzle/` จึงไม่รัน migration ตอน request)
- `outputDirectory: null` — กันค่าเก่าใน dashboard ที่ทำให้ build พัง
- `functions["api/index.mjs"].includeFiles = "dist/**"` ให้ function โหลด Nest app ที่ build แล้ว (`vercel-build` ก๊อป `public/` ไปไว้ใน `dist/public` ด้วย เผื่อ handler ต้องอ่าน)
- `rewrites` ส่งเฉพาะ path ของ API (`/api/*`, `/auth/*`, `/bookings/*`, `/services/*`, `/resources/*`, `/admin/*`, `/health*`) เข้า `/api/index` ส่วนหน้าเว็บ `/` และไฟล์ static (`/app.js`, `/styles.css`) ให้ Vercel CDN เสิร์ฟเอง
- ใส่ security headers (CSP ฯลฯ) ให้ไฟล์ static ที่ไม่ได้ผ่าน Nest

> ทำไมไม่ใช้ `framework: "nestjs"`: preset นั้นสร้าง wrapper แบบ CommonJS (`require`)
> แต่โปรเจกต์นี้เป็น ESM และ NestJS 12 เป็น ESM-only จึงเกิด runtime error
> `ERR_REQUIRE_ESM: require() of ES Module .../@nestjs/common/...` — handler
> `api/index.mjs` จึงเป็น ESM ตรง ๆ (`export default`) แทน

`.vercelignore` ตัด `data/`, `.env`, `bruno/`, `test/` ออกจาก upload — ฐานข้อมูลกับ secret
ในเครื่องจะไม่หลุดขึ้นไป

> ถ้าเคย import โปรเจกต์นี้เข้า Vercel แล้ว deploy ไม่ผ่าน ให้แก้ค่าตามหัวข้อนี้ก่อน
> หรือลบโปรเจกต์แล้ว import ใหม่ เพื่อไม่ให้ค่า Output Directory เดิมค้างอยู่

**ขั้นที่ 1 — สร้าง Turso**

ทำตามหัวข้อ 3.5 (Turso) ให้ได้ `libsql://…` กับ token — ไม่ต้อง seed เอง เพราะ
`vercel-build` จะ migrate + seed ให้ตอน deploy (รันซ้ำได้ ไม่สร้างข้อมูลซ้ำ)

ถ้าอยาก seed เองจากเครื่องก่อน deploy:

```powershell
$env:DATABASE_URL = "libsql://appointment-booking-<org>.turso.io"
$env:DATABASE_AUTH_TOKEN = "<token>"
npm run build
node dist/db/seed.js
```

**ขั้นที่ 2 — import เข้า Vercel**

1. [vercel.com/new](https://vercel.com/new) → **Import Git Repository** → เลือก repo นี้
2. Framework Preset: **Other** (ไม่ต้องใช้ NestJS preset — repo มี `api/index.mjs` เป็น handler เอง)
3. Root Directory: เว้นว่าง (`.`)
4. Build Command: **เว้นว่าง** (`vercel.json` กำหนด `npm run vercel-build` ไว้แล้ว)
5. Output Directory: **เว้นว่าง** (`vercel.json` ตั้งเป็น auto) — ถ้าเคยเปิด Override
   แล้วใส่ `dist` ต้องปิด Override หรือล้างช่องนี้
6. Install Command: เว้นว่าง
7. เพิ่ม Environment Variables (เลือก **Production** และ **Preview**):

   | ตัวแปร                 | ค่า                                 |
   | --------------------- | ---------------------------------- |
   | `DATABASE_URL`        | `libsql://…` จาก Turso             |
   | `DATABASE_AUTH_TOKEN` | token จาก `turso db tokens create` |
   | `JWT_SECRET`          | สุ่มใหม่ ≥ 32 bytes (ห้ามใช้ค่า dev)     |
   | `BUSINESS_TIMEZONE`   | `Asia/Bangkok` (ไม่ใส่ก็ได้)           |

   > สองตัวแรกต้องใช้ได้ตอน **build** ด้วย (ไม่ใช่แค่ runtime) เพราะ build เป็นคน
   > migrate + seed ฐานข้อมูล

8. **Deploy** แล้วรอ build เสร็จ

**ขั้นที่ 3 — เปิดให้คนนอกเข้าได้**

ถ้าเปิด URL แล้วเด้งไป `vercel.com/sso-api` แปลว่า **Deployment Protection** เปิดอยู่:

> Project → **Settings** → **Deployment Protection** → **Vercel Authentication** → **Disabled** → Save

จากนั้นเปิด `/health` ต้องได้ `database: up`, เปิด `/` ต้องเห็นหน้าเว็บ,
ล็อกอิน `admin@example.com` / `admin12345` แล้ว **เปลี่ยนรหัสผ่านทันที**

**ข้อจำกัดบน Vercel**

- **ไม่มี SQLite ไฟล์ถาวร** — ข้อมูลทั้งหมดอยู่ที่ Turso (ค่า `DATABASE_URL=file:…` จะถูกปฏิเสธตั้งแต่ตอน build)
- **migration + seed รันตอน build** (`vercel-build`) — แก้ `src/db/schema.ts` แล้ว push
  ระบบจะสร้าง migration ใหม่ (ถ้ารัน `npm run db:generate` มาแล้ว) และ apply ให้ตอน deploy ถัดไป
- **cron แจ้งเตือนในโปรเซสถูกปิด** (`ScheduleModule` ไม่ถูกโหลดบน Vercel) —
  คิวแจ้งเตือนยังดูได้ที่ `/admin/reminders` แต่จะไม่ถูกส่งอัตโนมัติ
  ถ้าต้องการเตือนจริงให้ใช้ Render/VPS/Fly (โปรเซสยาว) หรือเพิ่ม endpoint + Vercel Cron
  (Hobby ได้วันละครั้ง, Pro ถี่ขึ้น) หรือ external cron
- **cold start** — คำขอแรกหลังไม่มีคนใช้อาจช้า 1–3 วินาที (รวมเวลาเชื่อม Turso)
  ตั้ง region ของ function ให้ใกล้ฐานข้อมูล (Settings → Functions → Region)
- **Function bundle จำกัด 250 MB** — โปรเจกต์นี้ยังห่างจากเพดานมาก

**ถ้า deploy บน Vercel ไม่ผ่าน**

| อาการ                                                                                                                | สาเหตุ                                                                             | ทางแก้                                                                                             |
| -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| เปิดเว็บแล้ว `404: NOT_FOUND`                                                                                           | ยังไม่ deploy commit ล่าสุด / Root Directory หรือ Framework ผิด                         | Redeploy, ตั้ง Root `.` และ Framework เป็น NestJS                                                    |
| เด้งไป `vercel.com/sso-api`                                                                                           | Deployment Protection เปิด                                                         | Settings → Deployment Protection → Disabled                                                       |
| Build error `No entrypoint found in output directory "dist"`                                                         | Output Directory ตั้งเป็น `dist`                                                     | ลบให้เว้นว่าง แล้ว Redeploy                                                                           |
| `The pattern "src/main.ts" defined in 'functions' doesn't match any Serverless Functions inside the 'api' directory` | `vercel.json` เก่ามี block `functions` ชี้ `src/main.ts` (Vercel รับเฉพาะ `api/`)      | ใช้ `vercel.json` ล่าสุด (มี `functions["api/index.mjs"]`) แล้ว Redeploy                               |
| Runtime `ERR_REQUIRE_ESM: require() of ES Module .../@nestjs/common/...`                                             | ใช้ NestJS preset ซึ่งสร้าง wrapper แบบ CJS แต่โปรเจกต์เป็น ESM (NestJS 12 เป็น ESM-only) | ใช้โค้ดล่าสุด (handler ESM `api/index.mjs` + ไม่มี `framework: "nestjs"` ใน `vercel.json`) แล้ว Redeploy |
| Build error `Vercel builds must use a hosted database`                                                               | ตอน build ยังใช้ `DATABASE_URL=file:…`                                              | ตั้ง `DATABASE_URL=libsql://…` + `DATABASE_AUTH_TOKEN` ให้ scope Production/Preview                  |
| Build error `URL_INVALID` / ต่อ Turso ไม่ได้                                                                            | token ผิด/หมดอายุ หรือ URL พิมพ์ผิด                                                     | สร้าง token ใหม่ (`turso db tokens create …`) แล้ว Redeploy                                          |
| 500 / `FUNCTION_INVOCATION_FAILED`                                                                                   | env ไม่ครบ หรือต่อฐานข้อมูลไม่ได้                                                        | ดู **Runtime Logs** แล้วเช็ก env กับ Turso token                                                      |
| `Invalid environment variables: DATABASE_URL`                                                                        | ยังใช้ `file:…` บน Vercel                                                           | เปลี่ยนเป็น `libsql://…` + token                                                                     |
| `Invalid environment variables: JWT_SECRET`                                                                          | secret สั้นกว่า 32 bytes                                                             | สุ่มใหม่                                                                                             |
| ล็อกอิน `admin@example.com` ไม่ได้                                                                                       | build ไม่ได้ seed (env ไม่ครบตอน build)                                              | ดู Build log ว่ามี `Created admin …` / `Seed complete.` หรือรัน `node dist/db/seed.js` จากเครื่องชี้ Turso |
| แก้ env แล้วค่าไม่เปลี่ยน                                                                                                  | deployment เก่ายังใช้ค่าเดิม                                                           | กด Redeploy หลังแก้ env                                                                             |

### 3.3 Fly.io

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

### 3.4 VPS + Docker Compose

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

### 3.5 Turso (ฐานข้อมูล managed ใช้กับ free plan)

ถ้ายังไม่มี CLI (Windows ต้องมี WSL ก่อน — หรือสร้างฐานข้อมูลผ่านหน้าเว็บ
[turso.com](https://turso.com) แล้วกด **Create Token** เอา URL/token ได้เลย):

```powershell
wsl                                  # เข้า WSL
curl -sSfL https://get.tur.so/install.sh | bash
turso auth signup                    # หรือ turso auth login
```

สร้างฐานข้อมูลและเอา URL/token (ทำใน WSL หรือ macOS/Linux ก็ได้):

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

### 3.6 ทดสอบ Docker ในเครื่องก่อน deploy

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

| อาการ                                    | สาเหตุ/แก้                                                                                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| ข้อมูลหายทุกครั้งที่ deploy                     | ไม่มี disk/volume หรือใช้ free plan ที่ disk เป็นของชั่วคราว → ผูก disk ที่ `/app/data` หรือย้ายไป Turso                                                        |
| deploy แล้ว 502 / connection refused      | แอปไม่ได้ฟัง `PORT` ที่ platform ให้ — อย่า hardcode 3000 ใน platform ที่ส่ง `PORT` มา (Docker ภายในยังใช้ 3000)                                              |
| `/health` ไม่ผ่าน แต่เว็บเปิดได้               | ตรวจสิทธิ์เขียนโฟลเดอร์ `data` — image นี้มี `docker-entrypoint.sh` ที่ chown `/app/data` แล้วลดสิทธิ์เป็น user `node` ให้เอง ถ้าแก้ Dockerfile เองอย่าลบ entrypoint |
| เปิดเว็บได้แต่ล็อกอิน `admin@example.com` ไม่ได้ | ยังไม่ได้ seed (hook อาจไม่ทำงานบน plan ฟรี) → รัน `node dist/db/seed.js` ใน Render Shell (plan เสียเงิน) หรือรันจากเครื่องชี้ไป Turso ตามหัวข้อ 3.5              |
| เปิด URL แล้ว `Not Found`                  | service ยัง deploy ไม่สำเร็จ หรือ free instance ถูก suspend → ดู Events/Logs แล้ว redeploy                                                               |
| ต้องรัน migration เองไหม                   | ไม่ต้อง — รันอัตโนมัติตอนบูต (Render/Fly/VPS/Docker) หรือตอน build บน Vercel (`vercel-build` ซึ่ง migrate + seed ให้)                                        |
| ล็อกอินเก่าใช้ไม่ได้หลัง deploy                 | `JWT_SECRET` เปลี่ยน (ปกติ) — ผู้ใช้ล็อกอินใหม่ หรือคง secret เดิมไว้                                                                                         |
| โดน 429 บ่อย                              | rate limit 240/นาที/IP และ sign-in 10/นาที — เช็กว่าอยู่หลัง proxy ที่ส่ง `X-Forwarded-For` จริง                                                             |
| หน้าเว็บโหลดแต่สไตล์/สคริปต์หาย                | static ต้องถูกคัดลอกเข้า image (`public/`) — Dockerfile จัดการให้แล้ว ถ้า deploy แบบอื่นให้รัน `npm run build` แล้วรันจากโฟลเดอร์โปรเจกต์                         |
