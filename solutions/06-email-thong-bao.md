# 06 – Chiến lược & Kiến trúc Gửi Email Thông báo Hiện tại

> Tài liệu con của [Solution.md](../Solution.md) · Liên quan: [00-core-platform.md](./00-core-platform.md), [03-quan-ly-admin-gv-lop-hs.md](./03-quan-ly-admin-gv-lop-hs.md), [05-mo-khoa-tuan-tu-chuong.md](./05-mo-khoa-tuan-tu-chuong.md)
>
> **Trạng thái:** Đã triển khai đầy đủ trên codebase (kèm QStash Flow Control `parallelism=1,rate=1,period=2s` chống rush mail, phân lô 10 GV/message mỗi mail cách 2s ≈ 20s/lô và giãn lô 30s, khóa chi tiết câu hỏi cho đến khi qua chương và ẩn tuyệt đối đáp án đúng/lời giải với học sinh).

---

## 1. Tổng quan kiến trúc gửi email

Mọi email trong hệ thống — gồm cả **email sự kiện cho học sinh** và **email tổng hợp định kỳ cho giáo viên** — đều hội tụ qua **1 kênh QStash Flow Control duy nhất (`gmail-smtp`)** trước khi đi ra **Gmail SMTP Free**. Nhờ vậy, kể cả khi 45 học sinh nộp bài cùng lúc đúng thời điểm mốc giờ hẹn gửi cho 100 giáo viên, hệ thống vẫn **không mở kết nối SMTP song song**, không bị timeout 30s trên Vercel và không gửi dồn burst gây spam.

```mermaid
flowchart TD
  subgraph StudentEvents["Sự kiện học sinh (gửi bất đồng bộ)"]
    S1["Nộp bài kiểm tra / quiz<br/>(student_result)"]
    S2["GV duyệt vào lớp<br/>(student_approved)"]
    S3["GV yêu cầu bổ sung<br/>(student_revision)"]
  end

  subgraph TeacherCron["Lịch 6 mốc giờ VN (00, 06, 12, 15, 18, 21)"]
    QSched["Upstash QStash Schedule<br/>(Asia/Ho_Chi_Minh)"] --> Disp["POST /api/cron/teacher-digest<br/>(body rỗng → Coordinator)"]
    Disp -->|"Chia lô 10 GV/message<br/>Upstash-Delay: 0s, 30s, 60s..."| QFC
  end

  S1 --> Enq["enqueueEmail()<br/>(trả response ngay < 200ms)"]
  S2 --> Enq
  S3 --> Enq
  Enq --> QFC["QStash Flow Control: gmail-smtp<br/>parallelism=1, rate=1, period=2s"]

  QFC --> W1["POST /api/cron/send-email<br/>(Worker gửi 1 email HS)"]
  QFC --> W2["POST /api/cron/teacher-digest<br/>(Batch Worker: tối đa 10 GV ≈ 20s)"]

  W1 --> Mailer["server/mailer.ts<br/>SMTP pool=true, maxConnections=1, rateLimit=1/2s"]
  W2 --> Mailer
  Mailer --> Gmail["Gmail SMTP Free (smtp.gmail.com:465)"]
  Mailer --> Logs[("Bảng email_logs<br/>(sent / failed)")]
  W2 --> Events[("Bảng chapter_change_events<br/>(cập nhật digest_batch_id)")]
```

---

## 2. Bốn loại email hiện hành & quy tắc nội dung / bảo mật

