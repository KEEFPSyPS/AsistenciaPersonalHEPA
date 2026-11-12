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

---

## Bloque 2b — «Reconstruir índice» y limpieza de diagnóstico

| Qué | Detalle |
|---|---|
| **Diagnóstico fuera** | Se quitó el atributo `data-tab-role` que se añadió para probar A-005. La app ahora usa la **clase** `is-secondary-tab` del documento. Comprobado en `dist/`: `Select-String dist/assets/*.js -Pattern 'tabRole'` → **0**. |
| **Botón «Reconstruir índice»** | Tarjeta «Índice del kiosco» en la pestaña **Personas**, **solo admin** (`hidden` + `disabled` por defecto y por rol). Botón visible al entrar en la pestaña. |
| **Confirmación** | Diálogo con el número de personas y las lecturas/escrituras estimadas (1 lectura por página de 400 + 1). |
| **Resultado** | Progreso «Reconstruyendo: N de M personas…», aviso final `Índice reconstruido: X personas en Y lote(s)` y relectura del estado. |
| **Auditoría** | `writeAudit({ action: 'settings.kiosk_index.rebuild', targetPath: 'settings/kiosk_index', changedFields: ['people','updatedAt'] })`: solo nombres de campos, **sin datos personales**. |
| **Estado** | «Última actualización: hace 5 min · 200 personas en el índice» (función pura `describeIndexAge`, con pruebas). |
| **Pruebas** | `tests/bloque2b-indice.test.js` (4), y en `npm run test:browser`: tarjeta oculta y botón deshabilitado sin sesión, y **cero atributos de diagnóstico** en el documento. |
| **Verificación** | `npm test` 163/163 · `test:rules` 91/91 · `test:scripts` 28/28 · `test:browser` **15/15** · `npm run build` 18 chunks · `integrity:check` intacto. |

---

## Hallazgo de consola — las reglas estrictas YA están en producción

**Dato aportado por el responsable** (nadie de este entorno consultó la consola):
el historial de reglas de Firestore del proyecto real muestra una versión
publicada el **8-nov-2026 a las 9:49 p.m.** cuyo encabezado es
«REGLAS DE PRODUCCIÓN — Sistema de Control de Asistencia HEPA», y dos
versiones anteriores a las **9:46 p.m.**

Todo el análisis de este apartado es **local** (historial de la shell, git y los
archivos del repositorio). No se contactó con ningún servicio ni se desplegó
nada.

### H1.1 Qué comando pudo publicar esas reglas y con qué versión del archivo

**Comando:** `firebase deploy --only firestore` (línea **6229** del historial de
PowerShell de la Fase 6), ejecutado **sin `--project`**. En ese momento
`.firebaserc` tenía el alias `"default": "asistenciabecarioshepa"`, así que la
CLI apuntó **en silencio a producción**. La línea **6230** siguiente
(`firebase deploy --only hosting,firestore`) habría reintentado lo mismo.

**Versión del archivo:** el `firestore.rules` que había **en disco** a esa hora.
Todo el trabajo de la Fase 6 se hizo en rama y **no se confirmó hasta el día
siguiente** (el commit `5ce3166` es del **9-nov a las 09:00**, ~11 h después), y
entre `bcd1783` (Bloque 0) y `5ce3166` **no hay ningún commit** que cambie
`firestore.rules` (`git diff bcd1783 HEAD -- firestore.rules` → vacío). Por
tanto la versión publicada es la del **commit `bcd1783` (Bloque 0), idéntica a
la de `HEAD`**.

| Prueba local | Resultado |
|---|---|
| Encabezado | `git show 5ce3166:firestore.rules` y `bcd1783:firestore.rules` → `*  REGLAS DE PRODUCCIÓN — Sistema de Control de Asistencia HEPA` |
| Commits entre el Bloque 0 y el de integridad | `git log --no-merges 1aa5af2..5ce3166` → los 15 commits del 8-nov; ninguno toca `firestore.rules` |
| Horas | `git log --date=format:'%H:%M:%S'` → último commit de la Fase 6 antes de la publicación: `fd8e872` 22:11 |
| Historial de la shell | 6229 `firebase deploy --only firestore` · 6230 `firebase deploy --only hosting,firestore` |
| Hora local vs. consola | 22:11 (hora local del commit) y 21:49 (consola) están a 22 min; **no cuadra con la hora local**. Con **UTC−6** (husos de México que no son el centro) coincidiría. Se deja como **SUPUESTO**: no se puede comprobar la zona horaria de la consola desde aquí. |

