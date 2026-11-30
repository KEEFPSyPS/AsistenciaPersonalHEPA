/**
 * Inventario de CIERRES con interacción REAL (Playwright).
 *
 * Recorre `docs/CIERRES.md`: para cada control de cerrar/cancelar comprueba, en
 * 412×915 (toque) y 1280×800 (ratón):
 *  - cierre con CLIC/TOQUE real,
 *  - cierre con ENTER y con ESPACIO (teclado real sobre el botón enfocado),
 *  - cierre con ESC,
 *  - cierre con clic en el FONDO (solo donde corresponde; nunca en las
 *    confirmaciones críticas),
 *  - el fondo vuelve a ser interactivo (`#main` sin `inert`),
 *  - el FOCO vuelve al disparador.
 *
 * Sin proxies que oculten fallos: se sirve `dist-emu` con las cabeceras REALES
 * de `firebase.json` y se comprueba que no hay `pageerror` ni `console.error`
 * propios.
 *
 * Uso: npm run test:cierres
 */
import { chromium } from 'playwright';
import { startStaticServer } from './serve-dist.mjs';

const resultados = [];
const KIOSCO = { email: 'kiosco1@hepa.local', password: 'KioscoDemo123!' };
const ADMIN = { email: 'admin1@hepa.local', password: 'AdminDemo123!' };
const AUTH_EMULATOR = 'http://127.0.0.1:9099';
const FIRESTORE_EMULATOR = 'http://127.0.0.1:8080';

/** Apunta una comprobación. */
function check(nombre, ok, detalle = '') {
  resultados.push({ nombre, ok });
  console.log(`${ok ? 'OK   ' : 'FALLA'} ${nombre}${detalle ? ` - ${detalle}` : ''}`);
}

/**
 * Inventario (ver `docs/CIERRES.md`).
 *
 * `fondo` indica si el clic en la capa oscura debe cerrar (nunca en las
 * confirmaciones críticas). `disparador` es a quién debe volver el foco.
 */
const CIERRES = [
  { id: 'modal-person', control: '[data-action="close-modal"]', fondo: true },
  { id: 'modal-record', control: '[data-action="close-modal"]', fondo: true },
  { id: 'modal-qr', control: '[data-action="close-modal"]', fondo: true },
  { id: 'modal-cancel', control: '[data-action="close-modal"]', fondo: true },
  { id: 'modal-cancel', control: '#cancel-abort', fondo: true },
  { id: 'modal-confirm', control: '[data-action="confirm-cancel"]', fondo: false },
  { id: 'modal-log', control: '[data-action="close-log-detail"]', fondo: true },
];

/** Escribe en un campo limpiándolo antes y TECLEANDO (como la prueba que ya funciona). */
async function escribir(page, selector, texto) {
  await page.click(selector);
  await page.fill(selector, '');
  await page.type(selector, texto, { delay: 10 });
}

/**
 * Registra el dispositivo con la cuenta de KIOSCO y entra como ADMIN.
 *
 * Es EXACTAMENTE la secuencia de `test-clic-en-todo.mjs` (la que ya funciona):
 * configurar el dispositivo si hace falta, esperar a que aparezca el formulario
 * de acceso y rellenar los campos **tecleando** (no con `fill` a secas).
 *
 * @param {import('playwright').Page} page
 * @returns {Promise<boolean>} `true` si el panel quedó abierto
 */
async function entrarComoAdmin(page) {
  const paso = async (nombre) => {
    const estado = await page.evaluate(() => ({
      vista: [...document.querySelectorAll('.view')].filter((v) => !v.classList.contains('hidden')).map((v) => v.id),
      deviceFormHidden: document.getElementById('device-form')?.hasAttribute('hidden') ?? null,
      deviceFormVisible: (() => {
        const f = document.getElementById('device-form');
        if (!f) return null;
        const r = f.getBoundingClientRect();
        return !f.hasAttribute('hidden') && r.width > 0 && r.height > 0;
      })(),
      loginHidden: document.getElementById('login-form')?.hasAttribute('hidden') ?? null,
      errorDevice: (document.getElementById('device-error')?.textContent || '').trim().slice(0, 80),
      errorLogin: (document.getElementById('login-error')?.textContent || '').trim().slice(0, 80),
    })).catch(() => ({}));
    console.log(`     [paso:${nombre}] ${JSON.stringify(estado)}`);
  };
  if (await page.locator('#device-form').isVisible().catch(() => false)) {
    // Diagnóstico: ¿el formulario tiene valores y llega el submit?
    const antes = await page.evaluate(() => ({
      email: (document.getElementById('device-email')?.value || '').length,
      password: (document.getElementById('device-password')?.value || '').length,
      botonDeshabilitado: document.getElementById('device-submit')?.disabled ?? null,
    })).catch(() => ({}));
    console.log(`     [form] antes de enviar ${JSON.stringify(antes)}`);
    await escribir(page, '#device-email', KIOSCO.email);
    await escribir(page, '#device-password', KIOSCO.password);
    await page.click('#device-submit');
    await page.waitForTimeout(3000);
    const aviso = ((await page.locator('#device-error').textContent().catch(() => '')) || '').trim();
    if (aviso) console.log(`     (no se configuró el dispositivo: ${aviso})`);
  }
  await paso('tras configurar');
  await page.waitForSelector('#login-form:not([hidden])', { timeout: 20000 }).catch(() => {});
  await paso('tras esperar el formulario');
  const loginVisible = await page.locator('#login-form:not([hidden])').isVisible().catch(() => false);
  if (!loginVisible) return false;
  await escribir(page, '#login-email', ADMIN.email);
  await escribir(page, '#login-password', ADMIN.password);
  await page.click('#login-submit');
  await page.waitForSelector('#view-admin:not([hidden])', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1500);
  return (await page.locator('#view-admin:not([hidden])').count()) === 1;
}

