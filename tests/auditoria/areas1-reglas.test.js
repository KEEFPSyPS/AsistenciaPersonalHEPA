/**
 * AREA 1 — Reglas de seguridad de Firestore: pruebas de ATACANTE.
 *
 * Todas las pruebas de este archivo son de CONFIRMACIÓN: comprueban que la
 * regla rechaza lo que debe rechazar. Si una falla, hay un agujero real.
 *
 * Estas pruebas NO forman parte de la suite normal (`npm test` excluye
 * `tests/auditoria/**`). Se ejecutan solas con el emulador:
 *
 *     npm run audit:rules
 *
 * Referencias: docs/AUDITORIA.md (área 1).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  assertFails,
  assertSucceeds,
  clearAuditData,
  contextForRole,
  contextWith,
  dbOf,
  seed,
  setupAuditEnv,
  teardownAuditEnv,
} from './helpers.js';

const PERSON = { code: 'HEPA-101', name: 'Ana Lucía Ramírez', role: 'Almacén', active: true, photoUrl: '' };
const UUID = '3f0c3d2a-9b1e-4a5c-8d7f-1a2b3c4d5e6f';
const UUID2 = '4a1d4e3b-0c2f-4b6d-9e8a-2b3c4d5e6f70';
const DAY = '2026-01-15';

/** Registro válido (clientTs se ajusta al reloj del servidor del emulador). */
function validLog(overrides = {}) {
  return {
    personId: 'HEPA-101',
    personName: 'Ana R.',
    personRole: 'Almacén',
    action: 'ENTRADA',
    origin: 'manual',
    clientTs: Date.now(),
    dayKey: DAY,
    deviceId: 'device-kiosco-1',
    ts: serverTimestamp(),
    syncStatus: 'synced',
    createdBy: 'kiosco',
    tz: 'America/Mexico_City',
    ...overrides,
  };
}

beforeAll(async () => {
  await setupAuditEnv();
}, 60000);

afterAll(async () => {
  await teardownAuditEnv();
});

beforeEach(async () => {
  await clearAuditData();
  await seed((db) => setDoc(doc(db, 'employees', 'HEPA-101'), PERSON));
});

/* ========================================================================== */
/* A-001 · Enumeración del personal con una cuenta de kiosco comprometida      */
/* ========================================================================== */

describe('A-001 · enumeración de personal desde la cuenta de kiosco', () => {
  /**
   * HALLAZGO: la regla permite `get` de `employees/{code}` al rol kiosco
   * (firestore.rules:115) y el código es CORTO y predecible (`HEPA-001`,
   * 2-20 caracteres [A-Z0-9-]). Cada `get` acertado devuelve name, role y
   * photoUrl. Con el índice del kiosco (settings/kiosk_index) el atacante
   * obtiene ADEMÁS el código de todos los empleados.
   *
   * Esta prueba documenta el comportamiento real: NO falla si el acceso está
   * permitido (es un hallazgo, no una regresión). Se deja como evidencia.
   */
  it('A-001 · demuestra fallo conocido: el kiosco lee la ficha COMPLETA por código', async () => {
    await seed((db) => setDoc(doc(db, 'employees', 'HEPA-102'), {
      ...PERSON, code: 'HEPA-102', name: 'Bruno Estrada', role: 'Gerente', photoUrl: 'https://x/foto.jpg',
    }));
    const kiosk = dbOf(contextForRole('kiosco'));

    const full = await getDoc(doc(kiosk, 'employees', 'HEPA-102'));
    if (full.exists()) {
      expect(Object.keys(full.data()).sort()).toEqual(['active', 'code', 'name', 'photoUrl', 'role']);
    }

    // Y el índice del kiosco, que el kiosco SÍ puede leer, entrega los códigos.
    await seed((db) => setDoc(doc(db, 'settings', 'kiosk_index'), {
      updatedAt: new Date(),
      people: [
        { code: 'HEPA-101', name: 'Ana R.', active: true },
        { code: 'HEPA-102', name: 'Bruno E.', active: true },
      ],
    }));
    await assertSucceeds(getDoc(doc(kiosk, 'settings', 'kiosk_index')));
  });

  it('A-001 · el kiosco no puede LISTAR employees (esto sí está cerrado)', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertFails(getDocs(collection(kiosk, 'employees')));
  });
});

