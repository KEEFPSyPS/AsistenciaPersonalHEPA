/**
 * Pruebas de la PRESENTACIÓN del historial de asistencias.
 *
 * No tocan Firestore ni el DOM: cubren el nombre propio, el estado que se
 * avisa en la fila, el texto accesible y el detalle (fecha con la zona del
 * negocio vía `formatDateTime`, nunca la del equipo).
 */
import { describe, expect, it } from 'vitest';
import {
  actionText,
  detailRows,
  formatPersonName,
  logRowAriaLabel,
  logStatus,
  originHint,
  originLabel,
  shortDeviceId,
  shortLogId,
  syncText,
} from '../js/ui/logPresentacion.js';

describe('nombre propio', () => {
  it('convierte un nombre guardado en MAYÚSCULAS sin tocar el dato', () => {
    const dato = 'LUIS RAMON ORNELAS HERRERA';
    expect(formatPersonName(dato)).toBe('Luis Ramon Ornelas Herrera');
    expect(dato).toBe('LUIS RAMON ORNELAS HERRERA');
  });

  it('respeta partículas: de, del, la, los, las, y', () => {
    expect(formatPersonName('ANA DEL CARMEN DE LA CRUZ Y LOPEZ'))
      .toBe('Ana del Carmen de la Cruz y Lopez');
    expect(formatPersonName('JOSE DE LOS SANTOS LAS CASAS'))
      .toBe('Jose de los Santos las Casas');
  });

  it('la partícula inicial sí se escribe con mayúscula', () => {
    expect(formatPersonName('DE LA TORRE RUIZ')).toBe('De la Torre Ruiz');
  });

  it('respeta siglas con punto y siglas sin vocales', () => {
    expect(formatPersonName('JUAN J. PEREZ M.')).toBe('Juan J. Perez M.');
    expect(formatPersonName('ANA RIVERA JRM')).toBe('Ana Rivera JRM');
  });

  it('«JOSE» no es sigla: se convierte a «Jose»', () => {
    expect(formatPersonName('JOSE RUIZ')).toBe('Jose Ruiz');
  });

  it('conserva los apellidos con guion y convierte cada parte', () => {
    expect(formatPersonName('JOSE LUIS PEREZ-GARCIA')).toBe('Jose Luis Perez-Garcia');
  });

  it('un nombre ya escrito a mano conserva sus mayúsculas intencionadas', () => {
    expect(formatPersonName('María McDonald O\'Brien')).toBe('María McDonald O\'Brien');
    expect(formatPersonName('Luis Ramón Ornelas Herrera')).toBe('Luis Ramón Ornelas Herrera');
    expect(formatPersonName('  Ana   Lucía  ')).toBe('Ana Lucía');
  });

  it('no rompe con vacío ni con datos raros', () => {
    expect(formatPersonName('')).toBe('');
    expect(formatPersonName(null)).toBe('');
    expect(formatPersonName(undefined)).toBe('');
  });
});


describe('estado que se avisa en la fila', () => {
  const base = {
    clientTs: Date.parse('2026-11-14T01:11:00Z'),
    ts: Date.parse('2026-11-14T01:11:05Z'),
    syncStatus: 'synced',
    origin: 'qr',
  };

  it('un registro sincronizado y fiable no muestra estado', () => {
    expect(logStatus(base)).toBeNull();
  });

  it('anulado tiene prioridad y lleva el motivo en la pista', () => {
    const status = logStatus(base, { correction: { motivo: 'Captura duplicada' } });
    expect(status.text).toBe('Anulado');
    expect(status.hint).toContain('Captura duplicada');
  });

  it('rechazado explica el motivo del servidor', () => {
    const status = logStatus({ ...base, syncStatus: 'rejected', errorCode: 'permission-denied' });
    expect(status.text).toBe('Rechazado');
    expect(status.hint).toMatch(/reglas del servidor/);
  });

  it('pendiente de enviar mientras Firestore no confirma', () => {
    expect(logStatus({ ...base, syncStatus: 'pending' }).text).toBe('Pendiente de enviar');
  });

  it('reloj con desfase cuando ts y clientTs difieren más de 5 min', () => {
    const status = logStatus({ ...base, ts: base.ts + 2 * 60 * 60 * 1000 });
    expect(status.text).toBe('Reloj con desfase');
    expect(status.hint).toMatch(/2 h 00 min/);
  });
});

