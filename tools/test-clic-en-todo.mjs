/**
 * Prueba de humo «CLIC EN TODO» con clics/touches REALES de Playwright.
 *
 * Recorre la app contra el build real (`dist-emu`) y el emulador, en 412×915
 * (toque) y 1280×800 (ratón), con las dos sesiones (kiosco y administración).
 * En cada vista pulsa UNO POR UNO, con clic real, todos los elementos
 * interactivos visibles (botones, pestañas, chips, interruptores, enlaces y
 * filas), y cierra cada modal o detalle que se abra.
 *
 * Falla ante cualquier `pageerror` (incluye ReferenceError) o `console.error`
 * propio de la app, y si tras cerrar un modal el fondo queda `inert`.
 *
 * La redirección de red es SOLO para hablar con el emulador (la CSP de
 * producción no permite `127.0.0.1`); los errores se registran igual.
 *
 * Uso: node tools/test-clic-en-todo.mjs [http://127.0.0.1:5204/] [--no-csp]
 *      npm run test:smoke   (emuladores + seeds + build + esta prueba)
 *
 * Exige el EMULADOR de Auth/Firestore (sin él termina con código 2 sin
 * ejecutar). Para hablar con el emulador redirige sus peticiones de Auth y
 * Firestore; con `--no-csp` desactiva la CSP de pruebas, porque el emulador
 * inyecta `127.0.0.1:9099` y la CSP de producción lo prohíbe a propósito. Por
 * eso esta prueba es de EMULADOR (`test:smoke`): el artefacto real se valida con
 * `test:panel` y con `npm run build` + `guard-deploy`.
 */
import { chromium } from 'playwright';
import { startStaticServer } from './serve-dist.mjs';

const urlArg = process.argv.find((arg) => arg.startsWith('http'));
/** Con `--no-csp` se relaja la CSP SOLO en el navegador de pruebas. */
const sinCsp = process.argv.includes('--no-csp');
const AUTH_EMULATOR = 'http://127.0.0.1:9099';
const FIREBASE_EMULATOR = 'http://127.0.0.1:8080';
const ADMIN = { email: 'admin1@hepa.local', password: 'AdminDemo123!' };
const KIOSCO = { email: 'kiosco1@hepa.local', password: 'KioscoDemo123!' };

const SIZES = [
  { name: '412x915 movil', viewport: { width: 412, height: 915 }, touch: true },
  { name: '1280x800 escritorio', viewport: { width: 1280, height: 800 }, touch: false },
];

const INTERACTIVOS = [
  'button:not([disabled]):not([inert])',
  '[role="tab"]:not([disabled])',
  // Enlaces reales, salvo el «salto al contenido» (solo se ve con foco).
  'a[href]:not(.skip-link)',
  // Filas del historial y tarjetas de personal (controles con clic propio).
  '.log-row',
  '.person-card',
  '.chip',
  'input[type="checkbox"]',
  'summary',
].join(', ');

const resultados = [];
/** URL base del servidor de pruebas (se fija al arrancar). */
let baseGlobal = '';

