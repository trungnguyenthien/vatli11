# 04 – Trang quản lý chương học của Giáo viên & Cấu hình bài test

> Tài liệu con của [Solution.md](../Solution.md) · Liên quan: [05-mo-khoa-tuan-tu-chuong.md](./05-mo-khoa-tuan-tu-chuong.md), [01-chuan-hoa-du-lieu-json.md](./01-chuan-hoa-du-lieu-json.md)

## 1. Bối cảnh & Mục tiêu

Hiện tại trang `#/teacher` chỉ hiện danh sách các bài kiểm tra đã nộp, không theo dõi được tiến độ theo từng chương và không thấy học sinh chưa làm bài. Giáo viên cần **một trang quản lý riêng cho từng chương trong mỗi lớp** gồm:
- **Bảng ma trận:** cột đầu tiên là **Tên học sinh**, các cột sau là **từng bài tập phải hoàn thành** trong chương.
- **Cấu hình chương:** **thêm/bớt bài test** trong chương và đặt **điểm tối thiểu để đạt (`pass_score`)** cho từng bài.

*(Xác nhận phạm vi: giáo viên chọn thêm/bớt từ kho bài test có sẵn trong JSON phía server; **không tự soạn câu hỏi mới trên web** — chỉ người quản lý source code mới thêm/sửa bài test trong JSON.)*

---

## 2. Giải pháp đề xuất

### A. Bảng ma trận theo dõi tiến độ (`Học sinh × Bài tập`)

| Học sinh | Trạng thái chương | Bài test 1 (đạt ≥ 7) | Bài test 2 (đạt ≥ 6) | Kiểm tra chương (đạt ≥ 5) |
| --- | --- | --- | --- | --- |
| Nguyễn Văn An | ✅ Đạt | `8,5` ✅ | `7,0` ✅ | `6,5` ✅ |
| Trần Thị Bình | ⏳ Chưa đạt | `9,0` ✅ | `4,5` ❌ | Chưa làm |
| Lê Minh Châu | ⏳ Chưa đạt | `7,0` ✅ | Chưa làm | Chưa làm |

- **Cột đầu tiên (cố định khi cuộn ngang):** Họ tên học sinh + nhãn trạng thái hoàn thành chương (`Đạt` / `Chưa đạt`).
- **Các cột sau:** Liệt kê toàn bộ bài test đang bật (`is_active = TRUE`) trong chương, hiển thị điểm cao nhất + màu trạng thái (Xanh: Đạt · Đỏ: Chưa đạt · Xám: Chưa làm).
- **Tiện ích đi kèm:**
  - Bấm vào từng ô điểm để xem **lịch sử các lần làm bài**, thời gian làm và chi tiết đúng/sai của học sinh.
  - Tìm kiếm theo tên, lọc theo *Chưa đạt / Đã đạt / Chưa làm*, và xuất bảng Excel (`.xlsx`) riêng cho chương đó.

### B. Cấu hình chương học (ngay trong trang chương)

- **Thêm / bớt bài test:** Chọn thêm bài từ kho `server-data/tests/*.json` của chương. Khi bớt bài, hệ thống đặt `is_active = FALSE` (lịch sử bài làm trong `attempts` vẫn giữ nguyên, chỉ không còn tính vào ma trận và điều kiện qua chương).
- **Cấu hình điểm đạt & cờ bắt buộc:** Đặt `pass_score` (thang 10) và bật/tắt `is_required` (bắt buộc để mở chương sau hay chỉ khuyến khích) cho từng bài test.
- **Không cần nhân bản bảng tiến độ:** Mọi thay đổi trong `class_chapter_tests` phản ánh ngay lập tức khi truy vấn SQL bảng ma trận.

---

## 3. Thiết kế dữ liệu, Truy vấn & API liên quan

```sql
CREATE TABLE class_chapter_tests (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id     UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  chapter_code TEXT NOT NULL,                       -- khớp JSON: 'ch1'..'ch4', 'cd1'..'cd3'
  test_code    TEXT NOT NULL,                       -- khớp JSON: 'ch1-l1.1-quiz', 'ch1-test', ...
  pass_score   NUMERIC(5,2) NOT NULL DEFAULT 5.00,
  is_required  BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order   SMALLINT NOT NULL DEFAULT 0,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,       -- FALSE = đã bớt (vẫn giữ lịch sử cũ)
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (class_id, chapter_code, test_code)
);
CREATE INDEX idx_cct_class_chapter ON class_chapter_tests(class_id, chapter_code) WHERE is_active = TRUE;
```

```sql
-- Truy vấn 1 lần ra toàn bộ dữ liệu bảng ma trận (API ghép title từ JSON theo test_code)
SELECT
  m.student_id, m.full_name, m.phone,
  cct.test_code, cct.pass_score, cct.is_required,
  MAX(a.score) AS best_score,
  COUNT(a.id) AS attempt_count,
  COALESCE(MAX(a.score) >= cct.pass_score, FALSE) AS passed
FROM class_members m
JOIN class_chapter_tests cct
  ON cct.class_id = m.class_id AND cct.chapter_code = $2 AND cct.is_active = TRUE
LEFT JOIN attempts a
  ON a.class_id = m.class_id AND a.chapter_code = cct.chapter_code
 AND a.test_code = cct.test_code AND a.student_id = m.student_id AND a.status = 'submitted'
WHERE m.class_id = $1 AND m.status = 'approved'
GROUP BY m.student_id, m.full_name, m.phone, cct.test_code, cct.pass_score, cct.is_required, cct.sort_order
ORDER BY m.full_name, cct.sort_order;
```

- **Endpoint liên quan:** `GET / PUT /api/classes/:classId/chapters/:chapterCode/tests` (`teacher`).

---

## 4. Các điểm cần thảo luận & chốt

1. **Cách tính điểm đại diện trong ô ma trận:** Đang mặc định lấy **điểm cao nhất (`MAX(score)`)** qua các lần làm. Có bài nào giáo viên muốn tính theo **lần làm đầu tiên** hoặc **lần gần nhất** không?
2. **Giới hạn số lần làm bài (`max_attempts`):** Hiện chưa giới hạn số lần làm lại. Có cần thêm cột `max_attempts` (VD: tối đa 3 lần cho bài kiểm tra chương) trong `class_chapter_tests` không?
3. **Bật lại bài đã từng bớt (`is_active: FALSE → TRUE`):** Có giữ lại điểm lịch sử cũ của học sinh để tính tiếp không? (Mặc định có, vì `attempts` vẫn còn.)
4. **Cấu hình mặc định khi tạo lớp mới:** Khi giáo viên vừa tạo lớp mới, hệ thống tự nạp sẵn danh sách tất cả bài test của 7 chương (mặc định `pass_score = 5.0`), hay để trống cho giáo viên tự chọn?
5. **Xuất file Excel `.xlsx`:** Chỉ xuất từng chương đang mở, hay thêm nút xuất tổng hợp cả 7 chương trong 1 file (mỗi chương 1 sheet)?
