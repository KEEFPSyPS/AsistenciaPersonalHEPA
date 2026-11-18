/**
 * Comprobaciones de la build de DEPURACIÓN (local, con sourcemaps).
 *
 * La build de depuración (`npm run build:debug` → `dist-debug/`) existe para
 * leer una traza de producción (`index-XXXX.js:127:6406`) en el código fuente.
 * Como esos `.map` contienen TODO el fuente, la única garantía que importa es
 * la del despliegue: `guard-deploy` debe rechazar cualquier `dist/` con `.map`
 * o con marcas de depuración.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Crea un `dist/` temporal con los archivos indicados. */
function makeDist(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hepa-guard-'));
  const assets = path.join(dir, 'dist', 'assets');
  fs.mkdirSync(assets, { recursive: true });
  fs.writeFileSync(path.join(dir, 'dist', 'index.html'), '<!doctype html><title>x</title>');
  const files = {
    'dist/assets/index-ABC.js': 'const projectId = "asistenciabecarioshepa";',
    'dist/assets/sw.js': 'self.addEventListener("install", () => {});',
    ...extra,
  };
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

describe('guard-deploy: la build de depuración nunca se despliega', () => {
  it('rechaza un dist/ con sourcemaps (.map)', async () => {
    const { checkBuildArtifact } = await import('../scripts/guard-deploy.mjs');
    const dir = makeDist({ 'dist/assets/index-ABC.js.map': '{"version":3}' });
    expect(checkBuildArtifact({ dir }).join(' ')).toMatch(/\.map/);
  });

  it('rechaza un chunk que apunta a su mapa aunque el .map no esté en la carpeta', async () => {
    const { checkBuildArtifact } = await import('../scripts/guard-deploy.mjs');
    const dir = makeDist({
      'dist/assets/index-ABC.js': 'const projectId = "asistenciabecarioshepa";\n//# sourceMappingURL=index-ABC.js.map',
    });
    expect(checkBuildArtifact({ dir }).join(' ')).toMatch(/sourcemap/i);
  });

  it('rechaza una build etiquetada como depuración', async () => {
    const { checkBuildArtifact } = await import('../scripts/guard-deploy.mjs');
    const dir = makeDist({
      'dist/assets/index-ABC.js': 'const version = "1.0.0 (debug)"; const projectId = "asistenciabecarioshepa";',
    });
    expect(checkBuildArtifact({ dir }).join(' ')).toMatch(/debug/i);
  });

  it('acepta un dist/ de producción sin .map', async () => {
    const { checkBuildArtifact } = await import('../scripts/guard-deploy.mjs');
    expect(checkBuildArtifact({ dir: makeDist() })).toEqual([]);
  });

  it('la carpeta de la build de depuración no es la de producción', async () => {
    const build = fs.readFileSync('scripts/build.mjs', 'utf8');
    expect(build).toMatch(/dist-debug/);
    // El modo debug escribe en dist-debug: nunca en dist/.
    expect(build).toMatch(/outDir = isDebug \? 'dist-debug'/);
  });
});

