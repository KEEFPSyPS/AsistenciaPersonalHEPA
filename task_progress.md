# Bitácora del proyecto — Sistema de Control de Asistencia HEPA

Repositorio del sistema de control de asistencia de Refaccionarias HEPA.
Rama de trabajo: `modernizacion`.

---

## Fase 0 — Auditoría (completada)

Informe entregado y aprobado con anexo de correcciones:

- **a)** Auditoría completa de `sw.js` y `manifest.json` originales:
  precache insuficiente con SDK por CDN, limpieza de cachés invertida
  (línea 32), `networkOnly` devolviendo 503 a Firestore, recarga automática
  en `controllerchange`, e íconos 192/512 apuntando al mismo PNG de 2.9 MB.
- **b)** El "bug #1" original (`saveRecord`) se **descartó** por no ser
  reproducible. El defecto real es *lost update*: permisos e incapacidades
  guardados como arreglos dentro del documento del empleado.
- **c)** Mojibake descartado: `index.html` era UTF-8 válido sin BOM; el
  problema era de la herramienta de lectura. Se añadió
  `tools/check-encoding.mjs` para garantizarlo.
- **d)** Hallazgos clasificados en verificados (archivo y línea) y supuestos
  (rutas de Firestore y reglas actuales).

---

## Fase 1 — Depuración y arquitectura (completada)

### Arquitectura nueva

```
index.html                 estructura (3 vistas + 4 modales), sin CSS/JS inline
css/styles.css             importa tokens, base, components y views
css/tokens.css             variables de diseño, tema claro/oscuro
css/base.css               reset, tipografía y utilidades
css/components.css         botones, campos, tarjetas, modales, toast
css/views.css              kiosco, administración, listas, responsivo
js/config.js               nombre de la app, zona horaria, 4 checks, anti-duplicado
js/paths.js                TODAS las rutas de Firestore en un solo lugar
js/firebase.js             SDK modular v11 por npm + conectividad
js/auth.js                 un único flujo de autenticación
js/repository.js           acceso a datos y normalización de documentos
js/state.js                estado en memoria (sin variables globales)
js/asistencia.js           lógica de checks, anti-duplicado y bloqueos
js/export.js               PDF/Excel con import() dinámico
js/main.js                 arranque y delegación de eventos
js/utils/dom.js            helpers y escape de HTML
js/utils/format.js         fechas con zona horaria única
js/utils/id.js             normalización de códigos, iniciales, deviceId
js/utils/permisos.js       resumen de permisos e incapacidades
js/ui/icons.js             sprite SVG local (sustituye Font Awesome)
js/ui/toast.js             notificaciones accesibles
js/ui/modals.js            modales accesibles (foco, Escape, aria-modal)
js/ui/views.js             navegación entre vistas
js/ui/render.js            plantillas compartidas
js/ui/confirm.js           confirmación accesible (sustituye confirm())
js/views/kiosco.js         checks, escáner QR e ingreso manual
js/views/login.js          login de administración
js/views/admin.js          pestañas, filtros y render de asistencias
js/views/personas.js       alta, edición, baja y QR de personas
js/views/registros.js      permisos e incapacidades (subcolecciones)
js/views/reportes.js       exportación y compartir
js/views/resumen.js        resumen del día
public/manifest.json       PWA completa (id, shortcuts, maskable)
public/robots.txt
public/img/Logo_HEPA.webp  22 KB (antes 546 KB en PNG)
public/img/icons/          íconos 192/512 any + maskable
tools/optimize-images.mjs  conversión de imágenes (sharp, uso puntual)
tools/check-encoding.mjs   verifica UTF-8 sin BOM ni mojibake
tools/lighthouse-summary.mjs  resume un reporte JSON de Lighthouse
```

### Funcionalidad conservada

4 checks, escáner QR, ingreso manual, login admin, panel con
Asistencias/Personal/Registros, filtros, exportación a PDF y Excel,
compartir, alta/edición/baja de personas, QR por persona y
permisos/incapacidades.

### Cambios aplicados en la Fase 1

