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

## Fases siguientes

- [ ] **Fase 2** — Quitar "Becarios" (Personal con los 4 checks) y nueva
      pantalla de registro manual por código con teclado táctil.
- [ ] **Fase 3** — Service worker, caché offline de Firestore, cola de
      pendientes, manifest e imágenes optimizadas.
- [ ] **Fase 4** — Diseño responsivo completo y accesibilidad AA.
- [ ] **Fase 5** — Auth con roles, reglas de Firestore, App Check, auditoría,
      cabeceras de seguridad y pruebas.
- [ ] **Fase 6** — `firebase.json`, despliegue en `.web.app` y README.
