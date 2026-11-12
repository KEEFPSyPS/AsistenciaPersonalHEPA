/**
 * Sonda TEMPORAL (no se ejecuta en `npm test`): comprueba si el emulador de
 * Firestore acepta las expresiones que se quieren usar en el Bloque 5.
 *
 * Uso:
 *   firebase emulators:exec --only firestore --project demo-hepa "node tools/probe-rules-syntax.mjs"
 *
 * Carga un archivo de reglas de prueba con las funciones candidatas y escribe
 * nombres con acentos, apóstrofes (recto y tipográfico), marcas combinantes,
 * ñ/ü y caracteres no latinos, para ver si `\p{L}`/`\p{M}` funcionan y si la
 * comilla recta necesita escape dentro de una cadena de comillas dobles.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';

/** Expresiones candidatas (se escriben tal cual en el archivo de reglas). */
const CANDIDATES = {
  // 1) \p{L} y \p{M} en comillas DOBLES: la comilla recta no se escapa.
  //    La tipográfica (U+2019) se pone literal entre comillas simples.
  unicode: String.raw`
    function isNameLike(value, maxSize) {
      return value is string
        && value.size() >= 2
        && value.size() <= maxSize
        && value.matches("^\\p{L}[\\p{L}\\p{M}0-9 .,'’\\-]{1,}")
        && !value.matches("[\\n\\r<>]");
    }
    function isRoleLike(value, maxSize) {
      return value is string
        && value.size() <= maxSize
        && value.matches("^\\p{L}[\\p{L}\\p{M}0-9 .,'’\\-\\/&()]*")
        && !value.matches("[\\n\\r<>]");
    }
  `,
  // 2) Clase explícita con acentos (respaldo si \p{L} no funciona).
  explicit: String.raw`
    function isNameLike(value, maxSize) {
      return value is string
        && value.size() >= 2
        && value.size() <= maxSize
        && value.matches("^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9 .,'’\\-]{1,}")
        && !value.matches("[\\n\\r<>]");
    }
    function isRoleLike(value, maxSize) {
      return value is string
        && value.size() <= maxSize
        && value.matches("^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ0-9 .,'’\\-\\/&()]*")
        && !value.matches("[\\n\\r<>]");
    }
  `,
};

/** Valores que se probarán: [texto, ¿debe pasar?]. */
const SAMPLES = [
  ['María José', true],
  ["O'Brien", true],
  ['O’Brien', true],
  ['Ana-Lucía', true],
  ['Muñoz', true],
  ['Ñandú', true],
  ['Ana R.', true],
  ['Jose\u0301', true],            // e + acento combinante (NFD)
  ['  ', false],
  ['A', false],
  ['Ana\nLucía', false],
  ['<script>alert(1)</script>', false],
  ['123', false],
  ['你好', true],                  // letras CJK: pasan con \p{L}
];

function rulesFor(candidate) {
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    ${candidate}
    match /probe/{id} {
      allow create: if isNameLike(request.resource.data.name, 80)
        && isRoleLike(request.resource.data.role, 60);
    }
  }
}`;
}

async function run() {
  const outDir = path.resolve('_probe-rules');
  fs.mkdirSync(outDir, { recursive: true });
  const report = {};
  for (const [name, candidate] of Object.entries(CANDIDATES)) {
    const rulesPath = path.join(outDir, `${name}.rules`);
    fs.writeFileSync(rulesPath, rulesFor(candidate), 'utf8');
    const env = await initializeTestEnvironment({
      projectId: 'demo-hepa',
      firestore: { rules: fs.readFileSync(rulesPath, 'utf8'), host: '127.0.0.1', port: 8080 },
    });
    const db = env.authenticatedContext('admin', { role: 'admin' }).firestore();
    const rows = [];
    let index = 0;
    for (const [value, shouldPass] of SAMPLES) {
      index += 1;
      const data = { name: value, role: value };
      try {
        if (shouldPass) await assertSucceeds(setDoc(doc(db, 'probe', `d${index}`), data));
        else await assertFails(setDoc(doc(db, 'probe', `d${index}`), data));
        rows.push({ value, shouldPass, ok: true });
      } catch (error) {
        rows.push({ value, shouldPass, ok: false, error: String(error?.message ?? error).slice(0, 160) });
      }
    }
    await env.cleanup();
    report[name] = rows;
  }
  fs.writeFileSync(path.join(outDir, 'resultado.json'), JSON.stringify(report, null, 2), 'utf8');
  for (const [name, rows] of Object.entries(report)) {
    const failed = rows.filter((row) => !row.ok);
    console.log(`\n== ${name}: ${rows.length - failed.length}/${rows.length} como se esperaba ==`);
    rows.forEach((row) => {
      console.log(`  ${row.ok ? 'OK  ' : 'FALLA'} ${JSON.stringify(row.value)} → ¿pasa? ${row.shouldPass}`);
      if (!row.ok) console.log(`      ${row.error}`);
    });
  }
  fs.rmSync(outDir, { recursive: true, force: true });
}

run().catch((error) => {
  console.error('No se pudo ejecutar la sonda:', error.message);
  process.exit(1);
});
