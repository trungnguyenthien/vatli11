# 06 – Thông báo Email tự động cho Học sinh & Giáo viên

> Tài liệu con của [Solution.md](../Solution.md) · Liên quan: [05-mo-khoa-tuan-tu-chuong.md](./05-mo-khoa-tuan-tu-chuong.md), [02-chong-mat-tien-do-auto-save.md](./02-chong-mat-tien-do-auto-save.md)

## 1. Bối cảnh & Mục tiêu

- **Học sinh** cần biết ngay kết quả sau khi nộp bài (kèm thông báo nếu vừa mở khóa chương mới), cũng như nhận thông báo khi được giáo viên **"Cho vào lớp"** hoặc **yêu cầu bổ sung thông tin**.
- **Giáo viên** cần nắm được biến động hoàn thành bài tập chương của học sinh mà không bị ngập email rác: gửi **email tổng hợp vào 6 mốc giờ cố định (`00:00, 06:00, 12:00, 15:00, 18:00, 21:00` – giờ Việt Nam)** và **chỉ gửi khi có thay đổi** kể từ lần quét trước.

---

## 2. Giải pháp đề xuất

### A. Luồng Email cho Học sinh (gửi ngay theo sự kiện)

Gửi qua **Gmail SMTP Free** (500 email/ngày, dùng [tài khoản Gmail phụ](https://accounts.google.com/signup) + [App Password 16 ký tự](https://myaccount.google.com/apppasswords), qua `nodemailer` trên Node.js) tách lỗi (nếu kết nối SMTP chập chờn thì vẫn lưu điểm bình thường và ghi log lỗi, không làm hỏng trải nghiệm nộp bài):

1. **Sau khi nộp bài (`student_result`):** gửi Họ tên, Lớp, Chương, Tên bài test, Điểm đạt được / Điểm tối thiểu (`pass_score`), Trạng thái (**Đạt** / **Chưa đạt**), và lời chúc nếu vừa **mở khóa chương tiếp theo**.
2. **Khi giáo viên duyệt vào lớp (`student_approved`):** thông báo *"Em đã được cho vào lớp …"* kèm link vào học.
3. **Khi giáo viên yêu cầu bổ sung (`student_revision`):** gửi nguyên văn `revision_note` của giáo viên kèm link quay lại sửa thông tin.

### B. Luồng Email tổng hợp cho Giáo viên (6 mốc giờ VN)

- **Lịch chạy:** `cron: "0 0,6,12,15,18,21 * * *"` theo múi giờ `Asia/Ho_Chi_Minh`.
- **Cơ chế phát hiện thay đổi (không gửi email rác):**
  - Khi học sinh nộp bài có thay đổi trạng thái (*Chưa làm → Đạt*, *Chưa làm → Chưa đạt*, *Chưa đạt → Đạt*, tăng điểm cao nhất, hoặc *Hoàn thành cả chương*), server ghi 1 dòng vào `chapter_change_events` với `digest_batch_id = NULL`.
  - Tới mốc giờ hẹn, endpoint `POST /api/cron/teacher-digest` truy vấn các dòng `digest_batch_id IS NULL` và gom nhóm theo **`teacher_id → class_id → chapter_code`**.
  - Nếu giáo viên **không có thay đổi nào** → **KHÔNG gửi email**.
  - Nếu **có ≥ 1 thay đổi** → sinh `batch_id` mới, gửi **1 email tổng hợp gọn gàng** (lớp, chương, danh sách học sinh thay đổi trạng thái trước → sau, nổi bật các em vừa hoàn thành chương, nút mở thẳng bảng ma trận chương đó), sau đó cập nhật `digest_batch_id` và `notified_at`.
- **Lưu ý giới hạn Vercel Hobby:** Gói miễn phí của Vercel chỉ cho phép Vercel Cron chạy **1 lần/ngày**, vì vậy dự án dùng **Upstash QStash** *(cài 1-click qua [Vercel Marketplace – Upstash](https://vercel.com/marketplace/upstash), Free 500 msg/ngày, hỗ trợ thẳng `CRON_TZ=Asia/Ho_Chi_Minh`, tự retry)* và tạo schedule tại [Upstash QStash Console](https://console.upstash.com/qstash) gọi vào `POST /api/cron/teacher-digest` kèm header `Authorization: Bearer <CRON_SECRET>` *(xem hướng dẫn tạo khóa chi tiết tại [00-core-platform.md](./00-core-platform.md))*.

---

## 3. Thiết kế dữ liệu & API liên quan

```sql
CREATE TABLE chapter_change_events (
  id                BIGSERIAL PRIMARY KEY,
  teacher_id        UUID NOT NULL REFERENCES users(id),
  class_id          UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  chapter_code      TEXT NOT NULL,
  student_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  test_code         TEXT,
  attempt_id        UUID REFERENCES attempts(id),
  event_type        TEXT NOT NULL
                    CHECK (event_type IN ('test_submitted', 'test_passed', 'score_improved', 'chapter_completed')),
  old_status        TEXT,                           -- 'not_started' | 'failed' | 'passed'
  new_status        TEXT,
  old_best_score    NUMERIC(5,2),
  new_best_score    NUMERIC(5,2),
  chapter_completed BOOLEAN NOT NULL DEFAULT FALSE,
  digest_batch_id   UUID,                           -- NULL = chưa gửi tổng hợp
  notified_at       TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_events_unnotified
  ON chapter_change_events(teacher_id, created_at)
  WHERE digest_batch_id IS NULL;

CREATE TABLE email_logs (
  id                  BIGSERIAL PRIMARY KEY,
  recipient_email     TEXT NOT NULL,
  email_type          TEXT NOT NULL
                      CHECK (email_type IN ('student_result', 'student_approved', 'student_revision', 'teacher_digest')),
  ref_id              TEXT,                         -- attempt_id / member_id / digest_batch_id
  status              TEXT NOT NULL CHECK (status IN ('sent', 'failed')),
  provider_message_id TEXT,
  error_message       TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

- **Endpoint liên quan:** `POST /api/cron/teacher-digest` (xác thực `CRON_SECRET`).
- **Biến môi trường:** `SMTP_USER` ([tạo Gmail phụ](https://accounts.google.com/signup)), `SMTP_APP_PASSWORD` ([tạo App Password](https://myaccount.google.com/apppasswords)), `SMTP_HOST` *(mặc định `smtp.gmail.com`)*, `SMTP_PORT` *(mặc định `465`)*, `MAIL_FROM`, `CRON_SECRET` *(tự tạo tại [generate-secret.vercel.app/32](https://generate-secret.vercel.app/32))*. Xem đầy đủ bước cấu hình & giá trị mẫu tại [00-core-platform.md](./00-core-platform.md).

---

## 4. Các điểm cần thảo luận & chốt

1. **Hạn mức Gmail SMTP Free (500 email/ngày, ~15.000/tháng):** Hạn mức ngày khá thoải mái, nhưng để tránh bị Google tạm khóa 24h do gửi dồn dập khi cả lớp nộp bài cùng lúc, có nên:
   - *(A)* Gửi email mọi lần nộp bài (nếu quy mô dưới ~200–300 lượt/ngày)?
   - *(B)* Chỉ gửi email cho học sinh khi **lần đầu đạt**, **vượt điểm cao nhất**, hoặc **hoàn thành chương** (nộp lại điểm thấp hơn chỉ hiện trên web)?
2. **Mức độ chi tiết của email tổng hợp cho giáo viên:** Liệt kê từng học sinh thay đổi ngay trong email, hay chỉ tóm tắt số lượng theo lớp/chương (ví dụ: *"11A3 – Chương 1: 5 em vừa đạt, 2 em hoàn thành chương"*) kèm link mở bảng ma trận?
3. **Tài khoản Gmail gửi thông báo:** Chốt tạo **1 Gmail phụ riêng cho hệ thống** (bật xác minh 2 bước + App Password), tuyệt đối không dùng Gmail cá nhân của giáo viên.
4. **Cơ chế retry khi gửi lỗi:** Chỉ cần ghi `email_logs` (`status = 'failed'`) để tra soát, hay làm thêm tác vụ gửi lại cho các dòng `failed`?
