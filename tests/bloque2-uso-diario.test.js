/**
 * Pruebas del Bloque 2 — uso diario SIN tocar reglas.
 *
 * Una prueba (o más) por corrección:
 *   A-016 reloj del dispositivo · A-004 cierre de sesión · A-005 pestaña única
 *   A-015 errores globales · A-042 caducidad del índice · A-008 borrado local
 *   A-012 reintento de rechazados · A-027 cuota agotada · A-043 formularios
 *   A-006 índice transaccional · A-028 borrado en lotes
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOCK_TOLERANCE_MS,
  checkClock,
  computeClockOffset,
  evaluateClockOffset,
  lastClockCheck,
  parseServerDate,
  readSavedOffset,
} from '../js/offline/timeSync.js';
import { createIdleLogout } from '../js/ui/idleLogout.js';
import { GENERIC_ERROR_MESSAGE, installGlobalErrorHandlers, shouldIgnoreError } from '../js/ui/errors.js';
import { hasUnsavedFormData } from '../js/ui/forms.js';
import { acquirePrimaryTab, supportsWebLocks } from '../js/pwa/singleTab.js';
import { isLocalIndexExpired, readLocalIndex, writeLocalIndex } from '../js/offline/kioskIndex.js';
import { clearLocalStorageKeys, clearIndexedDatabases, purgeDeviceData } from '../js/offline/deviceReset.js';
import {
  SEND_STATE,
  addEntry,
  canRetry,
  markRejected,
  readLedger,
  rejectedReasonLabel,
  rejectedToCsv,
} from '../js/offline/ledger.js';
import {
  RESULT,
  SERVER_CONFIRM_WAIT_MS,
  __reset,
  __setDependencies,
  reintentarRechazado,
  registrarAsistencia,
} from '../js/asistencia.js';
import { INDEX_REBUILD_BATCH, chunk, toIndexEntry } from '../js/utils/kioskIndexModel.js';
import { state } from '../js/state.js';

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
  state.deviceId = 'device-test';
});

afterEach(() => {
  __reset();
});


/* ---------------------------------- A-016 ---------------------------------- */

describe('A-016 · reloj del dispositivo', () => {
  it('calcula el desfase descontando la mitad del tiempo de ida y vuelta', () => {
    // `requestStart` es el reloj del SERVIDOR justo antes de la petición.
    // El servidor marcó 1000 ms; la petición tardó 200 ms (de 1100 a 1300).
    expect(computeClockOffset(1000, 1100, 1300)).toBe(200);
    // Tablet atrasada 90 s: el reloj local (10 000) va 90 s por detrás del
    // servidor (100 000) en el arranque, sin contar el ida y vuelta (20 ms).
    expect(computeClockOffset(100_000, 10_000, 10_020)).toBe(-90 * 1000 + 10);
  });

  it('tolera menos de 2 minutos y bloquea por encima', () => {
    expect(evaluateClockOffset(30_000).blocked).toBe(false);
    expect(evaluateClockOffset(-CLOCK_TOLERANCE_MS).blocked).toBe(false);
    const late = evaluateClockOffset(CLOCK_TOLERANCE_MS + 1);
    expect(late.blocked).toBe(true);
    // 1.0.1: el mensaje es el accionable (desfase + pasos Android/Windows).
    expect(late.message).toContain('Actívalas en automático en Ajustes');
    expect(late.message).toContain('Android');
    expect(late.message).toContain('Windows');
  });

  it('sin dato previo no bloquea pero queda «sin verificar»', () => {
    expect(evaluateClockOffset(null)).toEqual({
      state: 'unverified',
      blocked: false,
      offsetMs: null,
      message: '',
    });
    expect(evaluateClockOffset(Number.NaN).blocked).toBe(false);
  });

  it('lee la cabecera Date del servidor', () => {
    expect(parseServerDate('Wed, 12 Nov 2026 08:00:00 GMT')).toBe(Date.parse('2026-11-12T08:00:00Z'));
    expect(parseServerDate('')).toBeNull();
    expect(parseServerDate('no es una fecha')).toBeNull();
  });

  it('con red compara con el servidor y guarda el desfase', async () => {
    const serverNow = Date.parse('2026-11-12T08:00:00Z');
    // La tablet cree que son 10 minutos MÁS que el servidor: desfase +10 min.
    const tabletNow = serverNow + 10 * 60 * 1000;
    // El reloj del servidor NO avanza entre el inicio y la respuesta.
    const fetchImpl = async () => ({
      headers: { get: (name) => (name === 'Date' ? new Date(serverNow).toUTCString() : null) },
    });
    const result = await checkClock({ fetchImpl, url: 'https://app.test/', now: () => tabletNow });
    expect(result.source).toBe('server');
    expect(result.blocked).toBe(true);
    expect(result.offsetMs).toBe(10 * 60 * 1000);
    expect(readSavedOffset().offsetMs).toBe(result.offsetMs);
  });

  it('sin red usa el último desfase conocido', async () => {
    globalThis.localStorage.setItem('hepa.clockOffset', JSON.stringify({ offsetMs: 5 * 60 * 1000, checkedAt: 1 }));
    const result = await checkClock({ fetchImpl: null, url: '' });
    expect(result.source).toBe('saved');
    expect(result.blocked).toBe(true);
    expect(lastClockCheck()).toEqual(result);
  });

  it('si la petición falla, no rompe y cae al valor guardado', async () => {
    globalThis.localStorage.setItem('hepa.clockOffset', JSON.stringify({ offsetMs: 0, checkedAt: 1 }));
    const fetchImpl = async () => {
      throw new Error('offline');
    };
    const result = await checkClock({ fetchImpl, url: 'https://app.test/' });
    expect(result.source).toBe('saved');
    expect(result.blocked).toBe(false);
  });
});


