/**
 * Pruebas de la lógica de asistencia: anti-duplicado, bloqueo por intentos
 * y validación de persona inactiva.
 *
 * Se inyectan dependencias falsas (repositorio y reloj) para no tocar red
 * ni emulador: la prueba es determinista y rápida.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  RESULT,
  __reset,
  __setDependencies,
  failedAttemptsCount,
  isDuplicate,
  lockoutRemainingSeconds,
  registrarAsistencia,
  validarCodigo,
} from '../js/asistencia.js';
import { MANUAL_ENTRY } from '../js/config.js';
import { state } from '../js/state.js';
import { clearLedger, readLedger } from '../js/offline/ledger.js';
import { clearLocalIndex, writeLocalIndex } from '../js/offline/kioskIndex.js';
import { resetCounters } from '../js/offline/counters.js';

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
}

/** Personas ficticias usadas en las pruebas. */
const ANA = { id: 'HEPA-101', code: 'HEPA-101', name: 'Ana Lucía Ramírez', role: 'Almacén', active: true };
const OTRA = { id: 'HEPA-102', code: 'HEPA-102', name: 'Bruno Estrada', role: 'Mecánico', active: true };
const JORGE = { id: 'HEPA-110', code: 'HEPA-110', name: 'Jorge Peña', role: 'Practicante', active: false };

/** Reloj controlado por la prueba. */
let clock = 0;
let created = [];

function setupDeps(overrides = {}) {
  clock = 1_700_000_000_000;
  created = [];
  __setDependencies({
    now: () => clock,
    isOnline: () => true,
    getPersonByCode: async (code) => {
      if (code === ANA.code) return ANA;
      if (code === OTRA.code) return OTRA;
      if (code === JORGE.code) return JORGE;
      return null;
    },
    createLog: async (log) => {
      created.push(log);
      // Contrato de la Fase 3: devuelve el id y la promesa del servidor.
      return { id: log.id, promise: Promise.resolve() };
    },
    findInIndex: () => null,
    hasLocalIndex: () => false,
    ...overrides,
  });
}

beforeEach(() => {
  installLocalStorageStub();
  resetCounters();
  clearLedger();
  clearLocalIndex();
  state.logs = [];
  setupDeps();
});

afterEach(() => {
  __reset();
  state.logs = [];
});


/* ------------------------------ Anti-duplicado ------------------------------ */

describe('anti-duplicado', () => {
  it('bloquea el mismo check de la misma persona dentro de la ventana', async () => {
    const first = await registrarAsistencia({ code: ANA.code, action: 'ENTRADA', origin: 'manual' });
    expect(first.ok).toBe(true);
    expect(first.code).toBe(RESULT.CREATED);
    expect(created).toHaveLength(1);

    clock += 1000;
    const second = await registrarAsistencia({ code: ANA.code, action: 'ENTRADA', origin: 'manual' });
    expect(second.ok).toBe(false);
    expect(second.code).toBe(RESULT.DUPLICATE);
    expect(created).toHaveLength(1);
  });

  it('permite la misma persona con otra acción', async () => {
    await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    clock += 1000;
    const salida = await registrarAsistencia({ code: ANA.code, action: 'SALIDA' });
    expect(salida.ok).toBe(true);
    expect(created).toHaveLength(2);
  });

  it('permite el mismo check de otra persona', async () => {
    await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    clock += 1000;
    const otra = await registrarAsistencia({ code: OTRA.code, action: 'ENTRADA' });
    expect(otra.ok).toBe(true);
    expect(created).toHaveLength(2);
  });

  it('vuelve a permitir el check después de la ventana configurada', async () => {
    await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    clock += MANUAL_ENTRY.duplicateWindowSeconds * 1000 + 1000;
    const later = await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    expect(later.ok).toBe(true);
    expect(created).toHaveLength(2);
  });

  it('usa una ventana de 60 segundos configurada en config.js', () => {
    expect(MANUAL_ENTRY.duplicateWindowSeconds).toBe(60);
  });

  it('detecta duplicados que ya vienen de la lista de Firestore', () => {
    state.logs = [{ id: 'x', personId: ANA.id, action: 'ENTRADA', clientTs: clock - 5000 }];
    expect(isDuplicate(ANA.id, 'ENTRADA', clock)).toBe(true);
    expect(isDuplicate(ANA.id, 'SALIDA', clock)).toBe(false);
  });
});


