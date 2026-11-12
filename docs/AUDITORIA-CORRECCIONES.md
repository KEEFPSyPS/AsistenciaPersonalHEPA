# AUDITORÍA — correcciones por bloques

Estado de ejecución del plan aprobado. Un commit por bloque; `npm test`,
`npm run test:rules` y `npm run test:scripts` en verde al final de cada bloque.

Leyenda: **corregido** · **pendiente** · **pendiente de tu OK** (Bloques 4 y 5).

---

## Bloque 1 — Higiene

### 1.1 Por qué aparecía `M firestore.indexes.json` (demostrado)

**Respuesta corta:** lo reescribió `firebase init firestore` (o
`firebase init`, que incluye Firestore) durante la **Fase 6**, en su primer
paso, **antes** de preguntar nada: descargó del servidor los índices existentes
y guardó ese listado **sin salto de línea final** en `firestore.indexes.json`.
No fue un comando del proyecto, no fue el emulador y no fue esta auditoría.

Pruebas, una por una:

1. **El estado es una reescritura distinta, no una edición parcial.**

   ```
   $ git --no-pager diff --stat -- firestore.indexes.json
    firestore.indexes.json | 17 +----------------
    1 file changed, 1 insertion(+), 16 deletions(-)
   ```

   El diff elimina los tres últimos índices (`permisos.fecha`,
   `incapacidades.inicio`, `audit_log.ts`), sustituye `}` por `}` **sin salto de
   línea final** (`\ No newline at end of file`) y **no cambia ni un byte** de
   los cuatro primeros (tampoco el sangrado, que en `JSON.stringify(x, null, 2)`
   sería `"fieldPath": "dayKey"` con espacio y aquí sigue siendo
   `{ "fieldPath": "dayKey", ... }`). Es decir: no salió de un `JSON.stringify`
   del proyecto; es plantilla del CLI.

2. **No hay commit que lo cambie.**

   ```
   $ git --no-pager log --oneline -- firestore.indexes.json
   d4e6ebb Fase 5.1: reglas de Firestore de minimo privilegio con pruebas en el emulador
   $ git --no-pager show 5ce3166 --stat
    README.md | integrity.manifest.json | package.json | scripts/guard-deploy.mjs |
    scripts/integrity-check.mjs | scripts/integrity-update.mjs |
    scripts/test-production-scripts.mjs | scripts/verify-access.mjs
   ```

   El commit `5ce3166` («Integridad de firebase.json, indices y reglas») **no
   toca** `firestore.indexes.json`: solo añade el manifiesto y el guard. El
   archivo con **7** índices nunca se confirmó; el único commit que lo escribió
   es `d4e6ebb` (7 índices, 52 líneas), así que el índice de git (y por tanto
   `git status`) tiene 7 y el disco 4.

3. **El reflog no registra ninguna operación sobre el archivo.** El reflog solo
   tiene `commit`, `checkout` y `reset`; no hay `stash`, ni `checkout -- <ruta>`,
   ni `restore`. Un cambio sin operación de git solo puede venir de un proceso
   externo que escribió en el disco.

4. **El historial de PowerShell sí registra la Fase 6.** Al final de la sesión
   de la Fase 6 (líneas 6229-6230 de `ConsoleHost_history.txt`) están
   `firebase deploy --only firestore` y `firebase deploy --only hosting,firestore`,
   y la sesión siguiente (la auditoría) empieza con `npm test` en rojo por este
   archivo (A-009). No hay ninguna otra herramienta del proyecto que escriba
   `firestore.indexes.json` (`grep` de `writeFile` sobre `scripts/` y `tools/`:
   solo `integrity-update.mjs`, que escribe `integrity.manifest.json`).

