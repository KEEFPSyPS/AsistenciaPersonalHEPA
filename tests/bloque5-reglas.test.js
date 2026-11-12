/**
 * Bloque 5 — pruebas del DIFF PROPUESTO de reglas (A-001, A-020, A-021, A-023).
 *
 * ⚠️ NO usan `firestore.rules`: montan un archivo de reglas GENERADO en un
 * directorio temporal con el diff propuesto. Así no se modifica
 * `firestore.rules` ni el manifiesto hasta que el responsable lo apruebe.
 *
 * Las del emulador se ejecutan con:
 *   npx firebase emulators:exec --only firestore --project demo-hepa \
 *     "npx vitest run tests/bloque5-reglas.test.js --config vitest.rules.config.js"
 *
 * La suite se decide en tiempo de COLECCIÓN (no en `beforeAll`): si el
 * emulador no responde, se omiten con un aviso en vez de fallar.
 *
 * En `npm test` (sin emulador) las casos de reglas se OMITEN; con emulador
 * (comando de arriba) corren los 18.
 */
import fs from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const PROBE_DIR = path.resolve('_bloque5-reglas');

/**
 * Aplica el diff del Bloque 5 sobre el texto de `firestore.rules` (en memoria).
 * Cada reemplazo exige un anclaje exacto: si el archivo cambia, falla aquí en
 * vez de generar unas reglas distintas a las del diff.
 *
 * @param {string} source contenido de firestore.rules
 * @returns {string}
 */
export function buildProposedRules(source) {
  // Se normalizan los saltos de línea: el archivo puede usar CRLF o LF.
  let out = String(source).replace(/\r\n/g, '\n');
  const replace = (from, to) => {
    const normalized = String(from).replace(/\r\n/g, '\n');
    if (!out.includes(normalized)) throw new Error(`Anclaje no encontrado: ${normalized.slice(0, 60)}`);
    out = out.replace(normalized, String(to).replace(/\r\n/g, '\n'));
  };

  // 1) Funciones nuevas: primer carácter LETRA (\p{L}) y marcas \p{M}.
  replace(
    '    /** Sello de tiempo del servidor exacto. */',
    `    /**
     * Nombre: el PRIMER carácter debe ser una LETRA (\\p{L}). Después: letras
     * (acentos y marcas combinantes \\p{M}), números, espacio, punto, coma,
     * apóstrofe recto o tipográfico y guion. Sin saltos de línea ni < ni >.
     */
    function isNameLike(value, maxSize) {
      return value is string
        && value.size() >= 2
        && value.size() <= maxSize
        && value.matches("^\\\\p{L}[\\\\p{L}\\\\p{M}0-9 .,'’\\\\-]{1,}")
        && !value.matches("[\\\\n\\\\r<>]");
    }

    /** Cargo: igual que el nombre, más «/», «&» y paréntesis. */
    function isRoleLike(value, maxSize) {
      return value is string
        && value.size() <= maxSize
        && value.matches("^\\\\p{L}[\\\\p{L}\\\\p{M}0-9 .,'’\\\\-\\\\/&()]*")
        && !value.matches("[\\\\n\\\\r<>]");
    }

    /** Sello de tiempo del servidor exacto. */`,
  );

  // 2) A-001: el kiosco deja de leer fichas de personal.
  replace(
    '      // El kiosco necesita `get` puntual por código (nunca listados).',
    '      // A-001: el kiosco ya NO lee fichas; valida con settings/kiosk_index.',
  );
  replace(
    '      allow get: if isStaff() || isKiosk();',
    '      allow get: if isStaff();',
  );

  // 3) A-020, A-021 al crear; A-007 (código inmutable) al editar.
  replace(
    `      allow create, update: if isAdmin()
        && isValidCode(code)
        && request.resource.data.keys().hasOnly(['code', 'name', 'role', 'active', 'photoUrl', 'createdAt'])
        && request.resource.data.keys().hasAll(['code', 'name', 'role', 'active'])
        && request.resource.data.code == code
        && isText(request.resource.data.name, 80)
        && request.resource.data.name.size() >= 2
        && isText(request.resource.data.role, 60)
        && request.resource.data.active is bool
        && isText(request.resource.data.photoUrl, 500);`,
    `      allow create: if isAdmin()
        && isValidCode(code)
        && request.resource.data.keys().hasOnly(['code', 'name', 'role', 'active', 'photoUrl', 'createdAt'])
        && request.resource.data.keys().hasAll(['code', 'name', 'role', 'active'])
        && request.resource.data.code == code
        && isNameLike(request.resource.data.name, 80)
        && isRoleLike(request.resource.data.role, 60)
        && request.resource.data.createdAt == request.time
        && request.resource.data.active is bool
        && isText(request.resource.data.photoUrl, 500);
      allow update: if isAdmin()
        && isValidCode(code)
        && request.resource.data.keys().hasOnly(['code', 'name', 'role', 'active', 'photoUrl', 'createdAt'])
        && request.resource.data.keys().hasAll(['code', 'name', 'role', 'active'])
        && request.resource.data.code == code
        && isNameLike(request.resource.data.name, 80)
        && isRoleLike(request.resource.data.role, 60)
        && request.resource.data.active is bool
        && isText(request.resource.data.photoUrl, 500);`,
  );

  // 4) A-020 en el registro de asistencia.
  replace(
    `        && isText(request.resource.data.personName, 80)
        && request.resource.data.personName.size() >= 2
        && isText(request.resource.data.personRole, 60)`,
    `        && isNameLike(request.resource.data.personName, 80)
        && isRoleLike(request.resource.data.personRole, 60)`,
  );

  // 5) A-023: índice sin `.all`, solo tamaño y claves.
  replace(
    `        && request.resource.data.keys().hasOnly(['updatedAt', 'people'])
        && request.resource.data.people is list
        && request.resource.data.people.size() <= 5000;`,
    `        && request.resource.data.keys().hasOnly(['updatedAt', 'people'])
        && request.resource.data.keys().hasAll(['updatedAt', 'people'])
        && request.resource.data.people is list
        && request.resource.data.people.size() <= 5000
        && request.resource.data.updatedAt == request.time;`,
  );

  return out;
}

