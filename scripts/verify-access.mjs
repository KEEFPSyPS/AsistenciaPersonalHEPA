/**
 * Verificación de ACCESO con las reglas reales, en el EMULADOR.
 *
 * Reproduce en local, sin tocar producción, la misma lista de comprobaciones
 * que se harán a mano en el Simulador de reglas (docs/DESPLIEGUE.md):
 *
 *   · sin autenticar  → todo denegado
 *   · kiosco          → get de persona e índice, NUNCA list
 *   · supervisor      → permisos sí, incapacidades no
 *   · admin           → todo, pero asistencias inmutables
 *
 * Aborta si no detecta el emulador de Firestore.
 *
 * Uso: npm run verify:access    (usa `firebase emulators:exec`)
 */
const FIRESTORE_EMULATOR = '127.0.0.1:8080';
const PROJECT = 'demo-hepa';

/** Resultados acumulados para el resumen final. */
const checks = [];

import fsSync from 'node:fs';

/** Registra una comprobación (consola + archivo, para poder verificarla). */
function check(name, passed, detail = '') {
  checks.push({ name, passed });
  const line = `  ${passed ? 'OK  ' : 'FALLA'} ${name}${detail ? ` — ${detail}` : ''}`;
  console.log(line);
  try {
    fsSync.appendFileSync('verify-access.log', `${line}\n`, 'utf8');
  } catch {
    // Si no se puede escribir el registro, la comprobación sigue siendo válida.
  }
}

/** Comprueba que el emulador responde. */
async function assertEmulator() {
  try {
    await fetch(`http://${FIRESTORE_EMULATOR}/`);
  } catch (error) {
    console.error('\n⛔ El emulador de Firestore no responde en', FIRESTORE_EMULATOR);
    console.error('   Este script se ejecuta con: npm run verify:access\n');
    console.error('   Detalle:', error.message, '\n');
    process.exit(1);
  }
}

/** Espera una denegación y la reporta. */
async function expectDenied(name, operation) {
  try {
    await operation();
    check(name, false, 'la operación fue PERMITIDA cuando debía denegarse');
  } catch (error) {
    // El SDK devuelve `permission-denied` (código) o un mensaje equivalente.
    const code = String(error.code ?? '');
    const message = String(error.message ?? '');
    const denied = code.includes('permission-denied')
      || /insufficient permissions|Missing or insufficient/i.test(message);
    check(name, denied, denied ? 'denegado' : `error inesperado: ${code || message}`);
  }
}

/** Espera un éxito y lo reporta. */
async function expectAllowed(name, operation) {
  try {
    await operation();
    check(name, true, 'permitido');
  } catch (error) {
    check(name, false, `denegado por error: ${error.code ?? error.message}`);
  }
}


async function main() {
  await assertEmulator();

  /* ------------------ Integridad de archivos críticos ------------------ */
  console.log('\n─ Integridad de archivos críticos ─');
  const { checkIntegrity } = await import('./integrity-check.mjs');
  const integrityProblems = checkIntegrity();
  check('firebase.json, índices y reglas íntegros',
    integrityProblems.length === 0,
    integrityProblems[0]?.slice(0, 80) ?? 'sin problemas');

  const { initializeTestEnvironment } = await import('@firebase/rules-unit-testing');
  const fs = await import('node:fs');
  const { doc, getDoc, getDocs, collection, setDoc, deleteDoc, serverTimestamp } = await import('firebase/firestore');

  const testEnv = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: fs.readFileSync('firestore.rules', 'utf8'),
    },
  });

  /** Clave del día en la zona de la empresa. */
  const dayKey = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());

  // Datos mínimos que necesitan las comprobaciones (se saltan las reglas).
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'employees', 'HEPA-101'), {
      code: 'HEPA-101', name: 'Ana Lucía Ramírez', role: 'Ventas', active: true, photoUrl: '', createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'settings', 'kiosk_index'), {
      updatedAt: serverTimestamp(), people: [{ code: 'HEPA-101', name: 'Ana R.', active: true }],
    });
    await setDoc(doc(db, 'employees', 'HEPA-101', 'permisos', 'permiso-1'), {
      motivo: 'Cita médica', fecha: '2026-01-05', createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'employees', 'HEPA-101', 'incapacidades', 'inc-1'), {
      tipo: 'Enfermedad', inicio: '2026-01-01', fin: '2026-01-03', createdAt: serverTimestamp(),
    });
  });

  /* ------------------------- Sin autenticar ------------------------- */
  console.log('\n─ Sin autenticar (debe denegarse todo) ─');
  const anon = testEnv.unauthenticatedContext().firestore();
  await expectDenied('get employees/HEPA-101', () => getDoc(doc(anon, 'employees', 'HEPA-101')));
  await expectDenied('list employees', () => getDocs(collection(anon, 'employees')));
  await expectDenied('list attendance_logs', () => getDocs(collection(anon, 'attendance_logs')));
  await expectDenied('get settings/kiosk_index', () => getDoc(doc(anon, 'settings', 'kiosk_index')));

  /* ---------------------------- Kiosco ---------------------------- */
  console.log('\n─ Kiosco (get sí, list no) ─');
  const kiosk = testEnv.authenticatedContext('kiosco-1', { role: 'kiosco' }).firestore();
  await expectAllowed('get employees/HEPA-101', () => getDoc(doc(kiosk, 'employees', 'HEPA-101')));
  await expectDenied('list employees', () => getDocs(collection(kiosk, 'employees')));
  await expectAllowed('get settings/kiosk_index', () => getDoc(doc(kiosk, 'settings', 'kiosk_index')));
  await expectDenied('list settings', () => getDocs(collection(kiosk, 'settings')));
  await expectDenied('list attendance_logs', () => getDocs(collection(kiosk, 'attendance_logs')));
  await expectDenied('create employees', () => setDoc(doc(kiosk, 'employees', 'HEPA-999'), {
    code: 'HEPA-999', name: 'X', role: 'X', active: true, photoUrl: '', createdAt: serverTimestamp(),
  }));
  await expectDenied('create audit_log', () => setDoc(doc(kiosk, 'audit_log', 'a1'), {
    actorUid: 'kiosco-1', actorEmail: 'x@y.z', action: 'test', targetPath: 'x', changedFields: ['a'], ts: serverTimestamp(),
  }));

  await runStaffChecks(testEnv, doc, getDocs, collection, setDoc, deleteDoc, serverTimestamp, dayKey);

  await testEnv.cleanup();

  const failed = checks.filter((item) => !item.passed);
  console.log(`\nResumen: ${checks.length - failed.length}/${checks.length} comprobaciones correctas.`);
  if (failed.length > 0) {
    console.log('\n⛔ Hay comprobaciones fallidas.\n');
    process.exitCode = 1;
  } else {
    console.log('\n✅ Las reglas se comportan como está documentado.\n');
  }
}

