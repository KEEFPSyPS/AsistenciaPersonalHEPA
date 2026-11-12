# Despliegue a producción — Sistema de Control de Asistencia HEPA

Proyecto único: **`asistenciabecarioshepa`** · Sitio: <https://asistenciabecarioshepa.web.app>

> ⚠️ **Nada de este documento se ejecuta sin autorización explícita del responsable.**
> Los comandos contra producción están protegidos por `scripts/guard-deploy.mjs`,
> que exige la bandera `--confirmo-despliegue-a-produccion`, el proyecto
> explícito (`--project`, nunca el alias `default`), reconstruye el artefacto
> desde cero, verifica que no contenga señales del modo emulador y **rechaza
> `--force`, `-f` y `--non-interactive`** (podrían borrar índices).

**Índice**

0. [Estado REAL de producción](#0-estado-real-de-producción-a-8-nov-2026-dato-de-la-consola)
1. [Antes de la ventana de cambio](#1-antes-de-la-ventana-de-cambio)
2. [La ventana de cambio](#2-la-ventana-de-cambio)
3. [Verificación posterior al despliegue](#3-verificación-posterior-al-despliegue)
4. [Después de la ventana](#4-después-de-la-ventana)
5. [Reversión](#5-reversión)
6. [Ramas y versión](#6-ramas-y-versión)
7. [Resumen de comandos](#7-resumen-de-comandos)

---

## 0. Estado REAL de producción (a 8-nov-2026, dato de la consola)

| Elemento | Estado | Fuente |
|---|---|---|
| **Reglas de Firestore** | **Publicadas y ESTRICTAS** («REGLAS DE PRODUCCIÓN — Sistema de Control de Asistencia HEPA»), versión del **8-nov 21:49** y dos anteriores del 21:46 | Historial de reglas de la consola (aportado por el responsable) |
| **Hosting** | **No publicado**: el sitio muestra «Site Not Found» (pendiente de que el responsable lo confirme en la consola) | Observación del responsable |
| **Índices** | **Posiblemente 4** en producción; el repositorio declara `[]` | Deducción del historial (`firebase init firestore` descarga los existentes): **SUPUESTO** hasta ejecutar `verify:prod` |
| **Datos** | Los de la app anterior, intactos (el despliegue de reglas no toca datos) | — |

**Cómo se publicaron las reglas:** `firebase deploy --only firestore` **sin
`--project`**, del historial de la Fase 6. `.firebaserc` tenía el alias
`default` y la CLI apuntó en silencio a producción. Ese comando publica **reglas
e índices**; **no** toca Hosting. Análisis completo:
[`AUDITORIA-CORRECCIONES.md`](AUDITORIA-CORRECCIONES.md) → «Hallazgo de consola».

**Lo que esto cambia en este documento:**

1. Ya **no** hay «reglas anteriores» a las que volver. **Revertir nunca**
   significa reabrir la base ni reponer las reglas del prototipo: se corrige
   hacia adelante o se vuelve a la última versión **ESTRICTA** del historial.
2. La **ventana pendiente** es: **publicar hosting**, **publicar las reglas
   actualizadas (tras el Bloque 5, si se aprueba)** y **decidir los índices**.
3. Hasta esa ventana, `npm run verify:prod` **debe** decir que las reglas
   publicadas **no** coinciden con las locales si falta el Bloque 5 (o coincidir
   si no hay cambios pendientes). Ambos resultados son informativos; el fallo
   real sería un hosting publicado con reglas sin publicar.
4. `.firebaserc` ya **no tiene alias `default`** y `guard-deploy` **rechaza
   `--force`**, `-f` y `--non-interactive`: no se puede repetir el accidente.

---

## 1. Antes de la ventana de cambio

Estas tareas **no afectan** a la versión anterior que sigue en producción y
pueden hacerse cualquier día.

### 1.1 Comprobar que Hosting está activado y existe el sitio

⚠️ **Esta es la PRIMERA publicación.** Hoy `https://asistenciabecarioshepa.web.app`
muestra **«Site Not Found»**, así que hay que confirmar que Hosting está
activado antes de la ventana:

1. **Firebase Console → Build → Hosting**. Si es la primera vez, la consola
   ofrece **«Comenzar»** (activar Hosting). Actívalo.
2. Comprueba que existe el sitio por defecto:

```bash
firebase hosting:sites:list --project asistenciabecarioshepa
```

Debe aparecer `asistenciabecarioshepa`. Si no aparece, créalo desde la consola o
con `firebase hosting:sites:create`.

> Si Hosting **no** está activado, `npm run deploy:prod` fallará en el destino
> `hosting`. Actívalo **antes** de la ventana de cambio.

### 1.2 Comprobar si Cloud Storage está habilitado

`npm run deploy:prod` incluye el destino `storage` **solo si el proyecto tiene
un bucket**. Si no lo tiene, el script lo omite automáticamente y el despliegue
**no falla**.

Compruébalo antes:

```bash
firebase projects:buckets:list --project asistenciabecarioshepa
```

- **Devuelve un bucket** → `storage` se incluirá y se publicarán `storage.rules`.
- **Error o lista vacía** → Storage no está habilitado. Es correcto: la app
  **no usa Firebase Storage** (las fotos quedaron fuera de alcance), así que el
  despliegue seguirá adelante sin ese destino.

> **Qué pasa si un destino falla después de publicar otros** (comportamiento
> observado de la CLI, no garantizado por contrato): `firebase deploy` procesa
> los destinos en secuencia y **no hace rollback automático** de los ya
> publicados. Si publica `hosting` y después falla `firestore`, el sitio nuevo
> queda arriba con **las reglas que ya estaban publicadas** (las estrictas del
> 8-nov, no las del prototipo: eso es la ventaja del estado actual). Aun así,
> este documento indica desplegar `hosting` + `firestore` **en el mismo comando**
> y verificar inmediatamente después. Si algo falla a medias, ver la sección 5.

### 1.3 Índices compuestos: el repositorio declara **ninguno**

`firestore.indexes.json` está en su forma canónica y **no declara índices
compuestos**:

```json
{ "indexes": [], "fieldOverrides": [] }
```

Es una decisión explícita (ver `docs/AUDITORIA.md`, A-002), no un archivo
incompleto:

| Consulta real de la app | ¿Necesita índice compuesto? |
|---|---|
| Panel: escucha `attendance_logs` sin `where` y filtra en memoria por día, persona y origen | No |
| `employees` ordenado por `name` (`orderBy` de un campo) | No: lo cubre el índice automático |
| `employees/{code}/permisos` y `.../incapacidades` con `orderBy` de **un** campo | No: índice automático |
| Correcciones y auditoría: escucha de colección completa | No |

Los índices que aparecían antes en este documento (`dayKey`, `personId`,
`origin`, `deviceId`, `permisos.fecha`, `incapacidades.inicio`,
`audit_log.ts`) eran una **propuesta**. La versión que llegó a publicarse el
8-nov (publicada por `firebase deploy --only firestore`) tenía **siete**. Hoy el
repositorio declara **cero**. Si en el futuro una consulta pasa a filtrar en
Firestore (por ejemplo el reporte por rango de fechas propuesto en A-025), se
añade **solo ese** índice al archivo, se sube `EXPECTED_INDEXES` en
`scripts/integrity-check.mjs`, se ejecuta `npm run integrity:update` y se
despliega con días de antelación.

### Índices en producción: la pregunta de la CLI y la regla del NO

En producción hay **posiblemente 4** índices (deducción del historial; a
confirmar con `verify:prod`). Como `firestore.indexes.json` declara **cero**,
`firebase deploy` **preguntará si quiere BORRARLOS**:

```
? Would you like to delete these indexes? ...
```

**La respuesta es SIEMPRE `NO`.** Y además:

- **Nunca `--force`** (ni `-f`, ni `--non-interactive`). `guard-deploy` los
  **rechaza** y, si se invocara la CLI a mano, `--force` borra sin preguntar.
- Si la CLI no deja continuar sin responder, **cancela** (Ctrl+C) y consulta con
  el responsable: significa que los índices declarados y los desplegados no
  cuadran, y eso se resuelve **en la ventana**, no a la carrera.
- **Decisión de índices en la ventana** (elegir una):
  1. **Dejarlos como están** (no desplegar `firestore:indexes`): basta con
     publicar `hosting` + `firestore:rules`.
  2. **Declararlos** en `firestore.indexes.json` **antes** de desplegar (con
     `npm run verify:prod` para ver cuáles hay) y publicarlos: así la CLI no
     pregunta nada y queda documentado.
  3. **Borrarlos a propósito** (solo si el responsable lo decide): es un cambio
     destructivo y nunca se hace con `--force` a ciegas.

> **SUPUESTO:** no se ha consultado la consola del proyecto real. Los «4» salen
> del historial (`firebase init firestore` vuelca los índices existentes del
> servidor en el archivo) y de tu confirmación; se cerrará con `verify:prod`.

### 1.4 Guardar la versión ESTRICTA publicada (para poder comparar y revertir)

Ya hay reglas publicadas y son las estrictas. Lo que falta es **tenerlas en el
repositorio** para comparar y para poder volver a ellas:

1. Abre **Firebase Console → Firestore Database → pestaña «Reglas» → Historial**.
2. Abre la versión publicada (8-nov **21:49**, la del encabezado «REGLAS DE
   PRODUCCIÓN — …») y **copia todo** el texto.
3. Pégalo en `rules-backup/PUBLICADAS-2026-11-08.rules` (se guarda en el
   repositorio; no contiene secretos).
4. Compara con el repositorio:

```bash
npm run rules:compare -- rules-backup/PUBLICADAS-2026-11-08.rules
```

- **Idénticas** → lo publicado es el `firestore.rules` del repositorio (commit
  `bcd1783`/`HEAD`). No falta ningún cambio de reglas del Bloque 0.
- **Distintas** → el script lista los `allow` que solo están en uno de los dos.
  **No se publica nada** hasta entender cada diferencia con el historial.

**Ese archivo (o la versión estricta del historial) es la ÚNICA vía de
reversión.** Nunca las reglas del prototipo.

### 1.5 Historial de versiones de Hosting (primera publicación)

⚠️ **Hosting no está publicado**: el sitio muestra «Site Not Found», así que el
historial de releases estará vacío y `firebase hosting:rollback` **no aplicará**.

Antes de la ventana, entra en **Firebase Console → Hosting → pestaña «Release
history»** y confirma:

- Si el historial está **vacío** (lo esperado): no hay rollback posible. Para
  revertir el hosting habrá que **deshabilitar el sitio** (ver 5.3).
- Si por alguna razón **ya existiera una versión** publicada: anota su fecha para
  reconocerla y entonces sí podrás usar el rollback.

### 1.6 Respaldo de los datos

```bash
gcloud auth application-default login
node scripts/backup-export.mjs --confirmo-respaldo-de-produccion --out respaldos
```

Recorre **todas** las colecciones raíz y subcolecciones (incluidas rutas
antiguas como `artifacts/…`) y escribe un resumen de conteos por ruta.

> **El despliegue NO modifica ni borra datos antiguos.** Los datos que la app
> anterior guardó en `artifacts/…` quedan donde están; simplemente las reglas
> nuevas ya no permiten llegar a ellos desde el cliente. **La restauración solo
> hace falta si se borrara algo por error**, no como parte del despliegue.

Guarda la carpeta `respaldos/<fecha>/` **fuera del repositorio**: contiene datos
personales. Anota los conteos para compararlos después.

### 1.7 Verificar los métodos de acceso en Authentication

En **Firebase Console → Authentication → Sign-in method**:

- [ ] **Correo electrónico/contraseña** está **habilitado** (la app nueva lo
      necesita para admin, supervisor y kiosco).
- [ ] **Anónimo** sigue **habilitado** (la app anterior lo usa; se desactiva al
      final, en 2.9).

### 1.8 Crear las cuentas y asignar los roles

Se pueden crear ya: la app anterior no las usa y no le afectan.

```bash
# 1) Consola → Authentication → Users → Añadir usuario (correo y contraseña)
# 2) Asignar el rol:
npm run claims -- --email admin@hepa.mx --role admin
npm run claims -- --email supervisor@hepa.mx --role supervisor
npm run claims -- --email kiosco-tablet1@hepa.mx --role kiosco
npm run claims -- --email kiosco-tablet2@hepa.mx --role kiosco
```

Si la app anterior ya tenía un usuario administrador de correo y contraseña,
**reutilízalo** asignándole el claim:

```bash
npm run claims -- --email admin-anterior@hepa.mx --role admin
npm run claims -- --email admin-anterior@hepa.mx --show   # comprobar
```

### 1.9 Ensayo de `verify:prod` (solo lectura, requiere autorización)

Ejecuta el verificador **antes** de la ventana:

```bash
npm run verify:prod
```

**Qué se espera HOY (antes de la ventana):**

| Situación | Resultado de «Reglas publicadas coinciden» | ¿Es un problema? |
|---|---|---|
| El repositorio **no** ha cambiado `firestore.rules` (sin Bloque 5) | **OK — coinciden** | No: lo publicado es la misma versión estricta del repositorio |
| El repositorio tiene el **Bloque 5** aprobado y sin publicar | **FALLA — DIFERENCIA con las reglas locales** | **No**: es lo correcto hasta la ventana. Lo que NO puede pasar es tener el **hosting nuevo publicado** con reglas viejas |

Notas:

- Que salga «FALLA» en reglas no bloquea nada: solo indica que hay cambios
  pendientes de publicar. La herramienta está funcionando.
- Los **índices** sí importan: si `verify:prod` dice que hay índices
  desplegados y el archivo declara cero, aplica la regla del **NO** de §1.3.
- Si dijera que las reglas **no coinciden y nadie cambió nada**, alguien publicó
  desde la consola o desde otra copia: compara con `npm run rules:compare` y con
  el historial antes de hacer nada.

### 1.10 Verificar la configuración local

```bash
npm test                # pruebas unitarias (incluye las del guard de despliegue)
npm run test:rules      # pruebas de reglas contra el emulador
npm run verify:access   # comprobaciones de acceso
npm run test:browser    # pruebas en Chromium sobre el build de emuladores
npm run build           # debe terminar con "N chunks coherentes con el modo prod"
```

### 1.11 Comprobar los sitios de Hosting

```bash
firebase hosting:sites:list --project asistenciabecarioshepa
```

Debe aparecer `asistenciabecarioshepa`. Si quisieras otro nombre:

```bash
firebase hosting:sites:create asistencia-hepa --project asistenciabecarioshepa
firebase target:apply hosting app asistencia-hepa --project asistenciabecarioshepa
# y añadir "target": "app" en la sección hosting de firebase.json
```


---

## 2. La ventana de cambio

Elige un horario **sin personal registrando** (antes del turno o en un receso).
Duración estimada: **20–30 minutos**.

> **Punto de partida real:** las reglas estrictas YA están publicadas desde el
> 8-nov; lo que falta es **publicar el hosting** y, si se aprobó el Bloque 5,
> **publicar las reglas actualizadas**, además de **decidir los índices**.

### 2.1 Avisar

Comunica al personal que la app estará en mantenimiento unos minutos y que los
registros de ese lapso se pueden hacer en papel para capturarlos después.

### 2.2 Qué se publica y en qué orden

| Destino | ¿Se publica en la ventana? | Comando |
|---|---|---|
| **Hosting** | **Sí** (es lo que falta) | incluido en `deploy:prod` |
| **Reglas** | **Solo si el Bloque 5 está aprobado**; si no, no hace falta republicarlas | incluido en `deploy:prod` (publica `firestore:rules` + `indexes`) |
| **Índices** | **Depende de la decisión de §1.3**. Si se decide «dejarlos como están», **no** se despliega `firestore` completo | `deploy:hosting` + `firestore:rules` |
| **Storage** | Solo si está habilitado | incluido en `deploy:prod` |

**Opción A — con reglas nuevas (Bloque 5 aprobado):**

```bash
npm run deploy:prod -- --confirmo-despliegue-a-produccion
```

**Opción B — solo hosting y reglas, sin tocar índices:**

```bash
npm run deploy:hosting -- --confirmo-despliegue-a-produccion
npm run deploy:firestore -- --confirmo-despliegue-a-produccion
#   → si la CLI pregunta por índices y no se quieren tocar, CANCELA y usa:
#     firebase deploy --only firestore:rules --project asistenciabecarioshepa
```

`guard-deploy` reconstruye `dist/` desde cero, verifica el artefacto, pasa
`--project` explícito y **rechaza `--force`**. Si al desplegar `firestore`
aparece la pregunta de borrar índices → **NO** (ver §1.3).

### 2.3 Criterios de éxito

- [ ] El comando termina con `Deploy complete!`.
- [ ] https://asistenciabecarioshepa.web.app abre el kiosco (ya no «Site Not Found»).
- [ ] Aparece el aviso «Dispositivo sin configurar» (es lo esperado).
- [ ] Los índices de producción **no han disminuido** (comparar la consola antes
      y después: Firestore → Índices).

### 2.4 Verificación automática (solo lectura)

```bash
npm run verify:prod
npm run test:scripts     # los scripts de respaldo y limpieza funcionan
npm run rules:compare -- rules-backup/PUBLICADAS-2026-11-08.rules
```

- **Reglas**: `verify:prod` debe reportar que **coinciden**. Si no coinciden,
  es que se publicó un hosting que espera reglas que no están: **detente** y
  publica las reglas (o vuelve al hosting anterior, §5.3).
- **Índices**: `verify:prod` dice cuántos hay desplegados. Si son menos que antes
  de la ventana, **alguien respondió «Yes»** a la pregunta de borrado: avisar al
  responsable antes de seguir.

`test:scripts` comprueba contra el emulador que `backup-export` y
`cleanup-test-data` se comportan bien (recorrido de rutas antiguas y nuevas,
conteos, simulación sin borrar, borrado limitado a `PRUEBA-*`, salvaguardas y
que los archivos no quedan truncados). Se puede ejecutar antes de la ventana.

### 2.5 Prueba de humo rápida (5 minutos)

Con personas de prueba creadas con el prefijo **`PRUEBA-`**:

| # | Prueba | Resultado esperado |
|---|---|---|
| 1 | Abrir el sitio publicado | Carga el kiosco (el hosting ya está arriba) |
| 2 | Entrar con la cuenta de kiosco | El aviso «Dispositivo sin configurar» desaparece |
| 3 | Registro por QR de `PRUEBA-01` (Entrada) | Confirmación con nombre e iniciales |
| 4 | Registro manual de `PRUEBA-02` (Salida) | Confirmación y vuelta al inicio sin recargar |
| 5 | Entrar como **admin** | Ve personas, permisos, incapacidades y reportes |
| 6 | Entrar como **supervisor** | Ve personas y permisos; **no** incapacidades ni exportaciones |
| 7 | Tablet en modo avión → check → reconectar | Se sincroniza (reglas y caché funcionan juntas) |
| 8 | Abrir una segunda pestaña | Aviso de «una sola pestaña» (A-005) |

> Los pasos 5 y 6 también cubren lo que el Simulador de reglas puede no permitir
> comprobar: el simulador **no siempre acepta claims personalizados**, así que
> esos casos quedan validados aquí y por las pruebas de reglas del emulador.
> **No es motivo para bloquear el despliegue.**


### 2.6 Dispositivos que usaron la app anterior desde OTRA dirección (opcional)

**Esta sección es opcional y normalmente NO aplica.**

En este dominio (`asistenciabecarioshepa.web.app`) **no hay nada publicado** —hoy
muestra «Site Not Found»—, así que **no existe ningún service worker viejo en
este origen**: no hay cachés antiguas que limpiar ni versiones mezcladas que
resolver.

Solo si algún equipo abrió la app anterior desde **otra dirección** (por ejemplo
una vista previa de AI Studio, otro hosting o un `localhost` distinto), ese
equipo sí tendrá un service worker y cachés propios **de ese otro origen**. En
tal caso, y solo para los equipos en esa situación:

1. Desinstalar la PWA antigua (mantener pulsado el icono → *Desinstalar*).
2. Cerrar Chrome por completo (conmutador de aplicaciones → deslizar hacia
   arriba).
3. Borrar los datos del sitio **de ese otro dominio**:
   Chrome → **⋮** → *Configuración* → *Configuración de sitios* → *Todos los
   sitios* → (el dominio antiguo) → **Borrar y restablecer**.
4. Abrir `https://asistenciabecarioshepa.web.app` y configurar el kiosco (2.7).

> No hace falta limpiar nada en el dominio de producción: es la primera vez que
> se publica ahí.

### 2.7 Configurar los kioscos (con la interfaz real)

> Esta es la interfaz **real** de la app (verificada en `index.html`): la
> pantalla se llama **«Acceso administrador»** y contiene **dos** formularios
> distintos. No los confundas.

1. Abre `https://asistenciabecarioshepa.web.app` en la tablet.
2. En el kiosco verás el aviso **«Dispositivo sin configurar»** y el enlace
   discreto **«Administración»** al pie. Pulsa **«Administración»**.
3. Se abre la pantalla **«Acceso administrador»**. Arriba está el formulario
   **«Configurar este dispositivo»**:
   - **Correo de la cuenta del dispositivo**: la cuenta de kiosco de esa tablet
     (por ejemplo `kiosco-tablet1@hepa.mx`). **No** es tu cuenta de
     administrador.
   - **Contraseña del dispositivo**.
   - Pulsa **«Configurar dispositivo»**.
4. Al aceptar, el dispositivo queda vinculado y el aviso desaparece. Ese bloque
   se sustituye por **«Dispositivo configurado»** con el botón *Desvincular este
   dispositivo* (para cuando retires la tablet).
5. Si además quieres entrar al **panel de administración** desde esa tablet, usa
   el segundo formulario (**«Acceso administrador»**, más abajo) con tu cuenta de
   admin. Son sesiones independientes: al salir del panel, **el kiosco sigue
   configurado**.
6. Repite en cada tablet. Instala la PWA y activa pantalla completa.

> En la tablet conviene usar **solo** la cuenta del dispositivo en el formulario
> superior, y la cuenta de admin únicamente para tareas de administración.

### 2.8 Limpieza de los datos de prueba

Cuando la prueba de humo pase:

```bash
node scripts/cleanup-test-data.mjs --confirmo-borrado-de-pruebas
```

Borra **solo** las personas cuyo código empieza por `PRUEBA-`, sus
subcolecciones, sus registros, sus anulaciones **y sus entradas en el índice del
kiosco** (`settings/kiosk_index`), para que el kiosco deje de aceptar esos
códigos sin conexión. Sin la bandera funciona en modo simulación y muestra qué
borraría, incluidas las entradas del índice.

### 2.9 Desactivar el proveedor anónimo (último paso)

Solo cuando la prueba de humo haya pasado **y** todos los kioscos estén
configurados:

1. **Authentication → Sign-in method → Anónimo → Desactivar**.
2. Comprueba que el kiosco sigue registrando (usa su cuenta, no anónimo).
3. Si algo falla, vuelve a activarlo: es reversible al instante.

### 2.10 App Check

1. Crea la clave de reCAPTCHA v3 siguiendo **docs/SEGURIDAD.md**.
2. Añade el valor a `.env.local` (`VITE_RECAPTCHA_SITE_KEY`) y vuelve a desplegar
   **solo hosting**:
   `node scripts/guard-deploy.mjs hosting --confirmo-despliegue-a-produccion`.
3. En **App Check → Firestore**, deja el modo **Monitor** y observa las métricas
   unos días antes de pasar a *Enforce*.

> Si la CSP bloquea reCAPTCHA, se ajusta **solo** la cabecera en `firebase.json`
> y se redespliega hosting. Las reglas **no** cambian.


---

## 3. Verificación posterior al despliegue

### 3.1 Pruebas de acceso con el Simulador de reglas

**No se hacen peticiones de prueba contra la base de datos real.** Las
comprobaciones de acceso se hacen con el **Simulador de reglas** de la consola
de Firebase, que evalúa las reglas de forma aislada sin tocar datos.

Ruta: **Firebase Console → Firestore Database → pestaña «Reglas» → botón
«Simulador»** (o *Rules Playground*).

> **Se ejecuta DESPUÉS del despliegue.** Antes de la ventana, las reglas
> publicadas son las **anteriores**, así que un resultado «permitido» en el
> simulador **no es un error**: simplemente son las reglas viejas. Estas pruebas
> solo tienen sentido una vez publicado `firestore.rules`.

#### 3.1.1 Lectura sin autenticar (debe DENEGARSE) 🔴 CRÍTICO

| Operación | Ruta | Autenticación | Resultado esperado |
|---|---|---|---|
| `get` | `employees/HEPA-101` | **Sin autenticar** | 🔴 Denegado |
| `list` | `attendance_logs` | **Sin autenticar** | 🔴 Denegado |

> ⛔ **Si el usuario anónimo puede leer, REVERTIR DE INMEDIATO** (sección 5).
> Significa que las reglas nuevas no se publicaron y la base está abierta.

#### 3.1.2 Cuenta de kiosco (debe permitir `get`, denegar `list`)

Elige **«Autenticado»** y usa un token de la cuenta de kiosco
(`{"role":"kiosco"}`).

| Operación | Ruta | Resultado esperado |
|---|---|---|
| `get` | `employees/HEPA-101` | 🟢 Permitido |
| `list` | `employees` | 🔴 Denegado (el kiosco no descarga la plantilla) |
| `list` | `attendance_logs` | 🔴 Denegado |
| `get` | `settings/kiosk_index` | 🟢 Permitido |
| `list` | `settings` | 🔴 Denegado |
| `create` | `attendance_logs/{uuid}` | 🟢 Permitido (con el esquema correcto) |
| `update` | `attendance_logs/…` | 🔴 Denegado (inmutable) |
| `delete` | `attendance_logs/…` | 🔴 Denegado (inmutable) |
| `create` | `audit_log/{id}` | 🔴 Denegado (solo admin) |

#### 3.1.3 Roles de administración

Repite con `{"role":"supervisor"}` y `{"role":"admin"}`:

| Operación | supervisor | admin |
|---|---|---|
| `list employees` | 🟢 | 🟢 |
| `list employees/{code}/permisos` | 🟢 | 🟢 |
| `list employees/{code}/incapacidades` | 🔴 | 🟢 |
| `create/update` `employees/{code}` | 🔴 | 🟢 |
| `create` `attendance_corrections/{logId}` | 🔴 | 🟢 |
| `create` `audit_log/{id}` | 🔴 | 🟢 |

> **Nota sobre los claims personalizados:** el simulador puede **no permitir**
> introducir claims personalizados (`role`). Si no los acepta, **no es motivo de
> bloqueo**: esos casos ya están cubiertos por las 90 pruebas de reglas del
> emulador (`npm run test:rules`) y por los pasos 4 y 5 de la prueba de humo
> (2.5), donde se entra de verdad como admin y supervisor.

**Registra el resultado** de estas pruebas (fecha, quién las hizo, resultado y
captura de pantalla) en la bitácora de la ventana de cambio.

### 3.2 Comprobaciones adicionales

- [ ] `npm run verify:prod` reporta reglas coincidentes.
- [ ] Un registro por QR y otro manual llegan a Firestore con `origin` correcto.
- [ ] El reporte del panel muestra la columna **Origen**.
- [ ] La anulación con motivo funciona y el registro aparece tachado.
- [ ] La exportación a Excel descarga el archivo.
- [ ] En la tablet: modo avión → registrar → reconectar → se sincroniza.


---

## 4. Después de la ventana

- [ ] `npm run verify:prod` sin fallos.
- [ ] Métricas de App Check en verde (modo monitor).
- [ ] Sin errores en la consola del navegador ni en **Firestore → Uso**.
- [ ] Respaldos guardados (el del día y el de la ventana).
- [ ] Bitácora completa: fecha, quién ejecutó, resultados de la prueba de humo y
      capturas del Simulador de reglas.
- [ ] Confirmar que los conteos de datos son iguales a los del respaldo (el
      despliegue no debe haber cambiado ningún dato).

---

## 5. Reversión

> **Contexto real:** las reglas **estrictas ya están publicadas** (8-nov 21:49).
> **No existen reglas permisivas a las que volver.** Revertir significa, como
> mucho:
>
> 1. retirar el **hosting** nuevo (volver a «Site Not Found») o volver a la
>    **versión de hosting anterior** si el historial la tuviera;
> 2. volver a la **última versión ESTRICTA de las reglas** del historial
>    (nunca a las del prototipo, nunca a `allow read, write: if true`).
>
> Si algo falla, la prioridad es **corregir hacia adelante**; la vuelta a una
> versión estricta anterior es el segundo recurso.

### Cuándo revertir

| Síntoma | ¿Revertir? | Qué hacer |
|---|---|---|
| El kiosco no puede registrar y la prueba de humo falla | **Sí, inmediato** | Volver al hosting anterior (§5.3) y, si las reglas nuevas son la causa, a la versión estricta del historial (§5.1) |
| Nadie puede iniciar sesión como admin | **Sí, inmediato** | Igual que arriba |
| El anónimo **puede** leer en el Simulador | **Sí, inmediato**: alguien publicó algo permisivo | Volver a la versión **estricta** del historial (§5.1) y registrar el incidente |
| `verify:prod` dice que las reglas no coinciden | **No** (si el hosting nuevo no está arriba) / **Sí** (si ya se publicó el hosting con reglas nuevas) | §5.1 |
| Hay **menos índices** que antes de la ventana | **No revertir**, pero **parar** | Alguien respondió «Yes» al borrado: avisar al responsable y documentarlo |
| Un registro suelto se rechaza con un motivo claro | No: es lo esperado | — |
| Un texto está mal | No: se corrige desplegando hosting | — |

### 5.1 Volver a la versión ESTRICTA anterior (vía principal: la consola)

1. **Firebase Console → Firestore Database → Reglas → Historial.**
2. Abre la versión **estricta** que quieres restaurar (por ejemplo la del
   8-nov **21:49**).
3. Pulsa **«Restaurar»** (o copia el texto en el editor) y **«Publicar»**.
4. Comprueba en el **Simulador** que: anónimo **denegado**, usuario sin rol
   **denegado**, admin puede leer.

> El proveedor anónimo sigue activo en Authentication, pero con reglas estrictas
> **no da acceso a nada**: no es una vía para “volver a la app anterior”.

### 5.2 Volver a la versión estricta por CLI (archivo local)

```bash
# 1) Pon la versión estricta (o la publicada) como archivo activo
cp rules-backup/PUBLICADAS-2026-11-08.rules firestore.rules

# 2) Publica SOLO las reglas, con el proyecto explícito y sin tocar índices
firebase deploy --only firestore:rules --project asistenciabecarioshepa

# 3) Devuelve el repositorio a su estado
git checkout -- firestore.rules
```

```powershell
# En PowerShell:
Copy-Item rules-backup\PUBLICADAS-2026-11-08.rules firestore.rules -Force
firebase deploy --only firestore:rules --project asistenciabecarioshepa
git checkout -- firestore.rules
```

> ⚠️ `firestore.rules` está **congelado** y versionado: el último paso devuelve
> el archivo a su estado aprobado. No hagas commit del cambio temporal. **Nunca**
> uses `--force` ni despliegues `firestore` completo (índices incluidos) para
> revertir reglas.

### 5.3 Revertir el hosting (primera publicación: no hay rollback)

**Hosting no está publicado**, así que tras publicarlo **no habrá versión
anterior** a la que volver.

**Vía principal — deshabilitar el sitio** (deja de servir la app nueva):

```bash
firebase hosting:disable --project asistenciabecarioshepa
```

El sitio vuelve a mostrar «Site Not Found», igual que antes de la ventana. Es la
opción correcta si algo saliera mal y prefieres que nadie use la versión nueva
mientras lo investigas.

> Para volver a publicar más adelante: `firebase hosting:enable --project asistenciabecarioshepa`
> y después el despliegue normal.

**Vía alternativa — solo si existe una versión anterior**

Si en 1.5 viste que **ya había** versiones publicadas (no es el caso hoy):

```bash
firebase hosting:rollback --project asistenciabecarioshepa
```

La consola ofrece lo mismo en **Hosting → Release history → Rollback**.

> **Nota importante:** si Hosting nunca ha estado habilitado en el proyecto,
> `hosting:disable` tampoco aplica. En ese escenario, revertir es simplemente
> **no desplegar** (o, si ya se desplegó, despublicar desde la consola).

### 5.4 Restaurar datos (solo si se borró algo por error)

**El despliegue no toca los datos**, así que normalmente **no hace falta**. Si
alguien borró documentos por error:

```bash
# 1) Respaldo del estado actual antes de tocar nada
node scripts/backup-export.mjs --confirmo-respaldo-de-produccion --out respaldos-antes-de-restaurar

# 2) Reimportar los documentos necesarios desde respaldos/<fecha>/ con el Admin SDK.
#    Los JSON conservan los Timestamps como { __type: 'timestamp', value: ISO }.
```

### 5.5 Avisar

Comunica al personal que se volvió a la versión anterior y por qué.

---

## 6. Ramas y versión

Al terminar con éxito:

```bash
git checkout main
git merge --no-ff modernizacion -m "Fusiona la modernizacion completa (fases 1-6)"
git tag -a v1.0.0 -m "Sistema de Control de Asistencia HEPA 1.0.0"
```

**Sobre el `push`:** solo aplica si el repositorio tiene un remoto configurado.

```bash
git remote -v        # si NO devuelve nada, no hay remoto
```

- **Con remoto** (este repositorio tiene `origin`):
  ```bash
  git push origin main --tags
  ```
- **Sin remoto:** se omite el `push`; los commits y la etiqueta quedan locales.

- `--no-ff` conserva el historial de la rama.
- **No se usa `--force`** en ningún paso.
- Alternativa con revisión: abrir un *pull request* de `modernizacion` a `main`.

---

## 7. Resumen de comandos

```bash
# ---- Antes de la ventana (sin riesgo) ----
npm run rules:compare -- rules-backup/PUBLICADAS-2026-11-08.rules   # si ya existe
firebase projects:buckets:list --project asistenciabecarioshepa     # ¿Storage?
firebase hosting:sites:list --project asistenciabecarioshepa        # ¿Sitio?
gcloud auth application-default login
node scripts/backup-export.mjs --confirmo-respaldo-de-produccion --out respaldos
npm run claims -- --email admin@hepa.mx --role admin
npm test && npm run test:rules && npm run verify:access && npm run test:scripts
npm run build
npm run verify:prod     # informativo: ver tabla de §1.9 (puede decir "coinciden" o "DIFERENCIA")

# ---- La ventana (hosting + reglas actualizadas + decisión de índices) ----
#   Opción con reglas nuevas (Bloque 5 aprobado):
npm run deploy:prod -- --confirmo-despliegue-a-produccion
#   Opción conservando índices: deploy:hosting + firebase deploy --only firestore:rules
#   ⚠️ Si la CLI pregunta por borrar índices: NO. Nunca --force.
npm run verify:prod     # reglas: deben coincidir. Índices: no deben haber disminuido
#   prueba de humo (2.5) · configurar los kioscos (2.7) · Simulador de reglas (3.1)
node scripts/cleanup-test-data.mjs --confirmo-borrado-de-pruebas
#   desactivar el proveedor anónimo en la consola (2.9)

# ---- Reversión (SOLO hacia versiones estrictas) ----
#   reglas: Historial de la consola → restaurar la versión estricta (8-nov 21:49)
#   o: firebase deploy --only firestore:rules --project asistenciabecarioshepa
#       con rules-backup/PUBLICADAS-2026-11-08.rules
#   hosting (sin versión anterior): retirar la versión nueva
firebase hosting:disable --project asistenciabecarioshepa
#   NUNCA: reglas permisivas, reglas del prototipo ni --force
```
