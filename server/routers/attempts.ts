import { Hono, type Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { requireAuth, type AppEnv, type AuthUser } from '../auth.js';
import { config } from '../config.js';
import {
  getChapterCodeForTest,
  getTestWithAnswers,
  isValidChapterCode,
  isValidTestCode,
  listChapterSummaries,
} from '../data-loader.js';
import { ensureClassArchivedColumn, sql } from '../db.js';
import {
  DEFAULT_PASS_SCORE,
  SUBMIT_GRACE_SEC,
  buildQuestionOrder,
  gradeAttemptAnswers,
  materializePublicQuestions,
  type GradedQuestionResult,
  type QuestionOrderItem,
} from '../grading.js';
import { enqueueEmail } from '../mailer.js';
import type { TestItem } from '../schemas/content.js';
import {
  formatChapterLabel,
  formatLockedMessage,
  getNextChapterCode,
  getStudentChapterUnlock,
  type ChapterUnlockStatus,
} from '../unlock.js';

const uuidSchema = z.string().uuid();

const quickSubmitSchema = z.object({
  classId: z.string().uuid('Mã lớp học không hợp lệ.'),
  chapterCode: z.string().min(1),
  testCode: z.string().min(1),
  answers: z.record(z.string().min(1), z.number().int().nonnegative()),
});

class ChapterLockedError extends Error {
  status: ChapterUnlockStatus | null;
  constructor(status: ChapterUnlockStatus | null) {
    super(status ? formatLockedMessage(status) : 'Chương học này chưa được mở khóa.');
    this.status = status;
  }
}

const startAttemptSchema = z.object({
  classId: z.string().uuid('Mã lớp học không hợp lệ.'),
  chapterCode: z.string().min(1),
  testCode: z.string().min(1),
});

const answersRecordSchema = z.record(
  z.string().min(1),
  z.number().int().nonnegative(),
);

const draftSchema = z.object({
  answers: answersRecordSchema,
});

const submitSchema = z.object({
  answers: answersRecordSchema.optional(),
});

interface AttemptRow {
  id: string;
  class_id: string;
  chapter_code: string;
  test_code: string;
  student_id: string;
  status: 'in_progress' | 'submitted' | 'expired';
  question_order: QuestionOrderItem[] | null;
  answers_json: Record<string, number> | null;
  grading_detail: GradedQuestionResult[] | null;
  score: string | number | null;
  right_count: number | null;
  total_count: number | null;
  pass_score_snapshot: string | number | null;
  started_at: string | Date;
  expires_at: string | Date | null;
  draft_updated_at: string | Date | null;
  submitted_at: string | Date | null;
  duration_sec: number | null;
}

interface ClassAccessInfo {
  id: string;
  name: string;
  teacher_id: string;
  member_full_name: string | null;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) =>
    ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[ch] ?? ch,
  );
}

function normalizeAnswers(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const parsed = answersRecordSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0) {
      out[k] = v;
    }
  }
  return out;
}

function toMs(val: string | Date | null | undefined): number | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  const ms = d.getTime();
  return Number.isNaN(ms) ? null : ms;
}

function toIso(val: string | Date | null | undefined): string | null {
  const ms = toMs(val);
  return ms === null ? null : new Date(ms).toISOString();
}

function computeRemainingSec(expiresAt: string | Date | null): number | null {
  const expMs = toMs(expiresAt);
  if (expMs === null) return null;
  return Math.max(0, Math.ceil((expMs - Date.now()) / 1000));
}

function getPgErrorCode(err: unknown): string | null {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : null;
  }
  return null;
}

async function checkClassAndChapterAccess(
  user: AuthUser,
  classId: string,
  chapterCode: string,
): Promise<ClassAccessInfo> {
  const classRows = (await sql`
    SELECT id, name, teacher_id
    FROM classes
    WHERE id = ${classId}
    LIMIT 1
  `) as { id: string; name: string; teacher_id: string }[];

  const cls = classRows[0];
  if (!cls) {
    throw new HTTPException(404, { message: 'Không tìm thấy lớp học.' });
  }

  if (user.role === 'admin' || (user.role === 'teacher' && cls.teacher_id === user.id)) {
    return {
      ...cls,
      member_full_name: user.full_name,
    };
  }

  const memberRows = (await sql`
    SELECT full_name
    FROM class_members
    WHERE class_id = ${classId}
      AND student_id = ${user.id}
      AND status = 'approved'
    LIMIT 1
  `) as { full_name: string }[];

  if (memberRows.length === 0) {
    throw new HTTPException(403, { message: 'Bạn chưa được duyệt vào lớp học này.' });
  }

  const st = await getStudentChapterUnlock(classId, user.id, chapterCode);
  if (!st || !st.unlocked) {
    throw new ChapterLockedError(st);
  }

  return {
    ...cls,
    member_full_name: memberRows[0].full_name,
  };
}

