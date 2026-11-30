/**
 * Delegación de cierres (Prioridad 2): `confirm-cancel` y `#cancel-abort`
 * pasan por la MISMA ruta que los demás cierres.
 *
 * Se comprueba el contrato del selector que usa `document` (no el DOM real: eso
 * lo cubren las pruebas de navegador `tools/test-cierres.mjs`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { esControlDeCierre } from '../js/ui/modals.js';

/** Elemento falso con `closest` que reconoce los selectores que nos importan. */
function elemento({ accion = '', id = '', dentroDeModal = false } = {}) {
  return {
    closest(selector) {
      // Se responde según lo que el selector pida.
      const pideConfirmCancel = selector.includes('confirm-cancel');
      const pideAbort = selector.includes('#cancel-abort');
      const pideClose = selector.includes('close-modal') || selector.includes('close-log-detail');
      if (accion === 'confirm-cancel' && pideConfirmCancel) return this;
      if (id === 'cancel-abort' && pideAbort) return this;
      if ((accion === 'close-modal' || accion === 'close-log-detail') && pideClose) return this;
      if (selector === '.modal-overlay' && dentroDeModal) return this;
      return null;
    },
  };
}

describe('esControlDeCierre', () => {
  it('reconoce los cuatro controles de cierre/cancelación', () => {
    expect(esControlDeCierre(elemento({ accion: 'close-modal' }))).toBe(true);
    expect(esControlDeCierre(elemento({ accion: 'close-log-detail' }))).toBe(true);
    expect(esControlDeCierre(elemento({ accion: 'confirm-cancel' }))).toBe(true);
    expect(esControlDeCierre(elemento({ id: 'cancel-abort' }))).toBe(true);
  });

  it('NO trata como cierre otras acciones', () => {
    expect(esControlDeCierre(elemento({ accion: 'confirm-accept' }))).toBe(false);
    expect(esControlDeCierre(elemento({ accion: 'logout' }))).toBe(false);
    expect(esControlDeCierre(null)).toBe(false);
  });

  it('la fuente incluye los cuatro controles en un solo selector', () => {
    const fuente = fs.readFileSync(path.resolve('js/ui/modals.js'), 'utf8');
    const selector = /const SELECTOR_CIERRE = '([^']+)'/.exec(fuente);
    expect(selector).not.toBe(null);
    const valor = selector[1];
    ['close-modal', 'close-log-detail', 'confirm-cancel', '#cancel-abort'].forEach((control) => {
      expect(valor).toContain(control);
    });
  });
});
