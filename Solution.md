# Giải pháp nâng cấp trang web học Vật lí 11

---

## 1. Tổng quan chức năng hiện tại của trang web

Trang web **Học Vật lí với thầy Phùng Nhật Anh** (Vật lí 11 – GDPT 2018) hiện là ứng dụng web tĩnh (SPA + PWA) với 7 nhóm chức năng chính (xem chi tiết tại [PROMPT.MD](./PROMPT.MD)). Bảng dưới tóm tắt từng nhóm và định hướng xử lý khi nâng cấp:

| #   | Nhóm chức năng                                                       | Mô tả ngắn gọn                                                                                                                                                              | Định hướng khi nâng cấp                                                                                                                                                                                            |
| --- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | **Học liệu & Bài giảng** (4 chương + 3 chuyên đề = 25 bài)           | Kiến thức song ngữ Việt – Anh, video minh họa, ví dụ có gợi ý/lời giải, bài giảng PowerPoint (`bai_giang/*.pptx`), bài tóm tắt AI tiêu biểu (PDF), kiểm tra nhanh 5 câu/bài | **Giữ nguyên** nội dung tự học; **chuyển file `.pptx` (185 MB) sang link tải Google Drive**; **nâng cấp** bài kiểm tra nhanh/bài tập tính điểm chương sang chấm trên máy chủ & áp dụng mở khóa tuần tự theo chương |
| 2   | **Phòng thí nghiệm ảo** (`#/lab`)                                    | 25 thí nghiệm mô phỏng tương tác (Canvas/JS, hỗ trợ song ngữ) + liên kết 10 mô phỏng PhET (Đại học Colorado)                                                                | **Giữ nguyên**                                                                                                                                                                                                     |
| 3   | **Ôn tập & Đề kiểm tra** (`#/exams`, `#/test/:id`)                   | 7 bài kiểm tra chương/chuyên đề tính giờ, các đề ôn tập 3 phần (trắc nghiệm nhiều lựa chọn, đúng/sai bậc thang, trả lời ngắn/tự luận) và kho PDF tải về (`docs/*.pdf`)      | **Giữ nguyên** kho PDF & cấu trúc đề; **nâng cấp** các đề tính điểm sang lưu đáp án bảo mật trong JSON phía server và chấm trên Backend API                                                                        |
| 4   | **Đánh giá theo hướng PISA** (`#/pisa`, `#/pisacd`, `#/pisahs`)      | Bộ bài kiểm tra PISA có rubric tự đánh giá & phân tích 4 tiêu chí (TC1–TC4), chuyên đề giáo viên và hướng dẫn học sinh                                                      | **Giữ nguyên** cấu trúc; các bài PISA gán làm điều kiện chương có thể chuyển phần câu đóng lên chấm ở máy chủ                                                                                                      |
| 5   | **Trò chơi & Đấu trường thi đua** (`#/games`, `#/thi`)               | Game giải đố vật lí theo bài (tính sao) và Đấu trường nhiều máy qua mã PIN (3 chế độ: Ôn PISA GV, Thi cá nhân HS, Leo núi tri thức 4 đội)                                   | **Giữ nguyên** (tạm giữ nguyên không động tới trong đợt nâng cấp này)                                                                                                                                              |
| 6   | **Tài khoản, Tiến độ & Trang giáo viên** (`#/progress`, `#/teacher`) | Đăng nhập, đồng bộ kết quả học tập, nộp mã kết quả dự phòng qua Google Forms, trang giáo viên tải điểm/phân tích PISA/xuất `.xlsx`                                          | **Nâng cấp trọng tâm:** chuyển sang Google OAuth + **Backend API & PostgreSQL**, quy trình Admin – GV – Lớp (link đăng ký) – Duyệt **"Cho vào lớp"**, trang ma trận theo từng chương và gửi email tự động          |
| 7   | **Tiện ích giao diện & PWA**                                         | Song ngữ Việt – Anh (`VI`), nhạc nền Web Audio API, giao diện Sáng/Tối, cài đặt PWA và hỗ trợ học offline                                                                   | **Giữ nguyên** (riêng phần làm bài kiểm tra chính thức cần có mạng để máy chủ phát đề & chấm điểm)                                                                                                                 |

---

## 2. Phạm vi & Mục tiêu

### Các vấn đề trong [Problem.md](./Problem.md) được giải quyết

1. **Vấn đề 1:** Đáp án và lời giải nằm công khai ngay trong tệp trang web (`js/data*.js`, `js/exams_data.js`, `js/pisa_data.js`).
2. **Vấn đề 2:** Chấm điểm trên máy học sinh thay vì máy chủ (có thể bị can thiệp điểm hoặc tạo mã kết quả giả).
3. **Vấn đề 3:** Chưa kiểm soát danh tính khi học sinh đăng ký (tự nhập tên/lớp/trường tùy ý, không qua bước duyệt).

### Các tính năng mới được bổ sung

1. **Thông báo qua Email tự động:**
   - **Học sinh:** nhận email báo kết quả ngay sau khi nộp bài (kèm thông báo khi mở khóa chương tiếp theo, hoặc khi được duyệt vào lớp / cần bổ sung hồ sơ).
   - **Giáo viên:** nhận email tổng hợp vào **6 mốc giờ mỗi ngày (`00:00, 06:00, 12:00, 15:00, 18:00, 21:00` – giờ Việt Nam)**, **chỉ gửi khi có thay đổi** trạng thái hoàn thành bài tập chương của học sinh.
2. **Mở khóa tuần tự theo chương:** học sinh phải hoàn thành chương trước theo ngưỡng giáo viên quy định mới được mở chương sau.
3. **Đơn giản hóa quy trình quản lý Admin – Giáo viên – Lớp – Học sinh** gồm 4 bước rõ ràng:
   - **Bước 1 (Admin):** Cấp quyền giáo viên cho các tài khoản Google (Google Account).
   - **Bước 2 (Giáo viên):** Tạo lớp học; mỗi lớp tạo ra sẽ có **1 đường link đăng ký riêng**.
   - **Bước 3 (Học sinh):** Nhận link đăng ký từ giáo viên, **đăng nhập bằng Google Account** rồi chỉ cần nhập **Tên** và **SĐT** (Email lấy từ Google Account; Lớp/Trường/Năm học tự động ánh xạ từ link lớp) và gửi yêu cầu vào lớp.
   - **Bước 4 (Giáo viên duyệt):** Xem lại danh sách học sinh đăng ký và nhấn nút **"Cho vào lớp"**; nếu thông tin chưa đạt thì nhắn riêng để học sinh bổ sung lại.
4. **Trang quản lý riêng theo từng chương cho giáo viên:** bảng ma trận (cột đầu là tên học sinh, các cột sau là từng bài tập trong chương), cho phép giáo viên **thêm/bớt bài test** (từ kho JSON có sẵn) và **cấu hình điểm tối thiểu để đạt** cho từng bài.
5. **Chống mất tiến độ làm bài (Auto-save & Resume):** lưu nháp 2 lớp và tự khôi phục bài đang làm nếu học sinh chuyển tab, đóng xuống nền hoặc bị trình duyệt kill page giữa chừng (vẫn giữ nguyên giới hạn thời gian phía server).

