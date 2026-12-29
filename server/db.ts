import { neon } from '@neondatabase/serverless';
import { config } from './config.js';

export const sql = neon(config.DATABASE_URL);

let classArchivedEnsurePromise: Promise<void> | null = null;

export async function ensureClassArchivedColumn(): Promise<void> {
  if (!classArchivedEnsurePromise) {
    classArchivedEnsurePromise = (async () => {
      try {
        await sql`ALTER TABLE classes ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ`;
      } catch {
        // Nếu user DB chưa có quyền ALTER thì bỏ qua để migration 003 xử lý
      }
    })();
  }
  await classArchivedEnsurePromise;
}