/* ---------------------------------- A-004 ---------------------------------- */

describe('A-004 · cierre por inactividad del panel', () => {
  /** Temporizadores controlados a mano. */
  function fakeTimers() {
    let time = 0;
    let id = 0;
    const pending = new Map();
    return {
      setTimer: (handler, ms) => {
        id += 1;
        pending.set(id, { handler, at: time + ms });
        return id;
      },
      clearTimer: (timerId) => pending.delete(timerId),
      advance(ms) {
        const target = time + ms;
        let guard = 0;
        for (;;) {
          const next = [...pending.entries()]
            .filter(([, item]) => item.at <= target)
            .sort((a, b) => a[1].at - b[1].at)[0];
          if (!next) break;
          guard += 1;
          if (guard > 10000) break; // evita bucles si un temporizador se reprograma
          pending.delete(next[0]);
          time = Math.max(time, next[1].at);
          next[1].handler();
        }
        time = target;
      },
    };
  }

  it('avisa a los 10 minutos y cierra 1 minuto después', () => {
    const timers = fakeTimers();
    const events = [];
    const logout = createIdleLogout({
      idleMinutes: 10,
      warningSeconds: 60,
      onWarn: () => events.push('warn'),
      onTick: (seconds) => events.tick = seconds,
      onExpire: () => events.push('expire'),
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });
    expect(events.tick).toBeUndefined();
    logout.start();
    timers.advance(9 * 60 * 1000);
    expect(events).toEqual([]);
    timers.advance(60 * 1000);
    expect(events[0]).toBe('warn');
    expect(events.tick).toBe(60);
    expect(logout.warningRemaining()).toBe(60);
    // Un segundo más: quedan 59 y el aviso sigue vivo (no ha cerrado aún).
    timers.advance(1000);
    expect(events).not.toContain('expire');
    expect(events.tick).toBe(59);
    // Al agotarse los 60 s de aviso se cierra la sesión.
    timers.advance(60 * 1000);
    expect(events).toContain('expire');
  });

  it('teclear reinicia la cuenta y cancela el aviso', () => {
    const timers = fakeTimers();
    const events = [];
    const logout = createIdleLogout({
      idleMinutes: 10,
      warningSeconds: 60,
      onWarn: () => events.push('warn'),
      onExpire: () => events.push('expire'),
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });
    logout.start();
    timers.advance(9 * 60 * 1000);
    logout.onKeydown();
    timers.advance(9 * 60 * 1000);
    expect(events).toEqual([]);
    expect(logout.isActive()).toBe(true);
  });

  it('«Seguir» durante el aviso evita el cierre', () => {
    const timers = fakeTimers();
    const events = [];
    const logout = createIdleLogout({
      idleMinutes: 1,
      warningSeconds: 60,
      onWarn: () => events.push('warn'),
      onExpire: () => events.push('expire'),
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });
    logout.start();
    timers.advance(60 * 1000);
    expect(events).toEqual(['warn']);
    logout.continueSession();
    timers.advance(30 * 1000);
    expect(events).toEqual(['warn']);
  });

  it('al salir del panel deja de vigilar', () => {
    const timers = fakeTimers();
    const logout = createIdleLogout({
      idleMinutes: 1,
      warningSeconds: 60,
      onWarn: () => {},
      onExpire: () => {},
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });
    logout.start();
    logout.stop();
    expect(logout.isActive()).toBe(false);
    expect(logout.warningRemaining()).toBe(0);
  });
});

