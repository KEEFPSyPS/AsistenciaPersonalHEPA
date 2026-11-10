import { defineConfig } from 'vitest/config';

/**
 * Configuración de Vitest para las PRUEBAS DE AUDITORÍA.
 *
 * Incluye TODAS las pruebas del proyecto (`tests/**`), incluidas las de
 * `tests/auditoria/`, contra el emulador de Firestore con las reglas REALES.
 *
 * Se ejecuta con `npm run audit:rules`, que arranca el emulador con
 * `firebase emulators:exec`. No forma parte de `npm test` (suite normal) para
 * no depender del emulador en el día a día.
 *
 * `define` replica las constantes de build que inyecta Vite (vite.config.js):
 * sin ellas, los módulos que leen `__USE_EMULATORS__` fallan al importarse
 * desde un archivo que no pasa por vite.config.js.
 */
export default defineConfig({
  define: {
    __USE_EMULATORS__: JSON.stringify(false),
    __EMULATOR_PROJECT__: JSON.stringify(''),
  },
  test: {
    include: ['tests/**/*.test.js'],
    exclude: ['node_modules/**', 'dist/**', 'dist-emu/**'],
    testTimeout: 30000,
    hookTimeout: 90000,
    fileParallelism: false,
    reporters: ['default'],
    // La prueba de respaldo/restauración usa el Admin SDK, no el entorno de
    // reglas: escribe y borra el contenido del EMULADOR completo.
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
  },
});