async function getConfiguredPassScore(
  classId: string,
  chapterCode: string,
  testCode: string,
): Promise<number> {
  const rows = (await sql`
    SELECT pass_score
    FROM class_chapter_tests
    WHERE class_id = ${classId}
      AND chapter_code = ${chapterCode}
      AND test_code = ${testCode}
    LIMIT 1
  `) as { pass_score: string | number }[];

  if (rows[0]) {
    const parsed = Number(rows[0].pass_score);
    if (Number.isFinite(parsed)) return parsed;
  }
  return DEFAULT_PASS_SCORE;
}

function stripHtmlTags(value: string): string {
  return value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function buildAnswerReviewEmailHtml(test: TestItem, gradingDetail: GradedQuestionResult[]): string {
  if (!gradingDetail.length) return '';
  const detailMap = new Map(gradingDetail.map((g) => [g.code, g]));
  const items = test.questions.map((q, idx) => {
    const r = detailMap.get(q.code);
    const selectedOpt =
      r && typeof r.selectedIndex === 'number'
        ? q.options.find((o) => o.index === r.selectedIndex)
        : null;
    const isCorrect = Boolean(r?.isCorrect);
    const unanswered = !r || r.selectedIndex === null;
    const badgeStyle = isCorrect
      ? 'background:#dcfce7;color:#166534;'
      : 'background:#fee2e2;color:#991b1b;';
    const badgeText = isCorrect ? '✅ Đúng' : unanswered ? '⚠ Chưa trả lời' : '❌ Sai';
    const selLetter = selectedOpt ? 'ABCDEFGH'[selectedOpt.index] || '' : '';

    return `<div style="padding:10px 12px;margin:8px 0;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc">
      <div style="font-weight:700;margin-bottom:4px">
        Câu ${idx + 1}. ${q.prompt.vi}
        <span style="display:inline-block;margin-left:6px;padding:1px 7px;border-radius:99px;font-size:11.5px;font-weight:700;${badgeStyle}">${badgeText}</span>
      </div>
      ${selectedOpt ? `<div style="font-size:13px;color:#334155">Em chọn: <b>${selLetter ? selLetter + '. ' : ''}${selectedOpt.vi}</b></div>` : ''}
      ${!isCorrect ? `<div style="font-size:12.5px;color:#991b1b;margin-top:4px">Câu trả lời chưa chính xác — em hãy ôn lại bài và thử làm lại nhé.</div>` : ''}
    </div>`;
  });

  return `<h3 style="margin:18px 0 6px;color:#0f172a">Chi tiết kết quả từng câu</h3>${items.join('')}`;
}

function buildAnswerReviewEmailText(test: TestItem, gradingDetail: GradedQuestionResult[]): string[] {
  if (!gradingDetail.length) return [];
  const detailMap = new Map(gradingDetail.map((g) => [g.code, g]));
  const lines: string[] = ['', 'CHI TIẾT KẾT QUẢ TỪNG CÂU:'];
  test.questions.forEach((q, idx) => {
    const r = detailMap.get(q.code);
    const selectedOpt =
      r && typeof r.selectedIndex === 'number'
        ? q.options.find((o) => o.index === r.selectedIndex)
        : null;
    const selLetter = selectedOpt ? 'ABCDEFGH'[selectedOpt.index] || '' : '';
    const status = r?.isCorrect ? 'Đúng' : !r || r.selectedIndex === null ? 'Chưa trả lời' : 'Sai';
    lines.push(`Câu ${idx + 1} (${status}): ${stripHtmlTags(q.prompt.vi)}`);
    if (selectedOpt) lines.push(`  Em chọn: ${selLetter ? selLetter + '. ' : ''}${stripHtmlTags(selectedOpt.vi)}`);
  });
  return lines;
}

async function recordChangeEventAndNotify(params: {
  attempt: AttemptRow;
  test: TestItem;
  user: AuthUser;
  classInfo: ClassAccessInfo | null;
  score: number;
  rightCount: number;
  totalCount: number;
  passScore: number;
  passed: boolean;
  autoSubmitted: boolean;
  gradingDetail: GradedQuestionResult[];
  skipEmail?: boolean;
}) {
  const { attempt, test, user, classInfo, score, rightCount, totalCount, passScore, passed, autoSubmitted, gradingDetail, skipEmail } =
    params;

  let oldBestScore: number | null = null;
  try {
    const prevRows = (await sql`
      SELECT MAX(score) AS best_score
      FROM attempts
      WHERE class_id = ${attempt.class_id}
        AND chapter_code = ${attempt.chapter_code}
        AND test_code = ${attempt.test_code}
        AND student_id = ${attempt.student_id}
        AND status = 'submitted'
        AND id <> ${attempt.id}
    `) as { best_score: string | number | null }[];

    if (prevRows[0] && prevRows[0].best_score !== null) {
      const n = Number(prevRows[0].best_score);
      if (Number.isFinite(n)) oldBestScore = n;
    }
  } catch {
    oldBestScore = null;
  }

  const oldStatus =
    oldBestScore === null ? 'not_started' : oldBestScore >= passScore ? 'passed' : 'failed';
  const newStatus = passed ? 'passed' : 'failed';
  const newBestScore = oldBestScore === null ? score : Math.max(oldBestScore, score);

  let chapterCompleted = false;
  try {
    const chStatus = await getStudentChapterUnlock(attempt.class_id, attempt.student_id, attempt.chapter_code);
    chapterCompleted = Boolean(chStatus?.completed);
  } catch {
    chapterCompleted = false;
  }

  let eventType: 'test_submitted' | 'test_passed' | 'score_improved' | 'chapter_completed' = 'test_submitted';
  if (chapterCompleted && oldStatus !== 'passed' && newStatus === 'passed') {
    eventType = 'chapter_completed';
  } else if (oldStatus !== 'passed' && newStatus === 'passed') {
    eventType = 'test_passed';
  } else if (oldBestScore !== null && score > oldBestScore) {
    eventType = 'score_improved';
  }

  const isMeaningfulChange =
    oldStatus === 'not_started' ||
    (oldStatus !== 'passed' && newStatus === 'passed') ||
    (oldBestScore !== null && score > oldBestScore) ||
    eventType === 'chapter_completed';

  if (classInfo && isMeaningfulChange) {
    try {
      await sql`
        INSERT INTO chapter_change_events (
          teacher_id, class_id, chapter_code, student_id, test_code, attempt_id,
          event_type, old_status, new_status, old_best_score, new_best_score, chapter_completed
        )
        VALUES (
          ${classInfo.teacher_id}, ${attempt.class_id}, ${attempt.chapter_code}, ${attempt.student_id},
          ${attempt.test_code}, ${attempt.id}, ${eventType}, ${oldStatus}, ${newStatus},
          ${oldBestScore}, ${newBestScore}, ${chapterCompleted}
        )
      `;
    } catch {
      // Không làm hỏng luồng nộp bài nếu ghi sự kiện lỗi
    }
  }

  if (skipEmail) return chapterCompleted;

  // Bắt buộc await sendEmail hoàn tất trước khi trả response trên Vercel Serverless
  const displayName = classInfo?.member_full_name || user.full_name || user.email;
  const className = classInfo?.name || '';
  const statusLabel = passed ? 'Đạt ✅' : 'Chưa đạt';
  const autoNote = autoSubmitted
    ? '<p style="color:#b45309">Bài làm đã được hệ thống <b>tự động nộp khi hết giờ</b> dựa trên bản nháp đã lưu gần nhất.</p>'
    : '';
  const scoreText = String(score).replace('.', ',');
  const passText = String(passScore).replace('.', ',');

  const summaries = listChapterSummaries();
  const currentCh = summaries.find((ch) => ch.code === attempt.chapter_code);
  const chapterTitle = currentCh ? formatChapterLabel(currentCh) : attempt.chapter_code;

  let unlockedNextTitle: string | null = null;
  if (chapterCompleted && oldStatus !== 'passed' && newStatus === 'passed') {
    const nextCode = getNextChapterCode(attempt.chapter_code);
    if (nextCode) {
      const nextCh = summaries.find((ch) => ch.code === nextCode);
      if (nextCh) unlockedNextTitle = formatChapterLabel(nextCh);
    }
  }

  const unlockHtml = unlockedNextTitle
    ? `<div style="margin:14px 0;padding:12px 14px;border-radius:8px;background:#dcfce7;border:1px solid #86efac;color:#14532d">
        🎉 <b>Chúc mừng!</b> Em đã hoàn thành <b>${escapeHtml(chapterTitle)}</b> và mở khóa <b>${escapeHtml(unlockedNextTitle)}</b>!
      </div>`
    : '';

  const tasksUrl = `${config.APP_BASE_URL.replace(/\/+$/, '')}/#/tasks`;
  const reviewHtml = chapterCompleted
    ? buildAnswerReviewEmailHtml(test, gradingDetail)
    : `<div style="margin:14px 0;padding:12px 14px;border-radius:8px;background:#fef3c7;border:1px solid #fde68a;color:#92400e">
        🔒 <b>Chi tiết từng câu đúng/sai đang được khóa.</b> Khi em đạt đủ điều kiện tối thiểu để qua <b>${escapeHtml(chapterTitle)}</b>, kết quả chi tiết từng câu sẽ tự động mở trong mục <b>Danh sách bài tập</b>.
      </div>`;
  const reviewText = chapterCompleted
    ? buildAnswerReviewEmailText(test, gradingDetail)
    : ['', `Chi tiết từng câu đúng/sai đang được khóa cho đến khi em đạt đủ điều kiện tối thiểu để qua ${chapterTitle}.`];

  const textLines = [
    `Kết quả bài làm: ${test.title.vi}`,
    `Chào ${displayName}${className ? ` (Lớp ${className})` : ''},`,
    `- Chương: ${chapterTitle}`,
    `- Điểm số: ${scoreText}/${test.maxScore} (${rightCount}/${totalCount} câu đúng)`,
    `- Điểm tối thiểu để đạt: ${passText}`,
    `- Trạng thái: ${statusLabel}`,
  ];
  if (unlockedNextTitle) {
    textLines.push(`Chúc mừng! Em đã hoàn thành ${chapterTitle} và mở khóa ${unlockedNextTitle}!`);
  }
  textLines.push(...reviewText);
  textLines.push(
    '',
    chapterCompleted
      ? `Xem lại kết quả đúng/sai của từng câu trong Danh sách bài tập: ${tasksUrl}`
      : `Mở Danh sách bài tập để tiếp tục hoàn thành chương: ${tasksUrl}`,
  );

  await enqueueEmail(
    {
      to: user.email,
      emailType: 'student_result',
      refId: attempt.id,
      subject: `[Vật lí 11] Kết quả bài làm ${test.title.vi}: ${scoreText}/10`,
      html: `<div style="font-family:sans-serif;line-height:1.6;color:#1e293b;max-width:680px">
      <h2 style="margin:0 0 8px">Kết quả bài làm: ${escapeHtml(test.title.vi)}</h2>
      ${autoNote}
      ${unlockHtml}
      <p>Chào <b>${escapeHtml(displayName)}</b>${className ? ` (Lớp <b>${escapeHtml(className)}</b>)` : ''},</p>
      <ul>
        <li><b>Chương:</b> ${escapeHtml(chapterTitle)}</li>
        <li><b>Điểm số:</b> ${scoreText}/${test.maxScore} (${rightCount}/${totalCount} câu đúng)</li>
        <li><b>Điểm tối thiểu để đạt:</b> ${passText}</li>
        <li><b>Trạng thái:</b> ${statusLabel}</li>
      </ul>
      ${reviewHtml}
      <p style="margin-top:16px">${
        chapterCompleted
          ? `Em cũng có thể mở lại <a href="${escapeHtml(tasksUrl)}">Danh sách bài tập</a> để xem lại kết quả đúng/sai của từng câu.`
          : `Mở <a href="${escapeHtml(tasksUrl)}">Danh sách bài tập</a> để tiếp tục hoàn thành các bài bắt buộc của chương.`
      }</p>
    </div>`,
      text: textLines.join('\n'),
    },
    { deduplicationId: `student-result-${attempt.id}` },
  );
  return chapterCompleted;
}

async function finalizeAttempt(params: {
  attempt: AttemptRow;
  test: TestItem;
  user: AuthUser;
  answersToGrade: Record<string, number>;
  autoSubmitted: boolean;
}) {
  const { attempt, test, user, answersToGrade, autoSubmitted } = params;

  const passScore = await getConfiguredPassScore(
    attempt.class_id,
    attempt.chapter_code,
    attempt.test_code,
  );
  const graded = gradeAttemptAnswers(test, answersToGrade, passScore);

  const startedMs = toMs(attempt.started_at) ?? Date.now();
  const expiresMs = toMs(attempt.expires_at);
  const rawDurationSec = Math.max(0, Math.round((Date.now() - startedMs) / 1000));
  const durationSec =
    autoSubmitted && expiresMs !== null
      ? Math.max(0, Math.round((expiresMs - startedMs) / 1000))
      : rawDurationSec;

  const updatedRows = (await sql`
    UPDATE attempts
    SET status = 'submitted',
        answers_json = ${JSON.stringify(answersToGrade)}::jsonb,
        grading_detail = ${JSON.stringify(graded.gradingDetail)}::jsonb,
        score = ${graded.score},
        right_count = ${graded.rightCount},
        total_count = ${graded.totalCount},
        pass_score_snapshot = ${graded.passScore},
        submitted_at = NOW(),
        duration_sec = ${durationSec}
    WHERE id = ${attempt.id}
      AND status = 'in_progress'
    RETURNING *
  `) as AttemptRow[];

  let finalRow = updatedRows[0];
  let didUpdate = !!finalRow;

  if (!finalRow) {
    // Trường hợp race condition: một request khác đã submit xong ngay trước đó
    const existing = (await sql`
      SELECT * FROM attempts WHERE id = ${attempt.id} LIMIT 1
    `) as AttemptRow[];
    finalRow = existing[0] ?? attempt;
    didUpdate = false;
  }

  let chapterCompleted = false;
  if (didUpdate) {
    let classInfo: ClassAccessInfo | null = null;
    try {
      const clsRows = (await sql`
        SELECT c.id, c.name, c.teacher_id, m.full_name AS member_full_name
        FROM classes c
        LEFT JOIN class_members m
          ON m.class_id = c.id AND m.student_id = ${attempt.student_id}
        WHERE c.id = ${attempt.class_id}
        LIMIT 1
      `) as ClassAccessInfo[];
      classInfo = clsRows[0] ?? null;
    } catch {
      classInfo = null;
    }

    chapterCompleted = await recordChangeEventAndNotify({
      attempt: finalRow,
      test,
      user,
      classInfo,
      score: graded.score,
      rightCount: graded.rightCount,
      totalCount: graded.totalCount,
      passScore: graded.passScore,
      passed: graded.passed,
      autoSubmitted,
      gradingDetail: Array.isArray(finalRow.grading_detail)
        ? finalRow.grading_detail
        : graded.gradingDetail,
    });
  } else {
    try {
      const chStatus = await getStudentChapterUnlock(
        attempt.class_id,
        attempt.student_id,
        attempt.chapter_code,
      );
      chapterCompleted = Boolean(chStatus?.completed);
    } catch {
      chapterCompleted = false;
    }
  }

  const finalScore = Number(finalRow.score ?? graded.score);
  const finalPass = Number(finalRow.pass_score_snapshot ?? graded.passScore);

  return {
    mode: autoSubmitted ? ('auto_submitted' as const) : ('submitted' as const),
    attemptId: finalRow.id,
    chapterCode: finalRow.chapter_code,
    testCode: finalRow.test_code,
    title: test.title,
    score: finalScore,
    rightCount: finalRow.right_count ?? graded.rightCount,
    totalCount: finalRow.total_count ?? graded.totalCount,
    passScore: finalPass,
    passed: finalScore >= finalPass,
    chapterCompleted,
    durationSec: finalRow.duration_sec ?? durationSec,
    submittedAt: toIso(finalRow.submitted_at),
  };
}

function formatInProgressResponse(
  mode: 'started' | 'resumed',
  attempt: AttemptRow,
  test: TestItem,
) {
  return {
    mode,
    attemptId: attempt.id,
    classId: attempt.class_id,
    chapterCode: attempt.chapter_code,
    testCode: attempt.test_code,
    title: test.title,
    startedAt: toIso(attempt.started_at),
    expiresAt: toIso(attempt.expires_at),
    remainingSec: computeRemainingSec(attempt.expires_at),
    draftUpdatedAt: toIso(attempt.draft_updated_at),
    answers: normalizeAnswers(attempt.answers_json),
    questions: materializePublicQuestions(test, attempt.question_order),
  };
}

export const attemptsRouter = new Hono<AppEnv>();

// Danh sách lớp người dùng hiện tại được phép làm bài (dùng để frontend tự chọn classId)
attemptsRouter.get('/attempts/my-classes', requireAuth, async (c) => {
  await ensureClassArchivedColumn();
  const user = c.get('user');
  if (user.role === 'admin') {
    const rows = (await sql`
      SELECT id, name, school_year, 'admin' AS access_role
      FROM classes
      WHERE archived_at IS NULL
      ORDER BY created_at DESC
    `) as { id: string; name: string; school_year: string; access_role: string }[];
    return c.json({ classes: rows });
  }

  if (user.role === 'teacher') {
    const rows = (await sql`
      SELECT id, name, school_year, 'teacher' AS access_role
      FROM classes
      WHERE teacher_id = ${user.id}
        AND archived_at IS NULL
      ORDER BY created_at DESC
    `) as { id: string; name: string; school_year: string; access_role: string }[];
    return c.json({ classes: rows });
  }

  const rows = (await sql`
    SELECT c.id, c.name, c.school_year, 'student' AS access_role
    FROM class_members m
    JOIN classes c ON c.id = m.class_id
    WHERE m.student_id = ${user.id}
      AND m.status = 'approved'
      AND c.archived_at IS NULL
    ORDER BY m.reviewed_at DESC NULLS LAST, m.created_at DESC
  `) as { id: string; name: string; school_year: string; access_role: string }[];

  return c.json({ classes: rows });
});

// 1. Bắt đầu làm bài / Resume lượt in_progress / Auto-submit nếu hết giờ
attemptsRouter.post('/attempts/start', requireAuth, async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const parsed = startAttemptSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: 'Thông tin bắt đầu bài làm không hợp lệ.' }, 400);
  }

  const { classId, chapterCode, testCode } = parsed.data;
  if (!isValidChapterCode(chapterCode)) {
    return c.json({ error: 'Không tìm thấy chương học.' }, 404);
  }
  if (!isValidTestCode(testCode)) {
    return c.json({ error: 'Không tìm thấy bài kiểm tra.' }, 404);
  }
  if (getChapterCodeForTest(testCode) !== chapterCode) {
    return c.json({ error: 'Bài kiểm tra không thuộc chương học này.' }, 400);
  }

  const test = getTestWithAnswers(testCode);
  if (!test) {
    return c.json({ error: 'Không tìm thấy bài kiểm tra.' }, 404);
  }

  const user = c.get('user');
  try {
    await checkClassAndChapterAccess(user, classId, chapterCode);
  } catch (err) {
    if (err instanceof ChapterLockedError) {
      return c.json(
        {
          error: err.message,
          code: 'CHAPTER_LOCKED',
          blockingChapterCode: err.status?.blockingChapterCode ?? null,
          blockingChapterTitle: err.status?.blockingChapterTitle ?? null,
          missingTests: err.status?.blockingMissingTests ?? [],
        },
        403,
      );
    }
    throw err;
  }

  const existingRows = (await sql`
    SELECT *
    FROM attempts
    WHERE class_id = ${classId}
      AND chapter_code = ${chapterCode}
      AND test_code = ${testCode}
      AND student_id = ${user.id}
      AND status = 'in_progress'
    LIMIT 1
  `) as AttemptRow[];

  const existing = existingRows[0];
  if (existing) {
    const expMs = toMs(existing.expires_at);
    if (expMs !== null && Date.now() >= expMs) {
      const result = await finalizeAttempt({
        attempt: existing,
        test,
        user,
        answersToGrade: normalizeAnswers(existing.answers_json),
        autoSubmitted: true,
      });
      return c.json(result);
    }
    return c.json(formatInProgressResponse('resumed', existing, test));
  }

  const questionOrder = buildQuestionOrder(test);
  const startedAt = new Date();
  const expiresAt = test.timeLimitSec
    ? new Date(startedAt.getTime() + test.timeLimitSec * 1000)
    : null;

  try {
    const insertedRows = (await sql`
      INSERT INTO attempts (
        class_id, chapter_code, test_code, student_id, status,
        question_order, answers_json, started_at, expires_at
      )
      VALUES (
        ${classId}, ${chapterCode}, ${testCode}, ${user.id}, 'in_progress',
        ${JSON.stringify(questionOrder)}::jsonb, '{}'::jsonb,
        ${startedAt.toISOString()}, ${expiresAt ? expiresAt.toISOString() : null}
      )
      RETURNING *
    `) as AttemptRow[];

    return c.json(formatInProgressResponse('started', insertedRows[0], test));
  } catch (err) {
    // Xử lý race condition nếu người dùng bấm đúp tạo trùng unique index uq_attempts_in_progress
    if (getPgErrorCode(err) === '23505') {
      const retryRows = (await sql`
        SELECT *
        FROM attempts
        WHERE class_id = ${classId}
          AND chapter_code = ${chapterCode}
          AND test_code = ${testCode}
          AND student_id = ${user.id}
          AND status = 'in_progress'
        LIMIT 1
      `) as AttemptRow[];
      if (retryRows[0]) {
        return c.json(formatInProgressResponse('resumed', retryRows[0], test));
      }
    }
    throw err;
  }
});

