/**
 * Exportación de reportes a Excel y PDF.
 *
 * Las librerías (xlsx, jspdf, jspdf-autotable) se cargan con `import()`
 * dinámico SOLO cuando el administrador exporta, para que el arranque del
 * kiosco no descargue ~1 MB de código que casi nunca se usa.
 */
import { APP_NAME, ACTION_IDS } from './config.js';
import { formatTime, formatDate, nowLabel } from './utils/format.js';
import { permitsSummary } from './utils/permisos.js';

export { permitsSummary };

const HEADERS = ['Fecha', 'Hora', 'Código', 'Persona', 'Cargo', 'Acción', 'Origen', 'Permisos', 'Incapacidades'];
const FILE_BASE = 'HEPA_Asistencia';

/**
 * Convierte los registros al formato tabular de exportación.
 * @param {Array} logs
 * @param {(personId: string) => {permisos: string, incapacidades: string}} permitsResolver
 */
export function toRows(logs, permitsResolver) {
  return logs.map((log) => {
    const extra = permitsResolver(log.personId);
    return [
      formatDate(log.clientTs),
      formatTime(log.clientTs),
      log.personId,
      log.personName,
      log.personRole,
      log.action,
      log.origin === 'manual' ? 'Manual' : 'QR',
      extra.permisos,
      extra.incapacidades,
    ];
  });
}

/**
 * Exporta los registros filtrados a un archivo .xlsx.
 * @param {object[]} logs
 * @param {Function} permitsResolver
 * @param {{rangeNotice?: string}} [options] aviso del rango en la cabecera (A-025)
 */
export async function exportLogsToExcel(logs, permitsResolver, { rangeNotice = '' } = {}) {
  const XLSX = await import('xlsx');
  const data = [HEADERS, ...toRows(logs, permitsResolver)];
  const sheet = XLSX.utils.aoa_to_sheet(data);
  sheet['!cols'] = HEADERS.map((_, index) => ({ wch: index === 7 || index === 8 ? 34 : 16 }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Asistencias');
  // Hoja de portada con el rango, para que un archivo parcial se note al abrirlo.
  const cover = [['Reporte de asistencia', APP_NAME], ['Generado', nowLabel()]];
  if (rangeNotice) cover.push(['Rango', rangeNotice]);
  cover.push(['Filas', String(logs.length)]);
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(cover), 'Reporte');
  XLSX.writeFile(book, `${FILE_BASE}.xlsx`);
}

/**
 * Exporta los registros filtrados a un archivo .pdf.
 * @param {object[]} logs
 * @param {Function} permitsResolver
 * @param {{rangeNotice?: string}} [options]
 */
export async function exportLogsToPdf(logs, permitsResolver, { rangeNotice = '' } = {}) {
  const [{ default: JsPdf }, autoTableModule] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const autoTable = autoTableModule.default ?? autoTableModule.autoTable;
  const doc = new JsPdf({ orientation: 'landscape' });
  doc.setFontSize(16);
  doc.text(`${APP_NAME} - Reporte de Asistencia`, 14, 18);
  doc.setFontSize(9);
  doc.text(`Generado: ${nowLabel()}`, 14, 24);
  if (rangeNotice) doc.text(rangeNotice.slice(0, 180), 14, 29);
  autoTable(doc, {
    startY: rangeNotice ? 33 : 28,
    head: [HEADERS],
    body: toRows(logs, permitsResolver),
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [10, 22, 40] },
    columnStyles: { 7: { cellWidth: 45 }, 8: { cellWidth: 45 } },
  });
  doc.save(`${FILE_BASE}.pdf`);
}

/** Exporta permisos e incapacidades (dos hojas) a .xlsx. */
export async function exportRecordsToExcel(permitsRows, leavesRows) {
  const XLSX = await import('xlsx');
  const book = XLSX.utils.book_new();
  if (permitsRows.length > 0) {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Código', 'Persona', 'Cargo', 'Motivo', 'Fecha'],
      ...permitsRows,
    ]);
    XLSX.utils.book_append_sheet(book, sheet, 'Permisos');
  }
  if (leavesRows.length > 0) {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Código', 'Persona', 'Cargo', 'Tipo', 'Inicio', 'Fin'],
      ...leavesRows,
    ]);
    XLSX.utils.book_append_sheet(book, sheet, 'Incapacidades');
  }
  if (book.SheetNames.length === 0) return false;
  XLSX.writeFile(book, 'HEPA_Registros_Personal.xlsx');
  return true;
}

/** Exporta permisos e incapacidades a .pdf. */
export async function exportRecordsToPdf(permitsRows, leavesRows) {
  const [{ default: JsPdf }, autoTableModule] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const autoTable = autoTableModule.default ?? autoTableModule.autoTable;
  const doc = new JsPdf();
  doc.setFontSize(16);
  doc.text(`${APP_NAME} - Registros de Personal`, 14, 18);
  doc.setFontSize(9);
  doc.text(`Generado: ${nowLabel()}`, 14, 24);
  let cursor = 30;
  if (permitsRows.length > 0) {
    doc.setFontSize(12);
    doc.text('Permisos / Motivos de Inasistencia', 14, cursor);
    autoTable(doc, {
      startY: cursor + 4,
      head: [['Código', 'Persona', 'Cargo', 'Motivo', 'Fecha']],
      body: permitsRows,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [37, 99, 235] },
    });
    cursor = (doc.lastAutoTable?.finalY ?? cursor) + 14;
  }
  if (leavesRows.length > 0) {
    if (cursor > 240) {
      doc.addPage();
      cursor = 20;
    }
    doc.setFontSize(12);
    doc.text('Incapacidades', 14, cursor);
    autoTable(doc, {
      startY: cursor + 4,
      head: [['Código', 'Persona', 'Cargo', 'Tipo', 'Inicio', 'Fin']],
      body: leavesRows,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [220, 38, 38] },
    });
  }
  if (permitsRows.length === 0 && leavesRows.length === 0) {
    doc.setFontSize(11);
    doc.text('No hay registros de personal disponibles.', 14, cursor);
  }
  doc.save('HEPA_Registros_Personal.pdf');
}

/** Mapa de ids de check para validar filtros. */
export const VALID_ACTIONS = ACTION_IDS;
