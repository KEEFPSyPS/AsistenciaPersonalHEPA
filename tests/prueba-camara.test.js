/**
 * «Probar cámara» (1.0.1): abre la cámara solo para comprobar, cierra la pista
 * siempre y describe el resultado con el `error.name` exacto.
 */
import { describe, expect, it, vi } from 'vitest';
import { describirPruebaCamara, probarCamara } from '../js/pwa/pruebaCamara.js';

/** navigator falso con mediaDevices controlado. */
function navFalso({ getUserMedia }) {
  return { mediaDevices: { getUserMedia } };
}

describe('probarCamara', () => {
  it('cámara que funciona: devuelve ok y CIERRA la pista', async () => {
    const stop = vi.fn();
    const pista = { readyState: 'live', stop };
    const stream = { getVideoTracks: () => [pista], getTracks: () => [pista] };
    const nav = navFalso({ getUserMedia: vi.fn().mockResolvedValue(stream) });
    const resultado = await probarCamara({ nav });
    expect(resultado.ok).toBe(true);
    expect(resultado.devolvioVideo).toBe(true);
    expect(stop).toHaveBeenCalled();
  });

  it('permiso denegado: error.name exacto y sin stream', async () => {
    const nav = navFalso({ getUserMedia: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'NotAllowedError' })) });
    const resultado = await probarCamara({ nav });
    expect(resultado).toMatchObject({ ok: false, errorName: 'NotAllowedError' });
  });

  it('sin cámara: NotFoundError', async () => {
    const nav = navFalso({ getUserMedia: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'NotFoundError' })) });
    const resultado = await probarCamara({ nav });
    expect(resultado.ok).toBe(false);
    expect(resultado.errorName).toBe('NotFoundError');
  });

  it('si la cámara no responde a tiempo: TimeoutError', async () => {
    const nav = navFalso({ getUserMedia: () => new Promise(() => {}) });
    const resultado = await probarCamara({ nav, timeoutMs: 10 });
    expect(resultado.ok).toBe(false);
    expect(resultado.errorName).toBe('TimeoutError');
  });

  it('navegador sin getUserMedia: Unsupported', async () => {
    const resultado = await probarCamara({ nav: {} });
    expect(resultado.errorName).toBe('Unsupported');
  });
});

describe('describirPruebaCamara', () => {
  it('éxito: dice que funciona y que no se guardó nada', () => {
    const texto = describirPruebaCamara({ ok: true, devolvioVideo: true });
    expect(texto.exito).toBe(true);
    expect(texto.titulo).toBe('La cámara funciona');
    expect(texto.detalle).toContain('no se guardó nada');
  });

  it('cada error tiene su explicación accionable', () => {
    expect(describirPruebaCamara({ ok: false, errorName: 'NotAllowedError' }).detalle).toMatch(/Permiso de cámara denegado/);
    expect(describirPruebaCamara({ ok: false, errorName: 'NotFoundError' }).detalle).toMatch(/No se detectó ninguna cámara/);
    expect(describirPruebaCamara({ ok: false, errorName: 'NotReadableError' }).detalle).toMatch(/El sistema cerró o liberó la cámara/);
    expect(describirPruebaCamara({ ok: false, errorName: 'OverconstrainedError' }).detalle).toMatch(/configuración/);
    expect(describirPruebaCamara({ ok: false, errorName: 'Raro' }).detalle).toMatch(/No se pudo abrir la cámara/);
  });

  it('conserva el error.name exacto para «Detalles técnicos»', () => {
    expect(describirPruebaCamara({ ok: false, errorName: 'NotReadableError' }).errorName).toBe('NotReadableError');
    expect(describirPruebaCamara({ ok: false }).errorName).toBe('(sin nombre)');
  });
});
