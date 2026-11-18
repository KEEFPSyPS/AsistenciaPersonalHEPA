/**
 * Guarda de despliegue: exige confirmación explícita, proyecto explícito,
 * reconstruye desde cero y verifica que el artefacto NO tenga restos del modo
 * emulador.
 *
 * Uso:
 *   node scripts/guard-deploy.mjs todos     --confirmo-despliegue-a-produccion
 *   node scripts/guard-deploy.mjs hosting   --confirmo-despliegue-a-produccion
 *   node scripts/guard-deploy.mjs firestore --confirmo-despliegue-a-produccion
 *
 * Sin la bandera el script ABORTA.
 *
 * Decisiones (11-11-2026, tras publicar reglas por error con `firebase deploy`
 * directo):
 *  - `.firebaserc` NO tiene alias `default`: así un `firebase deploy` a secas
 *    falla en vez de apuntar en silencio a producción.
 *  - Aquí SIEMPRE se pasa `--project` explícito.
 *  - Se RECHAZA cualquier intención de borrar índices: `--force`, `-f`,
 *    `--no-...` o un `firebase.json` con `"force": true`. Además se exige la
 *    confirmación interactiva de la CLI (sin `--non-interactive`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkIntegrity } from './integrity-check.mjs';

const CONFIRM_FLAG = '--confirmo-despliegue-a-produccion';
const PROD_PROJECT = 'asistenciabecarioshepa';
const EMU_PROJECT = 'demo-hepa';
const args = process.argv.slice(2);
const target = args.find((arg) => !arg.startsWith('--')) ?? 'todos';
const confirmed = args.includes(CONFIRM_FLAG);
const root = process.cwd();

/** Argumentos que NUNCA deben usarse: borran índices o evitan confirmaciones. */
const FORBIDDEN_ARGS = ['--force', '-f', '--non-interactive'];

/**
 * Revisa la línea de comandos del guard.
 * @param {string[]} argv argumentos (sin el ejecutable ni el script)
 * @returns {string[]} problemas
 */
export function checkGuardArguments(argv = []) {
  const problems = [];
  const lower = argv.map((arg) => String(arg).toLowerCase());
  FORBIDDEN_ARGS.forEach((forbidden) => {
    if (lower.includes(forbidden)) {
      problems.push(
        `El argumento "${forbidden}" está prohibido: podría BORRAR índices de producción. `
        + 'Responde siempre NO al borrado y repite el comando sin ese argumento.',
      );
    }
  });
  return problems;
}

/**
 * Revisa `firebase.json` para que no fuerce el borrado de índices.
 * @param {object} config contenido de firebase.json
 * @returns {string[]} problemas
 */
export function checkFirebaseJsonForce(config) {
  const problems = [];
  const sections = [];
  if (config?.firestore && !Array.isArray(config.firestore)) sections.push(config.firestore);
  if (Array.isArray(config?.firestore)) sections.push(...config.firestore);
  sections.forEach((section) => {
    if (section && (section.force === true || section.deleteMissingIndexes === true)) {
      problems.push('firebase.json activa el borrado de índices ("force" o "deleteMissingIndexes"): quítalo.');
    }
  });
  return problems;
}

/**
 * Comandos que produce la función pura `buildDeployCommand`.
 * Nunca incluye `--force` ni `--non-interactive`; `--project` es obligatorio.
 */
export const DEPLOY_EXECUTABLE = 'firebase';

/**
 * Construye el comando de `firebase deploy` (parte pura y comprobable).
 * @param {string[]} targets destinos (`hosting`, `firestore`, `storage`)
 * @param {string} project proyecto explícito
 * @returns {string[]} argumentos
 */
export function buildDeployCommand(targets, project) {
  if (!project) throw new Error('El proyecto es obligatorio: nunca se despliega sin --project.');
  const only = (Array.isArray(targets) ? targets : []).join(',');
  return ['deploy', '--only', only, '--project', project];
}

/**
 * Archivos SUELTOS que sobrescriben lo que publica la CLI de Firebase.
 * Ver docs/INCIDENTES.md §5: `firebase deploy --only firestore` sin `--project`
 * publicó las reglas en producción el 8-nov-2026.
 */
