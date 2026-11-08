/**
 * Renderizado compartido: avatar de iniciales, etiquetas de check y
 * tarjetas reutilizables. Sin `onclick` inline: todo se resuelve con
 * `data-*` y delegación de eventos.
 */
import { ACTIONS } from '../config.js';
import { initialsOf } from '../utils/id.js';
import { escapeHtml } from '../utils/dom.js';
import { formatTime, formatDate } from '../utils/format.js';
import { icon } from './icons.js';

/** Avatar con iniciales y color determinístico (o foto si existe). */
export function avatarMarkup(person, size = 'md') {
  const name = person?.name ?? '';
  const photoUrl = person?.photoUrl ?? '';
  if (photoUrl) {
    return `<img class="avatar avatar--${size}" src="${escapeHtml(photoUrl)}" alt="Foto de ${escapeHtml(name)}" loading="lazy">`;
  }
  // El color se aplica con una clase predecible (sin estilos inline: CSP estricta).
  const colorClass = avatarColorClass(person?.code ?? name);
  return `<span class="avatar avatar--${size} ${colorClass}" aria-hidden="true">${escapeHtml(initialsOf(name))}</span>`;
}

/**
 * Clase de color estable a partir de un texto.
 * Hay 12 tonos definidos en CSS; el mismo código siempre da el mismo color.
 */
export function avatarColorClass(seed) {
  const value = String(seed ?? '');
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(index);
    hash |= 0;
  }
  return `avatar--c${Math.abs(hash) % 12}`;
}

/** Etiqueta legible de un check. */
export function actionLabel(actionId) {
  return ACTIONS[actionId]?.label ?? actionId ?? '—';
}

/** Icono de un check. */
export function actionIcon(actionId) {
  return icon(ACTIONS[actionId]?.icon ?? 'check', 'icon');
}

/** Plantilla de una fila de registro de asistencia. */
export function logRowMarkup(log, { showDelete = true, permitsText = '', correction = null } = {}) {
  const tone = ACTIONS[log.action]?.tone ?? 'neutral';
  const originLabel = log.origin === 'manual' ? 'Manual' : 'QR';
  const pending = log.syncStatus === 'pending';
  const canceled = Boolean(correction);
  return `
    <li class="log-row${canceled ? ' log-row--canceled' : ''}" data-action="${escapeHtml(log.action)}">
      <span class="log-row__icon log-row__icon--${escapeHtml(tone)}">${actionIcon(log.action)}</span>
      <div class="log-row__main">
        <p class="log-row__name">${escapeHtml(log.personName)}</p>
        <p class="log-row__meta">
          <span class="mono">${escapeHtml(log.personId)}</span>
          <span class="dot">·</span>${escapeHtml(actionLabel(log.action))}
          <span class="badge badge--origin">${originLabel}</span>
          ${pending ? `<span class="badge badge--pending">${icon('sync', 'icon icon--xs')} Pendiente</span>` : ''}
          ${canceled ? `<span class="badge badge--inactive">${icon('alert', 'icon icon--xs')} Anulado</span>` : ''}
        </p>
        ${canceled
          ? `<p class="log-row__note log-row__note--canceled">Motivo: ${escapeHtml(correction.motivo ?? '')}</p>`
          : ''}
        ${permitsText ? `<p class="log-row__note">${escapeHtml(permitsText)}</p>` : ''}
      </div>
      <div class="log-row__side">
        <p class="log-row__time">${escapeHtml(formatTime(log.clientTs))}</p>
        <p class="log-row__date">${escapeHtml(formatDate(log.clientTs))}</p>
        ${showDelete && !canceled
          ? `<button type="button" class="btn-icon btn-icon--danger" data-action="delete-log" data-id="${escapeHtml(log.id)}" aria-label="Anular registro de ${escapeHtml(log.personName)}" title="Anular con motivo">${icon('alert', 'icon')}</button>`
          : ''}
      </div>
    </li>`;
}

/** Plantilla de una tarjeta de persona en el panel de administración. */
export function personCardMarkup(person) {
  const isActive = person.active !== false;
  return `
    <article class="card person-card" data-person-id="${escapeHtml(person.id)}">
      <div class="person-card__head">
        ${avatarMarkup(person, 'md')}
        <div class="person-card__info">
          <p class="person-card__name">${escapeHtml(person.name)}</p>
          <p class="person-card__meta">
            <span class="mono">${escapeHtml(person.code)}</span>
            <span class="dot">·</span>${escapeHtml(person.role || 'Sin cargo')}
            ${isActive ? '' : '<span class="badge badge--inactive">Inactivo</span>'}
          </p>
        </div>
        <div class="person-card__actions">
          <button type="button" class="btn-icon" data-action="show-qr" data-id="${escapeHtml(person.id)}" aria-label="Ver código QR de ${escapeHtml(person.name)}" title="Ver QR">${icon('qrcode', 'icon')}</button>
          <button type="button" class="btn-icon" data-action="edit-person" data-id="${escapeHtml(person.id)}" aria-label="Editar a ${escapeHtml(person.name)}" title="Editar">${icon('edit', 'icon')}</button>
          <button type="button" class="btn-icon btn-icon--danger" data-action="delete-person" data-id="${escapeHtml(person.id)}" aria-label="Eliminar definitivamente a ${escapeHtml(person.name)}" title="Eliminar definitivamente (no para bajas normales)">${icon('trash', 'icon')}</button>
        </div>
      </div>
      <label class="switch switch--compact">
        <input type="checkbox" data-action="toggle-active" data-id="${escapeHtml(person.id)}" ${isActive ? 'checked' : ''}>
        <span>${isActive ? 'Activa: puede registrar asistencia' : 'Inactiva: no puede registrar asistencia (usa esto para bajas temporales o definitivas)'}</span>
      </label>
    </article>`;
}

/** Estado vacío reutilizable. */
export function emptyStateMarkup(iconName, text) {
  return `<div class="empty-state">${icon(iconName, 'icon icon--lg')}<p>${escapeHtml(text)}</p></div>`;
}
