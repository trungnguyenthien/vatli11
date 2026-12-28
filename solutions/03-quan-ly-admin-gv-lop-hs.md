# 03 – Quy trình quản lý Admin – Giáo viên – Lớp – Học sinh

> Tài liệu con của [Solution.md](../Solution.md) · **Bao phủ Vấn đề #3** trong [Problem.md](../Problem.md) *(Chưa kiểm soát danh tính khi học sinh đăng ký)*

## 1. Bối cảnh & Mục tiêu

Hiện tại trang web dùng form đăng ký email/mật khẩu tự do, học sinh tự điền tên/lớp/trường tùy ý không qua duyệt, và danh sách giáo viên `TEACHER_EMAILS` ghi cứng trong mã nguồn frontend. Mục tiêu là **đơn giản hóa quy trình** nhưng vẫn **xác thực chặt danh tính** và **phân quyền 3 cấp rõ ràng**.

---

## 2. Quy trình vận hành 4 bước

1. **Bước 1 – Admin cấp quyền giáo viên:**
   - Admin vào trang quản trị, nhập địa chỉ **Google Account** của giáo viên để gán vai trò `teacher` trong bảng `users` (hỗ trợ cấp quyền trước cả khi giáo viên đăng nhập lần đầu; `google_sub` tự gắn ở lần đăng nhập đầu tiên).
2. **Bước 2 – Giáo viên tạo lớp & nhận link đăng ký riêng:**
   - Khi giáo viên tạo lớp (VD: `11A3 – 2026-2027`), hệ thống tự sinh mã `invite_token` duy nhất tạo thành **1 đường link đăng ký riêng** (`/join/<invite_token>`).
   - Giáo viên có thể **tắt/mở** nhận đăng ký (`invite_open`) hoặc **tạo lại link mới** (vô hiệu hóa link cũ nếu bị chia sẻ ra ngoài lớp).
3. **Bước 3 – Học sinh đăng ký qua link:**
   - Học sinh mở link nhận từ giáo viên → **bắt buộc đăng nhập bằng Google Account**.
   - **Chỉ cần nhập 2 thông tin:** **Họ và tên** (`full_name`) và **Số điện thoại** (`phone`).
   - **Email** lấy tự động từ Google Account (không cho sửa).
   - **Lớp / Trường / Năm học** tự động ánh xạ từ link lớp (`invite_token → classes`) nên không phải nhập lại.
   - Hệ thống tạo yêu cầu ở trạng thái `pending`.
4. **Bước 4 – Giáo viên duyệt danh sách:**
   - Giáo viên mở tab **Duyệt học sinh** của lớp và xử lý từng em:
     - Nhấn **"Cho vào lớp"** → chuyển `status = 'approved'`, mở khóa Chương 1, gửi email chào mừng.
     - Nếu thông tin chưa đạt → **nhắn riêng yêu cầu bổ sung** (VD: *"Em vui lòng ghi đầy đủ họ tên có dấu và kiểm tra lại số điện thoại 10 chữ số"*) → chuyển `status = 'needs_revision'` kèm `revision_note`, gửi email + hiển thị lời nhắn ngay khi học sinh mở web để em chỉnh sửa và gửi lại.

### Phân quyền 3 cấp (`users.role`)
- **`admin`:** Cấp/thu hồi quyền `teacher`, xem tổng quan các lớp đang hoạt động.
- **`teacher`:** Chỉ tạo và quản lý lớp do chính mình phụ trách (`classes.teacher_id = currentUser.id`); duyệt học sinh; cấu hình chương và xem điểm lớp mình. Không xem được học sinh của giáo viên khác.
- **`student`:** Chỉ xem nội dung chương đã mở của lớp mình và kết quả làm bài của chính mình.

---

## 3. Thiết kế dữ liệu & API liên quan

```sql
CREATE TABLE users (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  google_sub  TEXT UNIQUE,                          -- điền tự động khi đăng nhập Google lần đầu
  email       TEXT UNIQUE NOT NULL,                 -- lưu chữ thường
  full_name   TEXT,
  avatar_url  TEXT,
  role        TEXT NOT NULL DEFAULT 'student'
              CHECK (role IN ('admin', 'teacher', 'student')),
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE classes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id   UUID NOT NULL REFERENCES users(id),
  name         TEXT NOT NULL,                       -- VD: '11A3'
  school_name  TEXT,
  school_year  TEXT NOT NULL,                       -- VD: '2026-2027'
  invite_token TEXT UNIQUE NOT NULL,                -- tạo link: /join/<invite_token>
  invite_open  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_classes_teacher ON classes(teacher_id);

CREATE TABLE class_members (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id      UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  full_name     TEXT NOT NULL,                      -- bắt buộc nhập khi đăng ký
  phone         TEXT NOT NULL,                      -- bắt buộc nhập (validate 10 chữ số bắt đầu bằng 0)
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'needs_revision', 'approved', 'removed')),
  revision_note TEXT,
  reviewed_by   UUID REFERENCES users(id),
  reviewed_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (class_id, student_id)
);
CREATE INDEX idx_members_class_status ON class_members(class_id, status);
```

- **Endpoints liên quan:**
  - `POST /api/admin/teachers` (`admin`)
  - `GET / POST / PATCH /api/classes` (`teacher`)
  - `POST /api/classes/join/:token` (`student`)
  - `PATCH /api/classes/:classId/members/:uid` (`teacher`)

---

## 4. Các điểm cần thảo luận & chốt

1. **Khởi tạo tài khoản Admin đầu tiên:** Đặt biến môi trường `ADMIN_EMAILS` trên server (khi email đó đăng nhập Google lần đầu sẽ tự gán quyền `admin`) hay chạy 1 câu lệnh SQL thủ công?
2. **1 học sinh có thể tham gia nhiều lớp cùng lúc không?** Thiết kế `UNIQUE (class_id, student_id)` đang cho phép (hữu ích khi học sinh đổi năm học hoặc học thêm lớp ôn thi khác). Có cần giới hạn 1 học sinh chỉ được `approved` ở tối đa 1 lớp đang hoạt động không?
3. **Nút "Duyệt tất cả" (bulk approve):** Có cần thêm nút duyệt hàng loạt cho các lớp đông (40–50 học sinh) hay chỉ duyệt từng em để tránh duyệt nhầm?
4. **Học sinh đã `approved` có được tự sửa Họ tên / SĐT không,** hay phải nhờ giáo viên sửa / mở lại để tránh đổi tên sau khi có điểm?
5. **Chính sách gỡ học sinh khỏi lớp (`removed`):** Khi chuyển sang `removed`, có cần giữ nguyên lịch sử bài làm trong `attempts` để đối chiếu về sau không? (Khuyên giữ.)