5. **El código del CLI confirma el mecanismo.** En
   `node_modules/firebase-tools/lib/init/features/firestore/indexes.js`:

   ```js
   DEFAULT_INDEXES_FILE = "firestore.indexes.json";
   info.indexes = INDEXES_TEMPLATE;                    // plantilla: { "indexes": [], "fieldOverrides": [] }
   if (setup.projectId) {
     const downloadIndexes = await getIndexesFromConsole(setup.projectId, info.databaseId);
     if (downloadIndexes) { info.indexes = downloadIndexes;
       logBullet(`Downloaded the existing Firestore indexes from the Firebase console`); }
   }
   info.writeIndexes = await config.confirmWriteProjectFile(info.indexesFilename, info.indexes);
   ```

   `getIndexesFromConsole()` hace `listIndexes` + `listFieldOverrides` y los
   vuelca con `JSON.stringify(..., null, 2)` **sin `\n` final**: exactamente el
   formato que hoy está en el disco. Si la descarga falla con 404 o con
   «is not a Firestore enabled project», escribe la plantilla
   `{ "indexes": [], "fieldOverrides": [] }` — el contenido que el Bloque 1.2
   fija como definitivo.

6. **Descartado el emulador como causa:** ni `firebase emulators:start` ni
   `emulators:exec` escriben `firestore.indexes.json` (`grep` de
   `writeFile`/`indexes.json` en `lib/emulator/`: nada; el CLI solo lo **lee**
   con `loadCJSON` al desplegar). Lo único que genera el emulador es
   `firestore-debug.log` (ignorado por git).

7. **Descartado un `JSON.stringify` del proyecto:** comprobado en esta sesión,
   `JSON.stringify(JSON.parse(contenido), null, 2)` produce **33 inserciones y
   24 borrados** (reindenta los cuatro índices, los expande a varias líneas y
   añade `\n` final), mientras que el estado real es **1 inserción y 16
   borrados**. Son reescrituras distintas.

**Qué se hace para evitarlo**

- `firestore.indexes.json` queda, en este bloque, en su forma canónica
  `{ "indexes": [], "fieldOverrides": [] }` **con salto de línea final** y
  confirmado en git: cualquier reescritura futura vuelve a verse como `M` o se
  detecta por el hash del manifiesto (`npm run integrity:check`).
- No se ejecutará `firebase init` en este repositorio. Si alguna vez se
  necesita, se responde **«No»** a «Overwrite?» y se comprueba
  `git status`/`npm run integrity:check` al terminar (ver README §… y
  `docs/DESPLIEGUE.md`).

### 1.2 Decisión sobre índices (aplicado)

- `firestore.indexes.json` = `{ "indexes": [], "fieldOverrides": [] }` **con
  salto de línea final** (ninguna consulta actual exige índices compuestos; ver
  la tabla de consultas en `docs/AUDITORIA.md` A-002).
- `scripts/integrity-check.mjs`: `EXPECTED_INDEXES = 7` → **0** y comprobación
  nueva de que `fieldOverrides` sea una lista.
- `integrity.manifest.json` regenerado con `npm run integrity:update`
  (`firestore.indexes.json`: `53ce82e5…` → `6742255415…`; `firebase.json` y
  `firestore.rules` con el mismo hash, **las reglas no se tocaron**).
- `docs/DESPLIEGUE.md` §1.3 y §7: tabla de consultas, forma canónica y la
  advertencia de no borrar índices ajenos. El «3 índices en producción» queda
  marcado como **SUPUESTO** (nunca se desplegó ni se consultó la consola).

### 1.3 A-031: prueba intermitente

- `tests/rules/asistencias.test.js`: `ts: new Date()` → `Timestamp.fromMillis(0)`
  en «rechaza si ts no es el sello del servidor» y en «rechaza si ts no es el
  del servidor» (auditoría). Añadida «rechaza un ts numérico».
- `tests/auditoria/areas1-reglas.test.js`: el mismo cambio en
  «rechaza un ts distinto del sello del servidor».

Antes: fallo aleatorio (~1 ejecución de cada varias) cuando el `Date` del
cliente caía en el mismo milisegundo que `request.time` del emulador.
Después: `npm run test:rules` → **91/91**, repetible.

### 1.4 Documentación