// 2. Lưu nháp (PATCH + alias POST cho navigator.sendBeacon)
async function handleSaveDraft(c: Context<AppEnv, '/attempts/:id/draft'>) {
  const attemptId = c.req.param('id');
  if (!uuidSchema.safeParse(attemptId).success) {
    return c.json({ error: 'Mã lượt làm bài không hợp lệ.' }, 400);
  }

  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const parsed = draftSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: 'Định dạng answers không hợp lệ.' }, 400);
  }

  const rows = (await sql`
    SELECT * FROM attempts WHERE id = ${attemptId} LIMIT 1
  `) as AttemptRow[];

  const attempt = rows[0];
  if (!attempt) {
    return c.json({ error: 'Không tìm thấy lượt làm bài.' }, 404);
  }

  const user = c.get('user');
  if (attempt.student_id !== user.id) {
    return c.json({ error: 'Bạn không có quyền chỉnh sửa lượt làm bài này.' }, 403);
  }
  if (attempt.status !== 'in_progress') {
    return c.json({ error: 'Bài làm đã được nộp.', code: 'ATTEMPT_CLOSED' }, 409);
  }

  const expMs = toMs(attempt.expires_at);
  if (expMs !== null && Date.now() > expMs + SUBMIT_GRACE_SEC * 1000) {
    return c.json({ error: 'Bài làm đã hết thời gian.', code: 'ATTEMPT_EXPIRED' }, 409);
  }

  const updated = (await sql`
    UPDATE attempts
    SET answers_json = ${JSON.stringify(parsed.data.answers)}::jsonb,
        draft_updated_at = NOW()
    WHERE id = ${attempt.id}
      AND student_id = ${user.id}
      AND status = 'in_progress'
    RETURNING draft_updated_at
  `) as { draft_updated_at: string | Date }[];

  if (updated.length === 0) {
    return c.json({ error: 'Bài làm đã được nộp.', code: 'ATTEMPT_CLOSED' }, 409);
  }

  return c.json({
    ok: true,
    attemptId: attempt.id,
    draftUpdatedAt: toIso(updated[0].draft_updated_at),
  });
}

