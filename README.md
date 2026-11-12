# Sistema de Control de Asistencia HEPA

Aplicación web instalable (PWA) para registrar la asistencia del personal de
Refaccionarias HEPA mediante código QR o tecleando el código personal. Funciona
en modo kiosco (tablet fija), en PC y en celular, **incluso sin internet**.

- **Producción:** <https://asistenciabecarioshepa.web.app>
- **Proyecto de Firebase:** `asistenciabecarioshepa`
- **Zona horaria:** `America/Mexico_City` (configurable en `js/config.js`)

---

## Índice

1. [Requisitos](#1-requisitos)
2. [Instalación](#2-instalación)
3. [Desarrollo local con emuladores](#3-desarrollo-local-con-emuladores)
4. [Pruebas](#4-pruebas)
5. [Entornos](#5-entornos)
6. [Cómo desplegar](#6-cómo-desplegar)
7. [Cuentas: admin, supervisor y kiosco](#7-cuentas-admin-supervisor-y-kiosco)
8. [Agregar personas y códigos](#8-agregar-personas-y-códigos)
9. [Respaldo y restauración](#9-respaldo-y-restauración)
10. [Solución de problemas](#10-solución-de-problemas)
11. [Seguridad](#11-seguridad)

---

## 1. Requisitos

| Herramienta | Versión mínima | Para qué |
|---|---|---|
| Node.js | 20 LTS | Compilar y ejecutar los scripts |
| npm | 10 | Dependencias |
| Java (JRE) | 11 | Emulador de Firestore |
| Git | 2.40 | Control de versiones |
| Chrome | actual | Navegador objetivo (Android y Windows) |

Para desplegar hace falta además la CLI de Firebase (ya está en
`devDependencies`, se usa con `npx`) y una cuenta con permisos en el proyecto.

## 2. Instalación

```bash
git clone <url-del-repositorio>
cd AsistenciaPersonalHEPA
npm install
```

Copia el archivo de ejemplo y rellena los valores del proyecto de Firebase
(**Configuración del proyecto → Tus apps → Configuración del SDK**):

```bash
copy .env.example .env.local     # Windows
cp .env.example .env.local       # Linux / macOS
```

> `.env.local` está en `.gitignore`: **nunca** se sube al repositorio. La clave
> de API web de Firebase es pública (va en el cliente), pero se mantiene fuera
> del código para que cada entorno use la suya. La seguridad real la dan las
> reglas de Firestore, Auth y App Check.

### Comandos disponibles

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo con recarga (sin emuladores) |
| `npm run dev:emu` | Emuladores + servidor de desarrollo, todo en uno |
| `npm run emu` | Solo los emuladores (Auth y Firestore) |
| `npm run seed` | Siembra datos ficticios en el emulador |
| `npm run seed:users` | Crea admin/supervisor/kiosco de prueba con sus claims |
| `npm run build` | Build de **producción** en `dist/` |
| `npm run build:emu` | Build para **emuladores** en `dist-emu/` |
| `npm run tablet` | Build con emuladores + preview para probar en una tablet real |
| `npm run tablet:full` | **Todo en uno** para la tablet: emuladores + datos + build + preview |
| `npm run test` | Pruebas unitarias (Vitest) |
| `npm run test:rules` | Pruebas de las reglas de Firestore |
| `npm run test:scripts` | Pruebas de los scripts de producción (emulador) |
| `npm run test:all` | Ambas suites (`test` + `test:rules`) |
| `npm run integrity:check` | Verifica hashes y cabeceras de los archivos críticos |
| `npm run integrity:update` | Regenera los hashes aprobados (solo el responsable) |
| `npm run test:browser` | Pruebas en el navegador del build de emuladores (Playwright): pestaña única, avisos y errores |

## 3. Desarrollo local con emuladores

Los emuladores permiten trabajar **sin tocar la base de datos real**. Usan el
proyecto ficticio `demo-hepa` (prefijo `demo-`: Firebase no lo considera
productivo y no pide credenciales).

**Terminal 1** — emuladores:

```bash
npm run emu
```

Queda disponible:

| Servicio | URL |
|---|---|
| Emulador de Firestore | <http://127.0.0.1:8080> |
| Emulador de Auth | <http://127.0.0.1:9099> |
| Interfaz de los emuladores | <http://127.0.0.1:4000> |

**Terminal 2** — datos de prueba y aplicación:

```bash
npm run seed          # 10 personas, permisos, incapacidades y registros
npm run seed:users    # cuentas de prueba (ver tabla siguiente)
npm run dev:emu       # app en http://localhost:5173
```

### Cuentas de prueba del emulador

| Correo | Contraseña | Rol |
|---|---|---|
| `admin1@hepa.local` | `AdminDemo123!` | admin |
| `supervisor1@hepa.local` | `SuperDemo123!` | supervisor |
| `kiosco1@hepa.local` | `KioscoDemo123!` | kiosco |

### Códigos de prueba

| Código | Persona | Nota |
|---|---|---|
| `HEPA-101` | Ana Lucía Ramírez | activa |
| `HEPA-102` | Bruno Estrada | activa, con un permiso |
| `HEPA-110` | Jorge Peña | **inactiva** (debe rechazarse) |
| `HEPA-999` | — | **no existe** (para probar errores) |

### Probar en una tablet real sin tocar producción

Sigue **[docs/PRUEBA-TABLET.md](docs/PRUEBA-TABLET.md)**. Resumen: `npm run tablet`
sirve el build con emuladores en `http://localhost:4173` (solo localhost) y la
tablet accede por el **reenvío de puertos** de `chrome://inspect`, de modo que
para ella la app vive en `localhost` (contexto seguro: cámara, service worker e
instalación funcionan).

## 4. Pruebas

```bash
npm run test            # unitarias: código, anti-duplicado, cola offline, entornos
npm run test:rules      # reglas de Firestore contra el emulador
npm run test:all        # las dos
npm run verify:access   # 21 comprobaciones del modelo de acceso
npm run test:scripts    # 27 comprobaciones de los scripts de producción
node tools/check-contrast.mjs                            # contraste AA
node tools/check-encoding.mjs                            # UTF-8 sin BOM
node tools/test-responsive.mjs http://127.0.0.1:4173/    # capturas + desbordamiento
```

### Lighthouse móvil

```bash
npm run build
node _serve.mjs 5201 dist          # sirve dist/ con cabeceras y gzip de producción
node tools/lighthouse-kiosk.mjs http://127.0.0.1:5201/ sin-configurar
node tools/lighthouse-kiosk.mjs http://127.0.0.1:5201/ configurado   # requiere emuladores
```

Objetivo: **≥ 90** en Rendimiento, Accesibilidad, Buenas prácticas y SEO.

## 5. Entornos

Solo hay dos entornos y **no se pueden confundir**:

| Entorno | Proyecto | Build | Cómo se levanta |
|---|---|---|---|
| Desarrollo | `demo-hepa` (emuladores) | `dist-emu/` | `npm run dev:emu`, `npm run tablet` |
| Producción | `asistenciabecarioshepa` | `dist/` | `npm run build`, `npm run deploy:prod` |

La app **valida su propio `projectId`** al arrancar (`js/config.js` →
`validateConfig()`): un build de producción se niega a funcionar con otro
proyecto y viceversa. Además:

- `scripts/build.mjs` borra la carpeta de salida y verifica que el artefacto no
  contenga señales del modo contrario.
- `scripts/guard-deploy.mjs` reconstruye desde cero, revisa `dist/`, pasa siempre
  `--project` explícito, **rechaza `--force`/`-f`/`--non-interactive`** (podrían
  borrar índices) y exige la bandera `--confirmo-despliegue-a-produccion`.
- `.firebaserc` tiene **solo** el alias `production` → `asistenciabecarioshepa`.
  **No hay alias `default`**: un `firebase deploy` a secas **falla** en lugar de
  publicar en producción sin querer.

## 6. Cómo desplegar

Lee antes **[docs/DESPLIEGUE.md](docs/DESPLIEGUE.md)**: contiene el **estado real
de producción**, la ventana de cambio, las pruebas de humo, la reversión y el
procedimiento paso a paso.

**Estado real (8-nov-2026):**

| Elemento | Estado |
|---|---|
| Reglas de Firestore | **Ya publicadas y estrictas** (historial de la consola, 8-nov 21:49) |
| Hosting | **Sin publicar** («Site Not Found») |
| Índices | **Posiblemente 4** en producción; el repositorio declara `[]` |

Por eso la ventana pendiente es **publicar hosting** (+ reglas actualizadas si se
aprueba el Bloque 5) y **decidir los índices**: si la CLI pregunta si quiere
borrarlos, la respuesta es **NO**.

Resumen:

```bash
firebase login
npm run deploy:prod -- --confirmo-despliegue-a-produccion
```

El script pide la bandera explícita: es la protección contra publicar por error.
**Nunca** ejecutes `firebase deploy` a secas ni con `--force`.

> **Reversión:** solo hacia versiones **estrictas** (historial de reglas de la
> consola o `rules-backup/PUBLICADAS-2026-11-08.rules`). Nunca se vuelve a reglas
> abiertas ni a las del prototipo. Ver `rules-backup/README.md`.

| `npm run verify:access` | Verifica el modelo de acceso contra el emulador |
| `npm run test:scripts` | Pruebas de los scripts de respaldo y limpieza (emulador) |
| `npm run verify:encoding` | Comprueba que todo esté en UTF-8 sin BOM |
| `npm run integrity:check` | Verifica cabeceras de Hosting, índices y hashes aprobados |
| `npm run integrity:update` | **Solo el responsable**: actualiza los hashes tras aprobar un cambio |
| `npm run verify:prod` | **Solo lectura**: reglas publicadas, claims e índices |
| `npm run rules:compare` | Compara las reglas publicadas (copia de la consola) con `firestore.rules` |
| `npm run claims` | Asigna el rol (claim) a una cuenta |

## 7. Cuentas: admin, supervisor y kiosco

### Crear una cuenta

1. **Consola de Firebase → Authentication → Users → Añadir usuario** (correo y
   contraseña). Marca el correo como verificado.
2. Asigna el rol con el script (claim personalizado):

```bash
# Requiere credenciales locales: gcloud auth application-default login
npm run claims -- --email admin@hepa.mx --role admin
npm run claims -- --email supervisor@hepa.mx --role supervisor
npm run claims -- --email kiosco-tablet1@hepa.mx --role kiosco
```

Para crear la cuenta y el rol de una vez:

```bash
npm run claims -- --email kiosco-tablet2@hepa.mx --role kiosco --create --password "ClaveTemporal123"
```

Comprobar el rol de una cuenta:

```bash
npm run claims -- --email admin@hepa.mx --show
```

### Roles y permisos

| Rol | Puede |
|---|---|
| **kiosco** | Registrar asistencias. Leer una persona concreta por código y el índice del kiosco. **No** lista personas, ni toca ajustes, ni auditoría. |
| **supervisor** | Ver personas, asistencias, permisos y anulaciones. **No** ve incapacidades (dato de salud) ni modifica nada. |
| **admin** | Todo: personas, permisos, incapacidades, anulaciones con motivo, exportaciones y auditoría. |

### Rotar la cuenta de una tablet

1. Expulsa la sesión en la tablet: **Administración → Desvincular dispositivo**.
2. Asigna una contraseña nueva a esa cuenta (o crea otra y asígnale el claim
   `kiosco`).
3. En la tablet, vuelve a configurar el dispositivo con la cuenta nueva.

> El kiosco guarda solo el **token** de sesión, nunca la contraseña. Una cuenta
> por tablet permite revocar un dispositivo sin afectar a los demás.

## 8. Agregar personas y códigos

1. Entra como **admin** (enlace *Administración* del kiosco).
2. Pestaña **Personal → Nuevo**.
3. Rellena:
   - **Código / matrícula** (obligatorio): solo letras, números y guiones, de 2
     a 20 caracteres. Ejemplos válidos: `HEPA-101`, `JP-07`, `A1`. **No** se
     admiten espacios, acentos ni `/`. El código es el `documentId` en Firestore
     y lo que la persona teclea o lleva en su QR.
   - **Nombre completo** y **cargo**.
   - **Permisos** e **incapacidades** (opcionales).
4. Guarda: la app genera el **QR** para imprimir y actualiza el índice del
   kiosco en la misma operación.

### Reglas de los códigos

- Se normalizan a mayúsculas y sin espacios (`js/utils/id.js`).
- La comparación **no distingue mayúsculas de minúsculas**.
- No se pueden repetir (la app y las reglas lo impiden).
- **No existe un listado público de códigos**: en el kiosco solo se resuelve el
  código tecleado (una lectura por documento).

### Desactivar en vez de eliminar

- **Desactivar** (interruptor de la tarjeta): es la acción normal cuando alguien
  deja de trabajar. Conserva historial, permisos e incapacidades.
- **Eliminar** (papelera, solo admin): únicamente para altas erróneas. Los
  checks *pendientes de sincronizar* de esa persona serán rechazados y su
  historial queda sin ficha. La app avisa antes de continuar.


## 9. Respaldo y restauración

### 9.1 Respaldo completo (solo lectura)

```bash
gcloud auth application-default login                     # una vez
node scripts/backup-export.mjs --confirmo-respaldo-de-produccion
```

Crea `respaldos/<AAAA-MM-DDThh-mm-ss>/` con un archivo `<coleccion>.json` por
colección raíz (`employees`, `attendance_logs`, `attendance_corrections`,
`audit_log`, `settings`, y las rutas antiguas `artifacts/...` si existen), las
subcolecciones (`permisos`, `incapacidades`) dentro de cada documento y un
`manifest.json` con el recuento. **No escribe nada en Firestore.**

> Los documentos de `attendance_logs` son **inmutables** desde el cliente: un
> respaldo es la única vía de recuperar un registro borrado por error en la
> consola.
>
> La carpeta `respaldos/` está en `.gitignore`: contiene datos personales.

### 9.2 Restauración real (`scripts/restore-import.mjs`)

La restauración **no es automática**. El script:

- **Simula por defecto** (`--dry-run` implícito): informa de lo que haría y no
  escribe nada.
- Solo escribe con `--confirmo-restaurar`, y sobre un proyecto que no sea
  `demo-*` exige además `--confirmo-produccion`.
- Reconstruye la jerarquía completa (documento → subcolecciones) y convierte
  `{ "__type": "timestamp", "value": "ISO" }` a `Timestamp` de Firestore.
- Con `--verificar` compara el respaldo con la base después de restaurar
  (documentos, rutas y campos) y **falla si hay diferencias** (ida y vuelta).

Procedimiento:

```bash
# 0) Un respaldo NUEVO del estado actual antes de tocar nada.
node scripts/backup-export.mjs --confirmo-respaldo-de-produccion

# 1) Ensayo: ver qué haría, sin escribir.
node scripts/restore-import.mjs --project asistenciabecarioshepa \
  --from respaldos/<fecha>

# 2) Aplicar de verdad (solo con autorización del responsable).
node scripts/restore-import.mjs --project asistenciabecarioshepa \
  --from respaldos/<fecha> --confirmo-restaurar --confirmo-produccion --verificar
```

Ensayo previo sin tocar producción (recomendado antes del paso 2): restaurar el
mismo respaldo en el emulador (`FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
--project demo-hepa --confirmo-restaurar --verificar`) y comprobar que
`--verificar` termina en verde.

### 9.3 Frecuencia

Respaldo **semanal** programado y **prueba de restauración mensual** en el
emulador (ver `docs/OPERACION.md` → respaldo y continuidad).

## 10. Solución de problemas

### "Cámara bloqueada" o "Permiso denegado"

1. En Chrome: candado de la barra de direcciones → **Permisos → Cámara →
   Permitir**.
2. Recarga la página.
3. Si el icono de cámara sigue tachado, revisa que **otra aplicación** no la esté
   usando (videollamada abierta) y cierra Chrome del todo.
4. Mientras tanto, el registro manual por código funciona sin cámara.

Recuerda: la cámara solo está disponible en **HTTPS** o en `localhost`. En una
tablet real, usa el reenvío de puertos de
[docs/PRUEBA-TABLET.md](docs/PRUEBA-TABLET.md).

### "Sin conexión: no puedo verificar este código"

El dispositivo no ha descargado el índice del kiosco. Conéctalo a internet una
vez y abre la app: el índice se guarda para futuras sesiones sin red.

### "Abre la app con internet al menos una vez para configurarla"

La tablet nunca inició sesión con su cuenta de kiosco. Conéctala a internet,
pulsa **Administración** e inicia sesión con la cuenta del dispositivo.

### "Dispositivo sin configurar"

La sesión del kiosco se perdió (por ejemplo, al borrar los datos del sitio). Se
resuelve volviendo a configurar el dispositivo con su cuenta.

### "Revisa la fecha y hora del dispositivo"

El reloj de la tablet está desajustado (más de 5 minutos en el futuro o más de
30 días en el pasado), por eso Firestore rechazó el registro. Corrige la fecha
y hora en **Ajustes → Sistema → Fecha y hora** (activa la hora automática) y
vuelve a registrar.

### "Hay una nueva versión disponible"

La app no se recarga sola: pulsa **Actualizar** cuando no haya nadie
registrándose. En modo kiosco conviene actualizar entre turnos.

### Registros pendientes de sincronizar

Aparecen en la barra de estado. Se envían solos al recuperar la red; también
puedes forzarlo con **Sincronizar ahora**. Si el servidor rechaza uno, queda
marcado como *rechazado* con el motivo y se puede exportar a CSV desde el panel.

### El emulador no arranca ("port taken")

Otro proceso ocupa el 8080 o el 9099. Ciérralo (o detén un emulador anterior) y
vuelve a ejecutar `npm run emu`.

### El build de producción se niega a compilar

Falta alguna variable `VITE_FIREBASE_*` en `.env.local`, o el `projectId` no es
`asistenciabecarioshepa`. El mensaje indica exactamente cuál falta.

## 11. Seguridad

- Reglas de Firestore de mínimo privilegio en [`firestore.rules`](firestore.rules).
- Roles por custom claims: `admin`, `supervisor`, `kiosco`.
- Asistencias, anulaciones y auditoría **inmutables** desde el cliente.
- App Check con reCAPTCHA v3 (modo monitor por ahora).
- CSP estricta, HSTS y cabeceras de seguridad en Hosting.

### Integridad de los archivos críticos

Tres archivos de configuración están protegidos por `integrity.manifest.json`
(hashes SHA-256 aprobados):

| Archivo | Qué protege |
|---|---|
| `firebase.json` | Cabeceras de seguridad (CSP, HSTS, COOP…) y cachés de Hosting |
| `firestore.indexes.json` | Índices compuestos (**hoy ninguno**: `{ "indexes": [], "fieldOverrides": [] }`) |
| `firestore.rules` | Reglas de seguridad (**congelado**) |

La verificación **aborta** el despliegue, las pruebas de scripts y las de acceso
si alguno cambia o si `firebase.json` pierde una cabecera:

```bash
npm run integrity:check     # comprobar
```

Si un cambio está **aprobado**, el responsable actualiza los hashes:

```bash
npm run integrity:update
git diff integrity.manifest.json   # revisar y commitear a mano
```

> Herramientas como `firebase init` (`firebase init firestore`, o `firebase init`
> completo) **descargan los índices existentes** y **reescriben
> `firestore.indexes.json` sin preguntar**, antes de cualquier otra pregunta: en
> la Fase 6 eso dejó el archivo con 4 índices y sin salto de línea final (ver
> `docs/AUDITORIA-CORRECCIONES.md` §Bloque 1). **No se ejecuta `firebase init`
> en este repositorio.** Si hiciera falta, responde **«No»** a «Overwrite?» y
> comprueba `git status` + `npm run integrity:check` al terminar: el hash
> detecta cualquier reescritura.

El detalle completo, los riesgos residuales y los pasos manuales en la consola
están en **[docs/SEGURIDAD.md](docs/SEGURIDAD.md)**.

| `npm run deploy:prod` | Despliegue a producción (exige bandera de confirmación) |
