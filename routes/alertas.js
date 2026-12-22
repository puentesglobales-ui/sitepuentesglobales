import { Router } from 'express';
import { requireUser } from '../services/usage.js';
import { adminDisponible, seleccionar, insertar, actualizar } from '../services/supabaseAdmin.js';
import {
    validarAlerta,
    crearAlerta,
    confirmarAlerta,
    listarAlertas,
    bajaAlerta,
} from '../services/alertas.js';
import { procesarResumenes } from '../services/alertasDigest.js';
import { emailDisponible, enviarEmail } from '../services/email.js';
import { tokenValido } from '../services/ofertasRunner.js';

/**
 * /api/v1/alertas
 *
 * Todo lo de acá es del usuario logueado, salvo:
 *  - GET /confirmar  → público, viene de un enlace del mail
 *  - POST /enviar    → protegido por token, lo llama el cron
 */
const router = Router();

/** Lista las alertas propias. */
router.get('/', requireUser, async (req, res) => {
    if (!adminDisponible()) return res.status(503).json({ success: false, error: 'No disponible todavía.' });
    try {
        const alertas = await listarAlertas({ userId: req.user.id, seleccionar });
        res.json({ success: true, alertas });
    } catch (err) {
        console.error('Error al listar alertas:', err.message);
        res.status(500).json({ success: false, error: 'No pudimos leer tus alertas.' });
    }
});

/** Alta. Queda sin confirmar hasta que el usuario abra el enlace del mail. */
router.post('/', requireUser, async (req, res) => {
    if (!adminDisponible()) return res.status(503).json({ success: false, error: 'No disponible todavía.' });

    const v = validarAlerta(req.body || {});
    if (!v.ok) return res.status(400).json({ success: false, error: v.error });

    try {
        const { alerta, token } = await crearAlerta({
            userId: req.user.id,
            alerta: v.alerta,
            insertar,
        });

        let emailEnviado = false;
        if (emailDisponible()) {
            const base = process.env.PUBLIC_BASE_URL || process.env.PUBLIC_URL || 'https://sitepuentesglobales.onrender.com';
            const enlace = `${base}/api/v1/alertas/confirmar?token=${encodeURIComponent(token)}`;
            try {
                await enviarEmail({
                    para: v.alerta.email,
                    asunto: 'Confirmá tu alerta de ofertas',
                    texto: `Abrí este enlace para confirmar tu alerta:\n\n${enlace}\n\nSi no pediste esto, ignorá el mensaje.`,
                });
                emailEnviado = true;
            } catch (err) {
                console.error('No se pudo mandar la confirmación:', err.message);
            }
        }

        // Si el mail no salió, se devuelve el token para que el panel pueda
        // mostrar el enlace y el usuario lo abra a mano (mismo patrón que el
        // resto del sitio cuando falta el dominio verificado).
        res.json({
            success: true,
            alerta: { id: alerta?.id, email: alerta?.email },
            confirmacion_enviada: emailEnviado,
            enlace_confirmacion: emailEnviado ? null : `/api/v1/alertas/confirmar?token=${encodeURIComponent(token)}`,
        });
    } catch (err) {
        console.error('Error al crear alerta:', err.message);
        res.status(500).json({ success: false, error: 'No pudimos crear la alerta.' });
    }
});

/** Confirmación desde el enlace del mail. Público a propósito. */
router.get('/confirmar', async (req, res) => {
    if (!adminDisponible()) return res.status(503).send('No disponible todavía.');
    try {
        const r = await confirmarAlerta({ token: req.query.token, seleccionar, actualizar });
        if (!r.ok) return res.status(400).send(r.error);
        res.redirect('/alertas.html?confirmada=1');
    } catch (err) {
        console.error('Error al confirmar alerta:', err.message);
        res.status(500).send('No pudimos confirmar la alerta.');
    }
});

/** Baja (marca activa = false). */
router.delete('/:id', requireUser, async (req, res) => {
    if (!adminDisponible()) return res.status(503).json({ success: false, error: 'No disponible todavía.' });
    try {
        const r = await bajaAlerta({ userId: req.user.id, id: req.params.id, actualizar });
        if (!r.ok) return res.status(400).json({ success: false, error: r.error });
        res.json({ success: true });
    } catch (err) {
        console.error('Error al dar de baja la alerta:', err.message);
        res.status(500).json({ success: false, error: 'No pudimos dar de baja la alerta.' });
    }
});

/** Cron: manda los resúmenes vencidos. */
router.post('/enviar', async (req, res) => {
    const esperado = (process.env.ALERTAS_TOKEN || process.env.OFERTAS_SYNC_TOKEN || '').trim();
    if (!esperado) return res.status(503).json({ success: false, motivo: 'falta configurar el token del cron' });
    if (!tokenValido(req.get('x-sync-token'), esperado)) {
        return res.status(401).json({ success: false, motivo: 'token inválido' });
    }
    if (!adminDisponible()) return res.status(503).json({ success: false, motivo: 'falta SUPABASE_SECRET_KEY' });

    const r = await procesarResumenes({ seleccionar, insertar, actualizar });
    res.json({ success: true, ...r });
});

export default router;