> **Ngoài phạm vi đợt này:** Các vấn đề khác trong [Problem.md](./Problem.md) (sửa lỗi nhúng PhET/link cứng, bảo mật phòng Đấu trường `#/thi`, tối ưu tải trang/bundler) sẽ xử lý ở đợt riêng để tránh dàn trải.

### Tài liệu giải pháp chi tiết theo thứ tự ưu tiên (`00` → `07`)

| #   | Vấn đề                                                                                            | Tài liệu thảo luận                                                                     | Bao phủ vấn đề cũ ([Problem.md](./Problem.md)) |
| --- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 00  | **Core Platform** – Migrate hạ tầng & dựng lõi **Node.js + Hono** (DB, Auth, Mailer, Cron, Drive) | [00-core-platform.md](./solutions/00-core-platform.md)                                 | Nền tảng cho **03, 06, 07**                    |
| 01  | Chuẩn hóa dữ liệu học liệu từ JS sang JSON phía server                                            | [01-chuan-hoa-du-lieu-json.md](./solutions/01-chuan-hoa-du-lieu-json.md)               | Vấn đề 1 _(lộ đáp án công khai ở frontend)_    |
| 02  | Chống mất tiến độ (Auto-save & Resume) & Chấm điểm máy chủ                                        | [02-chong-mat-tien-do-auto-save.md](./solutions/02-chong-mat-tien-do-auto-save.md)     | Vấn đề 2 _(chấm điểm trên máy HS)_             |
| 03  | Quy trình quản lý Admin – Giáo viên – Lớp – Học sinh (4 bước)                                     | [03-quan-ly-admin-gv-lop-hs.md](./solutions/03-quan-ly-admin-gv-lop-hs.md)             | Vấn đề 3 _(chưa kiểm soát danh tính HS)_       |
| 04  | Trang quản lý chương học của Giáo viên & Cấu hình bài test                                        | [04-ma-tran-va-cau-hinh-chuong.md](./solutions/04-ma-tran-va-cau-hinh-chuong.md)       | —                                              |
| 05  | Mở khóa tuần tự theo chương                                                                       | [05-mo-khoa-tuan-tu-chuong.md](./solutions/05-mo-khoa-tuan-tu-chuong.md)               | —                                              |
| 06  | Thông báo Email tự động cho Học sinh & Giáo viên (6 mốc giờ)                                      | [06-email-thong-bao.md](./solutions/06-email-thong-bao.md)                             | —                                              |
| 07  | Chuyển tài liệu PDF/PPTX sang Google Drive & Claude Code MCP                                      | [07-luu-tru-tai-lieu-google-drive.md](./solutions/07-luu-tru-tai-lieu-google-drive.md) | —                                              |

---

## 3. Kiến trúc tổng thể đề xuất

Loại bỏ hoàn toàn cơ sở dữ liệu NoSQL cũ và dịch vụ serverless ràng buộc theo nhà cung cấp cũ. Hệ thống chuyển sang kiến trúc **Web + Backend API trên Vercel** kết hợp **PostgreSQL** (Supabase hoặc Neon) và **Google OAuth**:

- **Web & Backend API (Vercel – Node.js / Hono):** Phục vụ giao diện hiện có (`public/`) và cung cấp REST API bảo mật (kiểm tra quyền, phát đề không kèm đáp án, lưu nháp/khôi phục, chấm điểm, duyệt lớp, cấu hình chương, xuất bảng ma trận).
- **Đăng nhập (Google OAuth / Google Identity Services + JWT Cookie):** Xác thực `id_token` của Google Account ở backend Hono (`google-auth-library`), lưu vai trò `admin` / `teacher` / `student` trong bảng `users`.
- **Cơ sở dữ liệu (PostgreSQL – Supabase hoặc Neon):** Lưu toàn bộ **dữ liệu động trong 8 bảng chuẩn hóa** (người dùng, lớp, danh sách duyệt, cấu hình bài test theo lớp × chương, ngoại lệ mở khóa, lượt làm bài, sự kiện thay đổi, nhật ký email).
- **Kho học liệu & Đề thi JSON (chỉ phía server):** Tệp JSON nằm ngoài thư mục `public/` (quản lý trực tiếp trong source code & Git; **chỉ người quản lý source code mới thêm/sửa bài test**, không cần lưu/backup trong database và không phải chạy script seed).
- **Lập lịch (Upstash QStash – Vercel Marketplace):** Gọi endpoint `/api/cron/teacher-digest` kèm khóa bí mật `CRON_SECRET` đúng 6 mốc giờ cố định theo múi giờ `Asia/Ho_Chi_Minh`.
- **Dịch vụ Email (Gmail SMTP Free):** Gửi email kết quả tức thì cho học sinh, email duyệt/yêu cầu bổ sung và email tổng hợp cho giáo viên (miễn phí **500 email/ngày**, ~15.000/tháng, không cần mua tên miền riêng — dùng 1 Gmail phụ bật xác minh 2 bước + App Password).

---

## 4. Giải pháp chi tiết theo từng hạng mục

### 4.1. Chống lộ đáp án, chấm điểm máy chủ & chống mất tiến độ (Giải quyết Vấn đề 1 & 2)

**Nguyên tắc cốt lõi:** Trình duyệt của học sinh **không bao giờ nhận được đáp án đúng** trước khi nộp bài, và **không tự gửi điểm số** lên máy chủ.

- **Bảo vệ đáp án ở tầng server:**
  - Mọi câu hỏi, `answerKey` và `explanation` nằm trong tệp JSON phía server (`server-data/tests/*.json`, **không đặt trong `public/`** để trình duyệt không tải trực tiếp được). Chỉ người quản lý source code mới thêm/sửa dữ liệu đề thi.
  - API phát đề (`POST /api/attempts/start`) lọc bỏ hoàn toàn `answerKey` và `explanation` trước khi trả về trình duyệt.
