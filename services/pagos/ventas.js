/**
 * Ventas y accesos: arma la venta con el precio del servidor (nunca el del navegador),
 * elige con qué cuenta se cobra (la de la empresa o, si no tiene, la de la plataforma),
 * calcula la comisión y, cuando el proveedor confirma el pago, da acceso a los productos.
 */
import { seleccionar, insertar, actualizar } from '../supabaseAdmin.js';
import { descifrar } from '../cifrado.js';
import { configPublica } from '../marcaBlanca.js';

export class ErrorPago extends Error {}
const exigir = (cond, msg) => { if (!cond) throw new ErrorPago(msg); };
const redondear = n => Math.round(Number(n) * 100) / 100;
export const DIAS_POR_MES = 30;

// Qué se compra: un producto suelto o un combo, con el precio que corresponde a la empresa.
export async function armarCompra(org, { tipo, id }) {
  const cfg = await configPublica(org);
  if (tipo === 'producto') {
    const p = cfg.productos.find(x => x.codigo === id);
    exigir(p, 'Ese producto no está a la venta.');
    exigir(!p.proximamente, 'Ese producto todavía no está disponible.');
    exigir(Number(p.precio) > 0, 'Ese producto es gratis: no hace falta pagarlo.');
    return { concepto: p.codigo, titulo: p.nombre, monto: redondear(p.precio), moneda: p.moneda, items: [{ producto: p.codigo, cantidad: 1, periodo: p.periodo }] };
  }
  if (tipo === 'combo') {
    const c = cfg.combos.find(x => x.id === id);
    exigir(c, 'Ese combo no está a la venta.');
    exigir(!c.proximamente, 'Ese combo incluye una herramienta que todavía no está disponible.');
    exigir(Number(c.precio) > 0, 'Ese combo es gratis: no hace falta pagarlo.');
    return { concepto: `combo:${c.id}`, titulo: c.nombre, monto: redondear(c.precio), moneda: c.moneda, items: c.items.map(i => ({ producto: i.producto, cantidad: i.cantidad || 1, periodo: c.periodo })) };
  }
  throw new ErrorPago('Tipo de compra desconocido.');
}

// Medio de pago a usar: los de la empresa si tiene alguno activo; si no, los de la plataforma.
export async function elegirCuenta(org, metodo) {
  const activos = filas => filas.filter(f => f.activo && f.credenciales);
  const propios = org ? activos(await seleccionar('pg_org_pagos', `select=*&org_id=eq.${org.id}`)) : [];
  const lista = propios.length ? propios : activos(await seleccionar('pg_org_pagos', 'select=*&org_id=is.null'));
  const fila = lista.find(f => f.metodo === metodo);
  exigir(fila, 'Ese medio de pago no está disponible.');
  return { cuenta: propios.length ? 'empresa' : 'plataforma', fila };
}

export function credenciales(fila) {
  return { publicos: fila.config_publica || {}, secretos: descifrar(fila.credenciales), modo: fila.modo };
}

// Fila de pago de la cuenta con la que se cobró una venta (para confirmar pagos y webhooks).
export async function filaDeCuenta(cuentaClave, metodo) {
  const filtro = cuentaClave === 'plataforma' ? 'org_id=is.null' : `org_id=eq.${cuentaClave}`;
  exigir(cuentaClave === 'plataforma' || /^[0-9a-f-]{36}$/i.test(cuentaClave), 'Cuenta no válida.');
  const [fila] = await seleccionar('pg_org_pagos', `select=*&${filtro}&metodo=eq.${metodo}`);
  exigir(fila && fila.credenciales, 'Medio de pago no configurado.');
  return fila;
}

export function filtroCuenta(clave) {
  if (clave === 'plataforma') return 'cuenta=eq.plataforma';
  exigir(/^[0-9a-f-]{36}$/i.test(String(clave)), 'Cuenta no válida.');
  return `cuenta=eq.empresa&org_id=eq.${clave}`;
}

export const claveCuenta = venta => (venta.cuenta === 'empresa' ? venta.org_id : 'plataforma');

export async function comisionPara(org) {
  if (!org) return 0; // venta propia de Puentes Globales
  if (org.comision_pct !== null && org.comision_pct !== undefined) return Number(org.comision_pct);
  const [p] = await seleccionar('pg_plataforma', 'select=comision_pct');
  return Number(p?.comision_pct ?? 0);
}

// Reparto automático: solo en cobros con Stripe de la plataforma y si la empresa tiene su
// cuenta conectada. En el resto, la liquidación es mensual (liquidaciones.js).
export const repartoPara = ({ org, metodo, cuenta, venta }) => (org?.stripe_cuenta && metodo === 'stripe' && cuenta === 'plataforma'
  ? { cuenta: org.stripe_cuenta, pct: Number(venta.comision_pct), comision: Number(venta.comision_monto) } : null);