| Hallazgo | Archivo | Qué se corrigió |
|---|---|---|
| A-003 | `docs/SEGURIDAD.md` §2, §6 | Tabla de permisos por **unidad de permiso real** (`get`, `list` o `read`), columna «sin rol / rol desconocido / anónimo», notas de contraste con la app y el riesgo nuevo de enumeración. En riesgos residuales, «mitigación» pasa a **«detectable con» + «limita el daño»**. Corregida la justificación del `setDoc` (upsert → la regla solo permite `create`; un segundo `setDoc` se evalúa como `update` y se deniega). Aclarado que el cierre de sesión del admin no borra el índice del kiosco (A-004, Bloque 2). |
| A-014 | `docs/SEGURIDAD.md` §5 | La CSP documentada es la **real** de `firebase.json`, y se explica que **no** incluye `apis.google.com` ni `firebaseapp.com` (y por qué no hay que añadirlos). |
| A-018 | `README.md` §9 | Procedimiento de restauración real con `scripts/restore-import.mjs` (dry-run por defecto, `--confirmo-restaurar`, `--confirmo-produccion`, `--verificar`, ensayo en emulador). |
| A-045b | `docs/DESPLIEGUE.md` §1.3, §7 | Índices: ninguno declarado, con la tabla de consultas y la forma canónica. |
| — | `README.md` (tabla de archivos y `firebase init`) | «Los 7 índices» → índices canónicos; aviso de que `firebase init firestore` reescribe el archivo. |

### 1.5 Build e ignorados de git

- `npm run build`: **17 chunks coherentes**, precache de 35 entradas (2 604 KiB),
  sin señales del modo emulador.
- `git check-ignore -v dist .firebase` → `.gitignore:5:dist/` y
  `.gitignore:28:.firebase/`; `git ls-files dist .firebase` vacío.
- Se borraron los registros locales sueltos (`firebase-debug.log`,
  `firestore-debug.log`, `e.log`, `em.log`, `sv.log`, …): todos estaban ya
  ignorados por `*.log`/`*.err`.

### 1.6 Pruebas del Bloque 1

| Comando | Antes | Después |
|---|---|---|
| `npm test` | 107/108 (A-009) | **108/108** |
| `npm run test:rules` | 90/90 (con 1 intermitente) | **91/91** (determinista) |
| `npm run test:scripts` | 28/28 | **28/28** |
| `node scripts/integrity-check.mjs` | falla (4 vs 7 índices) | **íntegro** |

### 1.7 Qué no se pudo verificar

- **Los índices reales del proyecto de producción**: no se consultó la consola
  ni se desplegó nada. Que «hoy existan 3 índices» sigue siendo **SUPUESTO**.
- **El diálogo exacto de `firebase init firestore`**: se demostró con el código
  de `firebase-tools` instalado y con el formato/estado del archivo, no
  reproduciendo el diálogo (haría falta conectarse a un proyecto real).
- El historial de la shell no conserva la línea de `firebase init`; solo
  conserva las de `firebase deploy` al final de la Fase 6.

### 1.8 Commit del Bloque 1

Un commit, `Bloque 1 (higiene): índices canónicos, guard, prueba flaky y docs`.

---

## Bloque 2 — Fallas del uso diario (sin tocar reglas)

`firestore.rules`, `firebase.json` e `integrity.manifest.json` **no se tocaron**
(`npm run integrity:check` sigue en verde).

### 2.1 Correcciones y dónde están

