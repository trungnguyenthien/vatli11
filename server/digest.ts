import { randomUUID } from 'node:crypto';
import { config } from './config.js';
import { listChapterSummaries, listPublicTestsForChapter } from './data-loader.js';
import { ensureClassArchivedColumn, sql } from './db.js';
import { sendEmail } from './mailer.js';
import { formatChapterLabel } from './unlock.js';

export interface PendingChangeEvent {
  id: string;
  teacherId: string;
  teacherEmail: string;
  teacherName: string | null;
  classId: string;
  className: string;
  schoolYear: string;
  chapterCode: string;
  chapterTitle: string;
  studentId: string;
  studentName: string;
  testCode: string;
  testTitle: string;
  eventType: 'test_submitted' | 'test_passed' | 'score_improved' | 'chapter_completed';
  oldStatus: string | null;
  newStatus: string | null;
  oldBestScore: number | null;
  newBestScore: number | null;
  chapterCompleted: boolean;
  createdAt: string;
}

export interface BuiltTeacherDigest {
  teacherId: string;
  teacherEmail: string;
  teacherName: string | null;
  eventIds: string[];
  studentCount: number;
  chapterCompletedCount: number;
  subject: string;
  html: string;
  text: string;
}

export const TEACHER_DIGEST_BATCH_SIZE = 15;
export const TEACHER_DIGEST_BATCH_DELAY_SEC = 30;

export function chunkTeacherIds(
  teacherIds: string[],
  batchSize = TEACHER_DIGEST_BATCH_SIZE,
): string[][] {
  const size = Math.max(1, Math.floor(batchSize));
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const id of teacherIds) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    unique.push(id);
  }
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += size) {
    chunks.push(unique.slice(i, i + size));
  }
  return chunks;
}

export interface DigestJobOptions {
  teacherIds?: string[];
  batchIndex?: number;
  totalBatches?: number;
}

export interface DigestJobResult {
  ok: boolean;
  mode: 'direct' | 'batch' | 'dispatched';
  skipped: boolean;
  teachersNotified: number;
  teachersFailed: number;
  eventsProcessed: number;
  batchIndex?: number;
  totalBatches?: number;
  totalTeachers?: number;
  batchSize?: number;
  batchDelaySec?: number;
  batchesScheduled?: number;
  batchesFailed?: number;
  remainingTeachers?: number;
  warning?: string;
}

