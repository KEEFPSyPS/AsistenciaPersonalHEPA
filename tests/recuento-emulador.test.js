/**
 * Recuento de documentos del emulador: contrato y validación.
 *
 * El fallo original: la prueba recibía `-1` («no pude listar») y lo daba por
 * bueno, así que «0 documentos» no demostraba nada. Ahora el recuento usa la
 * cabecera de emulador (`Authorization: Bearer owner`) y LANZA si no puede
 * contar; una colección vacía devuelve 0 **válido**.
 */
import { describe, expect, it, vi } from 'vitest';
import { contarDocumentos, listarColeccion, recuentoValido } from '../tools/firestore-emulador.mjs';

/** Respuesta falsa de `fetch`. */
function respuesta(cuerpo, { ok = true, status = 200 } = {}) {
  return { ok, status, json: async () => cuerpo, text: async () => JSON.stringify(cuerpo) };
}

describe('listarColeccion', () => {
  it('usa la ruta REST correcta y la cabecera del emulador', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(respuesta({ documents: [{ name: 'a' }] }));
    await listarColeccion('attendance_logs', { fetchImpl, host: '127.0.0.1:8080', proyecto: 'demo-hepa' });
    const [url, opciones] = fetchImpl.mock.calls[0];
    expect(url).toBe('http://127.0.0.1:8080/v1/projects/demo-hepa/databases/(default)/documents/attendance_logs');
    expect(opciones.headers.authorization).toBe('Bearer owner');
  });

  it('una colección vacía devuelve [] (0 válido)', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(respuesta({}));
    await expect(listarColeccion('attendance_logs', { fetchImpl })).resolves.toEqual([]);
  });

  it('un error del emulador LANZA (nunca -1)', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(respuesta({ error: 'denied' }, { ok: false, status: 403 }));
    await expect(listarColeccion('attendance_logs', { fetchImpl })).rejects.toThrow(/403/);
  });

  it('una respuesta inesperada LANZA', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(respuesta({ documents: 'no-es-array' }));
    await expect(listarColeccion('attendance_logs', { fetchImpl })).rejects.toThrow(/inesperada/);
  });
});

describe('contarDocumentos y recuentoValido', () => {
  it('cuenta los documentos listados', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(respuesta({ documents: [{}, {}, {}] }));
    await expect(contarDocumentos('attendance_logs', { fetchImpl })).resolves.toBe(3);
  });

  it('un 0 real es válido', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(respuesta({}));
    await expect(contarDocumentos('attendance_logs', { fetchImpl })).resolves.toBe(0);
    expect(recuentoValido(0)).toBe(true);
  });

  it('sin red LANZA (la prueba debe fallar, no suponer «0»)', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(contarDocumentos('attendance_logs', { fetchImpl })).rejects.toThrow(/ECONNREFUSED/);
  });

  it('recuentoValido rechaza negativos y no enteros', () => {
    expect(recuentoValido(-1)).toBe(false);
    expect(recuentoValido(1.5)).toBe(false);
    expect(recuentoValido(7)).toBe(true);
  });
});