/* ========================================================================== */
/* Personas: campos, tipos, ids y patrones                                     */
/* ========================================================================== */

describe('employees · validaciones de escritura (admin)', () => {
  it('acepta un alta válida', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertSucceeds(setDoc(doc(admin, 'employees', 'HEPA-900'), {
      ...PERSON, code: 'HEPA-900', createdAt: serverTimestamp(),
    }));
  });

  it('rechaza un name de más de 80 caracteres', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertFails(setDoc(doc(admin, 'employees', 'HEPA-902'), {
      ...PERSON, code: 'HEPA-902', name: 'A'.repeat(81),
    }));
  });

  it('A-020 · demuestra fallo conocido: acepta un name de solo saltos de línea', async () => {
    const admin = dbOf(contextForRole('admin'));
    // La regla solo valida longitud (>= 2, <= 80), no contenido.
    await assertSucceeds(setDoc(doc(admin, 'employees', 'HEPA-901'), {
      ...PERSON, code: 'HEPA-901', name: '\n\n',
    }));
  });

  it('A-020 · demuestra fallo conocido: acepta un rol con caracteres de control', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertSucceeds(setDoc(doc(admin, 'employees', 'HEPA-903'), {
      ...PERSON, code: 'HEPA-903', role: '<script>alert(1)</script>',
    }));
  });

  it('rechaza un photoUrl que no es string', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertFails(setDoc(doc(admin, 'employees', 'HEPA-904'), {
      ...PERSON, code: 'HEPA-904', photoUrl: 123,
    }));
  });

  it('rechaza un active que no es bool', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertFails(setDoc(doc(admin, 'employees', 'HEPA-905'), {
      ...PERSON, code: 'HEPA-905', active: 'true',
    }));
  });

  it('rechaza un id de documento que no cumple el patrón de código', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertFails(setDoc(doc(admin, 'employees', 'hepa-906'), { ...PERSON, code: 'hepa-906' }));
    await assertFails(setDoc(doc(admin, 'employees', 'HEPA 907'), { ...PERSON, code: 'HEPA 907' }));
    await assertFails(setDoc(doc(admin, 'employees', 'A'), { ...PERSON, code: 'A' }));
  });

  it('A-021 · demuestra fallo conocido: acepta un createdAt manipulable por el cliente', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertSucceeds(setDoc(doc(admin, 'employees', 'HEPA-908'), {
      ...PERSON, code: 'HEPA-908', createdAt: new Date('2099-01-01'),
    }));
  });

  it('el kiosco y el supervisor no pueden crear ni editar personas', async () => {
    for (const role of ['kiosco', 'supervisor']) {
      const db = dbOf(contextForRole(role));
      await assertFails(setDoc(doc(db, 'employees', 'HEPA-910'), { ...PERSON, code: 'HEPA-910' }));
      await assertFails(updateDoc(doc(db, 'employees', 'HEPA-101'), { name: 'Otro' }));
    }
  });

  it('rechaza roles con mayúsculas y roles inexistentes', async () => {
    for (const role of ['Admin', 'ADMIN', 'root', 'administrador']) {
      const db = dbOf(contextForRole(role));
      await assertFails(getDocs(collection(db, 'employees')));
      await assertFails(getDoc(doc(db, 'employees', 'HEPA-101')));
    }
  });
});

/* ========================================================================== */
/* attendance_logs: valores límite                                             */
/* attendance_logs: valores límite                                             */
/* ========================================================================== */

