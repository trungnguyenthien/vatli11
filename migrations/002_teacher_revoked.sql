-- Migration 002: Thêm cột teacher_revoked_at để tạm gỡ / khôi phục quyền giáo viên không mất dữ liệu
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS teacher_revoked_at TIMESTAMPTZ;