interface ConsolidatedRow {
  studentId: string;
  studentName: string;
  testCode: string;
  testTitle: string;
  oldStatus: string | null;
  newStatus: string | null;
  oldBestScore: number | null;
  newBestScore: number | null;
  chapterCompleted: boolean;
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

function fmtScoreVi(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return '–';
  return String(Math.round(n * 100) / 100).replace('.', ',');
}

function statusLabelVi(status: string | null): string {
  if (status === 'passed') return 'Đạt';
  if (status === 'failed') return 'Chưa đạt';
  return 'Chưa làm';
}

function formatVnDateTime(date: Date): string {
  const fmt = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return fmt.format(date);
}

export function buildTeacherDigests(
  events: PendingChangeEvent[],
  appBaseUrl: string,
  now: Date = new Date(),
): BuiltTeacherDigest[] {
  if (events.length === 0) return [];

  const baseUrl = appBaseUrl.replace(/\/+$/, '');
  const vnTime = formatVnDateTime(now);

  // Gom nhóm: teacherId -> classId -> chapterCode -> (studentId:testCode -> ConsolidatedRow)
  type ChapterBucket = {
    chapterCode: string;
    chapterTitle: string;
    rowsByKey: Map<string, ConsolidatedRow>;
  };
  type ClassBucket = {
    classId: string;
    className: string;
    schoolYear: string;
    chapters: Map<string, ChapterBucket>;
  };
  type TeacherBucket = {
    teacherId: string;
    teacherEmail: string;
    teacherName: string | null;
    eventIds: string[];
    studentIds: Set<string>;
    completedStudents: Set<string>;
    classes: Map<string, ClassBucket>;
  };

  const teacherMap = new Map<string, TeacherBucket>();

  for (const ev of events) {
    let tBucket = teacherMap.get(ev.teacherId);
    if (!tBucket) {
      tBucket = {
        teacherId: ev.teacherId,
        teacherEmail: ev.teacherEmail,
        teacherName: ev.teacherName,
        eventIds: [],
        studentIds: new Set(),
        completedStudents: new Set(),
        classes: new Map(),
      };
      teacherMap.set(ev.teacherId, tBucket);
    }

    tBucket.eventIds.push(ev.id);
    tBucket.studentIds.add(ev.studentId);
    if (ev.chapterCompleted) {
      tBucket.completedStudents.add(`${ev.classId}:${ev.chapterCode}:${ev.studentId}`);
    }

    let cBucket = tBucket.classes.get(ev.classId);
    if (!cBucket) {
      cBucket = {
        classId: ev.classId,
        className: ev.className,
        schoolYear: ev.schoolYear,
        chapters: new Map(),
      };
      tBucket.classes.set(ev.classId, cBucket);
    }

    let chBucket = cBucket.chapters.get(ev.chapterCode);
    if (!chBucket) {
      chBucket = {
        chapterCode: ev.chapterCode,
        chapterTitle: ev.chapterTitle,
        rowsByKey: new Map(),
      };
      cBucket.chapters.set(ev.chapterCode, chBucket);
    }

    const rowKey = `${ev.studentId}:${ev.testCode}`;
    const existing = chBucket.rowsByKey.get(rowKey);
    if (!existing) {
      chBucket.rowsByKey.set(rowKey, {
        studentId: ev.studentId,
        studentName: ev.studentName,
        testCode: ev.testCode,
        testTitle: ev.testTitle,
        oldStatus: ev.oldStatus,
        newStatus: ev.newStatus,
        oldBestScore: ev.oldBestScore,
        newBestScore: ev.newBestScore,
        chapterCompleted: ev.chapterCompleted,
      });
    } else {
      // Giữ trạng thái/điểm đầu kỳ và cập nhật trạng thái/điểm mới nhất
      existing.newStatus = ev.newStatus;
      if (ev.newBestScore !== null) {
        existing.newBestScore =
          existing.newBestScore === null
            ? ev.newBestScore
            : Math.max(existing.newBestScore, ev.newBestScore);
      }
      existing.chapterCompleted = existing.chapterCompleted || ev.chapterCompleted;
    }
  }

  const out: BuiltTeacherDigest[] = [];

  for (const t of teacherMap.values()) {
    const studentCount = t.studentIds.size;
    const chapterCompletedCount = t.completedStudents.size;
    const greetingName = t.teacherName || t.teacherEmail;
    const subject = `[Vật lí 11] Tổng hợp tiến độ học sinh (${vnTime}) – ${studentCount} học sinh có thay đổi`;

    const sectionsHtml: string[] = [];
    const sectionsText: string[] = [];

    for (const cls of t.classes.values()) {
      for (const ch of cls.chapters.values()) {
        const rows = Array.from(ch.rowsByKey.values());
        const chStudents = new Set(rows.map((r) => r.studentId)).size;
        const passedCount = rows.filter(
          (r) => r.oldStatus !== 'passed' && r.newStatus === 'passed',
        ).length;
        const completedInCh = new Set(
          rows.filter((r) => r.chapterCompleted).map((r) => r.studentId),
        ).size;

        const summaryParts = [`${chStudents} học sinh thay đổi`];
        if (passedCount > 0) summaryParts.push(`${passedCount} lượt vừa đạt`);
        if (completedInCh > 0) summaryParts.push(`${completedInCh} em hoàn thành chương`);

        const deepLink = `${baseUrl}/manage?tab=progress&classId=${encodeURIComponent(
          cls.classId,
        )}&chapter=${encodeURIComponent(ch.chapterCode)}`;

        const tableRowsHtml = rows
          .map((r) => {
            const transitionText =
              r.oldStatus === r.newStatus
                ? r.oldBestScore !== null &&
                  r.newBestScore !== null &&
                  r.newBestScore > r.oldBestScore
                  ? 'Tăng điểm'
                  : statusLabelVi(r.newStatus)
                : `${statusLabelVi(r.oldStatus)} → ${statusLabelVi(r.newStatus)}`;

            const badgeColor =
              r.newStatus === 'passed'
                ? 'background:#dcfce7;color:#166534;'
                : 'background:#fef3c7;color:#92400e;';

            const doneBadge = r.chapterCompleted
              ? ` <span style="display:inline-block;margin-left:4px;padding:1px 6px;border-radius:99px;font-size:11px;font-weight:700;background:#dbeafe;color:#1d4ed8">🎉 Hoàn thành chương</span>`
              : '';

            const scoreText =
              r.oldBestScore !== null &&
              r.newBestScore !== null &&
              r.newBestScore > r.oldBestScore
                ? `${fmtScoreVi(r.oldBestScore)} → <b>${fmtScoreVi(r.newBestScore)}</b>`
                : `<b>${fmtScoreVi(r.newBestScore)}</b>`;

            return `<tr>
              <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:600">${escapeHtml(r.studentName)}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0">${escapeHtml(r.testTitle)}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0"><span style="display:inline-block;padding:2px 8px;border-radius:99px;font-size:12px;font-weight:600;${badgeColor}">${escapeHtml(transitionText)}</span>${doneBadge}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:center">${scoreText}</td>
            </tr>`;
          })
          .join('');

        sectionsHtml.push(`
          <div style="margin:18px 0;border:1px solid #cbd5e1;border-radius:10px;overflow:hidden">
            <div style="background:#f8fafc;padding:12px 14px;border-bottom:1px solid #cbd5e1">
              <div style="font-size:15px;font-weight:700;color:#0f172a">Lớp ${escapeHtml(cls.className)} (${escapeHtml(cls.schoolYear)}) · ${escapeHtml(ch.chapterTitle)}</div>
              <div style="font-size:12.5px;color:#475569;margin-top:2px">${escapeHtml(summaryParts.join(' · '))}</div>
            </div>
            <table style="width:100%;border-collapse:collapse;font-size:13px;color:#1e293b">
              <thead>
                <tr style="background:#f1f5f9;color:#475569;text-align:left">
                  <th style="padding:8px 10px;border-bottom:1px solid #cbd5e1">Học sinh</th>
                  <th style="padding:8px 10px;border-bottom:1px solid #cbd5e1">Bài kiểm tra</th>
                  <th style="padding:8px 10px;border-bottom:1px solid #cbd5e1">Trạng thái</th>
                  <th style="padding:8px 10px;border-bottom:1px solid #cbd5e1;text-align:center">Điểm cao nhất</th>
                </tr>
              </thead>
              <tbody>${tableRowsHtml}</tbody>
            </table>
            <div style="padding:10px 14px;background:#ffffff;text-align:right">
              <a href="${escapeHtml(deepLink)}" style="display:inline-block;padding:7px 14px;background:#0f6cbd;color:#ffffff;text-decoration:none;border-radius:6px;font-size:13px;font-weight:600">Mở bảng tiến độ →</a>
            </div>
          </div>
        `);

        const lines = rows.map(
          (r) =>
            `- ${r.studentName} | ${r.testTitle} | ${statusLabelVi(r.oldStatus)} -> ${statusLabelVi(r.newStatus)} | Điểm: ${fmtScoreVi(r.newBestScore)}${r.chapterCompleted ? ' [Hoàn thành chương]' : ''}`,
        );
        sectionsText.push(
          `Lớp ${cls.className} (${cls.schoolYear}) - ${ch.chapterTitle}\n${summaryParts.join(' · ')}\n${lines.join('\n')}\nXem bảng tiến độ: ${deepLink}`,
        );
      }
    }

    const html = `<div style="font-family:sans-serif;line-height:1.5;color:#1e293b;max-width:720px;margin:0 auto">
      <h2 style="margin:0 0 6px;color:#0f172a">Tổng hợp tiến độ học sinh</h2>
      <p style="margin:0 0 12px;color:#475569;font-size:13.5px">Mốc tổng hợp: <b>${escapeHtml(vnTime)}</b> (giờ Việt Nam)</p>
      <p style="margin:0 0 14px">Chào thầy/cô <b>${escapeHtml(greetingName)}</b>, có <b>${studentCount}</b> học sinh vừa có thay đổi tiến độ${chapterCompletedCount > 0 ? ` (trong đó có <b>${chapterCompletedCount}</b> lượt hoàn thành chương)` : ''}.</p>
      ${sectionsHtml.join('')}
      <p style="font-size:12px;color:#64748b;margin-top:20px">Email này được gửi tự động từ hệ thống Học Vật lí 11 vào các mốc giờ 00:00, 06:00, 12:00, 15:00, 18:00, 21:00 khi có dữ liệu mới.</p>
    </div>`;

    const text = [
      `Tổng hợp tiến độ học sinh (${vnTime} - giờ Việt Nam)`,
      `Chào thầy/cô ${greetingName}, có ${studentCount} học sinh vừa có thay đổi tiến độ.`,
      '',
      ...sectionsText,
    ].join('\n');

    out.push({
      teacherId: t.teacherId,
      teacherEmail: t.teacherEmail,
      teacherName: t.teacherName,
      eventIds: t.eventIds,
      studentCount,
      chapterCompletedCount,
      subject,
      html,
      text,
    });
  }

  return out;
}

export async function runTeacherDigestJob(
  options?: DigestJobOptions,
): Promise<DigestJobResult> {
  await ensureClassArchivedColumn();
  const filterTeacherIds = options?.teacherIds?.length
    ? Array.from(new Set(options.teacherIds))
    : null;
  const mode: 'direct' | 'batch' = filterTeacherIds ? 'batch' : 'direct';

  const rows = (filterTeacherIds
    ? await sql`
        SELECT
          e.id::text AS id,
          e.teacher_id,
          t.email AS teacher_email,
          t.full_name AS teacher_name,
          e.class_id,
          c.name AS class_name,
          c.school_year,
          e.chapter_code,
          e.student_id,
          COALESCE(m.full_name, s.full_name, s.email) AS student_name,
          COALESCE(e.test_code, '') AS test_code,
          e.event_type,
          e.old_status,
          e.new_status,
          e.old_best_score,
          e.new_best_score,
          e.chapter_completed,
          e.created_at
        FROM chapter_change_events e
        JOIN users t ON t.id = e.teacher_id
        JOIN classes c ON c.id = e.class_id
        JOIN users s ON s.id = e.student_id
        LEFT JOIN class_members m
          ON m.class_id = e.class_id AND m.student_id = e.student_id
        WHERE e.digest_batch_id IS NULL
          AND e.teacher_id = ANY(${filterTeacherIds}::uuid[])
          AND t.is_active = TRUE
          AND t.teacher_revoked_at IS NULL
          AND c.archived_at IS NULL
        ORDER BY e.created_at ASC, e.id ASC
      `
    : await sql`
        SELECT
          e.id::text AS id,
          e.teacher_id,
          t.email AS teacher_email,
          t.full_name AS teacher_name,
          e.class_id,
          c.name AS class_name,
          c.school_year,
          e.chapter_code,
          e.student_id,
          COALESCE(m.full_name, s.full_name, s.email) AS student_name,
          COALESCE(e.test_code, '') AS test_code,
          e.event_type,
          e.old_status,
          e.new_status,
          e.old_best_score,
          e.new_best_score,
          e.chapter_completed,
          e.created_at
        FROM chapter_change_events e
        JOIN users t ON t.id = e.teacher_id
        JOIN classes c ON c.id = e.class_id
        JOIN users s ON s.id = e.student_id
        LEFT JOIN class_members m
          ON m.class_id = e.class_id AND m.student_id = e.student_id
        WHERE e.digest_batch_id IS NULL
          AND t.is_active = TRUE
          AND t.teacher_revoked_at IS NULL
          AND c.archived_at IS NULL
        ORDER BY e.created_at ASC, e.id ASC
      `) as {
    id: string;
    teacher_id: string;
    teacher_email: string;
    teacher_name: string | null;
    class_id: string;
    class_name: string;
    school_year: string;
    chapter_code: string;
    student_id: string;
    student_name: string;
    test_code: string;
    event_type: 'test_submitted' | 'test_passed' | 'score_improved' | 'chapter_completed';
    old_status: string | null;
    new_status: string | null;
    old_best_score: string | number | null;
    new_best_score: string | number | null;
    chapter_completed: boolean;
    created_at: string | Date;
  }[];

  if (rows.length === 0) {
    return {
      ok: true,
      mode,
      skipped: true,
      teachersNotified: 0,
      teachersFailed: 0,
      eventsProcessed: 0,
      ...(options?.batchIndex ? { batchIndex: options.batchIndex } : {}),
      ...(options?.totalBatches ? { totalBatches: options.totalBatches } : {}),
    };
  }

  const summaries = listChapterSummaries();
  const chapterTitleMap = new Map(summaries.map((ch) => [ch.code, formatChapterLabel(ch)]));
  const testTitleMap = new Map<string, string>();
  for (const ch of summaries) {
    for (const test of listPublicTestsForChapter(ch.code)) {
      testTitleMap.set(`${ch.code}:${test.code}`, test.title.vi);
    }
  }

  const events: PendingChangeEvent[] = rows.map((r) => ({
    id: String(r.id),
    teacherId: r.teacher_id,
    teacherEmail: r.teacher_email,
    teacherName: r.teacher_name,
    classId: r.class_id,
    className: r.class_name,
    schoolYear: r.school_year,
    chapterCode: r.chapter_code,
    chapterTitle: chapterTitleMap.get(r.chapter_code) || r.chapter_code,
    studentId: r.student_id,
    studentName: r.student_name,
    testCode: r.test_code,
    testTitle: testTitleMap.get(`${r.chapter_code}:${r.test_code}`) || r.test_code || 'Bài kiểm tra',
    eventType: r.event_type,
    oldStatus: r.old_status,
    newStatus: r.new_status,
    oldBestScore: r.old_best_score === null ? null : Number(r.old_best_score),
    newBestScore: r.new_best_score === null ? null : Number(r.new_best_score),
    chapterCompleted: Boolean(r.chapter_completed),
    createdAt: new Date(r.created_at).toISOString(),
  }));

  const digests = buildTeacherDigests(events, config.APP_BASE_URL);
  let teachersNotified = 0;
  let teachersFailed = 0;
  let eventsProcessed = 0;

  for (const digest of digests) {
    const batchId = randomUUID();
    const sent = await sendEmail({
      to: digest.teacherEmail,
      emailType: 'teacher_digest',
      refId: batchId,
      subject: digest.subject,
      html: digest.html,
      text: digest.text,
    });

    if (sent) {
      await sql`
        UPDATE chapter_change_events
        SET digest_batch_id = ${batchId}::uuid,
            notified_at = NOW()
        WHERE id = ANY(${digest.eventIds}::bigint[])
          AND digest_batch_id IS NULL
      `;
      teachersNotified++;
      eventsProcessed += digest.eventIds.length;
    } else {
      // Giữ nguyên digest_batch_id IS NULL để QStash retry hoặc lần chạy kế tiếp gửi bù
      teachersFailed++;
    }
  }

  return {
    ok: true,
    mode,
    skipped: false,
    teachersNotified,
    teachersFailed,
    eventsProcessed,
    ...(options?.batchIndex ? { batchIndex: options.batchIndex } : {}),
    ...(options?.totalBatches ? { totalBatches: options.totalBatches } : {}),
  };
}

export async function dispatchOrRunTeacherDigest(): Promise<DigestJobResult> {
  await ensureClassArchivedColumn();
  const pendingRows = (await sql`
    SELECT e.teacher_id
    FROM chapter_change_events e
    JOIN users t ON t.id = e.teacher_id
    JOIN classes c ON c.id = e.class_id
    WHERE e.digest_batch_id IS NULL
      AND t.is_active = TRUE
      AND t.teacher_revoked_at IS NULL
      AND c.archived_at IS NULL
    GROUP BY e.teacher_id
    ORDER BY MIN(e.created_at) ASC, e.teacher_id ASC
  `) as { teacher_id: string }[];

  const teacherIds = pendingRows.map((r) => r.teacher_id);
  if (teacherIds.length === 0) {
    return {
      ok: true,
      mode: 'direct',
      skipped: true,
      teachersNotified: 0,
      teachersFailed: 0,
      eventsProcessed: 0,
    };
  }

  if (teacherIds.length <= TEACHER_DIGEST_BATCH_SIZE) {
    const result = await runTeacherDigestJob({ teacherIds });
    return {
      ...result,
      mode: 'direct',
      totalTeachers: teacherIds.length,
      batchSize: TEACHER_DIGEST_BATCH_SIZE,
      batchDelaySec: TEACHER_DIGEST_BATCH_DELAY_SEC,
    };
  }

  const chunks = chunkTeacherIds(teacherIds, TEACHER_DIGEST_BATCH_SIZE);

  // Fallback an toàn nếu thiếu QSTASH_TOKEN: chỉ gửi lô đầu 15 GV để tránh timeout 30s
  if (!config.QSTASH_TOKEN) {
    const result = await runTeacherDigestJob({
      teacherIds: chunks[0],
      batchIndex: 1,
      totalBatches: chunks.length,
    });
    return {
      ...result,
      mode: 'direct',
      totalTeachers: teacherIds.length,
      batchSize: TEACHER_DIGEST_BATCH_SIZE,
      batchDelaySec: TEACHER_DIGEST_BATCH_DELAY_SEC,
      remainingTeachers: teacherIds.length - chunks[0].length,
      warning: `Thiếu QSTASH_TOKEN nên chỉ gửi lô đầu ${TEACHER_DIGEST_BATCH_SIZE} giáo viên.`,
    };
  }

  const qstashBaseUrl = (config.QSTASH_URL || 'https://qstash.upstash.io').replace(/\/+$/, '');
  const destinationUrl = `${config.APP_BASE_URL.replace(/\/+$/, '')}/api/cron/teacher-digest`;

  let batchesScheduled = 0;
  let batchesFailed = 0;

  for (let i = 0; i < chunks.length; i++) {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${config.QSTASH_TOKEN}`,
      'Content-Type': 'application/json',
      'Upstash-Method': 'POST',
      'Upstash-Forward-Authorization': `Bearer ${config.CRON_SECRET}`,
      'Upstash-Forward-Content-Type': 'application/json',
      'Upstash-Retries': '3',
    };
    const delaySec = i * TEACHER_DIGEST_BATCH_DELAY_SEC;
    if (delaySec > 0) {
      headers['Upstash-Delay'] = `${delaySec}s`;
    }

    try {
      const resp = await fetch(`${qstashBaseUrl}/v2/publish/${destinationUrl}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          teacherIds: chunks[i],
          batchIndex: i + 1,
          totalBatches: chunks.length,
        }),
      });
      if (resp.ok) {
        batchesScheduled++;
      } else {
        batchesFailed++;
      }
    } catch {
      batchesFailed++;
    }
  }

  return {
    ok: batchesFailed === 0,
    mode: 'dispatched',
    skipped: false,
    teachersNotified: 0,
    teachersFailed: 0,
    eventsProcessed: 0,
    totalTeachers: teacherIds.length,
    batchSize: TEACHER_DIGEST_BATCH_SIZE,
    batchDelaySec: TEACHER_DIGEST_BATCH_DELAY_SEC,
    batchesScheduled,
    batchesFailed,
  };
}
