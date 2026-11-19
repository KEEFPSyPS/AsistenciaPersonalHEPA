/**
 * Inicialización de Firebase con DOS instancias independientes.
 *
 *   app "kiosk"  → sesión persistente del dispositivo, caché persistente
 *                  (IndexedDB, multi-pestaña). Funciona sin conexión.
 *   app "admin"  → sesión de administración SEPARADA, caché en memoria
 *                  (no deja datos en disco). Al cerrar sesión se termina la
 *                  instancia y se descartan los datos de administración.
 *
 * Así, iniciar sesión como administrador en la tablet del kiosco NO pisa la
 * sesión del dispositivo: son dos contextos de Authentication y dos clientes
 * de Firestore distintos.
 *
 * La configuración se toma de variables `VITE_FIREBASE_*`. Es pública por
 * diseño; la seguridad real vive en las reglas de Firestore y en App Check.
 */
/**
 * Inicialización del SDK de Firebase (dos instancias independientes).
 *
 * IMPORTANTE: este módulo importa el SDK de Firestore, así que NO debe
 * importarse de forma estática desde `main.js`. La configuración y su
 * validación viven en `config.js` (sin SDK) para que el primer render del
 * kiosco no espere a descargar ~440 KB.
 */
import {
  APP_NAMES,
  APP_CHECK_MODE,
  EXPECTED_PROJECT_ID,
  PROD_FIREBASE_CONFIG,
  USE_EMULATORS,
  RECAPTCHA_SITE_KEY,
} from './config.js';

/** Host de los emuladores. */
const EMULATOR_HOST = '127.0.0.1';

/**
 * Configuración efectiva de Firebase según el modo de la build.
 *
 * `__USE_EMULATORS__` y `__EMULATOR_PROJECT__` son constantes de build, así que
 * el minificador elimina la rama no usada: el bundle de producción NO contiene
 * el projectId ni las credenciales del modo de pruebas.
 */
export const firebaseConfig = __USE_EMULATORS__
  ? {
    apiKey: 'demo-api-key',
    authDomain: `${__EMULATOR_PROJECT__}.firebaseapp.com`,
    projectId: __EMULATOR_PROJECT__,
    storageBucket: `${__EMULATOR_PROJECT__}.appspot.com`,
    messagingSenderId: '000000000000',
    appId: '1:000000000000:web:0000000000000000000000',
  }
  : PROD_FIREBASE_CONFIG;

export { EXPECTED_PROJECT_ID, USE_EMULATORS };

let kioskServices = null;
let adminServices = null;
let appCheckConfigured = false;

/**
 * Configura App Check una sola vez. Sin clave de reCAPTCHA no hace nada
 * (integración preparada y NO bloqueante).
 */
async function ensureAppCheck(app) {
  if (!RECAPTCHA_SITE_KEY || USE_EMULATORS || appCheckConfigured) return;
  try {
    const appCheckModule = await import('firebase/app-check');
    const appCheck = appCheckModule.initializeAppCheck(app, {
      provider: new appCheckModule.ReCaptchaV3Provider(RECAPTCHA_SITE_KEY),
      isTokenAutoRefreshEnabled: true,
    });
    if (APP_CHECK_MODE === 'monitor') {
      // En monitor solo se pide el token para comprobar que funciona.
      await appCheckModule.getToken(appCheck, false).catch(() => {});
    }
    appCheckConfigured = true;
    console.info(`[AppCheck] inicializado en modo ${APP_CHECK_MODE}`);
  } catch (error) {
    // Es una capa adicional: nunca debe romper la aplicación.
    console.warn('[AppCheck] No se pudo inicializar:', error?.message ?? error);
  }
}


/**
 * Servicios de la app "kiosk" (caché persistente, sesión del dispositivo).
 *
 * Se usa `initializeAuth` con las dependencias mínimas (persistencia local e
 * IndexedDB) para que el SDK NO cargue el iframe de autenticación de Google
 * (`apis.google.com` + `__/auth/iframe.js`, ~134 KB) en el arranque del
 * kiosco: solo se usa correo y contraseña. Eso mejora el LCP de la tablet y
 * elimina una dependencia externa de la CSP.
 *
 * @returns {Promise<{app: object, auth: object, db: object}>}
 */
export function getKioskFirebase() {
  if (!kioskServices) {
    kioskServices = (async () => {
      const [appModule, authModule, firestoreModule] = await Promise.all([
        import('firebase/app'),
        import('firebase/auth'),
        import('firebase/firestore'),
      ]);
      const app = appModule.getApps().some((item) => item.name === APP_NAMES.KIOSK)
        ? appModule.getApp(APP_NAMES.KIOSK)
        : appModule.initializeApp(firebaseConfig, APP_NAMES.KIOSK);

      let auth;
      if (USE_EMULATORS) {
        // Con emuladores se usa getAuth (el iframe no se descarga en local).
        auth = authModule.getAuth(app);
        authModule.connectAuthEmulator(auth, `http://${EMULATOR_HOST}:9099`, { disableWarnings: true });
      } else {
        try {
          auth = authModule.initializeAuth(app, {
            persistence: authModule.browserLocalPersistence,
          });
        } catch {
          // Ya inicializada (recarga de módulo): se reutiliza la instancia.
          auth = authModule.getAuth(app);
        }
      }

      // Caché persistente: el kiosco sigue registrando sin conexión.
      const db = firestoreModule.initializeFirestore(app, {
        localCache: firestoreModule.persistentLocalCache({
          tabManager: firestoreModule.persistentMultipleTabManager(),
        }),
      });
      if (USE_EMULATORS) {
        firestoreModule.connectFirestoreEmulator(db, EMULATOR_HOST, 8080);
      }
      await ensureAppCheck(app);
      return { app, auth, db };
    })();
  }
  return kioskServices;
}