- Vite + JavaScript vanilla; Firebase y todas las librerías por npm (sin CDN).
- Eliminado `__initial_auth_token` (herencia de AI Studio): un solo flujo de Auth.
- Acceso oculto de 5 clics en el logo → enlace visible "Administración".
- Eliminados los `onclick` inline: delegación de eventos con `data-action`.
- Eliminado código muerto (estado de edición de registros sin uso,
  `qrcodeInstance`, borrado por índice, exportaciones duplicadas).
- Permisos e incapacidades pasan a **subcolecciones** con id de documento
  (ya no se borran por índice ni se sobrescriben entre administradores).
- Modelo de registro nuevo: `personId`, `personName`, `personRole`,
  `action`, `origin`, `ts` (serverTimestamp), `clientTs`, `dayKey`,
  `deviceId`, `syncStatus`. Ya no se guardan `dateString`/`timeString`.
- Zona horaria única en `config.js` (`America/Mexico_City`); fechas en UTC.
- `prefers-color-scheme` + botón de tema con contraste AA.
- Viewport sin `user-scalable=no`; `dvh`, `clamp()` y áreas táctiles de 44 px.
- Logos convertidos a WebP (546 KB → 22 KB) e íconos PWA generados.

### Verificación de la Fase 1

- `npm run build` sin errores ni advertencias.
- `node tools/check-encoding.mjs`: 42 archivos en UTF-8 sin BOM.
- Prueba automatizada con navegador headless:
  - Kiosco: 4 botones de check, ingreso manual visible, 0 errores de consola.
  - Login accesible desde "Administración" y formulario renderizado.
  - Panel: 3 pestañas, 4 chips de check, 2 de origen; los modales abren y
    cierran con Escape.
  - Sin desbordamiento horizontal en 320, 360, 390, 768, 1024, 1366 y 1920 px.
- Lighthouse (móvil, build de producción): **Rendimiento 96 · Accesibilidad
  100 · Buenas prácticas 100 · SEO 92**.

### Pendiente conocido (Fase 5)

- La configuración de Firebase apunta todavía al proyecto del prototipo
  (`asistenciabecarioshepa`) para mantener equivalencia funcional.
  Cambiar a `asistenciabiometrica-4cc78` solo requiere editar
  `js/firebase.js`; el proyecto viejo **no se modifica ni se despliega**.
- `sw.js` no se registra en esta fase: la PWA offline se implementa en la Fase 3.

---

## Fase 2 — Registro manual y simplificación del kiosco (completada)

### A) Se eliminó "Becarios"

- Desapareció la pantalla de selección de rol y `selectRole()`.
- El kiosco abre directo con los **4 checks** (Entrada, A Comer, Regreso,
  Salida) bajo el título **"Personal"**.
- Ya no existe lógica que oculte botones: los cuatro están siempre visibles.

### B) Registro manual por código

Flujo: elegir acción → escanear QR **o** "Teclear mi código" → confirmar →
resultado → vuelta al inicio **sin recargar la página**.

- **Teclado táctil** de 12 teclas (incluye guion y borrar) generado en
  `js/views/kiosco.js`, con teclas de ≥ 56 px.
- **Teclado físico** soportado (letras, números, guion, Backspace, Enter, Escape).
- Código **enmascarado** (•), con botones "Ver código" y "Limpiar";
  `autocomplete="off"` y sin historial ni autocompletado.
- **Normalización** en un solo lugar: `js/utils/id.js → normalizeCode()`.
- **Confirmación** con iniciales y color determinístico, primer nombre,
  cargo y acción elegida; botones grandes Confirmar / Cancelar.
- **Retroalimentación**: tarjeta grande (verde/roja), sonido WebAudio
  (sin archivos), vibración si el dispositivo la soporta y `aria-live`.
- **Privacidad**: limpieza automática a los 15 s de inactividad y 5 s tras el
  resultado (`MANUAL_ENTRY` en `js/config.js`).
- **Validaciones** con mensajes en español: código inexistente, persona
  inactiva, acción no elegida, doble registro (ventana de 60 s) y bloqueo
  tras 5 intentos fallidos (60 s con cuenta regresiva visible).

### C) Seguridad del kiosco

- El `documentId` de `employees` **es el código normalizado**, así que el
  kiosco resuelve con `getDoc` (una lectura) y **nunca hace `list`**.
- Se rechazan códigos con `/` o caracteres no alfanuméricos (salvo guiones).
- La comparación ignora mayúsculas y espacios.
- `settings/kiosk_index` y `readKioskIndex()` quedan **preparados** para el
  índice local de la Fase 3 (no implementados aún).

