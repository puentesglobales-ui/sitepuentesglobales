// Resúmenes de alertas: cuándo le toca a cada una, y qué pasa si el mail falla.
//
// Los dos casos que definen el diseño:
//  1. Si el mail falla, NO se marca como enviada. Marcarla antes haría que el
//     usuario pierda esas ofertas para siempre.
//  2. Nunca se manda un resumen con 0 ofertas: es la baja más rápida que hay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estaVencida, armarHtml, procesarResumenes } from '../services/alertasDigest.js';

const AHORA = new Date('2026-11-27T12:00:00Z');

function alerta(extra = {}) {
    return {
        id: 1,
        email: 'a@b.com',
        filtros: { pais: 'de' },
        frecuencia: 'semanal',
        activa: true,
        confirmada_at: '2026-11-01T00:00:00Z',
        ultimo_envio_at: null,
        ...extra,
    };
}

// ── estaVencida ─────────────────────────────────────────────────────────

test('sin confirmar, nunca se manda', () => {
    assert.equal(estaVencida(alerta({ confirmada_at: null }), AHORA), false);
});

test('inactiva, nunca se manda', () => {
    assert.equal(estaVencida(alerta({ activa: false }), AHORA), false);
});

test('si nunca se envió, está vencida', () => {
    assert.equal(estaVencida(alerta(), AHORA), true);
});

test('semanal: no se repite antes de 6 días', () => {
    assert.equal(estaVencida(alerta({ ultimo_envio_at: '2026-11-25T12:00:00Z' }), AHORA), false);
    assert.equal(estaVencida(alerta({ ultimo_envio_at: '2026-11-20T12:00:00Z' }), AHORA), true);
});

test('diaria: no se repite antes de 20 horas', () => {
    const a = alerta({ frecuencia: 'diaria', ultimo_envio_at: '2026-11-27T00:00:00Z' });
    assert.equal(estaVencida(a, AHORA), false, '12 horas no alcanzan');
    assert.equal(estaVencida(alerta({ frecuencia: 'diaria', ultimo_envio_at: '2026-11-26T10:00:00Z' }), AHORA), true);
});

test('una fecha de último envío inválida cuenta como vencida', () => {
    assert.equal(estaVencida(alerta({ ultimo_envio_at: 'no-es-fecha' }), AHORA), true);
});

// ── armarHtml ───────────────────────────────────────────────────────────

test('HTML: escapa el contenido de la oferta', () => {
    const html = armarHtml({ ofertas: [{ titulo: '<script>alert(1)</script>', empresa: 'A & B' }] });
    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /&lt;script&gt;/);
    assert.match(html, /A &amp; B/);
});

test('HTML: no enlaza javascript:', () => {
    const html = armarHtml({ ofertas: [{ titulo: 'X', url: 'javascript:alert(1)' }] });
    assert.doesNotMatch(html, /href="javascript/);
});

test('HTML: enlaza http y https', () => {
    const html = armarHtml({ ofertas: [{ titulo: 'X', url: 'https://ok.test/1' }] });
    assert.match(html, /href="https:\/\/ok\.test\/1"/);
});

test('HTML: distingue patrocina de menciona', () => {
    const html = armarHtml({ ofertas: [
        { titulo: 'A', visa_patrocinio: true, visa_confianza: 0.95 },
        { titulo: 'B', visa_patrocinio: true, visa_confianza: 0.55 },
    ] });
    assert.match(html, /patrocina visa/);
    assert.match(html, /menciona visa/);
});

// ── procesarResumenes ───────────────────────────────────────────────────

/** Arma el entorno falso del job. */
function entorno({ alertas = [alerta()], ofertas = [{ id: 1, titulo: 'Oferta' }], fallaEnvio = false } = {}) {
    const estado = { enviados: [], marcadas: [], actualizadas: [] };

    const seleccionar = async (tabla) => {
        if (tabla === 'pg_alertas') return alertas;
        if (tabla === 'pg_alerta_enviadas') return [];
        if (tabla === 'pg_ofertas') return ofertas;
        return [];
    };

    return {
        estado,
        deps: {
            seleccionar,
            insertar: async (tabla, filas) => { if (tabla === 'pg_alerta_enviadas') estado.marcadas.push(...filas); return []; },
            actualizar: async (tabla, filtro, cambios) => { estado.actualizadas.push({ filtro, cambios }); },
            enviar: async (mail) => {
                if (fallaEnvio) throw new Error('Resend 500');
                estado.enviados.push(mail);
            },
            disponible: () => true,
            ahora: AHORA,
        },
    };
}

test('sin dominio configurado no hace nada y lo informa', async () => {
    const { deps } = entorno();
    const r = await procesarResumenes({ ...deps, disponible: () => false });
    assert.equal(r.omitido !== null, true);
    assert.match(r.omitido, /no está configurado/);
    assert.equal(r.enviados, 0);
});

test('manda el resumen y recién después marca las enviadas', async () => {
    const { deps, estado } = entorno();
    const r = await procesarResumenes(deps);

    assert.equal(r.enviados, 1);
    assert.equal(estado.enviados.length, 1);
    assert.equal(estado.marcadas.length, 1);
    assert.equal(estado.actualizadas.length, 1);
    assert.ok(estado.actualizadas[0].cambios.ultimo_envio_at);
});

test('SI EL MAIL FALLA: no marca enviadas ni actualiza la fecha', async () => {
    const { deps, estado } = entorno({ fallaEnvio: true });
    const r = await procesarResumenes(deps);

    assert.equal(r.enviados, 0);
    assert.equal(r.fallidos, 1);
    assert.equal(estado.marcadas.length, 0, 'marcar antes de enviar pierde las ofertas para siempre');
    assert.equal(estado.actualizadas.length, 0);
});

test('sin ofertas nuevas no manda nada', async () => {
    const { deps, estado } = entorno({ ofertas: [] });
    const r = await procesarResumenes(deps);

    assert.equal(r.enviados, 0);
    assert.equal(r.sin_ofertas, 1);
    assert.equal(estado.enviados.length, 0, 'un mail de "0 ofertas" es la baja más rápida');
});

test('una alerta no vencida no se toca', async () => {
    const { deps, estado } = entorno({
        alertas: [alerta({ ultimo_envio_at: '2026-11-26T12:00:00Z' })],
    });
    const r = await procesarResumenes(deps);

    assert.equal(r.revisadas, 0);
    assert.equal(estado.enviados.length, 0);
});

test('si falla la lectura de la base, informa y no revienta', async () => {
    const r = await procesarResumenes({
        seleccionar: async () => { throw new Error('HTTP 500'); },
        insertar: async () => [],
        actualizar: async () => {},
        enviar: async () => {},
        disponible: () => true,
        ahora: AHORA,
    });
    assert.match(r.omitido, /HTTP 500/);
});

test('una alerta vencida va y la otra no, en la misma corrida', async () => {
    const { deps, estado } = entorno({
        alertas: [
            alerta({ id: 1, email: 'uno@b.com' }),
            alerta({ id: 2, email: 'dos@b.com', ultimo_envio_at: '2026-11-26T12:00:00Z' }),
        ],
    });
    const r = await procesarResumenes(deps);

    assert.equal(r.revisadas, 1);
    assert.equal(r.enviados, 1);
    assert.equal(estado.enviados[0].para, 'uno@b.com');
});
