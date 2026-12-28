/**
 * services/ofertasSync.js
 *
 * Sincronización de ofertas: adaptadores → `pg_ofertas`.
 *
 * Hasta ahora `GET /api/v1/search` llamaba a Adzuna y a los RSS EN VIVO en cada
 * búsqueda. Eso impide filtrar y alertar, y castiga la cuota de Adzuna.
 *
 * Este módulo NO hace HTTP ni habla con la base por su cuenta: recibe `buscar`
 * y `cliente` inyectados. Así se puede testear entero sin red y sin Supabase.
 *
 * ── La regla de la cuota ─────────────────────────────────────────────────
 * El sync NO recorre el producto cartesiano de destinos × profesiones. Recibe
 * una lista acotada de consultas (las que aparecieron en búsquedas reales) y
 * corta en `maxConsultas`. Sin ese tope, un sync cada 15 minutos con 20
 * destinos y 50 profesiones son 6.000 requests por hora a Adzuna.
 */

/** Separa 'adzuna_12345' en { fuente: 'adzuna', fuenteId: '12345' }. */
export function partirId(id) {
    const s = String(id || '');
    const corte = s.indexOf('_');
    if (corte <= 0) return { fuente: 'desconocida', fuenteId: s || 'sin-id' };
    return { fuente: s.slice(0, corte).toLowerCase(), fuenteId: s.slice(corte + 1) };
}

// El texto de una oferta lo escribe un tercero: es entrada NO confiable.
// Se pasa por el sanitizador antes de guardarlo o de dárselo a un modelo.
import { sanitizarOferta } from './sanitizarOferta.js';

// ── Inferencia de visa ───────────────────────────────────────────────────
// La visa NO viene como campo en ninguna fuente. Se infiere del texto, y por
// eso se guarda con confianza: mostrar "patrocina visa" con 0.4 de confianza
// es engañar al candidato, y en un portal de migración es el peor error.
const VISA_FUERTE = [
    /visa\s+sponsorship\s+(?:is\s+)?(?:available|provided|offered)/i,
    /we\s+(?:can\s+|will\s+)?sponsor\s+(?:a\s+)?(?:work\s+)?visa/i,
    /sponsorship\s+available/i,
    /visado\s+(?:patrocinado|a\s+cargo)/i,
    /patrocinio\s+de\s+visa/i,
    /visum\s*sponsoring/i,
    /titre\s+de\s+s[ée]jour\s+(?:pris\s+en\s+charge|fourni)/i,
];

const VISA_MEDIA = [
    /\bsponsorship\b/i,
    /\bvisa\s+support\b/i,
    /\bwork\s+permit\b/i,
    /\bpermiso\s+de\s+trabajo\b/i,
    /\brelocation\s+(?:package|support)\b/i,
];

const VISA_NEGADA = [
    /no\s+(?:visa\s+)?sponsorship/i,
    /(?:cannot|can\s*not|unable\s+to)\s+sponsor/i,
    /sin\s+patrocinio/i,
    /no\s+se\s+patrocina/i,
    /keine\s+visum/i,
];

/**
 * Devuelve { patrocinio, confianza }.
 * Negación explícita gana siempre: si el aviso dice "no sponsorship", no importa
 * que en otra parte del texto aparezca la palabra "sponsorship".
 */
export function inferirVisa(texto) {
    const t = String(texto || '');
    if (!t.trim()) return { patrocinio: false, confianza: 0 };

    if (VISA_NEGADA.some(re => re.test(t))) return { patrocinio: false, confianza: 0.05 };
    if (VISA_FUERTE.some(re => re.test(t))) return { patrocinio: true, confianza: 0.95 };
    if (VISA_MEDIA.some(re => re.test(t))) return { patrocinio: true, confianza: 0.55 };
    return { patrocinio: false, confianza: 0 };
}

/** Remoto por palabras del título/ubicación/descripción. */
const REMOTO_RE = /\b(remoto|remote|home\s*office|teletrabajo|telework|télétravail|fernarbeit|100\s*%\s*remote)\b/i;
export function inferirRemoto(oferta) {
    return REMOTO_RE.test(`${oferta.title || ''} ${oferta.location || ''} ${oferta.description || ''}`);
}

/** Solo acepta los valores que permite el CHECK de la migración. */
function unoDe(valor, permitidos) {
    const v = String(valor || '').toLowerCase().trim();
    return permitidos.includes(v) ? v : 'unknown';
}

