/**
 * services/alertas.js
 *
 * Alertas de ofertas por email.
 *
 * ── Las tres reglas que definen esto ────────────────────────────────────
 *
 * 1. NADIE recibe emails sin confirmar la dirección. Si no, cualquiera anota
 *    el mail de otro y lo suscribe: spam enviado desde tu dominio, con tu
 *    reputación. Por eso cada alta nace `confirmada_at = NULL` con un token.
 *
 * 2. Una oferta NO se repite. `pg_alerta_enviadas` recuerda qué se mandó; sin
 *    eso, el resumen semanal manda las mismas 20 ofertas todas las semanas y el
 *    usuario se da de baja en la tercera.
 *
 * 3. La alerta reusa los filtros de la búsqueda (`validarFiltros`), así el
 *    formulario y la API no pueden divergir.
 *
 * Todas las funciones reciben sus helpers inyectados: se testean sin base.
 */
import { validarFiltros, construirQuery } from './ofertasBusqueda.js';
import { seleccionar as sel, insertar as ins, actualizar as act } from './supabaseAdmin.js';

export const MAX_POR_RESUMEN = 20;

// Cuántos IDs enviados se excluyen en la consulta. Con más, el filtro de
// PostgREST se vuelve enorme; los más viejos importan menos porque la oferta
// ya quedó vieja y no entra por fecha.
export const MAX_EXCLUIDOS = 200;

/** Token de confirmación: 32 hex. */
export function generarToken() {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Valida el cuerpo del alta.
 * Devuelve { ok, error, alerta }.
 */
export function validarAlerta(body = {}) {
    const email = String(body.email ?? '').trim().toLowerCase();

    // Validación deliberadamente simple: la única prueba real es que llegue el
    // mail de confirmación. Un regex "perfecto" de emails no existe.
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        return { ok: false, error: 'El email no parece válido.' };
    }

    const frecuencia = body.frecuencia === 'diaria' ? 'diaria' : 'semanal';
    const hora = Number.parseInt(body.hora_local, 10);
    const horaLocal = Number.isFinite(hora) && hora >= 0 && hora <= 23 ? hora : 9;

    // Reusa la validación de la búsqueda: mismos filtros, mismas reglas.
    const { filtros } = validarFiltros(body.filtros || {});

    // Una alerta sin ningún filtro es "mandame todo el portal cada semana":
    // ni útil para el usuario ni sano para el dominio.
    const util = Object.keys(filtros).some(k => ['pais', 'q', 'idioma', 'contrato', 'tipo'].includes(k));
    if (!util) {
        return { ok: false, error: 'Elegí al menos un país o una profesión para la alerta.' };
    }

    return { ok: true, error: null, alerta: { email, filtros, frecuencia, hora_local: horaLocal } };
}

/** Alta. Nace sin confirmar. */
export async function crearAlerta({ userId, alerta, insertar = ins }) {
    const token = generarToken();
    const fila = {
        user_id: userId,
        email: alerta.email,
        filtros: alerta.filtros,
        frecuencia: alerta.frecuencia,
        hora_local: alerta.hora_local,
        confirm_token: token,
    };
    const [guardada] = await insertar('pg_alertas', [fila], { devolver: true });
    return { alerta: guardada, token };
}

/** Confirma por token. Devuelve { ok, error, alerta }. */
export async function confirmarAlerta({ token, seleccionar = sel, actualizar = act }) {
    const t = String(token ?? '').trim();
    if (!t) return { ok: false, error: 'Falta el token.' };

    const encontradas = await seleccionar('pg_alertas', `confirm_token=eq.${encodeURIComponent(t)}&select=id,confirmada_at`);
    const fila = (encontradas || [])[0];
    if (!fila) return { ok: false, error: 'El enlace no es válido o ya se usó.' };

    if (!fila.confirmada_at) {
        // Se borra el token al confirmar: el enlace no puede reusarse.
        await actualizar('pg_alertas', `id=eq.${fila.id}`, { confirmada_at: new Date().toISOString(), confirm_token: null });
    }
    return { ok: true, error: null, alerta: fila };
}

export async function listarAlertas({ userId, seleccionar = sel }) {
    return await seleccionar('pg_alertas', `user_id=eq.${encodeURIComponent(userId)}&order=creada_at.desc&select=*`);
}

export async function bajaAlerta({ userId, id, actualizar = act }) {
    if (!id) return { ok: false, error: 'Falta el id.' };
    // El filtro incluye user_id: sin eso, cualquiera borra la alerta de otro.
    await actualizar('pg_alertas', `id=eq.${Number(id)}&user_id=eq.${encodeURIComponent(userId)}`, { activa: false });
    return { ok: true, error: null };
}

/**
 * Arma la query de ofertas para una alerta, excluyendo las ya enviadas.
 * Devuelve el string de PostgREST.
 */
export function queryParaAlerta(alerta, enviadas = []) {
    const qs = construirQuery({ filtros: alerta.filtros || {}, pagina: 1, porPagina: MAX_POR_RESUMEN });
    if (!enviadas.length) return qs;

    const ids = enviadas.slice(0, MAX_EXCLUIDOS).map(Number).filter(Number.isFinite);
    if (!ids.length) return qs;
    return `${qs}&id=not.in.(${ids.join(',')})`;
}

/**
 * Junta las ofertas nuevas de una alerta.
 * Devuelve { ofertas, error }.
 */
export async function ofertasParaAlerta({ alerta, seleccionar = sel }) {
    try {
        const enviadas = await seleccionar('pg_alerta_enviadas', `alerta_id=eq.${Number(alerta.id)}&select=oferta_id`);
        const ids = (enviadas || []).map(r => r.oferta_id);
        const filas = await seleccionar('pg_ofertas', queryParaAlerta(alerta, ids));
        return { ofertas: Array.isArray(filas) ? filas.slice(0, MAX_POR_RESUMEN) : [], error: null };
    } catch (err) {
        return { ofertas: [], error: err.message };
    }
}

/** Marca como enviadas. Se llama DESPUÉS de que el mail salió. */
export async function marcarEnviadas({ alertaId, ofertaIds, insertar = ins }) {
    const ids = (ofertaIds || []).map(Number).filter(Number.isFinite);
    if (!ids.length) return { ok: true, cantidad: 0 };

    const filas = ids.map(oferta_id => ({ alerta_id: Number(alertaId), oferta_id }));
    await insertar('pg_alerta_enviadas', filas);
    return { ok: true, cantidad: filas.length };
}

/** Texto del resumen. Se arma acá para poder testearlo sin mandar mails. */
export function armarResumen({ alerta, ofertas = [] }) {
    const titulo = `Puentes Globales — ${ofertas.length} oferta${ofertas.length === 1 ? '' : 's'} para vos`;
    const lineas = ofertas.map((o, i) => {
        const empresa = o.empresa ? ` · ${o.empresa}` : '';
        const lugar = o.ubicacion ? ` (${o.ubicacion})` : '';
        // La visa se nombra distinto según la confianza: no se afirma
        // "patrocina" cuando solo la menciona.
        const visa = o.visa_patrocinio
            ? (Number(o.visa_confianza) >= 0.9 ? ' · patrocina visa' : ' · menciona visa')
            : '';
        return `${i + 1}. ${o.titulo}${empresa}${lugar}${visa}\n   ${o.url || ''}`;
    });

    const texto = [
        titulo,
        '',
        ...lineas,
        '',
        '—',
        'Recibís esto porque activaste una alerta en Puentes Globales.',
    ].join('\n');

    return { asunto: titulo, texto };
}
