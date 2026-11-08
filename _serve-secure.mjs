/**
 * Servidor de prueba que aplica las MISMAS cabeceras de seguridad de
 * firebase.json, para verificar la CSP sin desplegar.
 *
 * Uso: node _serve-secure.mjs 5202
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const port = Number(process.argv[2] ?? 5202);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const config = JSON.parse(fs.readFileSync('firebase.json', 'utf8'));

/** Cabeceras globales tomadas de firebase.json. */
const GLOBAL_HEADERS = {};
const globalBlock = config.hosting.headers.find((item) => item.source === '**');
(globalBlock?.headers ?? []).forEach((header) => {
  GLOBAL_HEADERS[header.key] = header.value;
});

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let filePath = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(ROOT, 'index.html');
  }
  res.writeHead(200, {
    ...GLOBAL_HEADERS,
    'Content-Type': TYPES[path.extname(filePath)] ?? 'application/octet-stream',
    'Service-Worker-Allowed': '/',
  });
  fs.createReadStream(filePath).pipe(res);
}).listen(port, '127.0.0.1', () => {
  console.log(`servidor con CSP en http://127.0.0.1:${port}`);
});