/* ---------------------------------- A-005 ---------------------------------- */

describe('A-005 · una sola pestaña activa', () => {
  it('sin Web Locks la app arranca igual', async () => {
    expect(supportsWebLocks({})).toBe(false);
    await expect(acquirePrimaryTab({ nav: {} })).resolves.toBe('unsupported');
  });

  it('la primera pestaña obtiene el candado y la segunda se queda fuera', async () => {
    let holder = null;
    const nav = {
      locks: {
        // Web Locks real: con `ifAvailable: true` y el candado tomado, el
        // callback de la segunda pestaña recibe `null` en el acto; el de la
        // primera mantiene el candado (su promesa no se resuelve).
        request: (_name, options, callback) => {
          if (options?.ifAvailable !== true) return new Promise(() => {});
          if (holder) {
            callback(null);
            return Promise.resolve();
          }
          holder = callback;
          return new Promise((resolve) => {
            callback({ name: _name });
            void resolve;
          });
        },
      },
    };
    await expect(acquirePrimaryTab({ nav })).resolves.toBe('primary');
    await expect(acquirePrimaryTab({ nav })).resolves.toBe('secondary');
  });
});

/* ---------------------------------- A-015 ---------------------------------- */

describe('A-015 · errores globales', () => {
  function fakeWindow() {
    const listeners = new Map();
    return {
      addEventListener: (type, handler) => listeners.set(type, handler),
      removeEventListener: (type) => listeners.delete(type),
      emit: (type, event) => listeners.get(type)?.(event),
      listeners,
    };
  }

  it('un error no capturado muestra el mensaje genérico, nunca el texto crudo', () => {
    const target = fakeWindow();
    const messages = [];
    installGlobalErrorHandlers({ target, onError: (message) => messages.push(message) });
    target.emit('error', {
      error: new Error('permission-denied: employees/HEPA-101'),
      message: 'permission-denied: employees/HEPA-101',
    });
    expect(messages).toEqual([GENERIC_ERROR_MESSAGE]);
    expect(messages[0]).not.toContain('HEPA-101');
  });

  it('una promesa rechazada sin capturar también avisa con el genérico', () => {
    const target = fakeWindow();
    const messages = [];
    installGlobalErrorHandlers({ target, onError: (message) => messages.push(message) });
    target.emit('unhandledrejection', { reason: new Error('FirebaseError: internal') });
    expect(messages).toEqual([GENERIC_ERROR_MESSAGE]);
  });

  it('ignora el ruido del navegador', () => {
    // Los errores cross-origin llegan como «Script error.» sin más.
    expect(shouldIgnoreError({ message: 'Script error.', name: 'Error' })).toBe(true);
    expect(shouldIgnoreError({ name: 'Error', message: 'ResizeObserver loop limit exceeded' })).toBe(true);
    expect(shouldIgnoreError({ message: 'permission-denied', name: 'FirebaseError' })).toBe(false);
  });

  it('no inunda la pantalla: como mucho 3 avisos por minuto', () => {
    const target = fakeWindow();
    let now = 0;
    const messages = [];
    installGlobalErrorHandlers({ target, now: () => now, onError: (m) => messages.push(m) });
    for (let index = 0; index < 6; index += 1) target.emit('error', { error: new Error('x') });
    expect(messages).toHaveLength(3);
    now = 61_000;
    target.emit('error', { error: new Error('x') });
    expect(messages).toHaveLength(4);
  });

  it('un chunk que no carga pide recargar en vez de dejar la pantalla muerta', () => {
    const target = fakeWindow();
    const hints = [];
    const messages = [];
    installGlobalErrorHandlers({ target, onError: (m) => messages.push(m), onReloadHint: () => hints.push('reload') });
    target.emit('error', { message: 'Failed to fetch dynamically imported module' });
    expect(hints).toEqual(['reload']);
    expect(messages).toEqual([]);
  });
});

