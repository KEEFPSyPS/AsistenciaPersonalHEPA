/**
 * Superficies que pintan HTML con `innerHTML`/`outerHTML`.
 *
 * Justifica las excepciones acotadas de `no-unsanitized` (ver los
 * `eslint-disable` de `views/*`, `ui/toast.js` y `utils/dom.js`): se genera el
 * markup con datos MALICIOSOS y se comprueba que NINGÚN carácter de control de
 * HTML sale sin escapar (nada de `<img`, `onerror=`, comillas sueltas…).
 */
import { describe, expect, it } from 'vitest';
import { avatarMarkup, emptyStateMarkup, logDayGroupsMarkup, logRowMarkup, personCardMarkup } from '../js/ui/render.js';
import { detailRows } from '../js/ui/logPresentacion.js';
import { escapeHtml } from '../js/utils/dom.js';

/** Cadena con todos los vectores de XSS que importan aquí. */
const MALICIOSO = `"><img src=x onerror=alert(1)><script>alert(2)</script>'`;

/** Comprueba que el markup no contiene HTML ejecutable del dato. */
function sinHtmlInyectado(markup) {
  expect(markup).not.toMatch(/<img/i);
  expect(markup).not.toMatch(/<script/i);
  // El texto malicioso puede aparecer, pero ESCAPADO: `&lt;img …&gt;` y `&#39;`.
  expect(markup).not.toContain('<img');
  expect(markup).not.toContain('<script>alert');
  // Una comilla sin escapar dentro de un atributo abriría `onerror=`.
  expect(markup).not.toMatch(/"\s*onerror=/i);
  expect(markup).not.toMatch(/>\s*<img/i);
}

const PERSONA = {
  id: `HEPA-1${MALICIOSO}`,
  code: MALICIOSO,
  name: MALICIOSO,
  role: MALICIOSO,
  active: true,
};

const LOG = {
  id: MALICIOSO,
  personId: MALICIOSO,
  personName: MALICIOSO,
  personRole: MALICIOSO,
  action: 'ENTRADA',
  origin: MALICIOSO,
  clientTs: Date.parse('2026-11-14T01:11:00Z'),
  deviceId: MALICIOSO,
  syncStatus: 'synced',
};

describe('escapeHtml', () => {
  it('neutraliza etiquetas y comillas', () => {
    const escapado = escapeHtml(MALICIOSO);
    expect(escapado).not.toContain('<');
    expect(escapado).not.toContain('>');
    expect(escapado).toContain('&lt;img');
    expect(escapado).toContain('&quot;');
    expect(escapado).toContain('&#39;');
  });
});

describe('superficies de render: los datos no se convierten en HTML', () => {
  it('avatarMarkup', () => {
    sinHtmlInyectado(avatarMarkup(PERSONA, 'md'));
  });

  it('personCardMarkup', () => {
    sinHtmlInyectado(personCardMarkup(PERSONA));
  });

  it('logRowMarkup', () => {
    sinHtmlInyectado(logRowMarkup(LOG, { permitsText: () => MALICIOSO }));
  });

  it('logDayGroupsMarkup (el que usa insertAdjacentHTML del panel)', () => {
    sinHtmlInyectado(logDayGroupsMarkup([LOG], {
      permitsText: () => MALICIOSO,
      correctionFor: () => ({ motivo: MALICIOSO }),
    }));
  });

  it('emptyStateMarkup no interpola datos', () => {
    sinHtmlInyectado(emptyStateMarkup('clock', 'Sin datos'));
  });

  it('detailRows entrega el valor para `escapeHtml` (el detalle lo escapa)', () => {
    const filas = detailRows(LOG, { correction: { motivo: MALICIOSO } });
    const motivo = filas.find((fila) => fila.label === 'Motivo de la anulación');
    expect(motivo.value).toBe(MALICIOSO);
    // Lo que llega al DOM es la versión escapada, nunca la original.
    sinHtmlInyectado(`<dd>${escapeHtml(motivo.value)}</dd>`);
  });
});
