/**
 * Fuentes que se cargan una vez por día en la base propia y NO se consultan en vivo:
 *  - TheirStack cobra 1 crédito por oferta devuelta: en vivo, unas pocas visitas agotan el plan.
 *  - NAV (Noruega) no es un buscador: es un listado de altas y bajas que hay que seguir.
 * Apagadas hasta cargar su clave. Si una falla, no afecta a la otra ni al sync de siempre.
 */
import { DESTINOS } from './destinos.js';
import { PROFESIONES } from './profesiones.js';
import { DESTINOS_SYNC } from './ofertasRunner.js';
import { normalizarOferta, deduplicar } from './ofertasSync.js';
import { seleccionar as seleccionarReal, upsert as upsertReal, actualizar as actualizarReal } from './supabaseAdmin.js';
import { normalizar } from './destinos.js';

const HORA = 60 * 60 * 1000;
const env = n => (process.env[n] || '').trim();
const recorte = (t, max = 600) => { const s = String(t || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); return s.length > max ? `${s.slice(0, max)}…` : s; };

/** La visa y el remoto se deducen del aviso completo; en la base se guarda el resumen. */
function fila(oferta, contexto) {
    const f = normalizarOferta(oferta, contexto);
    return f && f.url ? { ...f, descripcion: recorte(f.descripcion) || null } : null;
}

/* ─── TheirStack ─────────────────────────────────────────────────────────── */

const POR_CONSULTA = 5;
const GRUPOS = 5;
const estado = (lista, opciones) => (lista || []).find(e => opciones.includes(e)) || null;

/** Cuántas ofertas por día. 45 × 31 = 1.395: entra en el plan de 1.500 créditos por mes. */
export function cupoTheirStack() {
    const n = Number.parseInt(env('THEIRSTACK_POR_DIA'), 10);
    return Number.isFinite(n) ? Math.min(500, Math.max(POR_CONSULTA, n)) : 45;
}

/**
 * Qué se pide hoy: cada consulta es un país × un grupo de profesiones mezcladas, y el turno
 * avanza por día. Así ningún país ni oficio se queda con todo el cupo.
 */
export function planTheirStack(cupo, ahora = new Date()) {
    // El grupo corre junto con el país para que un mismo día toque países y grupos distintos.
    const pares = [];
    for (let g = 0; g < GRUPOS; g++) DESTINOS_SYNC.forEach((pais, i) => pares.push({ pais, grupo: (g + i) % GRUPOS }));
    const porDia = Math.min(pares.length, Math.floor(cupo / POR_CONSULTA));
    const inicio = (Math.floor(ahora.getTime() / (24 * HORA)) * porDia) % pares.length;
    return {
        consultas: Array.from({ length: porDia }, (_, i) => pares[(inicio + i) % pares.length]),
        vueltaDias: Math.ceil(pares.length / porDia)
    };
}

export function cuerpoTheirStack({ pais, grupo }, vueltaDias, ahora = new Date()) {
    const profesiones = PROFESIONES.filter((_, i) => i % GRUPOS === grupo);
    const titulos = profesiones.flatMap(p => DESTINOS[pais].idiomas.flatMap(l => (p.terminos[l] || []).slice(0, 2)));
    const excluir = [...new Set(profesiones.flatMap(p => p.excluir || []))];
    return {
        page: 0,
        limit: POR_CONSULTA,
        job_country_code_or: [pais.toUpperCase()],
        job_title_or: [...new Set(titulos)].filter(t => !t.includes(',')),
        ...(excluir.length ? { job_title_not: excluir } : {}),
        posted_at_max_age_days: 14,
        // Solo lo que apareció desde la vuelta anterior: pedir dos veces la misma oferta se cobra dos veces.
        discovered_at_gte: new Date(ahora.getTime() - vueltaDias * 24 * HORA).toISOString()
    };
}

export function ofertaTheirStack(j) {
    const lugar = j.locations?.[0];
    return {
        id: `theirstack_${j.id}`,
        title: j.job_title,
        company: j.company_object?.name || j.company || '',
        location: lugar?.display_name || lugar?.name || (typeof j.location === 'string' ? j.location : ''),
        description: `${j.remote ? 'Remote. ' : ''}${j.description || ''}`,
        url: j.final_url || j.url,
        created_at: j.date_posted,
        moneda: j.salary_currency || null,
        // Sin moneda el importe no significa nada y el filtro de salario mentiría.
        salario_min: j.salary_currency ? j.min_annual_salary : null,
        salario_max: j.salary_currency ? j.max_annual_salary : null,
        contrato_tiempo: estado(j.employment_statuses, ['full_time', 'part_time']),
        contrato_tipo: estado(j.employment_statuses, ['contract', 'temporary'])
    };
}