> ⚠️ **Lo más importante para la decisión:** como `HEAD` y `bcd1783` producen el
> **mismo** `firestore.rules`, **no hay ningún cambio de reglas «del Bloque 0 u
> otros» que falte en producción**. Lo que falta es todo lo **posterior** al
> Bloque 0 en el código de la app y, si se aprueba, el **Bloque 5**. Se
> confirmará con el diff cuando exista `rules-backup/PUBLICADAS-2026-11-08.rules`.

**¿El mismo deploy pudo subir índices y hosting?**

- **Índices: sí, los dos.** `--only firestore` publica reglas **e índices**
  (`firebase.json` → `"firestore": { "rules": ..., "indexes": ... }`). El archivo
  de disco en ese momento tenía **7** índices (el `4` del que hablaba la
  auditoría apareció **después**, cuando `firebase init firestore` lo reescribió
  con el resultado descargado del servidor). Además, `firebase init firestore
  --project demo-hepa` (historial del 9-nov, líneas 6184-6185) descarga los
  índices **existentes** y los volcó en el archivo: con que en ese momento
  hubiera **4**, el proyecto real tenía **4**. Eso explica tu «posiblemente 4».
  **Es una deducción, no una lectura de la consola**.
- **Hosting: no.** `--only firestore` no toca Hosting. La línea 6230 sí incluía
  `hosting`, pero el sitio sigue mostrando «Site Not Found» (lo confirmas tú):
  o esa orden falló, o nunca llegó a publicarse el contenido.
- **Storage: no** (no estaba en `--only`).

**Qué quedó publicado (consecuencias operativas):**

1. Las reglas estrictas rigen desde el 8-nov: la app **anterior** (proveedor
   anónimo) dejó de poder leer y escribir en sus rutas.
2. Los permisos del cliente y las reglas apuntan al **mismo modelo**, pero el
   **hosting nuevo no está publicado**: la app actual no se puede usar desde el
   dominio del proyecto (solo en local o desde otra dirección).
3. Hay índices declarados en el servidor que quizá no existan si el deploy se
   interrumpió: `npm run verify:prod` lo dirá cuando se autorice su ejecución.

### H1.2 Comparación con `rules-backup/PUBLICADAS-2026-11-08.rules`

**Estado: pendiente de que exista el archivo.** Hoy `rules-backup/` solo tiene
`README.md`. Cuando lo guardes:

```bash
# 1) La diferencia real:
git --no-pager diff --no-index -- firestore.rules rules-backup/PUBLICADAS-2026-11-08.rules

# 2) Igualdad ignorando espacios:
npm run rules:compare -- rules-backup/PUBLICADAS-2026-11-08.rules
```

Interpretación esperada según H1.1:

| Resultado | Qué significa | Acción |
|---|---|---|
| **Idénticas** (salvo espacios o el comentario de cabecera) | Lo publicado es `bcd1783`/`HEAD`: no falta ningún cambio del Bloque 0 | Nada; el Bloque 5 decide si se publica algo nuevo |
| Distintas solo en comentarios | Mismo comportamiento | Documentar y seguir |
| Distintas en líneas `allow …` | La versión publicada tenía más (¿edición desde la consola?) o faltan cambios posteriores | **No publicar nada** hasta identificar cada bloque con el historial de la consola |

### H1.3 Commits de este hallazgo

- `Endurecer .firebaserc y guard-deploy (causa de la publicacion accidental)`:
  quita el alias `default`, prohíbe `--force`/`-f`/`--non-interactive`, rechaza
  `firebase.json` con `force`, detecta copias sueltas y avisa del borrado de
  índices; 12 pruebas en `tests/guard-deploy.test.js`.
- `Publicacion del 8-nov: documentacion y barreras`: reescribe
  `docs/DESPLIEGUE.md`, `docs/SEGURIDAD.md`, `rules-backup/README.md` y
  `README.md` con el estado real, la reversión solo hacia versiones estrictas, la
  nueva ventana, la política de índices y el resultado esperado de `verify:prod`;
  añade `npm run rules:compare`.

---

## Hipótesis H2 — por qué en producción solo hay 4 índices (y no 7)

**Aportado por ti y ahora con evidencia en el código de la CLI instalada.**
Se documenta como **HIPÓTESIS** hasta que la confirmes en la consola.

### H2.1 Qué dice la documentación y el código

Firestore crea **automáticamente** un índice de un solo campo para cada campo
de cada colección, en los dos sentidos. Un índice «de un solo campo» nunca es un
índice compuesto: no aparece en `firestore.indexes.json → indexes`, y si se
quiere **cambiar** su comportamiento (por ejemplo desactivar la indexación de un
campo) se declara en `fieldOverrides`.

La CLI instalada (`firebase-tools@15.35.0`) implementa exactamente esa
separación en `node_modules/firebase-tools/lib/firestore/api.js`:

| Línea | Qué hace |
|---|---|
| `deploy()` → `listIndexes()` | Lee **solo** índices de la colección de índices: `GET /projects/{p}/databases/(default)/collectionGroups/-/indexes` |
| `deploy()` → `listFieldOverrides()` | Lee **por separado** lo que llama *field overrides*: `GET …/fields?filter=indexConfig.usesAncestorConfig=false OR ttlConfig:*`, y luego descarta los `__default__` |
| `indexMatchesSpec(index, spec)` | Un índice **coincide** si colección + `queryScope` + **número de campos** + campo a campo (ruta y orden) son iguales |
| `processIndex(spec)` | Al comparar añade el sufijo `__name__` al spec → el servidor siempre guarda los índices con `__name__` al final |
| `validateIndex()` | Un índice del archivo es válido con **un** campo (`fields` con `fieldPath` + `order`) |

### H2.2 Consecuencia sobre los tres índices «que desaparecieron»

Los tres eran de **un solo campo**:

| Índice del commit `d4e6ebb` | Campos | ¿Compuesto? |
|---|---|---|
| `permisos` — `fecha` DESC | 1 | No |
| `incapacidades` — `inicio` DESC | 1 | No |
| `audit_log` — `ts` DESC | 1 | No |

Por eso:

1. **No había nada que crear**: Firestore ya tiene el índice de un campo para
   `fecha`, `inicio` y `ts`. La CLI, al desplegar, no los ve como índices que
   tenga que añadir.
2. **Tampoco tenían que «desaparecer»**: al volcarlos, `firebase init firestore`
   usa `makeIndexSpec()`, que solo devuelve lo que lista la API de **índices**
   más los *field overrides* reales (`fields` con `indexConfig` distinto del de
   por defecto). Un campo con el índice automático **no** genera *field
   override*, así que no sale en el archivo.
3. Los **4** que sí son compuestos (`dayKey+clientTs`, `personId+clientTs`,
   `origin+clientTs`, `deviceId+clientTs`) son los únicos que podían existir como
   tal. **Que haya exactamente 4 encaja** con que en su momento se desplegaran los
   7 declarados y el servidor solo «aceptara» los 4 compuestos.

### H2.3 Lo que esto implica para la decisión de índices

- El `4` **no** es un archivo incompleto: es exactamente el conjunto de índices
  **compuestos** que se declaró el 8-nov.
- Los tres de un solo campo **no se pierden** al no estar en el archivo: sus
  índices automáticos siguen en Firestore.
- `firestore.indexes.json = { "indexes": [], "fieldOverrides": [] }` significa
  «no declarar compuestos ni tocar field overrides»; **no** borra los índices
  automáticos de un campo.
- **Lo que sigue sin estar demostrado (lo confirmas tú en la consola):** que
  hoy haya exactamente esos 4 compuestos y ningún *field override* manual. Si en
  la consola aparece algún *field override*, **no** hay que tocarlo: el archivo
  vacío haría que la CLI preguntara por borrarlos (y la respuesta es **NO**).

### H2.4 Cómo cerrar la hipótesis (solo lectura)

1. **Firebase Console → Firestore → pestaña «Índices»**: deben verse 4
   compuestos (y los de un campo bajo «Índices de un campo» si la vista los
   separa).
2. `npm run verify:prod` (cuando lo autorices) muestra el número que devuelve la
   API de administración y lo compara con el archivo.

---

## Bloque 4 — Reportes por rango de fechas (A-025): IMPLEMENTADO (con tu cambio)

**Cambio aprobado e implementado:** la exportación **NO se deshabilita** cuando
el reporte supera el tope de la vista. Recorre **todas las páginas** del rango
con barra de progreso, hasta un **tope alto de 50 000 filas** y con aviso previo
del número estimado de lecturas. La **vista** se queda en **5 000** y avisa
cuando se trunca. Los filtros de persona, acción y origen siguen aplicándose en
memoria sobre el rango descargado.

### B4.1 Cómo queda

