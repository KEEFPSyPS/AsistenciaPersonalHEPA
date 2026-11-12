/**
 * Autenticación con DOS sesiones independientes.
 *
 *   Kiosco (app "kiosk")  → cuenta dedicada del dispositivo. Persistente:
 *                           la tablet abre la app ya autenticada, también sin
 *                           conexión. Nunca guarda la contraseña.
 *   Admin (app "admin")   → correo y contraseña. Sesión solo de pestaña y
 *                           separada del kiosco; al salir se destruye.
 *
 * Si la sesión del kiosco se pierde, la app queda en estado "dispositivo sin
 * configurar" y el registro manual no se habilita hasta configurarla.
 */
import { disposeAdminFirebase, getAdminFirebase, getKioskFirebase, terminateKioskFirebase } from './firebase.js';
import { MESSAGES, ROLES } from './config.js';

let kioskUser = null;
let adminUser = null;
let adminRole = null;
/** Evita registrar dos veces el listener de administración. */
let adminListening = false;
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
      return 'Ese método de inicio de sesión no está habilitado en Firebase.';
    case 'app/not-kiosk':
      return 'Esa cuenta no es de kiosco. Usa la cuenta del dispositivo.';
    case 'app/not-staff':
      return 'Esta cuenta no tiene permiso de administración.';
    default:
      return MESSAGES.genericError;
  }
}

/** Usuario autenticado del kiosco. */
export function getKioskUser() {
  return kioskUser;
}

/** Usuario autenticado de administración. */
export function getAdminUser() {
  return adminUser;
}

/** Rol del usuario de administración (null si no hay sesión). */
export function getAdminRole() {
  return adminRole;
}

/** ¿El dispositivo está configurado (tiene sesión de kiosco)? */
export function isDeviceConfigured() {
  return Boolean(kioskUser);
}

/** ¿Hay sesión de administración con un rol válido? */
export function hasAdminSession() {
  return Boolean(adminUser) && (adminRole === ROLES.ADMIN || adminRole === ROLES.SUPERVISOR);
}

/** ¿El usuario de administración es admin? */
export function isAdmin() {
  return Boolean(adminUser) && adminRole === ROLES.ADMIN;
}

/** ¿El usuario de administración es supervisor? */
export function isSupervisor() {
  return Boolean(adminUser) && adminRole === ROLES.SUPERVISOR;
}

/** Notifica a los interesados el estado de ambas sesiones. */
function notify() {
  const snapshot = {
    kioskUser,
    adminUser,
    adminRole,
    configured: isDeviceConfigured(),
    canAdmin: hasAdminSession(),
    isAdmin: isAdmin(),
    isSupervisor: isSupervisor(),
  };
  listeners.forEach((listener) => listener(snapshot));
}

/** Suscribe una función a los cambios de sesión (se llama de inmediato). */
export function onSessionChange(listener) {
  listeners.add(listener);
  notify();
  return () => listeners.delete(listener);
}

/**
 * Inicia la sesión del KIOSCO al arrancar.
 *
 * La sesión de administración NO se inicializa aquí: se crea al abrir la
 * pantalla de acceso (ver `initAdminSession`). Así el arranque del kiosco no
 * descarga el SDK de administración.
 */
export async function initAuth() {
  const [{ auth: kioskAuth }, authModule] = await Promise.all([
    getKioskFirebase(),
    import('firebase/auth'),
  ]);

  authModule.onAuthStateChanged(kioskAuth, (user) => {
    kioskUser = user;
    notify();
  });
}

/**
 * Inicia la escucha de la sesión de administración.
 * Se llama solo cuando el usuario abre la pantalla de acceso.
 */
export async function initAdminSession() {
  if (adminListening) return;
  adminListening = true;
  const [{ auth: adminAuth }, authModule] = await Promise.all([
    getAdminFirebase(),
    import('firebase/auth'),
  ]);
  authModule.onAuthStateChanged(adminAuth, async (user) => {
    adminUser = user;
    adminRole = user ? await readRole(user) : null;
    notify();
  });
}

