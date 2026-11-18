/**
 * Pruebas del CIERRE DE SESIÓN del panel (A-004) con `main.js` real.
 *
 * El defecto que motivó la corrección: una manija inválida dentro de
 * `clearSubscriptions()` lanzaba y, como se ejecutaba ANTES del `signOut`, la
 * sesión del admin quedaba ABIERTA en una tablet compartida y el panel seguía
 * con nombres y códigos en pantalla.
 *
 * Estas pruebas exigen que, pase lo que pase:
 *   1. se intenta el `signOut` de la app «admin»,
 *   2. el panel queda VACÍO,
 *   3. la vista vuelve al kiosco.
 *
 * Se simula el documento mínimo (como en `clearAdminPanelDom`) y la capa de
 * vistas; no se toca Firebase ni el emulador.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `virtual:pwa-register` lo genera el plugin de la PWA en el bundle. Para poder
 * importar `main.js` en Node se sustituye por un doble sin efectos.
 */
vi.mock('virtual:pwa-register', () => ({
  registerSW: () => async () => {},
}));

/**
 * El entorno de pruebas de Node no es un navegador completo: jsdom no trae
 * `crypto.subtle` y el SDK de Firebase lo necesita al evaluar la sesión. Para
 * las pruebas de cierre de sesión basta con un doble que devuelva bytes.
 */
if (!globalThis.crypto?.subtle) {
  vi.stubGlobal('crypto', {
    ...globalThis.crypto,
    getRandomValues: (array) => {
      for (let index = 0; index < array.length; index += 1) array[index] = index % 256;
      return array;
    },
    subtle: {
      digest: async () => new Uint8Array(32).buffer,
      importKey: async () => ({}),
      sign: async () => new Uint8Array(32).buffer,
      generateKey: async () => ({ privateKey: {}, publicKey: {} }),
      deriveBits: async () => new Uint8Array(32).buffer,
    },
  });
}

/**
 * Avisos: `showToast` toca `document.body`, que aquí no existe. Se sustituye
 * por un doble que solo recuerda los mensajes (sirve para comprobar que el
 * fallo del manejador muestra el mensaje genérico).
 */
vi.mock('../js/ui/toast.js', () => ({
  showToast: vi.fn(),
  hideToast: vi.fn(),
}));

/** Contenedores del panel que `clearAdminPanelDom` debe vaciar. */
const PANEL_IDS = [
  'logs-container',
  'people-container',
  'records-permits-list',
  'records-leaves-list',
  'queue-list',
  'queue-summary',
  'admin-user',
  'admin-role',
  'filter-chips',
  'diag-recent-errors',
];

/** Documento mínimo: solo lo que usa `clearAdminPanelDom`. */
function createFakeDocument() {
  const elements = new Map(
    PANEL_IDS.map((id) => [id, { id, innerHTML: '<span>Dato privado de una persona</span>', value: 'texto' }]),
  );
  ['filter-text', 'filter-date-start', 'filter-date-end'].forEach((id) => {
    elements.set(id, { id, innerHTML: '', value: 'filtro' });
  });
  return {
    elements,
    getElementById: (id) => elements.get(id) ?? null,
    querySelectorAll: () => [],
  };
}

/** ¿Queda algún dato del panel en el documento falso? */
function panelIsEmpty(doc) {
  return [...doc.elements.values()].every((element) => !String(element.innerHTML).includes('Dato privado'));
}

let viewsModule;

