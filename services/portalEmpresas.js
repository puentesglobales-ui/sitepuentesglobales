/**
 * services/portalEmpresas.js
 *
 * Portal de empresas: publicar ofertas y ver candidatos.
 *
 * ── La regla, dicha una sola vez ────────────────────────────────────────
 * Una empresa ve candidatos SOLO si esa persona dio permiso de `compartir_cv`.
 * Ese permiso **no se filtra acá**: lo resuelve la vista `pg_candidatos_visibles`
 * en SQL. Este servicio consulta la vista y nunca `pg_perfiles` directamente.
 *
 * Por qué importa: si el filtro viviera en JavaScript, un `select('*')` de más
 * o un endpoint nuevo dejarían los CVs de todos expuestos. En SQL, el que no
 * dio permiso no existe.
 *
 * ── Y la otra: los accesos se auditan ───────────────────────────────────
 * Ver el CV de una persona es un acto que tiene que dejar rastro. `auditar()`
 * ya existe en el repo y se usa para esto.
 */
import { seleccionar as sel, insertar as ins, actualizar as act, auditar as aud } from './supabaseAdmin.js';

const PAIS_VALIDO = /^[a-z]{2}$/i;

/** Estados que puede fijar una empresa. 'rechazada' es solo del superadmin. */
const ESTADOS_EMPRESA = ['borrador', 'publicada', 'pausada', 'cerrada'];

/** ¿Este usuario pertenece a esta organización? */
export async function esMiembroOrg({ userId, orgId, seleccionar = sel }) {
    if (!userId || !orgId) return false;
    try {
        const filas = await seleccionar(
            'pg_org_miembros',
            `org_id=eq.${encodeURIComponent(orgId)}&user_id=eq.${encodeURIComponent(userId)}&select=rol&limit=1`,
        );
        return Array.isArray(filas) && filas.length > 0;
    } catch {
        // Ante la duda, NO. Un error de red no puede convertirse en acceso.
        return false;
    }
}

/**
 * Valida una oferta antes de guardarla. Devuelve { ok, error, datos }.
 */
export function validarOferta(datos = {}) {
    const titulo = String(datos.titulo ?? '').trim();
    if (titulo.length < 3 || titulo.length > 200) {
        return { ok: false, error: 'El título tiene que tener entre 3 y 200 caracteres.' };
    }

    const descripcion = String(datos.descripcion ?? '').trim();
    if (descripcion.length > 8000) {
        return { ok: false, error: 'La descripción es demasiado larga (máximo 8000 caracteres).' };
    }

    const pais = String(datos.pais ?? '').trim().toLowerCase();
    if (pais && !PAIS_VALIDO.test(pais)) {
        return { ok: false, error: 'El país tiene que ser un código de dos letras (de, es, gb…).' };
    }

    const moneda = String(datos.moneda ?? '').trim().toUpperCase();
    const salarioMin = datos.salario_min === undefined || datos.salario_min === '' ? null : Number(datos.salario_min);
    const salarioMax = datos.salario_max === undefined || datos.salario_max === '' ? null : Number(datos.salario_max);

    if (salarioMin !== null && (!Number.isFinite(salarioMin) || salarioMin < 0)) {
        return { ok: false, error: 'El salario mínimo no es un número válido.' };
    }
    if (salarioMax !== null && (!Number.isFinite(salarioMax) || salarioMax < 0)) {
        return { ok: false, error: 'El salario máximo no es un número válido.' };
    }
    if (salarioMin !== null && salarioMax !== null && salarioMax < salarioMin) {
        return { ok: false, error: 'El salario máximo no puede ser menor que el mínimo.' };
    }
    // Mismo criterio que en la búsqueda: un salario sin moneda no se puede comparar.
    if ((salarioMin !== null || salarioMax !== null) && !/^[A-Z]{3}$/.test(moneda)) {
        return { ok: false, error: 'Si ponés salario, indicá la moneda (EUR, GBP…).' };
    }

    const estado = ESTADOS_EMPRESA.includes(datos.estado) ? datos.estado : 'borrador';

    return {
        ok: true,
        error: null,
        datos: {
            titulo,
            descripcion: descripcion || null,
            pais: pais || null,
            ciudad: String(datos.ciudad ?? '').trim() || null,
            contrato_tiempo: ['full_time', 'part_time'].includes(datos.contrato_tiempo) ? datos.contrato_tiempo : 'unknown',
            contrato_tipo: ['permanent', 'contract', 'temporary'].includes(datos.contrato_tipo) ? datos.contrato_tipo : 'unknown',
            remoto: datos.remoto === true,
            salario_min: salarioMin,
            salario_max: salarioMax,
            moneda: moneda || null,
            idiomas: Array.isArray(datos.idiomas) ? datos.idiomas.slice(0, 5) : [],
            url_externa: String(datos.url_externa ?? '').trim() || null,
            email_contacto: String(datos.email_contacto ?? '').trim() || null,
            estado,
        },
    };
}

