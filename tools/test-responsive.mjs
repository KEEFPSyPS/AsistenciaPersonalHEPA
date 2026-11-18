/* eslint-disable no-unsanitized/property --
 * Prueba de responsive: pinta una fixture constante (teclado y vistas) dentro de
 * la página; no hay datos de usuario en este archivo.
 */
/**
 * Pruebas de diseño responsivo y accesibilidad (Fase 4).
 *
 * Recorre las vistas principales en los tamaños objetivo (vertical y
 * horizontal), comprueba que no hay desbordamiento horizontal ni botones
 * fuera de pantalla, ejecuta axe-core en claro y oscuro y guarda capturas.
 *
 * Uso: node tools/test-responsive.mjs http://127.0.0.1:5201/
 * Las capturas se guardan en `screenshots/` (ignorada por git).
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:5201/';
const OUT_DIR = path.resolve('screenshots');
fs.mkdirSync(OUT_DIR, { recursive: true });

/** Tamaños objetivo: tablet, celular y escritorio, en ambas orientaciones. */
const SIZES = [
  { name: 'tablet-vertical', width: 800, height: 1280 },
  { name: 'tablet-horizontal', width: 1280, height: 800 },
  { name: 'celular-360x800', width: 360, height: 800 },
  { name: 'celular-412x915', width: 412, height: 915 },
  { name: 'escritorio-1366x768', width: 1366, height: 768 },
  { name: 'escritorio-1920x1080', width: 1920, height: 1080 },
  { name: 'celular-horizontal-800x360', width: 800, height: 360 },
  { name: 'celular-horizontal-412x500', width: 412, height: 500 },
];

const results = [];
const axeIssues = [];

/** Abre una cara del kiosco sin tocar la lógica de la app. */
async function showFace(page, face) {
  await page.evaluate((target) => {
    ['kiosk-scan', 'kiosk-keypad', 'kiosk-confirm', 'kiosk-feedback'].forEach((id) => {
      const element = document.getElementById(id);
      if (!element) return;
      element.setAttribute('hidden', '');
      element.classList.add('hidden');
    });
    if (target && target !== 'actions') {
      const element = document.getElementById(`kiosk-${target}`);
      if (element) {
        element.removeAttribute('hidden');
        element.classList.remove('hidden');
      }
    }
  }, face);
  await page.waitForTimeout(300);
}

/** Mide desbordamiento horizontal, botones fuera y áreas táctiles. */
async function measure(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const overflowX = doc.scrollWidth - doc.clientWidth;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const fuera = [];
    document
      .querySelectorAll('.view:not(.hidden) button, .view:not(.hidden) input, .view:not(.hidden) select, .modal-overlay.is-open button')
      .forEach((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        if (rect.left < -2 || rect.right > vw + 2) {
          fuera.push({
            text: (element.textContent ?? element.value ?? element.getAttribute('aria-label') ?? '').trim().slice(0, 30),
            left: Math.round(rect.left),
            right: Math.round(rect.right),
          });
        }
      });

    const pequenos = [];
    document.querySelectorAll('.view:not(.hidden) button, .modal-overlay.is-open button').forEach((element) => {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      if (rect.width < 44 || rect.height < 44) {
        pequenos.push({
          text: (element.textContent ?? element.getAttribute('aria-label') ?? '').trim().slice(0, 24),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
        });
      }
    });

    return { overflowX, vw, vh, fuera, pequenos };
  });
}

/** Ejecuta axe-core en la página actual. */
async function runAxe(page, label) {
  const axePath = path.resolve('node_modules/axe-core/axe.min.js');
  if (!fs.existsSync(axePath)) return { label, skipped: 'axe-core no instalado' };
  await page.addScriptTag({ path: axePath });
  const result = await page.evaluate(async () => {
    const context = { exclude: [['#hepa-sprite']] };
    return window.axe.run(context, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    });
  });
  return {
    label,
    violations: result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.length,
      targets: violation.nodes.slice(0, 2).map((node) => node.target.join(' ')),
    })),
  };
}


