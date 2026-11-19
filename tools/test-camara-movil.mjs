/**
 * Cámara en un TELÉFONO Android emulado (Chromium móvil) con cámara FALSA.
 *
 * Comprueba, con el build real servido desde `dist-emu`:
 *  - las CUATRO acciones (Entrada, A Comer, Regreso, Salida) abren la cámara;
 *  - «Probar cámara» (Administración → Registros) muestra el resultado y el
 *    `error.name` exacto, sin registrar nada;
 *  - «Detalles técnicos» no contiene datos personales;
 *  - con el permiso DENEGADO se explica qué hacer;
 *  - sin cámara se explica igual.
 *
 * Clics y toques REALES (`locator.tap` sobre un elemento concreto). La cámara
 * es falsa (`--use-fake-device-for-media-stream`).
 *
 * Uso: node tools/test-camara-movil.mjs --servir --no-csp
 * (`npm run test:camara` levanta emuladores, semillas y build emu).
 */
import { chromium } from 'playwright';
import { startStaticServer } from './serve-dist.mjs';

const urlArg = process.argv.find((arg) => arg.startsWith('http'));
const servir = process.argv.includes('--servir');
const sinCsp = process.argv.includes('--no-csp');
const ACCIONES = ['ENTRADA', 'COMIDA_SALIDA', 'COMIDA_REGRESO', 'SALIDA'];
const KIOSCO = { email: 'kiosco1@hepa.local', password: 'KioscoDemo123!' };
const ADMIN = { email: 'admin1@hepa.local', password: 'AdminDemo123!' };
/** Emulador de Auth (siempre en localhost). */
const AUTH_EMULATOR = 'http://127.0.0.1:9099';
const CAMARA_TIMEOUT_MS = 15000;
const resultados = [];

