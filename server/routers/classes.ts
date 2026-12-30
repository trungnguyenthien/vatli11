import { randomBytes } from 'node:crypto';
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { verify } from 'hono/jwt';
import { z } from 'zod';
import {
  SESSION_COOKIE_NAME,
  requireAuth,
  requireRole,
  type AppEnv,
  type AuthUser,
} from '../auth.js';
import { config, isSuperAdminEmail } from '../config.js';
import {
  getChapterCodeForTest,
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
import { enqueueEmail } from '../mailer.js';
import { formatChapterLabel, grandfatherEligibleStudentsForNextChapter } from '../unlock.js';

const uuidSchema = z.string().uuid();

const schoolYearSchema = z
  .string()
  .trim()
  .refine(
    (val) => {
      const m = /^(\d{4})-(\d{4})$/.exec(val);
      if (!m) return false;
      const start = Number(m[1]);
      const end = Number(m[2]);
      const nowYear = new Date().getFullYear();
      return end === start + 1 && start >= nowYear - 1 && start <= nowYear + 1;
    },
    () => {
      const y = new Date().getFullYear();
      return {
        message: `Năm học chỉ được chọn năm bắt đầu từ ${y - 1}, ${y} hoặc ${y + 1} (dạng YYYY-YYYY).`,
      };
    },
  );

const createClassSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập tên lớp.')
    .max(10, 'Tên lớp tối đa 10 ký tự.'),
  schoolName: z.string().trim().max(120).optional(),
  schoolYear: schoolYearSchema,
});

const patchClassSchema = z.object({
  name: z.string().trim().min(1, 'Vui lòng nhập tên lớp.').max(10, 'Tên lớp tối đa 10 ký tự.').optional(),
  schoolName: z.string().trim().max(120).nullable().optional(),
  schoolYear: schoolYearSchema.optional(),
  inviteOpen: z.boolean().optional(),
});

const joinClassSchema = z.object({
  fullName: z.string().trim().min(2, 'Họ và tên phải có ít nhất 2 ký tự.').max(80),
  phone: z.string().trim().min(9, 'Vui lòng nhập số điện thoại hợp lệ.').max(20),
});

const reviewMemberSchema = z
  .object({
    action: z.enum(['approve', 'request_revision', 'remove']),
    revisionNote: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.action === 'request_revision' && (!data.revisionNote || data.revisionNote.length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['revisionNote'],
        message: 'Vui lòng nhập nội dung yêu cầu học sinh bổ sung.',
      });
    }
  });

const saveChapterTestsSchema = z.object({
  tests: z.array(
    z.object({
      testCode: z.string().min(1),
      passScore: z.number().min(0).max(10),
      isRequired: z.boolean(),
      sortOrder: z.number().int().min(0).max(999),
      isActive: z.boolean(),
    }),
  ),
});

const bulkSaveChapterTestsSchema = z.object({
  classIds: z.array(z.string().uuid()).min(1, 'Vui lòng chọn ít nhất 1 lớp.'),
  tests: saveChapterTestsSchema.shape.tests,
});

const overrideSchema = z.object({
  studentId: z.string().uuid(),
  enabled: z.boolean(),
});

const classOverrideSchema = z.object({
  enabled: z.boolean(),
});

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

function generateInviteToken(): string {
  return randomBytes(12).toString('base64url');
}

function normalizePhone(raw: string): string {
  return raw.replace(/[\s.\-()]/g, '').replace(/^\+?84/, '0');
}

function inviteUrlFor(token: string): string {
  return `${config.APP_BASE_URL.replace(/\/$/, '')}/join/${token}`;
}

interface OwnedClassRow {
  id: string;
  teacher_id: string;
  name: string;
  school_name: string | null;
  school_year: string;
  invite_token: string;
  invite_open: boolean;
}

async function assertOwnedClass(user: AuthUser, classId: string): Promise<OwnedClassRow> {
  if (!uuidSchema.safeParse(classId).success) {
    throw new HTTPException(400, { message: 'Mã lớp học không hợp lệ.' });
  }

  const rows = (await sql`
    SELECT id, teacher_id, name, school_name, school_year, invite_token, invite_open
    FROM classes
    WHERE id = ${classId}
    LIMIT 1
  `) as OwnedClassRow[];

  const cls = rows[0];
  if (!cls) {
    throw new HTTPException(404, { message: 'Không tìm thấy lớp học.' });
  }

  if (user.role !== 'admin' && cls.teacher_id !== user.id) {
    throw new HTTPException(403, { message: 'Bạn không có quyền quản lý lớp học này.' });
  }

  return cls;
}

async function tryGetOptionalUserId(cookieToken: string | undefined): Promise<string | null> {
  if (!cookieToken) return null;
  try {
    const payload = await verify(cookieToken, config.JWT_SECRET, 'HS256');
    return typeof payload.sub === 'string' && payload.sub.length > 0 ? payload.sub : null;
  } catch {
    return null;
  }
}

export const classesRouter = new Hono<AppEnv>();

// ---------- Public / Student Invite Endpoints ----------

// 1. Lấy thông tin lớp qua link mời /join/:token (kèm trạng thái đăng ký nếu đã đăng nhập)
classesRouter.get('/classes/invite/:token', async (c) => {
  const token = c.req.param('token');
  if (!token || token.length < 4 || token.length > 64) {
    return c.json({ error: 'Đường link đăng ký không hợp lệ.' }, 404);
  }

  await ensureClassArchivedColumn();
  const rows = (await sql`
    SELECT c.id, c.name, c.school_name, c.school_year, c.invite_open, c.archived_at,
           u.full_name AS teacher_name, u.email AS teacher_email
    FROM classes c
    JOIN users u ON u.id = c.teacher_id
    WHERE c.invite_token = ${token}
    LIMIT 1
  `) as {
    id: string;
    name: string;
    school_name: string | null;
    school_year: string;
    invite_open: boolean;
    archived_at: string | Date | null;
    teacher_name: string | null;
    teacher_email: string;
  }[];

  const cls = rows[0];
  if (!cls) {
    return c.json({ error: 'Đường link đăng ký không tồn tại hoặc đã bị vô hiệu hóa.' }, 404);
  }
  if (cls.archived_at) {
    return c.json({ error: 'Lớp học này đã được khóa và không còn nhận đăng ký.' }, 404);
  }

  const userId = await tryGetOptionalUserId(getCookie(c, SESSION_COOKIE_NAME));
  let membership: {
    id: string;
    fullName: string;
    phone: string;
    status: string;
    revisionNote: string | null;
    updatedAt: string;
  } | null = null;

  if (userId) {
    const memberRows = (await sql`
      SELECT id, full_name, phone, status, revision_note, updated_at
      FROM class_members
      WHERE class_id = ${cls.id} AND student_id = ${userId}
      LIMIT 1
    `) as {
      id: string;
      full_name: string;
      phone: string;
      status: string;
      revision_note: string | null;
      updated_at: string | Date;
    }[];
    if (memberRows[0]) {
      membership = {
        id: memberRows[0].id,
        fullName: memberRows[0].full_name,
        phone: memberRows[0].phone,
        status: memberRows[0].status,
        revisionNote: memberRows[0].revision_note,
        updatedAt: new Date(memberRows[0].updated_at).toISOString(),
      };
    }
  }

  return c.json({
    classInfo: {
      id: cls.id,
      name: cls.name,
      schoolName: cls.school_name,
      schoolYear: cls.school_year,
      inviteOpen: cls.invite_open,
      teacherName: cls.teacher_name || cls.teacher_email,
    },
    membership,
  });
});

