/**
 * devolver la antigüedad del índice del kiosco (A-006).
 */
import { describeIndexAge, estimateRebuildReads, toMillis } from '../js/utils/kioskIndexModel.js';
import { describe, expect, it } from 'vitest';

describe('Bloque 2b · estado del índice del kiosco', () => {
  const NOW = Date.parse('2026-11-12T12:00:00Z');

  it('dice «desconocida» si no hay sello', () => {
    expect(describeIndexAge(null, NOW)).toBe('desconocida');
    expect(describeIndexAge(undefined, NOW)).toBe('desconocida');
  });

  it('cuenta minutos, horas y días', () => {
    expect(describeIndexAge(NOW - 30 * 1000, NOW)).toBe('hace menos de un minuto');
    expect(describeIndexAge(NOW - 5 * 60 * 1000, NOW)).toBe('hace 5 min');
    expect(describeIndexAge(NOW - 3 * 60 * 60 * 1000, NOW)).toBe('hace 3 h');
    expect(describeIndexAge(NOW - 72 * 60 * 60 * 1000, NOW)).toBe('hace 3 días');
  });

  it('acepta un Timestamp de Firestore y un Date', () => {
    const stamp = { toMillis: () => NOW - 60 * 1000 };
    expect(describeIndexAge(stamp, NOW)).toBe('hace 1 min');
    expect(toMillis({ seconds: 100 })).toBe(100 * 1000);
    expect(toMillis(new Date(NOW))).toBe(NOW);
  });

  it('estima las lecturas de reconstruir el índice', () => {
    expect(estimateRebuildReads(0)).toBe(1);
    expect(estimateRebuildReads(200)).toBe(2);
    expect(estimateRebuildReads(401)).toBe(3);
    expect(estimateRebuildReads(undefined)).toBe(1);
  });
});