attemptsRouter.patch('/attempts/:id/draft', requireAuth, handleSaveDraft);
attemptsRouter.post('/attempts/:id/draft', requireAuth, handleSaveDraft);

// 3. Nộp bài & chấm điểm phía máy chủ (KHÔNG nhận điểm score từ client)
attemptsRouter.post('/attempts/:id/submit', requireAuth, async (c) => {
  const attemptId = c.req.param('id');
  if (!uuidSchema.safeParse(attemptId).success) {
    return c.json({ error: 'Mã lượt làm bài không hợp lệ.' }, 400);
  }

  let rawBody: unknown = {};
  try {
    const text = await c.req.text();
    if (text.trim().length > 0) {
      rawBody = JSON.parse(text);
    }
  } catch {
    return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const parsed = submitSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: 'Định dạng answers không hợp lệ.' }, 400);
  }

  const rows = (await sql`
    SELECT * FROM attempts WHERE id = ${attemptId} LIMIT 1
  `) as AttemptRow[];

  const attempt = rows[0];
  if (!attempt) {
    return c.json({ error: 'Không tìm thấy lượt làm bài.' }, 404);
  }

  const user = c.get('user');
  if (attempt.student_id !== user.id) {
    return c.json({ error: 'Bạn không có quyền nộp lượt làm bài này.' }, 403);
  }

  const test = getTestWithAnswers(attempt.test_code);
  if (!test) {
    return c.json({ error: 'Không tìm thấy đề kiểm tra.' }, 404);
  }

  // Idempotent: nếu đã nộp trước đó thì trả lại kết quả đã lưu
  if (attempt.status === 'submitted') {
    const savedScore = Number(attempt.score ?? 0);
    const savedPass = Number(attempt.pass_score_snapshot ?? DEFAULT_PASS_SCORE);
    return c.json({
      mode: 'submitted' as const,
      attemptId: attempt.id,
      chapterCode: attempt.chapter_code,
      testCode: attempt.test_code,
      title: test.title,
      score: savedScore,
      rightCount: attempt.right_count ?? 0,
      totalCount: attempt.total_count ?? test.questions.length,
      passScore: savedPass,
      passed: savedScore >= savedPass,
      durationSec: attempt.duration_sec ?? 0,
      submittedAt: toIso(attempt.submitted_at),
      questions: materializePublicQuestions(test, attempt.question_order),
      results: Array.isArray(attempt.grading_detail) ? attempt.grading_detail : [],
    });
  }

  const savedDraft = normalizeAnswers(attempt.answers_json);
  const expMs = toMs(attempt.expires_at);
  const isLate = expMs !== null && Date.now() > expMs + SUBMIT_GRACE_SEC * 1000;

  // Quá hạn + gracePeriod: chỉ chấm bản nháp đã lưu trên server, KHÔNG nhận đáp án mới gửi muộn
  const answersToGrade = isLate
    ? savedDraft
    : { ...savedDraft, ...(parsed.data.answers ?? {}) };

  if (!isLate) {
    const missingCount = test.questions.filter(
      (q) => !Object.prototype.hasOwnProperty.call(answersToGrade, q.code),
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
  }

  const result = await finalizeAttempt({
    attempt,
    test,
    user,
    answersToGrade,
    autoSubmitted: isLate,
  });

  return c.json(result);
});

