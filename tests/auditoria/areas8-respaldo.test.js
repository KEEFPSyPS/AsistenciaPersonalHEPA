/**
 * AREA 8 — Respaldo y restauración (ida y vuelta) contra el EMULADOR.
 *
 * Demuestra que `scripts/backup-export.mjs` + `scripts/restore-import.mjs`
 * reconstruyen la base exactamente igual: sembrar → respaldar → borrar todo →
 * restaurar → comparar campo a campo.
 *
 * Requiere el emulador con un proyecto `demo-*` (el script rechaza cualquier
 * otro). Forma parte de `npm run audit:rules`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ID, setupAuditEnv, teardownAuditEnv } from './helpers.js';

const FIXTURE = path.resolve('tests/auditoria/lib/fixture-emulador.mjs');
const BACKUP = path.resolve('scripts/backup-export.mjs');
const RESTORE = path.resolve('scripts/restore-import.mjs');
const OUT_ROOT = path.resolve('respaldos-auditoria');

/** Ejecuta un script con el entorno del emulador. */
function run(script, scriptArgs) {
  const result = spawnSync(process.execPath, [script, ...scriptArgs], {
    encoding: 'utf8',
    env: { ...process.env, FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080', GCLOUD_PROJECT: PROJECT_ID },
  });
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

let backupDir = '';

beforeAll(async () => {
  // El entorno de reglas unitarias no se usa aquí: los scripts usan el Admin
  // SDK contra el mismo emulador, así que basta con el emulador en marcha.
  await setupAuditEnv();
  fs.mkdirSync(OUT_ROOT, { recursive: true });
  const sembrar = run(FIXTURE, ['--accion', 'sembrar', '--project', PROJECT_ID]);
  expect(sembrar.status).toBe(0);
  const backup = run(BACKUP, ['--project', PROJECT_ID, '--out', OUT_ROOT]);
  expect(backup.status).toBe(0);
  backupDir = backup.stdout.match(/respaldos-auditoria\\[^\r\n]+/)?.[0] ?? '';
}, 120000);

afterAll(async () => {
  await teardownAuditEnv();
});

describe('A-030 · respaldo y restauración', () => {
  it('el respaldo incluye subcolecciones (permisos e incapacidades)', () => {
    expect(backupDir).not.toBe('');
    const dir = path.resolve(backupDir);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.counts['employees/HEPA-101/permisos']).toBe(1);
    expect(manifest.counts['employees/HEPA-101/incapacidades']).toBe(1);
    expect(manifest.totalDocuments).toBeGreaterThanOrEqual(19);
  });

  it('la restauración es DRY-RUN por defecto (no escribe nada)', () => {
    const dir = path.resolve(backupDir);
    run(FIXTURE, ['--accion', 'borrar', '--project', PROJECT_ID]);
    const dry = run(RESTORE, ['--project', PROJECT_ID, '--from', dir]);
    expect(dry.status).toBe(0);
    expect(dry.stdout).toContain('DRY-RUN');
    const after = run(FIXTURE, ['--accion', 'resumen', '--project', PROJECT_ID]);
    expect(after.stdout).toContain('TOTAL: 0');
  });

  it('restaura y verifica la ida y vuelta completa', () => {
    const dir = path.resolve(backupDir);
    const restore = run(RESTORE, ['--project', PROJECT_ID, '--from', dir, '--confirmo-restaurar', '--verificar']);
    expect(restore.status).toBe(0);
    expect(restore.stdout).toContain('documentos idénticos');
  });

  it('se niega a restaurar sin --confirmo-produccion en un proyecto real', () => {
    // Sin FIRESTORE_EMULATOR_HOST (el script la ignora para un proyecto real).
    const env = { ...process.env };
    delete env.FIRESTORE_EMULATOR_HOST;
    const result = spawnSync(process.execPath, [
      RESTORE, '--project', 'asistenciabecarioshepa', '--from', path.resolve(backupDir),
    ], { encoding: 'utf8', env });
    expect(result.status).toBe(1);
    expect(result.stderr + result.stdout).toContain('--confirmo-produccion');
  });

  it('se niega a usar el emulador con un proyecto que no es demo', () => {
    const result = run(RESTORE, ['--project', 'asistenciabecarioshepa', '--from', path.resolve(backupDir)]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Combinación contradictoria');
  });
});
