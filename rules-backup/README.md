# Respaldo de reglas y estado REAL de producción

## Lo que hay hoy en producción (dato de la consola, 8-nov-2026 21:49)

Las reglas de Firestore **ya están publicadas** y son **las estrictas**
(encabezado «REGLAS DE PRODUCCIÓN — Sistema de Control de Asistencia HEPA»).
Se publicaron por accidente con `firebase deploy --only firestore` **sin
`--project`**: `.firebaserc` tenía el alias `default` y la CLI apuntó a
producción. El análisis completo está en
[`docs/AUDITORIA-CORRECCIONES.md`](../docs/AUDITORIA-CORRECCIONES.md) → «Hallazgo
de consola».

Consecuencias que cambian este documento:

- **No existen «reglas anteriores permisivas» a las que volver.** Las versiones
  del historial de la consola (21:46 y 21:49) son **versiones estrictas**.
- **Revertir NUNCA significa reabrir la base ni reponer las reglas del
  prototipo.** Si algo falla: se corrige hacia adelante o se vuelve a la última
  versión **estricta** conocida del historial.
- El hosting nuevo **no está publicado** (`Site Not Found`): la ventana pendiente
  es la de publicar hosting, reglas actualizadas (tras el Bloque 5) e índices.

## 1. Guardar la versión PUBLICADA (lo que hay que hacer una vez)

1. **Firebase Console → Firestore Database → pestaña «Reglas»**.
2. Botón **«Historial»** (arriba a la derecha): localiza **la versión publicada**
   (la que lleva la fecha correcta).
3. Abre esa versión y copia **todo** el texto.
4. Pégalo en este archivo:

   ```
   rules-backup/PUBLICADAS-2026-11-08.rules
   ```

No es información sensible: se puede subir al repositorio.

## 2. Comparar lo publicado con el repositorio

```bash
npm run rules:compare -- rules-backup/PUBLICADAS-2026-11-08.rules
# o el diff completo:
git --no-pager diff --no-index -- firestore.rules rules-backup/PUBLICADAS-2026-11-08.rules
```

- **Idénticas** → lo publicado es el `firestore.rules` del repositorio (commit
  `bcd1783`/`HEAD`): no falta ningún cambio de reglas del Bloque 0.
- **Distintas** → el script lista las líneas `allow` que solo están en uno de los
  dos archivos. **No se publica nada** hasta entender cada diferencia con el
  historial de la consola.

## 3. Revertir (solo hacia versiones ESTRICTAS)

| Situación | Qué hacer |
|---|---|
| Una regla nueva rechaza algo legítimo | **Corregir hacia adelante** y volver a publicar; mientras tanto se puede volver a la versión **estricta** que funcionaba (historial de la consola) |
| Alguien publicó por error algo **más permisivo** | Volver **de inmediato** a la última versión estricta (`rules-backup/PUBLICADAS-2026-11-08.rules`) |
| Hay que probar una regla dudosa | Emulador (`npm run test:rules`) o el Simulador de la consola; nunca probando en producción |

**Nunca** uses las reglas del prototipo ni ninguna versión con
`allow read, write: if true` como paso de reversión.

### Cómo volver a una versión del historial

**Vía principal — la consola (más rápida, no depende de la CLI):**

1. **Firestore Database → Reglas → Historial**.
2. Abre la versión **estricta** que quieres restaurar.
3. Botón **«Restaurar»** / copia el texto en el editor y pulsa **«Publicar»**.
4. Comprueba con el **Simulador** que sigue denegando al anónimo y a los roles
   desconocidos.

**Vía alternativa — CLI, publicando un archivo local:**

```bash
# 1) Copia de la versión estricta que funciona
cp rules-backup/PUBLICADAS-2026-11-08.rules firestore.rules

# 2) Publica SOLO las reglas, con el proyecto EXPLÍCITO
npm run deploy:firestore -- --confirmo-despliegue-a-produccion
#   (equivale a: firebase deploy --only firestore:rules --project asistenciabecarioshepa)

# 3) Devuelve el repositorio a su estado y registra lo ocurrido
git checkout -- firestore.rules
```

```powershell
# En PowerShell:
Copy-Item rules-backup\PUBLICADAS-2026-11-08.rules firestore.rules -Force
npm run deploy:firestore -- --confirmo-despliegue-a-produccion
git checkout -- firestore.rules
```

## 4. Reglas del despliegue (para que no se repita el accidente)

- `.firebaserc` **no tiene alias `default`**: un `firebase deploy` a secas
  **falla**; hay que pasar `--project` o usar los scripts.
- Usa `npm run deploy:prod` / `deploy:hosting` / `deploy:firestore`, que validan
  integridad, reconstruyen el artefacto y exigen
  `--confirmo-despliegue-a-produccion`.
- **Nunca `firebase deploy --force`** ni `--non-interactive`: el guard los
  rechaza porque podrían **borrar índices**.
- Si la CLI pregunta «Would you like to delete these indexes?» → **NO**.
