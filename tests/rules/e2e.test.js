/**
 * Prueba de PUNTA A PUNTA con las reglas REALES en el emulador.
 *
 * Reproduce el flujo del kiosco y del panel admin con las reglas de
 * producción: sin atajos, sin desactivar la seguridad.
 *
 * Uso: npm run test:rules
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query,
  serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';

const PROJECT_ID = 'asistenciabecarioshepa';
const PERSON = { code: 'HEPA-101', name: 'Ana Lucía Ramírez', role: 'Almacén', active: true, photoUrl: '' };

let testEnv = null;
let kioskDb = null;
let adminDb = null;

/** Registro válido del kiosco. */
function kioskLog(overrides = {}) {
  return {
    personId: 'HEPA-101',
    personName: 'Ana R.',
    personRole: 'Almacén',
    action: 'ENTRADA',
    origin: 'manual',
    clientTs: Date.now(),
    dayKey: '2026-01-15',
    deviceId: 'device-tablet-1',
    ts: serverTimestamp(),
    syncStatus: 'synced',
    createdBy: 'kiosco',
    tz: 'America/Mexico_City',
    ...overrides,
  };
}

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
  kioskDb = testEnv.authenticatedContext('uid-kiosco', {
    email: 'kiosco1@hepa.test',
    role: 'kiosco',
  }).firestore();
  adminDb = testEnv.authenticatedContext('uid-admin', {
    email: 'admin@hepa.test',
    role: 'admin',
  }).firestore();
}, 60000);

afterAll(async () => {
  if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const batch = writeBatch(db);
    batch.set(doc(db, 'employees', 'HEPA-101'), PERSON);
    batch.set(doc(db, 'employees', 'HEPA-102'), { ...PERSON, code: 'HEPA-102', name: 'Bruno Estrada' });
    batch.set(doc(db, 'settings', 'kiosk_index'), {
      updatedAt: new Date(),
      people: [
        { code: 'HEPA-101', name: 'Ana R.', active: true },
        { code: 'HEPA-102', name: 'Bruno E.', active: true },
      ],
    });
    await batch.commit();
  });
});


describe('flujo del KIOSCO con reglas reales', () => {
  it('lee su índice y resuelve una persona por get', async () => {
    const index = await getDoc(doc(kioskDb, 'settings', 'kiosk_index'));
    expect(index.exists()).toBe(true);
    const person = await getDoc(doc(kioskDb, 'employees', 'HEPA-101'));
    expect(person.data().name).toBe('Ana Lucía Ramírez');
  });

  it('registra un check manual válido', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    await setDoc(doc(kioskDb, 'attendance_logs', id), kioskLog());
    const saved = await getDoc(doc(kioskDb, 'attendance_logs', id));
    expect(saved.data().personId).toBe('HEPA-101');
    expect(saved.data().origin).toBe('manual');
  });

  it('registra un check de QR (origin qr)', async () => {
    const id = '22222222-2222-4222-8222-222222222222';
    await setDoc(doc(kioskDb, 'attendance_logs', id), kioskLog({ origin: 'qr' }));
    const saved = await getDoc(doc(kioskDb, 'attendance_logs', id));
    expect(saved.data().origin).toBe('qr');
  });

  it('acepta un check offline sincronizado después (clientTs de hace 2 días)', async () => {
    const id = '33333333-3333-4333-8333-333333333333';
    await setDoc(doc(kioskDb, 'attendance_logs', id), kioskLog({
      clientTs: Date.now() - 2 * 24 * 3600 * 1000,
      syncStatus: 'pending',
    }));
    const saved = await getDoc(doc(kioskDb, 'attendance_logs', id));
    expect(saved.exists()).toBe(true);
  });

  it('puede reconciliar con get de un registro propio', async () => {
    const id = '44444444-4444-4444-8444-444444444444';
    await setDoc(doc(kioskDb, 'attendance_logs', id), kioskLog());
    expect((await getDoc(doc(kioskDb, 'attendance_logs', id))).exists()).toBe(true);
  });

  it('NO puede listar asistencias ni personas', async () => {
    await expect(getDocs(collection(kioskDb, 'attendance_logs'))).rejects.toThrow();
    await expect(getDocs(collection(kioskDb, 'employees'))).rejects.toThrow();
  });

  it('NO puede escribir en employees, settings ni audit_log', async () => {
    await expect(setDoc(doc(kioskDb, 'employees', 'HEPA-999'), { ...PERSON, code: 'HEPA-999' })).rejects.toThrow();
    await expect(setDoc(doc(kioskDb, 'settings', 'kiosk_index'), { people: [] })).rejects.toThrow();
    await expect(setDoc(doc(kioskDb, 'audit_log', '55555555-5555-4555-8555-555555555555'), {
      actorUid: 'uid-kiosco', actorEmail: 'kiosco1@hepa.test', action: 'x', ts: serverTimestamp(),
    })).rejects.toThrow();
  });

  it('NO puede leer permisos ni incapacidades', async () => {
    await expect(getDocs(collection(kioskDb, 'employees', 'HEPA-101', 'permisos'))).rejects.toThrow();
    await expect(getDocs(collection(kioskDb, 'employees', 'HEPA-101', 'incapacidades'))).rejects.toThrow();
  });
});