- **Quy trình làm bài 2 bước qua Backend API:**
  1. **Bắt đầu làm bài (`POST /api/attempts/start`):**
     - Máy chủ kiểm tra học sinh đã được duyệt vào lớp (`class_members.status = 'approved'`) và đã mở khóa chương đó chưa.
     - Tạo bản ghi `attempts` trạng thái `in_progress` (lưu `chapter_code`, `test_code`, `started_at`, `expires_at`, `question_order`).
     - Đọc đề từ JSON phía server, trộn thứ tự câu/đáp án và trả về **không kèm đáp án**.
  2. **Nộp bài (`POST /api/attempts/:id/submit`):**
     - Học sinh chỉ gửi **lựa chọn của mình** (`answers_json`), không gửi điểm.
     - Máy chủ kiểm tra đúng chủ bài làm, trạng thái `in_progress`, và kiểm tra thời gian nộp có hợp lệ theo `expires_at` (có thể cộng thêm khoảng trễ mạng ~30–60 giây).
     - Máy chủ đọc `answerKey` từ JSON phía server, chấm điểm (hỗ trợ trắc nghiệm 4 lựa chọn, đúng/sai bậc thang `0,1 / 0,25 / 0,5 / 1,0`, trả lời ngắn), lưu điểm chính thức vào `attempts`.
     - So sánh với kết quả cao nhất trước đó & `pass_score` để ghi sự kiện vào `chapter_change_events`, đồng thời trả về điểm số kèm đáp án/lời giải **sau khi đã nộp**.
- **Chống mất tiến độ khi chuyển tab / bị kill page (Auto-save & Resume):**
  - **Lưu nháp 2 lớp:**
    - _Trên trình duyệt (`localStorage`):_ lưu tức thời (0 ms) `{ attemptId, answers, currentQuestion, updatedAt }` mỗi lần học sinh chọn/đổi đáp án để không mất câu vừa bấm kể cả khi rớt mạng đột ngột.
    - _Trên máy chủ (`PATCH /api/attempts/:id/draft`):_ gom gửi (debounce 5–10 giây) khi có thay đổi; đồng thời bắt sự kiện `visibilitychange` (`hidden`) và `pagehide` dùng `fetch(..., { keepalive: true })` (hoặc `navigator.sendBeacon`) để đẩy bản nháp cuối lên `attempts.answers_json` trước khi trình duyệt đóng băng/kill tab.
  - **Khôi phục tự động (Resume) qua `POST /api/attempts/start`:** mỗi học sinh chỉ có tối đa 1 lượt `in_progress` cho mỗi bài test (`uq_attempts_in_progress`):
    - _Chưa có lượt `in_progress`:_ tạo bài mới, gán `expires_at = started_at + timeLimitSec`.
    - _Đang có lượt `in_progress` và còn giờ (`NOW() < expires_at`):_ trả lại đúng `attemptId`, `question_order` cũ, `answers_json` trên server và `remainingSec = expires_at - NOW()`. Trình duyệt ưu tiên bản `localStorage` của đúng `attemptId` nếu `updatedAt` mới hơn rồi đồng bộ ngược lên server.
    - _Đang có lượt `in_progress` nhưng đã hết giờ (`NOW() >= expires_at`):_ máy chủ **tự động chấm điểm (`auto-submit`)** dựa trên `answers_json` đã lưu nháp gần nhất, cập nhật `status = 'submitted'`, gửi email kết quả và trả màn hình điểm (học sinh không mất điểm các câu đã làm nhưng không thể kéo dài thời gian).
  - **Đồng hồ đếm ngược chuẩn trên điện thoại:** khi nhận `remainingSec` từ server, tính mốc tuyệt đối `deadlineMs = Date.now() + remainingSec * 1000` và hiển thị `Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000))` thay vì trừ `left--` bằng `setInterval`, tránh bị đứng đồng hồ khi iOS/Android tạm dừng tab nền.
- **Lưu ý chuyển đổi dữ liệu cũ:**
  - Các bài kiểm tra/đề thi dùng để **tính điều kiện qua chương hoặc lấy điểm** phải gỡ đáp án khỏi mã nguồn frontend (`js/data*.js`, `js/exams_data.js`, `js/pisa_data.js`) và chuyển sang JSON phía server (`server-data/tests/*.json`).
  - Phần **kiến thức, thí nghiệm ảo, game minh họa và ví dụ có gợi ý** dùng để tự học có thể giữ nguyên ở frontend cho nhanh và tiết kiệm tài nguyên.

---

### 4.2. Quy trình quản lý Admin – Giáo viên – Lớp – Học sinh (Giải quyết Vấn đề 3 + Yêu cầu mới)

Loại bỏ hoàn toàn form đăng ký tự do email/mật khẩu cũ và danh sách `TEACHER_EMAILS` ghi cứng. Mọi người dùng **đăng nhập bằng Google Account** để xác thực email thật.

- **Quy trình vận hành 4 bước:**
  1. **Bước 1 – Admin cấp quyền:** Admin vào trang quản trị, nhập địa chỉ Google Account của giáo viên để gán vai trò `teacher` trong bảng `users` (hỗ trợ cấp quyền trước cả khi giáo viên đăng nhập lần đầu; `google_sub` tự gắn khi đăng nhập).
  2. **Bước 2 – Giáo viên tạo lớp & lấy link:** Khi giáo viên tạo lớp (VD: `11A3 – 2026-2027`), hệ thống tự sinh mã `invite_token` duy nhất tạo thành **1 đường link đăng ký riêng** (`/join/<invite_token>`). Giáo viên có thể **tắt/mở** nhận đăng ký (`invite_open`) hoặc **tạo lại link mới** (vô hiệu hóa link cũ nếu bị lộ ra ngoài lớp).
  3. **Bước 3 – Học sinh đăng ký qua link:** Học sinh mở link nhận từ giáo viên → **bắt buộc đăng nhập bằng Google Account** → chỉ cần nhập **Họ và tên** và **Số điện thoại** (email lấy tự động từ Google Account, không cho sửa; thông tin **Lớp, Trường, Năm học** tự động ánh xạ từ link lớp `invite_token` nên không cần nhập lại) → gửi yêu cầu vào lớp (`class_members.status = 'pending'`).
  4. **Bước 4 – Giáo viên duyệt danh sách:** Giáo viên vào tab **Duyệt học sinh** của lớp, xem lại từng em:
     - Nhấn **"Cho vào lớp"**: cập nhật `status = 'approved'`, mở khóa Chương 1, gửi email chào mừng.
     - Nếu chưa đạt → **nhắn riêng yêu cầu bổ sung** (VD: _"Em vui lòng ghi đầy đủ họ tên có dấu và kiểm tra lại số điện thoại 10 chữ số"_): cập nhật `status = 'needs_revision'` kèm `revision_note`, gửi email + hiển thị lời nhắn ngay khi học sinh mở web để em chỉnh sửa và gửi lại.
- **Phân quyền 3 cấp rõ ràng** (lưu trong cột `users.role`, kiểm tra ở middleware Backend API):
  - **`admin`:** Quản lý danh sách giáo viên, cấp/thu hồi quyền `teacher`, xem tổng quan các lớp đang hoạt động.
  - **`teacher`:** Chỉ tạo và quản lý lớp do chính mình phụ trách (`classes.teacher_id = currentUser.id`); duyệt học sinh; cấu hình chương và theo dõi tiến độ lớp mình. Không xem được học sinh của giáo viên khác.
  - **`student`:** Chỉ xem nội dung bài học/chương đã mở của lớp mình và lịch sử làm bài của chính mình.

---

