/**
 * Inicialización de Firebase (SDK modular v11) y utilidades de conexión.
 *
 * No se usa ningún CDN: el SDK se empaqueta con Vite para que funcione
 * sin internet una vez instalada la PWA.
 *
 * La configuración se toma de variables de entorno (`.env.local`) con el
 * prefijo `VITE_FIREBASE_`. La configuración web de Firebase es pública por
 * diseño; la seguridad real depende de las reglas de Firestore,
 * Authentication y App Check (Fase 5).
 *
 * El SDK se carga de forma DIFERIDA: el kiosco arranca sin descargar el
 * chunk de Firebase y solo lo pide la primera vez que necesita hablar con
 * la base de datos, lo que mejora el LCP del arranque.
 */
import { FIREBASE_PROJECT_ID } from './config.js';

const env = import.meta.env ?? {};

/** Configuración de Firebase tomada del entorno. */
export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY ?? '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: env.VITE_FIREBASE_PROJECT_ID ?? '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: env.VITE_FIREBASE_APP_ID ?? '',
};

/** Indica si la app debe usar los emuladores locales. */
export const USE_EMULATORS = String(env.VITE_USE_EMULATORS ?? 'false') === 'true';

/**
 * Valida la configuración antes de inicializar nada.
 * @returns {{ok: boolean, problems: string[]}}
 */
export function validateConfig() {
  const problems = [];
  if (!firebaseConfig.projectId) {
    problems.push('Falta VITE_FIREBASE_PROJECT_ID en el archivo .env.local.');
  } else if (firebaseConfig.projectId !== FIREBASE_PROJECT_ID) {
    problems.push(
      `El projectId configurado ("${firebaseConfig.projectId}") no es el esperado ("${FIREBASE_PROJECT_ID}").`,
    );
  }
  if (!USE_EMULATORS) {
    if (!firebaseConfig.apiKey) problems.push('Falta VITE_FIREBASE_API_KEY en el archivo .env.local.');
    if (!firebaseConfig.appId) problems.push('Falta VITE_FIREBASE_APP_ID en el archivo .env.local.');
  }
  return { ok: problems.length === 0, problems };
}

/** Nombre del host de los emuladores. */
const EMULATOR_HOST = '127.0.0.1';

let servicesPromise = null;

/**
 * Devuelve las instancias de Firebase (`app`, `auth`, `db`), cargando el SDK
 * la primera vez. Las llamadas siguientes reutilizan la misma promesa.
 * @returns {Promise<{app: object, auth: object, db: object}>}
 */
export function getFirebase() {
  if (!servicesPromise) {
    servicesPromise = (async () => {
      const [appModule, authModule, firestoreModule] = await Promise.all([
        import('firebase/app'),
        import('firebase/auth'),
        import('firebase/firestore'),
      ]);

      const existing = appModule.getApps();
      const app = existing.length > 0 ? existing[0] : appModule.initializeApp(firebaseConfig);
      const auth = authModule.getAuth(app);

      // Caché persistente en IndexedDB con soporte multi-pestaña: permite
      // registrar sin conexión y sincronizar solo al volver la red. La única
      // cola de envío es esta; la app no reenvía documentos por su cuenta.
      const db = firestoreModule.initializeFirestore(app, {
        localCache: firestoreModule.persistentLocalCache({
          tabManager: firestoreModule.persistentMultipleTabManager(),
        }),
      });

      if (USE_EMULATORS) {
        authModule.connectAuthEmulator(auth, `http://${EMULATOR_HOST}:9099`, { disableWarnings: true });
        firestoreModule.connectFirestoreEmulator(db, EMULATOR_HOST, 8080);
      }

      return { app, auth, db };
    })();
  }
  return servicesPromise;
}

/** Indica si la sesión actual corre contra los emuladores. */
export function usingEmulators() {
  return USE_EMULATORS;
}

/* ------------------------------ Conectividad ------------------------------ */

/** Estado de conexión actual según el navegador. */
export function isOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

/**
 * Suscribe un manejador a los cambios de conectividad.
 * @param {(online: boolean) => void} handler
 * @returns {() => void} función para cancelar la suscripción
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