/* ---------------------------------- A-043 ---------------------------------- */

describe('A-043 · recarga con formularios abiertos', () => {
  function fakeDoc(forms) {
    return { getElementById: (id) => forms[id] ?? null };
  }
  function fakeForm(values) {
    return { querySelectorAll: () => values.map((value) => ({ type: 'text', value })) };
  }

  it('detecta un formulario de alta con datos', () => {
    const doc = fakeDoc({ 'person-form': fakeForm(['HEPA-200', 'Ana', 'Almacén']) });
    expect(hasUnsavedFormData(doc)).toBe(true);
  });

  it('sin datos no pide confirmación', () => {
    const doc = fakeDoc({ 'person-form': fakeForm(['', '  ', '']) });
    expect(hasUnsavedFormData(doc)).toBe(false);
  });

  it('un formulario ausente no cuenta', () => {
    expect(hasUnsavedFormData(fakeDoc({}))).toBe(false);
  });
});

/* ------------------------------ A-042 / A-008 ------------------------------ */

describe('A-042 · caducidad del índice local', () => {
  it('recién cargado nunca se considera caducado', () => {
    writeLocalIndex({ updatedAt: 1, people: [{ code: 'HEPA-101', name: 'Ana R.', active: true }] });
    const loadedAt = Number(globalThis.localStorage.getItem('hepa.kioskIndexLoadedAt'));
    expect(loadedAt).toBeGreaterThan(0);
    expect(isLocalIndexExpired(loadedAt)).toBe(false);
    expect(readLocalIndex().people).toHaveLength(1);
  });

  it('caduca a los 30 días sin refrescarlo', () => {
    writeLocalIndex({ updatedAt: 1, people: [] });
    const loadedAt = Number(globalThis.localStorage.getItem('hepa.kioskIndexLoadedAt'));
    expect(isLocalIndexExpired(loadedAt + 29 * 24 * 60 * 60 * 1000)).toBe(false);
    expect(isLocalIndexExpired(loadedAt + 31 * 24 * 60 * 60 * 1000)).toBe(true);
    // El dato no se borra: solo se deja de usar.
    expect(readLocalIndex()).not.toBeNull();
  });
});

describe('A-008 · borrado local al desvincular', () => {
  it('borra las claves hepa.*, hepaAdmin.* y firebase:* y deja las ajenas', () => {
    const store = installLocalStorageStub();
    store.set('hepa.kioskIndex', '{}');
    store.set('hepa.pendingLogs', '[]');
    store.set('hepaAdmin.uid', 'x');
    store.set('firebase:authUser:abc', 'token');
    store.set('otra-app', 'no tocar');
    const removed = clearLocalStorageKeys(globalThis.localStorage);
    expect(removed.sort()).toEqual(['firebase:authUser:abc', 'hepa.kioskIndex', 'hepa.pendingLogs', 'hepaAdmin.uid']);
    expect(store.get('otra-app')).toBe('no tocar');
  });

  it('borra las bases de IndexedDB conocidas y las listadas', async () => {
    const deleted = [];
    const indexedDb = {
      databases: async () => [{ name: 'firebaseLocalStorageDb' }, { name: 'firestore/hepa' }],
      deleteDatabase: (name) => {
        deleted.push(name);
        return {
          set onsuccess(handler) {
            handler();
          },
        };
      },
    };
    const result = await clearIndexedDatabases(indexedDb, ['firebaseLocalStorageDb']);
    expect(result).toEqual(['firebaseLocalStorageDb', 'firestore/hepa']);
    expect(deleted).toEqual(['firebaseLocalStorageDb', 'firestore/hepa']);
  });

  it('purga todo de una vez (claves, cola, índice y cachés)', async () => {
    const store = installLocalStorageStub();
    store.set('hepa.deviceId', 'device-1');
    addEntry({ id: 'uuid-1', personId: 'HEPA-101', action: 'ENTRADA' });
    writeLocalIndex({ updatedAt: 1, people: [] });
    const deleted = [];
    const caches = {
      keys: async () => ['firebase-app', 'hepa-estaticos'],
      delete: async (name) => {
        deleted.push(name);
        return true;
      },
    };
    const result = await purgeDeviceData({
      storage: globalThis.localStorage,
      indexedDb: { databases: async () => [], deleteDatabase: () => ({}) },
      cacheStorage: caches,
    });
    expect(result.keys).toContain('hepa.deviceId');
    expect(result.caches).toEqual(['firebase-app']);
    expect(deleted).toEqual(['firebase-app']);
    expect(readLedger()).toEqual([]);
    expect(readLocalIndex()).toBeNull();
  });
});

