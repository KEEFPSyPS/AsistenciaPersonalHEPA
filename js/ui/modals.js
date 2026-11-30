/**
 * Gestión de modales accesibles.
 *
 * Estructura (clave para que los botones de cerrar FUNCIONEN):
 *  - Los modales son HERMANOS de `<main>` (`#modal-log`, `#modal-person`…):
 *    nunca están dentro del subárbol que se inutiliza.
 *  - Cuando hay un modal abierto, sus HERMANOS (`main` y los demás modales) se
 *    marcan con `inert` y `aria-hidden` de forma explícita: el fondo no recibe
 *    clics, el foco no puede escaparse y el lector de pantalla no lo lee.
 *  - El cierre por clic se atiende en `document` (delegación propia), así que
 *    el botón de cerrar no depende de ninguna vista: funciona aunque el panel
 *    esté oculto o el modal viva fuera de su vista.
 *
 * El foco se atrapa con Tab dentro del diálogo y vuelve al disparador al cerrar;
 * `aria-modal="true"` lo declara en el markup.
 */
import { $all, byId } from '../utils/dom.js';

let lastFocused = null;
let openId = null;
/** Elementos del fondo que se inutilizaron al abrir (`inert` + `aria-hidden`). */
let inertedBackground = [];
/** Aviso al cerrar un modal (lo usa `main.js` para soltar el detalle abierto). */
let onClose = null;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Inutiliza un elemento y recuerda su estado previo para restaurarlo después.
 * @param {Element} element
 */
function inertElement(element) {
  if (!element) return;
  if (element.hasAttribute('inert') && element.getAttribute('aria-hidden') === 'true') return;
  inertedBackground.push({
    element,
    inert: element.hasAttribute('inert'),
    ariaHidden: element.getAttribute('aria-hidden'),
  });
  element.setAttribute('inert', '');
  element.setAttribute('aria-hidden', 'true');
}

/**
 * Inutiliza SOLO a los hermanos del modal abierto (`<main>` y los otros
 * modales). A quién afecta:
 *  - el modal abierto queda como única región interactiva;
 *  - `main` (con las tres vistas dentro) no recibe clics ni foco;
 *  - los otros modales cerrados tampoco.
 *
 * Nunca se marca a un ANCESTRO del modal: eso es lo que dejaba los botones de
 * cerrar sin respuesta en Chrome (un ancestro `inert` no recibe clics).
 */
function inertSiblings(modalElement) {
  restoreBackground();
  const siblings = modalElement.parentElement
    ? [...modalElement.parentElement.children].filter((element) => element !== modalElement)
    : [];
  siblings.forEach(inertElement);
}

/** Devuelve el fondo a su estado anterior (interactivo y visible al lector). */
function restoreBackground() {
  /** @type {Set<Element>} */
  const restored = new Set();
  [...inertedBackground].reverse().forEach(({ element, inert, ariaHidden }) => {
    if (restored.has(element)) return;
    restored.add(element);
    if (!inert) element.removeAttribute('inert');
    if (ariaHidden === null || ariaHidden === undefined) element.removeAttribute('aria-hidden');
    else element.setAttribute('aria-hidden', ariaHidden);
  });
  inertedBackground = [];
}

/**
 * Reconciliación del fondo con lo que hay ABIERTO de verdad.
 *
 * `ui/views.js` abre y cierra modales por CSS (sin pasar por `openModal`), así
 * que el estado real se deduce del DOM: si hay un `.modal-overlay.is-open`, sus
 * hermanos quedan inutilizados; si no hay ninguno, todo vuelve a la normalidad
 * (evita `inert` residual debajo de la alerta de confirmación y demás).
 */
function syncBackground() {
  const abiertos = $all('.modal-overlay.is-open');
  if (abiertos.length === 0) {
    if (inertedBackground.length > 0) restoreBackground();
    return;
  }
  const dialogo = abiertos[abiertos.length - 1];
  if (inertedBackground.some((item) => item.element === dialogo)) return;
  inertSiblings(dialogo);
}

/** Abre un modal por id y coloca el foco en su primer control. */
export function openModal(id) {
  const element = byId(id);
  if (!element) return;
  lastFocused = document.activeElement;
  openId = id;
  element.classList.add('is-open');
  element.removeAttribute('aria-hidden');
  inertSiblings(element);
  // El foco NO puede impedir que el modal se abra: si el control no es
  // enfocable (o el modal aún no tiene botones), `focus()` no debe lanzar.
  try {
    const focusable = $all(FOCUSABLE, element);
    (focusable[1] ?? focusable[0] ?? element).focus?.();
  } catch {
    // Sin foco programático: el diálogo se abre igual y Esc sigue funcionando.
  }
  document.body.classList.add('has-modal');
}

