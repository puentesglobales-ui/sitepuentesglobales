/**
 * services/ofertasBusqueda.js
 *
 * Búsqueda contra `pg_ofertas` (la base propia), con filtros.
 *
 * Construye la query de PostgREST como string: es una función pura, así que se
 * testea entera sin base, sin red y sin mocks. El único punto que toca datos es
 * `buscarOfertas`, que recibe `seleccionar` inyectado.
 *
 * ── Dos decisiones que no son obvias ────────────────────────────────────
 *
 * 1. Un filtro inválido NO da 400: se ignora y se informa en `ignorados`.
 *    Un filtro mal escrito no debe dejar la pantalla sin ofertas; pero el
 *    usuario tiene que enterarse de que no se aplicó.
 *
 * 2. `salario_min` exige `moneda`. Sin moneda, filtrar por 40.000 compara
 *    40.000 GBP contra 40.000 EUR: el resultado es basura silenciosa. Si falta
 *    la moneda, el filtro se descarta y se informa.
 */

import { PAISES_EUROPA, DESTINOS } from './destinos.js';

const PAIS_VALIDO = /^[a-z]{2}$/i;
const IDIOMA_VALIDO = /^[a-z]{2}$/i;
const MONEDA_VALIDA = /^[A-Z]{3}$/;

const CONTRATO_TIEMPO = ['full_time', 'part_time'];
const CONTRATO_TIPO = ['permanent', 'contract', 'temporary'];

