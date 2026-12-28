# 05 – Mở khóa tuần tự theo chương

> Tài liệu con của [Solution.md](../Solution.md) · Liên quan: [04-ma-tran-va-cau-hinh-chuong.md](./04-ma-tran-va-cau-hinh-chuong.md), [01-chuan-hoa-du-lieu-json.md](./01-chuan-hoa-du-lieu-json.md)

## 1. Bối cảnh & Mục tiêu

Học sinh không được nhảy cóc sang chương sau khi chưa nắm chắc chương trước. **Chương `k` chỉ được mở khóa khi học sinh hoàn thành chương trước** theo mức độ đạt (các bài bắt buộc + điểm tối thiểu `pass_score`) do chính giáo viên của lớp đó quy định.

---

## 2. Giải pháp đề xuất

### Quy tắc mở khóa mặc định
1. Khi học sinh được giáo viên duyệt **"Cho vào lớp"** (`class_members.status = 'approved'`), **Chương 1** tự động mở.
2. **Chương `k`** (theo thứ tự `sortOrder` định nghĩa trong `server-data/chapters/*.json`) chỉ mở khi **tất cả các bài bắt buộc (`is_required = TRUE AND is_active = TRUE`) của chương trước** đều thỏa mãn:
   - `MAX(attempts.score) >= class_chapter_tests.pass_score` (chỉ tính các lượt `status = 'submitted'`).
3. Nếu một chương có **0 bài bắt buộc** (giáo viên tắt hết hoặc chưa cấu hình), học sinh được phép đi tiếp sang chương sau.
4. **Mở khóa ngoại lệ (`class_chapter_overrides`):** Giáo viên có thể mở khóa thủ công cho từng học sinh (trường hợp chuyển lớp, nghỉ ốm, hoặc giữ nguyên quyền mở cho học sinh cũ khi giáo viên nâng ngưỡng điểm).

### Kiểm soát 2 lớp (UI + Backend)
- **Trên giao diện:** Chương chưa mở hiển thị biểu tượng khóa kèm thông báo ngắn gọn những bài còn thiếu (VD: *"Còn thiếu: Bài test 2 – cần ≥ 6,0 điểm"*).
- **Trên máy chủ:** Cả 2 API `GET /api/classes/:classId/chapters/:chapterCode/content` và `POST /api/attempts/start` đều kiểm tra lại điều kiện mở khóa bằng SQL — học sinh tự gõ URL `#/test/2` hay gọi thẳng API cũng không thể vượt qua.

---

## 3. Thiết kế dữ liệu & API liên quan

```sql
CREATE TABLE class_chapter_overrides (
  class_id     UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chapter_code TEXT NOT NULL,                       -- khớp JSON: 'ch1'..'cd3'
  reason       TEXT NOT NULL,                       -- 'teacher_override' | 'grandfathered'
  granted_by   UUID REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (class_id, student_id, chapter_code)
);
```

- **Truy vấn kiểm tra mở khóa:** Kết hợp `class_chapter_overrides` (nếu có dòng cho chương hiện tại → cho mở ngay) với truy vấn kiểm tra không tồn tại bài bắt buộc nào của chương trước có `COALESCE(MAX(score), -1) < pass_score`.
- **Endpoint liên quan:**
  - `POST /api/classes/:classId/chapters/:chapterCode/override` (`teacher`) — mở khóa ngoại lệ cho 1 học sinh.
  - `GET /api/classes/:classId/chapters/:chapterCode/content` (`student`) — chặn nếu chưa mở khóa.
  - `POST /api/attempts/start` (`student`) — chặn nếu chưa mở khóa.

---

## 4. Các điểm cần thảo luận & chốt

1. **Khi giáo viên tăng `pass_score` hoặc thêm bài bắt buộc mới vào Chương 1 lúc học sinh đã mở Chương 2:**
   - *(A – Đề xuất)* **Giữ mở (grandfathered):** tự ghi `class_chapter_overrides` (`reason = 'grandfathered'`) để không khóa ngược lại các em đã sang Chương 2.
   - *(B)* **Khóa lại** cho đến khi các em hoàn thành cấu hình mới.
2. **Thứ tự của 3 Chuyên đề (`cd1`, `cd2`, `cd3`):**
   - Nối tiếp tuần tự sau Chương 4 (`ch1 → ch2 → ch3 → ch4 → cd1 → cd2 → cd3`)?
   - Hay tách thành nhánh riêng mở độc lập sau khi xong một chương nền tảng (hoặc giáo viên tự bật/tắt)?
3. **Khóa cả nội dung lý thuyết hay chỉ khóa bài kiểm tra?**
   - Thiết kế hiện tại khóa **cả nội dung chương (`GET .../content`) lẫn bài kiểm tra** của chương sau. Có cần giữ mở phần đọc lý thuyết/phòng thí nghiệm ảo để học sinh xem trước không?
4. **Cần nút "Mở khóa cả lớp" một lần không?** (Ví dụ tới tuần ôn thi, giáo viên muốn mở toàn bộ Chương 4 cho cả lớp.)
