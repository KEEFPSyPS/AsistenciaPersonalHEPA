/* eslint-disable no-unsanitized/property --
 * Las tarjetas de personal se pintan con `innerHTML`; nombre, código, cargo e
 * iniciales pasan por `escapeHtml`/`avatarMarkup`. Cubierto por
 * `tests/xss-superficies.test.js`.
 */
/**
 * Gestión de personas (panel de administración): alta, edición, baja y QR.
 */
import { CODE_RULES, MESSAGES } from '../config.js';
import { state, personById } from '../state.js';
import { byId, setHidden, setText } from '../utils/dom.js';
import { isValidCode, normalizeCode } from '../utils/id.js';
import { createPerson, deletePerson, updatePerson } from '../repository.js';
import { showToast } from '../ui/toast.js';
import { closeModal, openModal } from '../ui/modals.js';
import { emptyStateMarkup, personCardMarkup } from '../ui/render.js';
import { confirmAction } from '../ui/confirm.js';
import { audit, changedFieldNames } from '../utils/audit.js';
import { pendingCount } from '../offline/ledger.js';
import { ensureClockReady } from '../offline/clockGuard.js';

/** Pinta la rejilla de personas. */
export function renderPeople() {
  const container = byId('people-container');
  if (!container) return;
  if (state.people.length === 0) {
    container.innerHTML = emptyStateMarkup('users', 'No hay personas registradas.');
    return;
  }
  const sorted = [...state.people].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  container.innerHTML = sorted.map(personCardMarkup).join('');
}

/**
 * Activa o desactiva a una persona desde la tarjeta.
 * `id` es el código normalizado (id del documento en Firestore).
 */
async function togglePersonActive(personId, active) {
  const person = personById(personId);
  if (!person) return;

  // Si se desactiva a alguien con checks sin sincronizar, se avisa: esos
  // checks se sincronizarán igual (la regla no exige `active`), pero con la
  // persona inactiva el kiosco ya no aceptará nuevos registros.
  if (!active) {
    const pendientes = pendingCount();
    const aceptado = await confirmAction({
      title: 'Desactivar persona',
      message: `¿Desactivar a ${person.name} (${person.code})? `
        + 'Dejará de poder registrar asistencia en el kiosco y el índice se actualizará. '
        + 'Su historial y sus permisos se conservan.'
        + (pendientes > 0
          ? ' Atención: hay checks pendientes de sincronizar en este dispositivo; se enviarán igualmente.'
          : ''),
      acceptLabel: 'Desactivar',
    });
    if (!aceptado) {
      // Se revierte el interruptor visualmente.
      const input = document.querySelector(`[data-action="toggle-active"][data-id="${personId}"]`);
      if (input) input.checked = true;
      return;
    }
  }

  try {
    await updatePerson(person.id, {
      code: person.code,
      name: person.name,
      role: person.role,
      active,
      photoUrl: person.photoUrl,
    });
    await audit('employee.status', `employees/${person.code}`, ['active']);
    showToast(active ? 'Persona activada' : 'Persona desactivada', 'success');
  } catch {
    showToast('No se pudo cambiar el estado. Revisa tu conexión.', 'error');
  }
}

/** Abre el modal en modo alta. */
export function openNewPerson() {
  state.editingPersonId = null;
  setText('modal-person-title', 'Nueva persona');
  setText('person-submit', 'Guardar y generar QR');
  byId('person-form')?.reset();
  if (byId('person-active')) byId('person-active').checked = true;
  // En el alta el código se puede escribir.
  setCodeLocked(false);
  openModal('modal-person');
  byId('person-code')?.focus();
}

/**
 * Bloquea o desbloquea el campo del código (A-007).
 *
 * El código es el id del documento y el contenido del QR: cambiarlo dejaría
 * huérfanas las asistencias, los permisos y las incapacidades de la persona
 * anterior. Al editar queda de solo lectura; para asignar otro código se crea
 * una persona nueva y se desactiva la anterior.
 *
 * @param {boolean} locked
 */
export function setCodeLocked(locked) {
  const input = byId('person-code');
  if (!input) return;
  input.readOnly = locked;
  input.setAttribute('aria-readonly', String(locked));
  if (locked) input.setAttribute('aria-describedby', 'person-code-help person-code-locked person-code-error');
  else input.setAttribute('aria-describedby', 'person-code-help person-code-error');
  setHidden('person-code-locked', !locked);
  setHidden('person-code-help', locked);
}

/** Abre el modal en modo edición. */
export function openEditPerson(personId) {
  const person = personById(personId);
  if (!person) return;
  state.editingPersonId = personId;
  setText('modal-person-title', 'Editar persona');
  setText('person-submit', 'Actualizar datos');
  if (byId('person-code')) byId('person-code').value = person.code;
  if (byId('person-name')) byId('person-name').value = person.name;
  if (byId('person-role')) byId('person-role').value = person.role;
  if (byId('person-active')) byId('person-active').checked = person.active !== false;
  // A-007: el código queda bloqueado al editar.
  setCodeLocked(true);
  openModal('modal-person');
}

/** Muestra un error junto al campo y lo vincula con aria-describedby. */
function showFieldError(fieldId, message) {
  const field = byId(fieldId);
  const error = byId(`${fieldId}-error`);
  if (error) {
    setText(error, message);
    setHidden(error, false);
  }
  field?.setAttribute('aria-invalid', 'true');
}

/** Limpia el error de un campo. */
function clearFieldError(fieldId) {
  const field = byId(fieldId);
  const error = byId(`${fieldId}-error`);
  if (error) {
    setText(error, '');
    setHidden(error, true);
  }
  field?.removeAttribute('aria-invalid');
}

