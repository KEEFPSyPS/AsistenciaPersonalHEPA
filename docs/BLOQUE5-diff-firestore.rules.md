# Bloque 5 — diff propuesto de `firestore.rules` (SIN APLICAR)

> **No se ha modificado nada.** Este documento lo genera
> `node scripts/rules-diff-bloque5.mjs` a partir del diff que vive en
> `tests/bloque5-reglas.test.js` (`buildProposedRules`). `firestore.rules` e
> `integrity.manifest.json` siguen **congelados** hasta que apruebes este diff.

- Archivo actual: `firestore.rules` (272 líneas)
- Archivo propuesto: 303 líneas
- Bloques modificados: **0**

## Cambios, uno por hallazgo

| Hallazgo | Qué cambia |
|---|---|
| **A-020** | Nuevas funciones `isNameLike` e `isRoleLike`: primer carácter **letra** (`\p{L}`); después letras con acentos y marcas combinantes (`\p{M}`), números, espacio, punto, coma, apóstrofe **recto** y **tipográfico**, y guion; el cargo admite además `/`, `&` y paréntesis. Sin saltos de línea ni `<`/`>`. Nombre 2–80, cargo ≤ 60. Se usan en `employees` (create y update) y en `attendance_logs.personName/personRole`. |
| **A-021** | `employees.create` exige `createdAt == request.time`. |
| **A-007** | `employees` se separa en `allow create` y `allow update`; el update exige `code == code` (el identificador no se puede cambiar). |
| **A-001** | `employees`: `allow get: if isStaff();` — el kiosco deja de leer fichas y valida con `settings/kiosk_index`. |
| **A-023** | `settings/kiosk_index`: `hasAll(['updatedAt','people'])` y `updatedAt == request.time`. Sin `.all()` (no existe): solo tamaño de la lista y claves del documento. |
| **A-022** | **Sin cambios en reglas**: `dayKey` no se compara con `clientTs`. Lo verifica la prueba 17. |

## Por qué `\p{L}` y comillas dobles (medido)

| Expresión | Resultado en el motor del emulador (RE2) |
|---|---|
| `[A-Za-zÁÉÍÓÚÜÑ…]` (acentos literales) | **Falla**: no coincide con «Ñandú» ni «María» |
| `[\u00C0-\u017F]` | **Falla**: RE2 interpreta `\u` como `u` |
| `"^\p{L}[\p{L}\p{M}0-9 .,'’\-]{1,}"` (comillas dobles) | **Funciona**: 14/14 casos esperados, incluidos `O'Brien`, `O’Brien`, `Ñandú`, `María José`, `Ana R.` y `Jose` + acento combinante |

Con `\p{L}` también pasan letras no latinas (p. ej. CJK): se acepta a
propósito (son nombres válidos y no abren inyección; `<`, `>` y saltos de
línea siguen prohibidos).

## Diff unificado