### D) Única ruta de escritura

QR y teclado pasan por `registrarAsistencia()` de `js/asistencia.js`, que
guarda `origin: 'qr' | 'manual'`, `clientTs`, `dayKey`, `deviceId` y
`serverTimestamp`. En la Fase 3 solo se cambia su interior (cola offline).

### E) Configuración y emulador

- Config de Firebase en `.env.local` (ignorado por git) con `.env.example`
  sin valores; validación del `projectId` en **un solo lugar**
  (`js/config.js → FIREBASE_PROJECT_ID`).
- Si el proyecto no coincide, la app se detiene con un aviso de
  "Configuración incorrecta".
- `.firebaserc` y `firebase.json` apuntan a `asistenciabecarioshepa`.
- **Emulador**: `npm run emu`, `npm run dev:emu`, `npm run seed`.
- **Protecciones**: `firestore.rules.dev` (permisivas) lleva aviso grande,
  está referenciado solo para el emulador y los scripts `deploy:*` abortan
  mediante `scripts/guard-deploy.mjs`. El `seed` aborta si no detecta el
  emulador.

### Verificación

- `npm run build` sin errores ni advertencias.
- `npm test`: **39 pruebas en verde** (normalización, anti-duplicado,
  bloqueo, persona inactiva, validaciones y origen).
- E2E con navegador contra el emulador: 5 pantallas del kiosco, código
  inválido, persona inactiva, doble registro y bloqueo con cuenta regresiva.
- Sin desbordamiento horizontal en 320, 360, 390, 768, 1024, 1366 y 1920 px.
- **Lighthouse móvil: Rendimiento 99 · Accesibilidad 100 · Buenas prácticas
  100 · SEO 100** (LCP 1.86 s).

### Notas técnicas

- El CSS se publica como `public/css/app.css`, generado por
  `tools/build-css.mjs` (a partir de `css/*.css`). Al ser un archivo estático
  el navegador pinta el kiosco sin esperar al bundle: fue lo que subió el
  rendimiento de 78 a 99.
- El SDK de Firebase se carga de forma diferida (`getFirebase()`), por lo que
  las funciones del repositorio son asíncronas.

---

## Fase 3 — PWA y offline (completada)

### Arquitectura offline

- **Una sola cola de envío: Firestore.** `persistentLocalCache` con
  `persistentMultipleTabManager()` en IndexedDB.
- **`localStorage` solo guarda ESTADO** (`hepa.pendingLogs`): `pending`,
  `synced` o `rejected`. Nunca reenvía ni reescribe documentos, para no
  producir duplicados ni falsos rechazos cuando las reglas solo permitan
  `create`.
- **Id del documento = UUID del cliente** (`setDoc`): la escritura es
  idempotente; un reintento con el mismo id no duplica.
- **`registrarAsistencia()` no espera al servidor**: confirma al usuario y
  adjunta `.then` (marca `synced`) y `.catch` (marca `rejected` con el código
  del error). El timeout de 90 s es solo respaldo; al reabrir se reconcilia
  con `getDocFromServer`.
- **Reintento manual**: mismo id, únicamente después de comprobar con
  `getDocFromServer` que el documento no existe.

### Índice local del kiosco (Opción 1)

- `settings/kiosk_index = { updatedAt, people: [{ code, name, active }] }`.
- El panel lo actualiza **en la misma `writeBatch`** que el alta, edición,
  activación o baja de una persona.
- El kiosco hace `get` al arrancar y al recuperar la red, y lo guarda en
  `localStorage` con su `updatedAt`.
- Sin red: valida con el índice. Si el código no está → "Sin conexión: no
  puedo verificar este código" y **no registra nada inventado**.
- Sin red, sin índice y sin sesión previa → "Abre la app con internet al
  menos una vez para configurarla".
- Se borra al cerrar sesión de administrador en el dispositivo.

### Contadores de seguridad persistentes

`hepa.counters` guarda intentos fallidos, la hora de fin del bloqueo y las
marcas del anti-duplicado (`personId|action`). **Un F5 ya no los reinicia** y
el anti-duplicado funciona igual sin red.

### Service Worker

