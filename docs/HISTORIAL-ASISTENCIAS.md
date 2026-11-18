# Historial de asistencias: vista del panel

Cambios **solo de presentación** en la pestaña «Asistencias». No se tocan
`firestore.rules`, `integrity.manifest.json`, el modelo de datos, la cola
offline ni la lógica de registro. Las fechas y horas siguen saliendo de la
única función de formato con zona horaria (`formatDateTime`, ver
`docs/ZONA-HORARIA.md`).

## 1. Por qué se montaba el recuadro rojo sobre la hora

La fila tenía tres columnas `[icono] [texto] [hora]`, y la de la hora era
`auto`: además de la hora contenía **el botón «Anular»** (icono de alerta en
rojo). En 360–412 px el bloque central no podía encogerse (`min-width` sin
límite y contenido que no envolvía), así que la cuadrícula se desbordaba y el
recuadro rojo quedaba encima de la fecha.

Ahora:

- la fila es una cuadrícula `[icono] [texto] [hora]` con la hora en
  `max-content` y el bloque central en `minmax(0, 1fr)` + `min-width: 0`;
- la fila **no tiene botones**: el detalle (y la anulación) se abre al pulsarla;
- `contain: inline-size` evita que el contenido desborde la propia fila;
- hay una prueba de Playwright que compara las cajas reales de hora, nombre,
  código e insignias en 360, 412, 800, 1280 y 1920 px (claro y oscuro).

## 2. Estructura

- **Agrupado por día** con encabezado fijo (sticky) y el número de registros:
  «Hoy · viernes 13 de noviembre», «Ayer · …» y la fecha completa después.
  El día se calcula con la zona horaria del negocio.
- **La fila muestra solo la hora** (24 h, `tabular-nums`). La fecha completa
  está en el encabezado del día, en el `title`, en el `aria-label`, en el
  detalle y en las exportaciones (que no cambian).
- **Nombre propio**: `formatPersonName()` respeta partículas (`de`, `del`,
  `la`, `los`, `las`, `y`) y siglas con punto. Solo afecta a la pantalla: el
  dato guardado y lo exportado no cambian. Si el nombre ya se escribió con
  minúsculas, se respeta tal cual.
- **Insignias discretas** (minúsculas/mixtas, icono + texto + tooltip):
  origen («QR» / «Manual») y, **solo si hay algo que avisar**, el estado:
  «Pendiente de envío», «Rechazado», «Anulado» o «Reloj con desfase».
- **≥ 768 px**: la lista pasa a disposición de tabla con columnas
  Hora · Persona · Código · Acción · Origen · Estado; los encabezados de día
  se mantienen.

## 3. Detalle al tocar una fila

Hoja inferior en móvil y modal centrado en escritorio (`#modal-log`, se
reutiliza `ui/modals.js`: foco atrapado, Esc y foco devuelto a la fila):

- nombre completo, código, acción, fecha y hora completas con zona horaria,
  origen, estado de sincronización, dispositivo abreviado e id corto;
- motivo de la anulación si la hay;
- «Anular con motivo» solo para administradores y si el registro no está
  anulado (usa el flujo existente de `main.js`).

## 4. Filtros y exportación

- En móvil, la tarjeta «Filtros» arranca **cerrada** con un resumen de una
  línea («Todos los checks · QR y Manual · Todo el historial»); la lista se ve
  casi de inmediato. En escritorio el panel queda abierto.
- Los filtros funcionan igual: buscar, fechas, tipo de check y origen.
- Chips: activo = relleno, inactivo = contorno. Con todo marcado se muestra un
  solo chip «Todos los checks» / «QR y Manual».
- Excel, PDF y Compartir se agrupan en **un botón «Exportar»** con menú
  (se cierra con Esc o con un clic fuera). Las acciones son las mismas.
- Contador «83 registros · del 01/11/2026 al 13/11/2026» y el aviso de
  truncado existente.
- La cabecera del panel es más compacta en móvil y la tarjeta de filtros queda
  fija (sticky) bajo ella.

## 5. Estados y rendimiento

- **Cargando**: esqueletos de fila (sin animación si el usuario pide menos
  movimiento).
- **Sin resultados**: «Sin registros con estos filtros» + botón
  «Limpiar filtros».
- **Sin conexión**: aviso discreto «Mostrando los últimos datos guardados…».
- **Error**: «No se pudieron cargar los registros» + «Reintentar».
- **Muchos registros**: se pintan por tramos de 60 con «Cargar más» y
  `content-visibility: auto`. La lista no se reconstruye entera: cada día lleva
  una firma del contenido visible y solo se reemplazan los días cuyo contenido
  cambió. Con 1000 registros el tramo se pinta en ~11 ms.
- Todo el texto de usuario sigue pasando por `escapeHtml`.

## 6. Pruebas

- `npm run test` — unitarias, incluida `tests/historial-presentacion.test.js`
  (nombre propio, estados, `aria-label`, detalle, identificadores).
- `npm run test:historial` — Playwright (con el servidor de desarrollo en
  marcha): 360/412/800/1280/1920 px en claro y oscuro con nombres de 4
  palabras, palabra larguísima sin espacios, tres días, pendiente, rechazado,
  anulado, 0 y 1000 registros; comprueba solapes con cajas reales, desborde
  horizontal, primera fila visible, detalle con clic y con Enter, Esc y foco
  devuelto, filtros, exportación y **axe sin violaciones**. Capturas antes y
  después en `screenshots/` (ignorada por git).
- `npm run test:a11y` — la prueba de accesibilidad anterior de la lista sigue
  disponible para la vista de asistencias.

## 7. Lo que no se puede verificar desde aquí

- Un **teléfono real** (Chrome de Android/iOS): todo se mide con Chromium de
  Playwright y emulación de tamaño.
- Pantallas con **zoom de texto del sistema** al 200 %: se revisa el CSS, pero
  no hay un dispositivo con esa preferencia.
- El «antes» se reproduce con un CSS equivalente al incidente (no había una
  captura del estado anterior guardada en el repositorio).
