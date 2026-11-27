import { Router } from 'express';
import { buscarOfertas } from '../services/ofertasBusqueda.js';
import { seleccionar, adminDisponible } from '../services/supabaseAdmin.js';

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

    const r = await buscarOfertas({ query: req.query, seleccionar });

    if (r.error) {
        return res.status(503).json({
            ofertas: [],
            hay_mas: false,
            error: 'La base de ofertas no está disponible todavía.',
        });
    }

    res.json(r);
});

export default router;
