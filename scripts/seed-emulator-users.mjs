/**
 * Crea las cuentas de prueba del EMULADOR de Auth y les asigna su rol.
 *
 * Solo funciona con los emuladores activos (aborta si no lo están). Crea:
 *   · admin1@hepa.local      (rol admin)
 *   · supervisor1@hepa.local (rol supervisor)
 *   · kiosco1@hepa.local     (rol kiosco, una por tablet)
 *
 * Uso: npm run emu   (en otra terminal)  →  node scripts/seed-emulator-users.mjs
 */
const AUTH_EMULATOR = 'http://127.0.0.1:9099';
const PROJECT = ['demo', 'hepa'].join('-');

/** Cuentas de prueba. Las contraseñas son ficticias y solo del emulador. */
export const TEST_USERS = [
  { email: 'admin1@hepa.local', password: 'AdminDemo123!', role: 'admin' },
  { email: 'supervisor1@hepa.local', password: 'SuperDemo123!', role: 'supervisor' },
  { email: 'kiosco1@hepa.local', password: 'KioscoDemo123!', role: 'kiosco' },
];

/** Comprueba que el emulador de Auth responde. */
async function assertAuthEmulator() {
  try {
    const response = await fetch(`${AUTH_EMULATOR}/emulator/v1/projects/${PROJECT}/config`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } catch (error) {
    console.error('\n⛔ El emulador de Auth no responde en', AUTH_EMULATOR);
    console.error('   Ejecuta primero: npm run emu\n');
    console.error('   Detalle:', error.message, '\n');
    process.exit(1);
  }
}

/** Crea la cuenta si no existe y fija el claim del rol con el Admin SDK. */
async function upsertUser({ email, password, role }) {
  const { initializeApp } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');

  const app = initializeApp({ projectId: PROJECT }, `seed-${role}`);
  const auth = getAuth(app);

  let user;
  try {
    user = await auth.getUserByEmail(email);
  } catch {
    user = await auth.createUser({ email, password, emailVerified: true });
  }

  // Los custom claims los lee Firestore para autorizar (rol del usuario).
  await auth.setCustomUserClaims(user.uid, { role });
  console.log(`  ✓ ${email.padEnd(26)} rol=${role}`);
  return user.uid;
}

async function main() {
  await assertAuthEmulator();
  // El Admin SDK necesita saber que habla con los emuladores.
  process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
  process.env.GCLOUD_PROJECT = PROJECT;

  console.log('\nCreando cuentas de prueba en el emulador…\n');
  const created = [];
  for (const user of TEST_USERS) {
    try {
      await upsertUser(user);
      created.push(user);
    } catch (error) {
      console.error(`  ✗ ${user.email}: ${error.message}`);
    }
  }
  if (created.length > 0) {
    console.log('\nContraseñas (solo emulador):');
    created.forEach((user) => console.log(`  ${user.email}  →  ${user.password}`));
  }
  console.log('');
}

main().catch((error) => {
  console.error('Error:', error.message);
  process.exit(1);
});
