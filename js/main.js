/* eslint-disable no-unsanitized/property --
 * Punto de entrada: vacía contenedores con `innerHTML` y pinta el aviso de
 * configuración. Los textos del aviso se escapan con `escapeHtml` y los vaciados
 * usan markup CONSTANTE de este archivo. La regla no distingue ese caso; el
 * resto de la app tiene su propio tratamiento y las pruebas de XSS cubren las
 * funciones de render.
 */
/**
 * Punto de entrada de la aplicación.
 *
 *  1. Inyecta el sprite de íconos y prepara la interfaz.
 *  2. Inicia el flujo único de autenticación.
 *  3. Se suscribe a Firestore cuando hay sesión (personas, asistencias,
 *     permisos e incapacidades).
 *  4. Delega los clics del panel de administración.
 */
import { APP_VERSION, SESSION, STORAGE_KEYS, validateConfig } from './config.js';
/**
 * Promesa de carga del SDK, resuelta una sola vez.
 *
 * El kiosco pinta la interfaz sin esperarla y las funciones que necesitan el
 * SDK hacen `await loadFirebaseModules()` (nunca `await` en el arranque: eso
 * retrasaba el primer render ~4 s en CPU simulada 4× más lenta).
 *
 * Los módulos NO se guardan en variables globales del archivo: lo que usa la app
 * son `authApi` y `repo` (más abajo), que se asignan al resolver esta promesa.
 */
let sdkReady = null;

/** Carga perezosa de los módulos que dependen del SDK de Firebase. */
function loadFirebaseModules() {
  if (!sdkReady) {
    sdkReady = Promise.all([
      import('./auth.js'),
      import('./repository.js'),
      import('./firebase.js'),
    ]).then(([auth, repo, fb]) => ({ auth, repo, fb }));
  }
  return sdkReady;
}
import { clearSubscriptions, recentErrors, state, toUnsubscribe, trackSubscription, visibleLogs } from './state.js';
import {
  MAX_RANGE_ROWS,
  describeRange,
  needsConfirmation,
  rangeDays,
  rangeFromDayKeys,
} from './utils/rangeQuery.js';
import { injectSprite } from './ui/icons.js';
import { initModals, watchModalBackground, closeModal, openModal } from './ui/modals.js';
import { showToast } from './ui/toast.js';
import { showView, VIEWS, onViewChange } from './ui/views.js';
import { confirmAction, initConfirm } from './ui/confirm.js';
import { byId, escapeHtml, setHidden, setText } from './utils/dom.js';
import { initKiosco, handleVisibilityChange, refreshClockStatus, renderClockWarning, renderConnectionStatus, renderDeviceState, showUpdateBanner } from './views/kiosco.js';
import { initLogin, renderAdminUser, renderLoginState } from './views/login.js';
import {
  applyFilters,
  clearFilters,
  clearRecentErrors,
  closeExportMenu,
  exportRejectedCsv,
  filterLogsInMemory,
  loadMoreLogs,
  markLogsLoaded,
  renderLogsCacheNote,
  renderLogsError,
  renderFilterChips,
  renderLogs,
  renderQueue,
  renderRangeNotice,
  renderRecentErrors,
  renderTimezoneDiagnostics,
  repaintActiveTab,
  retryRejectedLog,
  switchAdminTab,
  syncFromAdmin,
  toggleExportMenu,
  toggleFiltersPanel,
} from './views/admin.js';
import { initPeople, renderPeople } from './views/personas.js';
import { rebuildIndexFromPanel, refreshKioskIndexPanel } from './views/adminIndex.js';
import { initRecords, renderRecords } from './views/registros.js';
import { closeLogDetail, openLogDetail, openLogDetailFromRow, resetLogDetail } from './views/logDetalle.js';
import {
  exportRecordsExcel,
  exportRecordsPdf,
  exportVisibleLogsToExcel,
  exportVisibleLogsToPdf,
  shareVisibleLogs,
} from './views/reportes.js';
import { writeLocalIndex } from './offline/kioskIndex.js';
import { onQueueChange, startSyncLoop, stopSyncLoop, syncNow } from './offline/sync.js';
import { createIdleLogout } from './ui/idleLogout.js';
import { installGlobalErrorHandlers } from './ui/errors.js';
import { guardHandler } from './ui/guardedHandler.js';
import { createDisposer } from './utils/disposer.js';
import { hasUnsavedFormData, RELOAD_CONFIRM_MESSAGE } from './ui/forms.js';
import { acquirePrimaryTab, SECONDARY_TAB_MESSAGE } from './pwa/singleTab.js';
import { configureClock, measureNow, startClockWatch, stopClockWatch } from './offline/clockGuard.js';
import { copiarTexto, ejecutarPruebaCamara, renderDiagnosticoTecnico, textoDiagnostico } from './ui/diagnosticoPantalla.js';
import { cspViolations } from './views/kiosco.js';
import { applyUpdate, retryPendingUpdate } from './pwa/register-sw.js';
import { initServiceWorker, requestPersistentStorage } from './pwa/register-sw.js';
import { initInstallPrompt, promptInstall } from './pwa/install.js';
import { toggleFullscreen } from './pwa/fullscreen.js';

/**
 * El arranque se ejecuta SOLO en un navegador con la app montada.
 *
 * Sin esta guarda, importar este módulo (por ejemplo en una prueba unitaria)
 * lanzaba `bootstrap()` y encadenaba errores de un DOM que no existe. La app
 * real siempre tiene `document` y `#main`.
 */
function shouldAutoStart() {
  return typeof document !== 'undefined' && typeof window !== 'undefined' && Boolean(byId('main'));
}

/* ------------------------------ Tema claro/oscuro ------------------------------ */

/** Color de la barra del navegador según el tema activo. */
const THEME_COLORS = { light: '#f1f5f9', dark: '#060d18' };

