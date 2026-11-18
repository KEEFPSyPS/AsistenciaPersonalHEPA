/* eslint-disable no-unsanitized/property --
 * `fromTemplate(html)` crea elementos a partir de markup que generan los
 * módulos de vista, con todos los datos ya escapados (`escapeHtml`). La regla no
 * puede seguir esa sanitización a través de los módulos; las pruebas de XSS
 * (`tests/xss-superficies.test.js`) cubren las funciones que producen el HTML.
 */
/**
 * Utilidades de DOM: creación segura de elementos, escape de texto y
 * pequeños helpers que evitan repetir `document.getElementById`.
 */

/** Escapa texto para insertarlo en HTML (nunca se usa para atributos JS). */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Atajo de `document.querySelector`. */
export function $(selector, scope = document) {
  return scope.querySelector(selector);
}

/** Atajo de `document.querySelectorAll` que devuelve un array real. */
export function $all(selector, scope = document) {
  return Array.from(scope.querySelectorAll(selector));
}

/** Atajo de `getElementById`. */
export function byId(id) {
  return document.getElementById(id);
}

/** Muestra u oculta un elemento con el atributo `hidden` estándar. */
export function setHidden(elementOrId, hidden) {
  const element = typeof elementOrId === 'string' ? byId(elementOrId) : elementOrId;
  if (!element) return;
  if (hidden) {
    element.setAttribute('hidden', '');
    element.classList.add('hidden');
    return;
  }
  element.removeAttribute('hidden');
  element.classList.remove('hidden');
}

/** Escribe `textContent` de forma segura. */
export function setText(elementOrId, text) {
  const element = typeof elementOrId === 'string' ? byId(elementOrId) : elementOrId;
  if (!element) return;
  element.textContent = text ?? '';
}

/** Crea un elemento a partir de una plantilla HTML (sin scripts). */
export function fromTemplate(html) {
  const template = document.createElement('template');
  template.innerHTML = html.trim();
  return template.content.firstElementChild;
}

/**
 * Delegación de eventos: un solo listener por contenedor.
 * Busca el ancestro más cercano que cumpla `selector` y devuelve su
 * `data-*` al manejador.
 * @param {EventTarget|Element} root
 * @param {string} type
 * @param {string} selector
 * @param {(element: Element, event: Event) => void} handler
 */
export function delegate(root, type, selector, handler) {
  if (!root) return () => {};
  const listener = (event) => {
    const target = event.target instanceof Element ? event.target.closest(selector) : null;
    if (!target || !root.contains(target)) return;
    handler(target, event);
  };
  root.addEventListener(type, listener);
  return () => root.removeEventListener(type, listener);
}

/** Lee los `data-*` de un elemento como objeto plano. */
export function datasetOf(element) {
  return { ...element.dataset };
}
