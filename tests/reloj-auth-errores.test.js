/**
 * Errores de AUTENTICACIÓN al medir la hora (1.0.1).
 *
 * Red (`auth/network-request-failed`) → «desconocido»: permite registrar y
 * marca solo localmente. Autorización (`auth/user-disabled`,
 * `auth/user-token-expired`, `auth/user-not-found`,
 * `auth/invalid-user-token`) → BLOQUEA con «Este dispositivo ya no está
 * autorizado. Contacta al administrador.», conserva la cola y se ve en el
 * diagnóstico.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOCK_STATE,
  CODIGO_NO_AUTORIZADO,
  CODIGOS_NO_AUTORIZADO,
  clasificarErrorAuth,
  createClock,
} from '../js/offline/timeSync.js';
import * as guard from '../js/offline/clockGuard.js';

const BASE = 1_800_000_000_000;

/** Medidor con un proveedor que falla con el código indicado. */
function medidorConFallo(codigo) {
  return createClock({
    tokenProvider: () => Promise.reject(Object.assign(new Error('fallo'), { code: codigo })),
    offline: () => false,
    now: () => BASE,
    mono: () => 1_000,
    save: () => {},
    load: () => null,
  });
}

beforeEach(() => {
  globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {}, key: () => null, length: 0 };
});

describe('clasificarErrorAuth', () => {
  it('reconoce los códigos de «dispositivo no autorizado»', () => {
    CODIGOS_NO_AUTORIZADO.forEach((codigo) => {
      const resultado = clasificarErrorAuth({ code: codigo });
      expect(resultado.tipo, codigo).toBe('no-autorizado');
      expect(resultado.mensaje).toBe('Este dispositivo ya no está autorizado. Contacta al administrador.');
    });
  });

  it('un fallo de red NO es un fallo de autorización', () => {
    expect(clasificarErrorAuth({ code: 'auth/network-request-failed' }).tipo).toBe('red');
    expect(clasificarErrorAuth({ code: 'auth/timeout' }).tipo).toBe('red');
  });

  it('un error desconocido no se interpreta como bloqueo', () => {
    expect(clasificarErrorAuth({ code: 'algo-raro' }).tipo).toBe('desconocido');
    expect(clasificarErrorAuth(undefined).tipo).toBe('desconocido');
  });
});

describe('medición con errores de Auth', () => {
  it('red: queda «sin verificar» (permite registrar y marca local)', async () => {
    const estado = await medidorConFallo('auth/network-request-failed').check();
    expect(estado.state).toBe(CLOCK_STATE.UNVERIFIED);
    expect(estado.blocked).toBe(false);
  });

  CODIGOS_NO_AUTORIZADO.forEach((codigo) => {
    it(`${codigo}: BLOQUEA con el aviso de dispositivo no autorizado`, async () => {
      const estado = await medidorConFallo(codigo).check();
      expect(estado.state).toBe(CLOCK_STATE.NO_AUTORIZADO);
      expect(estado.blocked).toBe(true);
      expect(estado.message).toContain('ya no está autorizado');
      expect(estado.authCode).toBe(codigo);
    });
  });

  it('el código interno del bloqueo es el de «no autorizado»', async () => {
    const error = Object.assign(new Error('x'), { code: CODIGO_NO_AUTORIZADO });
    expect(error.code).toBe('dispositivo-no-autorizado');
  });
});

describe('clockGuard no borra nada y conserva la cola', () => {
  it('con dispositivo no autorizado, el estado queda bloqueado', async () => {
    const removeItem = vi.fn();
    globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem, clear: vi.fn(), key: () => null, length: 0 };
    guard.configureClock({ getAuth: async () => ({ currentUser: { getIdTokenResult: () => Promise.reject(Object.assign(new Error('x'), { code: 'auth/user-disabled' })) } }) });
    const estado = await guard.measureNow();
    expect(estado.blocked).toBe(true);
    expect(estado.state).toBe(CLOCK_STATE.NO_AUTORIZADO);
    // No se borra NADA del almacenamiento local (la cola se conserva).
    expect(removeItem).not.toHaveBeenCalled();
    expect(globalThis.localStorage.clear).not.toHaveBeenCalled();
  });
});
