# Prueba en una tablet real (sin tocar producción)

Este procedimiento sirve para probar el build completo en la tablet física
(Android con Chrome) **contra los emuladores locales**, sin ningún contacto con
la base de datos de producción.

La clave: para que la cámara, el service worker y la instalación de la PWA
funcionen, la página debe estar en un **contexto seguro**. `localhost` lo es
aunque no haya HTTPS. Por eso la tablet accede a `http://localhost:4173` y el
tráfico se reenvía por USB hasta el PC.

---

## 1. Preparar el PC

### 1.1 Requisitos

- Node.js 20+ y `npm install` hecho.
- Java 11+ (para el emulador de Firestore).
- Chrome de escritorio actualizado.
- Cable USB de datos (no solo de carga).

### 1.2 Un solo comando (recomendado)

```bash
npm run tablet:full
```

Ese comando hace **todo** en orden: arranca los emuladores, espera a que estén
listos, crea las cuentas de prueba con sus roles, siembra los datos ficticios,
construye el build con emuladores y sirve la app en `http://localhost:4173`
(solo localhost). Al pulsar `Ctrl+C` se apaga todo.

### 1.3 Paso a paso (si prefieres controlar cada parte)

**Terminal 1:**

```bash
npm run emu
```

Espera a ver `All emulators ready!`. Los puertos son:

| Servicio | Puerto |
|---|---|
| Firestore | **8080** |
| Auth | **9099** |
| Interfaz de emuladores | 4000 |
| Preview de la app | **4173** |

**Terminal 2** — sembrar datos:

```bash
npm run seed:users     # cuentas de prueba con sus claims
npm run seed           # 10 personas, permisos e incapacidades
```

**Terminal 3** — servir el build con emuladores:

```bash
npm run tablet
```

Este comando hace `npm run build:emu` y arranca `vite preview` en
**`http://localhost:4173`**, escuchando **solo en localhost** (a propósito: nadie
de la red local puede entrar; el único acceso es por USB).

## 2. Conectar la tablet

### 2.1 Activar la depuración por USB

1. En la tablet: **Ajustes → Información del teléfono/tablet**.
2. Pulsa **7 veces** «Número de compilación» → se activa el *modo desarrollador*.
3. **Ajustes → Sistema → Opciones de desarrollador → Depuración USB** → activar.
4. Conecta la tablet al PC. Aparece «¿Permitir depuración USB?» → **Permitir**
   (marca «Siempre permitir desde este equipo»).

### 2.2 Reenviar los puertos

**Opción A — `chrome://inspect` (recomendada)**

1. En el PC, abre Chrome y ve a `chrome://inspect/#devices`.
2. Debe aparecer la tablet. Si no aparece, revisa el cable y que la depuración
   USB esté activa.
3. Pulsa **Port forwarding…** y añade tres reglas:

   | Puerto del dispositivo | Destino |
   |---|---|
   | `4173` | `localhost:4173` |
   | `9099` | `localhost:9099` |
   | `8080` | `localhost:8080` |

4. Marca «Enable port forwarding» y acepta.

**Opción B — `adb` (alternativa por consola)**

```bash
adb devices                                    # comprobar que la tablet aparece
adb reverse tcp:4173 tcp:4173
adb reverse tcp:9099 tcp:9099
adb reverse tcp:8080 tcp:8080
```

> Con `adb reverse`, en la tablet sigue siendo `localhost`, pero el reenvío lo
> gestiona adb en lugar de Chrome. Si reconectas el cable, repite los comandos.

### 2.3 Abrir la app en la tablet

Abre Chrome en la tablet y ve a:

```
http://localhost:4173
```


## 3. Checklist de pruebas en la tablet

Marca cada punto. Si algo falla, anota el paso y el mensaje exacto.

### 3.1 Configuración del dispositivo

- [ ] Pulsa **Administración** → aparece el formulario de configuración.
- [ ] Inicia sesión con `kiosco1@hepa.local` / `KioscoDemo123!`.
- [ ] El aviso «Dispositivo sin configurar» desaparece.
- [ ] En el panel, la pestaña **Personal** muestra las 10 personas.
- [ ] Cierra sesión de administrador (el kiosco conserva su sesión).

### 3.2 Registro por QR

