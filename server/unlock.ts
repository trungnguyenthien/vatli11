import { listChapterSummaries, listPublicTestsForChapter } from './data-loader.js';
import { sql } from './db.js';
import type { ChapterSummary } from './schemas/content.js';

export interface MissingTestRequirement {
  testCode: string;
  title: string;
  passScore: number;
  bestScore: number | null;
}

export interface ChapterUnlockStatus {
  chapterCode: string;
  chapterId: number;
  chapterTitle: string;
  unlocked: boolean;
  completed: boolean;
  overrideReason: string | null;
  requiredCount: number;
  passedRequiredCount: number;
  missingTests: MissingTestRequirement[];
  blockingChapterCode: string | null;
  blockingChapterTitle: string | null;
  blockingMissingTests: MissingTestRequirement[];
}

export interface ChapterMetaInput {
  code: string;
  id: number;
  title: string;
  sortOrder: number;
}

export interface RequiredTestInput {
  chapterCode: string;
  testCode: string;
  title: string;
  passScore: number;
  sortOrder: number;
}

export function formatChapterLabel(ch: Pick<ChapterSummary, 'kind' | 'id' | 'romanNumeral' | 'title'>): string {
  const prefix = ch.kind === 'topic' ? `Chuyên đề ${ch.romanNumeral ?? ch.id}` : `Chương ${ch.id}`;
  return `${prefix}: ${ch.title.vi}`;
}

function fmtScoreVi(n: number): string {
  return String(Math.round(n * 100) / 100).replace('.', ',');
}

export function evaluateChapterUnlocks(params: {
  chapters: ChapterMetaInput[];
  requiredTests: RequiredTestInput[];
  bestScores: Map<string, number>;
  overrides: Map<string, string>;
}): ChapterUnlockStatus[] {
  const sortedChapters = [...params.chapters].sort((a, b) => a.sortOrder - b.sortOrder);

  const reqByChapter = new Map<string, RequiredTestInput[]>();
  for (const t of params.requiredTests) {
    const arr = reqByChapter.get(t.chapterCode);
    if (arr) arr.push(t);
    else reqByChapter.set(t.chapterCode, [t]);
  }
  for (const arr of reqByChapter.values()) {
    arr.sort((a, b) => a.sortOrder - b.sortOrder || a.testCode.localeCompare(b.testCode));
  }

  const out: ChapterUnlockStatus[] = [];

  for (let idx = 0; idx < sortedChapters.length; idx++) {
    const ch = sortedChapters[idx];
    const reqs = reqByChapter.get(ch.code) ?? [];
    const missingTests: MissingTestRequirement[] = [];
    let passedRequiredCount = 0;

    for (const r of reqs) {
      const key = `${ch.code}:${r.testCode}`;
      const best = params.bestScores.has(key) ? params.bestScores.get(key)! : null;
      if (best !== null && best >= r.passScore) {
        passedRequiredCount++;
      } else {
        missingTests.push({
          testCode: r.testCode,
          title: r.title,
          passScore: r.passScore,
          bestScore: best,
        });
      }
    }

    const completed = missingTests.length === 0;
    const overrideReason = params.overrides.get(ch.code) ?? null;
    const prev = idx > 0 ? out[idx - 1] : null;
    const unlocked = idx === 0 || overrideReason !== null || Boolean(prev && prev.unlocked && prev.completed);

    let blockingChapterCode: string | null = null;
    let blockingChapterTitle: string | null = null;
    let blockingMissingTests: MissingTestRequirement[] = [];

    if (!unlocked && prev) {
      if (prev.unlocked && !prev.completed) {
        blockingChapterCode = prev.chapterCode;
        blockingChapterTitle = prev.chapterTitle;
        blockingMissingTests = prev.missingTests;
      } else {
        blockingChapterCode = prev.blockingChapterCode;
        blockingChapterTitle = prev.blockingChapterTitle;
        blockingMissingTests = prev.blockingMissingTests;
      }
    }

    out.push({
      chapterCode: ch.code,
      chapterId: ch.id,
      chapterTitle: ch.title,
      unlocked,
      completed,
      overrideReason,
      requiredCount: reqs.length,
      passedRequiredCount,
      missingTests,
      blockingChapterCode,
      blockingChapterTitle,
      blockingMissingTests,
    });
  }

  return out;
}