/** Limpia todos los errores del formulario de persona. */
function clearPersonErrors() {
  ['person-code', 'person-name', 'person-role'].forEach(clearFieldError);
}

/** Valida el formulario de persona. */
function validatePersonForm() {
  clearPersonErrors();
  const edited = personById(state.editingPersonId);
  // A-007: al editar, el código NO se toma del formulario: se usa el de la
  // persona. Así ni un cambio por consola ni un campo manipulado puede mover
  // el id del documento.
  const code = edited ? edited.code : normalizeCode(byId('person-code')?.value ?? '');
  const name = byId('person-name')?.value?.trim() ?? '';
  const role = byId('person-role')?.value?.trim() ?? '';

  if (!code) {
    showFieldError('person-code', 'Escribe el código personal.');
    byId('person-code')?.focus();
    return null;
  }
  if (!isValidCode(code)) {
    showFieldError('person-code', CODE_RULES.patternHint);
    byId('person-code')?.focus();
    return null;
  }
  if (!edited) {
    const duplicated = state.people.some((person) => person.code === code);
    if (duplicated) {
      showFieldError('person-code', MESSAGES.duplicateCode);
      byId('person-code')?.focus();
      return null;
    }
  }
  if (!name) {
    showFieldError('person-name', 'Escribe el nombre completo.');
    byId('person-name')?.focus();
    return null;
  }
  if (!role) {
    showFieldError('person-role', 'Escribe el cargo.');
    byId('person-role')?.focus();
    return null;
  }
  return { code, name, role, active: byId('person-active')?.checked !== false };
}

/** Guarda (alta o edición) la persona del formulario. */
async function savePerson() {
  // 1.0.1: con la hora del dispositivo desfasada no se escribe nada.
  const reloj = await ensureClockReady();
  if (reloj.blocked) {
    showToast(reloj.message, 'error');
    return;
  }
  const data = validatePersonForm();
  if (!data) return;
  const submit = byId('person-submit');
  submit?.setAttribute('aria-busy', 'true');
  try {
    if (state.editingPersonId) {
      const before = personById(state.editingPersonId);
      await updatePerson(state.editingPersonId, data);
      await audit('employee.update', `employees/${data.code}`, changedFieldNames(before ?? {}, data));
      showToast('Persona actualizada', 'success');
      closeModal('modal-person');
    } else {
      await createPerson(data);
      await audit('employee.create', `employees/${data.code}`, ['code', 'name', 'role', 'active']);
      showToast('Persona guardada', 'success');
      closeModal('modal-person');
      // El QR se muestra después del alta, con el código capturado.
      showPersonQr(data.code, data.name);
      return;
    }
  } catch {
    showToast('No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.', 'error');
  } finally {
    submit?.removeAttribute('aria-busy');
  }
}

/** Muestra el código QR de una persona. */
export async function showPersonQr(code, name) {
  setText('qr-person-name', name);
  setText('qr-person-code', code);
  const host = byId('qr-canvas');
  if (host) host.innerHTML = '';
  try {
    const { default: QRCode } = await import('qrcode');
    const canvas = document.createElement('canvas');
    await QRCode.toCanvas(canvas, code, { width: 220, margin: 1, color: { dark: '#0a1628', light: '#ffffff' } });
    host?.appendChild(canvas);
  } catch {
    showToast('No se pudo generar el código QR.', 'error');
  }
  openModal('modal-qr');
}

/**
 * Elimina una persona con CONFIRMACIÓN FUERTE.
 *
 * Advertencia explícita: los checks pendientes de esa persona se rechazarán
 * al sincronizarse (la regla exige que la persona exista) y el historial de
 * asistencias queda sin su ficha. Para el uso diario existe "Desactivar".
 */
async function removePerson(personId) {
  const person = personById(personId);
  if (!person) return;
  const accepted = await confirmAction({
    title: 'Eliminar definitivamente',
    message: `Vas a ELIMINAR a ${person.name} (${person.code}). `
      + 'Sus checks pendientes de sincronizar serán RECHAZADOS al reconectar '
      + '(la regla exige que la persona exista) y su historial de asistencias '
      + 'quedará sin ficha. Si solo deja de trabajar aquí, usa "Desactivar". '
      + 'Esta acción no se puede deshacer.',
    acceptLabel: 'Eliminar definitivamente',
  });
  if (!accepted) return;
  try {
    await deletePerson(personId);
    await audit('employee.delete', `employees/${person.code}`, ['code', 'name', 'role']);
    showToast('Persona eliminada', 'success');
  } catch {
    showToast('No se pudo eliminar. Revisa tu conexión e inténtalo de nuevo.', 'error');
  }
}

/** Conecta los eventos del panel de personas. */
export function initPeople() {
  byId('person-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    await savePerson();
  });

  byId('panel-people')?.addEventListener('click', async (event) => {
    const button = event.target.closest?.('[data-action]');
    if (!button) return;
    const { action, id } = button.dataset;
    if (action === 'add-person') openNewPerson();
    if (action === 'edit-person') openEditPerson(id);
    if (action === 'delete-person') await removePerson(id);
    if (action === 'show-qr') {
      const person = personById(id);
      if (person) await showPersonQr(person.code, person.name);
    }
  });

  byId('panel-people')?.addEventListener('change', async (event) => {
    const input = event.target.closest?.('[data-action="toggle-active"]');
    if (!input) return;
    await togglePersonActive(input.dataset.id, input.checked);
  });
}
