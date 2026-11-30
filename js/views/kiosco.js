/* eslint-disable no-unsanitized/property --
 * El kiosco pinta botones y la confirmación con `innerHTML`. Los valores son
 * constantes de `config.js` (`ACTIONS`, `KEYPAD_LAYOUT`) o vienen de
 * `avatarMarkup`/`icon`, que escapan con `escapeHtml`; el nombre y el cargo se
 * escriben con `setText` (`textContent`). Las listas de cámaras
 * (`refreshCameraList`) escapan etiqueta e id. Cubierto por
 * `tests/xss-superficies.test.js`.
 */
/**
 * Vista del kiosco: los 4 checks (Personal), escáner QR y registro manual.
 *
 * Estados de la pantalla:
 *   1. `actions`     → se elige el tipo de check.
 *   2. `scan`        → cámara del QR.
 *   3. `keypad`      → teclado táctil para teclear el código.
 *   4. `confirm`     → nombre, iniciales y acción; Confirmar / Cancelar.
 *   5. `feedback`    → resultado grande, sonido y vibración.
 *
 * El kiosco NO descarga la lista de personas: la validación se hace con una
 * lectura de un solo documento (`getPersonByCode`).
 */
import { ACTION_ORDER, ACTIONS, MANUAL_ENTRY, MESSAGES, ORIGINS, VERSION_LABEL } from '../config.js';
import { RESULT, lockoutRemainingSeconds, registrarAsistencia, validarCodigo } from '../asistencia.js';
import { byId, escapeHtml, setHidden, setText } from '../utils/dom.js';
import { getPersonShortName, normalizeCode } from '../utils/id.js';
import { showToast } from '../ui/toast.js';
import { icon } from '../ui/icons.js';
import { avatarMarkup } from '../ui/render.js';
import { describeDrift } from '../utils/diagnostics.js';
import { isOnline } from '../firebase.js';
import { queueSummary, syncNow } from '../offline/sync.js';
import {
  CLOCK_RECHECK_MS,
  CLOCK_STATE,
  clockBlockedMessage,
  evaluateClockOffset,
  formatOffset as formatClockOffset,
  lastClockCheck,
} from '../offline/timeSync.js';
import { ensureClockReady, measureNow } from '../offline/clockGuard.js';
import {
  CAMERA_ERRORS,
  calcularQrbox,
  cameraConstraintChain,
  cameraErrorMessage,
  cameraErrorTitle,
  camerasWithoutLabels,
  chooseCamera,
  clearSavedCameraId,
  detectPlatform,
  getSavedCameraId,
  isFatalCameraError,
  listCameras,
  parseCameraError,
  saveCameraId,
  stopVideoTracksIn,
  waitForCameraRelease,
} from '../pwa/camera.js';
import { hideCameraError, renderCameraError, copiarTexto, textoDiagnostico } from '../ui/diagnosticoPantalla.js';
import { createCspViolations } from '../utils/cspReportes.js';
import { hasUpdate, applyUpdate, setUpdateGuard, pendingUpdateVersion } from '../pwa/register-sw.js';
import { revisarVersion } from '../pwa/versionWatch.js';

/** Estado interno de la vista. */
const view = {
  action: null,
  face: 'actions',
  code: '',
  codeVisible: false,
  person: null,
  origin: ORIGINS.MANUAL,
  scanner: null,
  /** `true` cuando el usuario alternó a la cámara trasera en este dispositivo. */
  backCamera: false,
  timers: { feedback: null, idle: null, lockout: null, pista: null },
};

/**
 * Registro de violaciones de CSP (1.0.1). Es GLOBAL al módulo: lo llena el
 * evento `securitypolicyviolation` de la CSP real y lo lee «Detalles técnicos».
 * Solo guarda directiva + ORIGEN de la URI (nunca rutas ni datos).
 */
export const cspViolations = createCspViolations();

/**
 * Reapertura de cámara tras volver de segundo plano (la registra el kiosco).
 * @type {(() => void)|null}
 */
let reabrirTrasSegundoPlano = null;

/* ------------------------------- Render base ------------------------------- */

/** Pinta los cuatro botones de check. */
export function renderActionButtons() {
  const grid = byId('action-grid');
  if (!grid) return;
  grid.innerHTML = ACTION_ORDER.map((actionId) => {
    const action = ACTIONS[actionId];
    return `
      <button type="button" class="action-button action-button--${action.tone}" data-check="${action.id}"
              aria-pressed="false">
        ${icon(action.icon, 'icon')}
        <span>${action.label}</span>
      </button>`;
  }).join('');
}

/** Marca visualmente el check activo. */
function paintActiveAction() {
  document.querySelectorAll('[data-check]').forEach((button) => {
    const isActive = button.dataset.check === view.action;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  });
}

/** Muestra una sola "cara" del kiosco (actions, scan, keypad, confirm, feedback). */
function showFace(face) {
  view.face = face;
  ['scan', 'keypad', 'confirm', 'feedback'].forEach((name) => {
    setHidden(`kiosk-${name}`, name !== face);
  });
}

/** Actualiza el indicador de conexión y de pendientes. */
export function renderConnectionStatus() {
  const bar = byId('connection-status');
  if (!bar) return;
  const text = bar.querySelector('.status-bar__text');
  const { pending, rejected } = queueSummary();

  if (pending > 0) {
    bar.dataset.state = 'syncing';
    const suffix = rejected > 0 ? ` · ${rejected} rechazado${rejected === 1 ? '' : 's'}` : '';
    setText(text, `Sincronizando (${pending} pendiente${pending === 1 ? '' : 's'})${suffix}`);
  } else if (!isOnline()) {
    bar.dataset.state = 'offline';
    setText(text, 'Sin conexión');
  } else {
    bar.dataset.state = 'online';
    setText(text, rejected > 0 ? `En línea · ${rejected} rechazado${rejected === 1 ? '' : 's'}` : 'En línea');
  }

  const syncButton = byId('sync-now');
  if (syncButton) setHidden(syncButton, pending === 0 && rejected === 0);
  const installHint = byId('offline-hint');
  if (installHint) setHidden(installHint, isOnline());
}