describe('fila accesible', () => {
  it('describe nombre, acción, hora, origen y estado', () => {
    const etiqueta = logRowAriaLabel({
      personName: 'LUIS RAMON ORNELAS HERRERA',
      action: 'COMIDA_REGRESO',
      origin: 'manual',
      clientTs: Date.parse('2026-11-14T01:11:00Z'),
      syncStatus: 'pending',
    });
    expect(etiqueta).toBe('Luis Ramon Ornelas Herrera, Regreso, 19:11, registro manual, pendiente de enviar');
  });

  it('sin estado, la etiqueta termina en el origen', () => {
    const etiqueta = logRowAriaLabel({
      personName: 'ANA LOPEZ',
      action: 'ENTRADA',
      origin: 'qr',
      clientTs: Date.parse('2026-11-14T01:11:00Z'),
      syncStatus: 'synced',
    });
    expect(etiqueta).toBe('Ana Lopez, Entrada, 19:11, registro qr');
  });

describe('detalle', () => {
  const log = {
    id: '3f2a9c1e-8b4d-4e5f-9a6b-1c2d3e4f5a6b',
    personId: 'HEPA-101',
    personName: 'LUIS RAMON ORNELAS HERRERA',
    action: 'COMIDA_REGRESO',
    origin: 'manual',
    clientTs: Date.parse('2026-11-14T01:11:00Z'),
    ts: Date.parse('2026-11-14T01:11:05Z'),
    syncStatus: 'synced',
    deviceId: 'device_emulador_demo_1234',
  };

  it('muestra fecha y hora con la zona del negocio (19:11, no 01:11)', () => {
    const filas = detailRows(log);
    const fecha = filas.find((fila) => fila.label === 'Fecha y hora');
    expect(fecha.value).toContain('19:11');
    expect(fecha.value).toContain('13 de noviembre');
    expect(filas.find((fila) => fila.label === 'Zona horaria').value).toBe('America/Mexico_City');
  });

  it('incluye código, acción, origen, sincronización, dispositivo e id corto', () => {
    const filas = Object.fromEntries(detailRows(log).map((fila) => [fila.label, fila.value]));
    expect(filas['Código']).toBe('HEPA-101');
    expect(filas['Acción']).toBe('Regreso');
    expect(filas['Origen']).toBe('Manual');
    expect(filas['Sincronización']).toBe('Sincronizado');
    expect(filas['Dispositivo']).toBe('device_e…1234');
    expect(filas['Registro']).toBe('3f2a9c1e');
  });

  it('añade el motivo cuando el registro está anulado', () => {
    const filas = detailRows(log, { correction: { motivo: 'Reloj atrasado' } });
    expect(filas.find((fila) => fila.label === 'Estado').value).toBe('Anulado');
    expect(filas.find((fila) => fila.label === 'Motivo de la anulación').value).toBe('Reloj atrasado');
  });
});

describe('utilidades cortas', () => {
  it('abrevia identificadores', () => {
    expect(shortLogId('')).toBe('—');
    expect(shortLogId('abc')).toBe('abc');
    expect(shortDeviceId('corto')).toBe('corto');
    expect(shortDeviceId('')).toBe('—');
  });

  it('etiquetas de origen, acción y sincronización', () => {
    expect(originLabel('manual')).toBe('Manual');
    expect(originLabel('qr')).toBe('QR');
    expect(originHint('manual')).toMatch(/tecleando/);
    expect(actionText('ENTRADA')).toBe('Entrada');
    expect(actionText('OTRA')).toBe('OTRA');
    expect(syncText({ syncStatus: 'pending' })).toBe('Pendiente de enviar');
    expect(syncText({ syncStatus: 'rejected' })).toBe('Rechazado por el servidor');
  });
});

});
