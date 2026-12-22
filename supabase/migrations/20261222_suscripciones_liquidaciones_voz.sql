-- Suscripciones, reparto automático, liquidación mensual, aviso de vencimiento y permiso de voz.
-- Ejecutar una vez en Supabase → SQL Editor, después de las migraciones anteriores.
-- Es aditiva: no borra ni cambia datos existentes.

-- ─── Reparto automático (Stripe Connect) ────────────────────────────────────
-- Cuenta conectada de la empresa en Stripe (acct_…). Con ella, en los cobros hechos con la
-- cuenta de Puentes Globales, Stripe transfiere en el momento lo que le toca a la empresa.
alter table public.pg_organizaciones add column if not exists stripe_cuenta text
    check (stripe_cuenta is null or stripe_cuenta ~ '^acct_[A-Za-z0-9]{8,40}$');
alter table public.pg_ventas add column if not exists reparto boolean not null default false;

-- ─── Suscripciones (renovación automática con Stripe) ───────────────────────
create table if not exists public.pg_suscripciones (
    id            uuid primary key default gen_random_uuid(),
    user_id       uuid references auth.users (id) on delete set null,
    org_id        uuid references public.pg_organizaciones (id) on delete set null,
    venta_id      uuid references public.pg_ventas (id) on delete set null,   -- la primera compra
    referencia    text not null unique,                                       -- sub_… de Stripe
    cuenta        text not null check (cuenta in ('empresa', 'plataforma')),
    concepto      text not null,
    items         jsonb not null default '[]'::jsonb,
    monto         numeric(10, 2) not null,
    moneda        text not null,
    comision_pct  numeric(5, 2) not null default 0,
    reparto       boolean not null default false,
    estado        text not null default 'activa' check (estado in ('activa', 'cancela_al_vencer', 'cancelada')),
    created_at    timestamptz not null default now(),
    updated_at    timestamptz not null default now()
);
create index if not exists pg_suscripciones_user_idx on public.pg_suscripciones (user_id, estado);
alter table public.pg_suscripciones enable row level security;
drop policy if exists "usuario ve sus suscripciones" on public.pg_suscripciones;
create policy "usuario ve sus suscripciones" on public.pg_suscripciones
    for select to authenticated using (auth.uid() = user_id);

-- ─── Liquidación mensual con las empresas ───────────────────────────────────
-- Se guarda al cerrar el mes: queda la foto de lo acordado aunque después haya cambios.
create table if not exists public.pg_liquidaciones (
    id          uuid primary key default gen_random_uuid(),
    org_id      uuid not null references public.pg_organizaciones (id) on delete cascade,
    mes         text not null check (mes ~ '^[0-9]{4}-[0-9]{2}$'),
    moneda      text not null check (moneda ~ '^[A-Z]{3}$'),
    saldo       numeric(12, 2) not null,          -- positivo: Puentes Globales le paga a la empresa
    detalle     jsonb not null default '{}'::jsonb,
    nota        text check (char_length(nota) <= 500),
    cerrada_por text not null,
    created_at  timestamptz not null default now(),
    unique (org_id, mes, moneda)
);
-- Solo la lee y escribe el servidor (superadmin y panel de la empresa).
alter table public.pg_liquidaciones enable row level security;

-- ─── Aviso de vencimiento de accesos mensuales ──────────────────────────────
alter table public.pg_accesos add column if not exists aviso_at timestamptz;

-- ─── Permiso para analizar la voz en la práctica ────────────────────────────
alter table public.pg_consentimientos drop constraint if exists pg_consentimientos_tipo_check;
alter table public.pg_consentimientos add constraint pg_consentimientos_tipo_check
    check (tipo in ('terminos', 'trabajos_ia', 'recomendar_ofertas', 'compartir_cv', 'mensajes', 'mostrar_tests', 'voz'));
