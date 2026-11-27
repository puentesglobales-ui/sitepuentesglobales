import { Router } from 'express';
import { requireUser } from '../services/usage.js';
import { adminDisponible, seleccionar, insertar, actualizar } from '../services/supabaseAdmin.js';
import {
    esMiembroOrg,
    guardarOferta,
    listarOfertasEmpresa,
    cerrarOferta,
    listarCandidatos,
} from '../services/portalEmpresas.js';

/**
 * /api/v1/portal — panel de la empresa.
 *
 * Todas las rutas exigen sesión Y pertenencia a la organización del query
 * (`?org=<uuid>`). La pertenencia se verifica en cada request: no alcanza con
 * que el id de la org venga en la URL.
 */
const router = Router();

/** Devuelve la org del query o responde 400. */
function orgDe(req, res) {
    const org = String(req.query.org ?? req.body?.org ?? '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(org)) {
        res.status(400).json({ success: false, error: 'Falta la empresa (parámetro org).' });
        return null;
    }
    return org;
}

/** Middleware: sesión + pertenencia. */
async function exigirMiembro(req, res, next) {
    if (!adminDisponible()) {
        return res.status(503).json({ success: false, error: 'No disponible todavía.' });
    }
    const org = orgDe(req, res);
    if (!org) return;
    const miembro = await esMiembroOrg({ userId: req.user.id, orgId: org, seleccionar });
    if (!miembro) return res.status(403).json({ success: false, error: 'No pertenecés a esta empresa.' });
    req.org = org;
    next();
}

// ── Ofertas ─────────────────────────────────────────────────────────────

router.get('/ofertas', requireUser, exigirMiembro, async (req, res) => {
    try {
        const ofertas = await listarOfertasEmpresa({ orgId: req.org, seleccionar });
        res.json({ success: true, ofertas });
    } catch (err) {
        console.error('Error al listar ofertas de la empresa:', err.message);
        res.status(500).json({ success: false, error: 'No pudimos leer tus ofertas.' });
    }
});

router.post('/ofertas', requireUser, exigirMiembro, async (req, res) => {
    const r = await guardarOferta({
        orgId: req.org,
        userId: req.user.id,
        datos: req.body || {},
        id: req.body?.id,
        insertar,
        actualizar,
    });
    if (!r.ok) return res.status(400).json({ success: false, error: r.error });
    res.json({ success: true, oferta: r.oferta || { id: r.id } });
});

router.delete('/ofertas/:id', requireUser, exigirMiembro, async (req, res) => {
    const r = await cerrarOferta({ orgId: req.org, id: req.params.id, actualizar });
    if (!r.ok) return res.status(400).json({ success: false, error: r.error });
    res.json({ success: true });
});

// ── Candidatos ──────────────────────────────────────────────────────────

/**
 * Solo devuelve candidatos CON permiso vigente de `compartir_cv`.
 * El filtro no está acá: lo resuelve la vista `pg_candidatos_visibles`.
 */
router.get('/candidatos', requireUser, exigirMiembro, async (req, res) => {
    const r = await listarCandidatos({
        userId: req.user.id,
        orgId: req.org,
        filtros: {
            pais: req.query.pais,
            puesto: req.query.puesto,
            pagina: Math.max(1, Number.parseInt(req.query.pagina, 10) || 1),
            porPagina: Math.min(50, Math.max(1, Number.parseInt(req.query.por_pagina, 10) || 20)),
        },
        seleccionar,
        emailAdmin: req.user.email,
    });

    if (!r.ok) {
        return res.status(r.error === 'No pertenecés a esta empresa.' ? 403 : 500).json({ success: false, error: r.error });
    }
    res.json({ success: true, candidatos: r.candidatos, cantidad: r.candidatos.length });
});

export default router;