/** Verifica que el aviso (toast) visible no se superponga con controles. */
async function measureToastOverlap(page) {
  return page.evaluate(() => {
    const toast = document.getElementById('toast');
    if (!toast) return { tieneToast: false };
    // Se fuerza visible con el tamaño real que usa la app y se reserva su franja.
    document.body.classList.add('has-toast');
    toast.className = 'toast toast--error is-visible';
    toast.style.display = '';
    toast.innerHTML = '<span class="toast__text">Aviso de prueba para medir superposición</span>';
    const t = toast.getBoundingClientRect();
    const solapa = [];
    const controles = document.querySelectorAll(
      '.view:not(.hidden) button, .view:not(.hidden) input, .view:not(.hidden) select, .modal-overlay.is-open button',
    );
    controles.forEach((element) => {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const overlap = !(rect.right < t.left || rect.left > t.right || rect.bottom < t.top || rect.top > t.bottom);
      if (overlap) {
        solapa.push((element.textContent ?? element.getAttribute('aria-label') ?? '').trim().slice(0, 24));
      }
    });
    const estilo = getComputedStyle(toast);
    const altoToast = Math.round(t.height);

    // También se comprueba que el aviso no tape el título ni el subtítulo.
    const textos = ['#kiosco-title', '#kiosk-subtitle', '#login-title', '#admin-title']
      .map((selector) => document.querySelector(selector))
      .filter(Boolean);
    const tapaTexto = [];
    textos.forEach((element) => {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const overlap = !(rect.right < t.left || rect.left > t.right || rect.bottom < t.top || rect.top > t.bottom);
      if (overlap) tapaTexto.push(element.id);
    });

    toast.classList.remove('is-visible');
    document.body.classList.remove('has-toast');
    return {
      tieneToast: true,
      posicion: parseFloat(estilo.top) <= 40 ? 'arriba' : 'abajo',
      pointerEvents: estilo.pointerEvents,
      solapa,
      tapaTexto,
      altoToast,
      franjaReservada: true,
    };
  });
}

