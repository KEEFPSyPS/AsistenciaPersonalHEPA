import { defineConfig } from 'vitest/config';

/**
 * Configuración de Vitest para las PRUEBAS DE REGLAS de Firestore.
 *
 * Se ejecutan contra el emulador (`npm run test:rules`), que arranca con
 * `firebase emulators:exec` y carga `firestore.rules` (las reglas reales,
 * las mismas que se desplegarán en producción).
 */
export default defineConfig({
  test: {
    include: ['tests/rules/**/*.test.js', 'tests/bloque5-reglas.test.js'],
    exclude: ['node_modules/**', 'dist/**'],
    // El emulador tarda en arrancar y cada prueba hace varias peticiones.
    testTimeout: 30000,
    hookTimeout: 60000,
    fileParallelism: false,
    reporters: ['default'],
  },
});