// 2. Học sinh gửi thông tin đăng ký (CHỈ Họ tên + SĐT; Email lấy từ Google Account; Lớp map qua token)
classesRouter.post('/classes/join/:token', requireAuth, async (c) => {
  const token = c.req.param('token');
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const parsed = joinClassSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Thông tin đăng ký chưa hợp lệ.' }, 400);
  }

  const fullName = parsed.data.fullName.replace(/\s+/g, ' ');
  const phone = normalizePhone(parsed.data.phone);
  if (!/^0\d{9}$/.test(phone)) {
    return c.json({ error: 'Số điện thoại phải gồm đúng 10 chữ số, bắt đầu bằng số 0.' }, 400);
  }
  if (!/^0[35789]\d{8}$/.test(phone)) {
    return c.json({ error: 'Đầu số chưa đúng chuẩn di động Việt Nam (03, 05, 07, 08, 09).' }, 400);
  }
  if (/^0[35789](\d)\1{7}$/.test(phone)) {
    return c.json({ error: 'Số điện thoại không hợp lệ (các chữ số cuối lặp giống nhau).' }, 400);
  }

  await ensureClassArchivedColumn();
  const clsRows = (await sql`
    SELECT id, name, invite_open, archived_at FROM classes WHERE invite_token = ${token} LIMIT 1
  `) as { id: string; name: string; invite_open: boolean; archived_at: string | Date | null }[];

  const cls = clsRows[0];
  if (!cls) {
    return c.json({ error: 'Đường link đăng ký không tồn tại hoặc đã bị thay đổi.' }, 404);
  }
  if (cls.archived_at) {
    return c.json({ error: 'Lớp học này đã được khóa và không còn nhận đăng ký.' }, 403);
  }

  const user = c.get('user');
  const existingRows = (await sql`
    SELECT id, status FROM class_members
    WHERE class_id = ${cls.id} AND student_id = ${user.id}
    LIMIT 1
  `) as { id: string; status: string }[];

  const existing = existingRows[0];
  if (existing?.status === 'approved') {
    return c.json({
      membership: {
        id: existing.id,
        fullName,
        phone,
        status: 'approved',
        revisionNote: null,
      },
      message: 'Em đã được duyệt vào lớp này rồi.',
    });
  }
  if (existing?.status === 'removed') {
    return c.json({ error: 'Tài khoản của em hiện đã bị gỡ khỏi lớp. Vui lòng liên hệ giáo viên.' }, 403);
  }
  if (!cls.invite_open && existing?.status !== 'needs_revision') {
    return c.json({ error: 'Lớp học hiện đang tạm khóa nhận đăng ký mới.' }, 403);
  }

  const upserted = (await sql`
    INSERT INTO class_members (class_id, student_id, full_name, phone, status, revision_note)
    VALUES (${cls.id}, ${user.id}, ${fullName}, ${phone}, 'pending', NULL)
    ON CONFLICT (class_id, student_id) DO UPDATE SET
      full_name = EXCLUDED.full_name,
      phone = EXCLUDED.phone,
      status = 'pending',
      revision_note = NULL,
      updated_at = NOW()
    RETURNING id, full_name, phone, status, revision_note, updated_at
  `) as {
    id: string;
    full_name: string;
    phone: string;
    status: string;
    revision_note: string | null;
    updated_at: string | Date;
  }[];

  const m = upserted[0];
  return c.json({
    membership: {
      id: m.id,
      fullName: m.full_name,
      phone: m.phone,
      status: m.status,
      revisionNote: m.revision_note,
      updatedAt: new Date(m.updated_at).toISOString(),
    },
    message: 'Đã gửi yêu cầu vào lớp. Vui lòng chờ giáo viên duyệt.',
  });
});

// ---------- Teacher / Admin Class Management Endpoints ----------