### 4.3. Trang quản lý chương học của Giáo viên & Cấu hình bài test

Mỗi lớp sẽ có **trang quản lý riêng cho từng chương** (Chương 1, 2, 3, 4 và các Chuyên đề) gồm 2 khu vực chính:

#### A. Bảng ma trận theo dõi tiến độ (`Học sinh × Bài tập`)

| Học sinh      | Trạng thái chương | Bài test 1 (đạt ≥ 7) | Bài test 2 (đạt ≥ 6) | Kiểm tra chương (đạt ≥ 5) |
| ------------- | ----------------- | -------------------- | -------------------- | ------------------------- |
| Nguyễn Văn An | ✅ Đạt            | `8,5` ✅             | `7,0` ✅             | `6,5` ✅                  |
| Trần Thị Bình | ⏳ Chưa đạt       | `9,0` ✅             | `4,5` ❌             | Chưa làm                  |
| Lê Minh Châu  | ⏳ Chưa đạt       | `7,0` ✅             | Chưa làm             | Chưa làm                  |

- **Không cần nhân bản dữ liệu tiến độ:** Toàn bộ bảng ma trận được truy vấn trực tiếp từ `class_members`, `class_chapter_tests` và `attempts` bằng 1 câu `JOIN` + `GROUP BY` + `MAX(score)`; tầng API tự ghép thêm tên bài (`title`) từ JSON phía server theo `test_code`.
- **Cột đầu tiên (cố định khi cuộn ngang):** Họ tên học sinh + nhãn trạng thái hoàn thành chương (`Đạt` / `Chưa đạt`).
- **Các cột sau:** Liệt kê toàn bộ bài test đang bật (`is_active = TRUE`) trong chương đó, hiển thị **điểm cao nhất** và màu trạng thái (Xanh: Đạt · Đỏ: Chưa đạt · Xám: Chưa làm).
- **Thao tác nhanh:**
  - Bấm vào từng ô điểm để xem **lịch sử các lần làm bài**, thời gian làm và chi tiết đúng/sai của học sinh.
  - Tìm kiếm theo tên học sinh, lọc theo _Chưa đạt / Đã đạt / Chưa làm_, và xuất bảng Excel (`.xlsx`) riêng cho chương đó.

#### B. Khu vực cấu hình chương học (ngay trong trang chương)

- **Thêm / bớt bài test trong chương:**
  - Giáo viên **chọn thêm/bớt từ kho bài test có sẵn trong file JSON của chương** (không tự soạn câu hỏi mới trên web; **chỉ người quản lý source code mới được thêm/sửa bài test** trong kho JSON).
  - Bớt bài test khỏi chương bằng cách đặt `class_chapter_tests.is_active = FALSE` (lịch sử bài làm trong `attempts` vẫn giữ nguyên để không mất vết, chỉ không tính vào bảng ma trận và điều kiện qua chương).
- **Cấu hình điểm số tối thiểu để đạt (`pass_score`):**
  - Mỗi bài test có ô cấu hình `pass_score` riêng (VD: `5.0`, `6.5`, `8.0` trên thang 10) và cờ **Bắt buộc (`is_required`)** hay **Khuyến khích**.
  - Khi thay đổi cấu hình, bảng ma trận tự phản ánh ngưỡng mới ngay lập tức mà **không cần job chạy lại cả bảng**. Với học sinh đã mở khóa chương sau trước thời điểm đổi cấu hình, chính sách đề xuất là lưu bản ghi `grandfathered` trong `class_chapter_overrides` để không khóa ngược lại quyền học của các em.

---

### 4.4. Mở khóa tuần tự theo chương

- **Quy tắc mặc định:**
  - Khi được **"Cho vào lớp"** (`approved`), **Chương 1** tự động mở.
  - **Chương `k`** (thứ tự `sortOrder` định nghĩa trong `server-data/chapters/*.json`) chỉ mở khi **tất cả các bài bắt buộc (`is_required = TRUE AND is_active = TRUE`) của chương trước** đều có `MAX(score) >= pass_score` (hoặc học sinh có bản ghi ngoại lệ trong `class_chapter_overrides`).
  - Nếu một chương có **0 bài bắt buộc**, học sinh được phép sang chương tiếp theo.
  - _(Tùy chọn hỗ trợ thực tế)_ Giáo viên có nút **"Mở khóa ngoại lệ"** cho từng học sinh (`reason = 'teacher_override'`) khi cần xử lý trường hợp đặc biệt (chuyển trường, nghỉ ốm...).
- **Kiểm soát 2 lớp:**
  - **Giao diện:** Chương chưa mở hiển thị biểu tượng 🔒, kèm danh sách ngắn gọn _“Còn thiếu: Bài test 2 (cần ≥ 6,0 điểm)”_.
  - **Máy chủ:** API `POST /api/attempts/start` luôn chạy truy vấn SQL kiểm tra điều kiện mở khóa trước khi tạo lượt làm bài — kể cả khi học sinh tự gõ đường dẫn `#/test/2` cũng không thể vượt qua.

---

### 4.5. Hệ thống gửi Email thông báo

#### A. Email cho Học sinh (gửi ngay theo sự kiện)

- **Khi nộp bài xong:** gửi qua **Gmail SMTP Free** (`nodemailer` trên Node.js) sau khi lưu kết quả `attempts` (tác vụ gửi mail xử lý tách lỗi để không làm học sinh mất kết quả nếu SMTP chập chờn). Nội dung gồm: Họ tên, Lớp, Chương, Tên bài test, Điểm đạt được / Điểm tối thiểu, Trạng thái (**Đạt** / **Chưa đạt**), và thông báo nếu vừa **mở khóa chương tiếp theo**.
- **Khi giáo viên duyệt lớp:** thông báo _"Em đã được cho vào lớp …"_ kèm link vào học.
- **Khi giáo viên yêu cầu bổ sung:** gửi nguyên văn `revision_note` của giáo viên kèm link quay lại sửa thông tin.

#### B. Email tổng hợp cho Giáo viên (6 mốc giờ: `0, 6, 12, 15, 18, 21` giờ VN)

- **Lập lịch:** Gọi endpoint `POST /api/cron/teacher-digest` kèm header xác thực `CRON_SECRET` đúng các mốc `00:00`, `06:00`, `12:00`, `15:00`, `18:00`, `21:00` (`cron: "0 0,6,12,15,18,21 * * *"`, múi giờ `Asia/Ho_Chi_Minh`).
- **Cơ chế phát hiện thay đổi (không gửi email rác):**
  - Mỗi khi học sinh nộp bài làm **thay đổi trạng thái hoàn thành** bài tập chương (VD: _Chưa làm → Đạt_, _Chưa làm → Chưa đạt_, _Chưa đạt → Đạt_, tăng điểm cao nhất, hoặc _Hoàn thành cả chương_), máy chủ ghi 1 dòng vào `chapter_change_events` với `digest_batch_id = NULL`.
  - Tới mốc giờ hẹn, endpoint tổng hợp truy vấn các dòng `digest_batch_id IS NULL`, gom nhóm theo **`teacher_id → class_id → chapter_code`**:
    - Nếu giáo viên **không có thay đổi nào** kể từ lần quét trước → **KHÔNG gửi email**.
    - Nếu **có ≥ 1 thay đổi** → sinh `batch_id` mới, gửi **1 email tổng hợp gọn gàng** (nêu rõ mốc giờ, lớp, chương, danh sách học sinh cập nhật kèm trạng thái trước → sau, nổi bật các em vừa hoàn thành chương, và nút mở thẳng bảng ma trận chương đó), sau đó cập nhật `digest_batch_id` và `notified_at` trong DB.
