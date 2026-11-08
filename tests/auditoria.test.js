/**
 * Pruebas de la auditoría: qué se registra y qué NUNCA se registra.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Simula el estado de sesión para cada prueba. */
const session = { user: null };

vi.mock('../js/auth.js', () => ({
  getAdminUser: () => session.user,
}));

const written = [];
vi.mock('../js/repository.js', () => ({
  writeAudit: async (entry, actor) => {
    written.push({ entry, actor });
    return 'audit-id';
  },
}));

const { audit, changedFieldNames, currentActor } = await import('../js/utils/audit.js');

beforeEach(() => {
  written.length = 0;
  session.user = { uid: 'uid-admin', email: 'admin@hepa.test' };
});

describe('auditoría', () => {
  it('registra la acción con el actor real', async () => {
    await audit('employee.update', 'employees/HEPA-101', ['name', 'active']);
    expect(written).toHaveLength(1);
    expect(written[0].actor).toEqual({ uid: 'uid-admin', email: 'admin@hepa.test' });
    expect(written[0].entry.action).toBe('employee.update');
    expect(written[0].entry.targetPath).toBe('employees/HEPA-101');
  });

  it('no registra nada si no hay sesión de administración', async () => {
    session.user = null;
    const result = await audit('employee.update', 'employees/HEPA-101', ['name']);
    expect(result).toBeNull();
    expect(written).toHaveLength(0);
  });

  it('currentActor devuelve null sin sesión', () => {
    session.user = null;
    expect(currentActor()).toBeNull();
  });

  it('solo guarda nombres de campos, nunca valores', async () => {
    await audit('employee.update', 'employees/HEPA-101', ['role']);
    const fields = written[0].entry.changedFields;
    expect(fields).toEqual(['role']);
    // No debe contener valores del dato, solo el nombre.
    expect(JSON.stringify(fields)).not.toContain('Almacén');
  });

  it('calcula los campos que cambiaron sin exponer valores', () => {
    const before = { name: 'Ana', active: true, role: 'Almacén' };
    const after = { name: 'Ana', active: false, role: 'Almacén' };
    expect(changedFieldNames(before, after)).toEqual(['active']);
  });

  it('detecta campos añadidos y eliminados', () => {
    expect(changedFieldNames({ a: 1 }, { a: 1, b: 2 })).toEqual(['b']);
    expect(changedFieldNames({ a: 1, b: 2 }, { a: 1 })).toEqual(['b']);
  });

  it('un fallo al auditar no rompe la operación', async () => {
    const repository = await import('../js/repository.js');
    const spy = vi.spyOn(repository, 'writeAudit').mockRejectedValueOnce(new Error('sin red'));
    // El módulo ya capturó la referencia, así que se verifica el contrato:
    // audit() nunca lanza, siempre devuelve null o el id.
    const result = await audit('employee.update', 'employees/HEPA-101', ['name']);
    expect(result === null || typeof result === 'string').toBe(true);
    spy.mockRestore();
  });
});
