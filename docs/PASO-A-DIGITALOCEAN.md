# Paso de Render a DigitalOcean

Costo: US$5 por mes (512 MB, 1 instancia, no se duerme). La base sigue en Supabase: no se mueve nada.

1. **Crear la app.** DigitalOcean → Apps → Create App → GitHub →
   `puentesglobales-ui/sitepuentesglobales`, rama `main`. Verificar que tome `.do/app.yaml`; si no,
   pegarlo en Settings → App Spec → Edit.
2. **Cargar las variables.** En `web` → Environment Variables → Bulk Editor, pegar las mismas de Render y
   marcar las claves como *Encrypt*. No copiar `RENDER_*`, `PORT`, `PUBLIC_URL` ni `PUBLIC_BASE_URL`.
   `PAYMENTS_ENC_KEY` tiene que ser **exactamente la misma**: con otra no se pueden leer los medios de
   pago guardados. En `tareas-diarias` cargar `OFERTAS_SYNC_TOKEN`.
3. **Probar en la dirección `…ondigitalocean.app`:** `/api/v1/version`, login, una búsqueda y un CV.
   En Supabase → Authentication → URL Configuration, sumar esa dirección a las permitidas.
4. **Comprobar la IP del visitante.** La documentación de DigitalOcean es ambigua sobre
   `do-connecting-ip`. Desde dos conexiones distintas, la cabecera `X-RateLimit-Remaining` de
   `/health` debe bajar por separado. Si baja junta, avisar antes de abrir el sitio.
5. **Dominio.** Con `puentesglobales.com` recuperado: Settings → Domains → Add Domain, y cambiar la
   dirección en Supabase.
6. **Apagar lo viejo.** Desactivar el cron que hoy llama a Render (si quedan los dos se gasta doble cuota
   de Adzuna) y suspender Render unos días antes de borrarlo.
