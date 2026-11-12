/**
 * Bloque 2b — «Reconstruir índice» del kiosco (A-006).
 *
 * El índice `settings/kiosk_index` permite al kiosco validar códigos sin
 * conexión. Lo mantiene en marcha cada cambio de persona (transacción que
 * relee), pero puede quedar desfasado si se editó desde la consola, si falló una
 * escritura o tras una limpieza manual. Este módulo da al **admin**:
 *
 *   - el estado del índice (actualizado hace X / N personas),
 *   - un botón «Reconstruir índice» **solo para admin**, con confirmación,
 *   - un mensaje con el resultado y un **registro en `audit_log`**.
 *
 * La reconstrucción en sí está en `js/admin/kioskIndexAdmin.js`
 * (`rebuildKioskIndex`, en lotes de 400).
 */
import { getAdminUser, isAdmin } from '../auth.js';
import {
  describeIndexAge,
  estimateRebuildReads,
} from '../utils/kioskIndexModel.js';
import { readKioskIndex, writeAudit } from '../repository.js';
import { byId, setHidden, setText } from '../utils/dom.js';
import { showToast } from '../ui/toast.js';
import { confirmAction } from '../ui/confirm.js';
import { state } from '../state.js';
import { rebuildKioskIndex } from '../admin/kioskIndexAdmin.js';

/** Muestra el panel del índice y su estado, solo a un admin con sesión. */
export function renderKioskIndexPanel(index = null) {
  const panel = byId('kiosk-index-card');
  if (!panel) return null;
  const admin = isAdmin();
  // Incluso con el panel oculto, se deshabilita el botón para que no se pueda
  // accionar sin ser admin (además de que el servidor lo vuelve a validar).
  const button = byId('rebuild-index');
  if (button) {
    button.disabled = !admin;
    button.setAttribute('aria-disabled', String(!admin));
    button.title = admin ? '' : 'Requiere permisos de administrador';
  }
  setHidden(panel, !admin);
  if (!admin) return null;

  const people = Array.isArray(index?.people) ? index.people.length : null;
  setText('kiosk-index-status', people === null
    ? 'No se pudo leer el índice del kiosco (sin conexión o sin permiso).'
    : `Última actualización: ${describeIndexAge(index?.updatedAt)} · ${people} persona${people === 1 ? '' : 's'} en el índice.`);
  return { people };
}

/** Lectura del índice actual y pintado del panel (fallos silenciosos). */
export async function refreshKioskIndexPanel() {
  if (!isAdmin()) return renderKioskIndexPanel(null);
  try {
    const index = await readKioskIndex();
    return renderKioskIndexPanel(index ?? { people: [] });
  } catch {
    return renderKioskIndexPanel(null);
  }
}

/**
 * Pide confirmación y reconstruye el índice completo desde `employees`.
 * Registra el evento en `audit_log` (solo nombres de campos, sin datos).
 */
export async function rebuildIndexFromPanel() {
  if (!isAdmin()) {
    showToast('Solo un administrador puede reconstruir el índice.', 'error');
    return { ok: false, reason: 'not-admin' };
  }
  const people = Array.isArray(state.people) ? state.people.length : 0;
  const accepted = await confirmAction({
    title: 'Reconstruir el índice del kiosco',
    message: `Se volverá a construir el índice del kiosco desde el personal (${people} persona${people === 1 ? '' : 's'}). `
      + `Hará unas ${estimateRebuildReads(people)} lecturas y ${Math.ceil(people / 400) || 1} escritura(s). `
      + 'Úsalo solo si la tablet muestra códigos desconocidos que sí existen. El índice se puede usar mientras se reconstruye.',
    acceptLabel: 'Reconstruir índice',
  });
  if (!accepted) return { ok: false, reason: 'cancelled' };

  const button = byId('rebuild-index');
  button?.setAttribute('aria-busy', 'true');
  setText('kiosk-index-status', 'Reconstruyendo el índice…');
  try {
    const result = await rebuildKioskIndex({
      onProgress: (done, total) => {
        setText('kiosk-index-status', `Reconstruyendo: ${done} de ${total} personas…`);
      },
    });
    // Auditoría: solo la acción y el número de personas, nunca datos personales.
    const actor = getAdminUser();
    if (actor) {
      await writeAudit(
        {
          action: 'settings.kiosk_index.rebuild',
          targetPath: 'settings/kiosk_index',
          changedFields: ['people', 'updatedAt'],
        },
        { uid: actor.uid, email: actor.email ?? '' },
      ).catch(() => {});
    }
    showToast(`Índice reconstruido: ${result.people} personas en ${result.batches} lote(s).`, 'success');
    await refreshKioskIndexPanel();
    return { ok: true, ...result };
  } catch {
    setText('kiosk-index-status', 'No se pudo reconstruir el índice. Revisa la conexión e inténtalo de nuevo.');
    showToast('No se pudo reconstruir el índice.', 'error');
    return { ok: false, reason: 'error' };
  } finally {
    button?.removeAttribute('aria-busy');
  }
}
