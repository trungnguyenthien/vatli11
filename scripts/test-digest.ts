import assert from 'node:assert/strict';
import {
  TEACHER_DIGEST_BATCH_DELAY_SEC,
  TEACHER_DIGEST_BATCH_SIZE,
  buildTeacherDigests,
  chunkTeacherIds,
  type PendingChangeEvent,
} from '../server/digest.js';

// 1. Không có sự kiện -> không gửi email nào
{
  const digests = buildTeacherDigests([], 'https://vatly-songngu.vercel.app');
  assert.deepEqual(digests, []);
}

const sampleEvents: PendingChangeEvent[] = [
  // Giáo viên 1 - Lớp 11A2 - Chương 1: học sinh A nộp lần 1 chưa đạt (4 điểm), lần 2 đạt (7 điểm) & hoàn thành chương
  {
    id: '101',
    teacherId: 't1',
    teacherEmail: 'gv1@example.com',
    teacherName: 'Thầy Anh',
    classId: 'c1',
    className: '11A2',
    schoolYear: '2026-2027',
    chapterCode: 'ch1',
    chapterTitle: 'Chương 1: Dao động',
    studentId: 's1',
    studentName: 'Nguyễn Văn A <script>alert(1)</script>',
    testCode: 'ch1-test',
    testTitle: 'Kiểm tra Chương 1',
    eventType: 'test_submitted',
    oldStatus: 'not_started',
    newStatus: 'failed',
    oldBestScore: null,
    newBestScore: 4,
    chapterCompleted: false,
    createdAt: '2026-12-28T01:00:00.000Z',
  },
  {
    id: '102',
    teacherId: 't1',
    teacherEmail: 'gv1@example.com',
    teacherName: 'Thầy Anh',
    classId: 'c1',
    className: '11A2',
    schoolYear: '2026-2027',
    chapterCode: 'ch1',
    chapterTitle: 'Chương 1: Dao động',
    studentId: 's1',
    studentName: 'Nguyễn Văn A <script>alert(1)</script>',
    testCode: 'ch1-test',
    testTitle: 'Kiểm tra Chương 1',
    eventType: 'chapter_completed',
    oldStatus: 'failed',
    newStatus: 'passed',
    oldBestScore: 4,
    newBestScore: 7,
    chapterCompleted: true,
    createdAt: '2026-12-28T02:00:00.000Z',
  },
  // Giáo viên 2 - Lớp 11A5 - Chương 2: cô lập hoàn toàn với GV1
  {
    id: '201',
    teacherId: 't2',
    teacherEmail: 'gv2@example.com',
    teacherName: 'Cô Lan',
    classId: 'c2',
    className: '11A5',
    schoolYear: '2026-2027',
    chapterCode: 'ch2',
    chapterTitle: 'Chương 2: Sóng',
    studentId: 's2',
    studentName: 'Trần Thị B',
    testCode: 'ch2-test',
    testTitle: 'Kiểm tra Chương 2',
    eventType: 'test_passed',
    oldStatus: 'not_started',
    newStatus: 'passed',
    oldBestScore: null,
    newBestScore: 8.5,
    chapterCompleted: false,
    createdAt: '2026-12-28T03:00:00.000Z',
  },
];

// 2. Gom nhóm đúng theo từng GV, gộp 2 lần nộp cùng HS/bài, escape HTML & gắn deep-link
{
  const digests = buildTeacherDigests(sampleEvents, 'https://vatly-songngu.vercel.app/', new Date('2026-12-28T05:00:00.000Z'));
  assert.equal(digests.length, 2);

  const d1 = digests.find((d) => d.teacherId === 't1')!;
  assert.equal(d1.teacherEmail, 'gv1@example.com');
  assert.deepEqual(d1.eventIds, ['101', '102']);
  assert.equal(d1.studentCount, 1);
  assert.equal(d1.chapterCompletedCount, 1);
  assert.ok(d1.html.includes('Chưa làm → Đạt'));
  assert.ok(d1.html.includes('Hoàn thành chương'));
  assert.ok(d1.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!d1.html.includes('<script>alert(1)</script>'));
  assert.ok(d1.html.includes('https://vatly-songngu.vercel.app/manage?tab=progress&amp;classId=c1&amp;chapter=ch1'));
  assert.ok(!d1.html.includes('Trần Thị B'));

  const d2 = digests.find((d) => d.teacherId === 't2')!;
  assert.equal(d2.teacherEmail, 'gv2@example.com');
  assert.deepEqual(d2.eventIds, ['201']);
  assert.equal(d2.studentCount, 1);
  assert.equal(d2.chapterCompletedCount, 0);
  assert.ok(d2.html.includes('Trần Thị B'));
  assert.ok(d2.html.includes('8,5'));
  assert.ok(!d2.html.includes('Nguyễn Văn A'));
}

// 3. Kiểm tra hằng số phân lô & hàm chunkTeacherIds (100 GV -> 7 lô: 6×15 + 1×10, cách nhau 30s)
{
  assert.equal(TEACHER_DIGEST_BATCH_SIZE, 15);
  assert.equal(TEACHER_DIGEST_BATCH_DELAY_SEC, 30);
  assert.deepEqual(chunkTeacherIds([]), []);
  assert.deepEqual(chunkTeacherIds(['a', 'b', 'a', '', 'c'], 2), [['a', 'b'], ['c']]);

  const hundred = Array.from({ length: 100 }, (_, i) => `t-${i + 1}`);
  const chunks = chunkTeacherIds(hundred);
  assert.deepEqual(
    chunks.map((c) => c.length),
    [15, 15, 15, 15, 15, 15, 10],
  );
  assert.equal(chunks.flat().length, 100);
}

console.log('✓ All digest grouping, batching & rendering tests passed.');
