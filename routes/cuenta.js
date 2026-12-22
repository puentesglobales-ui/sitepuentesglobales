import { Router } from 'express';
import { requireUser } from '../services/usage.js';
import { adminDisponible, borrarUsuario, auditar, seleccionar, insertar } from '../services/supabaseAdmin.js';
import { motorConfigurado, borrarAlumno } from '../services/alexioMotor.js';
import { reintentarBorrados } from '../services/borradosPendientes.js';
import { cancelarTodas } from '../services/pagos/suscripciones.js';
import { tokenValido } from '../services/ofertasRunner.js';

const router = Router();

/**
 * POST /borrados-pendientes — lo llama un cron.
 *
 * Reintenta los borrados que quedaron pendientes en Alex IO. Sin esto, cada
 * cuenta borrada deja una fila de auditoría que nadie mira, y el RGPD exige
 * que el borrado sea efectivo en 30 días.
 *
 * Protegido por token: no puede quedar abierto, porque borra datos.
 */
router.post('/borrados-pendientes', async (req, res) => {
  const esperado = (process.env.BORRADOS_TOKEN || process.env.OFERTAS_SYNC_TOKEN || '').trim();
  if (!esperado) return res.status(503).json({ success: false, motivo: 'falta configurar el token del cron' });
  if (!tokenValido(req.get('x-sync-token'), esperado)) {
    return res.status(401).json({ success: false, motivo: 'token inválido' });
  }
  if (!adminDisponible()) return res.status(503).json({ success: false, motivo: 'falta SUPABASE_SECRET_KEY' });

  const r = await reintentarBorrados({ seleccionar, insertar, borrar: borrarAlumno });
  res.json({ success: true, ...r });
});

// Borrar la propia cuenta (derecho de supresión). Borra el usuario y, en cascada,
// su ficha, resultados de tests, permisos y usos.
router.delete('/', requireUser, async (req, res) => {
  if (!adminDisponible()) {
    return res.status(503).json({ success: false, error: 'No pudimos borrar tu cuenta automáticamente. Escribinos y la borramos a mano.' });
  }
  try {
    await cancelarTodas(req.user.id);
  } catch (err) {
    console.error('No se pudieron cancelar las suscripciones:', err.message);
    return res.status(502).json({ success: false, error: 'No pudimos cancelar tu suscripción, así que no borramos la cuenta para que no se te siga cobrando. Probá de nuevo en unos minutos o escribinos.' });
  }
  try {
    // Datos de práctica en Alex IO (simulador e idiomas). Si falla, se borra igual la cuenta
    // y queda anotado en la auditoría para reintentarlo a mano.
    if (motorConfigurado()) {
      await borrarAlumno(req.user.id).catch(async e => {
        console.error('No se pudo borrar en Alex IO:', e.message);
        await auditar('sistema', 'alexio_borrado_pendiente', req.user.id, { error: e.message });
      });
    }
    await borrarUsuario(req.user.id);
    res.json({ success: true });
  } catch (err) {
    console.error('Error al borrar cuenta:', err.message);
    res.status(500).json({ success: false, error: 'No pudimos borrar tu cuenta. Probá de nuevo en unos minutos.' });
  }
});

export default router;
