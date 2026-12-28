# 01 – Chuẩn hóa dữ liệu học liệu từ JS sang JSON phía server

> Tài liệu con của [Solution.md](../Solution.md) · Chạy trên nền [00-core-platform.md](./00-core-platform.md) · **Bao phủ Vấn đề #1** trong [Problem.md](../Problem.md) _(Đáp án và lời giải nằm công khai trong tệp trang web)_

## 1. Bối cảnh & 4 vấn đề của dữ liệu `.js` hiện tại

Hiện toàn bộ 4 chương + 3 chuyên đề nằm trong `js/data1.js`–`js/data7.js` cùng 3 tệp song ngữ bổ trợ (`js/en_know.js`, `js/en_ex.js`, `js/en_quiz.js`). Cách lưu này gây ra 4 hạn chế lớn:

1. **Trộn lẫn nội dung học với đáp án & phụ thuộc hàm JS runtime:** Dùng `CH.push(...)` và gọi trực tiếp hàm `F()`, `SQ()`, `FM()`, `Q()` từ `js/core.js`. Backend không đọc trực tiếp như dữ liệu thuần được.
1. **Không khóa được nội dung chương sau ở máy chủ:** Trình duyệt tải sẵn cả 7 file `data1–7.js` ngay khi mở trang, nên học sinh vẫn xem được toàn bộ đáp án và chương chưa mở.
1. **Song ngữ Việt – Anh bị xé lẻ sang 4 tệp khác nhau:** 1 bài học bị tách ra `data*.js` + `en_know.js` + `en_ex.js` + `en_quiz.js`, nối với nhau theo chỉ số mảng nên rất dễ lệch câu khi chỉnh sửa.
1. **Khó validate & tải nặng một lần:** Không kiểm tra schema tự động (Zod) được; vào trang chủ phải tải hết cả 7 chương thay vì tải theo chương (lazy-load).

---

## 2. Giải pháp đề xuất

- **Chỉ chuyển dữ liệu thuần sang JSON** và đặt ở thư mục `server-data/` (**chỉ phía server đọc được, ngoài `public/`**, đã khai báo sẵn `includeFiles: "server-data/**"` trong `vercel.json` ở [00-core-platform.md](./00-core-platform.md)). **Giữ nguyên `.js`** cho mã tương tác (25 thí nghiệm ảo `sims*.js`, 16 game mô phỏng `games*.js`) trong `public/js/`.
- **Không tạo 3 bảng tĩnh `chapters`, `tests`, `questions` trong Neon PostgreSQL** — tệp JSON trong Git là nguồn sự thật duy nhất (single source of truth), chỉ **người quản lý source code** mới thêm/sửa bài test (không lo backup DB hay đồng bộ seed).
- **Chốt chuẩn mã chương (`chapter_code`):** thống nhất dùng **`ch1`..`ch4`** cho 4 chương chính và **`cd1`..`cd3`** cho 3 chuyên đề _(khớp 100% với `00-core-platform.md` và SQL DDL trong `Solution.md`)_.
- **Tách rõ 2 nhóm tệp:**
  - `server-data/chapters/ch1.json`..`ch4.json`, `cd1.json`..`cd3.json`: nội dung bài học công khai (công thức render sẵn về HTML thuần, gộp song ngữ `{ "vi", "en" }`, có `slidesUrl`/`pdfUrls`, **không có đáp án**). Backend trả theo từng chương qua API sau khi kiểm tra mở khóa.
  - `server-data/tests/ch1-tests.json`..`ch4-tests.json`, `cd1-tests.json`..`cd3-tests.json`: đề kiểm tra & đáp án bảo mật (`mcq`, `true_false`, `short_answer`, `open`). Chỉ Backend API đọc để phát đề (lọc bỏ `answerKey`/`explanation`) và chấm điểm.
- **Quy ước bắt buộc về mã định danh (`code`):** Một khi `chapter_code`, `test_code` hoặc `question.code` đã được lớp học sử dụng thì **không được đổi mã** để tránh làm đứt lịch sử điểm trong `attempts` và cấu hình trong `class_chapter_tests`.

### Bảng ánh xạ dữ liệu cũ → JSON chuẩn

