/**
 * Violaciones de CSP: registro local sin datos personales.
 *
 * La CSP REAL de producción es la de `firebase.json`; aquí se comprueba que el
 * evento `securitypolicyviolation` se reduce a directiva + origen de la URI
 * (nunca la ruta), que se deduplica y que se puede vaciar.
 */
import { describe, expect, it, vi } from 'vitest';
import { createCspViolations, describirCsp, origenURI } from '../js/utils/cspReportes.js';

/** Documento falso con el mismo contrato que usa el módulo. */
function documentoFalso() {
  const oyentes = new Map();
  return {
    addEventListener: vi.fn((tipo, manejador) => oyentes.set(tipo, manejador)),
    removeEventListener: vi.fn((tipo) => oyentes.delete(tipo)),
    disparar(tipo, evento) {
      oyentes.get(tipo)?.(evento);
    },
  };
}

describe('origenURI', () => {
  it('se queda con el origen: nunca la ruta ni la query', () => {
    expect(origenURI('https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen?x=1'))
      .toBe('https://firestore.googleapis.com');
    expect(origenURI('https://example.net/personas/HEPA-101')).toBe('https://example.net');
  });

  it('conserva las pseudo-URIs de la CSP', () => {
    expect(origenURI('eval')).toBe('eval');
    expect(origenURI('inline')).toBe('inline');
  });

  it('una cadena que no es URL no se expone', () => {
    expect(origenURI('no es una url')).toBe('');
    expect(origenURI('')).toBe('');
  });
});

describe('createCspViolations', () => {
  it('escucha securitypolicyviolation y guarda directiva y origen', () => {
    const doc = documentoFalso();
    const registro = createCspViolations({ document: doc });
    registro.inicio();
    doc.disparar('securitypolicyviolation', {
      effectiveDirective: 'connect-src',
      blockedURI: 'https://api.example.net/employee/HEPA-101',
    });
    expect(registro.listar()).toEqual([
      expect.objectContaining({ directiva: 'connect-src', uri: 'https://api.example.net' }),
    ]);
    expect(JSON.stringify(registro.listar())).not.toContain('HEPA-101');
  });

  it('deduplica la misma violación y respeta el máximo', () => {
    const registro = createCspViolations({ document: null, limit: 3 });
    for (let index = 0; index < 6; index += 1) {
      registro.añadir({ effectiveDirective: `directiva-${index}`, blockedURI: 'eval' });
    }
    let lista = registro.listar();
    expect(lista.length).toBe(3);
    expect(lista[0].directiva).toBe('directiva-5');
    // Una repetición no crea entrada nueva: solo se sube al frente.
    registro.añadir({ effectiveDirective: 'directiva-5', blockedURI: 'eval' });
    lista = registro.listar();
    expect(lista.length).toBe(3);
    expect(lista[0].directiva).toBe('directiva-5');
  });

  it('dejar de escuchar y vaciar', () => {
    const doc = documentoFalso();
    const registro = createCspViolations({ document: doc });
    const parar = registro.inicio();
    parar();
    expect(doc.removeEventListener).toHaveBeenCalledWith('securitypolicyviolation', expect.any(Function));
    registro.añadir({ effectiveDirective: 'img-src', blockedURI: 'https://x.test/a.png' });
    registro.limpiar();
    expect(registro.listar()).toEqual([]);
  });

  it('describirCsp produce una línea clara para el registro de errores', () => {
    expect(describirCsp({ directiva: 'script-src', uri: 'eval' })).toBe('CSP script-src → eval');
    expect(describirCsp({})).toBe('CSP directiva desconocida → URI oculta');
  });
});
