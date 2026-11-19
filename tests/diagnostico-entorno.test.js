/**
 * Diagnóstico del entorno: permiso, cámaras, Web Locks, versión de Chrome y
 * el texto copiable de «Detalles técnicos».
 *
 * Lo que se comprueba aquí es lo que decide el mensaje que ve el usuario en un
 * teléfono: si el permiso está denegado, si no hay cámaras, si la app corre
 * como PWA instalada y si otra pestaña tiene el candado.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  camaraPermiso,
  camarasDisponibles,
  contextoSeguro,
  estadoBloqueoPestana,
  recolectarDiagnostico,
  textoDetallesTecnicos,
  versionDeChrome,
} from '../js/utils/diagnosticoEntorno.js';

const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.7444.175 Mobile Safari/537.36';

describe('camaraPermiso', () => {
  it('devuelve granted, denied o prompt tal cual', async () => {
    for (const estado of ['granted', 'denied', 'prompt']) {
      const nav = { permissions: { query: vi.fn().mockResolvedValue({ state: estado }) } };
      await expect(camaraPermiso({ nav })).resolves.toBe(estado);
    }
  });

  it('sin Permissions API significa no consultable (no se inventa un estado)', async () => {
    await expect(camaraPermiso({ nav: {} })).resolves.toBe('no-soportado');
  });

  it('Chrome de escritorio lanza al pedir camera: no soportado', async () => {
    const nav = { permissions: { query: vi.fn().mockRejectedValue(new TypeError('unsupported')) } };
    await expect(camaraPermiso({ nav })).resolves.toBe('no-soportado');
  });
});

describe('camarasDisponibles', () => {
  it('cuenta solo videoinput y cuántas tienen etiqueta', async () => {
    const nav = {
      mediaDevices: {
        enumerateDevices: vi.fn().mockResolvedValue([
          { kind: 'videoinput', label: 'camera2 0, facing back' },
          { kind: 'videoinput', label: '' },
          { kind: 'audioinput', label: 'Micrófono' },
        ]),
      },
    };
    await expect(camarasDisponibles({ nav })).resolves.toEqual({ total: 2, conEtiqueta: 1 });
  });

  it('sin permiso, un teléfono puede devolver 0 cámaras', async () => {
    const nav = { mediaDevices: { enumerateDevices: vi.fn().mockResolvedValue([]) } };
    await expect(camarasDisponibles({ nav })).resolves.toEqual({ total: 0, conEtiqueta: 0 });
  });

  it('si enumerateDevices falla se informa el error, sin lanzar', async () => {
    const nav = { mediaDevices: { enumerateDevices: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'SecurityError' })) } };
    await expect(camarasDisponibles({ nav })).resolves.toEqual({ error: 'SecurityError' });
  });
});

describe('estadoBloqueoPestana', () => {
  it('activo en esta app cuando el candado está tomado y no hay cola', async () => {
    const nav = { locks: { query: vi.fn().mockResolvedValue({ held: [{ name: 'hepa-kiosco' }], pending: [] }) } };
    await expect(estadoBloqueoPestana({ nav })).resolves.toBe('activo-en-esta');
  });

  it('tomado por otra cuando el candado no es de esta pestaña', async () => {
    const nav = { locks: { query: vi.fn().mockResolvedValue({ held: [{ name: 'otro' }], pending: [] }) } };
    await expect(estadoBloqueoPestana({ nav })).resolves.toBe('tomado-por-otra');
  });

  it('libre y no-soportado', async () => {
    const libre = { locks: { query: vi.fn().mockResolvedValue({ held: [] }) } };
    await expect(estadoBloqueoPestana({ nav: libre })).resolves.toBe('libre');
    await expect(estadoBloqueoPestana({ nav: {} })).resolves.toBe('no-soportado');
  });
});

describe('versionDeChrome y contexto seguro', () => {
  it('lee solo el número de versión del User-Agent', () => {
    expect(versionDeChrome(UA_ANDROID)).toBe('142.0.7444.175');
    expect(versionDeChrome('Mozilla/5.0 (iPhone) Safari')).toBe('');
  });

  it('el contexto seguro es solo defensa (HTTPS ya está garantizado)', () => {
    expect(contextoSeguro({ win: { isSecureContext: true } })).toBe(true);
    expect(contextoSeguro({ win: { isSecureContext: false } })).toBe(false);
  });
});

describe('recolectarDiagnostico y Detalles técnicos', () => {
  const nav = {
    userAgent: UA_ANDROID,
    permissions: { query: vi.fn().mockResolvedValue({ state: 'denied' }) },
    mediaDevices: { enumerateDevices: vi.fn().mockResolvedValue([{ kind: 'videoinput', label: '' }]) },
    locks: { query: vi.fn().mockResolvedValue({ held: [{ name: 'hepa-kiosco' }], pending: [] }) },
  };
  const storage = { getItem: vi.fn().mockReturnValue('device-id-viejo') };
  const win = { isSecureContext: true, matchMedia: () => ({ matches: true }) };

  it('reúne los datos sin exponer el deviceId de la cámara', async () => {
    const diag = await recolectarDiagnostico({ nav, win, storage, appVersion: '1.0.1 · a1b2c3d · 2026-11-18' });
    expect(diag).toMatchObject({
      permiso: 'denied',
      bloqueo: 'activo-en-esta',
      isSecureContext: true,
      pwaInstalada: true,
      preferenciaGuardada: true,
      chrome: '142.0.7444.175',
    });
    expect(JSON.stringify(diag)).not.toContain('device-id-viejo');
  });

  it('el texto copiable lleva todos los campos pedidos y ningún dato personal', async () => {
    const diag = await recolectarDiagnostico({ nav, win, storage, appVersion: '1.0.1 · a1b2c3d · 2026-11-18' });
    const texto = textoDetallesTecnicos(diag, {
      errorName: 'NotAllowedError',
      cspViolations: [{ directiva: 'connect-src', uri: 'https://example.net' }],
    });
    expect(texto).toContain('Contexto seguro (HTTPS): sí');
    expect(texto).toContain('Permiso de cámara: denegado');
    expect(texto).toContain('Cámaras detectadas: 1 (con nombre: 0)');
    expect(texto).toContain('Pestaña activa (Web Locks): activo en esta pestaña/app');
    expect(texto).toContain('Chrome: 142.0.7444.175');
    expect(texto).toContain('error.name: NotAllowedError');
    expect(texto).toContain('connect-src → https://example.net');
    expect(texto).not.toContain('Pixel');
    expect(texto).not.toContain('device-id-viejo');
  });

  it('sin datos no rompe: muestra guiones en vez de lanzar', async () => {
    const sinAlmacen = { getItem: () => { throw new Error('sin almacenamiento'); } };
    const diag = await recolectarDiagnostico({ nav: {}, win: {}, storage: sinAlmacen });
    const texto = textoDetallesTecnicos(diag);
    expect(texto).toContain('error.name: —');
    expect(texto).toContain('Cámaras detectadas: no consultable');
  });
});