| Hallazgo | Qué se hizo | Archivos |
|---|---|---|
| **A-004** | El cierre de sesión del panel ya **no** borra el índice del kiosco ni detiene la sincronización (`clearLocalIndex()` y `stopSyncLoop()` salieron de ese flujo; solo quedan al desvincular y al cerrar la pestaña). Al salir se **vacían** los contenedores del panel (`clearAdminPanelDom`). Cierre automático a los **10 min** sin teclear, con aviso 1 min antes y botón «Seguir» (solo `keydown` reinicia). | `js/main.js`, `js/ui/idleLogout.js` (nuevo), `js/config.js`, `index.html` |
| **A-007** | El código queda **bloqueado** al editar (`readOnly` + texto que explica que se crea otra persona y se desactiva la anterior). Además, al guardar una edición el código se toma de la persona, nunca del formulario. | `js/views/personas.js`, `index.html` |
| **A-012** | Botón **«Reintentar»** solo en rechazos reintentables (`resource-exhausted`, `unavailable`, `not-confirmed`), **después** de `logExistsOnServer()`: si ya está, solo se marca sincronizado; si no, se reenvía con el mismo id. Motivo del rechazo en español y **`log_id` en el CSV**. | `js/asistencia.js`, `js/offline/ledger.js`, `js/views/admin.js`, `js/main.js` |
| **A-016** | Aviso de reloj **sin colecciones ni reglas**: petición `HEAD` a la propia URL de la app (`cache: 'no-store'`) y comparación con la cabecera `Date` (se descuenta la mitad del ida y vuelta). Si el desfase supera **2 min** se muestra «Revisa la fecha y hora de la tablet» y se **bloquea el registro**; sin red se usa el último desfase guardado (`hepa.clockOffset`). Se comprueba al arrancar, al volver a primer plano y cada 5 min. | `js/offline/timeSync.js` (nuevo), `js/views/kiosco.js`, `js/config.js`, `index.html` |
| **A-005** | **Una sola pestaña** con Web Locks (`ifAvailable: true`): la segunda pestaña muestra un aviso claro y no permite registrar. Comprobado en un navegador real: sin `ifAvailable` la petición queda en cola y la segunda pestaña no recibe respuesta nunca. | `js/pwa/singleTab.js` (nuevo), `js/main.js`, `index.html`, `css/views.css` |
| **A-017** | El contador del kiosco se reinicia **solo con el teclado**; al pasar a segundo plano se llama a `resetKiosco()`; el ciclo de sincronización se **pausa** en segundo plano y se **reanuda** con comprobación inmediata al volver. | `js/views/kiosco.js`, `js/offline/sync.js`, `js/main.js` |
| **A-006** | El índice se escribe en una **transacción que relee** `settings/kiosk_index` antes de escribir (`updateKioskIndexTransactional`, `upsertPersonInIndex`, `removePersonFromIndex`); ya no se calcula con una lectura previa fuera de la transacción. **«Reconstruir índice» en lotes de 400** implementado en `js/admin/kioskIndexAdmin.js` (botón visible: Bloque 6). | `js/admin/kioskIndexAdmin.js` (nuevo), `js/repository.js`, `js/utils/kioskIndexModel.js` (nuevo) |
| **A-015** | Manejador global de `error` y `unhandledrejection` con **mensaje genérico en español**, límite de 3 avisos por minuto, ruido del navegador ignorado y aviso de «recarga» si un chunk no carga. Nunca se muestra el texto crudo (podría llevar rutas o códigos). | `js/ui/errors.js` (nuevo), `js/main.js` |
| **A-027** | Al registrar con conexión se espera un instante (2,5 s) la confirmación del servidor; si responde **`resource-exhausted`** se muestra «Guardado en este dispositivo, pendiente de enviar» en lugar de «Registrado». | `js/asistencia.js`, `js/views/kiosco.js`, `js/config.js` |
| **A-043** | Confirmación antes de recargar si hay un formulario con datos, `retryPendingUpdate()` al volver al kiosco y **la versión en el aviso** (`VITE_APP_VERSION` inyectada por `scripts/build.mjs` desde `package.json`). | `js/ui/forms.js` (nuevo), `js/main.js`, `js/views/kiosco.js`, `js/pwa/register-sw.js`, `scripts/build.mjs`, `js/config.js` |
| **A-008 / A-042** | «Desvincular dispositivo» pide confirmación y **borra todo lo local**: `hepa.*`, `hepaAdmin.*`, `firebase:*`, las bases de IndexedDB (Auth y caché de Firestore) y las cachés `firebase-*`, cerrando antes Firestore. El índice local **caduca a los 30 días** y un índice caducado no se usa. | `js/offline/deviceReset.js` (nuevo), `js/auth.js`, `js/firebase.js`, `js/views/login.js`, `js/offline/kioskIndex.js` |
| **A-024** | Las suscripciones de permisos **solo** existen con la pestaña «Registros» abierta: se abren al entrar y se cancelan al salir. | `js/main.js`, `js/views/admin.js`, `js/state.js` |
| **A-028** | El borrado de una persona se hace **en lotes de 400** (`PURGE_BATCH_SIZE`) y limpia sus subcolecciones antes de borrar el documento y sacarla del índice. | `js/repository.js`, `js/utils/kioskIndexModel.js` |
| Duplicados | `MAX_ROWS` en un solo lugar (`js/repository.js`) y `toIndexEntry`/`chunk` en `js/utils/kioskIndexModel.js`. | `js/repository.js`, `js/utils/kioskIndexModel.js` |