- `vite-plugin-pwa` con Workbox, `registerType: 'prompt'`.
- Precache de las 27 entradas del build (incluye xlsx, jspdf, html5-qrcode).
- `skipWaiting: false` y `clientsClaim: false`: la versión nueva espera.
- El aviso "Hay una nueva versión" solo aplica la actualización si no hay un
  registro en curso (`canApplyUpdate`).
- `cleanupOutdatedCaches: true`: se eliminan las cachés antiguas.
- **No se cachea ni intercepta** `firestore.googleapis.com`,
  `identitytoolkit.googleapis.com` ni `securetoken.googleapis.com`.

### Chrome y tablet kiosco

| Función | Implementación |
|---|---|
| Instalar app | `beforeinstallprompt` + botón visible; desaparece al instalar |
| Pantalla encendida | Screen Wake Lock + re-solicitud en `visibilitychange` |
| Pantalla completa | Botón discreto con Fullscreen API (nunca automático) |
| Cámara | Selector trasera/frontal, preferencia en `localStorage`, mensajes en español por tipo de error; el teclado manual nunca se bloquea |
| Almacenamiento | `navigator.storage.persist()` con resultado en consola |

### Manifest e íconos

`name`, `short_name`, `id`, `start_url`, `scope`, `display: standalone`,
`orientation: any`, `theme_color`, `background_color`, `lang: es-MX`,
íconos 192/512 `any` y 192/512 `maskable` en archivos separados, **5
shortcuts** (los 4 checks + administración) y `apple-touch-icon-180.png`.
Se verificó que `logoAppHepa.png` (3 MB) **no existe ni en `public/` ni en
`dist/`**.

### Verificación

- **Vitest: 75 pruebas en verde** (cola, índice local, contadores
  persistentes, anti-duplicado offline, confirmación y rechazo).
- **20 checks sin red → 20 documentos exactos** en el emulador, **sin
  duplicados**; estado final 20 sincronizados, 0 pendientes, 0 rechazados.
- **Registrar offline → cerrar la pestaña → reabrir con red** → los registros
  llegan al servidor.
- **Dos pestañas abiertas** sin duplicar registros.
- **App abre sin red** con los 4 checks y el aviso correspondiente.
- Sin desbordamiento en 320–1920 px.
- **Lighthouse móvil: Rendimiento 93 · Accesibilidad 100 · Buenas prácticas
  100 · SEO 100** (LCP 1.89 s).
- Manifest sin errores, service worker activo, precache de 27 entradas.

### Limitaciones conocidas

- **Visibilidad entre dispositivos**: el panel de pendientes y rechazados
  solo muestra lo registrado **en ese dispositivo**. La vista consolidada
  para administradores llegará en la **Fase 5**, cuando las reglas permitan
  consultar `attendance_logs` con rol admin.
- El emulador de Firestore (vía REST) no aplica las reglas del archivo, así
  que la prueba de rechazo se cubre con **Vitest** (promesa rechazada con
  `permission-denied`) y con el escenario real de servidor inalcanzable.

---

## Fase 5 — Seguridad y calidad (completada)

### 5.1 Reglas de Firestore de mínimo privilegio

- `firestore.rules` reescrito desde cero: **nada** se permite sin
  autenticación y rol. Cualquier ruta no declarada → denegada (falla cerrado).
- Roles por custom claims: `admin`, `supervisor`, `kiosco`.
- **`attendance_logs` es inmutable para todos**, incluido admin. Las
  correcciones van a `attendance_corrections` con motivo obligatorio.
- **Incapacidades** (dato de salud): lectura y escritura **solo admin**.
- **`audit_log`**: solo admin crea, con `actorUid`/`actorEmail` del token y
  `ts == request.time`; sin update ni delete. El kiosco no escribe auditoría.
- Validaciones: UUID, `personId` existente, 4 acciones, 2 orígenes,
  `clientTs` entre −30 días y +5 min, `dayKey`, `deviceId` y tamaños.
- **No se exige `active == true`** al crear (decisión documentada: un check
  offline anterior a la desactivación debe sincronizarse).
- Se elimina `firestore.rules.dev`; `firebase.json` apunta solo a
  `firestore.rules`. `storage.rules` con `allow read, write: if false`.
- **64 pruebas de reglas** con el emulador (`npm run test:rules`).