export async function crearVenta({ user, org, compra, metodo, cuenta }) {
  const pct = await comisionPara(org);
  const conReparto = Boolean(repartoPara({ org, metodo, cuenta, venta: {} }));
  const [venta] = await insertar('pg_ventas', [{
    org_id: org ? org.id : null, user_id: user.id, concepto: compra.concepto, monto: compra.monto, moneda: compra.moneda,
    metodo, cuenta, comision_pct: pct, comision_monto: redondear(compra.monto * pct / 100), estado: 'pendiente', items: compra.items,
    ...(conReparto ? { reparto: true } : {})
  }], { devolver: true });
  return { ...venta, titulo: compra.titulo };
}

export async function buscarVenta(id) {
  exigir(/^[0-9a-f-]{36}$/i.test(String(id || '')), 'Venta no encontrada.');
  const [venta] = await seleccionar('pg_ventas', `select=*&id=eq.${id}`);
  exigir(venta, 'Venta no encontrada.');
  return venta;
}

// Aprueba una venta con los datos que confirmó el proveedor. Es idempotente: si llega el
// webhook y además la persona vuelve a la página de resultado, el acceso se da una sola vez.
export async function aprobarVenta(ventaId, pago) {
  const venta = await buscarVenta(ventaId);
  if (venta.estado === 'aprobada') return { venta, yaAprobada: true };
  exigir(venta.estado === 'pendiente', `La venta está ${venta.estado}.`);
  const montoOk = Math.abs(Number(pago.monto) - Number(venta.monto)) < 0.01;
  const monedaOk = String(pago.moneda).toUpperCase() === String(venta.moneda).toUpperCase();
  if (!montoOk || !monedaOk) {
    await actualizar('pg_ventas', `id=eq.${venta.id}`, { estado: 'rechazada', referencia: pago.referencia || null });
    throw new ErrorPago('El pago no coincide con el precio de la venta.');
  }
  // Solo pasa a aprobada si sigue pendiente. Postgres bloquea la fila: si llegan dos
  // confirmaciones a la vez, solo una la cambia y solo esa da el acceso.
  const cambiadas = await actualizar('pg_ventas', `id=eq.${venta.id}&estado=eq.pendiente`,
    { estado: 'aprobada', referencia: pago.referencia || null, aprobada_at: new Date().toISOString() }, { devolver: true });
  if (!cambiadas.length) return { venta, yaAprobada: true };
  await otorgarAccesos({ ...venta, renueva: Boolean(pago.suscripcion) });
  return { venta: { ...venta, estado: 'aprobada' }, yaAprobada: false };
}

// El proveedor devolvió el dinero (reembolso total o contracargo): se corta el acceso.
// cuenta: la que avisa. Cada empresa firma sus propios avisos, así que solo puede tocar sus ventas.
export async function reembolsarVenta(metodo, referencias, cuenta, ahora = new Date()) {
  const refs = [...new Set(referencias.filter(r => /^[\w-]{1,80}$/.test(String(r || ''))))];
  if (!refs.length) return null;
  const [venta] = await actualizar('pg_ventas', `metodo=eq.${metodo}&referencia=in.(${refs.join(',')})&estado=eq.aprobada&${filtroCuenta(cuenta)}`, { estado: 'reembolsada' }, { devolver: true });
  if (!venta) return null;
  await actualizar('pg_accesos', `venta_id=eq.${venta.id}`, { vence: ahora.toISOString() });
  return venta;
}

// Un mes puede tener 31 días y Stripe puede tardar en cobrar: margen para no cortar el acceso
// entre una renovación y la siguiente. No se acumula.
export const DIAS_RENOVACION = 34;

// Pago único: acceso sin vencimiento. Mensual: 30 días, que se suman si ya tenía acceso vigente.
// Renovación de una suscripción (venta.renueva): hasta 34 días desde hoy.
export async function otorgarAccesos(venta, ahora = new Date()) {
  const filas = [];
  for (const item of venta.items || []) {
    let vence = null;
    if (item.periodo === 'mes' && venta.renueva) {
      vence = new Date(ahora.getTime() + DIAS_RENOVACION * 24 * 60 * 60 * 1000).toISOString();
    } else if (item.periodo === 'mes') {
      const vigentes = await seleccionar('pg_accesos', `select=vence&user_id=eq.${venta.user_id}&producto=eq.${item.producto}&vence=gt.${ahora.toISOString()}&order=vence.desc&limit=1`);
      const desde = vigentes[0]?.vence ? new Date(vigentes[0].vence) : ahora;
      vence = new Date(desde.getTime() + DIAS_POR_MES * 24 * 60 * 60 * 1000).toISOString();
    }
    filas.push({ user_id: venta.user_id, org_id: venta.org_id, producto: item.producto, origen: 'compra', venta_id: venta.id, vence });
  }
  if (filas.length) await insertar('pg_accesos', filas);
}