/** Cierra un modal (o el que esté abierto) y devuelve el fondo y el foco. */
export function closeModal(id = openId) {
  const target = id ?? openId;
  if (!target) return;
  const element = byId(target);
  if (!element) return;
  element.classList.remove('is-open');
  element.setAttribute('aria-hidden', 'true');
  if (openId === target) openId = null;
  // `ui/views.js` abre y cierra modales sin pasar por aquí; el fondo se
  // restaura siempre que no quede ningún otro diálogo abierto.
  if (!openId && !document.querySelector('.modal-overlay.is-open')) {
    document.body.classList.remove('has-modal');
    restoreBackground();
  }
  if (lastFocused instanceof HTMLElement) {
    lastFocused.focus?.();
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

/**
 * Delegación ÚNICA de los clics de cierre, en `document`.
 *
 * Los modales son HERMANOS de las vistas, así que el manejador delegado del
 * panel (`#view-admin`) no los ve: por eso el botón «Cerrar» del detalle no
 * hacía nada. Aquí se atienden TODAS las acciones de cierre/cancelación:
 *  - `close-modal` (botón de la esquina de cada modal),
 *  - `close-log-detail` (barra de acciones del detalle),
 *  - `confirm-cancel` (cancelar de la confirmación y de la cara del kiosco),
 *  - `#cancel-abort` (cancelar de la anulación con motivo).
 *
 * Antes, `confirm-cancel` y `#cancel-abort` dependían SOLO de la delegación de
 * su vista: si esa vista estaba oculta (o el modal vive fuera de ella) el
 * botón no respondía. Ahora pasan por la misma ruta que los demás cierres.
 *
 * El resto de acciones del modal (por ejemplo «anular desde el detalle») sigue
 * por su delegación de siempre (`main.js`), que también escucha en `document`.
 */
const SELECTOR_CIERRE = '[data-action="close-modal"], [data-action="close-log-detail"], [data-action="confirm-cancel"], #cancel-abort';

/**
 * ¿El elemento pulsado es un control de cierre/cancelación?
 * @param {Element|null} element
 * @returns {boolean}
 */
export function esControlDeCierre(element) {
  return Boolean(element?.closest?.(SELECTOR_CIERRE));
}

function initModalClickDelegation() {
  if (typeof document === 'undefined') return;
  document.addEventListener('click', (event) => {
    // Solo se actúa DENTRO de un modal: fuera de él, `confirm-cancel` (kiosco)
    // y `#cancel-abort` (anulación) tienen su propia delegación con su lógica
    // (cerrar sesión de confirmación, cancelar el formulario…). Aquí se unifica
    // la parte común: cerrar el modal y devolver el foco, que es justo lo que
    // faltaba cuando el modal vivía fuera de la vista.
    const target = event.target?.closest?.(SELECTOR_CIERRE);
    if (!target) return;
    const overlay = target.closest('.modal-overlay');
    if (!overlay) return;
    if (!overlay.classList.contains('is-open')) return;
    closeModal(overlay.id);
    onClose?.(overlay.id);
  }, true);
}

/** Instala el manejo global de teclado, el clic de cierre y el fondo. */
export function initModals() {
  initModalClickDelegation();
  document.addEventListener('keydown', (event) => {
    // Con un modal abierto por `openModal`, se resuelve aquí (Esc y Tab).
    const abierto = openId ?? document.querySelector('.modal-overlay.is-open')?.id ?? null;
    if (!abierto) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      const id = abierto;
      closeModal(id);
      onClose?.(id);
      return;
    }
    if (event.key !== 'Tab') return;
    const element = byId(abierto);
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
    // El clic en el fondo oscuro cierra: en las confirmaciones NO llega aquí
    // (no tienen fondo clicable propio: se cierran con sus botones o con Esc).
    overlay.addEventListener('click', (event) => {
      if (event.target !== overlay) return;
      if (overlay.dataset.static === 'true') return;
      closeModal(overlay.id);
      onClose?.(overlay.id);
    });
  });
}

/**
 * Sincroniza el estado del fondo (`inert`) cuando se abre o cierra un modal por
 * cualquiera de las dos vías (esta o `ui/views.js`).
 *
 * @param {object} [options]
 * @param {(id: string) => void} [options.onClose] se llama tras cerrar un modal
 * @returns {() => void} parada del observador (para las pruebas)
 */
export function watchModalBackground({ onClose: handler } = {}) {
  onClose = handler ?? null;
  if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return () => {};
  const observer = new MutationObserver(() => syncBackground());
  $all('.modal-overlay').forEach((overlay) => {
    observer.observe(overlay, { attributes: true, attributeFilter: ['class'] });
  });
  syncBackground();
  return () => observer.disconnect();
}
