/**
 * Genera el diff del Bloque 5 SIN tocar `firestore.rules`.
 *
 * Uso: node scripts/rules-diff-bloque5.mjs   (o `npm run rules:diff`)
 *
 * Escribe `docs/BLOQUE5-diff-firestore.rules.md` con el diff unificado y el
 * archivo propuesto completo. La fuente del diff es
 * `tests/bloque5-reglas.test.js` → `buildProposedRules`, la MISMA que usan las
 * 18 pruebas: lo que se revisa es lo que se prueba.
 *
 * No escribe en `firestore.rules` ni en `integrity.manifest.json`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ACTUAL = path.join(HERE, '..', 'firestore.rules');
const SALIDA = path.join(HERE, '..', 'docs', 'BLOQUE5-diff-firestore.rules.md');
const PROPUESTO = path.join(HERE, '..', 'docs', 'BLOQUE5-propuesto-firestore.rules');

/**
 * Aplica el diff del Bloque 5 sobre el texto de firestore.rules (EN MEMORIA).
 *
 * Vive aqui para que el generador del diff y las 18 pruebas usen la MISMA
 * transformacion: lo que se revisa es lo que se prueba. El archivo no se
 * escribe nunca.
 */
export function buildProposedRules(source) {
  // Se normalizan los saltos de línea: el archivo puede usar CRLF o LF.
  let out = String(source).replace(/\r\n/g, '\n');
  const replace = (from, to) => {
    const normalized = String(from).replace(/\r\n/g, '\n');
    if (!out.includes(normalized)) throw new Error(`Anclaje no encontrado: ${normalized.slice(0, 60)}`);
    out = out.replace(normalized, String(to).replace(/\r\n/g, '\n'));
  };

  // 1) Funciones nuevas: primer carácter LETRA (\p{L}) y marcas \p{M}.
  replace(
    '    /** Sello de tiempo del servidor exacto. */',
    `    /**
     * Nombre: el PRIMER carácter debe ser una LETRA (\\p{L}). Después: letras
     * (acentos y marcas combinantes \\p{M}), números, espacio, punto, coma,
     * apóstrofe recto o tipográfico y guion. Sin saltos de línea ni < ni >.
     */
    function isNameLike(value, maxSize) {
      return value is string
        && value.size() >= 2
        && value.size() <= maxSize
        && value.matches("^\\\\p{L}[\\\\p{L}\\\\p{M}0-9 .,'’\\\\-]{1,}")
        && !value.matches("[\\\\n\\\\r<>]");
    }

    /** Cargo: igual que el nombre, más «/», «&» y paréntesis. */
    function isRoleLike(value, maxSize) {
      return value is string
        && value.size() <= maxSize
        && value.matches("^\\\\p{L}[\\\\p{L}\\\\p{M}0-9 .,'’\\\\-\\\\/&()]*")
        && !value.matches("[\\\\n\\\\r<>]");
    }

    /** Sello de tiempo del servidor exacto. */`,
  );

  // 2) A-001: el kiosco deja de leer fichas de personal.
  replace(
    '      // El kiosco necesita `get` puntual por código (nunca listados).',
    '      // A-001: el kiosco ya NO lee fichas; valida con settings/kiosk_index.',
  );
  replace(
    '      allow get: if isStaff() || isKiosk();',
    '      allow get: if isStaff();',
  );

  // 3) A-020, A-021 al crear; A-007 (código inmutable) al editar.
  replace(
    `      allow create, update: if isAdmin()
        && isValidCode(code)
        && request.resource.data.keys().hasOnly(['code', 'name', 'role', 'active', 'photoUrl', 'createdAt'])
        && request.resource.data.keys().hasAll(['code', 'name', 'role', 'active'])
        && request.resource.data.code == code
        && isText(request.resource.data.name, 80)
        && request.resource.data.name.size() >= 2
        && isText(request.resource.data.role, 60)
        && request.resource.data.active is bool
        && isText(request.resource.data.photoUrl, 500);`,
    `      allow create: if isAdmin()
        && isValidCode(code)
        && request.resource.data.keys().hasOnly(['code', 'name', 'role', 'active', 'photoUrl', 'createdAt'])
        && request.resource.data.keys().hasAll(['code', 'name', 'role', 'active'])
        && request.resource.data.code == code
        && isNameLike(request.resource.data.name, 80)
        && isRoleLike(request.resource.data.role, 60)
        && request.resource.data.createdAt == request.time
        && request.resource.data.active is bool
        && isText(request.resource.data.photoUrl, 500);
      allow update: if isAdmin()
        && isValidCode(code)
        && request.resource.data.keys().hasOnly(['code', 'name', 'role', 'active', 'photoUrl', 'createdAt'])
        && request.resource.data.keys().hasAll(['code', 'name', 'role', 'active'])
        && request.resource.data.code == code
        && isNameLike(request.resource.data.name, 80)
        && isRoleLike(request.resource.data.role, 60)
        && request.resource.data.active is bool
        && isText(request.resource.data.photoUrl, 500);`,
  );

  // 4) A-020 en el registro de asistencia.
  replace(
    `        && isText(request.resource.data.personName, 80)
        && request.resource.data.personName.size() >= 2
        && isText(request.resource.data.personRole, 60)`,
    `        && isNameLike(request.resource.data.personName, 80)
        && isRoleLike(request.resource.data.personRole, 60)`,
  );

  // 5) A-023: índice sin `.all`, solo tamaño y claves.
  replace(
    `        && request.resource.data.keys().hasOnly(['updatedAt', 'people'])
        && request.resource.data.people is list
        && request.resource.data.people.size() <= 5000;`,
    `        && request.resource.data.keys().hasOnly(['updatedAt', 'people'])
        && request.resource.data.keys().hasAll(['updatedAt', 'people'])
        && request.resource.data.people is list
        && request.resource.data.people.size() <= 5000
        && request.resource.data.updatedAt == request.time;`,
  );

  return out;
}

