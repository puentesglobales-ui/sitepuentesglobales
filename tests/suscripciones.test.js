// Suscripciones, renovación, reparto, reembolsos, liquidación y avisos, con Stripe y Supabase simulados.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { instalar } from './helpers/supabaseFalso.js';

Object.assign(process.env, {
    SUPABASE_SECRET_KEY: 'sb_secret_prueba', PAYMENTS_ENC_KEY: crypto.randomBytes(32).toString('base64'), PUBLIC_URL: 'https://pg.test',
    PAGOS_SUSCRIPCIONES: '1', SUPER_ADMIN_EMAILS: 'super@pg.test', OFERTAS_SYNC_TOKEN: 'token-cron'
});
delete process.env.ALEXIO_ENGINE_URL;
const { cifrar } = await import('../services/cifrado.js');
const { limpiarCacheOrgs } = await import('../services/marcaBlanca.js');
const L = await import('../services/pagos/liquidaciones.js');
const S = await import('../services/pagos/suscripciones.js');

const ORG = 'aaaaaaaa-0000-4000-8000-000000000001';
const OTRA = 'aaaaaaaa-0000-4000-8000-000000000002';
const ANA = '11111111-1111-4111-8111-111111111111';
const WH = 'whsec_plataforma1234567890', WH_ORG = 'whsec_empresa12345678901';
let db, stripe, fallarStripe;
const desinstalar = instalar({
    db: () => db,
    usuarios: { 't-ana': { id: ANA, email: 'ana@x.test', email_confirmed_at: 'x' }, 't-super': { id: 'su', email: 'super@pg.test', email_confirmed_at: 'x' } },
    otros: async (u, init) => {
        if (u.hostname !== 'api.stripe.com') return null;
        stripe.push({ metodo: init.method, path: u.pathname, p: new URLSearchParams(init.body || '') });
        if (fallarStripe) return Response.json({ error: { message: 'No such subscription' } }, { status: fallarStripe });
        return Response.json(u.pathname.endsWith('/sessions') ? { id: 'cs_test_abcdefghij', url: 'https://checkout.stripe.test/x' } : { id: 'sub_12345678' });
    }
});
let server, base;
before(async () => {
    const app = express();
    app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));
    app.use('/pagos', (await import('../routes/pagos.js')).default);
    app.use('/cuenta', (await import('../routes/cuenta.js')).default);
    app.use('/superadmin', (await import('../routes/superadmin.js')).default);
    await new Promise(r => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); desinstalar(); });
beforeEach(() => {
    limpiarCacheOrgs(); stripe = []; fallarStripe = 0;
    db = {
        pg_plataforma: [{ id: true, comision_pct: 15 }],
        pg_productos: [{ codigo: 'ats', nombre: 'ATS', precio_base: 9, moneda: 'USD', periodo: 'mes', activo: true }, { codigo: 'curso_skool', nombre: 'Curso', precio_base: 49, moneda: 'USD', periodo: 'unico', activo: true }],
        pg_organizaciones: [{ id: ORG, slug: 'agencia', nombre: 'Agencia', comision_pct: 10, activa: true, stripe_cuenta: 'acct_12345678' }],
        pg_org_precios: [], pg_combos: [], pg_combo_items: [],
        pg_org_pagos: [
            { id: 'p1', org_id: null, metodo: 'stripe', activo: true, modo: 'prueba', config_publica: {}, credenciales: cifrar({ secret_key: 'sk_test_x', webhook_secret: WH }) },
            { id: 'p2', org_id: OTRA, metodo: 'stripe', activo: true, modo: 'prueba', config_publica: {}, credenciales: cifrar({ secret_key: 'sk_test_y', webhook_secret: WH_ORG }) }
        ],
        pg_ventas: [], pg_accesos: [], pg_suscripciones: [], pg_liquidaciones: [], pg_auditoria: [], pg_candidatos: [{ user_id: ANA, email: 'ana@x.test', nombre: 'Ana Pérez' }],
        [`/auth/v1/admin/users/${ANA}`]: []
    };
});

