/**
 * Servidor estático mínimo para las pruebas de navegador.
 *
 * Sirve una carpeta (por defecto `dist-emu`) en 127.0.0.1 con los mismos
 * tipos MIME que usa Firebase Hosting y aplica una CSP equivalente a la de
 * `firebase.json`, para que una violación de CSP aparezca en las pruebas en
 * lugar de pasar desapercibida.
 *
 * Uso:
 *   import { startStaticServer } from './serve-dist.mjs';
 *   const server = await startStaticServer('dist-emu', 5203);
 *   // … server.url, server.close()
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

/** Cabeceras de seguridad equivalentes a firebase.json. */
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firebaseappcheck.googleapis.com; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * Arranca el servidor.
 * @param {string} root carpeta a servir
 * @param {number} [port] puerto (0 = cualquiera libre)
 * @returns {Promise<{url: string, port: number, close: () => Promise<void>}>}
 */
export async function startStaticServer(root = 'dist-emu', port = 0) {
  const baseDir = path.resolve(root);
  const server = http.createServer((request, response) => {
    const urlPath = decodeURIComponent((request.url ?? '/').split('?')[0]);
    let filePath = path.join(baseDir, urlPath === '/' ? 'index.html' : urlPath);
    // SPA: cualquier ruta sin archivo cae en index.html (como en Hosting).
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(baseDir, 'index.html');
    }
    if (!filePath.startsWith(baseDir)) {
      response.writeHead(403).end('Forbidden');
      return;
    }
    const body = fs.readFileSync(filePath);
    response.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath)] ?? 'application/octet-stream',
      // Sin caché: cada prueba de navegador debe ejecutar el build ACTUAL
      // (con caché, el navegador podía seguir sirviendo el bundle anterior).
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
    });
    response.end(body);
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const actualPort = server.address().port;
  return {
    url: `http://127.0.0.1:${actualPort}/`,
    port: actualPort,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