| Aspecto | Implementación |
|---|---|
| **Consulta** | `subscribeLogsRange({from,to})` en `js/repository.js`: `where('clientTs','>=')`, `where('clientTs','<=')`, `orderBy('clientTs','desc')`, `limit(5000)` |
| **Zona horaria** | `rangeFromDayKeys(desde, hasta)` (`js/utils/rangeQuery.js`) usa `dayKeyRange()` de la app: el «hasta» incluye el día completo |
| **Vista** | Tope `MAX_RANGE_ROWS = 5000`; si llegan 5 000 se muestra el aviso `#range-notice`: «La vista muestra los 5.000 registros más recientes del rango (…)… la exportación sí descarga el rango completo» |
| **Exportación** | `fetchLogsRangeExport()` pagina con `startAfter` (`RANGE_PAGE_SIZE = 1000`) hasta una página incompleta o `EXPORT_MAX_ROWS = 50000`. Barra `#export-progress` con «Descargando: N registros…» |
| **Aviso previo** | Confirmación antes de exportar con `describeRange()`: días, filas estimadas (100 personas × 4 checks × días) y lecturas estimadas |
| **Rangos largos** | Si el rango supera **90 días**, se pide confirmación al **filtrar** (control de coste) |
| **Archivo** | Excel: hoja «Reporte» con el rango, el total de filas y si es completo o parcial. PDF: línea de rango bajo la fecha de generación |
| **Filtros en memoria** | `filterLogsInMemory()` aplica texto, acción y origen sobre lo descargado; la fecha **no** se vuelve a comparar (una sola fuente de verdad) |
| **Índices** | **Ninguno nuevo.** Ver B4.2 |

### B4.2 Comprobación: solo el índice automático de `clientTs`

`tests/bloque4-rango.test.js` comprueba con un registrador de consultas que:

- los dos `where` son sobre **`clientTs`** (`>=`, `<=`);
- el único `orderBy` es **`clientTs` DESC;
- **no** aparece `dayKey`, `personId`, `origin` ni `deviceId` en la consulta
  (esos se filtran en memoria);
- `firestore.indexes.json` sigue en `indexes: []` y `fieldOverrides: []`.

Una igualdad de rango sobre **un solo campo** más un `orderBy` sobre **ese mismo
campo** la resuelve el índice de un solo campo que Firestore crea
automáticamente. **No hace falta índice compuesto** hasta que se filtre por
persona u origen **en la consulta** (queda previsto en `EXPECTED_INDEXES = 0`
de `scripts/integrity-check.mjs`).

### B4.3 Pruebas (14 nuevas, todas en `tests/bloque4-rango.test.js`)

| Grupo | Qué cubre |
|---|---|
| Índice | Solo `clientTs` en `where`/`orderBy`; cero índices compuestos; rango de un día = 24 h; sin fechas → sin consulta; una sola fecha deja el otro extremo abierto |
| Rango y días | `rangeDays` con 1, 31 días y sin rango |
| Paginación | Topes 50 000 / 5 000 / página 1 000; `startAfter` encadenado hasta página incompleta (2350 filas en 3 páginas); llegar al tope de la vista = truncado |
| Avisos | Estimación 100 × 4 (30 días → 12 000 lecturas); confirmación > 90 días; texto con días, filas y lecturas; aviso de «supera el tope»; marca «incompleto» |

**Verificación:** `npm test` **177/177** · `test:browser` **15/15** ·
`npm run build` 18 chunks · `test:rules` 91/91 · `test:scripts` 28/28 ·
`integrity:check` intacto.

### B4.4 Lo que no se pudo verificar

- El comportamiento real de Firestore con 50 000 filas (el emulador no aplica
  índices ni límites de producción). Se prueba la **forma** de la consulta y el
  encadenado de páginas.
- El índice automático contra producción: se deduce de la documentación
  (rango sobre un campo + orden por el mismo campo) y se cierra con
  `verify:prod` cuando lo autorices.

**Esperando tu OK.** Nada de esto está en el código todavía.

### B4.1 Situación actual

`js/repository.js` (`subscribeLogs`) escucha **toda** la colección:

```js
query(collection(db, ...logsPath()), orderBy('clientTs', 'desc'), limit(MAX_ROWS /* 1000 */))
```

…y el panel filtra **en memoria** (`js/views/admin.js` → `applyFilters`). Con más
de 1000 registros, los últimos días **no se pueden ver ni exportar**: no hay
forma de pedir «solo este mes».

### B4.2 Propuesta de consulta (filtrar en Firestore)

**Paso 1 — calcular el rango en marcas de tiempo, no en texto.**

`dayKey` es un texto `AAAA-MM-DD`; usar `where('dayKey','>=',desde)` funciona,
pero ordena por día y deja fuera el matiz de zona horaria que ya está resuelto
en `clientTs`. Se propone:

1. La interfaz da dos fechas (`filter-date-start` / `filter-date-end`, ya
   existen).
2. `dayKeyRange(dayKey)` (ya existe en `js/utils/format.js`) devuelve
   `{ start, end }` (marcas de tiempo del inicio y del final del día **en la zona
   horaria de la app**). El rango completo es `start` del primer día y `end` del
   último.
3. La consulta pasa a:

```js
query(
  collection(db, ...logsPath()),
  where('clientTs', '>=', startMs),
  where('clientTs', '<=', endMs),
  orderBy('clientTs', 'desc'),
  limit(MAX_RANGE_ROWS),      // 5000 por defecto
)
```