| Nguồn cũ (`data1–7.js` + `en_*.js`)                     | JSON chuẩn                                                                                        | Nơi lưu & liên kết với SQL                              |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `ch.id`, `kind`, `rn`, `color`, `icon`, `title`, `desc` | `id`, `code`, `kind` (`chapter`/`topic`), `romanNumeral`, `color`, `icon`, `title`, `description` | `server-data/chapters/*.json` (SQL giữ `chapter_code`)  |
| `lesson.goal`, `lesson.en.sum`, `lesson.en.vocab`       | `lessons[].goal`, `summaryEn`, `vocab`                                                            | `server-data/chapters/*.json`                           |
| `lesson.html` + `en_know`                               | `lessons[].knowledgeHtml.{vi, en}`                                                                | `server-data/chapters/*.json` (trả qua API có kiểm tra) |
| `lesson.ex` + `en_ex`                                   | `lessons[].examples[]` (`question`, `hint`, `solution`)                                           | `server-data/chapters/*.json`                           |
| `lesson.quiz` (25 × 5 câu) + `en_quiz`                  | `tests[]` (`testType: "quiz"`, `code`)                                                            | `server-data/tests/*.json` (SQL giữ `test_code`)        |
| `ch.test` (7 × 10 câu) + `en_quiz`                      | `tests[]` (`testType: "chapter_test"`, `timeLimitSec`)                                            | `server-data/tests/*.json` (SQL giữ `test_code`)        |

---


## 3. Cấu trúc JSON chuẩn

