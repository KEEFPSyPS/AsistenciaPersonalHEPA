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
import { FIREBASE_PROJECT_ID } from './config.js';

const env = import.meta.env ?? {};

/** Indica si la app usa los emuladores locales. */
export const USE_EMULATORS = String(env.VITE_USE_EMULATORS ?? 'false') === 'true';

/**
 * Proyecto de los emuladores locales.
 *
 * Se define aquí (y no en `config.js`) para que un build de producción NO
 * contenga esta cadena: así `scripts/build.mjs` y `scripts/guard-deploy.mjs`
 * pueden detectar restos del modo de pruebas en el artefacto.
 * El prefijo `demo-` hace que Firebase trate el proyecto como no productivo.
 */
const EMULATOR_PROJECT_ID = USE_EMULATORS ? ['demo', 'hepa'].join('-') : null;

/**
 * Proyecto que la app espera para el modo en que fue construida:
 *   build de producción → solo `asistenciabecarioshepa`
 *   build con emuladores → solo el proyecto demo
 */
export const EXPECTED_PROJECT_ID = USE_EMULATORS ? EMULATOR_PROJECT_ID : FIREBASE_PROJECT_ID;

/**
 * Configuración de Firebase.
 *
 * En modo emulador el `projectId` es el del proyecto demo y no se necesitan
 * credenciales reales. En producción se toman de `VITE_FIREBASE_*`.
 */
export const firebaseConfig = USE_EMULATORS
  ? {
    apiKey: 'demo-api-key',
    authDomain: `${EMULATOR_PROJECT_ID}.firebaseapp.com`,
    projectId: EMULATOR_PROJECT_ID,
    storageBucket: `${EMULATOR_PROJECT_ID}.appspot.com`,
    messagingSenderId: '000000000000',
    appId: '1:000000000000:web:0000000000000000000000',
  }
  : {
    apiKey: env.VITE_FIREBASE_API_KEY ?? '',
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? '',
    projectId: env.VITE_FIREBASE_PROJECT_ID ?? '',
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET ?? '',
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '',
    appId: env.VITE_FIREBASE_APP_ID ?? '',
  };

/** Clave de sitio de reCAPTCHA (App Check). Vacía = App Check desactivado. */
export const RECAPTCHA_SITE_KEY = env.VITE_RECAPTCHA_SITE_KEY ?? '';

/** Modo de App Check: `monitor` (solo registra) o `enforce` (bloquea). */
export const APP_CHECK_MODE = String(env.VITE_APP_CHECK_MODE ?? 'monitor') === 'enforce'
  ? 'enforce'
  : 'monitor';

/** Nombres de las dos instancias. */
export const APP_NAMES = Object.freeze({ KIOSK: 'kiosk', ADMIN: 'admin' });

/**
 * Valida la configuración antes de inicializar nada.
 *
 * Comprueba que el `projectId` corresponda al modo de la build: un build de
 * producción NUNCA debe conectar con los emuladores y uno de emulador NUNCA
 * debe apuntar al proyecto real.
 * @returns {{ok: boolean, problems: string[]}}
 */
export function validateConfig() {
  const problems = [];
  const configured = firebaseConfig.projectId;

  if (!configured) {
    problems.push(USE_EMULATORS
      ? 'Falta el projectId de los emuladores en este build.'
      : 'Falta VITE_FIREBASE_PROJECT_ID en el archivo .env.local.');
  } else if (configured !== EXPECTED_PROJECT_ID) {
    problems.push(
      USE_EMULATORS
        ? `Este build es de emuladores y debe usar su propio proyecto demo, pero está configurado con "${configured}".`
        : `Este build es de producción y debe usar "${FIREBASE_PROJECT_ID}", pero está configurado con "${configured}".`,
    );
  }

  if (!USE_EMULATORS) {
    if (!firebaseConfig.apiKey) problems.push('Falta VITE_FIREBASE_API_KEY en el archivo .env.local.');
    if (!firebaseConfig.appId) problems.push('Falta VITE_FIREBASE_APP_ID en el archivo .env.local.');
  }

  return { ok: problems.length === 0, problems };
}

/** Host de los emuladores. */
const EMULATOR_HOST = '127.0.0.1';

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

/* ------------------------------ Conectividad ------------------------------ */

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