| `email_type`       | Người nhận                 | Thời điểm kích hoạt                                                                                                                                                                        | Quy tắc nội dung & bảo mật                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `student_result`   | Học sinh thuộc lớp quản lý | Ngay sau khi nộp bài kiểm tra chương (`POST /api/attempts/:id/submit`, kể cả hết giờ tự nộp) hoặc kiểm tra nhanh (`POST /api/attempts/quick-submit`). **Học sinh tự do không nhận email.** | • **Chưa đạt điều kiện qua chương (`chapterCompleted === false`):** chỉ gửi điểm số, ngưỡng đạt, trạng thái Đạt/Chưa đạt và thông báo 🔒 đang khóa chi tiết từng câu.<br/>• **Đã đạt điều kiện qua chương (`chapterCompleted === true`):** gửi thêm trạng thái `✅ Đúng` / `❌ Sai` / `⚠ Chưa trả lời` và lựa chọn của chính học sinh — **tuyệt đối không gửi đáp án đúng hay lời giải** cho câu sai.<br/>• Kèm chúc mừng nếu vừa mở khóa chương tiếp theo và link mở `#/tasks`. |
| `student_approved` | Học sinh                   | Giáo viên bấm **Cho vào lớp** (`PATCH /api/classes/:classId/members/:memberId`)                                                                                                            | Thông báo đã được duyệt vào lớp (tên lớp, năm học) kèm link mở trang học.                                                                                                                                                                                                                                                                                                                                                                                                        |
| `student_revision` | Học sinh                   | Giáo viên bấm **Yêu cầu bổ sung** kèm ghi chú                                                                                                                                              | Gửi nguyên văn `revision_note` của giáo viên và link `/join/<token>` để học sinh chỉnh sửa, gửi lại.                                                                                                                                                                                                                                                                                                                                                                             |
| `teacher_digest`   | Giáo viên                  | 6 mốc giờ VN: **`00:00, 06:00, 12:00, 15:00, 18:00, 21:00`** (`Asia/Ho_Chi_Minh`)                                                                                                          | • Chỉ gửi khi có **biến động có ý nghĩa** kể từ lần gửi trước (_lần đầu làm_, _đổi sang Đạt_, _tăng điểm cao nhất_, hoặc _hoàn thành chương_). Không có thay đổi → bỏ qua, không gửi mail rác.<br/>• Gom nhóm theo **`Giáo viên → Lớp → Chương`** kèm deep-link mở thẳng `/manage?tab=progress&classId=...&chapter=...`.<br/>• Tự động bỏ qua giáo viên đã tạm gỡ quyền (`teacher_revoked_at IS NOT NULL`) và lớp đã khóa (`archived_at IS NOT NULL`).                           |

---

## 3. Chiến lược chống nghẽn (rush mail), chống timeout 30s & chống spam

Hệ thống kết hợp **4 lớp bảo vệ** đồng bộ:

### 3.1. Một kênh QStash Flow Control dùng chung (`gmail-smtp`)

- Cấu hình tại `server/qstash.ts`:
  - `Upstash-Flow-Control-Key: gmail-smtp`
  - `Upstash-Flow-Control-Value: parallelism=1,rate=1,period=2s`
- Áp dụng chung cho **cả** email học sinh (`/api/cron/send-email`) lẫn mọi lô email tổng hợp giáo viên (`/api/cron/teacher-digest`).
- **Tác dụng:** tại mọi thời điểm chỉ có tối đa **1 worker duy nhất** gửi qua Gmail SMTP trên toàn hệ thống Vercel (kể cả khi Vercel scale ngang nhiều serverless instance cùng lúc), và **mọi job luôn cách nhau ≥ 2 giây** mà **không cần lưu biến `lastMessageDeliveryTime`**. Nếu học sinh nộp bài trong lúc lô 10 GV đang chạy (~20s), QStash tự giữ mail học sinh trong hàng đợi đến khi lô kết thúc và nhả slot.

### 3.2. Phân lô giáo viên: 10 GV / message, mỗi mail cách 2s (~20s/lô), giãn lô 30s

- Hằng số tại `server/digest.ts`:
  - `TEACHER_DIGEST_BATCH_SIZE = 10`
  - `TEACHER_DIGEST_BATCH_DELAY_SEC = 30`
  - `TEACHER_DIGEST_EMAIL_INTERVAL_MS = 2000`
- Hai chế độ trên cùng endpoint `POST /api/cron/teacher-digest`:
  3. **Coordinator (body rỗng — từ QStash Schedule hoặc `curl` thủ công):** truy vấn danh sách `teacher_id` có sự kiện chờ (`digest_batch_id IS NULL`), cắt thành các lô tối đa 10 giáo viên, rồi đẩy toàn bộ lô lên QStash với `Upstash-Delay: 0s, 30s, 60s, ...` và trả `200 OK` ngay lập tức.
     - _Ví dụ với 100 giáo viên:_ chia thành **10 lô** (`10 × 10`), chỉ tốn **10 QStash message** và rải đều trong khoảng **~5 phút** (`0s → 270s`).
     - _Lưu ý:_ khi có `QSTASH_TOKEN`, kể cả trường hợp chỉ có 1–10 giáo viên vẫn đẩy qua QStash để đi chung hàng đợi `gmail-smtp` với email học sinh.
  4. **Batch Worker (body `{ teacherIds, batchIndex, totalBatches }`):** chỉ truy vấn và gửi cho tối đa 10 giáo viên được giao (mỗi email cách đúng 2 giây) và **chờ nốt phần thời gian còn lại của 2 giây sau email cuối cùng** trước khi trả `200 OK` để QStash giữ slot `parallelism=1` đủ nhịp cho email kế tiếp (tổng **~20–22 giây/lô**, an toàn dưới giới hạn **`maxDuration: 30s`** của Vercel).

