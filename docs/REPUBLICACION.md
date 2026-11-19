# Repubicación: versión visible, propagación y procedimiento

> **Estado:** la app publicada (`https://asistenciabecarioshepa.web.app`) **no**
> tiene las correcciones de este repositorio. Este documento es el **plan** para
> volver a publicar **solo Hosting**; nada de aquí se ha ejecutado.
>
> **Reglas que se mantienen:** no se toca `firestore.rules`,
> `integrity.manifest.json`, `firebase.json` (ni la CSP ni la
> Permissions-Policy) ni `firestore.indexes.json`; no se despliega nada desde
> aquí; el guard exige `--confirmo-despliegue-a-produccion` y `--project`.

---

## 1. Versión visible en el dispositivo

### 1.1 Qué se muestra

`1.0.1 · a1b2c3d · 2026-11-18` (versión · commit corto · fecha del build), sin
datos personales. Lo calcula `js/utils/version.js` (ya escrito y con 8 pruebas
en verde):

- **versión** de `package.json` (la inyecta `scripts/build.mjs` en
  `VITE_APP_VERSION`; hoy pone `1.0.0 (prod)`);
- **commit corto**: `GITHUB_SHA` (lo inyecta Firebase Hosting en las GitHub
  Actions) y, si no existe, el SHA local que se pase al build;
- **fecha**: `new Date()` en el momento del build, en ISO 8601.

### 1.2 Dónde se verá

| Pantalla | Ubicación propuesta | Archivos |
|---|---|---|
| Kiosco | en el pie, junto a «Administración», muy discreta (texto pequeño) | `index.html` (`.kiosco-footer__nav`), `js/views/kiosco.js`, `css/views.css` |
| Diagnóstico del admin | una fila más en «Zona horaria y relojes» (tarjeta `#timezone-diagnostics`) | `js/views/admin.js` (`renderTimezoneDiagnostics`), `index.html` |

**No** hace falta tocar `firebase.json` para esto: la portada se sirve con
`Cache-Control: max-age=3600`, así que la versión se pinta **por JavaScript**
desde el bundle con hash y siempre corresponde al código que se ejecuta.

### 1.3 Cómo llega el commit al build

`scripts/build.mjs` calculará en la fase 2:

```text
VITE_APP_VERSION   = 1.0.1 · a1b2c3d · 2026-11-18
VITE_APP_BUILD     = <ISO del momento del build>
VITE_APP_COMMIT    = process.env.GITHUB_SHA (Actions) ?? git rev-parse --short HEAD
```

`package.json` sube a **1.0.1**. La comparación de §2.3 usa solo `1.0.1`.

### 1.4 Publicar la versión en el sitio (recomendado)

Para que un dispositivo sepa si **es más antiguo que lo publicado**, el build
puede generar además `dist/version.json`:

```json
{ "version": "1.0.1", "commit": "a1b2c3d", "builtAt": "2026-11-18T07:30:00Z" }
```

Es un archivo **de `dist/`** (no una regla ni una cabecera) y el guard ya
verifica `dist/` desde cero. Si no se generara, el aviso de §2.3 no aparece:
`esVersionAntigua()` devuelve `null` cuando faltan datos.

---

## 2. Propagación a dispositivos con la versión vieja instalada

### 2.1 Cómo se actualiza hoy una PWA con `registerType: "prompt"`

Configuración actual: `vite.config.js` (`registerType: 'prompt'`,
`skipWaiting: false`, `clientsClaim: false`) y `js/pwa/register-sw.js`.

1. El service worker nuevo se **descarga e instala** en segundo plano, pero se
   queda **esperando** y **no** toma el control.
2. El navegador avisa `onNeedRefresh` → la app muestra **«Hay una nueva
   versión disponible (…).»** con el botón **«Actualizar»**
   (`index.html:56-59`, `js/views/kiosco.js:925-942`).
3. Al pulsar «Actualizar» (`data-action="new-version"` → `applyUpdate()`):
   `skipWaiting` y **una sola recarga** con la versión nueva.
4. En el kiosco, `applyUpdate()` **no** se aplica con un registro en curso:
   `canApplyUpdate()` (`js/views/kiosco.js:919-922`) exige estar en la pantalla
   de acciones (sin persona, sin código y sin cámara). Si no, avisa *«Hay un
   registro en curso. La actualización se aplicará al terminar.»* y
   `retryPendingUpdate()` (`register-sw.js:60-64`) lo reintenta. **Nunca se
   recarga a mitad de un registro.**

### 2.2 Qué pasa con quien NUNCA pulsa «Actualizar»

- Sigue usando la **versión vieja**; el service worker nuevo **espera
  indefinidamente**.
- El aviso se muestra en cada arranque (`initKiosco` → `showUpdateBanner`),
  pero **no** fuerza nada.
- En una PWA instalada en Android, cerrar la app **no** garantiza actualizar:
  el WebAPK activa el service worker nuevo cuando **todas** las ventanas se
  cierran y se vuelve a abrir, o al pulsar el botón.
- Un teléfono semanas sin actualizar sigue escribiendo con la versión vieja
  (riesgos en §2.4).

