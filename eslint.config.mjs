/**
 * Configuración PLANA de ESLint (v9) para el código de la app, las herramientas
 * de prueba y los scripts de build/despliegue.
 *
 * Reglas que NO son negociables:
 *  - `no-undef` en error: este proyecto ya tuvo un `subscribeLeaves is not
 *    defined` que llegó a producción porque nada comprobaba los identificadores.
 *  - `no-unused-vars` en error: un import olvidado suele ser la causa de que una
 *    función no exista donde se cree que sí.
 *  - `no-unsanitized/*` en error: la app pinta HTML con `innerHTML`; toda
 *    interpolación debe pasar por `escapeHtml` o por `textContent`.
 *  - `security/*` en error: revisa patrones peligrosos (eval, regex, Buffer…).
 *
 * No se usa ningún `extends` de presets de estilo: aquí solo importa que no se
 * cuele un error REAL (referencias rotas, variables sin usar, XSS). El formato
 * del código ya está fijado por las guías de cada módulo.
 */
import globals from 'globals';
import noUnsanitized from 'eslint-plugin-no-unsanitized';
import security from 'eslint-plugin-security';

/** Reglas compartidas por todo el código JavaScript del repositorio. */
const baseRules = {
  // --- Corrección (lo que habría evitado el fallo de producción) ---
  'no-undef': 'error',
  'no-unused-vars': ['error', {
    args: 'after-used',
    caughtErrors: 'none',
    ignoreRestSiblings: true,
    varsIgnorePattern: '^_',
  }],
  'no-redeclare': 'error',
  'no-dupe-keys': 'error',
  'no-unreachable': 'error',
  'no-const-assign': 'error',
  'no-use-before-define': ['error', { functions: false, classes: false, variables: false }],
  'no-shadow-restricted-names': 'error',
  'no-cond-assign': 'error',
  'no-self-assign': 'error',
  'no-useless-catch': 'error',
  'no-throw-literal': 'error',
  'valid-typeof': 'error',
  'use-isnan': 'error',
  'no-fallthrough': 'error',

  // --- Seguridad: HTML construido a mano ---
  'no-unsanitized/method': 'error',
  'no-unsanitized/property': 'error',

  // --- Seguridad: patrones peligrosos ---
  'security/detect-eval-with-expression': 'error',
  'security/detect-non-literal-fs-filename': 'off',
  'security/detect-object-injection': 'off',
  'security/detect-unsafe-regex': 'error',
  'security/detect-buffer-noassert': 'error',
  'security/detect-child-process': 'off',
  'security/detect-disable-mustache-escape': 'error',
  'security/detect-no-csrf-before-method-override': 'error',
  'security/detect-pseudoRandomBytes': 'error',
};

export default [
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'dist-emu/**',
      'dist-debug/**',
      'public/css/**',
      'screenshots/**',
      'respaldos*/**',
      'coverage/**',
      '*.min.js',
    ],
  },
  {
    // Código de la APP (navegador, módulos ES).
    files: ['js/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        // Constantes que inyecta Vite en tiempo de build (`vite.config.js`).
        __USE_EMULATORS__: 'readonly',
        __EMULATOR_PROJECT__: 'readonly',
      },
    },
    plugins: { 'no-unsanitized': noUnsanitized, security },
    rules: baseRules,
  },
  {
    // Pruebas unitarias (Vitest) y de reglas.
    files: ['tests/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
    },
    plugins: { 'no-unsanitized': noUnsanitized, security },
    rules: {
      ...baseRules,
      // En las pruebas se permiten variables sin usar marcadas con `_`.
      'no-unused-vars': ['error', { args: 'none', varsIgnorePattern: '^_' }],
    },
  },
  {
    // Herramientas de navegador y scripts de build/despliegue (Node).
    files: ['tools/**/*.mjs', 'scripts/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      // Las herramientas de Playwright evaluan funciones EN EL NAVEGADOR
      // (`page.evaluate(() => document…)`), así que sus globals son legítimos.
      globals: { ...globals.node, ...globals.browser },
    },
    plugins: { 'no-unsanitized': noUnsanitized, security },
    rules: baseRules,
  },
  {
    /*
     * Servicio de trabajadores auxiliares (Service Worker / Workbox): contexto
     * de worker, sin `window`.
     *
     * REGLA DE ORDEN (antes fallaba en silencio): en la configuración plana el
     * ÚLTIMO bloque que casa con un archivo es el que manda, y su
     * `languageOptions` se combina pero sus `rules` también. Como este bloque
     * va DESPUÉS del bloque general de `js/**`, si no declarara las reglas, el
     * archivo perdería `no-undef` y demás comprobaciones. Por eso lleva el
     * mismo `baseRules` y los plugins: aquí SOLO se amplían los globals
     * (se añaden los de service worker), sin debilitar ninguna regla.
     * Lo comprueba `tests/eslint-config.test.js`.
     */
    files: ['js/pwa/register-sw.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.serviceworker,
        __USE_EMULATORS__: 'readonly',
        __EMULATOR_PROJECT__: 'readonly',
      },
    },
    plugins: { 'no-unsanitized': noUnsanitized, security },
    rules: baseRules,
  },
];