/**
 * Muestra u oculta el aviso de "dispositivo sin configurar".
 * Mientras no haya sesión de kiosco el registro manual NO se habilita.
 * @param {boolean} configured
 */
export function renderDeviceState(configured) {
  setHidden('device-unconfigured', configured);
  // El aviso de reloj solo tiene sentido con el dispositivo configurado.
  const clockBlocked = configured
    ? Boolean(evaluateClockOffset(lastClockCheck()?.offsetMs ?? null).blocked)
    : false;
  const grid = byId('action-grid');
  if (grid) {
    grid.querySelectorAll('[data-check]').forEach((button) => {
      const disabled = !configured || clockBlocked;
      button.disabled = disabled;
      button.setAttribute('aria-disabled', String(disabled));
    });
    setHidden(grid, !configured);
  }
  setHidden('manual-entry-form', true);
  const manualToggle = document.querySelector('[data-action="toggle-manual-entry"]');
  if (manualToggle) {
    manualToggle.disabled = !configured;
    manualToggle.setAttribute('aria-disabled', String(!configured));
  }
}

/* -------------------------------- Timers -------------------------------- */

function clearTimers() {
  clearTimeout(view.timers.feedback);
  clearTimeout(view.timers.idle);
  clearTimeout(view.timers.clock);
  clearInterval(view.timers.lockout);
  clearInterval(view.timers.pista);
  view.timers.feedback = null;
  view.timers.idle = null;
  view.timers.clock = null;
  view.timers.lockout = null;
  view.timers.pista = null;
}

/**
 * Aviso de reloj desfasado (A-016).
 *
 * Se comprueba al arrancar, al recuperar la red y cada 5 minutos. Con red se
 * compara con la cabecera `Date` del servidor; sin red se usa el último desfase
 * conocido. Mientras el desfase supere 2 minutos, el check queda bloqueado y
 * se muestra el aviso en pantalla (nunca un mensaje con datos).
 */
export async function refreshClockStatus() {
  const result = await measureNow();
  renderClockWarning(result);
  return result;
}

/**
 * Muestra u oculta el aviso de reloj y bloquea los checks si hace falta.
 *
 * El texto distingue las dos situaciones:
 *  - desfase medido contra Hosting → «se desfase de X»;
 *  - sin dato (localhost, primera carga sin red) → se pide revisar la hora y
 *    se indica que la comparación automática solo funciona desde el sitio
 *    publicado.
 *
 * @param {object} check resultado de `checkClock`
 * @param {{configured?: boolean}} [options] estado del dispositivo: si no está
 *   configurado los botones ya están deshabilitados y no se tocan
 */
export function renderClockWarning(check = lastClockCheck(), { configured = true } = {}) {
  const banner = byId('clock-warning');
  const bloqueadoPorReloj = check?.state === CLOCK_STATE.BLOCKED;
  const noAutorizado = check?.state === CLOCK_STATE.NO_AUTORIZADO;
  const blocked = Boolean(check?.blocked) || bloqueadoPorReloj || noAutorizado;
  const unverified = !blocked && check?.state === 'unverified';
  if (banner) {
    setHidden(banner, !blocked);
    // 1.0.1: dos causas distintas, cada una con su mensaje accionable.
    if (noAutorizado) {
      setText('clock-warning-title', 'Este dispositivo ya no está autorizado');
      setText('clock-warning-detail', check?.message
        || 'Este dispositivo ya no está autorizado. Contacta al administrador.');
    } else if (bloqueadoPorReloj) {
      setText('clock-warning-detail', clockBlockedMessage(check?.offsetMs));
    }
    banner.classList.toggle('version-banner--blocking', blocked);
  }
  // Aviso discreto aparte: la hora no se pudo confirmar (el registro se permite).
  const hint = byId('clock-hint');
  if (hint) {
    setHidden(hint, !unverified);
    if (unverified) setText('clock-hint-text', MESSAGES.clockUnverifiedHint);
  }
  const grid = byId('action-grid');
  grid?.classList.toggle('is-blocked', blocked);
  if (configured) {
    document.querySelectorAll('[data-check]').forEach((button) => {
      button.disabled = blocked;
      button.setAttribute('aria-disabled', String(blocked));
    });
  }
  return blocked;
}

/** Desfase legible: «+3 min», «−1 h 00 min». */
export function formatOffset(offsetMs) {
  return describeDrift(offsetMs) || formatClockOffset(offsetMs) || '—';
}

/** ¿El reloj permite registrar en este momento? */
export function clockAllowsCheck() {
  const estado = lastClockCheck();
  // 1.0.1: un dispositivo NO autorizado también impide registrar (la cola se
  // conserva; nunca se borra nada).
  if (estado?.state === CLOCK_STATE.NO_AUTORIZADO) return false;
  return !evaluateClockOffset(estado?.offsetMs ?? null).blocked;
}

/** Programa la siguiente comprobación de reloj. */
function scheduleClockCheck() {
  clearTimeout(view.timers.clock);
  view.timers.clock = setTimeout(() => {
    void refreshClockStatus();
    scheduleClockCheck();
  }, CLOCK_RECHECK_MS);
}

/**
 * Reinicia el kiosco a su estado inicial (privacidad: sin código en pantalla).
 *
 * Con `keepAction: true` el check elegido queda resaltado al volver a la
 * pantalla de acciones (Cancelar), pero SIN tomar la cara del escáner como si
 * siguiera abierta: `view.face` vuelve a `'actions'`, que es lo que
 * `selectAction()` mira para decidir si un toque debe abrir la cámara.
 *
 * @param {{keepAction?: boolean}} options
 */
export async function resetKiosco({ keepAction = false } = {}) {
  await stopScanner();
  clearTimers();
  view.code = '';
  view.codeVisible = false;
  view.person = null;
  if (!keepAction) view.action = null;
  paintActiveAction();
  renderCodeBox();
  hideKeypadMessage();
  setText('kiosk-subtitle', view.action
    ? 'Escanea tu QR o teclea tu código'
    : 'Selecciona el tipo de check para comenzar');
  showFace('actions');
  if (keepAction) scheduleIdleReset();
}