### 2.3 Aviso de «versión antigua» cada 24 h (propuesto, seguro)

**Objetivo:** aviso **persistente** en el kiosco cuando su versión sea más
antigua que la publicada, **sin** forzar la recarga jamás durante un registro.

1. El build publica `version.json` (§1.4).
2. Una vez cada **24 h** (`localStorage`: `hepa.lastVersionCheck`) se hace
   `fetch('version.json', { cache: 'no-store' })`.
3. Se compara con `esVersionAntigua(APP_VERSION, publicado.version)` (ya
   probado; devuelve `null` si faltan datos y no pinta nada).
4. Si es verdadero, aviso **no bloqueante** en el kiosco:
   *«Esta tablet usa una versión anterior (1.0.0). Pulsa «Actualizar» cuando no
   haya nadie registrando.»* + **«Actualizar»** (el botón de §2.1).
5. El botón **solo** actúa si `canApplyUpdate()` es verdadero; si no, avisa y
   reintenta al terminar.
6. Propagación entre la pestaña y la PWA del **mismo origen** con
   `BroadcastChannel('hepa-version')` (canal ya declarado como
   `VERSION_CHANNEL` en `js/pwa/singleTab.js`): ambas se enteran a la vez.

**Lo que no se hará:** recarga automática, `skipWaiting` al arrancar ni
comprobaciones más frecuentes que cada 24 h.

### 2.4 Riesgos de versiones distintas escribiendo en la misma base

| Riesgo | Por qué | Mitigación |
|---|---|---|
| **Esquema de datos** | `firestore.rules` exige los campos actuales (`personId`, `action`, `origin`, `ts`, `clientTs`, `dayKey`, `deviceId`, `syncStatus`). La versión **publicada** ya escribe ese modelo: la republicación **no añade ni quita campos**. | Confirmar que no hay cambios de modelo entre lo publicado y lo nuevo (hoy no los hay). |
| **Reglas distintas** | Este plan publica **solo Hosting**: las reglas quedan como están. | No tocar reglas; `npm run test:rules` sigue en verde. |
| **Escrituras duplicadas** | Cada dispositivo tiene su cola con ids propios; no hay duplicado entre dispositivos. | El anti-duplicado (`personId|action`) ya vive en `hepa.counters`. |
| **Hora errónea** | Un dispositivo con el reloj atrasado guarda `clientTs` incorrecto (incidente del 13/11). | Ver §4 (anulación con motivo): nunca se edita ni se borra. |
| **Campos nuevos desconocidos** | Firestore ignora los campos que una versión vieja no conoce. | Ninguno nuevo en esta republicación. |

---

## 3. Procedimiento de publicación (SOLO Hosting, con el guard)

1. **Horario**: antes del turno o en un receso, **sin personal registrando**.
   Duración estimada: 15–20 min.
2. **Antes de la ventana**:
   ```bash
   npm run lint
   npm test
   npm run test:rules
   npm run integrity:check
   npm run verify:encoding
   ```
3. **Publicar con el guard** (reconstruye, verifica y despliega):
   ```bash
   npm run deploy:hosting -- --confirmo-despliegue-a-produccion
   ```
   El guard (`scripts/guard-deploy.mjs`) hace, en este orden:
   - exige la bandera; **sin ella aborta** (líneas 337-350);
   - reconstruye `dist/` **desde cero** con `VITE_USE_EMULATORS=false`
     (354-365);
   - verifica el artefacto (367-375): **cero** `.map`, **cero** señales de
     emulador (`demo-hepa`, `127.0.0.1:9099`, `127.0.0.1:8080`), sin
     `sourceMappingURL`, sin `(debug)` y con el `projectId` de producción;
   - exige `--project asistenciabecarioshepa` explícito y rechaza
     `--force`/`--non-interactive`;
   - comprueba `.firebaserc` **sin alias `default`** y la integridad de
     `firebase.json`, `firestore.rules` y `firestore.indexes.json`.
4. **Prueba crítica previa** (en local, con emulador): `npm run test:panel`
   y, si hubo cambios de cámara, `node tools/test-camara-movil.mjs`.
5. **Confirmar en la CLI**. Si apareciera una pregunta sobre **índices**, la
   respuesta es **NO** (aunque `deploy:hosting` no toca Firestore).
6. **Después** (solo lectura):
   ```bash
   node tools/verificar-cabeceras.mjs https://asistenciabecarioshepa.web.app/
   ```
   Debe seguir en verde (hoy solo difiere HSTS, ver `docs/CAMARA-MOVIL.md` §5).

### 3.1 Lista de humo DESPUÉS de publicar (en producción)

Con un **teléfono Android** y una **PC**, en este orden:

- [ ] Abrir `https://asistenciabecarioshepa.web.app/?source=pwa` y comprobar
      que carga el kiosco.
- [ ] **Versión visible** en el pie del kiosco y en **Administración →
      Registros → Zona horaria y relojes**: debe decir la versión nueva
      (`1.0.1 · …`) y coincidir en teléfono y PC.
- [ ] En el teléfono, **las 4 acciones** con cámara: Entrada, A Comer,
      Regreso y Salida abren la cámara y leen un QR real.
