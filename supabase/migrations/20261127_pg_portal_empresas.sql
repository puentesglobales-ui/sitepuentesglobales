-- 20261127_pg_portal_empresas.sql
--
-- Portal de empresas: publicar ofertas y ver candidatos.
--
-- ── La regla que define todo ────────────────────────────────────────────
-- Una empresa ve un candidato SOLO si esa persona dio permiso de compartir su
-- CV (`pg_consentimientos.tipo = 'compartir_cv'` con `aceptado = true`).
--
-- Ese permiso NO se filtra en JavaScript: se resuelve en la vista
-- `pg_candidatos_visibles`. Si el filtro viviera en el código de la ruta, un
-- cambio de endpoint o un `select('*')` de más dejaría los CVs de todos
-- expuestos. En SQL, el que no dio permiso no existe.
--
-- ── Por qué una tabla aparte y no `pg_ofertas` ──────────────────────────
-- Las ofertas de empresa tienen ciclo de vida propio (borrador → publicada →
-- cerrada), necesitan moderación y pertenecen a una organización. Meterlas en
-- el catálogo scrapeado mezclaría dos cosas con reglas distintas. Para que
-- aparezcan en la búsqueda, se unen por vista (ver §3).
--
-- Reusa lo que ya existe: la empresa es una fila de `pg_organizaciones` y sus
-- usuarios están en `pg_org_miembros`. No se inventa otro modelo de cuentas.