```diff
@@ -105,2 +105,23 @@ service cloud.firestore {
 
+    /**
+     * Nombre: el PRIMER carácter debe ser una LETRA (\p{L}). Después: letras
+     * (acentos y marcas combinantes \p{M}), números, espacio, punto, coma,
+     * apóstrofe recto o tipográfico y guion. Sin saltos de línea ni < ni >.
+     */
+    function isNameLike(value, maxSize) {
+      return value is string
+        && value.size() >= 2
+        && value.size() <= maxSize
+        && value.matches("^\\p{L}[\\p{L}\\p{M}0-9 .,'’\\-]{1,}")
+        && !value.matches("[\\n\\r<>]");
+    }
+
+    /** Cargo: igual que el nombre, más «/», «&» y paréntesis. */
+    function isRoleLike(value, maxSize) {
+      return value is string
+        && value.size() <= maxSize
+        && value.matches("^\\p{L}[\\p{L}\\p{M}0-9 .,'’\\-\\/&()]*")
+        && !value.matches("[\\n\\r<>]");
+    }
+
     /** Sello de tiempo del servidor exacto. */
@@ -113,6 +134,16 @@ service cloud.firestore {
     match /employees/{code} {
-      // El kiosco necesita `get` puntual por código (nunca listados).
-      allow get: if isStaff() || isKiosk();
+      // A-001: el kiosco ya NO lee fichas; valida con settings/kiosk_index.
+      allow get: if isStaff();
       allow list: if isStaff();
-      allow create, update: if isAdmin()
+      allow create: if isAdmin()
+        && isValidCode(code)
+        && request.resource.data.keys().hasOnly(['code', 'name', 'role', 'active', 'photoUrl', 'createdAt'])
+        && request.resource.data.keys().hasAll(['code', 'name', 'role', 'active'])
+        && request.resource.data.code == code
+        && isNameLike(request.resource.data.name, 80)
+        && isRoleLike(request.resource.data.role, 60)
+        && request.resource.data.createdAt == request.time
+        && request.resource.data.active is bool
+        && isText(request.resource.data.photoUrl, 500);
+      allow update: if isAdmin()
         && isValidCode(code)
@@ -121,5 +152,4 @@ service cloud.firestore {
         && request.resource.data.code == code
-        && isText(request.resource.data.name, 80)
-        && request.resource.data.name.size() >= 2
-        && isText(request.resource.data.role, 60)
+        && isNameLike(request.resource.data.name, 80)
+        && isRoleLike(request.resource.data.role, 60)
         && request.resource.data.active is bool
@@ -178,5 +208,4 @@ service cloud.firestore {
         && exists(/databases/$(database)/documents/employees/$(request.resource.data.personId))
-        && isText(request.resource.data.personName, 80)
-        && request.resource.data.personName.size() >= 2
-        && isText(request.resource.data.personRole, 60)
+        && isNameLike(request.resource.data.personName, 80)
+        && isRoleLike(request.resource.data.personRole, 60)
         && isValidAction(request.resource.data.action)
@@ -259,4 +288,6 @@ service cloud.firestore {
         && request.resource.data.keys().hasOnly(['updatedAt', 'people'])
+        && request.resource.data.keys().hasAll(['updatedAt', 'people'])
         && request.resource.data.people is list
-        && request.resource.data.people.size() <= 5000;
+        && request.resource.data.people.size() <= 5000
+        && request.resource.data.updatedAt == request.time;
       allow delete: if isAdmin() && docId == 'kiosk_index';
```

## Archivo propuesto completo