- [ ] **«Probar cámara»** en la pantalla de diagnóstico: resultado y
      `error.name` (o éxito).
- [ ] Conceder/denegar el permiso en Chrome y repetir una acción: el mensaje
      debe ser **específico** (no el genérico) y ofrecer **Reintentar**,
      **Probar cámara** y **Teclear mi código**.
- [ ] **«Detalles técnicos»**: se despliega y se copia; **sin** nombres,
      códigos, correos ni rutas.
- [ ] Pestaña **«Registros»** (`onPermitsTabChange`): abre sin `ReferenceError`
      en la consola.
- [ ] Botón **«Sincronizar»**: completa sin errores y no pierde ni duplica
      registros.
- [ ] **Cada botón de cerrar**: modal de persona, de registro, de QR, de
      anulación, de confirmación y detalle de asistencia; con **clic** y con
      **Esc**; el fondo vuelve a responder.
- [ ] Consola de Chrome (`chrome://inspect` o la consola de PC): **sin errores
      propios** (`ReferenceError`, `Fe.unsubscribe`, `Listen/channel 400`).
      Un 400 **aislado** de `Listen/channel` es esperable y no debe repetirse.
- [ ] Apagar la pantalla del teléfono con el kiosco abierto y volver: los 4
      checks siguen funcionando.

---

## 4. Registro del incidente de HORA: localizar y anular

> **Regla inamovible:** los registros **no se editan ni se borran** (las reglas
> bloquean `update` y `delete` en `attendance_logs`). Lo único permitido es
> **anular con motivo**, que deja constancia y conserva el original.

### 4.1 Cómo localizar los registros con hora equivocada

1. **Administración → Asistencias**: la lista está agrupada por día y muestra la
   hora en la columna derecha. Los registros con reloj desfasado llevan la
   insignia **«Reloj con desfase»** (`logPresentacion.js:143`; se calcula con
   `ts` del servidor y `clientTs` del dispositivo: `hasClockDrift`,
   `js/utils/diagnostics.js:51-55`).
2. **Administración → Registros → Zona horaria y relojes**: la lista
   «Registros nuevos con «Hora del dispositivo con desfase»» (`#diag-drifted`)
   los enumera.
3. **Tocar la fila** para abrir el detalle: muestra la fecha y hora completas
   con la zona del negocio y el estado.
4. Si el síntoma es *«17:11 en lugar de 19:11»*: el `ts` del servidor es el
   correcto y lo que quedó desplazado es el `clientTs` (reloj del teléfono
   atrasado 2 h: `docs/ZONA-HORARIA.md`).

### 4.2 Cómo anular con motivo

1. Tocar la fila del registro → detalle.
2. Pulsar **«Anular con motivo»** (solo administrador y si no está anulado).
3. Escribir un motivo **mínimo de 5 caracteres**; para los datos de prueba, por
   ejemplo:
   - `Prueba de funcionamiento: hora del teléfono atrasada 2 h`
   - `Registro de prueba en producción (cámara)`
4. Confirmar. El registro queda marcado como **anulado** y el motivo aparece en
   el detalle y en la exportación; **no** desaparece del historial.

Los **datos de prueba** hechos en producción se anulan **siempre** con un
motivo que empiece por «Prueba de…», para poder identificarlos al revisar.

### 4.3 Lo que hay que comunicar a la persona

Si el check afecta su asistencia, el administrador corrige el registro con una
anulación motivada y, si hace falta, registra el correcto desde el kiosco o lo
documenta aparte. **No** se cambian reglas ni se modifica el documento
original.

---

## 5. Versión PUBLICADA frente a versión LOCAL

| Elemento | Publicado hoy (`index-CeYT4_Rc.js`) | Local (este repositorio) |
|---|---|---|
| `subscribeLeaves` | `ReferenceError` al abrir «Registros» | corregido: `repo.subscribeLeaves` (`js/main.js:236`) |
| Cierres de modales | no cierran (subárbol inerte) | `js/ui/modals.js` con hermanos + delegación en `document` |
| ESLint | no existía | `eslint.config.mjs` + `lint` en `test`, `build:prod` y `deploy:*` |
| Versión visible | no existe | módulo `js/utils/version.js` listo; falta pintarla |
| Diagnóstico de cámara | solo toast genérico | módulos listos; falta la UI |
| Cronología | `last-modified` del 13/11 | cambios sin commitear |

## 6. Pendiente antes de publicar (fase 2)

1. Pintar la versión en el kiosco y en el diagnóstico (y `version.json`).
2. Aviso de versión antigua cada 24 h + `BroadcastChannel`.
3. UI de cámara: mensajes por causa, «Reintentar», «Probar cámara»,
   «Detalles técnicos» y reapertura tras segundo plano.
4. Ejecutar `tools/test-camara-movil.mjs` (hoy en **2/10**) y dejarlo en 10/10.
5. Dejar en verde `test:smoke`/`test:e2e` (hoy **124/128**, por límites de
   tiempo de la prueba) y poner `playwright` en `devDependencies`.
6. Commits por tema y, si se quiere, generar `version.json` en el build.
