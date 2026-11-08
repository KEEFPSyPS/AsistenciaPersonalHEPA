/**
 * Vista de login de administración.
 * Un único flujo de autenticación (sin tokens mágicos ni accesos ocultos).
 */
import { authErrorMessage, loginAdmin } from '../auth.js';
import { byId, setHidden, setText } from '../utils/dom.js';
import { showToast } from '../ui/toast.js';

/** Muestra el error de acceso junto al formulario (accesible). */
function showLoginError(message) {
  const host = byId('login-error');
  if (!host) {
    showToast(message, 'error');
    return;
  }
  setText(host, message);
  setHidden(host, false);
  byId('login-email')?.setAttribute('aria-invalid', 'true');
  byId('login-password')?.setAttribute('aria-invalid', 'true');
}

/** Limpia el error de acceso. */
function clearLoginError() {
  const host = byId('login-error');
  if (host) {
    setText(host, '');
    setHidden(host, true);
  }
  byId('login-email')?.removeAttribute('aria-invalid');
  byId('login-password')?.removeAttribute('aria-invalid');
}

/** Conecta el formulario de login. */
export function initLogin({ onSuccess, onCancel }) {
  byId('login-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = byId('login-email')?.value?.trim() ?? '';
    const password = byId('login-password')?.value ?? '';
    if (!email || !password) {
      showToast('Ingresa correo y contraseña.', 'error');
      return;
    }

    const submit = byId('login-submit');
    submit?.setAttribute('aria-busy', 'true');
    if (submit) submit.disabled = true;

    try {
      const user = await loginAdmin(email, password);
      byId('login-password').value = '';
      clearLoginError();
      showToast('Sesión iniciada', 'success');
      onSuccess?.(user);
    } catch (error) {
      showLoginError(authErrorMessage(error));
    } finally {
      submit?.removeAttribute('aria-busy');
      if (submit) submit.disabled = false;
    }
  });

  byId('view-login')?.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-action="go-kiosco"]');
    if (!button) return;
    if (byId('login-password')) byId('login-password').value = '';
    onCancel?.();
  });
}

/** Refresca el correo del usuario en el encabezado del panel. */
export function renderAdminUser(user) {
  setText('admin-user', user?.email ?? '—');
}
