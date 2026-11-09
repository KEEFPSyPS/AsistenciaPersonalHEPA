/**
 * Respaldo COMPLETO de solo lectura de la base de datos (Admin SDK).
 *
 * Exporta todas las colecciones y subcolecciones a JSON con marca de tiempo.
 * **No escribe nada** en Firestore: solo lee.
 *
 * Requiere credenciales locales (NUNCA en el repositorio):
 *   gcloud auth application-default login
 *
 * Uso:
 *   node scripts/backup-export.mjs                       # a respaldos/<fecha>/
 *   node scripts/backup-export.mjs --out mis-respaldos
 *   node scripts/backup-export.mjs --project demo-hepa   # contra el emulador
 *
 * Cada colección se guarda en un archivo `<coleccion>.json` con los documentos
 * completos (incluidos los Timestamp, convertidos a ISO 8601 con `__type`).
 */
import fs from 'node:fs';
import path from 'node:path';

const PROD_PROJECT = 'asistenciabecarioshepa';

/** Colecciones de nivel superior que se exportan. */
const COLLECTIONS = ['employees', 'attendance_logs', 'attendance_corrections', 'audit_log', 'settings'];

/** Subcolecciones dentro de cada persona. */
const PERSON_SUBCOLLECTIONS = ['permisos', 'incapacidades'];

const args = process.argv.slice(2);

/** Lee el valor de `--clave valor`. */
function arg(name, fallback = null) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const projectId = arg('project', PROD_PROJECT);
const outRoot = arg('out', 'respaldos');

/** Marca de tiempo legible para el nombre de la carpeta. */
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outDir = path.join(outRoot, stamp);

/**
 * Convierte un valor de Firestore a JSON plano, conservando los tipos.
 * Los Timestamp se guardan como `{ __type: 'timestamp', value: ISO }` para
 * poder reconstruirlos al restaurar.
 */
function toPlain(value) {
  if (value === null || value === undefined) return null;
  if (typeof value?.toDate === 'function') {
    return { __type: 'timestamp', value: value.toDate().toISOString() };
  }
  if (Array.isArray(value)) return value.map(toPlain);
  if (typeof value === 'object') {
    const result = {};
    for (const [key, inner] of Object.entries(value)) result[key] = toPlain(inner);
    return result;
  }
  return value;
}

/** Exporta una colección completa (documentos de primer nivel). */
async function exportCollection(db, name) {
  const snapshot = await db.collection(name).get();
  const rows = snapshot.docs.map((docSnapshot) => ({ id: docSnapshot.id, data: toPlain(docSnapshot.data()) }));
  return rows;
}

/** Exporta las subcolecciones de cada persona. */
async function exportPersonSubcollections(db, people) {
  const result = {};
  for (const person of people) {
    const entry = {};
    for (const sub of PERSON_SUBCOLLECTIONS) {
      const snapshot = await db.collection('employees').doc(person.id).collection(sub).get();
      entry[sub] = snapshot.docs.map((docSnapshot) => ({
        id: docSnapshot.id,
        data: toPlain(docSnapshot.data()),
      }));
    }
    result[person.id] = entry;
  }
  return result;
}

async function main() {
  // Salvaguarda: contra el proyecto real solo se ejecuta con autorización
  // explícita. Sin ella, el script se niega (y explica cómo probarlo).
  const isProduction = projectId === PROD_PROJECT && !process.env.FIRESTORE_EMULATOR_HOST;
  if (isProduction && !args.includes('--confirmo-respaldo-de-produccion')) {
    console.error(`\n⛔ Respaldo bloqueado: apunta al proyecto de producción (${PROD_PROJECT}).`);
    console.error('   Este script se ejecuta contra producción SOLO con autorización explícita:\n');
    console.error('     node scripts/backup-export.mjs --confirmo-respaldo-de-produccion\n');
    console.error('   Para probarlo en local, arranca los emuladores y usa:');
    console.error('     FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/backup-export.mjs --project demo-hepa\n');
    process.exit(1);
  }

  console.log(`\nRespaldo de ${projectId} → ${outDir}\n`);

  const { initializeApp, applicationDefault } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');

  // Contra el emulador se toma la variable de entorno; contra producción se
  // usan las credenciales de aplicación (solo lectura).
  const useEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  const app = initializeApp(
    useEmulator ? { projectId } : { credential: applicationDefault(), projectId },
    'backup',
  );
  const db = getFirestore(app);

  fs.mkdirSync(outDir, { recursive: true });

  let total = 0;
  for (const name of COLLECTIONS) {
    const rows = await exportCollection(db, name);
    fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(rows, null, 2), 'utf8');
    console.log(`  ${name.padEnd(24)} ${String(rows.length).padStart(5)} documentos`);
    total += rows.length;
  }

  const people = await exportCollection(db, 'employees');
  const subcollections = await exportPersonSubcollections(db, people);
  fs.writeFileSync(path.join(outDir, 'personas-subcolecciones.json'), JSON.stringify(subcollections, null, 2), 'utf8');
  const subCount = Object.values(subcollections).reduce(
    (sum, entry) => sum + entry.permisos.length + entry.incapacidades.length,
    0,
  );
  console.log(`  ${'permisos+incapacidades'.padEnd(24)} ${String(subCount).padStart(5)} documentos`);

  fs.writeFileSync(
    path.join(outDir, 'manifest.json'),
    JSON.stringify(
      { projectId, exportedAt: new Date().toISOString(), emulator: useEmulator, collections: COLLECTIONS, totalDocuments: total + subCount },
      null,
      2,
    ),
    'utf8',
  );

  console.log(`\n✅ Respaldo completo: ${total + subCount} documentos en ${outDir}\n`);
  console.log('   Guarda esta carpeta fuera del repositorio (contiene datos personales).\n');
}

main().catch((error) => {
  console.error('Error:', error.message);
  process.exit(1);
});
