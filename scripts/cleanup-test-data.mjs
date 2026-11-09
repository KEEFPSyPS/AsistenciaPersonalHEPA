/**
 * Borra SOLO los datos de prueba (códigos con prefijo `PRUEBA-`).
 *
 * Qué elimina:
 *   · documentos de `employees` cuyo id empieza por `PRUEBA-`
 *   · sus subcolecciones `permisos` e `incapacidades`
 *   · sus registros en `attendance_logs` (campo `personId` con ese prefijo)
 *   · las anulaciones de esos registros en `attendance_corrections`
 *
 * Modo simulación por defecto: sin la bandera SOLO muestra qué borraría.
 *
 * Requiere credenciales locales (NUNCA en el repositorio):
 *   gcloud auth application-default login
 *
 * Uso:
 *   node scripts/cleanup-test-data.mjs                                  # simulación
 *   node scripts/cleanup-test-data.mjs --confirmo-borrado-de-pruebas    # borra
 *   node scripts/cleanup-test-data.mjs --project demo-hepa              # emulador
 */
import fs from 'node:fs';

const PROD_PROJECT = 'asistenciabecarioshepa';
/** Prefijo obligatorio: si no aparece, el script aborta. */
const TEST_PREFIX = 'PRUEBA-';

const args = process.argv.slice(2);
const confirmed = args.includes('--confirmo-borrado-de-pruebas');

/** Lee el valor de `--clave valor`. */
function arg(name, fallback = null) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const projectId = arg('project', PROD_PROJECT);
const outDir = 'respaldos-borrados';

