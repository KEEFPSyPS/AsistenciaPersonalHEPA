/**
 * Presentación del historial de asistencias (SOLO lectura de datos).
 *
 * No toca el modelo, la cola offline ni la lógica de registro: son funciones
 * puras que traducen un registro a lo que se ve en la lista y en el detalle.
 *
 * La fecha y la hora SIEMPRE salen de `formatDateTime()` (`js/utils/format.js`,
 * zona horaria configurable del negocio). Este módulo no reimplementa nada de
 * zona horaria.
 */
import { ACTIONS, TIME_ZONE } from '../config.js';
import { SEND_STATE, rejectedReasonLabel } from '../offline/ledger.js';
import { formatDateTime } from '../utils/format.js';
import { describeDrift, hasClockDrift, serverVsClientDiffMs } from '../utils/diagnostics.js';

/* ------------------------------ Nombre propio ------------------------------ */

/** Partículas que van en minúscula cuando no abren el nombre («Luis de la Cruz»). */
const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'van', 'von', 'der', 'da', 'dos', 'san']);

/** Vocales (para saber si una palabra corta en mayúsculas es una sigla). */
const VOCALES = new Set(['a', 'e', 'i', 'o', 'u', 'á', 'é', 'í', 'ó', 'ú', 'ü']);

/** ¿Es una palabra de solo letras (sin dígitos, espacios ni signos)? */
function soloLetras(texto) {
  if (!texto) return false;
  return /^[\p{L}]+$/u.test(texto);
}

/** ¿La palabra está escrita entera en MAYÚSCULAS (y tiene alguna letra)? */
function esPalabraEnMayusculas(palabra) {
  if (!soloLetras(palabra)) return false;
  return palabra.toLocaleUpperCase('es-MX') === palabra;
}

/** Primera letra en mayúscula, el resto en minúscula. */
function nombrePropio(palabra) {
  const minus = palabra.toLocaleLowerCase('es-MX');
  if (!minus) return minus;
  return minus.charAt(0).toLocaleUpperCase('es-MX') + minus.slice(1);
}

/**
 * ¿Parece una sigla corta en mayúsculas que hay que conservar? («JRM», «RH»)
 * De 3 a 4 letras y sin vocales: «ANA», «LUIS», «RUIZ» o «JOSE» no lo son.
 */
function pareceSigla(palabra) {
  if (palabra.length < 3 || palabra.length > 4) return false;
  if (!soloLetras(palabra)) return false;
  if (palabra !== palabra.toLocaleUpperCase('es-MX')) return false;
  const minus = palabra.toLocaleLowerCase('es-MX');
  return !Array.from(minus).some((letra) => VOCALES.has(letra));
}

/**
 * ¿Tiene una mayúscula INTERNA? (`McDonald`, `O'Brien`).
 *
 * Debe haber una minúscula antes y una mayúscula después: así una palabra
 * escrita entera en mayúsculas («LUIS», «ANA») NO cuenta como mayúscula
 * interna y se convierte a «Luis», «Ana».
 * @param {string} palabra
 */
function tieneMayusculaInterna(palabra) {
  const letras = Array.from(palabra);
  const esMayus = (letra) => letra.toLowerCase() !== letra.toUpperCase()
    && letra === letra.toUpperCase();
  const esMinus = (letra) => letra.toLowerCase() !== letra.toUpperCase()
    && letra === letra.toLowerCase();
  let yaHuboMinuscula = false;
  for (const letra of letras) {
    if (esMinus(letra)) { yaHuboMinuscula = true; continue; }
    if (yaHuboMinuscula && esMayus(letra)) return true;
  }
  return false;
}

