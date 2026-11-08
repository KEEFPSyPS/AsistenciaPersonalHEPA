/**
 * Pruebas de la capa offline: registro de envíos, índice local del kiosco,
 * contadores persistentes y anti-duplicado sin conexión.
 *
 * Se simula localStorage con un doble en memoria para no depender del
 * entorno del navegador.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  SEND_STATE,
  addEntry,
  clearLedger,
  entriesByState,
  markRejected,
  markRetrying,
  markSynced,
  pendingCount,
  readLedger,
  rejectedCount,
  rejectedToCsv,
  updateEntry,
} from '../js/offline/ledger.js';
import {
  clearLocalIndex,
  findInIndex,
  hasLocalIndex,
  indexSize,
  readLocalIndex,
  toIndexEntries,
  writeLocalIndex,
} from '../js/offline/kioskIndex.js';
import {
  clearFailedAttempts,
  failedAttempts,
  hasRecentCheck,
  incrementFailedAttempt,
  lockoutRemaining,
  readCounters,
  recentChecks,
  rememberCheck,
  resetCounters,
} from '../js/offline/counters.js';
import { MANUAL_ENTRY, OFFLINE, STORAGE_KEYS } from '../js/config.js';

/** Doble de localStorage en memoria. */
function installLocalStorageStub() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
    key: (index) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };
  return store;
}

beforeEach(() => {
  installLocalStorageStub();
});

/* ------------------------------ Registro de envíos ------------------------------ */

describe('registro de envíos (ledger)', () => {
  it('empieza vacío', () => {
    expect(readLedger()).toEqual([]);
    expect(pendingCount()).toBe(0);
    expect(rejectedCount()).toBe(0);
  });

  it('añade una entrada como pendiente', () => {
    addEntry({ id: 'uuid-1', personId: 'HEPA-101', action: 'ENTRADA', clientTs: 1000 });
    const entries = readLedger();
    expect(entries).toHaveLength(1);
    expect(entries[0].state).toBe(SEND_STATE.PENDING);
    expect(entries[0].errorCode).toBe('');
    expect(pendingCount()).toBe(1);
  });

  it('marca una entrada como sincronizada', () => {
    addEntry({ id: 'uuid-1', personId: 'HEPA-101', action: 'ENTRADA' });
    markSynced('uuid-1');
    expect(readLedger()[0].state).toBe(SEND_STATE.SYNCED);
    expect(pendingCount()).toBe(0);
  });

  it('marca una entrada como rechazada conservando el motivo', () => {
    addEntry({ id: 'uuid-2', personId: 'HEPA-102', action: 'SALIDA' });
    markRejected('uuid-2', 'permission-denied');
    const entry = readLedger()[0];
    expect(entry.state).toBe(SEND_STATE.REJECTED);
    expect(entry.errorCode).toBe('permission-denied');
    expect(rejectedCount()).toBe(1);
  });

  it('un rechazo nunca se elimina en silencio', () => {
    addEntry({ id: 'uuid-3', personId: 'HEPA-103', action: 'ENTRADA' });
    markRejected('uuid-3', 'invalid-argument');
    addEntry({ id: 'uuid-4', personId: 'HEPA-104', action: 'ENTRADA' });
    expect(entriesByState(SEND_STATE.REJECTED)).toHaveLength(1);
  });

  it('no duplica una entrada con el mismo id', () => {
    addEntry({ id: 'uuid-1', personId: 'HEPA-101', action: 'ENTRADA' });
    addEntry({ id: 'uuid-1', personId: 'HEPA-101', action: 'ENTRADA' });
    expect(readLedger()).toHaveLength(1);
  });

  it('incrementa los intentos al reintentar', () => {
    addEntry({ id: 'uuid-5', personId: 'HEPA-105', action: 'ENTRADA' });
    markRejected('uuid-5', 'permission-denied');
    markRetrying('uuid-5');
    const entry = readLedger()[0];
    expect(entry.state).toBe(SEND_STATE.PENDING);
    expect(entry.attempts).toBe(1);
    expect(entry.errorCode).toBe('');
  });

  it('actualiza una entrada inexistente sin romper', () => {
    expect(() => updateEntry('no-existe', { state: SEND_STATE.SYNCED })).not.toThrow();
  });

  it('exporta los rechazados a CSV con su motivo', () => {
    addEntry({ id: 'uuid-6', personId: 'HEPA-106', action: 'SALIDA', origin: 'manual', clientTs: 1700000000000, deviceId: 'dev-1' });
    markRejected('uuid-6', 'permission-denied');
    const csv = rejectedToCsv();
    expect(csv.split('\n')).toHaveLength(2);
    expect(csv).toContain('motivo_rechazo');
    expect(csv).toContain('permission-denied');
    expect(csv).toContain('HEPA-106');
  });

  it('vacía el registro por completo', () => {
    addEntry({ id: 'uuid-7', personId: 'HEPA-107', action: 'ENTRADA' });
    clearLedger();
    expect(readLedger()).toEqual([]);
  });

  it('usa las claves y límites de config.js', () => {
    expect(STORAGE_KEYS.pendingLogs).toBe('hepa.pendingLogs');
    expect(OFFLINE.rejectionWindowSeconds).toBe(90);
    expect(OFFLINE.syncIntervalSeconds).toBe(30);
  });
});

