/**
 * Renderizado compartido: avatar de iniciales, etiquetas de check,
 * tarjetas reutilizables y el historial de asistencias (filas y días).
 * Sin `onclick` inline: todo se resuelve con `data-*` y delegación de eventos.
 *
 * Solo presentación: el nombre propio, el estado y el detalle viven en
 * `logPresentacion.js`; la fecha y la hora salen siempre de `formatDateTime()`.
 */
import { ACTIONS } from '../config.js';
import { initialsOf } from '../utils/id.js';
import { escapeHtml } from '../utils/dom.js';
import { dayKeyOf, formatDateTime, formatLongDay, formatTime, todayKey } from '../utils/format.js';
import {
  actionText,
  formatPersonName,
  logRowAriaLabel,
  logStatus,
  originHint,
  originLabel,
} from './logPresentacion.js';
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
 * Insignias de una fila, discretas y en minúsculas/mixtas.
 *
 * - Origen: etiqueta NEUTRA («QR» / «Manual») con icono.
 * - Estado: SOLO si hay algo que avisar («Pendiente de enviar», «Rechazado»,
 *   «Anulado», «Reloj con desfase»). Siempre icono + texto, con `title` y
 *   `aria-label`: el color nunca va solo.
 *
 * @param {object} log
 * @param {{correction?: object|null}} [options]
 */
export function logBadgesMarkup(log, { correction = null } = {}) {
  const piezas = [];
  const origen = originLabel(log?.origin);
  piezas.push(`<span class="chip-badge chip-badge--origin" title="${escapeHtml(originHint(log?.origin))}">`
    + `${icon(log?.origin === 'manual' ? 'keyboard' : 'qrcode', 'icon icon--xs')} ${escapeHtml(origen)}</span>`);

  const estado = logStatus(log, { correction });
  if (estado) {
    const clase = estado.id === 'pendiente-de-enviar' ? 'chip-badge--pending' : 'chip-badge--alert';
    piezas.push(`<span class="chip-badge ${clase} log-state" data-state="${escapeHtml(estado.id)}"`
      + ` title="${escapeHtml(estado.hint)}" aria-label="${escapeHtml(estado.hint)}">`
      + `${icon(estado.icon, 'icon icon--xs')} ${escapeHtml(estado.text)}</span>`);
  }
  return piezas.join('');
}

/**
 * Plantilla de una fila del historial.
 *
 * ESTRUCTURA (cuadrícula CSS, sin posiciones absolutas ni anchos fijos):
 *   [icono de la acción] [nombre + código · acción + insignias] [hora]
 *
 * La hora va en su propia columna, alineada a la derecha y con cifras
 * tabulares; el bloque central tiene `min-width: 0`, así que su contenido se
 * recorta con elipsis y NUNCA puede encimarse a la hora. La fila no lleva
 * botones: el detalle (y la anulación) se abren al pulsarla.
 *
 * Se muestra solo la HORA: la fecha completa está en el encabezado del día,
 * en el `aria-label`, en el detalle y en las exportaciones.
 *
 * @param {object} log
 * @param {{permitsText?: string, correction?: object|null, dayKey?: string,
 *          alwaysFullDate?: boolean}} [options]
 *   `alwaysFullDate` añade la fecha bajo la hora (solo exportaciones/impresión).
 */
export function logRowMarkup(log, {
  permitsText = '',
  correction = null,
  dayKey = '',
  alwaysFullDate = false,
} = {}) {
  const tono = ACTIONS[log.action]?.tone ?? 'neutral';
  const cancelado = Boolean(correction);
  const dia = dayKey || dayKeyOf(log.clientTs);
  const hora = formatTime(log.clientTs);
  const fechaHora = formatDateTime(log.clientTs);
  const etiqueta = logRowAriaLabel(log, { correction });
  const nombre = formatPersonName(log.personName);
  const iso = log.clientTs ? new Date(log.clientTs).toISOString() : '';
  return `
    <li class="log-row${cancelado ? ' log-row--canceled' : ''}" data-action="${escapeHtml(log.action)}"
        data-day="${escapeHtml(dia)}" data-log-id="${escapeHtml(log.id)}" data-tone="${escapeHtml(tono)}"
        role="listitem" tabindex="0"
        title="${escapeHtml(fechaHora)} · ${escapeHtml(etiqueta)}" aria-label="${escapeHtml(etiqueta)}">
      <span class="log-row__icon" data-tone="${escapeHtml(tono)}" aria-hidden="true">${actionIcon(log.action)}</span>
      <span class="log-row__body">
        <span class="log-row__name">${escapeHtml(nombre)}</span>
        <span class="log-row__meta">
          <span class="log-row__code">${escapeHtml(log.personId)}</span>
          <span class="log-row__sep" aria-hidden="true">·</span>
          <span class="log-row__action">${escapeHtml(actionText(log.action))}</span>
          ${logBadgesMarkup(log, { correction })}
        </span>
        ${cancelado
          ? `<span class="log-row__note log-row__note--canceled">Motivo: ${escapeHtml(correction.motivo ?? '')}</span>`
          : ''}
        ${permitsText ? `<span class="log-row__note">${escapeHtml(permitsText)}</span>` : ''}
      </span>
      <time class="log-row__time" datetime="${escapeHtml(iso)}" aria-hidden="true">${escapeHtml(hora)}</time>
      ${alwaysFullDate ? `<span class="log-row__date">${escapeHtml(fechaHora)}</span>` : ''}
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
 * Agrupa los registros por día (zona del negocio) y pinta sus encabezados
 * fijos («Hoy · viernes 13 de noviembre», «Ayer · …», fecha completa después)
 * con el número de registros de cada día.
 *
 * Conserva el orden recibido (más reciente primero).
 *
 * @param {Array<object>} logs
 * @param {{permitsText?: Function, correctionFor?: Function, today?: string}} [options]
 * @returns {string} HTML de los grupos (cada uno es un <li> del listado)
 */
export function logDayGroupsMarkup(logs, { permitsText, correctionFor, today = todayKey() } = {}) {
  const grupos = [];
  const indice = new Map();
  for (const log of logs) {
    const dia = dayKeyOf(log.clientTs);
    if (!indice.has(dia)) {
      indice.set(dia, grupos.length);
      grupos.push({ dia, registros: [] });
    }
    grupos[indice.get(dia)].registros.push(log);
  }
  return grupos.map(({ dia, registros }) => {
    const etiqueta = dayGroupLabel(dia, { today });
    const cuenta = registros.length;
    return `
    <li class="log-group" data-day="${escapeHtml(dia)}">
      <h3 class="log-group__title">
        <span class="log-group__label">${escapeHtml(etiqueta)}</span>
        <span class="log-group__count">${cuenta} registro${cuenta === 1 ? '' : 's'}</span>
      </h3>
      <ul class="log-group__list">
        ${registros.map((log) => logRowMarkup(log, {
          permitsText: typeof permitsText === 'function' ? permitsText(log.personId) : '',
          correction: typeof correctionFor === 'function' ? correctionFor(log.id) : null,
          dayKey: dia,
        })).join('')}
      </ul>
    </li>`;
  }).join('');
}

/** Estado vacío reutilizable. */
export function emptyStateMarkup(iconName, text) {
  return `<div class="empty-state">${icon(iconName, 'icon icon--lg')}<p>${escapeHtml(text)}</p></div>`;
}