**Paso 2 — paginación explícita** para el caso «rango muy grande»:

```js
query(..., startAfter(lastVisibleClientTsDocument), limit(PAGE_SIZE /* 1000 */))
```

El botón «Ver más» añade la página siguiente. Cada página es una lectura y se
puede cancelar.

**Paso 3 — el panel sigue filtrando en memoria** por texto, acción y origen
sobre lo recibido: así el comportamiento visible no cambia y el coste baja.

### B4.3 Consultas nuevas e índices que exigen

| Consulta nueva | Índice necesario |
|---|---|
| `where('clientTs','>=',a) where('clientTs','<=',b) orderBy('clientTs','desc')` | **Ninguno**: es el índice automático de un solo campo (`clientTs`) |

Solo ese. **No** se añade `dayKey + clientTs`, `personId + clientTs`,
`origin + clientTs` ni `deviceId + clientTs`: ninguna consulta los usa, y ya
vimos qué pasa cuando se declaran índices «por si acaso» (se despliegan y luego
la CLI se ofrece a borrarlos).

Si más adelante se filtra **también** por persona o por origen **en la
consulta** (no en memoria), entonces sí hará falta:

| Consulta | Índice compuesto |
|---|---|
| `where('personId','==',código) where('clientTs','>=',a) orderBy('clientTs','desc')` | `personId ASC, clientTs DESC` |
| `where('origin','==',o) where('clientTs','>=',a) orderBy('clientTs','desc')` | `origin ASC, clientTs DESC` |

…y solo se declararían **en ese momento**, subiendo `EXPECTED_INDEXES` en el
mismo commit (hoy es `0`).

### B4.4 Aviso cuando el reporte supere el límite

Tres avisos, en este orden:

1. **Al llegar al límite de la consulta** (`MAX_RANGE_ROWS`): banner en el panel
   «Se muestran los 5000 registros más recientes del rango; acota las fechas o
   usa "Ver más"». La exportación **se desactiva** mientras el resultado esté
   truncado (lo exportado sería incompleto).
2. **Al exportar**: si el resultado viene de varias páginas, el PDF/CSV lleva en
   la cabecera «Rango: AAAA-MM-DD a AAAA-MM-DD · N registros · completo: sí/no».
3. **Si el rango supera 90 días**: se pide confirmación con el número estimado
   de lecturas antes de ejecutar (control de coste), igual que se hace con otras
   acciones destructivas.

### B4.5 Qué NO cambia

- `firestore.rules` (la consulta usa `list`, que admin y supervisor ya tienen).
- El formato de las exportaciones.
- El filtro de texto/acción/origen en memoria.

### B4.6 Esfuerzo y pruebas previstas

- `js/repository.js`: `subscribeLogsRange(range, onData, onError, { pageSize })`
  + `loadMoreLogs()`.
- `js/views/admin.js`: usar el rango al pulsar «Aplicar», banner de truncado y
  «Ver más».
- Pruebas: rango vacío, rango de un día, rango partido en páginas
  (límite alcanzado → aviso), exportación desactivada si está truncado, y una
  prueba de reglas que confirme que el kiosco **no** puede hacer esa `list`.
- **Esfuerzo:** 1,5–2 días.

---

## Bloque 5 — Reglas: DIFF PROPUESTO (**sin aplicar**, entregado íntegro)

**`firestore.rules` e `integrity.manifest.json` siguen SIN tocar.**

### Qué se entrega

| Archivo | Contenido |
|---|---|
| **`docs/BLOQUE5-diff-firestore.rules.md`** | El diff completo (formato `git diff`), la justificación de cada hallazgo, la tabla de por qué `\p{L}` y comillas dobles, el archivo propuesto completo, la lista de las 17 pruebas y **qué reglas siguen sin cobertura** |
| **`docs/BLOQUE5-propuesto-firestore.rules`** | El `firestore.rules` propuesto entero, listo para leer |
| **`tests/bloque5-reglas.test.js`** | Las 18 pruebas (17 pedidas + 1 de forma del diff) que corren contra una copia temporal con el diff |
| `npm run rules:diff` | Regenera los dos documentos anteriores desde `buildProposedRules` |
| `tools/probe-rules-syntax.mjs` | Sonda que comprobó en el emulador qué sintaxis acepta RE2 |

### Cambios (5 bloques del diff)

