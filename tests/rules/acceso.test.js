/**
 * Pruebas de las reglas de Firestore: acceso general y personas.
 *
 * Se ejecutan contra el emulador con las reglas REALES de `firestore.rules`.
 * Uso: npm run test:rules
 */
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import {
  assertFails,
  assertSucceeds,
  anonymousContext,
  anonymousProviderContext,
  clearRulesData,
  contextFor,
  dbFor,
  seedWithAdmin,
  setupRulesEnv,
  teardownRulesEnv,
} from './helpers.js';

/** Persona de ejemplo válida. */
const PERSON = {
  code: 'HEPA-101',
  name: 'Ana Lucía Ramírez',
  role: 'Almacén',
  active: true,
  photoUrl: '',
};

beforeAll(async () => {
  await setupRulesEnv();
}, 60000);

afterAll(async () => {
  await teardownRulesEnv();
});

beforeEach(async () => {
  await clearRulesData();
});

describe('sin autenticación', () => {
  it('niega leer personas, asistencias, índice y auditoría', async () => {
    await seedWithAdmin((db) => setDoc(doc(db, 'employees', 'HEPA-101'), PERSON));
    const db = dbFor(anonymousContext());
    await assertFails(getDoc(doc(db, 'employees', 'HEPA-101')));
    await assertFails(getDocs(collection(db, 'employees')));
    await assertFails(getDocs(collection(db, 'attendance_logs')));
    await assertFails(getDoc(doc(db, 'settings', 'kiosk_index')));
    await assertFails(getDocs(collection(db, 'audit_log')));
  });

  it('niega escribir personas', async () => {
    const db = dbFor(anonymousContext());
    await assertFails(setDoc(doc(db, 'employees', 'HEPA-200'), { ...PERSON, code: 'HEPA-200' }));
  });
});

describe('autenticado con proveedor anónimo (sin claims)', () => {
  it('niega leer personas y crear asistencias', async () => {
    await seedWithAdmin((db) => setDoc(doc(db, 'employees', 'HEPA-101'), PERSON));
    const db = dbFor(anonymousProviderContext());
    await assertFails(getDoc(doc(db, 'employees', 'HEPA-101')));
    await assertFails(setDoc(doc(db, 'attendance_logs', '11111111-1111-4111-8111-111111111111'), {
      personId: 'HEPA-101',
      personName: 'Ana R.',
      personRole: 'Almacén',
      action: 'ENTRADA',
      origin: 'manual',
      clientTs: Date.now(),
      dayKey: '2026-01-01',
      deviceId: 'device-1',
    }));
  });
});

describe('usuario sin rol o con rol desconocido', () => {
  it('niega todo con token sin claim de rol', async () => {
    await seedWithAdmin((db) => setDoc(doc(db, 'employees', 'HEPA-101'), PERSON));
    const db = dbFor(contextFor('sin-rol'));
    await assertFails(getDoc(doc(db, 'employees', 'HEPA-101')));
    await assertFails(getDocs(collection(db, 'employees')));
    await assertFails(setDoc(doc(db, 'employees', 'HEPA-300'), { ...PERSON, code: 'HEPA-300' }));
  });

  it('niega todo con un rol desconocido', async () => {
    await seedWithAdmin((db) => setDoc(doc(db, 'employees', 'HEPA-101'), PERSON));
    const db = dbFor(contextFor('desconocido'));
    await assertFails(getDoc(doc(db, 'employees', 'HEPA-101')));
    await assertFails(getDocs(collection(db, 'attendance_logs')));
    await assertFails(getDoc(doc(db, 'settings', 'kiosk_index')));
  });
});

describe('colección desconocida', () => {
  it('admin no puede leer ni escribir una colección no declarada', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(getDocs(collection(db, 'coleccion_inventada')));
    await assertFails(setDoc(doc(db, 'coleccion_inventada', 'x'), { a: 1 }));
  });

  it('kiosco tampoco puede', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'otra_coleccion', 'x'), { a: 1 }));
  });
});


describe('personas (employees)', () => {
  beforeEach(async () => {
    await seedWithAdmin((db) => setDoc(doc(db, 'employees', 'HEPA-101'), PERSON));
  });

  it('admin puede leer, listar, crear, editar y borrar', async () => {
    const db = dbFor(contextFor('admin'));
    await assertSucceeds(getDoc(doc(db, 'employees', 'HEPA-101')));
    await assertSucceeds(getDocs(collection(db, 'employees')));
    await assertSucceeds(setDoc(doc(db, 'employees', 'HEPA-102'), { ...PERSON, code: 'HEPA-102' }));
    await assertSucceeds(setDoc(doc(db, 'employees', 'HEPA-102'), { ...PERSON, code: 'HEPA-102', active: false }));
    await assertSucceeds(deleteDoc(doc(db, 'employees', 'HEPA-102')));
  });

  it('supervisor puede leer y listar pero no escribir', async () => {
    const db = dbFor(contextFor('supervisor'));
    await assertSucceeds(getDoc(doc(db, 'employees', 'HEPA-101')));
    await assertSucceeds(getDocs(collection(db, 'employees')));
    await assertFails(setDoc(doc(db, 'employees', 'HEPA-102'), { ...PERSON, code: 'HEPA-102' }));
    await assertFails(deleteDoc(doc(db, 'employees', 'HEPA-101')));
  });

  it('kiosco puede hacer get puntual pero NO list', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertSucceeds(getDoc(doc(db, 'employees', 'HEPA-101')));
    await assertFails(getDocs(collection(db, 'employees')));
  });

  it('kiosco no puede escribir ni borrar personas', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'employees', 'HEPA-102'), { ...PERSON, code: 'HEPA-102' }));
    await assertFails(setDoc(doc(db, 'employees', 'HEPA-101'), { ...PERSON, active: false }));
    await assertFails(deleteDoc(doc(db, 'employees', 'HEPA-101')));
  });

  it('rechaza un código con formato inválido', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'employees', 'hepa 101'), { ...PERSON, code: 'hepa 101' }));
  });

  it('rechaza campos desconocidos', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'employees', 'HEPA-300'), {
      ...PERSON,
      code: 'HEPA-300',
      campoExtra: 'no permitido',
    }));
  });

  it('rechaza un documento sin campos obligatorios', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'employees', 'HEPA-300'), { code: 'HEPA-300' }));
  });

  it('rechaza un nombre demasiado largo', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'employees', 'HEPA-300'), {
      ...PERSON,
      code: 'HEPA-300',
      name: 'A'.repeat(120),
    }));
  });
});
