import { AdapterManager } from '../services/jobAdapters/AdapterManager.js';
import { normalizar } from '../services/destinos.js';

// Las fuentes tienen cuota mensual y miles de personas buscan lo mismo ("enfermera" en
// Alemania): cada búsqueda se guarda unas horas. Las vacías y las incompletas no.
export const CACHE_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE = 400;
const cache = new Map();
export const limpiarCache = () => cache.clear();

export async function buscarConCache(query, location, ahora = Date.now()) {
  const clave = `${normalizar(query)}|${normalizar(location)}`;
  const hit = cache.get(clave);
  if (hit && ahora - hit.at < CACHE_MS) return hit.valor;
  const valor = await AdapterManager.buscar(query, location);
  if (valor.jobs.length && !valor.incompleta) {
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
    cache.set(clave, { at: ahora, valor });
  }
  return valor;
}

export const searchJobs = async (req, res) => {
  try {
    const query = String(req.query.q || req.query.profession || '').slice(0, 100);
    const location = String(req.query.location || req.query.country || '').slice(0, 60);

    const { jobs, interpretacion } = await buscarConCache(query, location);

    res.json({
      success: true,
      total: jobs.length,
      query,
      location,
      interpretacion,
      items: jobs
    });
  } catch (err) {
    console.error('Error al buscar empleos:', err.message);
    res.status(500).json({
      success: false,
      error: 'Error al buscar empleos'
    });
  }
};
