import 'dotenv/config';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { app as apiApp } from './app.js';
import { config } from './config.js';

const devApp = new Hono();

devApp.route('/', apiApp);
devApp.get('/manage', serveStatic({ path: './public/manage.html' }));
devApp.get('/manage/*', serveStatic({ path: './public/manage.html' }));
devApp.get('/join/*', serveStatic({ path: './public/join.html' }));
devApp.use('/*', serveStatic({ root: './public' }));
devApp.get('/', serveStatic({ path: './public/index.html' }));

serve({
  fetch: devApp.fetch,
  port: config.PORT,
}, (info) => {
  console.log(`VatLi11 dev server running at http://localhost:${info.port}`);
});