async function api(path, { token, body, method, headers = {} } = {}) {
    const res = await fetch(base + path, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
}
function aviso(type, object, { cuenta = 'plataforma', secreto = WH } = {}) {
    const crudo = JSON.stringify({ type, data: { object } });
    const t = Math.floor(Date.now() / 1000);
    return api(`/pagos/webhook/stripe/${cuenta}`, { body: JSON.parse(crudo), headers: { 'stripe-signature': `t=${t},v1=${crypto.createHmac('sha256', secreto).update(`${t}.${crudo}`).digest('hex')}` } });
}
async function suscribir() {
    const r = await api('/pagos/checkout', { token: 't-ana', body: { tipo: 'producto', id: 'ats', metodo: 'stripe', renovar: true } });
    assert.equal(r.status, 200);
    await aviso('checkout.session.completed', { id: 'cs_test_abcdefghij', client_reference_id: r.body.venta, payment_status: 'paid', payment_intent: null, invoice: 'in_primera', subscription: 'sub_12345678', amount_total: 900, currency: 'usd' });
    for (const s of db.pg_suscripciones) s.estado ??= 'activa'; // lo que hace el valor por defecto de la tabla
    return r.body.venta;
}
const dias = iso => (new Date(iso) - Date.now()) / 86400000;

test('checkout con renovación: modo suscripción mensual; un pago único no se puede renovar', async () => {
    await suscribir();
    const { p } = stripe[0];
    assert.equal(p.get('mode'), 'subscription');
    assert.equal(p.get('line_items[0][price_data][recurring][interval]'), 'month');
    assert.equal((await api('/pagos/checkout', { token: 't-ana', body: { tipo: 'producto', id: 'curso_skool', metodo: 'stripe', renovar: true } })).status, 400);
    delete process.env.PAGOS_SUSCRIPCIONES;
    try { assert.equal((await api('/pagos/checkout', { token: 't-ana', body: { tipo: 'producto', id: 'ats', metodo: 'stripe', renovar: true } })).status, 400); } finally { process.env.PAGOS_SUSCRIPCIONES = '1'; }
});

test('primera compra: registra la suscripción y da acceso con margen', async () => {
    await suscribir();
    assert.equal(db.pg_suscripciones.length, 1);
    assert.equal(db.pg_suscripciones[0].referencia, 'sub_12345678');
    assert.equal(db.pg_ventas[0].referencia, 'in_primera');
    assert.equal(db.pg_accesos.length, 1);
    assert.ok(dias(db.pg_accesos[0].vence) > 33);
});

test('renovación: crea la venta del mes una sola vez, aunque el aviso se repita, con las dos versiones de la API', async () => {
    await suscribir();
    const f = { id: 'in_segunda', billing_reason: 'subscription_cycle', subscription: 'sub_12345678', amount_paid: 900, currency: 'usd' };
    await aviso('invoice.paid', f);
    await aviso('invoice.paid', f);
    assert.equal(db.pg_ventas.length, 2);
    assert.equal(db.pg_accesos.length, 2);
    const { subscription, ...nueva } = f;
    await aviso('invoice.paid', { ...nueva, id: 'in_tercera', parent: { subscription_details: { subscription } } });
    assert.equal(db.pg_ventas.length, 3);
    await aviso('invoice.paid', { ...f, id: 'in_primera', billing_reason: 'subscription_create' });
    assert.equal(db.pg_ventas.length, 3, 'la primera factura ya entró por el checkout');
});

test('renovación: si antes se guardó la venta pero no el acceso, el reintento lo completa', async () => {
    await suscribir();
    await aviso('invoice.paid', { id: 'in_segunda', billing_reason: 'subscription_cycle', subscription: 'sub_12345678', amount_paid: 900, currency: 'usd' });
    db.pg_accesos.pop();
    await aviso('invoice.paid', { id: 'in_segunda', billing_reason: 'subscription_cycle', subscription: 'sub_12345678', amount_paid: 900, currency: 'usd' });
    assert.equal(db.pg_accesos.length, 2);
});

test('cancelar: avisa a Stripe para el final del mes; nadie cancela la de otra persona', async () => {
    await suscribir();
    const id = db.pg_suscripciones[0].id;
    db.pg_suscripciones.push({ ...db.pg_suscripciones[0], id: '99999999-9999-4999-8999-999999999999', user_id: 'otra', referencia: 'sub_deotra123' });
    assert.equal((await api('/pagos/suscripciones/99999999-9999-4999-8999-999999999999/cancelar', { token: 't-ana', method: 'POST' })).status, 404);
    const r = await api(`/pagos/suscripciones/${id}/cancelar`, { token: 't-ana', method: 'POST' });
    assert.equal(r.body.estado, 'cancela_al_vencer');
    assert.equal(stripe.at(-1).p.get('cancel_at_period_end'), 'true');
    await aviso('customer.subscription.deleted', { id: 'sub_12345678' });
    assert.equal(db.pg_suscripciones[0].estado, 'cancelada');
});

test('una empresa no puede cancelar, reembolsar ni aprobar ventas de otra cuenta con su propia firma', async () => {
    await suscribir();
    const suya = { cuenta: OTRA, secreto: WH_ORG };
    await aviso('customer.subscription.deleted', { id: 'sub_12345678' }, suya);
    await aviso('charge.refunded', { id: 'ch_1', refunded: true, invoice: 'in_primera' }, suya);
    assert.equal(db.pg_suscripciones[0].estado ?? 'activa', 'activa');
    assert.equal(db.pg_ventas[0].estado, 'aprobada');
    const { body } = await api('/pagos/checkout', { token: 't-ana', body: { tipo: 'producto', id: 'ats', metodo: 'stripe' } });
    await aviso('checkout.session.completed', { client_reference_id: body.venta, payment_status: 'paid', payment_intent: 'pi_1', amount_total: 900, currency: 'usd' }, suya);
    assert.equal(db.pg_ventas.find(v => v.id === body.venta).estado, 'pendiente');
});

test('reembolso total: corta el acceso; uno parcial no', async () => {
    await suscribir();
    await aviso('charge.refunded', { id: 'ch_1', refunded: false, invoice: 'in_primera' });
    assert.equal(db.pg_ventas[0].estado, 'aprobada');
    await aviso('charge.refunded', { id: 'ch_1', refunded: true, invoice: 'in_primera' });
    assert.equal(db.pg_ventas[0].estado, 'reembolsada');
    assert.ok(dias(db.pg_accesos[0].vence) <= 0);
});

test('borrar la cuenta cancela la suscripción; si Stripe no responde, no se borra', async () => {
    await suscribir();
    fallarStripe = 500;
    assert.equal((await api('/cuenta', { token: 't-ana', method: 'DELETE' })).status, 502);
    fallarStripe = 404;
    assert.equal((await api('/cuenta', { token: 't-ana', method: 'DELETE' })).status, 200, 'si ya no existe en Stripe, se sigue');
    assert.equal(stripe.at(-1).metodo, 'DELETE');
    assert.equal(db.pg_suscripciones[0].estado, 'cancelada');
});

test('reparto automático: Stripe transfiere a la empresa y retiene la comisión', async () => {
    await api('/pagos/checkout', { token: 't-ana', body: { tipo: 'producto', id: 'ats', metodo: 'stripe' }, headers: { 'x-org': 'agencia' } });
    await api('/pagos/checkout', { token: 't-ana', body: { tipo: 'producto', id: 'ats', metodo: 'stripe', renovar: true }, headers: { 'x-org': 'agencia' } });
    assert.equal(stripe[0].p.get('payment_intent_data[transfer_data][destination]'), 'acct_12345678');
    assert.equal(stripe[0].p.get('payment_intent_data[application_fee_amount]'), '90');
    assert.equal(stripe[1].p.get('subscription_data[application_fee_percent]'), '10');
    assert.equal(db.pg_ventas[0].reparto, true);
    db.pg_organizaciones[0].stripe_cuenta = null; limpiarCacheOrgs();
    await api('/pagos/checkout', { token: 't-ana', body: { tipo: 'producto', id: 'ats', metodo: 'stripe' }, headers: { 'x-org': 'agencia' } });
    assert.equal(stripe[2].p.has('payment_intent_data[transfer_data][destination]'), false);
    assert.equal('reparto' in db.pg_ventas[2], false, 'sin cuenta conectada no se usa la columna nueva');
});

test('liquidación: suma por empresa y moneda, sin mezclar lo ya repartido ni lo reembolsado', () => {
    const v = (cuenta, monto, comision_monto, x = {}) => ({ org_id: ORG, estado: 'aprobada', moneda: 'EUR', cuenta, monto, comision_monto, ...x });
    const [g] = L.calcular([v('plataforma', 20, 2), v('plataforma', 30, 3, { reparto: true }), v('empresa', 50, 5), v('plataforma', 99, 9, { estado: 'reembolsada' }), { ...v('plataforma', 10, 0), org_id: null }]);
    assert.deepEqual(g, { org_id: ORG, moneda: 'EUR', ventas: 3, vendido: 100, comision: 10, a_pagar: 18, a_cobrar: 5, repartido: 27, saldo: 13 });
    assert.equal(L.calcular([v('plataforma', 0.1, 0), v('plataforma', 0.2, 0)])[0].saldo, 0.3);
    assert.equal(L.calcular([v('plataforma', 1, 0), v('plataforma', 1, 0, { moneda: 'USD' })]).length, 2);
    assert.throws(() => L.rangoDe('2026-13'), /AAAA-MM/);
    assert.equal(L.rangoDe('2026-12').hasta, '2027-01-01T00:00:00.000Z');
});

test('cerrar un mes: solo superadmin, solo meses terminados y una vez', async () => {
    db.pg_ventas.push({ id: 'v1', org_id: ORG, estado: 'aprobada', moneda: 'EUR', cuenta: 'plataforma', monto: 20, comision_monto: 2, aprobada_at: '2026-01-31T23:00:00.000Z' });
    db.pg_ventas.push({ id: 'v2', org_id: ORG, estado: 'aprobada', moneda: 'EUR', cuenta: 'plataforma', monto: 99, comision_monto: 9, aprobada_at: '2026-02-01T00:00:00.000Z' });
    const body = { mes: '2026-01', org_id: ORG, moneda: 'EUR', nota: 'transf. 1' };
    assert.equal((await api('/superadmin/liquidaciones', { token: 't-ana', body })).status, 403);
    assert.equal((await api('/superadmin/liquidaciones', { token: 't-super', body })).body.saldo, 18);
    assert.equal((await api('/superadmin/liquidaciones', { token: 't-super', body })).status, 400);
    const { items } = (await api('/superadmin/liquidaciones?mes=2026-01', { token: 't-super' })).body;
    assert.equal(items[0].empresa, 'Agencia');
    assert.equal(items[0].cerrada.saldo, 18);
    await assert.rejects(L.cerrar({ mes: '2026-02', orgId: ORG, moneda: 'EUR', por: 'x', ahora: new Date('2026-02-10') }), /no terminó/);
});

test('aviso de vencimiento: una sola vez, y no a quien ya renueva solo o renovó', async () => {
    const en = d => new Date(Date.now() + d * 86400000).toISOString();
    db.pg_accesos.push({ id: 1, user_id: ANA, producto: 'ats', vence: en(3) }, { id: 2, user_id: ANA, producto: 'curso_skool', vence: en(20) });
    const enviados = [];
    const correr = () => S.avisarVencimientos({ enviar: async m => { enviados.push(m); }, base: 'https://pg.test' });
    assert.equal((await correr()).avisados, 1);
    assert.match(enviados[0].asunto, /ATS vence/);
    assert.equal((await correr()).avisados, 0);
    db.pg_accesos[0].aviso_at = null;
    db.pg_accesos.push({ id: 3, user_id: ANA, producto: 'ats', vence: en(33) });
    assert.equal((await correr()).avisados, 0, 'ya renovó');
    assert.equal((await api('/pagos/avisos-vencimiento', { method: 'POST' })).status, 401);
});
