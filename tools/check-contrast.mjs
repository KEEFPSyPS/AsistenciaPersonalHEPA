/**
 * Verifica el contraste de los pares de color de la interfaz según WCAG AA.
 *
 *   Texto normal  → 4.5:1 mínimo
 *   Texto grande  → 3:1 mínimo (≥ 24 px, o ≥ 18.66 px en negrita)
 *   Íconos/bordes → 3:1 mínimo (componentes de interfaz)
 *
 * Uso: node tools/check-contrast.mjs
 * Sale con código 1 si algún par no cumple.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const tokensPath = path.join(ROOT, 'css', 'tokens.css');
const css = fs.readFileSync(tokensPath, 'utf8');

/** Extrae un bloque de variables CSS entre dos marcadores. */
function readBlock(startMarker) {
  const start = css.indexOf(startMarker);
  if (start === -1) return {};
  const blockStart = css.indexOf('{', start);
  const blockEnd = css.indexOf('\n}', blockStart);
  const block = css.slice(blockStart, blockEnd);
  const vars = {};
  for (const match of block.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

const light = readBlock(':root {');
const darkPref = readBlock("@media (prefers-color-scheme: dark)");
const darkAttr = readBlock("html[data-theme='dark']");
const dark = { ...light, ...darkPref, ...darkAttr };

/** Convierte #rgb/#rrggbb a [r,g,b]. */
function hexToRgb(hex) {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [clean[0] + clean[0], clean[1] + clean[1], clean[2] + clean[2]].map((p) => parseInt(p, 16));
  }
  return [clean.slice(0, 2), clean.slice(2, 4), clean.slice(4, 6)].map((p) => parseInt(p, 16));
}

/** Luminancia relativa según WCAG. */
function luminance([r, g, b]) {
  const channel = (value) => {
    const s = value / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Razón de contraste entre dos colores hex. */
function contrast(foreground, background) {
  const l1 = luminance(hexToRgb(foreground));
  const l2 = luminance(hexToRgb(background));
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Pares evaluados: [token de texto, token de fondo, mínimo, descripción].
 * Se revisan tanto en tema claro como oscuro.
 */
const PAIRS = [
  ['color-text', 'color-surface', 4.5, 'Texto principal sobre tarjeta'],
  ['color-text', 'color-bg', 4.5, 'Texto principal sobre fondo'],
  ['color-text-soft', 'color-surface', 4.5, 'Texto secundario sobre tarjeta'],
  ['color-text-soft', 'color-surface-alt', 4.5, 'Texto secundario sobre superficie alterna'],
  ['color-text-muted', 'color-surface', 4.5, 'Texto atenuado sobre tarjeta'],
  ['color-text-muted', 'color-surface-alt', 4.5, 'Texto atenuado sobre superficie alterna'],
  ['color-text-muted', 'color-bg', 4.5, 'Texto atenuado sobre fondo'],
  ['color-on-accent', 'color-accent', 4.5, 'Texto sobre botón principal'],
  ['color-on-danger', 'color-danger', 4.5, 'Texto sobre botón peligro'],
  ['color-on-success', 'color-success', 4.5, 'Texto sobre botón éxito'],
  ['color-on-warning', 'color-warning', 4.5, 'Texto sobre aviso'],
  ['color-on-info', 'color-info', 4.5, 'Texto sobre informativo'],
  ['color-danger', 'color-surface', 4.5, 'Texto de error sobre tarjeta'],
  ['color-success', 'color-surface', 4.5, 'Texto de éxito sobre tarjeta'],
  ['color-warning', 'color-surface', 4.5, 'Texto de aviso sobre tarjeta'],
  ['color-info', 'color-surface', 4.5, 'Texto informativo sobre tarjeta'],
  ['color-accent', 'color-surface', 4.5, 'Enlace sobre tarjeta'],
  ['color-entrada', 'color-surface', 3, 'Icono Entrada (componente)'],
  ['color-comida', 'color-surface', 3, 'Icono A Comer (componente)'],
  ['color-regreso', 'color-surface', 3, 'Icono Regreso (componente)'],
  ['color-salida', 'color-surface', 3, 'Icono Salida (componente)'],
  ['color-border', 'color-surface', 3, 'Borde de campos e íconos'],
  ['color-focus', 'color-bg', 3, 'Anillo de foco sobre fondo'],
  ['color-text', 'color-surface-alt', 4.5, 'Texto principal sobre superficie alterna'],
];

function checkTheme(name, vars) {
  const failures = [];
  const rows = [];
  for (const [fgToken, bgToken, min, label] of PAIRS) {
    const fg = vars[fgToken];
    const bg = vars[bgToken];
    if (!fg || !bg) {
      failures.push(`${name}: falta el token ${!fg ? fgToken : bgToken}`);
      continue;
    }
    if (!/^#[0-9a-f]{3,8}$/i.test(fg) || !/^#[0-9a-f]{3,8}$/i.test(bg)) {
      // Tokens con rgb()/color-mix no se evalúan aquí.
      continue;
    }
    const ratio = contrast(fg, bg);
    const ok = ratio >= min;
    rows.push({ label, fg, bg, ratio, min, ok });
    if (!ok) failures.push(`${name}: ${label} → ${ratio.toFixed(2)}:1 (mínimo ${min}:1) [${fgToken} ${fg} sobre ${bgToken} ${bg}]`);
  }
  return { rows, failures };
}

const lightResult = checkTheme('claro', light);
const darkResult = checkTheme('oscuro', dark);

function print(name, result) {
  console.log(`\n=== Tema ${name} ===`);
  for (const row of result.rows) {
    const mark = row.ok ? 'OK  ' : 'FALLA';
    console.log(`  ${mark} ${row.ratio.toFixed(2).padStart(5)}:1 (min ${row.min}) ${row.label}`);
  }
}

print('claro', lightResult);
print('oscuro', darkResult);

const allFailures = [...lightResult.failures, ...darkResult.failures];
console.log('');
if (allFailures.length === 0) {
  console.log(`Contraste AA correcto en ${lightResult.rows.length * 2} pares (claro y oscuro).`);
} else {
  console.log(`Se encontraron ${allFailures.length} problemas de contraste:`);
  allFailures.forEach((failure) => console.log(` - ${failure}`));
  process.exitCode = 1;
}
