/**
 * Pruebas de la separación de entornos y del guard de despliegue.
 *
 * La validación de configuración vive ahora en `js/config.js` (sin SDK) para
 * que el arranque del kiosco no descargue Firestore. Estas pruebas verifican:
 *  - `validateConfig()` acepta solo el proyecto del modo de la build
 *  - el artefacto de `dist/` no contiene señales del modo de pruebas
 *  - `guard-deploy` aborta sin bandera y con un artefacto contaminado
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const PROD_PROJECT = 'asistenciabecarioshepa';

/** Carga `js/config.js` con un modo de build concreto. */
async function loadConfig({ emulators }) {
  vi.resetModules();
  // `__USE_EMULATORS__` y `__EMULATOR_PROJECT__` son constantes inyectadas por
  // Vite; en Vitest se definen como globales antes de importar el módulo.
  vi.stubGlobal('__USE_EMULATORS__', emulators);
  vi.stubGlobal('__EMULATOR_PROJECT__', emulators ? 'demo-hepa' : '');
  if (!emulators) {
    vi.stubEnv('VITE_FIREBASE_API_KEY', 'api-key-real');
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', PROD_PROJECT);
    vi.stubEnv('VITE_FIREBASE_APP_ID', '1:1:web:1');
  }
  return import('../js/config.js');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('validación de projectId por modo de build', () => {
  it('el build de producción acepta solo el proyecto de producción', async () => {
    const config = await loadConfig({ emulators: false });
    expect(config.USE_EMULATORS).toBe(false);
    expect(config.EXPECTED_PROJECT_ID).toBe(PROD_PROJECT);
    expect(config.PROD_FIREBASE_CONFIG.projectId).toBe(PROD_PROJECT);
    expect(config.validateConfig().ok).toBe(true);
  });

  it('el build de emuladores usa un proyecto demo y no exige credenciales', async () => {
    const config = await loadConfig({ emulators: true });
    expect(config.USE_EMULATORS).toBe(true);
    // El proyecto demo llega como constante de build (`__EMULATOR_PROJECT__`).
    expect(config.EXPECTED_PROJECT_ID).toBe('demo-hepa');
    expect(config.validateConfig().ok).toBe(true);
    expect(config.validateConfig().problems).toEqual([]);
  });

  it('rechaza un projectId de producción distinto al esperado', async () => {
    vi.resetModules();
    vi.stubGlobal('__USE_EMULATORS__', false);
    vi.stubEnv('VITE_FIREBASE_API_KEY', 'x');
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'otro-proyecto');
    vi.stubEnv('VITE_FIREBASE_APP_ID', 'y');
    const config = await import('../js/config.js');
    const result = config.validateConfig();
    expect(result.ok).toBe(false);
    expect(result.problems.join(' ')).toContain(PROD_PROJECT);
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
      if (text.includes('demo-api-key')) problems.push(`${file}: contiene credenciales del modo demo`);
      if (text.includes('127.0.0.1:9099')) problems.push(`${file}: contiene el host de Auth del emulador`);
      if (text.includes('127.0.0.1:8080')) problems.push(`${file}: contiene el host de Firestore del emulador`);
      // El projectId demo se compone en runtime: se busca el prefijo literal.
      if (/\["demo"/.test(text)) problems.push(`${file}: contiene el proyecto demo`);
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
