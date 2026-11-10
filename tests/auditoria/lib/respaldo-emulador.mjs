/**
 * Atajo multiplataforma: respaldo del EMULADOR con el script real.
 *
 * `scripts/backup-export.mjs` exige `FIRESTORE_EMULATOR_HOST` y un proyecto
 * `demo-*`. Este envoltorio fija esas variables para que funcione igual en
 * PowerShell y en bash (npm run backup:audit).
 *
 *   npm run backup:audit   → respaldos-auditoria/<fecha>/
 */
import { spawnSync } from 'node:child_process';

const result = spawnSync(
  process.execPath,
  ['scripts/backup-export.mjs', '--project', 'demo-hepa', '--out', 'respaldos-auditoria'],
  {
    stdio: 'inherit',
    env: { ...process.env, FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' },
  },
);
process.exit(result.status ?? 1);
