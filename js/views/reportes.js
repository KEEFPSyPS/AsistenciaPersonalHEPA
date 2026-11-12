/**
 * Reportes del panel de administración: exportación y compartir.
 * Las librerías de PDF/Excel se cargan solo al pulsar el botón.
 */
import { state, personById, visibleLogs } from '../state.js';
import { permitsSummary } from '../utils/permisos.js';
import { EXPORT_MAX_ROWS, describeRange, rangeDays } from '../utils/rangeQuery.js';
import { byId, setHidden, setText } from '../utils/dom.js';
import { confirmAction } from '../ui/confirm.js';
import { permitsTextFor } from './admin.js';
import { showToast } from '../ui/toast.js';

/**
 * Prepara la exportación de un rango (A-025): aviso previo con el número
 * estimado de lecturas, descarga paginada con barra de progreso y tope alto.
 *
 * Si no hay rango activo, devuelve los registros visibles tal cual (la
 * exportación antigua sigue funcionando igual).
 *
 * @param {{onProgress?: (done: number, max: number) => void}} [options]
 * @returns {Promise<{logs: object[], complete: boolean, notice: string}>}
 */
export async function prepareRangeExport({ onProgress } = {}) {
  const range = state.activeRange ?? null;
  if (!range) {
    const logs = visibleLogs();
    return { logs, complete: true, notice: '' };
  }
  const days = rangeDays(range);
  // Aviso PREVIO con las lecturas estimadas antes de invertir tiempo o cuota.
  const accepted = await confirmAction({
    title: 'Exportar el reporte del rango',
    message: `${describeRange(range)}. La exportación descarga TODAS las páginas del rango `
      + `(hasta ${EXPORT_MAX_ROWS.toLocaleString('es-MX')} filas) y puede tardar. ¿Continuar?`,
    acceptLabel: 'Exportar',
  });
  if (!accepted) return { logs: [], complete: false, notice: '', cancelled: true };

  const { fetchLogsRangeExport } = await import('../repository.js');
  const result = await fetchLogsRangeExport(range, { onProgress });
  const notice = `Rango exportado: ${result.logs.length.toLocaleString('es-MX')} registros`
    + ` · ${result.pages} página(s) · ${days} día(s)`
    + (result.complete ? ' · completo' : ` · INCOMPLETO (tope de ${EXPORT_MAX_ROWS.toLocaleString('es-MX')})`);
  if (!result.complete) {
    showToast(`El rango supera el tope de ${EXPORT_MAX_ROWS.toLocaleString('es-MX')} filas: el archivo es parcial. Acota las fechas.`, 'warning');
  }
  return { logs: result.logs, complete: result.complete, notice };
}

/**
 * Muestra u oculta la barra de progreso de la exportación.
 * @param {{visible: boolean, value?: number, text?: string}} options
 */
export function setExportProgress({ visible, value = 0, text = '' } = {}) {
  setHidden('export-progress', !visible);
  const bar = byId('export-progress-bar');
  if (bar) bar.value = Math.min(100, Math.max(0, value));
  setText('export-progress-text', text);
}

/** Resuelve permisos e incapacidades de una persona para el reporte. */
function permitsResolver(personId) {
  return permitsSummary(
    state.permitsByPerson.get(personId) ?? [],
    state.leavesByPerson.get(personId) ?? [],
  );
}

/**
 * Exporta a Excel los registros visibles. Si hay un rango activo, primero
 * descarga TODAS las páginas del rango con barra de progreso (A-025).
 */
export async function exportVisibleLogsToExcel() {
  const prepared = await prepareRangeExport({
    onProgress: (done, max) => setExportProgress({
      visible: true,
      value: (done / Math.max(1, max)) * 100,
      text: `Descargando: ${done.toLocaleString('es-MX')} registros…`,
    }),
  });
  if (prepared.cancelled) {
    setExportProgress({ visible: false });
    return;
  }
  const logs = prepared.logs;
  if (logs.length === 0) {
    setExportProgress({ visible: false });
    showToast('No hay registros para exportar.', 'warning');
    return;
  }
  try {
    const { exportLogsToExcel } = await import('../export.js');
    await exportLogsToExcel(logs, permitsResolver, { rangeNotice: prepared.notice });
    showToast(prepared.complete ? 'Archivo Excel descargado' : 'Excel descargado (parcial: tope de filas)', prepared.complete ? 'success' : 'warning');
  } catch {
    showToast('No se pudo generar el Excel.', 'error');
  } finally {
    setExportProgress({ visible: false });
  }
}

/**
 * Exporta a PDF los registros visibles, con el mismo recorrido por páginas.
 */
export async function exportVisibleLogsToPdf() {
  const prepared = await prepareRangeExport({
    onProgress: (done, max) => setExportProgress({
      visible: true,
      value: (done / Math.max(1, max)) * 100,
      text: `Descargando: ${done.toLocaleString('es-MX')} registros…`,
    }),
  });
  if (prepared.cancelled) {
    setExportProgress({ visible: false });
    return;
  }
  const logs = prepared.logs;
  if (logs.length === 0) {
    setExportProgress({ visible: false });
    showToast('No hay registros para exportar.', 'warning');
    return;
  }
  try {
    const { exportLogsToPdf } = await import('../export.js');
    await exportLogsToPdf(logs, permitsResolver, { rangeNotice: prepared.notice });
    showToast(prepared.complete ? 'Archivo PDF descargado' : 'PDF descargado (parcial: tope de filas)', prepared.complete ? 'success' : 'warning');
  } catch {
    showToast('No se pudo generar el PDF.', 'error');
  } finally {
    setExportProgress({ visible: false });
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
