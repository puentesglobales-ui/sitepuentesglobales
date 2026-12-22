import { Router } from 'express';
import { requireUser } from '../services/usage.js';
import { adminDisponible, seleccionar } from '../services/supabaseAdmin.js';
import { adaptarA, verificar, textoPlanoDe, perfilDe } from '../services/cvEngine.js';
import { proveedorDisponible, proveedorElegido } from '../services/llm.js';
import { verificarATS, palabrasClaveDeOferta } from '../services/cvAts.js';
import { importarCV } from '../services/cvImportar.js';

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

/**
 * Importar un CV: recibe el texto (el PDF se lee en el navegador) y devuelve una propuesta
 * para el cuestionario. No guarda nada. Máximo 5 por persona por día: cada una usa IA.
 */
const importados = new Map();
export const MAX_IMPORTAR = 5;
router.post('/importar', requireUser, async (req, res) => {
    if (!proveedorDisponible()) return res.status(503).json({ success: false, codigo: 'sin_ia', error: 'Importar el CV no está disponible todavía. Completá el cuestionario.' });
    const clave = `${req.user.id}|${new Date().toISOString().slice(0, 10)}`;
    if ((importados.get(clave) || 0) >= MAX_IMPORTAR) return res.status(429).json({ success: false, codigo: 'limite', error: 'Llegaste al máximo de importaciones por hoy.' });
    if (importados.size > 5000) importados.clear();
    importados.set(clave, (importados.get(clave) || 0) + 1);
    try {
        const r = await importarCV(req.body?.texto);
        res.status(r.ok ? 200 : 400).json({ success: r.ok, ...r });
    } catch (err) {
        console.error('Importar CV:', err.message);
        res.status(503).json({ success: false, error: 'No pudimos leer el CV en este momento. Probá de nuevo en unos minutos.' });
    }
});

/**
 * GET /perfil — estado del perfil del usuario logueado.
 *
 * Lo usa el recordatorio de "CV a medias": si el perfil existe y no está
 * completo, la portada muestra un aviso para retomarlo.
 *
 * Devuelve SOLO el estado, no los datos: el recordatorio no necesita saber
 * qué estudió la persona para decirle que le falta terminar.
 */
router.get('/perfil', requireUser, async (req, res) => {
    if (!adminDisponible()) {
        return res.json({ success: true, existe: false, completado: false, disponible: false });
    }
    try {
        const perfil = await perfilDe(req.user.id, { seleccionar });
        res.json({
            success: true,
            disponible: true,
            existe: Boolean(perfil),
            completado: Boolean(perfil && perfil.completado),
        });
    } catch (err) {
        // Un fallo acá NO debe romper la portada: se responde sin aviso.
        console.error('No se pudo leer el estado del perfil:', err.message);
        res.json({ success: true, existe: false, completado: false, disponible: false });
    }
});

export default router;