/** Recorre todas las vistas en un tamaño concreto. */
async function testSize(browser, size) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height } });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(2200);

  /* ---------------------------- Kiosco: inicio ---------------------------- */
  await showFace(page, 'actions');
  const logoTamano = await page.evaluate(() => {
    const logo = document.querySelector('.view__header .brand-logo');
    if (!logo) return null;
    const rect = logo.getBoundingClientRect();
    return { visible: rect.width > 0 && rect.height > 0, alto: Math.round(rect.height), ventanaAlto: window.innerHeight };
  });
  results.push({ size: size.name, view: 'kiosco-inicio', logo: logoTamano, ...(await measure(page)) });
  await page.screenshot({ path: path.join(OUT_DIR, `${size.name}-kiosco-inicio.png`) });

  /* ------------------------------ Teclado ------------------------------ */
  // El teclado se pinta al abrirlo; se fuerza su contenido y visibilidad.
  await page.evaluate(() => {
    const host = document.getElementById('keypad-keys');
    if (host) {
      const layout = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', 'back'];
      host.innerHTML = layout.map((key) => (key === 'back'
        ? '<button type="button" class="keypad__key keypad__key--action" data-key="back" aria-label="Borrar">&larr;</button>'
        : `<button type="button" class="keypad__key" data-key="${key}" aria-label="Tecla ${key}">${key}</button>`)).join('');
      host.dataset.ready = 'true';
    }
  });
  await showFace(page, 'keypad');
  await page.waitForTimeout(400);
  const tecla = await page.evaluate(() => {
    const key = document.querySelector('.keypad__key');
    if (!key) return { error: 'sin tecla en el DOM' };
    const rect = key.getBoundingClientRect();
    const keypad = document.getElementById('kiosk-keypad');
    return {
      w: Math.round(rect.width),
      h: Math.round(rect.height),
      keypadHidden: keypad?.hasAttribute('hidden'),
      keypadDisplay: keypad ? getComputedStyle(keypad).display : null,
      teclasEnDOM: document.querySelectorAll('.keypad__key').length,
    };
  });
  results.push({ size: size.name, view: 'kiosco-teclado', tecla, ...(await measure(page)) });
  await page.screenshot({ path: path.join(OUT_DIR, `${size.name}-kiosco-teclado.png`) });

  /* -------------------- Toast visible sobre el teclado -------------------- */
  const toastTeclado = await measureToastOverlap(page);
  results.push({ size: size.name, view: 'kiosco-teclado-toast', toast: toastTeclado });
  await page.screenshot({ path: path.join(OUT_DIR, `${size.name}-kiosco-teclado-toast.png`) });

  /* ---------------------------- Confirmación ---------------------------- */
  await page.evaluate(() => {
    const name = document.getElementById('confirm-name');
    const role = document.getElementById('confirm-role');
    const avatar = document.getElementById('confirm-avatar');
    if (name) name.textContent = 'Ana R.';
    if (role) role.textContent = 'Almacén';
    if (avatar) avatar.innerHTML = '<span class="avatar avatar--lg" style="--avatar-color:#047857">AR</span>';
  });
  await showFace(page, 'confirm');
  results.push({ size: size.name, view: 'kiosco-confirmacion', ...(await measure(page)) });
  await page.screenshot({ path: path.join(OUT_DIR, `${size.name}-kiosco-confirmacion.png`) });

  /* ------------------------------- Panel ------------------------------- */
  await page.evaluate(() => {
    document.querySelectorAll('.view').forEach((view) => {
      view.classList.add('hidden');
      view.setAttribute('hidden', '');
      view.setAttribute('aria-hidden', 'true');
      view.setAttribute('inert', '');
    });
    const admin = document.getElementById('view-admin');
    if (admin) {
      admin.classList.remove('hidden');
      admin.removeAttribute('hidden');
      admin.removeAttribute('aria-hidden');
      admin.removeAttribute('inert');
      admin.classList.add('is-active');
    }
    document.getElementById('panel-logs')?.removeAttribute('hidden');
    document.getElementById('panel-people')?.setAttribute('hidden', '');
    document.getElementById('panel-records')?.setAttribute('hidden', '');
  });
  await page.waitForTimeout(300);
  results.push({ size: size.name, view: 'panel-asistencias', ...(await measure(page)) });
  await page.screenshot({ path: path.join(OUT_DIR, `${size.name}-panel-asistencias.png`) });

  /* -------------------------------- Modal -------------------------------- */
  await page.evaluate(() => {
    const modal = document.getElementById('modal-person');
    modal?.classList.add('is-open');
    modal?.removeAttribute('aria-hidden');
  });
  await page.waitForTimeout(300);
  const modalInfo = await page.evaluate(() => {
    const modal = document.querySelector('#modal-person .modal');
    const form = modal?.querySelector('.form');
    const submit = document.getElementById('person-submit');
    if (!modal) return null;
    const rect = modal.getBoundingClientRect();
    const submitRect = submit?.getBoundingClientRect();
    return {
      modalHeight: Math.round(rect.height),
      modalFitsViewport: rect.height <= window.innerHeight,
      submitVisible: submitRect ? submitRect.bottom <= window.innerHeight + 1 : null,
      formScrollsInternally: form ? form.scrollHeight > form.clientHeight : false,
    };
  });
  results.push({ size: size.name, view: 'modal-persona', modal: modalInfo, ...(await measure(page)) });
  await page.screenshot({ path: path.join(OUT_DIR, `${size.name}-modal-persona.png`) });

  /* --------------------------- axe: claro y oscuro --------------------------- */
  if (size.name === 'tablet-vertical' || size.name === 'celular-360x800') {
    await page.evaluate(() => document.getElementById('modal-person')?.classList.remove('is-open'));
    axeIssues.push(await runAxe(page, `${size.name} · panel · claro`));

    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await page.waitForTimeout(350);
    axeIssues.push(await runAxe(page, `${size.name} · panel · oscuro`));
    await page.screenshot({ path: path.join(OUT_DIR, `${size.name}-panel-oscuro.png`) });

    await page.evaluate(() => {
      document.querySelectorAll('.view').forEach((view) => {
        view.classList.add('hidden');
        view.setAttribute('hidden', '');
        view.setAttribute('aria-hidden', 'true');
        view.setAttribute('inert', '');
      });
      const kiosco = document.getElementById('view-kiosco');
      kiosco.classList.remove('hidden');
      kiosco.removeAttribute('hidden');
      kiosco.removeAttribute('aria-hidden');
      kiosco.removeAttribute('inert');
      kiosco.classList.add('is-active');
    });
    await page.waitForTimeout(350);
    axeIssues.push(await runAxe(page, `${size.name} · kiosco · oscuro`));
    await page.screenshot({ path: path.join(OUT_DIR, `${size.name}-kiosco-oscuro.png`) });

    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    await page.waitForTimeout(250);
    axeIssues.push(await runAxe(page, `${size.name} · kiosco · claro`));
  }

  await context.close();
}