/**
 * Pasa un nombre guardado a formato de nombre propio SIN modificar el dato.
 *
 * - «LUIS RAMON ORNELAS HERRERA» → «Luis Ramon Ornelas Herrera».
 * - Partículas (`de`, `del`, `la`, `los`, `las`, `y`…) en minúscula salvo al
 *   principio del nombre o después de un punto («De la Torre»).
 * - Siglas con punto (`J.`, `Mtra.`) y siglas cortas sin vocales (`JRM`) se
 *   conservan tal cual.
 * - Se respetan «McDonald», «O'Brien» y cualquier texto con dígitos o signos.
 * - Si el nombre ya está escrito con minúsculas, se devuelve tal cual.
 *
 * @param {string} raw nombre tal como está guardado
 * @returns {string} nombre para mostrar ('' si no había texto)
 */
export function formatPersonName(raw) {
  const texto = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!texto) return '';

  const palabras = texto.split(' ');
  // Ya escrito a mano (alguna palabra con minúsculas que no es partícula).
  const escritoAMano = palabras.some((palabra) => !PARTICLES.has(palabra)
    && palabra !== palabra.toLocaleUpperCase('es-MX'));
  if (escritoAMano) return texto;

  const salida = [];
  for (let indice = 0; indice < palabras.length; indice += 1) {
    const palabra = palabras[indice];
    const minus = palabra.toLocaleLowerCase('es-MX');
    if (PARTICLES.has(minus)) {
      const anterior = palabras[indice - 1] ?? '';
      const abreNombre = indice === 0 || anterior.endsWith('.') || anterior.endsWith(':');
      salida.push(abreNombre ? nombrePropio(minus) : minus);
      continue;
    }
    // «J.» o «S.A.» (siglas con punto)
    if (palabra.endsWith('.') && palabra.length <= 6) {
      console.log('RAMA-PUNTO', palabra);
      salida.push(palabra);
      continue;
    }
    if (!soloLetras(palabra) || tieneMayusculaInterna(palabra)) {
      // Apellidos con guion («PEREZ-GARCIA»): se convierte cada parte.
      if (palabra.includes('-') && !/[\d/@]/.test(palabra)) {
        salida.push(palabra.split('-').map((parte) => (soloLetras(parte) && !pareceSigla(parte)
          ? nombrePropio(parte) : parte)).join('-'));
        continue;
      }
      salida.push(palabra);
      continue;
    }
    if (!esPalabraEnMayusculas(palabra) || pareceSigla(palabra)) {
      salida.push(palabra);
      continue;
    }
    salida.push(palabra.split('-').map(nombrePropio).join('-'));
  }
  return salida.join(' ');
}

/* ------------------------------ Estado visible ------------------------------ */

/** Texto corto de cada estado. SIEMPRE con icono: el color nunca va solo. */
export const STATUS_TEXT = Object.freeze({
  pending: 'Pendiente de enviar',
  rejected: 'Rechazado',
  canceled: 'Anulado',
  drift: 'Reloj con desfase',
});

/**
 * Estado que merece aviso en la fila. `null` = nada que avisar (sincronizado,
 * sin anular y con la hora fiable): la fila queda limpia.
 *
 * Solo se muestran estados cuyo significado está definido en la app:
 *  - `Anulado`  → existe una corrección del registro (`state.corrections`).
 *  - `Rechazado`→ `syncStatus === 'rejected'` (el servidor lo rechazó).
 *  - `Pendiente de enviar` → `syncStatus === 'pending'` (Firestore no confirma).
 *  - `Reloj con desfase` → `ts` (servidor) y `clientTs` difieren > 5 min.
 *
 * @param {object} log
 * @param {{correction?: object|null}} [options]
 * @returns {{id: string, text: string, icon: string, hint: string}|null}
 */
export function logStatus(log, { correction = null } = {}) {
  if (!log) return null;
  if (correction) {
    const motivo = String(correction.motivo ?? '').trim();
    return {
      id: 'anulado',
      text: STATUS_TEXT.canceled,
      icon: 'close',
      hint: motivo ? `Anulado: ${motivo}` : 'Registro anulado con motivo; no se borra',
    };
  }
  if (log.syncStatus === 'rejected') {
    return {
      id: 'rechazado',
      text: STATUS_TEXT.rejected,
      icon: 'alert',
      hint: `El servidor rechazó este registro: ${rejectedReasonLabel(log.errorCode)}`,
    };
  }
  if (log.syncStatus === SEND_STATE.PENDING) {
    return {
      id: 'pendiente-de-enviar',
      text: STATUS_TEXT.pending,
      icon: 'sync',
      hint: 'Guardado en el dispositivo; el servidor aún no lo confirma',
    };
  }
  if (hasClockDrift(log)) {
    const diff = describeDrift(serverVsClientDiffMs(log.clientTs, log.ts));
    return {
      id: 'reloj-con-desfase',
      text: STATUS_TEXT.drift,
      icon: 'clock',
      hint: `La hora guardada difiere ${diff} de la del servidor`,
    };
  }
  return null;
}

