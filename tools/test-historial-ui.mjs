/**
 * Pruebas de la vista del HISTORIAL DE ASISTENCIAS (Panel > Asistencias).
 *
 * Uso normal (sin Firestore, con datos de ejemplo pintados con el markup real):
 *   npm run dev            (o vite en 127.0.0.1:5173)
 *   node tools/test-historial-ui.mjs http://127.0.0.1:5173/
 *
 * Uso contra el EMULADOR (datos sembrados con `node scripts/seed-historial-ui.mjs`):
 *   npm run emu            + npm run build:emu + servidor de `dist-emu`
 *   node tools/test-historial-ui.mjs http://127.0.0.1:5310/ --live
 *
 * Comprueba en 360, 412, 800, 1280 y 1920 px, claro y oscuro:
 *  - la hora mostrada es la del negocio (19:11, no 17:11) y solo la hora;
 *  - NO hay solapes entre la hora, las insignias de estado y la fecha/día
 *    (cajas delimitadoras reales);
 *  - no hay desbordamiento horizontal ni elementos fuera de la pantalla;
 *  - la primera fila se ve sin desplazarse (la lista es lo primero);
 *  - axe-core sin violaciones en la lista y en el detalle;
 *  - el detalle abre con Enter, cierra con Esc y devuelve el foco a la fila.
 *
 * Capturas ANTES/DESPUÉS en `screenshots/` (ignorada por git).
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:5173/';
const LIVE = process.argv.includes('--live');
const OUT = path.resolve('screenshots');
const AXE = path.resolve('node_modules', 'axe-core', 'axe.min.js');
fs.mkdirSync(OUT, { recursive: true });

const SIZES = [
  { name: '360', width: 360, height: 800 },
  { name: '412', width: 412, height: 915 },
  { name: '800', width: 800, height: 1280 },
  { name: '1280', width: 1280, height: 800 },
  { name: '1920', width: 1920, height: 1080 },
];
const THEMES = ['light', 'dark'];

/** Instante real del incidente (13/11/2026, 19:11 en México): documentación. */
void Date.parse('2026-11-14T01:11:00Z');

/** Casos pedidos: nombre de 4 palabras, palabra larguísima, 3 días, estados. */
const LOGS = [
  { id: 'a1', personId: 'HEPA-101', personName: 'LUIS RAMON ORNELAS HERRERA', action: 'COMIDA_REGRESO', origin: 'manual', at: '2026-11-14T01:11:00Z', sync: 'synced' },
  { id: 'a2', personId: 'HEPA-102', personName: 'WENCESLAOLOQUESEA', action: 'ENTRADA', origin: 'qr', at: '2026-11-14T01:09:00Z', sync: 'pending' },
  { id: 'a3', personId: 'HEPA-103', personName: 'ANA DEL CARMEN DE LA CRUZ', action: 'SALIDA', origin: 'qr', at: '2026-11-14T00:58:00Z', sync: 'synced', cancel: 'Registro duplicado' },
  { id: 'a4', personId: 'HEPA-104', personName: 'JOSE PEREZ', action: 'ENTRADA', origin: 'manual', at: '2026-11-14T00:55:00Z', sync: 'rejected' },
  { id: 'a5', personId: 'HEPA-105', personName: 'MARIA FERNANDA LOPEZ HERNANDEZ', action: 'COMIDA_SALIDA', origin: 'qr', at: '2026-11-13T19:05:00Z', sync: 'synced' },
  { id: 'a6', personId: 'HEPA-106', personName: 'PEDRO SANCHEZ', action: 'ENTRADA', origin: 'qr', at: '2026-11-12T15:00:00Z', sync: 'synced' },
];

/** CSS del incidente (recuadro de anular sobre la hora): solo para el «antes». */
const BEFORE_CSS = [
  '.log-row { display: flex !important; align-items: center; }',
  '.log-row__body { flex: 1 1 auto; overflow: visible !important; }',
  '.log-row__time { flex: none; margin-left: auto; padding-right: 2.5rem; }',
].join('\n');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail: detail ?? '' });
  console.log((ok ? 'OK    ' : 'FALLA ') + name + (detail ? ' -- ' + detail : ''));
}

