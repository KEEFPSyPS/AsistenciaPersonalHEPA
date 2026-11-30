/* eslint-disable no-unsanitized/property -- `insertAdjacentHTML` se revisa aparte.
 * El panel pinta listas y tarjetas con `innerHTML`/`insertAdjacentHTML`. Todo
 * dato de una persona (nombre, código, cargo, motivo) pasa por `escapeHtml`
 * (`utils/dom.js`) y los valores propios son constantes de `config.js`.
 * `tests/xss-superficies.test.js` comprueba con datos maliciosos que nada de eso
 * sale sin escapar.
 */
/**
 * Panel de administración: pestañas, filtros de asistencias, exportación y
 * resumen de envíos pendientes/rechazados del dispositivo.
 */
import { ACTION_ORDER, ACTIONS } from '../config.js';
import { state, recentErrors, visibleLogs } from '../state.js';
import { byId, escapeHtml, setText } from '../utils/dom.js';
import { formatDateTime, formatDayKeyFull, dayKeyOf, todayKey } from '../utils/format.js';
import { describeDrift, diagnosticRows, driftedLogs, serverVsClientDiffMs } from '../utils/diagnostics.js';
import { lastClockCheck } from '../offline/timeSync.js';
import { icon } from '../ui/icons.js';
import { permitsSummary } from '../utils/permisos.js';
import { showToast } from '../ui/toast.js';
import { actionLabel, emptyStateMarkup, logDayGroupsMarkup } from '../ui/render.js';
import { SEND_STATE, canRetry, entriesByState, rejectedReasonLabel, rejectedToCsv } from '../offline/ledger.js';
import { queueSummary, syncNow } from '../offline/sync.js';
import { reintentarRechazado } from '../asistencia.js';
import { renderDiagnosticoTecnico } from '../ui/diagnosticoPantalla.js';
import { cspViolations } from './kiosco.js';
import { renderPeople } from './personas.js';
import { renderRecords } from './registros.js';

/** Registros que se pintan al abrir la lista; «Cargar más» añade otro tramo. */
export const PAGE_SIZE = 60;

/**
 * Estado de la vista de la lista (NO afecta a los datos): tramo visible y
 * firmas de lo ya pintado. Permite no reconstruir la lista entera cuando
 * solo cambió un registro (una anulación, un permiso…).
 */
const logListView = {
  /** Cuántos registros se muestran (crece con «Cargar más»). */
  limit: PAGE_SIZE,
  /** ¿Llegaron datos alguna vez? Si no, se muestra el estado «cargando». */
  loaded: false,
  /** Firma del contenido pintado por día (para repintar solo lo cambiado). */
  signatures: new Map(),
  /** ¿Hay registros en memoria que no se muestran por el tramo actual? */
  hasMore: false,
};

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
    renderRecentErrors();
  }
  // Los paneles que se dejan de ver se vacían: en una tablet compartida no debe
  // quedar la lista de personal con nombres y códigos detrás de otra pestaña.
  clearHiddenPanels(tabId);
}

/** Contenedores del panel que se vacían al ocultarlo (solo datos pintados). */
const PANEL_CONTAINERS = {
  logs: ['logs-container', 'filter-chips'],
  people: ['people-container', 'queue-list'],
  records: ['permits-container', 'leaves-container'],
};

/**
 * Vacía los contenedores de los paneles que NO están visibles.
 *
 * No borra datos de `state`: al volver a la pestaña se repintan desde la
 * suscripción activa. Evita dejar nombres y códigos en el DOM de una tablet
 * compartida al cambiar de pestaña y deja el cambio de pestaña «con estado
 * limpio», sin acumular nodos entre visitas.
 *
 * @param {string} activeTab pestaña que se está viendo (`logs`|`people`|`records`)
 */
export function clearHiddenPanels(activeTab) {
  if (typeof document === 'undefined') return;
  Object.entries(PANEL_CONTAINERS).forEach(([tab, ids]) => {
    if (tab === activeTab) return;
    ids.forEach((id) => {
      const element = byId(id);
      if (element) element.innerHTML = '';
    });
  });
}

/**
 * Repinta la pestaña que se acaba de mostrar.
 *
 * Los paneles ocultos se vacían (arriba), así que al abrir uno hay que volver
 * a pintarlo desde los datos en memoria. Se ejecuta después de cambiar la
 * visibilidad para que el usuario no vea un panel vacío.
 *
 * @param {string} tabId
 */