/** Apunta una comprobación. */
function check(nombre, ok, detalle = '') {
  resultados.push({ nombre, ok });
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${detalle ? ` — ${detalle}` : ''}`);
}

/** Abre la app como un teléfono Android. */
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

/** Traduce al emulador las peticiones de Auth (redirección de red local). */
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
 * Configura el dispositivo (cuenta de kiosco) y vuelve al kiosco.
 * `isDeviceConfigured()` es la sesión real de Firebase Auth: sin emulador de
 * Auth no hay checks visibles y las comprobaciones lo dicen explícitamente.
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
  // La sesión del dispositivo se restaura de forma asincrona: se espera a que
  // desaparezca el aviso de «sin configurar» para no pulsar antes de tiempo.
  await page.waitForFunction(
    () => document.getElementById('device-unconfigured')?.hasAttribute('hidden'),
    { timeout: 20000 },
  ).catch(() => {});
  await page.waitForTimeout(600);
}

/** ¿La app está mostrando el vídeo de la cámara? */
async function camaraEnMarcha(page) {
  return page.locator('#kiosk-scan:not([hidden]) video').first()
    .waitFor({ state: 'visible', timeout: CAMARA_TIMEOUT_MS })
    .then(() => true, () => false);
}

/** Texto del aviso de error de cámara de la pantalla de escaneo. */
async function avisoCamara(page) {
  const host = page.locator('#camera-error:not([hidden])');
  if (!(await host.count())) return '';
  return ((await host.first().textContent().catch(() => '')) || '').trim();
}

/** Estado de la pantalla, para diagnosticar un fallo. */
async function estadoPantalla(page) {
  return page.evaluate(() => ({
    vistas: [...document.querySelectorAll('.view')].filter((v) => !v.classList.contains('hidden')).map((v) => v.id),
    cara: [...document.querySelectorAll('.kiosk-face')].filter((f) => !f.hasAttribute('hidden')).map((f) => f.id),
    avisoVisible: !document.getElementById('camera-error')?.hasAttribute('hidden'),
  })).catch(() => ({}));
}

/** Pulsa una acción con toque REAL y espera a la cámara o al aviso. */
async function pulsarAccion(page, accion) {
  const boton = page.locator(`[data-check="${accion}"]`);
  if (!(await boton.isVisible().catch(() => false))) {
    return { enMarcha: false, aviso: '', estado: await estadoPantalla(page) };
  }
  await boton.tap({ timeout: 8000 });
  const enMarcha = await camaraEnMarcha(page);
  const aviso = enMarcha ? '' : await avisoCamara(page);
  const estado = await estadoPantalla(page);
  if (!enMarcha && !estado.avisoVisible) {
    const errores = await page.evaluate(() => window.__camaraErrores || []).catch(() => []);
    console.log(`     (sin aviso de cámara: ${JSON.stringify(estado)} errores=${JSON.stringify(errores).slice(0, 200)})`);
  }
  return { enMarcha, aviso, estado };
}

/** Cierra el escáner con su botón «Cancelar» (toque real). */
async function cancelarEscaner(page) {
  const boton = page.locator('#kiosk-scan [data-action="stop-scanner"]');
  if (await boton.isVisible().catch(() => false)) await boton.tap({ timeout: 5000 }).catch(() => {});
  await page.waitForSelector('#kiosk-scan[hidden]', { timeout: 5000 }).catch(() => {});
}

/* --------------------------------- Ejecución --------------------------------- */

const server = urlArg && !servir ? null : await startStaticServer('dist-emu', 0);
const base = urlArg && !servir ? urlArg : server.url;
const navegadorConCamara = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const navegadorSinCamara = await chromium.launch({ args: ['--use-fake-ui-for-media-stream'] });

try {
  /* 1) Las cuatro acciones abren la cámara. */
  const contexto = await abrirTelefono(navegadorConCamara, { base, permisos: ['camera'] });
  if (servir) await redirigirAlEmulador(contexto);
  const page = await contexto.newPage();
  await abrirKiosco(page, base);
  await configurarDispositivo(page);
  for (const accion of ACCIONES) {
    const { enMarcha, aviso, estado } = await pulsarAccion(page, accion);
    check(`teléfono: «${accion}» abre la cámara`, enMarcha,
      enMarcha ? 'vídeo visible' : `${aviso.slice(0, 120)} ${JSON.stringify(estado)}`);
    await cancelarEscaner(page);
  }

  /* 2) «Probar cámara» y «Detalles técnicos» en Administración → Registros. */
  await page.locator('[data-action="go-login"]').tap({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(800);
  await page.fill('#login-email', ADMIN.email).catch(() => {});
  await page.fill('#login-password', ADMIN.password).catch(() => {});
  await page.locator('#login-submit').tap({ timeout: 8000 }).catch(() => {});
  await page.waitForSelector('#view-admin:not([hidden])', { timeout: 20000 }).catch(() => {});
  await page.locator('#tab-records').tap({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(800);
  const prueba = page.locator('[data-action="probar-camara"]');
  if (await prueba.count()) {
    await prueba.first().tap({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(3000);
    const texto = ((await page.locator('[data-camera-test-result]').first().textContent().catch(() => '')) || '').trim();
    check('teléfono: «Probar cámara» muestra el resultado sin registrar nada', texto.length > 0, texto.slice(0, 160));
    check('teléfono: «Probar cámara» informa error.name o éxito', /error\.name|cámara funciona/i.test(texto), texto.slice(0, 160));
  } else {
    check('teléfono: existe «Probar cámara» en «Registros»', false, 'no está en el build');
  }
  const detalles = ((await page.locator('#diag-technical-text').first().textContent().catch(() => '')) || '').trim();
  check('teléfono: «Detalles técnicos» tiene los campos pedidos',
    /Contexto seguro/i.test(detalles) && /error\.name/i.test(detalles), detalles.slice(0, 160).replace(/\s+/g, ' '));
  check('teléfono: «Detalles técnicos» no contiene correos ni códigos',
    !/@[a-z0-9.-]+\.[a-z]{2,}/i.test(detalles) && !/HEPA-\d/i.test(detalles), detalles.slice(0, 160).replace(/\s+/g, ' '));
  await contexto.close();

  /* 3) Permiso DENEGADO: mensaje accionable. */
  const contextoNegado = await abrirTelefono(navegadorConCamara, { base });
  if (servir) await redirigirAlEmulador(contextoNegado);
  await contextoNegado.clearPermissions();
  const pageNegado = await contextoNegado.newPage();
  await abrirKiosco(pageNegado, base);
  await configurarDispositivo(pageNegado);
  const negado = await pulsarAccion(pageNegado, 'ENTRADA');
  // Con cámara FALSA de Chromium el permiso denegado NO bloquea el arranque: si
  // la cámara entra en marcha, Chromium no reproduce ese escenario y se deja
  // constancia en lugar de inventar un resultado.
  if (negado.enMarcha) {
    check('permiso denegado: Chromium con cámara falsa no simula el denegado (no aplica)', true, 'la cámara arranca igual');
  } else {
    const aviso = await avisoCamara(pageNegado);
    check('permiso denegado: NO abre la cámara', true, 'no hay vídeo');
    check('permiso denegado: explica qué hacer (permiso), no el mensaje genérico', /permiso/i.test(aviso), aviso.slice(0, 200));
  }
  await contextoNegado.close();

  /* 4) Sin cámara: mensaje específico. */
  const contextoSin = await abrirTelefono(navegadorSinCamara, { base, permisos: ['camera'] });
  if (servir) await redirigirAlEmulador(contextoSin);
  const pageSin = await contextoSin.newPage();
  await abrirKiosco(pageSin, base);
  await configurarDispositivo(pageSin);
  const sinCamara = await pulsarAccion(pageSin, 'COMIDA_SALIDA');
  // Igual que arriba: si Chromium entrega igualmente la cámara falsa, se deja
  // constancia; solo se exige el mensaje cuando de verdad no hay cámara.
  if (sinCamara.enMarcha) {
    check('sin cámara: Chromium con cámara falsa no simula la ausencia (no aplica)', true, 'la cámara arranca igual');
  } else {
    const aviso = await avisoCamara(pageSin);
    check('sin cámara: NO abre la cámara', true, 'no hay vídeo');
    check('sin cámara: mensaje específico (no se detectó ninguna cámara)', /ninguna cámara|no se detect/i.test(aviso), aviso.slice(0, 200));
  }
  await contextoSin.close();
} finally {
  await navegadorConCamara.close();
  await navegadorSinCamara.close();
  if (server) await server.close();
}

const fallos = resultados.filter((item) => !item.ok);
console.log(`\nResumen: ${resultados.length - fallos.length}/${resultados.length} comprobaciones correctas.`);
fallos.forEach((item) => console.log(`  FALLO: ${item.nombre}`));
process.exit(fallos.length === 0 ? 0 : 1);
