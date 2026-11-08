/**
 * Asigna roles (custom claims) a los usuarios de Firebase Authentication.
 *
 * ⚠️  Usa el Admin SDK con credenciales de servicio. NUNCA se guardan en el
 *     repositorio: se leen de la variable de entorno GOOGLE_APPLICATION_CREDENTIALS
 *     (ruta al JSON descargado de la consola de Firebase).
 *
 * Uso:
 *   # 1) Crear un admin (el primero, a mano, con la guía de docs/SEGURIDAD.md)
 *   node scripts/set-claims.mjs --email admin@hepa.mx --role admin
 *
 *   # 2) Crear la cuenta dedicada de una tablet
 *   node scripts/set-claims.mjs --email kiosco-tablet1@hepa.mx --role kiosco
 *
 *   # 3) Ver el rol actual de un usuario
 *   node scripts/set-claims.mjs --email admin@hepa.mx --show
 *
 *   # 4) Quitar el rol (deja al usuario sin acceso)
 *   node scripts/set-claims.mjs --email alguien@hepa.mx --clear
 *
 *   # 5) Crear el usuario si no existe (necesita --password)
 *   node scripts/set-claims.mjs --email kiosco-2@hepa.mx --role kiosco --create --password "ClaveTemporal123"
 *
 * Los roles válidos son: admin, supervisor, kiosco.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROLES = ['admin', 'supervisor', 'kiosco'];
const PROJECT_ID = 'asistenciabecarioshepa';

/** Lee los argumentos de la línea de comandos. */
function parseArgs(argv) {
  const args = { show: false, clear: false, create: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--show') args.show = true;
    else if (token === '--clear') args.clear = true;
    else if (token === '--create') args.create = true;
    else if (token === '--email') args.email = argv[i + 1], (i += 1);
    else if (token === '--role') args.role = argv[i + 1], (i += 1);
    else if (token === '--password') args.password = argv[i + 1], (i += 1);
  }
  return args;
}

function fail(message) {
  console.error(`\n⛔ ${message}\n`);
  process.exit(1);
}

/** Comprueba que exista el archivo de credenciales antes de inicializar. */
function checkCredentials() {
  const credentialsPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!credentialsPath) {
    fail(`Falta la variable GOOGLE_APPLICATION_CREDENTIALS.

  1. Consola de Firebase → Configuración del proyecto → Cuentas de servicio
  2. "Generar nueva clave privada" y guarda el JSON FUERA del repositorio
  3. En esta terminal:
       $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\\ruta\\fuera\\del\\repo\\serviceAccount.json"`);
  }
  if (!fs.existsSync(credentialsPath)) {
    fail(`No existe el archivo de credenciales: ${credentialsPath}`);
  }
  const repoRoot = process.cwd();
  if (path.resolve(credentialsPath).startsWith(repoRoot)) {
    fail(`El archivo de credenciales está DENTRO del repositorio (${credentialsPath}).
  Muévelo fuera del proyecto y añade la ruta a .gitignore si es necesario.`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.email) fail('Indica --email del usuario.');
  if (!args.show && !args.clear && !args.role) {
    fail('Indica --role admin|supervisor|kiosco, --show o --clear.');
  }
  if (args.role && !ROLES.includes(args.role)) {
    fail(`Rol no válido: ${args.role}. Usa uno de: ${ROLES.join(', ')}`);
  }

  checkCredentials();

  const { initializeApp, cert, applicationDefault } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');

  // `applicationDefault()` toma la ruta de GOOGLE_APPLICATION_CREDENTIALS.
  const app = initializeApp({
    credential: process.env.GOOGLE_APPLICATION_CREDENTIALS
      ? cert(JSON.parse(fs.readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8')))
      : applicationDefault(),
    projectId: PROJECT_ID,
  });
  const auth = getAuth(app);

  let user;
  try {
    user = await auth.getUserByEmail(args.email);
  } catch (error) {
    if (error.code !== 'auth/user-not-found' || !args.create) {
      fail(`No existe el usuario ${args.email}. Usa --create --password "..." para crearlo.`);
    }
    if (!args.password || args.password.length < 8) {
      fail('Para crear el usuario indica --password con al menos 8 caracteres.');
    }
    user = await auth.createUser({ email: args.email, password: args.password, emailVerified: true });
    console.log(`✅ Usuario creado: ${user.uid}`);
  }

  if (args.show) {
    const current = user.customClaims ?? {};
    console.log(`\nUsuario: ${user.email} (${user.uid})`);
    console.log(`Claims actuales: ${JSON.stringify(current)}`);
    console.log(`Rol efectivo: ${current.role ?? '(ninguno)'}\n`);
    process.exit(0);
  }

  const claims = args.clear ? {} : { role: args.role };
  await auth.setCustomUserClaims(user.uid, claims);

  // Forzar el refresco del token para que el nuevo rol aplique de inmediato.
  await auth.revokeRefreshTokens(user.uid);

  console.log(`\n✅ Claims actualizados para ${user.email}`);
  console.log(`   Rol: ${args.clear ? '(sin rol: sin acceso)' : args.role}`);
  console.log('   El usuario debe volver a iniciar sesión para que el rol aplique.\n');
  process.exit(0);
}

main().catch((error) => {
  fail(`Error inesperado: ${error?.message ?? error}`);
});