// 3. Danh sách lớp do giáo viên phụ trách (Super Admin xem được toàn bộ lớp trên hệ thống)
classesRouter.get('/classes', requireAuth, requireRole('teacher', 'admin'), async (c) => {
  const user = c.get('user');
  const isSuper = isSuperAdminEmail(user.email);

  await ensureClassArchivedColumn();
  const rows = isSuper
    ? ((await sql`
        SELECT
          c.id,
          c.teacher_id,
          t.email AS teacher_email,
          t.full_name AS teacher_name,
          c.name,
          c.school_name,
          c.school_year,
          c.invite_token,
          c.invite_open,
          c.created_at,
          c.updated_at,
          COUNT(m.id) FILTER (WHERE m.status = 'pending') AS pending_count,
          COUNT(m.id) FILTER (WHERE m.status = 'needs_revision') AS needs_revision_count,
          COUNT(m.id) FILTER (WHERE m.status = 'approved') AS approved_count,
          COUNT(m.id) FILTER (WHERE m.status = 'removed') AS removed_count
        FROM classes c
        LEFT JOIN users t ON t.id = c.teacher_id
        LEFT JOIN class_members m ON m.class_id = c.id
        WHERE c.archived_at IS NULL
        GROUP BY c.id, t.email, t.full_name
        ORDER BY CASE WHEN c.teacher_id = ${user.id} THEN 0 ELSE 1 END, c.created_at DESC
      `) as (OwnedClassRow & {
        teacher_email?: string | null;
        teacher_name?: string | null;
        created_at: string | Date;
        updated_at: string | Date;
        pending_count: string | number;
        needs_revision_count: string | number;
        approved_count: string | number;
        removed_count: string | number;
      })[])
    : ((await sql`
        SELECT
          c.id,
          c.teacher_id,
          c.name,
          c.school_name,
          c.school_year,
          c.invite_token,
          c.invite_open,
          c.created_at,
          c.updated_at,
          COUNT(m.id) FILTER (WHERE m.status = 'pending') AS pending_count,
          COUNT(m.id) FILTER (WHERE m.status = 'needs_revision') AS needs_revision_count,
          COUNT(m.id) FILTER (WHERE m.status = 'approved') AS approved_count,
          COUNT(m.id) FILTER (WHERE m.status = 'removed') AS removed_count
        FROM classes c
        LEFT JOIN class_members m ON m.class_id = c.id
        WHERE c.teacher_id = ${user.id}
          AND c.archived_at IS NULL
        GROUP BY c.id
        ORDER BY c.created_at DESC
      `) as (OwnedClassRow & {
        teacher_email?: string | null;
        teacher_name?: string | null;
        created_at: string | Date;
        updated_at: string | Date;
        pending_count: string | number;
        needs_revision_count: string | number;
        approved_count: string | number;
        removed_count: string | number;
      })[]);

  return c.json({
    classes: rows.map((r) => ({
      id: r.id,
      teacherId: r.teacher_id,
      teacherEmail: r.teacher_email ?? null,
      teacherName: r.teacher_name ?? null,
      name: r.name,
      schoolName: r.school_name,
      schoolYear: r.school_year,
      inviteToken: r.invite_token,
      inviteUrl: inviteUrlFor(r.invite_token),
      inviteOpen: r.invite_open,
      pendingCount: Number(r.pending_count || 0),
      needsRevisionCount: Number(r.needs_revision_count || 0),
      approvedCount: Number(r.approved_count || 0),
      removedCount: Number(r.removed_count || 0),
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    })),
  });
});

// 3b. Tổng quan tiến độ (ma trận Chương × Lớp với % hoàn thành chương)
classesRouter.get('/classes/progress-overview', requireAuth, requireRole('teacher', 'admin'), async (c) => {
  const user = c.get('user');
  const isSuper = isSuperAdminEmail(user.email);

  await ensureClassArchivedColumn();
  const classRows = isSuper
    ? ((await sql`
        SELECT c.id, c.teacher_id, t.email AS teacher_email, t.full_name AS teacher_name,
               c.name, c.school_name, c.school_year
        FROM classes c
        LEFT JOIN users t ON t.id = c.teacher_id
        WHERE c.archived_at IS NULL
        ORDER BY CASE WHEN c.teacher_id = ${user.id} THEN 0 ELSE 1 END, c.created_at DESC
      `) as {
        id: string;
        teacher_id: string;
        teacher_email: string | null;
        teacher_name: string | null;
        name: string;
        school_name: string | null;
        school_year: string;
      }[])
    : ((await sql`
        SELECT c.id, c.teacher_id, NULL::text AS teacher_email, NULL::text AS teacher_name,
               c.name, c.school_name, c.school_year
        FROM classes c
        WHERE c.teacher_id = ${user.id}
          AND c.archived_at IS NULL
        ORDER BY c.created_at DESC
      `) as {
        id: string;
        teacher_id: string;
        teacher_email: string | null;
        teacher_name: string | null;
        name: string;
        school_name: string | null;
        school_year: string;
      }[]);

  const summaries = listChapterSummaries();
  const chapters = summaries.map((ch) => ({
    code: ch.code,
    title: formatChapterLabel(ch),
  }));

  if (classRows.length === 0) {
    return c.json({ classes: [], chapters, cells: {} });
  }

  const classIds = classRows.map((r) => r.id);

  const [memberRows, reqRows, scoreRows] = (await Promise.all([
    sql`
      SELECT class_id, student_id
      FROM class_members
      WHERE class_id = ANY(${classIds}::uuid[])
        AND status = 'approved'
    `,
    sql`
      SELECT class_id, chapter_code, test_code, pass_score
      FROM class_chapter_tests
      WHERE class_id = ANY(${classIds}::uuid[])
        AND is_active = TRUE
        AND is_required = TRUE
    `,
    sql`
      SELECT class_id, chapter_code, student_id, test_code, MAX(score) AS best_score
      FROM attempts
      WHERE class_id = ANY(${classIds}::uuid[])
        AND status = 'submitted'
      GROUP BY class_id, chapter_code, student_id, test_code
    `,
  ])) as [
    { class_id: string; student_id: string }[],
    { class_id: string; chapter_code: string; test_code: string; pass_score: string | number }[],
    { class_id: string; chapter_code: string; student_id: string; test_code: string; best_score: string | number | null }[],
  ];

  const studentsByClass = new Map<string, string[]>();
  for (const m of memberRows) {
    const arr = studentsByClass.get(m.class_id);
    if (arr) arr.push(m.student_id);
    else studentsByClass.set(m.class_id, [m.student_id]);
  }

  const reqsByClassChapter = new Map<string, { testCode: string; passScore: number }[]>();
  for (const r of reqRows) {
    const key = `${r.chapter_code}:${r.class_id}`;
    const item = { testCode: r.test_code, passScore: Number(r.pass_score) };
    const arr = reqsByClassChapter.get(key);
    if (arr) arr.push(item);
    else reqsByClassChapter.set(key, [item]);
  }

  const bestScoreMap = new Map<string, number>();
  for (const s of scoreRows) {
    if (s.best_score !== null && Number.isFinite(Number(s.best_score))) {
      bestScoreMap.set(`${s.class_id}:${s.chapter_code}:${s.student_id}:${s.test_code}`, Number(s.best_score));
    }
  }

  const cells: Record<
    string,
    { percent: number | null; completedStudents: number; totalStudents: number; requiredCount: number }
  > = {};

  for (const ch of chapters) {
    for (const cls of classRows) {
      const key = `${ch.code}:${cls.id}`;
      const students = studentsByClass.get(cls.id) ?? [];
      const reqs = reqsByClassChapter.get(key) ?? [];
      const totalStudents = students.length;
      const requiredCount = reqs.length;

      if (totalStudents === 0 || requiredCount === 0) {
        cells[key] = { percent: null, completedStudents: 0, totalStudents, requiredCount };
        continue;
      }

      let completedStudents = 0;
      for (const studentId of students) {
        const passedAll = reqs.every((req) => {
          const best = bestScoreMap.get(`${cls.id}:${ch.code}:${studentId}:${req.testCode}`);
          return best !== undefined && best >= req.passScore;
        });
        if (passedAll) completedStudents++;
      }

      cells[key] = {
        percent: Math.round((completedStudents / totalStudents) * 100),
        completedStudents,
        totalStudents,
        requiredCount,
      };
    }
  }

  return c.json({
    classes: classRows.map((r) => ({
      id: r.id,
      name: r.name,
      schoolName: r.school_name,
      schoolYear: r.school_year,
      teacherId: r.teacher_id,
      teacherName: r.teacher_name,
      teacherEmail: r.teacher_email,
      approvedCount: studentsByClass.get(r.id)?.length ?? 0,
    })),
    chapters,
    cells,
  });
});

