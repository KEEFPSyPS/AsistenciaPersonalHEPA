/**
 * Build con el modo correcto (`prod`, `emu` o `debug`) y verificación del
 * resultado.
 *
 * - `prod`  → `dist/` con las variables de producción. Se borra antes: nunca
 *   se reutiliza un `dist` anterior (evita publicar restos de un build emu).
 * - `emu`   → `dist-emu/` con `VITE_USE_EMULATORS=true` y proyecto `demo-hepa`.
 * - `debug` → `dist-debug/` con **sourcemaps** y sin minificar, para leer una
 *   traza de producción (`index-XXXX.js:127:6406`) en el código fuente real.
 *   Es SOLO local: no toca `dist/`, no lleva la configuración del emulador y
 *   `guard-deploy` rechaza cualquier `dist/` con archivos `.map` o marcado como
 *   debug. Este modo no se despliega nunca.
 *
 * Al terminar comprueba en los archivos generados que **no haya señales del
 * modo equivocado** y aborta si las hay.
 *
 * Uso: node scripts/build.mjs prod|emu|debug
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { commitParaVersion } from '../js/utils/version.js';

const MODES = ['prod', 'emu', 'debug'];
const mode = MODES.includes(process.argv[2]) ? process.argv[2] : 'prod';
const isEmu = mode === 'emu';
const isDebug = mode === 'debug';
const root = process.cwd();
const outDir = isDebug ? 'dist-debug' : isEmu ? 'dist-emu' : 'dist';
const PROD_PROJECT = 'asistenciabecarioshepa';
const EMU_PROJECT = 'demo-hepa';

/**
 * Datos de la versión visible (`1.0.1 · a1b2c3d · 2026-11-18`).
 * El commit sale de `GITHUB_SHA` (lo inyecta Firebase Hosting en las GitHub
 * Actions) y, si no existe, del repositorio local. Nada de esto son datos
 * personales.
 */
