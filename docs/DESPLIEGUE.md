# Despliegue a producción — Sistema de Control de Asistencia HEPA

Proyecto único: **`asistenciabecarioshepa`** · Sitio: <https://asistenciabecarioshepa.web.app>

> ⚠️ **Nada de este documento se ejecuta sin autorización explícita del responsable.**
> Los comandos contra producción están protegidos por `scripts/guard-deploy.mjs`,
> que exige la bandera `--confirmo-despliegue-a-produccion` y reconstruye el
> artefacto desde cero antes de publicar.

---

## 1. Pruebas de acceso con el Simulador de reglas (paso manual)

**No se hacen peticiones de prueba contra la base de datos real.** Las
comprobaciones de acceso se hacen con el **Simulador de reglas** de la consola
de Firebase, que evalúa las reglas de forma aislada sin tocar datos.

Ruta: **Firebase Console → Firestore Database → pestaña «Reglas» → botón
«Simulador»** (o *Rules Playground*).

### 1.1 Lectura sin autenticar (debe DENEGARSE)

Simular **dos** operaciones y comprobar que ambas salen en rojo («Denegado»):

| Operación | Ruta | Autenticación | Resultado esperado |
|---|---|---|---|
| `get` | `employees/HEPA-101` | **Sin autenticar** | 🔴 Denegado |
| `list` | `attendance_logs` | **Sin autenticar** | 🔴 Denegado |

Si alguna sale en verde, **detén el despliegue**: las reglas publicadas no son
las del repositorio.

### 1.2 Cuenta de kiosco (debe permitir `get`, denegar `list`)

En el simulador, elige **«Autenticado»** y pega un token con el claim del rol
de kiosco (el que emite tu cuenta de tablet; en el simulador basta indicar el
`uid` y los claims personalizados `{"role":"kiosco"}` si la consola lo permite):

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

### 1.3 Roles de administración

Repite con claims `{"role":"supervisor"}` y `{"role":"admin"}` para confirmar la
tabla de permisos de [`docs/SEGURIDAD.md`](SEGURIDAD.md):

| Operación | supervisor | admin |
|---|---|---|
| `list employees` | 🟢 | 🟢 |
| `list employees/{code}/permisos` | 🟢 | 🟢 |
| `list employees/{code}/incapacidades` | 🔴 | 🟢 |
| `create/update` `employees/{code}` | 🔴 | 🟢 |
| `create` `attendance_corrections/{logId}` | 🔴 | 🟢 |
| `create` `audit_log/{id}` | 🔴 | 🟢 |

**Registra el resultado** (fecha, quién lo hizo y captura de pantalla) en la

---

## 2. Antes de la ventana de cambio (sin tocar la app en uso)

Estas tareas **no afectan** a la versión anterior que sigue en producción y
pueden hacerse cualquier día.

### 2.1 Guardar las reglas actuales (para poder revertir)

1. Abre **Firebase Console → Firestore Database → Reglas**.
2. Selecciona todo el texto y cópialo.
3. Pégalo en `rules-backup/REGLAS-ANTERIORES-AAAA-MM-DD.rules` (se guarda en el
   repositorio; no contiene secretos).

Ese archivo es la vía de reversión si algo falla.

### 2.2 Respaldo de los datos

```bash
gcloud auth application-default login
node scripts/backup-export.mjs --confirmo-respaldo-de-produccion --out respaldos
```

Guarda la carpeta `respaldos/<fecha>/` **fuera del repositorio**: contiene datos
personales. Anota el número de documentos de cada colección para compararlo
después.

### 2.3 Crear las cuentas de Authentication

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

> **El proveedor anónimo se deja ACTIVO** hasta el final (ver 3.8). Mientras
> siga activo, la app anterior continúa funcionando y la reversión es inmediata.

### 2.4 Verificar la configuración local

```bash
npm run test            # 89 pruebas unitarias
npm run test:rules      # 90 pruebas de reglas
npm run verify:access   # 21 comprobaciones de acceso
npm run build           # debe terminar con "17 chunks coherentes con el modo prod"
```

### 2.5 Comprobar el sitio de Hosting

```bash
firebase hosting:sites:list --project asistenciabecarioshepa
```

