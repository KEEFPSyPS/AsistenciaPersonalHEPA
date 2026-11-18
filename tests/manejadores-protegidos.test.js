/**
 * Pruebas del envoltorio de manejadores delegados (`guardHandler`).
 *
 * Un manejador `async` que falla dejaba una promesa sin capturar: «Uncaught
 * (in promise) TypeError: …» en la consola de la tablet y ningún aviso para el
 * usuario. El envoltorio debe: atrapar, avisar con el mensaje genérico y dejar
 * el fallo en el registro local (sin datos personales).
 */
import { describe, expect, it, vi } from 'vitest';
import { MESSAGES } from '../js/config.js';
import { guardHandler } from '../js/ui/guardedHandler.js';
import { createRecentErrors } from '../js/utils/recentErrors.js';

describe('guardHandler', () => {
  it('deja pasar el evento al manejador y resuelve sin error', async () => {
    const handler = vi.fn();
    const guarded = guardHandler(handler);
    const event = { type: 'click' };
    await expect(guarded(event)).resolves.toBeUndefined();
    expect(handler).toHaveBeenCalledWith(event);
  });

  it('atrapa un error de una promesa: avisa, registra y no re-lanza', async () => {
    const recentErrors = createRecentErrors();
    const notify = vi.fn();
    const guarded = guardHandler(async () => {
      throw new TypeError('Fe.unsubscribe is not a function');
    }, {
      source: 'admin',
      onError: (error, meta) => recentErrors.add(error, meta),
      notify,
    });

    await expect(guarded({ type: 'click' })).resolves.toBeUndefined();

    expect(notify).toHaveBeenCalledWith(MESSAGES.genericError);
    const [entry] = recentErrors.list();
    expect(entry.source).toBe('admin');
    expect(entry.name).toBe('TypeError');
    expect(entry.message).toBe('Fe.unsubscribe is not a function');
  });

  it('no muestra el mensaje crudo al usuario aunque el error lo tenga', async () => {
    const notify = vi.fn();
    const guarded = guardHandler(() => {
      throw new Error('Missing or insufficient permissions: employees/HEPA-101');
    }, { notify, onError: () => {} });

    await guarded({});

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toBe(MESSAGES.genericError);
    expect(notify.mock.calls[0][0]).not.toContain('HEPA-101');
  });

  it('no se rompe si el registro o el aviso también fallan', async () => {
    const guarded = guardHandler(() => {
      throw new Error('fallo');
    }, {
      onError: () => {
        throw new Error('el registro falla');
      },
      notify: () => {
        throw new Error('el aviso falla');
      },
    });
    await expect(guarded({})).resolves.toBeUndefined();
  });

  it('atrapa también un error SÍNCRONO lanzado antes del primer await', async () => {
    const notify = vi.fn();
    const guarded = guardHandler(() => {
      throw new Error('síncrono');
    }, { notify });
    await guarded({});
    expect(notify).toHaveBeenCalledWith(MESSAGES.genericError);
  });
});