/** Reinicia por inactividad (15 s por defecto). */
function scheduleIdleReset() {
  clearTimeout(view.timers.idle);
  if (view.face === 'feedback') return;
  view.timers.idle = setTimeout(() => {
    void resetKiosco();
  }, MANUAL_ENTRY.idleResetSeconds * 1000);
}

/**
 * Vuelve a primer plano (A-017).
 *
 * - Reanuda la cuenta de inactividad y la comprobación de reloj.
 * - Limpia el kiosco: si la pantalla estuvo apagada con un código tecleado o
 *   un nombre en pantalla, nadie debe encontrarlo así al volver.
 *
 * ESTE es el ÚNICO punto que atiende `visibilitychange`; el kiosco no tiene un
 * segundo listener. Antes había dos (`main.js` y `kiosco.js`) que competían: al
 * volver de segundo plano uno reiniciaba el kiosco mientras el otro reabría la
 * cámara, y la pantalla de escaneo se cerraba sola (o se abría dos veces).
 *
 * @returns {Promise<{reabrirCamara: boolean}>} indica si el escáner estaba
 *   abierto y su pista de vídeo ya no está en marcha (el llamador decide si
 *   reabrir la cámara).
 */
export async function resumeFromBackground() {
  // Se captura ANTES de reiniciar: `resetKiosco()` siempre vuelve a `actions`.
  const reabrirCamara = view.face === 'scan' && !pistaCamaraViva();
  await refreshClockStatus();
  scheduleClockCheck();
  await resetKiosco();
  scheduleIdleReset();
  return { reabrirCamara };
}

/** ¿Sigue en marcha la pista de vídeo del escáner? */
function pistaCamaraViva() {
  const video = byId('qr-reader')?.querySelector('video');
  const pista = video?.srcObject?.getVideoTracks?.()[0];
  return Boolean(pista && pista.readyState === 'live');
}

/**
 * Registro de la reapertura de cámara tras volver de segundo plano.
 *
 * Se guarda una función que `main.js` invoca desde su ÚNICO listener de
 * `visibilitychange` cuando `resumeFromBackground()` detecta que el escáner
 * estaba abierto y la pista murió. Así no hay dos listeners compitiendo.
 * Solo se registra mientras el kiosco es la vista visible.
 *
 * @param {(() => void)|null} callback
 */
export function onReabrirCamaraTrasSegundoPlano(callback) {
  reabrirTrasSegundoPlano = typeof callback === 'function' ? callback : null;
}

/** ¿La vista del kiosco está en pantalla? (evita reabrir la cámara en el panel). */
function kioscoVisible() {
  if (typeof document === 'undefined') return false;
  const vista = document.getElementById('view-kiosco');
  return Boolean(vista) && !vista.hasAttribute('hidden') && !vista.hasAttribute('inert');
}

/**
 * Punto de entrada ÚNICO de `visibilitychange` (lo llama `main.js`).
 *
 * - `hidden`: privacidad A-017 y liberación del hardware (se detiene la
 *   cámara y se limpia cualquier código/persona en pantalla).
 * - `visible`: se reanuda la cuenta de inactividad y el reloj; si el escáner
 *   estaba abierto y el sistema cortó la pista, se vuelve a abrir la cámara.
 *
 * Nunca se reabre con el documento aún oculto: el hardware fallaría con
 * `NotReadableError` y el aviso de error taparía la pantalla de escaneo.
 *
 * @param {'visible'|'hidden'|string} estado `document.visibilityState`
 */
export async function handleVisibilityChange(estado = 'visible') {
  if (estado !== 'visible') {
    // En segundo plano no hay que vigilar el reloj ni dejar datos en pantalla.
    clearTimeout(view.timers.clock);
    await resetKiosco();
    return;
  }
  if (!kioscoVisible()) return;
  scheduleIdleReset();
  void refreshClockStatus();
  const { reabrirCamara } = await resumeFromBackground();
  if (!reabrirCamara) return;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  reabrirTrasSegundoPlano?.();
}


/* -------------------------------- Escáner QR -------------------------------- */

/**
 * Vigila la pista de vídeo de html5-qrcode (1.0.1, caso e).
 *
 * En Android, al apagar la pantalla o cambiar de app, el sistema puede
 * terminar la pista. Antes la app se quedaba en la pantalla de escaneo sin
 * imagen y sin explicación. Ahora:
 *  - `track.onended` muestra el aviso con «Reintentar»;
 *  - al volver a primer plano, si la pista ya no está «live», se reabre sola.
 */
function vigilarPistaCamara() {
  clearInterval(view.timers.pista);
  const revisar = (alTerminar) => {
    const video = byId('qr-reader')?.querySelector('video');
    const pista = video?.srcObject?.getVideoTracks?.()[0];
    if (!pista) return false;
    if (alTerminar) {
      pista.addEventListener('ended', () => {
        if (view.face !== 'scan') return;
        void renderCameraError({
          titulo: cameraErrorTitle('NotReadableError'),
          mensaje: CAMERA_ERRORS.notReadable,
          errorName: 'track.ended',
        }, cspViolations);
      }, { once: true });
    }
    return true;
  };
  // Se engancha cuando html5-qrcode ya ha creado el vídeo.
  let intentos = 0;
  view.timers.pista = setInterval(() => {
    intentos += 1;
    if (revisar(true) || intentos > 20) clearInterval(view.timers.pista);
  }, 500);
}

/**
 * Detiene la cámara si está activa.
 *
 * `html5-qrcode` solo cierra su `MediaStream` si `stop()` llega a ejecutarse;
 * cuando `start()` falla DESPUÉS de abrir la cámara (por ejemplo al aplicar
 * `aspectRatio`) el stream queda vivo y el vídeo sigue enganchado al
 * contenedor. Por eso, además de `stop()`/`clear()`, se detienen todas las
 * pistas que sigan en `#qr-reader` y se espera a que el sistema libere el
 * hardware: Android (Camera2 HAL) devuelve `NotReadableError` si se reabre en
 * el mismo instante.
 *
 * @param {{keepFace?: boolean, liberar?: boolean}} [options] `liberar: false`
 *   omite la pausa final (movimiento interno, no visible para el usuario).
 */
