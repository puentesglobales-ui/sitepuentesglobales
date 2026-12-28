// TheirStack (se paga por oferta) y NAV (hay que quitar los avisos cerrados).
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
Object.assign(process.env, { INFOJOBS_CLIENT_ID: 'ij', INFOJOBS_CLIENT_SECRET: 'sec' });
process.env.JOOBLE_KEY_US = 'k-us'; process.env.JOOBLE_KEY_UK = 'k-uk';
const { planTheirStack, cuerpoTheirStack, cargarTheirStack, cargarNav, cargarFuentesDiarias, interesaNav, cupoTheirStack } = await import('../services/fuentesDiarias.js');
const { DESTINOS_SYNC } = await import('../services/ofertasRunner.js');
const { clavesJooble } = await import('../config/apis.js');
const { JoobleAdapter, InfoJobsAdapter, HimalayasAdapter, AdapterManager } = await import('../services/jobAdapters/AdapterManager.js');

const AHORA = new Date('2026-12-27T09:00:00Z');
const real = globalThis.fetch;
let pedidos, responder, guardadas, cambios, ultima;
const base = { ahora: AHORA, pausaMs: 0, seleccionar: async () => ultima ? [{ ultima_vez: ultima }] : [], upsert: async (_t, f, c) => { guardadas.push(...f); assert.equal(c, 'fuente,fuente_id'); }, actualizar: async (_t, q, c) => { cambios.push([q, c]); } };
beforeEach(() => {
    pedidos = []; guardadas = []; cambios = []; ultima = null;
    process.env.THEIRSTACK_API_KEY = 'ts'; process.env.NAV_FEED_TOKEN = 'nav'; delete process.env.THEIRSTACK_POR_DIA;
    globalThis.fetch = async (u, init = {}) => { const p = { url: new URL(u), init, body: init.body ? JSON.parse(init.body) : null }; pedidos.push(p); return responder(p); };
});
after(() => { globalThis.fetch = real; });

test('sin claves no consulta nada', async () => {
    delete process.env.THEIRSTACK_API_KEY; delete process.env.NAV_FEED_TOKEN;
    assert.deepEqual((await cargarFuentesDiarias(base)).map(r => r.estado), ['sin_clave', 'sin_clave']);
    assert.equal(pedidos.length, 0);
});

test('TheirStack: el cupo mensual entra en el plan y la vuelta cubre todos los países y grupos', () => {
    assert.ok(cupoTheirStack() * 31 <= 1500);
    const vistos = new Set();
    const { vueltaDias } = planTheirStack(45, AHORA);
    for (let d = 0; d < vueltaDias; d++) planTheirStack(45, new Date(+AHORA + d * 864e5)).consultas.forEach(c => vistos.add(`${c.pais}|${c.grupo}`));
    assert.equal(vistos.size, DESTINOS_SYNC.length * 5);
    assert.ok(new Set(planTheirStack(45, AHORA).consultas.map(c => c.pais)).size >= 8, 'un mismo día toca varios países');
});

test('TheirStack: pide títulos en el idioma del país, limitado y solo lo nuevo', () => {
    const c = cuerpoTheirStack({ pais: 'de', grupo: 0 }, 8, AHORA);
    assert.deepEqual([c.limit, c.job_country_code_or, c.posted_at_max_age_days, c.discovered_at_gte], [5, ['DE'], 14, '2026-12-19T09:00:00.000Z']);
    assert.ok(c.job_title_or.length > 10 && c.job_title_or.every(t => !t.includes(',')));
    assert.ok(c.job_title_or.includes('Pflegefachkraft'));
});

test('TheirStack: guarda la oferta, detecta la visa en el texto completo y no repite en el día', async () => {
    responder = p => Response.json({ data: p.body.job_country_code_or[0] === 'US' || pedidos.length === 1 ? [{ id: 7, job_title: 'TIG Welder', final_url: 'https://empresa.com/7', company_object: { name: 'Acme' }, locations: [{ display_name: 'Austin, TX' }], description: 'x '.repeat(900) + 'Visa sponsorship is available.', date_posted: '2026-12-20', min_annual_salary: 50000, max_annual_salary: 70000, salary_currency: 'USD', employment_statuses: ['full_time', 'contract'] }] : [] });
    const r = await cargarTheirStack(base);
    assert.equal(r.estado, 'ok'); assert.equal(pedidos.length, 9);
    const f = guardadas[0];
    assert.deepEqual([f.fuente, f.fuente_id, f.empresa, f.moneda, f.contrato_tiempo, f.contrato_tipo, f.visa_patrocinio], ['theirstack', '7', 'Acme', 'USD', 'full_time', 'contract', true]);
    assert.ok(f.visa_confianza >= 0.9 && f.descripcion.length <= 601);
    pedidos = []; ultima = '2026-12-27T01:00:00Z';
    assert.equal((await cargarTheirStack(base)).estado, 'ya_cargada_hoy');
    assert.equal(pedidos.length, 0);
});

