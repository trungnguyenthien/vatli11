# Danh sách các vấn đề & hạn chế hiện tại của trang web Vật lí 11

## Tổng quan ngắn gọn

Hiện tại, trang web được xây dựng theo kiểu **web tĩnh** (không có máy chủ xử lý riêng): toàn bộ bài học, đề thi và logic chấm điểm nằm sẵn trên trình duyệt của người dùng; còn việc đăng nhập và lưu điểm dùng dịch vụ **Firebase** của Google.

Cách làm này **rất phù hợp để học sinh tự học, ôn tập với chi phí gần như bằng 0** và dùng được cả khi mất mạng. Tuy nhiên, nếu dùng để **kiểm tra lấy điểm chính thức** hoặc **mở rộng cho nhiều giáo viên/nhiều lớp**, sẽ gặp các vấn đề dưới đây.

| STT | Vấn đề                                                                  | Nhóm                      | Mức độ                |
| --- | ----------------------------------------------------------------------- | ------------------------- | --------------------- |
| 1   | Đáp án và lời giải nằm công khai ngay trong tệp trang web               | Tính trung thực & Dữ liệu | **Cao**               |
| 2   | Chấm điểm trên máy học sinh, không chấm trên máy chủ                    | Tính trung thực & Dữ liệu | **Cao**               |
| 3   | Chưa kiểm soát danh tính khi học sinh đăng ký                           | Tính trung thực & Dữ liệu | **Trung bình**        |
| 4   | Phân quyền giáo viên còn đơn giản, chưa chia theo lớp/trường            | Phân quyền                | **Cao**               |
| 5   | Mục Đấu trường (`#/thi`) không cần đăng nhập, ai cũng tạo được phòng    | Phân quyền                | **Trung bình**        |
| 6   | Trang web tải nặng ngay từ lúc mở & thư mục dự án rất cồng kềnh         | Tốc độ & Vận hành         | **Trung bình**        |
| 7   | Trang giáo viên tải toàn bộ dữ liệu một lúc, dễ chậm khi nhiều học sinh | Tốc độ & Vận hành         | **Trung bình**        |
| 8   | Khó tự cập nhật đề thi & một số lỗi kỹ thuật nhỏ                        | Tốc độ & Vận hành         | **Thấp – Trung bình** |

---

## Nhóm 1: Tính trung thực khi kiểm tra & Dữ liệu học sinh

### 1. Đáp án và lời giải nằm công khai ngay trong tệp trang web

- **Hiểu đơn giản:** Giống như khi phát đề kiểm tra cho học sinh mà lại kẹp luôn tờ đáp án gấp ở mặt sau. Bất kỳ ai biết mở xem mã trang web đều có thể đọc được đáp án đúng trước khi làm bài.
- **Tác động:** Không đảm bảo công bằng nếu dùng bài kiểm tra trên web để lấy điểm chính thức.
- **Cách tự kiểm chứng:**
  1. Mở tệp `js/data1.js` trong thư mục dự án (hoặc trên trình duyệt mở trang web, nhấn phím **F12** → chọn thẻ **Sources** → tìm mở tệp `js/data1.js`).
  2. Cuộn xuống phần `quiz` (kiểm tra nhanh) hoặc `test` (kiểm tra chương).
  3. Bạn sẽ thấy câu hỏi đi kèm ngay con số chỉ đáp án đúng (tính từ `0` là A, `1` là B, `2` là C, `3` là D) và phần lời giải chi tiết. Tương tự với các tệp `js/data2.js`–`js/data7.js`, `js/exams_data.js`, `js/pisa_data.js` và `js/thi.js`.

### 2. Chấm điểm trên máy học sinh, không chấm trên máy chủ

- **Hiểu đơn giản:** Thay vì học sinh nộp bài làm để máy chủ của giáo viên chấm điểm, hiện tại trình duyệt của học sinh **tự chấm điểm xong rồi gửi con số điểm cuối cùng** lên cơ sở dữ liệu Firebase (hoặc đóng gói vào "mã kết quả").
- **Tác động:** Người hiểu kỹ thuật có thể can thiệp vào con số điểm trước khi gửi đi, hoặc tự tạo mã kết quả giả hợp lệ. Nếu dùng điểm để đánh giá chính thức sẽ không đáng tin cậy.
- **Cách tự kiểm chứng (an toàn, không cần kỹ thuật):**
  1. Mở một bài kiểm tra chương (`js/app.js`) hoặc đề ôn tập (`js/exams.js`) và làm thử.
  2. Trước khi bấm **Nộp bài**, thử ngắt kết nối Internet (bật chế độ máy bay hoặc tắt Wi-Fi).
  3. Bấm **Nộp bài**: hệ thống **vẫn chấm và hiển thị điểm ngay lập tức**. Điều này chứng minh việc chấm điểm diễn ra hoàn toàn trên máy học sinh, không cần máy chủ kiểm tra.

