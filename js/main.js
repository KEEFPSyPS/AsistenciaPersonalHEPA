/**
 * Punto de entrada de la aplicación.
 *
 *  1. Inyecta el sprite de íconos y prepara la interfaz.
 *  2. Inicia el flujo único de autenticación.
 *  3. Se suscribe a Firestore cuando hay sesión (personas, asistencias,
 *     permisos e incapacidades).
 *  4. Delega los clics del panel de administración.
 */
import { ACTIONS, APP_VERSION, ROLES, SESSION, STORAGE_KEYS, validateConfig } from './config.js';
/*
 * El SDK de Firebase (Auth + Firestore, ~700 KB) se carga de forma DIFERIDA.
 *
 * El kiosco sin configurar solo necesita pintar la pantalla; descargar el SDK
 * en ese momento duplicaba el LCP (de ~1.7 s a ~6 s en red simulada). Estos
 * módulos se importan con `await import()` después del primer render, en
 * `initFirebaseModules()`.
 */
let authModule = null;
let repoModule = null;
let fbModule = null;

/**
 * Promesa de carga del SDK, resuelta una sola vez.
 *
 * El kiosco pinta la interfaz sin esperarla y las funciones que necesitan el
 * SDK hacen `await sdkReady` (nunca `await` en el arranque: eso retrasaba el
 * primer render ~4 s en CPU simulada 4× más lenta).
 */
let sdkReady = null;

/** Carga perezosa de los módulos que dependen del SDK de Firebase. */
function loadFirebaseModules() {
  if (!sdkReady) {
    sdkReady = Promise.all([
      import('./auth.js'),
      import('./repository.js'),
      import('./firebase.js'),
    ]).then(([auth, repo, fb]) => {
      authModule = auth;
      repoModule = repo;
      fbModule = fb;
      return { auth, repo, fb };
    });
  }
  return sdkReady;
}
import { clearSubscriptions, state, trackSubscription } from './state.js';
import {
  EXPORT_MAX_ROWS,
  MAX_RANGE_ROWS,
  describeRange,
  estimateReads,
  needsConfirmation,
  rangeDays,
  rangeFromDayKeys,
} from './utils/rangeQuery.js';
import { injectSprite } from './ui/icons.js';
import { initModals } from './ui/modals.js';
import { showToast } from './ui/toast.js';
import { showView, VIEWS, onViewChange } from './ui/views.js';
import { confirmAction, initConfirm } from './ui/confirm.js';
import { byId, setHidden, setText } from './utils/dom.js';
import { initKiosco, refreshClockStatus, renderConnectionStatus, renderDeviceState, resetKiosco, resumeFromBackground, showUpdateBanner } from './views/kiosco.js';
import { initLogin, renderAdminUser, renderLoginState } from './views/login.js';
import {
  applyFilters,
  clearFilters,
  exportRejectedCsv,
  filterLogsInMemory,
  renderFilterChips,
  renderLogs,
  renderQueue,
  renderRangeNotice,
  renderTimezoneDiagnostics,
  retryRejectedLog,
  switchAdminTab,
  syncFromAdmin,
} from './views/admin.js';
import { initPeople, renderPeople } from './views/personas.js';
import { rebuildIndexFromPanel, refreshKioskIndexPanel } from './views/adminIndex.js';
import { initRecords, renderRecords } from './views/registros.js';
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
import { hasUnsavedFormData, RELOAD_CONFIRM_MESSAGE } from './ui/forms.js';
import { acquirePrimaryTab, SECONDARY_TAB_MESSAGE } from './pwa/singleTab.js';
import { applyUpdate, retryPendingUpdate } from './pwa/register-sw.js';
import { initServiceWorker, requestPersistentStorage } from './pwa/register-sw.js';
import { initInstallPrompt, promptInstall } from './pwa/install.js';
import { enableWakeLock } from './pwa/wakelock.js';
import { toggleFullscreen } from './pwa/fullscreen.js';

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

let permitsUnsubscribers = [];

/**
 * Cancela las suscripciones de permisos e incapacidades (A-024).
 *
 * El supervisor abre una suscripción POR PERSONA. Antes se suscribían nada
 * más cargar la lista de personas y no se cancelaban al cambiar de pestaña:
 * con 200 personas eran 400 listeners vivos (y lecturas) aunque nadie mirara
 * la pestaña de registros.
 */
export function stopPermitSubscriptions() {
  permitsUnsubscribers.forEach((unsubscribe) => unsubscribe());
  permitsUnsubscribers = [];
}

