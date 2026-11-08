/**
 * Diálogo de confirmación accesible (sustituye a `window.confirm`).
 * Devuelve una promesa que se resuelve cuando el usuario decide.
 */
import { byId, setText } from '../utils/dom.js';
import { closeModal, openModal } from './modals.js';

let resolver = null;

/**
 * Pide confirmación al usuario.
 * @param {{title?: string, message: string, acceptLabel?: string}} options
 * @returns {Promise<boolean>}
 */
export function confirmAction({ title = 'Confirmar acción', message, acceptLabel = 'Eliminar' }) {
  setText('confirm-title', title);
  setText('confirm-message', message);
  setText('confirm-accept', acceptLabel);
  openModal('modal-confirm');
  return new Promise((resolve) => {
    resolver = resolve;
  });
}

function settle(value) {
  const resolve = resolver;
  resolver = null;
  closeModal('modal-confirm');
  resolve?.(value);
}

/** Conecta los botones del diálogo (se llama una sola vez). */
export function initConfirm() {
  byId('modal-confirm')?.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-action]');
    if (!button) return;
    const { action } = button.dataset;
    if (action === 'confirm-accept') settle(true);
    if (action === 'confirm-cancel') settle(false);
    if (action === 'close-modal') settle(false);
  });
}