### 3. Chưa kiểm soát danh tính khi học sinh đăng ký

- **Hiểu đơn giản:** Giống như quyển sổ ghi danh đặt ở cửa lớp mà ai cũng có thể ghi tên bất kỳ, không có bước kiểm tra lại với danh sách lớp thật.
- **Tác động:** Học sinh có thể đăng ký bằng email bất kỳ rồi nhập sai hoặc giả mạo họ tên, lớp, số thứ tự, trường của bạn khác — gây rác hoặc nhầm lẫn trong bảng điểm giáo viên.
- **Cách tự kiểm chứng:**
  1. Mở màn hình **Đăng ký tài khoản** trên ứng dụng.
  2. Nhập một email thử nghiệm cùng họ tên, lớp (ví dụ `11A99`), số thứ tự và trường tùy ý.
  3. Hệ thống **chấp nhận ngay** mà không cần giáo viên duyệt hay đối chiếu với danh sách lớp.

---

## Nhóm 2: Phân quyền Giáo viên – Học sinh

### 4. Phân quyền giáo viên còn đơn giản, chưa chia theo lớp/trường

- **Hiểu đơn giản:** Hệ thống chỉ có một danh sách email giáo viên ghi cố định trong tệp cấu hình (`js/firebase-config.js`, mục `TEACHER_EMAILS`). Ai nằm trong danh sách đó thì được coi là giáo viên và xem được **toàn bộ** học sinh của **mọi trường, mọi lớp**.
- **Tác động:**
  - Khó mở rộng khi có nhiều giáo viên (không giới hạn được "Thầy A chỉ xem lớp 11A1–11A3").
  - Muốn thêm/bớt giáo viên phải sửa mã nguồn, đăng lại web **và** chỉnh quy tắc bảo mật trên trang quản trị Firebase (hai nơi phải khớp nhau; nếu lệch, dữ liệu học sinh gồm họ tên, số điện thoại, email có nguy cơ bị lộ).
  - Không có trang quản trị riêng cho cấp **Admin** để quản lý danh sách giáo viên hoặc khóa tài khoản.
  - Ngoài ra, tệp quy tắc bảo mật (`firestore.rules`) hiện không nằm chung trong thư mục dự án nên khó kiểm tra, đối chiếu.
- **Cách tự kiểm chứng:**
  1. Mở tệp `js/firebase-config.js` bằng trình soạn thảo văn bản sẽ thấy danh sách email giáo viên (`TEACHER_EMAILS`) ghi cố định ngay trong mã.
  2. Đăng nhập bằng tài khoản học sinh (hoặc chưa đăng nhập), kéo xuống cuối trang web và bấm **"Dành cho giáo viên"** (đường dẫn `#/teacher`): trang vẫn mở bình thường và dùng được công cụ đọc mã kết quả / xuất Excel; chỉ riêng nút tải dữ liệu từ Firebase mới chặn. Tương tự, chuyên đề PISA cho giáo viên (`#/pisacd`) cũng mở công khai.

### 5. Mục Đấu trường (`#/thi`) không yêu cầu đăng nhập và ai cũng tạo được phòng

- **Hiểu đơn giản:** Phòng thi đấu trực tiếp qua mã PIN không khóa cửa: bất kỳ ai truy cập đường dẫn đều có thể vào chơi hoặc tự làm "người tổ chức" để mở phòng thi.
- **Tác động:** Vì kết nối tới Firebase Realtime Database trong mục này (`js/thi.js`) không kèm xác thực đăng nhập, nếu quy tắc bảo mật trên Firebase đang mở tự do thì người lạ có thể phá phòng thi hoặc gửi điểm giả.
- **Cách tự kiểm chứng:**
  1. Đăng xuất khỏi tài khoản trên trang web (hoặc mở cửa sổ ẩn danh).
  2. Truy cập thẳng vào đường dẫn kết thúc bằng `#/thi`.
  3. Khung yêu cầu đăng nhập **tự động biến mất**. Bạn có thể thấy và bấm ngay nút **"Tổ chức thi trực tiếp"** để tạo phòng thi bằng mã PIN mà không cần tài khoản giáo viên.