/** Sincroniza el `theme-color` con el tema efectivo. */
function syncThemeColor(theme) {
  const effective = theme ?? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    meta.setAttribute('content', THEME_COLORS[effective] ?? THEME_COLORS.light);
  });
}

function applyStoredTheme() {
  const stored = localStorage.getItem(STORAGE_KEYS.theme);
  if (stored === 'dark' || stored === 'light') {
    document.documentElement.dataset.theme = stored;
  }
  syncThemeColor(stored);
  // Si el usuario no ha elegido tema, se sigue la preferencia del sistema.
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (!document.documentElement.dataset.theme) syncThemeColor(null);
  });
}

function toggleTheme() {
  const current = document.documentElement.dataset.theme
    ?? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem(STORAGE_KEYS.theme, next);
  syncThemeColor(next);
  const button = byId('theme-toggle');
  if (button) {
    button.setAttribute('aria-pressed', String(next === 'dark'));
    button.setAttribute('aria-label', next === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro');
  }
}

/* ------------------------------ Suscripciones ------------------------------ */

/**
 * Referencias a los módulos con SDK, resueltas en `init()`.
 * Se declaran aquí para que todas las funciones del archivo las usen.
 */
let repo = null;
let authApi = null;

/**
 * Contenedor ÚNICO de limpieza del panel (suscripciones, temporizadores y
 * listeners que dependen de la sesión). Se vacía con `disposePanelHandles()`.
 */
const panelDisposer = createDisposer();

/**
 * Suscripciones de permisos e incapacidades (A-024).
 *
 * Viven en su PROPIO contenedor porque se abren y se cierran al entrar y salir
 * de la pestaña «Registros», sin tocar las demás suscripciones del panel.
 */
const permitsDisposer = createDisposer();

/**
 * Generación de la suscripción de permisos. Cada vez que se reinicia se
 * incrementa: una suscripción que termina DESPUÉS (porque el usuario ya cambió
 * de pestaña o cerró sesión) se cancela en el acto en vez de quedarse viva.
 */
let permitsGeneration = 0;

/**
 * Cancela las suscripciones de permisos e incapacidades (A-024).
 *
 * El supervisor abre una suscripción POR PERSONA. Antes se suscribían nada
 * más cargar la lista de personas y no se cancelaban al cambiar de pestaña:
 * con 200 personas eran 400 listeners vivos (y lecturas) aunque nadie mirara
 * la pestaña de registros.
 */
export function stopPermitSubscriptions() {
  permitsGeneration += 1;
  permitsDisposer.disposeAll();
}

/**
 * Registra una manija de permisos/incapacidades en la generación actual.
 * Si la generación cambió mientras se esperaba la suscripción, se cancela ya.
 *
 * @param {any} handle manija devuelta por el repositorio
 * @param {number} generation generación con la que se pidió
 */
function trackPermitSubscription(handle, generation) {
  const unsubscribe = trackSubscription(handle);
  if (generation !== permitsGeneration) {
    // La pestaña se cerró (o la sesión terminó) mientras se suscribía.
    try {
      unsubscribe?.();
    } catch {
      // Ya estaba cerrada.
    }
    return;
  }
  permitsDisposer.add(unsubscribe);
}

/** Vuelve a suscribir permisos e incapacidades de cada persona conocida. */
async function refreshPermitsSubscriptions() {
  stopPermitSubscriptions();
  const generation = permitsGeneration;
  // El supervisor no puede leer incapacidades: solo se suscriben como admin.
  const canSeeLeaves = authApi.isAdmin();
  for (const person of state.people) {
    if (generation !== permitsGeneration) return;
    try {
      trackPermitSubscription(await repo.subscribePermits(person.id, (items) => {
        state.permitsByPerson.set(person.id, items);
        renderRecords();
        renderLogs();
      }), generation);
      if (canSeeLeaves) {
        // Las incapacidades se piden con `repo.` como los permisos: antes se
        // llamaba `subscribeLeaves(...)` como global y lanzaba ReferenceError.
        trackPermitSubscription(await repo.subscribeLeaves(person.id, (items) => {
          state.leavesByPerson.set(person.id, items);
          renderRecords();
          renderLogs();
        }), generation);
      }
    } catch (error) {
      // Sin red o sesión cerrada a mitad: se deja de reintentar y se sigue.
      // El fallo NO se silencia: queda en el registro local (diagnóstico).
      recentErrors.add(error, { source: 'permits' });
      return;
    }
  }
}

/**
 * Activa o desactiva las suscripciones de permisos según la pestaña visible
 * (A-024). Solo el panel de administración con sesión las necesita.
 * @param {boolean} active
 */
export async function setPermitsSubscriptionsActive(active) {
  if (!active) {
    stopPermitSubscriptions();
    return;
  }
  if (authApi?.hasAdminSession?.()) await refreshPermitsSubscriptions();
}

/**
 * Desvincula el dispositivo (A-008 / A-042) sin dejar nada a medias.
 *
 * Orden dentro de `try/finally` (igual que el cierre de sesión):
 *   1. Panel cerrado con `closeAdminSession` (cancela listeners y vacía el
 *      panel aunque una manija falle).
 *   2. `unlinkDevice` cierra la sesión del kiosco y borra TODO lo local.
 *   3. `finally`: se barren los contenedores del panel y las suscripciones
 *      pase lo que pase, y la vista queda en el kiosco.
 *
 * @param {{unlink?: () => Promise<any>}} [options] inyección para las pruebas
 * @returns {Promise<{closed: object, unlinked: boolean}>}
 */
export async function unlinkDeviceFromPanel({ unlink } = {}) {
  let unlinked = false;
  let closed = null;
  try {
    closed = await closeAdminSession();
    const action = unlink ?? (() => authApi.unlinkDevice());
    await action();
    unlinked = true;
  } finally {
    try {
      stopPermitSubscriptions();
      stopRangeSubscription();
      clearSubscriptions();
      panelDisposer.disposeAll();
      clearAdminPanelDom();
      showView(VIEWS.KIOSCO);
    } catch (error) {
      recentErrors.add(error, { source: 'unlink:final' });
    }
  }
  return { closed, unlinked };
}

function subscribeAll() {
  const peoplePromise = repo.subscribePeople(
    (people) => {
      state.people = people;
      renderPeople();
      renderLogs();
      renderRecords();
      // A-024: los permisos solo se escuchan mientras la pestaña de registros
      // está abierta (lo decide `switchAdminTab`).
      if (state.permitsTabOpen) void refreshPermitsSubscriptions();
    },
    () => showToast('No se pudo cargar el personal.', 'error'),
  );
  panelDisposer.add(peoplePromise).catch(() => {
    showToast('No se pudo cargar el personal.', 'error');
  });

  // Anulaciones: alimentan el tachado de registros en el listado.
  const correctionsPromise = repo.subscribeCorrections(
    (corrections) => {
      state.corrections = new Map(corrections.map((item) => [item.logId, item]));
      renderLogs();
    },
    () => showToast('No se pudieron cargar las anulaciones.', 'error'),
  );
  panelDisposer.add(correctionsPromise).catch(() => {
    showToast('No se pudieron cargar las anulaciones.', 'error');
  });

  const logsPromise = repo.subscribeLogs(
    (logs) => {
      state.logs = logs;
      state.rangeTruncated = false;
      markLogsLoaded();
      renderRangeNotice({ truncated: false, shown: logs.length, max: 0 });
      renderLogs();
    },
    () => {
      markLogsLoaded();
      renderLogsError();
      showToast('No se pudieron cargar los registros.', 'error');
    },
  );
  panelDisposer.add(logsPromise).catch(() => {
    markLogsLoaded();
    renderLogsError();
    showToast('No se pudieron cargar los registros.', 'error');
  });
}

/* --------------------- Rango de fechas de los reportes (A-025) --------------------- */

/**
 * Suscripción activa del rango (una sola a la vez).
 *
 * `subscribeLogsRange` devuelve `{ unsubscribe, pageSize }`, NO una función: se
 * guarda ya normalizada para que el cierre de sesión nunca vuelva a llamar
 * `unsubscribe` sobre lo que no lo es (causa del error en consola).
 */
let rangeSubscription = null;

/** Cancela la suscripción de rango, si la hay. */
export function stopRangeSubscription() {
  const unsubscribe = toUnsubscribe(rangeSubscription);
  rangeSubscription = null;
  if (!unsubscribe) return;
  try {
    unsubscribe();
  } catch {
    recentErrors.add(new TypeError('La suscripción de rango ya estaba cerrada'), { source: 'range' });
  }
}

/**
 * Convierte los filtros de fecha del formulario en un rango y suscribe la
 * consulta. Sin fechas se vuelve a la escucha normal (registros recientes).
 *
 * - La VISTA se limita a `MAX_RANGE_ROWS` (5000) y avisa si se trunca.
 * - Los demás filtros (texto, acción, origen) se siguen aplicando en memoria.
 */
export async function applyDateRange() {
  const desde = byId('filter-date-start')?.value ?? '';
  const hasta = byId('filter-date-end')?.value ?? '';
  const range = rangeFromDayKeys(desde, hasta);
  stopRangeSubscription();
  if (!range) {
    state.rangeTruncated = false;
    renderRangeNotice({ truncated: false, shown: 0, max: 0 });
    state.activeRange = null;
    if (repo) {
      const promise = repo.subscribeLogs(
        (logs) => {
          state.logs = logs;
          markLogsLoaded();
          filterLogsInMemory();
        },
        () => {
          markLogsLoaded();
          renderLogsError();
          showToast('No se pudieron cargar los registros.', 'error');
        },
      );
      // Se guarda la manija YA normalizada a función (ver `stopRangeSubscription`).
      rangeSubscription = trackSubscription(await promise);
    }
    return null;
  }
  const days = rangeDays(range);
  if (needsConfirmation(days)) {
    const accepted = await confirmAction({
      title: 'Reporte de un rango largo',
      message: `${describeRange(range)}. ¿Continuar?`,
      acceptLabel: 'Ver el reporte',
    });
    if (!accepted) return null;
  }
  state.activeRange = range;
  const promise = repo.subscribeLogsRange(
    range,
    (logs) => {
      // El tope de la vista es MAX_RANGE_ROWS: si llega lleno, puede haber más.
      state.rangeTruncated = logs.length >= MAX_RANGE_ROWS;
      renderRangeNotice({ truncated: state.rangeTruncated, shown: logs.length, max: MAX_RANGE_ROWS });
      state.logs = logs;
      markLogsLoaded();
      filterLogsInMemory();
    },
    () => {
      markLogsLoaded();
      renderLogs();
      showToast('No se pudo cargar el rango de fechas.', 'error');
    },
    { maxRows: MAX_RANGE_ROWS },
  );
  // `subscribeLogsRange` devuelve `{ unsubscribe, pageSize }`, NO una función:
  // antes se guardaba el objeto y al vaciar se llamaba como función → el error
  // «X.unsubscribe is not a function» dentro de «Filtrar».
  const handle = await promise;
  rangeSubscription = {
    unsubscribe: trackSubscription(handle) ?? (() => {}),
  };
  return range;
}

/* ------------------------------ Rol en la interfaz ------------------------------ */

/**
 * Aplica el rol a la interfaz.
 *  - admin:      todo habilitado (exportar, anular, registros de personal).
 *  - supervisor: solo lectura de asistencias y permisos; sin exportar,
 *                sin registros de personal y sin anular.
 */
function applyRoleToUi(session) {
  const admin = Boolean(session.isAdmin);
  const supervisor = Boolean(session.isSupervisor);

  // Elementos exclusivos de administrador.
  document.querySelectorAll('[data-require-admin]').forEach((element) => {
    if (element instanceof HTMLButtonElement) element.disabled = !admin;
    element.classList.toggle('is-restricted', !admin);
    element.setAttribute('aria-disabled', String(!admin));
    element.title = admin ? '' : 'Requiere permisos de administrador';
  });

  // Pestañas que el supervisor no debe ver (registros de personal).
  const recordsTab = byId('tab-records');
  if (recordsTab) {
    recordsTab.hidden = !admin;
    recordsTab.setAttribute('aria-hidden', String(!admin));
  }
  // A-006 (Bloque 2b): el índice del kiosco y su reconstrucción son solo admin.
  const indexCard = byId('kiosk-index-card');
  if (indexCard) indexCard.hidden = !admin;
  const rebuildButton = byId('rebuild-index');
  if (rebuildButton) {
    rebuildButton.disabled = !admin;
    rebuildButton.setAttribute('aria-disabled', String(!admin));
    rebuildButton.title = admin ? '' : 'Requiere permisos de administrador';
  }
  setText('admin-role', admin ? 'Administrador' : supervisor ? 'Supervisor' : '—');
}

/* ------------------------------ Panel admin ------------------------------ */

/**
 * Cierre de la sesión del panel (A-004) — robusto por construcción.
 *
 * Orden deliberado dentro de un `try/finally`: pase lo que pase se ejecuta
 * TODO y la vista vuelve al kiosco.
 *
 *   1. `finally`: panel vaciado, contenedores limpios, kiosco visible.
 *   2. `try`:     cancelar permisos y suscripciones, vaciar el panel y hacer
 *                 `signOut` de la app «admin».
 *
 * Antes, un fallo en cualquier limpieza (`X.unsubscribe is not a function`)
 * dejaba la sesión del admin ABIERTA en una tablet compartida y el panel con
 * nombres y códigos en pantalla. Ahora cada paso puede fallar sin arrastrar a
 * los demás, y el fallo se anota en el registro local de errores.
 *
 * Lo que NO hace (esto era el defecto anterior): no toca el índice local del
 * kiosco, no detiene la sincronización de pendientes y no cierra la sesión del
 * dispositivo. Eso solo ocurre al desvincular la tablet.
 *
 * @param {{logout?: () => Promise<any>, doc?: Document}} [options] inyección
 *   para las pruebas (`logout` sustituye a `authApi.logoutAdmin`)
 * @returns {Promise<{steps: object, errors: number}>}
 */
export async function closeAdminSession({ logout, doc } = {}) {
  const steps = { permits: false, subscriptions: false, panel: false, signOut: false, kiosco: false };
  let errors = 0;

  /** Ejecuta un paso: nunca lanza y deja constancia en el registro local. */
  const step = (name, action) => {
    try {
      action();
      steps[name] = true;
    } catch (error) {
      errors += 1;
      recentErrors.add(error, { source: `logout:${name}` });
    }
  };

  try {
    step('permits', () => {
      state.permitsTabOpen = false;
      stopPermitSubscriptions();
    });
    step('subscriptions', () => {
      stopRangeSubscription();
      clearSubscriptions();
      panelDisposer.disposeAll();
    });
    step('panel', () => clearAdminPanelDom(doc));
    // El `signOut` de la app «admin» se intenta SIEMPRE, aunque el panel haya
    // fallado. `logoutAdmin` ya limpia su estado y su instancia al final.
    const signOut = logout ?? (() => authApi.logoutAdmin());
    try {
      await signOut();
      steps.signOut = true;
    } catch (error) {
      errors += 1;
      recentErrors.add(error, { source: 'logout:signOut' });
    }
  } finally {
    // La vista vuelve al kiosco SIEMPRE, también si algo de arriba falló.
    try {
      showView(VIEWS.KIOSCO);
      steps.kiosco = true;
    } catch (error) {
      errors += 1;
      recentErrors.add(error, { source: 'logout:kiosco' });
    }
    // Último barrido: nada de datos del panel puede quedarse en el DOM.
    try {
      clearAdminPanelDom(doc);
    } catch (error) {
      errors += 1;
      recentErrors.add(error, { source: 'logout:panel-final' });
    }
  }
  return { steps, errors };
}

/**
 * Vacía el contenido del panel de administración.
 * @param {Document} [doc]
 */
export function clearAdminPanelDom(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return;
  const clear = (id, html = '') => {
    const element = doc.getElementById(id);
    if (element) element.innerHTML = html;
  };
  clear('logs-container', '<li class="list-placeholder">Cargando registros…</li>');
  clear('people-container', '<p class="list-placeholder">Cargando personal…</p>');
  clear('records-permits-list');
  clear('records-leaves-list');
  clear('queue-list');
  clear('queue-summary', '—');
  clear('admin-user', '—');
  clear('admin-role', '—');
  // Registro local de errores: es diagnóstico del dispositivo, no de la sesión.
  clear('diag-recent-errors', '<li class="diag-drift__empty">Ningún error registrado.</li>');
  ['filter-text', 'filter-date-start', 'filter-date-end'].forEach((id) => {
    const input = doc.getElementById(id);
    if (input) input.value = '';
  });
  doc.querySelectorAll('#view-admin input:not([type="checkbox"]):not([type="radio"])').forEach((input) => {
    input.value = '';
  });
  const chips = doc.getElementById('filter-chips');
  if (chips) chips.innerHTML = '';
  // Los datos del panel tampoco siguen en memoria.
  state.people = [];
  state.logs = [];
  state.filteredLogs = null;
  state.corrections = new Map();
  state.permitsByPerson = new Map();
  state.leavesByPerson = new Map();
}

/**
 * Anula un registro de asistencia con motivo (los registros son inmutables).
 * Solo un admin puede hacerlo; el servidor lo valida además con reglas.
 */
async function cancelLogWithReason(logId) {
  const motivo = await promptReason();
  if (!motivo) return;
  const actor = getAdminActor();
  if (!actor) {
    showToast('Tu sesión no permite esta acción.', 'error');
    return;
  }
  try {
    await repo.cancelLog(logId, motivo, actor);
    // Se deja constancia en la auditoría (solo nombres de campos).
    await repo.writeAudit(
      { action: 'attendance.cancel', targetPath: `attendance_logs/${logId}`, changedFields: ['cancelado'] },
      actor,
    ).catch(() => {});
    showToast('Registro anulado con motivo', 'success');
    renderLogs();
  } catch {
    showToast('No se pudo anular el registro.', 'error');
  }
}

/** Pide el motivo de la anulación con el diálogo accesible. */
async function promptReason() {
  const input = byId('cancel-reason');
  const form = byId('cancel-form');
  if (!input || !form) return null;
  input.value = '';
  openModal('modal-cancel');
  return new Promise((resolve) => {
    const done = (value) => {
      form.removeEventListener('submit', onSubmit);
      byId('cancel-abort')?.removeEventListener('click', onAbort);
      closeModal('modal-cancel');
      resolve(value);
    };
    const onSubmit = (event) => {
      event.preventDefault();
      const value = input.value.trim();
      if (value.length < 5) {
        setText('cancel-error', 'Escribe al menos 5 caracteres para explicar el motivo.');
        setHidden('cancel-error', false);
        input.focus();
        return;
      }
      done(value);
    };
    const onAbort = () => done(null);
    form.addEventListener('submit', onSubmit);
    byId('cancel-abort')?.addEventListener('click', onAbort);
  });
}

/**
 * Abre el detalle de un registro del historial (por id).
 * Busca en los registros visibles, así el detalle siempre coincide con la fila.
 * @param {string} logId
 */
/**
 * Abre el detalle de un registro del historial (por id).
 *
 * Busca primero en los registros visibles (así el detalle coincide con la
 * fila). Si no están en memoria (por ejemplo, datos de respaldo), devuelve
 * `false` y la interfaz puede avisar.
 * @param {string} logId
 * @returns {boolean}
 */
export function openLogDetailById(logId, fila = null) {
  if (!logId) return false;
  const log = visibleLogs().find((item) => item.id === logId) ?? null;
  const correction = log ? (state.corrections.get(log.id) ?? null) : null;
  const isAdmin = Boolean(authApi?.isAdmin?.());
  if (fila) {
    openLogDetailFromRow(fila, { log, correction, isAdmin });
    return true;
  }
  if (!log) return false;
  openLogDetail(log, { correction, isAdmin });
  return true;
}

/** Datos del usuario que realiza la acción (para auditoría y correcciones). */
function getAdminActor() {
  const user = authApi.getAdminUser();
  if (!user) return null;
  return { uid: user.uid, email: user.email ?? '' };
}

/**
 * Conecta el historial con el detalle de fila.
 *
 * Se registra UNA sola vez al arrancar (no depende del SDK de Firebase, que se
 * carga en diferido): pulsar o pulsar Enter sobre una fila abre su detalle.
 */
function initLogDetailEvents() {
  const lista = byId('logs-container');
  if (!lista) return;
  // El detalle recibe el clic o Enter sobre CUALQUIER parte de la fila: pasa
  // por `guardHandler` para que un fallo no quede como promesa sin capturar.
  const openFromRow = guardHandler((event) => {
    const fila = event.target.closest?.('.log-row');
    if (!fila) return;
    openLogDetailById(fila.dataset.logId, fila);
  }, { source: 'log-detail', onError: (error, meta) => recentErrors.add(error, meta), notify: (message) => showToast(message, 'error') });
  lista.addEventListener('click', openFromRow);
  lista.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const fila = event.target.closest?.('.log-row');
    if (!fila) return;
    event.preventDefault();
    void openFromRow(event);
  });
}

