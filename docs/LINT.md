# ESLint: avisos «antes» y configuración

## 0. Resultado

| Momento | Archivos | Errores | Avisos |
|---|---|---|---|
| `212868f` (antes de introducir ESLint) | 98 | **53** | 0 |
| `18364be` (tras corregirlos) | 115 | 0 | 0 |
| Hoy (`HEAD 80b9582` + trabajo actual) | — | **0** | **0** |

Errores «antes» por regla (medidos, no estimados):

| Regla | Errores |
|---|---|
| `no-unsanitized/property` | 28 |
| `no-unused-vars` | 19 |
| `no-undef` | 5 |
| `no-useless-catch` | 1 |
| **Total** | **53** |

De los 5 `no-undef`, uno era el fallo real de producción
(`subscribeLeaves is not defined` al abrir «Registros»).

## 1. Cómo se reconstruyó el «antes» (sin tocar el árbol de trabajo)

```bash
# Fuera del proyecto, en %TEMP%
git archive --format=zip -o %TEMP%\hepa-212868f.zip 212868f
Expand-Archive -LiteralPath %TEMP%\hepa-212868f.zip -DestinationPath %TEMP%\hepa-baseline-212868f
# node_modules por junction (la CLI vive en el proyecto)
New-Item -ItemType Junction -Path %TEMP%\hepa-baseline-212868f\node_modules -Target <proyecto>\node_modules
# Recuento con la MISMA configuración plana actual
node %TEMP%\hepa-baseline-212868f\lint-count.mjs %TEMP%\hepa-baseline-212868f <proyecto>\eslint.config.mjs
```

El mismo recuento sobre `18364be` (después de las correcciones) da **0 errores**
en 115 archivos. Se usó `git archive` (nunca `stash`/`checkout`/`reset`) y todo
ocurre en `%TEMP%`.

## 2. Configuración (plana, ESLint 9)

`eslint.config.mjs`. Reglas clave en **error** (no aviso):

- `no-undef`, `no-unused-vars`, `no-redeclare`, `no-unreachable`,
  `no-use-before-define`, `valid-typeof`, `no-fallthrough`…
- `no-unsanitized/method`, `no-unsanitized/property`
- `security/detect-eval-with-expression`, `security/detect-unsafe-regex`,
  `security/detect-disable-mustache-escape`, `security/detect-no-csrf-before-method-override`,
  `security/detect-pseudoRandomBytes`, `security/detect-buffer-noassert`.

### Orden de los bloques (el fallo que había)

En la configuración plana el **último** bloque que casa con un archivo manda.
El bloque de `js/pwa/register-sw.js` va **después** del bloque general de
`js/**/*.js`. Antes no declaraba `rules` ni `plugins`, así que ese archivo
perdía `no-undef` y el resto: una salvaguarda **debilitada en silencio**.
Ahora el bloque declara el mismo `baseRules` y los mismos plugins, y solo
**amplía** los globals (añade los de service worker).
`tests/eslint-config.test.js` (8 pruebas) lo comprueba para la app, las pruebas,
las herramientas y ese archivo.

## 3. Dónde se ejecuta el lint

- `pretest` → `npm run lint && npm run verify:encoding` (antes de `npm test`).
- `build:prod` → `npm run lint && npm run verify:encoding && npm run build`
  (explícito, sin depender de `pre*` de npm).
- `predeploy:*` → `npm run lint`.
