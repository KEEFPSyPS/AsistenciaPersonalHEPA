/**
 * Indica si un formulario del panel tiene datos SIN GUARDAR (A-043).
 *
 * Antes de recargar por una actualización se comprueba esto: un alta o una
 * edición a medias no debe perderse sola.
 *
 * @param {Document} [doc] documento (por defecto `document`)
 * @returns {boolean}
 */
export function hasUnsavedFormData(doc = globalThis.document) {
  if (!doc) return false;
  const ids = ['person-form', 'record-form', 'device-form'];
  for (const id of ids) {
    const form = doc.getElementById?.(id);
    if (!form) continue;
    const fields = Array.from(form.querySelectorAll?.('input, textarea, select') ?? []);
    const dirty = fields.some((field) => {
      if (field.type === 'checkbox' || field.type === 'radio') return false;
      return String(field.value ?? '').trim() !== '';
    });
    if (dirty) return true;
  }
  return false;
}

/** Texto del aviso al pedir confirmación antes de recargar. */
export const RELOAD_CONFIRM_MESSAGE =
  'Hay un formulario con datos sin guardar. Si recargas ahora se perderán. ¿Actualizar de todas formas?';
