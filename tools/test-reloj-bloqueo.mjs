/**
 * Reloj del dispositivo en un navegador REAL (Playwright `page.clock`).
 *
 * Comprueba, con la app real servida desde `dist-emu` y la sesión de kiosco en
 * el EMULADOR:
 *  A) Reloj 2 h ATRASADO desde el arranque: aviso grande, sin cámara y, con
 *     recuentos VÁLIDOS antes y después, ningún documento nuevo y la cola local
 *     vacía.
 *  B) Reloj desplazado 2 h CON la app ya abierta (recarga): queda bloqueado y
 *     tampoco se crea ningún documento.
 *
 * El recuento usa el Admin SDK contra el emulador y solo funciona con la
 * salvaguarda de los scripts de producción: `FIRESTORE_EMULATOR_HOST` definida
 * y proyecto que empiece por `demo-`. Si no se cumple, ABORTA antes de importar
 * o inicializar nada. Sin credenciales reales y sin red externa.
 *
 * Uso: npm run test:reloj (emuladores + semillas + build emu + esta prueba).
 */
import { chromium } from 'playwright';
import { startStaticServer } from './serve-dist.mjs';

const urlArg = process.argv.find((arg) => arg.startsWith('http'));
const servir = process.argv.includes('--servir');
const sinCsp = process.argv.includes('--no-csp');
const KIOSCO = { email: 'kiosco1@hepa.local', password: 'KioscoDemo123!' };
const AUTH_EMULATOR = 'http://127.0.0.1:9099';
const PROYECTO_EMULADOR = 'demo-hepa';
const resultados = [];

/* ------------------- Salvaguarda del emulador (antes de nada) ------------------- */

const hostEmulador = String(process.env.FIRESTORE_EMULATOR_HOST ?? '').trim();
if (!hostEmulador || !PROYECTO_EMULADOR.startsWith('demo-')) {
  console.error('\n⛔ Esta prueba solo se ejecuta contra el EMULADOR.\n');
  console.error('   Falta FIRESTORE_EMULATOR_HOST (lo define `firebase emulators:exec`)');
  console.error('   o el proyecto no empieza por "demo-". No se inicia nada.');
  process.exit(2);
}

/* ----------------------------- Utilidades ---------------------------------- */

