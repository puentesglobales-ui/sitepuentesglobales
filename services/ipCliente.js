/**
 * IP del visitante para el límite de pedidos. En DigitalOcean hay más de un proxy delante y
 * req.ip puede ser la del proxy: todos los visitantes compartirían un mismo límite.
 * CLIENT_IP_HEADER nombra la cabecera que pone la plataforma ("do-connecting-ip"). No cargarla
 * en Render: ahí la cabecera la podría inventar cualquiera.
 */
export function ipCliente(req) {
  const cabecera = (process.env.CLIENT_IP_HEADER || '').trim();
  return (cabecera && String(req.get(cabecera) || '').trim()) || req.ip;
}
