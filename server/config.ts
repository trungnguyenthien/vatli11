import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL là bắt buộc'),
  GOOGLE_CLIENT_ID: z.string().min(1, 'GOOGLE_CLIENT_ID là bắt buộc'),
  SMTP_USER: z.string().email('SMTP_USER phải là địa chỉ email hợp lệ'),
  SMTP_APP_PASSWORD: z.string().min(1, 'SMTP_APP_PASSWORD là bắt buộc'),
  SMTP_HOST: z.string().min(1).default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  MAIL_FROM: z.string().min(1, 'MAIL_FROM là bắt buộc'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET phải có ít nhất 32 ký tự'),
  CRON_SECRET: z.string().min(16, 'CRON_SECRET phải có ít nhất 16 ký tự'),
  ADMIN_EMAILS: z.string().default(''),
  APP_BASE_URL: z.string().min(1).default('http://localhost:3000'),
  QSTASH_URL: z.string().trim().default('https://qstash.upstash.io'),
  QSTASH_TOKEN: z.string().trim().default(''),
  NODE_ENV: z.string().default('production'),
  PORT: z.coerce.number().int().positive().default(3000),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  throw new Error(`Biến môi trường không hợp lệ:\n${details}`);
}

export const config = parsed.data;

export const isProd = config.NODE_ENV === 'production';

// Tạm thời hardcode super-admin trong source (full quyền, tự động khôi phục quyền)
export const SUPER_ADMIN_EMAILS = ['ngthientrung@gmail.com'] as const;
export const superAdminEmailSet = new Set<string>(SUPER_ADMIN_EMAILS);

export function isSuperAdminEmail(email: string | null | undefined): boolean {
  return Boolean(email && superAdminEmailSet.has(email.trim().toLowerCase()));
}

export const adminEmailSet = new Set([
  ...config.ADMIN_EMAILS.split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
  ...SUPER_ADMIN_EMAILS,
]);
