/**
 * Suscripciones con Stripe: la compra mensual se renueva sola hasta que la persona cancela.
 * Se enciende con PAGOS_SUSCRIPCIONES=1, después de correr 20261222_…sql.
 *
 * Mercado Pago y PayPal siguen con pagos de 30 días: para esos se manda un aviso antes del
 * vencimiento (avisarVencimientos).
 */
import { seleccionar, insertar, actualizar, upsert } from '../supabaseAdmin.js';
import { stripe } from './proveedores.js';
import { ErrorPago, credenciales, filaDeCuenta, claveCuenta, filtroCuenta, otorgarAccesos } from './ventas.js';

const redondear = n => Math.round(Number(n) * 100) / 100;
export const suscripcionesActivas = () => (process.env.PAGOS_SUSCRIPCIONES || '').trim() === '1';

// Solo se renueva lo que es mensual: un producto de pago único no se vuelve a cobrar.
export const esMensual = items => Array.isArray(items) && items.length > 0 && items.every(i => i.periodo === 'mes');

// Se guarda ANTES de aprobar la venta: si fallara después del acceso, quedaría un cobro
// recurrente que el sitio no conoce y que la persona no podría cancelar.
export async function registrarSuscripcion(venta, referencia) {
  if (!/^sub_\w{8,}$/.test(String(referencia || ''))) throw new Error('Suscripción de Stripe no válida');
  await upsert('pg_suscripciones', [{
    user_id: venta.user_id, org_id: venta.org_id, venta_id: venta.id, referencia, cuenta: venta.cuenta, concepto: venta.concepto,
    items: venta.items, monto: venta.monto, moneda: venta.moneda, comision_pct: venta.comision_pct, reparto: Boolean(venta.reparto)
  }], 'referencia');
}

/**
 * Cobro de renovación confirmado por Stripe (evento invoice.paid). Crea la venta del mes y
 * extiende el acceso. Es idempotente: la referencia de la factura es única por método.
 */
export async function renovar({ suscripcion, factura, monto, moneda, cuenta }) {
  const [s] = await seleccionar('pg_suscripciones', `select=*&referencia=eq.${encodeURIComponent(suscripcion)}`);
  if (!s) throw new Error(`Renovación de una suscripción desconocida: ${suscripcion}`);
  if (claveCuenta(s) !== cuenta) throw new ErrorPago('La suscripción no es de esta cuenta.');
  if (String(moneda).toUpperCase() !== s.moneda || !(Number(monto) > 0)) throw new ErrorPago('El cobro no coincide con la suscripción.');

  let [venta] = await seleccionar('pg_ventas', `select=*&metodo=eq.stripe&referencia=eq.${encodeURIComponent(factura)}`);
  if (!venta) {
    [venta] = await insertar('pg_ventas', [{
      org_id: s.org_id, user_id: s.user_id, concepto: s.concepto, monto: redondear(monto), moneda: s.moneda, metodo: 'stripe', cuenta: s.cuenta,
      comision_pct: s.comision_pct, comision_monto: redondear(monto * s.comision_pct / 100), estado: 'aprobada', referencia: factura,
      items: s.items, reparto: s.reparto, aprobada_at: new Date().toISOString()
    }], { devolver: true });
  }
  // Si un intento anterior creó la venta pero falló antes del acceso, se completa ahora.
  const accesos = s.user_id ? await seleccionar('pg_accesos', `select=id&venta_id=eq.${venta.id}&limit=1`) : [1];
  if (!accesos.length) await otorgarAccesos({ ...venta, renueva: true });
  return venta;
}

export async function marcarCancelada(referencia, cuenta) {
  await actualizar('pg_suscripciones', `referencia=eq.${encodeURIComponent(referencia)}&${filtroCuenta(cuenta)}`, { estado: 'cancelada', updated_at: new Date().toISOString() });
}

export function suscripcionesDe(userId, filtro = '') {
  return seleccionar('pg_suscripciones', `select=*&user_id=eq.${userId}${filtro}&order=created_at.desc`);
}

