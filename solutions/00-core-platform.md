# 00 – Core Platform: Hướng dẫn Migrate hạ tầng & dựng lõi Node.js + Hono

> Tài liệu con của [Solution.md](../Solution.md) · Nền tảng dùng chung cho: [03-quan-ly-admin-gv-lop-hs.md](./03-quan-ly-admin-gv-lop-hs.md), [06-email-thong-bao.md](./06-email-thong-bao.md), [07-luu-tru-tai-lieu-google-drive.md](./07-luu-tru-tai-lieu-google-drive.md)

## 1. Mục tiêu & Phạm vi

Tài liệu này hướng dẫn **migrate từ source web tĩnh hiện tại** sang nền tảng **Vercel + Node.js / Hono (TypeScript) + Neon PostgreSQL + Google OAuth + Gmail SMTP Free + Google Drive** để sẵn sàng triển khai toàn bộ 3 solution cần hạ tầng ngoài (**03, 06, 07**). Sau khi xong bước 00 này, 4 solution còn lại (**01, 02, 04, 05**) chỉ cần code nghiệp vụ trên đúng khung sẵn có.

| Solution phụ thuộc                                                           | Thành phần platform được dựng ở tài liệu này                                                                                                     |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| [03-quan-ly-admin-gv-lop-hs.md](./03-quan-ly-admin-gv-lop-hs.md)             | Vercel Node.js API (**Hono**), **Neon PostgreSQL** _(Vercel Marketplace)_, **Google OAuth**, JWT Cookie + phân quyền `admin`/`teacher`/`student` |
| [06-email-thong-bao.md](./06-email-thong-bao.md)                             | **Gmail SMTP Free** (`server/mailer.ts` dùng `nodemailer` + ghi `email_logs`), **Upstash QStash** _(Vercel Marketplace)_ gọi 6 mốc giờ VN        |
| [07-luu-tru-tai-lieu-google-drive.md](./07-luu-tru-tai-lieu-google-drive.md) | Thư mục **Google Drive** chia sẻ public, dọn `bai_giang/` (185 MB) khỏi repo, cấu hình **Claude Code Plugin/MCP**                                |

### Stack ưu tiên hệ sinh thái Vercel (100% Free tier)

| Thành phần             | Dịch vụ ưu tiên                                           | Gói miễn phí                            | Lý do chọn / Lưu ý                                                                                                                  |
| ---------------------- | --------------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **Web + Backend API**  | **Vercel Native** (Static + Node.js / **Hono**)           | Hobby Free (100 GB băng thông/tháng)    | Chung 1 ngôn ngữ JS/TS với frontend, cold-start nhanh, 1 nơi deploy duy nhất                                                        |
| **PostgreSQL**         | **Neon** _(cài 1-click qua Vercel Storage / Marketplace)_ | Free tier (0,5 GB DB, region Singapore) | Tự động bơm `DATABASE_URL` & `DATABASE_URL_UNPOOLED`; driver `@neondatabase/serverless` gốc của Neon                                |
| **Email**              | **Gmail SMTP Free** _(App Password + `nodemailer`)_       | Free (**500 mail/ngày**, ~15.000/tháng) | Không cần mua domain riêng; **nên dùng 1 Gmail riêng chuyên gửi thông báo**                                                         |
| **Cron 6 mốc giờ VN**  | **Upstash QStash** _(cài 1-click qua Vercel Marketplace)_ | Free (500 msg/ngày)                     | Vượt giới hạn 1 cron/ngày của Vercel Hobby, hỗ trợ thẳng `CRON_TZ=Asia/Ho_Chi_Minh`, tự retry & không tự tắt sau 60 ngày            |
| **Đăng nhập Google**   | **Google Identity Services** (`google-auth-library`)      | Miễn phí không giới hạn                 | Chỉ cần `GOOGLE_CLIENT_ID`, tránh thêm dịch vụ trung gian như Clerk/Auth0                                                           |
| **File PPTX (185 MB)** | **Google Drive** _(theo Solution 07)_                     | Free (15 GB / Drive chung)              | **Không dùng Vercel Blob Free** cho 1.000 HS vì dễ cạn băng thông tải của gói Hobby; Vercel Blob chỉ phù hợp nếu quy mô nhỏ 1–2 lớp |

---

## 2. Cấu trúc thư mục sau khi migrate

Source hiện tại chỉ là web tĩnh HTML/CSS/JS. Sau khi migrate, toàn bộ tệp web tĩnh được dời vào `public/`, và bổ sung thư mục backend **Node.js + Hono** chạy chung 1 repo trên Vercel:

```text
vatli11/
├── api/
│   └── index.ts                  # Entry point duy nhất cho Vercel Node.js Serverless (handle(app))
├── server/                       # Core Backend Hono (TypeScript / ESM)
│   ├── app.ts                    # Khởi tạo Hono, /api/health, /api/auth/*, /api/cron/teacher-digest
│   ├── dev.ts                    # Chạy server local (npm run dev)
│   ├── config.ts                 # Validate biến môi trường bằng zod
│   ├── db.ts                     # Kết nối Neon Serverless PostgreSQL (@neondatabase/serverless)
│   ├── auth.ts                   # Xác thực Google ID Token, JWT HttpOnly Cookie, RBAC middleware
│   ├── mailer.ts                 # Core gửi email qua Gmail SMTP Free (nodemailer) + ghi email_logs
│   └── routers/                  # (Để gắn các router nghiệp vụ cho solution 01, 02, 03, 04, 05)
├── migrations/
│   └── 001_init.sql              # DDL 8 bảng động lấy từ Mục 5.2 của Solution.md
├── server-data/                  # Chỉ server đọc (KHÔNG nằm trong public/)
│   ├── chapters/                 # ch1.json .. cd3.json
│   └── tests/                    # ch1-tests.json .. cd3-tests.json (chứa answerKey)
├── public/                       # Tài nguyên tĩnh phục vụ cho trình duyệt
│   ├── index.html                # Di chuyển từ root
│   ├── manifest.webmanifest      # Di chuyển từ root
│   ├── sw.js                     # Di chuyển từ root (CẦN SỬA - xem cảnh báo bên dưới)
│   ├── css/                      # Di chuyển từ root
│   ├── js/                       # Di chuyển từ root (bỏ firebase-config.js, auth.js cũ)
│   ├── images/                   # Di chuyển từ root
│   ├── icons/                    # Di chuyển từ root
│   └── docs/                     # 15 PDF (7 MB) - tạm giữ ở đây hoặc chuyển sang Drive
├── .env.example                  # Mẫu biến môi trường (commit lên Git; KHÔNG commit .env)
├── package.json                  # Dependencies & scripts cho Node.js + Hono
├── tsconfig.json                 # Cấu hình TypeScript
└── vercel.json                   # Định tuyến /api/* -> api/index.ts, static -> public/
```

