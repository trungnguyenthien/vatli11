# 07 – Chuyển tài liệu PDF/PPTX sang Google Drive & quy trình Claude Code MCP

> Tài liệu con của [Solution.md](../Solution.md) · Liên quan: [01-chuan-hoa-du-lieu-json.md](./01-chuan-hoa-du-lieu-json.md)

## 1. Bối cảnh & Số liệu thực tế

Hiện trang web đang cho học sinh mở xem / tải về trực tiếp **40 tệp tài liệu tĩnh** nằm ngay trong repo:
- **`bai_giang/` (25 file `.pptx`):** tổng **185 MB** (trung bình ~7,4 MB/file, lớn nhất 12 MB — `Chuong2_Bai3_song_ngu.pptx`).
- **`docs/` (15 file `.pdf`):** tổng **7,0 MB** (lớn nhất 3,5 MB — `kttx_8de.pdf`, còn lại ~200–320 KB/file).

### Rủi ro khi đưa lên Vercel Hobby (miễn phí)
- **Hạn mức băng thông cứng 100 GB/tháng:** Với quy mô **1.000 học sinh**, trung bình mỗi em chỉ được dùng tối đa **~100 MB/tháng**. Nếu để chung `.pptx` trên Vercel, mỗi em chỉ cần tải ~10–13 file slide là **cạn sạch băng thông của cả trường** (vượt là bị khóa site).
- **Giới hạn 250 MB bundle của Serverless Function:** Nếu cấu hình build vô tình gom `bai_giang/` vào API function thì deploy sẽ thất bại.
- **Repo Git nặng & deploy chậm:** 185 MB file nhị phân chiếm gần hết dung lượng dự án.

---

## 2. Giải pháp đề xuất

### A. Tách tài liệu lên Google Drive (dạng chia sẻ public)
1. Upload toàn bộ 25 file `.pptx` (và cân nhắc cả `docs/*.pdf`) lên [Google Drive](https://drive.google.com) ở chế độ **Anyone with the link – Viewer** (chỉ xem/tải).
2. Xóa các file nhị phân nặng khỏi thư mục repo để repo nhẹ và deploy Vercel nhanh.
3. Lưu đường dẫn Google Drive trực tiếp trong JSON bài học (`slidesUrl`, `pdfUrls` ở `server-data/chapters/*.json`, thay cho đường dẫn cứng `https://phungnhatanh.github.io/vatli11/...` trong `js/app.js`).
4. **Hiệu quả băng thông:** Khi đó Vercel chỉ phục vụ web + API (ước tính **~5–15 GB/tháng cho 1.000 học sinh**), rất dư dả trong hạn mức 100 GB/tháng.

### B. Quy trình tự động cho giáo viên với Claude Code + Plugin/MCP Google Drive
Giáo viên hoặc người quản lý source code có thể cài thêm **plugin hoặc MCP Server kết nối Google Drive** cho **Claude Code** (bật [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) và tạo OAuth Desktop App tại [Google Cloud Credentials](https://console.cloud.google.com/apis/credentials) — xem chi tiết tại [00-core-platform.md](./00-core-platform.md)). Khi có slide/PDF mới hoặc cần cập nhật bản sửa lỗi, chỉ cần ra lệnh trực tiếp cho Claude thực hiện trọn gói:
1. Upload file `.pptx` / `.pdf` mới lên đúng thư mục môn Vật lí 11 trên Google Drive.
2. Tự động bật quyền chia sẻ công khai (*Anyone with the link – Viewer*).
3. Lấy URL tải về và cập nhật thẳng vào trường `slidesUrl` / `pdfUrls` trong file JSON bài học tương ứng để học sinh tải ngay.

*(Không phải mở trình duyệt upload thủ công, copy từng link rồi dán vào code.)*

---

## 3. Các điểm cần thảo luận & chốt

1. **Phạm vi chuyển lên Drive:**
   - *(A)* Chỉ chuyển **`bai_giang/` (185 MB `.pptx`)**, giữ **`docs/` (7 MB `.pdf`)** trên Vercel để mở xem nhanh trong trình duyệt?
   - *(B)* Chuyển **cả `.pptx` lẫn `.pdf`** lên Google Drive cho đồng nhất 1 nơi quản lý?
2. **Tài khoản Google Drive sở hữu file:** Nên dùng **Google Drive chung của tổ Vật lí / trường** thay vì Drive cá nhân để tránh mất link khi đổi giáo viên phụ trách hoặc đầy dung lượng 15 GB miễn phí.
3. **Phương án dự phòng khi Google Drive giới hạn lượt tải đồng thời:** Nếu cả lớp cùng bấm tải 1 file `.pptx` lúc đầu tiết mà Drive tạm giới hạn, có cân nhắc chuyển sang [Cloudflare R2](https://dash.cloudflare.com/) (miễn phí 10 GB lưu trữ + **0đ băng thông tải không giới hạn**) không?
4. **Dạng link gắn cho học sinh:** Dùng link xem trước (`https://drive.google.com/file/d/<ID>/view` — xem được trên điện thoại không cần PowerPoint) hay link tải thẳng (`https://drive.google.com/uc?export=download&id=<ID>`)?
5. **Làm sạch lịch sử Git cũ (tùy chọn):** Sau khi xóa `bai_giang/` khỏi repo, các file cũ vẫn nằm trong `.git` history — có cần dọn lịch sử Git để thu nhỏ dung lượng clone hay chỉ cần xóa ở commit mới?
