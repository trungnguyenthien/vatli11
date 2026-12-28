-- Migration 001: 8 bảng dữ liệu động cho hệ thống học Vật lí 11
-- Nguồn thiết kế: Solution.md (Mục 5.2)
-- Lưu ý: Dữ liệu tĩnh (chapters, tests, questions) được quản lý dạng JSON phía server (server-data/).

-- 1. Tài khoản Google (Admin cấp quyền teacher bằng email kể cả trước khi GV login lần đầu)
CREATE TABLE IF NOT EXISTS users (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  google_sub  TEXT UNIQUE,                          -- điền tự động khi đăng nhập Google lần đầu
  email       TEXT UNIQUE NOT NULL,                 -- lưu chữ thường
  full_name   TEXT,
  avatar_url  TEXT,
  role               TEXT NOT NULL DEFAULT 'student'
                     CHECK (role IN ('admin', 'teacher', 'student')),
  teacher_revoked_at TIMESTAMPTZ,                   -- khác NULL = đang tạm gỡ quyền GV (giữ nguyên dữ liệu)
  is_active          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Lớp học & link đăng ký riêng
CREATE TABLE IF NOT EXISTS classes (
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
CREATE INDEX IF NOT EXISTS idx_classes_teacher ON classes(teacher_id);

-- 3. Học sinh đăng ký vào lớp & trạng thái duyệt
--    Email lấy từ Google Account (users.email); Lớp/Trường/Năm học tự map qua class_id → classes
CREATE TABLE IF NOT EXISTS class_members (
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
CREATE INDEX IF NOT EXISTS idx_members_class_status ON class_members(class_id, status);

-- 4. Cấu hình bài tập theo từng Lớp × Chương (chọn test_code từ kho JSON & điểm tối thiểu để đạt)
CREATE TABLE IF NOT EXISTS class_chapter_tests (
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
CREATE INDEX IF NOT EXISTS idx_cct_class_chapter ON class_chapter_tests(class_id, chapter_code) WHERE is_active = TRUE;

-- 5. Mở khóa ngoại lệ chương (GV mở tay hoặc giữ mở cho HS cũ khi đổi điểm sàn)
CREATE TABLE IF NOT EXISTS class_chapter_overrides (
  class_id     UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chapter_code TEXT NOT NULL,                       -- khớp JSON: 'ch1'..'cd3'
  reason       TEXT NOT NULL,                       -- 'teacher_override' | 'grandfathered'
  granted_by   UUID REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (class_id, student_id, chapter_code)
);

-- 6. Lượt làm bài (máy chủ tạo khi bắt đầu, lưu nháp, khôi phục & chấm điểm bằng JSON khi nộp)
CREATE TABLE IF NOT EXISTS attempts (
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
CREATE UNIQUE INDEX IF NOT EXISTS uq_attempts_in_progress
  ON attempts(class_id, chapter_code, test_code, student_id)
  WHERE status = 'in_progress';
CREATE INDEX IF NOT EXISTS idx_attempts_matrix
  ON attempts(class_id, chapter_code, student_id, test_code, score DESC)
  WHERE status = 'submitted';

-- 7. Hàng đợi thay đổi trạng thái (phục vụ email tổng hợp 6 mốc giờ cho GV)
CREATE TABLE IF NOT EXISTS chapter_change_events (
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
CREATE INDEX IF NOT EXISTS idx_events_unnotified
  ON chapter_change_events(teacher_id, created_at)
  WHERE digest_batch_id IS NULL;

-- 8. Nhật ký gửi email
CREATE TABLE IF NOT EXISTS email_logs (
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
