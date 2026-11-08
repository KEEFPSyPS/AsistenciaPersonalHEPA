/**
 * Vista de login de administración y CONFIGURACIÓN DEL DISPOSITIVO.
 *
 * Hay dos formularios:
 *   1. Configurar dispositivo (cuenta de kiosco, una sola vez con internet).
 *   2. Acceso administrador (correo y contraseña de staff).
 *
 * La contraseña NUNCA se guarda: solo queda la sesión que Firebase gestiona.
 */
import { authErrorMessage, configureDevice, loginAdmin, unconfigureDevice } from '../auth.js';
import { byId, setHidden, setText } from '../utils/dom.js';
import { showToast } from '../ui/toast.js';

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

/** Conecta los dos formularios de la pantalla de acceso. */
export function initLogin({ onSuccess, onCancel, onDeviceConfigured }) {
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
      await unconfigureDevice();
      showToast('Dispositivo desvinculado', 'info');
      onDeviceConfigured?.();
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
