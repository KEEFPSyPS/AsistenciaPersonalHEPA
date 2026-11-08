/**
 * Resumen de permisos e incapacidades en texto (compartido por el panel
 * y los reportes). No depende de librerías de exportación para que el
 * arranque de la app no descargue jsPDF ni xlsx.
 */

/** Texto `permisos; permisos` de una lista de permisos. */
export function permitsToText(permits) {
  return (permits ?? [])
    .filter((item) => item.motivo)
    .map((item) => `${item.motivo}${item.fecha ? ` (${item.fecha})` : ''}`)
    .join('; ');
}

/** Texto `Incapacidad inicio a fin` de una lista de incapacidades. */
export function leavesToText(leaves) {
  return (leaves ?? [])
    .filter((item) => item.inicio && item.fin)
    .map((item) => `${item.tipo || 'Incapacidad'} ${item.inicio} a ${item.fin}`)
    .join('; ');
}

/** Resumen combinado para reportes y tarjetas. */
export function permitsSummary(permits, leaves) {
  return {
    permisos: permitsToText(permits),
    incapacidades: leavesToText(leaves),
  };
}
