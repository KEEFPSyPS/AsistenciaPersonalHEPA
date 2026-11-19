/**
 * 1.0.1 · Hora confiable en la ÚNICA ruta de escritura.
 *
 * Lo importante: con el reloj desfasado más de 2 minutos NO se escribe ni se
 * encola nada (ni `createLog` ni la cola local), y con la hora sin verificar se
 * registra pero la marca queda SOLO en la cola local (el documento no cambia).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { __reset, __setDependencies, registrarAsistencia } from '../js/asistencia.js';
import { createClock } from '../js/offline/timeSync.js';
import { readLedger } from '../js/offline/ledger.js';

/** Doble de localStorage en memoria (mismo patrón que `asistencia.test.js`). */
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

const PERSONA = { id: 'HEPA-101', code: 'HEPA-101', name: 'Ana López', role: 'Ventas', active: true };
const BASE = 1_800_000_000_000;

/** Prepara dependencias con el reloj indicado. */
function preparar({ bloqueado = null, estado = null } = {}) {
  const createLog = vi.fn().mockResolvedValue('log-id');
  const clockStatus = vi.fn().mockReturnValue(bloqueado ?? estado ?? { state: 'ok', blocked: false, offsetMs: 0, message: '' });
  __setDependencies({
    getPersonByCode: vi.fn().mockResolvedValue(PERSONA),
    createLog,
    now: () => BASE,
    isOnline: () => true,
    clockStatus,
  });
  return { createLog, clockStatus };
}

beforeEach(() => {
  installLocalStorageStub();
  __reset();
  localStorage.clear();
});

describe('registrarAsistencia con el reloj desfasado', () => {
  it('con 2 h de desfase NO escribe ni encola nada', async () => {
    const relojBloqueado = createClock({ tokenProvider: () => Promise.resolve(BASE - 2 * 60 * 60 * 1000), now: () => BASE, mono: () => 0, save: () => {}, load: () => null });
    const estado = await relojBloqueado.check();
    expect(estado.blocked).toBe(true);
    const { createLog } = preparar({ bloqueado: estado });

    const resultado = await registrarAsistencia({ code: 'HEPA-101', action: 'ENTRADA', origin: 'qr' });

    expect(resultado.ok).toBe(false);
    expect(resultado.code).toBe('clock-blocked');
    expect(createLog).not.toHaveBeenCalled();
    expect(readLedger()).toEqual([]);
  });

  it('con 3 min de desfase tampoco escribe', async () => {
    preparar({ bloqueado: { state: 'blocked', blocked: true, offsetMs: -3 * 60 * 1000, message: 'x' } });
    const resultado = await registrarAsistencia({ person: PERSONA, action: 'COMIDA_SALIDA', origin: 'manual' });
    expect(resultado.code).toBe('clock-blocked');
    expect(readLedger()).toEqual([]);
  });
});

describe('registrarAsistencia con la hora sin verificar', () => {
  it('registra y marca la cola local, sin cambiar el documento', async () => {
    const { createLog } = preparar({ estado: { state: 'unverified', blocked: false, offsetMs: null, message: '' } });
    const resultado = await registrarAsistencia({ person: PERSONA, action: 'ENTRADA', origin: 'qr' });
    expect(resultado.ok).toBe(true);
    // El documento enviado conserva EXACTAMENTE los campos de siempre.
    const documento = createLog.mock.calls[0][0];
    expect(Object.keys(documento).sort()).toEqual([
      'action', 'clientTs', 'dayKey', 'deviceId', 'id', 'origin', 'personId', 'personName',
      'personRole', 'syncStatus', 'tz',
    ]);
    // La marca vive solo en la cola de este dispositivo.
    expect(readLedger()[0].clockUnverified).toBe(true);
  });

  it('con la hora confirmada la cola no lleva la marca', async () => {
    preparar({ estado: { state: 'ok', blocked: false, offsetMs: 1000, message: '' } });
    await registrarAsistencia({ person: PERSONA, action: 'SALIDA', origin: 'qr' });
    expect(readLedger()[0].clockUnverified).toBe(false);
  });
});
