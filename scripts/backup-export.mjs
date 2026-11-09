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

/** Lee el valor de `--clave valor`. */
function arg(name, fallback = null) {
  const index = args.indexOf('--' + name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const projectId = arg('project', PROD_PROJECT);
const outRoot = arg('out', 'respaldos');
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outDir = path.join(outRoot, stamp);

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

/** Recorre una colección recursivamente usando `listCollections()`. */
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

/** Punto de entrada. */
async function main() {
  const isProduction = projectId === PROD_PROJECT && !process.env.FIRESTORE_EMULATOR_HOST;
  if (isProduction && !args.includes('--confirmo-respaldo-de-produccion')) {
    console.error('\n⛔ Respaldo bloqueado: apunta al proyecto de producción (' + PROD_PROJECT + ').');
    console.error('   Contra producción SOLO se ejecuta con autorización explícita:\n');
    console.error('     node scripts/backup-export.mjs --confirmo-respaldo-de-produccion\n');
    console.error('   Para probarlo en local, con los emuladores activos:');
    console.error('     FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/backup-export.mjs --project demo-hepa\n');
    process.exit(1);
  }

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

