/**
 * Resume un reporte JSON de Lighthouse.
 * Uso: node tools/lighthouse-summary.mjs lh-mobile.json
 */
import fs from 'node:fs';

const file = process.argv[2] ?? 'lh-mobile.json';
const report = JSON.parse(fs.readFileSync(file, 'utf8'));
const categories = report.categories ?? {};
const rows = Object.entries(categories).map(([id, category]) => [
  category.title ?? id,
  Math.round((category.score ?? 0) * 100),
]);

console.log(`Reporte: ${file}`);
console.log(`URL: ${report.finalDisplayedUrl}`);
console.log('');
for (const [title, score] of rows) console.log(`${title.padEnd(18)} ${score}`);

const metrics = ['first-contentful-paint', 'largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift', 'speed-index'];
console.log('\nMétricas:');
for (const id of metrics) {
  const audit = report.audits?.[id];
  if (audit) console.log(`${id.padEnd(28)} ${audit.displayValue ?? ''}`);
}

const failed = Object.values(report.audits ?? {})
  .filter((audit) => audit.score !== null && audit.score < 1 && audit.scoreDisplayMode === 'binary')
  .map((audit) => audit.title);
console.log('\nAuditorías fallidas:');
failed.slice(0, 20).forEach((title) => console.log(` - ${title}`));