export const STRAY_COMMAND_FILES = Object.freeze([
  'firebase.revert.json',
  'firebase.json.bak',
  'firestore.indexes.json.bak',
  '.firebaserc.bak',
]);

/**
 * Avisa si hay copias sueltas de configuración en la raíz.
 * @param {(file: string) => boolean} exists comprobador de existencia
 * @returns {string[]} avisos
 */
export function strayConfigWarnings(exists) {
  return STRAY_COMMAND_FILES
    .filter((file) => exists(file))
    .map((file) => `Existe ${file} en la raíz: bórralo para que ningún comando lo tome por error.`);
}

/**
 * Revisa `.firebaserc`.
 * @param {object} rc contenido
 * @param {string} prodProject proyecto de producción
 * @returns {string[]} problemas
 */
export function checkFirebaserc(rc, prodProject) {
  const problems = [];
  const projects = rc?.projects ?? {};
  if (projects.production !== prodProject) {
    problems.push(`.firebaserc no tiene el alias "production" apuntando a "${prodProject}".`);
  }
  if (projects.default) {
    // Sin alias `default`, un `firebase deploy` a secas FALLA en vez de
    // publicar en producción sin querer.
    problems.push('.firebaserc tiene alias "default": quítalo para que "firebase deploy" sin --project falle.');
  }
  return problems;
}

/**
 * Avisa si los índices declarados son menos que los que hay en producción.
 * Deja constancia en pantalla para que nadie pulse «Yes» por inercia.
 *
 * @param {Array} declared índices declarados
 * @returns {string[]} avisos (no bloquean)
 */
export function indexDeletionWarnings(declared = []) {
  if (Array.isArray(declared) && declared.length > 0) return [];
  return [
    'firestore.indexes.json no declara índices y en producción hay índices (según la consola).',
    'Si la CLI pregunta «Would you like to delete these indexes?» la respuesta es NO.',
    'NUNCA uses --force. Si aparecen índices que no conoces, detente y consulta docs/INCIDENTES.md.',
  ];
}

/** Señales del modo emulador que NUNCA deben aparecer en producción. */
const EMU_SIGNALS = [
  { label: `projectId "${EMU_PROJECT}"`, test: (text) => text.includes(EMU_PROJECT) },
  { label: 'host de Auth 127.0.0.1:9099', test: (text) => text.includes('127.0.0.1:9099') },
  { label: 'host de Firestore 127.0.0.1:8080', test: (text) => text.includes('127.0.0.1:8080') },
];

/**
 * Señales que NUNCA deben aparecer en el build de producción.
 *
 * Las de depuración impiden publicar una build con sourcemaps (`.map`): esos
 * mapas contienen el CÓDIGO FUENTE completo de la app y no pueden salir del
 * equipo de desarrollo.
 */
const DEBUG_SIGNALS = [
  { label: 'un sourcemap (.map): fuente de depuración', test: (text) => /sourceMappingURL=.*\.map/.test(text) },
  { label: 'la versión de depuración ("(debug)")', test: (text) => text.includes('(debug)') },
];

/** Revisa dist/assets buscando señales del modo emulador o de depuración. */
export function checkBuildArtifact({ dir = root } = {}) {
  const problems = [];
  const distDir = path.join(dir, 'dist');
  const assetsDir = path.join(distDir, 'assets');
  if (!fs.existsSync(assetsDir)) {
    problems.push('No existe dist/assets: ejecuta "npm run build".');
    return problems;
  }

  // 1) Ni un solo sourcemap en el artefacto que se va a publicar.
  const maps = countFiles(distDir, (name) => name.endsWith('.map'));
  if (maps > 0) {
    problems.push(
      `dist/ contiene ${maps} archivo(s) .map (build de depuración): `
      + 'los sourcemaps exponen el código fuente. Ejecuta "npm run build" y vuelve a intentarlo.',
    );
  }

  const files = fs.readdirSync(assetsDir).filter((file) => file.endsWith('.js'));
  if (files.length === 0) problems.push('dist/assets no tiene chunks de JavaScript.');

  let foundProdProject = false;
  for (const file of files) {
    const text = fs.readFileSync(path.join(assetsDir, file), 'utf8');
    for (const signal of [...EMU_SIGNALS, ...DEBUG_SIGNALS]) {
      if (signal.test(text)) problems.push(`${file} contiene ${signal.label}.`);
    }
    if (text.includes(PROD_PROJECT)) foundProdProject = true;
  }
  if (!foundProdProject) {
    problems.push(`El build no menciona "${PROD_PROJECT}": ¿se construyó con las variables de producción?`);
  }

  // 2) Un index.html que pide mapas también es un build de depuración.
  const indexHtml = path.join(distDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    const html = fs.readFileSync(indexHtml, 'utf8');
    DEBUG_SIGNALS.forEach((signal) => {
      if (signal.test(html)) problems.push(`index.html contiene ${signal.label}.`);
    });
  }

  return problems;
}