// La persona cancela: conserva el acceso hasta el final del mes que ya pagó.
export async function cancelar(userId, id) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) throw new ErrorPago('Suscripción no encontrada.');
  const [s] = await seleccionar('pg_suscripciones', `select=*&id=eq.${id}&user_id=eq.${userId}`);
  if (!s) throw new ErrorPago('Suscripción no encontrada.');
  if (s.estado !== 'activa') return s;
  const { secretos } = credenciales(await filaDeCuenta(claveCuenta(s), 'stripe'));
  await stripe.cancelarSuscripcion(secretos, s.referencia, { yaMismo: false });
  await actualizar('pg_suscripciones', `id=eq.${s.id}`, { estado: 'cancela_al_vencer', updated_at: new Date().toISOString() });
  return { ...s, estado: 'cancela_al_vencer' };
}

// Antes de borrar una cuenta: si alguna no se puede cancelar, se corta el borrado. Si no, a
// esa persona se le seguiría cobrando sin que pueda entrar a cancelar.
export async function cancelarTodas(userId) {
  let lista;
  try { lista = await suscripcionesDe(userId, '&estado=in.(activa,cancela_al_vencer)'); }
  catch (err) {
    if (suscripcionesActivas()) throw err;
    return 0; // nunca se encendieron: la tabla puede no existir todavía
  }
  for (const s of lista) {
    const { secretos } = credenciales(await filaDeCuenta(claveCuenta(s), 'stripe'));
    await stripe.cancelarSuscripcion(secretos, s.referencia, { yaMismo: true }).catch(err => {
      if (!/respondió 404/.test(err.message)) throw err; // 404: ya no existe en Stripe
    });
    await marcarCancelada(s.referencia, claveCuenta(s));
  }
  return lista.length;
}

/**
 * Aviso por email a quien se le vence un acceso mensual en los próximos días y no tiene
 * renovación automática. Un aviso por acceso (aviso_at). Lo llama un cron.
 */
export async function avisarVencimientos({ enviar, base, ahora = new Date(), dias = 5 }) {
  const hasta = new Date(ahora.getTime() + dias * 86400000).toISOString();
  const porVencer = await seleccionar('pg_accesos', `select=*&vence=gt.${ahora.toISOString()}&vence=lte.${hasta}&aviso_at=is.null&order=vence.asc&limit=200`);
  const r = { avisados: 0, omitidos: 0, fallidos: 0 };
  for (const a of porVencer) {
    const [posteriores, subs, ficha, prod] = await Promise.all([
      seleccionar('pg_accesos', `select=id&user_id=eq.${a.user_id}&producto=eq.${a.producto}&or=(vence.is.null,vence.gt.${hasta})&limit=1`),
      suscripcionesDe(a.user_id, '&estado=eq.activa'),
      seleccionar('pg_candidatos', `select=email,nombre&user_id=eq.${a.user_id}`),
      seleccionar('pg_productos', `select=nombre&codigo=eq.${a.producto}`)
    ]);
    const renueva = subs.some(s => (s.items || []).some(i => i.producto === a.producto));
    if (posteriores.length || renueva || !ficha[0]?.email) { r.omitidos++; continue; }
    const nombre = prod[0]?.nombre || a.producto;
    const fecha = new Date(a.vence).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
    try {
      await enviar({
        para: ficha[0].email, asunto: `Tu acceso a ${nombre} vence el ${fecha}`,
        texto: `Hola${ficha[0].nombre ? `, ${ficha[0].nombre.split(' ')[0]}` : ''}:\n\nTu acceso a ${nombre} vence el ${fecha}. No se renueva solo ni se te va a cobrar nada.\n\nSi querés seguir usándolo, podés renovarlo acá: ${base}/planes-saas.html\n\nEquipo de Puentes Globales`
      });
      await actualizar('pg_accesos', `id=eq.${a.id}`, { aviso_at: ahora.toISOString() });
      r.avisados++;
    } catch (err) { console.error('Aviso de vencimiento:', err.message); r.fallidos++; }
  }
  return r;
}
