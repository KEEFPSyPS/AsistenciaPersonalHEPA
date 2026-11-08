/**
 * Bloquea los despliegues de Firebase hasta la Fase 5.
 *
 * Motivo: en la Fase 2 la sección "firestore" de firebase.json apunta a
 * `firestore.rules.dev`, que son reglas PERMISIVAS solo para el emulador.
 * Desplegarlas al proyecto real abriría la base de datos a cualquiera.
 * Este script es la pre-condición de los scripts `deploy:*` de package.json.
 *
 * Uso:
 *   node scripts/guard-deploy.mjs hosting
 *   node scripts/guard-deploy.mjs firestore
 */
import fs from 'node:fs';
import path from 'node:path';

const target = process.argv[2] ?? 'todos';
const root = process.cwd();

/** Verifica si firebase.json apunta a las reglas de desarrollo. */
function firestorePointsToDevRules() {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8'));
    const rules = config?.firestore?.rules ?? '';
    return rules.includes('.dev');
  } catch {
    return false;
  }
}

const rulesAreDev = firestorePointsToDevRules();

const message = `
⛔ Despliegue bloqueado.

  Objetivo solicitado: ${target}
  Reglas de Firestore en firebase.json: ${rulesAreDev ? 'firestore.rules.dev (PERMISIVAS)' : 'no configuradas'}

  Los despliegues están deshabilitados porque:
    · Las reglas actuales son de desarrollo y permiten escribir a cualquiera.
    · La migración de datos al nuevo modelo aún no se ha ejecutado.
    · El despliegue requiere aprobación explícita del responsable (Fase 6).

  Para habilitarlo en la Fase 5:
    1. Crear firestore.rules con reglas de mínimo privilegio.
    2. Apuntar "firestore.rules" de firebase.json a ese archivo.
    3. Sustituir este script por el comando real de Firebase.
`;

console.error(message);
process.exit(1);
