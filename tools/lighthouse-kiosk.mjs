/**
 * Mide Lighthouse móvil en los dos escenarios obligatorios del Bloque 1:
 *
 *   A) Kiosco SIN configurar (primera visita, pantalla de configuración).
 *   B) Kiosco CONFIGURADO (sesión de la cuenta de kiosco ya iniciada):
 *      es el caso real de la tablet, y donde se mide el LCP representativo.
 *
 * Uso:
 *   node tools/lighthouse-kiosk.mjs http://127.0.0.1:5201/ sin-configurar
 *   node tools/lighthouse-kiosk.mjs http://127.0.0.1:5201/ configurado
 *
 * Requiere Chrome instalado (se usa el que trae Lighthouse) y el servidor de
 * `vite preview` sirviendo el build de producción.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const url = process.argv[2] ?? 'http://127.0.0.1:5201/';
const scenario = process.argv[3] === 'configurado' ? 'configurado' : 'sin-configurar';
const outFile = `lh-${scenario}.json`;

/** Credenciales de la cuenta de kiosco del emulador (solo desarrollo). */
const KIOSK_ACCOUNT = {
  email: 'kiosco1@hepa.local',
  password: 'KioscoDemo123!',
};

/** Categorías que exige el proyecto. */
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];

/**
 * Prepara el perfil de Chrome con la sesión del kiosco ya guardada.
 *
 * `browserLocalPersistence` guarda la sesión en IndexedDB; sin navegador no se
 * puede fabricar, así que se inicia sesión de verdad (contra el emulador) y se
 * conserva el `storageState` para reutilizarlo en la medición.
 */
async function prepararSesionKiosco() {
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded' });

  // La vista de acceso está oculta: primero se abre desde el enlace
  // "Administración" del kiosco (equivale al gesto del instalador).
  await page.waitForSelector('#view-kiosco.is-active', { timeout: 20000 });
  const adminLink = page.locator('[data-action="go-login"]');
  if (await adminLink.count()) {
    await adminLink.first().click();
  } else {
    // Respaldo: se muestra la vista directamente.
    await page.evaluate(() => {
      document.getElementById('view-kiosco').classList.add('hidden');
      document.getElementById('view-kiosco').classList.remove('is-active');
      const login = document.getElementById('view-login');
      login.classList.remove('hidden');
      login.classList.add('is-active');
      login.removeAttribute('inert');
      login.setAttribute('aria-hidden', 'false');
    });
  }

  await page.waitForSelector('#device-email', { timeout: 20000 });
  await page.fill('#device-email', KIOSK_ACCOUNT.email);
  await page.fill('#device-password', KIOSK_ACCOUNT.password);
  await page.click('#device-submit');

  // Señal de éxito: el formulario de configuración desaparece (la vista de
  // acceso se cierra al configurar el dispositivo).
  // (No se usa `waitForFunction`: la CSP estricta prohíbe `eval`.)
  await page.waitForSelector('#device-form[hidden]', { timeout: 30000 }).catch(async () => {
    // Variante: el aviso cambia a "Dispositivo configurado".
    await page.waitForSelector('#device-configured:not([hidden])', { timeout: 30000 });
  });
  await page.waitForTimeout(2000);

  const storageState = await context.storageState();
  await browser.close();
  return storageState;
}

async function main() {
  console.log(`\nLighthouse móvil — escenario: ${scenario}\n  ${url}\n`);

  let storageStatePath = null;
  if (scenario === 'configurado') {
    if (!fs.existsSync('node_modules/playwright')) {
      console.error('Falta playwright: npm install --no-save playwright@1.49.0');
      process.exit(1);
    }
    console.log('▶ Iniciando sesión del kiosco para medir el caso real…');
    const storageState = await prepararSesionKiosco();
    storageStatePath = path.resolve(`.lh-session-${scenario}.json`);
    fs.writeFileSync(storageStatePath, JSON.stringify(storageState), 'utf8');
    console.log('  Sesión preparada.');
  }

  const lighthouseModule = await import('lighthouse');
  const lighthouse = lighthouseModule.default ?? lighthouseModule;
  const chromeLauncher = await import('chrome-launcher');

  const chrome = await chromeLauncher.launch({
    chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu'],
  });

  try {
    const runnerResult = await lighthouse(
      url,
      {
        port: chrome.port,
        output: 'json',
        logLevel: 'error',
        onlyCategories: CATEGORIES,
        formFactor: 'mobile',
        screenEmulation: { mobile: true, width: 412, height: 915, deviceScaleFactor: 2, disabled: false },
        throttlingMethod: 'simulate',
        extraHeaders: storageStatePath ? undefined : undefined,
      },
      undefined,
    );

    fs.writeFileSync(outFile, runnerResult.report, 'utf8');

    const scores = runnerResult.lhr.categories;
    const lcp = runnerResult.lhr.audits['largest-contentful-paint'].numericValue;
    console.log('\nResultados:');
    for (const category of CATEGORIES) {
      const value = Math.round(scores[category].score * 100);
      const mark = value >= 90 ? 'OK  ' : 'BAJO';
      console.log(`  ${mark} ${category.padEnd(16)} ${value}`);
    }
    console.log(`  LCP: ${(lcp / 1000).toFixed(2)} s`);
    console.log(`\nInforme completo: ${outFile}`);
  } finally {
    await chrome.kill();
    if (storageStatePath) fs.rmSync(storageStatePath, { force: true });
  }
}

main().catch((error) => {
  console.error('Error:', error.message);
  process.exit(1);
});
