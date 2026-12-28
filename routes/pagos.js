import { Router } from 'express';
import { requireUser } from '../services/usage.js';
import { adminDisponible, actualizar } from '../services/supabaseAdmin.js';
import { resolverOrg } from '../services/marcaBlanca.js';
import { PROVEEDORES, stripe, mercadopago, paypal, dlocalgo, deMenor } from '../services/pagos/proveedores.js';
import {
  ErrorPago, armarCompra, elegirCuenta, credenciales, filaDeCuenta, claveCuenta, crearVenta, buscarVenta, aprobarVenta, reembolsarVenta, repartoPara
} from '../services/pagos/ventas.js';
import { suscripcionesActivas, esMensual, registrarSuscripcion, renovar, marcarCancelada, suscripcionesDe, cancelar, avisarVencimientos } from '../services/pagos/suscripciones.js';
import { emailDisponible, enviarEmail } from '../services/email.js';
import { tokenValido } from '../services/ofertasRunner.js';

const router = Router();

// Dirección pública del sitio para las vueltas del proveedor (PUBLIC_URL o la del pedido).
const origen = req => (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');

function responderError(res, err) {
  if (err instanceof ErrorPago) return res.status(400).json({ success: false, error: err.message });
  console.error('Error de pagos:', err.message);
  res.status(502).json({ success: false, error: 'No pudimos iniciar el pago. Probá de nuevo en unos minutos o con otro medio de pago.' });
}

// Inicia la compra de un producto o combo. Devuelve la URL del proveedor.
router.post('/checkout', requireUser, async (req, res) => {
  if (!adminDisponible()) return res.status(503).json({ success: false, error: 'Los pagos todavía no están habilitados.' });
  try {
    const { tipo, id, metodo, renovar: pideRenovar } = req.body || {};
    if (!PROVEEDORES[metodo]) throw new ErrorPago('Medio de pago desconocido.');
    const org = await resolverOrg(req);
    const compra = await armarCompra(org, { tipo, id });
    const conRenovacion = pideRenovar === true;
    if (conRenovacion && !(suscripcionesActivas() && metodo === 'stripe' && esMensual(compra.items))) {
      throw new ErrorPago('La renovación automática no está disponible para esta compra.');
    }
    const { cuenta, fila } = await elegirCuenta(org, metodo);
    const venta = await crearVenta({ user: req.user, org, compra, metodo, cuenta });

    const base = origen(req);
    const cuentaKey = claveCuenta(venta);
    const urls = {
      exito: `${base}/pago-resultado.html?venta=${venta.id}`,
      cancelado: `${base}/planes-saas.html?cancelado=1${org ? `&org=${org.slug}` : ''}`,
      notificacion: `${base}/api/v1/pagos/webhook/mercadopago/${cuentaKey}`,
      dlocalNotificacion: `${base}/api/v1/pagos/webhook/dlocalgo/${cuentaKey}`,
      paypalRetorno: `${base}/api/v1/pagos/paypal/retorno?venta=${venta.id}`
    };
    const { url, checkout_id } = await PROVEEDORES[metodo].crearCheckout({
      ...credenciales(fila), venta, urls, renovar: conRenovacion, reparto: repartoPara({ org, metodo, cuenta, venta })
    });
    await actualizar('pg_ventas', `id=eq.${venta.id}`, { checkout_id });
    res.json({ success: true, url, venta: venta.id });
  } catch (err) { responderError(res, err); }
});

// Estado de una compra propia. Si vuelve de Mercado Pago con el id del pago, se confirma
// consultándolo (por si el aviso del proveedor todavía no llegó).
router.get('/venta/:id', requireUser, async (req, res) => {
  try {
    let venta = await buscarVenta(req.params.id);
    if (venta.user_id !== req.user.id) return res.status(404).json({ success: false, error: 'Venta no encontrada.' });
    const pagoId = req.query.payment_id || req.query.collection_id;
    if (venta.estado === 'pendiente' && venta.metodo === 'mercadopago' && pagoId) {
      const pago = await mercadopago.consultarPago(credenciales(await filaDeCuenta(claveCuenta(venta), 'mercadopago')).secretos, pagoId);
      if (pago.aprobado && pago.venta_id === venta.id) venta = (await aprobarVenta(venta.id, pago)).venta;
    }
    if (venta.estado === 'pendiente' && venta.metodo === 'dlocalgo' && venta.checkout_id) {
      const pago = await dlocalgo.consultarPago(credenciales(await filaDeCuenta(claveCuenta(venta), 'dlocalgo')), venta.checkout_id);
      if (pago.aprobado && pago.venta_id === venta.id) venta = (await aprobarVenta(venta.id, pago)).venta;
    }
    // Stripe: se consulta la sesión del checkout (por si el webhook todavía no llegó).
    if (venta.estado === 'pendiente' && venta.metodo === 'stripe' && venta.checkout_id) {
      const pago = await stripe.consultarSesion(credenciales(await filaDeCuenta(claveCuenta(venta), 'stripe')).secretos, venta.checkout_id);
      if (pago.aprobado && pago.venta_id === venta.id) {
        if (pago.suscripcion) await registrarSuscripcion(venta, pago.suscripcion);
        venta = (await aprobarVenta(venta.id, pago)).venta;
      }
    }
    res.json({ success: true, venta: { id: venta.id, estado: venta.estado, concepto: venta.concepto, monto: venta.monto, moneda: venta.moneda, items: venta.items } });
  } catch (err) { responderError(res, err); }
});

// Stripe avisa con un evento firmado. Se verifica con el webhook secret de esa cuenta.
router.post('/webhook/stripe/:cuenta', async (req, res) => {
  try {
    const fila = await filaDeCuenta(req.params.cuenta, 'stripe');
    const { secretos } = credenciales(fila);
    if (!stripe.verificarWebhook(req.rawBody?.toString('utf8') || '', req.get('stripe-signature'), secretos.webhook_secret)) {
      return res.status(400).json({ success: false, error: 'Firma inválida' });
    }
    const evento = req.body;
    const s = evento?.data?.object || {};
    if (evento.type === 'checkout.session.completed' && s.payment_status === 'paid') {
      const ventaId = s.client_reference_id || s.metadata?.venta_id;
      const venta = await buscarVenta(ventaId);
      if (claveCuenta(venta) !== req.params.cuenta) throw new ErrorPago('La venta no es de esta cuenta.');
      const { referencia, suscripcion } = stripe.referenciasDe(s);
      if (suscripcion) await registrarSuscripcion(venta, suscripcion);
      await aprobarVenta(ventaId, { referencia, suscripcion, monto: deMenor(s.amount_total, s.currency || ''), moneda: String(s.currency || '').toUpperCase() });
    }
    // Renovación mensual: la primera factura (subscription_create) ya entró por el checkout.
    if (evento.type === 'invoice.paid' && s.billing_reason === 'subscription_cycle') {
      await renovar({ suscripcion: stripe.suscripcionDeFactura(s), factura: s.id, monto: deMenor(s.amount_paid, s.currency || ''), moneda: s.currency || '', cuenta: req.params.cuenta });
    }
    if (evento.type === 'customer.subscription.deleted') await marcarCancelada(s.id, req.params.cuenta);
    // Reembolso total (refunded solo es true cuando se devolvió todo).
    if (evento.type === 'charge.refunded' && s.refunded === true) await reembolsarVenta('stripe', [s.payment_intent, s.invoice, s.id], req.params.cuenta);
    res.json({ received: true });
  } catch (err) {
    console.error('Webhook de Stripe:', err.message);
    res.status(err instanceof ErrorPago ? 200 : 500).json({ received: false });
  }
});

// Mercado Pago avisa el id del pago; se consulta a Mercado Pago para saber si se cobró.
router.post('/webhook/mercadopago/:cuenta', async (req, res) => {
  try {
    const tipo = req.body?.type || req.query.type || req.query.topic;
    const pagoId = req.body?.data?.id || req.query['data.id'] || req.query.id;
    if (tipo !== 'payment' || !pagoId) return res.sendStatus(200);
    const fila = await filaDeCuenta(req.params.cuenta, 'mercadopago');
    const pago = await mercadopago.consultarPago(credenciales(fila).secretos, pagoId);
    if (pago.aprobado && pago.venta_id) {
      const venta = await buscarVenta(pago.venta_id);
      if (claveCuenta(venta) === req.params.cuenta) await aprobarVenta(venta.id, pago);
    }
    if (pago.reembolsado) await reembolsarVenta('mercadopago', [pago.referencia], req.params.cuenta);
    res.sendStatus(200);
  } catch (err) {
    console.error('Webhook de Mercado Pago:', err.message);
    res.sendStatus(err instanceof ErrorPago ? 200 : 500);
  }
});

// dLocal Go avisa solo el id del pago, firmado. El estado se consulta a dLocal Go.
// Los reembolsos no cambian el estado del pago en su API: el acceso se corta a mano.
router.post('/webhook/dlocalgo/:cuenta', async (req, res) => {
  try {
    const cred = credenciales(await filaDeCuenta(req.params.cuenta, 'dlocalgo'));
    if (!dlocalgo.verificarWebhook(req.rawBody?.toString('utf8') || '', req.get('authorization'), cred.secretos)) {
      return res.status(400).json({ success: false, error: 'Firma inválida' });
    }
    if (!req.body?.payment_id) return res.sendStatus(200);
    const pago = await dlocalgo.consultarPago(cred, req.body.payment_id);
    if (pago.aprobado && pago.venta_id) {
      const venta = await buscarVenta(pago.venta_id);
      if (claveCuenta(venta) === req.params.cuenta && venta.metodo === 'dlocalgo') await aprobarVenta(venta.id, pago);
    }
    res.sendStatus(200);
  } catch (err) {
    console.error('Webhook de dLocal Go:', err.message);
    res.sendStatus(err instanceof ErrorPago ? 200 : 500);
  }
});

/* ─── Suscripciones ───────────────────────────────────────────────────────── */
router.get('/suscripciones', requireUser, async (req, res) => {
  if (!suscripcionesActivas() || !adminDisponible()) return res.json({ success: true, disponible: false, suscripciones: [] });
  try {
    const lista = await suscripcionesDe(req.user.id);
    res.json({ success: true, disponible: true, suscripciones: lista.map(s => ({ id: s.id, concepto: s.concepto, items: s.items, monto: s.monto, moneda: s.moneda, estado: s.estado, created_at: s.created_at })) });
  } catch (err) {
    console.error('Suscripciones:', err.message);
    res.status(500).json({ success: false, error: 'No pudimos leer tus suscripciones.' });
  }
});

router.post('/suscripciones/:id/cancelar', requireUser, async (req, res) => {
  try {
    const s = await cancelar(req.user.id, req.params.id);
    res.json({ success: true, estado: s.estado });
  } catch (err) {
    if (err instanceof ErrorPago) return res.status(404).json({ success: false, error: err.message });
    console.error('Cancelar suscripción:', err.message);
    res.status(502).json({ success: false, error: 'No pudimos cancelar en este momento. Probá de nuevo en unos minutos o escribinos.' });
  }
});

// Cron diario: aviso a quien se le vence un acceso y no tiene renovación automática.
router.post('/avisos-vencimiento', async (req, res) => {
  const esperado = (process.env.OFERTAS_SYNC_TOKEN || '').trim();
  if (!esperado) return res.status(503).json({ success: false, motivo: 'falta configurar el token del cron' });
  if (!tokenValido(req.get('x-sync-token'), esperado)) return res.status(401).json({ success: false, motivo: 'token inválido' });
  if (!adminDisponible() || !emailDisponible() || !suscripcionesActivas()) return res.status(503).json({ success: false, motivo: 'falta configurar Supabase, el email o PAGOS_SUSCRIPCIONES' });
  try {
    res.json({ success: true, ...(await avisarVencimientos({ enviar: enviarEmail, base: origen(req) })) });
  } catch (err) {
    console.error('Avisos de vencimiento:', err.message);
    res.status(500).json({ success: false });
  }
});

// PayPal vuelve al sitio con el id de la orden: se captura el pago desde el servidor.
router.get('/paypal/retorno', async (req, res) => {
  const ventaId = String(req.query.venta || '');
  const destino = `/pago-resultado.html?venta=${encodeURIComponent(ventaId)}`;
  try {
    const venta = await buscarVenta(ventaId);
    if (venta.estado === 'pendiente' && venta.metodo === 'paypal') {
      if (String(req.query.token || '') !== venta.checkout_id) throw new ErrorPago('La orden de PayPal no corresponde a esta compra.');
      const pago = await paypal.capturar(credenciales(await filaDeCuenta(claveCuenta(venta), 'paypal')), req.query.token);
      if (pago.aprobado && pago.venta_id === venta.id) await aprobarVenta(venta.id, pago);
    }
  } catch (err) {
    console.error('Retorno de PayPal:', err.message);
  }
  res.redirect(destino);
});

export default router;
