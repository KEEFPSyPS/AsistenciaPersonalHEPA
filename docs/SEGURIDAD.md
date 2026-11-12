# Seguridad — Sistema de Control de Asistencia HEPA

Documento operativo del modelo de seguridad. **Ningún despliegue debe hacerse
sin haber completado la lista de pasos manuales de la sección 8.**

---

## 1. Modelo de roles

La autorización vive en el **servidor** (reglas de Firestore) y se apoya en
**custom claims** del token de Authentication. La interfaz solo oculta o
deshabilita lo que el servidor ya niega: **nunca es la única defensa**.

| Rol | Cómo se autentica | Alcance |
|---|---|---|
| **admin** | Correo + contraseña (MFA pendiente, ver §7) | Gestión completa de personas, reportes, exportaciones, anulaciones y auditoría |
| **supervisor** | Correo + contraseña | Lectura de asistencias y permisos. **No** exporta, **no** escribe, **no** ve incapacidades ni auditoría |
| **kiosco** | Cuenta dedicada **por dispositivo** | Crear asistencias y leer personas/índice por `get`. Nada más |

Un usuario **sin rol** (o con un rol desconocido) queda **sin acceso a todo**:
las reglas comparan el claim contra una lista cerrada.

### Dos apps de Firebase en el cliente

| App | Persistencia | Uso |
|---|---|---|
| `kiosk` | `persistentLocalCache` (IndexedDB, multi-pestaña) | Sesión del dispositivo; funciona sin conexión |
| `admin` | `memoryLocalCache` (sin disco) | Sesión de administración, aislada del kiosco |

Cerrar la sesión de administración (`js/main.js`, acción `logout`) ejecuta
`disposeAdminFirebase()`: termina Firestore, elimina la app y limpia las claves
`hepaAdmin.*`. **No toca nada del kiosco**: ni su sesión, ni su índice local
(`hepa.kioskIndex`), ni la sincronización de pendientes. Así, iniciar sesión
como admin en la tablet **no pisa** la sesión del kiosco y salir del panel no
deja al personal sin poder fichar. Lo único que sí borra todo lo local es
**«Desvincular dispositivo»** (ver §6).

> El texto anterior («Al cerrar sesión de administración se ejecuta
> `disposeAdminFirebase()`») era correcto, pero la auditoría encontró que el
> cierre de sesión **además** llamaba a `clearLocalIndex()` y `stopSyncLoop()`.
> Corregido en el Bloque 2 (A-004).

### Configuración del dispositivo

La cuenta de kiosco se introduce **una sola vez** (con internet) desde
“Administración → Configurar este dispositivo”. La contraseña **no se guarda**:
solo persiste la sesión que Firebase gestiona. Si la sesión se pierde, la app
muestra *"Dispositivo sin configurar"* y **no habilita el registro** hasta
volver a configurarlo.

---

## 2. Tabla de permisos

Esta tabla está contrastada **una por una** con `firestore.rules` (congelado) y
con lo que la app hace de verdad. Las columnas son roles del **token**; un
usuario sin `role` válido cae en «sin rol o rol desconocido» y no puede nada.