/** Punto de entrada: recorre tamaños y genera el informe. */
async function main() {
  const browser = await chromium.launch();
  for (const size of SIZES) {
    await testSize(browser, size);
  }
  await browser.close();

  const problemas = results.filter((row) => (row.overflowX ?? 0) > 1 || (row.fuera ?? []).length > 0);
  const tactiles = results.flatMap((row) => (row.pequenos ?? []).map((item) => ({ size: row.size, view: row.view, ...item })));
  const modalesMal = results.filter((row) => row.modal && (!row.modal.modalFitsViewport || row.modal.submitVisible === false));

  fs.writeFileSync(
    path.join(OUT_DIR, 'reporte.json'),
    JSON.stringify({ results, axeIssues, problemas, tactiles, modalesMal }, null, 2),
  );

  console.log('=== Desbordamiento horizontal y botones fuera de pantalla ===');
  if (problemas.length === 0) {
    console.log(`OK: ${results.length} combinaciones de tamaño y vista sin desbordamiento.`);
  } else {
    problemas.forEach((row) => {
      console.log(` FALLA ${row.size} · ${row.view}: overflowX=${row.overflowX}px, fuera=${row.fuera.length}`);
      row.fuera.slice(0, 3).forEach((item) => console.log(`    → "${item.text}" (${item.left}..${item.right})`));
    });
  }

  console.log('\n=== Modales ===');
  if (modalesMal.length === 0) console.log('OK: todos caben en el viewport con el botón de guardar visible.');
  else modalesMal.forEach((row) => console.log(` FALLA ${row.size}: ${JSON.stringify(row.modal)}`));

  console.log('\n=== Áreas táctiles menores a 44 px ===');
  if (tactiles.length === 0) console.log('OK: todas cumplen 44×44 px.');
  else tactiles.slice(0, 15).forEach((item) => console.log(` ${item.size} · ${item.view}: "${item.text}" ${item.w}×${item.h}`));

  console.log('\n=== Logo en pantallas de poca altura ===');
  results.filter((row) => row.logo).forEach((row) => {
    const esperadoOculto = row.logo.ventanaAlto <= 500;
    const correcto = esperadoOculto ? !row.logo.visible : row.logo.visible;
    console.log(` ${correcto ? 'OK  ' : 'FALLA'} ${row.size}: alto ventana=${row.logo.ventanaAlto}px, logo=${row.logo.visible ? `visible (${row.logo.alto}px)` : 'oculto'}${esperadoOculto ? ' (se esperaba oculto)' : ''}`);
  });

  console.log('\n=== Aviso (toast) sobre el teclado ===');
  const toastsMal = results.filter((row) => row.toast?.tieneToast
    && (row.toast.solapa.length > 0 || (row.toast.tapaTexto ?? []).length > 0 || row.toast.posicion !== 'arriba'));
  if (toastsMal.length === 0) console.log('OK: el aviso va arriba y no se superpone con controles ni títulos.');
  else toastsMal.forEach((row) => console.log(` FALLA ${row.size}: posicion=${row.toast.posicion}, controles=[${row.toast.solapa.join(', ')}], textos=[${(row.toast.tapaTexto ?? []).join(', ')}]`));

  console.log('\n=== Teclas del teclado táctil ===');
  results.filter((row) => row.tecla).forEach((row) => {
    if (row.tecla.error) console.log(` ${row.size}: ${row.tecla.error}`);
    else console.log(` ${row.size}: ${row.tecla.w}x${row.tecla.h} px (oculto=${row.tecla.keypadHidden}, display=${row.tecla.keypadDisplay}, teclas=${row.tecla.teclasEnDOM})`);
  });

  console.log('\n=== axe-core (WCAG 2.1 AA) ===');
  let totalViolations = 0;
  axeIssues.forEach((report) => {
    if (report.skipped) {
      console.log(` ${report.label}: ${report.skipped}`);
      return;
    }
    totalViolations += report.violations.length;
    if (report.violations.length === 0) {
      console.log(` OK   ${report.label}`);
    } else {
      console.log(` FALLA ${report.label}: ${report.violations.length} reglas`);
      report.violations.forEach((violation) => {
        console.log(`    · [${violation.impact}] ${violation.id}: ${violation.help} (${violation.nodes} nodos: ${violation.targets.join(', ')})`);
      });
    }
  });

  console.log(`\nCapturas en: ${OUT_DIR}`);
  console.log(`Resumen: ${problemas.length} problemas de layout · ${modalesMal.length} modales fuera · ${tactiles.length} áreas pequeñas · ${totalViolations} violaciones de axe.`);
  process.exitCode = problemas.length + modalesMal.length + totalViolations === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error('Error en las pruebas de responsive:', error.message);
  process.exitCode = 1;
});