/** Pinta la lista con el markup REAL de la app (o con los datos del emulador). */
async function paint(page) {
  if (LIVE) {
    // Con emulador: el panel ya tiene datos; solo se espera a que haya filas.
    await page.evaluate(async () => {
      const { showView } = await import('/js/ui/views.js');
      showView('admin');
    });
    await page.waitForSelector('.log-row', { timeout: 15000 }).catch(() => null);
    return;
  }
  await page.evaluate(async (logs) => {
    const { showView } = await import('/js/ui/views.js');
    showView('admin');
    const { state } = await import('/js/state.js');
    const { markLogsLoaded, renderLogs } = await import('/js/views/admin.js');
    const registros = logs.map((log) => ({
      id: log.id,
      personId: log.personId,
      personName: log.personName,
      action: log.action,
      origin: log.origin,
      clientTs: Date.parse(log.at),
      ts: Date.parse(log.at) + 5000,
      syncStatus: log.sync,
      errorCode: log.sync === 'rejected' ? 'permission-denied' : '',
      deviceId: 'device_tablet_2001',
    }));
    // Como la app real: los datos viven en `state.logs`, la lista se pinta con
    // `renderLogs()` y el detalle busca el registro ahí.
    state.logs = registros;
    state.filteredLogs = null;
    state.corrections = new Map(
      logs.filter((log) => log.cancel).map((log) => [log.id, { logId: log.id, motivo: log.cancel }]),
    );
    markLogsLoaded();
    renderLogs();
    document.getElementById('logs-count').textContent = logs.length + ' registros';
  }, LOGS);
  await page.waitForTimeout(150);
}


/** Mide solapes, desbordes y visibilidad de la primera fila. */
async function medir(page) {
  return page.evaluate(() => {
    const choca = (a, b) => !(a.right <= b.left + 0.5 || b.right <= a.left + 0.5
      || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5);
    const solapes = [];
    document.querySelectorAll('.log-row').forEach((row) => {
      const cajas = [];
      const hora = row.querySelector('.log-row__time');
      if (hora) cajas.push(['hora', hora.getBoundingClientRect()]);
      row.querySelectorAll('.log-state, .log-row__code, .log-row__name, .chip-badge--origin').forEach((o, i) => {
        cajas.push(['contenido' + i, o.getBoundingClientRect()]);
      });
      for (let i = 0; i < cajas.length; i += 1) {
        for (let j = i + 1; j < cajas.length; j += 1) {
          if (choca(cajas[i][1], cajas[j][1])) {
            solapes.push(row.dataset.logId + ': ' + cajas[i][0] + '/' + cajas[j][0]);
          }
        }
      }
    });
    const fuera = [];
    document.querySelectorAll('.log-row__time, .log-state, .log-row__name, .log-row__code').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.left < -0.5 || r.right > window.innerWidth + 0.5) fuera.push(el.className);
    });
    const primera = document.querySelector('.log-row');
    const r = primera ? primera.getBoundingClientRect() : null;
    return {
      solapes,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      fuera,
      horas: Array.from(document.querySelectorAll('.log-row__time')).map((el) => el.textContent.trim()),
      fechasEnFila: document.querySelectorAll('.log-row .log-row__date').length,
      primeraVisible: r ? r.top >= 0 && r.top < window.innerHeight : false,
      primeraTop: r ? Math.round(r.top) : null,
      ariaPrimera: primera ? primera.getAttribute('aria-label') : '',
    };
  });
}

