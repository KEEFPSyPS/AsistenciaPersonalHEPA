/**
 * Guarda de despliegue: exige confirmación explícita, reconstruye desde cero y
 * verifica que el artefacto NO tenga restos del modo emulador.
 *
 * Uso:
 *   node scripts/guard-deploy.mjs todos     --confirmo-despliegue-a-produccion
 *   node scripts/guard-deploy.mjs hosting   --confirmo-despliegue-a-produccion
 *   node scripts/guard-deploy.mjs firestore --confirmo-despliegue-a-produccion
 *
 * Sin la bandera el script ABORTA.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const CONFIRM_FLAG = '--confirmo-despliegue-a-produccion';
const PROD_PROJECT = 'asistenciabecarioshepa';
const EMU_PROJECT = 'demo-hepa';
const args = process.argv.slice(2);
const target = args.find((arg) => !arg.startsWith('--')) ?? 'todos';
const confirmed = args.includes(CONFIRM_FLAG);
const root = process.cwd();

/** Señales que NUNCA deben aparecer en el build de producción. */
const EMU_SIGNALS = [
  { label: `projectId "${EMU_PROJECT}"`, test: (text) => text.includes(EMU_PROJECT) },
  { label: 'host de Auth 127.0.0.1:9099', test: (text) => text.includes('127.0.0.1:9099') },
  { label: 'host de Firestore 127.0.0.1:8080', test: (text) => text.includes('127.0.0.1:8080') },
];

/** Revisa dist/assets buscando señales del modo emulador. */
function checkBuildArtifact() {
  const problems = [];
  const assetsDir = path.join(root, 'dist', 'assets');
  if (!fs.existsSync(assetsDir)) {
    problems.push('No existe dist/assets: ejecuta "npm run build".');
    return problems;
  }

  const files = fs.readdirSync(assetsDir).filter((file) => file.endsWith('.js'));
  if (files.length === 0) problems.push('dist/assets no tiene chunks de JavaScript.');

  let foundProdProject = false;
  for (const file of files) {
    const text = fs.readFileSync(path.join(assetsDir, file), 'utf8');
    for (const signal of EMU_SIGNALS) {
      if (signal.test(text)) problems.push(`${file} contiene ${signal.label} (resto de un build de emulador).`);
    }
    if (text.includes(PROD_PROJECT)) foundProdProject = true;
  }
  if (!foundProdProject) {
    problems.push(`El build no menciona "${PROD_PROJECT}": ¿se construyó con las variables de producción?`);
  }
  return problems;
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
  const problems = [];

  const configPath = path.join(root, 'firebase.json');
  if (!fs.existsSync(configPath)) {
    problems.push('No existe firebase.json.');
  } else {
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    if ((config?.firestore?.rules ?? '') !== 'firestore.rules') {
      problems.push(`firebase.json apunta a "${config?.firestore?.rules}" en lugar de "firestore.rules".`);
    }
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
    const project = JSON.parse(fs.readFileSync(rcPath, 'utf8'))?.projects?.default;
    if (project !== PROD_PROJECT) {
      problems.push(`.firebaserc apunta a "${project}" en lugar de "${PROD_PROJECT}".`);
    }
  }

  if (fs.existsSync(path.join(root, 'firestore.rules.dev'))) {
    problems.push('Sigue existiendo firestore.rules.dev: elimínalo antes de desplegar.');
  }

  return problems;
}


/* ------------------------------ Ejecución ------------------------------ */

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
console.log(`\n▶ Desplegando ${only} en ${PROD_PROJECT}…\n`);
const result = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['firebase', 'deploy', '--only', only, '--project', PROD_PROJECT],
  { stdio: 'inherit', shell: true },
);
process.exit(result.status ?? 0);
