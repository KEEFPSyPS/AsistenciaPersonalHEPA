import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Modo de la build: `true` solo cuando el script de build lo pide (emuladores).
 * Se inyecta como constante para que Vite ELIMINE por tree-shaking la rama de
 * código que no corresponde. Sin esto, un build de producción seguía
 * conteniendo las credenciales y el projectId del modo de pruebas.
 */
const useEmulators = process.env.VITE_USE_EMULATORS === 'true';

/**
 * Configuración de Vite para el Sistema de Control de Asistencia HEPA.
 *
 * - Todo el SDK y las librerías se empaquetan localmente (sin CDN).
 * - `base: './'` permite servir la app desde Firebase Hosting o desde
 *   cualquier subcarpeta sin cambiar rutas.
 * - La PWA usa Workbox para el precache versionado del app shell.
 *
 * IMPORTANTE: NO se cachean las peticiones a Firestore ni a Authentication
 * (firestore.googleapis.com, identitytoolkit.googleapis.com,
 * securetoken.googleapis.com). De eso se encargan el SDK y su IndexedDB:
 * interceptarlas rompería la cola offline y la sesión.
 */
export default defineConfig({
  base: './',
  /*
   * `__USE_EMULATORS__` se reemplaza por `true`/`false` en tiempo de build.
   * Así el minificador elimina la rama no usada y un build de producción no
   * contiene ni las credenciales ni el projectId del modo de pruebas.
   */
  define: {
    __USE_EMULATORS__: JSON.stringify(useEmulators),
    // En producción queda como cadena vacía: el minificador elimina la rama.
    __EMULATOR_PROJECT__: JSON.stringify(useEmulators ? 'demo-hepa' : ''),
  },
  server: {
    port: 5173,
    open: true,
  },
  build: {
    outDir: 'dist',
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
  plugins: [
    VitePWA({
      // Sin recargas automáticas: la app avisa y el usuario decide.
      registerType: 'prompt',
      injectRegister: false,
      // El manifest se mantiene a mano en public/manifest.json.
      manifest: false,
      includeAssets: ['img/Logo_HEPA.webp', 'img/icons/*.png', 'robots.txt'],
      workbox: {
        // Precache de TODO el build: incluye los chunks dinámicos
        // (html5-qrcode, jspdf, xlsx, qrcode), el CSS estático y los íconos.
        globPatterns: ['**/*.{js,css,html,webp,png,svg,woff2,json,txt}'],
        /*
         * 1.0.1: `version.json` NUNCA se precachea. Lo escribe `scripts/build.mjs`
         * después de la build y la app lo consulta con marca de tiempo
         * (`version.json?t=…`, `cache: 'no-store'`): si estuviera en el precache,
         * el service worker devolvería la versión antigua y el aviso de
         * «versión nueva» no aparecería hasta el siguiente despliegue.
         * Se excluye de forma EXPLÍCITA para que no dependa del orden del build.
         */
        globIgnores: ['version.json'],
        // Los archivos grandes del build se precachean igual: la tablet debe
        // poder exportar reportes sin conexión.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        clientsClaim: false,
        skipWaiting: false,
        navigateFallback: 'index.html',
        // Nunca interceptar rutas de Firebase ni de la API.
        navigateFallbackDenylist: [/^\/__/],
        runtimeCaching: [
          {
            // Estáticos no versionados (íconos, logos): rápido y actualizado.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\.(?:webp|png|svg|woff2)$/.test(url.pathname),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'hepa-estaticos',
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
      devOptions: {
        // En desarrollo no se activa el SW para no interferir con el emulador.
        enabled: false,
      },
    }),
  ],
  test: {
    // Las pruebas de reglas necesitan el emulador y más tiempo.
    // `npm run test` ejecuta solo las unitarias; `npm run test:rules` las de reglas.
    include: ['tests/**/*.test.js'],
    // tests/rules y tests/auditoria se excluyen. `bloque5-reglas.test.js` vive en
    // tests/ pero SOLO se ejecuta con el emulador (npm run test:rules), porque
    // carga el diff propuesto de reglas en el emulador.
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