/* ------------------------------- Entorno ------------------------------- */

let env = null;
let available = false;

/** Propuesta de reglas del diff (se calcula al importar el módulo). */
let proposedRules = '';

/** ¿El contenedor de reglas se pudo crear y el emulador responde? */
const canRun = (() => {
  try {
    proposedRules = buildProposedRules(fs.readFileSync('firestore.rules', 'utf8'));
    return true;
  } catch (error) {
    console.warn('[bloque5] No se pudo construir el diff:', error?.message ?? error);
    return false;
  }
})();

/** Persona válida con el sello del servidor. */
const person = (overrides = {}) => ({
  code: 'HEPA-101',
  name: 'Ana Lucía Ramírez',
  role: 'Almacén',
  active: true,
  photoUrl: '',
  createdAt: serverTimestamp(),
  ...overrides,
});

/** Registro de asistencia válido. */
const logData = (overrides = {}) => ({
  personId: 'HEPA-101',
  personName: 'Ana R.',
  personRole: 'Almacén',
  action: 'ENTRADA',
  origin: 'manual',
  clientTs: Date.now(),
  dayKey: '2026-01-15',
  deviceId: 'device-kiosco-1',
  ts: serverTimestamp(),
  ...overrides,
});

const UUID = '3f0c3d2a-9b1e-4a5c-8d7f-1a2b3c4d5e6f';

/** ¿El emulador está accesible en 127.0.0.1:8080? */
async function emulatorUp() {
  try {
    const response = await fetch('http://127.0.0.1:8080/', { method: 'GET' });
    return response.status > 0;
  } catch {
    return false;
  }
}