Debe aparecer `asistenciabecarioshepa`. El sitio queda publicado en
**https://asistenciabecarioshepa.web.app**.

Si quisieras otro nombre (por ejemplo `asistencia-hepa`):

```bash
firebase hosting:sites:create asistencia-hepa --project asistenciabecarioshepa
firebase target:apply hosting app asistencia-hepa --project asistenciabecarioshepa
# y añadir "target": "app" en la sección hosting de firebase.json
```

### 2.6 Dejar preparado el proveedor anónimo

**No lo desactives todavía.** Anota dónde está para el paso final:
**Authentication → Sign-in method → Anónimo**.


---

## 3. La ventana de cambio

Elige un horario **sin personal registrando** (antes del turno o en un receso).
Duración estimada: **15–20 minutos**.

### 3.1 Avisar

Comunica al personal que la app estará en mantenimiento unos minutos y que los
registros de ese lapso se pueden hacer en papel para capturarlos después.

### 3.2 Desplegar todo junto

Reglas, índices y hosting **en una sola operación** (la app nueva y las reglas
nuevas deben entrar al mismo tiempo):

```bash
npm run deploy:prod -- --confirmo-despliegue-a-produccion
```

Ese comando:

1. Reconstruye `dist/` desde cero con las variables de producción.
2. Verifica que el artefacto no contenga señales del modo emulador.
3. Despliega `hosting`, `firestore` (reglas + índices) y `storage`.

### 3.3 Criterios de éxito

- [ ] El comando termina con `Deploy complete!`.
- [ ] https://asistenciabecarioshepa.web.app abre el kiosco.
- [ ] Aparece el aviso «Dispositivo sin configurar» (es lo esperado).

### 3.4 Verificación automática (solo lectura)

```bash
npm run verify:prod
```

Debe reportar **todas** las comprobaciones correctas. Si dice que las reglas
publicadas **no coinciden** con `firestore.rules`, **detente y revierte**
(sección 5).

### 3.5 Prueba de humo (10 minutos)

Crea antes personas de prueba con el prefijo **`PRUEBA-`** desde el panel
(por ejemplo `PRUEBA-01`, `PRUEBA-02`).

| # | Prueba | Resultado esperado |
|---|---|---|
| 1 | Entrar en la tablet con la cuenta de kiosco | El aviso desaparece y el kiosco queda operativo |
| 2 | Registro por QR de `PRUEBA-01`, acción **Entrada** | Confirmación con nombre e iniciales |
| 3 | Registro manual de `PRUEBA-02`, acción **Salida** | Confirmación y vuelta al inicio sin recargar |
| 4 | Modo avión → registrar un check → quitar modo avión | El registro se sincroniza solo |
| 5 | Entrar como **admin** y anular el registro del paso 2 con motivo | Aparece tachado con su motivo |
| 6 | Exportar el reporte a Excel | Descarga el archivo con la columna **Origen** |
| 7 | Entrar como **supervisor** | Ve personas y permisos; **no** incapacidades ni exportaciones |
| 8 | Entrar como **kiosco** y abrir el panel | No puede listar personas ni ver reportes |
| 9 | Recargar la tablet | La sesión del kiosco persiste |
| 10 | Instalar la PWA | Se abre sin barra de direcciones |

Si **cualquier** punto falla de forma grave (nadie puede registrarse, no se
puede entrar como admin), revierte según la sección 5.

### 3.6 Limpieza de los datos de prueba

Cuando la prueba de humo pase:

```bash
node scripts/cleanup-test-data.mjs --confirmo-borrado-de-pruebas
```

Borra **solo** las personas cuyo código empieza por `PRUEBA-`, sus
subcolecciones, sus registros y sus anulaciones. Sin la bandera funciona en modo
simulación y solo muestra qué borraría.

### 3.7 Configurar los kioscos

En cada tablet, con internet:

1. Abrir https://asistenciabecarioshepa.web.app
2. **Administración** → iniciar sesión con la cuenta de esa tablet.
3. Instalar la PWA y activar pantalla completa.

### 3.8 Desactivar el proveedor anónimo (último paso)

Solo cuando la prueba de humo haya pasado **y** todos los kioscos estén
configurados:

