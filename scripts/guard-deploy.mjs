/**
 * Guarda de despliegue: exige una confirmación explícita y verifica que las
 * reglas de producción estén en su sitio antes de permitir publicar.
 *
 * Uso:
 *   node scripts/guard-deploy.mjs hosting   --confirmo-despliegue-a-produccion
 *   node scripts/guard-deploy.mjs firestore --confirmo-despliegue-a-produccion
 *
 * Sin la bandera el script ABORTA: así un despliegue a producción nunca ocurre
 * por accidente.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const CONFIRM_FLAG = '--confirmo-despliegue-a-produccion';
const args = process.argv.slice(2);
const target = args.find((arg) => !arg.startsWith('--')) ?? 'todos';
const confirmed = args.includes(CONFIRM_FLAG);
const root = process.cwd();

/** Comprobaciones de seguridad mínimas antes de desplegar. */
function preflight() {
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

  if (fs.existsSync(path.join(root, 'firestore.rules.dev'))) {
    problems.push('Sigue existiendo firestore.rules.dev: elimínalo antes de desplegar.');
  }

  if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
    problems.push('No hay build en dist/: ejecuta "npm run build".');
  }

  return problems;
}

const problems = preflight();

if (problems.length > 0) {
  console.error('\n⛔ Despliegue bloqueado por las comprobaciones previas:\n');
  problems.forEach((problem) => console.error(`   · ${problem}`));
  console.error('\nCorrige los puntos anteriores y vuelve a intentarlo.\n');
  process.exit(1);
}

if (!confirmed) {
  console.error(`
⛔ Despliegue bloqueado: falta la confirmación explícita.

  Objetivo: ${target}

  Las comprobaciones previas pasaron (reglas de producción, sin reglas de
  desarrollo, build presente). Para desplegar de verdad, repite el comando
  añadiendo la bandera:

    node scripts/guard-deploy.mjs ${target} ${CONFIRM_FLAG}

  Este paso manual evita publicar por accidente en el proyecto real.
`);
  process.exit(1);
}

const only = target === 'todos' ? 'hosting,firestore,storage' : target;
console.log(`\n▶ Desplegando: ${only}\n`);
const result = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['firebase', 'deploy', '--only', only],
  { stdio: 'inherit', shell: true },
);
process.exit(result.status ?? 0);
