/* eslint-disable no-unsanitized/property --
 * Los registros de personal se pintan con `innerHTML`; motivo, tipo y fechas
 * pasan por `escapeHtml`. Cubierto por `tests/xss-superficies.test.js`.
 */
/**
 * Registros de personal: permisos e incapacidades como subcolecciones.
 * Cada elemento tiene id de documento propio (nunca índices de arreglo).
 */
import { state, personById } from '../state.js';
import { byId, escapeHtml, setHidden, setText } from '../utils/dom.js';
import { formatDayKeyFull } from '../utils/format.js';
import { createLeave, createPermit, deleteLeave, deletePermit } from '../repository.js';
import { showToast } from '../ui/toast.js';
import { closeModal, openModal } from '../ui/modals.js';
import { emptyStateMarkup } from '../ui/render.js';
import { confirmAction } from '../ui/confirm.js';
import { icon } from '../ui/icons.js';
import { audit } from '../utils/audit.js';
import { ensureClockReady } from '../offline/clockGuard.js';

/** Código de la persona a partir de su id de documento. */
function personCode(personId) {
  return personById(personId)?.code ?? personId;
}

/** Cambia entre permisos e incapacidades. */
export function switchRecordType(type) {
  state.recordType = type;
  setHidden('records-permits', type !== 'permiso');
  setHidden('records-leaves', type !== 'incapacidad');
  document.querySelectorAll('[data-action="switch-record"]').forEach((button) => {
    const active = button.dataset.recordType === type;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

/** Fila compartida para permisos e incapacidades. */
function recordRowMarkup({ id, personId, title, meta, type }) {
  return `
    <li class="record-row">
      <span class="record-row__icon log-row__icon--${type}">${icon(type === 'permiso' ? 'clipboard' : 'medical', 'icon')}</span>
      <div class="record-row__main">
        <p class="record-row__title">${escapeHtml(title)}</p>
        <p class="record-row__meta">${escapeHtml(meta)}</p>
      </div>
      <button type="button" class="btn-icon btn-icon--danger" data-action="delete-record"
              data-person-id="${escapeHtml(personId)}" data-record-id="${escapeHtml(id)}" data-record-type="${type}"
              aria-label="Eliminar ${type} de ${escapeHtml(title)}" title="Eliminar">${icon('trash', 'icon')}</button>
    </li>`;
}

/** Agrupa permisos e incapacidades de todas las personas. */
function collectRecords(type) {
  const rows = [];
  const source = type === 'permiso' ? state.permitsByPerson : state.leavesByPerson;
  source.forEach((items, personId) => {
    const person = personById(personId);
    const personName = person?.name ?? 'Persona eliminada';
    const personCode = person?.code ?? '—';
    items.forEach((item) => {
      if (type === 'permiso') {
        if (!item.motivo) return;
        rows.push({
          id: item.id,
          personId,
          type,
          title: item.motivo,
          meta: `${personName} (${personCode})${item.fecha ? ` · ${formatDayKeyFull(item.fecha)}` : ''}`,
          sortKey: item.fecha ?? '',
        });
      } else if (item.inicio && item.fin) {
        rows.push({
          id: item.id,
          personId,
          type,
          title: item.tipo || 'Incapacidad',
          meta: `${personName} (${personCode}) · ${formatDayKeyFull(item.inicio)} - ${formatDayKeyFull(item.fin)}`,
          sortKey: item.inicio ?? '',
        });
      }
    });
  });
  return rows.sort((a, b) => b.sortKey.localeCompare(a.sortKey));
}

/** Pinta permisos e incapacidades. */
export function renderRecords() {
  const permits = collectRecords('permiso');
  const leaves = collectRecords('incapacidad');

  const permitsHost = byId('permits-container');
  if (permitsHost) {
    permitsHost.innerHTML = permits.length === 0
      ? `<li>${emptyStateMarkup('clipboard', 'No hay permisos registrados.')}</li>`
      : permits.map(recordRowMarkup).join('');
  }

  const leavesHost = byId('leaves-container');
  if (leavesHost) {
    leavesHost.innerHTML = leaves.length === 0
      ? `<li>${emptyStateMarkup('medical', 'No hay incapacidades registradas.')}</li>`
      : leaves.map(recordRowMarkup).join('');
  }
}


/** Abre el modal para crear un registro. */
export function openRecordModal(type) {
  state.recordType = type;
  const isPermit = type === 'permiso';
  setText('modal-record-title', isPermit ? 'Nuevo permiso' : 'Nueva incapacidad');
  setText('record-submit', isPermit ? 'Guardar permiso' : 'Guardar incapacidad');

  const select = byId('record-person');
  if (select) {
    const options = [...state.people]
      .sort((a, b) => a.name.localeCompare(b.name, 'es'))
      .map((person) => `<option value="${escapeHtml(person.id)}">${escapeHtml(person.name)} (${escapeHtml(person.code)})</option>`)
      .join('');
    select.innerHTML = `<option value="">Seleccionar persona…</option>${options}`;
  }

  byId('record-form')?.querySelectorAll('[data-record-field]').forEach((field) => {
    setHidden(field, field.dataset.recordField !== type);
  });

  openModal('modal-record');
}

/** Guarda el registro del modal. */
async function saveRecord() {
  const personId = byId('record-person')?.value ?? '';
  if (!personId) {
    showToast('Selecciona una persona.', 'error');
    return;
  }
  // 1.0.1: con la hora del dispositivo desfasada no se escribe nada.
  const reloj = await ensureClockReady();
  if (reloj.blocked) {
    showToast(reloj.message, 'error');
    return;
  }

  try {
    if (state.recordType === 'permiso') {
      const motivo = byId('record-motivo')?.value?.trim() ?? '';
      const fecha = byId('record-fecha')?.value ?? '';
      if (!motivo) {
        showToast('Escribe el motivo del permiso.', 'error');
        return;
      }
      await createPermit(personId, { motivo, fecha });
      await audit('permit.create', `employees/${personCode(personId)}/permisos`, ['motivo', 'fecha']);
      showToast('Permiso guardado', 'success');
    } else {
      const tipo = byId('record-tipo')?.value?.trim() ?? '';
      const inicio = byId('record-inicio')?.value ?? '';
      const fin = byId('record-fin')?.value ?? '';
      if (!inicio || !fin) {
        showToast('Indica las fechas de inicio y fin.', 'error');
        return;
      }
      if (fin < inicio) {
        showToast('La fecha final no puede ser anterior a la inicial.', 'error');
        return;
      }
      await createLeave(personId, { tipo, inicio, fin });
      // Dato de salud: se audita el evento, nunca el contenido clínico.
      await audit('leave.create', `employees/${personCode(personId)}/incapacidades`, ['inicio', 'fin']);
      showToast('Incapacidad guardada', 'success');
    }
    closeModal('modal-record');
  } catch {
    showToast('No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.', 'error');
  }
}

/** Elimina un permiso o incapacidad por id de documento. */
async function removeRecord(personId, recordId, type) {
  const accepted = await confirmAction({
    message: `¿Eliminar este ${type === 'permiso' ? 'permiso' : 'incapacidad'}?`,
    acceptLabel: 'Eliminar',
  });
  if (!accepted) return;
  try {
    if (type === 'permiso') {
      await deletePermit(personId, recordId);
      await audit('permit.delete', `employees/${personCode(personId)}/permisos/${recordId}`, ['motivo']);
    } else {
      await deleteLeave(personId, recordId);
      await audit('leave.delete', `employees/${personCode(personId)}/incapacidades/${recordId}`, ['inicio', 'fin']);
    }
    showToast(type === 'permiso' ? 'Permiso eliminado' : 'Incapacidad eliminada', 'success');
  } catch {
    showToast('No se pudo eliminar. Revisa tu conexión e inténtalo de nuevo.', 'error');
  }
}

/** Conecta los eventos del panel de registros. */
export function initRecords() {
  byId('record-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    await saveRecord();
  });

  byId('panel-records')?.addEventListener('click', async (event) => {
    const button = event.target.closest?.('[data-action]');
    if (!button) return;
    const { action, recordId, personId, recordType } = button.dataset;
    if (action === 'switch-record') switchRecordType(recordType);
    if (action === 'add-record') openRecordModal(recordType);
    if (action === 'delete-record') await removeRecord(personId, recordId, recordType);
  });
}
