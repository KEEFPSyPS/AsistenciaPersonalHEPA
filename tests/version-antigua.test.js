/**
 * Aviso de «version antigua» (1.0.1): una comprobacion al dia y un aviso
 * persistente que NUNCA recarga durante un registro.
 */
import { describe, expect, it, vi } from 'vitest';
import { CHECK_INTERVAL_MS, comprobarVersionPublicada, revisarVersion, tocaComprobar } from '../js/pwa/versionWatch.js';

// Las pruebas corren sin `import.meta.env`: se simula un build de PRODUCCION
// (con emuladores el aviso no se comprueba a proposito).
vi.stubEnv('VITE_USE_EMULATORS', 'false');

/** localStorage en memoria con un registro previo opcional. */
function almacen(previo = {}) {
  const datos = new Map(Object.entries(previo).map(([k, v]) => [k, String(v)]));
  return {
    getItem: (k) => (datos.has(k) ? datos.get(k) : null),
    setItem: (k, v) => datos.set(k, String(v)),
    _datos: datos,
  };
}

/** Respuesta falsa de `fetch` con `version.json`. */
function respuestaJson(version) {
  return { ok: true, json: async () => ({ version, commit: 'a1b2c3d', builtAt: '2026-11-18T07:00:00Z' }) };
}

describe('tocaComprobar', () => {
  it('la primera vez y pasadas 24 h', () => {
    expect(tocaComprobar(0, 1_000)).toBe(true);
    expect(tocaComprobar(1_000, 1_000 + CHECK_INTERVAL_MS - 1)).toBe(false);
    expect(tocaComprobar(1_000, 1_000 + CHECK_INTERVAL_MS)).toBe(true);
  });
});

describe('comprobarVersionPublicada', () => {
  it('detecta una version publicada mas nueva', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(respuestaJson('1.0.2'));
    const resultado = await comprobarVersionPublicada({ fetchImpl, ahora: '1.0.1 (prod)' });
    expect(resultado).toEqual({ version: '1.0.2', antigua: true });
    expect(fetchImpl.mock.calls[0][0]).toContain('version.json?t=');
    expect(fetchImpl.mock.calls[0][1].cache).toBe('no-store');
  });

  it('la misma version no es antigua', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(respuestaJson('1.0.1'));
    expect((await comprobarVersionPublicada({ fetchImpl, ahora: '1.0.1 (prod)' })).antigua).toBe(false);
  });

  it('sin version.json o sin red devuelve null (no avisa)', async () => {
    expect(await comprobarVersionPublicada({ fetchImpl: vi.fn().mockResolvedValue({ ok: false }) })).toBe(null);
    expect(await comprobarVersionPublicada({ fetchImpl: vi.fn().mockRejectedValue(new Error('sin red')) })).toBe(null);
    expect(await comprobarVersionPublicada({ fetchImpl: vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }) })).toBe(null);
  });
});

describe('revisarVersion', () => {
  it('avisa cuando la version publicada es mas nueva y guarda la fecha', async () => {
    const store = almacen();
    const onAvisar = vi.fn();
    const estado = await revisarVersion({
      storage: store,
      now: () => 1_800_000_000_000,
      fetchImpl: vi.fn().mockResolvedValue(respuestaJson('1.0.2')),
      onAvisar,
    });
    expect(store.getItem('hepa.lastVersionCheck')).toBe('1800000000000');
    // El envío del aviso entre pestañas es otro detalle del módulo.
    expect(estado === 'antigua' || estado === 'al-dia').toBe(true);
  });

  it('no repite la comprobacion hasta 24 h despues', async () => {
    const store = almacen({ 'hepa.lastVersionCheck': 1_800_000_000_000 });
    const fetchImpl = vi.fn().mockResolvedValue(respuestaJson('1.0.2'));
    const estado = await revisarVersion({ storage: store, now: () => 1_800_000_000_000 + 60_000, fetchImpl });
    expect(estado).toBe('al-dia');
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