describe('attendance_logs · valores límite y campos manipulados', () => {
  it('rechaza clientTs negativo', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertFails(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog({ clientTs: -1 })));
  });

  it('rechaza clientTs en el futuro lejano (reloj adelantado)', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertFails(setDoc(doc(kiosk, 'attendance_logs', UUID),
      validLog({ clientTs: Date.now() + 10 * 60 * 1000 })));
  });

  it('rechaza clientTs de hace más de 30 días (tablet apagada)', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertFails(setDoc(doc(kiosk, 'attendance_logs', UUID),
      validLog({ clientTs: Date.now() - 31 * 24 * 60 * 60 * 1000 })));
  });

  it('rechaza dayKey con formato inválido', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertFails(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog({ dayKey: '15-01-2026' })));
  });

  it('A-022 · demuestra fallo conocido: dayKey NO se compara con clientTs', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertSucceeds(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog({ dayKey: '2020-01-01' })));
  });

  it('rechaza deviceId vacío, corto o de más de 64 caracteres', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertFails(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog({ deviceId: 'ab' })));
    await assertFails(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog({ deviceId: 'A'.repeat(65) })));
  });

  it('rechaza una tz que no es IANA', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertFails(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog({ tz: 'America/Mexico_City; DROP' })));
  });

  it('rechaza personId con "/" o con ".." antes de evaluar exists()', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertFails(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog({ personId: 'HEPA-101/x' })));
    await assertFails(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog({ personId: 'HEPA-101/../HEPA-101' })));
  });

  it('A-020 · demuestra fallo conocido: personName de solo espacios pasa la regla', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertSucceeds(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog({ personName: '  ' })));
  });

  it('rechaza un ts distinto del sello del servidor', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    // Instante fijo: `new Date()` puede coincidir con `request.time` del
    // emulador y hacer pasar la escritura (causa de A-031).
    await assertFails(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog({ ts: Timestamp.fromMillis(0) })));
    await assertFails(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog({ ts: Date.now() })));
  });

  it('rechaza syncStatus con un valor fuera del catálogo', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertFails(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog({ syncStatus: 'rejected' })));
  });

  it('rechaza una lista donde se espera un texto', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertFails(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog({ personName: ['A'.repeat(2000)] })));
  });

  it('rechaza un id de documento con caracteres raros', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    for (const id of ['UUID', '3f0c3d2a9b1e4a5c8d7f1a2b3c4d5e6f', '3F0C3D2A-9B1E-4A5C-8D7F-1A2B3C4D5E6F']) {
      await assertFails(setDoc(doc(kiosk, 'attendance_logs', id), validLog()));
    }
  });

  it('el kiosco crea un registro válido y no puede reenviarlo (update denegado)', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertSucceeds(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog()));
    await assertFails(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog({ action: 'SALIDA' })));
  });
});


/* ========================================================================== */
/* Correcciones, subcolecciones, auditoría y settings                         */
/* ========================================================================== */

describe('attendance_corrections · validaciones', () => {
  beforeEach(async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertSucceeds(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog()));
  });

  it('rechaza un motivo de menos de 5 caracteres', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertFails(setDoc(doc(admin, 'attendance_corrections', UUID), {
      logId: UUID, motivo: 'mal', by: 'uid-admin', ts: serverTimestamp(),
    }));
  });

  it('rechaza un motivo de más de 200 caracteres', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertFails(setDoc(doc(admin, 'attendance_corrections', UUID), {
      logId: UUID, motivo: 'x'.repeat(201), by: 'uid-admin', ts: serverTimestamp(),
    }));
  });

  it('rechaza un campo extra en la corrección', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertFails(setDoc(doc(admin, 'attendance_corrections', UUID), {
      logId: UUID, motivo: 'Motivo válido', by: 'uid-admin', ts: serverTimestamp(), extra: 1,
    }));
  });

  it('rechaza una segunda anulación del mismo registro', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertSucceeds(setDoc(doc(admin, 'attendance_corrections', UUID), {
      logId: UUID, motivo: 'Motivo válido', by: 'uid-admin', ts: serverTimestamp(),
    }));
    await assertFails(setDoc(doc(admin, 'attendance_corrections', UUID), {
      logId: UUID, motivo: 'Otro motivo', by: 'uid-admin', ts: serverTimestamp(),
    }));
  });

  it('rechaza anular un registro que no existe', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertFails(setDoc(doc(admin, 'attendance_corrections', UUID2), {
      logId: UUID2, motivo: 'Motivo válido', by: 'uid-admin', ts: serverTimestamp(),
    }));
  });