export async function cargarTheirStack({ ahora = new Date(), seleccionar = seleccionarReal, upsert = upsertReal, pausaMs = 350 } = {}) {
    const clave = env('THEIRSTACK_API_KEY');
    if (!clave) return { fuente: 'theirstack', estado: 'sin_clave' };
    // El freno está en la base: sobrevive a los reinicios y cuida los créditos si el cron se repite.
    const [ultima] = await seleccionar('pg_ofertas', 'select=ultima_vez&fuente=eq.theirstack&order=ultima_vez.desc&limit=1');
    if (ultima && ahora - new Date(ultima.ultima_vez) < 20 * HORA) return { fuente: 'theirstack', estado: 'ya_cargada_hoy' };

    const { consultas, vueltaDias } = planTheirStack(cupoTheirStack(), ahora);
    const filas = [], errores = [];
    let creditos = 0;
    for (const c of consultas) {
        try {
            const res = await fetch('https://api.theirstack.com/v1/jobs/search', {
                method: 'POST',
                headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(cuerpoTheirStack(c, vueltaDias, ahora)),
                signal: AbortSignal.timeout(15000)
            });
            if (!res.ok) {
                errores.push(`${c.pais}: HTTP ${res.status}`);
                if ([401, 402, 403, 429].includes(res.status)) break; // clave, créditos o límite: insistir no ayuda
                continue;
            }
            const datos = (await res.json()).data || [];
            creditos += datos.length;
            for (const j of datos) filas.push(fila(ofertaTheirStack(j), { pais: c.pais, idiomas: DESTINOS[c.pais].idiomas }));
        } catch (err) {
            errores.push(`${c.pais}: ${err.message}`);
        }
        if (pausaMs) await new Promise(r => setTimeout(r, pausaMs));
    }
    const limpias = deduplicar(filas).map(f => ({ ...f, ultima_vez: ahora.toISOString(), activa: true }));
    if (limpias.length) await upsert('pg_ofertas', limpias, 'fuente,fuente_id');
    return { fuente: 'theirstack', estado: errores.length && !limpias.length ? 'error' : 'ok', creditos, guardadas: limpias.length, errores };
}

/* ─── NAV (Noruega) ──────────────────────────────────────────────────────── */

const NAV = 'https://pam-stilling-feed.nav.no';
const MAX_PAGINAS = 60;
const MAX_DETALLES = 150;

const escapar = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Los términos cortos ("lege") van como palabra entera: si no, "kollega" sería un médico.
const PATRON_NO = new RegExp(PROFESIONES.flatMap(p => p.terminos.no || []).map(normalizar)
    .map(t => t.length < 6 ? `(?<![\\p{L}])${escapar(t)}(?![\\p{L}])` : escapar(t)).join('|'), 'u');
export const interesaNav = titulo => PATRON_NO.test(normalizar(titulo));