/** Apunta una comprobación. */
function check(nombre, ok, detalle = '') {
  resultados.push({ nombre, ok });
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${detalle ? ` — ${detalle}` : ''}`);
}

/** Indica que la prueba no se ha llegado a ejecutar (falta el emulador). */
const SIN_EMULADOR = 2;

/** Traduce al emulador las peticiones de Auth y Firestore (solo red). */
async function routeEmulators(context) {
  await context.route('**/identitytoolkit.googleapis.com/**', async (route) => {
    const original = new URL(route.request().url());
    const suffix = original.pathname.includes('/identitytoolkit.googleapis.com')
      ? original.pathname.slice(original.pathname.indexOf('/v1/'))
      : original.pathname;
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
    const upstream = await fetch(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com${suffix}${original.search}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: route.request().postData() ?? undefined,
    });
    await route.fulfill({
      status: upstream.status,
      headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
      body: await upstream.text(),
    });
  });
  await context.route('**/firestore.googleapis.com/**', async (route) => {
    const original = new URL(route.request().url());
    const upstream = await fetch(`${FIREBASE_EMULATOR}${original.pathname}${original.search}`, {
      method: route.request().method(),
      headers: {
        'content-type': route.request().headers()['content-type'] ?? 'application/json',
        authorization: 'Bearer owner',
      },
      body: route.request().postDataBuffer() ?? undefined,
    });
    await route.fulfill({
      status: upstream.status,
      headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' },
      body: Buffer.from(await upstream.arrayBuffer()),
    });
  });
}

/** Escribe en un campo limpiándolo antes (evita restos de la prueba anterior). */
async function escribir(page, selector, texto) {
  await page.click(selector);
  await page.fill(selector, '');
  await page.type(selector, texto, { delay: 10 });
}

/** Registra los errores PROPIOS de la app (el ruido de red del emulador se omite). */
function registrarErrores(context, errores, page) {
  context.on('pageerror', (error) => errores.push(`pageerror: ${String(error?.message ?? error).slice(0, 200)}`));
  context.on('console', (message) => {
    if (message.type() !== 'error') return;
    const texto = message.text();
    if (/Failed to load resource|ERR_|Content Security Policy|127\.0\.0\.1:(8080|9099)/i.test(texto)) return;
    errores.push(`console: ${texto.slice(0, 200)}`);
  });
  if (page && process.env.HEPA_TEST_DEBUG === '1') {
    page.on('requestfailed', (request) => {
      const url = request.url();
      if (/auth|firebase|googleapis/i.test(url)) {
        console.log(`     [red] fallo ${url.replace(/\?.*$/, '')} → ${request.failure()?.errorText}`);
      }
    });
    page.on('response', (response) => {
      if (response.status() >= 400 && /auth|firebase|googleapis/i.test(response.url())) {
        console.log(`     [red] ${response.status()} ${response.url().replace(/\?.*$/, '')}`);
      }
    });
  }
}

/** Límite de espera para un clic de Playwright (falla rápido si no es pulsable). */
const CLIC_TIMEOUT_MS = 1500;
/** Tope de tiempo por vista: una pasada colgada no debe bloquear toda la prueba. */
const LIMITE_PASADA_MS = 90000;

/**
 * ¿El elemento tiene tamaño en pantalla? (no depende del atributo `hidden`).
 *
 * Distingue tres casos:
 *  - `oculto:<motivo>`: el control NO es visible (display/visibility, ancestro
 *    oculto o tamaño 0) → se omite sin fallar.
 *  - `inert:<ancestro>`: está visible pero dentro de un subárbol inerte.
 *  - `visible`: se puede pulsar.
 */
async function tieneTamano(locator) {
  return locator.evaluate((el) => {
    const inerte = el.closest('[inert]');
    if (inerte) return `inert:${inerte.tagName}#${inerte.id || inerte.className}`;
    const estilo = getComputedStyle(el);
    if (estilo.display === 'none' || estilo.visibility === 'hidden') return 'oculto:estilo';
    // `hidden` en el propio control o en un ancestro: no se pinta.
    if (el.closest('[hidden]')) return 'oculto:hidden';
    const rect = el.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return 'oculto:tamano-0';
    return 'visible';
  }).catch(() => 'oculto:error');
}

/** Clic REAL (toque en móvil, ratón en escritorio). */
async function clickReal(page, locator, touch) {
  const estado = await tieneTamano(locator);
  if (estado.startsWith('inert')) return `omitido:${estado}`;
  // `oculto:…` = el control no se ve (oculto de verdad): se omite.
  if (estado.startsWith('oculto')) return 'no-visible';
  if (estado !== 'visible') return 'visible-sin-tamano';
  const caja = await locator.boundingBox().catch(() => null);
  if (!caja) return 'no-visible';
  if (touch) await page.touchscreen.tap(caja.x + caja.width / 2, caja.y + caja.height / 2);
  else await locator.click({ timeout: CLIC_TIMEOUT_MS });
  return 'pulsado';
}

/**
 * Cambia de vista DENTRO de la página, sin recargar ni volver a iniciar sesión.
 *
 * Es la restauración barata de la Prioridad 2: `ui/views.js` expone la
 * navegación a través de los botones reales de la app, así que se pulsa el
 * control que lleva a la vista pedida. Devuelve `false` si no se puede (por
 * ejemplo, si hay que volver a iniciar sesión), y entonces el llamador recarga.
 *
 * @param {import('playwright').Page} page
 * @param {'view-admin'|'view-kiosco'|'view-login'} vista
 * @returns {Promise<boolean>}
 */