export function formatLockedMessage(status: ChapterUnlockStatus): string {
  const chName = status.blockingChapterTitle || 'chương trước';
  if (!status.blockingMissingTests.length) {
    return `Chương học này chưa được mở khóa. Cần hoàn thành ${chName}.`;
  }
  const list = status.blockingMissingTests
    .map((m) => `${m.title} – cần ≥ ${fmtScoreVi(m.passScore)} điểm`)
    .join(', ');
  return `Chương học này chưa được mở khóa. Cần hoàn thành ${chName} (còn thiếu: ${list}).`;
}

export function buildAllUnlockedStatuses(): ChapterUnlockStatus[] {
  return listChapterSummaries().map((ch) => ({
    chapterCode: ch.code,
    chapterId: ch.id,
    chapterTitle: formatChapterLabel(ch),
    unlocked: true,
    completed: false,
    overrideReason: null,
    requiredCount: 0,
    passedRequiredCount: 0,
    missingTests: [],
    blockingChapterCode: null,
    blockingChapterTitle: null,
    blockingMissingTests: [],
  }));
}

export async function getStudentChapterUnlocks(
  classId: string,
  studentId: string,
): Promise<ChapterUnlockStatus[]> {
  const summaries = listChapterSummaries();
  const chapters: ChapterMetaInput[] = summaries.map((ch) => ({
    code: ch.code,
    id: ch.id,
    title: formatChapterLabel(ch),
    sortOrder: ch.sortOrder,
  }));

  const testTitleMap = new Map<string, string>();
  for (const ch of summaries) {
    for (const t of listPublicTestsForChapter(ch.code)) {
      testTitleMap.set(`${ch.code}:${t.code}`, t.title.vi);
    }
  }

  const [reqRows, scoreRows, overrideRows] = (await Promise.all([
    sql`
      SELECT chapter_code, test_code, pass_score, sort_order
      FROM class_chapter_tests
      WHERE class_id = ${classId}
        AND is_active = TRUE
        AND is_required = TRUE
      ORDER BY sort_order ASC, test_code ASC
    `,
    sql`
      SELECT chapter_code, test_code, MAX(score) AS best_score
      FROM attempts
      WHERE class_id = ${classId}
        AND student_id = ${studentId}
        AND status = 'submitted'
      GROUP BY chapter_code, test_code
    `,
    sql`
      SELECT chapter_code, reason
      FROM class_chapter_overrides
      WHERE class_id = ${classId}
        AND student_id = ${studentId}
    `,
  ])) as [
    { chapter_code: string; test_code: string; pass_score: string | number; sort_order: number }[],
    { chapter_code: string; test_code: string; best_score: string | number | null }[],
    { chapter_code: string; reason: string }[],
  ];

  const requiredTests: RequiredTestInput[] = reqRows.map((r) => ({
    chapterCode: r.chapter_code,
    testCode: r.test_code,
    title: testTitleMap.get(`${r.chapter_code}:${r.test_code}`) || r.test_code,
    passScore: Number(r.pass_score),
    sortOrder: Number(r.sort_order),
  }));

  const bestScores = new Map<string, number>();
  for (const r of scoreRows) {
    if (r.best_score !== null && Number.isFinite(Number(r.best_score))) {
      bestScores.set(`${r.chapter_code}:${r.test_code}`, Number(r.best_score));
    }
  }

  const overrides = new Map<string, string>();
  for (const r of overrideRows) {
    overrides.set(r.chapter_code, r.reason);
  }

  return evaluateChapterUnlocks({ chapters, requiredTests, bestScores, overrides });
}

