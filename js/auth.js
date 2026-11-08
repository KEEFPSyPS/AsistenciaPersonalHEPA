/**
 * Autenticación: un único flujo para toda la aplicación.
 *
 * - El kiosco usa una sesión anónima permanente en el dispositivo.
 * - El panel de administración usa correo y contraseña.
 * - Al cerrar la sesión del administrador el dispositivo vuelve a la sesión
 *   anónima del kiosco para que el registro siga funcionando.
 *
 * El SDK de Authentication se carga con el resto de Firebase mediante
 * `getFirebase()`, por lo que esta capa es asíncrona desde el arranque.
 */
import { getFirebase } from './firebase.js';
import { MESSAGES } from './config.js';

let currentUser = null;
let currentRole = null;
const listeners = new Set();

/** Traduce los errores de Authentication a mensajes claros en español. */
export function authErrorMessage(error) {
  switch (error?.code ?? '') {
    case 'auth/invalid-email':
      return 'El correo no tiene un formato válido.';
    case 'auth/missing-password':
      return 'Escribe la contraseña.';
    case 'auth/user-disabled':
      return 'Este usuario está deshabilitado.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Correo o contraseña incorrectos.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.';
    case 'auth/network-request-failed':
      return 'Sin conexión a internet. Revisa tu red e inténtalo de nuevo.';
    case 'auth/operation-not-allowed':
      return 'El inicio de sesión anónimo no está habilitado en Firebase.';
    default:
      return MESSAGES.genericError;
  }
}

/** Usuario autenticado actual. */
export function getCurrentUser() {
  return currentUser;
}

/** Rol efectivo del usuario. */
export function getCurrentRole() {
  return currentRole;
}

/** Indica si hay una sesión de administrador activa. */
export function isAdmin() {
  return Boolean(currentUser) && !currentUser.isAnonymous && currentRole !== 'kiosco';
}

/**
 * Registra una función interesada en los cambios de sesión.
 * Se ejecuta de inmediato con el estado actual.
 */
export function onSessionChange(listener) {
  listeners.add(listener);
  listener({ user: currentUser, role: currentRole });
  return () => listeners.delete(listener);
}

function notify() {
  const snapshot = { user: currentUser, role: currentRole };
  listeners.forEach((listener) => listener(snapshot));
}

/** Inicia el flujo de autenticación y mantiene el kiosco con sesión activa. */
export async function initAuth() {
  const [{ auth }, authModule] = await Promise.all([
    getFirebase(),
    import('firebase/auth'),
  ]);

  authModule.onAuthStateChanged(auth, async (user) => {
    currentUser = user;
    if (user) {
      currentRole = user.isAnonymous ? 'kiosco' : 'admin';
      try {
        const token = await user.getIdTokenResult();
        const claimRole = token?.claims?.role;
        if (typeof claimRole === 'string' && claimRole) currentRole = claimRole;
      } catch {
        // Sin claims disponibles se mantiene el rol deducido.
      }
      notify();
      return;
    }
    currentRole = null;
    notify();
    // Se reintenta la sesión anónima del kiosco sin romper la aplicación.
    try {
      await authModule.setPersistence(auth, authModule.browserLocalPersistence);
      await authModule.signInAnonymously(auth);
    } catch {
      // Sin sesión anónima el kiosco sigue visible; el fallo se informará al
      // intentar validar un código.
    }
  });
}

/** Inicia sesión como administrador. */
export async function loginAdmin(email, password) {
  const [{ auth }, authModule] = await Promise.all([
    getFirebase(),
    import('firebase/auth'),
  ]);
  await authModule.setPersistence(auth, authModule.browserSessionPersistence);
  const credential = await authModule.signInWithEmailAndPassword(auth, email, password);
  return credential.user;
}

/** Cierra la sesión del administrador y restaura la sesión anónima del kiosco. */
export async function logoutAdmin() {
  const [{ auth }, authModule] = await Promise.all([
    getFirebase(),
    import('firebase/auth'),
  ]);
  await authModule.setPersistence(auth, authModule.browserLocalPersistence);
  await authModule.signOut(auth);
  await authModule.signInAnonymously(auth);
}
