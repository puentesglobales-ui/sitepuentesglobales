/**
 * Tareas de una vez por día contra el sitio publicado: ofertas, borrados de cuenta, alertas y
 * avisos de vencimiento y evaluaciones pendientes. La corre la tarea programada de DigitalOcean (.do/app.yaml).
 * Necesita SITIO_URL y OFERTAS_SYNC_TOKEN. Un 503 es una función sin configurar, no una falla.
 */
const base = (process.env.SITIO_URL || '').replace(/\/$/, '');
const token = (process.env.OFERTAS_SYNC_TOKEN || '').trim();
if (!base || !token) { console.error('Faltan SITIO_URL u OFERTAS_SYNC_TOKEN.'); process.exit(1); }

let fallas = 0;
for (const ruta of ['ofertas/sync?max=4', 'cuenta/borrados-pendientes', 'alertas/enviar', 'pagos/avisos-vencimiento', 'evaluador/pendientes']) {
  try {
    const res = await fetch(`${base}/api/v1/${ruta}`, { method: 'POST', headers: { 'x-sync-token': token }, signal: AbortSignal.timeout(180000) });
    console.log(ruta, res.status, res.status === 503 ? '(sin configurar)' : '');
    if (!res.ok && res.status !== 503) fallas++;
  } catch (err) { console.error(ruta, err.message); fallas++; }
}
process.exit(fallas ? 1 : 0);