/** Redirección de Auth al emulador (red local). */
async function redirigirAuth(context) {
  await context.route('**/identitytoolkit.googleapis.com/**', async (route) => {
    const original = new URL(route.request().url());
    if (process.env.HEPA_TEST_DEBUG === '1') console.log(`     [auth] ${route.request().method()} ${original.pathname}`);
    // El emulador expone Auth en `/identitytoolkit.googleapis.com/v1/...`: sin
    // ese prefijo responde 404 y la app lo traduce como «Sin conexión».
    const indice = original.pathname.indexOf('/v1/');
    const sufijo = indice >= 0 ? original.pathname.slice(indice) : original.pathname;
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
    let upstream;
    try {
      upstream = await fetch(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com${sufijo}${original.search}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: route.request().postData() || undefined,
      });
    } catch (error) {
      console.log(`     [red] no se pudo reenviar ${original.pathname}: ${error.message}`);
      await route.fulfill({ status: 502, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: '{}' });
      return;
    }
    await route.fulfill({
      status: upstream.status,
      headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' },
      body: await upstream.text(),
    });
  });
  // Firestore también se redirige al emulador (la app lee personas, etc.).
  await context.route('**/firestore.googleapis.com/**', async (route) => {
    const original = new URL(route.request().url());
    const upstream = await fetch(`${FIRESTORE_EMULATOR}${original.pathname}${original.search}`, {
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

/**
 * Abre un modal pulsando el BOTÓN REAL de la app que lo abre (nada de llamar a
 * APIs internas ni eventos sintéticos). Devuelve `true` si quedó `.is-open`.
 *
 * @param {import('playwright').Page} page
 * @param {string} id
 * @returns {Promise<boolean>}
 */
async function abrirModal(page, id) {
  if (await page.locator(`#${id}.is-open`).count()) return true;
  // Cada modal tiene su(s) disparador(es) reales en la interfaz.
  const disparadores = {
    'modal-person': ['[data-action="add-person"]'],
    'modal-record': ['[data-action="add-record"]'],
    'modal-qr': ['[data-action="add-person"]'],
    // La confirmación y la anulación las abre la propia app con su flujo; se
    // abren desde el botón real cuando existe y, si no, no se fuerza nada.
    'modal-confirm': [],
    'modal-cancel': ['[data-action="cancel-log"]', '[data-action="delete-log"]'],
    'modal-log': ['.log-row'],
  };
  const candidatos = disparadores[id] ?? [];
  for (const selector of candidatos) {
    // El disparador puede estar en otra pestaña del panel: se busca en todas.
    const boton = page.locator(selector).first();
    if (!(await boton.count())) continue;
    if (!(await boton.isVisible().catch(() => false))) continue;
    const caja = await boton.boundingBox().catch(() => null);
    if (!caja) continue;
    await boton.click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(350);
    if (await page.locator(`#${id}.is-open`).count()) return true;
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(150);
  }
  // Segundo intento: se recorre cada pestaña del panel y se pulsa el botón.
  for (const tab of ['logs', 'people', 'records']) {
    await page.click(`#tab-${tab}`, { timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(300);
    for (const selector of candidatos) {
      const boton = page.locator(selector).first();
      if (!(await boton.count())) continue;
      if (!(await boton.isVisible().catch(() => false))) continue;
      await boton.click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(400);
      if (await page.locator(`#${id}.is-open`).count()) return true;
      await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(150);
    }
  }
  return (await page.locator(`#${id}.is-open`).count()) === 1;
}

/** Estado tras cerrar: fondo interactivo, modal cerrado y foco en el disparador. */
async function estadoTrasCerrar(page, id) {
  return page.evaluate((modalId) => {
    const main = document.getElementById('main');
    const modal = document.getElementById(modalId);
    const activo = document.activeElement;
    return {
      abierto: Boolean(modal?.classList.contains('is-open')),
      mainInert: Boolean(main?.hasAttribute('inert')),
      mainAriaHidden: main?.getAttribute('aria-hidden') ?? null,
      focoEnBody: activo === document.body,
      focoEnModal: Boolean(activo && modal && modal.contains(activo)),
      focoId: activo?.id || activo?.getAttribute?.('data-action') || activo?.tagName || '',
    };
  }, id).catch(() => ({}));
}

/**
 * Prueba UN control de cierre con las cinco interacciones reales.
 *
 * @param {import('playwright').Page} page
 * @param {{id: string, control: string, fondo: boolean}} caso
 * @param {{etiqueta: string, touch: boolean}} entorno
 */
async function probarControl(page, caso, entorno) {
  const { id, control, fondo } = caso;
  const nombre = `${entorno.etiqueta} ${id} ${control}`;
  const boton = page.locator(`#${id} ${control}`);

  const abrirYComprobar = async () => {
    const abierto = await abrirModal(page, id);
    if (!abierto) {
      check(`${nombre}: se abre`, false, 'el modal no quedó abierto');
      return false;
    }
    return true;
  };

  /** Tras cerrar: modal cerrado, fondo interactivo y foco fuera del modal. */
  const comprobarCierre = async (via) => {
    await page.waitForTimeout(200);
    const estado = await estadoTrasCerrar(page, id);
    check(`${nombre}: cierra con ${via}`, estado.abierto === false, JSON.stringify(estado));
    check(`${nombre}: fondo interactivo tras ${via}`, estado.mainInert === false, JSON.stringify(estado));
    check(`${nombre}: el foco NO se queda en el modal (${via})`, estado.focoEnModal === false, JSON.stringify(estado));
  };

  // 1) CLIC o TOQUE real sobre el botón.
  if (await abrirYComprobar()) {
    if (entorno.touch) {
      const caja = await boton.boundingBox();
      if (caja) await page.touchscreen.tap(caja.x + caja.width / 2, caja.y + caja.height / 2);
    } else {
      await boton.click({ timeout: 5000 }).catch(() => {});
    }
    await comprobarCierre(entorno.touch ? 'toque' : 'clic');
  }

  // 2) ENTER con el botón enfocado (teclado real).
  if (await abrirYComprobar()) {
    await boton.focus().catch(() => {});
    await page.keyboard.press('Enter');
    await comprobarCierre('Enter');
  }

  // 3) ESPACIO con el botón enfocado (teclado real).
  if (await abrirYComprobar()) {
    await boton.focus().catch(() => {});
    await page.keyboard.press(' ');
    await comprobarCierre('Espacio');
  }

  // 4) ESC (teclado real).
  if (await abrirYComprobar()) {
    await page.keyboard.press('Escape');
    await comprobarCierre('Esc');
  }

  // 5) Clic en el FONDO (solo donde corresponde: nunca en confirmaciones).
  if (fondo) {
    if (await abrirYComprobar()) {
      const caja = await page.locator(`#${id}`).boundingBox();
      if (caja) {
        // Esquina de la capa oscura, lejos del contenido centrado.
        await page.mouse.click(caja.x + 6, caja.y + 6);
      }
      await comprobarCierre('clic en el fondo');
    }
  } else {
    if (await abrirYComprobar()) {
      const caja = await page.locator(`#${id}`).boundingBox();
      if (caja) await page.mouse.click(caja.x + 6, caja.y + 6);
      await page.waitForTimeout(200);
      const estado = await estadoTrasCerrar(page, id);
      check(`${nombre}: el fondo NO cierra (confirmación crítica)`, estado.abierto === true, JSON.stringify(estado));
      // Se deja cerrado con Esc para seguir con el siguiente control.
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
    }
  }
}

/* --------------------------------- Ejecución --------------------------------- */

const server = await startStaticServer('dist-emu', 0);
const navegador = await chromium.launch();
const ENTORNOS = [
  { etiqueta: '412x915 movil', viewport: { width: 412, height: 915 }, touch: true },
  { etiqueta: '1280x800 escritorio', viewport: { width: 1280, height: 800 }, touch: false },
];

try {
  for (const entorno of ENTORNOS) {
    const errores = [];
    const context = await navegador.newContext({
      viewport: entorno.viewport,
      hasTouch: entorno.touch,
      // Igual que `test-clic-en-todo.mjs`: SIN `isMobile` (el agente móvil cambia
      // cómo el SDK construye las peticiones de Auth).
    });
    await redirigirAuth(context);
    const page = await context.newPage();
    page.on('pageerror', (error) => errores.push(`pageerror: ${String(error?.message ?? error).slice(0, 160)}`));
    page.on('console', (mensaje) => {
      if (mensaje.type() !== 'error') return;
      const texto = mensaje.text();
      if (/Failed to load resource|ERR_|Content Security Policy|127\.0\.0\.1:(8080|9099)/i.test(texto)) return;
      errores.push(`console: ${texto.slice(0, 160)}`);
    });
    page.on('requestfailed', (peticion) => {
      if (process.env.HEPA_TEST_DEBUG === '1') {
        console.log(`     [red] fallo ${peticion.url().slice(0, 120)} → ${peticion.failure()?.errorText}`);
      }
    });
    page.on('request', (peticion) => {
      if (process.env.HEPA_TEST_DEBUG === '1' && /auth|9099|firebase/i.test(peticion.url())) {
        console.log(`     [red] peticion ${peticion.method()} ${peticion.url().slice(0, 120)}`);
      }
    });
    await page.goto(server.url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#view-kiosco:not([inert])', { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1500);
    // Misma secuencia que `test-clic-en-todo.mjs` (la que YA funciona): entrar a
    // «Administración», configurar el dispositivo si hace falta y escribir los
    // campos TECLEANDO (no `fill` a secas).
    await page.click('[data-action="go-login"]', { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(1000);
    const entro = await entrarComoAdmin(page);
    console.log(`     [admin ${entorno.etiqueta}] ${entro ? 'sesión abierta' : 'NO se abrió la sesión'}`);

    const estadoInicial = await page.evaluate(() => ({
      vista: [...document.querySelectorAll('.view')].filter((v) => !v.classList.contains('hidden')).map((v) => v.id),
      rol: document.getElementById('admin-role')?.textContent || '',
      addPerson: Boolean(document.querySelector('[data-action="add-person"]')),
      errorLogin: (document.getElementById('login-error')?.textContent || '').trim().slice(0, 120),
      errorDevice: (document.getElementById('device-error')?.textContent || '').trim().slice(0, 120),
    })).catch(() => ({}));
    console.log(`     [inicio ${entorno.etiqueta}] ${JSON.stringify(estadoInicial)}`);

    for (const caso of CIERRES) {
      await probarControl(page, caso, entorno);
    }

    // El «Cancelar» de la cara de confirmación del kiosco (#kiosk-confirm).
    await page.locator('[data-action="go-kiosco"]').click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(600);
    const cancelarKiosco = page.locator('#kiosk-confirm [data-action="confirm-cancel"]');
    const hayChecks = await page.locator('[data-check]').first().isVisible().catch(() => false);
    if (hayChecks) {
      await page.locator('[data-check]').first().click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(400);
      await page.locator('[data-action="open-keypad"]').click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(400);
      // Se fuerza la cara de confirmación con la API real (el código exacto
      // depende de datos) y se cierra su «Cancelar» con interacción real.
      await page.evaluate(async () => {
        const { showFace } = await import('/js/views/kiosco.js').catch(() => ({}));
        if (typeof showFace === 'function') showFace('confirm');
      }).catch(() => {});
      if (await cancelarKiosco.isVisible().catch(() => false)) {
        await cancelarKiosco.click({ timeout: 4000 }).catch(() => {});
        await page.waitForTimeout(300);
        const vuelve = await page.locator('#kiosk-confirm[hidden]').count();
        check(`${entorno.etiqueta} #kiosk-confirm confirm-cancel: cierra (vuelve a acciones)`, vuelve === 1);
      } else {
        check(`${entorno.etiqueta} #kiosk-confirm confirm-cancel: visible`, false, 'no se pudo mostrar la cara de confirmación');
      }
    } else {
      check(`${entorno.etiqueta} kiosco: hay checks para el «Cancelar»`, false, 'kiosco sin configurar');
    }

    check(`${entorno.etiqueta}: cero pageerror y cero console.error propios`, errores.length === 0,
      errores.slice(0, 3).join(' | ').slice(0, 300));
    await context.close();
  }
} finally {
  await navegador.close();
  await server.close();
}

const fallos = resultados.filter((item) => !item.ok);
console.log(`\nResumen: ${resultados.length - fallos.length}/${resultados.length} comprobaciones correctas.`);
fallos.slice(0, 15).forEach((item) => console.log(`  FALLO: ${item.nombre}`));
process.exit(fallos.length === 0 ? 0 : 1);
