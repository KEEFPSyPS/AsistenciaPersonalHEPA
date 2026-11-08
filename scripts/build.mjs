/**
 * Build con el modo correcto (`prod` o `emu`) y verificación del resultado.
 *
 * - `prod` → `dist/` con las variables de producción. Se borra antes: nunca
 *   se reutiliza un `dist` anterior (evita publicar restos de un build emu).
 * - `emu`  → `dist-emu/` con `VITE_USE_EMULATORS=true` y proyecto `demo-hepa`.
 *
 * Al terminar comprueba en los archivos generados que **no haya señales del
 * modo equivocado** y aborta si las hay.
 *
 * Uso: node scripts/build.mjs prod|emu
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const mode = process.argv[2] === 'emu' ? 'emu' : 'prod';
const isEmu = mode === 'emu';
const root = process.cwd();
const outDir = isEmu ? 'dist-emu' : 'dist';
const PROD_PROJECT = 'asistenciabecarioshepa';
const EMU_PROJECT = 'demo-hepa';

/** Marcas que NUNCA deben aparecer en un build de producción. */
const EMU_MARKERS = [
  { label: 'VITE_USE_EMULATORS=true', test: (text) => text.includes('"true"===') || text.includes('USE_EMULATORS') && text.includes('demo-hepa') },
  { label: 'host de emulador 127.0.0.1:8080', test: (text) => text.includes('127.0.0.1:8080') },
  { label: 'host de emulador 127.0.0.1:9099', test: (text) => text.includes('127.0.0.1:9099') },
  { label: 'projectId demo-hepa', test: (text) => text.includes(EMU_PROJECT) },
];

/** Ejecuta `vite build` con las variables del modo. */
function build() {
  const outPath = path.join(root, outDir);
  if (fs.existsSync(outPath)) {
    fs.rmSync(outPath, { recursive: true, force: true });
    console.log(`[build] ${outDir}/ anterior eliminado (build desde cero)`);
  }

  const env = { ...process.env, VITE_USE_EMULATORS: isEmu ? 'true' : 'false' };
  if (!isEmu) {
    // En producción se exigen las credenciales reales.
    const missing = ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_APP_ID']
      .filter((key) => !env[key]);
    if (missing.length > 0) {
      console.error(`\n⛔ Build de producción sin configuración: faltan ${missing.join(', ')}\n`);
      process.exit(1);
    }
    if (env.VITE_FIREBASE_PROJECT_ID !== PROD_PROJECT) {
      console.error(`\n⛔ Build de producción con projectId "${env.VITE_FIREBASE_PROJECT_ID}" (se esperaba "${PROD_PROJECT}")\n`);
      process.exit(1);
    }
  }

  console.log(`[build] modo ${mode} → ${outDir}/`);
  const result = spawnSync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['vite', 'build', '--outDir', outDir, '--emptyOutDir'],
    { stdio: 'inherit', shell: true, env },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
}

/** Revisa los JS generados buscando señales del modo equivocado. */
function verify() {
  const assetsDir = path.join(root, outDir, 'assets');
  if (!fs.existsSync(assetsDir)) {
    console.error(`\n⛔ No se generó ${outDir}/assets\n`);
    process.exit(1);
  }
  const files = fs.readdirSync(assetsDir).filter((file) => file.endsWith('.js'));
  const problems = [];
  let emuMarkerFound = false;
  let prodProjectFound = false;

  for (const file of files) {
    const text = fs.readFileSync(path.join(assetsDir, file), 'utf8');
    if (text.includes(EMU_PROJECT)) emuMarkerFound = true;
    if (text.includes(`"${PROD_PROJECT}"`) || text.includes(`'${PROD_PROJECT}'`)) prodProjectFound = true;

    if (!isEmu) {
      // En producción el modo emulador debe estar APAGADO y sin hosts locales.
      for (const marker of EMU_MARKERS) {
        if (marker.test(text)) problems.push(`${file}: build de producción contiene ${marker.label}`);
      }
    } else if (text.includes('127.0.0.1:9099') && !text.includes(EMU_PROJECT)) {
      problems.push(`${file}: build emu usa hosts de emulador sin el proyecto demo`);
    }
  }

  if (!isEmu) {
    if (emuMarkerFound) problems.push(`El build de producción incluye el proyecto de emuladores "${EMU_PROJECT}".`);
    if (!prodProjectFound) problems.push(`El build de producción no incluye su propio projectId "${PROD_PROJECT}".`);
  } else {
    // En un build emu el projectId de producción puede aparecer solo como
    // constante de *comparación* en config.js: lo importante es que el
    // projectId EFECTIVO sea el demo y que los emuladores estén conectados.
    if (!emuMarkerFound) problems.push(`El build emu no incluye el proyecto "${EMU_PROJECT}".`);
  }

  if (problems.length > 0) {
    console.error('\n⛔ El build contiene señales del modo equivocado:\n');
    problems.forEach((problem) => console.error(`   · ${problem}`));
    console.error('');
    process.exit(1);
  }
  console.log(`[build] verificado: ${files.length} chunks coherentes con el modo ${mode}`);
}

build();
verify();