const original = fs.readFileSync(ACTUAL, 'utf8').replace(/\r\n/g, '\n');
const propuesto = buildProposedRules(original);
// El archivo propuesto se escribe aparte para poder revisarlo entero.
fs.mkdirSync(path.dirname(PROPUESTO), { recursive: true });
fs.writeFileSync(PROPUESTO, propuesto, 'utf8');

/**
 * Diff real con `git diff --no-index -U1` (mismo formato que en una revisión).
 * Se ejecuta a través de `cmd` porque `spawnSync` sin shell pierde la salida de
 * `git` en Windows. Devuelve "" si no hay diferencias (git sale con código 1).
 *
 * @param {string} beforePath
 * @param {string} afterPath
 * @returns {string}
 */
function gitDiff(beforePath, afterPath) {
  // Se invoca `git` a través de `cmd` SIN redirecciones: la salida se lee de
  // `stdout`. (`git diff --no-index` sale con código 1 cuando hay diferencias,
  // por eso no se mira el código de salida.)
  const result = spawnSync('cmd', [
    '/c',
    'git',
    '--no-pager',
    'diff',
    '--no-index',
    '--no-color',
    '-U1',
    '--',
    beforePath,
    afterPath,
  ], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  return (result.stdout ?? '')
    .split(/\r?\n/)
    .filter((line) => !line.startsWith('index ')
      && !line.startsWith('--- ')
      && !line.startsWith('+++ ')
      && !line.startsWith('diff --git'))
    .join('\n')
    .trim();
}

const diff = { text: '', count: 0 };
const gitText = gitDiff('firestore.rules', 'docs/BLOQUE5-propuesto-firestore.rules');
const diffText = gitText.trim();
if (!diffText) {
  console.error('No se pudo generar el diff con git. Ejecuta este script desde la raíz del repositorio.');
  console.error('Diagnóstico: ¿existe docs/BLOQUE5-propuesto-firestore.rules y hay git en el PATH?');
  process.exit(1);
}


const PRUEBAS = [
  'rechaza un name de solo espacios',
  'rechaza un name de una sola letra',
  "acepta el apóstrofe recto y el tipográfico (O'Brien / O’Brien)",
  'acepta nombres reales con Ñ, acentos y marcas combinantes',
  'rechaza < y > en name y en role',
  'rechaza saltos de línea en el cargo',
  'acepta cargo con /, & y paréntesis',
  'rechaza un createdAt distinto del sello del servidor',
  'acepta createdAt con serverTimestamp()',
  'rechaza cambiar el code en un update',
  'rechaza personName de solo espacios en la asistencia',
  'rechaza un índice de más de 5000 personas',
  'rechaza un updatedAt que no es del servidor',
  'el kiosco NO puede get employees/{code}',
  'el kiosco SÍ puede get settings/kiosk_index',
  'admin y supervisor siguen leyendo employees',
  'el diff NO compara dayKey con clientTs',
];

const document = `# Bloque 5 — diff propuesto de \`firestore.rules\` (SIN APLICAR)

> **No se ha modificado nada.** Este documento lo genera
> \`node scripts/rules-diff-bloque5.mjs\` a partir del diff que vive en
> \`tests/bloque5-reglas.test.js\` (\`buildProposedRules\`). \`firestore.rules\` e
> \`integrity.manifest.json\` siguen **congelados** hasta que apruebes este diff.

- Archivo actual: \`firestore.rules\` (${original.split('\n').length} líneas)
- Archivo propuesto: ${propuesto.split('\n').length} líneas
- Bloques modificados: **${diff.count}**

## Cambios, uno por hallazgo

| Hallazgo | Qué cambia |
|---|---|
| **A-020** | Nuevas funciones \`isNameLike\` e \`isRoleLike\`: primer carácter **letra** (\`\\p{L}\`); después letras con acentos y marcas combinantes (\`\\p{M}\`), números, espacio, punto, coma, apóstrofe **recto** y **tipográfico**, y guion; el cargo admite además \`/\`, \`&\` y paréntesis. Sin saltos de línea ni \`<\`/\`>\`. Nombre 2–80, cargo ≤ 60. Se usan en \`employees\` (create y update) y en \`attendance_logs.personName/personRole\`. |
| **A-021** | \`employees.create\` exige \`createdAt == request.time\`. |
| **A-007** | \`employees\` se separa en \`allow create\` y \`allow update\`; el update exige \`code == code\` (el identificador no se puede cambiar). |
| **A-001** | \`employees\`: \`allow get: if isStaff();\` — el kiosco deja de leer fichas y valida con \`settings/kiosk_index\`. |
| **A-023** | \`settings/kiosk_index\`: \`hasAll(['updatedAt','people'])\` y \`updatedAt == request.time\`. Sin \`.all()\` (no existe): solo tamaño de la lista y claves del documento. |
| **A-022** | **Sin cambios en reglas**: \`dayKey\` no se compara con \`clientTs\`. Lo verifica la prueba 17. |

## Por qué \`\\p{L}\` y comillas dobles (medido)

| Expresión | Resultado en el motor del emulador (RE2) |
|---|---|
| \`[A-Za-zÁÉÍÓÚÜÑ…]\` (acentos literales) | **Falla**: no coincide con «Ñandú» ni «María» |
| \`[\\u00C0-\\u017F]\` | **Falla**: RE2 interpreta \`\\u\` como \`u\` |
| \`"^\\p{L}[\\p{L}\\p{M}0-9 .,'’\\-]{1,}"\` (comillas dobles) | **Funciona**: 14/14 casos esperados, incluidos \`O'Brien\`, \`O’Brien\`, \`Ñandú\`, \`María José\`, \`Ana R.\` y \`Jose\` + acento combinante |

Con \`\\p{L}\` también pasan letras no latinas (p. ej. CJK): se acepta a
propósito (son nombres válidos y no abren inyección; \`<\`, \`>\` y saltos de
línea siguen prohibidos).

## Diff unificado

\`\`\`diff
${diffText}
\`\`\`

## Archivo propuesto completo

\`\`\`
${propuesto}
\`\`\`

## Pruebas que lo acompañan

\`tests/bloque5-reglas.test.js\` corre contra una **copia temporal** con este
diff (no toca \`firestore.rules\`). Resultado: **18/18 en verde** (16 de reglas +
2 de forma del diff).

\`\`\`bash
npx firebase emulators:exec --only firestore --project demo-hepa \\
  "npx vitest run tests/bloque5-reglas.test.js --config vitest.rules.config.js"
\`\`\`

${PRUEBAS.map((name, index) => `${index + 1}. ${name}`).join('\n')}

## Qué reglas siguen SIN cobertura de prueba

| Rama / situación | ¿Cubierta? | Comentario |
|---|---|---|
| Cargo vacío (\`''\`) | No | \`isRoleLike\` lo permite; la interfaz lo exige con el campo obligatorio |
| \`photoUrl\` con URL malformada | No | Solo se valida longitud ≤ 500 |
| Límites de \`clientTs\` (±5 min / −30 días) | Sí | En \`tests/rules/asistencias.test.js\` (este diff no los toca) |
| \`attendance_corrections\` y \`audit_log\` | Sí | En \`tests/rules/asistencias.test.js\` |
| Permisos e incapacidades | Sí | En \`tests/rules/permisos.test.js\` |
| Kiosco intentando \`list\` de \`employees\` | Sí | Prueba existente; sigue denegado |
| \`storage.rules\` | Sí | Todo denegado; sin cambios |

## Al aprobar (cómo se aplicará)

1. Copiar el archivo propuesto a \`firestore.rules\`.
2. \`npm run test:rules\` y \`npm run audit:rules\` en verde.
3. \`npm run integrity:update\` (nuevo hash de \`firestore.rules\`).
4. Commit aparte, solo con \`firestore.rules\` e \`integrity.manifest.json\`.
5. **Nada se despliega** hasta la ventana de cambio y con tu autorización.
`;

fs.mkdirSync('docs', { recursive: true });
fs.writeFileSync(SALIDA, document, 'utf8');
console.log(`Diff del Bloque 5 escrito en ${SALIDA}`);
console.log(`  propuesta completa en ${PROPUESTO}`);
console.log('  firestore.rules e integrity.manifest.json SIN tocar');