/** Solo letras, números, espacios y guiones: evita romper la sintaxis de PostgREST. */
function limpiarTexto(s) {
    return String(s ?? '').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Valida y normaliza los filtros que vienen por query string.
 * Devuelve { filtros, ignorados }.
 */
export function validarFiltros(query = {}) {
    const filtros = {};
    const ignorados = [];

    const pais = String(query.pais ?? '').trim();
    if (pais) {
        if (pais.toLowerCase() === 'europa') filtros.region = 'europa';
        else if (PAIS_VALIDO.test(pais)) filtros.pais = pais.toLowerCase();
        else ignorados.push('pais');
    }

    if (query.q !== undefined && query.q !== '') {
        const q = limpiarTexto(query.q);
        if (q.length >= 2 && q.length <= 100) filtros.q = q;
        else ignorados.push('q');
    }

    const contrato = String(query.contrato ?? '').trim().toLowerCase();
    if (contrato) {
        if (CONTRATO_TIEMPO.includes(contrato)) filtros.contrato = contrato;
        else ignorados.push('contrato');
    }

    const tipo = String(query.tipo ?? '').trim().toLowerCase();
    if (tipo) {
        if (CONTRATO_TIPO.includes(tipo)) filtros.tipo = tipo;
        else ignorados.push('tipo');
    }

    if (query.remoto !== undefined && query.remoto !== '') {
        if (query.remoto === '1' || query.remoto === 'true') filtros.remoto = true;
        else ignorados.push('remoto');
    }

    if (query.visa !== undefined && query.visa !== '') {
        if (query.visa === '1' || query.visa === 'true') filtros.visa = true;
        else ignorados.push('visa');
    }

    const idioma = String(query.idioma ?? '').trim();
    if (idioma) {
        if (IDIOMA_VALIDO.test(idioma)) filtros.idioma = idioma.toLowerCase();
        else ignorados.push('idioma');
    }

    const moneda = String(query.moneda ?? '').trim().toUpperCase();
    if (moneda) {
        if (MONEDA_VALIDA.test(moneda)) filtros.moneda = moneda;
        else ignorados.push('moneda');
    }

    if (query.salario_min !== undefined && query.salario_min !== '') {
        const n = Number(query.salario_min);
        if (Number.isFinite(n) && n >= 0) {
            // Sin moneda el filtro es incomparable: se descarta y se avisa.
            if (filtros.moneda) filtros.salario_min = n;
            else ignorados.push('salario_min');
        } else {
            ignorados.push('salario_min');
        }
    }

    const pagina = Math.max(1, Number.parseInt(query.pagina, 10) || 1);
    const porPagina = Math.min(50, Math.max(1, Number.parseInt(query.por_pagina, 10) || 20));

    return { filtros, ignorados, pagina, porPagina };
}

/**
 * Construye la query de PostgREST. Pura: mismo input, mismo string.
 *
 * Pide `porPagina + 1` filas para saber si hay página siguiente sin necesitar
 * el header Content-Range (que `seleccionar` no devuelve).
 */
export function construirQuery({ filtros = {}, pagina = 1, porPagina = 20 } = {}) {
    const partes = [
        'select=*',
        'activa=eq.true',
        'fuente=neq.prueba', // ofertas inventadas que se cargaron para probar la base
    ];

    if (filtros.pais) partes.push(`pais=eq.${filtros.pais}`);
    if (filtros.region === 'europa') partes.push(`pais=in.(${PAISES_EUROPA.join(',')})`);

    if (filtros.q) {
        const q = encodeURIComponent(filtros.q);
        // ilike con * como comodín en PostgREST. NO usa el índice GIN de
        // tsvector: para eso habría que pasar a textSearch sobre una columna
        // generada. Con el volumen actual, ilike alcanza y es predecible.
        // `terminos`: la profesión en el idioma del país. Las ofertas de Alemania están en
        // alemán: buscar "médico" ahí no encuentra nada. Solo en el título y desde 4 letras.
        const extra = (filtros.terminos || []).map(limpiarTexto).filter(t => t.length >= 4).map(t => `titulo.ilike.*${encodeURIComponent(t)}*`);
        partes.push(`or=(${[`titulo.ilike.*${q}*`, `descripcion.ilike.*${q}*`, ...extra].join(',')})`);
    }

    if (filtros.contrato) partes.push(`contrato_tiempo=eq.${filtros.contrato}`);
    if (filtros.tipo) partes.push(`contrato_tipo=eq.${filtros.tipo}`);
    if (filtros.remoto) partes.push('remoto=eq.true');

    if (filtros.visa) {
        // Solo las EXPLÍCITAS. Las de 0.55 (mención suelta) se muestran con
        // etiqueta "menciona visa", pero no entran en el filtro.
        partes.push('visa_patrocinio=eq.true');
        partes.push('visa_confianza=gte.0.9');
    }

    if (filtros.idioma) partes.push(`idiomas=cs.{${filtros.idioma}}`);

    if (filtros.salario_min !== undefined) {
        // Se compara contra salario_max: si el techo de la oferta no llega al
        // mínimo pedido, no sirve, aunque el piso sí llegue.
        partes.push(`salario_max=gte.${filtros.salario_min}`);
        partes.push(`moneda=eq.${filtros.moneda}`);
    }

    partes.push('order=publicado_at.desc.nullslast');
    partes.push(`limit=${porPagina + 1}`);
    partes.push(`offset=${(pagina - 1) * porPagina}`);

    return partes.join('&');
}

/**
 * Ejecuta la búsqueda.
 * `seleccionar` se inyecta (por defecto la de supabaseAdmin) para poder testear.
 */
export async function buscarOfertas({ query = {}, seleccionar, porPagina: forzar, traducir = null } = {}) {
    const { filtros, ignorados, pagina, porPagina } = validarFiltros(query);
    if (filtros.q && traducir) {
        const profesion = await traducir(filtros.q).catch(() => null);
        const idiomas = filtros.pais ? DESTINOS[filtros.pais]?.idiomas || [] : Object.keys(profesion?.terminos || {});
        const porIdioma = filtros.pais ? 5 : 2; // sin país: los más comunes de cada idioma
        const terminos = [...new Set(idiomas.flatMap(l => (profesion?.terminos?.[l] || []).slice(0, porIdioma)))].slice(0, 16);
        if (terminos.length) filtros.terminos = terminos;
    }
    const tamano = forzar || porPagina;

    const qs = construirQuery({ filtros, pagina, porPagina: tamano });

    let filas;
    try {
        // Se lee la VISTA, no la tabla: así la búsqueda incluye las ofertas que
        // publican las empresas además del catálogo scrapeado. La vista ya
        // filtra las cerradas y las de organizaciones inactivas.
        filas = await seleccionar('pg_ofertas_publicas', qs);
    } catch (err) {
        return { ofertas: [], pagina, porPagina: tamano, hay_mas: false, filtros, ignorados, error: err.message };
    }

    const lista = Array.isArray(filas) ? filas : [];
    const hayMas = lista.length > tamano;

    return {
        ofertas: hayMas ? lista.slice(0, tamano) : lista,
        pagina,
        porPagina: tamano,
        hay_mas: hayMas,
        filtros,
        ignorados,
        error: null,
    };
}
