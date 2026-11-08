/** Proyecto de los emuladores (nunca el de produccion). */
const EMULATOR_PROJECT_ID = 'demo-hepa';

/**
 * Datos ficticios para el EMULADOR de Firebase.
 *
 * Seguridad: aborta si no detecta el emulador de Firestore activo.
 * Nunca escribe en un proyecto real.
 *
 * Uso (con el emulador corriendo):
 *   npm run seed
 *
 * Variables:
 *   FIRESTORE_EMULATOR_HOST   host del emulador (por defecto 127.0.0.1:8080)
 */
import { initializeApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, doc, setDoc, Timestamp } from 'firebase/firestore';

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';
const [host, portText] = EMULATOR_HOST.split(':');
const port = Number(portText ?? 8080);

/** Comprueba que el emulador responda antes de escribir nada. */
async function assertEmulatorRunning() {
  try {
    const response = await fetch(`http://${host}:${port}/`, { method: 'GET' });
    // El emulador de Firestore responde en la raíz; cualquier respuesta HTTP
    // distinta a un error de red significa que está escuchando.
    if (!response.ok && response.status >= 500) throw new Error(`estado ${response.status}`);
  } catch (error) {
    console.error(`
⛔ No se detectó el emulador de Firestore en http://${host}:${port}
   (${error.message})

   Este script SOLO funciona contra el emulador. Para evitar escribir en el
   proyecto real, se aborta la ejecución.

   Inicia los emuladores con:  npm run emu
   O ejecuta la app + emulador con:  npm run dev:emu
`);
    process.exit(1);
  }
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    process.env.FIRESTORE_EMULATOR_HOST = EMULATOR_HOST;
  }
}

/** 10 personas ficticias: 9 activas y 1 inactiva. */
const PEOPLE = [
  { code: 'HEPA-101', name: 'Ana Lucía Ramírez', role: 'Almacén' },
  { code: 'HEPA-102', name: 'Bruno Estrada', role: 'Mecánico' },
  { code: 'HEPA-103', name: 'Carla Mendoza', role: 'Ventas' },
  { code: 'HEPA-104', name: 'Diego Fuentes', role: 'Mecánico' },
  { code: 'HEPA-105', name: 'Elena Ortega', role: 'Administración' },
  { code: 'HEPA-106', name: 'Fabián Cruz', role: 'Almacén' },
  { code: 'HEPA-107', name: 'Gabriela Solís', role: 'Ventas' },
  { code: 'HEPA-108', name: 'Hugo Barrera', role: 'Refacciones' },
  { code: 'HEPA-109', name: 'Irene Navarro', role: 'Logística' },
  { code: 'HEPA-110', name: 'Jorge Peña', role: 'Practicante', active: false },
];

/** Hora local del día indicado, desplazada `minutesAgo` hacia atrás. */
function at(minutesAgo) {
  return new Date(Date.now() - minutesAgo * 60 * 1000);
}

/** Clave AAAA-MM-DD en la zona de la empresa. */
function dayKeyOf(date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

async function seed() {
  await assertEmulatorRunning();

  const app = initializeApp({
    // Proyecto `demo-` (no productivo): el emulador lo reconoce y nunca
    // apunta al proyecto real.
    projectId: EMULATOR_PROJECT_ID,
    apiKey: 'demo-api-key',
    appId: '1:000000000000:web:0000000000000000000000',
  });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, host, port);

  /* ------------------------------- Personas ------------------------------- */
  for (const person of PEOPLE) {
    await setDoc(doc(db, 'employees', person.code), {
      code: person.code,
      name: person.name,
      role: person.role,
      active: person.active !== false,
      photoUrl: '',
      createdAt: Timestamp.fromDate(at(60 * 24 * 30)),
    });
  }

  /* ---------------------- Permisos e incapacidades ---------------------- */
  await setDoc(doc(db, 'employees', 'HEPA-102', 'permisos', 'permiso-demo-1'), {
    motivo: 'Cita médica',
    fecha: dayKeyOf(at(60 * 24)),
    createdAt: Timestamp.fromDate(at(60 * 26)),
  });
  await setDoc(doc(db, 'employees', 'HEPA-104', 'incapacidades', 'incapacidad-demo-1'), {
    tipo: 'Enfermedad',
    inicio: dayKeyOf(at(60 * 24 * 3)),
    fin: dayKeyOf(at(60 * 24)),
    createdAt: Timestamp.fromDate(at(60 * 24 * 4)),
  });

  /* ------------------------- Índice del kiosco ------------------------- */
  // Permite validar códigos sin conexión. Solo datos mínimos.
  await setDoc(doc(db, 'settings', 'kiosk_index'), {
    updatedAt: Timestamp.fromDate(at(1)),
    people: PEOPLE.map((person) => ({
      code: person.code,
      name: person.name.split(/\s+/)[0] + ' ' + person.name.split(/\s+/).pop()[0] + '.',
      active: person.active !== false,
    })),
  });

  /* ------------------------------- Registros ------------------------------- */
  const logs = [
    { person: 'HEPA-101', action: 'ENTRADA', origin: 'qr', minutesAgo: 480 },
    { person: 'HEPA-102', action: 'ENTRADA', origin: 'manual', minutesAgo: 470 },
    { person: 'HEPA-101', action: 'COMIDA_SALIDA', origin: 'qr', minutesAgo: 240 },
    { person: 'HEPA-103', action: 'ENTRADA', origin: 'manual', minutesAgo: 300 },
    { person: 'HEPA-101', action: 'COMIDA_REGRESO', origin: 'qr', minutesAgo: 180 },
    { person: 'HEPA-102', action: 'SALIDA', origin: 'qr', minutesAgo: 60 },
  ];

  let index = 0;
  for (const log of logs) {
    index += 1;
    const person = PEOPLE.find((item) => item.code === log.person);
    const when = at(log.minutesAgo);
    await setDoc(doc(db, 'attendance_logs', `log-demo-${index}`), {
      personId: person.code,
      personName: person.name,
      personRole: person.role,
      action: log.action,
      origin: log.origin,
      clientTs: when.getTime(),
      dayKey: dayKeyOf(when),
      deviceId: 'device_emulador_demo',
      ts: Timestamp.fromDate(when),
      syncStatus: 'synced',
      createdBy: 'kiosco',
    });
  }

  console.log(`
✅ Datos ficticios cargados en el EMULADOR (${EMULATOR_HOST})

   Personas: 10 (HEPA-101 … HEPA-110; HEPA-110 está INACTIVA)
   Registros de asistencia: ${logs.length}
   Permisos: 1 · Incapacidades: 1

   Códigos para probar el registro manual:
     HEPA-101  Ana Lucía Ramírez   (activa)
     HEPA-102  Bruno Estrada       (activa, con permiso)
     HEPA-110  Jorge Peña          (INACTIVA → debe rechazarse)

   Código inexistente para probar errores: HEPA-999
`);
}

seed().catch((error) => {
  console.error('Error al cargar datos ficticios:', error.message);
  process.exitCode = 1;
});