/* ------------------------------ Índice local ------------------------------ */

describe('índice local del kiosco', () => {
  it('no existe al principio', () => {
    expect(readLocalIndex()).toBeNull();
    expect(hasLocalIndex()).toBe(false);
    expect(indexSize()).toBe(0);
  });

  it('guarda y lee el índice', () => {
    writeLocalIndex({ updatedAt: 123, people: [{ code: 'HEPA-101', name: 'Ana R.', active: true }] });
    expect(readLocalIndex().people).toHaveLength(1);
    expect(hasLocalIndex()).toBe(true);
    expect(indexSize()).toBe(1);
  });

  it('encuentra una persona por código', () => {
    writeLocalIndex({ updatedAt: 1, people: [{ code: 'HEPA-101', name: 'Ana R.', active: true }] });
    const found = findInIndex('hepa-101');
    expect(found).toMatchObject({ id: 'HEPA-101', code: 'HEPA-101', name: 'Ana R.', active: true });
  });

  it('devuelve null si el código no está en el índice', () => {
    writeLocalIndex({ updatedAt: 1, people: [{ code: 'HEPA-101', name: 'Ana R.', active: true }] });
    expect(findInIndex('HEPA-999')).toBeNull();
  });

  it('respeta el estado inactivo del índice', () => {
    writeLocalIndex({ updatedAt: 1, people: [{ code: 'HEPA-110', name: 'Jorge P.', active: false }] });
    expect(findInIndex('HEPA-110').active).toBe(false);
  });

  it('solo guarda datos mínimos (código, nombre corto y activo)', () => {
    const entries = toIndexEntries([
      { code: 'hepa-101', name: 'Ana Lucía Ramírez', role: 'Almacén', photoUrl: 'x.png', active: true },
    ]);
    expect(entries[0]).toEqual({ code: 'HEPA-101', name: 'Ana R.', active: true });
    expect(Object.keys(entries[0])).toEqual(['code', 'name', 'active']);
  });

  it('se borra al cerrar sesión', () => {
    writeLocalIndex({ updatedAt: 1, people: [{ code: 'HEPA-101', name: 'Ana R.', active: true }] });
    clearLocalIndex();
    expect(readLocalIndex()).toBeNull();
  });
});


/* --------------------------- Contadores persistentes --------------------------- */

