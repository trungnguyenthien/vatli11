import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { verify } from 'hono/jwt';
import { z } from 'zod';
import { SESSION_COOKIE_NAME, requireAuth, type AppEnv } from '../auth.js';
import { config } from '../config.js';
import {
  getChapterCodeForTest,
  getChapterContent,
  getPublicTest,
  getTestWithAnswers,
  isValidChapterCode,
  isValidTestCode,
  listChapterSummaries,
  listPublicTestsForChapter,
} from '../data-loader.js';
import { ensureClassArchivedColumn, sql } from '../db.js';
import {
  materializePublicQuestions,
  type GradedQuestionResult,
  type QuestionOrderItem,
} from '../grading.js';
import {
  buildAllUnlockedStatuses,
  formatChapterLabel,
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
          await ensureClassArchivedColumn();
          const memberRows = (await sql`
            SELECT m.class_id
            FROM class_members m
            JOIN classes c ON c.id = m.class_id
            WHERE m.student_id = ${u.id}
              AND m.status = 'approved'
              AND c.archived_at IS NULL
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

// 5. Chấm điểm phía server (chỉ dành cho học sinh tự do; KHÔNG trả đáp án đúng hay lời giải)
chaptersRouter.post('/tests/:testCode/check', async (c) => {
  const testCode = c.req.param('testCode');
  const test = getTestWithAnswers(testCode);
  if (!test) {
    return c.json({ error: 'Không tìm thấy bài kiểm tra.' }, 404);
  }

  // Chặn học sinh thuộc lớp quản lý gọi thẳng API này để dò đúng/sai trước khi nộp bài qua lớp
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
          await ensureClassArchivedColumn();
          const memberRows = (await sql`
            SELECT 1
            FROM class_members m
            JOIN classes c ON c.id = m.class_id
            WHERE m.student_id = ${u.id}
              AND m.status = 'approved'
              AND c.archived_at IS NULL
            LIMIT 1
          `) as Record<string, unknown>[];
          if (memberRows.length > 0) {
            return c.json(
              { error: 'Học sinh thuộc lớp quản lý vui lòng nộp bài qua lớp học.' },
              403,
            );
          }
        }
      }
    } catch {
      // Token hết hạn hoặc không hợp lệ -> coi như khách tự do
    }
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
  const missingCount = test.questions.filter(
    (q) => !Object.prototype.hasOwnProperty.call(answers, q.code),
  ).length;
  if (missingCount > 0) {
    return c.json(
      {
        error: 'Em cần trả lời đầy đủ tất cả các câu trước khi nộp bài.',
        code: 'INCOMPLETE_ANSWERS',
        missingCount,
      },
      400,
    );
  }

  let rightCount = 0;
  let answeredCount = 0;

  const results = test.questions.map((q) => {
    const selectedIndex = answers[q.code];
    answeredCount++;

    const correctIdx =
      typeof q.answerKey.correctIndex === 'number'
        ? q.answerKey.correctIndex
        : null;
    const isCorrect = correctIdx !== null && selectedIndex === correctIdx;
    if (isCorrect) rightCount++;

    return {
      code: q.code,
      selectedIndex,
      isCorrect,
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

// 6. Danh mục bài tập công khai cho học sinh tự do (KHÔNG khóa chương, KHÔNG chỉ tiêu điểm, KHÔNG kèm đáp án)
chaptersRouter.get('/tasks/catalog', (c) => {
  const summaries = listChapterSummaries();
  const chapters = summaries.map((ch) => {
    const lessonOrder = new Map(ch.lessons.map((l) => [l.id, l.sortOrder]));
    const tests = listPublicTestsForChapter(ch.code)
      .slice()
      .sort((a, b) => {
        if (a.testType !== b.testType) {
          return a.testType === 'chapter_test' ? 1 : -1;
        }
        const oa = a.lessonCode ? (lessonOrder.get(a.lessonCode) ?? 999) : 999;
        const ob = b.lessonCode ? (lessonOrder.get(b.lessonCode) ?? 999) : 999;
        return oa - ob || a.code.localeCompare(b.code);
      });

    return {
      chapterCode: ch.code,
      chapterId: ch.id,
      chapterTitle: formatChapterLabel(ch),
      color: ch.color,
      icon: ch.icon,
      tests: tests.map((t) => ({
        testCode: t.code,
        testType: t.testType,
        lessonCode: t.lessonCode,
        title: t.title.vi,
        questionCount: t.questions.length,
        timeLimitSec: t.timeLimitSec,
      })),
    };
  });

  return c.json({ chapters });
});

// 7. Danh sách bài tập theo lớp quản lý cho học sinh (có chỉ tiêu pass_score, bắt buộc, trạng thái mở khóa tuần tự)
chaptersRouter.get('/classes/:classId/my-tasks', requireAuth, async (c) => {
  const classId = c.req.param('classId');
  if (!uuidSchema.safeParse(classId).success) {
    return c.json({ error: 'Mã lớp học không hợp lệ.' }, 400);
  }

  const user = c.get('user');
  const classRows = (await sql`
    SELECT id, teacher_id, name, school_name, school_year
    FROM classes
    WHERE id = ${classId}
    LIMIT 1
  `) as {
    id: string;
    teacher_id: string;
    name: string;
    school_name: string | null;
    school_year: string;
  }[];

  const cls = classRows[0];
  if (!cls) {
    return c.json({ error: 'Không tìm thấy lớp học.' }, 404);
  }

  const isStaff =
    user.role === 'admin' || (user.role === 'teacher' && cls.teacher_id === user.id);

  if (!isStaff) {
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
  }

  const [unlockStatuses, assignedRows, scoreRows, inProgressRows] = (await Promise.all([
    isStaff ? Promise.resolve(buildAllUnlockedStatuses()) : getStudentChapterUnlocks(classId, user.id),
    sql`
      SELECT chapter_code, test_code, pass_score, is_required, sort_order
      FROM class_chapter_tests
      WHERE class_id = ${classId}
        AND is_active = TRUE
      ORDER BY sort_order ASC, test_code ASC
    `,
    sql`
      SELECT
        chapter_code,
        test_code,
        MAX(score) AS best_score,
        COUNT(id) AS attempt_count,
        MAX(submitted_at) AS last_submitted_at
      FROM attempts
      WHERE class_id = ${classId}
        AND student_id = ${user.id}
        AND status = 'submitted'
      GROUP BY chapter_code, test_code
    `,
    sql`
      SELECT test_code, expires_at
      FROM attempts
      WHERE class_id = ${classId}
        AND student_id = ${user.id}
        AND status = 'in_progress'
    `,
  ])) as [
    Awaited<ReturnType<typeof getStudentChapterUnlocks>>,
    {
      chapter_code: string;
      test_code: string;
      pass_score: string | number;
      is_required: boolean;
      sort_order: number;
    }[],
    {
      chapter_code: string;
      test_code: string;
      best_score: string | number | null;
      attempt_count: string | number;
      last_submitted_at: string | Date | null;
    }[],
    { test_code: string; expires_at: string | Date | null }[],
  ];

  const summaries = listChapterSummaries();
  const unlockMap = new Map(unlockStatuses.map((u) => [u.chapterCode, u]));

  const scoreMap = new Map<
    string,
    { bestScore: number | null; attemptCount: number; lastSubmittedAt: string | null }
  >();
  for (const r of scoreRows) {
    scoreMap.set(`${r.chapter_code}:${r.test_code}`, {
      bestScore: r.best_score === null ? null : Number(r.best_score),
      attemptCount: Number(r.attempt_count || 0),
      lastSubmittedAt: r.last_submitted_at ? new Date(r.last_submitted_at).toISOString() : null,
    });
  }

  const inProgressSet = new Set(inProgressRows.map((r) => r.test_code));

  const assignedByChapter = new Map<string, typeof assignedRows>();
  for (const row of assignedRows) {
    const arr = assignedByChapter.get(row.chapter_code);
    if (arr) arr.push(row);
    else assignedByChapter.set(row.chapter_code, [row]);
  }

  const chapters = summaries.map((ch) => {
    const pubTests = new Map(listPublicTestsForChapter(ch.code).map((t) => [t.code, t]));
    const st = unlockMap.get(ch.code);
    const assigned = assignedByChapter.get(ch.code) ?? [];

    const tests = assigned
      .map((row) => {
        const pub = pubTests.get(row.test_code);
        if (!pub) return null;
        const agg = scoreMap.get(`${ch.code}:${row.test_code}`);
        const passScore = Number(row.pass_score);
        const bestScore = agg?.bestScore ?? null;
        const passed = bestScore !== null && bestScore >= passScore;
        return {
          testCode: pub.code,
          testType: pub.testType,
          lessonCode: pub.lessonCode,
          title: pub.title.vi,
          questionCount: pub.questions.length,
          timeLimitSec: pub.timeLimitSec,
          passScore,
          isRequired: Boolean(row.is_required),
          sortOrder: Number(row.sort_order),
          bestScore,
          attemptCount: agg?.attemptCount ?? 0,
          passed,
          inProgress: inProgressSet.has(pub.code),
          lastSubmittedAt: agg?.lastSubmittedAt ?? null,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    return {
      chapterCode: ch.code,
      chapterId: ch.id,
      chapterTitle: formatChapterLabel(ch),
      color: ch.color,
      icon: ch.icon,
      unlocked: st ? st.unlocked : true,
      completed: st ? st.completed : false,
      overrideReason: st ? st.overrideReason : null,
      requiredCount: st ? st.requiredCount : 0,
      passedRequiredCount: st ? st.passedRequiredCount : 0,
      blockingChapterCode: st ? st.blockingChapterCode : null,
      blockingChapterTitle: st ? st.blockingChapterTitle : null,
      blockingMissingTests: st ? st.blockingMissingTests : [],
      tests,
    };
  });

  return c.json({
    classInfo: {
      id: cls.id,
      name: cls.name,
      schoolName: cls.school_name,
      schoolYear: cls.school_year,
    },
    chapters,
  });
});

// 8. Xem lại đáp án & lời giải của lượt nộp bài gần nhất (chỉ mở SAU KHI học sinh đã submit)
chaptersRouter.get('/classes/:classId/my-tasks/:testCode/review', requireAuth, async (c) => {
  const classId = c.req.param('classId');
  const testCode = c.req.param('testCode');

  if (!uuidSchema.safeParse(classId).success) {
    return c.json({ error: 'Mã lớp học không hợp lệ.' }, 400);
  }
  if (!isValidTestCode(testCode)) {
    return c.json({ error: 'Không tìm thấy bài kiểm tra.' }, 404);
  }

  const user = c.get('user');
  const classRows = (await sql`
    SELECT id, teacher_id FROM classes WHERE id = ${classId} LIMIT 1
  `) as { id: string; teacher_id: string }[];
  const cls = classRows[0];
  if (!cls) {
    return c.json({ error: 'Không tìm thấy lớp học.' }, 404);
  }

  const isStaff =
    user.role === 'admin' || (user.role === 'teacher' && cls.teacher_id === user.id);
  if (!isStaff) {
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

    // Khóa xem kết quả chi tiết từng câu cho đến khi học sinh đạt đủ điều kiện tối thiểu qua chương
    const chapterCode = getChapterCodeForTest(testCode);
    const chStatus = chapterCode
      ? await getStudentChapterUnlock(classId, user.id, chapterCode)
      : null;
    if (!chStatus?.completed) {
      return c.json(
        {
          error: 'Em cần đạt đủ điều kiện tối thiểu để qua chương này trước khi xem kết quả chi tiết từng câu.',
          code: 'CHAPTER_NOT_COMPLETED',
          chapterCode,
          missingTests: chStatus?.missingTests ?? [],
        },
        403,
      );
    }
  }

  const rows = (await sql`
    SELECT id, score, right_count, total_count, pass_score_snapshot, duration_sec,
           submitted_at, question_order, answers_json, grading_detail
    FROM attempts
    WHERE class_id = ${classId}
      AND student_id = ${user.id}
      AND test_code = ${testCode}
      AND status = 'submitted'
    ORDER BY submitted_at DESC
    LIMIT 1
  `) as {
    id: string;
    score: string | number | null;
    right_count: number | null;
    total_count: number | null;
    pass_score_snapshot: string | number | null;
    duration_sec: number | null;
    submitted_at: string | Date;
    question_order: QuestionOrderItem[] | null;
    answers_json: Record<string, number> | null;
    grading_detail: GradedQuestionResult[] | null;
  }[];

  const attempt = rows[0];
  if (!attempt) {
    return c.json({ error: 'Em cần nộp bài trước khi xem kết quả.' }, 404);
  }

  const test = getTestWithAnswers(testCode);
  if (!test) {
    return c.json({ error: 'Không tìm thấy đề kiểm tra.' }, 404);
  }

  const publicQuestions = materializePublicQuestions(test, attempt.question_order);
  const fullByCode = new Map(test.questions.map((q) => [q.code, q]));
  const detailByCode = new Map(
    (Array.isArray(attempt.grading_detail) ? attempt.grading_detail : []).map((d) => [d.code, d]),
  );

  // TUYỆT ĐỐI không trả đáp án đúng hay lời giải về cho học sinh — chỉ trả trạng thái đúng/sai
  const questions = publicQuestions.map((pq) => {
    const full = fullByCode.get(pq.code);
    const det = detailByCode.get(pq.code);
    const fallbackSel =
      attempt.answers_json && Object.prototype.hasOwnProperty.call(attempt.answers_json, pq.code)
        ? attempt.answers_json[pq.code]
        : null;
    const selectedIndex = det ? det.selectedIndex : fallbackSel;
    const rightIdx =
      det?.correctIndex ??
      (typeof full?.answerKey.correctIndex === 'number' ? full.answerKey.correctIndex : null);
    const isCorrect =
      det ? det.isCorrect : selectedIndex !== null && rightIdx !== null && selectedIndex === rightIdx;
    return {
      code: pq.code,
      prompt: pq.prompt,
      options: pq.options,
      selectedIndex,
      isCorrect,
    };
  });

  const score = Number(attempt.score ?? 0);
  const passScore = Number(attempt.pass_score_snapshot ?? 5);

  return c.json({
    testCode: test.code,
    title: test.title.vi,
    attempt: {
      id: attempt.id,
      score,
      rightCount: attempt.right_count ?? 0,
      totalCount: attempt.total_count ?? test.questions.length,
      passScore,
      passed: score >= passScore,
      durationSec: attempt.duration_sec ?? 0,
      submittedAt: new Date(attempt.submitted_at).toISOString(),
    },
    questions,
  });
});
