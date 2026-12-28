# 03 – Quy trình quản lý Admin – Giáo viên – Lớp – Học sinh

> Tài liệu con của [Solution.md](../Solution.md) · **Bao phủ Vấn đề #3** trong [Problem.md](../Problem.md) _(Chưa kiểm soát danh tính khi học sinh đăng ký)_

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
     - Nếu thông tin chưa đạt → **nhắn riêng yêu cầu bổ sung** (VD: _"Em vui lòng ghi đầy đủ họ tên có dấu và kiểm tra lại số điện thoại 10 chữ số"_) → chuyển `status = 'needs_revision'` kèm `revision_note`, gửi email + hiển thị lời nhắn ngay khi học sinh mở web để em chỉnh sửa và gửi lại.

### Phân quyền 3 cấp (`users.role`)

- **`admin`:** Cấp/thu hồi quyền `teacher`, xem tổng quan các lớp đang hoạt động.
- **`teacher`:** Chỉ tạo và quản lý lớp do chính mình phụ trách (`classes.teacher_id = currentUser.id`); duyệt học sinh; cấu hình chương và xem điểm lớp mình. Không xem được học sinh của giáo viên khác.
- **`student`:** Chỉ xem nội dung chương đã mở của lớp mình và kết quả làm bài của chính mình.

---


## 3. Giao diện màn hình quản lý hợp nhất (`/manage`)

Màn hình `/manage` dùng chung cho cả **Admin** và **Giáo viên**, thiết kế theo **bố cục chuyên nghiệp phong cách Microsoft Office / Microsoft 365** (gọn gàng, ưu tiên bảng dữ liệu và thao tác rõ ràng, tương thích Sáng/Tối và responsive trên điện thoại).

### 3.1. Bố cục tổng thể (Office-style Shell)

- **Thanh tiêu đề trên cùng (Top Bar, cao ~56px):**
  - Bên trái: biểu tượng ứng dụng + tên khu vực (_Quản lý – Vật lí 11_) và nút thu gọn menu (trên màn hình nhỏ).
  - Bên phải: liên kết nhanh **`← Về trang học`**, nút đổi Sáng/Tối, và thông tin tài khoản Google đang đăng nhập kèm badge vai trò (`Quản trị viên` / `Giáo viên`).
- **Panel điều hướng bên trái (Left Navigation Sidebar, rộng ~240–260px):**
  - Liệt kê các mục chức năng mà vai trò hiện tại được phép dùng (ẩn hoàn toàn mục không thuộc quyền).
  - Mục đang chọn có **nền tô nhẹ + vạch nhấn dọc bên trái** kiểu Fluent/Office.
  - Hiển thị **badge đếm nhanh** (VD: số học sinh đang ở trạng thái `pending` chờ duyệt ngay cạnh mục _Danh sách lớp_).
  - Trên điện thoại/màn hình hẹp (< 768px): tự động thu gọn thành ngăn kéo (drawer) mở bằng nút menu.
- **Vùng làm việc chi tiết bên phải (Right Detail View):**
  - **Command Bar (thanh thao tác phía trên):** tiêu đề chức năng, nút hành động chính (VD: _+ Thêm giáo viên_, _+ Tạo lớp mới_, _Lưu cấu hình_, _Xuất Excel_), bộ lọc nhanh (**Lớp**, **Chương / Chuyên đề**, **Trạng thái**) và ô tìm kiếm.
  - **Nội dung chính:** bảng dữ liệu sạch sẽ (có phân cách dòng mảnh, header cố định khi cuộn) hoặc thẻ chi tiết; các thao tác tạo/sửa/nhắn yêu cầu bổ sung mở trong panel trượt bên phải hoặc hộp thoại gọn thay vì chuyển trang rườm rà.
- **Kiểm soát truy cập `/manage`:**
  - Chưa đăng nhập → hiện màn hình yêu cầu đăng nhập bằng Google Account.
  - Tài khoản `student` (kể cả giáo viên vừa bị tạm gỡ quyền) → chặn hiển thị dữ liệu quản lý và báo không có quyền truy cập kèm nút quay lại trang học.

### 3.2. Phân quyền hiển thị menu bên trái theo vai trò

| Mục chức năng trên panel trái |   `admin`    | `teacher` | Ghi chú                                                    |
| ----------------------------- | :----------: | :-------: | ---------------------------------------------------------- |
| **Danh sách giáo viên**       |      ✅      |     —     | Chỉ Admin quản lý cấp / tạm gỡ / khôi phục quyền giáo viên |
| **Danh sách lớp**             | _(tùy chọn)_ |    ✅     | Quản lý lớp do mình phụ trách & duyệt học sinh chờ vào lớp |
| **Giao bài**                  | _(tùy chọn)_ |    ✅     | Cấu hình bài test phải hoàn thành & điểm tối thiểu mỗi bài |
| **Tiến độ**                   | _(tùy chọn)_ |    ✅     | Bảng ma trận theo dõi tiến độ học tập theo lớp & chương    |

