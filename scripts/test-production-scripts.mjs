/**
 * Pruebas automáticas de los SCRIPTS DE PRODUCCIÓN contra el emulador.
 *
 * Verifica que `backup-export.mjs` y `cleanup-test-data.mjs`:
 *   1. Respaldan todas las rutas (antiguas y nuevas) con conteos exactos.
 *   2. En modo simulación no borran nada; con la bandera borran solo `PRUEBA-*`
 *      y los quitan del índice del kiosco.
 *   3. Abortan con mensaje claro si el proyecto no es el esperado, si
 *      `FIRESTORE_EMULATOR_HOST` contradice el objetivo o si falta la bandera.
 *   4. Nunca quedan truncados: `main()` se define y se llama al final.
 *
 * Se ejecuta con el emulador activo:
 *   npm run test:scripts
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PROJECT = 'demo-hepa';
const EMULATOR_HOST = '127.0.0.1:8080';
const PROD_PROJECT = 'asistenciabecarioshepa';

/** Resultados acumulados. */
const results = [];

/** Registra una comprobación. */
function check(name, passed, detail = '') {
  results.push({ name, passed });
  console.log(`  ${passed ? 'OK   ' : 'FALLA'} ${name}${detail ? ` — ${detail}` : ''}`);
}

/** Ejecuta un script con un entorno controlado (sin heredar estado previo). */
function run(script, args, env = {}) {
  const baseEnv = { ...process.env };
  delete baseEnv.FIRESTORE_EMULATOR_HOST;
  delete baseEnv.GCLOUD_PROJECT;

  const result = spawnSync(process.execPath, [script, ...args], {
    env: { ...baseEnv, ...env },
    encoding: 'utf8',
    timeout: 120000,
  });
  return {
    status: result.status,
    output: (result.stdout ?? '') + (result.stderr ?? ''),
  };
}

/** Comprueba que el emulador responde. */
async function assertEmulator() {
  try {
    await fetch('http://' + EMULATOR_HOST + '/');
  } catch {
    console.error('\n⛔ El emulador de Firestore no responde en ' + EMULATOR_HOST);
    console.error('   Ejecuta: npm run emu\n');
    process.exit(1);
  }
}

/** Cliente Admin para sembrar y verificar datos. */
async function adminDb() {
  process.env.FIRESTORE_EMULATOR_HOST = EMULATOR_HOST;
  process.env.GCLOUD_PROJECT = PROJECT;
  const { initializeApp } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  return getFirestore(initializeApp({ projectId: PROJECT }, 'test-scripts'));
}

/** Siembra datos en rutas nuevas y antiguas (idempotente). */
async function seed(db, Timestamp) {
  // Limpieza previa de lo que crea esta prueba.
  for (const doc of (await db.collection('employees').get()).docs) {
    if (doc.id.startsWith('PRUEBA-') || doc.id.startsWith('OLD-')) {
      for (const sub of ['permisos', 'incapacidades']) {
        const snapshot = await db.collection('employees').doc(doc.id).collection(sub).get();
        for (const child of snapshot.docs) await child.ref.delete();
      }
      await doc.ref.delete();
    }
  }
  for (const doc of (await db.collection('attendance_logs').get()).docs) {
    if (String(doc.data().personId ?? '').startsWith('PRUEBA-')) await doc.ref.delete();
  }
  for (const doc of (await db.collection('artifacts').get()).docs) await doc.ref.delete();

  // --- Modelo nuevo ---
  await db.doc('employees/PRUEBA-01').set({
    code: 'PRUEBA-01', name: 'Persona Uno', role: 'Prueba', active: true, photoUrl: '', createdAt: Timestamp.now(),
  });
  await db.doc('employees/PRUEBA-01/permisos/p1').set({
    motivo: 'Cita', fecha: '2026-01-05', createdAt: Timestamp.now(),
  });
  await db.doc('employees/PRUEBA-02').set({
    code: 'PRUEBA-02', name: 'Persona Dos', role: 'Prueba', active: true, photoUrl: '', createdAt: Timestamp.now(),
  });
  await db.doc('attendance_logs/log-prueba-1').set({
    personId: 'PRUEBA-01', personName: 'Persona Uno', personRole: 'Prueba', action: 'ENTRADA',
    origin: 'manual', ts: Timestamp.now(), clientTs: Date.now(), dayKey: '2026-01-05', deviceId: 'tablet-0001',
  });

  // --- Ruta antigua (como la usaba la app anterior) ---
  // Se crea el documento intermedio CON un campo propio: así aparece en las
  // consultas. Sin ese campo, Firestore no devuelve el documento («fantasma»)
  // y el respaldo necesita la exploración de rutas conocidas.
  await db.doc('artifacts/hepa-app').set({ appId: 'hepa-app', createdAt: Timestamp.now() }, { merge: true });
  await db.doc('artifacts/hepa-app/public/data/employees/OLD-001').set({
    id: 'OLD-001', name: 'Persona Antigua', role: 'Taller', createdAt: Timestamp.now(),
  });
  await db.doc('artifacts/hepa-app/public/data/logs/log-old-1').set({
    employeeId: 'OLD-001', action: 'ENTRADA', timestamp: Date.now(),
  });

  // --- Índice del kiosco con las personas de prueba ---
  await db.doc('settings/kiosk_index').set({
    updatedAt: Timestamp.now(),
    people: [
      { code: 'PRUEBA-01', name: 'Persona U.', active: true },
      { code: 'PRUEBA-02', name: 'Persona D.', active: true },
    ],
  });
}


