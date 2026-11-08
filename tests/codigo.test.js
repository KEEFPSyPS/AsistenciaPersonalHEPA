/**
 * Pruebas de normalización y validación de códigos.
 * El código es el id del documento en Firestore, así que las reglas de
 * formato son estrictas: solo letras, números y guiones.
 */
import { describe, expect, it } from 'vitest';
import { colorFromString, initialsOf, isValidCode, normalizeCode } from '../js/utils/id.js';
import { CODE_RULES } from '../js/config.js';

describe('normalizeCode', () => {
  it('convierte a mayúsculas', () => {
    expect(normalizeCode('hepa-101')).toBe('HEPA-101');
    expect(normalizeCode('HePa-101')).toBe('HEPA-101');
  });

  it('elimina espacios internos y externos', () => {
    expect(normalizeCode('  hepa 101  ')).toBe('HEPA101');
    expect(normalizeCode('hepa - 101')).toBe('HEPA-101');
  });

  it('elimina acentos', () => {
    expect(normalizeCode('josé-01')).toBe('JOSE-01');
    expect(normalizeCode('muñoz10')).toBe('MUNOZ10');
  });

  it('tolera valores vacíos o nulos', () => {
    expect(normalizeCode('')).toBe('');
    expect(normalizeCode(null)).toBe('');
    expect(normalizeCode(undefined)).toBe('');
    expect(normalizeCode(123)).toBe('123');
  });

  it('compara sin distinguir mayúsculas: dos formas del mismo código coinciden', () => {
    expect(normalizeCode('hepa-101')).toBe(normalizeCode('HEPA-101'));
    expect(normalizeCode('Hepa-101')).toBe(normalizeCode('hepa - 101'));
  });
});

describe('isValidCode', () => {
  it('acepta el formato del ejemplo', () => {
    expect(isValidCode(CODE_RULES.example)).toBe(true);
    expect(isValidCode('hepa-101')).toBe(true);
    expect(isValidCode('AB12')).toBe(true);
  });

  it('rechaza códigos demasiado cortos o largos', () => {
    expect(isValidCode('A')).toBe(false);
    expect(isValidCode('A'.repeat(CODE_RULES.maxLength + 1))).toBe(false);
    expect(isValidCode('A'.repeat(CODE_RULES.maxLength))).toBe(true);
  });

  it('rechaza la barra "/" y otros caracteres no permitidos', () => {
    expect(isValidCode('HEPA/101')).toBe(false);
    expect(isValidCode('HEPA_101')).toBe(false);
    expect(isValidCode('HEPA.101')).toBe(false);
    expect(isValidCode('HEPA@101')).toBe(false);
    expect(isValidCode('../etc')).toBe(false);
    expect(isValidCode('HEPA!')).toBe(false);
  });

  it('acepta espacios porque se normalizan antes de validar (comportamiento intencional)', () => {
    expect(isValidCode('HEPA 101')).toBe(true);
    expect(normalizeCode('HEPA 101')).toBe('HEPA101');
  });

  it('rechaza códigos vacíos', () => {
    expect(isValidCode('')).toBe(false);
    expect(isValidCode('   ')).toBe(false);
  });
});

describe('initialsOf', () => {
  it('toma la primera letra del nombre y del apellido', () => {
    expect(initialsOf('Ana Lucía Ramírez')).toBe('AR');
    expect(initialsOf('Bruno Estrada')).toBe('BE');
  });

  it('usa las dos primeras letras de un nombre único', () => {
    expect(initialsOf('Cher')).toBe('CH');
  });

  it('devuelve "?" sin nombre', () => {
    expect(initialsOf('')).toBe('?');
    expect(initialsOf(null)).toBe('?');
  });
});

describe('colorFromString', () => {
  it('es determinístico para el mismo código', () => {
    expect(colorFromString('HEPA-101')).toBe(colorFromString('HEPA-101'));
  });

  it('cambia entre códigos distintos', () => {
    expect(colorFromString('HEPA-101')).not.toBe(colorFromString('HEPA-102'));
  });
});