> Nếu tài khoản `admin` đồng thời trực tiếp giảng dạy các lớp riêng, có thể bật hiển thị thêm 3 mục của Giáo viên (khi đó Admin quản lý lớp do chính mình tạo, tương tự một giáo viên).

### 3.3. Mô tả chi tiết 4 chức năng bên vùng phải

#### 1. `(Admin) Danh sách giáo viên`

- **Thanh thao tác:** ô tìm kiếm theo email/tên, bộ lọc trạng thái (_Tất cả / Đang hoạt động / Chưa đăng nhập / Đã tạm gỡ quyền_), nút **`+ Thêm giáo viên`**.
- **Bảng dữ liệu:** Họ tên · Email Google · Trạng thái · Số lớp phụ trách · Ngày cấp quyền · Thao tác.
- **Thêm giáo viên mới:** nhập địa chỉ Google Account (email) và tên gợi nhớ (tùy chọn) → tạo hoặc nâng quyền `role = 'teacher'` (hỗ trợ cấp trước cả khi giáo viên đăng nhập lần đầu).
- **Tạm gỡ quyền giáo viên (không mất dữ liệu):**
  - Bấm **"Tạm gỡ quyền"** (có hộp thoại xác nhận) → hệ thống **không xóa** tài khoản, lớp học, học sinh, cấu hình bài giao hay điểm số (`classes`, `class_members`, `class_chapter_tests`, `attempts` giữ nguyên 100%).
  - Chỉ hạ `role` tạm về `'student'` và ghi mốc `teacher_revoked_at = NOW()` để thu hồi ngay quyền truy cập `/manage` (nhờ middleware `requireAuth` luôn kiểm tra lại DB).
  - Giáo viên vẫn hiển thị trong danh sách với nhãn **Đã tạm gỡ quyền** để Admin có thể bấm **"Khôi phục quyền"** bất cứ lúc nào (xóa `teacher_revoked_at`, đặt lại `role = 'teacher'`) — toàn bộ lớp học và lịch sử trước đó trở lại nguyên vẹn.

#### 2. `(Giáo viên) Danh sách lớp`

- **Danh sách lớp + nút `+ Tạo lớp mới`:** nhập Tên lớp (VD: `11A3`), Trường, Năm học (VD: `2026-2027`).
- **Thông tin & Link đăng ký của lớp đang chọn:**
  - Hiển thị đường link đăng ký riêng (`/join/<invite_token>`) kèm 3 nút thao tác: **Sao chép link**, **Bật / Tắt nhận đăng ký** (`invite_open`), và **Tạo lại link mới** (vô hiệu hóa link cũ nếu bị chia sẻ ra ngoài).
- **Danh sách học sinh đăng ký chờ duyệt (hiển thị ngay trong chi tiết lớp):**
  - Các tab lọc trạng thái: **Chờ duyệt (`pending`)** kèm badge số lượng · **Cần bổ sung (`needs_revision`)** · **Đã vào lớp (`approved`)** · **Đã gỡ (`removed`)**.
  - Các cột: Họ và tên · Email Google · Số điện thoại · Thời gian gửi · Trạng thái · Thao tác.
  - Thao tác trên từng học sinh:
    - **`Cho vào lớp`**: chuyển `status = 'approved'`, mở khóa Chương 1 và gửi email chào mừng.
    - **`Yêu cầu bổ sung`**: mở ô nhập `revision_note` gửi riêng cho học sinh (chuyển `status = 'needs_revision'`), gửi email và hiển thị lời nhắn ngay khi em mở web để chỉnh sửa gửi lại.
    - **`Gỡ khỏi lớp`** (với học sinh đã duyệt): chuyển `status = 'removed'`, giữ nguyên lịch sử bài làm trong `attempts`.

#### 3. `(Giáo viên) Giao bài`

- **Thanh lọc:** chọn **Lớp** và **Chương / Chuyên đề** (`ch1`..`ch4`, `cd1`..`cd3`).
- **Bảng cấu hình bài test trong chương** (chọn từ kho JSON phía server, giáo viên không tự soạn câu hỏi mới):
  - Các cột: **Bật giao bài** (`is_active`, công tắc) · **Tên bài test** (kiểm tra nhanh / kiểm tra chương) · **Loại bài** · **Bắt buộc để qua chương** (`is_required`) · **Điểm tối thiểu để đạt** (`pass_score`, VD `5.0`, `6.5`, `8.0`) · **Thứ tự cột** (`sort_order`).
- **Hành động:** nút **`Lưu cấu hình`** ghi xuống `class_chapter_tests` (bài tắt `is_active = FALSE` vẫn giữ nguyên lịch sử bài làm cũ); chi tiết nghiệp vụ xem [04-ma-tran-va-cau-hinh-chuong.md](./04-ma-tran-va-cau-hinh-chuong.md).

