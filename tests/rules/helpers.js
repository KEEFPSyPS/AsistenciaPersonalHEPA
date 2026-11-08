/**
 * Utilidades para probar las reglas de Firestore contra el emulador.
 *
 * Cada prueba obtiene un contexto autenticado con un rol concreto mediante
 * custom claims (`role`), igual que en producción.
 */
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import fs from 'node:fs';
import path from 'node:path';

export const PROJECT_ID = 'asistenciabecarioshepa';

let testEnv = null;

/** Arranca el entorno cargando las reglas reales del proyecto. */
export async function setupRulesEnv() {
  const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules, host: '127.0.0.1', port: 8080 },
  });
  return testEnv;
}

/** Limpia los datos entre pruebas. */
export async function clearRulesData() {
  if (testEnv) await testEnv.clearFirestore();
}

/** Cierra el entorno. */
export async function teardownRulesEnv() {
  if (!testEnv) return;
  await testEnv.cleanup();
  testEnv = null;
}

/**
 * Contexto autenticado con un rol concreto.
 * @param {'admin'|'supervisor'|'kiosco'|'sin-rol'|'desconocido'} role
 */
export function contextFor(role = 'admin') {
  const claims = role === 'sin-rol' ? {} : { role };
  return testEnv.authenticatedContext(`uid-${role}`, {
    email: `${role}@hepa.test`,
    email_verified: true,
    ...claims,
  });
}

/** Contexto sin autenticar. */
export function anonymousContext() {
  return testEnv.unauthenticatedContext();
}

/** Contexto autenticado con el proveedor anónimo (sin claims). */
export function anonymousProviderContext() {
  return testEnv.authenticatedContext('uid-anon', {
    firebase: { sign_in_provider: 'anonymous' },
  });
}

/** Firestore de un contexto. */
export function dbFor(context) {
  return context.firestore();
}

/**
 * Siembra datos con las reglas desactivadas (equivalente a la consola).
 * @param {(db: any) => Promise<void>} writer
 */
export async function seedWithAdmin(writer) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await writer(context.firestore());
  });
}

export const adminApp = () => testEnv;

export { assertFails, assertSucceeds };