| Hallazgo | Cambio |
|---|---|
| **A-020** | `isNameLike` / `isRoleLike`: primer carácter **letra** (`\p{L}`), después letras con acentos y marcas combinantes (`\p{M}`), números, espacio, punto, coma, **apóstrofe recto y tipográfico** y guion; el cargo admite `/`, `&` y paréntesis. Sin saltos de línea ni `<>`. Se aplican en `employees` (create y update) y en `attendance_logs.personName/personRole`. |
| **A-021** | `employees.create` exige `createdAt == request.time`. |
| **A-007** | `create` y `update` separados; el update exige `code == code` (no se puede cambiar el identificador). |
| **A-001** | `employees`: `allow get: if isStaff();` — el kiosco deja de leer fichas. |
| **A-023** | `settings/kiosk_index`: `hasAll(['updatedAt','people'])` y `updatedAt == request.time`. Sin `.all()`: solo tamaño y claves. |
| **A-022** | **Sin cambio**: `dayKey` no se compara con `clientTs`; lo verifica la prueba 17. |

### Sintaxis: probado en el emulador, no supuesto

`tools/probe-rules-syntax.mjs` cargó reglas de prueba en el emulador:

| Expresión | Resultado |
|---|---|
| Clase literal con acentos `[A-Za-zÁÉÍÓÚÜÑ…]` | **Falla** (Ñandú y María rechazados) |
| `[\u00C0-\u017F]` | **Falla** (RE2 lee `\u` como `u`) |
| `"\p{L}[\p{L}\p{M}0-9 .,'’\-]{1,}"` en **comillas dobles** | **14/14**: `O'Brien`, `O’Brien`, `Ñandú`, `María José`, `Ana R.`, marca combinante; rechaza `  `, `A`, salto de línea, `<script>` y `123` |

Conclusión: **comillas dobles + `\p{L}`/`\p{M}`**, sin escape de la comilla recta
(no fue necesario), y la comilla tipográfica `’` incluida literalmente.

### Pruebas

```bash
npx firebase emulators:exec --only firestore --project demo-hepa \
  "npx vitest run tests/bloque5-reglas.test.js --config vitest.rules.config.js"
```

- **Con emulador: 18/18 en verde.**
- **Sin emulador:** `npm test` → 179 pasan y las 16 de reglas se **omiten**
  (`describe.skip` decidido con una sonda `net` al 8080).

Nombres de las 17 (tal como se entregaron): name de solo espacios · name de 1
letra · apóstrofe recto y tipográfico · nombres reales con Ñ, acentos y marcas ·
`<`/`>` en name y role · salto de línea en el cargo · cargo con `/`, `&` y
paréntesis · `createdAt` falso · `createdAt` con `serverTimestamp()` · cambiar
`code` en update · `personName` de solo espacios · índice de más de 5000 ·
`updatedAt` falso · kiosco **no** `get employees` · kiosco **sí** `get
settings/kiosk_index` · admin y supervisor leen · `dayKey` no se compara con
`clientTs`.

### Reglas que siguen SIN cobertura (documentado en el .md)

- Cargo vacío `''` (la regla lo permitiría; la interfaz lo exige).
- `photoUrl` con URL malformada (solo se valida longitud).
- Marca combinante aislada tras espacio (caso rebuscado).
- Fuera de este diff: límites de `clientTs`, correcciones, auditoría, permisos e
  incapacidades (cubiertas en `tests/rules/`).

### Al aprobarlo

1. Copiar `docs/BLOQUE5-propuesto-firestore.rules` a `firestore.rules`.
2. `npm run test:rules` y `npm run audit:rules` en verde (habrá que invertir las
   pruebas de auditoría marcadas «demuestra fallo conocido»).
3. `npm run integrity:update` y commit aparte con `firestore.rules` e
   `integrity.manifest.json`.
4. **Nada se despliega** hasta la ventana y con tu autorización.

**`firestore.rules` e `integrity.manifest.json` NO se han tocado.** Este apartado
es el diff completo y las pruebas que lo acompañarán; se aplicará solo tras tu
aprobación, en su propio commit, con `npm run integrity:update`.

### B5.0 Lo que ya sabemos antes de escribirlo (medido en este equipo)

1. **RE2 no entiende las clases literales con acentos.** Comprobado con el motor
   que usa el emulador: `[A-Za-zÁÉÍÓÚÜÑáéíóúüñ…]` **no** coincide con «Ñandú» ni
   con «María». Tampoco `\u00C0-\u017F` (RE2 interpreta `\u` como `u`).
   **Sí funciona `\p{L}`** (letras Unicode): coincide con «Ñandú», «María» y
   rechaza emoji. Con `\p{L}`, «你好» también pasa (son letras): es aceptable
   para nombres en un sistema en español y **no** abre inyección.
2. **`people.all(...)` no existe**: no hay bucles ni lambdas. A-023 se limita al
   tamaño de la lista y a las claves del documento.