// 4. Tạo lớp mới (tự sinh invite_token & nạp sẵn 7 bài kiểm tra chương mặc định)
classesRouter.post('/classes', requireAuth, requireRole('teacher', 'admin'), async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const parsed = createClassSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Thông tin lớp không hợp lệ.' }, 400);
  }

  const user = c.get('user');
  const className = parsed.data.name.replace(/\s+/g, ' ');
  const schoolName = parsed.data.schoolName ? parsed.data.schoolName : null;

  await ensureClassArchivedColumn();
  // Chặn tạo trùng lớp (cùng giáo viên, cùng tên không phân biệt hoa/thường, cùng năm học)
  const dupRows = (await sql`
    SELECT id FROM classes
    WHERE teacher_id = ${user.id}
      AND LOWER(BTRIM(name)) = LOWER(${className})
      AND school_year = ${parsed.data.schoolYear}
      AND archived_at IS NULL
    LIMIT 1
  `) as { id: string }[];

  if (dupRows.length > 0) {
    return c.json(
      { error: `Lớp "${className}" (năm học ${parsed.data.schoolYear}) đã tồn tại.` },
      409,
    );
  }

  const inviteToken = generateInviteToken();

  const inserted = (await sql`
    INSERT INTO classes (teacher_id, name, school_name, school_year, invite_token, invite_open)
    VALUES (${user.id}, ${className}, ${schoolName}, ${parsed.data.schoolYear}, ${inviteToken}, TRUE)
    RETURNING id, teacher_id, name, school_name, school_year, invite_token, invite_open, created_at, updated_at
  `) as (OwnedClassRow & { created_at: string | Date; updated_at: string | Date })[];

  const cls = inserted[0];

  // Nạp sẵn 7 bài kiểm tra chương/chuyên đề mặc định (pass_score = 5.0, bắt buộc)
  try {
    const summaries = listChapterSummaries();
    for (let i = 0; i < summaries.length; i++) {
      const ch = summaries[i];
      await sql`
        INSERT INTO class_chapter_tests (class_id, chapter_code, test_code, pass_score, is_required, sort_order, is_active)
        VALUES (${cls.id}, ${ch.code}, ${ch.chapterTestCode}, 5.00, TRUE, ${i + 1}, TRUE)
        ON CONFLICT (class_id, chapter_code, test_code) DO NOTHING
      `;
    }
  } catch {
    // Giáo viên vẫn cấu hình được ở tab Giao bài
  }

  return c.json(
    {
      classItem: {
        id: cls.id,
        teacherId: cls.teacher_id,
        name: cls.name,
        schoolName: cls.school_name,
        schoolYear: cls.school_year,
        inviteToken: cls.invite_token,
        inviteUrl: inviteUrlFor(cls.invite_token),
        inviteOpen: cls.invite_open,
        pendingCount: 0,
        needsRevisionCount: 0,
        approvedCount: 0,
        removedCount: 0,
        createdAt: new Date(cls.created_at).toISOString(),
        updatedAt: new Date(cls.updated_at).toISOString(),
      },
    },
    201,
  );
});

// 5. Cập nhật thông tin lớp / bật tắt link đăng ký
classesRouter.patch('/classes/:classId', requireAuth, requireRole('teacher', 'admin'), async (c) => {
  const user = c.get('user');
  const cls = await assertOwnedClass(user, c.req.param('classId'));

  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const parsed = patchClassSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: 'Dữ liệu cập nhật lớp không hợp lệ.' }, 400);
  }

  const nextName = (parsed.data.name ?? cls.name).replace(/\s+/g, ' ');
  const nextSchool =
    parsed.data.schoolName !== undefined ? parsed.data.schoolName : cls.school_name;
  const nextYear = parsed.data.schoolYear ?? cls.school_year;
  const nextOpen = parsed.data.inviteOpen ?? cls.invite_open;

  await ensureClassArchivedColumn();
  if (nextName.toLowerCase() !== cls.name.toLowerCase() || nextYear !== cls.school_year) {
    const dupRows = (await sql`
      SELECT id FROM classes
      WHERE teacher_id = ${cls.teacher_id}
        AND LOWER(BTRIM(name)) = LOWER(${nextName})
        AND school_year = ${nextYear}
        AND id <> ${cls.id}
        AND archived_at IS NULL
      LIMIT 1
    `) as { id: string }[];
    if (dupRows.length > 0) {
      return c.json(
        { error: `Lớp "${nextName}" (năm học ${nextYear}) đã tồn tại.` },
        409,
      );
    }
  }

  const updated = (await sql`
    UPDATE classes
    SET name = ${nextName},
        school_name = ${nextSchool},
        school_year = ${nextYear},
        invite_open = ${nextOpen},
        updated_at = NOW()
    WHERE id = ${cls.id}
    RETURNING id, teacher_id, name, school_name, school_year, invite_token, invite_open, updated_at
  `) as (OwnedClassRow & { updated_at: string | Date })[];

  const r = updated[0];
  return c.json({
    classItem: {
      id: r.id,
      name: r.name,
      schoolName: r.school_name,
      schoolYear: r.school_year,
      inviteToken: r.invite_token,
      inviteUrl: inviteUrlFor(r.invite_token),
      inviteOpen: r.invite_open,
      updatedAt: new Date(r.updated_at).toISOString(),
    },
  });
});