/** Etiqueta legible de un check. */
export function actionText(actionId) {
  return ACTIONS[actionId]?.label ?? actionId ?? '—';
}

/** Origen en texto corto: «QR» o «Manual». */
export function originLabel(origin) {
  return origin === 'manual' ? 'Manual' : 'QR';
}

/** Pista del origen (tooltip). */
export function originHint(origin) {
  return origin === 'manual'
    ? 'Capturado tecleando el código'
    : 'Capturado con la cámara (lectura del QR)';
}

/* -------------------------------- Detalle -------------------------------- */

/** Identificador corto legible de un registro (UUID → sus 8 primeros caracteres). */
export function shortLogId(id) {
  const texto = String(id ?? '').trim();
  if (!texto) return '—';
  const sinGuiones = texto.replace(/-/g, '');
  return sinGuiones.length > 8 ? sinGuiones.slice(0, 8) : texto;
}

/** Identificador de dispositivo abreviado (conserva el principio y el final). */
export function shortDeviceId(deviceId) {
  const texto = String(deviceId ?? '').trim();
  if (!texto) return '—';
  if (texto.length <= 14) return texto;
  return `${texto.slice(0, 8)}…${texto.slice(-4)}`;
}

/** Estado de sincronización en palabras. */
export function syncText(log) {
  if (log?.syncStatus === SEND_STATE.PENDING) return 'Pendiente de enviar';
  if (log?.syncStatus === 'rejected') return 'Rechazado por el servidor';
  return 'Sincronizado';
}

/**
 * Filas del detalle de un registro. La fecha y la hora salen de
 * `formatDateTime()` (zona del negocio); aquí solo se agrupan las etiquetas.
 *
 * @param {object} log
 * @param {{correction?: object|null}} [options]
 * @returns {{label: string, value: string}[]}
 */
export function detailRows(log, { correction = null } = {}) {
  if (!log) return [];
  const status = logStatus(log, { correction });
  const rows = [
    { label: 'Código', value: log.personId || '—' },
    { label: 'Acción', value: actionText(log.action) },
    {
      label: 'Fecha y hora',
      value: `${formatDateTime(log.clientTs, 'long')} · ${formatDateTime(log.clientTs, 'time')}`,
    },
    { label: 'Zona horaria', value: TIME_ZONE },
    { label: 'Origen', value: originLabel(log.origin) },
    { label: 'Sincronización', value: syncText(log) },
  ];
  if (status) rows.push({ label: 'Estado', value: status.text });
  rows.push({ label: 'Dispositivo', value: shortDeviceId(log.deviceId) });
  rows.push({ label: 'Registro', value: shortLogId(log.id) });
  if (correction?.motivo) rows.push({ label: 'Motivo de la anulación', value: correction.motivo });
  return rows;
}

/**
 * Texto accesible de una fila, p. ej.:
 * «Luis Ramón Ornelas Herrera, Regreso, 12:58, registro manual, pendiente de enviar».
 */
export function logRowAriaLabel(log, { correction = null } = {}) {
  if (!log) return '';
  const status = logStatus(log, { correction });
  const partes = [
    formatPersonName(log.personName),
    actionText(log.action),
    formatDateTime(log.clientTs, 'time'),
    `registro ${originLabel(log.origin).toLowerCase()}`,
  ];
  if (status) partes.push(status.text.toLocaleLowerCase('es-MX'));
  return partes.filter(Boolean).join(', ');
}
