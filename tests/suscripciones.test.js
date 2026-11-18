/**
 * Pruebas de las suscripciones del panel (`state.js`).
 *
 * El fallo de producción fue exactamente este: `subscribeLogsRange` devuelve
 * `{ unsubscribe, pageSize }` y `clearSubscriptions()` lo llamaba como función.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearSubscriptions, state, toUnsubscribe, trackSubscription } from '../js/state.js';

describe('toUnsubscribe', () => {
  it('devuelve la misma función', () => {
    const fn = vi.fn();
    expect(toUnsubscribe(fn)).toBe(fn);
  });

  it('envuelve un objeto con unsubscribe (lo que devuelve subscribeLogsRange)', () => {
    const unsubscribe = vi.fn();
    const normalized = toUnsubscribe({ unsubscribe, pageSize: 5000 });
    expect(typeof normalized).toBe('function');
    normalized();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('devuelve null para manijas que no sirven', () => {
    expect(toUnsubscribe(null)).toBeNull();
    expect(toUnsubscribe(undefined)).toBeNull();
    expect(toUnsubscribe({})).toBeNull();
    expect(toUnsubscribe({ foo: 1 })).toBeNull();
  });
});

describe('trackSubscription / clearSubscriptions', () => {
  beforeEach(() => {
    clearSubscriptions();
  });

  it('ignora null y undefined sin añadir nada', () => {
    expect(trackSubscription(undefined)).toBeNull();
    expect(trackSubscription(null)).toBeNull();
    expect(state.unsubscribers).toHaveLength(0);
  });

  it('guarda la manija normalizada y la cancela al vaciar', () => {
    const unsubscribe = vi.fn();
    trackSubscription({ unsubscribe });
    expect(state.unsubscribers).toHaveLength(1);
    clearSubscriptions();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(state.unsubscribers).toHaveLength(0);
  });

  it('cancela el resto aunque una manija lance', () => {
    const rota = vi.fn(() => {
      throw new TypeError('ya cerrada');
    });
    const buena = vi.fn();
    trackSubscription(rota);
    trackSubscription(buena);
    expect(() => clearSubscriptions()).not.toThrow();
    expect(rota).toHaveBeenCalledTimes(1);
    expect(buena).toHaveBeenCalledTimes(1);
  });

  it('se puede llamar varias veces sin repetir cancelaciones', () => {
    const unsubscribe = vi.fn();
    trackSubscription(unsubscribe);
    clearSubscriptions();
    clearSubscriptions();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