export function ofertaNav(uuid, ad) {
    const lugar = ad.workLocations?.[0] || {};
    const web = [ad.applicationUrl, ad.link, ad.sourceurl].find(u => /^https?:\/\//i.test(u || ''));
    return {
        id: `nav_${uuid}`,
        title: ad.title,
        company: ad.employer?.name || '',
        location: [lugar.city || lugar.municipal, lugar.county].filter(Boolean).join(', ') || 'Noruega',
        description: ad.description,
        url: web || `https://arbeidsplassen.nav.no/stillinger/stilling/${uuid}`,
        created_at: ad.published,
        contrato_tiempo: /heltid/i.test(ad.extent || '') ? 'full_time' : /deltid/i.test(ad.extent || '') ? 'part_time' : null,
        contrato_tipo: /fast/i.test(ad.engagementtype || '') ? 'permanent' : /vikariat|engasjement|sesong/i.test(ad.engagementtype || '') ? 'temporary' : null
    };
}

export async function cargarNav({ ahora = new Date(), seleccionar = seleccionarReal, upsert = upsertReal, actualizar = actualizarReal } = {}) {
    const clave = env('NAV_FEED_TOKEN');
    if (!clave) return { fuente: 'nav', estado: 'sin_clave' };
    const pedir = async (ruta, extra = {}) => {
        // Solo rutas del propio NAV: la dirección viene en la respuesta y el pedido lleva la clave.
        const url = new URL(ruta, NAV);
        if (url.origin !== NAV) throw new Error('enlace fuera de NAV');
        const res = await fetch(url, { headers: { Authorization: `Bearer ${clave}`, Accept: 'application/json', ...extra }, signal: AbortSignal.timeout(15000) });
        if (res.status === 304) return null;
        if ([404, 410].includes(res.status)) return null; // aviso retirado: se saltea
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
    };

    // Se retoma desde el último aviso guardado. `ultima_vez` es la fecha del aviso en NAV, no la
    // de la corrida: si se corta por el tope, la próxima sigue donde quedó sin saltearse nada.
    const [ultima] = await seleccionar('pg_ofertas', 'select=ultima_vez&fuente=eq.nav&order=ultima_vez.desc&limit=1');
    const desde = ultima ? new Date(ultima.ultima_vez) : new Date(ahora.getTime() - 48 * HORA);

    // Un aviso puede aparecer varias veces en el listado: vale solo su último estado.
    const avisos = new Map();
    let pagina = await pedir('/api/v1/feed', { 'If-Modified-Since': desde.toUTCString() });
    for (let n = 1; pagina; n++) {
        for (const i of pagina.items || []) {
            const e = i._feed_entry || {}, uuid = e.uuid || i.id, fecha = new Date(e.sistEndret || i.date_modified);
            if (!uuid || Number.isNaN(fecha.getTime()) || fecha < desde) continue;
            avisos.delete(uuid);
            avisos.set(uuid, { uuid, url: i.url, titulo: e.title || i.title || '', activo: e.status === 'ACTIVE', fecha });
        }
        if (n >= MAX_PAGINAS || !pagina.next_id || !pagina.next_url) break;
        pagina = await pedir(pagina.next_url);
    }

    // Primero las bajas: las condiciones de NAV exigen dejar de mostrar los avisos cerrados.
    const orden = [...avisos.values()].sort((a, b) => a.fecha - b.fecha);
    const bajas = orden.filter(a => !a.activo && /^[\w-]+$/.test(a.uuid)).map(a => a.uuid);
    for (let i = 0; i < bajas.length; i += 100) {
        await actualizar('pg_ofertas', `fuente=eq.nav&activa=eq.true&fuente_id=in.(${bajas.slice(i, i + 100).join(',')})`, { activa: false });
    }

    const altas = orden.filter(a => a.activo && a.url && interesaNav(a.titulo)).slice(0, MAX_DETALLES);
    const filas = [], errores = [];
    for (let i = 0; i < altas.length; i += 5) {
        const lote = altas.slice(i, i + 5);
        const r = await Promise.allSettled(lote.map(a => pedir(a.url)));
        // Si uno falla se guarda solo hasta ahí: la próxima corrida retoma desde ese aviso.
        const corte = r.findIndex(x => x.status === 'rejected');
        (corte < 0 ? r : r.slice(0, corte)).forEach((x, k) => {
            const ad = x.value?.ad_content || x.value?.json;
            if (!ad || x.value.status === 'INACTIVE') return;
            const f = fila(ofertaNav(lote[k].uuid, typeof ad === 'string' ? JSON.parse(ad) : ad), { pais: 'no', idiomas: ['no'] });
            if (f) filas.push({ ...f, ultima_vez: lote[k].fecha.toISOString(), activa: true });
        });
        if (corte >= 0) { errores.push(r[corte].reason.message); break; }
    }
    if (filas.length) await upsert('pg_ofertas', deduplicar(filas), 'fuente,fuente_id');
    return { fuente: 'nav', estado: errores.length ? 'parcial' : 'ok', guardadas: filas.length, bajas: bajas.length, errores };
}

/* ─── Las dos juntas ─────────────────────────────────────────────────────── */

let enCurso = false;

export async function cargarFuentesDiarias(opciones = {}) {
    if (enCurso) return [{ estado: 'en_curso' }];
    enCurso = true;
    try {
        const nombres = ['theirstack', 'nav'];
        const r = await Promise.allSettled([cargarTheirStack(opciones), cargarNav(opciones)]);
        return r.map((x, i) => x.status === 'fulfilled' ? x.value : { fuente: nombres[i], estado: 'error', errores: [x.reason.message] });
    } finally {
        enCurso = false;
    }
}
