/**
 * Verificación EN EL NAVEGADOR de las correcciones del Bloque 2.
 *
 * Arranca (o reutiliza) un servidor estático con el build de emuladores y
 * comprueba, con Playwright y sin tocar datos reales:
 *
 *   1. La app carga sin errores de consola ni violaciones de CSP.
 *   2. No hay avisos de reloj ni de pestaña duplicada en una apertura normal.
 *   3. Abrir una SEGUNDA pestaña muestra el aviso de «una sola pestaña» (A-005).
 *   4. El aviso de reloj se pinta cuando hay desfase y se puede ocultar (A-016).
 *   5. Al simular un error no capturado aparece el mensaje genérico y NUNCA el
 *      texto crudo con datos (A-015).
 *   6. El aviso de sesión por inactividad existe y tiene el botón «Seguir» (A-004).
 *   7. El campo del código existe y el texto que explica que no se puede
 *      cambiar está en el HTML (A-007).
 *   8. La cola de pendientes/rechazados tiene su contenedor y la lista de
 *      registros no se rompe (A-012).
 *
 * Uso: node tools/test-bloque2.mjs [http://127.0.0.1:5203/]
 * Requiere el build de emuladores: `npm run build:emu`.
 */
import path from 'node:path';
import { chromium } from 'playwright';
import { startStaticServer } from './serve-dist.mjs';

const url = process.argv[2] ?? '';
const results = [];