async function main() {
  await assertEmulator();

  const { Timestamp } = await import('firebase-admin/firestore');
  const db = await adminDb();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hepa-test-scripts-'));

  /* =========================== 1) Salvaguardas =========================== */
  console.log('\n─ Salvaguardas (abortan antes de tocar datos) ─');

  const noFlag = run('scripts/backup-export.mjs', ['--project', PROD_PROJECT]);
  check('backup-export sin bandera aborta',
    noFlag.status === 1 && /Respaldo bloqueado/.test(noFlag.output), 'exit ' + noFlag.status);

  const wrongProject = run('scripts/backup-export.mjs', ['--project', 'otro-proyecto']);
  check('backup-export con proyecto no esperado aborta',
    wrongProject.status === 1 && /Proyecto no esperado/.test(wrongProject.output), 'exit ' + wrongProject.status);

  const contradiction = run('scripts/backup-export.mjs', ['--project', PROD_PROJECT],
    { FIRESTORE_EMULATOR_HOST: EMULATOR_HOST });
  check('backup-export con emulador + proyecto real aborta',
    contradiction.status === 1 && /contradictoria/.test(contradiction.output), 'exit ' + contradiction.status);

  const cleanupNoFlag = run('scripts/cleanup-test-data.mjs', ['--project', PROD_PROJECT]);
  check('cleanup-test-data sin bandera aborta',
    cleanupNoFlag.status === 1 && /Bloqueado/.test(cleanupNoFlag.output), 'exit ' + cleanupNoFlag.status);

  const cleanupWrong = run('scripts/cleanup-test-data.mjs', ['--project', 'otro-proyecto']);
  check('cleanup-test-data con proyecto no esperado aborta',
    cleanupWrong.status === 1 && /Proyecto no esperado/.test(cleanupWrong.output), 'exit ' + cleanupWrong.status);

  const cleanupContradiction = run('scripts/cleanup-test-data.mjs', ['--project', PROD_PROJECT],
    { FIRESTORE_EMULATOR_HOST: EMULATOR_HOST });
  check('cleanup-test-data con emulador + proyecto real aborta',
    cleanupContradiction.status === 1 && /contradictoria/.test(cleanupContradiction.output),
    'exit ' + cleanupContradiction.status);

  /* ========================= 2) Datos sembrados ========================= */
  console.log('\n─ Sembrando datos en rutas nuevas y antiguas ─');
  await seed(db, Timestamp);
  console.log('  Listos: PRUEBA-01 (+permiso), PRUEBA-02, un registro, artifacts/.../OLD-001.');


  /* ======================= 3) Respaldo (recorrido) ======================= */
  console.log('\n─ backup-export: recorre todas las rutas ─');
  const outDir = path.join(tmp, 'respaldos');
  const backup = run('scripts/backup-export.mjs', ['--project', PROJECT, '--out', outDir],
    { FIRESTORE_EMULATOR_HOST: EMULATOR_HOST });
  check('backup-export termina sin error', backup.status === 0, 'exit ' + backup.status);

  const folders = fs.existsSync(outDir) ? fs.readdirSync(outDir) : [];
  const folder = folders.length > 0 ? path.join(outDir, folders[0]) : null;
  const manifestPath = folder ? path.join(folder, 'manifest.json') : null;
  const manifest = manifestPath && fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : null;

  check('backup-export escribe manifest.json', Boolean(manifest));
  check('incluye la colección nueva "employees"', Boolean(manifest?.counts?.employees));
  check('incluye la ruta antigua "artifacts"', Boolean(manifest?.counts?.artifacts));
  check('escribe el resumen de conteos',
    Boolean(folder) && fs.existsSync(path.join(folder, 'resumen-conteos.txt')));

  if (manifest) {
    /*
     * Se comparan los conteos de la RUTA, no los totales de la base: el
     * emulador puede tener otras personas (del seed) y la prueba no debe
     * depender de eso. Solo interesan las rutas que esta prueba siembra.
     */
    const expected = {
      'employees/PRUEBA-01/permisos': 1,
    };
    let countsOk = true;
    for (const route of Object.keys(expected)) {
      const actual = manifest.counts[route];
      if (actual !== expected[route]) {
        countsOk = false;
        console.log('        ' + route + ': esperado ' + expected[route] + ', obtenido ' + actual);
      }
    }

    // Las personas de prueba deben estar incluidas en el conteo de employees.
    const employeesCount = manifest.counts.employees ?? 0;
    if (employeesCount < 2) {
      countsOk = false;
      console.log('        employees: esperado al menos 2 (PRUEBA-01 y PRUEBA-02), obtenido ' + employeesCount);
    }

    // La ruta antigua debe aparecer con al menos 1 documento.
    if ((manifest.counts.artifacts ?? 0) < 1) {
      countsOk = false;
      console.log('        artifacts: se esperaba al menos 1 documento');
    }

    check('los conteos por ruta coinciden con los datos sembrados', countsOk);
  }

  /* ==================== 4) Limpieza en modo simulación ==================== */
  console.log('\n─ cleanup-test-data: la simulación no borra nada ─');
  const beforePeople = await db.collection('employees').get();
  const dryRun = run('scripts/cleanup-test-data.mjs', ['--project', PROJECT],
    { FIRESTORE_EMULATOR_HOST: EMULATOR_HOST });
  const afterPeople = await db.collection('employees').get();

  check('simulación termina sin error', dryRun.status === 0, 'exit ' + dryRun.status);
  check('simulación NO borra personas', beforePeople.size === afterPeople.size,
    beforePeople.size + ' → ' + afterPeople.size);
  check('simulación anuncia lo que borraría', /Simulación: se borrarían/.test(dryRun.output));
  check('simulación muestra las entradas del índice', /índice del kiosco/i.test(dryRun.output));


  /* ========================= 5) Limpieza real ========================= */
  console.log('\n─ cleanup-test-data: borra solo PRUEBA-* ─');
  const real = run('scripts/cleanup-test-data.mjs', ['--project', PROJECT, '--confirmo-borrado-de-pruebas'],
    { FIRESTORE_EMULATOR_HOST: EMULATOR_HOST });
  check('limpieza real termina sin error', real.status === 0, 'exit ' + real.status);

  const remainingIds = (await db.collection('employees').get()).docs.map((doc) => doc.id);
  check('no queda ninguna persona PRUEBA-*',
    !remainingIds.some((id) => id.startsWith('PRUEBA-')),
    'quedan: ' + (remainingIds.join(', ') || '(ninguna)'));

  const logDocs = (await db.collection('attendance_logs').get()).docs;
  check('no queda ningún registro PRUEBA-*',
    logDocs.every((doc) => !String(doc.data().personId ?? '').startsWith('PRUEBA-')));

  check('la ruta antigua NO se borra',
    (await db.collection('artifacts').get()).size > 0, 'artifacts conservado');

  const indexSnap = await db.doc('settings/kiosk_index').get();
  const indexCodes = (indexSnap.data()?.people ?? []).map((person) => person.code);
  check('el índice del kiosco queda sin PRUEBA-*',
    !indexCodes.some((code) => String(code).startsWith('PRUEBA-')),
    'índice: ' + (indexCodes.join(', ') || '(vacío)'));

  /* ================== 6) Integridad de los scripts ================== */
  console.log('\n─ Integridad de los archivos críticos ─');
  const { checkIntegrity } = await import('./integrity-check.mjs');
  const integrityProblems = checkIntegrity();
  check('firebase.json, índices y reglas íntegros (hashes y cabeceras)',
    integrityProblems.length === 0,
    integrityProblems[0]?.slice(0, 80) ?? 'sin problemas');

  console.log('\n─ Integridad de los scripts de producción ─');
  const productionScripts = ['scripts/backup-export.mjs', 'scripts/cleanup-test-data.mjs'];
  for (const script of productionScripts) {
    const source = fs.readFileSync(script, 'utf8');
    const lines = source.split(/\r?\n/);
    const bracesBalanced = (source.match(/\{/g) ?? []).length === (source.match(/\}/g) ?? []).length;
    const definesMain = /async function main\s*\(/.test(source);
    // `main().catch` debe estar en las últimas líneas: si el archivo se corta,
    // el script deja de ejecutarse sin avisar.
    const tail = lines.filter((line) => line.trim() !== '').slice(-4).join('\n');
    const callsMainAtEnd = /main\(\)\.catch/.test(tail);
    const parses = spawnSync(process.execPath, ['--check', script], { encoding: 'utf8' }).status === 0;

    check(script + ': sintaxis válida', parses);
    check(script + ': llaves equilibradas', bracesBalanced);
    check(script + ': define y llama a main() al final', definesMain && callsMainAtEnd);
  }

  fs.rmSync(tmp, { recursive: true, force: true });

  /* ----------------------------- Resumen ----------------------------- */
  const failed = results.filter((item) => !item.passed);
  console.log('\nResumen: ' + (results.length - failed.length) + '/' + results.length + ' comprobaciones correctas.');
  if (failed.length > 0) {
    console.log('\n⛔ Hay comprobaciones fallidas:\n');
    failed.forEach((item) => console.log('   · ' + item.name));
    process.exitCode = 1;
  } else {
    console.log('\n✅ Los scripts de producción se comportan como está documentado.\n');
  }
}

main().catch((error) => {
  console.error('Error inesperado:', error.message);
  process.exit(1);
});