/** Ejecuta axe-core sobre un selector. */
async function axe(page, selector) {
  await page.addScriptTag({ path: AXE });
  return page.evaluate(async (sel) => {
    const resultado = await window.axe.run(document.querySelector(sel), {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
    return resultado.violations.map((v) => v.id + '(' + v.nodes.length + ')');
  }, selector);
}

const browser = await chromium.launch();
const violaciones = [];

for (const theme of THEMES) {
  for (const size of SIZES) {
    const etiqueta = size.name + 'px ' + theme;
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      colorScheme: theme,
    });
    const page = await context.newPage();
    const errores = [];
    page.on('pageerror', (e) => errores.push(String(e.message)));
    await page.goto(url, { waitUntil: 'load' });
    await paint(page);

    const m = await medir(page);
    check(etiqueta + ': hora del negocio (19:11, no 17:11)', LIVE ? m.horas.length > 0 : m.horas[0] === '19:11', m.horas.slice(0, 2).join(','));
    check(etiqueta + ': sin solapes hora/insignias/nombre', m.solapes.length === 0, m.solapes.join(' | '));
    check(etiqueta + ': sin desbordamiento horizontal', m.overflowX <= 0, m.overflowX + 'px');
    check(etiqueta + ': ningún elemento fuera de la pantalla', m.fuera.length === 0, m.fuera.join(' | '));
    if (!LIVE) {
      check(etiqueta + ': la fecha no se repite en cada fila', m.fechasEnFila === 0, String(m.fechasEnFila));
      check(etiqueta + ': nombre propio y estado en el aria-label', /Luis Ramon Ornelas Herrera/.test(m.ariaPrimera), m.ariaPrimera);
    }
    check(etiqueta + ': la primera fila se ve sin desplazarse', m.primeraVisible, 'top=' + m.primeraTop);
    check(etiqueta + ': sin errores de página propios', errores.filter((e) => !/firestore|auth|emulator|ERR_|network/i.test(e)).length === 0, errores.join(' | '));

    await page.screenshot({ path: path.join(OUT, 'historial-' + size.name + '-' + theme + '-despues.png') });
    await page.addStyleTag({ content: BEFORE_CSS });
    await page.screenshot({ path: path.join(OUT, 'historial-' + size.name + '-' + theme + '-antes.png') });

    await page.reload({ waitUntil: 'load' });
    await paint(page);
    violaciones.push(...(await axe(page, '.log-card')).map((v) => etiqueta + ' lista: ' + v));
    check(etiqueta + ': tras recargar, el panel sigue con datos', (await page.locator('.log-row').count()) > 0);

    if (!LIVE) {
      // 1) Clic en la fila → abre el detalle.
      await page.locator('.log-row').first().click();
      await page.waitForTimeout(250);
      const abreClic = await page.evaluate(() => document.getElementById('modal-log')?.classList.contains('is-open') ?? false);
      check(etiqueta + ': clic abre el detalle', abreClic);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);

      // 2) Teclado: foco en la fila + Enter → abre; Esc → cierra y devuelve el foco.
      const fila = page.locator('.log-row').first();
      await fila.focus();
      const enfocada = await page.evaluate(() => document.activeElement?.classList.contains('log-row') ?? false);
      check(etiqueta + ': la fila recibe el foco con el teclado', enfocada);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(250);
      const abierto = await page.evaluate(() => document.getElementById('modal-log')?.classList.contains('is-open') ?? false);
      await page.screenshot({ path: path.join(OUT, 'historial-detalle-' + size.name + '-' + theme + '.png') });
      violaciones.push(...(await axe(page, '#modal-log')).map((v) => etiqueta + ' detalle: ' + v));
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      const cerrado = await page.evaluate(() => !document.getElementById('modal-log')?.classList.contains('is-open'));
      const focoDevuelto = await page.evaluate(() => document.activeElement?.classList.contains('log-row') ?? false);
      check(etiqueta + ': Enter abre el detalle', abierto);
      check(etiqueta + ': Esc cierra el detalle y devuelve el foco', cerrado && focoDevuelto);
    }
    await context.close();
  }
}

