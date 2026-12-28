import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth, type AppEnv } from '../auth.js';
import {
  getChapterContent,
  getPublicTest,
  getTestWithAnswers,
  isValidChapterCode,
  isValidTestCode,
  listChapterSummaries,
} from '../data-loader.js';
import { sql } from '../db.js';

const uuidSchema = z.string().uuid();

const checkAnswersSchema = z.object({
  answers: z.record(z.string(), z.number().int().nonnegative()),
});

export const chaptersRouter = new Hono<AppEnv>();

// 1. Danh mục nhẹ 7 chương/chuyên đề + 25 bài học (không kèm nội dung, không kèm đáp án)
chaptersRouter.get('/chapters', (c) => {
  return c.json({ chapters: listChapterSummaries() });
});

// 2. Nội dung bài học theo chương (công khai ở giai đoạn trước Solution 03 — KHÔNG kèm câu hỏi/đáp án test)
chaptersRouter.get('/chapters/:chapterCode/content', (c) => {
  const chapterCode = c.req.param('chapterCode');
  if (!isValidChapterCode(chapterCode)) {
    return c.json({ error: 'Không tìm thấy chương học.' }, 404);
  }
  return c.json({ chapter: getChapterContent(chapterCode) });
});

// 3. Nội dung bài học có kiểm tra quyền lớp học & mở khóa chương (tích hợp Solution 03 / 05)
chaptersRouter.get('/classes/:classId/chapters/:chapterCode/content', requireAuth, async (c) => {
  const classId = c.req.param('classId');
  const chapterCode = c.req.param('chapterCode');

  if (!uuidSchema.safeParse(classId).success) {
    return c.json({ error: 'Mã lớp học không hợp lệ.' }, 400);
  }
  if (!isValidChapterCode(chapterCode)) {
    return c.json({ error: 'Không tìm thấy chương học.' }, 404);
  }

  const user = c.get('user');
  let allowed = user.role === 'admin';

  if (!allowed && user.role === 'teacher') {
    const owned = (await sql`
      SELECT 1 FROM classes
      WHERE id = ${classId} AND teacher_id = ${user.id}
      LIMIT 1
    `) as Record<string, unknown>[];
    allowed = owned.length > 0;
  }

  if (!allowed) {
    const memberRows = (await sql`
      SELECT 1 FROM class_members
      WHERE class_id = ${classId}
        AND student_id = ${user.id}
        AND status = 'approved'
      LIMIT 1
    `) as Record<string, unknown>[];
    if (memberRows.length === 0) {
      return c.json({ error: 'Bạn chưa được duyệt vào lớp học này.' }, 403);
    }

    // Tạm mở mặc định ch1 trước khi triển khai luật mở khóa tuần tự đầy đủ ở Solution 05
    if (chapterCode !== 'ch1') {
      const overrideRows = (await sql`
        SELECT 1 FROM class_chapter_overrides
        WHERE class_id = ${classId}
          AND student_id = ${user.id}
          AND chapter_code = ${chapterCode}
        LIMIT 1
      `) as Record<string, unknown>[];
      if (overrideRows.length === 0) {
        return c.json(
          { error: 'Chương học này chưa được mở khóa.', code: 'CHAPTER_LOCKED' },
          403,
        );
      }
    }
  }

  return c.json({ chapter: getChapterContent(chapterCode) });
});

// 4. Lấy đề kiểm tra / quiz công khai (đã lọc bỏ hoàn toàn answerKey và explanation)
chaptersRouter.get('/tests/:testCode', (c) => {
  const testCode = c.req.param('testCode');
  if (!isValidTestCode(testCode)) {
    return c.json({ error: 'Không tìm thấy bài kiểm tra.' }, 404);
  }
  return c.json({ test: getPublicTest(testCode) });
});

// 5. Chấm điểm phía server (hỗ trợ chấm 1 câu quiz nhanh hoặc cả bài test chương; sẽ lưu DB ở Solution 02)
chaptersRouter.post('/tests/:testCode/check', async (c) => {
  const testCode = c.req.param('testCode');
  const test = getTestWithAnswers(testCode);
  if (!test) {
    return c.json({ error: 'Không tìm thấy bài kiểm tra.' }, 404);
  }

  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const parsed = checkAnswersSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: 'Định dạng answers không hợp lệ.' }, 400);
  }

  const answers = parsed.data.answers;
  const submittedCodes = Object.keys(answers);
  const questionsToGrade =
    submittedCodes.length > 0 && submittedCodes.length < test.questions.length
      ? test.questions.filter((q) => Object.prototype.hasOwnProperty.call(answers, q.code))
      : test.questions;

  let rightCount = 0;
  let answeredCount = 0;

  const results = questionsToGrade.map((q) => {
    const hasAnswer = Object.prototype.hasOwnProperty.call(answers, q.code);
    const selectedIndex = hasAnswer ? answers[q.code] : null;
    if (selectedIndex !== null) answeredCount++;

    const correctIndex =
      typeof q.answerKey.correctIndex === 'number'
        ? q.answerKey.correctIndex
        : null;
    const isCorrect =
      selectedIndex !== null && correctIndex !== null && selectedIndex === correctIndex;
    if (isCorrect) rightCount++;

    return {
      code: q.code,
      selectedIndex,
      isCorrect,
      correctIndex,
      explanation: q.explanation,
    };
  });

  const totalCount = test.questions.length;
  const score =
    totalCount > 0 ? Math.round((rightCount / totalCount) * 100) / 10 : 0;

  return c.json({
    testCode: test.code,
    rightCount,
    totalCount,
    answeredCount,
    score,
    results,
  });
});