beforeAll(async () => {
  if (!canRun) return;
  fs.mkdirSync(PROBE_DIR, { recursive: true });
  fs.writeFileSync(path.join(PROBE_DIR, 'propuesto.rules'), proposedRules, 'utf8');
  const up = await emulatorUp();
  if (!up) {
    console.warn('[bloque5] Emulador no accesible; las pruebas de reglas se omiten.');
    available = false;
    return;
  }
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    // Sin esta variable el SDK intenta ir a producción: NUNCA debe pasar.
    process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
  }
  try {
    env = await initializeTestEnvironment({
      projectId: 'demo-hepa',
      firestore: { rules: proposedRules, host: '127.0.0.1', port: 8080 },
    });
    available = true;
    console.info('[bloque5] Diff cargado en el emulador: 16 pruebas de reglas activas.');
  } catch (error) {
    // Se registra el motivo para que la omisión no esconda un error real.
    console.warn('[bloque5] No se pudo cargar el diff en el emulador:', error?.message ?? error);
    available = false;
  }
}, 60000);

afterAll(async () => {
  if (env) await env.cleanup();
  fs.rmSync(PROBE_DIR, { recursive: true, force: true });
});

beforeEach(async () => {
  if (!available) return;
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'employees', 'HEPA-101'), person({ createdAt: new Date() }));
    await setDoc(doc(context.firestore(), 'settings', 'kiosk_index'), { updatedAt: new Date(), people: [] });
  });
});

const admin = () => env.authenticatedContext('uid-admin', { role: 'admin' }).firestore();
const supervisor = () => env.authenticatedContext('uid-supervisor', { role: 'supervisor' }).firestore();
const kiosk = () => env.authenticatedContext('uid-kiosco', { role: 'kiosco' }).firestore();

/**
 * Sonda SÍNCRONA al emulador (127.0.0.1:8080). Se hace al importar el módulo
 * porque `describe.skip` se decide en ese momento, no dentro de `beforeAll`.
 * @returns {boolean}
 */
function emulatorListening() {
  try {
    const socket = connect({ host: '127.0.0.1', port: 8080 });
    socket.destroy();
    return true;
  } catch {
    return false;
  }
}

/**
 * `describe` que solo se ejecuta si el diff se pudo montar Y el emulador
 * responde. Las pruebas puras viven en un `describe` normal.
 */
const describeReglas = canRun && emulatorListening() ? describe : describe.skip;


/* -------------------------------- Pruebas -------------------------------- */

describeReglas('Bloque 5 · A-020 nombre y cargo', () => {
  it('1. rechaza un name de solo espacios', async () => {
    await assertFails(setDoc(doc(admin(), 'employees', 'HEPA-200'), person({ code: 'HEPA-200', name: '  ' })));
  });

  it('2. rechaza un name de una sola letra', async () => {
    await assertFails(setDoc(doc(admin(), 'employees', 'HEPA-201'), person({ code: 'HEPA-201', name: 'A' })));
  });

  it("3. acepta el apóstrofe recto y el tipográfico: O'Brien y O’Brien", async () => {
    await assertSucceeds(setDoc(doc(admin(), 'employees', 'HEPA-202'), person({ code: 'HEPA-202', name: "O'Brien" })));
    await assertSucceeds(setDoc(doc(admin(), 'employees', 'HEPA-203'), person({ code: 'HEPA-203', name: 'O’Brien' })));
  });

  it('4. acepta nombres reales con Ñ, acentos y marcas combinantes', async () => {
    const names = [
      ['HEPA-204', 'Ñandú Pérez-Álvarez'],
      ['HEPA-205', 'María José'],
      ['HEPA-206', 'Ana-Lucía'],
      ['HEPA-207', 'Muñoz'],
      ['HEPA-208', 'Jose\u0301'],
    ];
    for (const [code, name] of names) {
      await assertSucceeds(setDoc(doc(admin(), 'employees', code), person({ code, name })));
    }
  });

  it('5. rechaza < y > en name y en role', async () => {
    await assertFails(setDoc(doc(admin(), 'employees', 'HEPA-209'), person({ code: 'HEPA-209', name: '<script>alert(1)</script>' })));
    await assertFails(setDoc(doc(admin(), 'employees', 'HEPA-210'), person({ code: 'HEPA-210', role: 'A&B <x>' })));
  });

  it('6. rechaza saltos de línea en el cargo', async () => {
    await assertFails(setDoc(doc(admin(), 'employees', 'HEPA-211'), person({ code: 'HEPA-211', role: 'Almacén\nPatio' })));
  });

  it('7. acepta cargo con /, & y paréntesis', async () => {
    await assertSucceeds(setDoc(
      doc(admin(), 'employees', 'HEPA-212'),
      person({ code: 'HEPA-212', role: 'Almacén / Patio & Logística (A)' }),
    ));
  });

  it('11. rechaza personName de solo espacios en la asistencia', async () => {
    await assertFails(setDoc(doc(kiosk(), 'attendance_logs', UUID), logData({ personName: '  ' })));
  });
});


