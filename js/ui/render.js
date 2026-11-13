/**
 * Renderizado compartido: avatar de iniciales, etiquetas de check,
 * tarjetas reutilizables y la fila de registro de asistencia.
 * Sin `onclick` inline: todo se resuelve con `data-*` y delegación de eventos.
 */
import { ACTIONS } from '../config.js';
import { initialsOf } from '../utils/id.js';
import { escapeHtml } from '../utils/dom.js';
import { dayKeyOf, formatDateTime, formatLongDay, formatTime, todayKey } from '../utils/format.js';
import { describeDrift, hasClockDrift, serverVsClientDiffMs } from '../utils/diagnostics.js';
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

/**
 * Insignias de estado de una fila: origen, hora del dispositivo con desfase,
 * pendiente de enviar y anulado. Siempre con icono + TEXTO (nunca solo color)
 * y con `title` y `aria-label` para que se entiendan sin ver el color.
 */
export function logBadgesMarkup(log, { canceled = false } = {}) {
  const badges = [];
  const originLabel = log.origin === 'manual' ? 'Manual' : 'QR';
  const originHint = log.origin === 'manual' ? 'Capturado tecleando el código' : 'Capturado con la cámara (QR)';
  badges.push(`<span class="badge badge--origin" title="${originHint}">${icon(log.origin === 'manual' ? 'keyboard' : 'qrcode', 'icon icon--xs')} ${originLabel}</span>`);
  if (hasClockDrift(log)) {
    const diff = describeDrift(serverVsClientDiffMs(log.clientTs, log.ts));
    badges.push(`<span class="badge badge--drift" title="El reloj de este dispositivo registró ${escapeHtml(diff)} frente al servidor" aria-label="Hora del dispositivo con desfase de ${escapeHtml(diff)} frente al servidor">${icon('alert', 'icon icon--xs')} Hora del dispositivo con desfase</span>`);
  }
  if (log.syncStatus === 'pending') {
    badges.push(`<span class="badge badge--pending" title="Guardado en el dispositivo; el servidor aún no lo confirma" aria-label="Pendiente de enviar al servidor">${icon('sync', 'icon icon--xs')} Pendiente de enviar</span>`);
  }
  if (canceled) {
    badges.push(`<span class="badge badge--inactive" title="Registro anulado con motivo; no se borra" aria-label="Registro anulado">${icon('alert', 'icon icon--xs')} Anulado</span>`);
  }
  if (log.syncStatus === 'rejected') {
    badges.push(`<span class="badge badge--inactive" title="El servidor rechazó este registro" aria-label="Registro rechazado por el servidor">${icon('alert', 'icon icon--xs')} Rechazado</span>`);
  }
  return badges.join('');
}

/**
 * Plantilla de una fila de registro de asistencia.
 *
 * Cuadrícula de tres columnas: [acción] [nombre + detalle] [hora]. La hora va
 * SIEMPRE en su propia columna, alineada a la derecha, con cifras tabulares;
 * las insignias viven dentro de la columna central y nunca se le enciman.
 * La fecha completa queda en el `title` y en el `aria-label` de la fila.
 *
 * @param {object} log
 * @param {{showDelete?: boolean, permitsText?: string, correction?: object|null,
 *          dayKey?: string, alwaysFullDate?: boolean}} [options]
 *   `alwaysFullDate` añade la fecha bajo la hora (exportaciones/impresión);
 *   en pantalla la fecha ya está en el encabezado del día.
 */
