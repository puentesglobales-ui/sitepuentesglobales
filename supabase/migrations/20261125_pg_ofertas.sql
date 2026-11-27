-- 20261125_pg_ofertas.sql
--
-- Base de ofertas propia. Hoy `GET /api/v1/search` llama a Adzuna y a los RSS
-- EN VIVO en cada búsqueda: lento, caro (Adzuna tiene cuota) y sin memoria.
--
-- Con estas dos tablas, un job sincroniza las fuentes cada X minutos y la
-- búsqueda consulta la base. Eso habilita lo que hoy no existe: filtros
-- (contrato, salario, remoto, visa, idioma) y alertas por email.
--
-- Aditivo: no toca ninguna tabla existente.

-- ─────────────────────────────────────────────────────────────
-- OFERTAS normalizadas de todas las fuentes
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pg_ofertas (
    id              BIGSERIAL PRIMARY KEY,

    -- Identidad. (fuente, fuente_id) es lo que evita duplicados al re-sincronizar.
    -- Si el adaptador no trae un id externo, el job calcula un hash estable de
    -- (titulo, empresa, ubicacion) y lo usa como fuente_id.
    fuente          TEXT        NOT NULL,
    fuente_id       TEXT        NOT NULL,

    titulo          TEXT        NOT NULL,
    empresa         TEXT,
    ubicacion       TEXT,
    pais            TEXT,                      -- ISO-3166 alpha-2: 'de', 'es', 'nl'…
    descripcion     TEXT,
    url             TEXT,

    -- Salario. NUMERIC, nunca float: acá hay dinero.
    salario_min     NUMERIC(12,2),
    salario_max     NUMERIC(12,2),
    moneda          TEXT,
    salario_periodo TEXT        CHECK (salario_periodo IN ('year','month','day','hour','unknown')),

    -- Adzuna marca `salary_is_predicted` cuando el importe NO lo publicó la
    -- empresa sino que lo estimó el portal. Presentarlo como dato de la oferta
    -- es la misma clase de engaño que mostrar "patrocina visa" sin confianza.
    salario_estimado BOOLEAN    NOT NULL DEFAULT false,

    -- Lo que piden los filtros de la tarea 1.
    contrato_tiempo TEXT        CHECK (contrato_tiempo IN ('full_time','part_time','unknown')),
    contrato_tipo   TEXT        CHECK (contrato_tipo IN ('permanent','contract','temporary','unknown')),
    remoto          BOOLEAN,
    idiomas         TEXT[]      NOT NULL DEFAULT '{}',

    -- Visa: NO viene en las fuentes como campo. Se INFIERE del texto.
    -- Por eso hay una columna de confianza: una oferta con visa_confianza 1.00
    -- es explícita ("visa sponsorship provided"); 0.40 es una mención suelta.
    -- Mostrarla como "patrocina visa" sin mirar la confianza es engañoso.
    visa_patrocinio BOOLEAN     NOT NULL DEFAULT false,
    visa_confianza  NUMERIC(3,2) CHECK (visa_confianza >= 0 AND visa_confianza <= 1),

    -- El aviso tenía marcas de prompt injection: se guardó neutralizado y queda
    -- marcado. No se descarta, porque un falso positivo no debe hacer
    -- desaparecer una oferta buena.
    sospechosa      BOOLEAN     NOT NULL DEFAULT false,

    -- Ciclo de vida. No se borran las ofertas que desaparecen: se marcan
    -- inactivas, porque si la fuente deja de devolverlas volverían a entrar
    -- como nuevas y se duplicarían las alertas ya enviadas.
    publicado_at    TIMESTAMPTZ,
    primera_vez     TIMESTAMPTZ NOT NULL DEFAULT now(),
    ultima_vez      TIMESTAMPTZ NOT NULL DEFAULT now(),
    activa          BOOLEAN     NOT NULL DEFAULT true,

    UNIQUE (fuente, fuente_id)
);

CREATE INDEX IF NOT EXISTS pg_ofertas_activa_pais_idx
    ON public.pg_ofertas (pais, publicado_at DESC) WHERE activa;
CREATE INDEX IF NOT EXISTS pg_ofertas_remoto_idx
    ON public.pg_ofertas (remoto) WHERE activa;
CREATE INDEX IF NOT EXISTS pg_ofertas_visa_idx
    ON public.pg_ofertas (visa_patrocinio) WHERE activa AND visa_patrocinio;
