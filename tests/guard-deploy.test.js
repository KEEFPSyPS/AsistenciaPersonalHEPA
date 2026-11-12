/**
 * Pruebas del guard de despliegue: las barreras que faltaban el 8-nov-2026.
 *
 * - `.firebaserc` sin alias `default` (un `firebase deploy` a secas debe fallar).
 * - `--project` siempre explícito.
 * - Rechazo de cualquier forma de borrar índices (`--force`, `firebase.json`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  STRAY_COMMAND_FILES,
  buildDeployCommand,
  checkFirebaseJsonForce,
  checkFirebaserc,
  checkGuardArguments,
  indexDeletionWarnings,
  strayConfigWarnings,
} from '../scripts/guard-deploy.mjs';

const PROD = 'asistenciabecarioshepa';

describe('guard-deploy · .firebaserc', () => {
  it('el .firebaserc real NO tiene alias default y sí "production"', () => {
    const rc = JSON.parse(fs.readFileSync(path.resolve('.firebaserc'), 'utf8'));
    expect(rc.projects.production).toBe(PROD);
    expect(rc.projects.default).toBeUndefined();
  });

  it('rechaza un .firebaserc con alias default', () => {
    const problems = checkFirebaserc({ projects: { default: PROD, production: PROD } }, PROD);
    expect(problems.join(' ')).toContain('alias "default"');
  });

  it('rechaza un .firebaserc sin alias production', () => {
    const problems = checkFirebaserc({ projects: { otra: PROD } }, PROD);
    expect(problems.join(' ')).toContain('alias "production"');
  });

  it('acepta el .firebaserc correcto', () => {
    expect(checkFirebaserc({ projects: { production: PROD } }, PROD)).toEqual([]);
  });
});

describe('guard-deploy · borrado de índices', () => {
  it('prohíbe --force, -f y --non-interactive', () => {
    expect(checkGuardArguments(['firestore', '--force']).length).toBe(1);
    expect(checkGuardArguments(['firestore', '-f']).length).toBe(1);
    expect(checkGuardArguments(['firestore', '--non-interactive']).length).toBe(1);
    expect(checkGuardArguments(['firestore', '--FORCE']).length).toBe(1);
  });

  it('acepta los argumentos normales del guard', () => {
    expect(checkGuardArguments(['firestore', '--confirmo-despliegue-a-produccion'])).toEqual([]);
  });

  it('rechaza firebase.json que fuerce el borrado de índices', () => {
    expect(checkFirebaseJsonForce({ firestore: { rules: 'firestore.rules', force: true } }).length).toBe(1);
    expect(checkFirebaseJsonForce({ firestore: [{ rules: 'r', deleteMissingIndexes: true }] }).length).toBe(1);
    expect(checkFirebaseJsonForce({ firestore: { rules: 'firestore.rules', indexes: 'firestore.indexes.json' } })).toEqual([]);
  });

  it('avisa del borrado cuando no hay índices declarados y sí en producción', () => {
    const warnings = indexDeletionWarnings([]);
    expect(warnings.join(' ')).toContain('la respuesta es NO');
    expect(warnings.join(' ')).toContain('--force');
    expect(indexDeletionWarnings([{ collectionGroup: 'x' }])).toEqual([]);
  });
});

describe('guard-deploy · comando de despliegue', () => {
  it('siempre lleva --project explícito y nunca --force', () => {
    const args = buildDeployCommand(['hosting', 'firestore'], PROD);
    expect(args).toEqual(['deploy', '--only', 'hosting,firestore', '--project', PROD]);
    expect(args).not.toContain('--force');
    expect(args).not.toContain('--non-interactive');
  });

  it('sin proyecto lanza: nunca se despliega «al default»', () => {
    expect(() => buildDeployCommand(['firestore'], '')).toThrow(/--project/);
  });
});

describe('guard-deploy · copias sueltas de configuración', () => {
  it('avisa si existe un firebase.revert.json u otra copia', () => {
    const warnings = strayConfigWarnings((file) => file === 'firebase.revert.json');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('firebase.revert.json');
    expect(STRAY_COMMAND_FILES).toContain('firebase.revert.json');
  });

  it('sin copias no avisa', () => {
    expect(strayConfigWarnings(() => false)).toEqual([]);
  });
});
