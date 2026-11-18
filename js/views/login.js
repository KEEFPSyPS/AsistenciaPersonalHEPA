/**
 * Vista de login de administración y CONFIGURACIÓN DEL DISPOSITIVO.
 *
 * Hay dos formularios:
 *   1. Configurar dispositivo (cuenta de kiosco, una sola vez con internet).
 *   2. Acceso administrador (correo y contraseña de staff).
 *
 * La contraseña NUNCA se guarda: solo queda la sesión que Firebase gestiona.
 */
import { authErrorMessage, configureDevice, loginAdmin, unlinkDevice } from '../auth.js';
import { MESSAGES } from '../config.js';
import { byId, setHidden, setText } from '../utils/dom.js';
import { showToast } from '../ui/toast.js';
import { confirmAction } from '../ui/confirm.js';

/** Muestra el error de un formulario de acceso (accesible). */
function showFormError(errorId, message, fieldIds = []) {
  const host = byId(errorId);
  if (!host) {
    showToast(message, 'error');
    return;
  }
  setText(host, message);
  setHidden(host, false);
  fieldIds.forEach((id) => byId(id)?.setAttribute('aria-invalid', 'true'));
}

/** Limpia el error de un formulario. */
function clearFormError(errorId, fieldIds = []) {
  const host = byId(errorId);
  if (host) {
    setText(host, '');
    setHidden(host, true);
  }
  fieldIds.forEach((id) => byId(id)?.removeAttribute('aria-invalid'));
}

/**
 * Conecta los dos formularios de la pantalla de acceso.
 *
 * @param {object} [options]
 * @param {(user: object) => void} [options.onSuccess] sesión de admin iniciada
 * @param {() => void} [options.onCancel] «Volver al kiosco»
 * @param {() => void} [options.onDeviceConfigured] dispositivo configurado
 * @param {() => Promise<any>} [options.onUnlink] desvinculación robusta
 *   (`unlinkDeviceFromPanel` en main.js); si no se pasa, se usa `unlinkDevice`
 */
export function initLogin({ onSuccess, onCancel, onDeviceConfigured, onUnlink } = {}) {
  /* -------------------- Configuración del dispositivo -------------------- */
  byId('device-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = byId('device-email')?.value?.trim() ?? '';
    const password = byId('device-password')?.value ?? '';
    if (!email || !password) {
      showFormError('device-error', 'Ingresa el correo y la contraseña del dispositivo.', ['device-email', 'device-password']);
      return;
    }
    const submit = byId('device-submit');
    submit?.setAttribute('aria-busy', 'true');
    if (submit) submit.disabled = true;
    try {
      await configureDevice(email, password);
      byId('device-password').value = '';
      clearFormError('device-error', ['device-email', 'device-password']);
      showToast('Dispositivo configurado', 'success');
      onDeviceConfigured?.();
    } catch (error) {
      showFormError('device-error', authErrorMessage(error), ['device-email', 'device-password']);
    } finally {
      submit?.removeAttribute('aria-busy');
      if (submit) submit.disabled = false;
    }
  });

  /* -------------------------- Acceso administrador -------------------------- */
  byId('login-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = byId('login-email')?.value?.trim() ?? '';
    const password = byId('login-password')?.value ?? '';
    if (!email || !password) {
      showFormError('login-error', 'Ingresa correo y contraseña.', ['login-email', 'login-password']);
      return;
    }

    const submit = byId('login-submit');
    submit?.setAttribute('aria-busy', 'true');
    if (submit) submit.disabled = true;

    try {
      const user = await loginAdmin(email, password);
      byId('login-password').value = '';
      clearFormError('login-error', ['login-email', 'login-password']);
      showToast('Sesión iniciada', 'success');
      onSuccess?.(user);
    } catch (error) {
      showFormError('login-error', authErrorMessage(error), ['login-email', 'login-password']);
    } finally {
      submit?.removeAttribute('aria-busy');
      if (submit) submit.disabled = false;
    }
  });

  /* ---------------------- Volver al kiosco / cerrar sesión ---------------------- */
  byId('view-login')?.addEventListener('click', async (event) => {
    if (event.target.closest?.('[data-action="go-kiosco"]')) {
      if (byId('login-password')) byId('login-password').value = '';
      if (byId('device-password')) byId('device-password').value = '';
      onCancel?.();
      return;
    }
    if (event.target.closest?.('[data-action="unconfigure-device"]')) {
      // A-008 / A-042: desvincular BORRA todo lo local del dispositivo.
      const accepted = await confirmAction({
        title: 'Desvincular dispositivo',
        message: 'Se cerrará la sesión de este dispositivo y se borrarán TODOS sus datos locales '
          + '(el índice del personal, los envíos pendientes, la caché de Firestore y la sesión). '
          + 'Para volver a usarlo habrá que configurarlo otra vez con internet y la cuenta del kiosco. '
          + 'Hazlo solo si la tablet cambia de sucursal o se ha perdido.',
        acceptLabel: 'Desvincular y borrar',
      });
      if (!accepted) return;
      const button = event.target.closest('[data-action="unconfigure-device"]');
      button?.setAttribute('aria-busy', 'true');
      try {
        // `onUnlink` cierra el panel y la sesión del admin, cancela listeners y
        // pase lo que pase deja el kiosco visible (main.js). Sin él se usa la
        // desvinculación directa (por ejemplo en una prueba aislada).
        await (onUnlink ? onUnlink() : unlinkDevice());
        showToast(MESSAGES.deviceUnlinked, 'info');
        onDeviceConfigured?.();
      } catch {
        showToast('No se pudo desvincular por completo. Cierra la app y vuelve a intentarlo.', 'error');
      } finally {
        button?.removeAttribute('aria-busy');
      }
    }
  });
}

/** Refresca el correo del usuario en el encabezado del panel. */
export function renderAdminUser(user) {
  setText('admin-user', user?.email ?? '—');
}

/**
 * Muestra el formulario que corresponde: configurar el dispositivo si aún no
 * tiene cuenta, o el acceso de administrador si ya está configurado.
 */
export function renderLoginState({ configured }) {
  setHidden('device-form', configured);
  setHidden('device-configured', !configured);
  setHidden('login-form', !configured);
}
