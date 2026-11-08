/**
 * Vista del kiosco: los 4 checks, el escáner QR y el ingreso manual.
 *
 * - Un solo listener delegado en el contenedor del kiosco.
 * - El lector QR (`html5-qrcode`) se carga con `import()` dinámico la
 *   primera vez que se usa la cámara.
 * - Al terminar un registro NO se recarga la página: se reinicia el estado.
 */
import { ACTION_ORDER, ACTIONS, MANUAL_ENTRY, MESSAGES } from '../config.js';
import { lockoutRemainingSeconds, messageFor, registerCheck } from '../asistencia.js';
import { byId, setHidden, setText } from '../utils/dom.js';
import { normalizeCode } from '../utils/id.js';
import { showToast } from '../ui/toast.js';
import { icon } from '../ui/icons.js';
import { isOnline } from '../firebase.js';

let currentAction = null;
let scanner = null;
let clearTimer = null;

/** Pinta los cuatro botones de check (Personal tiene los cuatro). */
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
    const isActive = button.dataset.check === currentAction;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  });
  setHidden('scanner-hint', Boolean(currentAction));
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

/** Limpia el estado del escáner y vuelve al estado inicial del kiosco. */
export async function resetKiosco({ keepAction = false } = {}) {
  await stopScanner();
  if (!keepAction) {
    currentAction = null;
    paintActiveAction();
  }
  hideResult();
  const input = byId('manual-code');
  if (input) input.value = '';
}

/** Detiene la cámara si está activa. */
export async function stopScanner() {
  const region = byId('scanner-region');
  if (scanner) {
    try {
      if (scanner.isScanning) await scanner.stop();
      await scanner.clear();
    } catch {
      // La cámara ya estaba detenida o el navegador la liberó.
    }
    scanner = null;
  }
  setHidden(region, true);
}

/** Activa la cámara para el check seleccionado. */
async function startScanner() {
  setHidden('scanner-region', false);
  setHidden('scanner-hint', true);
  try {
    const { Html5Qrcode } = await import('html5-qrcode');
    scanner = new Html5Qrcode('qr-reader');
    await scanner.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 250, height: 250 }, aspectRatio: 1 },
      (decodedText) => {
        void handleScan(decodedText);
      },
    );
  } catch {
    await stopScanner();
    showToast('Cámara no disponible. Usa el ingreso manual.', 'warning');
    setHidden('manual-entry-form', false);
    byId('manual-code')?.focus();
  }
}


/** Procesa el código leído por la cámara (una sola vez por lectura). */
async function handleScan(rawCode) {
  if (!currentAction) {
    showToast(MESSAGES.selectActionFirst, 'warning');
    return;
  }
  await stopScanner();
  await submitCode(rawCode, 'qr');
}

/** Envía un código al backend y muestra el resultado. */
async function submitCode(rawCode, origin) {
  const code = normalizeCode(rawCode);
  if (!code) {
    showToast('Escribe o escanea un código.', 'warning');
    return;
  }
  const locked = lockoutRemainingSeconds();
  if (locked > 0) {
    showToast(MESSAGES.tooManyAttempts.replace('{seconds}', String(locked)), 'error');
    return;
  }

  const outcome = await registerCheck({ code, action: currentAction, origin });
  if (outcome.ok) {
    showResult({ tone: 'success', title: outcome.action.toast, subtitle: outcome.person.name });
    playTone([880, 1320], 0.12);
    scheduleAutoClear();
    return;
  }

  showResult({ tone: 'error', title: messageFor(outcome), subtitle: outcome.person?.name ?? '' });
  playTone([320, 220], 0.16);
  scheduleAutoClear(3);
}

/* --------------------------- Resultado en pantalla --------------------------- */

/**
 * Muestra la confirmación en pantalla.
 * En la Fase 1 se usa el toast (mismo comportamiento que la app actual);
 * la pantalla de confirmación con iniciales llega con el registro manual.
 */
function showResult({ tone, title, subtitle }) {
  showToast(subtitle ? `${title} · ${subtitle}` : title, tone === 'success' ? 'success' : 'error');
}

/** Oculta el resultado previo (el toast se oculta solo). */
function hideResult() {
  // Sin modal de resultado en esta fase.
}

/** Programa la limpieza automática por privacidad en kiosco. */
function scheduleAutoClear(delaySeconds = MANUAL_ENTRY.autoClearSeconds) {
  clearTimeout(clearTimer);
  clearTimer = setTimeout(() => {
    void resetKiosco();
  }, delaySeconds * 1000);
}

/* ------------------------------- Sonidos ------------------------------- */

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
    // Sin audio disponible: la confirmación visual basta.
  }
}

/* ------------------------------- Arranque ------------------------------- */

/** Selecciona un check y abre la cámara. */
async function selectAction(actionId) {
  if (!ACTIONS[actionId]) return;
  if (currentAction === actionId) {
    await resetKiosco();
    return;
  }
  currentAction = actionId;
  paintActiveAction();
  await startScanner();
}

/** Conecta los eventos del kiosco (una sola vez). */
export function initKiosco(handlers = {}) {
  renderActionButtons();
  renderConnectionStatus();

  const view = byId('view-kiosco');
  view?.addEventListener('click', async (event) => {
    const checkButton = event.target.closest?.('[data-check]');
    if (checkButton) {
      await selectAction(checkButton.dataset.check);
      return;
    }
    const actionButton = event.target.closest?.('[data-action]');
    if (!actionButton) return;
    switch (actionButton.dataset.action) {
      case 'stop-scanner':
        await resetKiosco({ keepAction: true });
        break;
      case 'toggle-manual-entry': {
        const form = byId('manual-entry-form');
        const willShow = form?.hasAttribute('hidden') ?? false;
        setHidden(form, !willShow);
        if (willShow) byId('manual-code')?.focus();
        break;
      }
      case 'go-kiosco':
        if (byId('login-password')) byId('login-password').value = '';
        handlers.onGoKiosco?.();
        break;
      case 'go-login':
        await resetKiosco();
        handlers.onGoLogin?.();
        break;
      default:
        break;
    }
  });

  byId('manual-entry-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!currentAction) {
      showToast(MESSAGES.selectActionFirst, 'warning');
      return;
    }
    const input = byId('manual-code');
    const code = input?.value ?? '';
    if (input) input.value = '';
    await submitCode(code, 'manual');
  });
}

/** Check activo (útil para pruebas). */
export function activeAction() {
  return currentAction;
}