/** Comprobaciones de supervisor y admin (incluida la inmutabilidad). */
async function runStaffChecks(testEnv, doc, getDocs, collection, setDoc, deleteDoc, serverTimestamp, dayKey) {
  /* --------------------------- Supervisor --------------------------- */
  console.log('\n─ Supervisor (permisos sí, incapacidades no) ─');
  const supervisor = testEnv.authenticatedContext('supervisor-1', { role: 'supervisor' }).firestore();
  await expectAllowed('list employees', () => getDocs(collection(supervisor, 'employees')));
  await expectAllowed('list permisos', () => getDocs(collection(supervisor, 'employees', 'HEPA-101', 'permisos')));
  await expectDenied('list incapacidades', () => getDocs(collection(supervisor, 'employees', 'HEPA-101', 'incapacidades')));
  await expectDenied('create employees', () => setDoc(doc(supervisor, 'employees', 'HEPA-998'), {
    code: 'HEPA-998', name: 'X', role: 'X', active: true, photoUrl: '', createdAt: serverTimestamp(),
  }));

  /* ----------------------------- Admin ----------------------------- */
  console.log('\n─ Admin (todo, pero asistencias inmutables) ─');
  const admin = testEnv.authenticatedContext('admin-1', { role: 'admin' }).firestore();
  await expectAllowed('list employees', () => getDocs(collection(admin, 'employees')));
  await expectAllowed('list incapacidades', () => getDocs(collection(admin, 'employees', 'HEPA-101', 'incapacidades')));
  await expectAllowed('create employees', () => setDoc(doc(admin, 'employees', 'HEPA-200'), {
    code: 'HEPA-200', name: 'Nueva Persona', role: 'Ventas', active: true, photoUrl: '', createdAt: serverTimestamp(),
  }));

  // Asistencia válida creada por el kiosco, para probar la inmutabilidad.
  const kiosk = testEnv.authenticatedContext('kiosco-1', { role: 'kiosco' }).firestore();
  const logId = '3f2b8c1e-9d4a-4b6f-8e2c-1a5d7f9b0c3e';
  await expectAllowed('create attendance_logs (kiosco, esquema válido)', () => setDoc(doc(kiosk, 'attendance_logs', logId), {
    // Ojo: `logId` NO se guarda como campo (la regla usa `hasOnly`); el id es
    // el nombre del documento.
    personId: 'HEPA-101',
    personName: 'Ana Lucía Ramírez',
    personRole: 'Ventas',
    action: 'ENTRADA',
    origin: 'manual',
    ts: serverTimestamp(),
    // `clientTs` es un número (milisegundos), no un Timestamp.
    clientTs: Date.now(),
    dayKey,
    deviceId: 'tablet-0001',
  }));
  await expectDenied('update attendance_logs (ni el admin)', () =>
    setDoc(doc(admin, 'attendance_logs', logId), { action: 'SALIDA' }, { merge: true }));
  await expectDenied('delete attendance_logs (ni el admin)', () => deleteDoc(doc(admin, 'attendance_logs', logId)));
}

main().catch((error) => {
  console.error('Error inesperado:', error.message);
  process.exit(1);
});

