/**
 * Panel de administración: pestañas, filtros de asistencias, exportación y
 * resumen de envíos pendientes/rechazados del dispositivo.
 */
import { ACTION_ORDER, ACTIONS, MESSAGES } from '../config.js';
import { state, visibleLogs } from '../state.js';
import { byId, escapeHtml, setText } from '../utils/dom.js';
import { formatDateTime, formatDayKeyShort } from '../utils/format.js';
import { describeDrift, diagnosticRows, driftedLogs, serverVsClientDiffMs } from '../utils/diagnostics.js';
import { lastClockCheck } from '../offline/timeSync.js';
import { icon } from '../ui/icons.js';
import { permitsSummary } from '../utils/permisos.js';
import { showToast } from '../ui/toast.js';
import { actionLabel, emptyStateMarkup, logDayGroupsMarkup } from '../ui/render.js';
import { confirmAction } from '../ui/confirm.js';
import { SEND_STATE, canRetry, entriesByState, rejectedReasonLabel, rejectedToCsv } from '../offline/ledger.js';
import { queueSummary, syncNow } from '../offline/sync.js';
import { reintentarRechazado } from '../asistencia.js';

/** Cambia de pestaña en el panel. */
export function switchAdminTab(tabId, { onPermitsTabChange } = {}) {
  ['logs', 'people', 'records'].forEach((id) => {
    const panel = byId(`panel-${id}`);
    const button = byId(`tab-${id}`);
    const active = id === tabId;
    toggleHidden(panel, !active);
    button?.classList.toggle('is-active', active);
    button?.setAttribute('aria-selected', String(active));
  });
  // A-024: las suscripciones de permisos se abren al entrar en «Registros» y
  // se cancelan al salir. Se avisa al llamador (main.js) para que las gestione.
  onPermitsTabChange?.(tabId === 'records');

  // A-006 (Bloque 2b): el estado del índice del kiosco solo interesa cuando se
  // está gestionando el personal.
  if (tabId === 'people' && typeof document !== 'undefined') {
    void import('./adminIndex.js').then((module) => module.renderKioskIndexPanel()).catch(() => {});
  }

  // Diagnóstico de zona horaria y relojes: se repinta al abrir «Registros».
  if (tabId === 'records' && typeof document !== 'undefined') {
    renderTimezoneDiagnostics();
  }
}

/** Oculta o muestra un elemento con el atributo `hidden` y la clase `hidden`. */
export function toggleHidden(element, hidden) {
  if (!element) return;
  if (hidden) {
    element.setAttribute('hidden', '');
    element.classList.add('hidden');
  } else {
    element.removeAttribute('hidden');
    element.classList.remove('hidden');
  }
}

/** Pinta los chips de filtro (tipos de check y origen). */
export function renderFilterChips() {
  const actionsHost = byId('filter-actions');
  if (actionsHost) {
    actionsHost.innerHTML = ACTION_ORDER.map((actionId) => `
      <label class="chip is-active">
        <input type="checkbox" class="filter-action" value="${actionId}" checked>
        ${ACTIONS[actionId].label}
      </label>`).join('');
  }

  const originsHost = byId('filter-origins');
  if (originsHost) {
    originsHost.innerHTML = `
      <label class="chip is-active">
        <input type="checkbox" class="filter-origin" value="qr" checked> QR
      </label>
      <label class="chip is-active">
        <input type="checkbox" class="filter-origin" value="manual" checked> Manual
      </label>`;
  }

  // Mantiene el estilo del chip cuando se marca o desmarca.
  document.querySelectorAll('#filter-actions, #filter-origins').forEach((host) => {
    host.addEventListener('change', (event) => {
      const input = event.target.closest('input');
      if (!input) return;
      input.closest('.chip')?.classList.toggle('is-active', input.checked);
    });
  });
}

/** Aplica los filtros actuales del formulario. */
/**
 * Aplica los filtros actuales del formulario.
 *
 * Las fechas ya no se filtran solo en memoria: si hay rango, `main.js` vuelve a
 * suscribirse con `subscribeLogsRange` (consulta por `clientTs`, índice
 * automático) y aquí solo se aplican los demás filtros (texto, acción, origen)
 * sobre lo recibido.
 */
