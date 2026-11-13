/**
 * Regresión de zona horaria: la hora que se muestra SIEMPRE es la del negocio
 * (America/Mexico_City, UTC−6, sin horario de verano), nunca la del equipo.
 *
 * Estas pruebas se ejecutan con tres zonas de proceso distintas
 * (`npm run test:tz`: TZ=UTC, TZ=America/Los_Angeles y TZ=America/Mexico_City)
 * y deben dar EXACTAMENTE el mismo resultado en las tres. Para eso
 * `vitest.config.mjs` no sustituye `process.env.TZ`.
 *
 * Cubre el incidente reportado: un check real de las 19:11 en México
 * (2026-11-14T01:11:00Z) aparecía como 17:11.
 */
import { describe, expect, it } from 'vitest';
import { TIME_ZONE } from '../js/config.js';
import {
  dayKeyOf,
  dayKeyRange,
  formatDate,
  formatDateTime,
  formatLongDay,
  formatTime,
  localNoonUtc,
  zonedParts,
} from '../js/utils/format.js';
import { describeDrift, diagnosticRows, hasClockDrift, serverVsClientDiffMs } from '../js/utils/diagnostics.js';

/** Instante del incidente: 13/11/2026 a las 19:11 en México (UTC−6). */
const INCIDENTE = Date.parse('2026-11-14T01:11:00Z');

