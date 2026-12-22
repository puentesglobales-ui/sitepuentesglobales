/**
 * Liquidación mensual con las empresas de marca blanca, por moneda:
 *  - Cobros con la cuenta de Puentes Globales → se le debe a la empresa el monto menos la comisión.
 *  - Cobros con la cuenta de la empresa → la empresa debe la comisión.
 *  - Cobros con reparto automático de Stripe → ya se repartieron: se informan y no suman saldo.
 * saldo > 0: Puentes Globales le paga a la empresa. saldo < 0: la empresa paga la comisión.
 */
import { seleccionar, insertar } from '../supabaseAdmin.js';

const redondear = n => Math.round(Number(n) * 100) / 100;
export class ErrorLiquidacion extends Error {}
const POR_PAGINA = 1000; // Supabase corta las respuestas en 1000 filas

export function rangoDe(mes) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(mes || ''));
  if (!m) throw new ErrorLiquidacion('El mes va en formato AAAA-MM.');
  return { desde: new Date(Date.UTC(+m[1], +m[2] - 1, 1)).toISOString(), hasta: new Date(Date.UTC(+m[1], +m[2], 1)).toISOString() };
}

export function calcular(ventas) {
  const grupos = new Map();
  for (const v of ventas) {
    if (!v.org_id || v.estado !== 'aprobada') continue;
    const k = `${v.org_id}|${v.moneda}`;
    if (!grupos.has(k)) grupos.set(k, { org_id: v.org_id, moneda: v.moneda, ventas: 0, vendido: 0, comision: 0, a_pagar: 0, a_cobrar: 0, repartido: 0 });
    const g = grupos.get(k);
    const monto = Number(v.monto), comision = Number(v.comision_monto);
    g.ventas++; g.vendido += monto; g.comision += comision;
    if (v.cuenta === 'empresa') g.a_cobrar += comision;
    else if (v.reparto) g.repartido += monto - comision;
    else g.a_pagar += monto - comision;
  }
  return [...grupos.values()].map(g => {
    for (const c of ['vendido', 'comision', 'a_pagar', 'a_cobrar', 'repartido']) g[c] = redondear(g[c]);
    return { ...g, saldo: redondear(g.a_pagar - g.a_cobrar) };
  });
}

async function ventasDe(mes, orgId) {
  const { desde, hasta } = rangoDe(mes);
  const todas = [];
  for (let offset = 0; ; offset += POR_PAGINA) {
    const p = await seleccionar('pg_ventas', `select=*&estado=eq.aprobada&${orgId ? `org_id=eq.${orgId}` : 'org_id=not.is.null'}&aprobada_at=gte.${desde}&aprobada_at=lt.${hasta}&order=id.asc&limit=${POR_PAGINA}&offset=${offset}`);
    todas.push(...p);
    if (p.length < POR_PAGINA) return todas;
  }
}

export async function liquidacionDe(mes, orgId = null) {
  const [ventas, cerradas] = await Promise.all([
    ventasDe(mes, orgId),
    seleccionar('pg_liquidaciones', `select=*&mes=eq.${mes}${orgId ? `&org_id=eq.${orgId}` : ''}`)
  ]);
  const items = calcular(ventas).map(g => {
    const c = cerradas.find(x => x.org_id === g.org_id && x.moneda === g.moneda);
    return { ...g, cerrada: c ? { saldo: Number(c.saldo), nota: c.nota, fecha: c.created_at } : null };
  });
  // Un mes ya cerrado cuyas ventas después se reembolsaron por completo también se muestra.
  for (const c of cerradas) {
    if (!items.some(i => i.org_id === c.org_id && i.moneda === c.moneda)) {
      items.push({ org_id: c.org_id, moneda: c.moneda, ventas: 0, vendido: 0, comision: 0, a_pagar: 0, a_cobrar: 0, repartido: 0, saldo: 0, cerrada: { saldo: Number(c.saldo), nota: c.nota, fecha: c.created_at } });
    }
  }
  return items;
}

// Cerrar = dejar registrado que se pagó o cobró. Solo meses terminados y una vez por moneda.
export async function cerrar({ mes, orgId, moneda, nota, por, ahora = new Date() }) {
  if (new Date(rangoDe(mes).hasta) > ahora) throw new ErrorLiquidacion('El mes todavía no terminó.');
  if (!/^[0-9a-f-]{36}$/i.test(String(orgId))) throw new ErrorLiquidacion('Empresa no encontrada.');
  const item = (await liquidacionDe(mes, orgId)).find(i => i.moneda === moneda);
  if (!item) throw new ErrorLiquidacion('No hay ventas para liquidar en ese mes y moneda.');
  if (item.cerrada) throw new ErrorLiquidacion('Ese mes ya está cerrado.');
  const { cerrada, ...detalle } = item;
  await insertar('pg_liquidaciones', [{ org_id: orgId, mes, moneda, saldo: item.saldo, detalle, nota: nota ? String(nota).slice(0, 500) : null, cerrada_por: por }]);
  return item.saldo;
}
