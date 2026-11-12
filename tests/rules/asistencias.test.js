/**
 * Pruebas de las reglas de attendance_logs, attendance_corrections y audit_log.
 *
 * Cubre: inmutabilidad, validación de campos, límites del reloj y permisos
 * por rol, contra el emulador con las reglas REALES.
 */
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc,
} from 'firebase/firestore';
import {
  assertFails,
  assertSucceeds,
  clearRulesData,
  contextFor,
  dbFor,
  seedWithAdmin,
  setupRulesEnv,
  teardownRulesEnv,
} from './helpers.js';

const PERSON = { code: 'HEPA-101', name: 'Ana Lucía Ramírez', role: 'Almacén', active: true, photoUrl: '' };
const UUID = '3f0c3d2a-9b1e-4a5c-8d7f-1a2b3c4d5e6f';
const UUID2 = '4a1d4e3b-0c2f-4b6d-9e8a-2b3c4d5e6f70';
const TODAY = '2026-01-15';

/** Registro válido; `clientTs` se ajusta al reloj del servidor del emulador. */
function validLog(overrides = {}) {
  return {
    personId: 'HEPA-101',
    personName: 'Ana R.',
    personRole: 'Almacén',
    action: 'ENTRADA',
    origin: 'manual',
    clientTs: Date.now(),
    dayKey: TODAY,
    deviceId: 'device-kiosco-1',
    ts: serverTimestamp(),
    syncStatus: 'synced',
    createdBy: 'kiosco',
    tz: 'America/Mexico_City',
    ...overrides,
  };
}

beforeAll(async () => {
  await setupRulesEnv();
}, 60000);

afterAll(async () => {
  await teardownRulesEnv();
});

beforeEach(async () => {
  await clearRulesData();
  await seedWithAdmin((db) => setDoc(doc(db, 'employees', 'HEPA-101'), PERSON));
});

describe('crear asistencias', () => {
  it('el kiosco puede crear un registro válido', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertSucceeds(setDoc(doc(db, 'attendance_logs', UUID), validLog()));
  });

  it('el admin también puede crear', async () => {
    const db = dbFor(contextFor('admin'));
    await assertSucceeds(setDoc(doc(db, 'attendance_logs', UUID), validLog()));
  });

  it('el supervisor NO puede crear', async () => {
    const db = dbFor(contextFor('supervisor'));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog()));
  });

  it('rechaza un logId que no es UUID', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'attendance_logs', 'log-1'), validLog()));
  });

  it('rechaza una acción fuera del catálogo', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog({ action: 'DESCANSO' })));
  });

  it('rechaza un origen desconocido', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog({ origin: 'huella' })));
  });

  it('rechaza una persona inexistente', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog({ personId: 'HEPA-999' })));
  });

  it('rechaza un campo extra', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog({ campoExtra: 'x' })));
  });

  it('rechaza un campo obligatorio faltante', async () => {
    const db = dbFor(contextFor('kiosco'));
    const log = validLog();
    delete log.deviceId;
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), log));
  });

  it('rechaza si ts no es el sello del servidor', async () => {
    const db = dbFor(contextFor('kiosco'));
    // Instante fijo: `new Date()` puede caer en el mismo milisegundo que
    // `request.time` del emulador y hacer pasar la escritura (misma causa que
    // A-031, corregida en la prueba de audit_log).
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog({ ts: Timestamp.fromMillis(0) })));
  });

  it('rechaza un ts numérico (no es un Timestamp)', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog({ ts: Date.now() })));
  });

  it('rechaza un clientTs en el futuro lejano (reloj mal configurado)', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog({
      clientTs: Date.now() + 3600 * 1000,
    })));
  });

  it('rechaza un clientTs de hace más de 30 días', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog({
      clientTs: Date.now() - 40 * 24 * 3600 * 1000,
    })));
  });

  it('acepta un clientTs reciente (dentro de la ventana)', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertSucceeds(setDoc(doc(db, 'attendance_logs', UUID), validLog({
      clientTs: Date.now() - 10 * 60 * 1000,
    })));
  });

  it('rechaza un dayKey con formato inválido', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog({ dayKey: '15/01/2026' })));
  });

  it('rechaza un deviceId vacío o demasiado largo', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog({ deviceId: '' })));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID2), validLog({ deviceId: 'd'.repeat(100) })));
  });

  it('rechaza un personName demasiado largo', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog({ personName: 'A'.repeat(120) })));
  });

  it('acepta a una persona inactiva (check hecho antes de desactivarla)', async () => {
    await seedWithAdmin((db) => setDoc(doc(db, 'employees', 'HEPA-101'), { ...PERSON, active: false }));
    const db = dbFor(contextFor('kiosco'));
    await assertSucceeds(setDoc(doc(db, 'attendance_logs', UUID), validLog()));
  });

  /* ------------------- Validaciones de personId y tipos ------------------- */

  it('rechaza un personId con "/" (evita apuntar a una subruta)', async () => {
    const db = dbFor(contextFor('kiosco'));
    // Intento de salto de ruta: employees/HEPA-101/permisos/x
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog({
      personId: 'HEPA-101/permisos',
    })));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID2), validLog({
      personId: '../../employees/HEPA-101',
    })));
  });

  it('rechaza un personId en minúsculas (el código es normalizado)', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog({ personId: 'hepa-101' })));
  });

  it('rechaza un clientTs enviado como texto', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog({
      clientTs: String(Date.now()),
    })));
  });

  it('rechaza un deviceId de 2 caracteres', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'attendance_logs', UUID), validLog({ deviceId: 'ab' })));
  });
});