/** Alta o edición. `id` presente → actualiza (siempre filtrando por org). */
export async function guardarOferta({ orgId, userId, datos, id, insertar = ins, actualizar = act }) {
    const v = validarOferta(datos);
    if (!v.ok) return { ok: false, error: v.error };

    const fila = { ...v.datos, org_id: orgId, updated_at: new Date().toISOString() };
    if (fila.estado === 'publicada') fila.publicada_at = new Date().toISOString();

    try {
        if (id) {
            // El filtro incluye org_id: una empresa no puede editar la oferta de otra
            // aunque adivine el id.
            await actualizar('pg_ofertas_empresa', `id=eq.${Number(id)}&org_id=eq.${encodeURIComponent(orgId)}`, fila);
            return { ok: true, error: null, id: Number(id) };
        }
        const [creada] = await insertar('pg_ofertas_empresa', [{ ...fila, creada_por: userId }], { devolver: true });
        return { ok: true, error: null, oferta: creada };
    } catch (err) {
        return { ok: false, error: err.message };
    }
}

export async function listarOfertasEmpresa({ orgId, seleccionar = sel }) {
    return await seleccionar(
        'pg_ofertas_empresa',
        `org_id=eq.${encodeURIComponent(orgId)}&order=created_at.desc&select=*`,
    );
}

/** Cierra (no borra: el histórico sirve para las métricas). */
export async function cerrarOferta({ orgId, id, actualizar = act }) {
    if (!id) return { ok: false, error: 'Falta el id.' };
    try {
        await actualizar(
            'pg_ofertas_empresa',
            `id=eq.${Number(id)}&org_id=eq.${encodeURIComponent(orgId)}`,
            { estado: 'cerrada', updated_at: new Date().toISOString() },
        );
        return { ok: true, error: null };
    } catch (err) {
        return { ok: false, error: err.message };
    }
}

/**
 * Query de candidatos visibles. Pura, para poder testearla.
 * SIEMPRE contra la vista, nunca contra pg_perfiles.
 */
export function queryCandidatos({ pais, puesto, pagina = 1, porPagina = 20 } = {}) {
    const partes = ['select=*'];

    if (pais && PAIS_VALIDO.test(pais)) partes.push(`paises=cs.{${String(pais).toLowerCase()}}`);

    if (puesto) {
        const limpio = String(puesto).replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
        if (limpio) partes.push(`puesto=ilike.*${encodeURIComponent(limpio)}*`);
    }

    partes.push('order=updated_at.desc');
    partes.push(`limit=${porPagina}`);
    partes.push(`offset=${(pagina - 1) * porPagina}`);
    return partes.join('&');
}

/**
 * Lista candidatos visibles para una organización.
 * Verifica pertenencia y audita el acceso.
 */
export async function listarCandidatos({
    userId,
    orgId,
    filtros = {},
    seleccionar = sel,
    registrar = aud,
    emailAdmin = null,
}) {
    const miembro = await esMiembroOrg({ userId, orgId, seleccionar });
    if (!miembro) return { ok: false, error: 'No pertenecés a esta empresa.', candidatos: [] };

    try {
        const candidatos = await seleccionar('pg_candidatos_visibles', queryCandidatos(filtros));

        // Ver el CV de alguien deja rastro. Si falla la auditoría, el acceso ya
        // ocurrió: se registra en el log y se sigue, no se le miente al usuario.
        try {
            await registrar(emailAdmin || `org:${orgId}`, 'listar_candidatos', null, {
                org_id: orgId,
                filtros,
                cantidad: Array.isArray(candidatos) ? candidatos.length : 0,
            });
        } catch (err) {
            console.error('No se pudo auditar el acceso a candidatos:', err.message);
        }

        return { ok: true, error: null, candidatos: Array.isArray(candidatos) ? candidatos : [] };
    } catch (err) {
        return { ok: false, error: err.message, candidatos: [] };
    }
}