test('TheirStack: sin créditos se detiene en la primera', async () => {
    responder = () => new Response('', { status: 402 });
    const r = await cargarTheirStack(base);
    assert.equal(pedidos.length, 1); assert.equal(r.estado, 'error');
});

const entrada = (uuid, title, status, sistEndret) => ({ id: uuid, url: `/api/v1/feedentry/${uuid}`, _feed_entry: { uuid, title, status, sistEndret } });
const nav = (items, detalle = () => ({ title: 'Sveiser', description: '<p>Jobb</p>', employer: { name: 'Verft AS' }, workLocations: [{ city: 'Bergen' }], applicationUrl: 'https://sok.no/1', extent: 'Heltid', engagementtype: 'Fast', published: '2026-12-26T10:00:00Z' })) => p =>
    p.url.pathname === '/api/v1/feed' ? Response.json({ items, next_id: null }) : (d => d instanceof Response ? d : Response.json({ ad_content: d }))(detalle(p));

test('NAV: guarda lo que interesa, da de baja lo cerrado y vale el último estado', async () => {
    responder = nav([
        entrada('a1', 'Sveiser søkes', 'ACTIVE', '2026-12-26T10:00:00Z'), entrada('b2', 'Kollega til kontor', 'ACTIVE', '2026-12-26T11:00:00Z'),
        entrada('c3', 'Elektriker', 'ACTIVE', '2026-12-26T12:00:00Z'), entrada('c3', 'Elektriker', 'INACTIVE', '2026-12-26T13:00:00Z')]);
    const r = await cargarNav(base);
    assert.deepEqual([r.estado, r.guardadas, r.bajas], ['ok', 1, 1]);
    assert.deepEqual([guardadas[0].pais, guardadas[0].titulo, guardadas[0].contrato_tiempo, guardadas[0].contrato_tipo, guardadas[0].ultima_vez], ['no', 'Sveiser', 'full_time', 'permanent', '2026-12-26T10:00:00.000Z']);
    assert.match(cambios[0][0], /fuente=eq\.nav.*in\.\(c3\)/); assert.deepEqual(cambios[0][1], { activa: false });
    assert.ok(!interesaNav('Kollega') && interesaNav('Overlege i Oslo') && interesaNav('Lege'));
});

test('NAV: si un aviso falla, guarda hasta ahí; uno retirado se saltea; la clave no sale de NAV', async () => {
    const e = ['x1', 'x2', 'x3'].map((u, i) => entrada(u, 'Elektriker', 'ACTIVE', `2026-12-26T1${i}:00:00Z`));
    const ok = { title: 'Elektriker', applicationUrl: 'https://a.no' };
    responder = nav(e, p => p.url.pathname.endsWith('x2') ? new Response('', { status: 500 }) : ok);
    assert.equal((await cargarNav(base)).estado, 'parcial');
    assert.deepEqual(guardadas.map(f => f.fuente_id), ['x1']);
    guardadas = [];
    responder = nav(e, p => p.url.pathname.endsWith('x2') ? new Response('', { status: 404 }) : ok);
    await cargarNav(base);
    assert.deepEqual(guardadas.map(f => f.fuente_id), ['x1', 'x3']);
    pedidos = [];
    responder = nav([{ ...entrada('z', 'Elektriker', 'ACTIVE', '2026-12-26T10:00:00Z'), url: 'https://otro.com/z' }]);
    assert.equal((await cargarNav(base)).estado, 'parcial');
    assert.ok(pedidos.every(p => p.url.hostname === 'pam-stilling-feed.nav.no'));
});

test('Jooble: cada país usa su sitio y su clave; Europa junta los que tienen', async () => {
    assert.deepEqual(clavesJooble({ JOOBLE_API_KEY: 'a', JOOBLE_KEY_UK: 'b', JOOBLE_KEY_CA: ' ' }), { us: 'a', gb: 'b' });
    responder = () => Response.json({ jobs: [{ id: 1, title: 'Welder', link: 'https://jooble.org/1' }] });
    await JoobleAdapter.fetchJobs('soldador', '', { destino: 'us', terminos: { en: ['welder'] } });
    await JoobleAdapter.fetchJobs('soldador', '', { destino: '', europa: true, terminos: { en: ['welder'] } });
    assert.deepEqual(pedidos.map(p => p.url.href), ['https://jooble.org/api/k-us', 'https://uk.jooble.org/api/k-uk']);
});

