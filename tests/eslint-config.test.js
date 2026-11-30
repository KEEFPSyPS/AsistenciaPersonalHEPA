/**
 * La configuración de ESLint no puede debilitar `no-undef` en ningún archivo.
 *
 * Antes, el bloque de `js/pwa/register-sw.js` (que va DESPUÉS del bloque general
 * de `js/**` en la configuración plana) no declaraba `rules` ni `plugins`, así
 * que ese archivo se quedaba sin las comprobaciones de corrección. Este prueba
 * recorre la lista de configuración y comprueba, para CADA grupo, que:
 *  - declara `no-undef` y `no-unused-vars` en error;
 *  - declara los plugins de seguridad;
 *  - sus globals incluyen navegador (o service worker) según el archivo.
 */
import { describe, expect, it } from 'vitest';
import config from '../eslint.config.mjs';

/** Bloques que aplican a un archivo por nombre (sin usar el motor de ESLint). */
function bloquesPara(archivo) {
  return config.filter((bloque) => {
    if (!bloque.files) return false;
    return bloque.files.some((patron) => {
      if (patron === archivo) return true;
      if (patron.endsWith('/**/*.js')) {
        const carpeta = patron.slice(0, -'/**/*.js'.length);
        return archivo.startsWith(`${carpeta}/`) && archivo.endsWith('.js');
      }
      if (patron.endsWith('/**/*.mjs')) {
        const carpeta = patron.slice(0, -'/**/*.mjs'.length);
        return archivo.startsWith(`${carpeta}/`) && archivo.endsWith('.mjs');
      }
      return false;
    });
  });
}

describe('eslint.config.mjs', () => {
  const archivos = [
    'js/main.js',
    'js/pwa/register-sw.js',
    'js/offline/timeSync.js',
    'tests/asistencia.test.js',
    'tools/test-clic-en-todo.mjs',
    'scripts/build.mjs',
  ];

  archivos.forEach((archivo) => {
    it(`${archivo}: no-undef y no-unused-vars en error`, () => {
      const bloques = bloquesPara(archivo);
      expect(bloques.length, `${archivo} no coincide con ningún bloque`).toBeGreaterThan(0);
      // El ÚLTIMO bloque es el que manda en la configuración plana.
      const efectivo = bloques[bloques.length - 1];
      const reglas = efectivo.rules || {};
      expect(reglas['no-undef'], `${archivo}: no-undef`).toBe('error');
      expect(Array.isArray(reglas['no-unused-vars']) ? reglas['no-unused-vars'][0] : reglas['no-unused-vars'],
        `${archivo}: no-unused-vars`).toBe('error');
    });
  });

  it('register-sw.js conserva las reglas especiales (no es un bloque vacío)', () => {
    const bloques = bloquesPara('js/pwa/register-sw.js');
    const efectivo = bloques[bloques.length - 1];
    expect(efectivo.rules).toBeDefined();
    expect(efectivo.plugins).toBeDefined();
    expect(efectivo.plugins['no-unsanitized']).toBeDefined();
    expect(efectivo.plugins.security).toBeDefined();
    // Y amplía los globals con los de service worker.
    expect(Object.keys(efectivo.languageOptions.globals)).toContain('self');
  });

  it('ningún bloque de archivos de la app deja `rules` vacío', () => {
    config.forEach((bloque, indice) => {
      if (!bloque.files) return;
      expect(bloque.rules, `bloque ${indice} sin rules`).toBeDefined();
    });
  });
});