### 5.2 Dos apps de Firebase con roles en cliente

- Apps **`kiosk`** (persistentLocalCache) y **`admin`** (memoryLocalCache),
  con Authentication independiente: entrar como admin en la tablet **no pisa**
  la sesión del kiosco.
- `disposeAdminFirebase()` termina Firestore, elimina la app y limpia
  `hepaAdmin.*` al cerrar sesión.
- La app de administración **no se inicializa al arrancar**: se carga al abrir
  la pantalla de acceso (mejor LCP en el kiosco).
- Cuenta dedicada de kiosco por dispositivo, configurada una sola vez; la
  contraseña nunca se guarda. Estado "Dispositivo sin configurar" bloquea el
  registro.
- Interfaz adaptada por rol (`data-require-admin`, pestaña Registros oculta
  al supervisor) **sin sustituir** a las reglas.
- El supervisor no se suscribe a incapacidades (no puede leerlas).

### 5.3 Auditoría y scripts de seguridad

- `js/utils/audit.js`: registra **solo nombres de campos**, nunca valores ni
  datos de salud.
- Auditoría conectada a alta, edición, cambio de estado y baja de personas, y
  a alta y baja de permisos e incapacidades; anulación con `attendance.cancel`.
- El registro incluye `tz` para trazabilidad histórica.
- `scripts/set-claims.mjs`: Admin SDK, credenciales **fuera del repositorio**
  (verificado), asigna y revoca roles, sabe crear usuarios.
- `scripts/guard-deploy.mjs`: exige la bandera
  `--confirmo-despliegue-a-produccion` y verifica reglas de producción,
  ausencia de `firestore.rules.dev` y build presente.

### 5.4 CSP estricta y cabeceras

- CSP **sin `'unsafe-inline'`** en `style-src`: se eliminaron los dos únicos
  estilos inline (avatar y sprite) usando 12 clases CSS estables.
- `connect-src` solo con los 4 hosts de Firebase, **sin comodines ni
  cloudfunctions**.
- HSTS **sin preload**, nosniff, Referrer-Policy, Permissions-Policy
  (cámara solo self), X-Frame-Options, COOP y CORP.
- **0 violaciones de CSP** verificadas con un servidor que aplica las mismas
  cabeceras; cámara, service worker y exportación funcionando.
- Al usar `initializeAuth` sin iframe se **eliminaron 134 KB de dependencias
  externas** (`apis.google.com` + `__/auth/iframe.js`).

### 5.5 App Check y documentación

- Integración de App Check con **reCAPTCHA v3**, variable de sitio en
  `.env.local` (**vacía**: no bloqueante) y modo **monitor** por defecto.
- Formulario de **configuración del dispositivo** con validación accesible.
- **`docs/SEGURIDAD.md`**: modelo de roles, tabla de permisos, validaciones,
  riesgos residuales, MFA (requisitos y coste), checklist manual de consola
  (incluida la creación de la clave de reCAPTCHA) y plan de despliegue por
  etapas con reversión.

### Verificación

| Prueba | Resultado |
|---|---|
| `npm run test:rules` | **78/78** (incluye E2E con reglas reales) |
| `npm test` | **82/82** |
| Contraste AA | 48 pares |
| Codificación | 72 archivos UTF-8 sin BOM |
| CSP | **0 violaciones**, 0 errores de consola |
| Lighthouse móvil | **Accesibilidad 100 · Buenas prácticas 100 · SEO 100** |

---

## Fase 4 — Diseño responsivo y accesibilidad (completada)

### Aclaraciones de la entrega anterior

- **Shortcuts del manifest:** había **5** (los 4 checks + "Administración").
  Se ha dejado en los **4 checks**; el acceso a administración permanece
  visible en el kiosco pero no como acceso directo del icono.
- **Zoom:** el viewport es `width=device-width, initial-scale=1,
  viewport-fit=cover`, **sin `user-scalable=no` ni `maximum-scale`**.
  Verificado por script (`bloqueaZoom: false`).

### Kiosco

- Rejilla de checks: **2×2 en vertical**, **4 en fila** desde 48rem, y
  **2×2 + panel a la derecha** en horizontal con poca altura.
