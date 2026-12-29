-- Migration 003: Thêm cột archived_at để khóa/lưu trữ lớp học mà không xóa dữ liệu
ALTER TABLE classes
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