// 4. Lưu kết quả kiểm tra nhanh bài học (lesson_quiz) khi học sinh hoàn thành cả 5 câu
attemptsRouter.post('/attempts/quick-submit', requireAuth, async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const parsed = quickSubmitSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: 'Thông tin nộp bài kiểm tra nhanh không hợp lệ.' }, 400);
  }

  const { classId, chapterCode, testCode, answers } = parsed.data;
  if (!isValidChapterCode(chapterCode)) {
    return c.json({ error: 'Không tìm thấy chương học.' }, 404);
  }
  if (!isValidTestCode(testCode) || getChapterCodeForTest(testCode) !== chapterCode) {
    return c.json({ error: 'Bài kiểm tra không thuộc chương học này.' }, 400);
  }

  const test = getTestWithAnswers(testCode);
  if (!test || test.testType !== 'quiz') {
    return c.json({ error: 'Chỉ hỗ trợ lưu nhanh cho bài kiểm tra nhanh trong bài học.' }, 400);
  }

  const user = c.get('user');
  let classInfo: ClassAccessInfo;
  try {
    classInfo = await checkClassAndChapterAccess(user, classId, chapterCode);
  } catch (err) {
    if (err instanceof ChapterLockedError) {
      return c.json(
        {
          error: err.message,
          code: 'CHAPTER_LOCKED',
          blockingChapterCode: err.status?.blockingChapterCode ?? null,
          blockingChapterTitle: err.status?.blockingChapterTitle ?? null,
          missingTests: err.status?.blockingMissingTests ?? [],
        },
        403,
      );
    }
    throw err;
  }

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

  const passScore = await getConfiguredPassScore(classId, chapterCode, testCode);
  const graded = gradeAttemptAnswers(test, answers, passScore);

  const inserted = (await sql`
    INSERT INTO attempts (
      class_id, chapter_code, test_code, student_id, status,
      answers_json, grading_detail, score, right_count, total_count,
      pass_score_snapshot, submitted_at, duration_sec
    )
    VALUES (
      ${classId}, ${chapterCode}, ${testCode}, ${user.id}, 'submitted',
      ${JSON.stringify(answers)}::jsonb, ${JSON.stringify(graded.gradingDetail)}::jsonb,
      ${graded.score}, ${graded.rightCount}, ${graded.totalCount},
      ${graded.passScore}, NOW(), 0
    )
    RETURNING *
  `) as AttemptRow[];

  const savedAttempt = inserted[0];
  if (savedAttempt) {
    await recordChangeEventAndNotify({
      attempt: savedAttempt,
      test,
      user,
      classInfo,
      score: graded.score,
      rightCount: graded.rightCount,
      totalCount: graded.totalCount,
      passScore: graded.passScore,
      passed: graded.passed,
      autoSubmitted: false,
      gradingDetail: graded.gradingDetail,
    });
  }

  const chStatus = await getStudentChapterUnlock(classId, user.id, chapterCode);
  return c.json({
    ok: true,
    score: graded.score,
    rightCount: graded.rightCount,
    totalCount: graded.totalCount,
    passScore: graded.passScore,
    passed: graded.passed,
    chapterCompleted: Boolean(chStatus?.completed),
  });
});