// 6. Tạo lại link đăng ký mới (vô hiệu hóa link cũ)
classesRouter.post('/classes/:classId/regenerate-invite', requireAuth, requireRole('teacher', 'admin'), async (c) => {
  const user = c.get('user');
  const cls = await assertOwnedClass(user, c.req.param('classId'));
  const newToken = generateInviteToken();

  await sql`
    UPDATE classes
    SET invite_token = ${newToken},
        updated_at = NOW()
    WHERE id = ${cls.id}
  `;

  return c.json({
    inviteToken: newToken,
    inviteUrl: inviteUrlFor(newToken),
  });
});

// 6b. Khóa lớp / lưu trữ mềm (không xóa dữ liệu lớp, học sinh hay lịch sử làm bài)
async function archiveClassById(classId: string) {
  await ensureClassArchivedColumn();
  await sql`
    UPDATE classes
    SET archived_at = NOW(),
        invite_open = FALSE,
        updated_at = NOW()
    WHERE id = ${classId}
  `;
}

classesRouter.post('/classes/:classId/archive', requireAuth, requireRole('teacher', 'admin'), async (c) => {
  const user = c.get('user');
  const cls = await assertOwnedClass(user, c.req.param('classId'));
  await archiveClassById(cls.id);
  return c.json({ ok: true, archivedId: cls.id });
});

// Giữ DELETE tương thích ngược nhưng cũng chỉ khóa mềm, tuyệt đối không xóa dữ liệu
classesRouter.delete('/classes/:classId', requireAuth, requireRole('teacher', 'admin'), async (c) => {
  const user = c.get('user');
  const cls = await assertOwnedClass(user, c.req.param('classId'));
  await archiveClassById(cls.id);
  return c.json({ ok: true, archivedId: cls.id });
});

// 7. Danh sách học sinh đăng ký của lớp
classesRouter.get('/classes/:classId/members', requireAuth, requireRole('teacher', 'admin'), async (c) => {
  const user = c.get('user');
  const cls = await assertOwnedClass(user, c.req.param('classId'));
  const statusFilter = c.req.query('status');
  const validStatuses = new Set(['pending', 'needs_revision', 'approved', 'removed']);

  const rows =
    statusFilter && validStatuses.has(statusFilter)
      ? ((await sql`
          SELECT
            m.id, m.class_id, m.student_id, m.full_name, m.phone, m.status,
            m.revision_note, m.reviewed_at, m.created_at, m.updated_at,
            u.email, u.avatar_url
          FROM class_members m
          JOIN users u ON u.id = m.student_id
          WHERE m.class_id = ${cls.id} AND m.status = ${statusFilter}
          ORDER BY m.created_at DESC
        `) as {
          id: string;
          class_id: string;
          student_id: string;
          full_name: string;
          phone: string;
          status: string;
          revision_note: string | null;
          reviewed_at: string | Date | null;
          created_at: string | Date;
          updated_at: string | Date;
          email: string;
          avatar_url: string | null;
        }[])
      : ((await sql`
          SELECT
            m.id, m.class_id, m.student_id, m.full_name, m.phone, m.status,
            m.revision_note, m.reviewed_at, m.created_at, m.updated_at,
            u.email, u.avatar_url
          FROM class_members m
          JOIN users u ON u.id = m.student_id
          WHERE m.class_id = ${cls.id}
          ORDER BY
            CASE m.status
              WHEN 'pending' THEN 0
              WHEN 'needs_revision' THEN 1
              WHEN 'approved' THEN 2
              ELSE 3
            END,
            m.full_name ASC,
            m.created_at DESC
        `) as {
          id: string;
          class_id: string;
          student_id: string;
          full_name: string;
          phone: string;
          status: string;
          revision_note: string | null;
          reviewed_at: string | Date | null;
          created_at: string | Date;
          updated_at: string | Date;
          email: string;
          avatar_url: string | null;
        }[]);

  return c.json({
    members: rows.map((m) => ({
      id: m.id,
      classId: m.class_id,
      studentId: m.student_id,
      fullName: m.full_name,
      phone: m.phone,
      email: m.email,
      avatarUrl: m.avatar_url,
      status: m.status,
      revisionNote: m.revision_note,
      reviewedAt: m.reviewed_at ? new Date(m.reviewed_at).toISOString() : null,
      createdAt: new Date(m.created_at).toISOString(),
      updatedAt: new Date(m.updated_at).toISOString(),
    })),
  });
});

// 8. Duyệt học sinh ("Cho vào lớp") / Yêu cầu bổ sung / Gỡ khỏi lớp
classesRouter.patch('/classes/:classId/members/:memberId', requireAuth, requireRole('teacher', 'admin'), async (c) => {
  const user = c.get('user');
  const cls = await assertOwnedClass(user, c.req.param('classId'));
  const targetParam = c.req.param('memberId');
  if (!uuidSchema.safeParse(targetParam).success) {
    return c.json({ error: 'Mã học sinh không hợp lệ.' }, 400);
  }

  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const parsed = reviewMemberSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Yêu cầu duyệt không hợp lệ.' }, 400);
  }

  const foundRows = (await sql`
    SELECT m.id, m.student_id, m.full_name, u.email
    FROM class_members m
    JOIN users u ON u.id = m.student_id
    WHERE m.class_id = ${cls.id}
      AND (m.id = ${targetParam} OR m.student_id = ${targetParam})
    LIMIT 1
  `) as { id: string; student_id: string; full_name: string; email: string }[];

  const member = foundRows[0];
  if (!member) {
    return c.json({ error: 'Không tìm thấy học sinh trong lớp này.' }, 404);
  }

  const { action, revisionNote } = parsed.data;
  const nextStatus =
    action === 'approve' ? 'approved' : action === 'request_revision' ? 'needs_revision' : 'removed';
  const nextNote = action === 'request_revision' ? (revisionNote || null) : null;

  await sql`
    UPDATE class_members
    SET status = ${nextStatus},
        revision_note = ${nextNote},
        reviewed_by = ${user.id},
        reviewed_at = NOW(),
        updated_at = NOW()
    WHERE id = ${member.id}
  `;

  if (action === 'approve') {
    await enqueueEmail({
      to: member.email,
      emailType: 'student_approved',
      refId: member.id,
      subject: `[Vật lí 11] Em đã được cho vào lớp ${cls.name}`,
      html: `<div style="font-family:sans-serif;line-height:1.6;color:#1e293b">
        <h2 style="margin:0 0 8px">Chào mừng em đến với lớp ${escapeHtml(cls.name)}!</h2>
        <p>Chào <b>${escapeHtml(member.full_name)}</b>,</p>
        <p>Giáo viên đã duyệt yêu cầu và <b>cho em vào lớp ${escapeHtml(cls.name)}</b> (năm học ${escapeHtml(cls.school_year)}).</p>
        <p>Em có thể bấm vào đây để bắt đầu học ngay: <a href="${escapeHtml(config.APP_BASE_URL)}">Mở trang học Vật lí 11</a></p>
      </div>`,
    });
  } else if (action === 'request_revision' && nextNote) {
    const joinLink = inviteUrlFor(cls.invite_token);
    await enqueueEmail({
      to: member.email,
      emailType: 'student_revision',
      refId: member.id,
      subject: `[Vật lí 11] Giáo viên yêu cầu bổ sung thông tin – Lớp ${cls.name}`,
      html: `<div style="font-family:sans-serif;line-height:1.6;color:#1e293b">
        <h2 style="margin:0 0 8px">Cần bổ sung thông tin đăng ký lớp ${escapeHtml(cls.name)}</h2>
        <p>Chào <b>${escapeHtml(member.full_name)}</b>,</p>
        <p>Giáo viên đã gửi lời nhắn yêu cầu em bổ sung thông tin trước khi duyệt vào lớp:</p>
        <blockquote style="border-left:4px solid #f59e0b;padding:8px 12px;margin:12px 0;background:#fffbeb">${escapeHtml(nextNote)}</blockquote>
        <p>Em vui lòng mở lại đường link đăng ký để chỉnh sửa và gửi lại: <a href="${escapeHtml(joinLink)}">${escapeHtml(joinLink)}</a></p>
      </div>`,
    });
  }

  return c.json({
    ok: true,
    memberId: member.id,
    status: nextStatus,
    revisionNote: nextNote,
  });
});

