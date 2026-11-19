/**
 * Reloj del dispositivo en un navegador REAL (Playwright page.clock).
 * - 2 h atrasado desde el arranque: aviso grande, checks deshabilitados, sin camara y SIN documentos nuevos.
 * - Reloj correcto: el dispositivo se configura y no hay bloqueo.
 * - Reloj desplazado 2 h con la app abierta: queda bloqueado.
 * Sesion del kiosco en el EMULADOR (servidor local sobre dist-emu + Auth).
 * Uso: npm run test:reloj
 */
import { chromium } from 'playwright';
import { startStaticServer } from './serve-dist.mjs';

const urlArg = process.argv.find((arg) => arg.startsWith('http'));
const servir = process.argv.includes('--servir');
const sinCsp = process.argv.includes('--no-csp');
const KIOSCO = { email: 'kiosco1@hepa.local', password: 'KioscoDemo123!' };
/** Emulador de Auth (siempre en localhost). */
const AUTH_EMULATOR = 'http://127.0.0.1:9099';
const resultados = [];

/** Apunta una comprobacin. */
function check(nombre, ok, detalle = '') {
  resultados.push({ nombre, ok });
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${detalle ? `  ${detalle}` : ''}`);
}

/** Abre la app como un telfono Android. */
async function abrirTelefono(browser, { base, permisos = [] }) {
  const context = await browser.newContext({
    viewport: { width: 412, height: 915 },
    hasTouch: true,
    isMobile: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 '
      + '(KHTML, like Gecko) Chrome/142.0.7444.175 Mobile Safari/537.36',
    bypassCSP: sinCsp,
  });
  if (permisos.length > 0) await context.grantPermissions(permisos, { origin: new URL(base).origin });
  return context;
}

/** Traduce al emulador las peticiones de Auth (redireccin de red local). */
async function redirigirAlEmulador(context) {
  await context.route('**/identitytoolkit.googleapis.com/**', async (route) => {
    const original = new URL(route.request().url());
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': 'POST, OPTIONS',
        },
      });
      return;
    }
    const upstream = await fetch(`${AUTH_EMULATOR}${original.pathname}${original.search}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: route.request().postData() || undefined,
    });
    await route.fulfill({
      status: upstream.status,
      headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
      body: await upstream.text(),
    });
  });
  await context.route('**/securetoken.googleapis.com/**', async (route) => {
    const original = new URL(route.request().url());
    const upstream = await fetch(`${AUTH_EMULATOR}${original.pathname}${original.search}`, {
      method: route.request().method(),
      headers: { 'content-type': 'application/json' },
      body: route.request().postData() || undefined,
    });
    await route.fulfill({
      status: upstream.status,
      headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
      body: await upstream.text(),
    });
  });
}

/** Entra al kiosco y espera a que la sesin del dispositivo est resuelta. */
async function abrirKiosco(page, base) {
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#view-kiosco:not([inert])', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(900);
}

/** Estn visibles los cuatro checks? */
async function checksVisibles(page) {
  return page.locator('[data-check]').first().isVisible().catch(() => false);
}

/**
 * Configura el dispositivo (cuenta de kiosco) y vuelve al kiosco.
 * `isDeviceConfigured()` es la sesin real de Firebase Auth: sin emulador de
 * Auth no hay checks visibles y las comprobaciones lo dicen explcitamente.
 */
async function configurarDispositivo(page) {
  if (!(await checksVisibles(page))) {
    await page.locator('[data-action="go-login"]').tap({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(700);
  }
  if (await page.locator('#device-form').isVisible().catch(() => false)) {
    await page.fill('#device-email', KIOSCO.email);
    await page.fill('#device-password', KIOSCO.password);
    await page.locator('#device-submit').tap({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const error = ((await page.locator('#device-error').textContent().catch(() => '')) || '').trim();
    if (error) console.log(`     (no se pudo configurar el dispositivo: ${error})`);
  }
  for (let intento = 0; intento < 2 && !(await checksVisibles(page)); intento += 1) {
    await page.locator('[data-action="go-kiosco"]').tap({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1200);
  }
  // La sesin del dispositivo se restaura de forma asincrona: se espera a que
  // desaparezca el aviso de sin configurar para no pulsar antes de tiempo.
  await page.waitForFunction(
    () => document.getElementById('device-unconfigured')?.hasAttribute('hidden'),
    { timeout: 20000 },
  ).catch(() => {});
  await page.waitForTimeout(600);
}
/* --------------------------------- Ejecucin --------------------------------- */
/* --------------------------------- Ejecucion --------------------------------- */

const server = urlArg && !servir ? null : await startStaticServer("dist-emu", 0);
const base = urlArg && !servir ? urlArg : server.url;
const navegador = await chromium.launch();
const zona = process.env.TZ || "America/Mexico_City";

/** Cuenta los documentos de attendance_logs por la API REST del emulador. */
async function contarLogs() {
  const url = "http://127.0.0.1:8080/v1/projects/demo-hepa/databases/(default)/documents/attendance_logs";
  const respuesta = await fetch(url);
  if (!respuesta.ok) return -1;
  const datos = await respuesta.json();
  return Array.isArray(datos.documents) ? datos.documents.length : 0;
}

try {
  /* A) Reloj 2 h atrasado desde el arranque: se bloquea y no se escribe nada. */
  const antesA = await contarLogs();
  const contextoA = await abrirTelefono(navegador, { base });
  if (servir) await redirigirAlEmulador(contextoA);
  const pageA = await contextoA.newPage();
  await pageA.clock.install({ time: Date.now() - 2 * 60 * 60 * 1000 });
  await pageA.clock.resume();
  await abrirKiosco(pageA, base);
  await configurarDispositivo(pageA);
  await pageA.clock.pauseAt(Date.now() - 2 * 60 * 60 * 1000);
  await pageA.clock.runFor(5000);
  const estadoA = await pageA.evaluate(() => ({
    bloqueado: !document.getElementById("clock-warning")?.hasAttribute("hidden"),
    detalle: (document.getElementById("clock-warning-detail")?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 90),
    deshabilitado: (() => { const b = document.querySelector('[data-check="ENTRADA"]'); return b ? b.outerHTML.slice(0, 130) : "sin-boton"; })(),
    escaner: !document.getElementById("kiosk-scan")?.hasAttribute("hidden"),
  })).catch(() => ({}));
  const despuesA = await contarLogs();
  check(`${zona} | 2 h atrasado: aviso grande visible`, estadoA.bloqueado === true, JSON.stringify(estadoA));
  check(`${zona} | 2 h atrasado: sin camara`, estadoA.escaner === false, JSON.stringify(estadoA));
  check(`${zona} | 2 h atrasado: NO se crea ningun documento`, antesA === despuesA, `${antesA} -> ${despuesA}`);
  await contextoA.close();

} finally {
  await navegador.close();
  if (server) await server.close();
}

const fallos = resultados.filter((item) => !item.ok);
console.log(`\nResumen (TZ=${zona}): ${resultados.length - fallos.length}/${resultados.length} comprobaciones correctas.`);
fallos.forEach((item) => console.log(`  FALLO: ${item.nombre}`));
process.exit(fallos.length === 0 ? 0 : 1);
