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

describe('probarCamara — prueba la MISMA cara por defecto del dispositivo', () => {
  /** navigator falso que recuerda los constraints pedidos. */
  function navConCaptura() {
    const pista = { readyState: 'live', stop: vi.fn() };
    const stream = { getVideoTracks: () => [pista], getTracks: () => [pista] };
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    return { nav: { mediaDevices: { getUserMedia } }, getUserMedia };
  }

  it('en teléfono pide la TRASERA (environment)', async () => {
    const { nav, getUserMedia } = navConCaptura();
    const ua = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36';
    const resultado = await probarCamara({ nav, hints: { userAgent: ua, screenWidth: 412 } });
    expect(resultado.facingMode).toBe('environment');
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: 'environment' } });
  });

  it('en PC pide la FRONTAL (user)', async () => {
    const { nav, getUserMedia } = navConCaptura();
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
    const resultado = await probarCamara({ nav, hints: { userAgent: ua, screenWidth: 1920 } });
    expect(resultado.facingMode).toBe('user');
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: 'user' } });
  });

  it('en tablet pide la FRONTAL (user) por defecto', async () => {
    const { nav } = navConCaptura();
    const ua = 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)';
    const resultado = await probarCamara({ nav, hints: { userAgent: ua, screenWidth: 1024 } });
    expect(resultado.facingMode).toBe('user');
  });

  it('también informa la cara cuando falla (para «Detalles técnicos»)', async () => {
    const nav = navFalso({
      getUserMedia: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'NotAllowedError' })),
    });
    const ua = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36';
    const resultado = await probarCamara({ nav, hints: { userAgent: ua, screenWidth: 412 } });
    expect(resultado).toMatchObject({ ok: false, errorName: 'NotAllowedError', facingMode: 'environment' });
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

  it('los errores que antes caían en el mensaje genérico tienen su texto', () => {
    expect(describirPruebaCamara({ ok: false, errorName: 'AbortError' }).detalle).toMatch(/tardó demasiado/);
    expect(describirPruebaCamara({ ok: false, errorName: 'SecurityError' }).detalle).toMatch(/bloqueó la cámara por seguridad/);
    expect(describirPruebaCamara({ ok: false, errorName: 'TimeoutError' }).detalle).toMatch(/no respondió a tiempo/);
    expect(describirPruebaCamara({ ok: false, errorName: 'TrackStartError' }).detalle).toMatch(/El sistema cerró o liberó/);
    ['AbortError', 'SecurityError', 'TimeoutError', 'TrackStartError'].forEach((nombre) => {
      expect(describirPruebaCamara({ ok: false, errorName: nombre }).detalle)
        .not.toMatch(/No se pudo abrir la cámara\. Usa/);
    });
  });

  it('añade el título corto del motivo delante del consejo', () => {
    expect(describirPruebaCamara({ ok: false, errorName: 'NotAllowedError' }).detalle)
      .toMatch(/^Falta el permiso de cámara\. /);
    expect(describirPruebaCamara({ ok: false, errorName: 'NotFoundError' }).detalle)
      .toMatch(/^No se encontró ninguna cámara\. /);
  });

  it('sin contexto seguro y sin nombre lo dice (no el mensaje genérico)', () => {
    const texto = describirPruebaCamara({ ok: false, errorName: '', secure: false });
    expect(texto.detalle).toMatch(/conexión segura \(HTTPS\)/);
    expect(texto.errorName).toBe('(sin nombre)');
  });

  it('conserva el error.name exacto para «Detalles técnicos»', () => {
    expect(describirPruebaCamara({ ok: false, errorName: 'NotReadableError' }).errorName).toBe('NotReadableError');
    expect(describirPruebaCamara({ ok: false }).errorName).toBe('(sin nombre)');
    expect(describirPruebaCamara({ ok: true }).errorName).toBe('');
  });
});