```
rules_version = '2';

/**
 * ============================================================================
 *  REGLAS DE PRODUCCIÓN — Sistema de Control de Asistencia HEPA
 * ============================================================================
 *
 *  Modelo de mínimo privilegio. Nada se permite sin autenticación y sin rol.
 *
 *  Roles (custom claims en el token de Authentication):
 *    admin      → gestión completa del personal y reportes
 *    supervisor → lectura de asistencias y permisos, sin escribir ni exportar
 *    kiosco     → solo crear asistencias y leer personas/índice por `get`
 *
 *  Decisiones documentadas:
 *   - `attendance_logs` es INMUTABLE para todos, incluido admin. Las
 *     correcciones se registran en `attendance_corrections` (nunca se
 *     modifica ni se marca el documento original).
 *   - El id de `attendance_corrections` ES el id del registro: una sola
 *     anulación por asistencia.
 *   - `incapacidades` es dato de salud: lectura y escritura SOLO admin.
 *   - NO se exige `active == true` al crear una asistencia: un check hecho
 *     sin conexión antes de desactivar a la persona debe poder sincronizarse.
 *   - `personId` se valida con el patrón de código ANTES de usarlo en
 *     `exists()`: un valor con "/" apuntaría a una subruta y se rechaza.
 *   - `get` puntual de `employees/{code}` y de `attendance_logs/{uuid}` se
 *     permite al kiosco (nunca `list`): son lecturas por id no adivinables.
 *   - El kiosco solo tiene `get` de `settings/kiosk_index`; `list` es de staff.
 *   - `audit_log` exige `targetPath` y `changedFields` (la app los envía
 *     siempre) y nunca guarda valores, solo nombres de campos.
 * ============================================================================
 */

service cloud.firestore {
  match /databases/{database}/documents {

    /* ------------------------------ Utilidades ------------------------------ */

    function isSignedIn() {
      return request.auth != null;
    }

    /** Rol declarado en los custom claims del token. */
    function role() {
      return isSignedIn() ? request.auth.token.get('role', '') : '';
    }

    function isAdmin() {
      return isSignedIn() && role() == 'admin';
    }

    function isSupervisor() {
      return isSignedIn() && role() == 'supervisor';
    }

    function isKiosk() {
      return isSignedIn() && role() == 'kiosco';
    }

    /** admin o supervisor: personal que lee datos operativos. */
    function isStaff() {
      return isAdmin() || isSupervisor();
    }

    /** Código normalizado: 2-20 caracteres en mayúsculas, números o guiones. */
    function isValidCode(code) {
      return code is string
        && code.size() >= 2
        && code.size() <= 20
        && code.matches('^[A-Z0-9][A-Z0-9-]{1,19}$');
    }

    /** UUID: formato del id de cada registro de asistencia. */
    function isValidUuid(value) {
      return value is string
        && value.matches('^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');
    }

    /** Fecha AAAA-MM-DD. */
    function isDayKey(value) {
      return value is string
        && value.size() == 10
        && value.matches('^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
    }

    /** Acción válida del kiosco. */
    function isValidAction(action) {
      return action in ['ENTRADA', 'COMIDA_SALIDA', 'COMIDA_REGRESO', 'SALIDA'];
    }

    /** Origen válido del registro. */
    function isValidOrigin(origin) {
      return origin in ['qr', 'manual'];
    }

    /** Zona horaria IANA (opcional en el registro). */
    function isValidTimeZone(tz) {
      return tz is string && tz.size() <= 64 && tz.matches('^[A-Za-z]+/[A-Za-z_+0-9-]+$');
    }

    /** Cadena de longitud controlada. */
    function isText(value, max) {
      return value is string && value.size() <= max;
    }

    /**
     * Nombre: el PRIMER carácter debe ser una LETRA (\p{L}). Después: letras
     * (acentos y marcas combinantes \p{M}), números, espacio, punto, coma,
     * apóstrofe recto o tipográfico y guion. Sin saltos de línea ni < ni >.
     */
    function isNameLike(value, maxSize) {
      return value is string
        && value.size() >= 2
        && value.size() <= maxSize
        && value.matches("^\\p{L}[\\p{L}\\p{M}0-9 .,'’\\-]{1,}")
        && !value.matches("[\\n\\r<>]");
    }

    /** Cargo: igual que el nombre, más «/», «&» y paréntesis. */
    function isRoleLike(value, maxSize) {
      return value is string
        && value.size() <= maxSize
        && value.matches("^\\p{L}[\\p{L}\\p{M}0-9 .,'’\\-\\/&()]*")
        && !value.matches("[\\n\\r<>]");
    }

    /** Sello de tiempo del servidor exacto. */
    function isServerTimestamp(value) {
      return value == request.time;
    }

    /* -------------------------------- Personas -------------------------------- */

    match /employees/{code} {
      // A-001: el kiosco ya NO lee fichas; valida con settings/kiosk_index.
      allow get: if isStaff();
      allow list: if isStaff();
      allow create: if isAdmin()
        && isValidCode(code)
        && request.resource.data.keys().hasOnly(['code', 'name', 'role', 'active', 'photoUrl', 'createdAt'])
        && request.resource.data.keys().hasAll(['code', 'name', 'role', 'active'])
        && request.resource.data.code == code
        && isNameLike(request.resource.data.name, 80)
        && isRoleLike(request.resource.data.role, 60)
        && request.resource.data.createdAt == request.time
        && request.resource.data.active is bool
        && isText(request.resource.data.photoUrl, 500);
      allow update: if isAdmin()
        && isValidCode(code)
        && request.resource.data.keys().hasOnly(['code', 'name', 'role', 'active', 'photoUrl', 'createdAt'])
        && request.resource.data.keys().hasAll(['code', 'name', 'role', 'active'])
        && request.resource.data.code == code
        && isNameLike(request.resource.data.name, 80)
        && isRoleLike(request.resource.data.role, 60)
        && request.resource.data.active is bool
        && isText(request.resource.data.photoUrl, 500);
      allow delete: if isAdmin();

      /* Permisos: lectura admin y supervisor; escritura solo admin. */
      match /permisos/{permitId} {
        allow read: if isStaff();
        allow create, update: if isAdmin()
          && request.resource.data.keys().hasOnly(['motivo', 'fecha', 'createdAt'])
          && request.resource.data.keys().hasAll(['motivo'])
          && isText(request.resource.data.motivo, 120)
          && request.resource.data.motivo.size() >= 3
          && (!('fecha' in request.resource.data)
            || request.resource.data.fecha == ''
            || isDayKey(request.resource.data.fecha));
        allow delete: if isAdmin();
      }

      /* Incapacidades: dato de salud. SOLO admin (ni el supervisor las ve). */
      match /incapacidades/{leaveId} {
        allow read: if isAdmin();
        allow create, update: if isAdmin()
          && request.resource.data.keys().hasOnly(['tipo', 'inicio', 'fin', 'createdAt'])
          && request.resource.data.keys().hasAll(['inicio', 'fin'])
          && isText(request.resource.data.tipo, 60)
          && isDayKey(request.resource.data.inicio)
          && isDayKey(request.resource.data.fin)
          && request.resource.data.fin >= request.resource.data.inicio;
        allow delete: if isAdmin();
      }
    }

    /* ----------------------------- Asistencias ----------------------------- */

    match /attendance_logs/{logId} {
      // Reconciliación offline: los ids son UUID, no adivinables.
      allow get: if isStaff() || isKiosk();
      allow list: if isStaff();

      allow create: if (isKiosk() || isAdmin())
        && isValidUuid(logId)
        && request.resource.data.keys().hasOnly([
          'personId', 'personName', 'personRole', 'action', 'origin',
          'clientTs', 'dayKey', 'deviceId', 'ts', 'syncStatus', 'createdBy', 'tz',
        ])
        && request.resource.data.keys().hasAll([
          'personId', 'personName', 'personRole', 'action', 'origin',
          'clientTs', 'dayKey', 'deviceId', 'ts',
        ])
        // El código se valida ANTES de usarlo en `exists()`: así un valor con
        // "/" (que apuntaría a una subruta) se rechaza sin llegar a evaluar la
        // ruta del documento. No se valida `active`: ver nota superior.
        && isValidCode(request.resource.data.personId)
        && exists(/databases/$(database)/documents/employees/$(request.resource.data.personId))
        && isNameLike(request.resource.data.personName, 80)
        && isRoleLike(request.resource.data.personRole, 60)
        && isValidAction(request.resource.data.action)
        && isValidOrigin(request.resource.data.origin)
        && isServerTimestamp(request.resource.data.ts)
        && request.resource.data.clientTs is number
        && request.resource.data.clientTs > 0
        // Reloj del dispositivo: hasta 5 min adelante y 30 días atrás.
        && request.resource.data.clientTs <= request.time.toMillis() + 300000
        && request.resource.data.clientTs >= request.time.toMillis() - 2592000000
        && isDayKey(request.resource.data.dayKey)
        && isText(request.resource.data.deviceId, 64)
        && request.resource.data.deviceId.size() >= 3
        && (!('syncStatus' in request.resource.data)
          || request.resource.data.syncStatus in ['synced', 'pending'])
        && (!('createdBy' in request.resource.data)
          || isText(request.resource.data.createdBy, 32))
        && (!('tz' in request.resource.data) || isValidTimeZone(request.resource.data.tz));

      // INMUTABLE: nadie edita ni borra asistencias.
      allow update, delete: if false;
    }

    /* ------------------------ Anulaciones de asistencia ------------------------ */

    match /attendance_corrections/{correctionId} {
      allow read: if isStaff();
      allow create: if isAdmin()
        // El id de la anulación ES el id del registro: una sola anulación por
        // asistencia. Un segundo intento falla porque el documento ya existe.
        && isValidUuid(correctionId)
        && request.resource.data.keys().hasOnly(['logId', 'motivo', 'by', 'ts'])
        && request.resource.data.keys().hasAll(['logId', 'motivo', 'by', 'ts'])
        && request.resource.data.logId == correctionId
        && isValidUuid(request.resource.data.logId)
        && exists(/databases/$(database)/documents/attendance_logs/$(request.resource.data.logId))
        && isText(request.resource.data.motivo, 200)
        && request.resource.data.motivo.size() >= 5
        && request.resource.data.by == request.auth.uid
        && isServerTimestamp(request.resource.data.ts);
      allow update, delete: if false;
    }

    /* -------------------------------- Auditoría -------------------------------- */

    match /audit_log/{entryId} {
      allow read: if isAdmin();
      allow create: if isAdmin()
        && isValidUuid(entryId)
        && request.resource.data.keys().hasOnly([
          'actorUid', 'actorEmail', 'action', 'targetPath', 'changedFields', 'ts',
        ])
        // `targetPath` y `changedFields` son OBLIGATORIOS: la regla los valida
        // y la aplicación los envía siempre (ver js/repository.js writeAudit).
        && request.resource.data.keys().hasAll([
          'actorUid', 'actorEmail', 'action', 'targetPath', 'changedFields', 'ts',
        ])
        && request.resource.data.actorUid == request.auth.uid
        && request.resource.data.actorEmail == request.auth.token.email
        && isServerTimestamp(request.resource.data.ts)
        && isText(request.resource.data.action, 64)
        && request.resource.data.action.size() >= 3
        && isText(request.resource.data.targetPath, 300)
        && request.resource.data.targetPath.size() >= 3
        && request.resource.data.changedFields is list
        && request.resource.data.changedFields.size() <= 20;
      // El kiosco no escribe auditoría y el historial es inmutable.
      allow update, delete: if false;
    }

    /* ---------------------------- Índice del kiosco ---------------------------- */

    match /settings/{docId} {
      // El kiosco solo puede LEER el documento del índice (`get`), nunca listar.
      // En `list` el `docId` es nulo, así que el permiso se basa solo en el rol.
      allow get: if docId == 'kiosk_index' && (isStaff() || isKiosk());
      allow list: if isStaff();
      allow create, update: if isAdmin()
        && docId == 'kiosk_index'
        && request.resource.data.keys().hasOnly(['updatedAt', 'people'])
        && request.resource.data.keys().hasAll(['updatedAt', 'people'])
        && request.resource.data.people is list
        && request.resource.data.people.size() <= 5000
        && request.resource.data.updatedAt == request.time;
      allow delete: if isAdmin() && docId == 'kiosk_index';
    }

    /* --------------------------- Cualquier otra ruta --------------------------- */
    // Falla cerrado: nada fuera de lo anterior es accesible.
    match /{document=**} {
      allow read, write: if false;
    }
  }
}

```

