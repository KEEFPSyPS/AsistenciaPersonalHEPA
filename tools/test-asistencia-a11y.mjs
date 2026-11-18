/* eslint-disable no-unsanitized/property --
 * Prueba de layout: el HTML de la fixture es constante y las filas las genera
 * `logRowMarkup` (con escape). No hay datos de usuario en este archivo.
 */
/**
 * Verificación de la vista de asistencias del panel (zona horaria y fila).
 *
 * Con el servidor de desarrollo en marcha (`npm run dev` o vite --port 5300):
 *
 *   node tools/test-asistencia-a11y.mjs http://127.0.0.1:5300/
 *
 * Comprueba, en 360, 412, 800, 1280 y 1920 px, en claro y oscuro:
 *  - no hay desbordamiento horizontal;
 *  - la hora (19:11) NO se solapa con ninguna insignia ni con el botón anular
 *    (incidente del 13/11: los triángulos rojos se montaban sobre la hora);
 *  - la hora mostrada es la del negocio (19:11), no la del equipo;
 *  - axe-core sin violaciones en la lista.
 *
 * Los datos de la app son de producción: aquí NO se consulta Firestore, se
 * pinta el markup real (`logRowMarkup`) con registros de ejemplo.
 *
 * Guarda capturas en `screenshots/` (ignorada por git):
 *   asistencia-<ancho>-<tema>-antes.png / -despues.png
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:5300/';
const OUT_DIR = path.resolve('screenshots');
const AXE_PATH = path.resolve('node_modules', 'axe-core', 'axe.min.js');
fs.mkdirSync(OUT_DIR, { recursive: true });

const WIDTHS = [
  { name: '360', width: 360, height: 800 },
  { name: '412', width: 412, height: 915 },
  { name: '800', width: 800, height: 1280 },
  { name: '1280', width: 1280, height: 800 },
  { name: '1920', width: 1920, height: 1080 },
];
const THEMES = ['light', 'dark'];

/** CSS del incidente (antes): bloque de hora `flex: none` con insignias encima. */
const BEFORE_CSS = [
  '.log-row { display: flex !important; gap: var(--space-2); }',
  '.log-row__cell { display: contents; }',
  '.log-row__time { font-size: var(--text-sm) !important; font-variant-numeric: normal !important; }',
  '.log-row__meta { flex-wrap: nowrap !important; overflow: visible !important; }',
].join('\n');

const FIXTURE = [
  '<ul class="log-list" style="max-height:none">',
  '  <li class="log-group">',
  '    <h3 class="log-group__title">Hoy · viernes, 13 de noviembre</h3>',
  '    <ul class="log-group__list" id="fixture-list"></ul>',
  '  </li>',
  '</ul>',
].join('\n');

const LOGS = [
  { id: 'a', personId: 'HEPA-001', personName: 'María Fernanda López Hernández', action: 'ENTRADA', origin: 'manual', clientTs: '2026-11-14T01:11:00Z', ts: '2026-11-13T23:11:00Z', syncStatus: 'synced' },
  { id: 'b', personId: 'HEPA-002', personName: 'Ana', action: 'COMIDA_SALIDA', origin: 'qr', clientTs: '2026-11-13T19:05:00Z', ts: '2026-11-13T19:05:10Z', syncStatus: 'pending' },
  { id: 'c', personId: 'HEPA-003', personName: 'Luis Ángel Ramírez', action: 'SALIDA', origin: 'qr', clientTs: '2026-11-14T00:59:00Z', ts: null, syncStatus: 'synced', canceled: true },
];

const results = [];