async function resturarVistaEnPagina(page, vista) {
  const actual = await page.evaluate(() => [...document.querySelectorAll('.view')]
    .find((elemento) => !elemento.classList.contains('hidden'))?.id ?? null);
  if (actual === vista) return true;
  if (vista === 'view-kiosco') {
    // «Volver al kiosco» existe en la pantalla de acceso; desde el panel se usa
    // el enlace «Administración» del pie del kiosco (Salir cierra la sesión).
    const volver = page.locator('#view-login [data-action="go-kiosco"]');
    if (await volver.count()) await volver.click({ timeout: 5000 }).catch(() => {});
  } else if (vista === 'view-login') {
    await page.click('[data-action="go-login"]', { timeout: 5000 }).catch(() => {});
  } else if (vista === 'view-admin') {
    // Para llegar al panel hace falta sesión: si el formulario ya NO está
    // visible, la sesión sigue abierta y basta con volver a entrar a la vista.
    const enLogin = await page.locator('#view-login:not([hidden])').count();
    if (!enLogin) return false;
    const formularioVisible = await page.locator('#login-form:not([hidden])').count();
    if (!formularioVisible) return false;
    await escribir(page, '#login-email', ADMIN.email);
    await escribir(page, '#login-password', ADMIN.password);
    await page.click('#login-submit');
    await page.waitForSelector('#view-admin:not([hidden])', { timeout: 20000 }).catch(() => {});
  }
  await page.waitForTimeout(400);
  const despues = await page.evaluate(() => [...document.querySelectorAll('.view')]
    .find((elemento) => !elemento.classList.contains('hidden'))?.id ?? null);
  return despues === vista;
}

/**
 * Arranca de cero (kiosco, sin modales) y vuelve a la vista/panel indicados.
 * Se usa cuando una prueba anterior cambió de vista o dejó el fondo inerte: es
 * la forma de seguir recorriendo el inventario sin depender del orden.
 *
 * @param {import('playwright').Page} page
 * @param {'kiosco'|'admin'} destino
 */