- **Lưu vết & tra soát:** Mọi lần gửi (thành công hay lỗi) đều ghi vào `email_logs`.

---

### 4.6. Chuẩn hóa dữ liệu học liệu: từ JS sang JSON chuẩn trên máy chủ

#### A. Vấn đề của dữ liệu dạng `.js` hiện tại

Hiện toàn bộ 4 chương + 3 chuyên đề nằm trong `js/data1.js`–`js/data7.js` cùng 3 tệp song ngữ bổ trợ (`js/en_know.js`, `js/en_ex.js`, `js/en_quiz.js`). Cách lưu này gây ra 4 hạn chế lớn:

1. **Trộn lẫn nội dung bài học với đáp án & phụ thuộc hàm JS runtime:** Các tệp dùng `CH.push(...)` và gọi trực tiếp hàm `F()`, `SQ()`, `FM()`, `Q()` từ `js/core.js`. Muốn đọc dữ liệu trên backend phải chạy qua JS engine thay vì đọc trực tiếp như dữ liệu thuần.
2. **Không thể khóa nội dung chương sau ở máy chủ:** Trình duyệt tải sẵn toàn bộ `data1.js`–`data7.js` ngay khi mở trang, nên học sinh vẫn xem được toàn bộ nội dung chương chưa mở dù giao diện có ẩn.
3. **Song ngữ Việt – Anh bị xé lẻ sang 4 tệp khác nhau:** Dữ liệu của 1 bài học bị tách ra `data*.js` + `en_know.js` + `en_ex.js` + `en_quiz.js`, nối với nhau bằng chỉ số mảng vị trí — rất dễ lệch câu hoặc sai thứ tự khi chỉnh sửa.
4. **Khó kiểm tra hợp lệ & tải nặng một lần:** Không dùng được JSON Schema / Zod để validate tự động; khi mở trang chủ phải tải hết cả 7 chương thay vì tải theo từng chương (lazy-load).

#### B. Đề xuất chuyển sang JSON chuẩn (tách 2 nhóm tệp trên server)

- **Chỉ chuyển dữ liệu thuần sang JSON** (loại bỏ `data1–7.js` và `en_*.js` ở frontend sau khi chuyển đổi). **Giữ nguyên `.js`** cho mã tương tác: 25 thí nghiệm ảo (`sims*.js`) và 16 game mô phỏng (`games*.js`).
- **Tổ chức thư mục chuẩn trên server:**
  - `server-data/chapters/ch1.json`..`cd3.json`: **nội dung bài học công khai** (render sẵn công thức về HTML thuần, gộp song ngữ `{ "vi", "en" }`, **không chứa đáp án**). Backend chỉ trả JSON của chương khi học sinh đã mở khóa chương đó.
  - `server-data/tests/ch1-tests.json`..`cd3-tests.json`: **đề kiểm tra & đáp án bảo mật** (chỉ server đọc trực tiếp để phát đề & chấm điểm — **không cần bảng `tests`/`questions` và không cần seed vào PostgreSQL**; hỗ trợ mở rộng `mcq`, `true_false`, `short_answer`, `open` cho `exams_data.js` và `pisa_data.js`).
- **Quy ước ổn định mã định danh (`code`):** Vì toàn bộ bài thi được quản lý trong source code dưới dạng JSON (không lưu bảng tĩnh trong DB), một khi `chapter_code`, `test_code` hoặc `question.code` đã được lớp học sử dụng thì **không được đổi mã** để tránh làm đứt lịch sử điểm trong `attempts` và cấu hình trong `class_chapter_tests`.

#### C. Cấu trúc JSON chuẩn

**1. Nội dung chương & bài học (`chapters/ch1.json` – Public):**

```json
{
  "schemaVersion": "1.0",
  "id": 1,
  "code": "ch1",
  "kind": "chapter",
  "romanNumeral": null,
  "sortOrder": 1,
  "color": "#3b82f6",
  "icon": "〰",
  "title": { "vi": "Dao động", "en": "Oscillations" },
  "description": {
    "vi": "Dao động điều hòa, con lắc, năng lượng, cộng hưởng.",
    "en": null
  },
  "chapterTestCode": "ch1-test",
  "lessons": [
    {
      "id": "1.1",
      "displayNo": null,
      "sortOrder": 1,
      "title": { "vi": "Dao động điều hòa", "en": "Simple harmonic motion" },
      "goal": {
        "vi": "Mô tả được dao động điều hòa; viết được phương trình...",
        "en": null
      },
      "simKey": "circle",
      "quizTestCode": "ch1-l1.1-quiz",
      "slidesUrl": "https://drive.google.com/file/d/.../view",
      "pdfUrls": [],
      "knowledgeHtml": {
        "vi": "<div class=\"prose\">...</div>",
        "en": "<div class=\"prose\">...</div>"
      },
      "summaryEn": "In simple harmonic motion (SHM)...",
      "vocab": [{ "vi": "dao động", "en": "oscillation" }],
      "examples": [
        {
          "id": "1.1-ex1",
          "sortOrder": 1,
          "question": { "vi": "...", "en": "..." },
          "hint": { "vi": "...", "en": "..." },
          "solution": { "vi": "...", "en": "..." }
        }
      ]
    }
  ]
}
```

> Với 3 Chuyên đề (`data5.js`–`data7.js`), chuẩn hóa `kind: "topic"`, `romanNumeral: "I" | "II" | "III"` và `displayNo: 1..9` trong từng bài.

**2. Đề kiểm tra & đáp án (`tests/ch1-tests.json` – Server-only):**

```json
{
  "schemaVersion": "1.0",
  "chapterId": 1,
  "chapterCode": "ch1",
  "tests": [
    {
      "code": "ch1-l1.1-quiz",
      "chapterId": 1,
      "lessonCode": "1.1",
      "testType": "quiz",
      "title": { "vi": "Kiểm tra nhanh Bài 1.1", "en": "Quick Quiz 1.1" },
      "timeLimitSec": null,
      "maxScore": 10,
      "questions": [
        {
          "code": "ch1-l1.1-q1",
          "sortOrder": 1,
          "type": "mcq",
          "points": 2,
          "prompt": { "vi": "...", "en": "..." },
          "imageUrl": null,
          "options": [
            { "index": 0, "vi": "Chu kì", "en": "Period" },
            { "index": 1, "vi": "Tần số", "en": "Frequency" },
            { "index": 2, "vi": "Biên độ", "en": "Amplitude" },
            { "index": 3, "vi": "Pha ban đầu", "en": "Initial phase" }
          ],
          "answerKey": { "correctIndex": 1 },
          "explanation": { "vi": "...", "en": "..." }
        }
      ]
    }
  ]
}
```