- [ ] Elige **Entrada** y permite la cámara cuando lo pida Chrome.
- [ ] Apunta la cámara al QR de `HEPA-101` (genéralo en el panel o muéstralo
      desde otro teléfono).
- [ ] Aparece la confirmación con nombre, iniciales y la acción elegida.
- [ ] Confirma: se registra y vuelve al inicio **sin recargar** la página.
- [ ] Repite con `HEPA-102`, **A Comer**, **Regreso** y **Salida**.
- [ ] Intenta un segundo registro idéntico en menos de 60 s → anti-duplicado.

### 3.3 Registro manual por código

- [ ] Elige **Salida** → pulsa **Teclear mi código**.
- [ ] El teclado táctil aparece y las teclas son cómodas (≥ 64 px en tablet).
- [ ] Escribe `HEPA-101`: el código se muestra **enmascarado**.
- [ ] El botón de ver/ocultar funciona; el de borrar también.
- [ ] Confirma: registro correcto con sonido y vibración (si la soporta).
- [ ] Escribe `HEPA-999` → «Ese código no existe».
- [ ] Escribe `HEPA-110` → «Esta persona está inactiva».
- [ ] Deja la pantalla 15 s sin tocar → se limpia y vuelve al inicio.
- [ ] 5 intentos fallidos → bloqueo temporal con cuenta regresiva visible.
- [ ] Recarga con F5 → **el bloqueo continúa** (no se reinicia).

### 3.4 Sin conexión y sincronización

- [ ] Activa el **modo avión** en la tablet.
- [ ] La barra de estado indica **«Sin conexión»**.
- [ ] Registra 5 checks por código (los códigos del índice local funcionan).
- [ ] Cada uno confirma con el aviso «Registrado sin conexión».
- [ ] La barra muestra los pendientes de sincronizar.
- [ ] Desactiva el modo avión → los pendientes se envían solos.
- [ ] En el panel aparecen **exactamente 5** registros nuevos (sin duplicados).
- [ ] Cierra Chrome del todo, vuelve a abrirlo sin red y comprueba que la app
      **abre igual** y permite registrar.

### 3.5 Instalación y modo kiosco

- [ ] Chrome ofrece **«Instalar aplicación»** (o aparece el botón en la app).
- [ ] Instálala: se abre sin barra de direcciones.
- [ ] El botón **Pantalla completa** funciona y **no** se activa solo.
- [ ] La pantalla **no se apaga** con la app abierta (Wake Lock): déjala 5 min.
- [ ] Bloquea y desbloquea la tablet: la app sigue despierta.

### 3.6 Cámara

- [ ] Con permiso concedido, el visor muestra imagen sin deformarse.
- [ ] En el selector de cámara, elige la **frontal**; se recuerda tras recargar.
- [ ] Deniega el permiso de cámara y recarga: mensaje claro con instrucciones.
- [ ] Con la cámara denegada, el **registro manual sigue funcionando**.

### 3.7 Rotación

- [ ] Vertical: los 4 checks caben y son pulsables con una mano.
- [ ] Horizontal: se adapta y **no hay scroll horizontal**.
- [ ] El teclado táctil cabe en horizontal con la barra de estado visible.
- [ ] Los modales (permisos, QR) se ven completos y con scroll interno.

### 3.8 Actualización del service worker

- [ ] En el PC, modifica algo visible (por ejemplo un texto en `index.html`).
- [ ] Ejecuta `npm run tablet` otra vez (genera un build nuevo).
- [ ] En la tablet, recarga: aparece el aviso **«Hay una nueva versión»**.
- [ ] Estando a mitad de un registro, el aviso **no recarga** la página.
- [ ] Pulsa **Actualizar**: la app se actualiza y muestra el cambio.

## 4. Al terminar

```bash
# Detener los emuladores: Ctrl+C en la terminal 1
# Quitar el reenvío de puertos (si usaste adb)
adb reverse --remove-all
```

Para dejar la tablet limpia: **Chrome → Ajustes → Privacidad → Borrar datos de
navegación** (o desinstala la PWA).

> ⚠️ Este procedimiento **nunca** apunta a producción: el build con emuladores
> tiene su propio `projectId` (`demo-hepa`) y la app rechaza arrancar con otro.

Debe verse el kiosco con el aviso **«Dispositivo sin configurar»**.
