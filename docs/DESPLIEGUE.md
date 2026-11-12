# Despliegue a producción — Sistema de Control de Asistencia HEPA

Proyecto único: **`asistenciabecarioshepa`** · Sitio: <https://asistenciabecarioshepa.web.app>

> ⚠️ **Nada de este documento se ejecuta sin autorización explícita del responsable.**
> Los comandos contra producción están protegidos por `scripts/guard-deploy.mjs`,
> que exige la bandera `--confirmo-despliegue-a-produccion`, reconstruye el
> artefacto desde cero y verifica que no contenga señales del modo emulador.

**Índice**

1. [Antes de la ventana de cambio](#1-antes-de-la-ventana-de-cambio)
2. [La ventana de cambio](#2-la-ventana-de-cambio)
3. [Verificación posterior al despliegue](#3-verificación-posterior-al-despliegue)
4. [Después de la ventana](#4-después-de-la-ventana)
5. [Reversión](#5-reversión)
6. [Ramas y versión](#6-ramas-y-versión)
7. [Resumen de comandos](#7-resumen-de-comandos)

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
> queda arriba con las reglas antiguas. Por eso este documento indica desplegar
> `hosting` + `firestore` **en el mismo comando** y verificar inmediatamente
> después. Si algo falla a medias, ver la sección 5.

### 1.3 Índices compuestos: hoy **no hay ninguno**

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
`audit_log.ts`) eran una **propuesta** que nunca se desplegó ni se usó. Si en
el futuro una consulta pasa a filtrar en Firestore (por ejemplo el reporte por
rango de fechas propuesto en A-025), se añade **solo ese** índice al archivo,
se sube `EXPECTED_INDEXES` en `scripts/integrity-check.mjs`, se ejecuta
`npm run integrity:update` y se despliega con días de antelación:

```bash
firebase deploy --only firestore:indexes --project asistenciabecarioshepa
```

> ⚠️ **Si la CLI pregunta si quieres borrar índices existentes, responde NO.**
> Un «sí» eliminaría índices que la app anterior podría estar usando.

> **SUPUESTO (nunca comprobado):** no se ha consultado la consola del proyecto
> real. Si allí existen índices creados a mano, este despliegue **no los toca**
> mientras no se acepte borrarlos.

### 1.4 Guardar las reglas actuales (para poder revertir)

1. Abre **Firebase Console → Firestore Database → pestaña «Reglas»**.
2. Selecciona **todo** el texto del editor y cópialo.
3. Pégalo en `rules-backup/REGLAS-ANTERIORES-AAAA-MM-DD.rules` (se guarda en el
   repositorio; no contiene secretos).

Ese archivo es la vía principal de reversión.

### 1.5 Historial de versiones de Hosting (primera publicación)

⚠️ **Esta es la primera publicación, así que NO hay versión anterior.** El
historial estará vacío y `firebase hosting:rollback` **no aplicará**.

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

**Resultado esperado: que reporte que las reglas publicadas NO coinciden con
`firestore.rules`.** Eso es lo correcto ahora (en producción siguen las reglas
anteriores) y demuestra que la herramienta compara de verdad.

- ✅ Si dice **«FALLA — DIFERENCIA con las reglas locales»**, la herramienta
  funciona: detecta que las reglas del repositorio aún no están publicadas.
- ⛔ Si dijera que **sí coinciden** antes de desplegar, algo va mal: el proyecto
  apuntado no es el esperado o las reglas ya estaban publicadas.

### 1.10 Verificar la configuración local

```bash
npm run test            # 89 pruebas unitarias
npm run test:rules      # 90 pruebas de reglas
npm run verify:access   # 21 comprobaciones de acceso
npm run build           # debe terminar con "17 chunks coherentes con el modo prod"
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
Duración estimada: **20–30 minutos** (incluye la limpieza de dispositivos).

### 2.1 Avisar

Comunica al personal que la app estará en mantenimiento unos minutos y que los
registros de ese lapso se pueden hacer en papel para capturarlos después.

### 2.2 Desplegar todo junto

Reglas, índices y hosting **en una sola operación**:

```bash
npm run deploy:prod -- --confirmo-despliegue-a-produccion
```

Ese comando:

1. Reconstruye `dist/` desde cero con las variables de producción.
2. Verifica que el artefacto no contenga señales del modo emulador.
3. Detecta si Storage está habilitado y arma los destinos en consecuencia.
4. Despliega `hosting` + `firestore` (+ `storage` solo si aplica).

### 2.3 Criterios de éxito

- [ ] El comando termina con `Deploy complete!`.
- [ ] https://asistenciabecarioshepa.web.app abre el kiosco.
- [ ] Aparece el aviso «Dispositivo sin configurar» (es lo esperado).

### 2.4 Verificación automática (solo lectura)

```bash
npm run verify:prod
npm run test:scripts     # los scripts de respaldo y limpieza funcionan
```

`verify:prod` **debe reportar que las reglas publicadas coinciden**. Si sigue
diciendo que no coinciden, **detente y revisa antes de continuar**.

`test:scripts` comprueba contra el emulador que `backup-export` y
`cleanup-test-data` se comportan bien (recorrido de rutas antiguas y nuevas,
conteos, simulación sin borrar, borrado limitado a `PRUEBA-*`, salvaguardas y
que los archivos no quedan truncados). Se puede ejecutar antes de la ventana.

### 2.5 Prueba de humo rápida (5 minutos)

Con personas de prueba creadas con el prefijo **`PRUEBA-`**:

| # | Prueba | Resultado esperado |
|---|---|---|
| 1 | Entrar con la cuenta de kiosco | El aviso «Dispositivo sin configurar» desaparece |
| 2 | Registro por QR de `PRUEBA-01` (Entrada) | Confirmación con nombre e iniciales |
| 3 | Registro manual de `PRUEBA-02` (Salida) | Confirmación y vuelta al inicio sin recargar |
| 4 | Entrar como **admin** | Ve personas, permisos, incapacidades y reportes |
| 5 | Entrar como **supervisor** | Ve personas y permisos; **no** incapacidades ni exportaciones |

> Los pasos 4 y 5 también cubren lo que el Simulador de reglas puede no permitir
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

> **Contexto:** esta es la **primera publicación** en este dominio. Revertir no
> "devuelve la app anterior" a este sitio (aquí nunca hubo una): significa
> **retirar la versión nueva** y, si hace falta, **restablecer las reglas
> anteriores** para el prototipo que las usaba desde otra dirección.

### Cuándo revertir

| Síntoma | ¿Revertir? |
|---|---|
| El kiosco no puede registrar y la prueba de humo falla | **Sí, inmediato** |
| Nadie puede iniciar sesión como admin | **Sí, inmediato** |
| El anónimo puede leer en el Simulador de reglas | **Sí, inmediato** |
| `verify:prod` dice que las reglas no coinciden | **Sí**, tras investigar |
| Un registro suelto se rechaza con un motivo claro | No: es lo esperado |
| La app funciona pero un texto está mal | No: se corrige desplegando hosting |

### 5.1 Volver a las reglas anteriores (vía principal: la consola)

Es la forma más rápida y no depende de la CLI:

1. Abre **Firebase Console → Firestore Database → pestaña «Reglas»**.
2. Borra el contenido del editor.
3. Pega el contenido de `rules-backup/REGLAS-ANTERIORES-AAAA-MM-DD.rules`.
4. Pulsa **«Publicar»**.
5. Comprueba en el **Simulador** que el anónimo vuelve a poder leer (es lo
   esperado con las reglas anteriores).

> **El proveedor anónimo sigue ACTIVO** (el paso 2.9 no se ejecutó). Volver a las
> reglas anteriores **no** hace reaparecer ninguna app en este dominio (aquí nunca
> hubo nada publicado): solo restablece los permisos que esperaba el prototipo
> anterior, por si alguien lo ejecutaba desde otra dirección contra este mismo
> proyecto de Firestore.

### 5.2 Volver a las reglas anteriores (vía alternativa: CLI)

Si prefieres la línea de comandos, **hay que sustituir el archivo** que despliega
`firebase.json` (no existe ningún `firebase.revert.json`):

```bash
# 1) Guarda las reglas nuevas por si hay que volver a ellas
copy firestore.rules rules-backup\REGLAS-NUEVAS-AAAA-MM-DD.rules

# 2) Pon las antiguas como archivo activo
copy rules-backup\REGLAS-ANTERIORES-AAAA-MM-DD.rules firestore.rules

# 3) Publica SOLO las reglas
firebase deploy --only firestore:rules --project asistenciabecarioshepa

# 4) Restaura el archivo del repositorio
git checkout -- firestore.rules
```

> ⚠️ `firebase.rules` está **congelado** y versionado: el paso 4 devuelve el
> archivo a su estado aprobado. No hagas commit del cambio temporal.

### 5.3 Revertir el hosting (primera publicación: no hay rollback)

**Esta es la primera publicación, así que `hosting:rollback` no aplica**: no hay
versión anterior a la que volver.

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
# ---- Antes de la ventana (sin riesgo para la app anterior) ----
firebase projects:buckets:list --project asistenciabecarioshepa   # ¿Storage?
#   índices: hoy no hay ninguno declarado (ver §1.3); si se añaden, desplegarlos aparte:
#   firebase deploy --only firestore:indexes --project asistenciabecarioshepa
firebase hosting:sites:list --project asistenciabecarioshepa
gcloud auth application-default login
node scripts/backup-export.mjs --confirmo-respaldo-de-produccion --out respaldos
npm run claims -- --email admin@hepa.mx --role admin
npm run test && npm run test:rules && npm run verify:access && npm run test:scripts
npm run build
npm run verify:prod          # debe decir "NO coinciden" (ensayo)

# ---- La ventana ----
npm run deploy:prod -- --confirmo-despliegue-a-produccion
npm run verify:prod          # ahora debe decir "coinciden"
#   prueba de humo (2.5)
#   configurar los kioscos (2.7)   [2.6 solo si usaron la app desde otro dominio]
node scripts/cleanup-test-data.mjs --confirmo-borrado-de-pruebas
#   Simulador de reglas (3.1)
#   desactivar el proveedor anónimo en la consola (2.9)

# ---- Reversión (si hace falta) ----
#   reglas: pegar rules-backup/REGLAS-ANTERIORES-*.rules en la consola y publicar
#   hosting (primera publicación, sin rollback): retirar la versión nueva
firebase hosting:disable --project asistenciabecarioshepa
```