/** Apunta una comprobación. */
function check(nombre, ok, detalle = '') {
  resultados.push({ nombre, ok });
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${detalle ? ` - ${detalle}` : ''}`);
}

/**
 * Cuenta los documentos de `attendance_logs` con el Admin SDK contra el
 * emulador (la app entra como kiosco y las reglas no le permiten listar:
 * `firestore.rules` -> `allow list: if isStaff()`).
 *
 * La salvaguarda ya se comprobó arriba. LANZA si no puede contar, de modo que
 * la prueba FALLA en lugar de dar por bueno un valor inventado.
 *
 * @returns {Promise<number>} total de documentos
 */
async function contarLogs() {
  const { initializeApp } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = initializeApp({ projectId: PROYECTO_EMULADOR }, `conteo-${Date.now()}`);
  try {
    const instantanea = await getFirestore(app).collection('attendance_logs').get();
    const total = instantanea.size;
    if (!Number.isInteger(total) || total < 0) throw new Error(`Recuento no valido: ${total}`);
    return total;
  } finally {
    // La app temporal se borra: no queda ninguna credencial ni cliente vivo.
    await (app.delete?.() ?? Promise.resolve()).catch(() => {});
  }
}

/** Abre la app como un teléfono Android con cámara falsa. */
async function abrirTelefono(browser) {
  return browser.newContext({
    viewport: { width: 412, height: 915 },
    hasTouch: true,
    isMobile: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 '
      + '(KHTML, like Gecko) Chrome/142.0.7444.175 Mobile Safari/537.36',
    bypassCSP: sinCsp,
    permissions: ['camera'],
  });
}

/** Traduce al emulador las peticiones de Auth (red local). */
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
}

/** Entra al kiosco y espera a que la sesión del dispositivo esté resuelta. */
async function abrirKiosco(page, base) {
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#view-kiosco:not([inert])', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(900);
}

/** ¿Están visibles los cuatro checks? */
async function checksVisibles(page) {
  return page.locator('[data-check]').first().isVisible().catch(() => false);
}

/**
 * Configura el dispositivo con la cuenta de kiosco y vuelve al kiosco.
 * Se espera a que el aviso de «sin configurar» desaparezca (la sesión de
 * Firebase se restaura de forma asíncrona).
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
  await page.waitForFunction(
    () => document.getElementById('device-unconfigured')?.hasAttribute('hidden'),
    { timeout: 20000 },
  ).catch(() => {});
  await page.waitForTimeout(500);
}

/** Lee el estado visible del kiosco (aviso de hora, cara actual). */
async function estadoKiosco(page) {
  return page.evaluate(() => ({
    bloqueado: !document.getElementById('clock-warning')?.hasAttribute('hidden'),
    detalle: (document.getElementById('clock-warning-detail')?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90),
    escaner: !document.getElementById('kiosk-scan')?.hasAttribute('hidden'),
  })).catch(() => ({}));
}

/** Entradas de la cola local del dispositivo. */
async function entradasEnCola(page) {
  return page.evaluate(() => {
    try {
      const bruto = localStorage.getItem('hepa.pendingLogs');
      const entradas = bruto ? JSON.parse(bruto) : [];
      return Array.isArray(entradas) ? entradas.length : -1;
    } catch {
      return -1;
    }
  }).catch(() => -1);
}

/**
 * Arranca con el reloj SIMULADO desplazado y deja la app lista.
 * `page.clock` se instala ANTES de cargar (la app arranca con el reloj mal) y
 * se reanuda mientras se configura el dispositivo, porque la sesión y la
 * medición de hora son asíncronas de verdad.
 */
async function abrirConReloj(page, base, desplazamientoMs) {
  await page.clock.install({ time: Date.now() + desplazamientoMs });
  await page.clock.resume();
  await abrirKiosco(page, base);
  await configurarDispositivo(page);
  await page.clock.pauseAt(Date.now() + desplazamientoMs);
  await page.clock.runFor(5000);
}

/* --------------------------------- Ejecución --------------------------------- */

const server = urlArg && !servir ? null : await startStaticServer('dist-emu', 0);
const base = urlArg && !servir ? urlArg : server.url;
const navegador = await chromium.launch();
const zona = process.env.TZ || 'America/Mexico_City';

try {
  /* A) Reloj 2 h atrasado desde el arranque: se bloquea y no se escribe nada. */
  const antesA = await contarLogs();
  const contextoA = await abrirTelefono(navegador);
  if (servir || !urlArg) await redirigirAlEmulador(contextoA);
  const pageA = await contextoA.newPage();
  await abrirConReloj(pageA, base, -2 * 60 * 60 * 1000);
  const estadoA = await estadoKiosco(pageA);
  const despuesA = await contarLogs();
  const colaA = await entradasEnCola(pageA);
  console.log(`     [A] recuento ${antesA} -> ${despuesA} · cola local=${colaA}`);
  check(`${zona} | 2 h atrasado: aviso grande visible`, estadoA.bloqueado === true, JSON.stringify(estadoA));
  check(`${zona} | 2 h atrasado: no abre el escaner`, estadoA.escaner === false, JSON.stringify(estadoA));
  check(`${zona} | 2 h atrasado: NO se crea ningun documento`,
    Number.isInteger(antesA) && Number.isInteger(despuesA) && antesA === despuesA,
    `${antesA} -> ${despuesA}`);
  check(`${zona} | 2 h atrasado: la cola local queda vacia`, colaA === 0, `entradas=${colaA}`);
  await contextoA.close();

  /* B) Reloj desplazado 2 h CON la app ya abierta (recarga). */
  const contextoB = await abrirTelefono(navegador);
  if (servir || !urlArg) await redirigirAlEmulador(contextoB);
  const pageB = await contextoB.newPage();
  await abrirKiosco(pageB, base);
  await configurarDispositivo(pageB);
  const antesB = await contarLogs();
  // El usuario retrasa 2 h el reloj del dispositivo y la app se recarga: es lo
  // que ocurre cuando se cambia la hora del sistema con la app abierta.
  await pageB.clock.install({ time: Date.now() - 2 * 60 * 60 * 1000 });
  await pageB.clock.resume();
  await pageB.reload({ waitUntil: 'domcontentloaded' });
  await abrirKiosco(pageB, base);
  await configurarDispositivo(pageB);
  await pageB.clock.pauseAt(Date.now() - 2 * 60 * 60 * 1000);
  await pageB.clock.runFor(5000);
  const estadoB = await estadoKiosco(pageB);
  const despuesB = await contarLogs();
  const colaB = await entradasEnCola(pageB);
  console.log(`     [B] recuento ${antesB} -> ${despuesB} · cola local=${colaB}`);
  check(`${zona} | reloj cambiado con la app abierta: queda bloqueado`, estadoB.bloqueado === true, JSON.stringify(estadoB));
  check(`${zona} | reloj cambiado: NO se crea ningun documento`,
    Number.isInteger(antesB) && Number.isInteger(despuesB) && antesB === despuesB,
    `${antesB} -> ${despuesB}`);
  check(`${zona} | reloj cambiado: la cola local queda vacia`, colaB === 0, `entradas=${colaB}`);
  await contextoB.close();
} finally {
  await navegador.close();
  if (server) await server.close();
}

const fallos = resultados.filter((item) => !item.ok);
console.log(`\nResumen (TZ=${zona}): ${resultados.length - fallos.length}/${resultados.length} comprobaciones correctas.`);
fallos.forEach((item) => console.log(`  FALLO: ${item.nombre}`));
process.exit(fallos.length === 0 ? 0 : 1);
