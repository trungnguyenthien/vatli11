# Tóm tắt tính năng: Học Vật lí với thầy Phùng Nhật Anh

Ứng dụng web tĩnh (SPA + PWA) thuần HTML/CSS/JS phục vụ dạy và học **Vật lí 11 (chương trình GDPT 2018)**, hỗ trợ song ngữ Việt – Anh và đồng bộ kết quả qua Firebase.

---

## 1. Học liệu & Bài giảng (4 chương + 3 chuyên đề = 25 bài)

- **4 chương chính** (`js/data1.js`–`js/data4.js`, 16 bài): Dao động, Sóng, Điện trường, Dòng điện.
- **3 chuyên đề học tập** (`js/data5.js`–`js/data7.js`, 9 bài): Trường hấp dẫn, Truyền thông tin bằng sóng vô tuyến, Mở đầu điện tử học.
- **Cấu trúc mỗi bài học** (`js/app.js`):
  - **Kiến thức cần nhớ**: kèm tóm tắt và bảng từ vựng **song ngữ Việt – Anh** (`js/en_know.js`, `js/en_ex.js`, `js/en_quiz.js`).
  - **Thí nghiệm ảo tương tác**: tích hợp trực tiếp trong bài, kèm liên kết mở rộng sang mô phỏng **PhET**.
  - **Video bài giảng** minh họa (`js/videos.js`).
  - **Game mô phỏng theo bài** và nút tải **bài giảng PowerPoint song ngữ** (`bai_giang/*.pptx`, 25 file).
  - **Ví dụ có hướng dẫn**: theo 2 bước mở *Gợi ý* trước, xem *Lời giải* sau.
  - **Kiểm tra nhanh (5 câu)**: chấm tức thì, có giải thích và tự đánh dấu hoàn thành bài khi đạt ≥ 4/5.
  - **Bài tóm tắt kiến thức bằng AI tiêu biểu** (PDF ẩn danh của học sinh) gắn vào các bài tương ứng.

## 2. Phòng thí nghiệm ảo (`#/lab`)

- **25 thí nghiệm mô phỏng tương tác** viết bằng Canvas/JS (`js/sims.js`, `js/sims2.js`, `js/sims3.js`), hỗ trợ song ngữ (`js/sims_en.js`, `js/sims3_en.js`).
- Liên kết bổ sung tới **10 mô phỏng PhET** (Đại học Colorado) giao diện tiếng Việt.

## 3. Ôn tập & Đề kiểm tra (`#/exams`, `#/test/:id`)

- **Kiểm tra theo chương / chuyên đề**: 7 bài kiểm tra trắc nghiệm có đồng hồ đếm ngược, tự động nộp khi hết giờ, chấm điểm thang 10 và xem lời giải chi tiết.
- **Đề ôn tập trực tuyến** (`js/exams.js`, `js/exams_data.js`): hỗ trợ đủ 3 phần:
  - Trắc nghiệm nhiều lựa chọn (0,25 điểm/câu).
  - Đúng / Sai tính điểm bậc thang (`0,1 / 0,25 / 0,5 / 1,0`).
  - Trả lời ngắn (0,5 điểm/câu) / Tự luận kèm lời giải chi tiết.
- **Kho tài liệu tải về (`docs/*.pdf`)**: đề ôn tập bản in, 8 đề kiểm tra thường xuyên kèm hướng dẫn tự sửa bài, hướng dẫn dùng AI tóm tắt kiến thức và 8 bài tóm tắt mẫu.

## 4. Đánh giá theo hướng PISA (`#/pisa`, `#/pisacd`, `#/pisahs`)

- **Bộ bài kiểm tra PISA** (`js/pisa.js`, `js/pisa_data.js`, `js/pisa_x.js`): tình huống thực tế gồm câu hỏi đóng và câu hỏi mở, thang điểm 10, có rubric tự đánh giá và phân tích theo 4 tiêu chí (TC1–TC4).
- **Chuyên đề PISA cho giáo viên** (`js/pisa_cd.js`, `docs/chuyen_de_pisa_vat_li_11.pdf`) và hướng dẫn cho học sinh (`js/pisa_hs.js`).

## 5. Trò chơi & Đấu trường thi đua (`#/games`, `#/thi`)

- **Game giải đố vật lí theo bài** (`js/games*.js`): nhiều màn chơi (con lắc, sóng, điện tích, mạch điện, chuyên đề…), tính điểm sao và lưu vào tiến độ.
- **Đấu trường trực tiếp trên điện thoại** (`js/thi.js`): hỗ trợ chơi đơn hoặc thi nhiều máy theo thời gian thực qua mã PIN (Firebase Realtime Database), gồm 3 chế độ:
  1. *Ôn PISA cho giáo viên* (10 câu, điểm tốc độ & chuỗi đúng).
  2. *Thi cá nhân học sinh – Dao động* (10 câu, bảng xếp hạng).
  3. *Leo núi tri thức – 4 đội đối kháng* (4 vòng: Khởi động, Vượt chướng ngại có từ khóa, Tăng tốc, Về đích chọn gói điểm & Ngôi sao hy vọng).

## 6. Tài khoản, Tiến độ & Trang giáo viên (`#/progress`, `#/teacher`)

- **Tài khoản & Đồng bộ đám mây** (`js/auth.js`, `js/firebase-config.js`): đăng ký, đăng nhập, quên mật khẩu (Firebase Auth); quản lý hồ sơ học sinh (họ tên, lớp, STT, trường, tỉnh/TP, năm học, SĐT); tự động đồng bộ kết quả & tiến độ lên Cloud Firestore (hỗ trợ offline rồi tự gửi khi có mạng).
- **Nộp kết quả dự phòng** (khi không đăng nhập / chạy nhúng): tạo **mã kết quả** (Base64 + hash) và nút mở **Google Form** điền sẵn mã (hoặc tự sao chép nếu mã dài).
- **Trang giáo viên (`#/teacher`)**:
  - Tải toàn bộ kết quả học sinh từ Firestore (tài khoản giáo viên) hoặc đọc từ danh sách mã kết quả.
  - Lọc điểm cao nhất mỗi học sinh/chương, xem bảng phân tích PISA (TC1–TC4).
  - **Sao chép bảng TSV** hoặc **xuất trực tiếp file Excel `.xlsx`** (tạo chuẩn OOXML không cần thư viện ngoài).

## 7. Tiện ích giao diện & PWA

- **Song ngữ Việt – Anh**: bật/tắt nhanh bằng nút `VI` trên thanh điều hướng.
- **Nhạc nền & âm hiệu ứng**: tổng hợp trực tiếp bằng Web Audio API (`js/core.js`), không cần file âm thanh ngoài.
- **Giao diện Sáng / Tối** (Dark mode).
- **PWA (cài như app & học offline)**: `manifest.webmanifest`, `sw.js`, `js/pwa.js` có nút **Cài app** kèm hướng dẫn riêng cho iOS/Android.
