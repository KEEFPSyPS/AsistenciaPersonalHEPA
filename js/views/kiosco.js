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
import { ACTION_ORDER, ACTIONS, MANUAL_ENTRY, MESSAGES, ORIGINS } from '../config.js';
import { RESULT, lockoutRemainingSeconds, registrarAsistencia, validarCodigo } from '../asistencia.js';
import { byId, setHidden, setText } from '../utils/dom.js';
import { normalizeCode } from '../utils/id.js';
import { showToast } from '../ui/toast.js';
import { icon } from '../ui/icons.js';
import { avatarMarkup } from '../ui/render.js';
import { isOnline } from '../firebase.js';

/** Estado interno de la vista. */
const view = {
  action: null,
  face: 'actions',
  code: '',
  codeVisible: false,
  person: null,
  origin: ORIGINS.MANUAL,
  scanner: null,
  timers: { feedback: null, idle: null, lockout: null },
};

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

/** Actualiza el indicador de conexión. */
export function renderConnectionStatus(pendingCount = 0) {
  const bar = byId('connection-status');
  if (!bar) return;
  const text = bar.querySelector('.status-bar__text');
  if (pendingCount > 0) {
    bar.dataset.state = 'syncing';
    setText(text, `Sincronizando (${pendingCount} pendientes)`);
    return;
  }
  if (isOnline()) {
    bar.dataset.state = 'online';
    setText(text, 'En línea');
    return;
  }
  bar.dataset.state = 'offline';
  setText(text, 'Sin conexión');
}

/* -------------------------------- Timers -------------------------------- */

function clearTimers() {
  clearTimeout(view.timers.feedback);
  clearTimeout(view.timers.idle);
  clearInterval(view.timers.lockout);
  view.timers.feedback = null;
  view.timers.idle = null;
  view.timers.lockout = null;
}

/**
 * Reinicia el kiosco a su estado inicial (privacidad: sin código en pantalla).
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
}

/** Reinicia por inactividad (15 s por defecto). */
function scheduleIdleReset() {
  clearTimeout(view.timers.idle);
  if (view.face === 'feedback') return;
  view.timers.idle = setTimeout(() => {
    void resetKiosco();
  }, MANUAL_ENTRY.idleResetSeconds * 1000);
}


/* -------------------------------- Escáner QR -------------------------------- */

/** Detiene la cámara si está activa. */
export async function stopScanner() {
  const scanner = view.scanner;
  view.scanner = null;
  if (!scanner) return;
  try {
    if (scanner.isScanning) await scanner.stop();
    await scanner.clear();
  } catch {
    // La cámara ya estaba detenida o el navegador la liberó.
  }
}

/** Activa la cámara para el check seleccionado. */
async function startScanner() {
  showFace('scan');
  try {
    const { Html5Qrcode } = await import('html5-qrcode');
    view.scanner = new Html5Qrcode('qr-reader');
    await view.scanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 250, height: 250 }, aspectRatio: 1 },
      (decodedText) => {
        void handleScan(decodedText);
      },
    );
  } catch {
    await stopScanner();
    showToast('Cámara no disponible. Teclea tu código.', 'warning');
    await openKeypad();
  }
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
  setText('confirm-name', shortName(person.name));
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
    case RESULT.SAVE_FAILED:
      return MESSAGES.offline;
    default:
      return MESSAGES.genericError;
  }
}

/* -------------------------------- Confirmar -------------------------------- */

/** Registra el check confirmado por la persona. */
async function confirmCheck() {
  if (!view.person || !view.action) return;
  const outcome = await registrarAsistencia({
    code: view.person.code,
    action: view.action,
    origin: view.origin ?? ORIGINS.MANUAL,
    person: view.person,
  });

  if (outcome.ok) {
    playTone([880, 1320], 0.12);
    vibrate([60, 40, 60]);
    renderFeedback({
      tone: 'success',
      title: outcome.action.toast,
      subtitle: shortName(outcome.person.name),
      action: view.action,
    });
    return;
  }

  playTone([320, 220], 0.16);
  vibrate([80, 40, 80]);
  renderFeedback({
    tone: 'error',
    title: messageForOutcome(outcome),
    subtitle: view.person ? shortName(view.person.name) : '',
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

/** Selecciona un check y abre el escáner. */
async function selectAction(actionId) {
  if (!ACTIONS[actionId]) return;
  if (view.action === actionId) {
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
      case 'go-login':
        await resetKiosco();
        handlers.onGoLogin?.();
        break;
      case 'go-kiosco':
        if (byId('login-password')) byId('login-password').value = '';
        handlers.onGoKiosco?.();
        break;
      default:
        break;
    }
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

/** Cara visible del kiosco (útil para pruebas). */
export function activeFace() {
  return view.face;
}