-- El regconfig va casteado a propósito: sin el ::regconfig explícito, Postgres
-- puede rechazar el índice con "functions in index expression must be marked
-- IMMUTABLE", y entonces falla TODO el script desde acá para abajo.
CREATE INDEX IF NOT EXISTS pg_ofertas_busqueda_idx
    ON public.pg_ofertas
    USING gin (to_tsvector('simple'::regconfig, coalesce(titulo,'') || ' ' || coalesce(descripcion,'')));

-- ─────────────────────────────────────────────────────────────
-- ALERTAS por email. El usuario dice qué busca y recibe un resumen.
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pg_alertas (
    id              BIGSERIAL PRIMARY KEY,
    user_id         UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    email           TEXT        NOT NULL,
    filtros         JSONB       NOT NULL DEFAULT '{}',   -- {pais, terminos, remoto, visa, salario_min…}
    frecuencia      TEXT        NOT NULL DEFAULT 'semanal'
                                CHECK (frecuencia IN ('diaria','semanal')),
    hora_local      SMALLINT    NOT NULL DEFAULT 9 CHECK (hora_local BETWEEN 0 AND 23),

    -- El email tiene que estar confirmado antes del primer envío: nadie debe
    -- poder anotar la dirección de otra persona y suscribirla.
    confirmada_at   TIMESTAMPTZ,
    confirm_token   TEXT,
    ultimo_envio_at TIMESTAMPTZ,
    activa          BOOLEAN     NOT NULL DEFAULT true,
    creada_at       TIMESTAMPTZ NOT NULL DEFAULT now(),

    UNIQUE (user_id, email)
);

-- Índice del job: solo las confirmadas que toca enviar.
CREATE INDEX IF NOT EXISTS pg_alertas_pendientes_idx
    ON public.pg_alertas (ultimo_envio_at)
    WHERE activa AND confirmada_at IS NOT NULL;

-- Qué ofertas ya se le avisaron a cada alerta: sin esto, el resumen semanal
-- le manda las mismas 20 ofertas todas las semanas y el usuario se da de baja.
CREATE TABLE IF NOT EXISTS public.pg_alerta_enviadas (
    alerta_id       BIGINT      NOT NULL REFERENCES public.pg_alertas(id) ON DELETE CASCADE,
    oferta_id       BIGINT      NOT NULL REFERENCES public.pg_ofertas(id) ON DELETE CASCADE,
    enviada_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (alerta_id, oferta_id)
);

-- ─────────────────────────────────────────────────────────────
-- RLS
--
-- pg_ofertas es un catálogo PÚBLICO: las ofertas las publica un tercero y las
-- ve cualquiera. Se permite leer solo las activas. NUNCA se escribe desde el
-- navegador: el job de sincronización usa service_role.
-- ─────────────────────────────────────────────────────────────
ALTER TABLE public.pg_ofertas            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pg_alertas            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pg_alerta_enviadas    ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ofertas_publicas_lectura" ON public.pg_ofertas;
CREATE POLICY "ofertas_publicas_lectura"
    ON public.pg_ofertas
    FOR SELECT
    TO anon, authenticated
    USING (activa = true);

-- Cada usuario ve y administra SOLO sus alertas.
DROP POLICY IF EXISTS "alertas_propias" ON public.pg_alertas;
CREATE POLICY "alertas_propias"
    ON public.pg_alertas
    FOR ALL
    TO authenticated
    USING (user_id = auth.uid())
    WITH CHECK (user_id = auth.uid());

-- Y solo las enviadas de SUS alertas.
DROP POLICY IF EXISTS "alerta_enviadas_propias" ON public.pg_alerta_enviadas;
CREATE POLICY "alerta_enviadas_propias"
    ON public.pg_alerta_enviadas
    FOR SELECT
    TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.pg_alertas a
        WHERE a.id = pg_alerta_enviadas.alerta_id AND a.user_id = auth.uid()
    ));

COMMENT ON COLUMN public.pg_ofertas.visa_confianza IS
    'La visa NO viene en las fuentes: se infiere del texto. 1.00 = explícita, 0.40 = mención suelta. No mostrar "patrocina visa" sin mirar este valor.';
COMMENT ON COLUMN public.pg_ofertas.activa IS
    'Las ofertas que la fuente deja de devolver se marcan inactivas, no se borran: si se borran, vuelven como nuevas y se duplican las alertas.';
