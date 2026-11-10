/**
 * Utilidades de las pruebas de AUDITORÍA contra el emulador de Firestore.
 *
 * Son independientes del helper de `tests/rules/` para que la suite de
 * auditoría se pueda ejecutar sola y para conservar el reporte de cobertura:
 *
 *     npm run audit:rules       # recorre TODAS las pruebas de tests/
 *     npm run audit:coverage    # guarda el ruleCoverage en un archivo
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';

export const PROJECT_ID = 'demo-hepa';

let testEnv = null;

/** Arranca el entorno cargando las reglas REALES del proyecto. */
export async function setupAuditEnv() {
  const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules, host: '127.0.0.1', port: 8080 },
  });
  return testEnv;
}

/** Limpia los datos entre pruebas. */
export async function clearAuditData() {
  if (testEnv) await testEnv.clearFirestore();
}

/** Cierra el entorno. */
export async function teardownAuditEnv() {
  if (!testEnv) return;
  await testEnv.cleanup();
  testEnv = null;
}

/**
 * Contexto autenticado con claims arbitrarios.
 * @param {string} uid
 * @param {object} tokenOptions claims del token (role, email, firebase…)
 */
export function contextWith(uid, tokenOptions = {}) {
  return testEnv.authenticatedContext(uid, tokenOptions);
}

/** Contexto con un rol concreto (claim `role`). */
export function contextForRole(role, options = {}) {
  return testEnv.authenticatedContext(`uid-${role}`, {
    email: `${role}@hepa.test`,
    email_verified: true,
    role,
    ...options,
  });
}

/** Firestore del contexto. */
export function dbOf(context) {
  return context.firestore();
}

/** Siembra datos con las reglas desactivadas (equivalente a la consola). */
export async function seed(writer) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await writer(context.firestore());
  });
}

export { assertFails, assertSucceeds };
