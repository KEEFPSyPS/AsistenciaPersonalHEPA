/**
 * Pruebas del registro local de errores y de su reducción sin datos personales.
 *
 * El registro alimenta la pantalla de diagnóstico del admin: solo nombre,
 * mensaje limpio y 3 marcos de traza, y nunca debe conservar rutas de Firestore
 * ni datos de personas.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_RECENT_ERRORS,
  createRecentErrors,
  looksSensitive,
  summarizeError,
} from '../js/utils/recentErrors.js';

describe('summarizeError', () => {
  it('guarda nombre, mensaje y como mucho 3 marcos de traza', () => {
    const error = new Error('Fallo al pintar la fila');
    const summary = summarizeError(error);
    expect(summary.name).toBe('Error');
    expect(summary.message).toBe('Fallo al pintar la fila');
    const frames = summary.trace.split('\n').filter(Boolean);
    expect(frames.length).toBeLessThanOrEqual(3);
    frames.forEach((frame) => expect(frame.startsWith('at ')).toBe(true));
  });

  it('oculta el detalle de un error de Firestore (rutas y datos)', () => {
    const error = new Error('Missing or insufficient permissions: employees/HEPA-101');
    const summary = summarizeError(error);
    expect(summary.message).not.toContain('HEPA-101');
    expect(summary.message).not.toContain('employees');
    expect(summary.trace).toBe('');
  });

  it('no guarda nada si no hay mensaje', () => {
    expect(summarizeError(undefined)).toBeNull();
    expect(summarizeError('')).toBeNull();
  });

  it('detecta correos y fechas como sensibles', () => {
    expect(looksSensitive('fallo con admin1@hepa.local')).toBe(true);
    expect(looksSensitive('error el 2026-11-17')).toBe(true);
    expect(looksSensitive('TypeError normal')).toBe(false);
  });
});

describe('createRecentErrors', () => {
  it('guarda como máximo 20 y deja primero el más reciente', () => {
    let clock = 0;
    const registry = createRecentErrors({ now: () => (clock += 1) });
    for (let index = 0; index < MAX_RECENT_ERRORS + 5; index += 1) {
      registry.add(new Error(`error ${index}`), { source: 'admin' });
    }
    const list = registry.list();
    expect(list).toHaveLength(MAX_RECENT_ERRORS);
    expect(list[0].message).toBe(`error ${MAX_RECENT_ERRORS + 4}`);
    expect(list[0].source).toBe('admin');
    expect(registry.size()).toBe(MAX_RECENT_ERRORS);
  });

  it('se puede vaciar y avisa de cada alta', () => {
    const onChange = vi.fn();
    const registry = createRecentErrors({ onChange });
    registry.add(new Error('uno'));
    expect(onChange).toHaveBeenCalledTimes(1);
    registry.clear();
    expect(registry.list()).toEqual([]);
  });

  it('devuelve copias: nadie puede modificar el registro desde fuera', () => {
    const registry = createRecentErrors();
    registry.add(new Error('uno'));
    const list = registry.list();
    list[0].message = 'modificado';
    expect(registry.list()[0].message).toBe('uno');
  });
});