/* ---------------------------------- A-012 ---------------------------------- */

describe('A-012 · reintento de rechazados', () => {
  function deps(overrides = {}) {
    __setDependencies({
      now: () => 1_700_000_000_000,
      isOnline: () => true,
      ...overrides,
    });
  }

  it('solo se ofrecen reintentos de cuota o conexión', () => {
    expect(canRetry({ state: SEND_STATE.REJECTED, errorCode: 'resource-exhausted' })).toBe(true);
    expect(canRetry({ state: SEND_STATE.REJECTED, errorCode: 'unavailable' })).toBe(true);
    expect(canRetry({ state: SEND_STATE.REJECTED, errorCode: 'permission-denied' })).toBe(false);
    expect(canRetry({ state: SEND_STATE.PENDING, errorCode: 'resource-exhausted' })).toBe(false);
  });

  it('el motivo del rechazo se explica en español', () => {
    expect(rejectedReasonLabel('permission-denied')).toBe('Rechazado por las reglas del servidor');
    expect(rejectedReasonLabel('raro')).toBe('Error del servidor (raro)');
  });

  it('el CSV de rechazados incluye el logId', () => {
    addEntry({ id: '3f0c3d2a-9b1e-4a5c-8d7f-1a2b3c4d5e6f', personId: 'HEPA-101', action: 'ENTRADA', clientTs: 1 });
    markRejected('3f0c3d2a-9b1e-4a5c-8d7f-1a2b3c4d5e6f', 'resource-exhausted');
    const csv = rejectedToCsv();
    expect(csv.split('\n')[0]).toContain('log_id');
    expect(csv).toContain('3f0c3d2a-9b1e-4a5c-8d7f-1a2b3c4d5e6f');
  });

  it('si el registro ya está en el servidor no se reenvía', async () => {
    addEntry({ id: 'uuid-ok', personId: 'HEPA-101', action: 'ENTRADA', clientTs: 1 });
    markRejected('uuid-ok', 'resource-exhausted');
    const resend = vi.fn();
    deps({ logExistsOnServer: async () => true, retryLog: resend });
    const outcome = await reintentarRechazado('uuid-ok');
    expect(outcome).toMatchObject({ ok: true, alreadySynced: true });
    expect(resend).not.toHaveBeenCalled();
    expect(readLedger()[0].state).toBe(SEND_STATE.SYNCED);
  });

  it('si no existe lo reenvía con el MISMO id y queda sincronizado', async () => {
    addEntry({
      id: 'uuid-nuevo',
      personId: 'HEPA-101',
      personName: 'Ana R.',
      action: 'ENTRADA',
      origin: 'manual',
      clientTs: 1_700_000_000_000,
      deviceId: 'device-1',
    });
    markRejected('uuid-nuevo', 'resource-exhausted');
    const resend = vi.fn().mockResolvedValue(undefined);
    deps({ logExistsOnServer: async () => false, retryLog: resend });
    const outcome = await reintentarRechazado('uuid-nuevo');
    expect(outcome.ok).toBe(true);
    expect(resend).toHaveBeenCalledTimes(1);
    expect(resend.mock.calls[0][0]).toBe('uuid-nuevo');
    expect(readLedger()[0].state).toBe(SEND_STATE.SYNCED);
  });

  it('sin conexión no intenta nada', async () => {
    addEntry({ id: 'uuid-off', personId: 'HEPA-101', action: 'ENTRADA', clientTs: 1 });
    markRejected('uuid-off', 'unavailable');
    const resend = vi.fn();
    deps({ isOnline: () => false, retryLog: resend });
    const outcome = await reintentarRechazado('uuid-off');
    expect(outcome.code).toBe(RESULT.QUEUED);
    expect(resend).not.toHaveBeenCalled();
  });

  it('un rechazo de las reglas no se reintenta', async () => {
    addEntry({ id: 'uuid-deny', personId: 'HEPA-101', action: 'ENTRADA', clientTs: 1 });
    markRejected('uuid-deny', 'permission-denied');
    const resend = vi.fn();
    deps({ logExistsOnServer: async () => false, retryLog: resend });
    const outcome = await reintentarRechazado('uuid-deny');
    expect(outcome.ok).toBe(false);
    expect(resend).not.toHaveBeenCalled();
  });
});