/**
 * Cuenta archivos de una carpeta (recursivo) que cumplen un filtro.
 * @param {string} dir carpeta
 * @param {(name: string) => boolean} filter
 * @returns {number}
 */
function countFiles(dir, filter) {
  let total = 0;
  const visit = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (filter(entry.name)) total += 1;
    }
  };
  visit(dir);
  return total;
}

/**
 * Comprueba si Cloud Storage para Firebase está habilitado en el proyecto.
 *
 * Se consulta el bucket por defecto con la CLI. Si el comando falla o no
 * devuelve un bucket utilizable, se considera NO habilitado y el despliegue
 * omite el destino `storage` (así no falla por un servicio que no se usa).
 * @returns {boolean}
 */
function isStorageEnabled() {
  const result = spawnSync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['firebase', 'projects:buckets:list', '--project', PROD_PROJECT, '--json'],
    { encoding: 'utf8', shell: true },
  );
  if (result.status !== 0 || !result.stdout) return false;
  try {
    const parsed = JSON.parse(result.stdout);
    const buckets = parsed?.result ?? parsed?.buckets ?? [];
    return Array.isArray(buckets) && buckets.length > 0;
  } catch {
    return false;
  }
}

/** Comprobaciones de configuración y reglas. */
function checkProjectFiles() {
  const problems = checkIntegrity();

  const configPath = path.join(root, 'firebase.json');
  if (!fs.existsSync(configPath)) {
    problems.push('No existe firebase.json.');
  } else {
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    if ((config?.storage?.rules ?? '') !== 'storage.rules') {
      problems.push('firebase.json no apunta a storage.rules.');
    }
  }

  const rulesPath = path.join(root, 'firestore.rules');
  if (!fs.existsSync(rulesPath)) {
    problems.push('No existe firestore.rules.');
  } else {
    const rules = fs.readFileSync(rulesPath, 'utf8');
    if (/allow\s+read,\s*write:\s*if\s+true/.test(rules)) {
      problems.push('firestore.rules contiene "allow read, write: if true" (permisivo).');
    }
    if (!/allow\s+update,\s*delete:\s*if\s+false/.test(rules)) {
      problems.push('firestore.rules no bloquea update/delete de asistencias.');
    }
  }

  const rcPath = path.join(root, '.firebaserc');
  if (!fs.existsSync(rcPath)) {
    problems.push('No existe .firebaserc.');
  } else {
    problems.push(...checkFirebaserc(JSON.parse(fs.readFileSync(rcPath, 'utf8')), PROD_PROJECT));
  }

  // Copias sueltas de configuración que un comando podría tomar por error.
  problems.push(...strayConfigWarnings((file) => fs.existsSync(path.join(root, file))));

  // Ninguna forma de borrar índices ni de saltarse la confirmación de la CLI.
  problems.push(...checkGuardArguments(args));

  // `firebase.json` no puede forzar el borrado de índices.
  if (fs.existsSync(configPath)) {
    try {
      problems.push(...checkFirebaseJsonForce(JSON.parse(fs.readFileSync(configPath, 'utf8'))));
    } catch {
      // El JSON inválido ya lo detecta integrity-check.
    }
  }

  if (fs.existsSync(path.join(root, 'firestore.rules.dev'))) {
    problems.push('Sigue existiendo firestore.rules.dev: elimínalo antes de desplegar.');
  }

  return problems;
}