1. **Authentication → Sign-in method → Anónimo → Desactivar**.
2. Comprueba que el kiosco sigue registrando (usa su cuenta, no anónimo).
3. Si algo falla, vuelve a activarlo: es reversible al instante.

### 3.9 App Check

1. Crea la clave de reCAPTCHA v3 siguiendo **docs/SEGURIDAD.md**.
2. Añade el valor a `.env.local` (`VITE_RECAPTCHA_SITE_KEY`) y vuelve a desplegar
   **solo hosting**:
   `node scripts/guard-deploy.mjs hosting --confirmo-despliegue-a-produccion`.
3. En **App Check → Firestore**, deja el modo **Monitor** y observa las métricas
   unos días antes de pasar a *Enforce*.

> Si la CSP bloquea reCAPTCHA, se ajusta **solo** la cabecera en `firebase.json`
> y se redespliega hosting. Las reglas **no** cambian.

---

## 4. Después de la ventana

- [ ] `npm run verify:prod` sin fallos.
- [ ] Métricas de App Check en verde (modo monitor).
- [ ] Sin errores en la consola del navegador ni en **Firestore → Uso**.
- [ ] Respaldos guardados (el del día y el de la ventana).
- [ ] Bitácora: fecha, quién ejecutó, resultados de la prueba de humo y capturas
      del Simulador de reglas.


---

## 5. Reversión

### Cuándo revertir

| Síntoma | ¿Revertir? |
|---|---|
| El kiosco no puede registrar y la prueba de humo falla | **Sí, inmediato** |
| Nadie puede iniciar sesión como admin | **Sí, inmediato** |
| `verify:prod` dice que las reglas no coinciden | **Sí**, tras investigar |
| Un registro suelto se rechaza con un motivo claro | No: es el comportamiento esperado |
| La app funciona pero un texto está mal | No: se corrige con un despliegue de hosting |

### Cómo revertir

**1. Volver al hosting anterior** (la versión previa queda publicada y
recuperable):

```bash
firebase hosting:rollback --project asistenciabecarioshepa
```

**2. Volver a las reglas anteriores:**

```bash
firebase deploy --only firestore:rules --project asistenciabecarioshepa \
  --config firebase.revert.json
# o, más simple: copia el respaldo sobre firestore.rules y despliega solo reglas
```

> **El proveedor anónimo sigue ACTIVO** (el paso 3.8 no se ejecutó), así que la
> app anterior vuelve a funcionar sin más cambios.

**3. Restaurar datos** (solo si hubo pérdida):

```bash
node scripts/backup-export.mjs --confirmo-respaldo-de-produccion --out respaldos-antes-de-revertir
```

Después, reimporta los documentos necesarios desde `respaldos/<fecha>/` con el
Admin SDK. Los JSON conservan los Timestamps como `{ __type: 'timestamp' }`.

**4. Comprobar** que la versión anterior funciona y avisar al personal.

---

## 6. Ramas y versión

Al terminar con éxito:

```bash
git checkout main
git merge --no-ff modernizacion -m "Fusiona la modernizacion completa (fases 1-6)"
git tag -a v1.0.0 -m "Sistema de Control de Asistencia HEPA 1.0.0"
git push origin main --tags
```

- `--no-ff` conserva el historial de la rama.
- **No se usa `--force`** en ningún paso.
- Alternativa con revisión: abrir un *pull request* de `modernizacion` a `main`.

---

## 7. Resumen de comandos

```bash
# Antes de la ventana
gcloud auth application-default login
node scripts/backup-export.mjs --confirmo-respaldo-de-produccion --out respaldos
npm run claims -- --email admin@hepa.mx --role admin
npm run test && npm run test:rules && npm run verify:access

# Ventana
npm run deploy:prod -- --confirmo-despliegue-a-produccion
npm run verify:prod
# prueba de humo de 10 minutos

# Limpieza y cierre
node scripts/cleanup-test-data.mjs --confirmo-borrado-de-pruebas
# desactivar el proveedor anónimo en la consola

# Reversión (si hace falta)
firebase hosting:rollback --project asistenciabecarioshepa
```

bitácora de la ventana de cambio.