3. **SUPUESTO (a confirmar con la prueba en el emulador):** dentro de una cadena
   `'...'` de las reglas, la comilla simple se escapa con `\'`. Hasta que la
   prueba no pase en el emulador, no se da por bueno.

### B5.1 Función de validación de texto (A-020)

```diff
@@ Utilidades
+    /**
+     * Alfabeto aprobado para nombres y cargos: letras (incluidas acentuadas y
+     * ñ/ü) mediante \p{L}, números, espacio, punto, coma, apóstrofe y guion.
+     * El cargo admite además «/», «&» y paréntesis.
+     * El PRIMER carácter debe ser una LETRA (rechaza nombres de solo espacios,
+     * que es el defecto que tenía el patrón de la auditoría).
+     * Sin saltos de línea ni «<» ni «>».
+     */
+    function isNameLike(value, maxSize) {
+      return value is string
+        && value.size() >= 2
+        && value.size() <= maxSize
+        && value.matches('^\\p{L}[\\p{L}0-9 .,\\'\\-]{1,}')
+        && !value.matches('[\\n\\r<>]');
+    }
+
+    function isRoleLike(value, maxSize) {
+      return value is string
+        && value.size() <= maxSize
+        && value.matches('^\\p{L}[\\p{L}0-9 .,\\'\\-\\/&()]{0,}')
+        && !value.matches('[\\n\\r<>]');
+    }
```

> **Cómo se escribirá de verdad en el archivo** (sin doble escape): la clase
> queda como `^\p{L}[\p{L}0-9 .,'\-]{1,}` **con la comilla escapada** según lo
> que confirme el emulador. Si `\'` no funcionara dentro de la clase, la
> alternativa es sacar la comilla con un grupo:
> `^(\p{L}|')[\p{L}0-9 .,'\-]{1,}`. La prueba B5.6 nº 3 decide.

| Valor | ¿Pasa? | Motivo |
|---|---|---|
| `Ana Lucía Ramírez` | Sí | Letras y espacio |
| `José O'Neill` | Sí | Apóstrofe (si la prueba del escape da OK) |
| `Ñandú Pérez-Álvarez` | Sí | Ñ, acentos y guion |
| `  ` (solo espacios) | **No** | El primer carácter no es letra |
| `` (vacío) / `A` | No | Mínimo 2 |
| `Ana\nLucía` | No | Salto de línea |
| `<script>alert(1)</script>` | No | `<` y `>` |
| `123` | **No** | El primer carácter no es letra |

### B5.2 `employees` (nombre, cargo y `createdAt`)

```diff
@@ match /employees/{personId}  ->  create
         && request.resource.data.code == personId
-        && isText(request.resource.data.name, 80)
-        && request.resource.data.name.size() >= 2
-        && isText(request.resource.data.role, 60);
+        && isNameLike(request.resource.data.name, 80)        // A-020
+        && isRoleLike(request.resource.data.role, 60)        // A-020
+        && request.resource.data.createdAt == request.time;  // A-021
```

```diff
@@ match /employees/{personId}  ->  update
+        // El código NO puede cambiar (A-007): es el id del documento.
+        && request.resource.data.code == personId
+        && isNameLike(request.resource.data.name, 80)
+        && isRoleLike(request.resource.data.role, 60);
```

### B5.3 `attendance_logs` (nombre y cargo del registro)

```diff
-        && isText(request.resource.data.personName, 80)
-        && isText(request.resource.data.personRole, 60)
+        && isNameLike(request.resource.data.personName, 80)
+        && isRoleLike(request.resource.data.personRole, 60)
```

> `personName` es el **nombre corto** («Ana R.»), que empieza por letra, así que
> `isNameLike` (mínimo 2) lo acepta.

### B5.4 `settings/kiosk_index` (A-023, sin `.all`)

```diff
       allow create, update: if isAdmin()
         && docId == 'kiosk_index'
         && request.resource.data.keys().hasOnly(['updatedAt', 'people'])
+        && request.resource.data.keys().hasAll(['updatedAt', 'people'])
         && request.resource.data.people is list
-        && request.resource.data.people.size() <= 5000;
+        && request.resource.data.people.size() <= 5000
+        && request.resource.data.updatedAt == request.time;
```

**Lo que NO se puede hacer** (por eso no está): validar la forma de **cada**
elemento de la lista. Las reglas no recorren listas. Queda garantizado que el
documento solo tiene `updatedAt` y `people`, que la lista tiene como mucho 5000
elementos y que el sello es del servidor.

### B5.5 A-001: el kiosco pierde el `get` de `employees`

Hoy el kiosco valida el código con **una lectura de `employees/{code}`**, y con
la cuenta del dispositivo se puede enumerar el personal. El diff:

