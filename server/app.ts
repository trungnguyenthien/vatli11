import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import {
  clearSessionCookie,
  requireAuth,
  setSessionCookie,
  upsertGoogleUser,
  verifyGoogleToken,
  type AppEnv,
  type AuthUser,
} from './auth.js';
import { config, isSuperAdminEmail } from './config.js';
import { sql } from './db.js';
import {
  TEACHER_DIGEST_BATCH_SIZE,
  dispatchOrRunTeacherDigest,
  runTeacherDigestJob,
} from './digest.js';
import { sendEmail } from './mailer.js';
import { adminRouter } from './routers/admin.js';
import { attemptsRouter } from './routers/attempts.js';
import { chaptersRouter } from './routers/chapters.js';
import { classesRouter } from './routers/classes.js';

const googleLoginSchema = z.object({
  credential: z.string().min(1, 'Thiếu Google credential.'),
});

function toPublicUser(user: AuthUser) {
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    avatar_url: user.avatar_url,
    role: user.role,
    is_super_admin: Boolean(user.is_super_admin || isSuperAdminEmail(user.email)),
  };
}

function verifyBearerSecret(authHeader: string | undefined, expectedSecret: string): boolean {
  if (!authHeader) return false;
  const expected = `Bearer ${expectedSecret}`;
  const providedBuf = Buffer.from(authHeader, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(providedBuf, expectedBuf);
}

export const app = new Hono<AppEnv>().basePath('/api');

app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return c.json({ error: err.message }, err.status);
  }
  return c.json({ error: 'Lỗi máy chủ nội bộ.' }, 500);
});

app.route('/', chaptersRouter);
app.route('/', attemptsRouter);
app.route('/', adminRouter);
app.route('/', classesRouter);

app.get('/health', async (c) => {
  try {
    await sql`SELECT 1`;
    return c.json({ ok: true });
  } catch {
    return c.json({ ok: false, error: 'Database unavailable' }, 503);
  }
});

app.get('/auth/config', (c) => {
  return c.json({ googleClientId: config.GOOGLE_CLIENT_ID });
});

app.post('/auth/google', async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const parsed = googleLoginSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: 'Thiếu mã xác thực Google (credential).' }, 400);
  }

  const googleUser = await verifyGoogleToken(parsed.data.credential);
  const user = await upsertGoogleUser(googleUser);
  await setSessionCookie(c, user);

  return c.json({ user: toPublicUser(user) });
});

app.post('/auth/logout', (c) => {
  clearSessionCookie(c);
  return c.json({ ok: true });
});

app.get('/auth/me', requireAuth, (c) => {
  return c.json({ user: toPublicUser(c.get('user')) });
});

const digestBatchBodySchema = z.object({
  teacherIds: z.array(z.string().uuid()).min(1).max(TEACHER_DIGEST_BATCH_SIZE),
  batchIndex: z.number().int().positive().optional(),
  totalBatches: z.number().int().positive().optional(),
});

const sendEmailBodySchema = z.object({
  to: z.string().email('Địa chỉ email người nhận không hợp lệ.'),
  subject: z.string().min(1).max(300),
  html: z.string().min(1),
  text: z.string().optional(),
  emailType: z.enum(['student_result', 'student_approved', 'student_revision', 'teacher_digest']),
  refId: z.string().nullable().optional(),
});

app.post('/cron/send-email', async (c) => {
  if (!verifyBearerSecret(c.req.header('authorization'), config.CRON_SECRET)) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const parsed = sendEmailBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: 'Payload gửi email không hợp lệ.' }, 400);
  }

  const sent = await sendEmail(parsed.data);
  return c.json({ ok: sent, sent }, sent ? 200 : 502);
});

app.post('/cron/teacher-digest', async (c) => {
  if (!verifyBearerSecret(c.req.header('authorization'), config.CRON_SECRET)) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  let rawBody: unknown = null;
  try {
    rawBody = await c.req.json();
  } catch {
    rawBody = null;
  }

  if (
    rawBody &&
    typeof rawBody === 'object' &&
    Object.prototype.hasOwnProperty.call(rawBody, 'teacherIds')
  ) {
    const parsed = digestBatchBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: 'Payload lô giáo viên không hợp lệ.' }, 400);
    }
    const summary = await runTeacherDigestJob(parsed.data);
    return c.json(summary, summary.ok ? 200 : 502);
  }

  const summary = await dispatchOrRunTeacherDigest();
  return c.json(summary, summary.ok ? 200 : 502);
});