/* ------------------------------ Ejecución ------------------------------ */

/** ¿Se está ejecutando como script (y no importado desde una prueba)? */
const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/guard-deploy.mjs');

if (isMain) {
  main();
}

/** Cuerpo del guard: solo se ejecuta al llamarlo como script. */
function main() {

const fileProblems = checkProjectFiles();
if (fileProblems.length > 0) {
  console.error('\n⛔ Despliegue bloqueado por problemas de configuración:\n');
  fileProblems.forEach((problem) => console.error(`   · ${problem}`));
  console.error('\nCorrige los puntos anteriores y vuelve a intentarlo.\n');
  process.exit(1);
}

if (!confirmed) {
  console.error(`
⛔ Despliegue bloqueado: falta la confirmación explícita.

  Objetivo: ${target}  (proyecto ${PROD_PROJECT})

  Para desplegar de verdad, repite el comando añadiendo la bandera:

    node scripts/guard-deploy.mjs ${target} ${CONFIRM_FLAG}

  Este paso manual evita publicar por accidente en el proyecto real.
`);
  process.exit(1);
}

// 1) El despliegue de hosting reconstruye desde cero con variables de
//    producción: nunca se publica un dist antiguo ni uno de emuladores.
if (target === 'todos' || target === 'hosting') {
  console.log('\n▶ Reconstruyendo desde cero con variables de producción…');
  const build = spawnSync(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['run', 'build'],
    { stdio: 'inherit', shell: true, env: { ...process.env, VITE_USE_EMULATORS: 'false' } },
  );
  if (build.status !== 0) {
    console.error('\n⛔ El build falló: se cancela el despliegue.\n');
    process.exit(1);
  }
}

// 2) El artefacto no debe tener señales del modo emulador.
const buildProblems = checkBuildArtifact();
if (buildProblems.length > 0) {
  console.error('\n⛔ El artefacto de dist/ no es apto para producción:\n');
  buildProblems.forEach((problem) => console.error(`   · ${problem}`));
  console.error('\nEjecuta "npm run build" sin emuladores y vuelve a intentarlo.\n');
  process.exit(1);
}
console.log('▶ Artefacto verificado: sin señales del modo emulador.');

// 3) Storage solo se despliega si está habilitado en el proyecto. Si no lo
//    está, se omite el destino para que el despliegue NO falle.
let includesStorage = false;
if (target === 'todos') {
  includesStorage = isStorageEnabled();
  console.log(includesStorage
    ? '▶ Storage habilitado: se incluye en el despliegue.'
    : '▶ Storage NO habilitado en el proyecto: se omite "storage" (reglas sin publicar).');
}

const targets = target === 'todos'
  ? ['hosting', 'firestore', ...(includesStorage ? ['storage'] : [])]
  : [target];
const only = targets.join(',');
const declaredIndexes = fs.existsSync(path.join(root, 'firestore.indexes.json'))
  ? (JSON.parse(fs.readFileSync(path.join(root, 'firestore.indexes.json'), 'utf8')).indexes ?? [])
  : [];
const indexWarnings = indexDeletionWarnings(declaredIndexes);
if (indexWarnings.length > 0 && targets.some((item) => item.startsWith('firestore'))) {
  console.log('\n⚠️  Índices — lee esto ANTES de continuar:');
  indexWarnings.forEach((warning) => console.log(`   · ${warning}`));
  console.log('');
}
console.log(`\n▶ Desplegando ${only} en ${PROD_PROJECT}…\n`);
// `--project` SIEMPRE explícito y sin `--force` ni `--non-interactive`: la
// confirmación de la CLI es la última barrera contra el borrado de índices.
const deployArgs = buildDeployCommand(targets, PROD_PROJECT);
const result = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  [DEPLOY_EXECUTABLE, ...deployArgs],
  { stdio: 'inherit', shell: true },
);
process.exit(result.status ?? 0);
}
