/**
 * Compara las reglas PUBLICADAS (guardadas a mano desde la consola) con el
 * `firestore.rules` del repositorio. Solo lee archivos locales.
 *
 * Uso:
 *   node scripts/compare-published-rules.mjs rules-backup/PUBLICADAS-AAAA-MM-DD.rules
 *   npm run rules:compare -- rules-backup/PUBLICADAS-AAAA-MM-DD.rules
 *
 * Salida: 0 si son iguales ignorando espacios; 1 si difieren (muestra la
 * primera línea distinta y las líneas `allow ...` que no coinciden).
 */
import fs from 'node:fs';

const publishedPath = process.argv[2] ?? '';
if (!publishedPath) {
  console.error('Falta la ruta del archivo publicado, por ejemplo:');
  console.error('  npm run rules:compare -- rules-backup/PUBLICADAS-2026-11-08.rules');
  process.exit(1);
}
if (!fs.existsSync(publishedPath)) {
  console.error(`No existe ${publishedPath}.`);
  console.error('Pega ahí el contenido de Firebase Console → Firestore → Reglas.');
  process.exit(1);
}

const local = fs.readFileSync('firestore.rules', 'utf8');
const published = fs.readFileSync(publishedPath, 'utf8');

const normalize = (text) => text.replace(/\s+/g, ' ').trim();
const same = normalize(local) === normalize(published);

/** Líneas de permiso, normalizadas, para comparar comportamiento. */
function allowLines(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.startsWith('allow ') || line.includes('allow '));
}

console.log(`\nComparación de reglas\n`);
console.log(`  local:      firestore.rules (${local.length} caracteres)`);
console.log(`  publicado:  ${publishedPath} (${published.length} caracteres)\n`);

if (same) {
  console.log('✅ Son IDÉNTICAS (ignorando espacios y saltos de línea).');
  console.log('   Lo publicado coincide con el repositorio: no falta ningún cambio de reglas.\n');
  process.exit(0);
}

const localLines = local.split(/\r?\n/);
const publishedLines = published.split(/\r?\n/);
const firstDiff = localLines.findIndex((line, index) => line.trim() !== (publishedLines[index] ?? '').trim());
console.log(`⛔ DIFIEREN. Primera diferencia en la línea ${firstDiff + 1}:`);
console.log(`   local:     ${(localLines[firstDiff] ?? '').trim().slice(0, 120)}`);
console.log(`   publicado: ${(publishedLines[firstDiff] ?? '').trim().slice(0, 120)}\n`);

const localAllows = new Set(allowLines(local));
const publishedAllows = new Set(allowLines(published));
const onlyPublished = [...publishedAllows].filter((line) => !localAllows.has(line));
const onlyLocal = [...localAllows].filter((line) => !publishedAllows.has(line));

if (onlyPublished.length > 0) {
  console.log('Permisos que están PUBLICADOS y NO en el repositorio:');
  onlyPublished.forEach((line) => console.log(`   + ${line}`));
  console.log('');
}
if (onlyLocal.length > 0) {
  console.log('Permisos que están en el REPOSITORIO y no publicados:');
  onlyLocal.forEach((line) => console.log(`   - ${line}`));
  console.log('');
}
if (localAllows.size === 0 || publishedAllows.size === 0) {
  console.log('Aviso: no se pudieron leer líneas "allow" en alguno de los archivos.\n');
}
process.exit(1);