/**
 * Configura el dispositivo iniciando sesión con la cuenta de kiosco.
 * Se hace UNA vez con internet; después la sesión queda guardada y no se
 * vuelve a pedir la contraseña.
 */
export async function configureDevice(email, password) {
  const [{ auth }, authModule] = await Promise.all([
    getKioskFirebase(),
    import('firebase/auth'),
  ]);
  await authModule.setPersistence(auth, authModule.browserLocalPersistence);
  const credential = await authModule.signInWithEmailAndPassword(auth, email, password);
  const role = await readRole(credential.user);
  if (role !== ROLES.KIOSCO) {
    // Si la cuenta no es de kiosco se revierte, para no dejar una sesión de
    // administración persistida en la tablet.
    await authModule.signOut(auth);
    throw Object.assign(new Error('La cuenta no tiene rol de kiosco.'), { code: 'app/not-kiosk' });
  }
  return credential.user;
}

/** Cierra la sesión del dispositivo (queda "sin configurar"). */
export async function unconfigureDevice() {
  const [{ auth }, authModule] = await Promise.all([
    getKioskFirebase(),
    import('firebase/auth'),
  ]);
  await authModule.signOut(auth);
}

/**
 * Desvincula el dispositivo y BORRA TODO lo local (A-008 / A-042).
 *
 * Orden deliberado:
 *  1. `signOut` de la sesión de kiosco (no queda un token utilizable).
 *  2. La caché persistente de Firestore se termina ANTES de borrar su
 *     IndexedDB: si siguiera abierta, el navegador podría volver a escribirla.
 *  3. Se borran claves `hepa.*`, `hepaAdmin.*`, `firebase:*`, las bases de
 *     IndexedDB de Firebase y las cachés `firebase-*`.
 *
 * La sesión de administración (si la hubiera) se cierra primero, para que el
 * panel no quede abierto sobre un dispositivo sin datos.
 *
 * @returns {Promise<{keys: string[], databases: string[], caches: string[]}>}
 */
export async function unlinkDevice() {
  if (adminUser) {
    await logoutAdmin().catch(() => {});
  }
  await unconfigureDevice().catch(() => {});
  await terminateKioskFirebase();
  const { purgeDeviceData } = await import('./offline/deviceReset.js');
  kioskUser = null;
  notify();
  return purgeDeviceData();
}

/** Inicia sesión como administrador (independiente del kiosco). */
export async function loginAdmin(email, password) {
  const [{ auth }, authModule] = await Promise.all([
    getAdminFirebase(),
    import('firebase/auth'),
  ]);
  await authModule.setPersistence(auth, authModule.browserSessionPersistence);
  const credential = await authModule.signInWithEmailAndPassword(auth, email, password);
  const role = await readRole(credential.user);
  if (role !== ROLES.ADMIN && role !== ROLES.SUPERVISOR) {
    await authModule.signOut(auth);
    throw Object.assign(
      new Error('Esta cuenta no tiene permiso de administración.'),
      { code: 'app/not-staff' },
    );
  }
  adminUser = credential.user;
  adminRole = role;
  notify();
  return credential.user;
}

/** Cierra la sesión de administración y destruye su instancia de Firebase. */
export async function logoutAdmin() {
  try {
    const [{ auth }, authModule] = await Promise.all([
      getAdminFirebase(),
      import('firebase/auth'),
    ]);
    await authModule.signOut(auth);
  } catch {
    // Si Firestore ya estaba terminado, se sigue con la limpieza.
  }
  adminUser = null;
  adminRole = null;
  await disposeAdminFirebase();
  notify();
}


/** Extrae el rol de los custom claims del token. */
async function readRole(user) {
  try {
    const token = await user.getIdTokenResult();
    const claim = token?.claims?.role;
    return typeof claim === 'string' ? claim : null;
  } catch {
    return null;
  }
}
