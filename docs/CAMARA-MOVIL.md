# Cámara en el teléfono: causa real y diagnóstico

> **Contexto del incidente.** La app está publicada y **en uso real** en
> `https://asistenciabecarioshepa.web.app` (PWA instalada en teléfonos Android
> con Chrome y también en PC). En un teléfono, al elegir **Entrada / A Comer /
> Regreso / Salida**, aparece:
>
> `No se puede abrir la cámara. Usa "Teclear mi código".`
>
> Ese texto es **exactamente** el mensaje genérico de
> `js/pwa/camera.js:20` (`CAMERA_ERRORS.unknown`), que se muestra **solo**
> cuando el error de `getUserMedia` **no** trae un `error.name` conocido
> (`cameraErrorMessage`, `js/pwa/camera.js:153-167`). Es decir: la app recibió
> un fallo que **no supo clasificar**, y el usuario no vio ni el `error.name`,
> ni el estado del permiso, ni cuántas cámaras hay.

Este documento sirve para (1) saber qué se ha descartado y qué está confirmado
con evidencia, y (2) diagnosticar en un teléfono real, instalado o no.

---

## 1. Estado verificado del código (fase 1, solo lectura)

| # | Hipótesis | Estado | Evidencia |
|---|---|---|---|
| 2 | **Contexto no seguro** (HTTP) | **DESCARTADA** (se mantiene como defensa) | El sitio es HTTPS (`firebase.json` → HSTS) y la PWA instalada hereda `https:`. `cameraErrorMessage` solo devuelve `insecure` si `window.isSecureContext === false`; con HTTPS es `true`, así que el mensaje genérico **no** viene de aquí. |
| a | **Permiso del sitio vs. PWA instalada** (WebAPK) | **CAUSA POSIBLE, sin evidencia del móvil todavía** | El permiso se guarda por **origen**, pero Chrome **puede** dar un estado distinto a la pestaña y al WebAPK tras "Borrar datos" o una actualización del WebAPK. `cameraErrorMessage` devuelve `denied` **solo** con `NotAllowedError`/`SecurityError`; con cualquier otro `name` (o ninguno) cae en el genérico. La app **no** llama a `navigator.permissions.query({name:'camera'})`: no se puede saber qué permiso tiene el contexto. |
| b | **Bloqueo de una sola pestaña (Web Locks, A-005)** | **DESCARTADA como causa de este mensaje** | `js/pwa/singleTab.js:39-66` pide el candado `hepa-kiosco` con `ifAvailable: true`. Si falla, `main.js:1132-1149` **no arranca la app**: pinta `#single-tab-warning` y un toast (`SECONDARY_TAB_MESSAGE`). Nunca se llega a `selectAction()` ni a `startScanner()`, así que el bloqueo **no** produce ese mensaje: produce *"Esta aplicación ya está abierta en otra pestaña…"*. La PWA y una pestaña del mismo origen **comparten Web Locks** (mismo origen): la primera abre y la segunda avisa. Se añade igualmente al diagnóstico para verlo en el teléfono. |
| c | **`deviceId` viejo guardado** y constraints | **MITIGADO EN PARTE; falta evidencia del móvil** | `chooseCamera()` (`js/pwa/camera.js:83-146`) ignora un `deviceId` guardado que ya no existe; la cadena (`cameraConstraintChain`, `camera.js:272-279`) prueba `deviceId exacto → facingMode → video:true`. `startScanner` (`js/views/kiosco.js:329-347`) recorre la cadena y solo reintenta errores recuperables. ⚠️ Riesgo: si el **último** eslabón falla con `OverconstrainedError`, el mensaje sería `notFound` (*"No se detectó ninguna cámara…"*), que **no** es el que se ve. Falta saber qué `error.name` llega en Android. |
| d | **Contenedor de vídeo sin tamaño** al arrancar html5-qrcode | **DESCARTADA como causa principal** | `startScanner()` llama a `showFace('scan')` **antes** de importar `html5-qrcode` (`kiosco.js:307-310`) y `#kiosk-scan` no está `hidden` en ese momento. Si el contenedor no tuviera tamaño, el fallo **no** sería de `getUserMedia` y no acabaría en `cameraErrorMessage`. Se añadirá igualmente el tamaño real del contenedor a «Detalles técnicos». |
| e | **Ciclo de vida**: la pista queda `ended` al volver del segundo plano | **CAUSA POSIBLE CONFIRMADA EN EL CÓDIGO** | `main.js:1120-1129`: al ocultarse la pestaña se **resetea el kiosco** (`resetKiosco()`, que detiene el escáner) y al volver se rehace. **No hay** listener `track.onended`/`devicechange` sobre la pista para reabrirla. En Android, al bloquear el teléfono o cambiar de app Chrome corta la pista. |
| f | **CSP real de producción** | **EN VERIFICACIÓN (sin evidencia de violación)** | La CSP de `firebase.json` (`script-src 'self'`, `connect-src` sin comodines) **no** bloquea `getUserMedia`: no es un recurso de red. La `Permissions-Policy` es `camera=(self)`, que **permite** la cámara al propio origen (y a la PWA, que hereda el origen). Se añadirá el registro de `securitypolicyviolation` (directiva + **origen** de la URI, sin rutas) al diagnóstico para confirmarlo en el teléfono. |

