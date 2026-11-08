/**
 * Verifica que todos los archivos de texto del proyecto estén en UTF-8
 * válido, SIN BOM y sin mojibake (doble codificación).
 *
 * Uso: node tools/check-encoding.mjs
 * Sale con código 1 si encuentra algún problema.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'img', '.firebase']);
const EXTENSIONS = new Set(['.html', '.css', '.js', '.mjs', '.json', '.md']);

const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.gitignore') continue;
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (EXTENSIONS.has(path.extname(entry.name).toLowerCase())) files.push(full);
  }
}
walk(ROOT);

const problems = [];
for (const file of files) {
  const bytes = fs.readFileSync(file);
  const relative = path.relative(ROOT, file).replace(/\\/g, '/');
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    problems.push(`${relative}: tiene BOM UTF-8 (debe guardarse sin BOM)`);
  }
  const text = bytes.toString('utf8');
  if (text.includes('\uFFFD')) {
    problems.push(`${relative}: contiene caracteres de reemplazo (U+FFFD), no es UTF-8 válido`);
  }
  const mojibake = text.match(/Ã[\u0080-\u00BF\u0152-\u0178\u2013-\u203A]|Â[\u00A0-\u00BF]/g);
  if (mojibake) {
    problems.push(`${relative}: posible mojibake (${mojibake.slice(0, 3).join(', ')})`);
  }
}

if (problems.length === 0) {
  console.log(`Codificación correcta: ${files.length} archivos en UTF-8 sin BOM.`);
} else {
  console.log(`Se encontraron ${problems.length} problemas:`);
  problems.forEach((problem) => console.log(` - ${problem}`));
  process.exitCode = 1;
}
