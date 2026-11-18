/* eslint-disable no-unsanitized/property --
 * El detalle pinta filas con `innerHTML`; cada valor (nombre, código, acción,
 * hora, dispositivo) viene de `detailRows` y pasa por `escapeHtml`. Cubierto por
 * `tests/xss-superficies.test.js`.
 */
/**
 * Detalle de una fila del historial de asistencias.
 *
 * Es SOLO presentación: recibe el registro que ya está en memoria y lo pinta
 * en el modal `#modal-log` (hoja inferior en móvil, centrado en escritorio).
 *
 * - Cierre con Esc, con el botón «Cerrar» y tocando el fondo: lo resuelve
 *   `ui/modals.js` (que además atrapa el foco y lo devuelve a la fila).
 * - «Anular con motivo» solo para un admin y si el registro no está anulado;
 *   lanza el flujo existente (`data-action="delete-log"` en main.js).
 */
import { byId, escapeHtml } from '../utils/dom.js';
import { formatDateTime } from '../utils/format.js';
import { detailRows, formatPersonName, logStatus } from '../ui/logPresentacion.js';
import { icon } from '../ui/icons.js';
import { closeModal, openModal } from '../ui/modals.js';

/** Registro abierto en el detalle (lo usa la anulación al terminar). */
let current = null;

/** Registro abierto ahora mismo (o `null`). */
export function currentDetailLogId() {
  return current?.log?.id ?? null;
}

/**
 * Abre el detalle de un registro.
 *
 * @param {object} log registro de la lista
 * @param {{correction?: object|null, isAdmin?: boolean}} [options]
 */
export function openLogDetail(log, { correction = null, isAdmin = false } = {}) {
  if (!log) return;
  current = { log, correction };

  const nombre = formatPersonName(log.personName);
  const status = logStatus(log, { correction });
  const titulo = byId('log-detail-title');
  if (titulo) titulo.textContent = nombre || 'Detalle del registro';

  // Línea con fecha y hora completas (zona del negocio) y estado, si lo hay.
  const cuando = byId('log-detail-when');
  if (cuando) {
    cuando.textContent = `${formatDateTime(log.clientTs, 'long')} · ${formatDateTime(log.clientTs, 'time')}`
      + (status ? ` · ${status.text}` : '');
  }

  const filas = byId('log-detail-rows');
  if (filas) {
    filas.innerHTML = detailRows(log, { correction }).map((fila) => `
      <div class="detail-row">
        <dt>${escapeHtml(fila.label)}</dt>
        <dd${fila.label === 'Registro' || fila.label === 'Código' || fila.label === 'Dispositivo' ? ' class="detail-row__mono"' : ''}>${escapeHtml(fila.value)}</dd>
      </div>`).join('');
  }

  const acciones = byId('log-detail-actions');
  if (acciones) {
    const anulado = Boolean(correction);
    const puedeAnular = isAdmin && !anulado;
    acciones.innerHTML = `
      <button type="button" class="btn btn--ghost" data-action="close-log-detail">Cerrar</button>
      ${puedeAnular
        ? `<button type="button" class="btn btn--danger" data-action="anular-desde-detalle" data-id="${escapeHtml(log.id)}">
             ${icon('alert', 'icon icon--sm')} Anular con motivo
           </button>`
        : ''}`;
  }

  openModal('modal-log');
}

/** Cierra el detalle. */
export function closeLogDetail() {
  if (!current) return;
  current = null;
  closeModal('modal-log');
}

/**
 * Suelta el registro abierto si el modal se cerró por otra vía (botón de la
 * esquina, Esc, toque en el fondo, cambio de vista).
 *
 * Sin esto, `current` seguiría apuntando al detalle anterior y el siguiente
 * clic en una fila no volvería a pintarlo (el modal quedaría en blanco).
 *
 * @param {string} modalId id del modal que se acaba de cerrar
 */
export function resetLogDetail(modalId) {
  if (modalId === 'modal-log') current = null;
}

/** Vuelve a pintar el detalle abierto (por ejemplo tras un cambio de datos). */
export function refreshLogDetail(log, options) {
  if (!current) return;
  openLogDetail(log, options);
}

/** Datos del detalle abierto (para pruebas y para la anulación). */
export function currentDetail() {
  return current;
}

/**
 * Abre el detalle a partir de la FILA pulsada.
 *
 * Los datos visibles (nombre, código, acción, hora, origen, estado) salen del
 * propio markup, así el detalle siempre coincide con lo que el usuario ve.
 * Si el registro está en memoria se completan `ts`, dispositivo e id; si no,
 * esos campos quedan sin dato («—»).
 *
 * @param {HTMLElement} fila elemento `li.log-row`
 * @param {{log?: object|null, correction?: object|null, isAdmin?: boolean}} [options]
 */
export function openLogDetailFromRow(fila, { log = null, correction = null, isAdmin = false } = {}) {
  if (!fila) return;
  const texto = (selector) => fila.querySelector(selector)?.textContent?.trim() ?? '';
  const estado = fila.querySelector('.log-state')?.dataset.state ?? '';
  const origen = fila.querySelector('.chip-badge--origin')?.textContent?.trim() ?? '';
  const datetime = fila.querySelector('.log-row__time')?.getAttribute('datetime') ?? '';
  const clientTs = log?.clientTs ?? (datetime ? Date.parse(datetime) : null);
  const completo = {
    id: log?.id ?? fila.dataset.logId ?? '',
    personId: log?.personId ?? texto('.log-row__code'),
    personName: log?.personName ?? texto('.log-row__name'),
    action: log?.action ?? fila.dataset.action ?? '',
    origin: log?.origin ?? (origen === 'Manual' ? 'manual' : 'qr'),
    clientTs,
    ts: log?.ts ?? null,
    syncStatus: log?.syncStatus
      ?? (estado === 'pendiente-de-enviar' ? 'pending' : estado === 'rechazado' ? 'rejected' : 'synced'),
    errorCode: log?.errorCode ?? '',
    deviceId: log?.deviceId ?? '',
  };
  openLogDetail(completo, { correction, isAdmin });
}
