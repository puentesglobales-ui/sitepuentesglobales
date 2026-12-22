/**
 * Ofertas recomendadas según el perfil del CV: puesto traducido al idioma de cada país
 * elegido, contra la base propia. Solo para quien dio el permiso "recomendar_ofertas".
 */
import { DESTINOS } from './destinos.js';
import { traducirProfesion } from './esco.js';
import { coincideAlguno } from './jobAdapters/AdapterManager.js';

const MAX = 12;
// Fuera lo que rompe la sintaxis del filtro de PostgREST.
const limpio = t => String(t || '').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();

export function consultaPara({ pais, terminos }) {
  const or = terminos.map(limpio).filter(t => t.length >= 3).slice(0, 5).map(t => `titulo.ilike.*${encodeURIComponent(t)}*`).join(',');
  if (!or) return null;
  return `select=*&activa=eq.true&pais=eq.${pais}&or=(${or})&order=publicado_at.desc.nullslast&limit=40`;
}

// Sin pasaporte europeo, una oferta que patrocina visa vale más que una nueva.
export function puntuar(o, { necesitaVisa, ahora = Date.now() }) {
  let p = 0;
  const motivos = [];
  if (necesitaVisa && o.visa_patrocinio && Number(o.visa_confianza) >= 0.9) { p += 40; motivos.push('Patrocina visa'); }
  const dias = o.publicado_at ? (ahora - new Date(o.publicado_at).getTime()) / 86400000 : 60;
  p += Math.max(0, 30 - dias);
  if (dias <= 3) motivos.push('Publicada hace poco');
  if (o.salario_min || o.salario_max) { p += 5; motivos.push('Informa el salario'); }
  return { puntos: p, motivos };
}

export async function recomendar({ userId, seleccionar, traducir = traducirProfesion }) {
  const [permiso] = await seleccionar('pg_consentimientos', `select=aceptado&user_id=eq.${userId}&tipo=eq.recomendar_ofertas&order=created_at.desc&limit=1`);
  if (!permiso?.aceptado) return { ofertas: [], motivo: 'sin_permiso' };
  const [perfil] = await seleccionar('pg_perfiles', `select=puesto,paises,situacion&user_id=eq.${userId}`);
  const paises = (perfil?.paises || []).filter(c => DESTINOS[c]);
  if (!perfil?.puesto || !paises.length) return { ofertas: [], motivo: 'sin_perfil' };

  const profesion = await traducir(perfil.puesto).catch(() => null);
  const base = perfil.puesto.split('/').map(s => s.trim()).filter(Boolean);
  const necesitaVisa = perfil.situacion?.pasaporte_ue !== 'si' && perfil.situacion?.permiso !== 'si';
  const listas = await Promise.all(paises.map(async pais => {
    const terminos = [...new Set([...DESTINOS[pais].idiomas.flatMap(l => profesion?.terminos?.[l] || []), ...base])].slice(0, 5);
    const q = consultaPara({ pais, terminos });
    const filas = q ? await seleccionar('pg_ofertas_publicas', q) : [];
    return filas.filter(o => coincideAlguno(o.titulo, terminos));
  }));
  const vistas = new Set();
  const ofertas = listas.flat()
    .filter(o => { const k = `${limpio(o.titulo)}|${limpio(o.empresa)}`.toLowerCase(); return !vistas.has(k) && vistas.add(k); })
    .map(o => ({ o, ...puntuar(o, { necesitaVisa }) }))
    .sort((a, b) => b.puntos - a.puntos).slice(0, MAX)
    .map(({ o, motivos }) => ({ id: o.id, titulo: o.titulo, empresa: o.empresa, ubicacion: o.ubicacion, pais: o.pais, url: o.url, publicado_at: o.publicado_at, motivos }));
  return { ofertas, motivo: ofertas.length ? null : 'sin_resultados', puesto: perfil.puesto };
}
