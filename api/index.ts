import { handle } from '@hono/node-server/vercel';
import { app } from '../server/app.js';

// Bắt buộc dùng Node.js runtime (KHÔNG bật runtime: 'edge') vì nodemailer cần TCP cho SMTP port 465.
export default handle(app);