// ---------- Giao bài & Tiến độ (cho màn hình /manage) ----------

// 9. Lấy danh sách bài test của chương (kho JSON + cấu hình đã lưu)
classesRouter.get(
  '/classes/:classId/chapters/:chapterCode/tests',
  requireAuth,
  requireRole('teacher', 'admin'),
  async (c) => {
    const user = c.get('user');
    const cls = await assertOwnedClass(user, c.req.param('classId'));
    const chapterCode = c.req.param('chapterCode');

    if (!isValidChapterCode(chapterCode)) {
      return c.json({ error: 'Không tìm thấy chương học.' }, 404);
    }

    const availableTests = listPublicTestsForChapter(chapterCode);
    const configRows = (await sql`
      SELECT test_code, pass_score, is_required, sort_order, is_active
      FROM class_chapter_tests
      WHERE class_id = ${cls.id} AND chapter_code = ${chapterCode}
    `) as {
      test_code: string;
      pass_score: string | number;
      is_required: boolean;
      sort_order: number;
      is_active: boolean;
    }[];

    const configMap = new Map(configRows.map((r) => [r.test_code, r]));

    const tests = availableTests.map((t, idx) => {
      const saved = configMap.get(t.code);
      return {
        testCode: t.code,
        testType: t.testType,
        lessonCode: t.lessonCode,
        title: t.title.vi,
        questionCount: t.questions.length,
        timeLimitSec: t.timeLimitSec,
        isActive: saved ? saved.is_active : true,
        isRequired: saved ? saved.is_required : true,
        passScore: saved ? Number(saved.pass_score) : 5.0,
        sortOrder: saved ? Number(saved.sort_order) : idx + 1,
      };
    });

    tests.sort((a, b) => a.sortOrder - b.sortOrder || a.testCode.localeCompare(b.testCode));
    return c.json({ chapterCode, tests });
  },
);

// 10a. Lưu cấu hình Giao bài hàng loạt cho nhiều lớp cùng lúc
classesRouter.put(
  '/classes/bulk/chapters/:chapterCode/tests',
  requireAuth,
  requireRole('teacher', 'admin'),
  async (c) => {
    const user = c.get('user');
    const chapterCode = c.req.param('chapterCode');

    if (!isValidChapterCode(chapterCode)) {
      return c.json({ error: 'Không tìm thấy chương học.' }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
    }

    const parsed = bulkSaveChapterTestsSchema.safeParse(rawBody);
    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message || 'Cấu hình bài tập không hợp lệ.';
      return c.json({ error: msg }, 400);
    }

    for (const item of parsed.data.tests) {
      if (!isValidTestCode(item.testCode) || getChapterCodeForTest(item.testCode) !== chapterCode) {
        return c.json({ error: `Mã bài test không thuộc chương ${chapterCode}: ${item.testCode}` }, 400);
      }
    }

    const uniqueClassIds = Array.from(new Set(parsed.data.classIds));
    for (const cid of uniqueClassIds) {
      await assertOwnedClass(user, cid);
    }

    for (const cid of uniqueClassIds) {
      await grandfatherEligibleStudentsForNextChapter({
        classId: cid,
        chapterCode,
        grantedBy: user.id,
      });
      for (const item of parsed.data.tests) {
        await sql`
          INSERT INTO class_chapter_tests (
            class_id, chapter_code, test_code, pass_score, is_required, sort_order, is_active
          )
          VALUES (
            ${cid}, ${chapterCode}, ${item.testCode}, ${item.passScore},
            ${item.isRequired}, ${item.sortOrder}, ${item.isActive}
          )
          ON CONFLICT (class_id, chapter_code, test_code) DO UPDATE SET
            pass_score = EXCLUDED.pass_score,
            is_required = EXCLUDED.is_required,
            sort_order = EXCLUDED.sort_order,
            is_active = EXCLUDED.is_active,
            updated_at = NOW()
        `;
      }
    }

    return c.json({
      ok: true,
      classCount: uniqueClassIds.length,
      testCount: parsed.data.tests.length,
    });
  },
);

