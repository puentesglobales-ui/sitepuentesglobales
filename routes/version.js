import { Router } from 'express';
import { proveedoresDisponibles, modelosConfigurados } from '../services/llm.js';

/**
 * GET /api/v1/version
 *
 * Devuelve el commit que está corriendo producción.
 *
 * ── Para qué sirve ─────────────────────────────────────────────────────
 * Un deploy de Render es de un COMMIT COMPLETO, no de archivos sueltos. Así que
 * comparar el commit desplegado con el local responde de una sola vez la
 * pregunta "¿subieron todos los parches?".
 *
 * Sin esto, la única forma de verificarlo es probar función por función, y eso
 * siempre deja algo sin probar.
 *
 * ── Qué NO devuelve ────────────────────────────────────────────────────
 * Nada sensible: ni variables, ni claves, ni rutas internas. El hash de un
 * commit público no es un secreto (está en GitHub), y la hora de arranque solo
 * dice cuándo se reinició el servicio.
 */
const router = Router();

// Render la setea en cada deploy. En local no existe.
const COMMIT = (process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || '').trim() || null;
const RAMA = (process.env.RENDER_GIT_BRANCH || '').trim() || null;
const ARRANQUE = new Date().toISOString();

router.get('/', (req, res) => {
    res.json({
        success: true,
        commit: COMMIT,
        rama: RAMA,
        arrancado: ARRANQUE,
        node: process.version,
        // Lo que se puede usar sin configurar nada, para que el panel no
        // ofrezca botones que van a fallar.
        capacidades: {
            ofertas: true,
            alertas: true,
            portal: true,
            cv_ats: true,
            // Basta con UNO de los tres proveedores: la cascada se encarga del resto.
            cv_ia: proveedoresDisponibles().length > 0,
            cv_proveedores: proveedoresDisponibles(),
            cv_modelos: modelosConfigurados(),
            cron: Boolean((process.env.OFERTAS_SYNC_TOKEN || '').trim()),
            email: Boolean((process.env.RESEND_API_KEY || '').trim() && (process.env.EMAIL_FROM || '').trim()),
        },
    });
});

export default router;