function numero(valor) {
    if (valor === null || valor === undefined) return null;
    const n = Number(valor);
    return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Convierte una oferta tal como la devuelve un adaptador al formato de
 * `pg_ofertas`. Función pura: sin red, sin base, sin efectos.
 *
 * `contexto` trae lo que el adaptador no sabe: { pais, idiomas }.
 */
export function normalizarOferta(oferta, contexto = {}) {
    const { fuente, fuenteId } = partirId(oferta?.id);

    // Sanitizar ANTES de cualquier otra cosa: el título y la descripción son
    // texto de un tercero, y es lo que después se le pasa al modelo.
    const sano = sanitizarOferta({
        titulo: String(oferta?.title || '').trim(),
        descripcion: String(oferta?.description || ''),
    });
    if (!sano.titulo) return null; // sin título no hay oferta útil: se descarta

    const titulo = sano.titulo;

    const textoParaVisa = `${titulo} ${sano.descripcion}`;
    const visa = inferirVisa(textoParaVisa);

    const fecha = oferta?.created_at ? new Date(oferta.created_at) : null;

    const salarioMin = numero(oferta?.salario_min);
    const salarioMax = numero(oferta?.salario_max);

    return {
        fuente,
        fuente_id: fuenteId,
        titulo: titulo.slice(0, 300),
        empresa: (oferta?.company || '').trim() || null,
        ubicacion: (oferta?.location || '').trim() || null,
        pais: contexto.pais || oferta?.pais || null,
        descripcion: sano.descripcion || null,
        url: oferta?.url || null,
        // El aviso tenía marcas de inyección: se guardó neutralizado y queda
        // marcado para revisión. No se descarta: un falso positivo no debe
        // hacer desaparecer una oferta buena.
        sospechosa: sano.sospechosa,

        // Salario con su moneda. Sin la moneda, "40.000" no significa nada.
        salario_min: salarioMin,
        salario_max: salarioMax,
        moneda: oferta?.moneda || null,
        // Los adaptadores devuelven importes anuales por convención.
        salario_periodo: (salarioMin || salarioMax) ? 'year' : 'unknown',
        // true = el importe lo estimó el portal, no lo publicó la empresa.
        salario_estimado: oferta?.salario_estimado === true,

        contrato_tiempo: unoDe(oferta?.contrato_tiempo, ['full_time', 'part_time', 'unknown']),
        contrato_tipo: unoDe(oferta?.contrato_tipo, ['permanent', 'contract', 'temporary', 'unknown']),
        remoto: inferirRemoto(oferta),
        idiomas: Array.isArray(contexto.idiomas) ? contexto.idiomas : [],
        visa_patrocinio: visa.patrocinio,
        visa_confianza: visa.confianza,
        publicado_at: fecha && !Number.isNaN(fecha.getTime()) ? fecha.toISOString() : null,
    };
}

/** Saca duplicados del lote por (fuente, fuente_id). El último gana. */
export function deduplicar(filas) {
    const mapa = new Map();
    for (const f of filas) {
        if (!f) continue;
        mapa.set(`${f.fuente}|${f.fuente_id}`, f);
    }
    return [...mapa.values()];
}

/**
 * Upsert en `pg_ofertas`. `ultima_vez` se refresca en cada pasada: es lo que
 * permite distinguir "sigue publicada" de "la fuente dejó de devolverla".
 *
 * Devuelve { guardadas, error }.
 */
export async function persistirOfertas(cliente, filas, ahora = new Date()) {
    if (!filas.length) return { guardadas: 0, error: null };

    const conMarca = filas.map(f => ({ ...f, ultima_vez: ahora.toISOString(), activa: true }));

    const { error } = await cliente
        .from('pg_ofertas')
        .upsert(conMarca, { onConflict: 'fuente,fuente_id' });

    if (error) return { guardadas: 0, error };
    return { guardadas: conMarca.length, error: null };
}

/**
 * Marca inactivas las ofertas que ninguna fuente volvió a devolver desde
 * `desde`. NO se borran: si se borran, al reaparecer entran como nuevas y
 * duplican las alertas ya enviadas.
 */
export async function marcarInactivas(cliente, desde) {
    const { error } = await cliente
        .from('pg_ofertas')
        .update({ activa: false })
        .lt('ultima_vez', desde.toISOString())
        .eq('activa', true);
    return { error };
}

/**
 * La sincronización completa, acotada.
 *
 * `consultas`: [{ destino, pais, idiomas, termino }]
 * `buscar`: inyectable (por defecto la del AdapterManager real).
 */
export async function sincronizar({
    cliente,
    consultas,
    buscar,
    maxConsultas = 12,
    ahora = new Date(),
    diasParaInactivar = 3,
}) {
    const lote = consultas.slice(0, maxConsultas);
    const resultados = { consultas: 0, ofertas: 0, guardadas: 0, inactivadas: false, errores: [] };

    const filas = [];
    for (const c of lote) {
        resultados.consultas++;
        try {
            // `terminos` se pasa cuando la consulta los trae (el runner los arma
            // por idioma): los adaptadores los usan para buscar mejor que con
            // una sola palabra.
            const respuesta = await buscar(c.termino || '', c.pais || '', {
                destino: c.destino,
                terminos: c.terminos || null,
                excluir: c.excluir || null,
            });
            // El AdapterManager devuelve { jobs, interpretacion }; recorrer ese objeto como si
            // fuera una lista fallaba en todas las consultas y la base quedaba vacía.
            const encontradas = Array.isArray(respuesta) ? respuesta : respuesta?.jobs || [];
            for (const o of encontradas) {
                if (o.noGuardar) continue; // la fuente no permite almacenarla: se muestra solo en vivo
                const n = normalizarOferta(o, { pais: c.pais, idiomas: c.idiomas });
                if (n) filas.push(n);
            }
        } catch (err) {
            // Una fuente caída no aborta el sync: se anota y se sigue.
            resultados.errores.push(`${c.destino || c.pais}: ${err.message}`);
        }
    }

    resultados.ofertas = filas.length;
    const limpias = deduplicar(filas);

    const { guardadas, error } = await persistirOfertas(cliente, limpias, ahora);
    if (error) {
        resultados.errores.push(`upsert: ${error.message || error}`);
    } else {
        resultados.guardadas = guardadas;
    }

    const desde = new Date(ahora.getTime() - diasParaInactivar * 24 * 60 * 60 * 1000);
    const { error: errInact } = await marcarInactivas(cliente, desde);
    if (errInact) resultados.errores.push(`inactivar: ${errInact.message || errInact}`);
    else resultados.inactivadas = true;

    return resultados;
}
