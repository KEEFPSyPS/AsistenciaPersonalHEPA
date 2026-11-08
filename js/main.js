/**
 * Punto de entrada de la aplicación.
 *
 *  1. Inyecta el sprite de íconos y prepara la interfaz.
 *  2. Inicia el flujo único de autenticación.
 *  3. Se suscribe a Firestore cuando hay sesión (personas, asistencias,
 *     permisos e incapacidades).
 *  4. Delega los clics del panel de administración.
 */
import { ACTIONS, STORAGE_KEYS } from './config.js';
import { initAuth, logoutAdmin, onSessionChange } from './auth.js';
import { onConnectivityChange, validateConfig, isOnline } from './firebase.js';
import {
  deleteLog,
  readKioskIndex,
  subscribeLeaves,
  subscribeLogs,
  subscribePermits,
  subscribePeople,
} from './repository.js';
import { clearSubscriptions, state, trackSubscription } from './state.js';
import { injectSprite } from './ui/icons.js';
import { initModals } from './ui/modals.js';
import { showToast } from './ui/toast.js';
import { showView, VIEWS, onViewChange } from './ui/views.js';
import { confirmAction, initConfirm } from './ui/confirm.js';
import { byId, setHidden } from './utils/dom.js';
import { initKiosco, renderConnectionStatus, showUpdateBanner } from './views/kiosco.js';
import { initLogin, renderAdminUser } from './views/login.js';
import {
  applyFilters,
  clearFilters,
  exportRejectedCsv,
  renderFilterChips,
  renderLogs,
  renderQueue,
  switchAdminTab,
  syncFromAdmin,
} from './views/admin.js';
import { initPeople, renderPeople } from './views/personas.js';
import { initRecords, renderRecords } from './views/registros.js';
import {
  exportRecordsExcel,
  exportRecordsPdf,
  exportVisibleLogsToExcel,
  exportVisibleLogsToPdf,
  shareVisibleLogs,
} from './views/reportes.js';
import { clearLocalIndex, writeLocalIndex } from './offline/kioskIndex.js';
import { onQueueChange, startSyncLoop, stopSyncLoop, syncNow } from './offline/sync.js';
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

let permitsUnsubscribers = [];

/** Vuelve a suscribir permisos e incapacidades de cada persona conocida. */
async function refreshPermitsSubscriptions() {
  permitsUnsubscribers.forEach((unsubscribe) => unsubscribe());
  permitsUnsubscribers = [];
  for (const person of state.people) {
  permitsUnsubscribers.push(await subscribePermits(person.id, (items) => {
      state.permitsByPerson.set(person.id, items);
      renderRecords();
      renderLogs();
    }));
    permitsUnsubscribers.push(await subscribeLeaves(person.id, (items) => {
      state.leavesByPerson.set(person.id, items);
      renderRecords();
      renderLogs();
    }));
  }
}

function subscribeAll() {
  const peoplePromise = subscribePeople(
    (people) => {
      state.people = people;
      renderPeople();
      renderLogs();
      renderRecords();
      void refreshPermitsSubscriptions();
    },
    () => showToast('No se pudo cargar el personal.', 'error'),
  );
  peoplePromise.then((unsubscribe) => trackSubscription(unsubscribe));

  const logsPromise = subscribeLogs(
    (logs) => {
      state.logs = logs;
      renderLogs();
    },
    () => showToast('No se pudieron cargar los registros.', 'error'),
  );
  logsPromise.then((unsubscribe) => trackSubscription(unsubscribe));
}

/* ------------------------------ Panel admin ------------------------------ */

async function removeLog(logId) {
  const accepted = await confirmAction({
    message: '¿Eliminar este registro de asistencia? Esta acción no se puede deshacer.',
    acceptLabel: 'Eliminar registro',
  });
  if (!accepted) return;
  try {
    await deleteLog(logId);
    showToast('Registro eliminado', 'success');
  } catch {
    showToast('No se pudo eliminar el registro.', 'error');
  }
}

function initAdminPanel() {
  byId('view-admin')?.addEventListener('click', async (event) => {
    const target = event.target.closest?.('[data-action], [data-tab]');
    if (!target) return;

    if (target.dataset.tab) {
      switchAdminTab(target.dataset.tab);
      return;
    }

    switch (target.dataset.action) {
      case 'logout':
        permitsUnsubscribers.forEach((unsubscribe) => unsubscribe());
        clearSubscriptions();
        // Índice del kiosco: se borra al cerrar sesión en este dispositivo.
        clearLocalIndex();
        await logoutAdmin();
        showView(VIEWS.KIOSCO);
        showToast('Sesión cerrada', 'info');
        break;
      case 'toggle-theme':
        toggleTheme();
        break;
      case 'apply-filters':
        applyFilters();
        break;
      case 'clear-filters':
        clearFilters();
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
        await removeLog(target.dataset.id);
        break;
      case 'export-rejected':
        exportRejectedCsv();
        break;
      case 'sync-now-admin':
        await syncFromAdmin();
        break;
      case 'close-modal':
        ['modal-qr', 'modal-person', 'modal-record'].forEach((id) => byId(id)?.classList.remove('is-open'));
        break;
      default:
        break;
    }
  });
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
  // detiene todo antes de tocar datos.
  const config = validateConfig();
  if (!config.ok) {
    showConfigError(config.problems);
    return;
  }

  initLogin({
    onSuccess: () => showView(VIEWS.ADMIN),
    onCancel: () => showView(VIEWS.KIOSCO),
  });

  /* ------------------------------ PWA ------------------------------ */
  // Almacenamiento persistente: evita que el navegador borre la caché de
  // Firestore, el índice del kiosco y el registro de envíos.
  void requestPersistentStorage();
  initServiceWorker({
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

  // La tablet del kiosco debe permanecer encendida; si el navegador no
  // soporta la API, falla en silencio.
  void enableWakeLock();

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
  });

  /* ------------------- Conexión, cola e índice ------------------- */
  onConnectivityChange(() => {
    renderConnectionStatus();
    if (isOnline()) {
      void syncNow();
      void refreshKioskIndex();
    }
  });

  onQueueChange(() => {
    renderConnectionStatus();
    if (byId('queue-summary')) renderQueue();
  });

  startSyncLoop();

  onSessionChange(({ user }) => {
    renderAdminUser(user);
    if (user) {
      subscribeAll();
    } else {
      clearSubscriptions();
      state.people = [];
      state.logs = [];
    }
  });

  try {
    await initAuth();
  } catch {
    // El kiosco debe seguir operando aunque falle el inicio de sesión anónimo.
    showToast('No se pudo conectar con Firebase. Revisa tu conexión.', 'error');
    renderConnectionStatus();
  }

  // Índice del kiosco: se intenta al arrancar (si hay red) para poder
  // validar códigos después sin conexión.
  void refreshKioskIndex();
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
  if (!isOnline()) return;
  try {
    const index = await readKioskIndex();
    if (index && Array.isArray(index.people)) {
      writeLocalIndex({ updatedAt: index.updatedAt ?? Date.now(), people: index.people });
    }
  } catch {
    // Sin índice en el servidor (aún no se ha creado): se sigue con el local.
  }
}

bootstrap();
