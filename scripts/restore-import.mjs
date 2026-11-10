/**
 * RESTAURACIÓN de un respaldo creado por `scripts/backup-export.mjs`.
 *
 * MODO SEGURO POR DEFECTO: `--dry-run`. Sin esa bandera NO escribe nada y solo
 * informa de lo que haría. Para escribir hace falta además `--confirmo-restaurar`.
 *
 * Diseño (ver docs/AUDITORIA.md, área 8):
 *   - Acepta la carpeta de un respaldo (`respaldos/<fecha>/`), con sus archivos
 *     `<coleccion>.json` y su `manifest.json`.
 *   - Reconstruye la jerarquía completa: cada documento trae `subcollections`
 *     (permisos, incapacidades…), que se restauran como subcolecciones.
 *   - Convierte `{ "__type": "timestamp", "value": "ISO" }` de vuelta a
 *     `Timestamp` de Firestore (el respaldo pierde los tipos si no se hace).
 *   - IDA Y VUELTA: `--verificar` compara el respaldo con la base después de
 *     restaurar (documentos, rutas y contenido campo a campo) y falla si hay
 *     diferencias.
 *   - Nunca toca producción: admite el proyecto real solo con
 *     `--confirmo-restaurar --confirmo-produccion` y avisa en voz alta.
 *
 * Uso (emulador):
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
 *     node scripts/restore-import.mjs --project demo-hepa --from respaldos/2026-01-01T00-00-00
 *   … añade --confirmo-restaurar para aplicarlo de verdad.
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

const projectId = arg('project', 'demo-hepa');
const fromDir = arg('from', '');
const dryRun = !args.includes('--confirmo-restaurar');
const verify = args.includes('--verificar');
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const isDemo = projectId.startsWith('demo-');

/* ---------------------------- Salvaguardas ---------------------------- */

if (!fromDir) {
  console.error('Falta --from <carpeta del respaldo>.');
  process.exit(1);
}
if (!fs.existsSync(fromDir)) {
  console.error('No existe la carpeta del respaldo: ' + fromDir);
  process.exit(1);
}
if (emulatorHost && !isDemo) {
  console.error('Combinación contradictoria: FIRESTORE_EMULATOR_HOST con un proyecto no demo.');
  process.exit(1);
}
if (!isDemo && !args.includes('--confirmo-produccion')) {
  console.error('\n⛔ Restaurar sobre un proyecto que no es demo exige:');
  console.error('   --confirmo-restaurar --confirmo-produccion\n');
  process.exit(1);
}

/* ------------------------------ Utilidades ------------------------------ */

/** Convierte los timestamps serializados del respaldo a `Timestamp`. */
function fromPlain(value, Timestamp) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => fromPlain(item, Timestamp));
  if (typeof value === 'object') {
    if (value.__type === 'timestamp' && typeof value.value === 'string') {
      return Timestamp.fromDate(new Date(value.value));
    }
    const result = {};
    for (const key of Object.keys(value)) result[key] = fromPlain(value[key], Timestamp);
    return result;
  }
  return value;
}

/** Lee los archivos de colección de la carpeta de respaldo. */
function readCollections(dir) {
  const manifestPath = path.join(dir, 'manifest.json');
  const manifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : null;
  const files = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.json') && name !== 'manifest.json')
    .sort();
  const collections = files.map((name) => ({
    name: name.replace(/\.json$/, ''),
    documents: JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')),
  }));
  return { manifest, collections };
}

/** Recorre un árbol de documentos restaurando cada nivel. */
async function writeDocuments(db, parentRef, documents, route, counters, dryRun, Timestamp) {
  for (const entry of documents) {
    const ref = parentRef ? parentRef.collection(route).doc(entry.id) : db.doc(route + '/' + entry.id);
    counters.documents += 1;
    if (!dryRun) {
      await ref.set(fromPlain(entry.data ?? {}, Timestamp));
    }
    for (const [subName, subDocuments] of Object.entries(entry.subcollections ?? {})) {
      await writeDocuments(db, ref, subDocuments, subName, counters, dryRun, Timestamp);
    }
  }
}