export function logRowMarkup(log, {
  showDelete = true,
  permitsText = '',
  correction = null,
  dayKey = '',
  alwaysFullDate = false,
} = {}) {
  const tone = ACTIONS[log.action]?.tone ?? 'neutral';
  const canceled = Boolean(correction);
  const when = formatDateTime(log.clientTs);
  const day = dayKey || dayKeyOf(log.clientTs);
  const hora = formatTime(log.clientTs);
  const titulo = `${actionLabel(log.action)} de ${log.personName} · ${formatDateTime(log.clientTs, 'long')} ${hora}`;
  return `
    <li class="log-row${canceled ? ' log-row--canceled' : ''}" data-action="${escapeHtml(log.action)}"
        data-day="${escapeHtml(day)}" title="${escapeHtml(titulo)}" aria-label="${escapeHtml(titulo)}">
      <div class="log-row__cell">
        <span class="log-row__icon log-row__icon--${escapeHtml(tone)}" aria-hidden="true">${actionIcon(log.action)}</span>
        ${showDelete && !canceled
          ? `<button type="button" class="btn-icon btn-icon--danger log-row__delete" data-action="delete-log" data-id="${escapeHtml(log.id)}" aria-label="Anular el registro de ${escapeHtml(log.personName)} del ${escapeHtml(when)}" title="Anular con motivo">${icon('alert', 'icon icon--sm')}</button>`
          : ''}
      </div>
      <div class="log-row__main">
        <p class="log-row__name">${escapeHtml(log.personName)}</p>
        <p class="log-row__meta">
          <span class="log-row__code">${escapeHtml(log.personId)}</span>
          <span class="log-row__sep" aria-hidden="true">·</span>
          <span class="log-row__action">${escapeHtml(actionLabel(log.action))}</span>
          ${logBadgesMarkup(log, { canceled })}
        </p>
        ${canceled
          ? `<p class="log-row__note log-row__note--canceled">Motivo: ${escapeHtml(correction.motivo ?? '')}</p>`
          : ''}
        ${permitsText ? `<p class="log-row__note">${escapeHtml(permitsText)}</p>` : ''}
      </div>
      <div class="log-row__side">
        <time class="log-row__time" datetime="${escapeHtml(log.clientTs ? new Date(log.clientTs).toISOString() : '')}">${escapeHtml(hora)}</time>
        ${alwaysFullDate ? `<span class="log-row__date">${escapeHtml(when)}</span>` : ''}
      </div>
    </li>`;
}

/** Etiqueta relativa del día: "Hoy", "Ayer" o el día de la semana y fecha. */
export function dayGroupLabel(dayKey, { today = todayKey() } = {}) {
  if (!dayKey) return '';
  const [year, month, day] = dayKey.split('-').map(Number);
  if (!year || !month || !day) return dayKey;
  const ayer = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  ayer.setUTCDate(ayer.getUTCDate() + 1);
  const claveAyer = [
    ayer.getUTCFullYear(),
    String(ayer.getUTCMonth() + 1).padStart(2, '0'),
    String(ayer.getUTCDate()).padStart(2, '0'),
  ].join('-');
  const larga = formatLongDay(dayKey);
  if (dayKey === today) return `Hoy · ${larga}`;
  if (claveAyer === today) return `Ayer · ${larga}`;
  return larga;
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

/**
 * Agrupa los registros por día (zona del negocio) y pinta sus encabezados:
 * «Hoy · viernes 13 de noviembre», «Ayer · jueves 12 de noviembre» y la fecha
 * completa a partir de ahí. Conserva el orden recibido (más reciente primero).
 *
 * @param {Array<object>} logs
 * @param {{permitsText?: Function, correctionFor?: Function, today?: string}} [options]
 * @returns {string} HTML de los grupos (cada uno es un <li> del listado)
 */
export function logDayGroupsMarkup(logs, { permitsText, correctionFor, today = todayKey() } = {}) {
  const groups = [];
  const index = new Map();
  for (const log of logs) {
    const day = dayKeyOf(log.clientTs);
    if (!index.has(day)) {
      index.set(day, groups.length);
      groups.push({ day, logs: [] });
    }
    groups[index.get(day)].logs.push(log);
  }
  return groups.map(({ day, logs: items }) => `
    <li class="log-group">
      <h3 class="log-group__title">${escapeHtml(dayGroupLabel(day, { today }))}</h3>
      <ul class="log-group__list">
        ${items.map((log) => logRowMarkup(log, {
          permitsText: typeof permitsText === 'function' ? permitsText(log.personId) : '',
          correction: typeof correctionFor === 'function' ? correctionFor(log.id) : null,
          dayKey: day,
        })).join('')}
      </ul>
    </li>`).join('');
}

/** Estado vacío reutilizable. */
export function emptyStateMarkup(iconName, text) {
  return `<div class="empty-state">${icon(iconName, 'icon icon--lg')}<p>${escapeHtml(text)}</p></div>`;
}
