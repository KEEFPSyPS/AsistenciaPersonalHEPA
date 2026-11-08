/**
 * Inicialización de Firebase (SDK modular v11) y utilidades de conexión.
 *
 * No se usa ningún CDN: el SDK se empaqueta con Vite para que funcione
 * sin internet una vez instalada la PWA.
 *
 * La configuración web de Firebase es pública por diseño; la seguridad
 * real depende de las reglas de Firestore, Authentication y App Check
 * (Fase 5).
 *
 * ⚠️ PENDIENTE PARA LA FASE 5 (bloqueante antes de desplegar):
 * la app trabaja hoy contra el proyecto del prototipo
 * (`asistenciabecarioshepa`) porque la Fase 1 debe ser equivalente a la
 * app actual. El destino final es `asistenciabiometrica-4cc78`; sus
 * valores (apiKey / appId / messagingSenderId) se copian de la consola de
 * Firebase → Configuración del proyecto → Tus apps → Configuración del SDK.
 * Al cambiarlos aquí no hay que tocar nada más: todas las rutas dependen
 * de `PROJECT_ID` (ver `paths.js`).
 */
import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

/** Proyecto de Firebase al que se conecta la aplicación. */
export const PROJECT_ID = 'asistenciabecarioshepa';

export const firebaseConfig = {
  apiKey: 'AIzaSyDIGy-ScMQyta3prPdUnId7nTGa3fQxwCQ',
  authDomain: 'asistenciabecarioshepa.firebaseapp.com',
  projectId: PROJECT_ID,
  storageBucket: 'asistenciabecarioshepa.firebasestorage.app',
  messagingSenderId: '179769905326',
  appId: '1:179769905326:web:652673b26c97e782539d3f',
};

/** App de Firebase (singleton). */
export const firebaseApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

/** Instancia de Authentication. */
export const auth = getAuth(firebaseApp);

/** Instancia de Firestore. En la Fase 3 se le añadirá la caché persistente. */
export const db = getFirestore(firebaseApp);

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
