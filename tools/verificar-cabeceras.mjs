/**
 * Comprueba que la CSP (y el resto de cabeceras de seguridad) que sirve un
 * sitio sean EXACTAMENTE las de `firebase.json`, comparando byte a byte.
 *
 * Uso (solo LECTURA: una petición GET a la portada del sitio):
 *
 *   node tools/verificar-cabeceras.mjs https://asistenciabecarioshepa.web.app/
 *
 * También acepta un servidor local, que es como se usa en las pruebas:
 *
 *   node tools/verificar-cabeceras.mjs http://127.0.0.1:5204/
 *
 * Se comparan los valores de `firebase.json` que Hosting aplica a TODAS las
 * rutas (la entrada `"source": "**"`): Content-Security-Policy,
 * Permissions-Policy, X-Content-Type-Options, Referrer-Policy,
 * Strict-Transport-Security, X-Frame-Options, COOP y CORP.
 *
 * No modifica nada y no forma parte de ningún flujo automático.
 */
import fs from 'node:fs';

/** Cabeceras de la entrada `**` de firebase.json que se comparan. */
export const CABECERAS_A_COMPARAR = Object.freeze([
  'content-security-policy',
  'permissions-policy',
  'x-content-type-options',
  'referrer-policy',
  'strict-transport-security',
  'x-frame-options',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
]);

/**
 * Extrae de `firebase.json` las cabeceras de la regla que aplica a todo.
 * @param {object} config contenido de firebase.json
 * @returns {Record<string, string>} nombre en minúsculas → valor
 */
export function cabecerasDeFirebaseJson(config) {
  const reglas = config?.hosting?.headers ?? [];
  const global = reglas.find((regla) => regla?.source === '**');
  const resultado = {};
  (global?.headers ?? []).forEach((cabecera) => {
    if (cabecera?.key) resultado[String(cabecera.key).toLowerCase()] = String(cabecera.value);
  });
  return resultado;
}

/**
 * Compara las cabeceras esperadas con las recibidas.
 *
 * @param {Record<string,string>} esperadas de `cabecerasDeFirebaseJson`
 * @param {Headers|Record<string,string>} recibidas
 * @returns {{ok: boolean, diferencias: string[]}}
 */
export function compararCabeceras(esperadas, recibidas) {
  const leer = (nombre) => (typeof recibidas?.get === 'function' ? recibidas.get(nombre) : recibidas?.[nombre]);
  const diferencias = [];
  CABECERAS_A_COMPARAR.forEach((nombre) => {
    if (!(nombre in esperadas)) return;
    const real = leer(nombre);
    if (real === null || real === undefined) {
      diferencias.push(`${nombre}: NO se recibe (firebase.json sí la define)`);
    } else if (real !== esperadas[nombre]) {
      diferencias.push(`${nombre}: distinta de firebase.json\n    esperada: ${esperadas[nombre]}\n    recibida: ${real}`);
    }
  });
  return { ok: diferencias.length === 0, diferencias };
}

/** Ejecuta la comprobación contra una URL (solo lectura). */
export async function verificar(url) {
  const config = JSON.parse(fs.readFileSync('firebase.json', 'utf8'));
  const esperadas = cabecerasDeFirebaseJson(config);
  const respuesta = await fetch(url, { method: 'GET', redirect: 'follow' });
  const { ok, diferencias } = compararCabeceras(esperadas, respuesta.headers);
  console.log(`\n${ok ? '✅' : '⛔'} Cabeceras de ${url} (HTTP ${respuesta.status})`);
  if (ok) {
    console.log('   Coinciden byte a byte con firebase.json:');
    CABECERAS_A_COMPARAR.filter((nombre) => nombre in esperadas).forEach((nombre) => {
      console.log(`   · ${nombre}`);
    });
  } else {
    diferencias.forEach((diferencia) => console.error(`   · ${diferencia}`));
  }
  return ok;
}

const esPrincipal = process.argv[1]?.replace(/\\/g, '/').endsWith('tools/verificar-cabeceras.mjs');
if (esPrincipal) {
  const url = process.argv[2];
  if (!url) {
    console.error('Uso: node tools/verificar-cabeceras.mjs <url>');
    process.exit(1);
  }
  const ok = await verificar(url).catch((error) => {
    console.error('No se pudo comprobar:', error.message);
    return false;
  });
  // `process.exitCode` en lugar de `process.exit()`: en Windows, cerrar el
  // proceso mientras fetch aún libera sockets aborta la librería de Node.
  process.exitCode = ok ? 0 : 1;
}