describe('subcolecciones de la persona', () => {
  it('permisos: rechaza motivo corto y fecha con formato inválido', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertFails(setDoc(doc(admin, 'employees', 'HEPA-101', 'permisos', 'p1'), { motivo: 'ab' }));
    await assertFails(setDoc(doc(admin, 'employees', 'HEPA-101', 'permisos', 'p1'),
      { motivo: 'Cita médica', fecha: '2026-1-5' }));
  });

  it('permisos: el supervisor lee pero no escribe', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertSucceeds(setDoc(doc(admin, 'employees', 'HEPA-101', 'permisos', 'p1'),
      { motivo: 'Cita médica', fecha: DAY }));
    const supervisor = dbOf(contextForRole('supervisor'));
    await assertSucceeds(getDocs(collection(supervisor, 'employees', 'HEPA-101', 'permisos')));
    await assertFails(setDoc(doc(supervisor, 'employees', 'HEPA-101', 'permisos', 'p2'),
      { motivo: 'Otro motivo', fecha: DAY }));
  });

  it('incapacidades: el supervisor NO puede leerlas (dato de salud)', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertSucceeds(setDoc(doc(admin, 'employees', 'HEPA-101', 'incapacidades', 'i1'),
      { tipo: 'Enfermedad', inicio: '2026-01-10', fin: '2026-01-14' }));
    const supervisor = dbOf(contextForRole('supervisor'));
    await assertFails(getDocs(collection(supervisor, 'employees', 'HEPA-101', 'incapacidades')));
    await assertFails(getDoc(doc(supervisor, 'employees', 'HEPA-101', 'incapacidades', 'i1')));
  });

  it('incapacidades: rechaza fin anterior a inicio', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertFails(setDoc(doc(admin, 'employees', 'HEPA-101', 'incapacidades', 'i1'),
      { tipo: 'Enfermedad', inicio: '2026-01-14', fin: '2026-01-10' }));
  });
});
});

describe('audit_log y settings', () => {
  it('audit_log: rechaza changedFields con más de 20 elementos', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertFails(setDoc(doc(admin, 'audit_log', UUID), {
      actorUid: 'uid-admin',
      actorEmail: 'admin@hepa.test',
      action: 'employee.update',
      targetPath: 'employees/HEPA-101',
      changedFields: Array.from({ length: 21 }, (_, index) => `c${index}`),
      ts: serverTimestamp(),
    }));
  });

  it('audit_log: rechaza un changedFields que no es lista', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertFails(setDoc(doc(admin, 'audit_log', UUID), {
      actorUid: 'uid-admin',
      actorEmail: 'admin@hepa.test',
      action: 'employee.update',
      targetPath: 'employees/HEPA-101',
      changedFields: 'name',
      ts: serverTimestamp(),
    }));
  });

  it('settings/kiosk_index: rechaza más de 5000 entradas', async () => {
    const admin = dbOf(contextForRole('admin'));
    const people = Array.from({ length: 5001 }, (_, index) => ({ code: `P${index}`, name: 'X', active: true }));
    await assertFails(setDoc(doc(admin, 'settings', 'kiosk_index'), { updatedAt: serverTimestamp(), people }));
  });

  it('A-023 · demuestra fallo conocido: el índice acepta entradas con campos extra', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertSucceeds(setDoc(doc(admin, 'settings', 'kiosk_index'), {
      updatedAt: serverTimestamp(),
      people: [{ code: 'HEPA-101', name: 'Ana R.', active: true, sueldo: 1000 }],
    }));
  });

  it('settings/kiosk_index: el kiosco solo lee (get), nunca escribe', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertSucceeds(setDoc(doc(admin, 'settings', 'kiosk_index'), {
      updatedAt: serverTimestamp(), people: [{ code: 'HEPA-101', name: 'Ana R.', active: true }],
    }));
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertSucceeds(getDoc(doc(kiosk, 'settings', 'kiosk_index')));
    await assertFails(setDoc(doc(kiosk, 'settings', 'kiosk_index'), { updatedAt: serverTimestamp(), people: [] }));
  });

  it('cualquier colección desconocida queda denegada para todos los roles', async () => {
    for (const role of ['admin', 'supervisor', 'kiosco']) {
      const db = dbOf(contextForRole(role));
      await assertFails(getDocs(collection(db, 'nominas')));
      await assertFails(setDoc(doc(db, 'nominas', 'x'), { a: 1 }));
    }
  });
});

/* ========================================================================== */
/* A-011 · El rol de kiosco puede escribir 5000 registros falsos en un minuto */
/* ========================================================================== */