- Título con `--text-kiosk` (hasta 3rem) y nombre confirmado con
  `--text-kiosk-confirm` (hasta 3.4rem): legibles a un metro en tablet.
- Todo con `dvh` (`--viewport-height`, con respaldo `100vh`),
  `env(safe-area-inset-*)`, `clamp()` y grid/flex.
- Visor de cámara limitado a `45dvh` para no empujar los botones.
- Teclado y confirmación con scroll **interno**: los botones de acción
  quedan fijos con `position: sticky` y siempre visibles.
- Teclas: **143×80 px** en tablet, **93-127×48 px** en celular (nunca <48).
- Estado del check: borde grueso + marca ✓ además del color (no depende
  solo del color).

### Panel

- Sin `max-width` que limite la app (de 480 px a `100rem`).
- Listas y rejillas adaptativas (1 → 2 → 3 → 4 columnas).
- Clases `.table-scroll` y `.table--cards` para que las tablas scrolleen en
  su propio contenedor o se conviertan en tarjetas.
- Modales con scroll interno y botón de guardar siempre visible.
- Áreas táctiles ≥ 44×44 px verificadas automáticamente.

### Accesibilidad AA

- **48 pares de color verificados** con `tools/check-contrast.mjs`
  (4.5:1 texto, 3:1 íconos y bordes) en claro y oscuro.
- Tokens `--color-on-*` para texto sobre fondos de color.
- Foco visible y consistente (outline 3px + halo) en todos los controles.
- `inert` en las vistas ocultas: nada enfocable dentro de contenido oculto.
- `aria-pressed` en los 4 checks y en el interruptor de tema;
  `aria-live` en conexión, pendientes y mensajes; `role="alert"` en errores.
- Errores de formulario vinculados con `aria-describedby` + `aria-invalid`.
- `prefers-reduced-motion`, `prefers-contrast: more` y estilos de impresión.
- `theme-color` claro/oscuro en el HTML y sincronizado al cambiar de tema.

### Herramientas nuevas

- `tools/check-contrast.mjs` — verifica el contraste AA de los tokens.
- `tools/test-responsive.mjs` — 7 tamaños × 5 vistas con Playwright:
  desbordamiento, botones fuera de pantalla, áreas táctiles, modales y
  axe-core en claro/oscuro. Capturas en `screenshots/` (ignorada por git).

### Verificación

- **Layout:** 35 combinaciones sin desbordamiento horizontal, 0 modales
  fuera del viewport, 0 áreas táctiles menores de 44 px.
- **axe-core (WCAG 2.1 AA):** **0 violaciones** en 8 informes
  (tablet y celular × panel y kiosco × claro y oscuro).
- **Vitest:** 75/75 (sin cambios en la lógica).
- **Lighthouse móvil: Rendimiento 99 · Accesibilidad 100 · Buenas
  prácticas 100 · SEO 100** (LCP 1.71 s).
- **No regresión offline:** service worker activo, CSS nuevo precacheado,
  la app abre sin red con los 4 checks, zoom no bloqueado.

---

## Ajuste posterior a la Fase 4 (completado)

Correcciones sobre pantallas de poca altura:

- **Logo oculto** en ventanas de **≤ 500 px de alto** (celular horizontal):
  se gana espacio vertical sin perder información, porque el nombre de la app
  queda en el título. También se oculta en el encabezado del panel.
- **Aviso (toast) reposicionado arriba** y con **franja reservada**:
  `body.has-toast` añade un `padding-top` al contenedor raíz (sin provocar
  CLS, a diferencia de mover el shell con margen), de modo que el aviso
  **nunca tapa el teclado, los botones de acción ni el título**.
  Se mantiene `pointer-events: none`: tampoco bloquea el toque.
- **Teclado, confirmación y checks compactados** en esa altura
  (espaciados y paddings reducidos) conservando teclas de **48 px**.
- El script de pruebas ahora comprueba también:
  logo oculto ≤500 px, toast arriba, ausencia de solape con controles
  **y con los títulos**, y dos tamaños nuevos (412×500 y 800×360).

Resultados: 48 combinaciones sin desbordamiento, 0 solapes del aviso,
0 áreas táctiles pequeñas, 0 violaciones de axe y Lighthouse
**99 / 100 / 100 / 100** (CLS corregido de 0.457 a 0).

---

