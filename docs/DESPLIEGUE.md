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
bitácora de la ventana de cambio.
