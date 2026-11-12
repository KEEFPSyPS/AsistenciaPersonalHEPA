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