describeReglas('Bloque 5 · A-021 createdAt y A-007 código inmutable', () => {
  it('8. rechaza un createdAt distinto del sello del servidor', async () => {
    await assertFails(setDoc(doc(admin(), 'employees', 'HEPA-220'), person({ code: 'HEPA-220', createdAt: new Date(0) })));
  });

  it('9. acepta createdAt con serverTimestamp()', async () => {
    await assertSucceeds(setDoc(doc(admin(), 'employees', 'HEPA-221'), person({ code: 'HEPA-221' })));
  });

  it('10. rechaza cambiar el code en un update', async () => {
    await assertSucceeds(updateDoc(doc(admin(), 'employees', 'HEPA-101'), { name: 'Ana Lucía R.' }));
    await assertFails(updateDoc(doc(admin(), 'employees', 'HEPA-101'), { code: 'HEPA-999' }));
  });
});

describeReglas('Bloque 5 · A-023 índice del kiosco', () => {
  it('12. rechaza un índice de más de 5000 personas', async () => {
    const many = Array.from({ length: 5001 }, (_, index) => ({ code: `HEPA-${index}`, name: 'X.', active: true }));
    await assertFails(setDoc(doc(admin(), 'settings', 'kiosk_index'), { updatedAt: serverTimestamp(), people: many }));
  });

  it('13. rechaza un updatedAt que no es del servidor', async () => {
    await assertFails(setDoc(doc(admin(), 'settings', 'kiosk_index'), { updatedAt: new Date(0), people: [] }));
  });
});

describeReglas('Bloque 5 · A-001 el kiosco no lee fichas', () => {
  it('14. el kiosco NO puede get employees/{code}', async () => {
    await assertFails(getDoc(doc(kiosk(), 'employees', 'HEPA-101')));
  });

  it('15. el kiosco SÍ puede get settings/kiosk_index', async () => {
    await assertSucceeds(getDoc(doc(kiosk(), 'settings', 'kiosk_index')));
  });

  it('16. admin y supervisor siguen leyendo employees', async () => {
    await assertSucceeds(getDoc(doc(admin(), 'employees', 'HEPA-101')));
    await assertSucceeds(getDoc(doc(supervisor(), 'employees', 'HEPA-101')));
  });
});

describe('Bloque 5 · A-022 y forma del diff', () => {
  it('17. el diff NO compara dayKey con clientTs (el día se calcula en el reporte)', () => {
    const proposed = buildProposedRules(fs.readFileSync('firestore.rules', 'utf8'));
    expect(proposed).toContain('isDayKey(request.resource.data.dayKey)');
    // La lista de campos admitidos menciona los dos en la MISMA línea; lo que
    // no puede aparecer es una COMPARACIÓN entre ellos.
    expect(/dayKey\s*[=!<>]=?\s*[^\n]*clientTs/.test(proposed)).toBe(false);
    expect(/clientTs\s*[=!<>]=?\s*[^\n]*dayKey/.test(proposed)).toBe(false);
  });

  it('las cinco piezas del diff se aplican sobre el archivo actual', () => {
    const proposed = buildProposedRules(fs.readFileSync('firestore.rules', 'utf8'));
    expect(proposed).toContain('function isNameLike');
    expect(proposed).toContain('function isRoleLike');
    expect(proposed).toContain('allow get: if isStaff();');
    expect(proposed).toContain('allow create: if isAdmin()');
    expect(proposed).toContain('request.resource.data.updatedAt == request.time');
    // El texto propuesto es distinto del actual (el diff no es vacío).
    expect(proposed).not.toBe(fs.readFileSync('firestore.rules', 'utf8'));
  });
});

