/**
 * Compone el CSS estático que se sirve en `public/css/app.css`.
 *
 * Los estilos viven en `css/` (fuente) y este script los concatena en un
 * único archivo dentro de `public/`, de modo que el navegador pueda pintar
 * el kiosco sin esperar al bundle de JavaScript (mejora el LCP).
 *
 * Uso: node tools/build-css.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SOURCE = path.join(ROOT, 'css');
const TARGET = path.join(ROOT, 'public', 'css', 'app.css');

const FILES = ['tokens.css', 'base.css', 'components.css', 'views.css'];

const banner = `/* Generado por tools/build-css.mjs — no editar a mano.
   Fuente: css/tokens.css, css/base.css, css/components.css, css/views.css */\n\n`;

const parts = FILES.map((file) => {
  const full = path.join(SOURCE, file);
  const content = fs.readFileSync(full, 'utf8');
  return `/* === ${file} === */\n${content}`;
});

fs.mkdirSync(path.dirname(TARGET), { recursive: true });
fs.writeFileSync(TARGET, banner + parts.join('\n\n'), 'utf8');

const size = fs.statSync(TARGET).size;
console.log(`CSS generado: public/css/app.css (${(size / 1024).toFixed(1)} KB)`);