/** Plan de escritura: cuenta documentos por ruta sin escribir nada. */
function planDocuments(documents, route, plan) {
  let total = 0;
  for (const entry of documents) {
    total += 1;
    const documentRoute = route + '/' + entry.id;
    for (const [subName, subDocuments] of Object.entries(entry.subcollections ?? {})) {
      total += planDocuments(subDocuments, documentRoute + '/' + subName, plan);
    }
  }
  plan.set(route, (plan.get(route) ?? 0) + documents.length);
  return total;
}

/** Convierte a JSON plano comparable (mismo formato que backup-export). */
function toPlain(value) {
  if (value === null || value === undefined) return null;
  if (typeof value.toDate === 'function') return { __type: 'timestamp', value: value.toDate().toISOString() };
  if (Array.isArray(value)) return value.map(toPlain);
  if (typeof value === 'object') {
    const result = {};
    for (const key of Object.keys(value)) result[key] = toPlain(value[key]);
    return result;
  }
  return value;
}

/**
 * Compara el respaldo con lo que hay en la base.
 * @returns {{ok: boolean, problems: string[], compared: number}}
 */
async function verifyAgainstBackup(db, collections) {
  const problems = [];
  let compared = 0;
  const compareDocuments = async (parentRef, documents, route) => {
    for (const entry of documents) {
      const ref = parentRef ? parentRef.collection(route).doc(entry.id) : db.doc(route + '/' + entry.id);
      const snapshot = await ref.get();
      compared += 1;
      if (!snapshot.exists) {
        problems.push('Falta ' + ref.path);
        continue;
      }
      const expected = JSON.stringify(entry.data ?? {});
      const actual = JSON.stringify(toPlain(snapshot.data()));
      if (expected !== actual) problems.push('Difiere ' + ref.path);
      for (const [subName, subDocuments] of Object.entries(entry.subcollections ?? {})) {
        await compareDocuments(ref, subDocuments, subName);
      }
    }
  };
  for (const { name, documents } of collections) {
    await compareDocuments(null, documents, name);
  }
  return { ok: problems.length === 0, problems, compared };
}


/* ------------------------------ Punto de entrada ------------------------------ */

const { manifest, collections } = readCollections(fromDir);
const plan = new Map();
let totalDocuments = 0;
for (const { name, documents } of collections) {
  totalDocuments += planDocuments(documents, name, plan);
}

console.log('\nRestauración de ' + fromDir);
console.log('  proyecto:   ' + projectId + (emulatorHost ? ' (emulador ' + emulatorHost + ')' : ''));
console.log('  modo:       ' + (dryRun ? 'DRY-RUN (no escribe nada)' : 'ESCRITURA REAL'));
if (manifest) {
  console.log('  respaldo:   ' + manifest.exportedAt + ' · ' + manifest.totalDocuments + ' documentos');
}
console.log('  a escribir: ' + totalDocuments + ' documentos en ' + collections.length + ' colección(es) raíz');
for (const [route, amount] of [...plan.entries()].sort()) {
  console.log('    ' + route.padEnd(56) + ' ' + String(amount).padStart(5));
}

if (dryRun) {
  console.log('\n✅ DRY-RUN: no se escribió nada. Añade --confirmo-restaurar para aplicarlo.\n');
  process.exit(0);
}

const { initializeApp, applicationDefault } = await import('firebase-admin/app');
const { getFirestore, Timestamp } = await import('firebase-admin/firestore');
const app = initializeApp(
  emulatorHost ? { projectId } : { credential: applicationDefault(), projectId },
  'restore',
);
const db = getFirestore(app);

const counters = { documents: 0 };
for (const { name, documents } of collections) {
  await writeDocuments(db, null, documents, name, counters, false, Timestamp);
}
console.log('\n✅ Restaurados ' + counters.documents + ' documentos.\n');

if (verify) {
  const result = await verifyAgainstBackup(db, collections);
  if (result.ok) {
    console.log('✅ Verificación de ida y vuelta: ' + result.compared + ' documentos idénticos.\n');
  } else {
    console.error('❌ Verificación fallida (' + result.problems.length + ' problemas):');
    result.problems.slice(0, 20).forEach((problem) => console.error('   · ' + problem));
    process.exit(1);
  }
}

process.exit(0);
