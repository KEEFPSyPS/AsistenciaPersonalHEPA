/**
 * Respaldo COMPLETO de solo lectura de la base de datos (Admin SDK).
 *
 * Recorre TODAS las colecciones raíz con `listCollections()` y, de forma
 * recursiva, todas sus subcolecciones: el modelo nuevo (`employees`,
 * `attendance_logs`, `attendance_corrections`, `audit_log`, `settings` con
 * `permisos` / `incapacidades`) y cualquier ruta antigua que siga existiendo
 * (por ejemplo `artifacts/{appId}/public/data/employees`).
 *
 * NO escribe nada en Firestore: solo lee.
 *
 * Uso:
 *   gcloud auth application-default login
 *   node scripts/backup-export.mjs --confirmo-respaldo-de-produccion
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/backup-export.mjs --project demo-hepa
 */
import fs from 'node:fs';
import path from 'node:path';

const PROD_PROJECT = 'asistenciabecarioshepa';
const args = process.argv.slice(2);

/**
 * Rutas históricas que se exploran ADEMÁS de las que devuelve Firestore.
 *
 * Firestore no lista documentos «fantasma» (los que solo tienen subcolecciones),
 * y la app anterior creaba exactamente eso. Estas rutas se leen directamente.
 * El comodín `*` se resuelve listando la colección padre.
 */
const EXTRA_PATH_PATTERNS = [
  'artifacts/public/data/employees',
  'artifacts/public/data/logs',
  'artifacts/public/data/reports',
];

/**
 * Identificadores de aplicación que se prueban cuando la colección `artifacts`
 * no devuelve ningún documento (porque sus hijos son «fantasma»).
 * Se puede añadir más con `--app-id <id>`.
 */
const KNOWN_APP_IDS = [];