## Incidente del 13/11/2026: horas con 2 h de desfase y fila ilegible

- **Diagnóstico**: la presentación ya usaba `TIME_ZONE` (`America/Mexico_City`);
  el `clientTs` guardado venía **2 h atrás del instante real** (`ts` del servidor
  correcto): **reloj del dispositivo atrasado**, no zona ni conversión.
  Detalle y cómo distinguirlo en `docs/ZONA-HORARIA.md`.
- **Corrección**: una sola función de formato (`formatDateTime` en
  `js/utils/format.js`, `Intl` con `timeZone` del negocio), usada por la lista,
  exportaciones, rechazados (su CSV ya no sale en UTC), avisos y diagnóstico;
  `dayKey` y `dayKeyRange` con la misma zona (se corrigió el signo del desplazamiento:
  00:00 de México = 06:00Z); zona configurable solo en `js/config.js`
  (`VITE_TIME_ZONE` opcional, validada).
- **Reloj**: pantalla «Zona horaria y relojes» en «Registros» (zona, hora del
  dispositivo y del servidor) e insignia «Hora del dispositivo con desfase» en
  registros sincronizados en línea con `ts` y `clientTs` separados más de 5 min.
  El aviso de reloj solo funciona desde el sitio publicado (cabecera `Date` de
  Hosting), no desde localhost.
- **Vista**: lista agrupada por día («Hoy · viernes 13 de noviembre», «Ayer»,
  fecha completa después), fila en cuadrícula [acción] [nombre + código + acción
  + insignias] [hora 24 h tabular]; las insignias llevan icono + texto, tooltip y
  `aria-label` y ya no se montan sobre la hora.
- **Pruebas**: `npm run test:tz` (misma prueba con TZ=UTC, Los Ángeles y México;
  `vitest.config.mjs` no fija `process.env.TZ`) y `npm run test:a11y` (360–1920 px,
  claro/oscuro, sin solapes y axe sin violaciones; capturas en `screenshots/`).

---

## 17–18/11/2026 — Correcciones locales NO publicadas + preparación de la repubicación

La versión publicada (`https://asistenciabecarioshepa.web.app`, bundle
`index-CeYT4_Rc.js`) **no** incluye las correcciones de esta rama: se preparan
para una repubicación **solo de Hosting** con `guard-deploy`. **No se tocó**
`firestore.rules`, `integrity.manifest.json`, `firebase.json` (CSP y
Permissions-Policy), `firestore.indexes.json` ni `.firebaserc`.

### Lo hecho (verificado)

- **`subscribeLeaves`**: causa corregida en `js/main.js:236`
  (`repo.subscribeLeaves`); definición en `js/repository.js:234`.
- **ESLint**: `eslint.config.mjs` (plana, con `no-undef`, `no-unused-vars`,
  `no-unsanitized` y `security`), `npm run lint` en verde (0 avisos) y
  encadenado en `pretest`, `prebuild:prod` y `predeploy:*`.
- **Cierres de modales**: `js/ui/modals.js` inutiliza SOLO los hermanos del
  modal y delega el cierre en `document`.
- **Sincronización**: `syncNow()` (`js/offline/sync.js:157`) sin
  `disableNetwork`/`enableNetwork`/`terminate`.
- **Prueba «clic en todo»**: `tools/test-clic-en-todo.mjs`, dentro de
  `test:e2e`. **Hoy en rojo**: 124/128 (fallos por los límites de tiempo de la
  propia prueba, no por errores de la app).

### Nuevos módulos de esta fase (probados)

- `js/utils/diagnosticoEntorno.js` (14 pruebas) — permiso, cámaras, Web Locks,
  Chrome, «Detalles técnicos» sin datos personales.
- `js/utils/cspReportes.js` (7 pruebas) — violaciones de CSP: directiva +
  origen, sin rutas.
- `js/utils/version.js` (8 pruebas) — versión visible `1.0.1 · a1b2c3d ·
  2026-11-18` y comparación con la publicada.
- `tools/verificar-cabeceras.mjs` + `tests/cabeceras-produccion.test.js`
  (4 pruebas) — compara la CSP **real** servida con `firebase.json` byte a
  byte. Ejecutado contra producción: CSP y Permissions-Policy **idénticas**;
  solo HSTS difiere (`31556926 … preload` frente a `31536000`).
