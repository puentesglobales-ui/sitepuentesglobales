/**
 * Ranking y deduplicación de ofertas.
 *
 * El problema que resuelve: la misma oferta publicada en tres portales entraba
 * tres veces, con tres URLs distintas, y la persona veía la lista repetida sin
 * saber cuál era la buena. Deduplicar por URL no sirve: la URL **es** la
 * diferencia entre las tres copias.
 *
 * La clave es la oferta, no el enlace: título + empresa + ciudad. Y de las copias
 * se queda la mejor, mostrando las demás fuentes como "también en".
 */
import { normalizar } from './destinos.js';

const EMPRESA_DESCONOCIDA = ['empresa confidencial', 'confidencial', 'empresa', ''];

/** La ciudad es la primera parte de la ubicación: "Berlín, Alemania" → "berlin". */
function ciudad(location = '') {
  return normalizar(String(location).split(',')[0] || '');
}

function empresa(job) {
  const e = normalizar(job.company || '');
  return EMPRESA_DESCONOCIDA.includes(e) ? '' : e;
}

/**
 * Clave de la oferta.
 *
 * Si no hay empresa identificable cae a la URL: dos ofertas de "Empresa
 * Confidencial" con el mismo título en la misma ciudad **no son la misma oferta**,
 * y fusionarlas escondería una.
 */
export function claveOferta(job = {}) {
  const titulo = normalizar(job.title || '');
  const emp = empresa(job);
  if (!titulo || !emp) return `url:${job.url || job.id || ''}`;
  return `${titulo}|${emp}|${ciudad(job.location)}`;
}

/** ¿El texto menciona patrocinio de visa o reubicación? Señal fuerte de "vale la pena". */
const RE_VISA = /\b(visa|sponsorship|patrocin\w*|relocation|reubicaci\w*|work permit|permiso de trabajo)\b/i;

function diasDesde(createdAt) {
  if (!createdAt) return null;
  const t = new Date(createdAt).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, (Date.now() - t) / 86400000);
}

/**
 * Puntaje de una oferta. Más alto es mejor. Determinista: mismas entradas, mismo
 * resultado (no usa azar ni la hora salvo para la antigüedad).
 */
export function puntaje(job = {}, terminos = []) {
  let p = 0;
  const titulo = normalizar(job.title || '');
  const desc = normalizar(job.description || '');
  const lista = (terminos || []).map(t => normalizar(t)).filter(Boolean);

  if (lista.length) {
    if (lista.some(t => titulo.includes(t))) p += 5; // es el trabajo pedido: pesa más que tener salario
    else if (lista.some(t => desc.includes(t))) p += 2;
  }

  // Salario: el publicado por la empresa vale más que el que estima el portal.
  if (job.salario_max != null || job.salario_min != null) p += job.salario_estimado ? 1 : 2;

  // Antigüedad.
  const dias = diasDesde(job.created_at);
  if (dias !== null) {
    if (dias <= 7) p += 1.5;
    else if (dias <= 30) p += 0.5;
  }

  // Señales de que la oferta sirve para alguien que se muda.
  if (RE_VISA.test(`${job.title || ''} ${job.description || ''}`)) p += 2;
  if (/remot|remote|teletrabajo/i.test(`${job.location || ''} ${job.title || ''}`)) p += 0.5;

  return p;
}

function conSalarioReal(job) {
  return (job.salario_max != null || job.salario_min != null) && !job.salario_estimado;
}

function largoDescripcion(job) {
  return String(job.description || '').length;
}

/**
 * De un grupo de copias, cuál se muestra.
 *
 * 1. La que tiene **salario publicado por la empresa** (no estimado).
 * 2. La de descripción más larga: la copia del portal original suele ser la
 *    completa y las demás un resumen.
 * 3. La más reciente.
 */
export function mejorCopia(copias = []) {
    const ordenadas = [...copias].sort((a, b) => {
        if (conSalarioReal(a) !== conSalarioReal(b)) return conSalarioReal(a) ? -1 : 1;
        if (largoDescripcion(a) !== largoDescripcion(b)) return largoDescripcion(b) - largoDescripcion(a);
        const fa = new Date(a.created_at || 0).getTime() || 0;
        const fb = new Date(b.created_at || 0).getTime() || 0;
        return fb - fa;
    });
    // Copia: quien sume `puntaje` o `tambien_en` no puede mutar la oferta original.
    return { ...(ordenadas[0] || {}) };
}

/**
 * Junta las copias de la misma oferta. Devuelve una por oferta, con `tambien_en`
 * (las otras fuentes) y `copias` (cuántas eran).
 */
export function agruparOfertas(jobs = []) {
  const grupos = new Map();
  for (const job of jobs) {
    const k = claveOferta(job);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(job);
  }

  return [...grupos.values()].map(copias => {
    const mejor = { ...mejorCopia(copias) };
    const fuentes = [...new Set(copias.map(c => c.source).filter(Boolean))];
    mejor.tambien_en = fuentes.filter(f => f !== mejor.source);
    mejor.copias = copias.length;
    return mejor;
  });
}

/**
 * Alterna países respetando el orden dentro de cada uno: buscando en varios a la vez, la
 * fuente que manda más ofertas de un país no puede tapar a los demás.
 */
export function alternarPaises(jobs = []) {
  const grupos = new Map();
  for (const j of jobs) {
    const k = j.pais || j.source || '';
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(j);
  }
  const listas = [...grupos.values()], salida = [];
  for (let i = 0; salida.length < jobs.length; i++) for (const l of listas) if (l[i]) salida.push(l[i]);
  return salida;
}

/**
 * El pipeline que usa la búsqueda: agrupa, puntúa y ordena.
 *
 * `limite` corta la lista: una búsqueda que devuelve 300 ofertas no se lee, y
 * además se pagina en el cliente.
 */
export function ordenarOfertas(jobs = [], { terminos = [], limite = 60 } = {}) {
  return agruparOfertas(jobs)
    .map(job => ({ ...job, puntaje: puntaje(job, terminos) }))
    .sort((a, b) => {
      if (b.puntaje !== a.puntaje) return b.puntaje - a.puntaje;
      const fa = new Date(a.created_at || 0).getTime() || 0;
      const fb = new Date(b.created_at || 0).getTime() || 0;
      return fb - fa;
    })
    .slice(0, limite);
}