describe('flujo del PANEL ADMIN con reglas reales', () => {
  it('lista asistencias ordenadas por clientTs', async () => {
    const id = '66666666-6666-4666-8666-666666666666';
    await setDoc(doc(kioskDb, 'attendance_logs', id), kioskLog());
    const logsQuery = query(collection(adminDb, 'attendance_logs'), orderBy('clientTs', 'desc'), limit(10));
    const snapshot = await getDocs(logsQuery);
    expect(snapshot.size).toBeGreaterThan(0);
  });

  it('crea una persona con el índice del kiosco en la misma operación', async () => {
    const batch = writeBatch(adminDb);
    batch.set(doc(adminDb, 'employees', 'HEPA-200'), { ...PERSON, code: 'HEPA-200', name: 'Nueva Persona' });
    batch.set(doc(adminDb, 'settings', 'kiosk_index'), {
      updatedAt: serverTimestamp(),
      people: [{ code: 'HEPA-200', name: 'Nueva P.', active: true }],
    });
    await expect(batch.commit()).resolves.toBeUndefined();
    expect((await getDoc(doc(adminDb, 'employees', 'HEPA-200'))).exists()).toBe(true);
  });

  it('anula un registro con motivo, lo audita y deja intacto el original', async () => {
    const logId = '88888888-8888-4888-8888-888888888888';
    await setDoc(doc(kioskDb, 'attendance_logs', logId), kioskLog());
    await setDoc(doc(adminDb, 'attendance_corrections', '99999999-9999-4999-8999-999999999999'), {
      logId,
      motivo: 'Registro duplicado por doble escaneo',
      by: 'uid-admin',
      ts: serverTimestamp(),
    });
    await setDoc(doc(adminDb, 'audit_log', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), {
      actorUid: 'uid-admin',
      actorEmail: 'admin@hepa.test',
      action: 'attendance.cancel',
      targetPath: `attendance_logs/${logId}`,
      changedFields: ['cancelado'],
      ts: serverTimestamp(),
    });
    expect((await getDocs(collection(adminDb, 'attendance_corrections'))).size).toBe(1);
    const original = await getDoc(doc(adminDb, 'attendance_logs', logId));
    expect(original.exists()).toBe(true);
    expect(original.data().action).toBe('ENTRADA');
  });

  it('NO puede modificar ni borrar el registro original', async () => {
    const logId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    await setDoc(doc(kioskDb, 'attendance_logs', logId), kioskLog());
    await expect(updateDoc(doc(adminDb, 'attendance_logs', logId), { action: 'SALIDA' })).rejects.toThrow();
    await expect(deleteDoc(doc(adminDb, 'attendance_logs', logId))).rejects.toThrow();
  });

  it('NO puede borrar una corrección', async () => {
    const logId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const correctionId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    await setDoc(doc(kioskDb, 'attendance_logs', logId), kioskLog());
    await setDoc(doc(adminDb, 'attendance_corrections', correctionId), {
      logId, motivo: 'Motivo suficientemente largo', by: 'uid-admin', ts: serverTimestamp(),
    });
    await expect(deleteDoc(doc(adminDb, 'attendance_corrections', correctionId))).rejects.toThrow();
  });

  it('gestiona permisos e incapacidades como admin', async () => {
    await expect(setDoc(doc(adminDb, 'employees', 'HEPA-101', 'permisos', 'p1'), {
      motivo: 'Cita médica', fecha: '2026-01-20',
    })).resolves.toBeUndefined();
    await expect(setDoc(doc(adminDb, 'employees', 'HEPA-101', 'incapacidades', 'i1'), {
      tipo: 'Enfermedad', inicio: '2026-01-10', fin: '2026-01-14',
    })).resolves.toBeUndefined();
  });
});
