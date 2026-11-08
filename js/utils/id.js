/**
 * Utilidades de identificación y validación de códigos personales.
 */
import { CODE_RULES, STORAGE_KEYS } from '../config.js';

/** Normaliza un código: mayúsculas, sin espacios y sin acentos. */
export function normalizeCode(raw) {
  return String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, '')
    .trim();
}

/** Indica si un código cumple el patrón configurado. */
export function isValidCode(code) {
  const normalized = normalizeCode(code);
  return (
    normalized.length >= CODE_RULES.minLength &&
    normalized.length <= CODE_RULES.maxLength &&
    CODE_RULES.pattern.test(normalized)
  );
}

/** Iniciales de un nombre (máximo 2 letras). */
export function initialsOf(name) {
  const words = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

/**
 * Color determinístico a partir de un texto, para el avatar de iniciales.
 * Devuelve un tono HSL estable (mismo código → mismo color).
 */
export function colorFromString(text) {
  const value = String(text ?? '');
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(index);
    hash |= 0;
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue} 62% 38%)`;
}

/**
 * Identificador del dispositivo (kiosco / celular), persistido en localStorage.
 * Sirve para distinguir el origen físico de cada registro.
 */
export function getDeviceId() {
  try {
    const stored = localStorage.getItem(STORAGE_KEYS.deviceId);
    if (stored) return stored;
    const generated = createId('device');
    localStorage.setItem(STORAGE_KEYS.deviceId, generated);
    return generated;
  } catch {
    // Modo privado o almacenamiento bloqueado: identificador efímero.
    return createId('device');
  }
}

/** Genera un identificador único con prefijo legible. */
export function createId(prefix = 'id') {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}
