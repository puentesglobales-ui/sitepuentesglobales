// Importar CV, recomendadas, fuentes nuevas, voz con Alex IO y evaluaciones de visa pendientes.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { instalar } from './helpers/supabaseFalso.js';

Object.assign(process.env, {
    SUPABASE_SECRET_KEY: 'sb_secret_prueba', ALEXIO_ENGINE_URL: 'https://motor.test', ALEXIO_ENGINE_KEY: 'k', ALEXIO_REF_SECRET: 's', ALEXIO_PRODUCTOS: 'simulador',
    OFERTAS_SYNC_TOKEN: 'token-cron', JOOBLE_KEY_DE: 'clave-jooble', BA_JOBSUCHE: '1'
});
const { validarPropuesta, importarCV } = await import('../services/cvImportar.js');
const { sinContacto } = await import('../services/textoSeguro.js');
const { recomendar, consultaPara, puntuar } = await import('../services/ofertasRecomendadas.js');
const { JoobleAdapter, ArbeitsagenturAdapter } = await import('../services/jobAdapters/AdapterManager.js');
const { normalizarMetricas } = await import('../services/alexioMotor.js');

const ANA = '11111111-1111-4111-8111-111111111111';
const SES = '22222222-2222-4222-8222-222222222222';
let db, pedidos, respuestas;
const desinstalar = instalar({
    db: () => db, usuarios: { 't-ana': { id: ANA, email: 'ana@x.test', email_confirmed_at: 'x' } },
    otros: async (u, init) => {
        if (!['motor.test', 'de.jooble.org', 'rest.arbeitsagentur.de'].includes(u.hostname)) return null;
        pedidos.push({ url: u, headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
        const r = respuestas.shift();
        return Response.json(r?.cuerpo ?? r, { status: r?.status ?? 200 });
    }
});
let server, base, practica;
before(async () => {
    practica = await import('../routes/practica.js');
    const app = express();
    app.use(express.json());
    app.use('/practica', practica.default);
    app.use('/evaluador', (await import('../routes/evaluador.js')).default);
    await new Promise(r => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); desinstalar(); });
beforeEach(() => {
    pedidos = []; respuestas = [];
    db = { pg_consentimientos: [], pg_perfiles: [], pg_ofertas_publicas: [], pg_evaluaciones: [], pg_sesiones_ia: [{ id: SES, user_id: ANA, producto: 'simulador', session_id: 'sess_1', estado: 'activa', turnos: 0, mensajes: [], contexto: {} }] };
});

/* ─── Importar CV ─────────────────────────────────────────────────────── */
const CV = 'María Gómez. maria@x.com, +54 9 11 5555-1234, linkedin: https://linkedin.com/in/maria. Experiencia: Enfermera, Hospital Italiano, Buenos Aires, 2019 - 05/2023. Atención de pacientes en terapia intensiva y registro de medicación. Educación: Licenciatura en Enfermería, UBA, 2018. Idiomas: alemán B1. Habilidades: Excel, primeros auxilios.';

test('contacto: se van email, teléfono y enlace; las fechas quedan', () => {
    const t = sinContacto(CV);
    assert.doesNotMatch(t, /@|5555|linkedin\.com/);
    assert.match(t, /2019 - 05\/2023/);
    assert.match(sinContacto('de 2015 - 2020 y 2016 2017 2018'), /2015 - 2020 y 2016 2017 2018/);
});

test('importar: lo que no está en el CV se descarta y los valores se normalizan', () => {
    const { propuesta: p, descartados } = validarPropuesta({
        experiencia: [{ cargo: 'Enfermera', empresa: 'Hospital Italiano', desde: '2019', hasta: '2023-05' }, { cargo: 'Directora médica', empresa: 'Clínica Suiza' }],
        formacion: [{ titulo: 'Licenciatura en Enfermería', nivel: 'inventado', fin: '2018-13' }, { titulo: 'Doctorado en Química' }],
        idiomas: [{ idioma: 'aleman', nivel: 'B1' }, { idioma: 'Klingon' }], habilidades: ['Excel', 'Neurocirugía'], licencias: ['b', 'Z'], resumen: 'x'
    }, CV);
    assert.equal(descartados, 2);
    assert.deepEqual(p.experiencia.map(e => [e.cargo, e.desde, e.hasta]), [['Enfermera', '', '2023-05']]);
    assert.deepEqual(p.formacion.map(f => [f.titulo, f.nivel, f.fin]), [['Licenciatura en Enfermería', '', '']]);
    assert.deepEqual(p.idiomas, [{ idioma: 'Alemán', nivel: 'B1', certificado: '' }]);
    assert.deepEqual(p.habilidades, ['Excel']);
    assert.deepEqual(p.licencias, ['B']);
});

test('importar: el modelo no recibe el contacto; texto corto o respuesta rota dan un error claro', async () => {
    let prompt;
    const r = await importarCV(CV, { llamar: async p => { prompt = p; return '```json\n{"experiencia":[{"cargo":"Enfermera","empresa":"Hospital Italiano"}]}\n```'; } });
    assert.equal(r.ok, true);
    assert.doesNotMatch(prompt, /maria@x\.com|5555/);
    assert.equal((await importarCV('hola')).codigo, 'corto');
    assert.equal((await importarCV(CV, { llamar: async () => 'no es json' })).codigo, 'formato');
    assert.equal((await importarCV(CV, { llamar: async () => '{}' })).codigo, 'vacio');
});

/* ─── Recomendadas ────────────────────────────────────────────────────── */
test('recomendadas: exige permiso y perfil; con visa explícita primero y sin repetir', async () => {
    const { seleccionar } = await import('../services/supabaseAdmin.js');
    const pedir = () => recomendar({ userId: ANA, seleccionar, traducir: async () => ({ terminos: { de: ['Pflegefachkraft'] } }) });
    assert.equal((await pedir()).motivo, 'sin_permiso');
    db.pg_consentimientos.push({ user_id: ANA, tipo: 'recomendar_ofertas', aceptado: true, created_at: '2026-01-01' });
    assert.equal((await pedir()).motivo, 'sin_perfil');
    db.pg_perfiles.push({ user_id: ANA, puesto: 'enfermero/enfermera', paises: ['de', 'xx'], situacion: { pasaporte_ue: 'no' } });
    const hoy = new Date().toISOString();
    db.pg_ofertas_publicas.push(
        { id: '1', titulo: 'Pflegefachkraft (m/w/d)', empresa: 'A', pais: 'de', activa: true, publicado_at: hoy },
        { id: '2', titulo: 'Pflegefachkraft Visa', empresa: 'B', pais: 'de', activa: true, publicado_at: '2020-01-01', visa_patrocinio: true, visa_confianza: 0.95 },
        { id: '3', titulo: 'Pflegefachkraft (m/w/d)', empresa: 'A', pais: 'de', activa: true, publicado_at: hoy },
        { id: '4', titulo: 'Bäcker', empresa: 'C', pais: 'de', activa: true, publicado_at: hoy });
    const r = await pedir();
    assert.deepEqual(r.ofertas.map(o => o.id), ['2', '1']);
    assert.ok(r.ofertas[0].motivos.includes('Patrocina visa'));
    db.pg_consentimientos.push({ user_id: ANA, tipo: 'recomendar_ofertas', aceptado: false, created_at: '2026-02-01' });
    assert.equal((await pedir()).motivo, 'sin_permiso', 'vale el último permiso');
});

test('recomendadas: los términos no rompen el filtro y la visa no suma con pasaporte europeo', () => {
    assert.doesNotMatch(consultaPara({ pais: 'de', terminos: ['Koch),id.gt.0', 'ab'] }), /\),id\.gt/);
    assert.equal(consultaPara({ pais: 'de', terminos: ['a'] }), null);
    const o = { visa_patrocinio: true, visa_confianza: 1 };
    assert.ok(puntuar(o, { necesitaVisa: true }).puntos > puntuar(o, { necesitaVisa: false }).puntos);
});

/* ─── Fuentes ─────────────────────────────────────────────────────────── */
test('Jooble: sitio y clave del país, término traducido y datos normalizados', async () => {
    respuestas = [{ jobs: [{ id: 9, title: '<b>Pflegekraft</b>', location: 'Berlin', snippet: 'texto', link: 'https://jooble.org/x', updated: '2026-01-01' }, { id: 10, title: 'sin enlace' }] }];
    const r = await JoobleAdapter.fetchJobs('enfermera', '', { destino: 'de', terminos: { de: ['Pflegekraft'] } });
    assert.equal(pedidos[0].url.href, 'https://de.jooble.org/api/clave-jooble');
    assert.equal(pedidos[0].body.location, 'Deutschland');
    assert.equal(pedidos[0].body.keywords, 'Pflegekraft');
    assert.deepEqual(r.map(j => [j.id, j.title, j.pais]), [['jooble_9', 'Pflegekraft', 'de']]);
    assert.deepEqual(await JoobleAdapter.fetchJobs('x', '', { destino: 'fr' }), [], 'sin clave de ese país no consulta');
    assert.equal(pedidos.length, 1);
});

test('Agencia alemana: enlace propio salvo que el externo sea una dirección web', async () => {
    respuestas = [{ stellenangebote: [{ refnr: '10-1/2', titel: 'Koch', arbeitgeber: 'X', arbeitsort: { ort: 'Köln' }, externeUrl: 'javascript:alert(1)' }, { refnr: 'b', titel: 'Y', externeUrl: 'https://empresa.de/y' }] }];
    const r = await ArbeitsagenturAdapter.fetchJobs('cocinero', '', { destino: 'de', terminos: { de: ['Koch'] } });
    assert.equal(r[0].url, 'https://www.arbeitsagentur.de/jobsuche/jobdetail/10-1%2F2');
    assert.equal(r[1].url, 'https://empresa.de/y');
});

/* ─── Voz ─────────────────────────────────────────────────────────────── */
const hablar = (clave = 'clave-0001', cuerpo = Buffer.alloc(2000, 1)) => fetch(`${base}/practica/simulador/sesiones/${SES}/turnos-voz`, { method: 'POST', headers: { 'Content-Type': 'audio/webm;codecs=opus', 'x-clave': clave, Authorization: 'Bearer t-ana' }, body: cuerpo }).then(async r => ({ status: r.status, body: await r.json() }));

test('voz: apagada por defecto y, encendida, exige el permiso propio', async () => {
    assert.equal((await hablar()).body.code, 'proximamente');
    process.env.ALEXIO_VOZ = '1';
    try {
        assert.equal((await hablar()).body.code, 'permiso_voz');
        assert.equal(pedidos.length, 0, 'sin permiso no sale ningún audio');
    } finally { delete process.env.ALEXIO_VOZ; }
});

test('voz: guarda la transcripción y las métricas, nunca el audio ni emociones', async () => {
    process.env.ALEXIO_VOZ = '1';
    db.pg_consentimientos.push({ user_id: ANA, tipo: 'voz', aceptado: true, created_at: '2026-01-01' });
    try {
        respuestas = [{ reply: 'Contame más.', transcript: 'Soy enfermera', reply_audio: { base64: 'AAAA', mime: 'audio/mpeg' }, evaluacion_del_turno: null, metrics: { words_per_minute: 95.4, long_pauses: 2, filler_words: 3, pronunciation: [{ word: 'Intensivstation', score: 55 }], confidence_level: 'inseguro', emotion: 'nervios' } }];
        const r = await hablar();
        assert.equal(r.status, 200);
        assert.equal(r.body.dicho, 'Soy enfermera');
        assert.deepEqual(r.body.audio, { base64: 'AAAA', mime: 'audio/mpeg' });
        assert.equal(pedidos[0].body.mime, 'audio/webm');
        const guardado = JSON.stringify(db.pg_sesiones_ia);
        assert.match(guardado, /"palabras_por_minuto":95/);
        assert.doesNotMatch(guardado, /AAAA|inseguro|nervios|emotion/);
        assert.equal((await hablar()).body.dicho, 'Soy enfermera', 'el reintento no vuelve a mandar el audio');
        assert.equal(pedidos.length, 1);
        assert.equal((await hablar('clave-0002', Buffer.alloc(10))).status, 400);
        assert.equal((await hablar('clave-0003', Buffer.alloc(3.5 * 1024 * 1024))).status, 413);
    } finally { delete process.env.ALEXIO_VOZ; }
});

test('voz: resumen de la sesión y métricas ausentes', () => {
    const m = (wpm, flojas = []) => ({ metricas: { palabras_por_minuto: wpm, pausas_largas: 1, muletillas: 2, pronunciacion: flojas } });
    assert.deepEqual(practica.resumenVoz([m(100, [{ palabra: 'a', puntaje: 60 }, { palabra: 'b', puntaje: 90 }]), m(120, [{ palabra: 'a', puntaje: 40 }]), {}]),
        { respuestas: 2, palabras_por_minuto: 110, pausas_largas: 2, muletillas: 4, a_practicar: ['a'] });
    assert.equal(practica.resumenVoz([{}]), null);
    assert.equal(normalizarMetricas(null), null);
    assert.equal(normalizarMetricas({}).palabras_por_minuto, null);
});

/* ─── Evaluaciones de visa pendientes ─────────────────────────────────── */
test('evaluaciones pendientes: exige token, califica las viejas primero y corta si Alex IO falla', async () => {
    const correr = token => fetch(`${base}/evaluador/pendientes`, { method: 'POST', headers: token ? { 'x-sync-token': token } : {} }).then(async r => ({ status: r.status, body: await r.json() }));
    db.pg_evaluaciones.push({ id: 'b', user_id: ANA, estado: 'pendiente', respuestas: {}, created_at: '2026-02-01' }, { id: 'a', user_id: ANA, estado: 'pendiente', respuestas: {}, created_at: '2026-01-01' }, { id: 'c', user_id: ANA, estado: 'evaluada', created_at: '2025-01-01' });
    assert.equal((await correr()).status, 401);
    assert.equal((await correr('token-cron')).status, 503, 'evaluador apagado');
    process.env.ALEXIO_EVALUADOR = '1';
    try {
        respuestas = [{ score: 70, level: 'media' }, { status: 503, cuerpo: { code: 'NO_AI_PROVIDER_AVAILABLE' } }];
        const r = await correr('token-cron');
        assert.deepEqual(r.body, { success: false, evaluadas: 1, fallo: 'NO_AI_PROVIDER_AVAILABLE' });
        assert.equal(db.pg_evaluaciones.find(e => e.id === 'a').estado, 'evaluada');
        assert.equal(db.pg_evaluaciones.find(e => e.id === 'b').estado, 'pendiente');
    } finally { delete process.env.ALEXIO_EVALUADOR; }
});