export async function stopScanner({ keepFace = false, liberar = true } = {}) {
  const scanner = view.scanner;
  view.scanner = null;
  if (scanner) {
    try {
      if (scanner.isScanning) await scanner.stop();
      await scanner.clear();
    } catch {
      // La cámara ya estaba detenida o el navegador la liberó.
    }
  }
  // Se detienen también las pistas que hayan quedado abiertas en el contenedor:
  // cambiar de cámara sin liberar la anterior deja el dispositivo ocupado.
  stopVideoTracksIn(typeof document !== 'undefined' ? document.getElementById('qr-reader') : null);
  if (liberar) await waitForCameraRelease();
  if (!keepFace) showFace('actions');
}

/**
 * Activa la cámara para el check seleccionado.
 *
 * La cascada de constraints se corta en cuanto el fallo normalizado es fatal
 * (`isFatalCameraError`): `html5-qrcode` rechaza con TEXTO, así que sin
 * normalizar antes un permiso denegado se reintentaría con configuraciones
 * distintas y el error se perdería.
 */
async function startScanner() {
  showFace('scan');
  hideCameraError();
  try {
    // El módulo del escáner se carga aquí; el primer intento de
    // `abrirCamaraConCascada()` puede empezar antes (ver su JSDoc).
    const { Html5Qrcode } = await import('html5-qrcode');

    // 1) Enumerar SIN pedir permiso: abrir y cerrar un stream de prueba para
    //    desbloquear etiquetas provoca `NotReadableError` en Android cuando la
    //    cámara se reabre un instante después (Camera2 HAL). El permiso lo
    //    pedirá el PROPIO `html5-qrcode.start()` con `facingMode`.
    const cameras = await listCameras({ requestPermission: false });

    // 2) Elegir la cámara de ESTE dispositivo con la lógica pura. Con etiquetas
    //    reales (permiso ya concedido) se respeta la preferencia guardada; sin
    //    etiquetas el `deviceId` no es fiable y manda `facingMode`.
    const saved = getSavedCameraId();
    const facingPreferida = view.backCamera ? 'environment' : 'user';
    const selection = camerasWithoutLabels(cameras)
      ? { deviceId: '', source: 'fallback', reason: 'sin-etiquetas' }
      : chooseCamera(cameras, detectPlatform(), saved, { preferredFacing: facingPreferida });
    const chain = cameraConstraintChain({ deviceId: selection.deviceId, facingMode: facingPreferida });

    // 3) Abrir probando los constraints EN CASCADA.
    await abrirCamaraConCascada(Html5Qrcode, chain);

    // Si la preferencia guardada ya no sirve, se limpia sin molestar.
    if (saved && selection.source === 'saved' && selection.deviceId !== saved) {
      clearSavedCameraId();
    }

    // Ya hay permiso: ahora sí se conocen las etiquetas y la cámara activa.
    await refreshCameraList();
    // 1.0.1 (caso e): si Android corta la pista (pantalla apagada, cambio de
    // app), se avisa y se permite reintentar en cuanto se abre la cámara.
    vigilarPistaCamara();
  } catch (error) {
    await stopScanner({ keepFace: true });
    // 1.0.1: el error se explica EN PANTALLA (título, mensaje accionable,
    // «Reintentar», «Teclear mi código» y «Detalles técnicos»). El toast queda
    // como aviso breve, no como única explicación.
    // El nombre se normaliza: `html5-qrcode` rechaza con texto, sin `name`.
    const nombre = parseCameraError(error).name || 'Error';
    try {
      await renderCameraError({
        titulo: cameraErrorTitle(nombre),
        mensaje: cameraErrorMessage(error),
        errorName: nombre,
      }, cspViolations);
    } catch (errorInterfaz) {
      // Si el aviso no se puede pintar, al menos se dice por el toast.
      showToast(`No se pudo mostrar el detalle de la cámara (${errorInterfaz?.message ?? 'error'}).`, 'error');
    }
    showToast(cameraErrorMessage(error), 'warning');
  }
}

/**
 * Abre el escáner probando la cadena de constraints hasta que una funcione.
 *
 * Cada intento libera el anterior (`stopScanner` detiene las pistas huérfanas y
 * espera a que Android dé la cámara por libre). La cascada se corta en cuanto
 * el fallo normalizado es fatal (`isFatalCameraError`): `html5-qrcode` rechaza
 * con TEXTO, así que sin normalizar antes un permiso denegado se reintentaría
 * con configuraciones distintas y el error real se perdería.
 *
 * No se usa `aspectRatio`: `html5-qrcode` lo aplica con `applyConstraints()`
 * DESPUÉS de abrir el stream, muchos teléfonos Android rechazan el 1:1 y la
 * librería deja el `MediaStream` sin cerrar. El recorte cuadrado visual ya lo
 * resuelve CSS (`.scanner__frame` + `object-fit: cover`).
 *
 * @param {new (id: string, config: object) => object} Html5Qrcode
 * @param {Array<object>} chain resultado de `cameraConstraintChain()`
 * @param {{fps?: number}} [options]
 */
async function abrirCamaraConCascada(Html5Qrcode, chain, { fps = 10 } = {}) {
  const config = { fps, qrbox: calcularQrbox };
  const onDecoded = (decodedText) => {
    void handleScan(decodedText);
  };
  let lastError = null;
  for (const constraint of chain) {
    try {
      await stopScanner({ keepFace: true });
      view.scanner = new Html5Qrcode('qr-reader', { verbose: false });
      await view.scanner.start(constraint, config, onDecoded);
      return;
    } catch (error) {
      lastError = error;
      await stopScanner({ keepFace: true });
      const { name } = parseCameraError(error);
      if (isFatalCameraError(name)) throw error;
    }
  }
  throw lastError ?? new Error('NoCameraFound');
}

/**
 * Rellena el selector de cámaras del dispositivo.
 *
 * Con DOS o más cámaras se muestra el contenedor `<label id="camera-picker">`
 * (no solo el `<select>`: el `hidden` del `<label>` lo ocultaba todo) y se
 * marca como seleccionada la cámara que está REALMENTE en marcha
 * (`getRunningTrackSettings().deviceId`, si la plataforma lo expone), no la
 * etiqueta del `localStorage`.
 *
 * @param {{captureRunning?: boolean}} [options] `captureRunning: false` no
 *   toca el escáner en marcha (se usa al pulsar «Voltear»).
 */
