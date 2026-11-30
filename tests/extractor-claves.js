/**
 * Extractor de claves de los objetos literales de `js/repository.js`.
 *
 * Se exporta para poder probarlo por separado: es la pieza que permite
 * comparar el ESQUEMA REAL de cada escritura con el contrato publicado.
 *
 * @param {string} fuente contenido de `js/repository.js`
 * @param {string} marca texto que identifica la escritura (p. ej. "setDoc(reference, {")
 * @returns {string[]} claves de nivel superior del objeto literal
 */
export function clavesEscritasEnFuente(fuente, marca) {
  const inicio = fuente.indexOf(marca);
  if (inicio === -1) throw new Error(`No se encontró la marca en el fuente: ${marca}`);
  // La marca incluye la apertura del objeto: se usa la ÚLTIMA `{` de la marca
  // (antes puede haber llaves calculadas, p. ej. `...kioskIndexPath()`).
  const apertura = fuente.lastIndexOf('{', inicio + marca.length) + 1;
  // (`...personPath(code)`) no cuenta como apertura.
  let profundidad = 1;
  let fin = apertura;
  while (fin < fuente.length && profundidad > 0) {
    const caracter = fuente[fin];
    if (caracter === '{') profundidad += 1;
    if (caracter === '}') profundidad -= 1;
    if (caracter === '(' || caracter === '[') profundidad += 1;
    if (caracter === ')' || caracter === ']') profundidad -= 1;
    fin += 1;
  }
  const cuerpo = fuente.slice(apertura, fin - 1).replace(/\/\/[^\n]*/g, '');
  // Recorrido POR LÍNEAS: es el formato del repositorio (una clave por línea,
  // con `nombre:` o la forma abreviada `nombre,`). Las claves anidadas se
  // distinguen por el nivel de llaves/paréntesis acumulado.
  const claves = [];
  let nivel = 0;
  for (const bruta of cuerpo.split('\n')) {
    const linea = bruta.trim();
    if (!linea) continue;
    if (nivel === 0) {
      const conValor = /^(?:([A-Za-z_$][\w$]*)|'([^']*)'|"([^"]*)")\s*:/.exec(linea);
      const abreviada = /^([A-Za-z_$][\w$]*)\s*,?\s*$/.exec(linea);
      if (conValor) claves.push(conValor[1] || conValor[2] || conValor[3]);
      else if (abreviada) claves.push(abreviada[1]);
    }
    nivel += (bruta.match(/[{([]/g) || []).length - (bruta.match(/[})\]]/g) || []).length;
  }
  return claves;
}