export function applyFilters() {
  const text = (byId('filter-text')?.value ?? '').toLowerCase().trim();
  const dateStart = byId('filter-date-start')?.value ?? '';
  const dateEnd = byId('filter-date-end')?.value ?? '';
  const actions = Array.from(document.querySelectorAll('.filter-action:checked')).map((input) => input.value);
  const origins = Array.from(document.querySelectorAll('.filter-origin:checked')).map((input) => input.value);

  state.filters = { text, dateStart, dateEnd, actions: new Set(actions), origins: new Set(origins) };
  filterLogsInMemory();
}

/** Limpia los filtros y muestra todo. */
export function clearFilters() {
  if (byId('filter-text')) byId('filter-text').value = '';
  if (byId('filter-date-start')) byId('filter-date-start').value = '';
  if (byId('filter-date-end')) byId('filter-date-end').value = '';
  document.querySelectorAll('.filter-action, .filter-origin').forEach((input) => {
    input.checked = true;
    input.closest('.chip')?.classList.add('is-active');
  });
  state.filteredLogs = null;
  state.filters = { text: '', dateStart: '', dateEnd: '', actions: new Set(), origins: new Set() };
  renderLogs();
}

/**
 * Aplica en memoria los filtros que NO son de fecha (texto, acción, origen).
 *
 * La fecha ya viene filtrada por la consulta cuando hay rango, así que aquí no
 * se vuelve a comparar (evita dos fuentes de verdad y discrepancias de zona
 * horaria). Si no hay rango, `state.logs` son los registros recientes.
 */
export function filterLogsInMemory() {
  const { text = '', actions = new Set(), origins = new Set(['qr', 'manual']) } = state.filters ?? {};
  const actionList = Array.from(actions ?? []);
  const originList = Array.from(origins ?? []);
  state.filteredLogs = state.logs.filter((log) => {
    const matchesText = !text
      || log.personName.toLowerCase().includes(text)
      || log.personId.toLowerCase().includes(text);
    const matchesAction = actionList.length === 0 || actionList.includes(log.action);
    const matchesOrigin = originList.length === 0 || originList.includes(log.origin);
    return matchesText && matchesAction && matchesOrigin;
  });
  renderLogs();
}

/**
 * Aviso de rango truncado en la vista (A-025).
 *
 * La vista se queda en `MAX_RANGE_ROWS`; la exportación sí recorre todas las
 * páginas. El aviso explica justo eso para que nadie crea que faltan datos.
 *
 * @param {{truncated: boolean, shown: number, max: number}} info
 */
export function renderRangeNotice(info = { truncated: false, shown: 0, max: 0 }) {
  const notice = byId('range-notice');
  if (!notice) return;
  toggleHidden(notice, !info.truncated);
  if (!info.truncated) {
    setText(notice, '');
    return;
  }
  setText(
    notice,
    `La vista muestra los ${info.max.toLocaleString('es-MX')} registros más recientes del rango (recibidos ${info.shown.toLocaleString('es-MX')}). `
    + 'Acota las fechas para ver el resto; la exportación sí descarga el rango completo.',
  );
}

/** Texto de permisos/incapacidades de una persona (caché en memoria). */
export function permitsTextFor(personId) {
  const { permisos, incapacidades } = permitsSummary(
    state.permitsByPerson.get(personId) ?? [],
    state.leavesByPerson.get(personId) ?? [],
  );
  return [permisos && `Permiso: ${permisos}`, incapacidades && `Incapacidad: ${incapacidades}`]
    .filter(Boolean)
    .join(' | ');
}

/**
 * Pinta la lista de asistencias agrupada por día.
 *
 * Cada fila muestra SOLO la hora (24 h); la fecha va en el encabezado del día
 * («Hoy · viernes 13 de noviembre»), en el `title`/`aria-label` de la fila y en
 * las exportaciones. El día se calcula con la zona del negocio, igual que la
 * hora, así que una fila nunca aparece bajo una fecha distinta a su hora.
 */