export async function refreshCameraList({ captureRunning = true } = {}) {
  const select = byId('camera-select');
  const picker = byId('camera-picker');
  if (!select) return;
  const cameras = await listCameras({ requestPermission: false });
  if (cameras.length < 2 || camerasWithoutLabels(cameras)) {
    setHidden(select, true);
    if (picker) setHidden(picker, true);
    return;
  }
  const saved = getSavedCameraId();
  let activa = '';
  if (captureRunning) {
    try {
      activa = view.scanner?.getRunningTrackSettings?.()?.deviceId ?? '';
    } catch {
      // El escáner puede haberse cerrado entre el `await` y esta lectura.
      activa = '';
    }
  }
  const current = activa
    || saved
    || chooseCamera(cameras, detectPlatform(), saved, {
      preferredFacing: view.backCamera ? 'environment' : 'user',
    }).deviceId;
  select.innerHTML = cameras
    .map((camera) => {
      const label = escapeHtml(camera.label);
      return `<option value="${escapeHtml(camera.deviceId)}" ${camera.deviceId === current ? 'selected' : ''}>${label}</option>`;
    })
    .join('');
  select.value = current;
  setHidden(select, false);
  if (picker) setHidden(picker, false);
}

/** Procesa el código leído por la cámara. */
async function handleScan(rawCode) {
  if (!view.action) {
    showToast(MESSAGES.selectActionFirst, 'warning');
    return;
  }
  await stopScanner();
  await validateAndConfirm(normalizeCode(rawCode), ORIGINS.QR);
}

/* --------------------------------- Teclado --------------------------------- */

const KEYPAD_LAYOUT = Object.freeze(['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', 'back']);

/** Pinta el teclado táctil una sola vez. */
function renderKeypad() {
  const host = byId('keypad-keys');
  if (!host || host.dataset.ready === 'true') return;
  host.innerHTML = KEYPAD_LAYOUT.map((key) => {
    if (key === 'back') {
      return `<button type="button" class="keypad__key keypad__key--action" data-key="back"
        aria-label="Borrar último carácter">${icon('backspace', 'icon')}</button>`;
    }
    return `<button type="button" class="keypad__key" data-key="${key}" aria-label="Tecla ${key}">${key}</button>`;
  }).join('');
  host.dataset.ready = 'true';
}

/** Abre la pantalla de tecleo. */
async function openKeypad() {
  if (!view.action) {
    showToast(MESSAGES.selectActionFirst, 'warning');
    return;
  }
  await stopScanner();
  renderKeypad();
  view.code = '';
  view.codeVisible = false;
  renderCodeBox();
  hideKeypadMessage();
  showFace('keypad');
  updateLockoutUi();
  byId('keypad-input')?.focus();
  scheduleIdleReset();
}

/** Muestra el código enmascarado (o visible si se pulsó el ojo). */
function renderCodeBox() {
  const box = byId('keypad-display');
  if (!box) return;
  const hasCode = view.code.length > 0;
  box.textContent = hasCode ? (view.codeVisible ? view.code : '•'.repeat(view.code.length)) : '—';
  box.classList.toggle('is-empty', !hasCode);
  const reveal = byId('keypad-reveal');
  if (reveal) {
    reveal.setAttribute('aria-pressed', String(view.codeVisible));
    reveal.setAttribute('aria-label', view.codeVisible ? 'Ocultar código' : 'Mostrar código');
  }
  byId('keypad-submit')?.toggleAttribute('disabled', !hasCode);
}

/** Añade o quita caracteres al código tecleado. */
function pushKey(key) {
  if (lockoutRemainingSeconds() > 0) return;
  if (key === 'back') {
    view.code = view.code.slice(0, -1);
  } else if (view.code.length < MANUAL_ENTRY.maxCodeLength) {
    view.code += key;
  }
  renderCodeBox();
  scheduleIdleReset();
}

/** Mensaje dentro de la pantalla de tecleo. */
function showKeypadMessage(message, tone = 'error') {
  const host = byId('keypad-message');
  if (!host) return;
  host.textContent = message;
  host.dataset.tone = tone;
  setHidden(host, false);
}

function hideKeypadMessage() {
  setHidden('keypad-message', true);
}

/** Bloquea el teclado y muestra la cuenta regresiva. */
function updateLockoutUi() {
  clearInterval(view.timers.lockout);
  const render = () => {
    const remaining = lockoutRemainingSeconds();
    const locked = remaining > 0;
    document.querySelectorAll('#keypad-keys .keypad__key').forEach((button) => {
      button.disabled = locked;
    });
    byId('keypad-submit')?.toggleAttribute('disabled', locked || view.code.length === 0);
    if (locked) {
      showKeypadMessage(MESSAGES.tooManyAttempts.replace('{seconds}', String(remaining)), 'warning');
    }
    return locked;
  };
  if (!render()) return;
  view.timers.lockout = setInterval(() => {
    if (!render()) {
      clearInterval(view.timers.lockout);
      hideKeypadMessage();
    }
  }, 1000);
}

/* ------------------------------- Confirmación ------------------------------- */