/** Pinta el markup REAL de la fila (misma función que usa el panel). */
async function paintFixture(page) {
  await page.evaluate(async (datos) => {
    const { logRowMarkup } = await import('/js/ui/render.js');
    document.body.innerHTML = datos.fixture;
    document.getElementById('fixture-list').innerHTML = datos.logs.map((log) => logRowMarkup({
      id: log.id,
      personId: log.personId,
      personName: log.personName,
      personRole: '',
      action: log.action,
      origin: log.origin,
      clientTs: Date.parse(log.clientTs),
      ts: log.ts ? Date.parse(log.ts) : null,
      syncStatus: log.syncStatus,
    }, { correction: log.canceled ? { motivo: 'Captura duplicada' } : null })).join('');
  }, { fixture: FIXTURE, logs: LOGS });
}

/** Mide solapes de la hora con insignias/botones y el desbordamiento. */
async function measure(page) {
  return page.evaluate(() => {
    const solapes = [];
    const choca = (a, b) => !(a.right <= b.left + 0.5 || b.right <= a.left + 0.5
      || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5);
    document.querySelectorAll('.log-row').forEach((row) => {
      const time = row.querySelector('.log-row__time');
      if (!time) return;
      const caja = time.getBoundingClientRect();
      row.querySelectorAll('.badge, .log-row__delete, .log-row__code, .log-row__name').forEach((otro) => {
        if (choca(caja, otro.getBoundingClientRect())) solapes.push(row.dataset.day + ': ' + otro.className);
      });
    });
    return {
      solapes,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      horas: Array.from(document.querySelectorAll('.log-row__time')).map((el) => el.textContent.trim()),
    };
  });
}

const browser = await chromium.launch();
const axeViolations = [];

for (const theme of THEMES) {
  for (const size of WIDTHS) {
    const contexto = {
      viewport: { width: size.width, height: size.height },
      colorScheme: theme,
    };
    const etiqueta = size.name + 'px ' + theme;

    const context = await browser.newContext(contexto);
    const page = await context.newPage();
    const errores = [];
    page.on('pageerror', (error) => errores.push(String(error.message)));
    await page.goto(url, { waitUntil: 'load' });
    await paintFixture(page);

    const medidas = await measure(page);
    check(etiqueta + ': la hora es 19:11 (no 17:11)', medidas.horas[0] === '19:11', medidas.horas[0]);
    check(etiqueta + ': sin desbordamiento horizontal', medidas.overflowX <= 0, medidas.overflowX + 'px');
    check(etiqueta + ': la hora no se solapa con insignias ni botones', medidas.solapes.length === 0, medidas.solapes.join(' | '));
    check(etiqueta + ': sin errores de página', errores.length === 0, errores.join(' | '));

    // Capturas: «después» (markup y CSS nuevos) y «antes» (CSS del incidente).
    await page.screenshot({ path: path.join(OUT_DIR, 'asistencia-' + size.name + '-' + theme + '-despues.png'), fullPage: true });
    await page.addStyleTag({ content: BEFORE_CSS });
    await page.screenshot({ path: path.join(OUT_DIR, 'asistencia-' + size.name + '-' + theme + '-antes.png'), fullPage: true });
    await context.close();

    if (fs.existsSync(AXE_PATH)) {
      const axeContext = await browser.newContext(contexto);
      const axePage = await axeContext.newPage();
      await axePage.goto(url, { waitUntil: 'load' });
      await paintFixture(axePage);
      await axePage.addScriptTag({ path: AXE_PATH });
      await axePage.evaluate(async () => {
        window.__axe = await window.axe.run(document.querySelector('#fixture-list'), {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        });
      });
      const violations = await axePage.evaluate(() => window.__axe.violations.map((v) => v.id + ' (' + v.nodes.length + ')'));
      violations.forEach((v) => axeViolations.push(etiqueta + ': ' + v));
      await axeContext.close();
    }
  }
}

await browser.close();

check('axe sin violaciones en la lista', axeViolations.length === 0, axeViolations.join(' | '));

const fallos = results.filter((item) => !item.ok);
console.log('\n' + (results.length - fallos.length) + '/' + results.length + ' comprobaciones correctas.');
if (fallos.length > 0) process.exitCode = 1;

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log((ok ? 'OK    ' : 'FALLA ') + name + (detail ? ' -- ' + detail : ''));
}
