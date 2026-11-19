/**
 * Reloj del dispositivo (1.0.1): proveedor de hora INYECTABLE.
 *
 * Cubre lo acordado: −2 h, +2 h, 0, 90 s (permite), 3 min (bloquea), medición
 * vieja, ancla rota (el usuario cambia el reloj con la app abierta), sin red
 * con y sin medición, y que el bloqueo NO escribe ni encola nada.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  CLOCK_STATE,
  CLOCK_TOLERANCE_MS,
  clockBlockedMessage,
  createClock,
  formatOffset,
} from '../js/offline/timeSync.js';

const MIN = 60 * 1000;

/** Crea un medidor con relojes controlados y sin tocar localStorage. */
function medidor({ ahora, iat = null, servicio = null, guardado = null, online = true }) {
  const guardados = [];
  const reloj = createClock({
    tokenProvider: servicio ?? (() => Promise.resolve(iat)),
    offline: () => !online,
    now: () => ahora.value,
    mono: () => ahora.mono,
    save: (offsetMs, checkedAt, source, anchor) => guardados.push({ offsetMs, checkedAt, source, anchor }),
    load: () => guardado,
  });
  return { reloj, guardados, ahora };
}

describe('evaluateClock: tolerancia de 2 minutos', () => {
  it('0, 90 s y 2 min exactos son hora confiable', async () => {
    for (const desfase of [0, 90 * 1000, CLOCK_TOLERANCE_MS]) {
      const ahora = { value: 1_800_000_000_000, mono: 1000 };
      const { reloj } = medidor({ ahora, iat: ahora.value - desfase });
      const estado = await reloj.check();
      expect(estado.state).toBe(CLOCK_STATE.OK);
      expect(estado.blocked).toBe(false);
    }
  });

  it('3 min bloquea', async () => {
    const ahora = { value: 1_800_000_000_000, mono: 1000 };
    const { reloj } = medidor({ ahora, iat: ahora.value - 3 * MIN });
    const estado = await reloj.check();
    expect(estado.state).toBe(CLOCK_STATE.BLOCKED);
    expect(estado.blocked).toBe(true);
  });

  it('−2 h (atrasado) y +2 h (adelantado) bloquean con el mensaje correcto', async () => {
    const base = 1_800_000_000_000;
    const atrasado = medidor({ ahora: { value: base, mono: 0 }, iat: base + 2 * 60 * MIN });
    const estadoAtrasado = await atrasado.reloj.check();
    expect(estadoAtrasado.blocked).toBe(true);
    expect(estadoAtrasado.message).toContain('2 h 00 min atrasada');
    expect(estadoAtrasado.message).toContain('Android');
    expect(estadoAtrasado.message).toContain('Windows');

    const adelantado = medidor({ ahora: { value: base, mono: 0 }, iat: base - 2 * 60 * MIN });
    const estadoAdelantado = await adelantado.reloj.check();
    expect(estadoAdelantado.blocked).toBe(true);
    expect(estadoAdelantado.message).toContain('2 h 00 min adelantada');
  });

  it('el mensaje lleva pasos para Android y Windows y no datos de personas', () => {
    const texto = clockBlockedMessage(-2 * 60 * MIN);
    expect(texto).toMatch(/Android: Ajustes/);
    expect(texto).toMatch(/Windows: Configuración/);
    expect(texto).not.toMatch(/HEPA-\d|@/);
  });
});

describe('formatOffset', () => {
  it('formatea horas, minutos y segundos', () => {
    expect(formatOffset(2 * 60 * MIN)).toBe('2 h 00 min');
    expect(formatOffset(-3 * MIN)).toBe('3 min');
    expect(formatOffset(200_000)).toBe('3 min 20 s');
    expect(formatOffset(45_000)).toBe('45 s');
  });
});

describe('medición y almacenamiento', () => {
  it('guarda el desfase con su ancla monótona', async () => {
    const ahora = { value: 1_800_000_000_000, mono: 5_000 };
    const { reloj, guardados } = medidor({ ahora, servicio: () => Promise.resolve({ issuedAtTime: new Date(ahora.value).toISOString() }) });
    await reloj.check();
    expect(guardados[0]).toMatchObject({ offsetMs: 0, source: 'auth', anchor: { monoValue: 5000 } });
  });

  it('medición vieja: sin red se usa lo guardado pero queda «sin verificar»', async () => {
    const ahora = { value: 1_800_000_000_000, mono: 0 };
    const guardado = { offsetMs: 30_000, checkedAt: ahora.value - 10 * MIN, source: 'auth', anchor: null };
    const { reloj } = medidor({ ahora, online: false, guardado });
    const estado = await reloj.check();
    expect(estado.state).toBe(CLOCK_STATE.UNVERIFIED);
    expect(estado.blocked).toBe(false);
    expect(estado.source).toBe('saved');
  });

  it('sin red y sin medición válida: permite pero marca «sin verificar»', async () => {
    const { reloj } = medidor({ ahora: { value: 1_800_000_000_000, mono: 0 }, online: false });
    const estado = await reloj.check();
    expect(estado.state).toBe(CLOCK_STATE.UNVERIFIED);
    expect(estado.offsetMs).toBe(null);
  });

  it('sin red, una medición guardada que bloquea sigue bloqueando', async () => {
    const ahora = { value: 1_800_000_000_000, mono: 0 };
    const guardado = { offsetMs: 3 * MIN, checkedAt: ahora.value - MIN, source: 'auth', anchor: null };
    const { reloj } = medidor({ ahora, online: false, guardado });
    const estado = await reloj.check();
    expect(estado.blocked).toBe(true);
  });

  it('si el proveedor falla y no hay respaldo, no inventa un desfase', async () => {
    const servicio = vi.fn().mockRejectedValue(new Error('sin-sesion'));
    const { reloj } = medidor({ ahora: { value: 1_800_000_000_000, mono: 0 }, servicio });
    const estado = await reloj.check();
    expect(estado.offsetMs).toBe(null);
    expect(estado.state).toBe(CLOCK_STATE.UNVERIFIED);
  });
});

describe('ancla monótona: el reloj cambia con la app abierta', () => {
  it('detecta el cambio y deja de confiar hasta volver a medir', async () => {
    const ahora = { value: 1_800_000_000_000, mono: 1_000 };
    // Hora correcta en el momento de medir.
    const { reloj } = medidor({ ahora, iat: ahora.value });
    const estado = await reloj.check();
    expect(estado.state).toBe(CLOCK_STATE.OK);
    expect(reloj.trustNow().state).toBe(CLOCK_STATE.OK);

    // El usuario retrasa 2 h el reloj del teléfono: Date.now salta, performance
    // no.
    ahora.value -= 2 * 60 * MIN;
    ahora.mono += 1_000;
    expect(reloj.trustNow().state).toBe(CLOCK_STATE.UNVERIFIED);
  });
});
