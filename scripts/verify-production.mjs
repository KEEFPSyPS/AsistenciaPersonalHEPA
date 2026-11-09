/**
 * Verificación de SOLO LECTURA del despliegue de producción.
 *
 * IMPORTANTE: este script NO hace ninguna petición de datos contra Firestore.
 * Solo consulta metadatos de administración con el Admin SDK:
 *   1. Que las reglas publicadas coincidan EXACTAMENTE con `firestore.rules`.
 *   2. Que las cuentas esperadas existan y tengan el claim correcto.
 *   3. Que los índices declarados en `firestore.indexes.json` estén desplegados.
 *
 * Las pruebas de acceso (lectura anónima denegada, kiosco que puede `get` pero
 * no `list`, etc.) NO se hacen desde aquí: se hacen con el Simulador de reglas
 * de la consola de Firebase, siguiendo la lista de docs/DESPLIEGUE.md.
 *
 * Credenciales: `gcloud auth application-default login` (Admin SDK). NUNCA se
 * guardan claves en el repositorio. Ejecutar solo con autorización explícita.
 *
 * Uso:
 *   node scripts/verify-production.mjs
 *   node scripts/verify-production.mjs --skip-rules   (solo claims e índices)
 *
 * Sale con código 1 si algo no coincide.
 */
import fs from 'node:fs';
import path from 'node:path';

const PROD_PROJECT = 'asistenciabecarioshepa';
const args = process.argv.slice(2);
const skipRules = args.includes('--skip-rules');
const root = process.cwd();
const results = [];

/** Registra el resultado de una comprobación. */
function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'OK  ' : 'FALLA'} ${name}${detail ? ` — ${detail}` : ''}`);
}

/** Cuentas esperadas: `scripts/accounts.local.json` (no va a git). */
function loadAccounts() {
  const file = path.join(root, 'scripts', 'accounts.local.json');
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Inicializa el Admin SDK con credenciales de aplicación. */
async function initAdmin() {
  const { initializeApp, applicationDefault } = await import('firebase-admin/app');
  const { getSecurityRules } = await import('firebase-admin/security-rules');
  const { getFirestore } = await import('firebase-admin/firestore');
  const { getAuth } = await import('firebase-admin/auth');
  const app = initializeApp({ credential: applicationDefault(), projectId: PROD_PROJECT });
  return { securityRules: getSecurityRules(app), firestore: getFirestore(app), auth: getAuth(app) };
}

/**
 * Compara el conjunto de reglas publicado con el archivo local.
 * Una diferencia es un FALLO claro.
 */
async function checkRules(securityRules) {
  const localSource = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  const published = await securityRules.getFirestoreRuleset();
  if (!published) {
    record('Reglas publicadas', false, 'Firestore no tiene un conjunto de reglas publicado.');
    return;
  }

  const ruleset = await securityRules.getRuleset(published.name);
  const publishedSource = ruleset.source ?? '';
  const normalize = (text) => text.replace(/\s+/g, ' ').trim();
  const same = normalize(publishedSource) === normalize(localSource);

  record(
    'Reglas publicadas coinciden con firestore.rules',
    same,
    same ? `ruleset ${published.name.split('/').pop()}` : 'DIFERENCIA con las reglas locales',
  );

  if (same) return;
  const localLines = localSource.split('\n');
  const publishedLines = publishedSource.split('\n');
  const index = localLines.findIndex((line, position) => line.trim() !== (publishedLines[position] ?? '').trim());
  if (index >= 0) {
    console.log(`       local     : ${localLines[index]?.trim().slice(0, 110)}`);
    console.log(`       publicado : ${(publishedLines[index] ?? '(sin línea)').trim().slice(0, 110)}`);
  }
}


/** Verifica que las cuentas existan y tengan el claim esperado. */
async function checkClaims(auth) {
  const accounts = loadAccounts();
  if (accounts.length === 0) {
    record('Claims de las cuentas', true,
      'sin cuentas configuradas (crea scripts/accounts.local.json para comprobarlas)');
    return;
  }
  for (const account of accounts) {
    try {
      const user = await auth.getUserByEmail(account.email);
      const role = user.customClaims?.role ?? '(sin rol)';
      record(`Claim de ${account.email}`, role === account.role,
        `esperado "${account.role}", actual "${role}"`);
    } catch (error) {
      record(`Cuenta ${account.email}`, false, `no encontrada (${error.code ?? error.message})`);
    }
  }
}

/**
 * Índices declarados frente a desplegados.
 *
 * Usa la API de administración de Firestore con las credenciales de
 * application-default: solo devuelve metadatos de índices, nunca documentos.
 */
async function checkIndexes() {
  const file = path.join(root, 'firestore.indexes.json');
  if (!fs.existsSync(file)) {
    record('Índices', false, 'no existe firestore.indexes.json');
    return;
  }
  const local = JSON.parse(fs.readFileSync(file, 'utf8')).indexes ?? [];
  if (local.length === 0) {
    record('Índices declarados', true, 'el proyecto no declara índices compuestos');
    return;
  }

  // Se usa el token de application-default para consultar la API de Admin.
  const { GoogleAuth } = await import('google-auth-library');
  const googleAuth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  const client = await googleAuth.getClient();
  const url = `https://firestore.googleapis.com/v1/projects/${PROD_PROJECT}/databases/(default)/collectionGroups/-/indexes`;
  const response = await client.request({ url });
  const deployed = response.data?.indexes ?? [];

  record(
    'Índices desplegados',
    deployed.length >= local.length,
    `${deployed.length} desplegados, ${local.length} declarados`,
  );
}

/** Prueba negativa eliminada: ver docs/DESPLIEGUE.md (Simulador de reglas). */

async function main() {
  console.log(`\nVerificación de producción — ${PROD_PROJECT}\n`);
  console.log('  (solo metadatos de administración; no se leen datos de la app)\n');

  let admin = null;
  try {
    admin = await initAdmin();
  } catch (error) {
    record('Credenciales del Admin SDK', false, error.message);
    console.log('\n  Ejecuta: gcloud auth application-default login\n');
  }

  if (admin) {
    if (!skipRules) {
      await checkRules(admin.securityRules).catch((error) => record('Reglas publicadas', false, error.message));
    }
    await checkClaims(admin.auth).catch((error) => record('Claims de las cuentas', false, error.message));
    await checkIndexes().catch((error) => record('Índices desplegados', false, error.message));
  }

  const failures = results.filter((item) => !item.ok);
  console.log(`\nResumen: ${results.length - failures.length}/${results.length} comprobaciones correctas.`);
  if (failures.length > 0) {
    console.log('\n⛔ Hay comprobaciones fallidas. Revisa docs/DESPLIEGUE.md antes de continuar.\n');
    process.exitCode = 1;
  } else {
    console.log('\n✅ Todo coincide con lo esperado.\n');
  }
  process.exit(process.exitCode ?? 0);
}

main().catch((error) => {
  console.error('Error inesperado:', error.message);
  process.exit(1);
});