/** Botón «Exportar»: abre y cierra su menú aunque el panel no reciba el clic. */
function initExportMenuEvents() {
  byId('export-toggle')?.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleExportMenu();
  });
  // Esc o clic fuera cierran el menú (es un menú, no un diálogo).
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const menu = byId('export-menu-list');
    if (menu && !menu.hidden) closeExportMenu();
  });
  document.addEventListener('click', (event) => {
    const menu = byId('export-menu-list');
    if (!menu || menu.hidden) return;
    if (event.target.closest?.('.export-menu')) return;
    closeExportMenu();
  });
}

function initAdminPanel() {
  /**
   * Todo clic/tap con `data-action` o `data-tab` entra por aquí y pasa por
   * `guardHandler`: si algo falla (un `await` rechazado, una manija inválida…)
   * se muestra el mensaje genérico y queda anotado en el registro local de
   * errores. Antes, ese fallo se perdía como «Uncaught (in promise)».
   *
   * El listener va en `document` (y no en `#view-admin`) porque los modales son
   * HERMANOS de las vistas: así también llegan aquí «Anular con motivo» y
   * «Anular desde el detalle». Los clics fuera del panel y de los modales se
   * ignoran.
   */
  const onClick = guardHandler(async (event) => {
    const target = event.target.closest?.('[data-action], [data-tab]');
    if (!target) return;
    const enPanel = Boolean(target.closest('#view-admin'));
    const enModal = Boolean(target.closest('.modal-overlay'));
    if (!enPanel && !enModal) return;
    // Los cierres los resuelve `ui/modals.js` en captura (una sola fuente).
    if (target.dataset.action === 'close-modal' || target.dataset.action === 'close-log-detail') return;

    if (target.dataset.tab) {
      switchAdminTab(target.dataset.tab, {
        onPermitsTabChange: (open) => {
          state.permitsTabOpen = open;
          void setPermitsSubscriptionsActive(open);
        },
      });
      // El panel que se acaba de abrir se repinta desde los datos en memoria
      // (los paneles ocultos se vacían al salir: A-004).
      repaintActiveTab(target.dataset.tab);
      return;
    }

    switch (target.dataset.action) {
      case 'logout':
        // Cerrar la sesión del panel NO toca nada del kiosco (A-004): no se
        // borra el índice local ni se detiene la sincronización. Eso solo
        // ocurre al DESVINCULAR el dispositivo.
        await closeAdminSession();
        showToast('Sesión cerrada', 'info');
        break;
      case 'toggle-theme':
        toggleTheme();
        break;
      case 'apply-filters':
        await applyDateRange();
        applyFilters();
        closeExportMenu();
        break;
      case 'clear-filters':
        clearFilters();
        await applyDateRange();
        break;
      case 'toggle-filters':
        toggleFiltersPanel();
        break;
      case 'toggle-export':
        toggleExportMenu();
        break;
      case 'export-excel':
        closeExportMenu();
        await exportVisibleLogsToExcel();
        break;
      case 'export-pdf':
        closeExportMenu();
        await exportVisibleLogsToPdf();
        break;
      case 'share-logs':
        closeExportMenu();
        await shareVisibleLogs();
        break;
      case 'export-records-excel':
        await exportRecordsExcel();
        break;
      case 'export-records-pdf':
        await exportRecordsPdf();
        break;
      case 'delete-log':
        // Los registros son inmutables: se anulan con motivo (solo admin).
        if (!authApi.isAdmin()) {
          showToast('Solo un administrador puede anular registros.', 'error');
          break;
        }
        await cancelLogWithReason(target.dataset.id);
        break;
      case 'export-rejected':
        exportRejectedCsv();
        break;
      case 'sync-now-admin':
        await syncFromAdmin();
        break;
      case 'rebuild-index':
        // A-006 (Bloque 2b): reconstrucción del índice del kiosco, solo admin.
        if (!authApi.isAdmin()) {
          showToast('Solo un administrador puede reconstruir el índice.', 'error');
          break;
        }
        await rebuildIndexFromPanel();
        break;
      case 'retry-rejected':
        // A-012: reintento con verificación en el servidor (solo admin).
        if (!authApi.isAdmin()) {
          showToast('Solo un administrador puede reintentar envíos.', 'error');
          break;
        }
        await retryRejectedLog(target.dataset.id);
        break;
      case 'refresh-diagnostics':
        // Vuelve a medir el reloj y repinta la zona, la hora del dispositivo y
        // la del servidor (esta última solo existe desde el sitio publicado).
        await refreshClockStatus();
        renderTimezoneDiagnostics();
        renderRecentErrors();
        break;
      // 1.0.1: abre la cámara SOLO para comprobar. No registra ni guarda nada.
      case 'probar-camara':
        await ejecutarPruebaCamara();
        await renderDiagnosticoTecnico(cspViolations);
        break;
      // 1.0.1: copia «Detalles técnicos» (sin datos personales).
      case 'copiar-detalles': {
        const texto = await textoDiagnostico(cspViolations);
        const copiado = await copiarTexto(texto);
        showToast(copiado ? 'Detalles técnicos copiados.' : 'No se pudo copiar. Selecciona el texto y cópialo a mano.', copiado ? 'success' : 'warning');
        break;
      }
      case 'clear-recent-errors':
        // Vacía el registro local de errores (solo afecta a esta pantalla).
        clearRecentErrors();
        break;
      case 'load-more-logs':
        loadMoreLogs();
        break;
      case 'close-log-detail':
        closeLogDetail();
        break;
      case 'anular-desde-detalle':
        // Reutiliza el flujo existente de anulación con motivo (solo admin).
        if (!authApi.isAdmin()) {
          showToast('Solo un administrador puede anular registros.', 'error');
          break;
        }
        await cancelLogWithReason(target.dataset.id);
        closeLogDetail();
        break;
      case 'close-modal':
        // `ui/modals.js` cierra el modal REALMENTE abierto y devuelve el foco a
        // quien lo abrió. Antes solo quitaba la clase a tres id fijos (y no a
        // `modal-log` ni a `modal-confirm`), así que el botón «Cerrar» del
        // detalle dejaba la hoja abierta bloqueando toda la pantalla.
        closeModal();
        break;
      default:
        break;
    }
  }, {
    source: 'admin',
    onError: (error, meta) => recentErrors.add(error, meta),
    notify: (message) => showToast(message, 'error'),
  });
  document.addEventListener('click', onClick);
}

