/**
 * Reportes del panel de administración: exportación y compartir.
 * Las librerías de PDF/Excel se cargan solo al pulsar el botón.
 */
import { state, personById, visibleLogs } from '../state.js';
import { permitsSummary } from '../utils/permisos.js';
import { permitsTextFor } from './admin.js';
import { showToast } from '../ui/toast.js';

/** Resuelve permisos e incapacidades de una persona para el reporte. */
function permitsResolver(personId) {
  const person = personById(personId);
  if (!person) return { permisos: '', incapacidades: '' };
  return permitsSummary(
    person,
    state.permitsByPerson.get(personId) ?? [],
    state.leavesByPerson.get(personId) ?? [],
  );
}

/** Exporta a Excel los registros visibles. */
export async function exportVisibleLogsToExcel() {
  const logs = visibleLogs();
  if (logs.length === 0) {
    showToast('No hay registros para exportar.', 'warning');
    return;
  }
  try {
    const { exportLogsToExcel } = await import('../export.js');
    await exportLogsToExcel(logs, permitsResolver);
    showToast('Archivo Excel descargado', 'success');
  } catch {
    showToast('No se pudo generar el Excel.', 'error');
  }
}

/** Exporta a PDF los registros visibles. */
export async function exportVisibleLogsToPdf() {
  const logs = visibleLogs();
  if (logs.length === 0) {
    showToast('No hay registros para exportar.', 'warning');
    return;
  }
  try {
    const { exportLogsToPdf } = await import('../export.js');
    await exportLogsToPdf(logs, permitsResolver);
    showToast('Archivo PDF descargado', 'success');
  } catch {
    showToast('No se pudo generar el PDF.', 'error');
  }
}

/** Comparte un resumen de los registros visibles. */
export async function shareVisibleLogs() {
  const logs = visibleLogs();
  if (logs.length === 0) {
    showToast('No hay registros para compartir.', 'warning');
    return;
  }
  const first = logs[0];
  const summary = `Resumen HEPA
Total de registros: ${logs.length}
Último registro: ${first.personName} (${first.action}) a las ${first.dayKey}`;
  if (!navigator.share) {
    showToast('Tu navegador no permite compartir. Usa Excel o PDF.', 'info');
    return;
  }
  try {
    await navigator.share({ title: 'Reporte de asistencia HEPA', text: summary });
  } catch {
    // El usuario canceló el diálogo de compartir: no es un error.
  }
}

/** Filas de permisos para exportar. */
export function permitRows() {
  const rows = [];
  state.permitsByPerson.forEach((items, personId) => {
    const person = personById(personId);
    items.forEach((item) => {
      if (!item.motivo) return;
      rows.push([person?.code ?? '', person?.name ?? '', person?.role ?? '', item.motivo, item.fecha ?? '']);
    });
  });
  return rows;
}

/** Filas de incapacidades para exportar. */
export function leaveRows() {
  const rows = [];
  state.leavesByPerson.forEach((items, personId) => {
    const person = personById(personId);
    items.forEach((item) => {
      if (!item.inicio || !item.fin) return;
      rows.push([
        person?.code ?? '',
        person?.name ?? '',
        person?.role ?? '',
        item.tipo || 'Incapacidad',
        item.inicio,
        item.fin,
      ]);
    });
  });
  return rows;
}

/** Exporta permisos e incapacidades a Excel. */
export async function exportRecordsExcel() {
  try {
    const { exportRecordsToExcel } = await import('../export.js');
    const ok = await exportRecordsToExcel(permitRows(), leaveRows());
    showToast(ok ? 'Archivo Excel descargado' : 'No hay registros para exportar.', ok ? 'success' : 'warning');
  } catch {
    showToast('No se pudo generar el Excel.', 'error');
  }
}

/** Exporta permisos e incapacidades a PDF. */
export async function exportRecordsPdf() {
  try {
    const { exportRecordsToPdf } = await import('../export.js');
    await exportRecordsToPdf(permitRows(), leaveRows());
    showToast('Archivo PDF descargado', 'success');
  } catch {
    showToast('No se pudo generar el PDF.', 'error');
  }
}

/** Se conserva como utilidad accesible desde consola autenticada. */
export { permitsTextFor };
