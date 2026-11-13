# Zona horaria, relojes de los dispositivos y vista de asistencias

Resumen del incidente del 13/11/2026 y de cómo quedó resuelto. Complementa a
`docs/SEGURIDAD.md` (riesgo «Reloj del dispositivo manipulado») y a
`docs/AUDITORIA-CORRECCIONES.md` (A-016).

## 1. Qué pasó

- Un check **manual** de las **19:11** (hora real de México) apareció en el panel
  como **17:11**. Dos horas de diferencia.
- La lista mezclaba la fecha y la hora en la misma columna, y los «triángulos
  rojos» (iconos de anular y de anulado) **se montaban encima de la hora**.

## 2. Diagnóstico

| Pregunta | Respuesta |
|---|---|
| ¿Qué zona usaba la presentación? | `TIME_ZONE = 'America/Mexico_City'` de `js/config.js`. La presentación **no** usaba la zona del equipo. |
| ¿Había conversiones a mano? | Solo `dayKeyRange()`/`localNoonUtc()` (offset de la zona configurada). No hay `getTimezoneOffset()` en la app. |
| ¿Qué proyecto de Firebase? | **Producción** (`asistenciabecarioshepa`, `.env.local`, `VITE_USE_EMULATORS=false`). |
| ¿Qué hora se guardó? | `clientTs` = `Date.now()` del dispositivo. Un check real de `2026-11-14T01:11:00Z` (19:11 en México) se guardó como `2026-11-13T23:11:00Z`, es decir **2 h antes**. |

**Causa: el reloj del dispositivo que registró el check iba 2 h atrasado** (caso
*c*), no la zona ni el código. El formateo es correcto: pidió 17:11 porque eso
era lo que contenía `clientTs`.

### Cómo distinguir (c) de (a)/(b) con los datos guardados

En Firestore, documento de `attendance_logs`:

1. Anota `ts` (Timestamp del **servidor**) y `clientTs` (epoch ms del cliente).
2. Calcula `ts − clientTs`:
   - **≈ ±2 h (o cualquier valor > 5 min)** → reloj del dispositivo malo (caso c).
     La hora mostrada es «correcta» respecto a lo guardado, pero lo guardado no
     es el instante real. El registro es **inmutable**: anúlalo con motivo y
     vuelve a registrarlo.
   - **≈ 0** y la hora mostrada sigue sin coincidir con la real → problema de
     presentación (casos a/b). En esta versión ese caso no existe: hay una sola
     función de formato con `timeZone` fijo.

Comprobación rápida: un registro real de las 19:11 el 13/11/2026 debe tener
`ts ≈ 2026-11-14T01:11:00Z`. Si su `clientTs` es `2026-11-13T23:11:00Z`, el reloj
iba atrasado 2 h.

## 3. Qué cambió

- **Una sola función de formato**: `formatDateTime(value, 'short'|'date'|'time'|'long')`
  en `js/utils/format.js`, basada en `Intl.DateTimeFormat` con `timeZone` =
  `TIME_ZONE`. La usan la lista, las exportaciones, los rechazados (incluido el
  CSV, que antes salía en UTC), los avisos y la pantalla de diagnóstico.
- **`dayKey` con la misma zona** (`dayKeyOf`). Un registro cercano a la medianoche
  cae en el día local correcto: el día cambia a las **06:00 UTC** (UTC−6).
- **Zona en un solo lugar**: `js/config.js`. Se puede sustituir con
  `VITE_TIME_ZONE`, pero solo si es una zona IANA válida; si no, se usa
  `America/Mexico_City`.
- **Pantalla de diagnóstico** (pestaña «Registros» → «Zona horaria y relojes»):
  - zona usada y su desplazamiento (`America/Mexico_City (UTC−6)`);
  - hora del dispositivo (y en qué zona está configurado el equipo);
  - hora del servidor si se conoce;
  - registros nuevos marcados con «Hora del dispositivo con desfase».
- **Marca por registro**: insignia «Hora del dispositivo con desfase» en los
  registros **sincronizados en línea** cuyo `ts` (servidor) difiere de `clientTs`
  en más de **5 minutos** (`CLOCK_DRIFT_FLAG_MS` en `js/config.js`). Los envíos
  pendientes no se marcan: su `ts` se pone al sincronizar.

### Límite importante del aviso de reloj

La comparación automática con el servidor se hace contra la **cabecera `Date` de
Firebase Hosting**. Por eso **solo funciona desde el sitio publicado**
(`https://asistenciabecarioshepa.web.app` o el dominio propio):

- En **localhost** (o en una tablet sin red y sin medición previa) no hay dato:
  la pantalla muestra «Sin datos» y el aviso explica que la comparación solo
  funciona desde el sitio publicado.
- Con desfase medido y superior a **2 minutos**, el kiosco bloquea el registro y
  muestra el desfase (`js/offline/timeSync.js`, A-016).

## 4. Qué hacer con el registro del incidente

El registro es **inmutable** (las reglas no permiten editar ni borrar
`attendance_logs`). Para corregir la asistencia:

1. En el panel → «Asistencias», localiza la fila. El tooltip muestra la fecha y
   hora completas guardadas.
2. Pulsa el botón de anular (icono de alerta, junto a la acción) y escribe un
   motivo, p. ej. «Reloj de la tablet atrasado 2 h; se vuelve a registrar».
3. Corrige la fecha y hora del dispositivo (o activa la hora automática).
   Compruébalo en «Registros» → «Zona horaria y relojes» → «Actualizar».
4. Vuelve a registrar el check. Si el dispositivo tenía la hora mal, el aviso del
   kiosco ya bloqueaba el registro.

## 5. Pruebas

- `npm run test:tz` ejecuta `tests/zona-horaria.test.js` con `TZ=UTC`,
  `TZ=America/Los_Angeles` y `TZ=America/Mexico_City`: siempre da el mismo
  resultado (`2026-11-14T01:11:00Z` → `19:11` del `13/11/2026`, medianoche,
  cambio de día, rango del día, diagnóstico y marca de desfase).
  Esto es posible porque `vitest.config.mjs` **no** sustituye `process.env.TZ`
  (Vite sí lo fija a `UTC` en su `define`).
- `npm run test:a11y`, con el servidor de desarrollo en marcha, recorre 360,
  412, 800, 1280 y 1920 px en claro y oscuro: hora `19:11`, sin desbordamiento,
  sin solapes entre la hora y las insignias/botones, y axe sin violaciones.
  Guarda capturas antes/después en `screenshots/` (ignorada por git).
