import { OAuth2Client } from 'google-auth-library';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { sign, verify } from 'hono/jwt';
import { adminEmailSet, config, isProd, isSuperAdminEmail } from './config.js';
import { sql } from './db.js';

export type UserRole = 'admin' | 'teacher' | 'student';

export interface AuthUser {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  role: UserRole;
  is_active: boolean;
  is_super_admin?: boolean;
}

export interface GoogleUserInfo {
  google_sub: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
}

export interface AppEnv {
  Variables: {
    user: AuthUser;
  };
}

export const SESSION_COOKIE_NAME = 'vl11_session';
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 7; // 7 ngày

const googleClient = new OAuth2Client(config.GOOGLE_CLIENT_ID);

export async function verifyGoogleToken(credential: string): Promise<GoogleUserInfo> {
  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: config.GOOGLE_CLIENT_ID,
    });
    payload = ticket.getPayload();
  } catch {
    throw new HTTPException(401, { message: 'Token Google không hợp lệ hoặc đã hết hạn.' });
  }

  if (!payload || !payload.sub || !payload.email || payload.email_verified !== true) {
    throw new HTTPException(401, { message: 'Tài khoản Google chưa xác minh email.' });
  }

  return {
    google_sub: payload.sub,
    email: payload.email.trim().toLowerCase(),
    full_name: payload.name ? payload.name.trim() : null,
    avatar_url: payload.picture ?? null,
  };
}

export async function upsertGoogleUser(info: GoogleUserInfo): Promise<AuthUser> {
  const isSuper = isSuperAdminEmail(info.email);
  const isEnvAdmin = isSuper || adminEmailSet.has(info.email);
  const initialRole: UserRole = isEnvAdmin ? 'admin' : 'student';

  const rows = (await sql`
    INSERT INTO users (google_sub, email, full_name, avatar_url, role)
    VALUES (${info.google_sub}, ${info.email}, ${info.full_name}, ${info.avatar_url}, ${initialRole})
    ON CONFLICT (email) DO UPDATE SET
      google_sub         = COALESCE(users.google_sub, EXCLUDED.google_sub),
      full_name          = CASE
                             WHEN users.full_name IS NULL OR BTRIM(users.full_name) = ''
                               THEN EXCLUDED.full_name
                             ELSE users.full_name
                           END,
      avatar_url         = COALESCE(EXCLUDED.avatar_url, users.avatar_url),
      role               = CASE WHEN ${isEnvAdmin} THEN 'admin' ELSE users.role END,
      is_active          = CASE WHEN ${isSuper} THEN TRUE ELSE users.is_active END,
      teacher_revoked_at = CASE WHEN ${isSuper} THEN NULL ELSE users.teacher_revoked_at END,
      updated_at         = NOW()
    RETURNING id, email, full_name, avatar_url, role, is_active
  `) as AuthUser[];

  const user = rows[0];
  if (!user) {
    throw new HTTPException(500, { message: 'Không thể tạo hoặc cập nhật tài khoản.' });
  }
  if (isSuper) {
    user.role = 'admin';
    user.is_active = true;
    user.is_super_admin = true;
  } else if (!user.is_active) {
    throw new HTTPException(403, { message: 'Tài khoản đã bị khóa.' });
  }

  return user;
}

export async function setSessionCookie(c: Context, user: AuthUser): Promise<void> {
  const nowSec = Math.floor(Date.now() / 1000);
  const token = await sign(
    {
      sub: user.id,
      role: user.role,
      iat: nowSec,
      exp: nowSec + SESSION_MAX_AGE_SEC,
    },
    config.JWT_SECRET,
    'HS256',
  );

  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'Lax',
    maxAge: SESSION_MAX_AGE_SEC,
    path: '/',
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (!token) {
    throw new HTTPException(401, { message: 'Bạn chưa đăng nhập.' });
  }

  let userId: string | undefined;
  try {
    const payload = await verify(token, config.JWT_SECRET, 'HS256');
    if (typeof payload.sub === 'string' && payload.sub.length > 0) {
      userId = payload.sub;
    }
  } catch {
    throw new HTTPException(401, { message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
  }

  if (!userId) {
    throw new HTTPException(401, { message: 'Phiên đăng nhập không hợp lệ.' });
  }

  const rows = (await sql`
    SELECT id, email, full_name, avatar_url, role, is_active, teacher_revoked_at
    FROM users
    WHERE id = ${userId}
    LIMIT 1
  `) as (AuthUser & { teacher_revoked_at?: string | Date | null })[];

  const row = rows[0];
  if (!row) {
    throw new HTTPException(401, { message: 'Tài khoản không tồn tại.' });
  }

  const user: AuthUser = {
    id: row.id,
    email: row.email,
    full_name: row.full_name,
    avatar_url: row.avatar_url,
    role: row.role,
    is_active: row.is_active,
    is_super_admin: isSuperAdminEmail(row.email),
  };

  // Super-admin: tự động khôi phục full quyền kể cả khi bị khóa/gỡ quyền trong DB
  if (user.is_super_admin) {
    if (user.role !== 'admin' || !user.is_active || row.teacher_revoked_at !== null) {
      await sql`
        UPDATE users
        SET role = 'admin',
            is_active = TRUE,
            teacher_revoked_at = NULL,
            updated_at = NOW()
        WHERE id = ${user.id}
      `;
    }
    user.role = 'admin';
    user.is_active = true;
  } else {
    if (!user.is_active) {
      throw new HTTPException(403, { message: 'Tài khoản đã bị khóa.' });
    }
    // Tự đồng bộ quyền admin nếu email có trong biến môi trường ADMIN_EMAILS
    if (user.role !== 'admin' && adminEmailSet.has(user.email.trim().toLowerCase())) {
      await sql`
        UPDATE users
        SET role = 'admin',
            updated_at = NOW()
        WHERE id = ${user.id}
      `;
      user.role = 'admin';
    }
  }

  c.set('user', user);
  await next();
};

export function requireRole(...roles: UserRole[]): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = c.get('user');
    if (user && isSuperAdminEmail(user.email)) {
      await next();
      return;
    }
    if (!user || !roles.includes(user.role)) {
      throw new HTTPException(403, { message: 'Bạn không có quyền truy cập chức năng này.' });
    }
    await next();
  };
}
