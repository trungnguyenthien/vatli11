import { Hono } from 'hono';
import { z } from 'zod';
import { requireAuth, requireRole, setSessionCookie, type AppEnv } from '../auth.js';
import { isSuperAdminEmail } from '../config.js';
import { sql } from '../db.js';

const uuidSchema = z.string().uuid();

const addTeacherSchema = z.object({
  email: z
    .string()
    .transform((s) => {
      const normalized = s.trim().toLowerCase();
      if (!normalized) return normalized;
      return normalized.includes('@') ? normalized : `${normalized}@gmail.com`;
    })
    .pipe(z.string().email('Địa chỉ email Google không hợp lệ.')),
  fullName: z.string().trim().max(100).optional(),
});

const patchTeacherSchema = z.object({
  action: z.enum(['revoke', 'restore']),
});

let teacherColumnEnsured = false;

async function ensureTeacherRevokedColumn() {
  if (teacherColumnEnsured) return;
  try {
    await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS teacher_revoked_at TIMESTAMPTZ`;
    teacherColumnEnsured = true;
  } catch {
    // Nếu user DB chưa có quyền ALTER thì bỏ qua để migration 002 xử lý
  }
}

interface TeacherRow {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  google_sub: string | null;
  role: 'admin' | 'teacher' | 'student';
  is_active: boolean;
  teacher_revoked_at: string | Date | null;
  created_at: string | Date;
  updated_at: string | Date;
  class_count: string | number;
  student_count: string | number;
}

function deriveStatus(row: TeacherRow): 'active' | 'pending_login' | 'revoked' {
  if (row.role === 'admin' || isSuperAdminEmail(row.email)) {
    return row.google_sub ? 'active' : 'pending_login';
  }
  if (row.role !== 'teacher') return 'revoked';
  if (!row.google_sub) return 'pending_login';
  return 'active';
}

export const adminRouter = new Hono<AppEnv>();

// Tất cả route /admin/* chỉ dành cho admin
adminRouter.use('/admin/*', requireAuth, requireRole('admin'));

// 1. Liệt kê toàn bộ giáo viên (kể cả chưa đăng nhập lần đầu và đang tạm gỡ quyền)
adminRouter.get('/admin/teachers', async (c) => {
  await ensureTeacherRevokedColumn();

  const rows = (await sql`
    SELECT
      u.id,
      u.email,
      u.full_name,
      u.avatar_url,
      u.google_sub,
      u.role,
      u.is_active,
      u.teacher_revoked_at,
      u.created_at,
      u.updated_at,
      COALESCE(cs.class_count, 0) AS class_count,
      COALESCE(cs.student_count, 0) AS student_count
    FROM users u
    LEFT JOIN (
      SELECT
        cl.teacher_id,
        COUNT(DISTINCT cl.id) AS class_count,
        COUNT(DISTINCT cm.id) FILTER (WHERE cm.status = 'approved') AS student_count
      FROM classes cl
      LEFT JOIN class_members cm ON cm.class_id = cl.id
      GROUP BY cl.teacher_id
    ) cs ON cs.teacher_id = u.id
    WHERE u.role = 'teacher'
       OR u.teacher_revoked_at IS NOT NULL
       OR EXISTS (SELECT 1 FROM classes c2 WHERE c2.teacher_id = u.id)
    ORDER BY
      CASE WHEN u.role = 'teacher' THEN 0 ELSE 1 END,
      u.updated_at DESC
  `) as TeacherRow[];

  const teachers = rows.map((r) => ({
    id: r.id,
    email: r.email,
    fullName: r.full_name,
    avatarUrl: r.avatar_url,
    role: r.role,
    isSuperAdmin: isSuperAdminEmail(r.email),
    status: deriveStatus(r),
    classCount: Number(r.class_count || 0),
    studentCount: Number(r.student_count || 0),
    hasLoggedIn: !!r.google_sub,
    teacherRevokedAt: r.teacher_revoked_at ? new Date(r.teacher_revoked_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  }));

  return c.json({ teachers });
});

// 2. Thêm giáo viên mới bằng Google Account (hỗ trợ cấp quyền trước khi đăng nhập lần đầu)
adminRouter.post('/admin/teachers', async (c) => {
  await ensureTeacherRevokedColumn();

  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const parsed = addTeacherSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Email không hợp lệ.' }, 400);
  }

  const { email, fullName } = parsed.data;
  const existingRows = (await sql`
    SELECT id, role FROM users WHERE email = ${email} LIMIT 1
  `) as { id: string; role: string }[];

  if (existingRows[0]?.role === 'admin') {
    return c.json({ error: 'Tài khoản này đang là Quản trị viên (admin), không thể hạ xuống giáo viên.' }, 400);
  }

  const rows = (await sql`
    INSERT INTO users (email, full_name, role, teacher_revoked_at, is_active)
    VALUES (${email}, ${fullName || null}, 'teacher', NULL, TRUE)
    ON CONFLICT (email) DO UPDATE SET
      role = 'teacher',
      full_name = COALESCE(NULLIF(BTRIM(${fullName || ''}), ''), users.full_name),
      teacher_revoked_at = NULL,
      is_active = TRUE,
      updated_at = NOW()
    RETURNING id, email, full_name, avatar_url, google_sub, role, is_active, teacher_revoked_at, created_at, updated_at
  `) as Omit<TeacherRow, 'class_count' | 'student_count'>[];

  const u = rows[0];
  return c.json(
    {
      teacher: {
        id: u.id,
        email: u.email,
        fullName: u.full_name,
        avatarUrl: u.avatar_url,
        role: u.role,
        status: u.google_sub ? 'active' : 'pending_login',
        hasLoggedIn: !!u.google_sub,
        teacherRevokedAt: null,
        createdAt: new Date(u.created_at).toISOString(),
        updatedAt: new Date(u.updated_at).toISOString(),
      },
    },
    201,
  );
});

// 3. Tạm gỡ hoặc khôi phục quyền giáo viên (KHÔNG xóa bất kỳ dữ liệu nào)
adminRouter.patch('/admin/teachers/:id', async (c) => {
  await ensureTeacherRevokedColumn();

  const targetId = c.req.param('id');
  if (!uuidSchema.safeParse(targetId).success) {
    return c.json({ error: 'Mã tài khoản không hợp lệ.' }, 400);
  }

  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const parsed = patchTeacherSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: 'Hành động không hợp lệ (revoke hoặc restore).' }, 400);
  }

  const currentAdmin = c.get('user');
  const callerIsSuperAdmin = isSuperAdminEmail(currentAdmin.email);

  const existingRows = (await sql`
    SELECT id, email, role FROM users WHERE id = ${targetId} LIMIT 1
  `) as { id: string; email: string; role: string }[];

  const existing = existingRows[0];
  if (!existing) {
    return c.json({ error: 'Không tìm thấy tài khoản giáo viên.' }, 404);
  }

  const targetIsSuperAdmin = isSuperAdminEmail(existing.email);
  const { action } = parsed.data;

  if (action === 'revoke') {
    if (targetIsSuperAdmin && !callerIsSuperAdmin) {
      return c.json({ error: 'Không thể gỡ quyền của Super Admin.' }, 403);
    }
    if (targetId === currentAdmin.id) {
      return c.json(
        {
          error: callerIsSuperAdmin
            ? 'Super Admin luôn giữ toàn quyền; dùng Khôi phục quyền để đồng bộ lại trạng thái.'
            : 'Không thể tự gỡ quyền của chính bạn.',
        },
        400,
      );
    }
    if (existing.role === 'admin' && !callerIsSuperAdmin) {
      return c.json({ error: 'Không thể thay đổi quyền của tài khoản Quản trị viên (admin).' }, 400);
    }
  } else {
    if (targetId === currentAdmin.id && !callerIsSuperAdmin) {
      return c.json({ error: 'Không thể tự thay đổi quyền của chính bạn.' }, 400);
    }
    if (existing.role === 'admin' && !callerIsSuperAdmin) {
      return c.json({ error: 'Không thể thay đổi quyền của tài khoản Quản trị viên (admin).' }, 400);
    }
  }

  const restoreRole = targetIsSuperAdmin || existing.role === 'admin' ? 'admin' : 'teacher';

  const rows =
    action === 'revoke'
      ? ((await sql`
          UPDATE users
          SET role = 'student',
              teacher_revoked_at = NOW(),
              updated_at = NOW()
          WHERE id = ${targetId}
          RETURNING id, email, full_name, role, google_sub, teacher_revoked_at, updated_at
        `) as {
          id: string;
          email: string;
          full_name: string | null;
          role: string;
          google_sub: string | null;
          teacher_revoked_at: string | Date | null;
          updated_at: string | Date;
        }[])
      : ((await sql`
          UPDATE users
          SET role = ${restoreRole},
              teacher_revoked_at = NULL,
              is_active = TRUE,
              updated_at = NOW()
          WHERE id = ${targetId}
          RETURNING id, email, full_name, role, google_sub, teacher_revoked_at, updated_at
        `) as {
          id: string;
          email: string;
          full_name: string | null;
          role: string;
          google_sub: string | null;
          teacher_revoked_at: string | Date | null;
          updated_at: string | Date;
        }[]);

  const u = rows[0];
  return c.json({
    teacher: {
      id: u.id,
      email: u.email,
      fullName: u.full_name,
      role: u.role,
      isSuperAdmin: isSuperAdminEmail(u.email),
      status:
        u.role === 'admin' || isSuperAdminEmail(u.email)
          ? u.google_sub ? 'active' : 'pending_login'
          : u.role !== 'teacher'
            ? 'revoked'
            : u.google_sub
              ? 'active'
              : 'pending_login',
      teacherRevokedAt: u.teacher_revoked_at ? new Date(u.teacher_revoked_at).toISOString() : null,
      updatedAt: new Date(u.updated_at).toISOString(),
    },
  });
});

// 4. Super Admin tự khôi phục full quyền cho chính mình bất cứ lúc nào
adminRouter.post('/admin/super-admin/restore-self', requireAuth, async (c) => {
  await ensureTeacherRevokedColumn();
  const user = c.get('user');
  if (!isSuperAdminEmail(user.email)) {
    return c.json({ error: 'Chỉ Super Admin mới sử dụng được chức năng này.' }, 403);
  }

  const rows = (await sql`
    UPDATE users
    SET role = 'admin',
        is_active = TRUE,
        teacher_revoked_at = NULL,
        updated_at = NOW()
    WHERE id = ${user.id}
    RETURNING id, email, full_name, avatar_url, role, is_active
  `) as {
    id: string;
    email: string;
    full_name: string | null;
    avatar_url: string | null;
    role: 'admin';
    is_active: boolean;
  }[];

  const restored = rows[0];
  if (restored) {
    await setSessionCookie(c, { ...restored, is_super_admin: true });
  }

  return c.json({ ok: true, role: 'admin', isSuperAdmin: true });
});
