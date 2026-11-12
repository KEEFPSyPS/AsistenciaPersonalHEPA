/**
 * Cierre de sesión del panel por INACTIVIDAD (A-004).
 *
 * En una tablet compartida, si el administrador se va sin pulsar «Salir», el
 * panel queda abierto. Esta máquina de estados:
 *
 *   - Cuenta el tiempo sin usar el TECLADO (solo `keydown` en la ventana).
 *     El puntero, el ratón y los toques NO reinician la cuenta: así una
 *     pantalla que recibe toques involuntarios (o el propio kiosco detrás)
 *     no mantiene abierta la sesión.
 *   - A los 10 minutos (configurable) avisa y da 1 minuto para continuar.
 *   - Si nadie pulsa «Seguir», ejecuta `onExpire` (el cierre de sesión real).
 *
 * No toca el DOM ni Firebase: recibe un reloj y programadores de temporizadores
 * para poder probarse de forma determinista.
 */

/**
 * Crea la máquina de inactividad.
 *
 * @param {object} options
 * @param {number} [options.idleMinutes] minutos sin teclear antes de avisar
 * @param {number} [options.warningSeconds] segundos de aviso antes de cerrar
 * @param {() => void} options.onWarn se llama al empezar el aviso
 * @param {() => void} [options.onTick] recibe los segundos restantes del aviso
 * @param {() => void} options.onExpire cierre de sesión
 * @param {(handler: Function, ms: number) => any} [options.setTimer]
 * @param {(id: any) => void} [options.clearTimer]
 */
export function createIdleLogout({
  idleMinutes = 10,
  warningSeconds = 60,
  onWarn,
  onTick,
  onExpire,
  setTimer = (handler, ms) => setTimeout(handler, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  const idleMs = Math.max(1, idleMinutes) * 60 * 1000;
  const warningMs = Math.max(1, warningSeconds) * 1000;
  let idleTimer = null;
  let tickTimer = null;
  let remaining = 0;
  let active = false;

  const stop = () => {
    if (idleTimer) clearTimer(idleTimer);
    if (tickTimer) clearTimer(tickTimer);
    idleTimer = null;
    tickTimer = null;
    remaining = 0;
  };

  const expire = () => {
    stop();
    onExpire?.();
  };

  const startWarning = () => {
    remaining = Math.ceil(warningMs / 1000);
    onWarn?.();
    onTick?.(remaining);
    const step = () => {
      remaining -= 1;
      if (remaining <= 0) {
        expire();
        return;
      }
      onTick?.(remaining);
      tickTimer = setTimer(step, 1000);
    };
    tickTimer = setTimer(step, 1000);
  };

  /** Reinicia la cuenta (se llama con cada tecla). */
  const reset = () => {
    if (!active) return;
    stop();
    idleTimer = setTimer(startWarning, idleMs);
  };

  return {
    /** Empieza a vigilar (al abrir el panel). */
    start() {
      if (active) return;
      active = true;
      reset();
    },
    /** Deja de vigilar (al cerrar sesión o al salir del panel). */
    stop() {
      active = false;
      stop();
    },
    /** Interacción del teclado: reinicia la cuenta y cancela el aviso. */
    onKeydown() {
      reset();
    },
    /** El usuario pulsó «Seguir» en el aviso. */
    continueSession() {
      if (!active) return;
      reset();
    },
    /** Segundos restantes del aviso (0 si no hay aviso). */
    warningRemaining() {
      return remaining;
    },
    /** ¿Está vigilando? */
    isActive() {
      return active;
    },
  };
}