/** Lee el valor de `--clave valor`. */
function arg(name, fallback = null) {
  const index = args.indexOf('--' + name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const projectId = arg('project', PROD_PROJECT);
const outRoot = arg('out', 'respaldos');
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outDir = path.join(outRoot, stamp);

/*
 * Salvaguarda de objetivo (se ejecuta antes de importar el Admin SDK).
 *
 * Reglas:
 *   1. Sin `--confirmo-respaldo-de-produccion` SOLO se admite un proyecto demo.
 *   2. `FIRESTORE_EMULATOR_HOST` definido con un proyecto que no es demo es una
 *      combinación contradictoria: alguien cree estar en local y apunta a un
 *      proyecto con nombre real. Se aborta.
 */
const isDemoProject = projectId.startsWith('demo-');
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;

if (emulatorHost && !isDemoProject) {
  console.error('\n⛔ Combinación contradictoria: FIRESTORE_EMULATOR_HOST está definido');
  console.error('   (' + emulatorHost + ') pero el proyecto "' + projectId + '" no es de pruebas.');
  console.error('   Un proyecto real nunca se usa con el emulador.\n');
  process.exit(1);
}

const targetsProduction = projectId === PROD_PROJECT && !emulatorHost;
if (!isDemoProject && !targetsProduction) {
  console.error('\n⛔ Proyecto no esperado: "' + projectId + '".');
  console.error('   Este script solo admite el proyecto de producción (' + PROD_PROJECT + ')');
  console.error('   o un proyecto de pruebas con prefijo "demo-".\n');
  process.exit(1);
}
if (targetsProduction && !args.includes('--confirmo-respaldo-de-produccion')) {
  console.error('\n⛔ Respaldo bloqueado: apunta al proyecto de producción (' + PROD_PROJECT + ').');
  console.error('   Contra producción SOLO se ejecuta con autorización explícita:\n');
  console.error('     node scripts/backup-export.mjs --confirmo-respaldo-de-produccion\n');
  console.error('   Para probarlo en local, con los emuladores activos:');
  console.error('     FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/backup-export.mjs --project demo-hepa\n');
  process.exit(1);
}

/** Contadores por ruta, para el resumen final. */
const counts = new Map();

/** Convierte un valor de Firestore a JSON plano conservando los tipos. */
function toPlain(value) {
  if (value === null || value === undefined) return null;
  if (typeof value.toDate === 'function') {
    return { __type: 'timestamp', value: value.toDate().toISOString() };
  }
  if (Array.isArray(value)) return value.map(toPlain);
  if (typeof value === 'object') {
    const result = {};
    for (const key of Object.keys(value)) result[key] = toPlain(value[key]);
    return result;
  }
  return value;
}

/**
 * Recorre una colección recursivamente.
 *
 * AVISO IMPORTANTE: Firestore NO devuelve en las consultas los documentos que
 * solo tienen subcolecciones y ningún campo propio («documentos fantasma»).
 * La app anterior guardaba así (`artifacts/{appId}/public/data/...`), de modo
 * que un recorrido ingenuo perdería esos datos. Además de lo que devuelve
 * Firestore, `main()` explora las rutas conocidas de `EXTRA_PATHS` con
 * `collection(...)` directa, que sí funciona aunque el padre no se liste.
 */
async function walkCollection(collectionRef, route) {
  const snapshot = await collectionRef.get();
  counts.set(route, (counts.get(route) ?? 0) + snapshot.size);

  const documents = [];
  for (const docSnapshot of snapshot.docs) {
    const subcollections = {};
    const childCollections = await docSnapshot.ref.listCollections();
    for (const child of childCollections) {
      subcollections[child.id] = await walkCollection(child, route + '/' + docSnapshot.id + '/' + child.id);
    }
    documents.push({ id: docSnapshot.id, data: toPlain(docSnapshot.data()), subcollections });
  }
  return documents;
}

/**
 * Recorre una ruta concreta aunque su padre no aparezca en `listCollections()`.
 * Se usa para las rutas históricas conocidas.
 */
async function walkKnownPath(db, pathString) {
  const segments = pathString.split('/').filter(Boolean);
  // Último segmento = colección; los anteriores = documentos.
  const collectionId = segments[segments.length - 1];
  const documentPath = segments.slice(0, -1);

  let ref = db.collection(collectionId);
  if (documentPath.length > 0) {
    ref = db.doc(documentPath.join('/')).collection(collectionId);
  }

  const snapshot = await ref.get();
  if (snapshot.size === 0) return null;

  counts.set(pathString, snapshot.size);
  const documents = [];
  for (const docSnapshot of snapshot.docs) {
    const subcollections = {};
    const childCollections = await docSnapshot.ref.listCollections();
    for (const child of childCollections) {
      subcollections[child.id] = await walkCollection(child, pathString + '/' + docSnapshot.id + '/' + child.id);
    }
    documents.push({ id: docSnapshot.id, data: toPlain(docSnapshot.data()), subcollections });
  }
  return documents;
}

/** Punto de entrada. */
async function main() {
  console.log('\nRespaldo de ' + projectId + ' → ' + outDir + '\n');

  const { initializeApp, applicationDefault } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');

  const useEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  const app = initializeApp(
    useEmulator ? { projectId } : { credential: applicationDefault(), projectId },
    'backup',
  );
  const db = getFirestore(app);

  fs.mkdirSync(outDir, { recursive: true });

  const rootCollections = await db.listCollections();
  if (rootCollections.length === 0) console.log('  (la base de datos no tiene colecciones raíz)');

  const tree = {};
  for (const collectionRef of rootCollections) {
    tree[collectionRef.id] = await walkCollection(collectionRef, collectionRef.id);
  }

  /*
   * Rutas históricas de la app anterior (`artifacts/{appId}/public/data/...`).
   * Se exploran por separado porque los documentos intermedios suelen no tener
   * campos propios y Firestore no los devuelve en las consultas normales.
   * Para cada appId encontrado se leen las colecciones de datos conocidas.
   */
  const appIds = new Set();
  const artifactsSnapshot = await db.collection('artifacts').get();
  for (const doc of artifactsSnapshot.docs) appIds.add(doc.id);
  // Si `artifacts` tampoco aparece, se prueban los ids vistos en el pasado.
  if (appIds.size === 0) {
    for (const appId of KNOWN_APP_IDS) appIds.add(appId);
  }

  for (const appId of appIds) {
    for (const suffix of EXTRA_PATH_PATTERNS) {
      const fullPath = 'artifacts/' + appId + '/' + suffix.replace(/^artifacts\//, '');
      const found = await walkKnownPath(db, fullPath);
      if (found) {
        tree[appId + '-' + suffix.split('/').pop()] = found;
      }
    }
  }

  for (const name of Object.keys(tree)) {
    fs.writeFileSync(path.join(outDir, name + '.json'), JSON.stringify(tree[name], null, 2), 'utf8');
  }

  const summaryLines = ['Ruta\tDocumentos'];
  let total = 0;
  const sorted = [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  for (const [route, amount] of sorted) {
    summaryLines.push(route + '\t' + amount);
    total += amount;
  }
  summaryLines.push('TOTAL\t' + total);
  fs.writeFileSync(path.join(outDir, 'resumen-conteos.txt'), summaryLines.join('\n'), 'utf8');

  console.log('Conteos por ruta:');
  for (const [route, amount] of sorted) {
    console.log('  ' + route.padEnd(56) + ' ' + String(amount).padStart(5));
  }
  console.log('  ' + 'TOTAL'.padEnd(56) + ' ' + String(total).padStart(5));

  fs.writeFileSync(
    path.join(outDir, 'manifest.json'),
    JSON.stringify({
      projectId,
      exportedAt: new Date().toISOString(),
      emulator: useEmulator,
      rootCollections: rootCollections.map((collectionRef) => collectionRef.id),
      counts: Object.fromEntries(counts),
      totalDocuments: total,
    }, null, 2),
    'utf8',
  );

  console.log('\n✅ Respaldo completo: ' + total + ' documentos en ' + outDir + '\n');
  console.log('   Guarda esta carpeta fuera del repositorio (contiene datos personales).\n');
}

main().catch((error) => {
  console.error('Error:', error.message);
  process.exit(1);
});

