/**
 * Versión visible (`1.0.1 · a1b2c3d · 2026-11-18`) y comparación con la
 * publicada, que es lo que decide el aviso de «versión antigua» del kiosco.
 */
import { describe, expect, it } from 'vitest';
import { arbolSucio, commitParaVersion, esVersionAntigua, shortCommit, versionBase, versionVisible } from '../js/utils/version.js';

describe('versionVisible', () => {
  it('compone versión, commit corto y fecha', () => {
    expect(versionVisible({ version: '1.0.1', commit: 'a1b2c3d4e5f6a7b8', builtAt: '2026-11-18T07:30:00Z' }))
      .toBe('1.0.1 · a1b2c3d · 2026-11-18');
  });

  it('si falta el commit de GitHub Actions usa el local', () => {
    expect(versionVisible({ version: '1.0.1', commit: '0123456', builtAt: '2026-11-18T07:30:00Z' }))
      .toBe('1.0.1 · 0123456 · 2026-11-18');
  });

  it('sin datos no inventa una versión', () => {
    expect(versionVisible()).toBe('desconocida');
    expect(versionVisible({ version: '', commit: 'zzz', builtAt: '' })).toBe('desconocida');
  });

  it('el commit corto son 7 caracteres hexadecimales', () => {
    expect(shortCommit('A1B2C3D4E5')).toBe('a1b2c3d');
    expect(shortCommit('no-es-un-sha!')).toBe('');
  });

  it('versionBase extrae la versión semántica', () => {
    expect(versionBase('1.0.1 · a1b2c3d · 2026-11-18')).toBe('1.0.1');
    expect(versionBase('1.0.1 (prod)')).toBe('1.0.1');
    expect(versionBase('')).toBe('');
  });
});

describe('árbol de trabajo con cambios sin confirmar', () => {
  it('detecta cambios y limpieza', () => {
    expect(arbolSucio('')).toBe(false);
    expect(arbolSucio('   \n ')).toBe(false);
    expect(arbolSucio(' M js/main.js\n')).toBe(true);
  });

  it('añade «+» al commit cuando hay cambios sin confirmar', () => {
    expect(commitParaVersion('80b9582', false)).toBe('80b9582');
    expect(commitParaVersion('80b9582', true)).toBe('80b9582+');
    expect(commitParaVersion('', true)).toBe('sin-confirmar');
    expect(commitParaVersion('', false)).toBe('');
  });

  it('la versión visible muestra la marca y la comparación sigue funcionando', () => {
    expect(versionVisible({ version: '1.0.1', commit: '80b9582+', builtAt: '2026-11-19T00:00:00Z' }))
      .toBe('1.0.1 · 80b9582 · 2026-11-19');
    // Comparar no se rompe con la marca (se usa la versión semántica).
    expect(esVersionAntigua('1.0.0 · 80b9582+ · 2026-11-01', '1.0.1')).toBe(true);
  });
});

describe('esVersionAntigua', () => {
  it('detecta una versión más antigua', () => {
    expect(esVersionAntigua('1.0.0 · aaaaaaa · 2026-11-01', '1.0.1')).toBe(true);
    expect(esVersionAntigua('1.0.1 · aaaaaaa · 2026-11-01', '1.0.2')).toBe(true);
    expect(esVersionAntigua('1.9.0', '1.10.0')).toBe(true);
  });

  it('no avisa si es la misma o más nueva', () => {
    expect(esVersionAntigua('1.0.1 · aaaaaaa · 2026-11-01', '1.0.1')).toBe(false);
    expect(esVersionAntigua('1.0.2', '1.0.1')).toBe(false);
    expect(esVersionAntigua('2.0.0', '1.99.99')).toBe(false);
  });

  it('sin datos no se puede afirmar nada (no se pinta el aviso)', () => {
    expect(esVersionAntigua('desconocida', '1.0.1')).toBe(null);
    expect(esVersionAntigua('1.0.1', '')).toBe(null);
    expect(esVersionAntigua('', '')).toBe(null);
  });
});
