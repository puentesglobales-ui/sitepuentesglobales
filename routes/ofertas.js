import { Router } from 'express';
import { buscarOfertas } from '../services/ofertasBusqueda.js';
import { seleccionar, adminDisponible } from '../services/supabaseAdmin.js';
import { ejecutarSync, tokenValido } from '../services/ofertasRunner.js';
import { cargarFuentesDiarias } from '../services/fuentesDiarias.js';
import { requireUser } from '../services/usage.js';
import { traducirProfesion } from '../services/esco.js';
import { recomendar } from '../services/ofertasRecomendadas.js';
import { clienteOfertas } from '../services/ofertasStore.js';
import { AdapterManager } from '../services/jobAdapters/AdapterManager.js';

/**
 * GET /api/v1/ofertas
 *
 * Búsqueda contra la base propia de ofertas (pg_ofertas), con filtros.
 * Es pública: las ofertas las publica un tercero y las ve cualquiera.
 *
 * Devuelve 503 mientras la tabla no exista o no esté configurada la clave
 * secreta. NO devuelve 200 con lista vacía: "no hay ofertas" y "todavía no
 * está la base" son cosas distintas, y confundirlas hace perder horas.
 */
const router = Router();

router.get('/', async (req, res) => {
    if (!adminDisponible()) {
        return res.status(503).json({
            ofertas: [],
            hay_mas: false,
            error: 'La base de ofertas no está configurada todavía.',
        });
    }

    const r = await buscarOfertas({ query: req.query, seleccionar, traducir: traducirProfesion });

    if (r.error) {
        return res.status(503).json({
            ofertas: [],
            hay_mas: false,
            error: 'La base de ofertas no está disponible todavía.',
        });
    }

    res.json(r);
});

// Recomendadas según el CV de la persona (solo con su permiso).
router.get('/recomendadas', requireUser, async (req, res) => {
    if (!adminDisponible()) return res.status(503).json({ success: false, error: 'No disponible todavía.' });
    try {
        res.json({ success: true, ...(await recomendar({ userId: req.user.id, seleccionar })) });
    } catch (err) {
        console.error('Recomendadas:', err.message);
        res.status(503).json({ success: false, error: 'No pudimos buscar recomendaciones en este momento.' });
    }
});

/**
 * POST /api/v1/ofertas/sync
 *
 * Lo llama un cron (Render cron job o el script scripts/syncOfertas.js).
 * Requiere el header `x-sync-token` igual a `OFERTAS_SYNC_TOKEN`.
 *
 * 503 si falta configurar el token o la clave de Supabase: sin token, este
 * endpoint sería una forma de que cualquiera gaste la cuota de Adzuna.
 */
router.post('/sync', async (req, res) => {
    const esperado = (process.env.OFERTAS_SYNC_TOKEN || '').trim();
    if (!esperado) {
        return res.status(503).json({ ejecutado: false, motivo: 'OFERTAS_SYNC_TOKEN no está configurado' });
    }
    if (!tokenValido(req.get('x-sync-token'), esperado)) {
        return res.status(401).json({ ejecutado: false, motivo: 'token inválido' });
    }
    if (!adminDisponible()) {
        return res.status(503).json({ ejecutado: false, motivo: 'falta SUPABASE_SECRET_KEY' });
    }

    const maxConsultas = Math.min(50, Math.max(1, Number.parseInt(req.query.max, 10) || 12));

    const r = await ejecutarSync({
        cliente: clienteOfertas(),
        buscar: (q, loc, ctx) => AdapterManager.buscar(q, loc, ctx),
        maxConsultas,
    });

    const diarias = r.ejecutado ? await cargarFuentesDiarias() : [];
    res.status(r.ejecutado ? 200 : 409).json({ ...r, diarias });
});

export default router;