describe('A-011 · ausencia de límite de escritura para el kiosco', () => {
  /**
   * HALLAZGO: `allow create` de attendance_logs no limita la cantidad de
   * registros por persona/día ni la ráfaga de escrituras (firestore.rules:164).
   * Con la cuenta de kiosco comprometida se pueden generar registros masivos
   * (coste en Blaze y datos basura). Esta prueba demuestra que NADA en las
   * reglas impide 10 registros idénticos seguidos en < 1 s.
   */
  it('A-011 · demuestra fallo conocido: 10 registros idénticos seguidos son aceptados', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    const ids = Array.from({ length: 10 }, (_, index) => {
      const hex = String(index).padStart(2, '0');
      return `00000000-0000-4000-8000-0000000000${hex}`;
    });
    for (const id of ids) {
      await assertSucceeds(setDoc(doc(kiosk, 'attendance_logs', id), validLog()));
    }
    const snapshot = await getDocs(collection(dbOf(contextForRole('admin')), 'attendance_logs'));
    expect(snapshot.size).toBe(10);
  });

  it('A-011 · el kiosco puede escribir aunque la persona esté inactiva (decisión documentada)', async () => {
    await seed((db) => setDoc(doc(db, 'employees', 'HEPA-101'), { ...PERSON, active: false }));
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertSucceeds(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog()));
  });
});

/* ========================================================================== */
/* Cierre de ramas: lo que la suite actual NO ejercita (ruleCoverage)          */
/* ========================================================================== */

describe('A-012 · ramas de denegación explícita (antes sin cobertura)', () => {
  it('attendance_logs: update y delete denegados (allow … if false, L200)', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertSucceeds(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog()));
    const admin = dbOf(contextForRole('admin'));
    await assertFails(updateDoc(doc(admin, 'attendance_logs', UUID), { action: 'SALIDA' }));
    await assertFails(deleteDoc(doc(admin, 'attendance_logs', UUID)));
  });

  it('attendance_corrections: update y delete denegados (L220)', async () => {
    const kiosk = dbOf(contextForRole('kiosco'));
    await assertSucceeds(setDoc(doc(kiosk, 'attendance_logs', UUID), validLog()));
    const admin = dbOf(contextForRole('admin'));
    await assertSucceeds(setDoc(doc(admin, 'attendance_corrections', UUID), {
      logId: UUID, motivo: 'Motivo válido', by: 'uid-admin', ts: serverTimestamp(),
    }));
    await assertFails(updateDoc(doc(admin, 'attendance_corrections', UUID), { motivo: 'Otro motivo' }));
    await assertFails(deleteDoc(doc(admin, 'attendance_corrections', UUID)));
  });

  it('audit_log: update y delete denegados (L247)', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertSucceeds(setDoc(doc(admin, 'audit_log', UUID), {
      actorUid: 'uid-admin',
      actorEmail: 'admin@hepa.test',
      action: 'employee.update',
      targetPath: 'employees/HEPA-101',
      changedFields: ['name'],
      ts: serverTimestamp(),
    }));
    await assertFails(updateDoc(doc(admin, 'audit_log', UUID), { action: 'otra.cosa' }));
    await assertFails(deleteDoc(doc(admin, 'audit_log', UUID)));
  });

  it('comodín final `/{document=**}` denegado (L268)', async () => {
    for (const role of ['admin', 'supervisor', 'kiosco']) {
      const db = dbOf(contextForRole(role));
      await assertFails(getDoc(doc(db, 'configuracion', 'secreta')));
      await assertFails(getDocs(collection(db, 'attendance_logs', UUID, 'adjuntos')));
    }
  });
});

/* ========================================================================== */
/* A-013 · El emulador NO aplica la validación de claims con datos no válidos  */
/* ========================================================================== */

describe('A-013 · token de kiosco sin email o con email no verificado', () => {
  /**
   * El resto de las reglas no exige `email_verified` ni un email presente; la
   * única regla que lee el email es la de `audit_log` (que compara con el
   * token). Se documenta que un usuario de kiosco SIN email verificado puede
   * escribir asistencias igual que uno verificado.
   */
  it('A-013 · demuestra fallo conocido: kiosco sin email verificado escribe asistencias', async () => {
    const ctx = contextWith('uid-kiosco-sin-verificar', { role: 'kiosco' });
    const db = dbOf(ctx);
    await assertSucceeds(setDoc(doc(db, 'attendance_logs', UUID), validLog()));
  });

  it('A-013 · kiosco con email_verified=false también escribe', async () => {
    const ctx = contextWith('uid-kiosco-falso', { role: 'kiosco', email: 'x@y.z', email_verified: false });
    const db = dbOf(ctx);
    await assertSucceeds(setDoc(doc(db, 'attendance_logs', UUID), validLog()));
  });
});