// 10. Lưu cấu hình Giao bài (bật/tắt bài test, cờ bắt buộc, điểm đạt tối thiểu)
classesRouter.put(
  '/classes/:classId/chapters/:chapterCode/tests',
  requireAuth,
  requireRole('teacher', 'admin'),
  async (c) => {
    const user = c.get('user');
    const cls = await assertOwnedClass(user, c.req.param('classId'));
    const chapterCode = c.req.param('chapterCode');

    if (!isValidChapterCode(chapterCode)) {
      return c.json({ error: 'Không tìm thấy chương học.' }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
    }

    const parsed = saveChapterTestsSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: 'Cấu hình bài tập không hợp lệ.' }, 400);
    }

    for (const item of parsed.data.tests) {
      if (!isValidTestCode(item.testCode) || getChapterCodeForTest(item.testCode) !== chapterCode) {
        return c.json({ error: `Mã bài test không thuộc chương ${chapterCode}: ${item.testCode}` }, 400);
      }
    }

    await grandfatherEligibleStudentsForNextChapter({
      classId: cls.id,
      chapterCode,
      grantedBy: user.id,
    });

    for (const item of parsed.data.tests) {
      await sql`
        INSERT INTO class_chapter_tests (
          class_id, chapter_code, test_code, pass_score, is_required, sort_order, is_active
        )
        VALUES (
          ${cls.id}, ${chapterCode}, ${item.testCode}, ${item.passScore},
          ${item.isRequired}, ${item.sortOrder}, ${item.isActive}
        )
        ON CONFLICT (class_id, chapter_code, test_code) DO UPDATE SET
          pass_score = EXCLUDED.pass_score,
          is_required = EXCLUDED.is_required,
          sort_order = EXCLUDED.sort_order,
          is_active = EXCLUDED.is_active,
          updated_at = NOW()
      `;
    }

    return c.json({ ok: true, count: parsed.data.tests.length });
  },
);

// 11. Bảng ma trận Tiến độ (Học sinh × Bài test của chương)
classesRouter.get(
  '/classes/:classId/chapters/:chapterCode/progress',
  requireAuth,
  requireRole('teacher', 'admin'),
  async (c) => {
    const user = c.get('user');
    const cls = await assertOwnedClass(user, c.req.param('classId'));
    const chapterCode = c.req.param('chapterCode');

    if (!isValidChapterCode(chapterCode)) {
      return c.json({ error: 'Không tìm thấy chương học.' }, 404);
    }

    const testMap = new Map(
      listPublicTestsForChapter(chapterCode).map((t) => [t.code, t]),
    );

    const activeTests = (await sql`
      SELECT test_code, pass_score, is_required, sort_order
      FROM class_chapter_tests
      WHERE class_id = ${cls.id}
        AND chapter_code = ${chapterCode}
        AND is_active = TRUE
      ORDER BY sort_order ASC, test_code ASC
    `) as {
      test_code: string;
      pass_score: string | number;
      is_required: boolean;
      sort_order: number;
    }[];

    const members = (await sql`
      SELECT m.student_id, m.full_name, m.phone, u.email
      FROM class_members m
      JOIN users u ON u.id = m.student_id
      WHERE m.class_id = ${cls.id} AND m.status = 'approved'
      ORDER BY m.full_name ASC
    `) as { student_id: string; full_name: string; phone: string; email: string }[];

    const overrideRows = (await sql`
      SELECT student_id, reason
      FROM class_chapter_overrides
      WHERE class_id = ${cls.id} AND chapter_code = ${chapterCode}
    `) as { student_id: string; reason: string }[];
    const overrideMap = new Map(overrideRows.map((o) => [o.student_id, o.reason]));

    const attemptAggs = (await sql`
      SELECT
        student_id,
        test_code,
        MAX(score) AS best_score,
        COUNT(id) AS attempt_count,
        MAX(submitted_at) AS last_submitted_at
      FROM attempts
      WHERE class_id = ${cls.id}
        AND chapter_code = ${chapterCode}
        AND status = 'submitted'
      GROUP BY student_id, test_code
    `) as {
      student_id: string;
      test_code: string;
      best_score: string | number;
      attempt_count: string | number;
      last_submitted_at: string | Date | null;
    }[];

    const aggMap = new Map<string, (typeof attemptAggs)[number]>();
    for (const a of attemptAggs) {
      aggMap.set(`${a.student_id}:${a.test_code}`, a);
    }

    const columns = activeTests.map((t) => ({
      testCode: t.test_code,
      title: testMap.get(t.test_code)?.title.vi || t.test_code,
      passScore: Number(t.pass_score),
      isRequired: t.is_required,
      sortOrder: Number(t.sort_order),
    }));

    const rows = members.map((m) => {
      let requiredTotal = 0;
      let requiredPassed = 0;
      let anyStarted = false;

      const cells = columns.map((col) => {
        const agg = aggMap.get(`${m.student_id}:${col.testCode}`);
        const bestScore = agg ? Number(agg.best_score) : null;
        const attemptCount = agg ? Number(agg.attempt_count) : 0;
        const passed = bestScore !== null && bestScore >= col.passScore;
        if (attemptCount > 0) anyStarted = true;
        if (col.isRequired) {
          requiredTotal++;
          if (passed) requiredPassed++;
        }
        return {
          testCode: col.testCode,
          bestScore,
          attemptCount,
          passed,
          lastSubmittedAt: agg?.last_submitted_at ? new Date(agg.last_submitted_at).toISOString() : null,
        };
      });

      const chapterCompleted = requiredTotal === 0 || requiredPassed === requiredTotal;
      return {
        studentId: m.student_id,
        fullName: m.full_name,
        phone: m.phone,
        email: m.email,
        overrideReason: overrideMap.get(m.student_id) || null,
        chapterCompleted,
        anyStarted,
        cells,
      };
    });

    return c.json({
      classInfo: { id: cls.id, name: cls.name, schoolYear: cls.school_year },
      chapterCode,
      columns,
      rows,
    });
  },
);

