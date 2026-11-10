# Cobertura de reglas (ruleCoverage) — demo-hepa

Generado por `tests/auditoria/lib/cobertura.mjs` contra el emulador de Firestore
(el emulador expone `GET /emulator/v1/projects/<proyecto>:ruleCoverage`).

## Cómo leerlo

El emulador **evalúa las reglas al cargarlas** (arranque en frío), así que la
sesión parte con 201 nodos. Para saber qué ramas añaden las pruebas de esta
auditoría, arranca el emulador, ejecuta `npm run audit:rules` y genera el
informe **antes** de ejecutar la suite.

## Estado actual

- Sentencias `allow` en `firestore.rules`: 25.
- Ramas **sin ejercitar** antes de la auditoría: las cuatro denegaciones
  explícitas (`allow update, delete: if false` de `attendance_logs`,
  `attendance_corrections` y `audit_log`, y el comodín final
  `match /{document=**}`).
- Las pruebas `A-012` de `tests/auditoria/areas1-reglas.test.js` cierran esas
  cuatro ramas.

## Restricción conocida

La API `ruleCoverage` del emulador (v1.22.0) **no se puede reiniciar** desde
fuera: no existe un `POST`/`DELETE` en el emulador para vaciar el reporte (se
probó `DELETE`, `POST` y `PUT`: 404). Además, el emulador de Firestore se
arranca con argumentos distintos según quién lo invoque (`firebase
emulators:exec` usa `--rules`, la librería `rules-unit-testing` vuelve a cargar
las reglas por la API): en este equipo, cuando la suite carga las reglas, el
contador de cobertura vuelve a 201. Por eso el informe se genera en cada
ejecución con el comando `npm run audit:coverage` y el número de nodos debe
leerse como "nodos evaluados en la sesión", no como cobertura acumulada.

## Ramas propuestas para cerrar (ya cubiertas por A-012)

| Línea | Sentencia | Prueba que la ejerce |
|---|---|---|
| 200 | `allow update, delete: if false;` (attendance_logs) | `A-012 · attendance_logs: update y delete denegados` |
| 220 | `allow update, delete: if false;` (attendance_corrections) | `A-012 · attendance_corrections: update y delete denegados` |
| 247 | `allow update, delete: if false;` (audit_log) | `A-012 · audit_log: update y delete denegados` |
| 268 | `allow read, write: if false;` (comodín) | `A-012 · comodín final denegado` |