> **Lưu ý về `api/index.ts` và `server/`:** Vercel tự động biến **mỗi file** trong `api/` thành 1 Serverless Function (gói Hobby giới hạn tối đa 12 functions). Do đó chỉ giữ **1 file entry `api/index.ts`**, còn toàn bộ logic backend đặt trong `server/`.

> **Đã tách khỏi repo:** thư mục `bai_giang/` (25 file `.pptx` = **185 MB**) được chuyển lên Google Drive (Mục 3.3) trước khi deploy lên Vercel.

### 2 điểm bắt buộc phải sửa ngay khi migrate từ source cũ

1. **Sửa `public/sw.js` (tránh cache nhầm API và lỗi đăng nhập):**
   - Trong sự kiện `fetch`, kiểm tra sớm: nếu `u.pathname` bắt đầu bằng `/api/` thì bỏ qua (`return`) ngay lập tức để request luôn đi thẳng lên Hono API (tuyệt đối không lưu cache và không fallback về `index.html`).
   - Xóa `js/auth.js` và `js/firebase-config.js` khỏi mảng `CORE` (vì không còn dùng Firebase Auth ở frontend cho phần học/thi).
   - Tăng `VER` (ví dụ `'vl11-v12'`) để máy học sinh tải bản mới.
2. **Xóa `bai_giang/` khỏi repo & gỡ đoạn nhúng `js/auth.js` cũ trong `public/index.html`:**
   - Gỡ dòng nạp `js/auth.js` cũ ở cuối `index.html`, thay bằng logic gọi `/api/auth/google` và `/api/auth/me`.
   - Kiểm tra giữ nguyên `js/thi.js` (Đấu trường) không bị ảnh hưởng vì đang ngoài phạm vi nâng cấp đợt này.

---

## 3. Cấu hình dịch vụ nền tảng (cho 03, 06, 07)

### 3.1. Cho Solution 03: Neon PostgreSQL (Vercel Marketplace) + Google OAuth

