// Buscador: destinos y búsquedas frecuentes del sitio, traducción en la base propia,
// sincronización que guarda de verdad y caché del buscador en vivo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({ window: {}, document: {} });
vm.runInContext(fs.readFileSync(new URL('../public/buscador.js', import.meta.url), 'utf8'), ctx);
const { FRECUENTES, CALIFICADAS, GRUPOS } = ctx.window.BUSCADOR;
const { traducirProfesion } = await import('../services/esco.js');
const { PROFESIONES_GENERALES } = await import('../services/profesionesGenerales.js');
const { DESTINOS, paisesAdzuna, ADZUNA_TODOS, ADZUNA_EUROPA, esEuropa } = await import('../services/destinos.js');
const { buscarEnDiccionario } = await import('../services/profesiones.js');
const { construirQuery, validarFiltros, buscarOfertas } = await import('../services/ofertasBusqueda.js');
const { sincronizar } = await import('../services/ofertasSync.js');
const { tramoDe, construirConsultas, DESTINOS_SYNC } = await import('../services/ofertasRunner.js');
const { AdapterManager, AdzunaAdapter } = await import('../services/jobAdapters/AdapterManager.js');
const { buscarConCache, limpiarCache, CACHE_MS } = await import('../controllers/jobController.js');

test('20 búsquedas frecuentes, todas con traducción a los idiomas de los destinos', () => {
    assert.equal(FRECUENTES.length, 20);
    assert.equal(new Set(FRECUENTES.map(f => f[0])).size, 20);
    for (const [valor] of [...FRECUENTES, ...CALIFICADAS]) {
        const p = buscarEnDiccionario(valor);
        assert.ok(p, `"${valor}" no está en el diccionario`);
        for (const l of ['es', 'en', 'de', 'nl', 'fr', 'it', 'pl', 'no']) assert.ok(p.terminos[l]?.length, `${valor} sin ${l}`);
    }
});

test('el selector ofrece Estados Unidos, Canadá, Australia, toda Europa y solo destinos que existen', () => {
    const codigos = [...GRUPOS].flatMap(g => [...g[1]].map(o => o[0]));
    for (const c of ['us', 'ca', 'au', 'europa', '']) assert.ok(codigos.includes(c), c);
    for (const c of codigos.filter(c => c && c !== 'europa')) assert.ok(DESTINOS[c], c);
    const europeos = Object.keys(DESTINOS).filter(c => DESTINOS[c].region === 'europa');
    assert.deepEqual(europeos.filter(c => !codigos.includes(c)), []);
    for (const c of ['us', 'ca', 'au']) assert.ok(ADZUNA_TODOS.includes(c));
    for (const p of ['index', 'search-results']) {
        const html = fs.readFileSync(new URL(`../public/${p}.html`, import.meta.url), 'utf8');
        assert.match(html, /BUSCADOR\.destinos/); assert.match(html, /BUSCADOR\.frecuentes/); assert.match(html, /name="q"/);
    }
});

test('el selector ofrece todos los países que el buscador cubre', () => {
    const codigos = [...GRUPOS].flatMap(g => [...g[1]].map(o => o[0]));
    assert.deepEqual(Object.keys(DESTINOS).filter(c => !codigos.includes(c)), []);
    assert.equal(paisesAdzuna().length, 6, 'sin la variable no se gasta más cuota');
    assert.equal(paisesAdzuna('todos').length, Object.values(DESTINOS).filter(d => d.adzuna).length);
});

test('trabajos fuera del catálogo: se entienden bien, en plural y dentro de una frase', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = async () => Response.json({ _embedded: { results: [] } });
    try {
        for (const [q, en] of [['gerente', 'manager'], ['Encargado', 'store manager'], ['guardia de seguridad', 'security guard'], ['QA', 'QA engineer'], ['enfermeras', 'nurse'], ['conductores', 'driver'], ['ayudante de albañil', 'construction worker'], ['call center', 'call center']])
            assert.equal((await traducirProfesion(q))?.terminos.en[0], en, q);
        assert.equal(await traducirProfesion('Siemens'), null);
    } finally { globalThis.fetch = real; }
    for (const p of PROFESIONES_GENERALES) for (const l of ['es', 'en', 'de', 'nl', 'fr', 'it', 'pl', 'no', 'pt']) assert.ok(p.terminos[l]?.length, `${p.titulo} sin ${l}`);
    for (const [valor] of [...FRECUENTES, ...CALIFICADAS]) assert.ok(buscarEnDiccionario(valor).terminos.pt?.length, `${valor} sin portugués`);
});