export function renderLogs() {
  const container = byId('logs-container');
  if (!container) return;
  const logs = visibleLogs();
  setText('logs-count', `${logs.length} registro${logs.length === 1 ? '' : 's'}`);
  if (logs.length === 0) {
    container.innerHTML = `<li class="log-list__empty">${emptyStateMarkup('filter', 'No se encontraron registros con estos filtros.')}</li>`;
    return;
  }
  const corrections = new Map();
  container.innerHTML = logDayGroupsMarkup(logs, {
    permitsText: (personId) => permitsTextFor(personId),
    correctionFor: (logId) => {
      if (!corrections.has(logId)) corrections.set(logId, state.corrections.get(logId) ?? null);
      return corrections.get(logId);
    },
  });
}

/** Última medición de reloj, en el formato que usa la pantalla de diagnóstico. */
function clockCheckForDiagnostics() {
  const check = lastClockCheck();
  if (!check) return null;
  return { offsetMs: check.offsetMs, source: check.source, checkedAt: check.checkedAt };
}

/**
 * Repinta la pantalla de diagnóstico del panel (zona, relojes y registros con
 * desfase). Se llama al abrir la pestaña «Registros» y al recuperar el foco.
 *
 * - «Hora del servidor» solo tiene dato desde el SITIO PUBLICADO (cabecera
 *   `Date` de Hosting): en localhost aparece «Sin datos».
 * - Los registros con «Hora del dispositivo con desfase» se detectan con
 *   `ts` (servidor) frente a `clientTs` (dispositivo): diferencia > 5 min.
 */
export function renderTimezoneDiagnostics() {
  const rowsHost = byId('diag-rows');
  if (!rowsHost) return;
  const rows = diagnosticRows({ clock: clockCheckForDiagnostics() });
  rowsHost.innerHTML = rows.map((row) => `
    <div class="diag-row">
      <dt>${escapeHtml(row.label)}</dt>
      <dd>
        <span class="diag-row__value">${escapeHtml(row.value)}</span>
        ${row.hint ? `<span class="diag-row__hint">${escapeHtml(row.hint)}</span>` : ''}
      </dd>
    </div>`).join('');

  const driftHost = byId('diag-drifted');
  if (!driftHost) return;
  const drifted = driftedLogs(state.logs ?? []);
  if (drifted.length === 0) {
    driftHost.innerHTML = `<li class="diag-drift__empty">${icon('check', 'icon icon--sm')} Ningún registro reciente con el reloj del dispositivo desfasado.</li>`;
    return;
  }
  driftHost.innerHTML = drifted.map((log) => {
    const diff = serverVsClientDiffMs(log.clientTs, log.ts);
    return `<li class="diag-drift">
      <span>${escapeHtml(log.personName || log.personId || '—')} · ${escapeHtml(actionLabel(log.action))} · registrado ${escapeHtml(formatDateTime(log.clientTs))}</span>
      <span class="badge badge--drift">${icon('alert', 'icon icon--xs')} ${escapeHtml(describeDrift(diff))} frente al servidor</span>
    </li>`;
  }).join('');
}

/* --------------------- Cola offline del dispositivo (Fase 3) --------------------- */

const STATE_LABELS = {
  [SEND_STATE.PENDING]: 'Pendiente',
  [SEND_STATE.REJECTED]: 'Rechazado',
};

/**
 * Pinta el resumen de la cola local y la lista de pendientes y rechazados.
 * Solo refleja lo registrado en ESTE dispositivo: la cola de envío real es
 * la de Firestore y no se puede consultar entre dispositivos sin reglas.
 */
