/**
 * Copia de la base de datos para los usuarios del emulador de Firestore.
 *
 * Se usa para probar `scripts/restore-import.mjs` con ida y vuelta
 * (respaldar → borrar → restaurar → comparar) sin tocar producción.
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
 *     node tests/auditoria/lib/fixture-emulador.mjs --accion sembrar|borrar|resumen --project demo-hepa
 *
 * Solo admite proyectos con prefijo `demo-` y exige `FIRESTORE_EMULATOR_HOST`:
 * nunca se conecta a un proyecto real.
 */
const PROD_PROJECT = 'asistenciabecarioshepa';
const args = process.argv.slice(2);

/** Lee el valor de `--clave valor`. */
function arg(name, fallback = null) {
  const index = args.indexOf('--' + name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const projectId = arg('project', 'demo-hepa');
const accion = arg('accion', 'resumen');

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('Falta FIRESTORE_EMULATOR_HOST: este script solo funciona con el emulador.');
  process.exit(1);
}
if (!projectId.startsWith('demo-') || projectId === PROD_PROJECT) {
  console.error('Solo se admite un proyecto demo-* (recibido: ' + projectId + ').');
  process.exit(1);
}

const { initializeApp } = await import('firebase-admin/app');
const { getFirestore, Timestamp } = await import('firebase-admin/firestore');

const app = initializeApp({ projectId }, 'fixture-auditoria');
const db = getFirestore(app);

/** Datos de prueba: dos personas con subcolecciones, registros, auditoría e índice. */
const PERSONAS = [
  {
    id: 'HEPA-101',
    data: {
      code: 'HEPA-101',
      name: 'Ana Lucía Ramírez',
      role: 'Almacén',
      active: true,
      photoUrl: '',
      createdAt: Timestamp.fromDate(new Date('2026-01-02T15:00:00Z')),
    },
    permisos: { p1: { motivo: 'Cita médica', fecha: '2026-01-20', createdAt: Timestamp.now() } },
    incapacidades: { i1: { tipo: 'Enfermedad', inicio: '2026-01-10', fin: '2026-01-14', createdAt: Timestamp.now() } },
  },
  {
    id: 'HEPA-102',
    data: {
      code: 'HEPA-102',
      name: 'Bruno Estrada',
      role: 'Gerente',
      active: false,
      photoUrl: '',
      createdAt: Timestamp.fromDate(new Date('2026-02-03T15:00:00Z')),
    },
    permisos: {},
    incapacidades: {},
  },
];

const REGISTROS = Array.from({ length: 12 }, (_, index) => ({
  id: String(index + 1).padStart(8, '0') + '-1111-4111-8111-' + String(index + 1).padStart(12, '0'),
  data: {
    personId: index % 2 === 0 ? 'HEPA-101' : 'HEPA-102',
    personName: index % 2 === 0 ? 'Ana R.' : 'Bruno E.',
    personRole: index % 2 === 0 ? 'Almacén' : 'Gerente',
    action: ['ENTRADA', 'COMIDA_SALIDA', 'COMIDA_REGRESO', 'SALIDA'][index % 4],
    origin: index % 3 === 0 ? 'qr' : 'manual',
    clientTs: Date.now() - index * 3600000,
    dayKey: '2026-01-15',
    deviceId: 'device-tablet-1',
    ts: Timestamp.now(),
    syncStatus: 'synced',
    createdBy: 'kiosco',
    tz: 'America/Mexico_City',
  },
}));

/** Inserta el juego de datos completo. */
async function sembrar() {
  const batch = db.batch();
  for (const persona of PERSONAS) {
    batch.set(db.doc('employees/' + persona.id), persona.data);
    for (const [id, data] of Object.entries(persona.permisos)) {
      batch.set(db.doc('employees/' + persona.id + '/permisos/' + id), data);
    }
    for (const [id, data] of Object.entries(persona.incapacidades)) {
      batch.set(db.doc('employees/' + persona.id + '/incapacidades/' + id), data);
    }
  }
  for (const registro of REGISTROS) {
    batch.set(db.doc('attendance_logs/' + registro.id), registro.data);
  }
  batch.set(db.doc('attendance_corrections/' + REGISTROS[0].id), {
    logId: REGISTROS[0].id,
    motivo: 'Registro duplicado por doble escaneo',
    by: 'uid-admin',
    ts: Timestamp.now(),
  });
  batch.set(db.doc('audit_log/aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'), {
    actorUid: 'uid-admin',
    actorEmail: 'admin@hepa.test',
    action: 'employee.update',
    targetPath: 'employees/HEPA-101',
    changedFields: ['active'],
    ts: Timestamp.now(),
  });
  batch.set(db.doc('settings/kiosk_index'), {
    updatedAt: Timestamp.now(),
    people: [
      { code: 'HEPA-101', name: 'Ana R.', active: true },
      { code: 'HEPA-102', name: 'Bruno E.', active: false },
    ],
  });
  await batch.commit();
  console.log(`Sembrados ${await contar()} documentos`);
}

/** Borra TODAS las colecciones raíz (recursivo). */
async function borrar() {
  const collections = await db.listCollections();
  for (const collection of collections) {
    await db.recursiveDelete(collection);
  }
  console.log('Emulador vaciado');
}

/** Cuenta documentos por colección raíz. */
async function contar() {
  const collections = await db.listCollections();
  let total = 0;
  for (const collection of collections) {
    const snapshot = await collection.get();
    total += snapshot.size;
  }
  return total;
}

/** Imprime el resumen por colección. */
async function resumen() {
  const collections = await db.listCollections();
  const lines = [];
  for (const collection of collections) {
    const snapshot = await collection.get();
    lines.push(collection.id + ': ' + snapshot.size);
  }
  console.log(lines.sort().join('\n'));
  console.log('TOTAL: ' + await contar());
}

if (accion === 'sembrar') await sembrar();
else if (accion === 'borrar') await borrar();
else await resumen();
process.exit(0);
