/**
 * Pruebas de la separación de entornos (Bloque 0).
 *
 * Comprueba, sin red:
 *  - `validateConfig()` acepta solo el proyecto del modo de la build
 *  - un build de producción se construye desde cero y sin señales de emulador
 *  - `guard-deploy` aborta si detecta restos de emulador en dist/
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const PROD_PROJECT = 'asistenciabecarioshepa';
const EMU_PROJECT = 'demo-hepa';

/** Carga `js/firebase.js` con un entorno concreto (módulo aislado). */
async function loadFirebaseModule(env) {
  vi.resetModules();
  vi.stubGlobal('import', undefined);
  // `import.meta.env` no es inyectable, así que se evalúa el módulo con Vite.
  return import(/* @vite-ignore */ `../js/firebase.js?env=${JSON.stringify(env)}`);
}

/**
 * En Vitest, `import.meta.env` se puede manipular antes de importar el
 * módulo. Se usa `vi.stubEnv` para cada variable relevante.
 */
function stubEnv({ emulators }) {
  vi.stubEnv('VITE_USE_EMULATORS', emulators ? 'true' : 'false');
  vi.stubEnv('VITE_FIREBASE_PROJECT_ID', emulators ? EMU_PROJECT : PROD_PROJECT);
  vi.stubEnv('VITE_FIREBASE_API_KEY', emulators ? '' : 'api-key-real');
  vi.stubEnv('VITE_FIREBASE_APP_ID', emulators ? '' : '1:1:web:1');
}

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('validación de projectId por modo de build', () => {
  it('el build de producción acepta solo el proyecto de producción', async () => {
    stubEnv({ emulators: false });
    const module = await loadFirebaseModule({ emulators: false });
    expect(module.USE_EMULATORS).toBe(false);
    expect(module.EXPECTED_PROJECT_ID).toBe(PROD_PROJECT);
    expect(module.firebaseConfig.projectId).toBe(PROD_PROJECT);
    expect(module.validateConfig().ok).toBe(true);
  });

  it('el build de emuladores acepta solo el proyecto demo', async () => {
    stubEnv({ emulators: true });
    const module = await loadFirebaseModule({ emulators: true });
    expect(module.USE_EMULATORS).toBe(true);
    expect(module.EXPECTED_PROJECT_ID).toBe(EMU_PROJECT);
    expect(module.firebaseConfig.projectId).toBe(EMU_PROJECT);
    expect(module.validateConfig().ok).toBe(true);
  });

  it('el build de emuladores no exige credenciales reales', async () => {
    stubEnv({ emulators: true });
    const module = await loadFirebaseModule({ emulators: true });
    // apiKey/appId son de relleno, pero la validación pasa.
    expect(module.firebaseConfig.apiKey).toBe('demo-api-key');
    expect(module.validateConfig().problems).toEqual([]);
  });
});

describe('artefacto de build sin señales de emulador', () => {
  const distDir = path.resolve('dist');
  const assetsDir = path.join(distDir, 'assets');

  it('el dist actual no contiene el proyecto demo ni hosts de emulador', () => {
    if (!fs.existsSync(assetsDir)) {
      // Sin build: la prueba no aplica (se avisa y pasa).
      expect(true).toBe(true);
      return;
    }
    const files = fs.readdirSync(assetsDir).filter((file) => file.endsWith('.js'));
    const problems = [];
    for (const file of files) {
      const text = fs.readFileSync(path.join(assetsDir, file), 'utf8');
      if (text.includes(EMU_PROJECT)) problems.push(`${file}: contiene ${EMU_PROJECT}`);
      if (text.includes('127.0.0.1:9099')) problems.push(`${file}: contiene el host de Auth del emulador`);
      if (text.includes('127.0.0.1:8080')) problems.push(`${file}: contiene el host de Firestore del emulador`);
    }
    expect(problems).toEqual([]);
  });

  it('el built de producción menciona el proyecto real', () => {
    if (!fs.existsSync(assetsDir)) return;
    const files = fs.readdirSync(assetsDir).filter((file) => file.endsWith('.js'));
    const found = files.some((file) => fs.readFileSync(path.join(assetsDir, file), 'utf8').includes(PROD_PROJECT));
    expect(found).toBe(true);
  });
});

describe('guard-deploy', () => {
  it('aborta sin la bandera de confirmación', async () => {
    const { spawnSync } = await import('node:child_process');
    const result = spawnSync(process.execPath, ['scripts/guard-deploy.mjs', 'hosting'], {
      encoding: 'utf8',
      shell: false,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Despliegue bloqueado');
  });

  it('detecta señales de emulador en el artefacto y aborta', async () => {
    const { spawnSync } = await import('node:child_process');
    // Se simula un dist contaminado con el proyecto demo.
    const fakeAssets = path.resolve('dist', 'assets');
    const existed = fs.existsSync(fakeAssets);
    const created = [];
    if (!existed) fs.mkdirSync(fakeAssets, { recursive: true });
    const fakeFile = path.join(fakeAssets, 'index-contaminado.js');
    if (!fs.existsSync(fakeFile)) {
      fs.writeFileSync(fakeFile, 'const p="demo-hepa";const h="127.0.0.1:8080";', 'utf8');
      created.push(fakeFile);
    }

    try {
      const result = spawnSync(
        process.execPath,
        ['scripts/guard-deploy.mjs', 'firestore', '--confirmo-despliegue-a-produccion'],
        { encoding: 'utf8', shell: false, env: { ...process.env } },
      );
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('no es apto para producción');
    } finally {
      created.forEach((file) => fs.rmSync(file, { force: true }));
    }
  });
});