// Casos «sin registros» y «1000 registros» (sin emulador).
if (!LIVE) {
  for (const theme of THEMES) {
    const context = await browser.newContext({ viewport: { width: 360, height: 800 }, colorScheme: theme });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'load' });
    const vacio = await page.evaluate(async () => {
      const { showView } = await import('/js/ui/views.js');
      showView('admin');
      const { markLogsLoaded, renderLogs } = await import('/js/views/admin.js');
      const { state } = await import('/js/state.js');
      state.logs = [];
      markLogsLoaded();
      renderLogs();
      await new Promise((r) => setTimeout(r, 100));
      return {
        texto: document.getElementById('logs-container').textContent.replace(/\s+/g, ' ').trim(),
        boton: Boolean(document.querySelector('[data-action="clear-filters"]')),
      };
    });
    check('0 registros ' + theme + ': mensaje y botón «Limpiar filtros»', /Sin registros/.test(vacio.texto) && vacio.boton, vacio.texto.slice(0, 70));
    await page.screenshot({ path: path.join(OUT, 'historial-vacio-' + theme + '.png') });

    const mil = await page.evaluate(async () => {
      const { markLogsLoaded, renderLogs } = await import('/js/views/admin.js');
      const { state } = await import('/js/state.js');
      const base = Date.parse('2026-11-14T01:11:00Z');
      state.logs = Array.from({ length: 1000 }, (_, i) => ({
        id: 'm' + i,
        personId: 'HEPA-' + (100 + (i % 40)),
        personName: 'PERSONA NUMERO ' + i,
        action: ['ENTRADA', 'COMIDA_SALIDA', 'COMIDA_REGRESO', 'SALIDA'][i % 4],
        origin: i % 2 ? 'qr' : 'manual',
        clientTs: base - i * 60000,
        ts: base - i * 60000 + 5000,
        syncStatus: 'synced',
        deviceId: 'device_1',
      }));
      const inicio = performance.now();
      markLogsLoaded();
      renderLogs();
      const pintado = performance.now() - inicio;
      await new Promise((r) => setTimeout(r, 100));
      return { filas: document.querySelectorAll('.log-row').length, botonMas: !document.getElementById('log-more').hidden, pintado: Math.round(pintado) };
    });
    check('1000 registros ' + theme + ': tramo inicial y «Cargar más»', mil.filas > 0 && mil.filas < 1000 && mil.botonMas, mil.filas + ' filas, ' + mil.pintado + ' ms');
    check('1000 registros ' + theme + ': el tramo se pinta rápido (<400 ms)', mil.pintado < 400, mil.pintado + ' ms');
    const t0 = Date.now();
    await page.click('#load-more-logs').catch(() => null);
    check('1000 registros ' + theme + ': «Cargar más» responde rápido (<1 s)', Date.now() - t0 < 1000, (Date.now() - t0) + ' ms');
    await page.screenshot({ path: path.join(OUT, 'historial-1000-' + theme + '.png') });
    await context.close();
  }
}