**Conclusión provisional:** el usuario solo ve el mensaje **genérico** y la app
**no guarda la causa**. Las dos causas con más probabilidad, ambas silenciosas
hoy, son **(a)** el estado del permiso en el contexto PWA frente a la pestaña
y **(e)** la pérdida de la pista de vídeo al volver del segundo plano. No se
puede cerrar ninguna sin datos de un teléfono real: el procedimiento de la §3
es el que los obtiene.

---

## 2. Qué se añade en la fase 2 (preparado para publicar)

1. **`js/utils/diagnosticoEntorno.js`** *(escrito y con 14 pruebas en verde)*:
   reúne `isSecureContext`, estado del permiso (`granted/denied/prompt`),
   número de cámaras y cuántas tienen etiqueta, estado del candado
   `hepa-kiosco`, versión de Chrome, si corre como PWA instalada y si hay
   `deviceId` guardado. Devuelve además el **texto copiable** de «Detalles
   técnicos» **sin datos personales**.
2. **`js/utils/cspReportes.js`** *(escrito y con 7 pruebas en verde)*: escucha
   `securitypolicyviolation` de la CSP **real** y guarda directiva + **origen**
   de la URI bloqueada (nunca la ruta).
3. **Mensajes específicos por causa** en la propia pantalla de escaneo (no en
   un toast que desaparece), cada uno con:
   - **«Reintentar»** (vuelve a intentar la cámara),
   - **«Probar cámara»** (abre la cámara **solo para comprobar**, muestra el
     resultado y el `error.name` exacto, cierra la pista y **no registra nada
     ni guarda datos**),
   - **«Teclear mi código»** (siempre disponible),
   - **«Detalles técnicos»** (plegable y copiable).
4. **Reapertura tras segundo plano**: `track.onended` / `visibilitychange`
   reabre la cámara solo si el usuario seguía en la pantalla de escaneo.
5. **Prueba de Playwright móvil con cámara falsa**:
   `tools/test-camara-movil.mjs` (Chromium Android emulado, 412×915, **toques
   reales** con `locator.tap`) para las 4 acciones, permiso denegado y cámara
   no encontrada. Ya está escrito; se ejecuta contra `dist-emu`.

### Línea base medida hoy (build actual, SIN los cambios de la fase 2)

`node tools/test-camara-movil.mjs` sobre `dist-emu`:

```
Resumen: 2/10 comprobaciones correctas.
  FALLO: teléfono: «entrada|comida|regreso|salida» abre la cámara
  FALLO: teléfono: existe «Probar cámara» en «Registros» (diagnóstico)
  FALLO: teléfono: existe «Detalles técnicos»
  FALLO: permiso denegado: explica qué hacer (permiso), no el mensaje genérico
  FALLO: sin cámara: mensaje específico (ninguna cámara / no se detectó)
```

Las 4 acciones no se pudieron pulsar porque el kiosco estaba **sin
configurar** (`device-unconfigured` visible; `#action-grid` tiene 4 botones
pero ocultos). Los 2 OK son «NO abre la cámara», que se cumplen de forma
trivial. Esta línea base debe pasar a **10/10** en la fase 2.

---

## 3. Diagnóstico en un teléfono REAL

### 3.1 Con cable (lo que da toda la verdad: la consola)

Requisitos: teléfono Android con **Opciones de desarrollador** y **Depuración
USB** activadas; cable USB; Chrome en la PC.

**Caso A — PWA instalada (WebAPK).** El WebAPK **no** aparece como página
normal. Para depurarla:

1. En el teléfono, abre la PWA desde el icono y **déjala abierta** en la
   pantalla de fallo.
