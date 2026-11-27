import { Router } from 'express';
import { requireUser } from '../services/usage.js';
import { adminDisponible, seleccionar } from '../services/supabaseAdmin.js';
import { adaptarA, verificar, textoPlanoDe } from '../services/cvEngine.js';
import { proveedorDisponible, proveedorElegido } from '../services/llm.js';
import { verificarATS, palabrasClaveDeOferta } from '../services/cvAts.js';

/**
 * /api/v1/cv
 *
 * - POST /ats      → verificación determinista. Funciona SIN proveedor de IA.
 * - POST /adaptar  → CV adaptado con dos pasadas. Requiere sesión y perfil.
 * - GET  /estado   → qué se puede usar hoy, para que el panel no ofrezca
 *                    botones que van a fallar.
 */
const router = Router();

/** Estado: la UI decide qué mostrar según esto. */
router.get('/estado', (req, res) => {
    res.json({
        success: true,
        ia: proveedorDisponible(),
        proveedor: proveedorElegido(),
        ats: true,
    });
});

/**
 * Verificación ATS del texto de un CV.
 * No usa IA: siempre disponible y siempre igual para el mismo texto.
 */
router.post('/ats', (req, res) => {
    const texto = String(req.body?.texto ?? '');
    const oferta = req.body?.oferta || null;

    const r = verificar({ texto, oferta });
    res.json({ success: true, ...r });
});

/**
 * CV adaptado a una oferta.
 *
 * 503 si no hay proveedor de IA (y el panel muestra el escáner ATS igual).
 * 400 si falta la oferta o el perfil.
 * 422 si el CV no pasó la validación: es un "no se pudo", no un error del
 *     servidor — el modelo intentó inventar y se rechazó.
 */
router.post('/adaptar', requireUser, async (req, res) => {
    if (!adminDisponible()) {
        return res.status(503).json({ success: false, codigo: 'sin_base', error: 'No disponible todavía.' });
    }

    const r = await adaptarA({
        userId: req.user.id,
        oferta: req.body?.oferta || null,
        seleccionar,
    });

    if (r.ok) return res.json({ success: true, ...r });

    const status = r.codigo === 'sin_ia' || r.codigo === 'sin_base'
        ? 503
        : (r.codigo === 'invencion' || r.codigo === 'revision' ? 422 : 400);

    res.status(status).json({ success: false, ...r });
});

export default router;
