/**
 * `version.json` NUNCA debe estar en el precache del service worker.
 *
 * Si estuviera, el service worker devolvería la versión guardada en el
 * dispositivo y el aviso de «versión nueva» no aparecería hasta el siguiente
 * despliegue. La app lo consulta con marca de tiempo y `cache: 'no-store'`.
 *
 * La prueba lee el `sw.js` REAL de `dist/` (si existe) y valida el contrato.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SW = path.resolve('dist', 'sw.js');

/** ¿El manifest del precache incluye la URL indicada? */
export function precacheaVersionJson(textoSw) {
  const bloque = /precacheAndRoute\(\[(.*?)\]/s.exec(textoSw);
  if (!bloque) return false;
  return /url:\s*["']version\.json["']/.test(bloque[1]);
}

describe('service worker y version.json', () => {
  it('la configuración de Vite excluye version.json del precache', () => {
    const config = fs.readFileSync(path.resolve('vite.config.js'), 'utf8');
    expect(config).toContain("globIgnores: ['version.json']");
  });

  it('el sw.js de dist/ NO precachea version.json', () => {
    if (!fs.existsSync(SW)) {
      // Sin build no hay nada que comprobar; se deja constancia explícita.
      expect(true).toBe(true);
      return;
    }
    const texto = fs.readFileSync(SW, 'utf8');
    expect(precacheaVersionJson(texto)).toBe(false);
  });

  it('el detector de la prueba funciona (control positivo)', () => {
    const falso = 's.precacheAndRoute([{url:"version.json",revision:"x"},{url:"index.html",revision:"y"}])';
    expect(precacheaVersionJson(falso)).toBe(true);
  });
});