/** Nombre corto: primer nombre + inicial del apellido. */
function shortName(fullName) {
  const parts = String(fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '—';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

/**
 * Valida el código y, si es correcto, pide confirmación mostrando
 * nombre e iniciales. Es el paso previo a registrar.
 */
async function validateAndConfirm(rawCode, origin) {
  const outcome = await validarCodigo(rawCode);
  if (!outcome.ok) {
    showKeypadMessage(messageForOutcome(outcome), outcome.code === RESULT.LOCKED ? 'warning' : 'error');
    updateLockoutUi();
    playTone([320, 220], 0.16);
    vibrate([80, 40, 80]);
    if (outcome.code === RESULT.LOCKED) hideKeypadMessage();
    return;
  }

  view.person = outcome.person;
  view.origin = origin;
  renderConfirm(outcome.person);
  showFace('confirm');
  scheduleIdleReset();
}

/** Pinta la pantalla de confirmación con iniciales y acción elegida. */
function renderConfirm(person) {
  const action = ACTIONS[view.action];
  setHidden('confirm-action', false);
  const slot = byId('confirm-action');
  if (slot) {
    slot.className = `confirm__action log-row__icon--${action.tone}`;
    slot.innerHTML = `${icon(action.icon, 'icon icon--sm')}<span>${action.label}</span>`;
  }
  const avatar = byId('confirm-avatar');
  if (avatar) avatar.innerHTML = avatarMarkup(person, 'lg');
  setText('confirm-name', shortName(person.name) || '—');
  setText('confirm-role', person.role || 'Personal');
  byId('confirm-accept')?.focus();
}

/* --------------------------------- Feedback --------------------------------- */

/** Muestra el resultado final en pantalla grande. */
function renderFeedback({ tone, title, subtitle, action }) {
  const host = byId('kiosk-feedback');
  if (!host) return;
  host.dataset.tone = tone;
  host.classList.toggle('feedback--error', tone !== 'success');
  const iconSlot = byId('feedback-icon');
  if (iconSlot) iconSlot.innerHTML = icon(tone === 'success' ? 'check' : 'alert', 'icon icon--xl');
  setText('feedback-title', title);
  setText('feedback-subtitle', subtitle);
  const actionSlot = byId('feedback-action');
  if (actionSlot) {
    const info = ACTIONS[action];
    actionSlot.innerHTML = info ? `${icon(info.icon, 'icon icon--sm')}<span>${info.label}</span>` : '';
  }
  showFace('feedback');
  byId('kiosk-feedback')?.focus?.();
  clearTimeout(view.timers.feedback);
  view.timers.feedback = setTimeout(() => {
    void resetKiosco();
  }, MANUAL_ENTRY.autoClearSeconds * 1000);
}

/** Traduce un resultado de `asistencia.js` a texto para pantalla. */
function messageForOutcome(outcome) {
  switch (outcome.code) {
    case RESULT.NOT_FOUND:
      return MESSAGES.notFoundCode;
    case RESULT.INACTIVE:
      return MESSAGES.inactivePerson;
    case RESULT.DUPLICATE:
      return MESSAGES.duplicateCheck;
    case RESULT.LOCKED:
      return MESSAGES.tooManyAttempts.replace('{seconds}', String(outcome.seconds ?? 0));
    case RESULT.EMPTY_CODE:
      return MESSAGES.emptyCode;
    case RESULT.INVALID_CODE:
      return MESSAGES.invalidCode;
    case RESULT.INVALID_ACTION:
      return MESSAGES.selectActionFirst;
    case RESULT.OFFLINE_UNKNOWN:
      return MESSAGES.offlineUnknownCode;
    case RESULT.NOT_CONFIGURED:
      return MESSAGES.notConfiguredOffline;
    case RESULT.SAVE_FAILED:
      return MESSAGES.saveFailed;
    default:
      return MESSAGES.genericError;
  }
}

/* -------------------------------- Confirmar -------------------------------- */

/** Registra el check confirmado por la persona. */
async function confirmCheck() {
  if (!view.person || !view.action) return;
  // 1.0.1: segunda barrera, por si la hora cambió mientras la persona
  // confirmaba. Nunca se registra con un reloj desfasado.
  const reloj = await ensureClockReady({ force: true });
  renderClockWarning(reloj);
  if (reloj.blocked || clockAllowsCheck() === false) {
    playTone([320, 220], 0.16);
    vibrate([80, 40, 80]);
    renderFeedback({ tone: 'error', title: MESSAGES.clockBlockedTitle, subtitle: clockBlockedMessage(reloj.offsetMs), action: null });
    return;
  }
  const outcome = await registrarAsistencia({
    code: view.person.code,
    action: view.action,
    origin: view.origin ?? ORIGINS.MANUAL,
    person: view.person,
  });

  // La única ruta de escritura también rechaza el registro si el reloj cambió
  // entre la comprobación y la escritura.
  if (outcome.code === RESULT.CLOCK_BLOCKED) {
    playTone([320, 220], 0.16);
    vibrate([80, 40, 80]);
    renderFeedback({
      tone: 'error',
      title: MESSAGES.clockBlockedTitle,
      subtitle: clockBlockedMessage(outcome.clock?.offsetMs),
      action: null,
    });
    return;
  }

  if (outcome.ok) {
    playTone([880, 1320], 0.12);
    vibrate([60, 40, 60]);
    const shortName = getPersonShortName(outcome.person.name);
    // A-027: si el servidor no confirmó por falta de cuota, NO se dice
    // «Registrado» como si todo estuviera sincronizado.
    const serverBusy = outcome.code === RESULT.SERVER_BUSY;
    renderFeedback({
      tone: serverBusy ? 'warning' : 'success',
      title: serverBusy ? 'Guardado en este dispositivo' : outcome.action.toast,
      subtitle: serverBusy
        ? `${shortName} · pendiente de enviar: el servidor no tiene cuota ahora mismo`
        : outcome.queued
          ? `${shortName} · se enviará al reconectar`
          : shortName,
      action: serverBusy ? null : view.action,
    });
    renderConnectionStatus();
    if (serverBusy) {
      showToast(MESSAGES.serverBusy, 'warning');
      // La caché local del kiosco registrará igualmente los siguientes checks.
      await syncNow().catch(() => {});
    }
    return;
  }

  playTone([320, 220], 0.16);
  vibrate([80, 40, 80]);
  renderFeedback({
    tone: 'error',
    title: messageForOutcome(outcome),
    subtitle: view.person ? getPersonShortName(view.person.name) : '',
    action: null,
  });
}

/* ---------------------------- Sonido y vibración ---------------------------- */

/** Tono corto generado con Web Audio (sin archivos externos). */
function playTone(frequencies, duration) {
  try {
    const AudioCtx = window.AudioContext ?? window.webkitAudioContext;
    if (!AudioCtx) return;
    const context = new AudioCtx();
    frequencies.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.value = 0.08;
      oscillator.connect(gain).connect(context.destination);
      const start = context.currentTime + index * duration;
      oscillator.start(start);
      oscillator.stop(start + duration);
    });
    setTimeout(() => context.close(), frequencies.length * duration * 1000 + 200);
  } catch {
    // Sin audio disponible: la confirmación visual es suficiente.
  }
}