describe('zona horaria del negocio', () => {
  it('usa America/Mexico_City configurada en un solo lugar', () => {
    expect(TIME_ZONE).toBe('America/Mexico_City');
  });

  it('el instante del incidente se muestra como 19:11 del 13/11/2026', () => {
    expect(formatTime(INCIDENTE)).toBe('19:11');
    expect(formatDate(INCIDENTE)).toBe('13/11/2026');
    expect(formatDateTime(INCIDENTE)).toBe('13/11/2026, 19:11');
    expect(dayKeyOf(INCIDENTE)).toBe('2026-11-13');
    expect(zonedParts(INCIDENTE)).toMatchObject({ hour: '19', minute: '11' });
  });

  it('un registro de medianoche local pertenece al día que empieza', () => {
    // 14/11/2026 00:00 en México = 06:00Z
    const medianoche = Date.parse('2026-11-14T06:00:00Z');
    expect(formatTime(medianoche)).toBe('00:00');
    expect(dayKeyOf(medianoche)).toBe('2026-11-14');
    expect(formatDate(medianoche)).toBe('14/11/2026');

    // 23:59:59.999 del 13/11 en México = 05:59:59.999Z del 14
    const finalDelDia = Date.parse('2026-11-14T05:59:59.999Z');
    expect(dayKeyOf(finalDelDia)).toBe('2026-11-13');
    expect(formatTime(finalDelDia)).toBe('23:59');
  });

  it('cambia de día exactamente a las 06:00 UTC (UTC−6, sin DST)', () => {
    expect(dayKeyOf(Date.parse('2026-11-14T05:59:59Z'))).toBe('2026-11-13');
    expect(dayKeyOf(Date.parse('2026-11-14T06:00:00Z'))).toBe('2026-11-14');
  });

  it('en verano tampoco hay horario de verano (seguía siendo UTC−6)', () => {
    expect(formatTime(Date.parse('2026-07-15T18:00:00Z'))).toBe('12:00');
    expect(formatTime(Date.parse('2026-01-15T18:00:00Z'))).toBe('12:00');
  });

  it('el rango de un día local va de 00:00 a 23:59:59.999 de México', () => {
    const rango = dayKeyRange('2026-11-13');
    // 00:00 del 13/11 en México = 06:00Z del MISMO día (UTC−6).
    expect(rango.start).toBe(Date.parse('2026-11-13T06:00:00Z'));
    // 23:59:59.999 del 13/11 en México = 05:59:59.999Z del día 14.
    expect(rango.end).toBe(Date.parse('2026-11-14T05:59:59.999Z'));
    expect(dayKeyOf(rango.start)).toBe('2026-11-13');
    expect(dayKeyOf(rango.end)).toBe('2026-11-13');
    expect(dayKeyOf(rango.end + 1)).toBe('2026-11-14');
  });

  it('la fecha larga del encabezado es la del negocio', () => {
    expect(formatLongDay('2026-11-13')).toBe('viernes, 13 de noviembre');
    // El mediodía local de ese día es 18:00Z, no 12:00Z.
    expect(localNoonUtc('2026-11-13').toISOString()).toBe('2026-11-13T18:00:00.000Z');
  });

  it('nunca usa la zona del equipo, sea cual sea', () => {
    const zonaDelProceso = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(typeof zonaDelProceso).toBe('string');
    // El resultado no cambia con la zona del proceso: siempre la del negocio.
    expect(formatTime(INCIDENTE)).toBe('19:11');
    expect(formatDateTime(INCIDENTE, 'time')).toBe('19:11');

    // Si el equipo NO está en México, `Date#getHours()` (hora del dispositivo)
    // no coincide con lo mostrado: demuestra que no se usa la zona del equipo.
    const horaDelEquipo = String(new Date(INCIDENTE).getHours()).padStart(2, '0');
    if (zonaDelProceso !== 'America/Mexico_City') {
      expect(horaDelEquipo).not.toBe('19');
    }
  });

  it('control negativo: la misma hora en UTC sería 01:11 (no es lo que se muestra)', () => {
    const enUTC = new Intl.DateTimeFormat('es-MX', {
      timeZone: 'UTC',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(INCIDENTE));
    expect(enUTC).toBe('01:11');
    expect(formatTime(INCIDENTE)).not.toBe(enUTC);
  });

  it('un valor inválido no produce "Invalid Date"', () => {
    expect(formatDateTime(null)).toBe('');
    expect(formatDateTime('no es una fecha')).toBe('');
    expect(dayKeyOf(undefined)).toBe('');
  });

/**
 * Marca de desfase: un registro sincronizado en línea con `ts` (servidor) y
 * `clientTs` (dispositivo) separados por más de 5 minutos se marca.
 */
describe('marca «Hora del dispositivo con desfase»', () => {
  it('detecta 2 h de diferencia y la describe', () => {
    const log = {
      clientTs: Date.parse('2026-11-13T23:11:00Z'),
      ts: Date.parse('2026-11-14T01:11:00Z'),
      syncStatus: 'synced',
    };
    expect(serverVsClientDiffMs(log.clientTs, log.ts)).toBe(2 * 60 * 60 * 1000);
    expect(hasClockDrift(log)).toBe(true);
    expect(describeDrift(serverVsClientDiffMs(log.clientTs, log.ts))).toBe('+2 h 00 min');
  });

  it('no marca desfases de 5 minutos o menos ni registros sin `ts`', () => {
    const base = { clientTs: INCIDENTE, syncStatus: 'synced' };
    expect(hasClockDrift({ ...base, ts: INCIDENTE + 5 * 60 * 1000 })).toBe(false);
    expect(hasClockDrift({ ...base, ts: INCIDENTE - 4 * 60 * 1000 })).toBe(false);
    expect(hasClockDrift({ ...base, ts: null })).toBe(false);
  });

  it('no marca un registro aún pendiente (su ts será el de la sincronización)', () => {
    expect(hasClockDrift({
      clientTs: INCIDENTE,
      ts: INCIDENTE + 2 * 60 * 60 * 1000,
      syncStatus: 'pending',
    })).toBe(false);
  });

  it('la pantalla de diagnóstico muestra zona, dispositivo y servidor', () => {
    // Reloj del dispositivo ATRASADO 2 h: marca 23:11Z (=17:11 en México;
    // lo que apareció en el panel) cuando el servidor ya está en 01:11Z
    // (=19:11, la hora real). `computeClockOffset` devuelve local − servidor.
    const dispositivo = Date.parse('2026-11-13T23:11:00Z');
    const filas = diagnosticRows({
      now: () => dispositivo,
      clock: { offsetMs: -2 * 60 * 60 * 1000, source: 'server' },
    });
    expect(filas.map((fila) => fila.label)).toEqual([
      'Zona horaria de la app',
      'Hora del dispositivo',
      'Hora del servidor',
    ]);
    expect(filas[0].value).toBe('America/Mexico_City (UTC−6)');
    // Lo que muestra la tablet por su reloj atrasado…
    expect(filas[1].value).toBe('13/11/2026, 17:11');
    expect(filas[1].hint).toMatch(/−2 h 00 min/);
    // …frente a la hora que conoce el servidor (la real).
    expect(filas[2].value).toBe('13/11/2026, 19:11');
  });

  it('con el reloj adelantado, la hora del servidor es la anterior', () => {
    const filas = diagnosticRows({
      now: () => INCIDENTE + 2 * 60 * 60 * 1000,
      clock: { offsetMs: 2 * 60 * 60 * 1000, source: 'server' },
    });
    expect(filas[1].value).toBe('13/11/2026, 21:11');
    expect(filas[2].value).toBe('13/11/2026, 19:11');
  });

  it('sin medición (localhost) la hora del servidor queda «Sin datos»', () => {
    const filas = diagnosticRows({ now: () => INCIDENTE, clock: null });
    expect(filas[2].value).toBe('Sin datos');
    expect(filas[2].hint).toMatch(/sitio publicado/);
  });
});

});
