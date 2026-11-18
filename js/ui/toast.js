/* eslint-disable no-unsanitized/property --
 * Pinta HTML con `innerHTML`/`outerHTML`, igual que el resto de la app: TODOS los
 * datos interpolados vienen de `ui/render.js`, `ui/icons.js` y `views/*`, que
 * escapan cada valor con `escapeHtml` (`utils/dom.js`) o usan `textContent`. La
 * regla no puede verificar esa sanitización a través de los módulos, de modo que
 * se desactiva SOLO en este archivo. La garantía de que nada queda sin escapar
 * está en `tests/xss-superficies.test.js`, que comprueba las funciones de render
 * con datos maliciosos (etiquetas, comillas y `javascript:`).
 */
/**
 * Usa `role="status"` + `aria-live="polite"` para que los lectores de
 * pantalla anuncien el resultado de cada registro.
 */
import { byId } from '../utils/dom.js';
import { icon } from './icons.js';

const TONES = {
  success: { icon: 'check', className: 'toast--success' },
  error: { icon: 'alert', className: 'toast--error' },
  info: { icon: 'info', className: 'toast--info' },
  warning: { icon: 'alert', className: 'toast--warning' },
};

let hideTimer = null;

/** Reserva (o libera) la franja del aviso para que nunca tape un control. */
function setReservedSpace(visible) {
  document.body.classList.toggle('has-toast', visible);
}

/**
 * Muestra un toast.
 * @param {string} message
 * @param {'success'|'error'|'info'|'warning'} tone
 * @param {number} durationMs
 */
export function showToast(message, tone = 'success', durationMs = 3200) {
  const element = byId('toast');
  if (!element) return;
  const config = TONES[tone] ?? TONES.info;
  element.className = `toast ${config.className}`;
  element.innerHTML = `${icon(config.icon, 'icon toast__icon')}<span class="toast__text"></span>`;
  element.querySelector('.toast__text').textContent = message;
  element.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  element.classList.add('is-visible');
  setReservedSpace(true);
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    element.classList.remove('is-visible');
    setReservedSpace(false);
  }, durationMs);
}

/** Oculta el toast de inmediato. */
export function hideToast() {
  const element = byId('toast');
  if (!element) return;
  clearTimeout(hideTimer);
  element.classList.remove('is-visible');
  setReservedSpace(false);
}
