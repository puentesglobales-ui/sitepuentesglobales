# Despliegue de Puentes Globales

Orden exacto para pasar de "código en mi máquina" a "funcionando en producción".
Cada paso tiene cómo verificarse. **No saltes al siguiente sin confirmar el anterior.**

---

## 0. Requisitos

```powershell
cd "C:\Users\Admin2\Desktop\sitepuentesglobales"
npm test          # tiene que dar 344 pass, 0 fail
```

---

## 1. Subir el código

```powershell
git push origin main
```

Render publica solo en cada push. **Tarda 2-5 minutos.**

**Verificar:** el panel de Render muestra el commit nuevo. Si no aparece, el push no llegó.

---

## 2. Variables de entorno (Render → Environment)

| Variable | Obligatoria | Para qué |
|---|---|---|
| `SUPABASE_URL` | sí | ya debería estar |
| `SUPABASE_SECRET_KEY` | **sí** | sin esto, `/api/v1/ofertas` da 503 |
| `OFERTAS_SYNC_TOKEN` | **sí** | protege el sync y los resúmenes. **Sin esto, esos endpoints dan 503** |
| `BORRADOS_TOKEN` | no | si falta, se usa `OFERTAS_SYNC_TOKEN` |
| `PUBLIC_BASE_URL` | recomendada | `https://sitepuentesglobales.onrender.com` — se usa en el enlace de confirmación de las alertas |
| `RESEND_API_KEY` + `EMAIL_FROM` | no | sin dominio verificado, el envío queda apagado solo |

**El token se genera así:**

```powershell
[System.Convert]::ToHexString([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLower()
```

**Verificar:** con las variables cargadas, Render redeploya. Esperá a que termine.

---

## 3. Aplicar las migraciones

**Ya están aplicadas** (27 nov 2026): `pg_ofertas`, `pg_alertas`, `pg_alerta_enviadas`,
`pg_ofertas_empresa`, `pg_candidatos_visibles`, `pg_ofertas_publicas`.

**Verificar:**

```sql
select
  (select count(*) from information_schema.tables where table_schema='public'
     and table_name in ('pg_ofertas','pg_alertas','pg_alerta_enviadas','pg_ofertas_empresa')) as tablas,
  (select count(*) from information_schema.views where table_schema='public'
     and table_name in ('pg_candidatos_visibles','pg_ofertas_publicas')) as vistas;
```

**Esperado: `4` · `2`.**

---

## 4. Llenar la base

```powershell
node scripts/syncOfertas.js --seco     # muestra qué va a pedir, no escribe
node scripts/syncOfertas.js            # pide y escribe
```

Necesita `SUPABASE_URL` y `SUPABASE_SECRET_KEY` en tu entorno local.

**Verificar:** `select count(*) from public.pg_ofertas;` mayor que 0.

> Si Adzuna está sin cuota, el sync trae igual lo de los RSS y marca el error por
> consulta. **No aborta**: las fuentes que responden se guardan.

---

## 5. Cron jobs (Render → Cron Jobs)

| Frecuencia | Endpoint | Header |
|---|---|---|
| **1 vez por día** (más seguido agota la cuota de Adzuna) | `POST /api/v1/ofertas/sync?max=4` | `x-sync-token: <OFERTAS_SYNC_TOKEN>` |
| 9:00 todos los días | `POST /api/v1/alertas/enviar` | `x-sync-token: <OFERTAS_SYNC_TOKEN>` |
| 3:00 todos los días | `POST /api/v1/cuenta/borrados-pendientes` | `x-sync-token: <BORRADOS_TOKEN>` |

**Sin estos tres, el sistema funciona pero no se mantiene solo:** las ofertas se
quedan viejas, las alertas no salen y los borrados pendientes nunca se reintentan.

---

## 6. Verificar el despliegue

```powershell
node scripts/smoke.js
```

**Qué tiene que pasar:**

| Chequeo | Qué prueba |
|---|---|
| `admin.html sin widget externo` | el fix de seguridad llegó |
| `resultados usa la base propia` | la UI nueva llegó |
| `GET /ofertas` en 200 | la migración y la clave están bien |
| los 3 endpoints de cron en **401** | están cerrados sin token |
| `GET /jobs/search` en 200 | el respaldo sigue vivo |

**Si `/ofertas` da 503:** falta `SUPABASE_SECRET_KEY` o la migración.
**Si da 404:** el push no llegó — mirá el commit en Render.

---

## 7. Lo que sigue bloqueado

| Qué | Bloquea |
|---|---|
| Política de privacidad | **abrir el registro público** |
| Dominio verificado en Resend | alertas por email (hoy: enlace a mano) |
| Claves de prueba de pagos | bloque de pagos |
| Turno de voz de ALEX IO | bloque de audio |

---

## Nota sobre el plan gratuito

El servicio gratuito de Render **se duerme** y tarda ~50 segundos en despertar. Si
`smoke.js` da timeout en el primer chequeo, corrélo otra vez.

Con usuarios reales, el plan gratuito no alcanza: el primer candidato que entre a
las 3 AM va a esperar 50 segundos.