### 3.3. Đẩy bất đồng bộ cho email học sinh (`enqueueEmail`)

- Các luồng người dùng (`server/routers/attempts.ts`, `server/routers/classes.ts`) không gọi thẳng `sendEmail(...)` mà gọi `enqueueEmail(...)`.
- Request nộp bài hoặc duyệt lớp chỉ đẩy message sang QStash rồi trả kết quả về giao diện trong **< 200ms**, không bắt học sinh/giáo viên chờ kết nối SMTP.

### 3.4. SMTP Connection Pooling (`server/mailer.ts`)

- Transport `nodemailer` bật tái sử dụng kết nối và khóa cứng **1 mail / 2 giây**:
  - `pool: true`, `maxConnections: 1`, `maxMessages: 100`
  - `rateDelta: 2000`, `rateLimit: 1` (tối đa 1 mail mỗi 2 giây bên trong lô 10 GV)
  - `connectionTimeout: 10000`, `socketTimeout: 10000`
- Một lô 10 giáo viên chỉ cần mở **1 phiên TLS duy nhất** tới Gmail thay vì bắt tay lại 10 lần.

---

## 4. Cơ chế tin cậy: Idempotency, Retry, Deduplication & Fallback

- **Chống gửi trùng (Deduplication / Idempotency):**
  - `student_result`: gắn `Upstash-Deduplication-Id: student-result-<attemptId>` để mỗi lượt nộp chỉ sinh tối đa 1 email.
  - `student_approved` / `student_revision`: **không** gắn deduplication theo `memberId`, đảm bảo giáo viên vẫn gửi được nhiều lần nếu cần yêu cầu học sinh bổ sung lại.
  - `teacher_digest`: cập nhật `digest_batch_id` + `notified_at` **ngay sau từng giáo viên gửi thành công** (`WHERE id = ANY(...) AND digest_batch_id IS NULL`). Nếu lô 10 GV có 2 GV bị lỗi mạng, 8 GV đã thành công sẽ **không bị gửi lại** khi QStash retry lô đó.
- **Tự động retry:**
  - Cả `/api/cron/send-email` và `/api/cron/teacher-digest` đều trả **`200 OK`** khi toàn bộ thành công và **`502 Bad Gateway`** khi có lỗi SMTP tạm thời, giúp QStash tự retry tối đa **3 lần** (`Upstash-Retries: 3`).
- **Fallback an toàn khi thiếu QStash hoặc chạy local:**
  - Hàm `isQStashPublishConfigured()` kiểm tra phải có `QSTASH_TOKEN` và `APP_BASE_URL` không phải `localhost` / `127.0.0.1` / `::1` / `0.0.0.0`.
  - Khi chạy local (hoặc chưa cấu hình `QSTASH_TOKEN`):
    - `enqueueEmail()` fallback gọi trực tiếp `sendEmail()`.
    - `dispatchOrRunTeacherDigest()` chỉ gửi **lô đầu tối đa 10 GV** và trả kèm cảnh báo `remainingTeachers` để tránh timeout 30s.
    - Nếu QStash tạm lỗi kết nối lúc `enqueueEmail()`, hệ thống cũng fallback gửi trực tiếp `sendEmail()` để tránh mất thông báo.
- **Nhật ký kiểm toán (`email_logs`):** mọi lượt gửi (cả `sent` lẫn `failed`, kèm `provider_message_id` / `error_message`) đều được ghi vào bảng `email_logs`. Lỗi ghi log được bắt riêng để không làm hỏng luồng nộp bài hay duyệt lớp.

---

## 5. Danh mục thành phần, endpoint & biến môi trường

### File mã nguồn chính