/**
 * Servicios de la app "admin" (caché en memoria, sesión independiente).
 *
 * No se inicializa al arrancar: se crea la primera vez que se abre la pantalla
 * de acceso. Así el kiosco no descarga ni evalúa el SDK de administración y el
 * arranque de la tablet es más rápido (menos LCP y menos memoria).
 *
 * @returns {Promise<{app: object, auth: object, db: object}>}
 */
export function getAdminFirebase() {
  if (!adminServices) {
    adminServices = (async () => {
      const [appModule, authModule, firestoreModule] = await Promise.all([
        import('firebase/app'),
        import('firebase/auth'),
        import('firebase/firestore'),
      ]);
      const app = appModule.getApps().some((item) => item.name === APP_NAMES.ADMIN)
        ? appModule.getApp(APP_NAMES.ADMIN)
        : appModule.initializeApp(firebaseConfig, APP_NAMES.ADMIN);
      const auth = authModule.getAuth(app);
      // Caché en memoria: la administración no deja datos en el disco.
      const db = firestoreModule.initializeFirestore(app, {
        localCache: firestoreModule.memoryLocalCache(),
      });
      if (USE_EMULATORS) {
        authModule.connectAuthEmulator(auth, `http://${EMULATOR_HOST}:9099`, { disableWarnings: true });
        firestoreModule.connectFirestoreEmulator(db, EMULATOR_HOST, 8080);
      }
      await ensureAppCheck(app);
      return { app, auth, db };
    })();
  }
  return adminServices;
}

/**
 * Termina Firestore y elimina la app "admin": no queda nada en memoria ni en
 * disco al cerrar sesión. También borra los datos locales de administración.
 */
export async function disposeAdminFirebase() {
  if (!adminServices) return;
  try {
    const [{ db, app }, firestoreModule, appModule] = await Promise.all([
      adminServices,
      import('firebase/firestore'),
      import('firebase/app'),
    ]);
    await firestoreModule.terminate(db).catch(() => {});
    await appModule.deleteApp(app).catch(() => {});
  } catch {
    // Si falla el cierre, se descarta la instancia igualmente.
  }
  adminServices = null;
  appCheckConfigured = false;
  clearAdminLocalData();
}

/** Borra del dispositivo cualquier dato dejado por la administración. */
export function clearAdminLocalData() {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith('hepaAdmin.'))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // Sin acceso al almacenamiento: nada que borrar.
  }
}

/**
 * Termina la caché persistente del kiosco (A-008).
 *
 * Se usa SOLO al desvincular el dispositivo: hay que cerrar Firestore antes de
 * borrar su IndexedDB, porque con la caché abierta el navegador podría volver
 * a escribir en ella después de la limpieza. La siguiente petición recrea la
 * app y la caché desde cero.
 */
export async function terminateKioskFirebase() {
  if (!kioskServices) return;
  try {
    const [{ db }, firestoreModule] = await Promise.all([
      kioskServices,
      import('firebase/firestore'),
    ]);
    await firestoreModule.terminate(db);
  } catch {
    // Si ya estaba terminada, la limpieza de IndexedDB sigue su curso.
  }
  kioskServices = null;
}

/* ------------------------------ Conectividad ------------------------------ */

/**
 * Sesión de Authentication que debe usarse para medir la hora del servidor.
 *
 * `getIdTokenResult(true)` devuelve el `issuedAtTime` del SERVIDOR de Google.
 * Se prefiere la sesión del panel (admin) si existe; si no, la del kiosco (la
 * tablet está configurada con su cuenta). Ambas son de Firebase Auth y la
 * medición NO escribe nada ni necesita permisos de Firestore.
 *
 * @returns {Promise<object|null>} instancia de `Auth` o `null` si no hay sesión
 */
export async function getAuthForClock() {
  try {
    if (adminServices) {
      const { auth } = await adminServices;
      if (auth?.currentUser) return auth;
    }
    if (kioskServices) {
      const { auth } = await kioskServices;
      if (auth?.currentUser) return auth;
    }
  } catch {
    // Instancia no disponible: se devuelve `null` y el medidor usa el respaldo.
  }
  return null;
}

/** Estado de conexión actual según el navegador. */
export function isOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

/**
 * Suscribe un manejador a los cambios de conectividad.
 * @param {(online: boolean) => void} handler
 */
export function onConnectivityChange(handler) {
  const update = () => handler(isOnline());
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  return () => {
    window.removeEventListener('online', update);
    window.removeEventListener('offline', update);
  };
}