describe('contadores de seguridad persistentes', () => {
  it('acumula intentos fallidos', () => {
    incrementFailedAttempt(1000);
    incrementFailedAttempt(2000);
    expect(failedAttempts(2000)).toBe(2);
    expect(lockoutRemaining(2000)).toBe(0);
  });

  it('bloquea al alcanzar el máximo y guarda la hora de fin', () => {
    const now = 1_700_000_000_000;
    let lockout = 0;
    for (let attempt = 0; attempt < MANUAL_ENTRY.maxFailedAttempts; attempt += 1) {
      lockout = incrementFailedAttempt(now);
    }
    expect(lockout).toBe(MANUAL_ENTRY.lockoutSeconds);
    expect(readCounters().lockoutUntil).toBe(now + MANUAL_ENTRY.lockoutSeconds * 1000);
    expect(lockoutRemaining(now)).toBe(MANUAL_ENTRY.lockoutSeconds);
  });

  it('sobrevive a una recarga (F5): el bloqueo sigue activo', () => {
    const now = 1_700_000_000_000;
    for (let attempt = 0; attempt < MANUAL_ENTRY.maxFailedAttempts; attempt += 1) {
      incrementFailedAttempt(now);
    }
    expect(readCounters().lockoutUntil).toBeGreaterThan(now);
    expect(lockoutRemaining(now + 5000)).toBe(MANUAL_ENTRY.lockoutSeconds - 5);
  });

  it('libera el bloqueo al terminar el tiempo', () => {
    const now = 1_700_000_000_000;
    for (let attempt = 0; attempt < MANUAL_ENTRY.maxFailedAttempts; attempt += 1) {
      incrementFailedAttempt(now);
    }
    const after = now + MANUAL_ENTRY.lockoutSeconds * 1000 + 1;
    expect(lockoutRemaining(after)).toBe(0);
    expect(failedAttempts(after)).toBe(0);
  });

  it('limpia los intentos tras un registro correcto', () => {
    incrementFailedAttempt(1000);
    incrementFailedAttempt(2000);
    clearFailedAttempts();
    expect(failedAttempts(2000)).toBe(0);
  });

  it('guarda las marcas de anti-duplicado', () => {
    const now = 1_700_000_000_000;
    rememberCheck('HEPA-101', 'ENTRADA', now);
    expect(hasRecentCheck('HEPA-101', 'ENTRADA', now + 1000)).toBe(true);
    expect(hasRecentCheck('HEPA-101', 'SALIDA', now + 1000)).toBe(false);
    expect(hasRecentCheck('HEPA-102', 'ENTRADA', now + 1000)).toBe(false);
  });

  it('la marca de anti-duplicado caduca con la ventana configurada', () => {
    const now = 1_700_000_000_000;
    rememberCheck('HEPA-101', 'ENTRADA', now);
    const expired = now + MANUAL_ENTRY.duplicateWindowSeconds * 1000 + 1;
    expect(hasRecentCheck('HEPA-101', 'ENTRADA', expired)).toBe(false);
  });

  it('las marcas de anti-duplicado sobreviven a una recarga', () => {
    const now = 1_700_000_000_000;
    rememberCheck('HEPA-101', 'ENTRADA', now);
    // Los datos viven en localStorage, no en memoria: un F5 no los borra.
    expect(recentChecks(now + 2000)).toHaveProperty('HEPA-101|ENTRADA');
    expect(hasRecentCheck('HEPA-101', 'ENTRADA', now + 2000)).toBe(true);
  });

  it('purga las marcas caducadas al guardar nuevas', () => {
    const now = 1_700_000_000_000;
    rememberCheck('HEPA-101', 'ENTRADA', now);
    const later = now + MANUAL_ENTRY.duplicateWindowSeconds * 1000 + 5000;
    rememberCheck('HEPA-102', 'SALIDA', later);
    const marks = recentChecks(later);
    expect(marks).not.toHaveProperty('HEPA-101|ENTRADA');
    expect(marks).toHaveProperty('HEPA-102|SALIDA');
  });

  it('se reinicia por completo', () => {
    incrementFailedAttempt(1000);
    rememberCheck('HEPA-101', 'ENTRADA', 1000);
    resetCounters();
    expect(readCounters()).toEqual({ failedAttempts: 0, lockoutUntil: 0, recentChecks: {} });
  });
});