#### D. Bảng ánh xạ `data1–7.js` → JSON chuẩn trên server

| Nguồn cũ (`data1–7.js` + `en_*.js`)    | JSON chuẩn                                              | Nơi lưu trữ & cách liên kết với PostgreSQL                                   |
| -------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `ch.id`, `kind`, `rn`, `title`         | `id`, `code`, `kind`, `romanNumeral`, `title`           | `server-data/chapters/*.json` (DB chỉ tham chiếu qua `chapter_code`)         |
| `lesson.html` + `en_know`              | `lessons[].knowledgeHtml.{vi, en}`                      | `server-data/chapters/*.json` (trả qua API có kiểm tra mở khóa)              |
| `lesson.ex` + `en_ex`                  | `lessons[].examples[]` (`question`, `hint`, `solution`) | `server-data/chapters/*.json`                                                |
| `lesson.quiz` (25 × 5 câu) + `en_quiz` | `tests[]` (`testType: "quiz"`, `code`)                  | `server-data/tests/*.json` (DB chỉ tham chiếu qua `test_code`, không lưu đề) |
| `ch.test` (7 × 10 câu) + `en_quiz`     | `tests[]` (`testType: "chapter_test"`, `timeLimitSec`)  | `server-data/tests/*.json` (DB chỉ tham chiếu qua `test_code`, không lưu đề) |

> **Phân quyền cập nhật đề thi:** Chỉ **người quản lý source code** mới thêm/sửa các file JSON (quản lý phiên bản trực tiếp bằng Git, không lo vấn đề backup dữ liệu đề thi trong DB). Giáo viên chỉ chọn bài từ kho JSON có sẵn và cấu hình `pass_score` / `is_required` trên giao diện web (lưu trong bảng `class_chapter_tests`).

---

## 5. Thiết kế cơ sở dữ liệu SQL (PostgreSQL)

> **Nguyên tắc thiết kế:** Không tạo 3 bảng dữ liệu tĩnh `chapters`, `tests`, `questions` vì toàn bộ học liệu và đề thi được quản lý dạng **file JSON phía server** (chỉ người quản lý source code thêm/sửa, sao lưu cùng Git). PostgreSQL chỉ lưu **8 bảng dữ liệu động** do người dùng tạo ra, trong đó giữ lại `class_chapter_tests` để giáo viên cấu hình bài test và điểm đạt riêng cho từng lớp.

### 5.1. Tổng quan 8 bảng dữ liệu động

| Nhóm                            | Bảng                      | Vai trò chính                                                                                                       |
| ------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Người dùng & Lớp**            | `users`                   | Tài khoản Google (`admin` / `teacher` / `student`)                                                                  |
|                                 | `classes`                 | Lớp học do giáo viên tạo + `invite_token` (link đăng ký riêng)                                                      |
|                                 | `class_members`           | Học sinh đăng ký vào lớp (`full_name`, `phone`, `status`: `pending` / `needs_revision` / `approved` / `removed`)    |
| **Cấu hình, Làm bài & Mở khóa** | `class_chapter_tests`     | **Cấu hình riêng từng lớp × chương**: chọn `test_code` từ kho JSON, bắt buộc hay không, **điểm đạt (`pass_score`)** |
|                                 | `class_chapter_overrides` | Ghi nhận mở khóa ngoại lệ (GV mở tay, hoặc giữ mở cho HS cũ khi GV đổi ngưỡng điểm)                                 |
|                                 | `attempts`                | Lịch sử từng lượt làm bài, nháp (`answers_json`, `expires_at`) & điểm chấm từ máy chủ                               |
| **Email & Tổng hợp**            | `chapter_change_events`   | Hàng đợi thay đổi trạng thái bài tập chương để gom gửi vào 6 mốc giờ (`0, 6, 12, 15, 18, 21h`)                      |
|                                 | `email_logs`              | Nhật ký gửi email (tra soát lỗi & chống gửi trùng)                                                                  |

### 5.2. Chi tiết Schema SQL (PostgreSQL)