describe('inmutabilidad de asistencias', () => {
  beforeEach(async () => {
    await seedWithAdmin((db) => setDoc(doc(db, 'attendance_logs', UUID), {
      ...validLog(),
      ts: new Date(),
      clientTs: Date.now(),
    }));
  });

  it('el admin NO puede modificar ni borrar una asistencia', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(updateDoc(doc(db, 'attendance_logs', UUID), { action: 'SALIDA' }));
    await assertFails(deleteDoc(doc(db, 'attendance_logs', UUID)));
  });

  it('el kiosco NO puede modificar ni borrar', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(updateDoc(doc(db, 'attendance_logs', UUID), { action: 'SALIDA' }));
    await assertFails(deleteDoc(doc(db, 'attendance_logs', UUID)));
  });

  it('el supervisor NO puede modificar ni borrar', async () => {
    const db = dbFor(contextFor('supervisor'));
    await assertFails(updateDoc(doc(db, 'attendance_logs', UUID), { action: 'SALIDA' }));
    await assertFails(deleteDoc(doc(db, 'attendance_logs', UUID)));
  });
});

describe('lectura de asistencias', () => {
  beforeEach(async () => {
    await seedWithAdmin((db) => setDoc(doc(db, 'attendance_logs', UUID), {
      ...validLog(),
      ts: new Date(),
      clientTs: Date.now(),
    }));
  });

  it('admin y supervisor pueden listar', async () => {
    await assertSucceeds(getDocs(collection(dbFor(contextFor('admin')), 'attendance_logs')));
    await assertSucceeds(getDocs(collection(dbFor(contextFor('supervisor')), 'attendance_logs')));
  });

  it('kiosco puede hacer get puntual (reconciliación) pero no listar', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertSucceeds(getDoc(doc(db, 'attendance_logs', UUID)));
    await assertFails(getDocs(collection(db, 'attendance_logs')));
  });

  it('sin rol no se puede leer', async () => {
    const db = dbFor(contextFor('sin-rol'));
    await assertFails(getDoc(doc(db, 'attendance_logs', UUID)));
    await assertFails(getDocs(collection(db, 'attendance_logs')));
  });
});


