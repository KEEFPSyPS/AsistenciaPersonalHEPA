/**
 * Actualiza los hashes aprobados de los archivos críticos de configuración.
 *
 * ⚠️ SOLO el responsable del proyecto debe ejecutar este comando, y solo
 * después de revisar y aprobar los cambios en:
 *   · firebase.json            (cabeceras de seguridad y cachés de Hosting)
 *   · firestore.indexes.json   (índices compuestos)
 *   · firestore.rules          (reglas de seguridad — CONGELADO hasta aprobación)
 *
 * Uso:
 *   npm run integrity:update
 *   git diff integrity.manifest.json     # revisar y commitear a mano
 *
 * La verificación (npm run integrity:check) la usan guard-deploy, test:scripts
 * y verify:access para ABORTAR si alguno de estos archivos cambió sin permiso.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

/** Archivos protegidos por el manifiesto. */
export const PROTECTED_FILES = [
  'firebase.json',
  'firestore.indexes.json',
  'firestore.rules',
];

/** Ruta del manifiesto. */
export const MANIFEST_PATH = 'integrity.manifest.json';

/** Calcula el SHA-256 de un archivo. */
export function hashFile(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

/** Escribe el manifiesto con los hashes actuales. */
function main() {
  const manifest = {
    comentario: 'Hashes aprobados de los archivos críticos. Solo el responsable debe actualizar este archivo con "npm run integrity:update" tras revisar los cambios.',
    actualizado: new Date().toISOString().slice(0, 10),
    files: {},
  };

  for (const file of PROTECTED_FILES) {
    if (!fs.existsSync(file)) {
      console.error(`⛔ No existe ${file}`);
      process.exit(1);
    }
    manifest.files[file] = { sha256: hashFile(file) };
  }

  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`\n✅ ${MANIFEST_PATH} actualizado:\n`);
  for (const file of PROTECTED_FILES) {
    console.log(`   ${file.padEnd(26)} ${manifest.files[file].sha256.slice(0, 16)}…`);
  }
  console.log('\n   Revisa el cambio con "git diff" y commitea a mano.\n');
}

main();