test('InfoJobs: solo España, salario anual en número y enlaces seguros', async () => {
    assert.ok(InfoJobsAdapter.cubre('es') && !InfoJobsAdapter.cubre('de'));
    const o = { id: 'a1', title: 'Soldador', link: 'https://www.infojobs.net/a1', author: { name: 'Taller SL' }, city: 'Getafe', province: { id: 1, value: 'Madrid' }, published: '2026-12-20T10:00:00.000Z', salaryMin: { value: '24.000 €' }, salaryMax: { value: '30.000 €' }, salaryPeriod: { value: 'Bruto/año' }, workDay: { value: 'Jornada completa' }, contractType: { value: 'Contrato indefinido' } };
    responder = () => Response.json({ offers: [o, { ...o, id: 'a2', salaryMin: { value: '12 €' }, salaryMax: null, salaryPeriod: { value: 'Bruto/hora' } }, { ...o, id: 'a3', link: 'javascript:alert(1)' }] });
    const r = await InfoJobsAdapter.fetchJobs('soldador', '', { destino: 'es', terminos: { es: ['soldador', 'soldadora'] } });
    assert.equal(pedidos[0].url.searchParams.get('q'), 'soldador');
    assert.equal(pedidos[0].init.headers.Authorization, 'Basic ' + Buffer.from('ij:sec').toString('base64'));
    assert.deepEqual(r.map(j => [j.id, j.salario_min, j.salario_max]), [['infojobs_a1', 24000, 30000], ['infojobs_a2', null, null]]);
    assert.deepEqual([r[0].location, r[0].contrato_tiempo, r[0].contrato_tipo], ['Getafe, Madrid', 'full_time', 'permanent']);
});

test('Himalayas: busca por país, enlace original, sin vencidas y sin guardarse en la base', async () => {
    const seg = Math.floor(Date.now() / 1000);
    const o = { title: 'Senior Accountant', companyName: 'Acme', applicationLink: 'https://himalayas.app/companies/acme/jobs/1', guid: 'https://himalayas.app/companies/acme/jobs/1', pubDate: seg - 9e4, expiryDate: seg + 9e5, locationRestrictions: ['Canada'], minSalary: 90000, maxSalary: 110000, salaryPeriod: 'annual', currency: 'CAD', employmentType: 'Full Time' };
    responder = () => Response.json({ jobs: [o, { ...o, guid: 'v', expiryDate: seg - 10 }, { ...o, guid: 's', applicationLink: undefined }, { ...o, guid: 'h', title: 'Accountant', salaryPeriod: 'hourly', minSalary: 40 }] });
    const ctx = { destino: 'ca', terminos: { en: ['accountant', 'bookkeeper'] } };
    const r = await HimalayasAdapter.fetchJobs('contador', '', ctx);
    assert.equal(pedidos[0].url.href, 'https://himalayas.app/jobs/api/search?q=accountant&country=CA');
    assert.deepEqual(r.map(j => [j.url, j.pais, j.salario_min, j.moneda]), [[o.applicationLink, 'ca', 90000, 'CAD'], [o.applicationLink, 'ca', null, null]]);
    assert.ok(Math.abs(new Date(r[0].created_at) / 1000 - o.pubDate) < 2, 'pubDate viene en segundos');
    await HimalayasAdapter.fetchJobs('contador', '', { ...ctx, destino: 'remoto' });
    assert.equal(pedidos[1].url.searchParams.get('worldwide'), 'true');
    assert.deepEqual(await HimalayasAdapter.fetchJobs('contador', '', { ...ctx, destino: '', europa: true }), []);
    const { sincronizar } = await import('../services/ofertasSync.js');
    let subidas = 0;
    await sincronizar({ cliente: { from: () => ({ upsert: async f => { subidas += f.length; return { error: null }; }, update: () => ({ lt: () => ({ eq: async () => ({ error: null }) }) }) }) }, consultas: [{ destino: 'ca', pais: 'ca', termino: 'x' }], buscar: async () => ({ jobs: r }) });
    assert.equal(subidas, 0);
});

test('la sincronización usa los términos que ya trae, sin volver a traducir', async () => {
    responder = () => Response.json({ jobs: [], results: [], data: [] });
    const r = await AdapterManager.buscar('welder', 'us', { terminos: { en: ['welder'] } });
    assert.deepEqual(r.interpretacion.terminos, ['welder']);
    assert.ok(!pedidos.some(p => /esco/.test(p.url.href)));
});