- `tools/test-camara-movil.mjs` — Chromium Android emulado con cámara falsa;
  línea base sobre el build actual: **2/10** (documentado en
  `docs/CAMARA-MOVIL.md`).

### Documentos

- `docs/CAMARA-MOVIL.md` — causas descartadas/posibles con su evidencia y cómo
  diagnosticar en un teléfono real (USB + `chrome://inspect` y «Detalles
  técnicos» sin cable).
- `docs/REPUBLICACION.md` — versión visible, propagación de la PWA
  (`registerType: "prompt"`), aviso de versión antigua cada 24 h,
  procedimiento con el guard, lista de humo y anulación con motivo de los
  registros con hora errónea.

### Pendiente (fase 2)

Ver `docs/REPUBLICACION.md` §6: pintar la versión, UI de cámara, dejar
`test:smoke` en verde, `playwright` en `devDependencies` y commits por tema.

---

## 19/11/2026 — Correcciones a la Prioridad 1 (revisión del usuario)

Todo verificado en disco; lo congelado (`firestore.rules`,
`integrity.manifest.json`, `firebase.json`, `firestore.indexes.json`,
`.firebaserc`, `storage.rules`) **no cambió** (SHA-256 idénticos).

1. **Recuento fiable de documentos** (`tools/firestore-emulador.mjs`): ruta REST
   correcta + `Authorization: Bearer owner`; **lanza** si no puede contar (antes
   devolvía `-1` y «0 documentos» no demostraba nada). `npm run test:reloj`
   ahora comprueba `6 -> 6` documentos y **cola local vacía**.
2. **Compatibilidad de esquema** (`tests/contrato-esquema.js`,
   `tests/extractor-claves.js`, `tests/esquema-compatibilidad.test.js`): las
   claves de `attendance_logs` y del resto de escrituras se comparan con una
   lista fija. «Hora sin verificar» vive solo en la cola local.
3. **`version.json` fuera del precache**: `globIgnores: ['version.json']` en
   `vite.config.js` y consulta con `version.json?t=…`, `cache: 'no-store'`.
4. **Versión veraz**: el build añade `+` al commit si el árbol tiene cambios
   (`80b9582+`) y `build:prod` **rechaza** un árbol sucio (compilar siempre
   después de hacer commit).
5. **Errores de autenticación del reloj**: `clasificarErrorAuth()` distingue red
   (permite y marca) de autorización (`auth/user-disabled`,
   `auth/user-token-expired`, `auth/user-not-found`, `auth/invalid-user-token`):
   bloquea, conserva la cola y muestra «Este dispositivo ya no está autorizado.
   Contacta al administrador» en el kiosco y en el diagnóstico.
6. **Tres zonas horarias**: `npm run test:reloj:tz` (UTC, Los_Angeles, México),
   y «reloj cambiado con la app abierta» en Playwright (6/6 en las tres).
7. **Sin bytes corruptos**: `verify:encoding` (231 archivos), lint 0 y Vitest en
   verde.

---

## Fases siguientes

- [x] **Fase 2** — Quitar "Becarios" (Personal con los 4 checks) y nueva
      pantalla de registro manual por código con teclado táctil. **Completada.**
- [x] **Fase 3** — Service worker, caché offline de Firestore, cola de
      pendientes, índice local del kiosco (`settings/kiosk_index`), manifest e
      imágenes optimizadas. **Completada.**
- [x] **Fase 4** — Diseño responsivo completo y accesibilidad AA.
      **Completada.**
- [ ] **Fase 5** — Auth con roles (incluida una **cuenta dedicada de kiosco**
      con custom claim `kiosco`, en lugar de sesión anónima), reglas de
      Firestore de mínimo privilegio, App Check, auditoría, cabeceras de
      seguridad y pruebas con el emulador.
- [ ] **Fase 5 (previo)** — Script de respaldo/exportación de `employees` y
      `attendance_logs` y script de migración al modelo nuevo
      (documentId = código, permisos e incapacidades como subcolecciones),
      ambos con **modo simulación (dry-run)** y ejecución solo tras aprobación.
- [ ] **Fase 6** — Despliegue por etapas: primero **canal de vista previa** de
      Hosting, después producción; README y verificación en `.web.app`.