beforeEach(async () => {
  // `localStorage` mínimo: el estado se apoya en él para el tema y el índice.
  const store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  });
  // `showView` necesita los contenedores de vista: se simulan para comprobar
  // que la navegación al kiosco ocurre de verdad.
  const ids = ['view-kiosco', 'view-login', 'view-admin'];
  const views = new Map(ids.map((id) => [id, { id, classList: { add() {}, remove() {} }, setAttribute() {}, removeAttribute() {} }]));
  vi.stubGlobal('document', {
    ...createFakeDocument(),
    querySelectorAll: (selector) => (selector === '.view' ? [...views.values()] : []),
    getElementById: (id) => views.get(id) ?? null,
    addEventListener() {},
    createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }),
  });
  vi.stubGlobal('window', {
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    scrollTo() {},
  });
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('CSS', { escape: (value) => value });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, headers: new Map(), json: async () => ({}) })));
  viewsModule = await import('../js/ui/views.js');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('closeAdminSession', () => {
  it('hace signOut y vacía el panel cuando todo funciona', async () => {
    const { closeAdminSession } = await import('../js/main.js');
    const doc = createFakeDocument();
    const logout = vi.fn(async () => {});
    const result = await closeAdminSession({ logout, doc });
    expect(logout).toHaveBeenCalledTimes(1);
    expect(result.steps.signOut).toBe(true);
    expect(result.steps.panel).toBe(true);
    expect(result.steps.kiosco).toBe(true);
    expect(panelIsEmpty(doc)).toBe(true);
    expect(viewsModule.activeView()).toBe('kiosco');
  });

  it('completa el signOut y vacía el panel aunque una manija sea INVALIDA', async () => {
    const { closeAdminSession } = await import('../js/main.js');
    const { state, clearSubscriptions } = await import('../js/state.js');
    clearSubscriptions();
    // Manija inválida colada a mano: es la causa exacta del error en consola.
    state.unsubscribers.push('esto-no-se-puede-cancelar');
    const doc = createFakeDocument();
    const logout = vi.fn(async () => {});

    const result = await closeAdminSession({ logout, doc });

    expect(logout).toHaveBeenCalledTimes(1);
    expect(result.steps.signOut).toBe(true);
    expect(panelIsEmpty(doc)).toBe(true);
    expect(viewsModule.activeView()).toBe('kiosco');
    expect(state.unsubscribers).toHaveLength(0);
  });

  it('completa el signOut y vacía el panel aunque una manija LANCE', async () => {
    const { closeAdminSession } = await import('../js/main.js');
    const { clearSubscriptions, trackSubscription } = await import('../js/state.js');
    clearSubscriptions();
    const rota = vi.fn(() => {
      throw new TypeError('unsubscribe is not a function');
    });
    // Se registra por la vía real (queda en el contenedor de limpieza).
    trackSubscription(rota);
    const doc = createFakeDocument();
    const logout = vi.fn(async () => {});

    const result = await closeAdminSession({ logout, doc });

    expect(rota).toHaveBeenCalledTimes(1);
    expect(logout).toHaveBeenCalledTimes(1);
    expect(result.steps.signOut).toBe(true);
    expect(panelIsEmpty(doc)).toBe(true);
    expect(viewsModule.activeView()).toBe('kiosco');
  });

  it('vuelve al kiosco y anota el fallo aunque el propio signOut falle', async () => {
    const { closeAdminSession } = await import('../js/main.js');
    const { recentErrors } = await import('../js/state.js');
    recentErrors.clear();
    const doc = createFakeDocument();
    const logout = vi.fn(async () => {
      throw new Error('auth/network-request-failed');
    });

    const result = await closeAdminSession({ logout, doc });

    expect(logout).toHaveBeenCalledTimes(1);
    expect(result.steps.signOut).toBe(false);
    expect(result.errors).toBeGreaterThanOrEqual(1);
    // El fallo queda en el registro local (diagnóstico), sin datos personales.
    expect(recentErrors.list().some((entry) => entry.source === 'logout:signOut')).toBe(true);
    const serialized = JSON.stringify(recentErrors.list());
    expect(serialized).not.toContain('Dato privado');
    expect(serialized).not.toContain('HEPA-');
    expect(panelIsEmpty(doc)).toBe(true);
    expect(viewsModule.activeView()).toBe('kiosco');
  });

  it('se puede cerrar sesión dos veces seguidas (no lanza)', async () => {
    const { closeAdminSession } = await import('../js/main.js');
    const doc = createFakeDocument();
    const logout = vi.fn(async () => {});
    await closeAdminSession({ logout, doc });
    await expect(closeAdminSession({ logout, doc })).resolves.toBeTruthy();
    expect(logout).toHaveBeenCalledTimes(2);
  });
});

describe('unlinkDeviceFromPanel', () => {
  it('desvincula aunque la desvinculación lance: panel vacío y kiosco visible', async () => {
    const { unlinkDeviceFromPanel } = await import('../js/main.js');
    const unlink = vi.fn(async () => {
      throw new Error('IndexedDB bloqueada');
    });
    await expect(unlinkDeviceFromPanel({ unlink })).rejects.toThrow('IndexedDB bloqueada');
    expect(unlink).toHaveBeenCalledTimes(1);
    expect(viewsModule.activeView()).toBe('kiosco');
  });

  it('devuelve el resultado de la desvinculación cuando todo va bien', async () => {
    const { unlinkDeviceFromPanel } = await import('../js/main.js');
    const unlink = vi.fn(async () => ({ keys: ['hepa.cola'] }));
    const result = await unlinkDeviceFromPanel({ unlink });
    expect(unlink).toHaveBeenCalledTimes(1);
    expect(result.unlinked).toBe(true);
    expect(viewsModule.activeView()).toBe('kiosco');
  });
});
