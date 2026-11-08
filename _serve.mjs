/**
 * Servidor HTTP mínimo para medir el build de producción en local.
 *
 * Sirve `dist/` con las MISMAS cabeceras que `firebase.json` aplica en
 * Hosting (CSP, HSTS, etc.) para que Lighthouse y las pruebas de navegador
 * reflejen producción. No se ejecuta en el despliegue: Firebase Hosting hace
 * ese trabajo.
 *
 * Uso: node _serve.mjs [puerto]   (por defecto 5201)
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';

const port = Number(process.argv[2] ?? 5201);
/** Carpeta a servir: `dist` (producción) o `dist-emu` (con emuladores). */
const folder = process.argv[3] ?? 'dist';
const root = path.resolve(folder);
/** `dist-emu` habla con los emuladores: la CSP debe permitir sus orígenes. */
const isEmuMode = folder.includes('emu');

/** Cabeceras de seguridad equivalentes a las de firebase.json. */
function securityHeaders(filePath) {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=()',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  };
  if (filePath.endsWith('index.html')) {
    // En el build con emuladores se añaden los orígenes locales de Auth y
    // Firestore; en producción la CSP es la de `firebase.json` sin excepciones.
    const emulatorOrigins = isEmuMode
      ? ' http://127.0.0.1:8080 http://127.0.0.1:9099 ws://127.0.0.1:8080'
      : '';
    headers['Content-Security-Policy'] = [
      "default-src 'self'",
      "script-src 'self' https://www.google.com https://www.gstatic.com",
      "style-src 'self'",
      `img-src 'self' data: blob:${isEmuMode ? ' https://www.google.com' : ''}`,
      "font-src 'self' data:",
      `connect-src 'self' https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firebaseappcheck.googleapis.com https://www.google.com${emulatorOrigins}`,
      "frame-src https://www.google.com https://asistenciabecarioshepa.firebaseapp.com",
      "media-src 'self' blob:",
      "worker-src 'self' blob:",
      "manifest-src 'self'",
      "base-uri 'none'",
      "form-action 'none'",
      "object-src 'none'",
      "frame-ancestors 'none'",
    ].join('; ');
  }
  return headers;
}

/** Tipo de contenido por extensión. */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const server = http.createServer((request, response) => {
  const urlPath = decodeURIComponent((request.url ?? '/').split('?')[0]);
  let filePath = path.join(root, urlPath === '/' ? 'index.html' : urlPath);

  // SPA: cualquier ruta desconocida devuelve index.html.
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(root, 'index.html');
  }

  // Nunca se sale de dist/ (protección contra path traversal).
  if (!filePath.startsWith(root)) {
    response.writeHead(403).end('Prohibido');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const isHashed = /assets[\\/].+-[A-Za-z0-9_-]{8}\.(js|css)$/.test(filePath);
  const compressible = ['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.webmanifest'].includes(ext);
  const acceptsGzip = String(request.headers['accept-encoding'] ?? '').includes('gzip');
  const headers = {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    // Los assets con hash se cachean un año; el resto, sin caché.
    'Cache-Control': isHashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...securityHeaders(filePath),
  };

  // Firebase Hosting comprime automáticamente; el servidor local lo replica
  // para que Lighthouse mida el mismo escenario que producción.
  if (compressible && acceptsGzip) {
    const raw = fs.readFileSync(filePath);
    const compressed = zlib.gzipSync(raw);
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = compressed.length;
    headers.Vary = 'Accept-Encoding';
    response.writeHead(200, headers);
    response.end(compressed);
    return;
  }

  response.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(response);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Sirviendo dist/ en http://127.0.0.1:${port}/ con cabeceras de producción`);
});