**Tệp 1 — Nội dung chương & bài học (`server-data/chapters/ch1.json`):**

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
  "description": { "vi": "Dao động điều hòa, con lắc, năng lượng, cộng hưởng.", "en": null },
  "chapterTestCode": "ch1-test",
  "lessons": [
    {
      "id": "1.1",
      "displayNo": null,
      "sortOrder": 1,
      "title": { "vi": "Dao động điều hòa", "en": "Simple harmonic motion" },
      "goal": { "vi": "Mô tả được dao động điều hòa; viết được phương trình...", "en": null },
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

**Tệp 2 — Đề kiểm tra & đáp án bảo mật (`server-data/tests/ch1-tests.json`):**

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


> Với 3 Chuyên đề (`data5.js`–`data7.js`): đặt `code` là `"cd1"`, `"cd2"`, `"cd3"`, `kind: "topic"`, `romanNumeral: "I" | "II" | "III"` và giữ `displayNo: 1..9` trong từng bài. Hỗ trợ mở rộng `type` (`mcq`, `true_false`, `short_answer`, `open`) cho `exams_data.js` và `pisa_data.js` về sau.

---


## 4. Đặc tả chi tiết để AI triển khai trên nền `00-core-platform`

   > Tuân thủ đúng quy tắc ở Mục 5 của [00-core-platform.md](./00-core-platform.md): TypeScript ESM (import nội bộ dùng đuôi `.js`), `strict: true`, validate bằng `zod`, dùng `sql` của Neon và `requireAuth` của Hono.

### 4.1. Script chuyển đổi & Kiểm tra dữ liệu (`scripts/` + `server/schemas/content.ts`)

1. **`server/schemas/content.ts`:**
   - Định nghĩa Zod schema dùng chung cho `ChapterFileSchema`, `ChapterSummarySchema`, `TestFileSchema`, `TestItemSchema`, `QuestionSchema` (ràng buộc `correctIndex` nằm trong phạm vi `options.length`, không thiếu trường bắt buộc).
2. **`scripts/convert-data-to-json.ts`** (chạy 1 lần bằng `npx tsx scripts/convert-data-to-json.ts`):
   - Đọc `public/js/data1.js`–`data7.js` cùng `en_know.js`, `en_ex.js`, `en_quiz.js` trong Node `vm` sandbox kèm stub các hàm `F`, `SQ`, `FM`, `Q` từ `core.js` để render sẵn HTML thuần.
   - Tách xuất ra 7 file `server-data/chapters/{ch1..ch4,cd1..cd3}.json` và 7 file `server-data/tests/{ch1..ch4,cd1..cd3}-tests.json`.
   - Ánh xạ `lesson.en.html` (từ `en_know.js`), `ex.en` (từ `en_ex.js`), `quiz[].en` và `test.qs[].en` (từ `en_quiz.js`, kể cả `data5–7.js` vốn nhúng sẵn qua `QE`) thành object `{ vi, en }`.
   - Bảo toàn dữ liệu: khởi tạo `slidesUrl` bằng link tương ứng (tạm lấy từ `LECT` cho tới khi chuyển xong sang Google Drive ở [07-luu-tru-tai-lieu-google-drive.md](./07-luu-tru-tai-lieu-google-drive.md)), `pdfUrls` rỗng hoặc ánh xạ từ `AIEX`.
3. **`scripts/validate-data.ts`** (gắn script `"validate:data": "tsx scripts/validate-data.ts"` vào `package.json`):
   - Validate toàn bộ file trong `server-data/` bằng Zod.
   - Kiểm tra toàn vẹn: đúng **7 chương**, **25 bài học**, **125 câu quiz**, **70 câu test chương**; không trùng `chapter.code`, `test.code`, `question.code`; mọi `chapterTestCode` và `quizTestCode` đều tồn tại trong `server-data/tests/*.json`.
   - Chạy kiểm tra trước mỗi lần commit / deploy Vercel.

### 4.2. Module đọc JSON phía Server (`server/data-loader.ts`)

- Đọc tệp bằng `path.join(process.cwd(), 'server-data', ...)` (khớp `includeFiles: "server-data/**"` trong `vercel.json` ở `00-core-platform.md`).
- **Cache in-memory ở module scope** (`Map`) để Vercel Serverless không đọc lặp ổ đĩa ở các request kế tiếp trong cùng instance.
- Export 4 hàm rõ ràng:
  - `listChapterSummaries()`: trả danh sách nhẹ 7 chương (id, code, kind, romanNumeral, sortOrder, color, icon, title, description, danh sách `{ id, displayNo, title, simKey }`) — **không kèm `knowledgeHtml`, `examples`, hay đề thi**.
  - `getChapterContent(chapterCode)`: trả toàn bộ nội dung học (`chapters/<code>.json`) — **không kèm đáp án**.
  - `getTestWithAnswers(testCode)`: trả đề đầy đủ kèm `answerKey` và `explanation` _(chỉ dùng nội bộ phía server cho luồng chấm điểm ở [02-chong-mat-tien-do-auto-save.md](./02-chong-mat-tien-do-auto-save.md))_.
  - `getPublicTest(testCode)`: lọc bỏ hoàn toàn `answerKey` và `explanation` trước khi trả về client _(tiện ích dùng cho kiểm tra hoặc xem trước cấu trúc)_.
- Export thêm `isValidChapterCode(code)` và `isValidTestCode(code)` để các router (`02`, `04`, `05`) validate dữ liệu trước khi ghi vào PostgreSQL.

### 4.3. Hono Router (`server/routers/chapters.ts`)

Mount vào `server/app.ts` (sau khi đăng ký middleware `requireAuth` từ `server/auth.ts`):

- **`GET /api/chapters`:** trả `listChapterSummaries()` để trang chủ hiển thị đủ 4 chương + 3 chuyên đề mà **không lộ nội dung hay đáp án**.
- **`GET /api/classes/:classId/chapters/:chapterCode/content`** (`requireAuth`):
  - Validate `chapterCode` hợp lệ (`404` nếu không tồn tại).
  - Kiểm tra học sinh đã được duyệt vào lớp (`class_members.status = 'approved'`) hoặc là giáo viên phụ trách lớp / admin (`403` nếu không đủ quyền).
  - Kiểm tra điều kiện mở khóa chương (tích hợp luật từ [05-mo-khoa-tuan-tu-chuong.md](./05-mo-khoa-tuan-tu-chuong.md); tạm cho phép `ch1` mở mặc định trước khi hoàn tất `05`).
  - Trả JSON nội dung từ `getChapterContent(chapterCode)`.

### 4.4. Dọn dẹp bắt buộc ở Frontend (`public/`)

Sau khi xác nhận `scripts/validate-data.ts` đạt 100% và API trả đúng dữ liệu:

1. **Xóa 10 tệp dữ liệu cũ khỏi `public/js/`:** `data1.js`–`data7.js`, `en_know.js`, `en_ex.js`, `en_quiz.js`.
2. **Gỡ 10 thẻ `<script>` tương ứng** trong `public/index.html`.
3. **BẮT BUỘC cập nhật `public/sw.js`:** xóa đủ 10 đường dẫn trên khỏi mảng `CORE` và tăng `VER` (ví dụ `'vl11-v13'`). _Nếu quên bước này, `caches.addAll(CORE)` sẽ bị lỗi 404 làm hỏng Service Worker trên máy học sinh._
4. **Cập nhật `public/js/app.js`:** thay vì đọc biến global `CH`, gọi `GET /api/chapters` cho trang chủ và `GET /api/classes/:classId/chapters/:chapterCode/content` khi mở từng chương/bài (có cache nhẹ phía client theo phiên).

---

## 5. Các điểm cần thảo luận & chốt

1. **Phạm vi convert thêm:** Có convert luôn `exams_data.js` (84 KB) và `pisa_data.js` / `pisa_x.js` (~119 KB) sang `server-data/tests/*.json` trong cùng đợt này không? _(Cả hai đều đang chứa đáp án công khai ở client; bắt buộc convert nếu dùng để chấm điểm chính thức.)_
2. **Kiểm tra nhanh 5 câu cuối mỗi bài (`quiz`):** Nên đưa vào server chấm làm bài bắt buộc qua chương, hay giữ luyện tập tự do không tính điều kiện?
3. **Ảnh trong câu hỏi (`public/images/exam/*.jpg`, 1,2 MB):** Giữ nguyên trong `public/images/exam/` (rất nhẹ) hay chuyển chung lên Google Drive cùng tài liệu `.pptx`?
4. **Hiển thị danh mục trang chủ (`GET /api/chapters`):** Cho phép mở công khai khi chưa đăng nhập (để khách/học sinh mới xem tổng quan chương trình trước khi đăng nhập Google), hay bắt buộc đăng nhập?