#### 4. `(Giáo viên) Tiến độ`

- **Thanh lọc & thao tác:** chọn **Lớp**, **Chương / Chuyên đề**, ô tìm kiếm tên học sinh, lọc (_Tất cả / Đã đạt / Chưa đạt / Chưa làm_) và nút **`Xuất Excel (.xlsx)`**.
- **Bảng ma trận tiến độ:**
  - Cột đầu tiên cố định khi cuộn ngang: **Họ và tên** + nhãn trạng thái hoàn thành chương (**Đạt** / **Chưa đạt**).
  - Các cột tiếp theo: từng bài test đang bật trong chương, hiển thị **điểm cao nhất** và màu trạng thái (Xanh: Đạt · Đỏ: Chưa đạt · Xám: Chưa làm).
- **Chi tiết & ngoại lệ:** bấm vào từng ô điểm để mở panel xem lịch sử các lần làm bài, thời gian làm và chi tiết đúng/sai; có nút **`Mở khóa ngoại lệ`** chương cho học sinh đặc biệt (`class_chapter_overrides`). Chi tiết xem [04-ma-tran-va-cau-hinh-chuong.md](./04-ma-tran-va-cau-hinh-chuong.md) và [05-mo-khoa-tuan-tu-chuong.md](./05-mo-khoa-tuan-tu-chuong.md).

---

## 4. Thiết kế dữ liệu & API liên quan

```sql
CREATE TABLE users (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  google_sub         TEXT UNIQUE,                   -- điền tự động khi đăng nhập Google lần đầu
  email              TEXT UNIQUE NOT NULL,          -- lưu chữ thường
  full_name          TEXT,
  avatar_url         TEXT,
  role               TEXT NOT NULL DEFAULT 'student'
                     CHECK (role IN ('admin', 'teacher', 'student')),
  teacher_revoked_at TIMESTAMPTZ,                   -- khác NULL = đã từng là GV nhưng đang tạm gỡ quyền (giữ nguyên dữ liệu)
  is_active          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  - `GET / POST / PATCH /api/admin/teachers` (`admin`) — liệt kê giáo viên (gồm cả GV đang tạm gỡ quyền), thêm mới bằng Google Account, tạm gỡ / khôi phục quyền không mất dữ liệu.
  - `GET / POST / PATCH /api/classes` (`teacher`) — danh sách, tạo lớp mới, bật/tắt `invite_open` hoặc sửa thông tin lớp.
  - `POST /api/classes/:classId/regenerate-invite` (`teacher`) — tạo lại `invite_token` mới, vô hiệu hóa link cũ.
  - `GET /api/classes/:classId/members` (`teacher`) — danh sách học sinh đăng ký theo lớp & trạng thái (`pending` / `needs_revision` / `approved` / `removed`).
  - `POST /api/classes/join/:token` (`student`) — học sinh gửi yêu cầu vào lớp qua link đăng ký.
  - `PATCH /api/classes/:classId/members/:uid` (`teacher`) — duyệt **"Cho vào lớp"**, **yêu cầu bổ sung** kèm `revision_note`, hoặc gỡ khỏi lớp.
  - Cấu hình **Giao bài** & bảng ma trận **Tiến độ**: dùng các API trong [04-ma-tran-va-cau-hinh-chuong.md](./04-ma-tran-va-cau-hinh-chuong.md) và [05-mo-khoa-tuan-tu-chuong.md](./05-mo-khoa-tuan-tu-chuong.md).

---

## 5. Các điểm cần thảo luận & chốt

1. **Khởi tạo tài khoản Admin đầu tiên:** Đặt biến môi trường `ADMIN_EMAILS` trên server (khi email đó đăng nhập Google lần đầu sẽ tự gán quyền `admin`) hay chạy 1 câu lệnh SQL thủ công?
2. **1 học sinh có thể tham gia nhiều lớp cùng lúc không?** Thiết kế `UNIQUE (class_id, student_id)` đang cho phép (hữu ích khi học sinh đổi năm học hoặc học thêm lớp ôn thi khác). Có cần giới hạn 1 học sinh chỉ được `approved` ở tối đa 1 lớp đang hoạt động không?
3. **Nút "Duyệt tất cả" (bulk approve):** Có cần thêm nút duyệt hàng loạt cho các lớp đông (40–50 học sinh) hay chỉ duyệt từng em để tránh duyệt nhầm?
4. **Học sinh đã `approved` có được tự sửa Họ tên / SĐT không,** hay phải nhờ giáo viên sửa / mở lại để tránh đổi tên sau khi có điểm?
5. **Chính sách gỡ học sinh khỏi lớp (`removed`):** Khi chuyển sang `removed`, có cần giữ nguyên lịch sử bài làm trong `attempts` để đối chiếu về sau không? (Khuyên giữ.)