-- ─────────────────────────────────────────────────────────────
-- 1. Ofertas publicadas por empresas
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pg_ofertas_empresa (
    id              BIGSERIAL PRIMARY KEY,
    -- pg_organizaciones.id es UUID (gen_random_uuid), no BIGINT.
    org_id          UUID        NOT NULL REFERENCES public.pg_organizaciones(id) ON DELETE CASCADE,
    creada_por      UUID        REFERENCES auth.users(id) ON DELETE SET NULL,

    titulo          TEXT        NOT NULL CHECK (char_length(titulo) BETWEEN 3 AND 200),
    descripcion     TEXT        CHECK (char_length(descripcion) <= 8000),
    pais            TEXT        CHECK (pais IS NULL OR pais ~ '^[a-z]{2}$'),
    ciudad          TEXT,
    contrato_tiempo TEXT        CHECK (contrato_tiempo IN ('full_time','part_time','unknown')),
    contrato_tipo   TEXT        CHECK (contrato_tipo IN ('permanent','contract','temporary','unknown')),
    remoto          BOOLEAN     NOT NULL DEFAULT false,
    salario_min     NUMERIC(12,2),
    salario_max     NUMERIC(12,2),
    moneda          TEXT,
    idiomas         TEXT[]      NOT NULL DEFAULT '{}',
    url_externa     TEXT,
    email_contacto  TEXT,

    -- borrador: la está escribiendo · publicada: visible · cerrada: ya no
    -- pausada: la bajó la empresa · rechazada: la bajó el superadmin
    estado          TEXT        NOT NULL DEFAULT 'borrador'
                                CHECK (estado IN ('borrador','publicada','pausada','cerrada','rechazada')),

    publicada_at    TIMESTAMPTZ,
    cierra_at       TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pg_ofertas_empresa_publicadas_idx
    ON public.pg_ofertas_empresa (pais, publicada_at DESC)
    WHERE estado = 'publicada';

CREATE INDEX IF NOT EXISTS pg_ofertas_empresa_org_idx
    ON public.pg_ofertas_empresa (org_id, created_at DESC);

-- ─────────────────────────────────────────────────────────────
-- 2. Candidatos visibles para empresas
--
-- Se toma el ÚLTIMO consentimiento de `compartir_cv`, no cualquiera: si alguien
-- dio permiso y después lo retiró, la fila más reciente es `aceptado = false` y
-- deja de aparecer. Mirar "existe alguna fila con true" dejaría visible para
-- siempre a quien se arrepintió.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW public.pg_candidatos_visibles AS
SELECT
    p.user_id,
    p.puesto,
    p.paises,
    p.experiencia_puesto,
    p.situacion,
    p.experiencia,
    p.formacion,
    p.idiomas,
    p.habilidades,
    p.licencias,
    p.resumen,
    p.completado,
    p.updated_at,
    c.version  AS consentimiento_version,
    c.created_at AS consentimiento_at
FROM public.pg_perfiles p
JOIN LATERAL (
    SELECT aceptado, version, created_at
    FROM public.pg_consentimientos
    WHERE user_id = p.user_id AND tipo = 'compartir_cv'
    ORDER BY created_at DESC
    LIMIT 1
) c ON true
WHERE c.aceptado = true
  AND p.completado = true;

COMMENT ON VIEW public.pg_candidatos_visibles IS
    'Candidatos con permiso vigente de compartir_cv. El permiso se resuelve acá, no en el código: quien no dio permiso no existe para la empresa. Solo se consulta con service_role.';

-- ─────────────────────────────────────────────────────────────
-- 3. Vista unificada de ofertas para la búsqueda pública
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE VIEW public.pg_ofertas_publicas AS
SELECT
    o.id::text          AS id,
    o.fuente            AS fuente,
    o.titulo,
    o.empresa,
    o.ubicacion,
    o.pais,
    o.descripcion,
    o.url,
    o.salario_min,
    o.salario_max,
    o.moneda,
    o.contrato_tiempo,
    o.contrato_tipo,
    o.remoto,
    o.idiomas,
    o.visa_patrocinio,
    o.visa_confianza,
    o.publicado_at,
    'catalogo'::text    AS origen,
    -- La vista ya filtra activas; se expone la columna para que el mismo
    -- constructor de consultas sirva contra la tabla y contra la vista.
    true                AS activa
FROM public.pg_ofertas o
WHERE o.activa = true

UNION ALL

SELECT
    'empresa_' || e.id::text AS id,
    'empresa'::text     AS fuente,
    e.titulo,
    org.nombre          AS empresa,
    e.ciudad            AS ubicacion,
    e.pais,
    e.descripcion,
    e.url_externa       AS url,
    e.salario_min,
    e.salario_max,
    e.moneda,
    e.contrato_tiempo,
    e.contrato_tipo,
    e.remoto,
    e.idiomas,
    -- Una oferta de empresa es explícita: la publica ella, no hay que inferir.
    -- Se marca confianza 0 para no confundirla con una detección del texto.
    false               AS visa_patrocinio,
    0::numeric          AS visa_confianza,
    e.publicada_at,
    'empresa'::text     AS origen,
    true                AS activa
FROM public.pg_ofertas_empresa e
JOIN public.pg_organizaciones org ON org.id = e.org_id
WHERE e.estado = 'publicada'
  AND org.activa = true
  AND (e.cierra_at IS NULL OR e.cierra_at > now());

COMMENT ON VIEW public.pg_ofertas_publicas IS
    'Catálogo scrapeado + ofertas de empresa publicadas. La búsqueda pública lee de acá.';

-- ─────────────────────────────────────────────────────────────
-- 4. RLS
--
-- Las dos vistas NO se exponen al navegador: se consultan con service_role
-- desde la API, que además exige que el usuario sea miembro de la organización.
-- ─────────────────────────────────────────────────────────────
ALTER TABLE public.pg_ofertas_empresa ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ofertas_empresa_solo_miembros" ON public.pg_ofertas_empresa;

-- Una empresa ve las suyas; nadie más las lee ni las escribe desde el navegador.
CREATE POLICY "ofertas_empresa_solo_miembros"
    ON public.pg_ofertas_empresa
    FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.pg_org_miembros m
            WHERE m.org_id = pg_ofertas_empresa.org_id
              AND m.user_id = auth.uid()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.pg_org_miembros m
            WHERE m.org_id = pg_ofertas_empresa.org_id
              AND m.user_id = auth.uid()
        )
    );
