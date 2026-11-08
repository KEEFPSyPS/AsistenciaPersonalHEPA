/**
 * Pruebas de permisos, incapacidades e índice del kiosco.
 *
 * Incapacidades = dato de salud: SOLO admin (el supervisor ni las ve).
 */
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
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
const PERMIT = { motivo: 'Cita médica', fecha: '2026-01-20' };
const LEAVE = { tipo: 'Enfermedad', inicio: '2026-01-10', fin: '2026-01-14' };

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

describe('permisos', () => {
  it('admin puede crear, leer y borrar', async () => {
    const db = dbFor(contextFor('admin'));
    await assertSucceeds(setDoc(doc(db, 'employees', 'HEPA-101', 'permisos', 'p1'), PERMIT));
    await assertSucceeds(getDocs(collection(db, 'employees', 'HEPA-101', 'permisos')));
    await assertSucceeds(deleteDoc(doc(db, 'employees', 'HEPA-101', 'permisos', 'p1')));
  });

  it('supervisor puede leer pero no escribir', async () => {
    await seedWithAdmin((db) => setDoc(doc(db, 'employees', 'HEPA-101', 'permisos', 'p1'), PERMIT));
    const db = dbFor(contextFor('supervisor'));
    await assertSucceeds(getDocs(collection(db, 'employees', 'HEPA-101', 'permisos')));
    await assertFails(setDoc(doc(db, 'employees', 'HEPA-101', 'permisos', 'p2'), PERMIT));
    await assertFails(deleteDoc(doc(db, 'employees', 'HEPA-101', 'permisos', 'p1')));
  });

  it('el kiosco no puede leer ni escribir permisos', async () => {
    await seedWithAdmin((db) => setDoc(doc(db, 'employees', 'HEPA-101', 'permisos', 'p1'), PERMIT));
    const db = dbFor(contextFor('kiosco'));
    await assertFails(getDocs(collection(db, 'employees', 'HEPA-101', 'permisos')));
    await assertFails(getDoc(doc(db, 'employees', 'HEPA-101', 'permisos', 'p1')));
    await assertFails(setDoc(doc(db, 'employees', 'HEPA-101', 'permisos', 'p2'), PERMIT));
  });

  it('rechaza un permiso con campos extra o motivo corto', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'employees', 'HEPA-101', 'permisos', 'p3'), { ...PERMIT, extra: 1 }));
    await assertFails(setDoc(doc(db, 'employees', 'HEPA-101', 'permisos', 'p4'), { motivo: 'ab' }));
  });
});

describe('incapacidades (dato de salud)', () => {
  it('admin puede crear, leer, editar y borrar', async () => {
    const db = dbFor(contextFor('admin'));
    await assertSucceeds(setDoc(doc(db, 'employees', 'HEPA-101', 'incapacidades', 'i1'), LEAVE));
    await assertSucceeds(getDocs(collection(db, 'employees', 'HEPA-101', 'incapacidades')));
    await assertSucceeds(updateDoc(doc(db, 'employees', 'HEPA-101', 'incapacidades', 'i1'), { tipo: 'Accidente' }));
    await assertSucceeds(deleteDoc(doc(db, 'employees', 'HEPA-101', 'incapacidades', 'i1')));
  });

  it('el supervisor NO puede leerlas', async () => {
    await seedWithAdmin((db) => setDoc(doc(db, 'employees', 'HEPA-101', 'incapacidades', 'i1'), LEAVE));
    const db = dbFor(contextFor('supervisor'));
    await assertFails(getDocs(collection(db, 'employees', 'HEPA-101', 'incapacidades')));
    await assertFails(getDoc(doc(db, 'employees', 'HEPA-101', 'incapacidades', 'i1')));
  });

  it('el kiosco NO puede leerlas ni escribirlas', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(getDocs(collection(db, 'employees', 'HEPA-101', 'incapacidades')));
    await assertFails(setDoc(doc(db, 'employees', 'HEPA-101', 'incapacidades', 'i2'), LEAVE));
  });

  it('rechaza un rango de fechas invertido', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'employees', 'HEPA-101', 'incapacidades', 'i3'), {
      tipo: 'Enfermedad', inicio: '2026-02-10', fin: '2026-02-01',
    }));
  });
});

describe('índice del kiosco (settings)', () => {
  const INDEX = { updatedAt: new Date(), people: [{ code: 'HEPA-101', name: 'Ana R.', active: true }] };

  it('el admin puede escribirlo y el kiosco leerlo con get', async () => {
    await assertSucceeds(setDoc(doc(dbFor(contextFor('admin')), 'settings', 'kiosk_index'), INDEX));
    await assertSucceeds(getDoc(doc(dbFor(contextFor('kiosco')), 'settings', 'kiosk_index')));
  });

  it('el kiosco NO puede listar settings (solo get del índice)', async () => {
    await seedWithAdmin((db) => setDoc(doc(db, 'settings', 'kiosk_index'), INDEX));
    const db = dbFor(contextFor('kiosco'));
    await assertFails(getDocs(collection(db, 'settings')));
    await assertSucceeds(getDoc(doc(db, 'settings', 'kiosk_index')));
  });

  it('el staff sí puede listar settings', async () => {
    await seedWithAdmin((db) => setDoc(doc(db, 'settings', 'kiosk_index'), INDEX));
    await assertSucceeds(getDocs(collection(dbFor(contextFor('admin')), 'settings')));
    await assertSucceeds(getDocs(collection(dbFor(contextFor('supervisor')), 'settings')));
  });

  it('el kiosco no puede escribirlo', async () => {
    const db = dbFor(contextFor('kiosco'));
    await assertFails(setDoc(doc(db, 'settings', 'kiosk_index'), INDEX));
  });

  it('el kiosco no puede leer otros documentos de settings', async () => {
    await seedWithAdmin((db) => setDoc(doc(db, 'settings', 'otra_config'), { a: 1 }));
    const db = dbFor(contextFor('kiosco'));
    await assertFails(getDoc(doc(db, 'settings', 'otra_config')));
  });

  it('rechaza otros documentos de settings', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'settings', 'otra_config'), { a: 1 }));
  });

  it('rechaza un índice con campos extra', async () => {
    const db = dbFor(contextFor('admin'));
    await assertFails(setDoc(doc(db, 'settings', 'kiosk_index'), { ...INDEX, extra: true }));
  });
});