| Recurso | Unidad de permiso en la regla | admin | supervisor | kiosco | sin rol / rol desconocido / anónimo |
|---|---|:--:|:--:|:--:|:--:|
| `employees/{code}` | `get` | ✅ | ✅ | ✅ | ❌ |
| `employees` | `list` (consultas) | ✅ | ✅ | ❌ | ❌ |
| `employees/{code}` | crear / editar / borrar | ✅ | ❌ | ❌ | ❌ |
| `employees/{code}/permisos/{id}` | `read` (get o list) | ✅ | ✅ | ❌ (la regla no da acceso; el kiosco **sí** ve `permisosResumen` del documento) | ❌ |
| `employees/{code}/permisos/{id}` | crear / editar / borrar | ✅ | ❌ | ❌ | ❌ |
| `employees/{code}/incapacidades/{id}` | `read` (get o list) | ✅ | ❌ | ❌ | ❌ |
| `employees/{code}/incapacidades/{id}` | crear / editar / borrar | ✅ | ❌ | ❌ | ❌ |
| `attendance_logs/{uuid}` | `get` | ✅ | ✅ | ✅ | ❌ |
| `attendance_logs` | `list` (consultas) | ✅ | ✅ | ❌ | ❌ |
| `attendance_logs` | `create` | ✅ | ❌ | ✅ | ❌ |
| `attendance_logs` | `update` / `delete` | ❌ | ❌ | ❌ | ❌ |
| `attendance_corrections/{logId}` | `read` | ✅ | ✅ | ❌ | ❌ |
| `attendance_corrections/{logId}` | `create` | ✅ | ❌ | ❌ | ❌ |
| `attendance_corrections/{logId}` | `update` / `delete` | ❌ | ❌ | ❌ | ❌ |
| `audit_log/{uuid}` | `read` | ✅ | ❌ | ❌ | ❌ |
| `audit_log/{uuid}` | `create` | ✅ | ❌ | ❌ | ❌ |
| `audit_log/{uuid}` | `update` / `delete` | ❌ | ❌ | ❌ | ❌ |
| `settings/{docId}` | `get` (solo `docId == 'kiosk_index'`) | ✅ | ✅ | ✅ | ❌ |
| `settings` | `list` | ✅ | ✅ | ❌ | ❌ |
| `settings/kiosk_index` | crear / editar / borrar | ✅ | ❌ | ❌ | ❌ |
| Cualquier otra ruta (`/{document=**}`) | todo | ❌ | ❌ | ❌ | ❌ |

Lectura de la tabla frente a la versión anterior de este documento:

- La versión previa daba por hecho que **`get` y `list` eran permisos
  separados en todas las ramas**. La regla real usa `allow get`, `allow list` o
  `allow read` según la rama (por ejemplo `attendance_corrections` usa `read`,
  que cubre get y list), y esa es la unidad que se compara aquí.
- La versión previa decía que el kiosco podía leer `employees` «por código» sin
  decir que el `get` es **irrestricto** (cualquier `code` válido, no solo el que
  va a usar) ni que el índice `settings/kiosk_index` entrega **todos** los
  códigos. Eso es exactamente A-001 y está en §6.
- **Supervisor no escribe nada**: ni personas, ni permisos, ni asistencias, ni
  correcciones. La app esconde las acciones de escritura, pero aunque no lo
  hiciera, la regla las niega.
- **`employees` — crear/editar/borrar** es solo admin. La interfaz ofrece crear,
  editar, desactivar y **eliminar** (papelera, con confirmación fuerte); las
  tres escrituras las permite solo la regla de admin (ver §6.1).

### Decisiones de diseño documentadas

1. **`attendance_logs` es inmutable para todos**, incluido admin. Las
   correcciones se registran en `attendance_corrections` con motivo
   obligatorio; el documento original **nunca se modifica ni se marca**.
   El panel muestra los anulados tachados con su motivo.
2. **Una sola anulación por registro**: el id del documento en
   `attendance_corrections` **es el mismo** que el `logId`. La app usa
   `setDoc(doc(db, 'attendance_corrections', logId), {logId, motivo, by, ts})`.
   La regla solo permite `create` (y niega `update`); Firestore ejecuta un
   `setDoc` sobre un id **ya existente** como `write` sobre un documento
   existente, que la regla evalúa como `update` → **denegado**. Por eso una
   segunda anulación nunca sobrescribe la primera: el documento es inmutable.
3. **No se exige `active == true` al crear una asistencia.** Un check hecho
   sin conexión antes de desactivar a la persona debe poder sincronizarse al
   volver la red. La app valida el estado en el momento del check con el
   índice local; la regla valida que la persona **exista**.
4. **Incapacidades = dato de salud.** Solo admin. El supervisor ni siquiera
   recibe la suscripción en el cliente.