```diff
@@ match /employees/{personId}
-      allow get: if isStaff() || isKiosk();
+      // A-001: el kiosco ya NO lee fichas; valida solo con settings/kiosk_index.
+      allow get: if isStaff();
```

Y en la app (mismo commit):

- `js/asistencia.js` → `validarCodigo()`: busca **siempre** en el índice local
  (`settings/kiosk_index`, que el kiosco sí puede leer) y **no** llama a
  `getPersonByCode()`.
- `js/main.js` → `refreshKioskIndex()`: al **arrancar**, al **reconectar** y
  **cuando aparece un código desconocido con red** (un alta reciente se reconoce
  sin reiniciar la tablet).
- `js/repository.js` → `getPersonByCode()` queda **solo para el panel**.

**Qué sigue siendo visible para una cuenta de kiosco** (se documentará en
SEGURIDAD §2 al aplicar):

| Dato | ¿Visible? | Comentario |
|---|---|---|
| Lista de personas (`list`) | **No** | Ya estaba denegado |
| Ficha completa (`employees/{código}`) | **No** (con A-001) | Deja de poderse enumerar |
| `settings/kiosk_index` | **Sí** (`get`) | Solo `code`, nombre **corto** y `active`: lo mínimo para validar sin conexión |
| Permisos / incapacidades | No | — |
| Asistencias por id | Sí (`get`) | Necesario para la reconciliación; ids UUID |
| Escribir asistencias | Sí (`create`) | Es su función |

Riesgo residual tras A-001: el índice sigue entregando **códigos** al kiosco.
Se mitiga en el Bloque 6 (vista de anomalías + `incident-cleanup`).

### B5.6 Pruebas que se añadirán (fallan antes, pasan después)

| # | Prueba | Antes (hoy) | Después |
|---|---|---|---|
| 1 | `employees` rechaza `name` de solo espacios | **Acepta** | Rechaza |
| 2 | `employees` rechaza `name` de 1 letra | Acepta | Rechaza |
| 3 | `employees` acepta `José O'Neill` (**prueba del escape de la comilla**) | Acepta | Acepta (si el escape no funciona, **falla aquí** y se cambia la clase por el grupo alternativo) |
| 4 | `employees` acepta `Ñandú Pérez-Álvarez` | Acepta | Acepta (`\p{L}`) |
| 5 | `employees` rechaza `<script>` en `name` y en `role` | **Acepta** | Rechaza |
| 6 | `employees` rechaza `role` con salto de línea | **Acepta** | Rechaza |
| 7 | `employees` **acepta** `role` «Almacén / Patio & Logística (A)» | Acepta | Acepta |
| 8 | `employees` rechaza `createdAt` distinto de `request.time` | **Acepta** | Rechaza |
| 9 | `employees` acepta `createdAt: serverTimestamp()` | Acepta | Acepta |
| 10 | `employees` rechaza cambiar `code` en un `update` | **Acepta** | Rechaza |
| 11 | `attendance_logs` rechaza `personName` de solo espacios | **Acepta** | Rechaza |
| 12 | `settings/kiosk_index` rechaza `people` de más de 5000 | Acepta (>5000) | Rechaza |
| 13 | `settings/kiosk_index` rechaza `updatedAt` falso | **Acepta** | Rechaza |
| 14 | **el kiosco NO puede `get` `employees/{code}`** | **Puede** | No puede |
| 15 | el kiosco **sí** puede `get` `settings/kiosk_index` | Puede | Puede |
| 16 | el admin y el supervisor siguen leyendo `employees` | Sí | Sí |
| 17 | `dayKey` **no** se compara con `clientTs` en reglas (A-022) | — | Prueba que documenta la decisión: el día se calcula desde `clientTs` |

Al aplicar: `npm run test:rules` (hoy 91) quedaría ≥ 108, y `npm test`,
`npm run test:scripts` y `npm run test:browser` en verde. Las pruebas de
`tests/auditoria/areas1-reglas.test.js` marcadas «demuestra fallo conocido» se
**invertirán** en ese commit.

### B5.7 Lo que necesita tu OK

1. El alfabeto y los límites de B5.1 (nombre 2–80, cargo ≤ 60).
2. La desaparición del `get` de `employees` para el kiosco (A-001) y el cambio de
   `validarCodigo()` a índice + refresco bajo demanda.
3. Que `createdAt == request.time` (A-021) es aceptable: solo afecta a **futuras**
   altas; las personas existentes no se tocan y el `update` no valida ese campo.
4. Si la prueba del apóstrofe falla en el emulador, ¿aceptas la variante con
   grupo (`^(\p{L}|')…`) o prefieres **quitar el apóstrofe** del alfabeto?