2. En la PC, abre `chrome://inspect/#devices` y activa *Discover USB devices*.
3. Bajo **"WebView in org.chromium.webapk…"** o **"asistenciabecarioshepa"**
   debe aparecer la actividad de la app. Pulsa **inspect**.
4. Si no aparece, basta con que la PWA esté en **primer plano** y con el cable
   conectado: ciérrala del todo (conmutador de apps) y vuelve a abrirla.
5. **Reenvío de puertos** (solo para probar un servidor local, no producción):
   en `chrome://inspect` → *Port forwarding*, añade `5205 → localhost:5205` y
   abre en el teléfono `http://localhost:5205/`. El contexto es seguro
   (localhost) y la cámara funciona **igual que en HTTPS**. Contra producción
   **no hace falta** reenvío.
6. En la consola, pulsa una acción y copia:
   - el `error.name` del `NotAllowedError`/`NotReadableError`/… que salga;
   - el resultado de
     `navigator.permissions.query({name:'camera'}).then(s => s.state)`;
   - `navigator.mediaDevices.enumerateDevices()` (cuántos `videoinput`).

**Caso B — pestaña de Chrome normal.** Abre
`https://asistenciabecarioshepa.web.app/?source=pwa` en una pestaña y repite:
aparece en `chrome://inspect` como página normal (**Remote Target**).

> La diferencia entre A y B es la evidencia de la hipótesis **(a)**: si en la
> PWA el permiso sale `denied` y en la pestaña `granted`, la causa está
> confirmada. El permiso se cambia en Chrome → **⋮** → *Configuración* →
> *Configuración de sitios* → *Cámara* (o desde el candado de la barra).

### 3.2 Sin cable (para el día a día, en la fase 2)

1. Abre **Administración → Registros → Zona horaria y relojes** (la pantalla
   de diagnóstico).
2. Pulsa **«Probar cámara»**: dice si la cámara funciona y, si no,
   el `error.name` exacto.
3. Pulsa **«Detalles técnicos»** → **«Copiar»** y pégalo en un mensaje. Lleva:
   versión de la app, `isSecureContext`, estado del permiso, número de
   cámaras, estado del candado de pestaña, versión de Chrome, si es PWA,
   `error.name` y violaciones de CSP (directiva + origen). **Sin datos
   personales**: no incluye nombres, códigos, correos ni rutas.
4. Si el fallo es al elegir una acción (Entrada, etc.), el mismo bloque
   aparece en el propio aviso de error de la pantalla de escaneo.

> Hasta que se publique la fase 2, en producción solo se puede usar el Caso A
> (cable). El mensaje genérico actual no aporta nada más.

---

## 5. Evidencia contra el sitio PUBLICADO (solo lectura)

Una petición `GET` a `https://asistenciabecarioshepa.web.app/` (sin
credenciales, sin modificar nada) devuelve:

| Cabecera | Valor recibido | ¿Coincide con `firebase.json`? |
|---|---|---|
| `content-security-policy` | la misma cadena que `firebase.json` (sin `unsafe-inline`, `connect-src` solo los 4 hosts de Firebase) | **Sí, byte a byte** |
| `permissions-policy` | `camera=(self), microphone=(), geolocation=(), payment=(), usb=()` | **Sí, byte a byte** |
| `x-content-type-options`, `referrer-policy`, `x-frame-options`, COOP, CORP | los definidos | **Sí** |
| `strict-transport-security` | `max-age=31556926; includeSubDomains; preload` | **NO**: `firebase.json` dice `max-age=31536000; includeSubDomains` |

Conclusión: **la CSP real de producción permite la cámara** y coincide con el
archivo; **no** es la causa del fallo. La única desviación es HSTS, que **no**
afecta a la cámara ni a la PWA (y no se toca: `firebase.json` está congelado).

Para repetir la comprobación cuando quieras:

```bash
node tools/verificar-cabeceras.mjs https://asistenciabecarioshepa.web.app/
```

---

## 6. Qué NO se puede verificar desde aquí

- Un **teléfono real** (Android + Chrome, PWA instalada): todo lo demás se
  mide con Chromium de Playwright, que **no** reproduce el comportamiento del
  WebAPK ni los cortes de pista reales al bloquear la pantalla.
- El **estado del permiso** del WebAPK de cada teléfono: depende del
  dispositivo y solo se ve con el Caso A.
- Si el fallo es de un **modelo concreto** de cámara Android: hay que mirar el
  `error.name` en al menos un teléfono afectado.
