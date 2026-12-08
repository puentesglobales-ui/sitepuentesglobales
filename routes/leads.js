import { Router } from 'express';
import { buscarLeads, REGIONES, MAX_DESTINOS } from '../services/leadFinder.js';
import { AdzunaAdapter, ReedAdapter } from '../services/jobAdapters/AdapterManager.js';
import { tokenValido } from '../services/ofertasRunner.js';

/**
 * GET /api/v1/leads — candidatos para ALEX IO a partir de ofertas de empleo.
 *
 * Protegida por token: cada corrida gasta cuota de Adzuna, que es **compartida con
 * el producto**. Sin token configurado responde 503, no 200 vacío: "no está
 * configurada" y "no hay leads" son cosas distintas y confundirlas cuesta horas.
 *
 * Parámetros:
 *   q          obligatorio. El término ("whatsapp").
 *   region     default 'europa'. Ver REGIONES.
 *   destinos   opcional: lista separada por comas (máximo MAX_DESTINOS).
 *   limite     default 10, máximo 50.
 */
const router = Router();

function tokenDe(req) {
  return req.get('x-leads-token') || req.query.token || '';
}

router.get('/', async (req, res) => {
  const esperado = (process.env.LEADS_TOKEN || '').trim();
  if (!esperado) {
    return res.status(503).json({
      success: false,
      error: 'La API de leads no está configurada: falta LEADS_TOKEN.'
    });
  }
  if (!tokenValido(tokenDe(req), esperado)) {
    return res.status(401).json({ success: false, error: 'Token inválido.' });
  }

  const q = String(req.query.q || '').trim();
  if (!q) return res.status(400).json({ success: false, error: 'Falta q (el término de búsqueda).' });

  const destinos = String(req.query.destinos || '').split(',').map(s => s.trim()).filter(Boolean);
  if (destinos.length > MAX_DESTINOS) {
    return res.status(400).json({
      success: false,
      error: `Máximo ${MAX_DESTINOS} destinos por corrida: cada uno gasta una consulta de Adzuna.`
    });
  }

  const region = String(req.query.region || 'europa');
  if (!REGIONES[region]) {
    return res.status(400).json({
      success: false,
      error: `Región desconocida: ${region}. Disponibles: ${Object.keys(REGIONES).join(', ')}.`
    });
  }

  const limite = Number.parseInt(req.query.limite, 10) || 10;

  try {
    const r = await buscarLeads({
      q,
      region,
      destinos,
      limite,
      traer: {
        adzuna: (query, destino) => AdzunaAdapter.fetchJobs(query, '', { destino }),
        reed: query => ReedAdapter.fetchJobs(query, '', {})
      }
    });
    res.json({ success: true, ...r });
  } catch (err) {
    res.status(500).json({ success: false, error: 'No se pudo buscar leads.', details: err.message });
  }
});

export default router;