const packageVersion = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const commitCompleto = String(
  process.env.GITHUB_SHA
  || String(spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', shell: false }).stdout ?? '').trim(),
);
/**
 * ¿Hay cambios sin confirmar? Se consulta `git status --porcelain` y, si los
 * hay, la versión visible lleva `+` (`18364be+`). Un build de PRODUCCIÓN con el
 * árbol sucio se RECHAZA: la versión publicada debe corresponder a un commit.
 */
const salidaGit = spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8', shell: false });
const arbolConCambios = salidaGit.status !== 0 || String(salidaGit.stdout ?? '').trim().length > 0;
const commit = commitParaVersion(commitCompleto, arbolConCambios);
const buildDate = new Date().toISOString();

/** Marcas que NUNCA deben aparecer en un build de producción. */
const EMU_MARKERS = [
  { label: 'VITE_USE_EMULATORS=true', test: (text) => text.includes('"true"===') || text.includes('USE_EMULATORS') && text.includes('demo-hepa') },
  { label: 'host de emulador 127.0.0.1:8080', test: (text) => text.includes('127.0.0.1:8080') },
  { label: 'host de emulador 127.0.0.1:9099', test: (text) => text.includes('127.0.0.1:9099') },
  { label: 'projectId demo-hepa', test: (text) => text.includes(EMU_PROJECT) },
  { label: 'credenciales del modo demo', test: (text) => text.includes('demo-api-key') },
];

/** Carga `.env.local` en `process.env` (Vite también lo hace; aquí se replica). */
function loadDotEnv(file) {
  const fullPath = path.join(root, file);
  if (!fs.existsSync(fullPath)) return;
  const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator <= 0) continue;
    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim().replace(/^["']|["']$/g, '');
    // `process.env` gana: permite sobrescribir por línea de comandos.
    if (!process.env[key]) process.env[key] = value;
  }
}

/** Ejecuta `vite build` con las variables del modo. */
function build() {
  // 1.0.1: la versión PUBLICADA debe corresponder a un commit. Se compila
  // siempre después de hacer commit; con cambios sin confirmar se aborta (el
  // modo `emu` de las pruebas no se bloquea). `ALLOW_DIRTY_BUILD=1` solo para
  // un `build:debug`/`build:prod` de inspección local, nunca para desplegar.
  if (!isEmu && !isDebug && arbolConCambios && process.env.ALLOW_DIRTY_BUILD !== '1') {
    console.error('\n⛔ El árbol de trabajo tiene cambios sin confirmar.\n');
    console.error('   Haz commit (o descarta los cambios) y vuelve a compilar:');
    console.error('   la versión publicada debe corresponder a un commit concreto.');
    console.error('   La versión visible llevaría el marcador «+» (árbol sucio).\n');
    process.exit(1);
  }
  const outPath = path.join(root, outDir);
  if (fs.existsSync(outPath)) {
    fs.rmSync(outPath, { recursive: true, force: true });
    console.log(`[build] ${outDir}/ anterior eliminado (build desde cero)`);
  }

  // El modo se fuerza SIEMPRE, aunque el archivo de entorno diga otra cosa.
  // La build de depuración es una build de PRODUCCIÓN más los sourcemaps: así
  // la traza minificada que reporta el navegador se puede leer en el fuente.
  process.env.VITE_USE_EMULATORS = isEmu ? 'true' : 'false';
  if (!isEmu) loadDotEnv('.env.local');
  const env = { ...process.env };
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

  // La versión viaja al bundle y al aviso de actualización (A-043).
  env.VITE_APP_VERSION = packageVersion + ' (' + mode + ')';
  env.VITE_APP_COMMIT = commit;
  env.VITE_APP_BUILD_DATE = buildDate;
  console.log(`[build] versión visible: ${packageVersion} · ${commit || 'sin-commit'} · ${buildDate.slice(0, 10)}`);
  console.log(`[build] modo ${mode} → ${outDir}/`);
  const viteArgs = ['vite', 'build', '--outDir', outDir, '--emptyOutDir'];
  if (isDebug) {
    // Sin minificar y con sourcemaps: la traza de `index-XXX.js` se traduce a
    // `js/main.js:línea`. Nunca sale de la máquina de desarrollo.
    viteArgs.push('--mode', 'debug', '--sourcemap');
    console.log('[build] depuración local: sin minificar y con sourcemaps (NO desplegar)');
  }
  const result = spawnSync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    viteArgs,
    { stdio: 'inherit', shell: true, env },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
}

/** Escribe `version.json` en el artefacto (solo producción). */
function writeVersionFile({ packageVersion, commit, buildDate }) {
  if (isEmu || isDebug) return;
  const target = path.join(root, outDir, 'version.json');
  fs.writeFileSync(target, `${JSON.stringify({ version: packageVersion, commit, builtAt: buildDate }, null, 1)}\n`, 'utf8');
  console.log(`[build] ${outDir}/version.json escrito (lo lee la app para avisar de versión antigua)`);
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
    // El proyecto demo se compone en runtime (['demo','hepa'].join('-')), así
    // que en el bundle aparece como el prefijo "demo" más la unión.
    if (text.includes('demo-api-key') || /\["demo"/.test(text)) emuMarkerFound = true;
    if (text.includes(`"${PROD_PROJECT}"`) || text.includes(`'${PROD_PROJECT}'`)) prodProjectFound = true;

    if (!isEmu) {
      // En producción el modo emulador debe estar APAGADO y sin hosts locales.
      for (const marker of EMU_MARKERS) {
        if (marker.test(text)) problems.push(`${file}: build de producción contiene ${marker.label}`);
      }
      if (text.includes('demo-api-key')) problems.push(`${file}: build de producción contiene la marca del modo demo`);
    } else if (text.includes('127.0.0.1:9099') && !emuMarkerFound) {
      problems.push(`${file}: build emu usa hosts de emulador sin la marca del proyecto demo`);
    }
  }

  if (!isEmu) {
    // El projectId de producción puede aparecer entre comillas simples o
    // dobles según cómo lo emita el minificador.
    if (!prodProjectFound && !files.some((file) => fs.readFileSync(path.join(assetsDir, file), 'utf8').includes(PROD_PROJECT))) {
      problems.push(`El build de producción no referencia su projectId "${PROD_PROJECT}".`);
    }
  } else if (!emuMarkerFound) {
    problems.push('El build emu no contiene la configuración del proyecto demo.');
  }

  if (problems.length > 0) {
    console.error('\n⛔ El build contiene señales del modo equivocado:\n');
    problems.forEach((problem) => console.error(`   · ${problem}`));
    console.error('');
    process.exit(1);
  }
  console.log(`[build] verificado: ${files.length} chunks coherentes con el modo ${mode}`);
  if (isDebug) {
    // Comprobación explícita de que la depuración local tiene sus mapas.
    const maps = fs.readdirSync(assetsDir).filter((file) => file.endsWith('.map'));
    if (maps.length === 0) {
      console.error('\n⛔ El build de depuración no generó sourcemaps (.map).\n');
      process.exit(1);
    }
    console.log(`[build] depuración: ${maps.length} sourcemaps en ${outDir}/assets (no desplegable)`);
  }
}

build();
verify();
writeVersionFile({ packageVersion, commit, buildDate });