/* --------------------------------- Bloqueo --------------------------------- */

describe('bloqueo por intentos fallidos', () => {
  it('no bloquea antes del máximo de intentos', async () => {
    for (let attempt = 1; attempt < MANUAL_ENTRY.maxFailedAttempts; attempt += 1) {
      const outcome = await validarCodigo('HEPA-999');
      expect(outcome.code).toBe(RESULT.NOT_FOUND);
      expect(lockoutRemainingSeconds()).toBe(0);
    }
    expect(failedAttemptsCount()).toBe(MANUAL_ENTRY.maxFailedAttempts - 1);
  });

  it('bloquea al alcanzar el máximo y devuelve el tiempo de espera', async () => {
    let outcome = null;
    for (let attempt = 0; attempt < MANUAL_ENTRY.maxFailedAttempts; attempt += 1) {
      outcome = await validarCodigo('HEPA-999');
    }
    expect(outcome.code).toBe(RESULT.LOCKED);
    expect(outcome.seconds).toBe(MANUAL_ENTRY.lockoutSeconds);
    expect(lockoutRemainingSeconds()).toBe(MANUAL_ENTRY.lockoutSeconds);
  });

  it('rechaza códigos válidos mientras dura el bloqueo', async () => {
    for (let attempt = 0; attempt < MANUAL_ENTRY.maxFailedAttempts; attempt += 1) {
      await validarCodigo('HEPA-999');
    }
    const blocked = await validarCodigo(ANA.code);
    expect(blocked.ok).toBe(false);
    expect(blocked.code).toBe(RESULT.LOCKED);

    const blockedRegister = await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    expect(blockedRegister.code).toBe(RESULT.LOCKED);
    expect(created).toHaveLength(0);
  });

  it('libera el bloqueo al terminar el tiempo', async () => {
    for (let attempt = 0; attempt < MANUAL_ENTRY.maxFailedAttempts; attempt += 1) {
      await validarCodigo('HEPA-999');
    }
    clock += MANUAL_ENTRY.lockoutSeconds * 1000 + 1000;
    expect(lockoutRemainingSeconds()).toBe(0);
    const outcome = await validarCodigo(ANA.code);
    expect(outcome.ok).toBe(true);
  });

  it('se reinicia el contador tras un registro correcto', async () => {
    await validarCodigo('HEPA-999');
    await validarCodigo('HEPA-999');
    expect(failedAttemptsCount()).toBe(2);

    await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    expect(failedAttemptsCount()).toBe(0);
  });
});

/* ---------------------------- Persona inactiva ---------------------------- */

describe('persona inactiva', () => {
  it('rechaza el código de una persona inactiva', async () => {
    const outcome = await validarCodigo(JORGE.code);
    expect(outcome.ok).toBe(false);
    expect(outcome.code).toBe(RESULT.INACTIVE);
    expect(outcome.person.code).toBe(JORGE.code);
  });

  it('no registra asistencia de una persona inactiva', async () => {
    const outcome = await registrarAsistencia({ code: JORGE.code, action: 'ENTRADA' });
    expect(outcome.code).toBe(RESULT.INACTIVE);
    expect(created).toHaveLength(0);
  });

  it('un intento de persona inactiva no cuenta como intento fallido', async () => {
    await validarCodigo(JORGE.code);
    expect(failedAttemptsCount()).toBe(0);
    expect(lockoutRemainingSeconds()).toBe(0);
  });

  it('trata `active` ausente como persona activa', async () => {
    __setDependencies({
      now: () => clock,
      getPersonByCode: async () => ({ id: 'HEPA-200', code: 'HEPA-200', name: 'Sin campo', role: '' }),
      createLog: async (log) => {
        created.push(log);
        return 'log-x';
      },
    });
    const outcome = await registrarAsistencia({ code: 'HEPA-200', action: 'ENTRADA' });
    expect(outcome.ok).toBe(true);
  });
});


/* ----------------------------- Validaciones ----------------------------- */

