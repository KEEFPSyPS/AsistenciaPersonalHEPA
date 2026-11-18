/**
 * Lighthouse móvil del panel de asistencias (uso local).
 *
 * Uso (con el servidor de desarrollo en marcha):
 *   node tools/lighthouse-historial.mjs http://127.0.0.1:5173/
 *
 * Mide el panel con la vista «Asistencias» abierta y 60 filas pintadas (el
 * tramo inicial de la lista), con la emulación móvil de Lighthouse. Compara
 * con el umbral de Rendimiento >= 90 y guarda el informe en `screenshots/`
 * (ignorada por git).
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import lighthouse from 'lighthouse';

const url = process.argv[2] ?? 'http://127.0.0.1:5173/';
const OUT = path.resolve('screenshots');
fs.mkdirSync(OUT, { recursive: true });
const CHROME = process.env.CHROME_PATH
  ?? path.join(process.env.USERPROFILE ?? process.env.HOME ?? '', 'AppData', 'Local', 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe');

// Prepara el panel con la lista poblada en un perfil de usuario real.
const userDataDir = path.join(OUT, '.lh-profile');
const preparar = await chromium.launchPersistentContext(userDataDir, {
  executablePath: CHROME,
  viewport: { width: 412, height: 915 },
  args: ['--remote-debugging-port=9333'],
});
const page = await preparar.newPage();
await page.goto(url, { waitUntil: 'load' });
if (process.argv.includes('--paint')) {
  // Build: no hay módulos sueltos; se muestra el panel y se pinta la lista
  // directamente en el DOM (el bundle ya está cargado en la página).
  await page.evaluate(() => {
    document.querySelectorAll('.view').forEach((v) => {
      v.setAttribute('hidden', '');
      v.classList.add('hidden');
      v.setAttribute('inert', '');
    });
    const admin = document.getElementById('view-admin');
    admin.removeAttribute('hidden');
    admin.classList.remove('hidden');
    admin.removeAttribute('inert');
    admin.classList.add('is-active');
  });
} else {
  await page.evaluate(async () => {
    const { showView } = await import('/js/ui/views.js');
    showView('admin');
    const { state } = await import('/js/state.js');
    const { markLogsLoaded, renderLogs } = await import('/js/views/admin.js');
    const base = Date.parse('2026-11-14T01:11:00Z');
    state.logs = Array.from({ length: 60 }, (_, i) => ({
      id: 'lh' + i,
      personId: 'HEPA-' + (100 + (i % 20)),
      personName: 'PERSONA NUMERO ' + i,
      action: ['ENTRADA', 'COMIDA_SALIDA', 'COMIDA_REGRESO', 'SALIDA'][i % 4],
      origin: i % 2 ? 'qr' : 'manual',
      clientTs: base - i * 60000,
      ts: base - i * 60000 + 5000,
      syncStatus: 'synced',
      deviceId: 'device_1',
    }));
    markLogsLoaded();
    renderLogs();
    await new Promise((r) => setTimeout(r, 300));
  });
}

const resultado = await lighthouse(url, {
  port: 9333,
  output: 'json',
  onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
  formFactor: 'mobile',
  screenEmulation: { mobile: true, width: 412, height: 915, deviceScaleFactor: 2, disabled: false },
  throttlingMethod: 'simulate',
});
await preparar.close();

const puntajes = Object.fromEntries(Object.entries(resultado.lhr.categories).map(([id, c]) => [id, Math.round(c.score * 100)]));
fs.writeFileSync(path.join(OUT, 'lighthouse-historial.json'), JSON.stringify(resultado.lhr, null, 1));
console.log(JSON.stringify(puntajes));
if (puntajes.performance < 90) process.exitCode = 1;