```sql
-- 1. Tài khoản Google (Admin cấp quyền teacher bằng email kể cả trước khi GV login lần đầu)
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

-- 2. Lớp học & link đăng ký riêng
CREATE TABLE classes (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id   UUID NOT NULL REFERENCES users(id),
  name         TEXT NOT NULL,                       -- VD: '11A3'
  school_name  TEXT,
  school_year  TEXT NOT NULL,                       -- VD: '2026-2027'
  invite_token TEXT UNIQUE NOT NULL,                -- tạo link: /join/<invite_token>
  invite_open  BOOLEAN NOT NULL DEFAULT TRUE,       -- bật/tắt nhận đăng ký
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_classes_teacher ON classes(teacher_id);

-- 3. Học sinh đăng ký vào lớp & trạng thái duyệt
--    Email lấy từ Google Account (users.email); Lớp/Trường/Năm học tự map qua class_id → classes
CREATE TABLE class_members (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id      UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  full_name     TEXT NOT NULL,                      -- bắt buộc nhập khi đăng ký
  phone         TEXT NOT NULL,                      -- bắt buộc nhập (API validate 10 chữ số bắt đầu bằng 0)
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'needs_revision', 'approved', 'removed')),
  revision_note TEXT,                               -- lời nhắn riêng của GV khi chưa đạt
  reviewed_by   UUID REFERENCES users(id),
  reviewed_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (class_id, student_id)
);
CREATE INDEX idx_members_class_status ON class_members(class_id, status);

-- 4. Cấu hình bài tập theo từng Lớp × Chương (chọn test_code từ kho JSON & điểm tối thiểu để đạt)
CREATE TABLE class_chapter_tests (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id     UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  chapter_code TEXT NOT NULL,                       -- khớp JSON: 'ch1'..'ch4', 'cd1'..'cd3'
  test_code    TEXT NOT NULL,                       -- khớp JSON: 'ch1-l1.1-quiz', 'ch1-test', ...
  pass_score   NUMERIC(5,2) NOT NULL DEFAULT 5.00,  -- điểm tối thiểu để Đạt
  is_required  BOOLEAN NOT NULL DEFAULT TRUE,       -- bắt buộc để mở chương sau
  sort_order   SMALLINT NOT NULL DEFAULT 0,         -- thứ tự cột trong bảng ma trận
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,       -- FALSE = GV đã bớt bài (vẫn giữ lịch sử cũ)
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (class_id, chapter_code, test_code)
);
CREATE INDEX idx_cct_class_chapter ON class_chapter_tests(class_id, chapter_code) WHERE is_active = TRUE;

-- 5. Mở khóa ngoại lệ chương (GV mở tay hoặc giữ mở cho HS cũ khi đổi điểm sàn)
CREATE TABLE class_chapter_overrides (
  class_id     UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chapter_code TEXT NOT NULL,                       -- khớp JSON: 'ch1'..'cd3'
  reason       TEXT NOT NULL,                       -- 'teacher_override' | 'grandfathered'
  granted_by   UUID REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (class_id, student_id, chapter_code)
);

-- 6. Lượt làm bài (máy chủ tạo khi bắt đầu, lưu nháp, khôi phục & chấm điểm bằng JSON khi nộp)
CREATE TABLE attempts (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id            UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  chapter_code        TEXT NOT NULL,                -- khớp JSON
  test_code           TEXT NOT NULL,                -- khớp JSON
  student_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status              TEXT NOT NULL DEFAULT 'in_progress'
                      CHECK (status IN ('in_progress', 'submitted', 'expired')),
  question_order      JSONB,                        -- thứ tự câu & đáp án đã xáo trộn
  answers_json        JSONB,                        -- lựa chọn học sinh nộp / lưu nháp
  grading_detail      JSONB,                        -- kết quả từng câu sau khi chấm
  score               NUMERIC(5,2),                 -- điểm thang 10 (chỉ backend ghi)
  right_count         SMALLINT,
  total_count         SMALLINT,
  pass_score_snapshot NUMERIC(5,2),                 -- ngưỡng đạt tại thời điểm nộp
  started_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at          TIMESTAMPTZ,                  -- started_at + timeLimitSec (kiểm soát Resume / auto-submit)
  draft_updated_at    TIMESTAMPTZ,                  -- thời điểm lưu nháp gần nhất lên server
  submitted_at        TIMESTAMPTZ,
  duration_sec        INTEGER
);
CREATE UNIQUE INDEX uq_attempts_in_progress
  ON attempts(class_id, chapter_code, test_code, student_id)
  WHERE status = 'in_progress';
CREATE INDEX idx_attempts_matrix
  ON attempts(class_id, chapter_code, student_id, test_code, score DESC)
  WHERE status = 'submitted';

-- 7. Hàng đợi thay đổi trạng thái (phục vụ email tổng hợp 6 mốc giờ cho GV)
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

-- 8. Nhật ký gửi email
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

> **Quy ước liên kết JSON ↔ SQL:** Không dùng khóa ngoại tới bảng `tests`/`chapters`, thay bằng cặp mã ổn định `chapter_code` và `test_code`. Backend API cần validate mã gửi lên có tồn tại trong file JSON phía server trước khi ghi vào `class_chapter_tests` hoặc `attempts`. Sau khi một `test_code` đã có lượt làm bài, **không đổi mã đó trong JSON** để bảo toàn lịch sử điểm.

### 5.3. Truy vấn SQL cốt lõi cho Bảng ma trận chương học

```sql
SELECT
  m.student_id,
  m.full_name,
  m.phone,
  cct.test_code,
  cct.pass_score,
  cct.is_required,
  MAX(a.score) AS best_score,
  COUNT(a.id) AS attempt_count,
  COALESCE(MAX(a.score) >= cct.pass_score, FALSE) AS passed
FROM class_members m
JOIN class_chapter_tests cct
  ON cct.class_id = m.class_id
 AND cct.chapter_code = $2
 AND cct.is_active = TRUE
LEFT JOIN attempts a
  ON a.class_id = m.class_id
 AND a.chapter_code = cct.chapter_code
 AND a.test_code = cct.test_code
 AND a.student_id = m.student_id
 AND a.status = 'submitted'