5. **`get` de asistencias para el kiosco** es necesario para la reconciliación
   offline de la Fase 3. Los ids son UUID v4, no adivinables, y `list` está
   denegado.
6. **`audit_log` no guarda valores**: solo `changedFields` (nombres de campos).
   Nunca datos de salud. `targetPath` y `changedFields` son obligatorios.
7. **`personId` se valida con el patrón de código ANTES de `exists()`**: un
   valor con `/` apuntaría a una subruta del documento y se rechaza sin
   evaluar la ruta.
8. **El kiosco solo tiene `get` de `settings/kiosk_index`**, nunca `list`:
   así no puede enumerar la colección. `list` queda para admin y supervisor.


---

## 3. Validaciones en las reglas (además de autenticar)

| Campo | Validación |
|---|---|
| `logId` | UUID v4 (`^[0-9a-f]{8}-…`) |
| `personId` | Patrón de código válido **+ `exists()`** en `employees` |
| `action` | Uno de `ENTRADA`, `COMIDA_SALIDA`, `COMIDA_REGRESO`, `SALIDA` |
| `origin` | `qr` o `manual` |
| `ts` | **Exactamente `request.time`** (sello del servidor) |
| `clientTs` | ≤ `request.time + 5 min` y ≥ `request.time − 30 días` |
| `dayKey` | Patrón `AAAA-MM-DD` |
| `deviceId` | String de 3 a 64 caracteres |
| `tz` | Opcional, patrón IANA |
| Campos | `keys().hasOnly([...])` + `hasAll([...])`: nada extra, nada faltante |
| Tamaños | `personName` ≤ 80, `personRole` ≤ 60, `motivo` ≤ 200, etc. |

**Reloj del dispositivo:** si el reloj de una tablet está mal y la regla
rechaza el registro, la app debe informarlo con un mensaje claro pidiendo
revisar la fecha y hora del dispositivo.

---

## 4. App Check

- Proveedor: **reCAPTCHA v3** (gratuito). Enterprise requiere facturación.
- Variable: `VITE_RECAPTCHA_SITE_KEY` en `.env.local` (**vacía por defecto**).
- Mientras esté vacía, **App Check no se inicializa** y la app funciona igual.
- Modo: `VITE_APP_CHECK_MODE=monitor` (por defecto). **El paso a "Aplicar"
  (enforce) lo decide el responsable** en la consola de Firebase.
- La clave de **sitio** es pública por diseño; la **secreta** se registra en
  la consola y nunca va al código.

---

## 5. Cabeceras de seguridad (Hosting)