| File                         | Vai trò                                                                                                                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/qstash.ts`           | Helper publish QStash, hằng số Flow Control (`gmail-smtp`), kiểm tra cấu hình `isQStashPublishConfigured()` và timeout 8s                                                       |
| `server/mailer.ts`           | `sendEmail()` (SMTP pooling + ghi `email_logs`) và `enqueueEmail()` (đẩy QStash + fallback)                                                                                     |
| `server/digest.ts`           | Gom nhóm biến động `buildTeacherDigests()`, `chunkTeacherIds()`, `runTeacherDigestJob()`, `dispatchOrRunTeacherDigest()`                                                        |
| `server/app.ts`              | Khai báo worker `POST /api/cron/send-email` và Coordinator/Batch Worker `POST /api/cron/teacher-digest` (xác thực `Authorization: Bearer <CRON_SECRET>` bằng `timingSafeEqual`) |
| `server/routers/attempts.ts` | Ghi `chapter_change_events`, khóa/mở chi tiết câu hỏi theo `chapterCompleted`, gọi `enqueueEmail()` cho `student_result`                                                        |
| `server/routers/classes.ts`  | Gọi `enqueueEmail()` cho `student_approved` và `student_revision`                                                                                                               |
| `scripts/test-digest.ts`     | Unit test gom nhóm, escape HTML, deep-link, chia lô 100 GV (`10 × 10`) và header QStash Flow Control `parallelism=1,rate=1,period=2s`                                           |

### Endpoint liên quan

- `POST /api/cron/teacher-digest` — xác thực `Bearer <CRON_SECRET>`:
  - Body rỗng: kích hoạt Coordinator (phân lô 10 GV/message, giãn cách 30s).
  - Body `{ teacherIds, batchIndex?, totalBatches? }`: thực thi Batch Worker (tối đa 10 UUID, mỗi mail cách 2s).
- `POST /api/cron/send-email` — xác thực `Bearer <CRON_SECRET>`: worker gửi 1 email đơn lẻ từ QStash.

### Cấu hình QStash Schedule (1 lịch duy nhất)

- **URL:** `https://vatly-songngu.vercel.app/api/cron/teacher-digest`
- **Method:** `POST`
- **Cron:** `0 0,6,12,15,18,21 * * *` · **Timezone:** `Asia/Ho_Chi_Minh`
- **Header bắt buộc:** `Upstash-Forward-Authorization: Bearer <CRON_SECRET>` _(lưu ý phải có tiền tố `Upstash-Forward-`)_

### Biến môi trường

| Biến                                          | Nguồn                                                                             | Vai trò                                                                    |
| --------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `SMTP_HOST`, `SMTP_PORT`                      | Mặc định `smtp.gmail.com` / `465`                                                 | Cấu hình máy chủ SMTP                                                      |
| `SMTP_USER`, `SMTP_APP_PASSWORD`, `MAIL_FROM` | Gmail phụ + [App Password](https://myaccount.google.com/apppasswords)             | Tài khoản gửi email                                                        |
| `CRON_SECRET`                                 | Tự tạo tại [generate-secret.vercel.app/32](https://generate-secret.vercel.app/32) | Xác thực `Bearer` cho `/api/cron/teacher-digest` và `/api/cron/send-email` |
| `QSTASH_URL`, `QSTASH_TOKEN`                  | Tự động bơm từ Vercel Marketplace (Upstash QStash)                                | Đẩy job & phân lô qua Flow Control `gmail-smtp`                            |
| `APP_BASE_URL`                                | Biến môi trường Vercel                                                            | Dùng tạo link trong email và destination URL cho QStash                    |

---

## 6. Hạn mức gói Free & hướng mở rộng khi tăng quy mô

| Dịch vụ                 | Giới hạn gói Free                             | Mức tiêu thụ ước tính                                                                |
| ----------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------ |
| **Vercel Hobby**        | `maxDuration: 30s` / request                  | Mỗi lô 10 GV mất ~20–22s (mỗi mail cách 2s); mỗi email học sinh mất ~1–2s (an toàn). |
| **Upstash QStash Free** | **500 message / ngày**                        | 100 GV × 6 mốc = **60 msg/ngày** (10 lô/mốc); mỗi email HS = **1 msg**.              |
| **Gmail SMTP Free**     | **500 email / 24 giờ** _(tính chung GV + HS)_ | Là điểm nghẽn chính khi số lớp và số GV tăng cao.                                    |

### Lộ trình nâng cấp khuyến nghị khi vượt ~300–400 email/ngày

1. **Tối ưu quota ngay trên gói Free (nếu chưa muốn tốn phí):**
   - Chỉ gửi email `student_result` khi học sinh **hoàn thành cả chương** (hoặc chỉ cho bài kiểm tra chương) thay vì gửi mọi lượt làm kiểm tra nhanh / làm lại.
   - Giảm số mốc tổng hợp giáo viên từ 6 xuống 2–3 mốc/ngày (ví dụ `12:00, 18:00, 21:00`).
2. **Mở rộng quy mô lớn (50–100+ giáo viên, hàng nghìn học sinh):**
   - Giữ nguyên toàn bộ kiến trúc QStash Flow Control + phân lô hiện tại, chỉ cần đổi tầng transport trong `server/mailer.ts` từ Gmail SMTP Free sang **Transactional Email API** có xác thực tên miền (**SPF / DKIM / DMARC**) như **Resend**, **Brevo**, hoặc **Amazon SES** (không còn bị trần 500 email/ngày và tăng uy tín hộp thư).
   - Khi tổng QStash message/ngày vượt 500, nâng gói QStash Pay-As-You-Go (chi phí rất thấp).