/*
 * SALVAGUARDA (antes de importar nada): contra el proyecto de producción este
 * script NO se ejecuta sin autorización explícita. Se comprueba aquí arriba a
 * propósito, para que ni siquiera se inicialice el Admin SDK.
 *
 * Además se rechaza:
 *   · un proyecto que no sea de producción ni de pruebas (prefijo `demo-`)
 *   · `FIRESTORE_EMULATOR_HOST` con un proyecto que no es demo (contradicción)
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
if (targetsProduction && !confirmed) {
  console.error(`\n⛔ Bloqueado: este script apunta a producción (${PROD_PROJECT}).`);
  console.error('   Aquí NO se lee ni se escribe nada sin autorización explícita.\n');
  console.error('   Si de verdad quieres limpiar los datos de prueba en producción:');
  console.error('     node scripts/cleanup-test-data.mjs --confirmo-borrado-de-pruebas\n');
  console.error('   Para probarlo en local, con los emuladores activos:');
  console.error('     FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node scripts/cleanup-test-data.mjs --project demo-hepa\n');
  process.exit(1);
}

/** Guarda una copia de lo que se va a borrar (red de seguridad). */
function backup(name, rows) {
  fs.mkdirSync(outDir, { recursive: true });
  const file = `${outDir}/${name}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  fs.writeFileSync(file, JSON.stringify(rows, null, 2), 'utf8');
  return file;
}

async function main() {
  console.log(`\nLimpieza de datos de prueba — ${projectId}`);
  console.log(confirmed ? '  MODO: borrado real\n' : '  MODO: simulación (no borra nada)\n');

  const { initializeApp, applicationDefault } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');

  const useEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  const app = initializeApp(
    useEmulator ? { projectId } : { credential: applicationDefault(), projectId },
    'cleanup',
  );
  const db = getFirestore(app);

  /* ------------------------- Personas de prueba ------------------------- */
  const peopleSnapshot = await db.collection('employees').get();
  const testPeople = peopleSnapshot.docs.filter((doc) => doc.id.startsWith(TEST_PREFIX));

  if (testPeople.length === 0) {
    console.error(`\n⛔ No se encontró ninguna persona con el prefijo "${TEST_PREFIX}".`);
    console.error('   Este script aborta para no borrar datos reales.\n');
    process.exit(1);
  }

  console.log(`Personas con prefijo "${TEST_PREFIX}": ${testPeople.length}`);
  testPeople.forEach((doc) => console.log(`  · ${doc.id} — ${doc.data().name ?? '(sin nombre)'}`));

  /* ------------------------- Registros asociados ------------------------- */
  const logsSnapshot = await db.collection('attendance_logs').get();
  const testLogs = logsSnapshot.docs.filter((doc) => {
    const personId = String(doc.data().personId ?? '');
    return personId.startsWith(TEST_PREFIX);
  });
  console.log(`\nRegistros de asistencia asociados: ${testLogs.length}`);

  /* ---------------------------- Anulaciones ---------------------------- */
  const correctionsSnapshot = await db.collection('attendance_corrections').get();
  const testLogIds = new Set(testLogs.map((doc) => doc.id));
  const testCorrections = correctionsSnapshot.docs.filter((doc) => testLogIds.has(doc.id));
  console.log(`Anulaciones asociadas: ${testCorrections.length}`);

  /* ------------------------- Subcolecciones ------------------------- */
  const subCounts = { permisos: 0, incapacidades: 0 };
  for (const person of testPeople) {
    for (const sub of ['permisos', 'incapacidades']) {
      const snapshot = await db.collection('employees').doc(person.id).collection(sub).get();
      subCounts[sub] += snapshot.size;
    }
  }
  console.log(`Permisos: ${subCounts.permisos} · Incapacidades: ${subCounts.incapacidades}`);

  /* --------------------- Índice del kiosco (settings) --------------------- */
  // El índice guarda un resumen de las personas; si no se limpia, el kiosco
  // seguiría aceptando códigos PRUEBA-* sin conexión.
  const kioskIndexRef = db.doc('settings/kiosk_index');
  const kioskIndexSnap = await kioskIndexRef.get();
  const indexPeople = kioskIndexSnap.exists ? (kioskIndexSnap.data().people ?? []) : [];
  const indexTestPeople = indexPeople.filter((person) => String(person.code ?? '').startsWith(TEST_PREFIX));
  console.log(`Índice del kiosco: ${indexPeople.length} entradas, ${indexTestPeople.length} con prefijo "${TEST_PREFIX}"`);
  if (indexTestPeople.length > 0) {
    console.log(`  Se quitarían del índice: ${indexTestPeople.map((person) => person.code).join(', ')}`);
  }

  const totalDocs = testPeople.length + testLogs.length + testCorrections.length
    + subCounts.permisos + subCounts.incapacidades + indexTestPeople.length;

  if (!confirmed) {
    console.log(`\nSimulación: se borrarían ${totalDocs} documentos (incluye ${indexTestPeople.length} entradas del índice del kiosco).`);
    console.log('   Para borrar de verdad, repite con: --confirmo-borrado-de-pruebas\n');
    process.exit(0);
  }

  /* ------------------------------- Borrado ------------------------------- */
  const peopleBackup = backup('employees-borrados', testPeople.map((d) => ({ id: d.id, data: d.data() })));
  const logsBackup = backup('logs-borrados', testLogs.map((d) => ({ id: d.id, data: d.data() })));
  console.log(`\nCopia de seguridad en:\n  ${peopleBackup}\n  ${logsBackup}\n`);

  let deleted = 0;
  for (const correction of testCorrections) {
    await correction.ref.delete();
    deleted += 1;
  }
  for (const log of testLogs) {
    await log.ref.delete();
    deleted += 1;
  }
  for (const person of testPeople) {
    for (const sub of ['permisos', 'incapacidades']) {
      const snapshot = await db.collection('employees').doc(person.id).collection(sub).get();
      for (const doc of snapshot.docs) {
        await doc.ref.delete();
        deleted += 1;
      }
    }
    await person.ref.delete();
    deleted += 1;
  }

  console.log(`✅ Borrados ${deleted} documentos de prueba.`);

  // Actualizar el índice del kiosco (sin las personas de prueba).
  if (indexTestPeople.length > 0) {
    const remaining = indexPeople.filter((person) => !String(person.code ?? '').startsWith(TEST_PREFIX));
    const { Timestamp } = await import('firebase-admin/firestore');
    await kioskIndexRef.set(
      { updatedAt: Timestamp.now(), people: remaining, updatedBy: 'cleanup-test-data' },
      { merge: true },
    );
    console.log(`   Índice del kiosco actualizado: ${remaining.length} entradas (quitadas ${indexTestPeople.length}).`);
  }

  console.log('\n   El kiosco descargará el índice nuevo al reconectar o al abrir como admin.\n');
}

main().catch((error) => {
  console.error('Error:', error.message);
  process.exit(1);
});
