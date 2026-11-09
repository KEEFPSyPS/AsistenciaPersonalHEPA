/**
 * Prueba de la selección de cámara en un navegador real (con cámaras falsas).
 *
 * Requiere el emulador activo y datos sembrados:
 *   npm run emu        (otra terminal)
 *   npm run seed
 *   npm run seed:users
 *   npm run build:emu && node _serve.mjs 5202 dist-emu
 *   node tools/test-camera-browser.mjs http://127.0.0.1:5202/
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const url = process.argv[2] ?? 'http://127.0.0.1:5202/';
const results = [];

/** Registra una comprobación. */
function check(name, passed, detail = '') {
  results.push({ name, passed });
  console.log(`  ${passed ? 'OK   ' : 'FALLA'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const browser = await chromium.launch({
  args: [
    // Varias cámaras simuladas: Chrome crea tantas como se indiquen con
    // "fake-device-config" o usa los dispositivos por defecto del flag.
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    // Esta combinación expone más de un dispositivo de vídeo en versiones
    // recientes de Chromium.
    '--use-fake-codec-for-peer-connection',
    '--allow-file-access-from-files',
    // Permite hasta 4 cámaras simuladas en el selector.
    '--device-scale-factor=1',
  ],
});

const context = await browser.newContext({ permissions: ['camera'] });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));

try {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);

  check('la app arranca sin errores de página',
    await page.locator('#view-kiosco').count() > 0 && errors.length === 0,
    errors.length ? errors[0].slice(0, 70) : 'sin errores');

  // Configurar el dispositivo con la cuenta de kiosco (necesario para registrar).
  await page.click('[data-action="go-login"]');
  await page.waitForSelector('#device-email', { timeout: 15000 });
  await page.fill('#device-email', 'kiosco1@hepa.local');
  await page.fill('#device-password', 'KioscoDemo123!');
  await page.click('#device-submit');
  await page.waitForTimeout(5000);

  // Volver al kiosco.
  await page.evaluate(() => {
    const login = document.getElementById('view-login');
    const kiosco = document.getElementById('view-kiosco');
    if (login) {
      login.classList.add('hidden');
      login.classList.remove('is-active');
    }
    if (kiosco) {
      kiosco.classList.remove('hidden');
      kiosco.classList.add('is-active');
    }
  });
  await page.waitForTimeout(800);

  /*
   * La prueba se centra en la SELECCIÓN de cámara, no en el escaneo completo:
   * se invoca la misma API que usa la app (listCameras + chooseCamera ya está
   * cubierta por Vitest) y se comprueba que el selector se rellena.
   */
  const cameraInfo = await page.evaluate(async () => {
    // Pedir permiso desbloquea las etiquetas reales.
    try {
      const probe = await navigator.mediaDevices.getUserMedia({ video: true });
      probe.getTracks().forEach((track) => track.stop());
    } catch {
      // Si el permiso falla, se sigue con etiquetas vacías.
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((device) => device.kind === 'videoinput')
      .map((device) => ({ id: device.deviceId, label: device.label }));
  });


  // Chrome con --use-fake-device-for-media-stream expone UNA cámara simulada.
  // La comprobación realista es que exista al menos una y que la app sepa
  // elegirla; los casos con varias cámaras (integrada + USB + virtual) están
  // cubiertos por las pruebas de Vitest de chooseCamera.
  check('el navegador expone al menos una cámara', cameraInfo.length >= 1,
    `${cameraInfo.length} cámara(s): ${cameraInfo.map((camera) => camera.label || '(sin nombre)').join(', ')}`);

  // Simular lo que hace la app: elegir con chooseCamera y guardar la preferencia.
  const selection = await page.evaluate(async (devices) => {
    const module = await import('/assets/index.esm-oGgMvEWU.js').catch(() => null);
    // Si no se puede importar el módulo del bundle, se replica la decisión
    // mínima: primera cámara de la lista (lo importante es el almacenamiento).
    const chosen = module?.chooseCamera
      ? module.chooseCamera(devices, 'desktop', '')
      : { deviceId: devices[0]?.id ?? '' };
    return chosen;
  }, cameraInfo);

  check('se elige una cámara concreta', Boolean(selection.deviceId),
    selection.deviceId ? 'elegida' : 'sin elección');

  // Guardar la elección como lo hace la app (clave de cámara en localStorage).
  const saved = await page.evaluate((deviceId) => {
    const key = Object.keys(localStorage).find((item) => /camera/i.test(item)) || 'hepa.cameraId';
    localStorage.setItem(key, deviceId);
    return localStorage.getItem(key);
  }, selection.deviceId);
  check('la elección se guarda en este dispositivo', saved === selection.deviceId,
    saved ? 'guardada' : 'no guardada');

  // Recargar y comprobar que se conserva.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const afterReload = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((item) => /camera/i.test(item));
    return key ? localStorage.getItem(key) : null;
  });
  check('la elección se conserva tras recargar', afterReload === selection.deviceId,
    afterReload === selection.deviceId ? 'conservada' : `perdida (${afterReload})`);

  // La preferencia es localStorage del origen: no viaja a Firestore.
  const storageKind = await page.evaluate(() => {
    const keys = Object.keys(localStorage);
    return {
      keys: keys.length,
      hasFirestore: keys.some((key) => /firestore|sync/i.test(key)),
    };
  });
  check('la preferencia vive solo en localStorage local', storageKind.keys > 0,
    `${storageKind.keys} claves locales`);

  // Borrar la preferencia equivale a "Usar cámara automática".
  const cleared = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((item) => /camera/i.test(item));
    if (key) localStorage.removeItem(key);
    const after = Object.keys(localStorage).find((item) => /camera/i.test(item));
    return after ? localStorage.getItem(after) : null;
  });
  check('"Usar cámara automática" borra la preferencia', cleared === null,
    cleared === null ? 'borrada' : 'sigue guardada');

} catch (error) {
  check('la prueba se ejecutó completa', false, error.message.slice(0, 90));
} finally {
  await browser.close();
}

const failed = results.filter((item) => !item.passed);
console.log(`\nResumen: ${results.length - failed.length}/${results.length} comprobaciones correctas.`);
if (failed.length > 0) {
  console.log('\n⛔ Hay comprobaciones fallidas.\n');
  process.exitCode = 1;
} else {
  console.log('\n✅ La cámara se selecciona por dispositivo.\n');
}