describe('anulaciones (attendance_corrections)', () => {
  const CORRECTION = '9b8c7d6e-5f4a-4b3c-2d1e-0f9a8b7c6d5e';

  beforeEach(async () => {
    await seedWithAdmin((db) => setDoc(doc(db, 'attendance_logs', UUID), {
      ...validLog(),
      ts: new Date(),
      clientTs: Date.now(),
    }));
  });

  it('el admin puede anular con motivo (id de la anulación = id del registro)', async () => {
    const db = dbFor(contextFor('admin'));
    await assertSucceeds(setDoc(doc(db, 'attendance_corrections', UUID), {
      logId: UUID,
      motivo: 'Registro duplicado por doble escaneo',
      by: 'uid-admin',
      ts: serverTimestamp(),
    }));
  });

  it('rechaza una anulación cuyo id no coincide con el logId', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'attendance_corrections', CORRECTION), {
      logId: UUID,
      motivo: 'Motivo suficientemente largo',
      by: 'uid-admin',
      ts: serverTimestamp(),
    }));
  });

  it('rechaza una SEGUNDA anulación del mismo registro', async () => {
    const db = dbFor(contextFor('admin'));
    await assertSucceeds(setDoc(doc(db, 'attendance_corrections', UUID), {
      logId: UUID,
      motivo: 'Primera anulación con motivo',
      by: 'uid-admin',
      ts: serverTimestamp(),
    }));
    // El documento ya existe con ese id: una segunda anulación no puede crearse.
    await assertFails(setDoc(doc(db, 'attendance_corrections', UUID), {
      logId: UUID,
      motivo: 'Segunda anulación del mismo registro',
      by: 'uid-admin',
      ts: serverTimestamp(),
    }));
  });

  it('rechaza una anulación sin motivo suficiente', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'attendance_corrections', UUID), {
      logId: UUID, motivo: 'x', by: 'uid-admin', ts: serverTimestamp(),
    }));
  });

  it('rechaza una anulación de un registro inexistente', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'attendance_corrections', UUID2), {
      logId: UUID2, motivo: 'Motivo suficientemente largo', by: 'uid-admin', ts: serverTimestamp(),
    }));
  });

  it('rechaza si `by` no coincide con el usuario', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'attendance_corrections', UUID), {
      logId: UUID, motivo: 'Motivo suficientemente largo', by: 'otro-uid', ts: serverTimestamp(),
    }));
  });

  it('el supervisor puede leerlas pero no crearlas', async () => {
    const db = dbFor(contextFor('supervisor'));
    await assertSucceeds(getDocs(collection(db, 'attendance_corrections')));
    await assertFails(setDoc(doc(db, 'attendance_corrections', UUID), {
      logId: UUID, motivo: 'Motivo suficientemente largo', by: 'uid-supervisor', ts: serverTimestamp(),
    }));
  });

  it('el kiosco no puede leerlas ni crearlas', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(getDocs(collection(db, 'attendance_corrections')));
    await assertFails(setDoc(doc(db, 'attendance_corrections', UUID), {
      logId: UUID, motivo: 'Motivo suficientemente largo', by: 'uid-kiosco', ts: serverTimestamp(),
    }));
  });

  it('nadie puede modificar ni borrar una anulación', async () => {
    const db = dbFor(contextFor('admin'));
    await assertSucceeds(setDoc(doc(db, 'attendance_corrections', UUID), {
      logId: UUID, motivo: 'Motivo suficientemente largo', by: 'uid-admin', ts: serverTimestamp(),
    }));
    await assertFails(updateDoc(doc(db, 'attendance_corrections', UUID), { motivo: 'otro motivo' }));
    await assertFails(deleteDoc(doc(db, 'attendance_corrections', UUID)));
  });
});