## Pruebas que lo acompañan

`tests/bloque5-reglas.test.js` corre contra una **copia temporal** con este
diff (no toca `firestore.rules`). Resultado: **18/18 en verde** (16 de reglas +
2 de forma del diff).

```bash
npx firebase emulators:exec --only firestore --project demo-hepa \
  "npx vitest run tests/bloque5-reglas.test.js --config vitest.rules.config.js"
```

1. rechaza un name de solo espacios
2. rechaza un name de una sola letra
3. acepta el apóstrofe recto y el tipográfico (O'Brien / O’Brien)
4. acepta nombres reales con Ñ, acentos y marcas combinantes
5. rechaza < y > en name y en role
6. rechaza saltos de línea en el cargo
7. acepta cargo con /, & y paréntesis
8. rechaza un createdAt distinto del sello del servidor
9. acepta createdAt con serverTimestamp()
10. rechaza cambiar el code en un update
11. rechaza personName de solo espacios en la asistencia
12. rechaza un índice de más de 5000 personas
13. rechaza un updatedAt que no es del servidor
14. el kiosco NO puede get employees/{code}
15. el kiosco SÍ puede get settings/kiosk_index
16. admin y supervisor siguen leyendo employees
17. el diff NO compara dayKey con clientTs

## Qué reglas siguen SIN cobertura de prueba

| Rama / situación | ¿Cubierta? | Comentario |
|---|---|---|
| Cargo vacío (`''`) | No | `isRoleLike` lo permite; la interfaz lo exige con el campo obligatorio |
| `photoUrl` con URL malformada | No | Solo se valida longitud ≤ 500 |
| Límites de `clientTs` (±5 min / −30 días) | Sí | En `tests/rules/asistencias.test.js` (este diff no los toca) |
| `attendance_corrections` y `audit_log` | Sí | En `tests/rules/asistencias.test.js` |
| Permisos e incapacidades | Sí | En `tests/rules/permisos.test.js` |
| Kiosco intentando `list` de `employees` | Sí | Prueba existente; sigue denegado |
| `storage.rules` | Sí | Todo denegado; sin cambios |

## Al aprobar (cómo se aplicará)

1. Copiar el archivo propuesto a `firestore.rules`.
2. `npm run test:rules` y `npm run audit:rules` en verde.
3. `npm run integrity:update` (nuevo hash de `firestore.rules`).
4. Commit aparte, solo con `firestore.rules` e `integrity.manifest.json`.
5. **Nada se despliega** hasta la ventana de cambio y con tu autorización.
