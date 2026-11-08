/**
 * Registro de auditoría: acciones de administración con sello del servidor.
 */
import { writeAudit } from '../repository.js';
import { getAdminUser } from '../auth.js';

/** Datos del actor actual (uid y correo reales del token). */
export function currentActor() {
  const user = getAdminUser();
  if (!user) return null;
  return { uid: user.uid, email: user.email ?? '' };
}

/**
 * Registra una acción de administración.
 * @param {string} action verbo.entidad, ej. "employee.update"
 * @param {string} targetPath ruta afectada
 * @param {string[]} changedFields nombres de campos modificados (nunca valores)
 */
export async function audit(action, targetPath, changedFields = []) {
  const actor = currentActor();
  if (!actor) return null;
  try {
    return await writeAudit({ action, targetPath, changedFields }, actor);
  } catch {
    // La auditoría nunca debe bloquear la operación del usuario.
    return null;
  }
}

/** Nombres de los campos cuyo valor cambió entre dos versiones del objeto. */
export function changedFieldNames(before = {}, after = {}) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return Array.from(keys).filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
}
