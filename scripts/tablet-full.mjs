/**
 * Prepara TODO para probar en una tablet real, en un solo comando.
 *
 *   1. Arranca los emuladores (Auth + Firestore) contra el proyecto `demo-hepa`.
 *   2. Espera a que estén listos.
 *   3. Siembra las cuentas de prueba y los datos ficticios.
 *   4. Construye el build con emuladores (`dist-emu/`).
 *   5. Sirve el preview en `http://localhost:4173` (solo localhost).
 *
 * Uso: npm run tablet:full
 * Ver docs/PRUEBA-TABLET.md para el procedimiento completo en la tablet.
 */
import { spawn, spawnSync } from 'node:child_process';

/** Puertos de los emuladores (deben coincidir con firebase.json). */
const AUTH_PORT = 9099;
const FIRESTORE_PORT = 8080;
const PREVIEW_PORT = 4173;

/** Ejecuta un comando y espera a que termine. */
function run(command, args, env = {}) {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, ...env },
  });
  if (result.status !== 0) {
    console.error(`\n⛔ Falló: ${command} ${args.join(' ')}\n`);
    process.exit(result.status ?? 1);
  }
}

/** Espera a que un puerto responda (máximo `timeoutMs`). */
async function waitForPort(port, timeoutMs = 90000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      await fetch(`http://127.0.0.1:${port}/`);
      return true;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  return false;
}

async function main() {
  console.log('\n▶ Arrancando emuladores (Auth + Firestore)…\n');
  const emulators = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['firebase', 'emulators:start', '--only', 'auth,firestore', '--project', 'demo-hepa'],
    { stdio: 'inherit', shell: true },
  );

  // Al cerrar este script se apagan los emuladores.
  const cleanup = () => {
    try {
      emulators.kill();
    } catch {
      // ya estaba cerrado
    }
  };
  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });
  process.on('exit', cleanup);

  console.log('▶ Esperando a que los emuladores estén listos…');
  const authReady = await waitForPort(AUTH_PORT);
  const firestoreReady = await waitForPort(FIRESTORE_PORT);
  if (!authReady || !firestoreReady) {
    console.error('\n⛔ Los emuladores no arrancaron. Revisa que Java esté instalado y los puertos libres.\n');
    cleanup();
    process.exit(1);
  }
  console.log('  Emuladores listos.\n');

  console.log('▶ Creando cuentas de prueba…\n');
  run(process.platform === 'win32' ? 'node.exe' : 'node', ['scripts/seed-emulator-users.mjs']);

  console.log('\n▶ Sembrando datos ficticios…\n');
  run(
    process.platform === 'win32' ? 'node.exe' : 'node',
    ['scripts/seed-emulator.mjs'],
    { FIRESTORE_EMULATOR_HOST: `127.0.0.1:${FIRESTORE_PORT}` },
  );

  console.log('\n▶ Construyendo el build con emuladores…\n');
  run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build:emu']);

  console.log(`
──────────────────────────────────────────────────────────────────────
 Todo listo para la tablet
──────────────────────────────────────────────────────────────────────
  En la PC:  chrome://inspect/#devices → Port forwarding
               ${PREVIEW_PORT} → localhost:${PREVIEW_PORT}
               ${AUTH_PORT} → localhost:${AUTH_PORT}
               ${FIRESTORE_PORT} → localhost:${FIRESTORE_PORT}

  o bien:    adb reverse tcp:${PREVIEW_PORT} tcp:${PREVIEW_PORT}
             adb reverse tcp:${AUTH_PORT} tcp:${AUTH_PORT}
             adb reverse tcp:${FIRESTORE_PORT} tcp:${FIRESTORE_PORT}

  En la tablet:  http://localhost:${PREVIEW_PORT}
──────────────────────────────────────────────────────────────────────
`);

  console.log('▶ Sirviendo la app en localhost…\n');
  const preview = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['vite', 'preview', '--outDir', 'dist-emu', '--port', String(PREVIEW_PORT), '--strictPort', '--host', '127.0.0.1'],
    { stdio: 'inherit', shell: true },
  );
  preview.on('close', (code) => {
    cleanup();
    process.exit(code ?? 0);
  });
}

main().catch((error) => {
  console.error('Error:', error.message);
  process.exit(1);
});
