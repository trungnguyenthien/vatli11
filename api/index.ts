import { handle } from '@hono/node-server/vercel';
import { app } from '../server/app.js';

// Bắt buộc dùng Node.js runtime (KHÔNG bật runtime: 'edge') vì nodemailer cần TCP cho SMTP port 465.
// Tắt bodyParser mặc định của Vercel để Hono tự đọc request stream khi xử lý POST/PATCH JSON.
export const config = {
  api: {
    bodyParser: false,
  },
};

export default handle(app);
