/**
 * Kiosco y cámara en pantallas móviles (1.0.1).
 *
 * Dos fallos reales del teléfono:
 *  - el recuadro del QR medía 250 px fijos y desbordaba `.scanner__frame` en
 *    teléfonos pequeños y en horizontal (el marco mide `45dvh`/`52dvh`);
 *  - había DOS listeners de `visibilitychange` (`main.js` y `kiosco.js`) que
 *    competían: uno reiniciaba el kiosco mientras el otro reabría la cámara.
 *
 * `calcularQrbox()` es pura (vive en `pwa/camera.js`, junto al resto de la
 * lógica de cámara, para poder probarla con vitest sin el service worker).
 */
import { describe, expect, it } from 'vitest';
import { QRBOX_MAX_PX, QRBOX_MIN_PX, calcularQrbox } from '../js/pwa/camera.js';

/** Tamaños reales del visor del escáner en los casos que fallaban. */
const VISORES = {
  'teléfono pequeño (320×45dvh)': [320, 240],
  'teléfono Android (412×45dvh)': [412, 330],
  'teléfono horizontal (800×52dvh)': [800, 200],
  'tablet en vertical (768×45dvh)': [768, 640],
  'tablet grande (1024×768)': [1024, 768],
};

describe('calcularQrbox — recuadro proporcional al visor', () => {
  it('nunca supera el lado MENOR del visor (no desborda en móvil)', () => {
    Object.entries(VISORES).forEach(([nombre, [ancho, alto]]) => {
      const qrbox = calcularQrbox(ancho, alto);
      expect(qrbox.width, nombre).toBeLessThanOrEqual(Math.min(ancho, alto));
      expect(qrbox.height, nombre).toBeLessThanOrEqual(Math.min(ancho, alto));
      expect(qrbox.width, nombre).toBe(qrbox.height);
    });
  });

  it('respeta el mínimo de html5-qrcode (50 px) y un máximo sensato', () => {
    Object.values(VISORES).forEach(([ancho, alto]) => {
      const qrbox = calcularQrbox(ancho, alto);
      expect(qrbox.width).toBeGreaterThanOrEqual(QRBOX_MIN_PX);
      expect(qrbox.width).toBeLessThanOrEqual(QRBOX_MAX_PX);
    });
  });

  it('usa ~70 % del lado menor cuando el visor es mediano', () => {
    expect(calcularQrbox(412, 330)).toEqual({ width: 231, height: 231 });
    expect(calcularQrbox(800, 200)).toEqual({ width: 140, height: 140 });
  });

  it('en horizontal con visor bajo no genera un recuadro mayor que el vídeo', () => {
    const qrbox = calcularQrbox(800, 120);
    expect(qrbox.width).toBeLessThanOrEqual(120);
    expect(qrbox.width).toBe(84);
  });

  it('tolera medidas ausentes o absurdas sin romper la apertura', () => {
    // Sin medidas (visor aún sin pintar): el máximo acotado, que la librería
    // recorta al ancho real del visor.
    expect(calcularQrbox(0, 0)).toEqual({ width: 210, height: 210 });
    expect(calcularQrbox(undefined, undefined)).toEqual({ width: 210, height: 210 });
    expect(calcularQrbox('300', '300')).toEqual({ width: 210, height: 210 });
    expect(calcularQrbox(10, 10).width).toBe(QRBOX_MIN_PX);
  });
});
