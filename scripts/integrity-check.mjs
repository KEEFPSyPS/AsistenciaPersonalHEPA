/**
 * Verificación de INTEGRIDAD de los archivos críticos de configuración.
 *
 * Aborta (código 1) si:
 *   1. `firebase.json` no contiene TODAS las cabeceras de seguridad esperadas
 *      (CSP, HSTS, X-Content-Type-Options, Referrer-Policy, Permissions-Policy,
 *      X-Frame-Options, COOP).
 *   2. `firestore.indexes.json` declara menos índices compuestos de los
 *      aprobados (hoy NINGUNO: la app filtra en memoria, ver docs/AUDITORIA.md
 *      A-002) o no tiene la forma canónica `indexes` + `fieldOverrides`.
 *   3. Alguno de los archivos protegidos difiere del hash aprobado en
 *      `integrity.manifest.json` (lo actualiza el responsable con
 *      `npm run integrity:update`).
 *
 * Se usa desde `guard-deploy.mjs`, `test:scripts` y `verify:access`.
 *
 * Uso: node scripts/integrity-check.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

/** Archivos protegidos y su descripción legible. */
const PROTECTED_FILES = {
  'firebase.json': 'configuración de Hosting y cabeceras',
  'firestore.indexes.json': 'índices compuestos',
  'firestore.rules': 'reglas de seguridad (CONGELADO)',
};

const MANIFEST_PATH = 'integrity.manifest.json';

/**
 * Número mínimo de índices compuestos aprobados.
 *
 * Es 0 desde la decisión del 11-11-2026: NINGUNA consulta de la app exige un
 * índice compuesto (el panel escucha `attendance_logs` sin `where` y filtra en
 * memoria; las subcolecciones se escuchan por persona con `orderBy` de un solo
 * campo, que usa el índice automático). Si un bloque futuro añade una consulta
 * que lo necesite, se sube este número **en el mismo commit** que el índice.
 */
const EXPECTED_INDEXES = 0;

/** Cabeceras de seguridad que DEBEN estar en firebase.json. */
const REQUIRED_HEADERS = [
  'Content-Security-Policy',
  'Strict-Transport-Security',
  'X-Content-Type-Options',
  'Referrer-Policy',
  'Permissions-Policy',
  'X-Frame-Options',
  'Cross-Origin-Opener-Policy',
];

/** Calcula el SHA-256 de un archivo. */
function hashFile(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

/**
 * Ejecuta todas las comprobaciones de integridad.
 * @returns {string[]} Lista de problemas (vacía si todo está bien).
 */
export function checkIntegrity() {
  const problems = [];

  /* ------------------------- 1) Cabeceras de Hosting ------------------------- */
  if (!fs.existsSync('firebase.json')) {
    problems.push('No existe firebase.json.');
  } else {
    try {
      const config = JSON.parse(fs.readFileSync('firebase.json', 'utf8'));
      const headers = (config?.hosting?.headers ?? [])
        .flatMap((entry) => entry.headers ?? [])
        .map((header) => header.key);

      for (const required of REQUIRED_HEADERS) {
        if (!headers.includes(required)) {
          problems.push(`firebase.json perdió la cabecera de seguridad "${required}".`);
        }
      }

      // La cámara debe seguir permitida para el propio sitio.
      const permissions = (config?.hosting?.headers ?? [])
        .flatMap((entry) => entry.headers ?? [])
        .find((header) => header.key === 'Permissions-Policy');
      if (permissions && !String(permissions.value).includes('camera=(self)')) {
        problems.push('Permissions-Policy ya no permite camera=(self).');
      }

      if ((config?.firestore?.rules ?? '') !== 'firestore.rules') {
        problems.push(`firebase.json apunta a "${config?.firestore?.rules}" en lugar de "firestore.rules".`);
      }
    } catch (error) {
      problems.push(`firebase.json no es JSON válido: ${error.message}`);
    }
  }

  /* ----------------------------- 2) Índices ----------------------------- */
  if (!fs.existsSync('firestore.indexes.json')) {
    problems.push('No existe firestore.indexes.json.');
  } else {
    try {
      const parsed = JSON.parse(fs.readFileSync('firestore.indexes.json', 'utf8'));
      const count = Array.isArray(parsed.indexes) ? parsed.indexes.length : 0;
      if (count < EXPECTED_INDEXES) {
        problems.push(`firestore.indexes.json tiene ${count} índices; se esperan al menos ${EXPECTED_INDEXES}.`);
      }
      // Permite también la forma canónica con la lista vacía: el proyecto no
      // declara índices compuestos y `fieldOverrides` debe existir.
      if (!Array.isArray(parsed.fieldOverrides)) {
        problems.push('firestore.indexes.json no declara "fieldOverrides" como lista.');
      }
    } catch (error) {
      problems.push(`firestore.indexes.json no es JSON válido: ${error.message}`);
    }
  }

  /* ------------------------- 3) Hashes aprobados ------------------------- */
  if (!fs.existsSync(MANIFEST_PATH)) {
    problems.push(`No existe ${MANIFEST_PATH}: ejecuta "npm run integrity:update" y commitea el resultado.`);
  } else {
    let manifest = null;
    try {
      manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    } catch (error) {
      problems.push(`${MANIFEST_PATH} no es JSON válido: ${error.message}`);
    }

    if (manifest) {
      for (const [file, description] of Object.entries(PROTECTED_FILES)) {
        const expected = manifest.files?.[file]?.sha256;
        if (!expected) {
          problems.push(`El manifiesto no tiene el hash de ${file}.`);
          continue;
        }
        if (!fs.existsSync(file)) {
          problems.push(`Falta el archivo protegido ${file} (${description}).`);
          continue;
        }
        const actual = hashFile(file);
        if (actual !== expected) {
          problems.push(
            `${file} cambió respecto al hash aprobado (${description}). `
            + `Esperado ${expected.slice(0, 12)}…, actual ${actual.slice(0, 12)}…. `
            + 'Si el cambio está aprobado, ejecuta "npm run integrity:update".',
          );
        }
      }
    }
  }

  return problems;
}

/* --------------------------- Ejecución directa --------------------------- */
const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/integrity-check.mjs');
if (isMain) {
  console.log('\nVerificación de integridad de archivos críticos\n');
  const problems = checkIntegrity();
  if (problems.length > 0) {
    console.error('⛔ Se detectaron problemas:\n');
    problems.forEach((problem) => console.error(`   · ${problem}`));
    console.error('\n   Si los cambios están aprobados: npm run integrity:update\n');
    process.exit(1);
  }
  console.log('✅ firebase.json, firestore.indexes.json y firestore.rules están íntegros.\n');
}