// 12. Xem lịch sử làm bài của 1 học sinh trong chương
classesRouter.get(
  '/classes/:classId/chapters/:chapterCode/students/:studentId/attempts',
  requireAuth,
  requireRole('teacher', 'admin'),
  async (c) => {
    const user = c.get('user');
    const cls = await assertOwnedClass(user, c.req.param('classId'));
    const chapterCode = c.req.param('chapterCode');
    const studentId = c.req.param('studentId');

    if (!uuidSchema.safeParse(studentId).success) {
      return c.json({ error: 'Mã học sinh không hợp lệ.' }, 400);
    }

    const testFilter = c.req.query('testCode');
    const testMap = new Map(
      listPublicTestsForChapter(chapterCode).map((t) => [t.code, t.title.vi]),
    );

    type AttemptDetailRow = {
      id: string;
      test_code: string;
      score: string | number;
      right_count: number;
      total_count: number;
      pass_score_snapshot: string | number;
      duration_sec: number | null;
      submitted_at: string | Date;
      question_order: QuestionOrderItem[] | null;
      answers_json: Record<string, number> | null;
      grading_detail: GradedQuestionResult[] | null;
    };

    const rows = testFilter
      ? ((await sql`
          SELECT id, test_code, score, right_count, total_count, pass_score_snapshot,
                 duration_sec, submitted_at, question_order, answers_json, grading_detail
          FROM attempts
          WHERE class_id = ${cls.id}
            AND chapter_code = ${chapterCode}
            AND student_id = ${studentId}
            AND test_code = ${testFilter}
            AND status = 'submitted'
          ORDER BY submitted_at DESC
        `) as AttemptDetailRow[])
      : ((await sql`
          SELECT id, test_code, score, right_count, total_count, pass_score_snapshot,
                 duration_sec, submitted_at, question_order, answers_json, grading_detail
          FROM attempts
          WHERE class_id = ${cls.id}
            AND chapter_code = ${chapterCode}
            AND student_id = ${studentId}
            AND status = 'submitted'
          ORDER BY submitted_at DESC
        `) as AttemptDetailRow[]);

    return c.json({
      attempts: rows.map((r) => {
        const test = getTestWithAnswers(r.test_code);
        let questions: {
          code: string;
          prompt: string;
          options: { index: number; vi: string }[];
          selectedIndex: number | null;
          correctIndex: number | null;
          isCorrect: boolean;
          explanation: string;
        }[] = [];

        if (test) {
          const pubQuestions = materializePublicQuestions(test, r.question_order);
          const fullByCode = new Map(test.questions.map((q) => [q.code, q]));
          const detByCode = new Map(
            (Array.isArray(r.grading_detail) ? r.grading_detail : []).map((d) => [d.code, d]),
          );
          questions = pubQuestions.map((pq) => {
            const full = fullByCode.get(pq.code);
            const det = detByCode.get(pq.code);
            const fallbackSel =
              r.answers_json && Object.prototype.hasOwnProperty.call(r.answers_json, pq.code)
                ? r.answers_json[pq.code]
                : null;
            const selectedIndex = det ? det.selectedIndex : fallbackSel;
            const correctIndex =
              det?.correctIndex ??
              (typeof full?.answerKey.correctIndex === 'number'
                ? full.answerKey.correctIndex
                : null);
            const isCorrect = det
              ? det.isCorrect
              : selectedIndex !== null && correctIndex !== null && selectedIndex === correctIndex;
            return {
              code: pq.code,
              prompt: pq.prompt.vi,
              options: pq.options.map((o) => ({ index: o.index, vi: o.vi })),
              selectedIndex,
              correctIndex,
              isCorrect,
              explanation: det?.explanation?.vi ?? full?.explanation?.vi ?? '',
            };
          });
        }

        return {
          id: r.id,
          testCode: r.test_code,
          title: testMap.get(r.test_code) || r.test_code,
          score: Number(r.score),
          rightCount: r.right_count,
          totalCount: r.total_count,
          passScore: Number(r.pass_score_snapshot ?? 5),
          durationSec: r.duration_sec ?? 0,
          submittedAt: new Date(r.submitted_at).toISOString(),
          questions,
        };
      }),
    });
  },
);

// 13. Mở khóa / thu hồi mở khóa ngoại lệ chương cho học sinh
classesRouter.post(
  '/classes/:classId/chapters/:chapterCode/override',
  requireAuth,
  requireRole('teacher', 'admin'),
  async (c) => {
    const user = c.get('user');
    const cls = await assertOwnedClass(user, c.req.param('classId'));
    const chapterCode = c.req.param('chapterCode');

    if (!isValidChapterCode(chapterCode)) {
      return c.json({ error: 'Không tìm thấy chương học.' }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
    }

    const parsed = overrideSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: 'Thông tin mở khóa ngoại lệ không hợp lệ.' }, 400);
    }

    if (parsed.data.enabled) {
      await sql`
        INSERT INTO class_chapter_overrides (class_id, student_id, chapter_code, reason, granted_by)
        VALUES (${cls.id}, ${parsed.data.studentId}, ${chapterCode}, 'teacher_override', ${user.id})
        ON CONFLICT (class_id, student_id, chapter_code) DO UPDATE SET
          reason = 'teacher_override',
          granted_by = ${user.id},
          created_at = NOW()
      `;
    } else {
      await sql`
        DELETE FROM class_chapter_overrides
        WHERE class_id = ${cls.id}
          AND student_id = ${parsed.data.studentId}
          AND chapter_code = ${chapterCode}
      `;
    }

    return c.json({ ok: true, enabled: parsed.data.enabled });
  },
);

// 14. Mở khóa / gỡ mở khóa chương cho toàn bộ học sinh đã duyệt trong lớp
classesRouter.post(
  '/classes/:classId/chapters/:chapterCode/override-class',
  requireAuth,
  requireRole('teacher', 'admin'),
  async (c) => {
    const user = c.get('user');
    const cls = await assertOwnedClass(user, c.req.param('classId'));
    const chapterCode = c.req.param('chapterCode');

    if (!isValidChapterCode(chapterCode)) {
      return c.json({ error: 'Không tìm thấy chương học.' }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
    }

    const parsed = classOverrideSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: 'Thông tin mở khóa cả lớp không hợp lệ.' }, 400);
    }

    if (parsed.data.enabled) {
      const members = (await sql`
        SELECT student_id FROM class_members
        WHERE class_id = ${cls.id} AND status = 'approved'
      `) as { student_id: string }[];

      for (const m of members) {
        await sql`
          INSERT INTO class_chapter_overrides (class_id, student_id, chapter_code, reason, granted_by)
          VALUES (${cls.id}, ${m.student_id}, ${chapterCode}, 'teacher_override', ${user.id})
          ON CONFLICT (class_id, student_id, chapter_code) DO NOTHING
        `;
      }
      return c.json({ ok: true, enabled: true, count: members.length });
    }

    const deleted = (await sql`
      DELETE FROM class_chapter_overrides
      WHERE class_id = ${cls.id}
        AND chapter_code = ${chapterCode}
        AND reason = 'teacher_override'
      RETURNING student_id
    `) as { student_id: string }[];

    return c.json({ ok: true, enabled: false, count: deleted.length });
  },
);