Lo que **realmente** publica hoy `firebase.json` (estas líneas se copiaron del
archivo; si divergen, el archivo manda y `npm run integrity:check` falla por el
hash — ver A-014):

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firebaseappcheck.googleapis.com; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(), usb=()
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Frame-Options: DENY
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Resource-Policy: same-origin
```

Además, `firebase.json` fija cachés: `/assets/**` → `immutable` un año,
`/manifest.json` → `no-cache`, `/sw.js` → `no-store`.

**Sin `'unsafe-inline'` en `style-src`.** Evidencia: la aplicación no usa
ningún atributo `style=` ni `element.style.*`; el color del avatar y el sprite
de íconos se resolvieron con clases CSS (`avatar--c0..c11`, `.sprite-holder`).
Verificado con un servidor que aplica las mismas cabeceras: **0 violaciones**.

Si en el futuro se usa reCAPTCHA, hay que añadir a `script-src` y `frame-src`
solo los orígenes de Google necesarios (`https://www.google.com/recaptcha/`,
`https://www.gstatic.com/recaptcha/`).

### Dependencias externas justificadas

`connect-src` nombra **solo estos cuatro hosts**, sin comodines:

| Origen | Directiva | Motivo |
|---|---|---|
| `https://firestore.googleapis.com` | `connect-src` | SDK de Firestore (incluye el canal de escucha en streaming). |
| `https://identitytoolkit.googleapis.com` | `connect-src` | Inicio de sesión de Firebase Authentication. |
| `https://securetoken.googleapis.com` | `connect-src` | Renovación de tokens. |
| `https://firebaseappcheck.googleapis.com` | `connect-src` | App Check (reCAPTCHA), cuando hay clave de sitio. |

**La CSP actual NO incluye** `https://apis.google.com` en `script-src` ni
`https://asistenciabecarioshepa.firebaseapp.com` en `frame-src`. Una versión
anterior de este documento afirmaba lo contrario; la causa de que hoy funcione
sin ellos es que `js/firebase.js` usa `initializeAuth` **sin**
`popupRedirectResolver`, de modo que el SDK no carga el iframe de Google. **No
los añadas «para arreglarlo»**: abrirían `script-src` y `frame-src` a un
tercero sin necesidad.

No se permite `cloudfunctions.net` (la app no usa Cloud Functions) ni ningún
comodín.

---

## 6. Riesgos residuales

Estos riesgos **se aceptan conscientemente** y se documentan para que la
decisión sea explícita. La tercera columna dice lo que **permite detectar** el
problema (no siempre lo impide: por eso son residuales) y la cuarta, lo que
**impide o limita** el daño hoy.

| Riesgo | Impacto | Detectable con | Limita el daño (hoy) |
|---|---|---|---|
| **Quien conozca un código puede fichar por otra persona** | Un registro falso con el código de otro | Panel de anulaciones (`attendance_corrections`) y `audit_log`; el `origin` dice si fue QR o tecleado | Anti-duplicado de 60 s por persona y acción (`hepa.counters` local), bloqueo tras 5 intentos fallidos; el registro nunca se borra, se anula con motivo |
| **Una cuenta de kiosco comprometida** puede crear registros para personas existentes | Registros falsos dentro de los límites de tiempo | `deviceId` en cada registro y `createdBy`; vista de anomalías (Bloque 6) | Cuenta por dispositivo revocable (`claims --clear`), ventana de `clientTs` (−30 días … +5 min) y `ts` del servidor |
| **El kiosco puede enumerar el personal** | Nombres, cargos y códigos visibles con la cuenta del dispositivo | — (**no es detectable**: es lectura legítima según la regla) | `list` de `employees` denegado al kiosco; **A-001** propone quitarle el `get` (Bloque 5, pendiente de aprobación) |
| Reloj del dispositivo manipulado | Hora del check alterada hasta 5 min | Aviso de reloj en el kiosco (Bloque 2, A-016) y `clientTs` fuera de la ventana rechazado por la regla | `ts` siempre del servidor; ventana de −30 días … +5 min |
| Administrador malicioso | Puede borrar personas (**no** asistencias) | `audit_log` con `actorUid`, `actorEmail` y `targetPath` | Asistencias inmutables; la interfaz no ofrece borrar personas |
| `localStorage` del kiosco contiene nombres cortos | Fuga con acceso físico al dispositivo | — (solo se nota al desvincular: los datos desaparecen) | Solo `code`, nombre corto y `active`; el índice **caduca a los 30 días** y «Desvincular dispositivo» borra todo lo local (Bloque 2) |
| App Check en modo *monitor* | No bloquea clientes no oficiales | Métricas de App Check en la consola | Se planea pasar a *enforce* (§8.6) |

**Riesgos ya resueltos:** nadie sin rol puede leer o escribir; nadie puede
modificar ni borrar asistencias, correcciones ni auditoría; las incapacidades
solo las ve un admin.

### 6.1 Desactivar vs. eliminar una persona

Son dos acciones **distintas** y la interfaz las presenta así:

| Acción | Cuándo usarla | Qué ocurre |
|---|---|---|
| **Desactivar** (interruptor de la tarjeta) | Es la acción **normal** cuando alguien deja de trabajar o está de baja temporal. | La persona queda `active: false` en Firestore y en el índice del kiosco. El kiosco deja de aceptar nuevos checks suyos. **Su historial, permisos e incapacidades se conservan.** Se pide confirmación (no destructiva). |
| **Eliminar** (papelera de la tarjeta, visible solo para admin) | Solo para altas erróneas o duplicados. | Se borra el documento y sus subcolecciones en lotes (Bloque 2, A-028). **Los checks pendientes de sincronizar de esa persona serán RECHAZADOS** al reconectar (la regla exige que la persona exista). **Su historial de asistencias queda sin ficha** (los registros se conservan, pero el nombre solo está en la copia del momento). Se pide una **confirmación fuerte** con el texto de consecuencias. |

**Nota técnica:** los registros ya guardados no se pierden al eliminar a la
persona: `attendance_logs` guarda `personName` y `personRole` como copia del
momento y es inmutable. Lo que se pierde es el vínculo con la ficha, el
`photoUrl` y los permisos/incapacidades asociados.

---

## 7. MFA (documentado, no implementado)

**No se implementa en esta fase.** Requisitos y coste:

| Opción | Requisitos | Coste |
|---|---|---|
| **MFA por SMS** | Identity Platform (upgrade del proyecto) + teléfonos verificados | Identity Platform tiene un nivel gratuito limitado; los SMS se facturan aparte por Google Cloud |
| **MFA por TOTP** (app autenticadora) | Identity Platform + enrolamiento por usuario | Igual, sin coste de SMS |
| **MFA por passkeys** | Identity Platform + navegador compatible | Igual, sin coste por envío |

**Requisito previo obligatorio:** el proyecto debe estar en **Identity
Platform**, lo que implica habilitar la facturación en Google Cloud. Mientras
se use solo Firebase Authentication gratuito, **MFA no está disponible**.

Mientras no se active, la protección de las cuentas admin depende de:
contraseña robusta (mínimo 12 caracteres), política de contraseñas de Firebase
y el bloqueo por intentos que ya aplica Firebase Auth.


---

## 8. Pasos manuales en la consola (checklist de puesta en marcha)

### 8.1 Cuentas de Authentication

- [ ] **Authentication → Sign-in method → Correo/contraseña: habilitar.**
- [ ] **Deshabilitar el proveedor Anónimo.** La app ya no lo usa y las reglas
      publicadas (estrictas desde el 8-nov) no le dan acceso a nada, así que
      desactivarlo **no rompe nada**; quedan menos identidades que crear.
- [ ] Crear las cuentas:
  - Admin: una por persona responsable.
  - Supervisor: una por supervisor.
  - Kiosco: **una por tablet** (`kiosco-tablet1@…`, `kiosco-tablet2@…`).

### 8.2 Custom claims

```powershell
# El JSON de la cuenta de servicio va FUERA del repositorio
$env:GOOGLE_APPLICATION_CREDENTIALS = "C:\credenciales\hepa-service-account.json"

npm run claims -- --email admin@hepa.mx --role admin
npm run claims -- --email supervisor@hepa.mx --role supervisor
npm run claims -- --email kiosco-tablet1@hepa.mx --role kiosco
npm run claims -- --email admin@hepa.mx --show
```

**Crear el primer admin (bootstrap):**

1. Crear el usuario en **Authentication → Users → Add user**.
2. Asignarle el claim con `npm run claims -- --email … --role admin`.
3. Iniciar sesión: si el claim falta, el acceso se rechaza (correcto).

### 8.3 Restricción de la API key

- [ ] Google Cloud → **APIs y servicios → Credenciales** → clave del SDK web
      (`AIza…`) → **Restricciones de aplicación → Sitios web**:
      `https://asistenciabecarioshepa.web.app/*` y `http://localhost:*/*`.
- [ ] **Restricciones de API**: solo `Identity Toolkit API`,
      `Cloud Firestore API`, `Firebase App Check API` y `Token Service API`.
      Sin esto, la clave sirve para cualquier API del proyecto.

### 8.4 Dominios autorizados

- [ ] Authentication → Settings → **Authorized domains**: solo
      `asistenciabecarioshepa.web.app`, `asistenciabecarioshepa.firebaseapp.com`
      y `localhost`. **Eliminar** dominios de ejemplo.

### 8.5 Política de contraseñas y enumeración

- [ ] Authentication → Settings → **Password policy**: mínimo 12 caracteres con
      mayúscula, minúscula y número.
- [ ] Authentication → Settings → **Email enumeration protection: ACTIVADO**
      (evita revelar si un correo existe).

### 8.6 App Check

- [ ] Firebase → **App Check** → registrar la app web con **reCAPTCHA v3**.
- [ ] Pegar la clave de sitio en `.env.local` (`VITE_RECAPTCHA_SITE_KEY`).
- [ ] Dejar `VITE_APP_CHECK_MODE=monitor` y desplegar.
- [ ] Durante 1-2 semanas revisar **App Check → Firestore → métricas**.
- [ ] Cuando el 100 % esté verificado, **decidir** pasar a *Enforce* y cambiar
      `VITE_APP_CHECK_MODE=enforce`.

### 8.7 Cómo crear la clave de reCAPTCHA

1. https://www.google.com/recaptcha/admin/create
2. **Etiqueta:** `HEPA Asistencia`
3. **Tipo: v3** (Enterprise requiere facturación).
4. **Dominios:** `asistenciabecarioshepa.web.app`,
   `asistenciabecarioshepa.firebaseapp.com` y `localhost` (opcional).
5. Aceptar términos → **Enviar**.
6. Copiar la **clave de sitio** (`6L…`) en `.env.local`:
   `VITE_RECAPTCHA_SITE_KEY=6L...`
7. Copiar la **clave secreta** en Firebase → **App Check → Apps → la app web
   → reCAPTCHA v3 → clave secreta**. *La secreta nunca va al repositorio.*

### 8.8 Alertas de presupuesto y auditoría de Cloud

- [ ] Google Cloud → **Facturación → Presupuestos y alertas**: alertas al 50 %,
      90 % y 100 % (protege ante un ataque de escritura en Firestore).
- [ ] Google Cloud → **IAM → Registros de auditoría**: activar *Admin Read*,
      *Data Read* y *Data Write* de Firestore (Cloud Audit Logs).
- [ ] Firebase → **Firestore → Copias de seguridad**: activar copias diarias.


---

## 9. Plan de despliegue (alcance final)

> **No se ejecuta nada sin aprobación explícita.** El procedimiento completo
> está en **[docs/DESPLIEGUE.md](DESPLIEGUE.md)**.

**No hay proyecto de staging**: todo se despliega en el único proyecto
(`asistenciabecarioshepa`). Los datos antiguos de ese proyecto **no se migran ni
se borran**: quedan donde están e inaccesibles para las reglas nuevas.

> **Estado real (8-nov-2026, historial de la consola):** las **reglas estrictas
> ya están publicadas** (se publicaron por accidente con
> `firebase deploy --only firestore` sin `--project`; ver
> `AUDITORIA-CORRECCIONES.md`). El **hosting no está publicado** («Site Not
> Found») y los **índices** son «posiblemente 4» (a confirmar). Por tanto las
> etapas 2 y 4 cambian: ya **no** existe la opción de «volver a las reglas
> anteriores» porque no hay reglas permisivas publicadas que recuperar.

### Etapa 1 — Antes de la ventana (sin riesgo)

1. Copiar la **versión publicada** (estricta) a `rules-backup/PUBLICADAS-2026-11-08.rules`
   y compararla con `npm run rules:compare` (ver el README de esa carpeta).
2. `node scripts/backup-export.mjs --confirmo-respaldo-de-produccion --out respaldos`.
3. Crear las cuentas de Authentication y asignar claims (`npm run claims`).
   El **proveedor anónimo** puede seguir activo: con reglas estrictas **no da
   acceso a nada**.
4. `npm test && npm run test:rules && npm run verify:access`.
5. `npm run verify:prod` (cuando exista autorización para consultar metadatos).
   Antes de la ventana se acepta «DIFERENCIA» en reglas si hay cambios del
   Bloque 5 sin publicar; lo que no puede pasar es publicar hosting con reglas
   viejas.

### Etapa 2 — La ventana (publicar hosting + reglas actualizadas + decisión de índices)

El hosting nuevo **necesita** las reglas publicadas (ya lo están). Si el Bloque 5
está aprobado, las reglas nuevas se publican **en la misma operación** que el
hosting:

```powershell
npm run deploy:prod -- --confirmo-despliegue-a-produccion
npm run verify:prod
# prueba de humo de 10 minutos (ver docs/DESPLIEGUE.md §2.5)
```

**Índices:** con `firestore.indexes.json` en `[]` y 4 índices en producción,
`firebase deploy` preguntará si los borra. La respuesta es **NO** y **nunca**
`--force` (el guard lo rechaza). Si se decide conservarlos, se publica solo
`hosting` + `firestore:rules`.

### Etapa 3 — Cierre

1. `node scripts/cleanup-test-data.mjs --confirmo-borrado-de-pruebas`.
2. Configurar cada tablet con su cuenta de kiosco.
3. **Desactivar el proveedor anónimo** cuando todo funcione (ya no aporta nada y
   reduce superficie).
4. App Check: dejarlo en **monitor** y pasar a *Enforce* días después.

### Etapa 4 — Reversión (SOLO hacia versiones estrictas)

| Qué | Cómo | Tiempo |
|---|---|---|
| Hosting | `firebase hosting:disable --project asistenciabecarioshepa` (no hay versión anterior) o `firebase hosting:rollback` si existiera | inmediato |
| Reglas | **Historial de la consola** → restaurar la última versión **estricta** (8-nov 21:49) o `firebase deploy --only firestore:rules --project asistenciabecarioshepa` con `rules-backup/PUBLICADAS-2026-11-08.rules` | minutos |
| Claims | `npm run claims -- --email … --clear` | segundos |
| Datos | Reimportar desde `respaldos/<fecha>/` con el Admin SDK | según volumen |

> **Prohibido como reversión:** publicar reglas permisivas, reabrir la base,
> reponer las reglas del prototipo o usar `--force` (borraría índices).

---

## 10. Verificación automática

```powershell
npm test              # pruebas unitarias (incluye el guard de despliegue)
npm run test:rules    # pruebas de reglas contra el emulador
npm run verify:access # comprobaciones del modelo de acceso (emulador)
npm run test:browser  # pruebas en Chromium sobre el build de emuladores
npm run test:all      # unitarias + reglas
node scripts/guard-deploy.mjs hosting              # ABORTA sin la bandera
node scripts/guard-deploy.mjs firestore --force    # ABORTA: --force prohibido
npm run rules:compare -- rules-backup/PUBLICADAS-2026-11-08.rules   # si existe
```

Las pruebas de reglas y `verify:access` cubren: sin autenticación (todo
denegado), proveedor anónimo (todo denegado), usuario sin rol y con rol
desconocido (todo denegado), colección desconocida (denegada), supervisor sin
incapacidades, kiosco sin permisos ni incapacidades ni escritura y **sin
`list`**, admin sin poder modificar ni borrar asistencias/correcciones/auditoría,
`clientTs` futuro y pasado remoto, campo extra, campo faltante, `ts` distinto de
`request.time`, `personId` con `/` o en minúsculas y una segunda anulación del
mismo registro.

### Pruebas que NO se hacen desde scripts

Las comprobaciones contra la base **real** se hacen con el **Simulador de reglas**
de la consola de Firebase (Firestore → Reglas → Simulador), siguiendo la tabla de
[docs/DESPLIEGUE.md §1](DESPLIEGUE.md). Así ningún script toca producción.

