# Respaldo de reglas (para reversión)

Esta carpeta guarda una copia de las reglas de Firestore **antes** de la ventana
de cambio. Es la vía de reversión si algo falla tras el despliegue.

## Qué hacer antes de la ventana de cambio

1. Abre **Firebase Console → Firestore Database → pestaña «Reglas»**.
2. Selecciona **todo** el texto del editor y cópialo (Ctrl+C).
3. Crea un archivo en esta carpeta con este nombre:

   ```
   REGLAS-ANTERIORES-AAAA-MM-DD.rules
   ```

   (por ejemplo `REGLAS-ANTERIORES-2026-11-15.rules`)

4. Pega el contenido y guarda. No es información sensible: se puede subir al
   repositorio.

## Cómo revertir con ese archivo

```bash
# 1) Guardar una copia de las reglas actuales (las nuevas) por si acaso
cp firestore.rules rules-backup/REGLAS-NUEVAS-$(date +%F).rules

# 2) Poner el respaldo como reglas activas
cp rules-backup/REGLAS-ANTERIORES-AAAA-MM-DD.rules firestore.rules

# 3) Publicar solo las reglas
firebase deploy --only firestore:rules --project asistenciabecarioshepa

# 4) Volver al hosting anterior
firebase hosting:rollback --project asistenciabecarioshepa
```

> Recuerda: mientras el proveedor **anónimo** siga activo en Authentication, la
> app anterior vuelve a funcionar inmediatamente después de la reversión.

## Nota

Si no puedes acceder a la consola, las reglas vigentes también se pueden leer
con `npm run verify:prod` (comparación) o desde la API de administración de
Firebase. En el peor caso, la app anterior solo necesita permiso de lectura y
escritura anónimo en sus rutas antiguas.
