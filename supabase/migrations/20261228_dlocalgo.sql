-- Suma dLocal Go como medio de pago. Se puede correr más de una vez.
alter table public.pg_ventas drop constraint if exists pg_ventas_metodo_check;
alter table public.pg_ventas add constraint pg_ventas_metodo_check check (metodo in ('mercadopago', 'stripe', 'paypal', 'dlocalgo'));
alter table public.pg_org_pagos drop constraint if exists pg_org_pagos_metodo_check;
alter table public.pg_org_pagos add constraint pg_org_pagos_metodo_check check (metodo in ('mercadopago', 'stripe', 'paypal', 'dlocalgo'));
