/**
 * Navegación entre vistas (pantallas de la app).
 * Un solo lugar decide qué vista está activa y qué hay que limpiar al salir.
 */
import { $all, byId } from '../utils/dom.js';
import { closeAllModals } from './modals.js';

export const VIEWS = Object.freeze({
  KIOSCO: 'kiosco',
  LOGIN: 'login',
  ADMIN: 'admin',
});

let currentView = VIEWS.KIOSCO;
const listeners = new Set();

/** Vista activa en este momento. */
export function activeView() {
  return currentView;
}

/** Suscribe una función a los cambios de vista. */
export function onViewChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Cambia de vista.
 * @param {'kiosco'|'login'|'admin'} view
 */
export function showView(view) {
  const target = byId(`view-${view}`);
  if (!target) return;
  closeAllModals();
  $all('.view').forEach((element) => {
    element.classList.remove('is-active');
    element.classList.add('hidden');
    element.setAttribute('hidden', '');
    // `inert` quita del orden de tabulación sin dejar elementos enfocables
    // dentro de un contenedor oculto (evita el aviso aria-hidden-focus).
    element.setAttribute('inert', '');
    element.setAttribute('aria-hidden', 'true');
  });
  target.classList.remove('hidden');
  target.removeAttribute('hidden');
  target.removeAttribute('inert');
  target.classList.add('is-active');
  target.removeAttribute('aria-hidden');
  currentView = view;
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
  listeners.forEach((listener) => listener(view));
}