export async function getStudentChapterUnlock(
  classId: string,
  studentId: string,
  chapterCode: string,
): Promise<ChapterUnlockStatus | null> {
  const all = await getStudentChapterUnlocks(classId, studentId);
  return all.find((s) => s.chapterCode === chapterCode) ?? null;
}

export function getNextChapterCode(chapterCode: string): string | null {
  const summaries = listChapterSummaries();
  const idx = summaries.findIndex((c) => c.code === chapterCode);
  if (idx < 0 || idx >= summaries.length - 1) return null;
  return summaries[idx + 1].code;
}

/**
 * Bảo lưu quyền mở chương kế tiếp ('grandfathered') trước khi giáo viên thay đổi
 * cấu hình bài bắt buộc / ngưỡng điểm của chapterCode.
 * Không tự cấp quyền trên lớp mới chưa có bài bắt buộc và chưa có lượt làm bài ở các chương sau.
 */
export async function grandfatherEligibleStudentsForNextChapter(params: {
  classId: string;
  chapterCode: string;
  grantedBy: string;
}): Promise<number> {
  const summaries = listChapterSummaries();
  const idx = summaries.findIndex((c) => c.code === params.chapterCode);
  if (idx < 0 || idx >= summaries.length - 1) return 0;

  const nextChapterCode = summaries[idx + 1].code;
  const laterChapterCodes = summaries.slice(idx + 1).map((c) => c.code);

  const memberRows = (await sql`
    SELECT student_id
    FROM class_members
    WHERE class_id = ${params.classId}
      AND status = 'approved'
  `) as { student_id: string }[];

  if (memberRows.length === 0) return 0;

  const prevReqRows = (await sql`
    SELECT test_code, pass_score
    FROM class_chapter_tests
    WHERE class_id = ${params.classId}
      AND chapter_code = ${params.chapterCode}
      AND is_active = TRUE
      AND is_required = TRUE
  `) as { test_code: string; pass_score: string | number }[];

  const eligible = new Set<string>();

  // Case B: học sinh đã từng có bài làm ở chương kế tiếp hoặc các chương sau đó
  const laterRows = (await sql`
    SELECT DISTINCT student_id
    FROM attempts
    WHERE class_id = ${params.classId}
      AND chapter_code = ANY(${laterChapterCodes}::text[])
  `) as { student_id: string }[];
  for (const r of laterRows) {
    eligible.add(r.student_id);
  }

  // Case A: chỉ khi chương hiện tại ĐÃ có ít nhất 1 bài bắt buộc, kiểm tra học sinh nào đã đạt tất cả
  if (prevReqRows.length > 0) {
    const scoreRows = (await sql`
      SELECT student_id, test_code, MAX(score) AS best_score
      FROM attempts
      WHERE class_id = ${params.classId}
        AND chapter_code = ${params.chapterCode}
        AND status = 'submitted'
      GROUP BY student_id, test_code
    `) as { student_id: string; test_code: string; best_score: string | number | null }[];

    const scoreMap = new Map<string, number>();
    for (const r of scoreRows) {
      if (r.best_score !== null && Number.isFinite(Number(r.best_score))) {
        scoreMap.set(`${r.student_id}:${r.test_code}`, Number(r.best_score));
      }
    }

    for (const m of memberRows) {
      const passedAll = prevReqRows.every((req) => {
        const best = scoreMap.get(`${m.student_id}:${req.test_code}`);
        return best !== undefined && best >= Number(req.pass_score);
      });
      if (passedAll) eligible.add(m.student_id);
    }
  }

  const approvedSet = new Set(memberRows.map((m) => m.student_id));
  const targets = Array.from(eligible).filter((id) => approvedSet.has(id));

  for (const studentId of targets) {
    await sql`
      INSERT INTO class_chapter_overrides (class_id, student_id, chapter_code, reason, granted_by)
      VALUES (${params.classId}, ${studentId}, ${nextChapterCode}, 'grandfathered', ${params.grantedBy})
      ON CONFLICT (class_id, student_id, chapter_code) DO NOTHING
    `;
  }

  return targets.length;
}