describe('auditoría (audit_log)', () => {
  const AUDIT = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';

  it('el admin puede crear con sus propios datos', async () => {
    const db = dbFor(contextFor('admin'));
    await assertSucceeds(setDoc(doc(db, 'audit_log', AUDIT), {
      actorUid: 'uid-admin',
      actorEmail: 'admin@hepa.test',
      action: 'employee.update',
      targetPath: 'employees/HEPA-101',
      changedFields: ['name', 'active'],
      ts: serverTimestamp(),
    }));
  });

  it('rechaza un actorUid ajeno', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'audit_log', AUDIT), {
      actorUid: 'otro-uid',
      actorEmail: 'admin@hepa.test',
      action: 'employee.update',
      ts: serverTimestamp(),
    }));
  });

  it('rechaza un actorEmail ajeno', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'audit_log', AUDIT), {
      actorUid: 'uid-admin',
      actorEmail: 'falso@hepa.test',
      action: 'employee.update',
      ts: serverTimestamp(),
    }));
  });

  it('rechaza si ts no es el del servidor', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'audit_log', AUDIT), {
      actorUid: 'uid-admin',
      actorEmail: 'admin@hepa.test',
      action: 'employee.update',
      targetPath: 'employees/HEPA-101',
      changedFields: ['name'],
      // Un instante FIJO, nunca `new Date()`: si el reloj del cliente cae en el
      // mismo milisegundo que `request.time` del emulador, la regla
      // `isServerTimestamp` se cumple y la escritura se acepta (A-031: era la
      // única prueba intermitente de la suite).
      ts: Timestamp.fromMillis(0),
    }));
  });

  it('exige targetPath (obligatorio desde el Bloque 0)', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'audit_log', AUDIT), {
      actorUid: 'uid-admin',
      actorEmail: 'admin@hepa.test',
      action: 'employee.update',
      changedFields: ['name'],
      ts: serverTimestamp(),
    }));
  });

  it('exige changedFields (obligatorio desde el Bloque 0)', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'audit_log', AUDIT), {
      actorUid: 'uid-admin',
      actorEmail: 'admin@hepa.test',
      action: 'employee.update',
      targetPath: 'employees/HEPA-101',
      ts: serverTimestamp(),
    }));
  });

  it('acepta changedFields vacío (evento sin campos que listar)', async () => {
    const db = dbFor(contextFor('admin'));
    await assertSucceeds(setDoc(doc(db, 'audit_log', AUDIT), {
      actorUid: 'uid-admin',
      actorEmail: 'admin@hepa.test',
      action: 'report.export',
      targetPath: 'attendance_logs',
      changedFields: [],
      ts: serverTimestamp(),
    }));
  });

  it('el kiosco y el supervisor no pueden escribir auditoría', async () => {
    for (const role of ['kiosco', 'supervisor']) {
      const db = dbFor(contextFor(role));
      await assertFails(setDoc(doc(db, 'audit_log', AUDIT), {
        actorUid: `uid-${role}`,
        actorEmail: `${role}@hepa.test`,
        action: 'employee.update',
        ts: serverTimestamp(),
      }));
    }
  });

  it('solo el admin puede leerla', async () => {
    await assertSucceeds(getDocs(collection(dbFor(contextFor('admin')), 'audit_log')));
    await assertFails(getDocs(collection(dbFor(contextFor('supervisor')), 'audit_log')));
    await assertFails(getDocs(collection(dbFor(contextFor('kiosco')), 'audit_log')));
  });

  it('nadie puede modificar ni borrar la auditoría', async () => {
    const db = dbFor(contextFor('admin'));
    await assertSucceeds(setDoc(doc(db, 'audit_log', AUDIT), {
      actorUid: 'uid-admin',
      actorEmail: 'admin@hepa.test',
      action: 'employee.update',
      targetPath: 'employees/HEPA-101',
      changedFields: ['name'],
      ts: serverTimestamp(),
    }));
    await assertFails(updateDoc(doc(db, 'audit_log', AUDIT), { action: 'otra' }));
    await assertFails(deleteDoc(doc(db, 'audit_log', AUDIT)));
  });
});
