/**
 * Resumen del día y filtros en texto. También concentra los textos de
 * reportes que se comparten fuera de la app.
 */
import { ACTION_IDS, ACTIONS, APP_NAME } from '../config.js';
import { state } from '../state.js';
import { formatDate, formatTime } from '../utils/format.js';

/** Resumen legible de una lista de registros (para compartir). */
export function summaryText(logs) {
  const first = logs[0];
  const lines = [
    `${APP_NAME} - Reporte de asistencia`,
    `Total de registros: ${logs.length}`,
  ];
  if (first) {
    lines.push(`Último: ${first.personName} (${first.personId})`);
    lines.push(`Acción: ${ACTIONS[first.action]?.label ?? first.action} · ${formatDate(first.clientTs)} ${formatTime(first.clientTs)}`);
  }
  return lines.join('\n');
}

/** Cuenta registros por tipo de check (para futuras gráficas del panel). */
export function countsByAction(logs = state.logs) {
  const counts = Object.fromEntries(ACTION_IDS.map((id) => [id, 0]));
  logs.forEach((log) => {
    if (counts[log.action] !== undefined) counts[log.action] += 1;
  });
  return counts;
}
