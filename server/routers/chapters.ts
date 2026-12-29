import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { verify } from 'hono/jwt';
import { z } from 'zod';
import { SESSION_COOKIE_NAME, requireAuth, type AppEnv } from '../auth.js';
import { config } from '../config.js';
import {
  getChapterContent,
  getPublicTest,
  getTestWithAnswers,
  isValidChapterCode,
  isValidTestCode,
  listChapterSummaries,
} from '../data-loader.js';
import { sql } from '../db.js';
import {
  buildAllUnlockedStatuses,
  formatLockedMessage,
  getStudentChapterUnlock,
  getStudentChapterUnlocks,
} from '../unlock.js';

const uuidSchema = z.string().uuid();

const checkAnswersSchema = z.object({
  answers: z.record(z.string(), z.number().int().nonnegative()),
});

export const chaptersRouter = new Hono<AppEnv>();

// 1. Danh mục nhẹ 7 chương/chuyên đề + 25 bài học (không kèm nội dung, không kèm đáp án)
chaptersRouter.get('/chapters', (c) => {
  return c.json({ chapters: listChapterSummaries() });
});

// 2. Nội dung bài học theo chương (vẫn mở cho khách; chặn học sinh đã vào lớp nhưng chưa mở khóa chương)
chaptersRouter.get('/chapters/:chapterCode/content', async (c) => {
  const chapterCode = c.req.param('chapterCode');
  if (!isValidChapterCode(chapterCode)) {
    return c.json({ error: 'Không tìm thấy chương học.' }, 404);
  }

  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (token) {
    try {
      const payload = (await verify(token, config.JWT_SECRET, 'HS256')) as { sub?: string };
      if (payload?.sub) {
        const userRows = (await sql`
          SELECT id, role FROM users WHERE id = ${payload.sub} AND is_active = TRUE LIMIT 1
        `) as { id: string; role: string }[];
        const u = userRows[0];
        if (u && u.role === 'student') {
          const memberRows = (await sql`
            SELECT class_id FROM class_members
            WHERE student_id = ${u.id} AND status = 'approved'
          `) as { class_id: string }[];
          if (memberRows.length > 0) {
            let anyUnlocked = false;
            let firstLocked = null;
            for (const m of memberRows) {
              const st = await getStudentChapterUnlock(m.class_id, u.id, chapterCode);
              if (st && st.unlocked) {
                anyUnlocked = true;
                break;
              }
              if (!firstLocked && st) firstLocked = st;
            }
            if (!anyUnlocked) {
              return c.json(
                {
                  error: firstLocked ? formatLockedMessage(firstLocked) : 'Chương học này chưa được mở khóa.',
                  code: 'CHAPTER_LOCKED',
                  blockingChapterCode: firstLocked?.blockingChapterCode ?? null,
                  blockingChapterTitle: firstLocked?.blockingChapterTitle ?? null,
                  missingTests: firstLocked?.blockingMissingTests ?? [],
                },
                403,
              );
            }
          }
        }
      }
    } catch {
      // Cookie hết hạn/không hợp lệ -> xem như khách
    }
  }

  return c.json({ chapter: getChapterContent(chapterCode) });
});

// 2b. Trạng thái mở khóa tuần tự 7 chương/chuyên đề cho học sinh trong lớp
chaptersRouter.get('/classes/:classId/unlock-status', requireAuth, async (c) => {
  const classId = c.req.param('classId');
  if (!uuidSchema.safeParse(classId).success) {
    return c.json({ error: 'Mã lớp học không hợp lệ.' }, 400);
  }

  const user = c.get('user');
  if (user.role === 'admin') {
    return c.json({ classId, chapters: buildAllUnlockedStatuses() });
  }

  if (user.role === 'teacher') {
    const owned = (await sql`
      SELECT 1 FROM classes
      WHERE id = ${classId} AND teacher_id = ${user.id}
      LIMIT 1
    `) as Record<string, unknown>[];
    if (owned.length > 0) {
      return c.json({ classId, chapters: buildAllUnlockedStatuses() });
    }
  }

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

  const chapters = await getStudentChapterUnlocks(classId, user.id);
  return c.json({ classId, chapters });
});

// 3. Nội dung bài học có kiểm tra quyền lớp học & mở khóa chương tuần tự (Solution 05)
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

    const st = await getStudentChapterUnlock(classId, user.id, chapterCode);
    if (!st || !st.unlocked) {
      return c.json(
        {
          error: st ? formatLockedMessage(st) : 'Chương học này chưa được mở khóa.',
          code: 'CHAPTER_LOCKED',
          blockingChapterCode: st?.blockingChapterCode ?? null,
          blockingChapterTitle: st?.blockingChapterTitle ?? null,
          missingTests: st?.blockingMissingTests ?? [],
        },
        403,
      );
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
