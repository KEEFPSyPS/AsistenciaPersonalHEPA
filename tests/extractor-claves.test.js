/**
 * El extractor que lee las claves de las escrituras de `js/repository.js`.
 * Se prueba aislado porque es la pieza de la que depende la prueba de esquema.
 */
import { describe, expect, it } from 'vitest';
import { clavesEscritasEnFuente } from './extractor-claves.js';

const FUENTE = [
  'export async function ejemplo(code) {',
  '  await setDoc(doc(db, ruta(code)), {',
  '    primera,',
  '    segunda: valor,',
  '    anidado: {',
  '      dentro: 1,',
  '    },',
  "    'clave con comillas': 2,",
  '    ultima: () => ({ x: 1 }),',
  '  });',
  '}',
].join('\n');

describe('clavesEscritasEnFuente', () => {
  it('lee claves completas, abreviadas, entre comillas y salta las anidadas', () => {
    expect(clavesEscritasEnFuente(FUENTE, 'setDoc(doc(db, ruta(code)), {')).toEqual([
      'primera',
      'segunda',
      'anidado',
      'clave con comillas',
      'ultima',
    ]);
  });

  it('lanza si la marca no existe (un cambio de código no pasa en silencio)', () => {
    expect(() => clavesEscritasEnFuente(FUENTE, 'marca-inexistente')).toThrow(/No se encontró la marca/);
  });
});