WHERE m.class_id = $1 AND m.status = 'approved'
GROUP BY m.student_id, m.full_name, m.phone, cct.test_code, cct.pass_score, cct.is_required, cct.sort_order
ORDER BY m.full_name, cct.sort_order;
```

> Sau khi lấy kết quả SQL, tầng API ánh xạ `test_code` → `title` từ `server-data/tests/*.json` để hiển thị tên cột trên bảng ma trận.

---

## 6. Danh sách Backend API & Cron Jobs

| Endpoint / Job                                                | Quyền gọi            | Nhiệm vụ chính                                                                                                                             |
| ------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /api/admin/teachers`                                    | `admin`              | Cấp hoặc thu hồi vai trò `teacher` cho một Google Account (theo email)                                                                     |
| `GET / POST / PATCH /api/classes`                             | `teacher`            | Tạo lớp mới, liệt kê lớp mình phụ trách, bật/tắt `invite_open` hoặc tạo lại `invite_token`                                                 |
| `POST /api/classes/join/:token`                               | `student`            | Xác thực `invite_token`, lưu `full_name`, `phone` và map lớp tự động vào `class_members` (`pending` hoặc gửi lại sau `needs_revision`)     |
| `PATCH /api/classes/:classId/members/:uid`                    | `teacher`            | Duyệt **"Cho vào lớp"** (`approved`) hoặc gửi yêu cầu bổ sung (`needs_revision` + `revision_note`) và gửi email cho học sinh               |
| `GET / PUT /api/classes/:classId/chapters/:chapterCode/tests` | `teacher`            | Xem bảng ma trận chương học; chọn thêm/bớt bài test (`test_code`, `is_active`) từ kho JSON, cập nhật `pass_score` và cờ `is_required`      |
| `POST /api/classes/:classId/chapters/:chapterCode/override`   | `teacher`            | Mở khóa ngoại lệ chương cho một học sinh cụ thể (`class_chapter_overrides`)                                                                |
| `GET /api/classes/:classId/chapters/:chapterCode/content`     | `student`            | Kiểm tra duyệt lớp & mở khóa chương, trả JSON nội dung bài học (`chapters/*.json`, **không kèm đáp án**)                                   |
| `POST /api/attempts/start`                                    | `student`            | Kiểm tra duyệt lớp & mở khóa chương; tạo `attempts` mới hoặc **khôi phục (resume)** lượt `in_progress` còn giờ (`auto-submit` nếu quá giờ) |
| `PATCH /api/attempts/:id/draft`                               | `student`            | Lưu nháp `answers_json` & `draft_updated_at` khi học sinh đang làm bài (debounce & `keepalive` khi ẩn tab)                                 |
| `POST /api/attempts/:id/submit`                               | `student`            | Kiểm tra giờ nộp, chấm điểm bằng `answerKey` trong JSON phía server, ghi `chapter_change_events`, gửi email HS, trả lời giải               |
| `POST /api/cron/teacher-digest`                               | Cron (`CRON_SECRET`) | Chạy lúc `0, 6, 12, 15, 18, 21h` (`Asia/Ho_Chi_Minh`), tổng hợp `chapter_change_events` chưa gửi và gửi email cho GV nếu có thay đổi       |

---

## 7. Ước tính chi phí & Lưu ý vận hành

- **Hosting & Database (có thể bắt đầu ở mức 0đ):**
  - **Vercel Hobby:** Deploy web + Backend API miễn phí từ GitHub.
  - **PostgreSQL (Neon hoặc Supabase):** Gói miễn phí đủ rộng cho quy mô vài trường/nhiều lớp và hỗ trợ sao lưu chuẩn SQL.
  - **Gmail SMTP Free (Email):** Miễn phí **500 email/ngày** (~15.000/tháng), không cần mua domain riêng; khuyên dùng 1 Gmail phụ chuyên gửi thông báo (bật xác minh 2 bước + App Password).
- **Lưu ý giới hạn Cron trên Vercel Hobby:**
  - Gói Vercel miễn phí **chỉ cho phép Vercel Cron chạy 1 lần/ngày** (không đủ cho 6 mốc giờ `0, 6, 12, 15, 18, 21h`).
  - **Cách xử lý miễn phí (trong hệ sinh thái Vercel Marketplace):** Cài **Upstash QStash** (Free 500 msg/ngày, hỗ trợ trực tiếp `CRON_TZ=Asia/Ho_Chi_Minh`, tự retry và không tự tắt) để gọi vào `POST /api/cron/teacher-digest` kèm header `Authorization: Bearer <CRON_SECRET>` đúng 6 mốc giờ VN.
- **Lưu trữ & băng thông tài liệu (`bai_giang/*.pptx` & `docs/*.pdf`) – Đề xuất chuyển lên Google Drive:**
  - **Vấn đề:** Hiện 25 file `.pptx` (`bai_giang/`, tổng **185 MB**, trung bình ~7,4 MB/file, lớn nhất 12 MB) và 15 file `.pdf` (`docs/`, **7,0 MB**) đều đang gắn link cho học sinh tải trực tiếp từ repo. Trên gói **Vercel Hobby** (hạn mức cứng **100 GB/tháng**), ở quy mô 1.000 học sinh mỗi em chỉ có trung bình **~100 MB/tháng** — nếu để chung `.pptx` trên Vercel thì chỉ cần mỗi em tải ~10–13 file slide là hết sạch băng thông của cả trường, đồng thời làm repo Git nặng, deploy chậm và dễ chạm giới hạn 250 MB bundle của Serverless Function.
  - **Giải pháp đề xuất:** Chuyển toàn bộ file `.pptx` (và có thể cả `.pdf`) lên **Google Drive** ở chế độ chia sẻ công khai (_Anyone with the link – Viewer_), xóa file nhị phân nặng khỏi repo và chỉ lưu đường dẫn tải trong JSON bài học (`slidesUrl`, `pdfUrls`). Khi đó băng thông Vercel chỉ phục vụ web + API (ước tính **~5–15 GB/tháng cho 1.000 học sinh**, rất dư dả trong hạn mức miễn phí 100 GB/tháng).
  - **Quy trình tự động cho giáo viên với Claude Code:** Giáo viên / người quản lý source có thể cài thêm **plugin hoặc MCP Server kết nối Google Drive** cho **Claude Code**. Khi có tài liệu mới, chỉ cần yêu cầu Claude tự động: (1) upload file lên Google Drive, (2) bật chế độ chia sẻ công khai (chỉ xem/tải), và (3) gắn thẳng đường link tải vào đúng bài học trong tệp JSON cho học sinh tải về.
- **Bảo mật cấu hình:** Mọi khóa bí mật (`DATABASE_URL`, `JWT_SECRET`, `SMTP_USER`, `SMTP_APP_PASSWORD`, `CRON_SECRET`) phải đặt trong **Environment Variables** trên Vercel, tuyệt đối không đưa vào mã nguồn frontend.
- **Mục Đấu trường (`#/thi`):** Tạm giữ nguyên không đụng tới trong đợt nâng cấp này để giảm rủi ro và phạm vi công việc.

---

## 8. Lộ trình triển khai đề xuất (4 giai đoạn)

1. **Giai đoạn 1 – Cơ sở dữ liệu, Google OAuth & Quản lý lớp (giải quyết Vấn đề 3 + quy trình 4 bước):**
   - Khởi tạo dự án **Vercel + PostgreSQL (Supabase/Neon)** và chạy migration tạo **8 bảng SQL dữ liệu động**.
   - Bật đăng nhập **Google OAuth**, xây dựng trang **Admin** cấp quyền `teacher`, trang **Giáo viên** tạo lớp/lấy link riêng, trang **Học sinh** đăng ký qua link (chỉ nhập **Tên** + **SĐT**, tự gắn email Google & lớp) và màn hình duyệt **"Cho vào lớp"** / **"Yêu cầu bổ sung"**.
2. **Giai đoạn 2 – Chuẩn hóa JSON phía server, bảo mật đề thi & chấm điểm máy chủ (giải quyết Vấn đề 1 & 2):**
   - Viết script convert `js/data1.js`–`js/data7.js` (kèm `js/en_know.js`, `js/en_ex.js`, `js/en_quiz.js`) sang JSON chuẩn đặt ở thư mục server (`server-data/chapters/*.json` & `server-data/tests/*.json`, không nằm trong `public/`).
   - Chuyển luôn các bài kiểm tra tính điểm từ `exams_data.js`, `pisa_data.js` sang `server-data/tests/*.json` (không cần seed vào DB).
   - Xây dựng `GET .../content`, `POST /api/attempts/start` (hỗ trợ resume / auto-submit), `PATCH /api/attempts/:id/draft` & `POST /api/attempts/:id/submit`; tích hợp lưu nháp 2 lớp (`localStorage` + `keepalive` khi ẩn tab) và đồng hồ theo `deadlineMs` ở frontend; gỡ `data1–7.js` / `en_*.js` khỏi trình duyệt.
3. **Giai đoạn 3 – Ma trận chương học & Mở khóa tuần tự:**
   - Xây dựng trang quản lý riêng theo từng chương cho GV (bảng ma trận truy vấn SQL trực tiếp + thêm/bớt bài test + cấu hình `pass_score` + mở khóa ngoại lệ).
   - Áp dụng luật khóa/mở chương tiếp theo cả trên giao diện lẫn trong `POST /api/attempts/start`.
4. **Giai đoạn 4 – Hệ thống Email tự động & Kiểm thử thực tế:**
   - Tích hợp **Gmail SMTP Free** (`nodemailer` + App Password) cho email kết quả học sinh và email duyệt/yêu cầu bổ sung.
   - Ghi nhận `chapter_change_events` và cấu hình **Upstash QStash** _(Vercel Marketplace)_ gọi `/api/cron/teacher-digest` ở 6 mốc giờ `0, 6, 12, 15, 18, 21h` VN.
   - Chạy thử nghiệm (pilot) với 1 lớp học thật trước khi mở rộng cho toàn bộ các lớp khác.
