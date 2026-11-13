import { defineConfig } from 'vitest/config';

/**
 * Configuración de Vitest SOLO para las pruebas unitarias.
 *
 * Existe por una razón concreta: Vite sustituye `process.env.TZ` por "UTC" en
 * `define`, y un `process.env.TZ = ...` dentro de una prueba NO puede cambiar
 * la zona del proceso a esas alturas. Aquí se ELIMINA esa sustitución, de modo
 * que `TZ` llega al proceso tal cual y las pruebas de zona horaria
 * (`npm run test:tz`) ejecutan la MISMA prueba con TZ=UTC,
 * TZ=America/Los_Angeles y TZ=America/Mexico_City.
 *
 * Vitest busca `vitest.config.*` antes que `vite.config.*`, así que esta
 * configuración tiene prioridad y no toca la build ni las pruebas de reglas
 * (`vitest.rules.config.js` / `vitest.auditoria.config.js`).
 *
 * Las dos constantes de build se definen aquí igual que en `vite.config.js`
 * para que los módulos se comporten como en un build de producción.
 */
export default defineConfig({
  define: {
    // Sin `process.env.TZ: 'UTC'`: la zona del proceso la decide el llamador.
    __USE_EMULATORS__: JSON.stringify(false),
    __EMULATOR_PROJECT__: JSON.stringify(''),
  },
  test: {
    // `npm run test` ejecuta solo las unitarias; `npm run test:rules` las de reglas.
    include: ['tests/**/*.test.js'],
    exclude: [
      'tests/rules/**',
      'tests/auditoria/**',
      'tests/bloque5-reglas.test.js',
      'node_modules/**',
      'dist/**',
    ],
    testTimeout: 20000,
    hookTimeout: 60000,
  },
});