/** Vuelve a suscribir permisos e incapacidades de cada persona conocida. */
async function refreshPermitsSubscriptions() {
  stopPermitSubscriptions();
  // El supervisor no puede leer incapacidades: solo se suscriben como admin.
  const canSeeLeaves = authApi.isAdmin();
  for (const person of state.people) {
    permitsUnsubscribers.push(await repo.subscribePermits(person.id, (items) => {
      state.permitsByPerson.set(person.id, items);
      renderRecords();
      renderLogs();
    }));
    if (canSeeLeaves) {
      permitsUnsubscribers.push(await subscribeLeaves(person.id, (items) => {
        state.leavesByPerson.set(person.id, items);
        renderRecords();
        renderLogs();
      }));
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
  peoplePromise.then((unsubscribe) => trackSubscription(unsubscribe));

  // Anulaciones: alimentan el tachado de registros en el listado.
  const correctionsPromise = repo.subscribeCorrections(
    (corrections) => {
      state.corrections = new Map(corrections.map((item) => [item.logId, item]));
      renderLogs();
    },
    () => showToast('No se pudieron cargar las anulaciones.', 'error'),
  );
  correctionsPromise.then((unsubscribe) => trackSubscription(unsubscribe));

  const logsPromise = repo.subscribeLogs(
    (logs) => {
      state.logs = logs;
      state.rangeTruncated = false;
      renderRangeNotice({ truncated: false, shown: logs.length, max: 0 });
      renderLogs();
    },
    () => showToast('No se pudieron cargar los registros.', 'error'),
  );
  logsPromise.then((unsubscribe) => trackSubscription(unsubscribe));
}

/* --------------------- Rango de fechas de los reportes (A-025) --------------------- */

/** Suscripción activa del rango (una sola a la vez). */
let rangeSubscription = null;

/** Cancela la suscripción de rango, si la hay. */
export function stopRangeSubscription() {
  if (rangeSubscription) {
    rangeSubscription.unsubscribe();
    rangeSubscription = null;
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
    if (repo) {
      const promise = repo.subscribeLogs(
        (logs) => {
          state.logs = logs;
          filterLogsInMemory();
        },
        () => showToast('No se pudieron cargar los registros.', 'error'),
      );
      rangeSubscription = await promise;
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
      filterLogsInMemory();
    },
    () => showToast('No se pudo cargar el rango de fechas.', 'error'),
    { maxRows: MAX_RANGE_ROWS },
  );
  rangeSubscription = await promise;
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
 * Cierre de la sesión del panel (A-004).
 *
 * Lo que SÍ hace:
 *   - cancela las suscripciones de permisos y de Firestore del panel,
 *   - VACÍA los contenedores del panel (registros, personas, registros de
 *     personal, cola, filtros y campos de acceso), para que no queden nombres
 *     ni códigos en el DOM de una tablet compartida,
 *   - cierra la sesión de administración y destruye su instancia de Firebase.
 *
 * Lo que NO hace (esto era el defecto): no toca el índice local del kiosco,
 * no detiene la sincronización de pendientes y no cierra la sesión del
 * dispositivo. Eso solo ocurre al desvincular la tablet.
 */
export async function closeAdminSession() {
  state.permitsTabOpen = false;
  stopPermitSubscriptions();
  clearSubscriptions();
  clearAdminPanelDom();
  await authApi.logoutAdmin();
  showView(VIEWS.KIOSCO);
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

/** Datos del usuario que realiza la acción (para auditoría y correcciones). */
function getAdminActor() {
  const user = authApi.getAdminUser();
  if (!user) return null;
  return { uid: user.uid, email: user.email ?? '' };
}

function initAdminPanel() {
  byId('view-admin')?.addEventListener('click', async (event) => {
    const target = event.target.closest?.('[data-action], [data-tab]');
    if (!target) return;

    if (target.dataset.tab) {
      switchAdminTab(target.dataset.tab, {
        onPermitsTabChange: (open) => {
          state.permitsTabOpen = open;
          void setPermitsSubscriptionsActive(open);
        },
      });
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
        break;
      case 'clear-filters':
        clearFilters();
        await applyDateRange();
        break;
      case 'export-excel':
        await exportVisibleLogsToExcel();
        break;
      case 'export-pdf':
        await exportVisibleLogsToPdf();
        break;
      case 'share-logs':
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
        break;
      case 'close-modal':
        ['modal-qr', 'modal-person', 'modal-record'].forEach((id) => byId(id)?.classList.remove('is-open'));
        break;
      default:
        break;
    }
  });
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
  const list = problems.map((problem) => `<li>${problem}</li>`).join('');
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
  initConfirm();
  renderFilterChips();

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
        showToast('Usa el menú de Chrome → "Instalar aplicación".', 'info');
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
    fb.onConnectivityChange(() => {
      renderConnectionStatus();
      if (fb.isOnline()) {
        void syncNow();
        void refreshKioskIndex();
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
  const { pauseSyncLoop, resumeSyncLoop } = await import('./offline/sync.js');
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      pauseSyncLoop();
      void resetKiosco();
    } else {
      void resumeSyncLoop();
      void resumeFromBackground();
      void retryPendingUpdate();
    }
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

bootstrap();