/** Vibración corta si el dispositivo la soporta. */
function vibrate(pattern) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Algunos navegadores lanzan si no hay permiso; se ignora.
  }
}


/* -------------------------------- Arranque -------------------------------- */

/**
 * Selecciona un check y abre el escáner.
 *
 * Con la pantalla de acciones a la vista, pulsar un check SIEMPRE lo selecciona
 * y abre la cámara, aunque `view.action` siguiera asignada desde antes (al
 * cancelar el escáner se conserva el resaltado con `resetKiosco({keepAction})`
 * y `view.face` vuelve a `'actions'`). Antes, volver a tocar el MISMO check
 * tras cancelar llamaba a `resetKiosco()` y DESELECCIONABA en lugar de abrir la
 * cámara: era la causa de que la cámara no volviera a arrancar tras «Cancelar».
 * Solo se alterna (se cancela) si ya hay una cara activa distinta de `actions`.
 */
async function selectAction(actionId) {
  if (!ACTIONS[actionId]) return;
  // 1.0.1: la hora se comprueba contra el servidor ANTES de abrir la cámara.
  // Con desfase > 2 min se muestra el mensaje grande y no se sigue.
  //
  // Sin `force`: si ya hay una medición válida y reciente
  // (`CLOCK_RECHECK_MS`) se reutiliza sin red. Bloquear aquí con una petición
  // consume el gesto del usuario y, en iOS Safari/WebKit, el `getUserMedia`
  // posterior deja de considerarse dentro de la activación del toque. La regla
  // de seguridad no se relaja: una medición vieja o inexistente se vuelve a
  // hacer antes de abrir la cámara, y confirmar (`ensureClockReady({force:true})`)
  // sigue midiendo siempre.
  const reloj = await ensureClockReady();
  renderClockWarning(reloj);
  if (reloj.blocked || clockAllowsCheck() === false) {
    playTone([320, 220], 0.16);
    vibrate([80, 40, 80]);
    return;
  }
  // Alternar/cancelar solo con una cara activa: en `actions` el toque siempre
  // abre la cámara, también si el check ya estaba resaltado.
  if (view.face !== 'actions' && view.action === actionId) {
    await resetKiosco();
    return;
  }
  view.action = actionId;
  paintActiveAction();
  setText('kiosk-subtitle', 'Escanea tu QR o teclea tu código');
  const action = ACTIONS[actionId];
  setText('kiosk-current-action', action.label);
  setHidden('kiosk-current-action', false);
  await startScanner();
  scheduleIdleReset();
}

/** Conecta todos los eventos del kiosco (una sola vez). */
export function initKiosco(handlers = {}) {
  renderActionButtons();
  renderConnectionStatus();
  showFace('actions');

  const root = byId('view-kiosco');
  if (!root) return;

  // El aviso de nueva versión solo se aplica cuando no hay registro en curso.
  setUpdateGuard(canApplyUpdate);
  showUpdateBanner(hasUpdate());

  root.addEventListener('click', async (event) => {
    const target = event.target.closest?.('[data-check], [data-key], [data-action]');
    if (!target) return;

    if (target.dataset.check) {
      await selectAction(target.dataset.check);
      return;
    }
    if (target.dataset.key !== undefined) {
      pushKey(target.dataset.key);
      return;
    }

    switch (target.dataset.action) {
      case 'stop-scanner':
        await resetKiosco({ keepAction: true });
        break;
      // 1.0.1: reintentar la cámara sin perder el check seleccionado.
      case 'camera-retry':
        hideCameraError();
        await startScanner();
        break;
      // 1.0.1: copia «Detalles técnicos» del aviso de cámara (sin datos).
      case 'copiar-detalles': {
        const copiado = await copiarTexto(await textoDiagnostico(cspViolations));
        showToast(copiado ? 'Detalles técnicos copiados.' : 'No se pudo copiar. Mantén pulsado el texto y cópialo a mano.', copiado ? 'success' : 'warning');
        break;
      }
      case 'open-keypad':
        await openKeypad();
        break;
      case 'keypad-reveal':
        view.codeVisible = !view.codeVisible;
        renderCodeBox();
        scheduleIdleReset();
        break;
      case 'keypad-clear':
        view.code = '';
        renderCodeBox();
        hideKeypadMessage();
        scheduleIdleReset();
        break;
      case 'keypad-cancel':
        await resetKiosco({ keepAction: true });
        break;
      case 'keypad-submit':
        await submitKeypadCode();
        break;
      case 'confirm-accept':
        await confirmCheck();
        break;
      case 'confirm-cancel':
        await resetKiosco({ keepAction: true });
        break;
      case 'sync-now':
        await handleSyncNow();
        break;
      case 'toggle-manual-entry':
        await openKeypad();
        break;
      case 'go-login':
        // Entrar al panel NO borra el índice del kiosco (A-004): la tablet
        // debe seguir pudiendo fichar sin red cuando se salga del panel.
        await resetKiosco();
        handlers.onGoLogin?.();
        break;
      case 'new-version':
        await handleUpdate();
        break;
      case 'install-app':
        handlers.onInstall?.();
        break;
      case 'toggle-fullscreen':
        handlers.onToggleFullscreen?.();
        break;
      case 'go-kiosco':
        if (byId('login-password')) byId('login-password').value = '';
        handlers.onGoKiosco?.();
        break;
      default:
        break;
    }
  });

  // Selector de cámara: recuerda la elegida SOLO en este dispositivo.
  byId('camera-select')?.addEventListener('change', async (event) => {
    const deviceId = event.target.value || '';
    if (deviceId) saveCameraId(deviceId);
    else clearSavedCameraId();
    showToast('Cámara actualizada', 'success');
    // La preferencia guardada manda sobre «Voltear»: si el usuario eligió una
    // cámara concreta, el botón de alternar vuelve a la elección automática.
    view.backCamera = false;
    await stopScanner({ keepFace: true });
    await startScanner();
  });

  // Botón para volver a la elección automática (borra la preferencia).
  root.querySelector('[data-action="camera-auto"]')?.addEventListener('click', async () => {
    clearSavedCameraId();
    view.backCamera = false;
    showToast('Cámara automática activada', 'success');
    await stopScanner({ keepFace: true });
    await startScanner();
  });

  // Botón para alternar frontal ↔ trasera (solo tiene efecto en móviles).
  //
  // `view.backCamera` lo respeta `startScanner()` al elegir cámara
  // (`chooseCamera({ preferredFacing })`) y la cadena empieza por esa cara. Si
  // aun así no hay cámara trasera, la cascada cae en la frontal en vez de
  // quedarse sin imagen.
  root.querySelector('[data-action="camera-flip"]')?.addEventListener('click', async () => {
    view.backCamera = !view.backCamera;
    clearSavedCameraId();
    const nombreCara = view.backCamera ? 'Cámara trasera' : 'Cámara frontal';
    showToast(nombreCara, 'info');
    await stopScanner({ keepFace: true });
    await startScanner();
    // El selector debe seguir reflejando la cámara que acaba de arrancar.
    await refreshCameraList();
  });

  // Si se conecta o desconecta una cámara, se refresca la lista del selector.
  navigator.mediaDevices?.addEventListener?.('devicechange', () => {
    void refreshCameraList();
  });

  // Teclado físico: escribe sobre la pantalla de tecleo aunque el foco se pierda.
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && view.face === 'keypad') {
      event.preventDefault();
      void submitKeypadCode();
      return;
    }
    if (event.key === 'Escape' && view.face !== 'actions') {
      event.preventDefault();
      void resetKiosco({ keepAction: true });
      return;
    }
    if (event.key === 'Backspace' && view.face === 'keypad') {
      event.preventDefault();
      pushKey('back');
      return;
    }
    if (view.face !== 'keypad') return;
    if (/^[a-zA-Z0-9-]$/.test(event.key)) {
      event.preventDefault();
      pushKey(event.key.toUpperCase());
    }
  });

  // Reanuda la cuenta de inactividad con cualquier toque.
  root.addEventListener('pointerdown', () => scheduleIdleReset());
  scheduleIdleReset();

  // A-016: comprobación de reloj al arrancar y periódica (15 min).
  void refreshClockStatus().then(() => scheduleClockCheck());

  // 1.0.1: versión visible y discreta en el pie del kiosco.
  setText('kiosk-version', VERSION_LABEL);
  // 1.0.1: una vez al día se comprueba si hay una versión más nueva publicada.
  // El aviso es persistente y el botón «Actualizar» nunca recarga en un registro.
  void revisarVersion({
    onAvisar: (version) => showUpdateBanner(true, version),
  });
  // 1.0.1: registro de violaciones de la CSP REAL (directiva + origen).
  cspViolations.inicio();

  // A-017: el `visibilitychange` del kiosco lo atiende SOLO `main.js`
  // (`handleVisibilityChange`), para que no haya dos listeners reabriendo y
  // cerrando la cámara a la vez. Aquí solo se registra la reapertura: al
  // volver a primer plano con el escáner abierto, `main.js` limpia el kiosco y,
  // si la pista de vídeo murió, se vuelve a abrir la cámara por el mismo camino
  // que «Reintentar».
  onReabrirCamaraTrasSegundoPlano(() => {
    if (view.face !== 'scan') return;
    void reabrirCamaraTrasSegundoPlano();
  });
}

