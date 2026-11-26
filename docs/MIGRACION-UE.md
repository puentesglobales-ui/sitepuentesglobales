# Migración de Supabase a la Unión Europea

**Estado:** pendiente. **Motivo:** el negocio es Europa y los datos de los candidatos
están en `us-west-2`. Es a la vez un requisito de GDPR y un argumento de venta.

**Regla: se migra ANTES de escribir código nuevo.** Cada tarea que se termine primero
deja tablas y migraciones que después hay que mover también.

---

## 1. Qué hay que mover (inventario real, del repo)

**10 migraciones · 21 tablas · 1 vista · 19 políticas RLS**

| Migración | Tablas | Vista | Policies |
|---|---|---|---|
| `20260930_pg_candidatos.sql` | `pg_candidatos`, `pg_resultados_test` | | 5 |
| `20261002_pg_uso_planes.sql` | `pg_planes`, `pg_uso` | | 3 |
| `20261003_pg_consentimientos.sql` | `pg_consentimientos`, `pg_auditoria` | `pg_candidatos_ia` | 2 |
| `20261004_marca_blanca.sql` | `pg_organizaciones`, `pg_plataforma`, `pg_ventas`, `pg_org_miembros`, `pg_productos`, `pg_org_precios`, `pg_combos`, `pg_combo_items`, `pg_org_pagos` | | 0 |
| `20261005_pagos.sql` | `pg_accesos` | | 2 |
| `20261006_perfiles.sql` | `pg_perfiles` | | 3 |
| `20261007_etiquetado.sql` | `pg_etiquetado` | | 1 |
| `20261008_practica_ia.sql` | `pg_sesiones_ia` | | 1 |
| `20261009_evaluaciones.sql` | `pg_evaluaciones` | | 1 |
| `20261010_intentos_test.sql` | `pg_intentos_test` | | 1 |

**No hay Storage que migrar** (los CVs se guardan como datos, no como archivos) ni
funciones propias. Eso hace la migración mucho más barata de lo que parece.

---

## 2. Antes de empezar

- [ ] **Ventana de mantenimiento** anunciada. Con pocos usuarios, 30 minutos alcanzan.
- [ ] **Copia de seguridad lógica** del proyecto actual (`pg_dump` completo), guardada
      fuera de Supabase.
- [ ] Contar usuarios de Auth: `SELECT count(*) FROM auth.users;`
- [ ] **No rotar** `SUPABASE_SECRET_KEY` todavía: se hace al final.

---

## 3. Crear el proyecto nuevo

Supabase no permite cambiar la región de un proyecto: hay que crear uno.

1. Supabase → **New project** → región **`eu-central-1` (Frankfurt)**.
   Irlanda (`eu-west-1`) también sirve; Frankfurt es más cercano a Europa continental.
2. Anotar: `URL`, `anon/publishable key`, `service_role/secret key`, y la **región**.
3. **Auth → Providers**: configurar igual que el proyecto viejo (Google, si se usa).
4. **Auth → URL Configuration**: Site URL y Redirect URLs del dominio real.

---

## 4. Aplicar el esquema (en orden)

Las 10 migraciones se aplican **en orden de nombre**, con el SQL Editor o con `psql`:

```bash
for f in supabase/migrations/*.sql; do
  echo "== $f"
  psql "$DATABASE_URL_EU" -v ON_ERROR_STOP=1 -f "$f" || break
done
```

**`ON_ERROR_STOP=1` es obligatorio:** sin eso, `psql` sigue después de un error y queda
un esquema a medias que parece completo.

**Verificar al final** con `supabase/verificar-migracion.sql` (§7).

---

## 5. Migrar los datos

**Orden importa por las claves foráneas.** Candidatos → consentimientos → uso y planes →
perfiles → marca blanca → ventas → accesos → etiquetado → sesiones IA → evaluaciones →
intentos.

```bash
# por tabla, con columnas explícitas y sin triggers
psql "$DATABASE_URL_US" -c "\copy (SELECT * FROM public.pg_candidatos) TO 'pg_candidatos.csv' CSV HEADER"
psql "$DATABASE_URL_EU" -c "\copy public.pg_candidatos FROM 'pg_candidatos.csv' CSV HEADER"
```

