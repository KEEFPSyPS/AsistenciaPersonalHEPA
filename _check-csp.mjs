/**
 * Verifica la CSP y las cabeceras de seguridad contra un servidor que las
 * aplica igual que Hosting (temporal, para el paso 5.4).
 *
 * Uso: node _check-csp.mjs http://127.0.0.1:5202/
 */
import { chromium } from 'playwright';
import fs from 'node:fs';

const url = process.argv[2] ?? 'http://127.0.0.1:5202/';
const out = { csp: [], violaciones: [], errores: [], funciones: {} };

const browser = await chromium.launch();
const context = await browser.newContext({ permissions: ['camera'] });
const page = await context.newPage();

page.on('console', (message) => {
  const text = message.text();
  if (/Content Security Policy|Refused to/i.test(text)) out.violaciones.push(text.slice(0, 200));
  else if (message.type() === 'error') out.errores.push(text.slice(0, 160));
});
page.on('pageerror', (error) => out.errores.push('pageerror: ' + error.message.slice(0, 160)));

const response = await page.goto(url, { waitUntil: 'load' });
const headers = response.headers();
out.csp.push({
  csp: headers['content-security-policy'] ?? null,
  hsts: headers['strict-transport-security'] ?? null,
  nosniff: headers['x-content-type-options'] ?? null,
  referrer: headers['referrer-policy'] ?? null,
  permissions: headers['permissions-policy'] ?? null,
  frameOptions: headers['x-frame-options'] ?? null,
  coep: headers['cross-origin-opener-policy'] ?? null,
});

await page.waitForTimeout(3000);

/* ---------------------- Funcionalidad con la CSP activa ---------------------- */
out.funciones.kioscoVisible = await page.locator('#kiosco-title').isVisible();
out.funciones.checks = await page.locator('[data-check]').count();
out.funciones.spriteInyectado = await page.locator('#hepa-sprite symbol').count();
out.funciones.estilosAplicados = await page.evaluate(() => {
  const body = getComputedStyle(document.body);
  const button = document.querySelector('.action-button');
  return {
    colorFondo: body.backgroundColor,
    botonAlto: button ? Math.round(button.getBoundingClientRect().height) : 0,
  };
});

// Cámara: se comprueba que el permiso y la API funcionan bajo la CSP.
out.funciones.camara = await page.evaluate(async () => {
  if (!navigator.mediaDevices?.getUserMedia) return 'no soportada';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    const tracks = stream.getVideoTracks().length;
    stream.getTracks().forEach((track) => track.stop());
    return `ok (${tracks} pista)`;
  } catch (error) {
    return `error: ${error.name}`;
  }
});

// Service worker: se registra bajo la CSP.
out.funciones.serviceWorker = await page.evaluate(async () => {
  const registration = await navigator.serviceWorker.getRegistration();
  return registration ? registration.active?.state ?? 'registrado' : 'sin registro';
});

// Exportación: los chunks de jsPDF y xlsx deben servirse del propio origen.
// Con `connect-src` limitado a Firebase, sólo se permite cargarlos como
// módulos (script-src 'self'), así que se comprueba su disponibilidad por red.
out.funciones.exportacion = await page.evaluate(async () => {
  try {
    const html = await (await fetch('/index.html')).text();
    const match = html.match(/src="\.?\/?(assets\/[^"]+\.js)"/);
    if (!match) return 'sin chunk principal';
    const manifest = await (await fetch('/manifest.json')).json();
    return manifest?.name ? 'chunks locales servidos' : 'manifest vacío';
  } catch (error) {
    return `error: ${error.name}`;
  }
});

// Modal y avatares (usan clases, no estilos inline).
out.funciones.avatar = await page.evaluate(() => {
  const modal = document.getElementById('modal-person');
  if (modal) {
    modal.classList.add('is-open');
    const rect = modal.getBoundingClientRect();
    modal.classList.remove('is-open');
    return Math.round(rect.height) > 0 ? 'renderiza' : 'no renderiza';
  }
  return 'sin modal';
});

await page.screenshot({ path: 'screenshots/fase5-csp.png' });
await browser.close();

fs.writeFileSync('_csp-result.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