const browserFiltros = await chromium.launch();
const violacionesFiltros = [];
if (!LIVE) {
  const context = await browserFiltros.newContext({ viewport: { width: 360, height: 800 }, colorScheme: 'light' });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(async () => {
    const { showView } = await import('/js/ui/views.js');
    showView('admin');
    // Como la app al arrancar: pinta los chips y colapsa el panel en móvil.
    const { renderFilterChips } = await import('/js/views/admin.js');
    renderFilterChips();
  });
  await page.waitForTimeout(300);

  const inicial = await page.evaluate(() => ({
    resumen: document.getElementById('filters-summary').textContent,
    chips: Array.from(document.querySelectorAll('#filter-actions .chip, #filter-origins .chip')).map((c) => c.textContent.trim()),
    expandido: document.getElementById('filters-toggle').getAttribute('aria-expanded'),
    cuerpoVisible: !document.getElementById('filters-body').hidden,
    menuOculto: document.getElementById('export-menu-list').hidden,
    botones: document.querySelectorAll('.filters__actions .btn').length,
    exportarBloqueadoSinSesion: document.getElementById('export-toggle').disabled,
  }));
  check('filtros: resumen de una línea con «Todos»', /Todos los checks/.test(inicial.resumen) && /QR y Manual/.test(inicial.resumen), inicial.resumen);
  check('filtros: un solo chip «Todos» por grupo (no cuatro azules)', inicial.chips.length === 2, inicial.chips.join(' | '));
  check('filtros: en móvil arrancan colapsados', inicial.expandido === 'false' && !inicial.cuerpoVisible);
  check('exportación: un solo botón «Exportar» con menú cerrado', inicial.menuOculto && inicial.botones === 3, 'botones=' + inicial.botones);
  check('exportación: sin sesión de administrador el botón está bloqueado', inicial.exportarBloqueadoSinSesion === true);

  await page.click('#filters-toggle');
  const abiertoPanel = await page.evaluate(() => ({
    expandido: document.getElementById('filters-toggle').getAttribute('aria-expanded'),
    visible: !document.getElementById('filters-body').hidden,
  }));
  check('filtros: el botón los expande', abiertoPanel.expandido === 'true' && abiertoPanel.visible);

  await page.evaluate(() => document.getElementById('filters-toggle').click());
  await page.waitForTimeout(100);
  check('filtros: el botón los vuelve a cerrar', await page.evaluate(() => document.getElementById('filters-body').hidden));
  await page.evaluate(() => document.getElementById('filters-toggle').click());
  await page.waitForTimeout(100);
  check('filtros: al expandir, «Exportar» queda visible', await page.evaluate(() => Boolean(document.getElementById('export-toggle').offsetParent)));

  // Sesión de administrador simulada: habilita «Exportar» igual que la app
  // (main.js aplica `data-require-admin` cuando hay sesión de staff).
  await page.evaluate(() => {
    document.querySelectorAll('[data-require-admin]').forEach((el) => {
      el.disabled = false;
      el.classList.remove('is-restricted');
      el.setAttribute('aria-disabled', 'false');
    });
  });
  await page.evaluate(() => document.getElementById('export-toggle').focus());
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  const menuAbierto = await page.evaluate(() => ({
    visible: !document.getElementById('export-menu-list').hidden,
    expandido: document.getElementById('export-toggle').getAttribute('aria-expanded'),
    items: Array.from(document.querySelectorAll('#export-menu-list [role="menuitem"]')).map((b) => b.textContent.trim()),
    focoEnItem: document.activeElement?.closest?.('.export-menu') ? document.activeElement.textContent.trim() : 'fuera',
  }));
  check('exportación: el menú muestra Excel, PDF y Compartir', menuAbierto.visible && menuAbierto.expandido === 'true' && menuAbierto.items.length === 3, menuAbierto.items.join(' | '));
  check('exportación: al abrir, el foco va al primer ítem del menú', menuAbierto.focoEnItem === 'Excel (.xlsx)', String(menuAbierto.focoEnItem));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  check('exportación: Esc cierra el menú', await page.evaluate(() => document.getElementById('export-menu-list').hidden));

  // Un chip inactivo se muestra como contorno (sin la clase is-active): se
  // despliega el grupo y se marca un tipo concreto (simula elegir un check).
  await page.evaluate(async () => {
    const { renderFilterChips } = await import('/js/views/admin.js');
    const host = document.getElementById('filter-actions');
    host.innerHTML = `
      <label class="chip"><input type="checkbox" class="filter-action" value="ENTRADA"> Entrada</label>
      <label class="chip"><input type="checkbox" class="filter-action" value="SALIDA"> Salida</label>`;
    host.querySelector('input[value="ENTRADA"]').checked = true;
    renderFilterChips();
  });
  await page.waitForTimeout(150);
  const trasMarcar = await page.evaluate(() => ({
    activos: document.querySelectorAll('#filter-actions .chip.is-active').length,
    total: document.querySelectorAll('#filter-actions .chip').length,
    resumen: document.getElementById('filters-summary').textContent,
  }));
  check('filtros: activo = relleno, inactivo = contorno', trasMarcar.activos < trasMarcar.total && trasMarcar.total >= 4, trasMarcar.activos + '/' + trasMarcar.total);
  check('filtros: el resumen refleja la selección', /Entrada/.test(trasMarcar.resumen), trasMarcar.resumen);

  // Estado de error de la lista.
  const error = await page.evaluate(async () => {
    const { renderLogsError } = await import('/js/views/admin.js');
    renderLogsError();
    await new Promise((r) => setTimeout(r, 100));
    return document.getElementById('logs-container').textContent.replace(/\s+/g, ' ').trim();
  });
  check('error: mensaje claro con «Reintentar»', /No se pudieron cargar/.test(error) && /Reintentar/.test(error), error.slice(0, 60));
  await page.screenshot({ path: path.join(OUT, 'historial-filtros-error.png') });
  violacionesFiltros.push(...(await axe(page, '#panel-logs')).map((v) => 'filtros (360, claro): ' + v));
  await context.close();
}
await browserFiltros.close();

check('axe sin violaciones (lista y detalle)', violaciones.length === 0, violaciones.join(' | '));
check('axe sin violaciones (filtros y exportación)', violacionesFiltros.length === 0, violacionesFiltros.join(' | '));

const fallos = results.filter((r) => !r.ok);
console.log('\n' + (results.length - fallos.length) + '/' + results.length + ' comprobaciones correctas.');
if (fallos.length) process.exitCode = 1;