/* --------------------------- Aviso de pestaña duplicada --------------------------- */

/** Muestra u oculta el aviso de pestaña duplicada (A-005). */
function renderSingleTabBlock(blocked) {
  const view = byId('view-kiosco');
  if (view) view.classList.toggle('is-secondary-tab', blocked);
  setHidden('single-tab-warning', !blocked);
  setText('single-tab-warning-text', blocked ? SECONDARY_TAB_MESSAGE : '');
  const grid = byId('action-grid');
  if (grid) {
    grid.querySelectorAll('[data-check]').forEach((button) => {
      button.disabled = blocked;
      button.setAttribute('aria-disabled', String(blocked));
    });
  }
  ['manual-entry-form', 'sync-now'].forEach((id) => {
    const element = byId(id);
    if (!element) return;
    element.toggleAttribute('inert', blocked);
    if (blocked) element.setAttribute('aria-disabled', 'true');
    else element.removeAttribute('aria-disabled');
  });
}

/**
 * Aplica una actualización pedida por el usuario (A-043).
 * Si hay un formulario con datos, se pide confirmación antes de recargar.
 */
async function applyUpdateWithConfirmation() {
  if (hasUnsavedFormData()) {
    const accepted = await confirmAction({
      title: 'Actualizar la aplicación',
      message: RELOAD_CONFIRM_MESSAGE,
      acceptLabel: 'Actualizar de todas formas',
    });
    if (!accepted) return false;
  }
  return applyUpdate(true);
}

