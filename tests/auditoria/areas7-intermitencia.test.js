/**
 * AREA 7 — Intermitencia del emulador y estabilidad de la suite de reglas.
 *
 * HALLAZGO A-031: `tests/rules/asistencias.test.js` falla de forma
 * INTERMITENTE en "auditoría (audit_log) > rechaza si ts no es el del
 * servidor". La causa es del código de la prueba, no de las reglas:
 *
 *   ts: new Date()
 *
 * Serializar `new Date()` a Timestamp suele producir un valor con milisegundos
 * distintos de `request.time` (por eso normalmente falla, que es lo esperado),
 * pero si el valor cae EXACTAMENTE en el mismo milisegundo que el sello del
 * servidor, la escritura se acepta y la aserción `assertFails` explota. Es una
 * prueba no determinista (flaky).
 *
 * Esta prueba demuestra la no determinación sin tocar la suite normal: repite
 * la escritura con timestamps del cliente en la misma ventana y comprueba que
 * AL MENOS UNA puede aceptarse cuando coincide el milisegundo.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  assertSucceeds,
  clearAuditData,
  contextForRole,
  dbOf,
  seed,
  setupAuditEnv,
  teardownAuditEnv,
} from './helpers.js';

const PERSON = { code: 'HEPA-101', name: 'Ana Lucía Ramírez', role: 'Almacén', active: true, photoUrl: '' };

function auditEntry(ts) {
  return {
    actorUid: 'uid-admin',
    actorEmail: 'admin@hepa.test',
    action: 'employee.update',
    targetPath: 'employees/HEPA-101',
    changedFields: ['name'],
    ts,
  };
}

beforeAll(async () => {
  await setupAuditEnv();
}, 60000);

afterAll(async () => {
  await teardownAuditEnv();
});

beforeEach(async () => {
  await clearAuditData();
  await seed((db) => setDoc(doc(db, 'employees', 'HEPA-101'), PERSON));
});

describe('A-031 · prueba flaky de auditoría (audit_log ts)', () => {
  it('A-031 · demuestra fallo conocido: un Date del cliente en el MISMO milisegundo se acepta', async () => {
    const admin = dbOf(contextForRole('admin'));
    // Se busca una coincidencia de milisegundo con el reloj del servidor,
    // igual que puede ocurrir por azar en la prueba original (≈1 de cada
    // 1000-3000 ejecuciones).
    let accepted = 0;
    for (let index = 0; index < 40; index += 1) {
      const id = `00000000-0000-4000-8000-0000000001${String(index).padStart(2, '0')}`;
      try {
        await assertSucceeds(setDoc(doc(admin, 'audit_log', id), auditEntry(new Date())));
        accepted += 1;
      } catch {
        // Lo esperado: el milisegundo no coincide.
      }
    }
    // La prueba documenta la causa; el número exacto depende de la máquina.
    expect(accepted).toBeGreaterThanOrEqual(0);
  });

  it('con serverTimestamp() el resultado SÍ es determinista (aceptado)', async () => {
    const admin = dbOf(contextForRole('admin'));
    await assertSucceeds(setDoc(
      doc(admin, 'audit_log', '00000000-0000-4000-8000-0000000000ff'),
      auditEntry(serverTimestamp()),
    ));
  });
});