**Tres advertencias:**

- **`\copy` y no `COPY`**: `COPY` lee el archivo desde el servidor de la base, que no es
  tu máquina.
- **Las secuencias no se copian.** Después de cargar, hay que reposicionarlas:
  ```sql
  SELECT setval(pg_get_serial_sequence('public.pg_candidatos','id'), COALESCE(max(id),1)) FROM public.pg_candidatos;
  ```
  Sin esto, el primer `INSERT` choca con una clave duplicada.
- **La vista `pg_candidatos_ia`** se recrea con la migración; no se copia.

---

## 6. Migrar los usuarios de Auth — la parte delicada

**Si los `user_id` cambian, se pierden todos los vínculos** con `pg_candidatos`,
`pg_perfiles`, `pg_consentimientos` y el resto. Los IDs tienen que ser **los mismos**.

### Opción A — copiar el esquema `auth` (rápido, con riesgo)

```bash
pg_dump "$DATABASE_URL_US" --schema=auth --no-owner --no-privileges -f auth.sql
psql "$DATABASE_URL_EU" -v ON_ERROR_STOP=1 -f auth.sql
```

**Funciona solo si las dos instancias tienen la misma versión de GoTrue.** Si el proyecto
nuevo es más nuevo, el esquema puede no coincidir y Auth deja de funcionar. **Probalo
primero en un proyecto de prueba descartable**, no en el definitivo.

### Opción B — recrear por Admin API (más seguro, molesta a los usuarios)

1. Exportar `id`, `email`, `created_at` de `auth.users`.
2. Crear cada usuario con la Admin API **conservando el `id`**:
   ```bash
   curl -X POST "$EU_URL/auth/v1/admin/users" \
     -H "apikey: $EU_SERVICE_KEY" -H "Authorization: Bearer $EU_SERVICE_KEY" \
     -H "Content-Type: application/json" \
     -d '{"id":"<uuid-viejo>","email":"...","email_confirm":true}'
   ```
3. Los usuarios tienen que **restablecer su contraseña** (no se puede migrar el hash).

**Con pocos usuarios, esta es la opción correcta.** Con miles, la A.

> **Decisión registrada:** si el proyecto todavía no tiene usuarios reales, **no hay nada
> que migrar en Auth** — se crea el proyecto nuevo y listo. Verificar el `count` antes
> de elegir, no después.

---

## 7. Verificación

Correr `supabase/verificar-migracion.sql` en **los dos** proyectos y comparar:

| Qué | Viejo | Nuevo | Debe coincidir |
|---|---|---|---|
| tablas `pg_*` | 21 | 21 | sí |
| políticas RLS | 19 | 19 | sí |
| RLS habilitado en las 21 | sí | sí | sí |
| vista `pg_candidatos_ia` | 1 | 1 | sí |
| usuarios de Auth | N | N | sí |
| filas por tabla | — | — | sí |

**Y después, con la app apuntando al nuevo:**

- [ ] `npm test` → 140 pass
- [ ] Alta de usuario nueva
- [ ] Login de un usuario existente
- [ ] Un test completo y que quede guardado
- [ ] Crear un CV
- [ ] Ver el panel de admin
- [ ] Un pago de prueba (si hay claves de test)

---

## 8. Corte y vuelta atrás

1. Cambiar en Render: `SUPABASE_URL` y `SUPABASE_SECRET_KEY`.
2. Confirmar que `public/auth-gate.js` toma la URL y la clave **publishable** del nuevo
   proyecto (¿están en el HTML o vienen de una variable? verificarlo antes del corte).
3. **Render redeploya solo.**
4. Dejar el proyecto viejo **en solo lectura una semana**, sin borrarlo.
5. Si algo falla: revertir las dos variables y volver. **Por eso no se borra.**

---

## 9. Qué queda pendiente después de esto

- **Repuntar la política de privacidad** a la región nueva (hoy dice EE. UU.).
- **Contratos de encargado de tratamiento** con Supabase, Render, Resend, Alex IO y los
  medios de pago — eso es del abogado, no del código.
- **`render.yaml`**: dice `name: puentes-globales-app` y el servicio real es
  `sitepuentesglobales`. Render no lo usa, pero confunde. Alinearlo o borrarlo.