---

## Nhóm 3: Tốc độ, Dung lượng & Vận hành lâu dài

### 6. Trang web tải nặng ngay từ lúc mở & thư mục dự án rất cồng kềnh

- **Hiểu đơn giản:** Dù học sinh chỉ mới mở trang chủ để xem bài Chương 1, trình duyệt vẫn bị bắt tải luôn dữ liệu của cả 7 chương, đề ôn tập, câu hỏi PISA, trò chơi và thí nghiệm ảo của cả năm học (~952 KB từ hơn 30 tệp). Đồng thời, 25 tệp PowerPoint bài giảng (nặng ~185 MB) được cất chung trong kho mã nguồn.
- **Tác động:** Học sinh dùng 4G hoặc điện thoại cấu hình thấp có thể mở trang chậm hơn; giáo viên tải/sao lưu/cập nhật dự án rất tốn thời gian.
- **Cách tự kiểm chứng:**
  1. Kiểm tra dung lượng thư mục `bai_giang/` trên máy tính: chiếm khoảng **185 MB** (gấp nhiều lần phần mã nguồn trang web).
  2. Mở trang chủ trên trình duyệt, nhấn **F12** → chọn thẻ **Network** (Mạng) → nhấn **Ctrl+R** (hoặc **Cmd+R** trên Mac) để tải lại trang. Bạn sẽ thấy hơn 30 tệp `.js` được tải cùng một lúc dù bạn chưa bấm vào bài nào.

### 7. Trang giáo viên tải toàn bộ dữ liệu một lúc, dễ chậm khi nhiều học sinh

- **Hiểu đơn giản:** Mỗi lần giáo viên bấm tải kết quả, trang web lấy về **tất cả** hồ sơ học sinh và **tất cả** bài làm từ trước đến nay rồi mới bắt đầu sắp xếp, lọc trên máy giáo viên.
- **Tác động:** Khi số lượng bài làm tăng lên hàng nghìn bản ghi (sau vài học kì hoặc nhiều lớp cùng dùng), trang tải sẽ chậm rõ rệt và tăng chi phí đọc dữ liệu trên Firebase.
- **Cách tự kiểm chứng:**
  1. Vào trang giáo viên (`#/teacher`).
  2. Quan sát khu vực nút **"Tải kết quả của tất cả học sinh"**: không có bộ lọc chọn _năm học / trường / lớp_ trước khi tải dữ liệu từ máy chủ.

### 8. Khó tự cập nhật nội dung, đề thi & một số lỗi kỹ thuật nhỏ

- **Khó sửa bài / thêm đề:** Chưa có giao diện dành cho giáo viên tự soạn hoặc sửa câu hỏi trên web. Muốn đổi dù chỉ 1 câu hỏi, phải mở tệp mã nguồn (một số tệp như `js/exams_data.js` hay `js/pisa_cd.js` đang bị dồn nén chỉ trên 2 dòng rất dài, rất khó đọc và dễ gõ nhầm), sau đó phải tăng số phiên bản `VER` trong `sw.js` rồi đăng lại trang web thì máy học sinh mới nhận bản mới.
- **2 lỗi nhỏ dễ thấy ngay:**
  1. **Nút mở mô phỏng PhET ngay trong trang đang bị tắt trên web chính** (trong `js/app.js` dòng 10 có điều kiện `&& false`): khi mở một bài học trên web thật, học sinh chỉ thấy nút mở PhET sang tab mới, không có nút _"Mở ngay trong trang"_.
  2. **Đường dẫn tải slide PowerPoint bị gắn cứng tên miền cũ** (`https://phungnhatanh.github.io/vatli11/...` trong `js/app.js` dòng 276): nếu chạy thử trên máy cá nhân hoặc chuyển trang web sang địa chỉ khác, bấm tải slide vẫn trỏ về địa chỉ GitHub Pages cũ thay vì lấy tệp tại nơi đang mở.

---