/* ---------------------------------- A-027 ---------------------------------- */

describe('A-027 · el servidor responde sin cuota', () => {
  function deps(overrides = {}) {
    __setDependencies({
      now: () => 1_700_000_000_000,
      isOnline: () => true,
      getPersonByCode: async () => ({
        id: 'HEPA-101', code: 'HEPA-101', name: 'Ana Ramírez', role: 'Almacén', active: true,
      }),
      ...overrides,
    });
  }

  it('no dice «Registrado»: informa que quedó guardado y pendiente', async () => {
    const rejection = Object.assign(new Error('quota'), { code: 'resource-exhausted' });
    deps({ createLog: async (log) => ({ id: log.id, promise: Promise.reject(rejection) }) });
    const outcome = await registrarAsistencia({ code: 'HEPA-101', action: 'ENTRADA', origin: 'manual' });
    expect(outcome.ok).toBe(true);
    expect(outcome.code).toBe(RESULT.SERVER_BUSY);
    expect(outcome.queued).toBe(true);
  });

  it('un fallo que no es de cuota no cambia el resultado normal', async () => {
    const rejection = Object.assign(new Error('denied'), { code: 'permission-denied' });
    deps({ createLog: async (log) => ({ id: log.id, promise: Promise.reject(rejection) }) });
    const outcome = await registrarAsistencia({ code: 'HEPA-101', action: 'ENTRADA', origin: 'manual' });
    expect(outcome.code).toBe(RESULT.CREATED);
  });

  it('la espera a la confirmación es corta', () => {
    expect(SERVER_CONFIRM_WAIT_MS).toBeLessThanOrEqual(3000);
  });
});

/* ------------------------- A-006 / A-028 (lotes) ------------------------- */

describe('A-006 · índice en lotes de 400', () => {
  it('divide la lista en lotes del tamaño aprobado', () => {
    const items = Array.from({ length: 950 }, (_, index) => index);
    const groups = chunk(items, INDEX_REBUILD_BATCH);
    expect(groups).toHaveLength(3);
    expect(groups[0]).toHaveLength(400);
    expect(groups[2]).toHaveLength(150);
    expect(groups.flat()).toHaveLength(950);
  });

  it('un tamaño de lote inválido cae al valor por defecto', () => {
    expect(chunk([1, 2, 3], 0)).toEqual([[1, 2, 3]]);
  });

  it('la entrada del índice solo lleva código, nombre corto y estado', () => {
    const entry = toIndexEntry({ code: 'hepa-101', name: 'Ana Lucía Ramírez', role: 'Almacén', active: true });
    expect(entry).toEqual({ code: 'HEPA-101', name: entry.name, active: true });
    expect(entry.name.startsWith('Ana')).toBe(true);
    expect(entry.name.length).toBeLessThan('Ana Lucía Ramírez'.length);
    expect(entry).not.toHaveProperty('role');
  });
});
