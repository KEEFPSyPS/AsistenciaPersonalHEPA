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

## Fases siguientes

- [x] **Fase 2** — Quitar "Becarios" (Personal con los 4 checks) y nueva
      pantalla de registro manual por código con teclado táctil. **Completada.**
- [ ] **Fase 3** — Service worker, caché offline de Firestore, cola de
      pendientes, índice local del kiosco (`settings/kiosk_index`), manifest e
      imágenes optimizadas.
- [ ] **Fase 4** — Diseño responsivo completo y accesibilidad AA.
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
