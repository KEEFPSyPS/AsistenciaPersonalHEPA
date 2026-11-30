/**
 * COMPATIBILIDAD DE ESQUEMA entre la versión nueva y la publicada.
 *
 * Se comprueba contra `tests/contrato-esquema.js` (lista fija de la versión
 * publicada):
 *  1. El objeto `log` que arma el código REAL (`registrarAsistencia`).
 *  2. Las claves que cada función de escritura de `js/repository.js` envía a
 *     Firestore, LEÍDAS DEL FUENTE: si alguien añade o quita un campo, falla.
 *
 * Además: «hora sin verificar» NO viaja en el documento (solo cola local).
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { __reset, __setDependencies, registrarAsistencia } from '../js/asistencia.js';
import { addEntry, readLedger } from '../js/offline/ledger.js';
import {
  CLAVES_ATTENDANCE_LOG,
  CLAVES_AUDITORIA,
  CLAVES_CORRECCION,
  CLAVES_EMPLEADO_ALTA,
  CLAVES_EMPLEADO_EDICION,
  CLAVES_INCAPACIDAD,
  CLAVES_INDICE_KIOSCO,
  CLAVES_LOG_EN_CLIENTE,
  CLAVES_PERMISO,
  CLAVES_SOLO_LOCALES,
  compararEsquema,
  ESQUEMAS,
} from './contrato-esquema.js';
import { clavesEscritasEnFuente } from './extractor-claves.js';

/** Doble de localStorage en memoria. */
function installLocalStorageStub() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
    key: (index) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };
}

const FUENTE_REPOSITORIO = fs.readFileSync(path.resolve('js/repository.js'), 'utf8');
const PERSONA = { id: 'HEPA-101', code: 'HEPA-101', name: 'Ana López', role: 'Ventas', active: true };
const BASE = 1_800_000_000_000;

beforeEach(() => {
  installLocalStorageStub();
  localStorage.clear();
  __reset();
});


describe('attendance_logs: claves exactas', () => {
  it('el objeto `log` del código real tiene las claves del cliente (incluye tz)', async () => {
    const createLog = vi.fn().mockResolvedValue('log-id');
    __setDependencies({
      getPersonByCode: vi.fn().mockResolvedValue(PERSONA),
      createLog,
      now: () => BASE,
      isOnline: () => true,
      clockStatus: () => ({ state: 'ok', blocked: false, offsetMs: 0, message: '' }),
    });

    await registrarAsistencia({ person: PERSONA, action: 'ENTRADA', origin: 'qr' });

    const claves = Object.keys(createLog.mock.calls[0][0]).filter((clave) => clave !== 'id');
    expect(compararEsquema(claves, CLAVES_LOG_EN_CLIENTE)).toEqual({ ok: true, sobran: [], faltan: [] });
  });

  it('createLog envía a Firestore EXACTAMENTE las claves publicadas', () => {
    const claves = clavesEscritasEnFuente(FUENTE_REPOSITORIO, 'setDoc(reference, {');
    expect(compararEsquema(claves, CLAVES_ATTENDANCE_LOG)).toEqual({ ok: true, sobran: [], faltan: [] });
  });

  it('«hora sin verificar» NO está en el documento (solo en la cola local)', async () => {
    const createLog = vi.fn().mockResolvedValue('log-id');
    __setDependencies({
      getPersonByCode: vi.fn().mockResolvedValue(PERSONA),
      createLog,
      now: () => BASE,
      isOnline: () => true,
      clockStatus: () => ({ state: 'unverified', blocked: false, offsetMs: null, message: '' }),
    });

    await registrarAsistencia({ person: PERSONA, action: 'SALIDA', origin: 'qr' });

    const documento = createLog.mock.calls[0][0];
    CLAVES_SOLO_LOCALES.forEach((clave) => {
      expect(Object.keys(documento)).not.toContain(clave);
    });
    expect(readLedger()[0].clockUnverified).toBe(true);
  });
});

describe('resto de documentos que escribe la app', () => {
  const casos = [
    ['employees (alta)', 'setDoc(doc(db, ...personPath(code)), {', CLAVES_EMPLEADO_ALTA],
    ['employees (edición)', 'updateDoc(doc(db, ...personPath(normalized)), {', CLAVES_EMPLEADO_EDICION],
    ['permisos', 'addDoc(collection(db, ...permitsPath(normalizeCode(code))), {', CLAVES_PERMISO],
    ['incapacidades', 'addDoc(collection(db, ...leavesPath(normalizeCode(code))), {', CLAVES_INCAPACIDAD],
    ['attendance_corrections', "setDoc(doc(db, 'attendance_corrections', logId), {", CLAVES_CORRECCION],
    ['kiosk_index', 'setDoc(doc(db, ...kioskIndexPath()), {', CLAVES_INDICE_KIOSCO],
    ['audit_log', "setDoc(doc(db, 'audit_log', auditId), {", CLAVES_AUDITORIA],
  ];

  casos.forEach(([nombre, marca, esperadas]) => {
    it(`${nombre}: claves sin cambios (${esperadas.length})`, () => {
      const claves = clavesEscritasEnFuente(FUENTE_REPOSITORIO, marca);
      expect(compararEsquema(claves, esperadas)).toEqual({ ok: true, sobran: [], faltan: [] });
    });
  });
});

describe('contrato de esquema: detección de cambios', () => {
  it('un campo nuevo o perdido hace fallar la comparación', () => {
    const conExtra = compararEsquema([...CLAVES_ATTENDANCE_LOG, 'campoNuevo'], CLAVES_ATTENDANCE_LOG);
    expect(conExtra.ok).toBe(false);
    expect(conExtra.sobran).toEqual(['campoNuevo']);

    const sinCampo = compararEsquema(CLAVES_ATTENDANCE_LOG.filter((c) => c !== 'dayKey'), CLAVES_ATTENDANCE_LOG);
    expect(sinCampo.ok).toBe(false);
    expect(sinCampo.faltan).toEqual(['dayKey']);
  });

  it('la cola local tiene su propio formato (con la marca), aparte del documento', () => {
    addEntry({ id: 'x', personId: 'HEPA-101', personName: 'Ana', action: 'ENTRADA', origin: 'qr', clientTs: BASE, deviceId: 'd', clockUnverified: true });
    const entrada = readLedger()[0];
    expect(Object.keys(entrada)).toContain('clockUnverified');
    expect(Object.keys(entrada)).not.toContain('dayKey');
  });

  it('todos los contratos declarados son listas no vacías y sin duplicados', () => {
    Object.entries(ESQUEMAS).forEach(([nombre, claves]) => {
      expect(claves.length, nombre).toBeGreaterThan(0);
      expect(new Set(claves).size, nombre).toBe(claves.length);
    });
  });
});
