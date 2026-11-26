-- Verificación de la migración de Supabase a la UE.
--
-- Se corre en LOS DOS proyectos (viejo y nuevo) y los resultados tienen que ser
-- iguales, salvo los conteos de filas si hubo altas en el medio.
--
-- Solo lectura: no crea, no modifica ni borra nada.
-- Todas las consultas DEVUELVEN FILAS (no usan RAISE NOTICE: el SQL Editor de
-- Supabase no muestra notices, y un script que "no dice nada" parece que pasó).

-- ─────────────────────────────────────────────────────────────
-- 1. RESUMEN. Esperado: tablas = 21 · policies = 19 · rls_habilitado = 21 · vistas = 1
-- ─────────────────────────────────────────────────────────────
SELECT
    (SELECT count(*) FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE')          AS tablas,
    (SELECT count(*) FROM pg_policies WHERE schemaname = 'public')          AS policies,
    (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity)  AS rls_habilitado,
    (SELECT count(*) FROM information_schema.views
      WHERE table_schema = 'public')                                        AS vistas;

-- ─────────────────────────────────────────────────────────────
-- 2. TABLAS: RLS y cantidad de políticas por tabla
-- ─────────────────────────────────────────────────────────────
SELECT c.relname AS tabla,
       c.relrowsecurity AS rls,
       (SELECT count(*) FROM pg_policies p
         WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY c.relname;

-- ─────────────────────────────────────────────────────────────
-- 3. FILAS POR TABLA. Comparar tabla por tabla entre los dos proyectos:
--    una tabla con 0 filas donde el viejo tenía datos es una copia que falló.
-- ─────────────────────────────────────────────────────────────
SELECT table_name AS tabla,
       (xpath('/row/cnt/text()',
              query_to_xml(format('SELECT count(*) AS cnt FROM public.%I', table_name),
                           false, true, '')))[1]::text::bigint AS filas
FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
ORDER BY table_name;

-- ─────────────────────────────────────────────────────────────
-- 4. TABLAS CON RLS PERO SIN NINGUNA POLÍTICA.
--    Esperado: CERO filas. Si aparece una, esa tabla quedó cerrada para todos
--    (nadie puede leerla salvo service_role) y algo se rompió en la migración.
-- ─────────────────────────────────────────────────────────────
SELECT c.relname AS tabla_sin_politicas
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
  AND NOT EXISTS (
      SELECT 1 FROM pg_policies p
       WHERE p.schemaname = 'public' AND p.tablename = c.relname
  )
ORDER BY c.relname;

-- ─────────────────────────────────────────────────────────────
-- 5. TABLAS SIN RLS. Esperado: CERO filas.
--    Cualquier tabla acá es un hallazgo: queda expuesta a la clave publishable.
-- ─────────────────────────────────────────────────────────────
SELECT c.relname AS tabla_sin_rls
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity
ORDER BY c.relname;

-- ─────────────────────────────────────────────────────────────
-- 6. VISTAS. Tiene que estar pg_candidatos_ia.
-- ─────────────────────────────────────────────────────────────
SELECT table_name AS vista
FROM information_schema.views
WHERE table_schema = 'public'
ORDER BY table_name;

-- ─────────────────────────────────────────────────────────────
-- 7. USUARIOS DE AUTH. El count tiene que coincidir y los user_id NO pueden
--    cambiar: si cambian, se rompen todos los vínculos con las tablas pg_*.
-- ─────────────────────────────────────────────────────────────
SELECT count(*) AS usuarios,
       min(created_at) AS alta_mas_vieja,
       max(created_at) AS alta_mas_nueva
FROM auth.users;

-- 8. Secuencias por debajo del máximo id de su tabla → el próximo INSERT
--    choca con clave duplicada. Esperado: CERO filas.
--    (Cubre las tablas con id serial; si alguna usa otro tipo, no aparece.)
SELECT t.table_name AS tabla_con_secuencia_baja
FROM information_schema.tables t
WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
  AND to_regclass(format('public.%I_id_seq', t.table_name)) IS NOT NULL
  AND (SELECT last_value FROM pg_sequences
        WHERE schemaname = 'public'
          AND sequencename = format('%s_id_seq', t.table_name)) <
      (SELECT (xpath('/row/max/text()',
                     query_to_xml(format('SELECT COALESCE(max(id),0) AS max FROM public.%I', t.table_name),
                                  false, true, '')))[1]::text::bigint)
ORDER BY 1;

-- ─────────────────────────────────────────────────────────────
-- 9. UN USUARIO PUNTUAL: comparar el mismo email en los dos proyectos.
--    El id tiene que ser IDÉNTICO.
-- ─────────────────────────────────────────────────────────────
-- SELECT id, email, created_at, email_confirmed_at
-- FROM auth.users
-- WHERE email = 'usuario@ejemplo.com';