### 2.2 Pruebas

| Comando | Antes | Después |
|---|---|---|
| `npm test` | 108/108 (6 archivos) | **147/147** (7 archivos; +39 de `tests/bloque2-uso-diario.test.js`) |
| `npm run test:rules` | 91/91 | **91/91** (reglas intactas) |
| `npm run test:scripts` | 28/28 | **28/28** |
| `npm run test:browser` (nuevo) | no existía | **12/12** comprobaciones en Chromium sobre el build de emuladores |
| `npm run integrity:check` | íntegro | **íntegro** |

Una prueba por corrección (todas en `tests/bloque2-uso-diario.test.js`):

| Hallazgo | Prueba |
|---|---|
| A-016 | `A-016 · reloj del dispositivo` (7 pruebas: cálculo del desfase, tolerancia de 2 min, sin dato, cabecera `Date`, con red, sin red, petición fallida) |
| A-004 | `A-004 · cierre por inactividad del panel` (4: aviso a los 10 min y cierre 1 min después, teclado, «Seguir», al salir del panel) |
| A-005 | `A-005 · una sola pestaña activa` (2: sin Web Locks, primera y segunda pestaña) |
| A-015 | `A-015 · errores globales` (5: error sin capturar, promesa rechazada, ruido, límite de avisos, chunk) |
| A-043 | `A-043 · recarga con formularios abiertos` (3) |
| A-042 | `A-042 · caducidad del índice local` (2) |
| A-008 | `A-008 · borrado local al desvincular` (3: claves, IndexedDB, purga completa) |
| A-012 | `A-012 · reintento de rechazados` (6: elegibilidad, motivo, CSV con `log_id`, ya existe, reenvío, sin red, rechazo de reglas) |
| A-027 | `A-027 · el servidor responde sin cuota` (3) |
| A-006 / A-028 | `A-006 · índice en lotes de 400` (3: lotes de 400, tamaño inválido, entrada del índice) |

Pruebas de navegador (`npm run test:browser`, Chromium vía Playwright sobre
`dist-emu`): carga sin errores propios de CSP, sin aviso de reloj ni de pestaña
en la primera pestaña, **aviso y bloqueo en la segunda pestaña**, aviso de reloj
visible con desfase, ningún dato personal en los avisos de error, aviso de
inactividad con «Seguir», texto del código bloqueado y cola de rechazados.

### 2.3 Qué no se pudo verificar

- **Tablet real**: girar la pantalla, teclado del sistema, pantalla apagada,
  cámara y comportamiento del Web Lock al cerrar la pestaña activa con la app
  instalada. Se verificó en Chromium de escritorio.
- **Cuota real agotada (`resource-exhausted`)**: la lógica está probada con una
  promesa que rechaza con ese código; no se provocó la cuota del proyecto real.
- **`navigator.storage` / borrado de IndexedDB con Firestore terminado**: se
  probó con dobles; en un navegador real solo se comprobó que la app sigue
  arrancando después de desvincular (sin sesión).
- **Desfase real de reloj**: se probó con un `fetch` simulado; en producción
  depende de que Hosting devuelva la cabecera `Date` (lo hace siempre).

### 2.4 Commit del Bloque 2

Un commit, `Bloque 2 (uso diario): sesión, reloj, pestaña única, reintento y datos locales`.