describe('validaciones de entrada', () => {
  it('rechaza código vacío', async () => {
    expect((await validarCodigo('')).code).toBe(RESULT.EMPTY_CODE);
    expect((await registrarAsistencia({ code: '', action: 'ENTRADA' })).code).toBe(RESULT.EMPTY_CODE);
  });

  it('rechaza código con barra', async () => {
    expect((await validarCodigo('HEPA/101')).code).toBe(RESULT.INVALID_CODE);
  });

  it('rechaza acción no elegida', async () => {
    const outcome = await registrarAsistencia({ code: ANA.code, action: null });
    expect(outcome.code).toBe(RESULT.INVALID_ACTION);
  });

  it('normaliza el código antes de buscar', async () => {
    const outcome = await registrarAsistencia({ code: '  hepa-101 ', action: 'ENTRADA' });
    expect(outcome.ok).toBe(true);
    expect(created[0].personId).toBe('HEPA-101');
  });

  it('guarda el origen manual', async () => {
    await registrarAsistencia({ code: ANA.code, action: 'ENTRADA', origin: 'manual' });
    expect(created[0].origin).toBe('manual');
  });

  it('guarda el origen qr por defecto', async () => {
    await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    expect(created[0].origin).toBe('qr');
  });

  it('registra clientTs y dayKey del evento', async () => {
    await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    expect(created[0].clientTs).toBe(clock);
    expect(created[0].dayKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('informa fallo de guardado sin romper el flujo', async () => {
    __setDependencies({
      now: () => clock,
      getPersonByCode: async () => ANA,
      createLog: async () => {
        throw new Error('sin red');
      },
    });
    const outcome = await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    expect(outcome.ok).toBe(false);
    expect(outcome.code).toBe(RESULT.SAVE_FAILED);
  });

  it('reutiliza la persona ya validada en la confirmación', async () => {
    const outcome = await registrarAsistencia({ action: 'ENTRADA', origin: 'manual', person: ANA });
    expect(outcome.ok).toBe(true);
    expect(created[0].personId).toBe(ANA.id);
  });
});

/* ------------------------------ Offline (Fase 3) ------------------------------ */

describe('registro sin conexión', () => {
  /** Índice local con dos personas para validar sin red. */
  function indexConPersonas() {
    writeLocalIndex({
      updatedAt: 1,
      people: [
        { code: ANA.code, name: 'Ana R.', active: true },
        { code: JORGE.code, name: 'Jorge P.', active: false },
      ],
    });
  }

  function depsOffline(mas = {}) {
    return {
      now: () => clock,
      isOnline: () => false,
      getPersonByCode: async () => ANA,
      createLog: async (log) => {
        created.push(log);
        return { id: log.id, promise: Promise.resolve() };
      },
      ...mas,
    };
  }

  it('valida un código con el índice local cuando no hay red', async () => {
    indexConPersonas();
    __setDependencies(depsOffline({
      getPersonByCode: async () => {
        throw new Error('no debería llamarse sin red');
      },
    }));
    const outcome = await validarCodigo(ANA.code);
    expect(outcome.ok).toBe(true);
    expect(outcome.source).toBe('index');
  });

  it('registra sin red y confirma al usuario con QUEUED', async () => {
    indexConPersonas();
    __setDependencies(depsOffline());
    const outcome = await registrarAsistencia({ code: ANA.code, action: 'ENTRADA', origin: 'manual' });
    expect(outcome.ok).toBe(true);
    expect(outcome.code).toBe(RESULT.QUEUED);
    expect(outcome.queued).toBe(true);
    expect(created).toHaveLength(1);
    expect(created[0].clientTs).toBe(clock);
    expect(created[0].id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('sin red y sin índice avisa que no está configurado', async () => {
    __setDependencies(depsOffline({ hasLocalIndex: () => false, findInIndex: () => null }));
    const outcome = await validarCodigo(ANA.code);
    expect(outcome.code).toBe(RESULT.NOT_CONFIGURED);
  });

  it('sin red, con índice y código desconocido: no inventa el registro', async () => {
    indexConPersonas();
    __setDependencies(depsOffline({ hasLocalIndex: () => true, findInIndex: () => null }));
    const outcome = await registrarAsistencia({ code: 'HEPA-999', action: 'ENTRADA' });
    expect(outcome.ok).toBe(false);
    expect(outcome.code).toBe(RESULT.OFFLINE_UNKNOWN);
    expect(created).toHaveLength(0);
  });

  it('rechaza a una persona inactiva usando el índice local', async () => {
    indexConPersonas();
    __setDependencies(depsOffline());
    const outcome = await registrarAsistencia({ code: JORGE.code, action: 'ENTRADA' });
    expect(outcome.code).toBe(RESULT.INACTIVE);
    expect(created).toHaveLength(0);
  });

  it('el anti-duplicado funciona sin red', async () => {
    indexConPersonas();
    __setDependencies(depsOffline());
    const first = await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    expect(first.ok).toBe(true);
    clock += 2000;
    const second = await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    expect(second.code).toBe(RESULT.DUPLICATE);
    expect(created).toHaveLength(1);
  });

  it('el anti-duplicado sobrevive a una recarga (F5) sin red', async () => {
    indexConPersonas();
    const deps = depsOffline();
    __setDependencies(deps);
    await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    // Simula F5: se reinstalan las dependencias pero localStorage persiste.
    __setDependencies(deps);
    clock += 2000;
    const afterReload = await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    expect(afterReload.code).toBe(RESULT.DUPLICATE);
  });

  it('anota el envío en el registro local como pendiente', async () => {
    indexConPersonas();
    __setDependencies(depsOffline({ createLog: async (log) => ({ id: log.id, promise: new Promise(() => {}) }) }));
    const outcome = await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    const entries = readLedger();

/* ----------------------- Confirmación y rechazo del servidor ----------------------- */

describe('confirmación y rechazo del servidor', () => {
  function depsConPromesa(writePromise) {
    return {
      now: () => clock,
      isOnline: () => true,
      getPersonByCode: async () => ANA,
      createLog: async (log) => ({ id: log.id, promise: writePromise }),
    };
  }

  it('marca el envío como sincronizado cuando el servidor confirma', async () => {
    let resolveWrite;
    const writePromise = new Promise((resolve) => {
      resolveWrite = resolve;
    });
    __setDependencies(depsConPromesa(writePromise));
    const outcome = await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    expect(outcome.code).toBe(RESULT.CREATED);
    resolveWrite();
    await writePromise;
    await Promise.resolve();
    const entry = readLedger().find((item) => item.id === outcome.logId);
    expect(entry.state).toBe('synced');
  });

  it('marca el envío como rechazado con el código de error del servidor', async () => {
    let rejectWrite;
    const writePromise = new Promise((resolve, reject) => {
      rejectWrite = reject;
    });
    __setDependencies(depsConPromesa(writePromise));
    const outcome = await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    // El usuario NO se queda esperando: recibe su confirmación.
    expect(outcome.ok).toBe(true);
    rejectWrite(Object.assign(new Error('denegado'), { code: 'permission-denied' }));
    await writePromise.catch(() => {});
    await Promise.resolve();
    const entry = readLedger().find((item) => item.id === outcome.logId);
    expect(entry.state).toBe('rejected');
    expect(entry.errorCode).toBe('permission-denied');
  });

  it('un rechazo queda visible y no se borra al registrar otro check', async () => {
    let rejectWrite;
    const writePromise = new Promise((resolve, reject) => {
      rejectWrite = reject;
    });
    __setDependencies(depsConPromesa(writePromise));
    const first = await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    rejectWrite(Object.assign(new Error('denegado'), { code: 'permission-denied' }));
    await writePromise.catch(() => {});

    setupDeps();
    clock += 1000;
    await registrarAsistencia({ code: ANA.code, action: 'SALIDA' });

    const rejected = readLedger().filter((item) => item.state === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0].id).toBe(first.logId);
  });

  it('cada check usa un UUID distinto (dos escaneos = dos registros)', async () => {
    setupDeps();
    await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    clock += 1000;
    await registrarAsistencia({ code: ANA.code, action: 'SALIDA' });
    expect(created[0].id).not.toBe(created[1].id);
  });

  it('guardar de inmediato nunca bloquea la interfaz (no espera al servidor)', async () => {
    let resolved = false;
    const neverResolves = new Promise(() => {});
    __setDependencies({
      now: () => clock,
      isOnline: () => true,
      getPersonByCode: async () => ANA,
      createLog: async (log) => {
        resolved = true;
        return { id: log.id, promise: neverResolves };
      },
    });
    const outcome = await registrarAsistencia({ code: ANA.code, action: 'ENTRADA' });
    expect(resolved).toBe(true);
    expect(outcome.ok).toBe(true); // No se quedó esperando la promesa del servidor.
  });
});

    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe(outcome.logId);
    expect(entries[0].state).toBe('pending');
  });
});

