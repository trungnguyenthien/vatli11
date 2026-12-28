# 02 – Chống mất tiến độ (Auto-save & Resume) & Chấm điểm máy chủ

> Tài liệu con của [Solution.md](../Solution.md) · **Bao phủ Vấn đề #2** trong [Problem.md](../Problem.md) *(Chấm điểm trên máy học sinh thay vì máy chủ)*

## 1. Bối cảnh & Mục tiêu

- Mỗi bài test kéo dài **10–15 phút**. Nếu học sinh chuyển tab, khóa màn hình hoặc đưa trình duyệt xuống nền, iOS/Android có thể kill page và làm mất toàn bộ câu đã chọn.
- Đồng thời, toàn bộ việc tính giờ và chấm điểm phải thực hiện **phía máy chủ** (tuyệt đối không nhận điểm `score` từ trình duyệt gửi lên) để học sinh không thể can thiệp điểm hay lợi dụng ẩn tab kéo dài thời gian.

---

## 2. Giải pháp đề xuất

### A. Lưu nháp 2 lớp (nhanh trên máy + an toàn trên server)
1. **Lớp 1 – `localStorage` (0 ms):** Mỗi lần học sinh chọn/đổi đáp án, lưu ngay `{ attemptId, answers, currentQuestion, updatedAt }` trên máy để không mất câu vừa bấm kể cả khi rớt mạng đột ngột.
2. **Lớp 2 – Đồng bộ lên server (`PATCH /api/attempts/:id/draft`):**
   - Gom gửi (debounce **5–10 giây**) khi có thay đổi đáp án, tránh bắn request liên tục.
   - Bắt sự kiện `visibilitychange` (`hidden`) và `pagehide`, gọi `fetch(..., { keepalive: true })` (hoặc `navigator.sendBeacon`) để đẩy bản nháp cuối cùng lên `attempts.answers_json` trước khi trình duyệt đóng băng/kill tab.

### B. Tự động khôi phục (Resume) khi học sinh vào lại
Mỗi học sinh chỉ có tối đa **1 lượt `in_progress`** cho mỗi bài test (khóa bằng unique index `uq_attempts_in_progress`). Khi học sinh gọi `POST /api/attempts/start`, máy chủ xử lý 3 trường hợp:

1. **Chưa có lượt `in_progress`:** Tạo `attempts` mới, xáo trộn đề (`question_order`), gán `expires_at = started_at + timeLimitSec`, trả đề không kèm đáp án.
2. **Đang có lượt `in_progress` và còn giờ (`NOW() < expires_at`):**
   - Không tạo bài mới; trả lại đúng `attemptId`, `question_order` cũ, `answers_json` trên server và `remainingSec = expires_at - NOW()`.
   - Trình duyệt so sánh `updatedAt`: nếu `localStorage` của đúng `attemptId` mới hơn server (do lần trước rớt mạng chưa kịp sync) thì lấy bản mới hơn và đẩy lại lên server.
3. **Đang có lượt `in_progress` nhưng đã hết giờ (`NOW() >= expires_at`):**
   - Máy chủ **tự động chấm điểm (`auto-submit`)** dựa trên `answers_json` đã lưu nháp gần nhất, cập nhật `status = 'submitted'`, ghi `chapter_change_events`, gửi email kết quả và trả thẳng màn hình điểm.

### C. Đồng hồ đếm ngược chuẩn trên điện thoại
- Không dùng `left--` mỗi `setInterval` 1 giây (vì trình duyệt tạm dừng `setInterval` khi tab chạy nền).
- Khi nhận `remainingSec` từ server, tính mốc tuyệt đối `deadlineMs = Date.now() + remainingSec * 1000` và hiển thị `Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000))`. Khi quay lại tab, đồng hồ lập tức nhảy đúng giờ thật.

### D. Ràng buộc bảo mật bắt buộc (cover Vấn đề A2)
- `POST /api/attempts/:id/submit` **chỉ nhận `answers_json`**, kiểm tra đúng chủ bài làm, kiểm tra `status = 'in_progress'` và `NOW() <= expires_at + gracePeriod`, rồi tự đọc `answerKey` từ JSON phía server để tính `score`. **Tuyệt đối không nhận hay tin bất kỳ trường điểm nào từ client.**

---

## 3. Thiết kế dữ liệu & API liên quan

```sql
CREATE TABLE attempts (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id            UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  chapter_code        TEXT NOT NULL,
  test_code           TEXT NOT NULL,
  student_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status              TEXT NOT NULL DEFAULT 'in_progress'
                      CHECK (status IN ('in_progress', 'submitted', 'expired')),
  question_order      JSONB,
  answers_json        JSONB,                        -- lưu nháp & bài nộp cuối
  grading_detail      JSONB,
  score               NUMERIC(5,2),                 -- chỉ backend ghi
  right_count         SMALLINT,
  total_count         SMALLINT,
  pass_score_snapshot NUMERIC(5,2),
  started_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at          TIMESTAMPTZ,                  -- started_at + timeLimitSec
  draft_updated_at    TIMESTAMPTZ,
  submitted_at        TIMESTAMPTZ,
  duration_sec        INTEGER
);
CREATE UNIQUE INDEX uq_attempts_in_progress
  ON attempts(class_id, chapter_code, test_code, student_id)
  WHERE status = 'in_progress';
CREATE INDEX idx_attempts_matrix
  ON attempts(class_id, chapter_code, student_id, test_code, score DESC)
  WHERE status = 'submitted';
```

- **Endpoints liên quan:**
  - `POST /api/attempts/start` (`student`) — tạo mới / resume / auto-submit nếu quá giờ.
  - `PATCH /api/attempts/:id/draft` (`student`) — lưu nháp khi đang làm.
  - `POST /api/attempts/:id/submit` (`student`) — chấm điểm máy chủ và trả lời giải.

---

## 4. Các điểm cần thảo luận & chốt

1. **Khoảng ân hạn trễ mạng (`gracePeriod`):** Cho phép nộp trễ tối đa bao nhiêu giây sau `expires_at` (VD: **30 giây** hay **60 giây**) để tránh học sinh bấm nộp đúng giây cuối bị từ chối?
2. **Bài không giới hạn thời gian (`timeLimitSec = null`, VD: kiểm tra nhanh 5 câu):** Để `expires_at = NULL` (lưu nháp vô thời hạn) hay đặt hạn tự hết phiên (VD: 24 giờ)?
3. **Học sinh mở cùng 1 bài test trên 2 thiết bị cùng lúc:** Chấp nhận thiết bị gửi sau ghi đè bản nháp (đơn giản nhất), hay kiểm tra version/`draft_updated_at` để cảnh báo xung đột?
4. **Mất mạng kéo dài qua hết giờ rồi mới nộp:** Bản nháp trên server được dùng để `auto-submit` (mọi câu đã sync kịp đều giữ điểm). Có cần cảnh báo rõ trên giao diện *"Chưa lưu lên máy chủ — kiểm tra mạng"* khi API `/draft` lỗi?
5. **Có ghi nhận số lần rời tab (anti-cheat log) không?** (Chỉ tham khảo cho giáo viên xem ở lịch sử bài làm, không tự hủy bài vì điện thoại dễ bị thông báo chen ngang.)