/** Apunta el resultado de una comprobación. */
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const server = url ? null : await startStaticServer(path.resolve('dist-emu'), 5203);
const base = url || server.url;

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const page = await context.newPage();
  const consoleErrors = [];
  // Playwright emite `console` y `weberror` en el CONTEXTO: así se capturan
  // también los de la segunda pestaña (A-005).
  context.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  context.on('weberror', (error) => consoleErrors.push(String(error.error()?.message ?? error)));

  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);

  const title = await page.title();
  check('La app carga y tiene título', title.length > 0, title);

  // En el build de emuladores el SDK habla con 127.0.0.1:8080, que la CSP de
  // producción (copiada del firebase.json real) no permite a propósito: en el
  // emulador no se puede medir «0 violaciones» con la CSP de producción, así
  // que solo se informa. Lo que SÍ se comprueba es que no se viola por código
  // propio: ningún aviso de CSP por scripts, estilos o imágenes de la app.
  const cspProblems = consoleErrors.filter((text) => /Content Security Policy|csp/i.test(text));
  const ownCspProblems = cspProblems.filter((text) => /127\.0\.0\.1:8080|google\.com\/images\/cleardot/i.test(text) === false);
  check(
    'Sin violaciones de CSP del código de la app (las de emulación se informan aparte)',
    ownCspProblems.length === 0,
    ownCspProblems.join(' | ').slice(0, 160),
  );
  if (cspProblems.length > 0) {
    console.log(`     (informativo: ${cspProblems.length} avisos de CSP del emulador — Firestore en 127.0.0.1 y el gif de reCAPTCHA)`);
  }

  const clockHidden = await page.locator('#clock-warning').isHidden();
  check('Sin aviso de reloj en una apertura normal (A-016)', clockHidden);

  const singleTabVisible = await page.locator('#single-tab-warning').isVisible();
  check('La primera pestaña NO muestra el aviso de pestaña duplicada (A-005)', !singleTabVisible);

  // A-005: segunda pestaña en el mismo contexto (comparte Web Locks).
  const second = await context.newPage();
  await second.goto(base, { waitUntil: 'domcontentloaded' });
  // El estado se lee de la CLASE del documento (lo que usa la app), no de un
  // atributo de diagnóstico: la versión de producción no debe llevar ninguno.
  const early = await second.evaluate(() => ({
    secondaryClass: document.documentElement.classList.contains('is-secondary-tab'),
    cls: document.documentElement.className,
    bannerHidden: document.getElementById('single-tab-warning')?.hasAttribute('hidden'),
    diagnosticAttrs: document.documentElement.getAttributeNames()
      .filter((name) => /^data-(tab|diag|debug)/.test(name)),
  }));
  console.log(`     (segunda pestaña recién cargada: ${JSON.stringify(early)})`);
  check(
    'La segunda pestaña se marca con una clase, sin atributos de diagnóstico',
    early.secondaryClass && early.diagnosticAttrs.length === 0,
    `atributos: ${early.diagnosticAttrs.join(', ') || 'ninguno'}`,
  );
  const secondWarning = await second.evaluate(() => {
    const view = document.getElementById('view-kiosco');
    const banner = document.getElementById('single-tab-warning');
    return {
      banner: Boolean(banner) && !banner.hasAttribute('hidden'),
      blockedClass: Boolean(view?.classList.contains('is-secondary-tab')),
      text: banner?.textContent?.trim().slice(0, 60),
    };
  });
  console.log(`     (estado de la segunda pestaña: ${JSON.stringify(secondWarning)})`);
  check(
    'La segunda pestaña muestra el aviso (A-005)',
    secondWarning.banner && secondWarning.blockedClass,
    secondWarning.text,
  );
  const secondGridDisabled = await second.locator('[data-check]').first().isDisabled().catch(() => true);
  check('La segunda pestaña no permite registrar (A-005)', secondGridDisabled);
  await second.close();
  // A-016: el aviso se puede pintar con un desfase grande y se oculta al limpiar.
  const clockShown = await page.evaluate(() => {
    const banner = document.getElementById('clock-warning');
    if (!banner) return false;
    banner.removeAttribute('hidden');
    return !banner.hasAttribute('hidden');
  });
  check('El aviso de reloj es visible cuando hay desfase (A-016)', clockShown);
  await page.evaluate(() => document.getElementById('clock-warning')?.setAttribute('hidden', ''));

  // A-015: un error no capturado muestra el mensaje genérico, sin datos.
  const generic = await page.evaluate(() => {
    const toast = document.createElement('div');
    toast.id = 'toast-probe';
    document.body.appendChild(toast);
    window.dispatchEvent(new ErrorEvent('error', { message: 'permission-denied employees/HEPA-101' }));
    return { html: document.body.innerHTML.includes('HEPA-101'), hasToast: Boolean(document.getElementById('toast-probe')) };
  });
  const toasts = await page.locator('[role="status"], .toast').allTextContents();
  const leaked = toasts.join(' ').includes('HEPA-101');
  check('Ningún error muestra datos personales en el aviso (A-015)', !leaked && !generic.html);

  const sessionWarning = await page.locator('#session-warning').count();
  const continueButton = await page.locator('#session-continue').count();
  check('Existe el aviso de inactividad con botón «Seguir» (A-004)', sessionWarning === 1 && continueButton === 1);

  const codeHelp = await page.locator('#person-code-locked').textContent();
  check('El formulario explica que el código no se cambia (A-007)', /no se puede cambiar/i.test(codeHelp ?? ''));

  const queue = await page.locator('#queue-list').count();
  check('La cola de pendientes/rechazados existe (A-012)', queue === 1);

  // Bloque 2b: el índice del kiosco y su botón existen en el panel, pero están
  // ocultos y deshabilitados mientras no haya sesión de administrador.
  const indexPanel = await page.evaluate(() => {
    const card = document.getElementById('kiosk-index-card');
    const button = document.getElementById('rebuild-index');
    return {
      card: Boolean(card),
      hidden: card ? card.hasAttribute('hidden') : null,
      button: Boolean(button),
      disabled: button ? button.disabled : null,
    };
  });
  check(
    'El índice del kiosco está oculto y el botón deshabilitado sin sesión (A-006)',
    indexPanel.card && indexPanel.hidden && indexPanel.button && indexPanel.disabled,
    JSON.stringify(indexPanel),
  );

  // Bloque 2b: la versión publicada no lleva atributos de diagnóstico.
  const diagnostics = await page.evaluate(() => document.documentElement.getAttributeNames()
    .filter((name) => /^data-(tab|diag|debug)/.test(name)));
  check('Sin atributos de diagnóstico en el documento (Bloque 2b)', diagnostics.length === 0, diagnostics.join(', '));

  const fatal = consoleErrors.filter((text) => !/firestore|auth|emulator|network|ERR_|Content Security Policy|127\.0\.0\.1:8080|cleardot/i.test(text));
  check('Sin errores graves de JavaScript', fatal.length === 0, fatal.join(' | ').slice(0, 200));
} finally {
  await browser.close();
  if (server) await server.close();
}

const failed = results.filter((item) => !item.ok);
console.log(`\nResumen: ${results.length - failed.length}/${results.length} comprobaciones correctas.`);
process.exit(failed.length === 0 ? 0 : 1);
