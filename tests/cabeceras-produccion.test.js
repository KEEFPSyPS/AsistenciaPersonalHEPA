/**
 * Comparación BYTE A BYTE de las cabeceras servidas con `firebase.json`.
 *
 * No vale una CSP "equivalente": el incidente se reportó contra el sitio
 * publicado, así que la prueba usa el valor EXACTO del archivo (leído, no
 * copiado) y falla si difiere una coma o un espacio.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { CABECERAS_A_COMPARAR, cabecerasDeFirebaseJson, compararCabeceras } from '../tools/verificar-cabeceras.mjs';

const config = JSON.parse(fs.readFileSync('firebase.json', 'utf8'));
const esperadas = cabecerasDeFirebaseJson(config);

describe('cabeceras de firebase.json', () => {
  it('incluye la CSP, la Permissions-Policy y las demás cabeceras de la regla **', () => {
    CABECERAS_A_COMPARAR.forEach((nombre) => {
      expect(esperadas).toHaveProperty(nombre);
    });
    expect(esperadas['permissions-policy']).toBe('camera=(self), microphone=(), geolocation=(), payment=(), usb=()');
    expect(esperadas['content-security-policy']).toContain("connect-src 'self' https://firestore.googleapis.com");
    expect(esperadas['content-security-policy']).not.toContain('unsafe-inline');
  });
});

describe('compararCabeceras', () => {
  it('coincide cuando el servidor devuelve el mismo valor exacto', () => {
    const recibidas = new Map(Object.entries(esperadas));
    const resultado = compararCabeceras(esperadas, {
      get: (nombre) => recibidas.get(nombre.toLowerCase()) ?? null,
    });
    expect(resultado).toEqual({ ok: true, diferencias: [] });
  });

  it('falla ante una diferencia de un solo carácter', () => {
    const cabecera = esperadas['content-security-policy'];
    const recibidas = new Headers({ ...esperadas, 'content-security-policy': `${cabecera};` });
    const resultado = compararCabeceras(esperadas, recibidas);
    expect(resultado.ok).toBe(false);
    expect(resultado.diferencias[0]).toContain('content-security-policy');
  });

  it('falla si una cabecera no se recibe', () => {
    const recibidas = new Headers({ 'content-security-policy': esperadas['content-security-policy'] });
    const resultado = compararCabeceras(esperadas, recibidas);
    expect(resultado.ok).toBe(false);
    expect(resultado.diferencias.some((diferencia) => diferencia.includes('permissions-policy'))).toBe(true);
  });
});
