import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const files = new Set([
  'index.html', 'style.css', 'app.js', 'model.js', 'presets.js', 'i18n.js',
  'locales/en.js', 'locales/ja.js',
  'favicon.ico', 'assets/favicon.png', 'assets/apple-touch-icon.png', 'assets/og-image.jpg',
  'renderers/controller.js', 'renderers/gpu.js', 'renderers/cpu.js',
  'renderers/cpu-pixels.js', 'renderers/cpu-worker.js', 'renderers/errors.js',
  'tests/viewport-recorder.js',
]);
const types = {
  html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript',
  ico: 'image/x-icon', png: 'image/png', jpg: 'image/jpeg',
};
const trace = [];
const sessions = new Set();

function startServer(port, host, allowTests) {
  createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    response.setHeader('Cache-Control', 'no-store');
    if (url.pathname === '/__viewport-trace') {
      response.setHeader('Content-Type', 'application/json');
      if (request.method === 'POST') {
        try {
          let body = '';
          for await (const chunk of request) {
            body += chunk;
            if (body.length > 65536) throw new Error('Payload too large');
          }
          const batch = JSON.parse(body);
          if (!Array.isArray(batch) || batch.length > 200) throw new Error('Invalid batch');
          for (const event of batch) {
            if (!event || typeof event.session !== 'string') continue;
            trace.push(event);
            if (!sessions.has(event.session)) {
              sessions.add(event.session);
              console.log(`診断データの受信を開始: ${event.session}`);
            }
          }
          trace.splice(0, Math.max(0, trace.length - 5000));
          response.end('{"received":true}');
        } catch {
          response.writeHead(400).end('{"received":false}');
        }
      } else if (request.method === 'GET') response.end(JSON.stringify(trace));
      else response.writeHead(405).end();
      return;
    }
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (!files.has(file) && !(allowTests && /^tests\/[\w-]+\.browser\.js$/.test(file))) {
      response.writeHead(404).end();
      return;
    }
    try {
      let content = await readFile(new URL(file, root));
      if (file === 'index.html' && url.searchParams.has('debugViewport')) {
        content = content.toString().replace('</body>', '<script src="/tests/viewport-recorder.js"></script></body>');
      }
      response.setHeader('Content-Type', types[file.split('.').at(-1)]);
      response.end(content);
    } catch {
      response.writeHead(404).end();
    }
  }).listen(port, host, () => console.log(`プレビュー: http://${host === '0.0.0.0' ? '192.168.0.7' : host}:${port}/`));
}

console.log(`配信フォルダー: ${fileURLToPath(root)}`);
startServer(4173, '127.0.0.1', true);
startServer(4174, '0.0.0.0', false);