export function repaintActiveTab(tabId) {
  if (typeof document === 'undefined') return;
  if (tabId === 'logs') {
    renderLogs();
    return;
  }
  if (tabId === 'people') {
    renderPeople();
    renderQueue();
    return;
  }
  if (tabId === 'records') {
    renderRecords();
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

/**
 * Pinta los chips de filtro con ESTADOS CLAROS:
 *  - activo → relleno; inactivo → solo contorno;
 *  - si todos están activos, un único chip «Todos» en vez de cuatro iguales.
 *
 * La lógica de filtrado no cambia: los mismos `input` con las mismas clases.
 */
export function renderFilterChips() {
  pintarGrupoAcciones();
  pintarGrupoOrigenes();

  // Mantiene el estilo y el resumen al marcar o desmarcar un chip.
  document.querySelectorAll('#filter-actions, #filter-origins').forEach((host) => {
    host.addEventListener('change', (event) => {
      const input = event.target.closest('input');
      if (!input) return;
      // Al desmarcar el chip «Todos», se despliegan las opciones para poder
      // elegir (se conserva la selección que no sea la muestra del chip).
      const esTodos = Boolean(input.closest('.chip--all'));
      if (esTodos && !input.checked) input.checked = true;
      if (host.id === 'filter-actions') pintarGrupoAcciones();
      else pintarGrupoOrigenes();
      renderFiltersSummary();
    });
  });
  ['filter-text', 'filter-date-start', 'filter-date-end'].forEach((id) => {
    byId(id)?.addEventListener('input', () => renderFiltersSummary());
    byId(id)?.addEventListener('change', () => renderFiltersSummary());
  });
  // En móvil el panel arranca cerrado (la lista se ve de inmediato); en
  // escritorio lo abre el CSS aunque el atributo esté puesto.
  toggleFiltersPanel(false);
}

/** Chip único de un grupo con todas las opciones marcadas. */
function chipTodos(host, className, etiqueta) {
  host.innerHTML = `
    <label class="chip chip--all is-active">
      <input type="checkbox" class="${className}" value="${etiqueta === 'QR y Manual' ? 'manual' : ACTION_ORDER[0]}" checked>
      ${etiqueta}
    </label>`;
}

/** Grupo «Tipo de check»: «Todos» o los cuatro chips con su estado. */
function pintarGrupoAcciones() {
  const host = byId('filter-actions');
  if (!host) return;
  const detalle = Array.from(host.querySelectorAll('input')).filter((input) => !input.closest('.chip--all'));
  const chipTodosMarcado = Boolean(host.querySelector('.chip--all input')?.checked);
  // Estado inicial (sin chips) o chip «Todos» marcado → «Todos».
  const todosMarcados = detalle.length > 0 && detalle.every((input) => input.checked);
  if (detalle.length === 0 || todosMarcados || chipTodosMarcado) {
    chipTodos(host, 'filter-action', 'Todos los checks');
    return;
  }
  const marcados = new Set(detalle.filter((input) => input.checked).map((input) => input.value));
  host.innerHTML = ACTION_ORDER.map((actionId) => `
    <label class="chip${marcados.has(actionId) ? ' is-active' : ''}">
      <input type="checkbox" class="filter-action" value="${actionId}" ${marcados.has(actionId) ? 'checked' : ''}>
      ${ACTIONS[actionId].label}
    </label>`).join('');
}

/** Grupo «Origen»: «Todos» o «QR» / «Manual» con su estado. */
function pintarGrupoOrigenes() {
  const host = byId('filter-origins');
  if (!host) return;
  const detalle = Array.from(host.querySelectorAll('input')).filter((input) => !input.closest('.chip--all'));
  const todo = host.querySelector('.chip--all input');
  const todosMarcados = detalle.length > 0 && detalle.every((input) => input.checked);
  if (detalle.length === 0 || todosMarcados || (todo && todo.checked)) {
    chipTodos(host, 'filter-origin', 'QR y Manual');
    return;
  }
  const marcados = new Set(detalle.filter((input) => input.checked).map((input) => input.value));
  host.innerHTML = `
    <label class="chip${marcados.has('qr') ? ' is-active' : ''}">
      <input type="checkbox" class="filter-origin" value="qr" ${marcados.has('qr') ? 'checked' : ''}> QR
    </label>
    <label class="chip${marcados.has('manual') ? ' is-active' : ''}">
      <input type="checkbox" class="filter-origin" value="manual" ${marcados.has('manual') ? 'checked' : ''}> Manual
    </label>`;
}

/** Marca un input como activo (o no) para que el CSS lo pinte relleno/contorno. */
// (el estilo de `.chip.is-active` ya lo controla la clase; sin duplicar estilos)

/**
 * Resumen de una línea de los filtros activos:
 * «Todos los checks · QR y Manual · Hoy», «Entrada · Manual · 13/11/2026».
 */
export function renderFiltersSummary() {
  const host = byId('filters-summary');
  if (!host) return;
  const acciones = Array.from(document.querySelectorAll('.filter-action:checked'))
    .map((input) => input.value).filter(Boolean);
  const origenes = Array.from(document.querySelectorAll('.filter-origin:checked'))
    .map((input) => input.value).filter(Boolean);
  const chipTodosAcciones = Boolean(document.querySelector('#filter-actions .chip--all'));
  const chipTodosOrigenes = Boolean(document.querySelector('#filter-origins .chip--all'));
  const todosLosChecks = chipTodosAcciones || acciones.length === 0 || acciones.length === ACTION_ORDER.length;
  const partes = [];
  partes.push(todosLosChecks
    ? 'Todos los checks'
    : acciones.map((id) => ACTIONS[id]?.label ?? id).join(', '));
  const todosLosOrigenes = chipTodosOrigenes || origenes.length === 2 || origenes.length === 0;
  partes.push(todosLosOrigenes ? 'QR y Manual' : origenes.map((o) => (o === 'manual' ? 'Manual' : 'QR')).join(', '));
  const rango = activeDateRangeLabel();
  partes.push(rango ? `Fechas ${rango}` : 'Todo el historial');
  const texto = (byId('filter-text')?.value ?? '').trim();
  if (texto) partes.push(`“${texto}”`);
  host.textContent = partes.join(' · ');
}

/** Abre o cierra el panel de filtros (solo cambia la vista, no los filtros). */
export function toggleFiltersPanel(expandir) {
  const card = byId('filters-card');
  const body = byId('filters-body');
  const toggle = byId('filters-toggle');
  if (!card || !body || !toggle) return;
  const abierto = expandir ?? !card.classList.contains('is-open');
  card.classList.toggle('is-open', abierto);
  toggle.setAttribute('aria-expanded', String(abierto));
  toggleHidden(body, !abierto);
  renderFiltersSummary();
}

/** Cierra el menú «Exportar». */
export function closeExportMenu() {
  const menu = byId('export-menu-list');
  const toggle = byId('export-toggle');
  if (menu) toggleHidden(menu, true);
  toggle?.setAttribute('aria-expanded', 'false');
}

/** Alterna el menú «Exportar». */
export function toggleExportMenu() {
  const menu = byId('export-menu-list');
  const toggle = byId('export-toggle');
  if (!menu || !toggle) return;
  const abrir = menu.hidden;
  toggleHidden(menu, !abrir);
  toggle.setAttribute('aria-expanded', String(abrir));
  // Al abrir, el foco pasa al primer ítem del menú (nunca lo cambia al cerrar).
  if (abrir) menu.querySelector('[role="menuitem"]')?.focus();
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
  const actions = Array.from(document.querySelectorAll('.filter-action:checked'))
    .map((input) => input.value)
    // El chip «Todos» no filtra por tipo (trae solo un valor de muestra).
    .filter((value) => value && !document.querySelector(`#filter-actions .chip--all input[value="${value}"]`));
  const origins = Array.from(document.querySelectorAll('.filter-origin:checked'))
    .map((input) => input.value)
    .filter((value) => value && !document.querySelector(`#filter-origins .chip--all input[value="${value}"]`));

  state.filters = { text, dateStart, dateEnd, actions: new Set(actions), origins: new Set(origins) };
  filterLogsInMemory();
}

/** Limpia los filtros y muestra todo. */
export function clearFilters() {
  if (byId('filter-text')) byId('filter-text').value = '';
  if (byId('filter-date-start')) byId('filter-date-start').value = '';
  if (byId('filter-date-end')) byId('filter-date-end').value = '';
  // Vuelve al estado «Todos» (chip único) en ambos grupos.
  const acciones = byId('filter-actions');
  const origenes = byId('filter-origins');
  if (acciones) acciones.innerHTML = '';
  if (origenes) origenes.innerHTML = '';
  pintarGrupoAcciones();
  pintarGrupoOrigenes();
  renderFiltersSummary();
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
  renderLogsCount(logs);
  container.setAttribute('aria-busy', String(!logListView.loaded));

  if (!logListView.loaded) {
    // El HTML ya trae los esqueletos: no se tocan hasta que lleguen datos.
    return;
  }
  if (logs.length === 0) {
    renderEmptyLogs(container);
    return;
  }
  if (container.querySelector('.log-skeleton')) container.innerHTML = '';

  const mostrados = logs.slice(0, logListView.limit);
  logListView.hasMore = logs.length > mostrados.length;
  renderLogGroupsIncremental(container, mostrados);
  renderLoadMore();
}

/** Contador: «83 registros» + el rango de fechas activo, si lo hay. */
function renderLogsCount(logs) {
  const partes = [`${logs.length} registro${logs.length === 1 ? '' : 's'}`];
  const rango = activeDateRangeLabel();
  if (rango) partes.push(rango);
  setText('logs-count', partes.join(' · '));
}

/** Texto del rango de fechas activo ('' si no hay filtro de fechas). */
export function activeDateRangeLabel() {
  const desde = byId('filter-date-start')?.value ?? '';
  const hasta = byId('filter-date-end')?.value ?? '';
  if (!desde && !hasta) return '';
  if (desde && hasta && desde === hasta) return `el ${formatDayKeyFull(desde)}`;
  if (desde && hasta) return `del ${formatDayKeyFull(desde)} al ${formatDayKeyFull(hasta)}`;
  if (desde) return `desde el ${formatDayKeyFull(desde)}`;
  return `hasta el ${formatDayKeyFull(hasta)}`;
}

/** Estado vacío con un botón para limpiar los filtros. */
function renderEmptyLogs(container) {
  const firma = ['vacio', state.filters.text ?? '', state.filters.actions?.size ?? 0, state.filters.origins?.size ?? 0].join(':');
  if (logListView.signatures.size === 1 && logListView.signatures.get('empty') === firma) return;
  logListView.signatures = new Map([['empty', firma]]);
  container.innerHTML = `
    <li class="log-list__empty">
      <div class="empty-state">
        ${icon('filter', 'icon icon--lg')}
        <p>Sin registros con estos filtros.</p>
        <button type="button" class="btn btn--ghost btn--sm" data-action="clear-filters">Limpiar filtros</button>
      </div>
    </li>`;
}

/**
 * Agrupa por día y reemplaza SOLO los días cuyo contenido cambió.
 * @param {HTMLElement} container
 * @param {object[]} logs registros del tramo visible
 */
function renderLogGroupsIncremental(container, logs) {
  const correcciones = new Map();
  const correctionFor = (logId) => {
    if (!correcciones.has(logId)) correcciones.set(logId, state.corrections.get(logId) ?? null);
    return correcciones.get(logId);
  };
  const permisos = new Map();
  const permitsText = (personId) => {
    if (!permisos.has(personId)) permisos.set(personId, permitsTextFor(personId));
    return permisos.get(personId);
  };

  const grupos = new Map();
  const orden = [];
  for (const log of logs) {
    const dia = dayKeyOf(log.clientTs);
    if (!grupos.has(dia)) {
      grupos.set(dia, []);
      orden.push(dia);
    }
    grupos.get(dia).push(log);
  }

  const hoy = todayKey();
  const firmas = new Map();
  for (const dia of orden) {
    const registros = grupos.get(dia);
    const firma = JSON.stringify([
      hoy,
      registros.map((log) => [
        log.id,
        log.clientTs,
        log.syncStatus ?? '',
        log.origin ?? '',
        log.personName ?? '',
        correctionFor(log.id)?.motivo ?? '',
        permitsText(log.personId),
      ]),
    ]);
    firmas.set(dia, firma);
    const existente = container.querySelector(`.log-group[data-day="${CSS.escape(dia)}"]`);
    if (existente && logListView.signatures.get(dia) === firma) continue;
    const html = logDayGroupsMarkup(registros, { permitsText, correctionFor, today: hoy });
    if (existente) existente.outerHTML = html;
    // `insertAdjacentHTML` con markup de `logDayGroupsMarkup` (todos los valores
    // escapados): la regla no puede comprobarlo, se marca el caso puntual.
    // eslint-disable-next-line no-unsanitized/method
    else container.insertAdjacentHTML('beforeend', html);
  }

  // Días que ya no pertenecen al tramo visible.
  container.querySelectorAll('.log-group').forEach((nodo) => {
    if (!firmas.has(nodo.dataset.day)) nodo.remove();
  });
  logListView.signatures = firmas;
}

/** Muestra u oculta «Cargar más» según el tramo pendiente. */
function renderLoadMore() {
  const host = byId('log-more');
  if (!host) return;
  toggleHidden(host, !logListView.hasMore);
}

/** Añade otro tramo de registros a la lista. */
export function loadMoreLogs() {
  logListView.limit += PAGE_SIZE;
  renderLogs();
}

/** Enciende el estado «cargando» (esqueletos) al empezar una consulta nueva. */
export function markLogsLoading() {
  logListView.loaded = false;
  const container = byId('logs-container');
  if (container) container.setAttribute('aria-busy', 'true');
}

/** Marca la lista como cargada (el repintado limpia los esqueletos). */
export function markLogsLoaded() {
  logListView.loaded = true;
}

/** Muestra u oculta el aviso discreto de «datos desde caché» (sin conexión). */
export function renderLogsCacheNote(cached) {
  const nota = byId('log-cache-note');
  if (nota) toggleHidden(nota, !cached);
}

/**
 * Estado de ERROR de la lista: no hay datos y la consulta falló.
 * Muestra un mensaje claro y un botón para reintentar (reutiliza «Filtrar»).
 */
export function renderLogsError() {
  const container = byId('logs-container');
  if (!container) return;
  logListView.loaded = true;
  logListView.signatures = new Map([['error', 'error']]);
  container.setAttribute('aria-busy', 'false');
  container.innerHTML = `
    <li class="log-list__empty">
      <div class="empty-state">
        ${icon('alert', 'icon icon--lg')}
        <p>No se pudieron cargar los registros.</p>
        <button type="button" class="btn btn--ghost btn--sm" data-action="apply-filters">Reintentar</button>
      </div>
    </li>`;
  renderLoadMore();
}

/** ¿La lista quedó truncada por el tramo visible? */
export function logsHaveMore() {
  return logListView.hasMore;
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
  // 1.0.1: versión visible + «Detalles técnicos» copiables (sin datos).
  void renderDiagnosticoTecnico(cspViolations);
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

/**
 * Pinta el registro LOCAL de los últimos errores (máx. 20).
 *
 * Se alimenta de `recentErrors` (state.js): fallos de los manejadores de clic
 * delegados y de la limpieza del panel. Solo nombre, hora, mensaje limpio y
 * las primeras líneas de la traza; nunca datos de personas ni rutas.
 *
 * @param {Array<{at: number, source: string, name: string, message: string, trace: string}>} [entries]
 */
export function renderRecentErrors(entries = recentErrors.list()) {
  const host = byId('diag-recent-errors');
  if (!host) return;
  if (!Array.isArray(entries) || entries.length === 0) {
    host.innerHTML = '<li class="diag-drift__empty">Ningún error registrado.</li>';
    return;
  }
  host.innerHTML = entries.map((entry) => {
    const when = formatDateTime(entry.at, 'time') || '—';
    return `<li class="diag-drift diag-error">
      <span class="diag-error__head">
        <strong>${escapeHtml(entry.name || 'Error')}</strong>
        <span class="diag-row__hint">${escapeHtml(when)} · ${escapeHtml(entry.source || 'app')}</span>
      </span>
      <span>${escapeHtml(entry.message || '—')}</span>
      ${entry.trace ? `<pre class="diag-error__trace">${escapeHtml(entry.trace)}</pre>` : ''}
    </li>`;
  }).join('');
}

/** Vacía el registro local de errores y repinta la lista. */
export function clearRecentErrors() {
  recentErrors.clear();
  renderRecentErrors();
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