1. **Cài PostgreSQL ngay trong Vercel (1-click, không cần rời Dashboard):**
   - Import repo GitHub vào Vercel trước tại [Vercel – New Project](https://vercel.com/new).
   - Vào **Vercel Dashboard → Project → Storage → Browse Marketplace** (hoặc mở thẳng [Vercel Marketplace – Neon](https://vercel.com/marketplace/neon)) → chọn **Free plan**, region **Singapore (`ap-southeast-1`)**.
   - Vercel tự động kết nối và bơm sẵn các biến môi trường vào Project:
     - `DATABASE_URL`: chuỗi **pooled** để Hono API dùng khi chạy production.
     - `DATABASE_URL_UNPOOLED`: chuỗi **kết nối trực tiếp** dùng khi chạy migration (`psql "$DATABASE_URL_UNPOOLED" -f migrations/001_init.sql`).
3. **Tạo Google OAuth 2.0 Web Client ([Google Cloud Console](https://console.cloud.google.com/)):**
   - Vào [OAuth consent screen](https://console.cloud.google.com/apis/credentials/consent): cấu hình tên app (_Học Vật lí 11_), email hỗ trợ, chọn External, thêm quyền `openid`, `email`, `profile` và publish app (tránh chỉ cho tối đa 100 test users).
   - Vào [Credentials](https://console.cloud.google.com/apis/credentials) → **Create Credentials → OAuth client ID → Web application**:
     - **Authorized JavaScript origins:** `http://localhost:3000` (dev) và `https://<ten-app>.vercel.app` (hoặc domain riêng).
     - Copy **Client ID** đưa vào biến môi trường `GOOGLE_CLIENT_ID` trên Vercel (dùng Google Identity Services nút _Sign in with Google_ trả `id_token` cho backend xác thực — không cần quản lý `CLIENT_SECRET` hay callback redirect phức tạp).
5. **Bổ sung các biến môi trường còn lại** (xem Mục 4) tại [Vercel Dashboard](https://vercel.com/dashboard) → **Project Settings → Environment Variables** và redeploy.

### 3.2. Cho Solution 06: Gmail SMTP Free + Upstash QStash (Vercel Marketplace)

1. **Cấu hình Gmail SMTP Free (500 email/ngày, không cần mua domain riêng):**
   - Tạo **1 tài khoản Gmail riêng** tại [Google Account Signup](https://accounts.google.com/signup) chuyên dùng để gửi thông báo cho hệ thống (VD: `vatli11.thongbao@gmail.com`) — **không dùng Gmail cá nhân** của giáo viên để tránh ảnh hưởng nếu bị tạm giới hạn gửi.
   - Bật **Xác minh 2 bước (2-Step Verification)** tại [Google Account Security](https://myaccount.google.com/security).
   - Tạo **Mật khẩu ứng dụng (App Password)** 16 ký tự tại [Google App Passwords](https://myaccount.google.com/apppasswords) (đặt tên: _VatLi11 Mailer_).
   - Khai báo `SMTP_USER`, `SMTP_APP_PASSWORD` (mã 16 ký tự viết liền không dấu cách) và `MAIL_FROM` (VD: `Vật lí 11 <vatli11.thongbao@gmail.com>`) trên Vercel Environment Variables.
   - _Lưu ý chống chặn gửi hàng loạt:_ Không gửi dồn dập quá nhiều email trong vài giây; nên giới hạn chỉ gửi email học sinh ở các sự kiện quan trọng hoặc để cron tổng hợp giáo viên gom thành 1 email duy nhất.
2. **Cấu hình Cron 6 mốc giờ Việt Nam (`0, 6, 12, 15, 18, 21h` UTC+7) bằng Upstash QStash:**
   - Cài **QStash** từ **Vercel Dashboard → Storage / Marketplace** (hoặc mở thẳng [Vercel Marketplace – Upstash](https://vercel.com/marketplace/upstash), Free: 500 messages/ngày).
   - Tạo **Schedule** mới trên [Upstash QStash Console](https://console.upstash.com/qstash):
     - **Destination URL:** `https://<ten-app>.vercel.app/api/cron/teacher-digest`
     - **Method:** `POST`
     - **Schedule (hỗ trợ múi giờ trực tiếp):** `CRON_TZ=Asia/Ho_Chi_Minh 0 0,6,12,15,18,21 * * *`
     - **Header:** `Authorization: Bearer <CRON_SECRET>` _(xem **Key #4 & #6** bên dưới)_

### 3.3. Cho Solution 07: Google Drive + Claude Code Plugin/MCP

1. **Chuẩn bị thư mục [Google Drive](https://drive.google.com) chung** (nên dùng tài khoản của tổ bộ môn / trường thay vì cá nhân):
   - `VatLi11_TaiLieu/bai_giang_pptx/` (chứa 25 file `.pptx`, 185 MB)
   - `VatLi11_TaiLieu/docs_pdf/` _(nếu quyết định chuyển cả 15 file `.pdf`, 7 MB)_
1. **Thiết lập chia sẻ public:** Đặt quyền thư mục/file là **Anyone with the link → Viewer** (chỉ xem/tải, không cho sửa).
1. **Cài Plugin / MCP Google Drive cho Claude Code:**
   - Bật [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) trên Google Cloud Console, cài MCP Server kết nối Google Drive (có hỗ trợ upload file & set permission public) và xác thực OAuth vào đúng tài khoản Drive môn Vật lí 11.
   - Quy trình làm việc mẫu mỗi khi giáo viên có tài liệu mới:
     > _"Upload file `Chuong1_Bai1_song_ngu.pptx` lên thư mục `VatLi11_TaiLieu/bai_giang_pptx` trên Google Drive, bật chia sẻ Anyone with the link (Viewer), sau đó lấy URL và cập nhật vào trường `slidesUrl` của bài `1.1` trong `server-data/chapters/ch1.json`."_
1. **Dọn repo:** Xóa thư mục `bai_giang/` khỏi repo sau khi toàn bộ 25 link đã được kiểm tra tải được trên Google Drive.

---

## 4. Danh sách KEY & Hướng dẫn đăng ký từng dịch vụ

### 4.1. Bảng tổng hợp toàn bộ KEY / Biến môi trường cần chuẩn bị

| Nhóm dịch vụ         | Tên KEY / Biến                                                          | Bắt buộc                                    | Nơi lưu                                        | Nguồn lấy                                                                                                                                                                                               |
| -------------------- | ----------------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Neon PostgreSQL**  | `DATABASE_URL`                                                          | Có                                          | Vercel + `.env`                                | **Tự động bơm** khi cài [Neon trên Vercel Marketplace](https://vercel.com/marketplace/neon)                                                                                                             |
| **Neon PostgreSQL**  | `DATABASE_URL_UNPOOLED`                                                 | Có _(chạy migration)_                       | Vercel + `.env`                                | **Tự động bơm** khi cài [Neon trên Vercel Marketplace](https://vercel.com/marketplace/neon)                                                                                                             |
| **Google OAuth**     | `GOOGLE_CLIENT_ID`                                                      | Có                                          | Vercel + `.env` + UI                           | [Google Cloud Credentials](https://console.cloud.google.com/apis/credentials) (OAuth 2.0 Web Client)                                                                                                    |
| **Gmail SMTP Free**  | `SMTP_USER`                                                             | Có                                          | Vercel + `.env`                                | Địa chỉ Gmail phụ chuyên gửi thông báo ([tạo tài khoản](https://accounts.google.com/signup))                                                                                                            |
| **Gmail SMTP Free**  | `SMTP_APP_PASSWORD`                                                     | Có                                          | Vercel + `.env`                                | Mật khẩu ứng dụng 16 ký tự tại [Google App Passwords](https://myaccount.google.com/apppasswords)                                                                                                        |
| **Gmail SMTP Free**  | `SMTP_HOST` / `SMTP_PORT`                                               | Tùy chọn                                    | Vercel + `.env`                                | Mặc định `smtp.gmail.com` / `465`                                                                                                                                                                       |
| **Gmail SMTP Free**  | `MAIL_FROM`                                                             | Có                                          | Vercel + `.env`                                | VD: `Vật lí 11 <vatli11.thongbao@gmail.com>`                                                                                                                                                            |
| **Upstash QStash**   | `CRON_SECRET`                                                           | Có                                          | Vercel + `.env` + Header Schedule              | **`[Tự tạo]`** tại [generate-secret.vercel.app/32](https://generate-secret.vercel.app/32) (xem **Key #6**); dán **cùng 1 chuỗi** vào cả Vercel lẫn [Upstash QStash](https://console.upstash.com/qstash) |
| **Upstash QStash**   | `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | Tùy chọn                                    | Vercel                                         | Tự động bơm khi cài [Upstash trên Vercel Marketplace](https://vercel.com/marketplace/upstash) (chỉ dùng nếu muốn xác thực chữ ký riêng của QStash thay cho `CRON_SECRET`)                               |
| **Google Drive MCP** | `client_secret_*.json` _(hoặc OAuth token của plugin)_                  | Tùy chọn _(chỉ dùng local cho Claude Code)_ | **CHỈ máy local** (KHÔNG đưa lên Vercel / Git) | Bật [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) → [Credentials](https://console.cloud.google.com/apis/credentials) (OAuth Desktop App)                       |
| **Nội bộ hệ thống**  | `JWT_SECRET`                                                            | Có                                          | Vercel + `.env`                                | **`[Tự tạo]`** tại [generate-secret.vercel.app/32](https://generate-secret.vercel.app/32) (xem **Key #6**)                                                                                              |
| **Nội bộ hệ thống**  | `ADMIN_EMAILS`                                                          | Có                                          | Vercel + `.env`                                | **`[Tự điền]`** Danh sách Gmail admin (ngăn cách dấu phẩy)                                                                                                                                              |
| **Nội bộ hệ thống**  | `APP_BASE_URL`                                                          | Có                                          | Vercel + `.env`                                | **`[Tự điền]`** `https://<ten-app>.vercel.app` (local: `http://localhost:3000`)                                                                                                                         |
| **Nội bộ hệ thống**  | `NODE_ENV`                                                              | Tùy chọn                                    | Vercel + `.env`                                | **`[Tự điền]`** `development` (local) / `production` (Vercel)                                                                                                                                           |

> **Quy tắc bảo mật:** Thêm `.env`, `node_modules/` và mọi file `*credentials*.json` / `client_secret_*.json` vào `.gitignore`. Tuyệt đối không commit khóa bí mật lên Git.

---

### 4.2. Hướng dẫn đăng ký & lấy từng KEY (từng bước)

#### Key #1 — Neon PostgreSQL (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`)

3. Đăng nhập [Vercel – New Project](https://vercel.com/new) → import repo GitHub của dự án.
4. Mở **Project → Storage → Browse Marketplace** (hoặc mở thẳng [Vercel Marketplace – Neon](https://vercel.com/marketplace/neon)) → tìm **Neon (Serverless Postgres)** → bấm **Install**.
5. Chọn **Free Plan**, region **Singapore (`ap-southeast-1`)** (gần Việt Nam nhất).
7. Kết nối database vừa tạo với Project → Vercel sẽ **tự động tạo sẵn** `DATABASE_URL` (pooled) và `DATABASE_URL_UNPOOLED` (trực tiếp) trong _Project Settings → Environment Variables_ (bạn **không cần tự thêm tay** trên Vercel; nếu đã deploy trước khi cài Neon thì bấm **Redeploy** 1 lần để nhận biến). Bạn có thể quản lý bảng và chạy SQL trực tiếp tại [Neon Console](https://console.neon.tech).
8. Khi chạy local trên máy, dùng Vercel CLI kéo toàn bộ biến môi trường về `.env`:
   ```bash
   npx vercel link
   npx vercel env pull .env
   ```

#### Key #2 — Google OAuth (`GOOGLE_CLIENT_ID`)

3. Truy cập [Google Cloud Console](https://console.cloud.google.com/) → tạo Project mới (VD: `vatli11-app`).
4. Vào [OAuth consent screen](https://console.cloud.google.com/apis/credentials/consent) (hoặc _Google Auth Platform → Branding / Audience_):
   - Chọn **User Type: External**.
   - Điền **App name** (_Học Vật lí 11_), **User support email**, **Developer contact email**.
   - Thêm Scopes: `openid`, `email`, `profile`.
   - Quan trọng: bấm **Publish App** (nếu để _Testing_, chỉ tối đa 100 email test mới đăng nhập được).
6. Vào [Credentials](https://console.cloud.google.com/apis/credentials) → **Create Credentials → OAuth client ID**:
   - **Application type:** `Web application`.
   - **Authorized JavaScript origins:** thêm cả local và production:
     - `http://localhost:3000`
     - `https://<ten-app>.vercel.app` _(và domain riêng nếu có)_
   - _(Không cần điền Authorized redirect URIs vì dùng Google Identity Services trả `id_token` trực tiếp)._
7. Bấm **Create** → copy **Client ID** (có dạng `xxxxxxxxxxxx-xxxxxxxxxxxxxxxx.apps.googleusercontent.com`) dán vào biến `GOOGLE_CLIENT_ID` trên Vercel và `.env`.

#### Key #3 — Gmail SMTP Free (`SMTP_USER`, `SMTP_APP_PASSWORD`, `MAIL_FROM`)

4. Tạo **1 tài khoản Gmail phụ riêng** tại [Google Account Signup](https://accounts.google.com/signup) chỉ để gửi thông báo (VD: `vatli11.thongbao@gmail.com`) — không dùng Gmail cá nhân của giáo viên.
5. Đăng nhập tài khoản Gmail đó → mở [Google Account Security](https://myaccount.google.com/security) → bật **Xác minh 2 bước (2-Step Verification)**.
6. Mở trực tiếp [Google App Passwords](https://myaccount.google.com/apppasswords):
   - Đặt tên ứng dụng: `VatLi11 Mailer` → bấm **Create**.
   - Google cấp mật khẩu ứng dụng **16 ký tự** (dạng `xxxx xxxx xxxx xxxx`). **Copy ngay vì chỉ hiện 1 lần.**
7. Bỏ toàn bộ dấu cách giữa 16 ký tự → dán vào `SMTP_APP_PASSWORD`.
8. Đặt `SMTP_USER` = `vatli11.thongbao@gmail.com` và `MAIL_FROM` = `Vật lí 11 <vatli11.thongbao@gmail.com>`.

#### Key #4 — Upstash QStash (lịch chạy 6 mốc giờ VN, dùng `CRON_SECRET` `[Tự tạo]`)

4. **Không lấy `CRON_SECRET` từ Upstash:** hãy tự tạo 1 chuỗi mật khẩu ngẫu nhiên tại [generate-secret.vercel.app/32](https://generate-secret.vercel.app/32) (theo hướng dẫn ở **Key #6** bên dưới) và lưu vào biến `CRON_SECRET` trên Vercel (và `.env` local).
5. Trong **Vercel Dashboard → Project → Storage / Marketplace** (hoặc mở thẳng [Vercel Marketplace – Upstash](https://vercel.com/marketplace/upstash)), tìm **Upstash** → cài **QStash** (Free: 500 messages/ngày).
6. Bấm **Open in Upstash** (hoặc truy cập thẳng [Upstash QStash Console](https://console.upstash.com/qstash)) → vào mục **Schedules → Create Schedule**:
   - **Destination:** `https://<ten-app>.vercel.app/api/cron/teacher-digest`
   - **Method:** `POST`
   - **Cron expression:** `CRON_TZ=Asia/Ho_Chi_Minh 0 0,6,12,15,18,21 * * *`
   - **Forward headers:** thêm header `Authorization` với giá trị `Bearer <CRON_SECRET>` _(phải dán **trùng khớp tuyệt đối** với `CRON_SECRET` đã đặt ở Vercel)_.

#### Key #5 — Google Drive cho Claude Code MCP _(chỉ cấu hình trên máy giáo viên)_

4. Trong cùng Project Google Cloud Console ở Key #2, mở [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) → bấm **Enable**.
5. Nếu plugin/MCP yêu cầu file credentials riêng: vào [Credentials](https://console.cloud.google.com/apis/credentials) → **Create Credentials → OAuth client ID → Desktop app** → bấm **Download JSON** (`client_secret_*.json`).
6. Cung cấp đường dẫn file JSON này cho cấu hình MCP Google Drive của Claude Code trên máy local rồi đăng nhập OAuth vào **tài khoản [Google Drive](https://drive.google.com) chung** của môn Vật lí 11.
7. **Không upload** file JSON này lên Git hay Vercel (chỉ dùng lúc giáo viên nhờ Claude upload `.pptx`/`.pdf` lên Drive).

#### Key #6 — Các khóa `[Tự tạo]` (KHÔNG đăng ký từ dịch vụ ngoài): `JWT_SECRET`, `CRON_SECRET`

Hai khóa này là **mật khẩu nội bộ do bạn tự sinh ngẫu nhiên** (mỗi khóa ≥ 32 ký tự; dùng chuỗi hex 64 ký tự cho an toàn):

- **`JWT_SECRET`:** dùng để ký & kiểm tra cookie phiên đăng nhập (`vl11_session`). Chỉ cần lưu ở **Vercel + `.env` local**. _(Lưu ý: nếu đổi khóa này, toàn bộ người dùng đang đăng nhập sẽ phải đăng nhập lại.)_
- **`CRON_SECRET`:** dùng làm "mật khẩu cửa riêng" cho endpoint `/api/cron/teacher-digest` để tránh người lạ gọi bừa làm spam email giáo viên. **Phải dán giống hệt nhau ở 2 nơi:** (1) Vercel Env Vars (+ `.env` local) và (2) header `Authorization: Bearer <CRON_SECRET>` trên Upstash QStash.

**Cách tự tạo (lấy 2 chuỗi KHÁC NHAU — không dùng chung):**

1. Mở [https://generate-secret.vercel.app/32](https://generate-secret.vercel.app/32) (công cụ chính chủ của Vercel) → copy chuỗi hiện ra dán vào `JWT_SECRET`.
1. Bấm tải lại trang (**F5 / Cmd+R**) để sinh chuỗi mới → copy dán vào `CRON_SECRET`.
1. _(Mẹo an toàn thêm)_: có thể tự đổi tay ngẫu nhiên 4–5 ký tự trong mỗi chuỗi sau khi copy.

**Các biến `[Tự điền]` còn lại:**

- **`ADMIN_EMAILS`:** ghi địa chỉ Google Account của Admin (nhiều email ngăn cách bằng dấu phẩy, không dấu cách thừa; VD: `admin1@gmail.com,admin2@gmail.com`).
- **`APP_BASE_URL`:** URL gốc của trang web (`http://localhost:3000` khi chạy local; `https://<ten-app>.vercel.app` khi deploy Vercel).
- **`NODE_ENV`:** `development` trên `.env` local (cho phép cookie qua HTTP); `production` trên Vercel (bắt buộc cookie qua HTTPS).

---

### 4.3. Ví dụ định dạng từng KEY & Mẫu file `.env.example`

> **Lưu ý:** Toàn bộ giá trị dưới đây chỉ là **dữ liệu giả minh họa đúng định dạng** — bạn phải thay bằng giá trị thật vừa tạo/đăng ký của mình.

| Tên KEY                        | Giá trị mẫu (minh họa đúng định dạng)                                                                                       | Nhận biết đúng định dạng                                                                    |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                 | `postgresql://neondb_owner:npg_AbCdEf123456@ep-cool-hill-a1b2c3-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require` | Có chữ **`-pooler`** trong hostname _(Vercel tự tạo)_                                       |
| `DATABASE_URL_UNPOOLED`        | `postgresql://neondb_owner:npg_AbCdEf123456@ep-cool-hill-a1b2c3.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`        | Giống trên nhưng **không có `-pooler`** _(Vercel tự tạo)_                                   |
| `GOOGLE_CLIENT_ID`             | `482910384712-k8j2h9g7f6d5s4a3q2w1e0r9t8y7u6i5.apps.googleusercontent.com`                                                  | Luôn kết thúc bằng `.apps.googleusercontent.com`                                            |
| `SMTP_HOST`                    | `smtp.gmail.com`                                                                                                            | Giữ nguyên                                                                                  |
| `SMTP_PORT`                    | `465`                                                                                                                       | Giữ nguyên (SSL)                                                                            |
| `SMTP_USER`                    | `vatli11.thongbao@gmail.com`                                                                                                | Địa chỉ Gmail phụ chuyên gửi thông báo                                                      |
| `SMTP_APP_PASSWORD`            | `abcdwxyzmnopqrsu`                                                                                                          | Đúng **16 chữ cái viết liền** _(Google hiện dạng `abcd wxyz mnop qrsu` → nhớ xóa dấu cách)_ |
| `MAIL_FROM`                    | `Vật lí 11 <vatli11.thongbao@gmail.com>`                                                                                    | `Tên hiển thị <email trùng SMTP_USER>` _(trong `.env` bọc trong dấu `"..."`)_               |
| `JWT_SECRET`                   | `K7x9mP2vQ8nL4rT6wZ1yB5cF0jH3dS9aE2uV8kM4pN0=`                                                                              | Chuỗi base64 ~44 ký tự lấy từ `generate-secret.vercel.app/32`                               |
| `CRON_SECRET`                  | `R3p8vW1nK6xM9tY4bQ2zL7cD5hJ0fS8eA1uG6kN3qX9=`                                                                              | F5 lấy **chuỗi khác `JWT_SECRET`**                                                          |
| Header trên **Upstash QStash** | Key: `Authorization` / Value: `Bearer R3p8vW1nK6xM9tY4bQ2zL7cD5hJ0fS8eA1uG6kN3qX9=`                                         | Phải có chữ **`Bearer `** (có 1 dấu cách) rồi tới đúng `CRON_SECRET`                        |
| `ADMIN_EMAILS`                 | `phungnhatanh@gmail.com` _(nhiều người: `a@gmail.com,b@gmail.com`)_                                                         | Chữ thường, ngăn cách dấu phẩy                                                              |
| `APP_BASE_URL`                 | Local: `http://localhost:3000` / Vercel: `https://vatli11.vercel.app`                                                       | **Không có dấu `/` ở cuối**                                                                 |
| `NODE_ENV`                     | Local: `development` / Vercel: `production`                                                                                 | `development` cho HTTP local; `production` bắt buộc HTTPS                                   |

_(Riêng file Google Drive MCP cho máy local của giáo viên có tên dạng `client_secret_482910384712-xxxx.apps.googleusercontent.com.json`, không đưa lên Vercel.)_

```dotenv
# === Tự động bơm khi cài Neon trên Vercel Marketplace (pull về local bằng `vercel env pull .env`) ===
DATABASE_URL=postgresql://neondb_owner:npg_AbCdEf123456@ep-cool-hill-a1b2c3-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
DATABASE_URL_UNPOOLED=postgresql://neondb_owner:npg_AbCdEf123456@ep-cool-hill-a1b2c3.ap-southeast-1.aws.neon.tech/neondb?sslmode=require

# === Google OAuth (Web Client ID từ Google Cloud Console) ===
GOOGLE_CLIENT_ID=482910384712-k8j2h9g7f6d5s4a3q2w1e0r9t8y7u6i5.apps.googleusercontent.com

# === Gmail SMTP Free (dùng Gmail phụ + App Password 16 ký tự viết liền) ===
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=vatli11.thongbao@gmail.com
SMTP_APP_PASSWORD=abcdwxyzmnopqrsu
MAIL_FROM="Vật lí 11 <vatli11.thongbao@gmail.com>"

# === [Tự tạo] KHÔNG lấy từ dịch vụ ngoài — mở https://generate-secret.vercel.app/32 (F5 lấy 2 chuỗi KHÁC NHAU) ===
JWT_SECRET=K7x9mP2vQ8nL4rT6wZ1yB5cF0jH3dS9aE2uV8kM4pN0=
CRON_SECRET=R3p8vW1nK6xM9tY4bQ2zL7cD5hJ0fS8eA1uG6kN3qX9=

# === [Tự điền] Cấu hình ứng dụng ===
ADMIN_EMAILS=phungnhatanh@gmail.com
APP_BASE_URL=http://localhost:3000
NODE_ENV=development
```

---

## 5. Đặc tả chi tiết để AI triển khai Core Node.js + Hono

> Phần này **không dán sẵn mã nguồn** mà đặc tả đầy đủ cấu trúc tệp, thư viện, hợp đồng hàm, logic nghiệp vụ và bẫy kỹ thuật Vercel Serverless để AI coding agent (Claude Code, Cursor, Antigravity…) triển khai chính xác.

### 5.1. Cấu hình dự án & Entry point Vercel

- **`package.json`:**
  - Đặt `"type": "module"` (ESM).
  - **Scripts:** `dev` chạy `tsx watch server/dev.ts`; `typecheck` chạy `tsc --noEmit`.
  - **Dependencies:** `hono`, `@hono/node-server`, `@neondatabase/serverless`, `google-auth-library`, `nodemailer`, `zod`.
  - **DevDependencies:** `tsx`, `typescript`, `@types/node`, `@types/nodemailer`, `dotenv`.
- **`tsconfig.json`:**
  - Target `ES2022`, module `ESNext`, `moduleResolution: "bundler"`, bật `strict: true`, `esModuleInterop: true`, `skipLibCheck: true`, `noEmit: true`; `include: ["api", "server"]`.
- **`vercel.json`:**
  - `outputDirectory`: `"public"`.
  - `rewrites`: chuyển mọi request `/api/(.*)` về `/api/index.ts`.
  - `functions["api/index.ts"]`: đặt `maxDuration: 30` và `includeFiles: "server-data/**"` (đảm bảo bundle hàm serverless mang theo dữ liệu JSON phía server nhưng **không** lộ ra `public/`).
- **`api/index.ts` (Entry point duy nhất):**
  - Import `app` từ `../server/app.js` (giữ đuôi `.js` chuẩn ESM TypeScript) và export default qua `handle(app)` của `@hono/node-server/vercel`.
  - **Ràng buộc bắt buộc:** dùng **Node.js runtime** (tuyệt đối **không** bật `runtime: 'edge'`) vì `nodemailer` cần socket TCP để kết nối Gmail SMTP port 465.

### 5.2. Đặc tả chi tiết từng module trong `server/`

1. **`server/config.ts` — Đọc & kiểm tra biến môi trường:**
   - Dùng `zod` validate `process.env` ngay khi khởi động (_fail-fast_ nếu thiếu biến bắt buộc).
   - Bắt buộc không rỗng: `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `SMTP_USER` (đúng định dạng email), `SMTP_APP_PASSWORD`, `MAIL_FROM`.
   - Kiểm tra độ dài tối thiểu: `JWT_SECRET` ≥ 32 ký tự, `CRON_SECRET` ≥ 16 ký tự.
   - Giá trị mặc định: `SMTP_HOST = 'smtp.gmail.com'`, `SMTP_PORT = 465` (ép kiểu số nguyên), `APP_BASE_URL = 'http://localhost:3000'`, `NODE_ENV = 'production'`.
   - Export thêm `adminEmailSet` (tách `ADMIN_EMAILS` theo dấu phẩy, trim, lowercase thành `Set<string>`) và `isProd` (`NODE_ENV === 'production'`).

2. **`server/db.ts` — Kết nối Neon PostgreSQL Serverless:**
   - Khởi tạo duy nhất `export const sql = neon(config.DATABASE_URL)` từ `@neondatabase/serverless`.
   - Dùng driver HTTP gốc của Neon để tránh giữ connection treo và không dính lỗi _too many connections_ khi Vercel mở nhiều serverless invocation đồng thời.
   - Mọi truy vấn SQL trong toàn bộ project phải dùng **tagged template literal** của `sql` (parameterized query), cấm nối chuỗi trực tiếp để chống SQL Injection.

3. **`server/auth.ts` — Xác thực Google, JWT Cookie & RBAC:**
   - Định nghĩa kiểu `UserRole = 'admin' | 'teacher' | 'student'`, `AuthUser` (`id`, `email`, `full_name`, `avatar_url`, `role`, `is_active`), và tên cookie `vl11_session`.
   - **`verifyGoogleToken(credential)`:** dùng `OAuth2Client.verifyIdToken` với `audience = config.GOOGLE_CLIENT_ID`. Bắt buộc kiểm tra `payload.email` tồn tại và `payload.email_verified === true`; thất bại trả HTTP `401`. Trả về `google_sub`, `email` (trim + lowercase), `full_name`, `avatar_url`.
   - **`upsertGoogleUser(info)`:** chạy `INSERT INTO users ... ON CONFLICT (email) DO UPDATE`:
     - Nếu email nằm trong `adminEmailSet` thì `role` khởi tạo là `'admin'`, ngược lại `'student'`.
     - Khi đã tồn tại email (VD: Admin đã cấp trước quyền `teacher`), **không ghi đè cột `role`**; chỉ điền `google_sub` nếu đang `NULL`, điền `full_name` nếu đang rỗng, cập nhật `avatar_url` và `updated_at = NOW()`.
     - Nếu `is_active === false` → trả HTTP `403` (_Tài khoản đã bị khóa_).
   - **`setSessionCookie(c, user)`:** ký JWT thuật toán `HS256` bằng `hono/jwt` chứa `{ sub: user.id, role: user.role, exp }` (hạn 7 ngày) bằng `config.JWT_SECRET`. Gắn cookie `vl11_session` qua `hono/cookie` với `httpOnly: true`, `secure: isProd`, `sameSite: 'Lax'`, `maxAge: 7 ngày`, `path: '/'`.
   - **Middleware `requireAuth`:** đọc cookie `vl11_session`, verify JWT (`401` nếu thiếu/hết hạn), sau đó **truy vấn lại bảng `users` theo `id`** (để cập nhật tức thời nếu giáo viên vừa bị thu hồi quyền hoặc học sinh bị khóa tài khoản), kiểm tra `is_active`, gắn vào `c.set('user', user)`.
   - **Middleware `requireRole(...roles)`:** kiểm tra `user.role` có nằm trong `roles`, nếu không trả HTTP `403`.

4. **`server/mailer.ts` — Core gửi Gmail SMTP Free & ghi log:**
   - Khởi tạo `nodemailer.createTransport` với `host`, `port`, `secure: port === 465`, auth bằng `SMTP_USER` và `SMTP_APP_PASSWORD`, đặt `connectionTimeout: 10000` và `socketTimeout: 10000`.
   - **Hàm `sendEmail({ to, subject, html, emailType, refId })`:**
     - Gửi cả bản `html` và fallback `text` (_"Vui lòng mở email bằng trình duyệt hỗ trợ HTML."_).
     - **Bẫy Vercel Serverless bắt buộc tránh:** **phải `await transporter.sendMail(...)` hoàn tất trước khi trả HTTP response** (không đẩy chạy ngầm sau khi response đóng, tránh runtime đóng băng làm mất email).
     - Bọc trong `try/catch` để lỗi SMTP **không làm hỏng** luồng nộp bài hay duyệt lớp; cắt ngắn `error_message` tối đa 500 ký tự.
     - Luôn `INSERT` 1 dòng kết quả (`sent` hoặc `failed`, kèm `provider_message_id` / `error_message`) vào bảng `email_logs` và trả về `boolean`.

5. **`server/app.ts` — Khởi tạo Hono API lõi:**
   - Tạo `new Hono().basePath('/api')` (export named `app`, kiểu generic `Variables: { user: AuthUser }`).
   - `GET /api/health`: chạy `SELECT 1` kiểm tra kết nối DB, trả `{ ok: true }`.
   - `POST /api/auth/google`: validate body `{ credential: string }` bằng `zod` → gọi `verifyGoogleToken` → `upsertGoogleUser` → `setSessionCookie` → trả thông tin user cơ bản (`id`, `email`, `full_name`, `role`).
   - `POST /api/auth/logout`: xóa cookie `vl11_session` (`path: '/'`), trả `{ ok: true }`.
   - `GET /api/auth/me`: qua middleware `requireAuth`, trả thông tin user hiện tại.
   - `POST /api/cron/teacher-digest`: so sánh header `authorization` với `Bearer ${config.CRON_SECRET}` bằng **`crypto.timingSafeEqual`** (kiểm tra độ dài buffer trước khi so sánh để tránh timing attack & exception); sai trả HTTP `401`. _(Phần nghiệp vụ gom `chapter_change_events` & gọi `sendEmail` sẽ triển khai theo Solution 06.)_

6. **`server/dev.ts` — Server chạy local (không dùng trên Vercel):**
   - Dòng đầu tiên import `'dotenv/config'` để nạp file `.env`.
   - Tạo app Hono bọc ngoài: mount `apiApp` tại `'/'`, phục vụ static từ `./public` qua `serveStatic`, và fallback `GET '/'` trả `public/index.html`.
   - Chạy bằng `serve` của `@hono/node-server` trên cổng `3000`.

### 5.3. Quy tắc chung bắt buộc khi AI sinh code

- **Kiểu dữ liệu & kiểm thử:** mọi code phải qua `npm run typecheck` (`strict: true`) không có lỗi trước khi commit.
- **Bảo mật:** không hardcode secret, không log `JWT_SECRET` / `CRON_SECRET` / `SMTP_APP_PASSWORD`, không trả chi tiết stack trace hoặc mật khẩu ra response HTTP.
- **Tương thích ESM:** mọi đường dẫn import nội bộ giữa các file `.ts` trong `api/` và `server/` phải dùng đuôi `.js` (VD: `./config.js`) để Node.js ESM & Vercel resolve đúng.
- **Mở rộng nghiệp vụ:** các API của Solution 01, 02, 03, 04, 05 được tách thành router riêng trong `server/routers/*.ts` và mount vào `server/app.ts`, tái sử dụng `sql`, `requireAuth`, `requireRole`, `sendEmail`.

---

## 6. Checklist từng bước Migrate & Kiểm thử

1. **Chuyển tài nguyên & dọn repo:**
   - Di chuyển `index.html`, `manifest.webmanifest`, `sw.js`, `css/`, `js/`, `images/`, `icons/`, `docs/` vào `public/`.
   - Sửa `public/sw.js` bỏ qua `/api/*`, bỏ `js/auth.js` và `js/firebase-config.js` khỏi `CORE`, tăng `VER`.
   - Upload `bai_giang/` (25 file `.pptx`) lên [Google Drive](https://drive.google.com) public rồi xóa khỏi repo (Solution 07).
2. **Dựng Database trên Vercel:**
   - Import repo tại [Vercel – New Project](https://vercel.com/new), cài [Neon trên Vercel Marketplace](https://vercel.com/marketplace/neon) (region `ap-southeast-1`) để tự bơm `DATABASE_URL` và `DATABASE_URL_UNPOOLED`.
   - Lưu DDL 8 bảng từ Mục 5.2 [Solution.md](../Solution.md) vào `migrations/001_init.sql`, chạy `psql "$DATABASE_URL_UNPOOLED" -f migrations/001_init.sql` (hoặc dán vào SQL Editor trên [Neon Console](https://console.neon.tech)) và kiểm tra đủ 8 bảng.
3. **Chạy thử Backend local:**
   - Chạy `npm install`, tạo `.env` từ `.env.example` (có thể kéo biến môi trường từ Vercel bằng `vercel env pull .env`), chạy `npm run dev`.
   - Kiểm tra `GET http://localhost:3000/api/health` trả `{"ok": true}`.
   - Thử gọi `POST /api/cron/teacher-digest` không kèm secret (phải trả `401`) và kèm `Authorization: Bearer <CRON_SECRET>` (phải trả `200`).
4. **Cấu hình Gmail SMTP & kiểm tra trên Vercel:**
   - Tạo Gmail phụ tại [Google Account Signup](https://accounts.google.com/signup), bật xác minh 2 bước tại [Google Account Security](https://myaccount.google.com/security), tạo App Password 16 ký tự tại [Google App Passwords](https://myaccount.google.com/apppasswords) và khai báo `SMTP_USER`, `SMTP_APP_PASSWORD`, `MAIL_FROM` cùng các biến còn lại ở Mục 4 (`NODE_ENV=production`).
   - Cập nhật **Authorized JavaScript origins** trên [Google Cloud Credentials](https://console.cloud.google.com/apis/credentials) thêm URL Vercel thật.
   - Redeploy, test đăng nhập Google (`POST /api/auth/google` → `GET /api/auth/me`) và test gửi 1 email qua Gmail SMTP + kiểm tra bản ghi trong `email_logs`.
5. **Bật Cron tự động (Solution 06):**
   - Cài [Upstash trên Vercel Marketplace](https://vercel.com/marketplace/upstash) và vào [Upstash QStash Console](https://console.upstash.com/qstash) tạo schedule `CRON_TZ=Asia/Ho_Chi_Minh 0 0,6,12,15,18,21 * * *` gọi `POST /api/cron/teacher-digest` kèm header `Authorization: Bearer <CRON_SECRET>`.
   - Kích hoạt chạy thử thủ công 1 lần xác nhận trả `200 OK`.
