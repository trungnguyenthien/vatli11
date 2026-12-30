import nodemailer from 'nodemailer';
import { config } from './config.js';
import { sql } from './db.js';
import {
  SMTP_FLOW_CONTROL_KEY,
  SMTP_FLOW_CONTROL_VALUE,
  isQStashPublishConfigured,
  publishToQStash,
} from './qstash.js';

export type EmailType =
  | 'student_result'
  | 'student_approved'
  | 'student_revision'
  | 'teacher_digest';

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
  emailType: EmailType;
  refId?: string | null;
}

const transporter = nodemailer.createTransport({
  pool: true,
  maxConnections: 1,
  maxMessages: 100,
  rateDelta: 2000,
  rateLimit: 1,
  host: config.SMTP_HOST,
  port: config.SMTP_PORT,
  secure: config.SMTP_PORT === 465,
  auth: {
    user: config.SMTP_USER,
    pass: config.SMTP_APP_PASSWORD,
  },
  connectionTimeout: 10000,
  socketTimeout: 10000,
});

export async function sendEmail(input: SendEmailInput): Promise<boolean> {
  const fallbackText =
    input.text ?? 'Vui lòng mở email bằng trình duyệt hỗ trợ HTML.';
  const refId = input.refId ?? null;

  let status: 'sent' | 'failed' = 'sent';
  let providerMessageId: string | null = null;
  let errorMessage: string | null = null;

  try {
    // Bắt buộc await gửi xong trước khi trả response trên Vercel Serverless
    const info = await transporter.sendMail({
      from: config.MAIL_FROM,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: fallbackText,
    });
    providerMessageId = info.messageId ?? null;
  } catch (err) {
    status = 'failed';
    const raw = err instanceof Error ? err.message : String(err);
    errorMessage = raw.slice(0, 500);
  }

  try {
    await sql`
      INSERT INTO email_logs (recipient_email, email_type, ref_id, status, provider_message_id, error_message)
      VALUES (${input.to}, ${input.emailType}, ${refId}, ${status}, ${providerMessageId}, ${errorMessage})
    `;
  } catch {
    // Không ném lỗi ghi log làm gián đoạn luồng nộp bài / duyệt lớp
  }

  return status === 'sent';
}

export interface EnqueueEmailOptions {
  deduplicationId?: string;
  delaySec?: number;
}

export async function enqueueEmail(
  input: SendEmailInput,
  opts?: EnqueueEmailOptions,
): Promise<{ queued: boolean; sent: boolean; messageId?: string | null }> {
  if (isQStashPublishConfigured()) {
    const pub = await publishToQStash({
      path: '/api/cron/send-email',
      body: input,
      flowControlKey: SMTP_FLOW_CONTROL_KEY,
      flowControlValue: SMTP_FLOW_CONTROL_VALUE,
      retries: 3,
      delaySec: opts?.delaySec,
      deduplicationId: opts?.deduplicationId,
    });
    if (pub.ok) {
      return { queued: true, sent: false, messageId: pub.messageId };
    }
    // Fallback gửi trực tiếp nếu QStash tạm lỗi kết nối
  }

  const sent = await sendEmail(input);
  return { queued: false, sent };
}