/** Reabre la cámara si la pista se cayó mientras la app estaba en segundo plano. */
async function reabrirCamaraTrasSegundoPlano() {
  const video = byId('qr-reader')?.querySelector('video');
  const pista = video?.srcObject?.getVideoTracks?.()[0];
  if (pista && pista.readyState === 'live') return;
  hideCameraError();
  await stopScanner({ keepFace: true });
  await startScanner();
}

/** Envía el código tecleado a validación. */
async function submitKeypadCode() {
  if (lockoutRemainingSeconds() > 0) return;
  if (!view.code) {
    showKeypadMessage(MESSAGES.emptyCode, 'warning');
    return;
  }
  hideKeypadMessage();
  await validateAndConfirm(view.code, ORIGINS.MANUAL);
}

/** Check activo (útil para pruebas). */
export function activeAction() {
  return view.action;
}

/** Cara visible del kiosco (útil para pruebas y actualizaciones). */
export function activeFace() {
  return view.face;
}

/* -------------------------- Sincronización y versión -------------------------- */

/** Botón "Sincronizar ahora". */
async function handleSyncNow() {
  if (!isOnline()) {
    showToast('Sin conexión. Se enviará automáticamente al reconectar.', 'warning');
    return;
  }
  const button = byId('sync-now');
  button?.setAttribute('aria-busy', 'true');
  try {
    await syncNow();
    showToast('Sincronización solicitada', 'success');
  } catch {
    showToast('No se pudo sincronizar todavía. Se reintentará.', 'warning');
  } finally {
    button?.removeAttribute('aria-busy');
    renderConnectionStatus();
  }
}

/**
 * Indica si es un momento seguro para aplicar una actualización:
 * no debe haber un registro en curso, ni cámara activa, ni confirmación.
 */
export function canApplyUpdate() {
  const idle = view.face === 'actions' && !view.person && !view.code;
  return idle;
}

/** Muestra u oculta el aviso de nueva versión (con la versión, si se conoce). */
export function showUpdateBanner(visible, versionConocida = '') {
  setHidden('version-banner', !visible);
  const label = byId('version-banner-text');
  const version = versionConocida || pendingUpdateVersion();
  if (label) {
    setText(label, version
      ? `Hay una nueva versión disponible (${version}).`
      : 'Hay una nueva versión disponible.');
  }
}

/** Aplica la actualización pendiente respetando el estado del kiosco. */
async function handleUpdate() {
  // `applyUpdate()` sin `force` respeta `canApplyUpdate()`: si hay un registro
  // en curso NO se aplica ni se recarga; se reintenta al terminar.
  const applied = await applyUpdate();
  if (!applied) {
    showToast('Hay un registro en curso. La actualización se aplicará al terminar.', 'info');
  }
}