test('toda Europa: seis países de Adzuna y las fuentes europeas, sin las de remoto', async () => {
    assert.ok(esEuropa('Europa') && !esEuropa('Marte'));
    assert.ok(ADZUNA_EUROPA.every(c => DESTINOS[c].region === 'europa' && DESTINOS[c].adzuna));
    const real = globalThis.fetch, pedidas = [];
    globalThis.fetch = async u => { pedidas.push(String(u)); return Response.json({ results: [], jobs: [], data: [] }); };
    try {
        const r = await AdapterManager.buscar('medico', 'europa');
        assert.equal(r.interpretacion.destino, 'Europa');
        assert.ok(!pedidas.some(u => /himalayas|remoteok/.test(u)));
    } finally { globalThis.fetch = real; }
    assert.equal(validarFiltros({ pais: 'europa' }).filtros.region, 'europa');
    assert.match(construirQuery({ filtros: { region: 'europa' } }), /pais=in\.\(es,de,/);
    assert.ok(AdzunaAdapter.cubre('us'));
});

test('la base propia busca en el idioma del país y no muestra las ofertas de prueba', async () => {
    let qs;
    const seleccionar = async (_t, q) => { qs = q; return []; };
    const traducir = async () => ({ terminos: { en: ['doctor', 'GP'], de: ['Arzt'], es: ['médico'] } });
    await buscarOfertas({ query: { q: 'medico', pais: 'de' }, seleccionar, traducir });
    assert.match(qs, /titulo\.ilike\.\*Arzt\*/);
    assert.match(qs, /titulo\.ilike\.\*doctor\*/);
    assert.doesNotMatch(qs, /\*GP\*/, 'dos letras coinciden con cualquier cosa');
    assert.match(qs, /fuente=neq\.prueba/);
    await buscarOfertas({ query: { q: 'medico' }, seleccionar, traducir: async () => { throw new Error('ESCO caído'); } });
    assert.match(qs, /titulo\.ilike\.\*medico\*/, 'si la traducción falla, busca igual');
});

test('la sincronización guarda lo que devuelve el buscador real ({ jobs })', async () => {
    const guardadas = [];
    const cliente = { from: () => ({ upsert: async f => { guardadas.push(...f); return { error: null }; }, update: () => ({ lt: () => ({ eq: async () => ({ error: null }) }) }) }) };
    const r = await sincronizar({ cliente, consultas: [{ destino: 'us', pais: 'us', idiomas: ['en'], termino: 'nurse' }], buscar: async () => ({ jobs: [{ id: 'adzuna_1', title: 'Nurse', url: 'https://x.com' }], interpretacion: {} }) });
    assert.deepEqual(r.errores, []);
    assert.equal(guardadas[0].pais, 'us');
});

test('la sincronización recorre todo el catálogo con el tiempo, sin pasarse del tope', () => {
    const todas = construirConsultas({ destinos: DESTINOS_SYNC, max: 5000 });
    assert.ok(DESTINOS_SYNC.every(c => DESTINOS[c]));
    assert.ok(todas.some(c => c.destino === 'us') && todas.some(c => c.destino === 'au') && todas.some(c => c.destino === 'ca'));
    const vistas = new Set();
    for (let i = 0; i < Math.ceil(todas.length / 12) + 1; i++) {
        const t = tramoDe(todas, 12, new Date(i * 24 * 3600 * 1000));
        assert.equal(t.length, 12);
        t.forEach(c => vistas.add(`${c.destino}|${c.termino}`));
    }
    assert.equal(vistas.size, new Set(todas.map(c => `${c.destino}|${c.termino}`)).size);
});

test('buscador en vivo: la misma búsqueda no gasta cuota dos veces; las vacías se reintentan', async () => {
    const real = AdapterManager.buscar; let n = 0, jobs = [{ id: 1 }];
    AdapterManager.buscar = async () => { n++; return { jobs }; };
    try {
        limpiarCache();
        await buscarConCache('Médico', 'us', 0); await buscarConCache(' medico ', 'US', 1000);
        assert.equal(n, 1);
        await buscarConCache('medico', 'us', CACHE_MS + 1);
        assert.equal(n, 2);
        AdapterManager.buscar = async () => { n++; return { jobs: [{ id: 1 }], incompleta: true }; };
        await buscarConCache('parcial', 'us', 0); await buscarConCache('parcial', 'us', 1);
        assert.equal(n, 4, 'un resultado incompleto no se guarda');
        n = 2;
        AdapterManager.buscar = async () => { n++; return { jobs }; };
        jobs = [];
        await buscarConCache('nada', 'us', 0); await buscarConCache('nada', 'us', 1);
        assert.equal(n, 4);
    } finally { AdapterManager.buscar = real; limpiarCache(); }
});

test('toda Europa: si un país falla, los demás siguen; y se alternan los países', async () => {
    const { API_SOURCES } = await import('../config/apis.js');
    const real = globalThis.fetch, antes = { ...API_SOURCES.adzuna }, pedidas = [];
    Object.assign(API_SOURCES.adzuna, { enabled: true, appId: 'x', appKey: 'y' });
    const { ESPERA } = await import('../services/jobAdapters/AdapterManager.js');
    ESPERA.ms = 1;
    let caidos = ['nl'];
    globalThis.fetch = async u => {
        const pais = /adzuna.*\/([a-z]{2})\/search/.exec(String(u))?.[1];
        if (!pais) return Response.json({ results: [], jobs: [], data: [] });
        pedidas.push(String(u));
        if (caidos.includes(pais)) return new Response('', { status: 429 });
        return Response.json({ results: [1, 2].map(i => ({ id: pais + i, title: `Oferta ${pais}${i}`, company: { display_name: 'E' + pais }, redirect_url: `https://x.com/${pais}${i}` })) });
    };
    try {
        const { jobs, incompleta } = await AdapterManager.buscar('electricista', 'europa');
        assert.equal(incompleta, true);
        assert.equal(pedidas.filter(u => u.includes('/nl/')).length, 2, 'reintenta una vez');
        assert.equal(jobs.length, 10);
        assert.equal(new Set(jobs.slice(0, 5).map(j => j.pais)).size, 5);
        caidos = ADZUNA_EUROPA;
        await assert.rejects(AdzunaAdapter.fetchJobs('x', 'europa', { europa: true, destino: '' }), /429/);
        caidos = [];
        await AdapterManager.buscar('medico', 'us');
        assert.match(pedidas.at(-1), /what_exclude=DPT/);
    } finally { globalThis.fetch = real; Object.assign(API_SOURCES.adzuna, antes); }
});
