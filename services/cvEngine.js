/**
 * services/cvEngine.js
 *
 * Une el CV adaptado con el proveedor de IA real y con la base.
 *
 * Este archivo es el único que sabe de las tres cosas a la vez: el perfil que
 * vive en Supabase, el modelo, y las reglas de `cvAdaptado`. Así el resto del
 * código se testea sin ninguna de las tres.
 */
import { generarCVAdaptado, revisarCV } from './cvAdaptado.js';
import { verificarATS, palabrasClaveDeOferta } from './cvAts.js';
import { llamarLLM, proveedorDisponible } from './llm.js';
import { seleccionar as sel } from './supabaseAdmin.js';

/** Trae el perfil del candidato. */
export async function perfilDe(userId, { seleccionar = sel } = {}) {
    const filas = await seleccionar(
        'pg_perfiles',
        `user_id=eq.${encodeURIComponent(userId)}&select=*&limit=1`,
    );
    return Array.isArray(filas) && filas.length ? filas[0] : null;
}

/**
 * Genera el CV adaptado a una oferta.
 *
 * Orden: perfil → redactor (con validación contra el perfil) → revisor → ATS.
 *
 * Si el modelo no está configurado, o si el CV no pasa la validación, **no hay
 * CV**: se devuelve el motivo. Un CV inventado es peor que ninguno.
 */
export async function adaptarA({ userId, oferta, llamar = llamarLLM, seleccionar = sel } = {}) {
    if (!proveedorDisponible()) {
        return { ok: false, error: 'El CV con IA no está configurado todavía.', codigo: 'sin_ia' };
    }
    if (!oferta || !String(oferta.titulo ?? '').trim()) {
        return { ok: false, error: 'Falta la oferta a la que adaptar el CV.', codigo: 'sin_oferta' };
    }

    let perfil;
    try {
        perfil = await perfilDe(userId, { seleccionar });
    } catch (err) {
        return { ok: false, error: `No se pudo leer el perfil: ${err.message}`, codigo: 'perfil' };
    }

    if (!perfil) {
        return { ok: false, error: 'Completá tu perfil antes de generar un CV adaptado.', codigo: 'sin_perfil' };
    }
    if (perfil.completado === false) {
        return { ok: false, error: 'Tu perfil está incompleto: completalo para que el CV no tenga huecos.', codigo: 'perfil_incompleto' };
    }

    const generado = await generarCVAdaptado({
        perfil,
        oferta,
        redactor: (prompt) => llamar(prompt, { json: true }),
    });

    if (!generado.ok) {
        return { ok: false, error: generado.error, codigo: 'invencion' };
    }

    // Segunda pasada. No bloquea la entrega si el revisor falla, pero si dice
    // que hay algo inventado, el CV no se entrega.
    const revision = await revisarCV({
        perfil,
        oferta,
        cv: generado.cv,
        revisor: (prompt) => llamar(prompt, { json: true }),
    });

    if (!revision.ok) {
        return {
            ok: false,
            error: 'El revisor encontró datos que no están en tu perfil. Revisá tu perfil o probá de nuevo.',
            codigo: 'revision',
            problemas: revision.problemas,
        };
    }

    // El texto que se le pasa al ATS se arma desde el JSON, no desde el modelo.
    const texto = textoPlanoDe(generado.cv);
    const ats = verificarATS({ texto, palabrasClave: palabrasClaveDeOferta(oferta) });

    return {
        ok: true,
        cv: generado.cv,
        texto,
        ats,
        problemas_del_revisor: revision.problemas,
        revision_omitida: revision.omitido || null,
    };
}

/** Convierte el CV estructurado a texto plano, para el ATS y para imprimir. */
export function textoPlanoDe(cv = {}) {
    const lineas = [];
    if (cv.resumen) lineas.push(cv.resumen, '');

    if (Array.isArray(cv.experiencias) && cv.experiencias.length) {
        lineas.push('Experiencia laboral');
        for (const e of cv.experiencias) {
            const fechas = [e.desde, e.hasta].filter(Boolean).join(' - ');
            lineas.push(`${fechas} · ${e.empresa || ''} · ${e.cargo || ''}`.trim());
            for (const logro of Array.isArray(e.logros) ? e.logros : []) lineas.push(`- ${logro}`);
        }
        lineas.push('');
    }

    if (Array.isArray(cv.habilidades) && cv.habilidades.length) {
        lineas.push('Habilidades', cv.habilidades.join(', '), '');
    }

    if (Array.isArray(cv.idiomas) && cv.idiomas.length) {
        lineas.push('Idiomas', cv.idiomas.map(i => `${i.idioma || ''} ${i.nivel || ''}`.trim()).join(' · '), '');
    }

    return lineas.join('\n').trim();
}

/** Verificación ATS sola, sin IA. Funciona aunque no haya proveedor. */
export function verificar({ texto, oferta } = {}) {
    return verificarATS({ texto, palabrasClave: palabrasClaveDeOferta(oferta || {}) });
}
