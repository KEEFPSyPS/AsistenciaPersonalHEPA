/**
 * Gestión de modales accesibles.
 *
 * Un único listener de teclado cierra con Escape el modal abierto y se
 * mantiene el foco dentro del diálogo mientras esté visible.
 */
import { $, $all, byId } from '../utils/dom.js';

let lastFocused = null;
let openId = null;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Abre un modal por id y coloca el foco en su primer control. */
export function openModal(id) {
  const element = byId(id);
  if (!element) return;
  lastFocused = document.activeElement;
  openId = id;
  element.classList.add('is-open');
  element.removeAttribute('aria-hidden');
  const focusable = $all(FOCUSABLE, element);
  (focusable[1] ?? focusable[0] ?? element).focus?.();
  document.body.classList.add('has-modal');
}

/** Cierra un modal (o el que esté abierto). */
export function closeModal(id = openId) {
  if (!id) return;
  const element = byId(id);
  if (!element) return;
  element.classList.remove('is-open');
  element.setAttribute('aria-hidden', 'true');
  if (openId === id) openId = null;
  if (!openId) document.body.classList.remove('has-modal');
  if (lastFocused instanceof HTMLElement) {
    lastFocused.focus();
    lastFocused = null;
  }
}

/** Cierra todos los modales (se usa al cambiar de vista). */
export function closeAllModals() {
  $all('.modal-overlay.is-open').forEach((element) => closeModal(element.id));
}

/** Devuelve el id del modal abierto. */
export function currentModalId() {
  return openId;
}

/** Instala el manejo global de teclado para los modales. */
export function initModals() {
  document.addEventListener('keydown', (event) => {
    if (!openId) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal(openId);
      return;
    }
    if (event.key !== 'Tab') return;
    const element = byId(openId);
    if (!element) return;
    const focusable = $all(FOCUSABLE, element);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  $all('.modal-overlay').forEach((overlay) => {
    overlay.setAttribute('aria-hidden', 'true');
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) closeModal(overlay.id);
    });
  });
}
