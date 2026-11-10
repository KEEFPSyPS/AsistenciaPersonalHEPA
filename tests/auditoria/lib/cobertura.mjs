/**
 * Reporte de COBERTURA DE REGLAS del emulador de Firestore (ruleCoverage).
 *
 * El emulador de Firestore expone el mapa de expresiones de `firestore.rules`
 * que se evaluaron durante la sesión en:
 *
 *     GET http://127.0.0.1:8080/emulator/v1/projects/<projectId>:ruleCoverage
 *
 * La respuesta trae DOS cosas:
 *   - `rules.files[0].content`: el texto de las reglas cargadas.
 *   - `report`: árbol de nodos con `sourcePosition { line, column }` de cada
 *     expresión evaluada (`children` para subexpresiones).
 *
 * Este módulo convierte ese JSON en una lista legible de nodos NO ejercitados
 * (los que no aparecen en el reporte) y genera un informe de texto.
 *
 * Uso directo (con el emulador corriendo):
 *     node tests/auditoria/lib/cobertura.mjs --project demo-hepa --port 8080
 */
import fs from 'node:fs';

/** Descarga el reporte de cobertura del emulador. */
export async function fetchRuleCoverage({ host = '127.0.0.1', port = 8080, projectId = 'demo-hepa' } = {}) {
  const url = `http://${host}:${port}/emulator/v1/projects/${projectId}:ruleCoverage`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`El emulador respondió ${response.status} en ${url}`);
  }
  return response.json();
}

/** Recorre el árbol del reporte y devuelve el conjunto de "linea:columna". */
export function evaluatedPositions(report) {
  const seen = new Set();
  const walk = (node) => {
    if (!node) return;
    // Extrae line y column de cada `sourcePosition`, que el emulador entrega
    // como objeto o como texto de proto JSON.
    const position = parsePosition(typeof node === 'string' ? node : node.sourcePosition);
    if (position) seen.add(`${position.line}:${position.column}`);
    (node.children ?? []).forEach(walk);
  };
  (report ?? []).forEach(walk);
  return seen;
}

/**
 * El emulador devuelve las posiciones DENTRO de un objeto de proto JSON, que
 * al pasar por `JSON.parse` llega como texto:
 *   "sourcePosition":"@{line=40; column=14; currentOffset=2000; endOffset=2019}"
 * Esta función extrae `line` y `column` de ese formato.
 * @param {unknown} raw
 * @returns {{line:number, column:number}|null}
 */
export function parsePosition(raw) {
  if (raw && typeof raw === 'object') {
    const line = Number(raw.line);
    const column = Number(raw.column ?? 0);
    return Number.isFinite(line) && line > 0 ? { line, column } : null;
  }
  if (typeof raw !== 'string') return null;
  const line = /\bline=(\d+)/.exec(raw);
  const column = /\bcolumn=(\d+)/.exec(raw);
  if (!line) return null;
  return { line: Number(line[1]), column: column ? Number(column[1]) : 0 };
}

/**
 * Devuelve el texto de la línea con su número, para citar el hallazgo.
 * @param {string} content reglas completas
 * @param {number} line número de línea (1-based)
 */
export function lineText(content, line) {
  return (content.split(/\r?\n/)[line - 1] ?? '').trim();
}

/**
 * Lista los nodos evaluables (reglas `allow` y sus condiciones) que NO se
 * ejercitaron en la sesión de pruebas.
 *
 * Se consideran "evaluables" las líneas de las reglas que declaran un
 * `allow` o una función de utilidad; todo lo demás (comentarios y cierres)
 * queda fuera del informe.
 */
export function uncoveredNodes(coverage) {
  const content = coverage?.rules?.files?.[0]?.content ?? '';
  const evaluated = evaluatedPositions(coverage?.report);
  const lines = content.split(/\r?\n/);
  const nodes = [];
  lines.forEach((text, index) => {
    const line = index + 1;
    if (/\ballow\s+/.test(text) && !evaluated.has(`${line}:0`)) {
      nodes.push({ line, text: lineText(content, line), kind: 'allow' });
    }
  });
  return nodes;
}

/** Genera el informe de texto que se guarda en el expediente de auditoría. */
export function buildCoverageReport(coverage, { projectId = 'demo-hepa', title = '' } = {}) {
  const content = coverage?.rules?.files?.[0]?.content ?? '';
  const evaluated = evaluatedPositions(coverage?.report);
  const allowLines = content
    .split(/\r?\n/)
    .map((text, index) => ({ line: index + 1, text }))
    .filter(({ text }) => /\ballow\s+/.test(text));

  const out = [];
  out.push(`# Cobertura de reglas (ruleCoverage) — ${title || projectId}`);
  out.push('');
  out.push(`Nodos evaluados en esta sesión: ${evaluated.size}`);
  out.push(`Sentencias \`allow\` en firestore.rules: ${allowLines.length}`);
  out.push('');
  out.push('| Línea | Sentencia | ¿Evaluada? |');
  out.push('|---|---|---|');
  allowLines.forEach(({ line, text }) => {
    // Una sentencia `allow` se considera ejercitada si aparece cualquier
    // posición evaluada en su línea (la columna exacta depende del acceso).
    const touched = Array.from(evaluated).some((key) => key.startsWith(`${line}:`));
    out.push(`| ${line} | \`${text.trim()}\` | ${touched ? 'sí' : 'NO'} |`);
  });
  return out.join('\n');
}

/* --------------------------- Ejecución directa --------------------------- */
const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('tests/auditoria/lib/cobertura.mjs');
if (isMain) {
  const argOf = (name, fallback) => {
    const index = process.argv.indexOf(`--${name}`);
    return index === -1 ? fallback : process.argv[index + 1];
  };
  const projectId = argOf('project', 'demo-hepa');
  const port = Number(argOf('port', 8080));
  const coverage = await fetchRuleCoverage({ port, projectId });
  const text = buildCoverageReport(coverage, { projectId });
  const outFile = argOf('out', '');
  if (outFile) {
    fs.writeFileSync(outFile, `${text}\n`, 'utf8');
    console.log(`Informe escrito en ${outFile}`);
  } else {
    console.log(text);
  }
  // Mensaje explícito: si el contador es 201 sin haber ejecutado pruebas, la
  // sesión del emulador conservaba el reporte de una ejecución anterior.
  console.log('Nodos evaluados:', evaluatedPositions(coverage?.report).size);
  if (outFile && evaluatedPositions(coverage?.report).size === 201) {
    console.log('\nNOTA: el reporte trae 201 nodos porque el emulador ya evaluó las\n'
      + 'reglas al cargarlas (arranque en frío). Ejecuta la suite de auditoría con\n'
      + 'el emulador recién arrancado para ver qué añaden tus pruebas.\n');
  }
}
