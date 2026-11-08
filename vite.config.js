import { defineConfig } from 'vite';

/**
 * Configuración de Vite para el Sistema de Control de Asistencia HEPA.
 * - Todo el SDK y las librerías se empaquetan localmente (sin CDN).
 * - `base: './'` permite servir la app desde Firebase Hosting o desde
 *   cualquier subcarpeta sin cambiar rutas.
 */
export default defineConfig({
  base: './',
  server: {
    port: 5173,
    open: true,
  },
  build: {
    outDir: 'dist',
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        // Las librerías pesadas de exportación y el lector QR viven en
        // chunks aparte para que el arranque del kiosco no las descargue.
        manualChunks: {
          firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore'],
        },
      },
    },
  },
});
