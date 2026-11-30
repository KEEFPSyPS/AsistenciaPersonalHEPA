# Cierres y cancelaciones: inventario y pruebas

> Inventario obtenido con `grep` sobre `index.html` y sobre todo `js/**/*.js`
> (`data-action="close…|cancel…|abort|logout"`, `aria-label="Cerrar|Cancelar|Salir"`),
> no de memoria. Cada control tiene su fila y su prueba en
> `tools/test-cierres.mjs` (añadido a `test:e2e`).

## 1. Inventario completo

| # | Control | Dónde | Contenedor | Cómo se cierra | Clic | Toque | Enter | Espacio | Esc | Fondo | Foco al disparador |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `data-action="close-modal"` «Cerrar» | `index.html:555` | `#modal-person` | delegación en `document` (`js/ui/modals.js:159-170`) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 2 | `data-action="close-modal"` «Cerrar» | `index.html:595` | `#modal-record` | idem | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 3 | `data-action="close-modal"` «Cerrar» | `index.html:636` | `#modal-qr` | idem | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 4 | `data-action="close-modal"` «Cerrar» | `index.html:659` | `#modal-cancel` (anulación) | idem | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 5 | `data-action="close-log-detail"` «Cerrar» | `js/views/logDetalle.js:67` | `#modal-log` (detalle) | idem | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 6 | `data-action="confirm-cancel"` «Cancelar» | `index.html:650` | `#modal-confirm` | delegación en `document` (**ahora** `modals.js`) | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ no | ✅ |
| 7 | `data-action="confirm-cancel"` «Cancelar» | `index.html:161` | `#kiosk-confirm` (cara del kiosco) | delegación de `#view-kiosco` | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ no | ✅ |
| 8 | `#cancel-abort` «Cancelar» | `index.html:675` | `#modal-cancel` | delegación en `document` (**ahora** `modals.js`) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| 9 | `data-action="logout"` «Salir» | `index.html:275` | panel (`#view-admin`) | no es un modal: cierra la sesión del panel | ✅ | ✅ | ✅ | ✅ | — | — | — |
| 10 | Toast `#toast` | `index.html:701`, `js/ui/toast.js` | capa global | se oculta **solo** por temporizador (`hideToast`) | — | — | — | — | — | — | — |
| 11 | Avisos `#version-banner`, `#clock-warning`, `#clock-hint`, `#single-tab-warning`, `#session-warning` | `index.html:56-80` | avisos del kiosco | **no tienen botón de cerrar**; `#session-warning` tiene «Seguir» (`#session-continue`, `index.html:80`), que **no cierra** el aviso sino que alarga la sesión | — | — | — | — | — | — | — |

Notas del inventario:

- **«Fondo»**: clic sobre la capa oscura del modal. **No** se aplica a las
  confirmaciones críticas (6 y 7): cierran con sus botones o con Esc, nunca al
  tocar fuera (evita cancelar por accidente una anulación o un check).
  `#modal-confirm` se cierra además con «Cancelar» (6) y `#modal-cancel` con el
  fondo (8), porque se abre a propósito desde el detalle.
- **Toasts y avisos**: no tienen cierre manual a propósito (informan, no piden
  decisión). El único cierre automático es el `setTimeout` de `toast.js:48`; las
  pruebas de cierres **no** los incluyen como control, solo comprueban que no
  roban el foco.
- **`#logout`** no abre modal: cierra la sesión del panel. Su prueba va en
  `test:panel` («Salir» vuelve al kiosco) y en `test:clic-en-todo`.

## 2. Estructura que hace que los cierres funcionen

1. Los modales son **hermanos** de `<main>` (`index.html:553-686`), nunca hijos
   del subárbol que se inutiliza.
2. Al abrir un modal se marcan con `inert` + `aria-hidden` **sus hermanos**
   (nunca un ancestro): `js/ui/modals.js:54-74`.
3. El cierre por clic se atiende **en `document`** (captura), no en la vista:
   `js/ui/modals.js:159-170`. Así funciona aunque el panel esté oculto o el
   modal viva fuera de su vista.
4. `confirm-cancel` y `#cancel-abort` ahora van por **la misma delegación** que
   los demás cierres (antes iban por la delegación de la vista y quedaban fuera
   del alcance de `modals.js`).
5. Al cerrar se restaura el fondo (`inert` quitado) y el foco vuelve al
   **disparador** (`lastFocused.focus()`).

## 3. Pruebas

`tools/test-cierres.mjs` (dentro de `test:e2e`). Para **cada** control 1-8, en
**412×915** (toque real con `page.touchscreen.tap`) y **1280×800** (ratón real):

1. Se abre el modal con un clic/toque real en su disparador (o de forma
   equivalente con la API real de la app).
2. Se cierra con **clic**, **Enter**, **Espacio** y **Esc**.
3. En los modales que lo permiten, se cierra **clicando el fondo**.
4. Tras cerrar: `#main` **no** queda `inert`, el modal no está `.is-open` y el
   **foco está en el disparador** (`document.activeElement === disparador`).

La prueba falla ante cualquier `pageerror` o `console.error` propio.

Para el kiosco (control 7) el disparador es el botón del check; el cierre
devuelve al kiosco y el botón del check vuelve a tener el foco.

## 4. Lo que no cubre

- Un **teléfono real** (Android/WebAPK): todo se mide con Chromium emulado.
- Lector de pantalla real: se comprueba `aria-hidden`, `inert` y el foco, no el
  anuncio del lector.