/* ------------------------------ Arranque ------------------------------ */

/**
 * Sustituye la app por un aviso a pantalla completa cuando la configuración
 * de Firebase no es la esperada. Evita que se registren datos en el proyecto
 * equivocado.
 */
function showConfigError(problems) {
  const shell = byId('main');
  if (!shell) return;
  const list = problems.map((problem) => `<li>${escapeHtml(problem)}</li>`).join('');
  shell.innerHTML = `
    <section class="config-error" role="alert">
      <h1 class="config-error__title">Configuración incorrecta</h1>
      <p>La aplicación no puede iniciarse porque la configuración de Firebase no es válida:</p>
      <ul class="config-error__list">${list}</ul>
      <p class="config-error__hint">
        Revisa el archivo <code>.env.local</code> (partiendo de <code>.env.example</code>)
        y vuelve a compilar la aplicación.
      </p>
    </section>`;
}

async function bootstrap() {
  applyStoredTheme();
  injectSprite();
  initModals();
  // El fondo (`inert`) sigue al modal que esté abierto, se abra por donde se
  // abra; al cerrar el detalle se suelta su registro para que el siguiente
  // clic en otra fila lo vuelva a pintar.
  watchModalBackground({ onClose: (modalId) => resetLogDetail(modalId) });
  initConfirm();
  renderFilterChips();
  initLogDetailEvents();
  initExportMenuEvents();

  // Verificación temprana: si el proyecto de Firebase no es el esperado, se
  // detiene todo antes de tocar datos. `validateConfig` es pura (sin SDK), así
  // que el primer render no espera a descargar Firebase.
  const config = validateConfig();
  if (!config.ok) {
    showConfigError(config.problems);
    return;
  }

  // A partir de aquí sí se necesita el SDK (Auth + Firestore). La descarga
  // arranca ya y, como el HTML ya está pintado, el `await` solo espera la
  // parte que necesita el SDK (sin retrasar el primer render del kiosco).
  const { auth: authModuleRef, repo: repoModuleRef } = await loadFirebaseModules();
  authApi = authModuleRef;
  repo = repoModuleRef;

  initLogin({
    onSuccess: () => showView(VIEWS.ADMIN),
    onCancel: () => showView(VIEWS.KIOSCO),
    onDeviceConfigured: () => renderConnectionStatus(),
    // «Desvincular» pasa por el cierre robusto del panel (try/finally): la
    // sesión del admin se intenta SIEMPRE y la vista vuelve al kiosco.
    onUnlink: () => unlinkDeviceFromPanel(),
  });

  /* ------------------------------ PWA ------------------------------ */
  // Almacenamiento persistente: evita que el navegador borre la caché de
  // Firestore, el índice del kiosco y el registro de envíos.
  void requestPersistentStorage();
  initServiceWorker({
    // A-043: el aviso incluye la versión nueva, que viene del build.
    version: APP_VERSION,
    onUpdateAvailable: () => {
      showUpdateBanner(true);
      showToast('Hay una nueva versión disponible.', 'info');
    },
  });

  let installAvailable = false;
  initInstallPrompt({
    onAvailable: (available) => {
      installAvailable = available;
      setHidden('install-app', !available);
    },
  });

  /* --------------------- Errores globales y sesión (A-015, A-004) --------------------- */
  // Ningún error no capturado se muestra crudo: siempre un aviso genérico.
  installGlobalErrorHandlers({
    onError: (message) => showToast(message, 'error'),
    onReloadHint: () => showToast('Hay una versión nueva. Recarga la página sin cerrar sesión.', 'info'),
  });

  const idleLogout = createIdleLogout({
    idleMinutes: SESSION.idleLogoutMinutes,
    warningSeconds: SESSION.warningSeconds,
    onWarn: () => {
      showToast(
        `Se cerrará la sesión por inactividad. Pulsa "Seguir" para continuar (${SESSION.warningSeconds} s).`,
        'warning',
      );
      setHidden('session-warning', false);
    },
    onTick: (seconds) => setText('session-warning-count', `${seconds} s`),
    onExpire: async () => {
      setHidden('session-warning', true);
      if (authApi.hasAdminSession()) {
        await closeAdminSession();
        showToast('Sesión cerrada por inactividad', 'info');
      }
    },
  });
  // El contador se reinicia SOLO con el teclado.
  window.addEventListener('keydown', () => idleLogout.onKeydown());
  byId('session-continue')?.addEventListener('click', () => {
    setHidden('session-warning', true);
    idleLogout.continueSession();
  });
  onViewChange((view) => {
    if (view === VIEWS.ADMIN) {
      idleLogout.start();
      // A-006 (Bloque 2b): estado del índice al abrir el panel.
      if (authApi.isAdmin()) void refreshKioskIndexPanel();
    } else {
      idleLogout.stop();
    }
  });

  initKiosco({
    onGoLogin: () => showView(VIEWS.LOGIN),
    onGoKiosco: () => showView(VIEWS.KIOSCO),
    onInstall: async () => {
      const outcome = await promptInstall();
      if (outcome === 'accepted') showToast('Aplicación instalada', 'success');
      else if (outcome === 'unavailable' && !installAvailable) {
        showToast('Usa el menú de Chrome â†’ "Instalar aplicación".', 'info');
      }
    },
    onToggleFullscreen: async () => {
      const active = await toggleFullscreen();
      showToast(active ? 'Pantalla completa activada' : 'Pantalla completa desactivada', 'info');
    },
    // A-043: aplicar una actualización desde el kiosco pide confirmación si
    // hay un formulario con datos y después reintenta el envío pendiente.
    onApplyUpdate: applyUpdateWithConfirmation,
  });
  switchAdminTab('logs');
  initPeople();
  initRecords();
  initAdminPanel();

  onViewChange((view) => {
    if (view === VIEWS.ADMIN) {
      renderPeople();
      renderLogs();
      renderRecords();
      renderQueue();
    }
    // A-005: el aviso de pestaña duplicada solo pertenece al kiosco.
    if (view === VIEWS.KIOSCO) renderSingleTabBlock(document.documentElement.classList.contains('is-secondary-tab'));
    // La administración carga su SDK solo al abrir la pantalla de acceso.
    if (view === VIEWS.LOGIN || view === VIEWS.ADMIN) {
      void authApi.initAdminSession();
    }
  });

  /* ------------------- Conexión, cola e índice ------------------- */
  // El detector de conexión vive en el módulo con SDK: se registra en cuanto
  // termina de cargar, sin retrasar el primer render.
  void loadFirebaseModules().then(({ fb }) => {
    // 1.0.1: la hora del servidor se mide con la sesión de Firebase Auth
    // (`getIdTokenResult(true)` → `issuedAtTime`) y, si no hay sesión, con la
    // cabecera `Date`. Se mide al arrancar, al reconectar y cada 15 minutos.
    configureClock({ getAuth: () => fb.getAuthForClock() });
    void measureNow().then(() => renderClockWarning());
    startClockWatch();
    fb.onConnectivityChange(() => {
      renderConnectionStatus();
      // Indicador discreto del historial: los datos vienen de la caché local.
      renderLogsCacheNote(!fb.isOnline());
      if (fb.isOnline()) {
        void syncNow();
        void refreshKioskIndex();
        // Al reconectar se vuelve a medir la hora (puede haber cambiado).
        void measureNow().then(() => renderClockWarning());
      }
    });
    renderConnectionStatus();
  });

  onQueueChange(() => {
    renderConnectionStatus();
    if (byId('queue-summary')) renderQueue();
  });

  startSyncLoop();

  /* ------------------ Segundo plano (A-017) y foco del kiosco ------------------ */
  // Con la pestaña en segundo plano se pausa el ciclo de sincronización, se
  // detiene el kiosco y, al volver, se reanuda todo y se reintenta el envío.
  //
  // ÚNICO listener de `visibilitychange`: el kiosco, la privacidad A-017 y la
  // reapertura de la cámara se deciden en `handleVisibilityChange()` (antes
  // había un segundo listener en el kiosco y ambos competían: uno reiniciaba
  // la pantalla mientras el otro reabría la cámara). No relaja nada: al
  // ocultar se limpia la pantalla y se detiene la cámara.
  const { pauseSyncLoop, resumeSyncLoop } = await import('./offline/sync.js');
  document.addEventListener('visibilitychange', () => {
    const estado = document.visibilityState;
    if (estado === 'hidden') {
      pauseSyncLoop();
      void handleVisibilityChange('hidden');
      return;
    }
    if (estado !== 'visible') return;
    void resumeSyncLoop();
    void retryPendingUpdate();
    // 1.0.1: al volver a primer plano se re-mide la hora (pudo cambiar o
    // haberse agotado el término de la medición anterior).
    void measureNow().then(() => renderClockWarning());
    // Kiosco: limpia, re-mide el reloj y reabre la cámara solo si el sistema
    // cortó la pista. Si la vista visible es el panel, no hace nada.
    void handleVisibilityChange('visible');
  });

  /* ------------------------- Una sola pestaña (A-005) ------------------------- */
  void acquirePrimaryTab().then((role) => {
    if (role === 'secondary') {
      // La pestaña secundaria enseña el aviso SIEMPRE al arrancar, sin esperar
      // a otros avisos de vista: es lo primero que debe ver el usuario.
      document.documentElement.classList.add('is-secondary-tab');
      renderSingleTabBlock(true);
      showToast(SECONDARY_TAB_MESSAGE, 'warning');
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        void acquirePrimaryTab().then((next) => {
          if (next === 'primary') {
            renderSingleTabBlock(false);
            showToast('Esta pestaña ya es la activa. Recarga para actualizar los datos.', 'info');
          }
        });
      });
    }
  });

  authApi.onSessionChange((session) => {
    renderAdminUser(session.adminUser);
    // La interfaz se adapta al rol: el supervisor no ve exportaciones ni
    // registros de personal; sin sesión de staff no hay panel.
    applyRoleToUi(session);
    // El kiosco solo registra si el dispositivo está configurado.
    renderDeviceState(session.configured);
    renderLoginState(session);
    if (session.canAdmin) {
      subscribeAll();
    } else {
      clearSubscriptions();
      state.people = [];
      state.logs = [];
      state.corrections = new Map();
    }
  });

  try {
    await authApi.initAuth();
  } catch {
    // El kiosco debe seguir operando aunque falle la autenticación.
    showToast('No se pudo conectar con Firebase. Revisa tu conexión.', 'error');
    renderConnectionStatus();
  }

  // Índice del kiosco: se intenta al arrancar (si hay red) para poder
  // validar códigos después sin conexión.
  void refreshKioskIndex();
  // Con el dispositivo desvinculado se empieza de cero (A-008).
  renderConnectionStatus();

  window.addEventListener('pagehide', () => {
    clearSubscriptions();
    stopSyncLoop();
    stopClockWatch();
  });
}

/**
 * Descarga el índice mínimo del kiosco y lo guarda en el dispositivo.
 * Sin red se conserva el índice que ya estuviera guardado.
 */
async function refreshKioskIndex() {
  const { fb } = await loadFirebaseModules();
  if (!fb.isOnline()) return;
  try {
    const index = await repo.readKioskIndex();
    if (index && Array.isArray(index.people)) {
      writeLocalIndex({ updatedAt: index.updatedAt ?? Date.now(), people: index.people });
      // El índice nuevo puede volver a habilitar el registro sin red.
      renderDeviceState(authApi.isDeviceConfigured());
    }
  } catch {
    // Sin índice en el servidor (aún no se ha creado): se sigue con el local.
  }
}

// El arranque real solo ocurre dentro de la app montada (ver `shouldAutoStart`).
if (shouldAutoStart()) {
  bootstrap();
}