export function renderQueue() {
  const summaryHost = byId('queue-summary');
  const listHost = byId('queue-list');
  if (!summaryHost || !listHost) return;

  const { pending, rejected, synced, total } = queueSummary();
  setText(
    summaryHost,
    total === 0
      ? 'Sin envíos registrados en este dispositivo.'
      : `${pending} pendiente${pending === 1 ? '' : 's'} · ${rejected} rechazado${rejected === 1 ? '' : 's'} · ${synced} sincronizado${synced === 1 ? '' : 's'}`,
  );

  const relevant = [
    ...entriesByState(SEND_STATE.REJECTED),
    ...entriesByState(SEND_STATE.PENDING),
  ].slice(0, 40);

  if (relevant.length === 0) {
    listHost.innerHTML = `<li>${emptyStateMarkup('check', 'No hay envíos pendientes ni rechazados.')}</li>`;
    return;
  }

  listHost.innerHTML = relevant.map((entry) => {
    const actionLabel = ACTIONS[entry.action]?.label ?? entry.action ?? '—';
    const when = formatDateTime(entry.clientTs);
    const origin = entry.origin === 'manual' ? 'Manual' : 'QR';
    const reason = entry.state === SEND_STATE.REJECTED
      ? `<span class="badge badge--inactive" title="${escapeHtml(entry.errorCode || '')}">${escapeHtml(rejectedReasonLabel(entry.errorCode))}</span>`
      : '<span class="badge badge--pending">En cola</span>';
    // A-012: reintento visible solo para rechazos que puede resolver un
    // reintento (cuota o conexión) y siempre con comprobación en el servidor.
    const retry = canRetry(entry)
      ? `<button type="button" class="btn btn--ghost btn--sm" data-action="retry-rejected"
                 data-id="${escapeHtml(entry.id)}" aria-label="Reintentar el envío de ${escapeHtml(entry.personName ?? entry.personId ?? 'este registro')}">Reintentar</button>`
      : '';
    return `
      <li class="queue-item" data-state="${entry.state}">
        <span class="queue-item__state">${STATE_LABELS[entry.state] ?? entry.state}</span>
        <span class="queue-item__main">
          <strong>${escapeHtml(entry.personName ?? entry.personId ?? '—')}</strong>
          <span class="queue-item__meta">${escapeHtml(actionLabel)} · ${escapeHtml(origin)} · ${escapeHtml(when)}</span>
        </span>
        ${reason}
        ${retry}
      </li>`;
  }).join('');
}

/**
 * Reintenta un envío rechazado (A-012).
 *
 * Primero comprueba en el servidor que el documento no existe; si ya está,
 * solo se marca como sincronizado. Después reenvía con el MISMO id, así que un
 * doble clic nunca duplica el registro.
 *
 * @param {string} logId
 */
export async function retryRejectedLog(logId) {
  const button = document.querySelector(`[data-action="retry-rejected"][data-id="${CSS.escape(logId)}"]`);
  button?.setAttribute('aria-busy', 'true');
  try {
    const outcome = await reintentarRechazado(logId);
    if (outcome.ok && outcome.alreadySynced) {
      showToast('Ese registro ya estaba en el servidor: se marcó como sincronizado.', 'info');
    } else if (outcome.ok) {
      showToast('Registro reenviado y confirmado por el servidor.', 'success');
    } else if (outcome.code === 'queued') {
      showToast('Sin conexión. Se reintentará cuando vuelva la red.', 'warning');
    } else {
      showToast('No se pudo reenviar. Si el rechazo es de las reglas, avisa al administrador.', 'error');
    }
  } finally {
    button?.removeAttribute('aria-busy');
    renderQueue();
  }
}

/** Descarga un CSV con los envíos rechazados de este dispositivo. */
export function exportRejectedCsv() {
  const rejected = entriesByState(SEND_STATE.REJECTED);
  if (rejected.length === 0) {
    showToast('No hay registros rechazados para exportar.', 'info');
    return;
  }
  const blob = new Blob([rejectedToCsv()], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'HEPA_Rechazados.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast('Archivo CSV descargado', 'success');
}

/** Fuerza una sincronización desde el panel. */
export async function syncFromAdmin() {
  try {
    await syncNow();
    renderQueue();
    showToast('Sincronización solicitada', 'success');
  } catch {
    showToast('No se pudo sincronizar todavía. Se reintentará.', 'warning');
  }
}

