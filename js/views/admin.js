/**
 * Panel de administración: pestañas, filtros de asistencias y exportación.
 */
import { ACTION_ORDER, ACTIONS, MESSAGES } from '../config.js';
import { state, personById, visibleLogs } from '../state.js';
import { byId, setText } from '../utils/dom.js';
import { dayKeyRange, formatDateTime, formatDayKeyShort } from '../utils/format.js';
import { deleteLog } from '../repository.js';
import { showToast } from '../ui/toast.js';
import { emptyStateMarkup, logRowMarkup } from '../ui/render.js';
import { confirmAction } from '../ui/confirm.js';
import { permitsSummary } from '../utils/permisos.js';

/** Cambia de pestaña en el panel. */
export function switchAdminTab(tabId) {
  ['logs', 'people', 'records'].forEach((id) => {
    const panel = byId(`panel-${id}`);
    const button = byId(`tab-${id}`);
    const active = id === tabId;
    toggleHidden(panel, !active);
    button?.classList.toggle('is-active', active);
    button?.setAttribute('aria-selected', String(active));
  });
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
export function applyFilters() {
  const text = (byId('filter-text')?.value ?? '').toLowerCase().trim();
  const dateStart = byId('filter-date-start')?.value ?? '';
  const dateEnd = byId('filter-date-end')?.value ?? '';
  const actions = Array.from(document.querySelectorAll('.filter-action:checked')).map((input) => input.value);
  const origins = Array.from(document.querySelectorAll('.filter-origin:checked')).map((input) => input.value);

  const startRange = dateStart ? dayKeyRange(dateStart) : null;
  const endRange = dateEnd ? dayKeyRange(dateEnd) : null;

  state.filters = { text, dateStart, dateEnd, actions: new Set(actions), origins: new Set(origins) };
  state.filteredLogs = state.logs.filter((log) => {
    const matchesText = !text
      || log.personName.toLowerCase().includes(text)
      || log.personId.toLowerCase().includes(text);
    const matchesAction = actions.length === 0 || actions.includes(log.action);
    const matchesOrigin = origins.length === 0 || origins.includes(log.origin);
    // Se compara contra el fin del día para no excluir el último día del rango.
    const afterStart = !startRange || (log.clientTs ?? 0) >= startRange.start;
    const beforeEnd = !endRange || (log.clientTs ?? 0) <= endRange.end;
    return matchesText && matchesAction && matchesOrigin && afterStart && beforeEnd;
  });

  renderLogs();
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

/** Texto de permisos/incapacidades de una persona (caché en memoria). */
export function permitsTextFor(personId) {
  const person = personById(personId);
  if (!person) return '';
  const { permisos, incapacidades } = permitsSummary(
    person,
    state.permitsByPerson.get(personId) ?? [],
    state.leavesByPerson.get(personId) ?? [],
  );
  return [permisos && `Permiso: ${permisos}`, incapacidades && `Incapacidad: ${incapacidades}`]
    .filter(Boolean)
    .join(' | ');
}

/** Pinta la lista de asistencias. */
export function renderLogs() {
  const container = byId('logs-container');
  if (!container) return;
  const logs = visibleLogs();
  setText('logs-count', `${logs.length} registro${logs.length === 1 ? '' : 's'}`);
  if (logs.length === 0) {
    container.innerHTML = `<li>${emptyStateMarkup('filter', 'No se encontraron registros con estos filtros.')}</li>`;
    return;
  }
  container.innerHTML = logs.map((log) => logRowMarkup(log, { permitsText: permitsTextFor(log.personId) })).join('');
}
