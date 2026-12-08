/**
 * Buscador de leads para ALEX IO sobre la infraestructura de ofertas.
 *
 * La idea: una empresa que **está contratando a alguien para atender WhatsApp de
 * sus clientes** es una empresa que necesita automatizarlo. Este módulo convierte
 * una búsqueda de empleo en candidatos, y **descarta** lo que no es señal:
 * desarrolladores de la WhatsApp Business API, marketing y puestos internos.
 *
 * Dos reglas que no se negocian:
 *
 * 1. **La cuota de Adzuna es compartida con el producto.** Cada llamada se cuenta
 *    y hay un tope de destinos por corrida; sin eso, una consulta dispara 19
 *    llamadas y deja al sitio sin búsqueda el resto del mes.
 * 2. **No se inventa un candidato.** Lo que no pasa el filtro va a `descartados`
 *    con el motivo, para poder revisarlo.
 */
import { DESTINOS } from './destinos.js';
import { normalizar } from './destinos.js';

// Tope de destinos por corrida: protege la cuota compartida.
export const MAX_DESTINOS = 12;

// Cuántas llamadas se hicieron en la última corrida: la API la devuelve para que
// se vea el gasto de cuota, no para adivinarlo.
export const REGIONES = {
  europa: Object.entries(DESTINOS)
    .filter(([, d]) => d.region === 'europa' && d.adzuna)
    .map(([codigo]) => codigo)
};

// Señales de que el puesto es de atención al cliente.
const ATENCION = [
  'atencion al cliente', 'atencion al publico', 'customer service', 'customer support', 'customer care',
  'soporte al cliente', 'kundenservice', 'kundenbetreuung', 'service client', 'atendimento ao cliente',
  'responder consultas', 'responder mensajes', 'responder a los clientes', 'atender consultas',
  'atender clientes', 'answer customer', 'respond to customer', 'reply to customer', 'inbox',
  'chat support', 'mensajes de clientes', 'consultas de clientes', 'customer inquiries'
];

// Señales de que el puesto es de construir, no de atender.
const DESARROLLO = [
  'business api', 'api de whatsapp', 'whatsapp api', 'integracion', 'integración', 'integrate',
  'developer', 'desarrollador', 'desenvolvedor', 'entwickler', 'développeur', 'devops', 'backend',
  'full stack', 'fullstack', 'automation engineer', 'bot builder', 'chatbot developer'
];

// Señales de que WhatsApp es canal de marketing y no de atención.
const MARKETING = [
  'marketing', 'publicidad', 'advertising', 'growth', 'social media', 'community manager',
  'copywriter', 'campaña', 'campaign', 'performance', 'ads'
];

const TIPOS = {
  ATENCION: 'atencion_whatsapp',
  DESARROLLO: 'desarrollo',
  MARKETING: 'marketing',
  OTRO: 'otro'
};

function contiene(texto, frases) {
  const t = normalizar(texto);
  return frases.some(f => t.includes(normalizar(f)));
}

/**
 * Clasifica una oferta. El orden importa: un desarrollador de la API de WhatsApp
 * también menciona "clientes", y si se clasificara por eso entraría como lead.
 */
export function clasificarOferta(job = {}) {
  const texto = `${job.title || ''} ${job.description || ''}`;
  const tieneWhatsapp = /whats\s*app/i.test(texto);

  if (contiene(texto, DESARROLLO)) {
    return { tipo: TIPOS.DESARROLLO, motivo: 'Es un puesto de desarrollo o de integración, no de atención.' };
  }
  if (!tieneWhatsapp) {
    return { tipo: TIPOS.OTRO, motivo: 'No menciona WhatsApp.' };
  }
  if (contiene(texto, MARKETING)) {
    return { tipo: TIPOS.MARKETING, motivo: 'WhatsApp aparece como canal de marketing, no de atención.' };
  }
  if (contiene(texto, ATENCION)) {
    return { tipo: TIPOS.ATENCION, motivo: 'Pide atender consultas de clientes por WhatsApp.' };
  }
  return { tipo: TIPOS.OTRO, motivo: 'Menciona WhatsApp pero no la atención al cliente.' };
}

/** Separa los que sirven de los que no, sin perder los descartados. */
export function filtrarLeads(jobs = []) {
  const leads = [];
  const descartados = [];
  for (const job of jobs) {
    const { tipo, motivo } = clasificarOferta(job);
    const fila = {
      titulo: job.title || '',
      empresa: job.company || '',
      ubicacion: job.location || '',
      pais: job.pais || '',
      fuente: job.source || '',
      fecha: job.created_at || null,
      url: job.url || ''
    };
    if (tipo === TIPOS.ATENCION) leads.push({ ...fila, tipo, motivo });
    else descartados.push({ ...fila, tipo, motivo });
  }
  return { leads, descartados };
}

/** Saca repetidos por URL y ordena por país para que la lectura sea previsible. */
function unicos(jobs) {
  const vistos = new Set();
  const out = [];
  for (const j of jobs) {
    const clave = j.url || j.id;
    if (!clave || vistos.has(clave)) continue;
    vistos.add(clave);
    out.push(j);
  }
  return out;
}

function destinosDe({ region, destinos }) {
  if (destinos && destinos.length) return destinos.slice(0, MAX_DESTINOS);
  const lista = REGIONES[region] || REGIONES.europa;
  return lista.slice(0, MAX_DESTINOS);
}

/**
 * La corrida completa.
 *
 * `traer` se inyecta para poder probar sin red:
 *   traer.adzuna(query, destino) -> jobs
 *   traer.reed(query) -> jobs
 *
 * Devuelve también `consultas` (cuántas llamadas se hicieron) y los errores por
 * país, para que un fallo de una fuente no parezca "no hay leads".
 */
export async function buscarLeads({ q, region = 'europa', destinos = [], limite = 10, traer } = {}) {
  const consulta = String(q || '').trim();
  if (!consulta) throw new Error('Falta el término de búsqueda (q).');
  if (!traer || typeof traer.adzuna !== 'function') throw new Error('Falta el buscador (traer.adzuna).');

  const lista = destinosDe({ region, destinos });
  let consultas = 0;
  const errores = [];
  const crudos = [];

  for (const destino of lista) {
    consultas++;
    try {
      const jobs = await traer.adzuna(consulta, destino);
      for (const j of jobs || []) crudos.push({ ...j, pais: j.pais || destino });
    } catch (e) {
      errores.push({ destino, error: e.message });
    }
  }

  consultas++;
  try {
    const jobs = typeof traer.reed === 'function' ? await traer.reed(consulta) : [];
    for (const j of jobs || []) crudos.push({ ...j, pais: j.pais || 'reed' });
  } catch (e) {
    errores.push({ destino: 'reed', error: e.message });
  }

  const todos = unicos(crudos);
  const { leads, descartados } = filtrarLeads(todos);

  const porPais = {};
  for (const l of leads) porPais[l.pais || '?'] = (porPais[l.pais || '?'] || 0) + 1;

  return {
    q: consulta,
    region,
    destinos: lista,
    consultas,
    leads: leads.slice(0, Math.max(1, Math.min(50, limite))),
    descartados: descartados.slice(0, 50),
    resumen: {
      encontradas: todos.length,
      leads: leads.length,
      descartados: descartados.length,
      por_pais: porPais
    },
    errores
  };
}