async function recuperarEstado(page, destino) {
  await page.goto(baseGlobal, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForSelector('#view-kiosco:not([inert])', { timeout: 20000 }).catch(() => {});
  if (destino !== 'admin') return;
  await page.click('[data-action="go-login"]', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(800);
  if (await page.locator('#login-form:not([hidden])').count()) {
    await escribir(page, '#login-email', ADMIN.email);
    await escribir(page, '#login-password', ADMIN.password);
    await page.click('#login-submit');
    await page.waitForSelector('#view-admin:not([hidden])', { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(1500);
  }
}

/** Cierra el modal abierto con su botón (clic real) o con Esc. */
async function cerrarModal(page, touch) {
  const abierto = page.locator('.modal-overlay.is-open').last();
  if (!(await abierto.count())) return 'sin modal';
  const boton = abierto
    .locator('[data-action="close-modal"], [data-action="close-log-detail"], [data-action="confirm-cancel"], #cancel-abort')
    .first();
  if ((await boton.count()) && (await clickReal(page, boton, touch).catch(() => 'error')) === 'pulsado') {
    await page.waitForTimeout(300);
    if (!(await page.locator('.modal-overlay.is-open').count())) return 'cerrado con botón';
    // El clic no cerró: se deja constancia del control concreto.
    const info = await abierto.evaluate((m) => ({ id: m.id, aria: m.getAttribute('aria-hidden'), clase: m.className }));
    console.log(`     (el botón de cierre de ${info.id} no cerró: ${JSON.stringify(info)})`);
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  return 'cerrado con Esc';
}

/**
 * Varias pasadas de cierre: el detalle puede abrir a su vez la anulación
 * (`modal-cancel`), y cada cierre destapa el que había debajo.
 */
async function cerrarTodosLosModales(page, touch) {
  let ultimo = 'sin modal';
  for (let intento = 0; intento < 8; intento += 1) {
    ultimo = await cerrarModal(page, touch);
    await page.keyboard.press('Escape').catch(() => {});
    if (ultimo === 'sin modal' && !(await page.locator('.modal-overlay.is-open').count())) break;
  }
  return ultimo;
}

/**
 * Pulsa todos los controles visibles de la vista actual.
 *
 * @param {import('playwright').Page} page
 * @param {boolean} touch
 * @param {string} contexto etiqueta de la pasada (para el informe)
 * @param {string} [actividad] pestaña del panel que se está recorriendo
 */
async function pulsarTodo(page, touch, contexto, actividad = null) {
  const total = await page.locator(INTERACTIVOS).count();
  let pulsados = 0;
  const limite = Date.now() + LIMITE_PASADA_MS;
  let entrada = null;
  for (let index = 0; index < total; index += 1) {
    if (Date.now() > limite) {
      const atascado = await tieneTamano(page.locator(INTERACTIVOS).nth(index)).catch(() => '?');
      console.log(`     [atascado] último pulsado: ${entrada?.pulsado ?? '—'}; control ${index}: ${entrada?.etiqueta ?? '—'} (${atascado})`);
      const deuda = await page.evaluate(() => ({
        // ¿La página sigue viva? Un bucle infinito del código se vería aquí.
        viva: 1 + 1 === 2,
        modales: [...document.querySelectorAll('.modal-overlay.is-open')].map((m) => m.id),
      }));
      check(`${contexto}: la pasada termina dentro del tiempo límite`, false, `se quedó en el control ${index}/${total} (${atascado}) ${JSON.stringify(deuda)}`);
      break;
    }
    const locator = page.locator(INTERACTIVOS).nth(index);
    const etiqueta = await locator
      .evaluate((el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}[${el.dataset.action ?? el.dataset.tab ?? (el.className || '').slice(0, 20)}]`)
      .catch(() => '?');
    const inicio = Date.now();
    const estado = await clickReal(page, locator, touch).catch((error) => `error: ${error.message.split('\n')[0]}`);
    if (process.env.HEPA_TEST_DEBUG === '1' && Date.now() - inicio > 1500) {
      console.log(`     [lento] ${etiqueta} tardó ${Date.now() - inicio} ms → ${estado}`);
    }
    if (process.env.HEPA_TEST_DEBUG === '1' && estado === 'no-visible' && etiqueta.includes('filters-toggle')) {
      const detalle = await locator.evaluate((el) => ({
        display: getComputedStyle(el).display,
        parentDisplay: getComputedStyle(el.parentElement).display,
        rect: el.getBoundingClientRect().width,
        panelHidden: el.closest('.panel')?.className,
      })).catch((error) => error.message);
      console.log(`     [filtros] ${JSON.stringify(detalle)}`);
    }
    if (estado !== 'pulsado') {
      if (process.env.HEPA_TEST_DEBUG === '1') console.log(`     [clics] ${etiqueta} → ${estado}`);
      // Un control VISIBLE que no se puede pulsar es un FALLO: no se salta en
      // silencio (un `sin-tamano` visible, un bloqueo o un error de clic).
      if (estado === 'visible-sin-tamano' || estado === 'visible-bloqueado' || estado.startsWith('error')) {
        resultados.push({ nombre: `${contexto} · ${etiqueta} · NO pulsable (${estado})`, ok: false });
      }
      continue;
    }
    pulsados += 1;
    entrada = { pulsado: etiqueta, etiqueta };
    await page.waitForTimeout(250);
    let cierre = await cerrarModal(page, touch);
    if (cierre === 'sin modal') {
      // La app cambió de pestaña sola (restauró la activa): se vuelve a la
      // pestaña que se está recorriendo antes de seguir con el inventario.
      const activa = await page.evaluate(() => document.querySelector('.tab.is-active')?.dataset.tab ?? null);
      if (activa && actividad !== activa) {
        await page.click(`#tab-${actividad}`, { timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(400);
        cierre = `reabierta la pestaña ${actividad}`;
      }
    }
    entrada = { pulsado: etiqueta, etiqueta: cierre };
    if (cierre !== 'sin modal') {
      await page.waitForTimeout(150);
      const residual = await page.evaluate(() => document.getElementById('main')?.hasAttribute('inert') ?? false);
      resultados.push({ nombre: `${contexto} #${index} ${etiqueta} cierre (${cierre})`, ok: !residual });
    }
    // Si el control cambió de vista (p. ej. «Volver al kiosco»), se vuelve a la
    // vista de partida para seguir pulsando el resto del inventario.
    const vistaActual = await page.evaluate(() => [...document.querySelectorAll('.view')]
      .find((vista) => !vista.classList.contains('hidden'))?.id ?? null);
    const esperada = contexto.includes('admin') ? 'view-admin' : 'view-kiosco';
    if (!vistaActual || vistaActual !== esperada) {
      console.log(`     [cambio de vista] ${etiqueta} llevó a ${vistaActual}: se restaura la vista`);
      // Prioridad 2: restauración BARATA. Recargar y volver a iniciar sesión por
      // cada control (2-4 s × decenas de controles) hacía que la pasada se
      // agotara. Ahora se cambia de vista en la misma página cuando la sesión
      // del panel sigue abierta; solo si se perdió se recarga.
      const restaurada = await resturarVistaEnPagina(page, esperada);
      if (!restaurada) {
        await page.goto(base, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(800);
        if (contexto.includes('admin')) {
          await page.click('[data-action="go-login"]', { timeout: 8000 }).catch(() => {});
          await page.waitForTimeout(800);
          if (await page.locator('#login-form:not([hidden])').count()) {
            await escribir(page, '#login-email', ADMIN.email);
            await escribir(page, '#login-password', ADMIN.password);
            await page.click('#login-submit');
            await page.waitForSelector('#view-admin:not([hidden])', { timeout: 20000 }).catch(() => {});
            await page.waitForTimeout(1200);
          }
        }
      }
      // Si se estaba recorriendo una pestaña, se vuelve a ella.
      if (actividad && contexto.includes('admin')) {
        await page.click(`#tab-${actividad}`, { timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(300);
      }
      // Se sigue con el resto del inventario desde la vista recuperada.
      await page.waitForSelector(`#${esperada}:not([inert])`, { timeout: 5000 }).catch(() => {});
    }
  }
  console.log(`     (${contexto}: ${pulsados}/${total} controles pulsados)`);
}

const server = urlArg ? null : await startStaticServer('dist-emu', 5204);
const base = urlArg || server.url;
baseGlobal = base;
// Sin el emulador de Auth no hay nada que comprobar: se avisa y se termina
// SIN ejecutar (código 2), igual que `test:panel`.
const authListo = await fetch(`${AUTH_EMULATOR}/emulator/v1/projects/demo-hepa/config`)
  .then((respuesta) => respuesta.ok)
  .catch(() => false);
if (!authListo) {
  console.error(`⛔ El emulador de Auth no responde en ${AUTH_EMULATOR}: ejecuta "npm run emu" (o "npm run test:smoke").`);
  if (server) await server.close();
  process.exit(SIN_EMULADOR);
}
const browser = await chromium.launch();

try {
  for (const size of SIZES) {
    const errores = [];
    const context = await browser.newContext({
      viewport: size.viewport,
      hasTouch: size.touch,
      isMobile: size.touch,
      // El emulador de Auth inyecta su configuración en runtime (usa
      // `127.0.0.1:9099`), que la CSP de producción no permite a propósito.
      bypassCSP: sinCsp,
    });
    if (!urlArg) await routeEmulators(context);
    const page = await context.newPage();
    registrarErrores(context, errores, page);
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    // La sesión del kiosco se restaura de forma asíncrona (SDK en diferido):
    // hasta entonces `#view-kiosco` sigue inerte. Se espera a que la vista
    // activa quede interactiva antes de pulsar nada.
    await page.waitForSelector('#view-kiosco:not([inert])', { timeout: 25000 }).catch(async () => {
      const estado = await page.evaluate(() => ({
        clases: document.getElementById('view-kiosco')?.className,
        inert: document.getElementById('view-kiosco')?.hasAttribute('inert'),
        modales: [...document.querySelectorAll('.modal-overlay.is-open')].map((m) => m.id),
        vistaActiva: [...document.querySelectorAll('.view.is-active')].map((v) => v.id),
      }));
      console.log(`     [aviso] #view-kiosco siguió inerte: ${JSON.stringify(estado)}`);
    });
    // Sin dispositivo configurado la app solo muestra «Configurar»: se entra con
    // la cuenta de kiosco del emulador para poder recorrer los cuatro checks.
    if (await page.locator('#device-unconfigured').isVisible().catch(() => false)) {
      await page.click('[data-action="go-login"]');
      await page.waitForTimeout(800);
      if (await page.locator('#device-form').isVisible().catch(() => false)) {
        await escribir(page, '#device-email', KIOSCO.email);
        await escribir(page, '#device-password', KIOSCO.password);
        await page.click('#device-submit');
        await page.waitForTimeout(3500);
        const aviso = (await page.locator('#device-error').textContent().catch(() => '')).trim();
        if (aviso) check(`${size.name}: el dispositivo se configura con la cuenta de kiosco`, false, aviso);
        await page.waitForSelector('#action-grid:not([hidden]), #device-unconfigured:not([hidden])', { timeout: 12000 }).catch(() => {});
      }
    }
    await pulsarTodo(page, size.touch, `${size.name} kiosco`);
    // La pasada puede haber tapado el enlace de acceso (modal, teclado…): se
    // vuelve al estado inicial antes de entrar como administrador.
    for (let intento = 0; intento < 4; intento += 1) {
      const abierto = await cerrarModal(page, size.touch);
      await page.keyboard.press('Escape').catch(() => {});
      if (abierto === 'sin modal') break;
    }
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);

    // Registro del estado del kiosco (dispositivo configurado o no): la prueba
    // recorre lo que está visible, tanto si arranca configurado como si no.
    const motivos = await page.evaluate(() => ({
      relojVisible: !document.getElementById('clock-warning')?.hasAttribute('hidden'),
      sinConfigurarVisible: !document.getElementById('device-unconfigured')?.hasAttribute('hidden'),
      gridVisible: !document.getElementById('action-grid')?.hasAttribute('hidden'),
      mainInert: document.getElementById('main')?.hasAttribute('inert') ?? null,
      mainAriaHidden: document.getElementById('main')?.getAttribute('aria-hidden') ?? null,
      modalAbierto: [...document.querySelectorAll('.modal-overlay.is-open')].map((m) => m.id),
    }));
    check(
      `${size.name}: tras arrancar, el fondo NO está inerte (sin modal abierto)`,
      motivos.mainInert === false && motivos.modalAbierto.length === 0,
      JSON.stringify(motivos),
    );
    const estadoKiosco = await page.evaluate(() => ({
      clases: document.getElementById('view-kiosco')?.className,
      inert: document.getElementById('view-kiosco')?.hasAttribute('inert'),
      aria: document.getElementById('view-kiosco')?.getAttribute('aria-hidden'),
      grids: document.getElementById('action-grid')?.className,
      botones: document.querySelectorAll('[data-check]').length,
      modalesAbiertos: [...document.querySelectorAll('.modal-overlay.is-open')].map((m) => m.id),
    }));
    console.log(`     [kiosco antes de pulsar] ${JSON.stringify(estadoKiosco)}`);
    await pulsarTodo(page, size.touch, `${size.name} kiosco`);
    console.log(`     [kiosco después de pulsar] ${JSON.stringify(await page.evaluate(() => ({
      inert: document.getElementById('view-kiosco')?.hasAttribute('inert'),
      modalesAbiertos: [...document.querySelectorAll('.modal-overlay.is-open')].map((m) => m.id),
      vista: [...document.querySelectorAll('.view')].filter((v) => !v.classList.contains('hidden')).map((v) => v.id),
    })))}`);
    /* --------------------- Sesión de ADMINISTRACIÓN --------------------- */
    // Se recarga para partir de un estado limpio y se entra como admin. Si el
    // dispositivo no está configurado, se configura con la cuenta de kiosco.
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    await page.click('[data-action="go-login"]');
    await page.waitForTimeout(1000);
    if (await page.locator('#device-form').isVisible().catch(() => false)) {
      await escribir(page, '#device-email', KIOSCO.email);
      await escribir(page, '#device-password', KIOSCO.password);
      await page.click('#device-submit');
      await page.waitForTimeout(3000);
      const aviso = (await page.locator('#device-error').textContent().catch(() => '')).trim();
      if (aviso) {
        const contexto = await page.evaluate(() => ({
          online: navigator.onLine,
          secure: window.isSecureContext,
          storage: Boolean(window.firebase),
        })).catch(() => ({}));
        check(`${size.name}: el dispositivo se configura con la cuenta de kiosco`, false, `${aviso} ${JSON.stringify(contexto)}`);
      }
    }
    await page.waitForSelector('#login-form:not([hidden])', { timeout: 20000 }).catch(async () => {
      const estado = await page.evaluate(() => ({
        config: !document.getElementById('device-form')?.hasAttribute('hidden'),
        configurado: !document.getElementById('device-configured')?.hasAttribute('hidden'),
        login: !document.getElementById('login-form')?.hasAttribute('hidden'),
        aviso: document.getElementById('device-error')?.textContent?.trim() ?? '',
      }));
      console.log(`     [aviso] no apareció el acceso de admin: ${JSON.stringify(estado)}`);
    });
    await escribir(page, '#login-email', ADMIN.email);
    await escribir(page, '#login-password', ADMIN.password);
    await page.click('#login-submit');
    await page.waitForSelector('#view-admin:not([hidden])', { timeout: 20000 }).catch(async () => {
      const aviso = (await page.locator('#login-error').textContent().catch(() => '')).trim();
      console.log(`     [aviso] el acceso de administración no abrió el panel: "${aviso}"`);
    });
    await page.waitForTimeout(1800);

    for (const tab of ['logs', 'people', 'records']) {
      // La pasada anterior pudo abrir un modal, cambiar de vista o dejar el
      // fondo inerte: se comprueba el estado y, si hace falta, se recupera el
      // panel antes de tocar la pestaña (si no, el clic no llegaría).
      await cerrarTodosLosModales(page, size.touch);
      const enPanel = await page.evaluate(() => Boolean(document.getElementById('view-admin')
        && !document.getElementById('view-admin').hasAttribute('hidden')));
      if (!enPanel) {
        console.log(`     (el panel se perdió antes de «${tab}»: se vuelve a entrar)`);
        await recuperarEstado(page, 'admin');
      }
      await page.click(`#tab-${tab}`, { timeout: 8000 }).catch(() => console.log(`     (no se pudo pulsar la pestaña ${tab})`));
      await page.waitForTimeout(700);
      await pulsarTodo(page, size.touch, `${size.name} admin:${tab}`, tab);
    }

    const antesDeSalir = await cerrarTodosLosModales(page, size.touch);
    const estadoSalida = await page.evaluate(() => ({
      modales: [...document.querySelectorAll('.modal-overlay.is-open')].map((m) => m.id),
      mainInert: document.getElementById('main')?.hasAttribute('inert') ?? null,
      vista: [...document.querySelectorAll('.view')].filter((v) => !v.classList.contains('hidden')).map((v) => v.id),
    }));
    console.log(`     [estado antes de salir] cierre=${antesDeSalir} ${JSON.stringify(estadoSalida)}`);

    // «Salir» vive en el encabezado del panel: si una prueba anterior cambió de
    // vista (p. ej. «Volver al kiosco»), se regresa al panel antes de pulsarlo.
    if (!(await page.locator('#view-admin:not([hidden])').count())) {
      await page.click('[data-action="go-login"]', { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(800);
      if (await page.locator('#login-form:not([hidden])').count()) {
        await escribir(page, '#login-email', ADMIN.email);
        await escribir(page, '#login-password', ADMIN.password);
        await page.click('#login-submit');
        await page.waitForSelector('#view-admin:not([hidden])', { timeout: 20000 })
          .catch(async () => {
            const aviso = (await page.locator('#login-error').textContent().catch(() => '')).trim();
            console.log(`     (no se pudo volver a entrar como admin: ${aviso})`);
          });
        await page.waitForTimeout(1500);
      }
    }
    const logout = await page.click('[data-action="logout"]', { timeout: 8000 }).then(() => 'pulsado', () => 'no visible');
    check(`${size.name}: «Salir» se puede pulsar`, logout === 'pulsado', logout);
    await page.waitForTimeout(1200);
    check(`${size.name}: «Salir» vuelve al kiosco`, (await page.locator('#view-kiosco:not([hidden])').count()) === 1);
    check(
      `${size.name}: tras salir, el kiosco vuelve a ser interactivo`,
      await page.locator('[data-check]').first().isEnabled().catch(() => false),
    );
    check(
      `${size.name}: cero pageerror y cero console.error propios`,
      errores.length === 0,
      errores.slice(0, 3).join(' | ').slice(0, 300),
    );
    await context.close();
  }
} finally {
  await browser.close();
  if (server) await server.close();
}

const fallos = resultados.filter((item) => !item.ok);
console.log(`\nResumen: ${resultados.length - fallos.length}/${resultados.length} comprobaciones correctas.`);
fallos.slice(0, 10).forEach((item) => console.log(`  FALLO: ${item.nombre}`));
process.exit(fallos.length === 0 ? 0 : 1);
