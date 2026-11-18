/**
 * Pruebas del contenedor de limpieza (`createDisposer`).
 *
 * Nacen de un fallo real en producción: «X.unsubscribe is not a function»
 * dentro del manejador de «Filtrar». El contenedor debe aceptar CUALQUIER forma
 * de manija, ignorar las vacías, sobrevivir a las que lanzan y poder vaciarse
 * varias veces.
 */
import { describe, expect, it, vi } from 'vitest';
import { createDisposer } from '../js/utils/disposer.js';

describe('createDisposer', () => {
  it('suelta una función', () => {
    const fn = vi.fn();
    const disposer = createDisposer();
    disposer.add(fn);
    expect(disposer.size()).toBe(1);
    expect(disposer.disposeAll()).toEqual({ released: 1, failed: 0 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(disposer.size()).toBe(0);
  });

  it('suelta un objeto con unsubscribe', () => {
    const handle = { unsubscribe: vi.fn() };
    const disposer = createDisposer();
    disposer.add(handle);
    disposer.disposeAll();
    expect(handle.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('prefiere unsubscribe sobre remove (una suscripción de Firestore también tiene remove)', () => {
    const remove = vi.fn();
    const handle = { unsubscribe: vi.fn(), remove };
    const disposer = createDisposer();
    disposer.add(handle);
    disposer.disposeAll();
    expect(handle.unsubscribe).toHaveBeenCalledTimes(1);
    expect(remove).not.toHaveBeenCalled();
  });

  it('acepta close, dispose y abort', () => {
    const close = vi.fn();
    const dispose = vi.fn();
    const abort = vi.fn();
    const disposer = createDisposer();
    disposer.add({ close });
    disposer.add({ dispose });
    disposer.add({ abort });
    expect(disposer.disposeAll().released).toBe(3);
    expect(close).toHaveBeenCalledTimes(1);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(abort).toHaveBeenCalledTimes(1);
  });

  it('ignora undefined y null sin romperse ni informarlos como fallo', () => {
    const onError = vi.fn();
    const fn = vi.fn();
    const disposer = createDisposer({ onError });
    expect(disposer.add(undefined)).toBeUndefined();
    expect(disposer.add(null)).toBeNull();
    disposer.add(fn);
    expect(disposer.size()).toBe(1);
    expect(disposer.disposeAll()).toEqual({ released: 1, failed: 0 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('sigue con las demás manijas si una lanza, y lo informa sin datos personales', () => {
    const onError = vi.fn();
    const antes = vi.fn();
    const despues = vi.fn();
    const disposer = createDisposer({ onError });
    disposer.add(antes);
    disposer.add(() => {
      throw new Error('employees/HEPA-101 permission-denied');
    });
    disposer.add(despues);
    const result = disposer.disposeAll();
    expect(result).toEqual({ released: 2, failed: 1 });
    expect(antes).toHaveBeenCalledTimes(1);
    expect(despues).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    // El informe es genérico: no reproduce el mensaje del error.
    const [info] = onError.mock.calls[0];
    expect(info.kind).toBe('function');
    expect(JSON.stringify(info)).not.toContain('HEPA-101');
    expect(JSON.stringify(info)).not.toContain('employees');
  });

  it('no se rompe con una manija que no se puede soltar', () => {
    const onError = vi.fn();
    const fn = vi.fn();
    const disposer = createDisposer({ onError });
    disposer.add({ foo: 1 });
    disposer.add(fn);
    const result = disposer.disposeAll();
    expect(result).toEqual({ released: 1, failed: 1 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith({ kind: 'object' });
  });

  it('se puede llamar varias veces sin volver a soltar nada', () => {
    const fn = vi.fn();
    const disposer = createDisposer();
    disposer.add(fn);
    expect(disposer.disposeAll()).toEqual({ released: 1, failed: 0 });
    expect(disposer.disposeAll()).toEqual({ released: 0, failed: 0 });
    expect(disposer.disposeAll()).toEqual({ released: 0, failed: 0 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(disposer.disposeCount()).toBe(3);
  });

  it('una manija añadida después de vaciar se suelta en la siguiente limpieza', () => {
    const primera = vi.fn();
    const segunda = vi.fn();
    const disposer = createDisposer();
    disposer.add(primera);
    disposer.disposeAll();
    disposer.add(segunda);
    disposer.disposeAll();
    expect(primera).toHaveBeenCalledTimes(1);
    expect(segunda).toHaveBeenCalledTimes(1);
  });

  it('acepta promesas y las registra al resolverse', async () => {
    const unsubscribe = vi.fn();
    const disposer = createDisposer();
    await disposer.add(Promise.resolve(unsubscribe));
    expect(disposer.size()).toBe(1);
    disposer.disposeAll();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('una promesa rechazada no deja nada sin capturar ni entra en el contenedor', async () => {
    const onError = vi.fn();
    const disposer = createDisposer({ onError });
    const tracked = disposer.add(Promise.reject(new Error('sin red')));
    // `add` devuelve una promesa que resuelve (sin rechazar) aunque la manija falle.
    await expect(tracked).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledWith({ kind: 'promise' });
    expect(disposer.size()).toBe(0);
    expect(disposer.disposeAll()).toEqual({ released: 0, failed: 0 });
  });

  it('un onError que lanza no interrumpe la limpieza', () => {
    const fn = vi.fn();
    const disposer = createDisposer({
      onError: () => {
        throw new Error('el registro también falla');
      },
    });
    disposer.add(() => {
      throw new Error('manija rota');
    });
    disposer.add(fn);
    expect(disposer.disposeAll()).toEqual({ released: 1, failed: 1 });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
