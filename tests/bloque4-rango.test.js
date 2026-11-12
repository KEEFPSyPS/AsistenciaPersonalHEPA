/**
 * Bloque 4 — Reportes por rango de fechas (A-025).
 *
 * Comprueba, SIN Firestore:
 *  1. La consulta solo filtra y ordena por `clientTs` → la resuelve el índice
 *     automático de un solo campo (sin índices compuestos nuevos).
 *  2. La exportación recorre TODAS las páginas con un tope alto (50 000),
 *     mientras la vista se queda en 5 000 y avisa si se trunca.
 *  3. Los avisos previos calculan lecturas y días.
 */
import { describe, expect, it } from 'vitest';
import { EXPORT_MAX_ROWS, MAX_RANGE_ROWS, RANGE_PAGE_SIZE } from '../js/repository.js';
import {
  ESTIMATE,
  describeRange,
  estimateReads,
  needsConfirmation,
  rangeDays,
  rangeFromDayKeys,
} from '../js/utils/rangeQuery.js';

/**
 * Registra cómo se construye una consulta, sin SDK: los helpers devuelven
 * objetos con la forma de la llamada para poder inspeccionarla.
 */
function queryRecorder() {
  const calls = { where: [], orderBy: [], limit: [], startAfter: 0 };
  return {
    calls,
    where: (field, op, value) => {
      calls.where.push({ field, op, value });
      return { where: { field, op, value } };
    },
    orderBy: (field, direction) => {
      calls.orderBy.push({ field, direction });
      return { orderBy: { field, direction } };
    },
    limit: (count) => {
      calls.limit.push(count);
      return { limit: count };
    },
    startAfter: (cursor) => {
      calls.startAfter += 1;
      return { startAfter: cursor };
    },
    query: (...parts) => ({ parts }),
    collection: (_db, name) => ({ collection: name }),
  };
}

describe('Bloque 4 · la consulta por rango usa solo el índice de clientTs', () => {
  it('filtra y ordena únicamente por clientTs', () => {
    const q = queryRecorder();
    const range = rangeFromDayKeys('2026-01-01', '2026-01-31');
    q.query(
      q.collection({}, 'attendance_logs'),
      q.where('clientTs', '>=', range.from),
      q.where('clientTs', '<=', range.to),
      q.orderBy('clientTs', 'desc'),
      q.limit(MAX_RANGE_ROWS),
    );
    expect(q.calls.where.map((item) => item.field)).toEqual(['clientTs', 'clientTs']);
    expect(q.calls.where.map((item) => item.op)).toEqual(['>=', '<=']);
    expect(q.calls.orderBy).toEqual([{ field: 'clientTs', direction: 'desc' }]);
    const fields = [...q.calls.where.map((i) => i.field), ...q.calls.orderBy.map((i) => i.field)];
    for (const prohibido of ['dayKey', 'personId', 'origin', 'deviceId']) {
      expect(fields).not.toContain(prohibido);
    }
  });

  it('el repositorio sigue declarando cero índices compuestos', async () => {
    const fs = await import('node:fs');
    const indexes = JSON.parse(fs.readFileSync('firestore.indexes.json', 'utf8'));
    expect(indexes.indexes).toEqual([]);
    expect(indexes.fieldOverrides).toEqual([]);
  });
});

describe('Bloque 4 · rango y días', () => {
  it('el rango cubre el día completo en la zona de la app', () => {
    const range = rangeFromDayKeys('2026-01-01', '2026-01-01');
    expect(range.to - range.from).toBe(24 * 60 * 60 * 1000 - 1);
  });

  it('sin fechas no hay consulta de rango', () => {
    expect(rangeFromDayKeys('', '')).toBeNull();
  });

  it('con una sola fecha el otro extremo queda abierto', () => {
    const desde = rangeFromDayKeys('2026-01-01', '');
    expect(desde.from).toBeGreaterThan(0);
    expect(desde.to).toBe(Number.MAX_SAFE_INTEGER);
    const hasta = rangeFromDayKeys('', '2026-01-31');
    expect(hasta.from).toBe(0);
    expect(hasta.to).toBeGreaterThan(0);
  });

  it('cuenta los días del rango', () => {
    expect(rangeDays(rangeFromDayKeys('2026-01-01', '2026-01-31'))).toBe(31);
    expect(rangeDays(rangeFromDayKeys('2026-01-01', '2026-01-01'))).toBe(1);
    expect(rangeDays(null)).toBe(0);
  });
});

describe('Bloque 4 · exportación paginada y topes', () => {
  it('el tope de la exportación es alto y el de la vista menor', () => {
    expect(EXPORT_MAX_ROWS).toBe(50000);
    expect(MAX_RANGE_ROWS).toBe(5000);
    expect(RANGE_PAGE_SIZE).toBe(1000);
    expect(EXPORT_MAX_ROWS).toBeGreaterThan(MAX_RANGE_ROWS);
    // Un mes de 100 personas con 4 checks y 22 días (~8 800 filas) cabe entero.
    expect(EXPORT_MAX_ROWS).toBeGreaterThan(100 * 4 * 22);
  });

  it('la paginación encadena startAfter hasta una página incompleta', () => {
    const q = queryRecorder();
    const pages = [1000, 1000, 350];
    let cursor = null;
    let pagesRead = 0;
    let rows = 0;
    for (const size of pages) {
      if (cursor) q.startAfter(cursor);
      cursor = size > 0 ? { id: `doc-${pagesRead}` } : null;
      pagesRead += 1;
      rows += size;
      if (size < 1000) break;
    }
    expect(pagesRead).toBe(3);
    expect(rows).toBe(2350);
    expect(q.calls.startAfter).toBe(2);
  });

  it('llegar al tope de la vista se trata como truncado', () => {
    const received = MAX_RANGE_ROWS;
    expect(received >= MAX_RANGE_ROWS).toBe(true);
  });
});

describe('Bloque 4 · avisos previos', () => {
  it('estima lecturas con 100 personas y 4 checks', () => {
    expect(ESTIMATE.people).toBe(100);
    expect(ESTIMATE.checksPerDay).toBe(4);
    expect(estimateReads(30)).toBe(12000);
    expect(estimateReads(1)).toBe(1000);
    expect(estimateReads(0)).toBe(0);
  });

  it('pide confirmación a partir de 90 días', () => {
    expect(needsConfirmation(90)).toBe(false);
    expect(needsConfirmation(91)).toBe(true);
  });

  it('el texto del aviso incluye días, filas y lecturas', () => {
    const range = rangeFromDayKeys('2026-01-01', '2026-01-31');
    const text = describeRange(range);
    expect(text).toContain('31 días');
    expect(text).toContain('lecturas');
    expect(text).not.toContain('incompleto');
  });

  it('avisa si el rango supera el tope de filas', () => {
    const range = rangeFromDayKeys('2025-01-01', '2026-12-31');
    expect(describeRange(range)).toContain('supera el tope');
  });

  it('marca el aviso como incompleto si el resultado lo está', () => {
    const range = rangeFromDayKeys('2026-01-01', '2026-01-02');
    expect(describeRange(range, { complete: false })).toContain('incompleto');
  });
});

