/**
 * Servidor de `vite preview` para probar en una TABLET REAL por USB.
 *
 * Se sirve SOLO en localhost a propósito: la tablet accede mediante el
 * reenvío de puertos de `chrome://inspect` (o `adb reverse`), de modo que para
 * la tablet la app vive en `http://localhost:4173` → contexto seguro → la
 * cámara, el service worker y la instalación de la PWA funcionan.
 *
 * Uso: npm run tablet
 * Ver docs/PRUEBA-TABLET.md para el procedimiento completo.
 */
import { spawn } from 'node:child_process';

/** Puerto del preview (debe coincidir con el reenviado en la tablet). */
export const PREVIEW_PORT = 4173;
/** Puertos de los emuladores. */
export const AUTH_PORT = 9099;
export const FIRESTORE_PORT = 8080;

console.log(`
──────────────────────────────────────────────────────────────────────
 Prueba en tablet real (sin tocar producción)
──────────────────────────────────────────────────────────────────────
  App (build con emuladores):  http://localhost:${PREVIEW_PORT}
  Auth emulador:               localhost:${AUTH_PORT}
  Firestore emulador:          localhost:${FIRESTORE_PORT}

  En la PC:
    1) npm run emu        (en otra terminal)
    2) npm run seed       (datos de prueba)
    3) chrome://inspect/#devices → Port forwarding:
         ${PREVIEW_PORT} → localhost:${PREVIEW_PORT}
         ${AUTH_PORT} → localhost:${AUTH_PORT}
         ${FIRESTORE_PORT} → localhost:${FIRESTORE_PORT}
    4) En la tablet abre: http://localhost:${PREVIEW_PORT}

  Alternativa sin DevTools:
    adb reverse tcp:${PREVIEW_PORT} tcp:${PREVIEW_PORT}
    adb reverse tcp:${AUTH_PORT} tcp:${AUTH_PORT}
    adb reverse tcp:${FIRESTORE_PORT} tcp:${FIRESTORE_PORT}
──────────────────────────────────────────────────────────────────────
`);

const preview = spawn(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  [
    'vite', 'preview',
    '--outDir', 'dist-emu',
    '--port', String(PREVIEW_PORT),
    '--strictPort',
    // Solo localhost: el acceso de la tablet es EXCLUSIVAMENTE por el reenvío
    // de puertos por USB, nunca por la red local.
    '--host', '127.0.0.1',
  ],
  { stdio: 'inherit', shell: true },
);

preview.on('close', (code) => process.exit(code ?? 0));
