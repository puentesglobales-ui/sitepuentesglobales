import { API_SOURCES, RSS_FEEDS } from '../../config/apis.js';
import { DESTINOS, ADZUNA_TODOS, ADZUNA_EUROPA, PAISES_EUROPA, esEuropa, resolverDestino, normalizar } from '../destinos.js';
import { traducirProfesion } from '../esco.js';
import { ordenarOfertas, alternarPaises } from '../ranking.js';
import { buscarEnDiccionario } from '../profesiones.js';

/**
 * Cada adaptador recibe (query, location, ctx):
 *   ctx.destino   código de destino ('es', 'de', 'remoto'…) o '' para todos
 *   ctx.terminos  la profesión traducida por idioma ({ en: [...], de: [...] }) o null
 * y declara con cubre(destino) si tiene ofertas para ese destino.
 */

const limpiar = (html, max = 280) => {
  const t = String(html || '').replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) + '...' : '';
};

// Términos de búsqueda para los idiomas dados; si no hay traducción, el texto original.
export function terminosPara(ctx, idiomas, query) {
  const t = idiomas.flatMap(l => ctx?.terminos?.[l] || []);
  if (!t.length && query) t.push(query);
  return [...new Set(t)];
}

export function coincideAlguno(texto, terminos) {
  if (!terminos.length) return true;
  const n = normalizar(texto);
  return terminos.some(t => n.includes(normalizar(t)));
}

// Adzuna: what_or para palabras sueltas (Kinderbetreuer Nanny), what_phrase si solo hay frases.
export function parametrosAdzuna(terminos) {
  const sueltas = terminos.filter(t => !/\s/.test(t));
  if (sueltas.length) return `&what_or=${encodeURIComponent(sueltas.join(' '))}`;
  if (terminos.length) return `&what_phrase=${encodeURIComponent(terminos[0])}`;
  return '';
}

// Moneda por país de Adzuna. La API NO devuelve la moneda: devuelve números
// pelados en salary_min/salary_max. Sin esto, el filtro de salario compara
// 40.000 GBP contra 40.000 EUR como si fueran lo mismo.
const MONEDA_POR_PAIS = {
  gb: 'GBP', ie: 'EUR', de: 'EUR', at: 'EUR', fr: 'EUR', nl: 'EUR', be: 'EUR',
  es: 'EUR', it: 'EUR', pt: 'EUR', fi: 'EUR', pl: 'PLN', ch: 'CHF',
  us: 'USD', ca: 'CAD', mx: 'MXN', br: 'BRL', au: 'AUD', nz: 'NZD', in: 'INR', sg: 'SGD',
  za: 'ZAR', no: 'NOK', se: 'SEK', dk: 'DKK'
};

/** País de Adzuna → moneda. Se exporta para poder probarlo: sin esto el filtro de
 *  salario compara 40.000 ZAR contra 40.000 EUR como si fueran lo mismo. */
export { MONEDA_POR_PAIS };

export const ESPERA = { ms: 1500 };

export class AdzunaAdapter {
  static cubre(destino) { return !destino || Boolean(DESTINOS[destino]?.adzuna); }

  static async fetchJobs(query = '', location = '', ctx = {}) {
    const cfg = API_SOURCES.adzuna;
    if (!cfg || !cfg.enabled) return [];
    const destino = ctx.destino ?? resolverDestino(location);
    const paises = destino ? [DESTINOS[destino]?.adzuna].filter(Boolean) : ctx.europa ? ADZUNA_EUROPA : ADZUNA_TODOS;
    const porPagina = paises.length > 6 ? 5 : paises.length > 1 ? 8 : 20;
    const sueltas = (ctx.excluir || []).filter(t => !/\s/.test(t));
    const excluir = sueltas.length ? `&what_exclude=${encodeURIComponent(sueltas.join(' '))}` : '';

    const respuestas = await Promise.allSettled(paises.map(async (pais, i) => {
      if (i >= 6) await new Promise(r => setTimeout(r, Math.floor(i / 6) * ESPERA.ms)); // de a seis: rechaza las ráfagas
      const idioma = DESTINOS[pais].idiomas[0];
      const what = parametrosAdzuna(terminosPara(ctx, [idioma], query));
      const url = `${cfg.url}/${pais}/search/1?app_id=${cfg.appId}&app_key=${cfg.appKey}&results_per_page=${porPagina}${what}${excluir}&content-type=application/json`;
      let res = await fetch(url);
      // Adzuna rechaza las ráfagas: un solo reintento, un rato después.
      if (res.status === 429 || res.status === 503) {
        await new Promise(r => setTimeout(r, ESPERA.ms + Math.random() * ESPERA.ms));
        res = await fetch(url);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return (data.results || []).map(j => ({
        id: `adzuna_${j.id}`,
        title: j.title ? j.title.replace(/<[^>]*>?/gm, '') : 'Oferta de Empleo',
        company: j.company ? j.company.display_name : 'Empresa Confidencial',
        location: j.location ? j.location.display_name : DESTINOS[pais].nombre,
        description: limpiar(j.description),
        url: j.redirect_url,
        source: 'Adzuna',
        tags: [j.category ? j.category.label : 'General'],
        created_at: j.created,

        // 26 nov 2026: antes se descartaban estos campos y por eso la base de
        // ofertas no podía filtrar por contrato ni por salario. Adzuna los
        // devuelve; simplemente no se estaban mapeando.
        pais,
        moneda: MONEDA_POR_PAIS[pais] || null,
        salario_min: Number.isFinite(j.salary_min) ? j.salary_min : null,
        salario_max: Number.isFinite(j.salary_max) ? j.salary_max : null,
        // Cuando Adzuna estima el salario (salary_is_predicted = '1') NO es un
        // dato de la oferta: es una predicción del portal. Se marca para no
        // presentarlo como si la empresa lo hubiera publicado.
        salario_estimado: String(j.salary_is_predicted ?? '') === '1',
        contrato_tiempo: j.contract_time || null,
        contrato_tipo: j.contract_type || null
      }));
    }));
    // Un país que falla no puede dejar sin ofertas a los demás.
    const fallas = respuestas.flatMap((r, i) => r.status === 'rejected' ? [`${paises[i]}: ${r.reason?.message}`] : []);
    if (fallas.length) ctx.incompleta = true;
    if (fallas.length) console.warn('Adzuna, países con error:', fallas.join('; '));
    if (fallas.length && fallas.length === paises.length) throw new Error(fallas[0]);
    return respuestas.flatMap(r => r.status === 'fulfilled' ? r.value : []);
  }
}

export class ReedAdapter {
  static cubre(destino) { return !destino || destino === 'gb' || destino === 'ie'; }

  static async fetchJobs(query = '', location = '', ctx = {}) {
    const cfg = API_SOURCES.reed;
    if (!cfg || !cfg.enabled) return [];
    const [keywords] = terminosPara(ctx, ['en'], query);
    const url = `${cfg.url}?resultsToTake=20${keywords ? `&keywords=${encodeURIComponent(keywords)}` : ''}`;
    const res = await fetch(url, { headers: { Authorization: 'Basic ' + Buffer.from(cfg.apiKey + ':').toString('base64') } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return (data.results || []).map(j => ({
      id: `reed_${j.jobId}`,
      title: j.jobTitle,
      company: j.employerName,
      location: j.locationName || 'Reino Unido / Irlanda',
      description: limpiar(j.jobDescription),
      url: j.jobUrl,
      source: 'Reed.co.uk',
      pais: 'gb',
      tags: [j.expirationDate ? `Expira: ${j.expirationDate}` : 'Europa'],
      created_at: j.date
    }));
  }
}

// Jooble: un sitio y una clave por país. El país va en el idioma de ese sitio ("Deutschland").
const nombreLocal = codigo => new Intl.DisplayNames([DESTINOS[codigo].idiomas[0]], { type: 'region' }).of(codigo.toUpperCase());
const sitioJooble = codigo => codigo === 'us' ? 'jooble.org' : `${codigo === 'gb' ? 'uk' : codigo}.jooble.org`;

export class JoobleAdapter {
  static cubre(destino) { return destino !== 'remoto'; }

  static async fetchJobs(query = '', location = '', ctx = {}) {
    const cfg = API_SOURCES.jooble;
    const destino = ctx.destino ?? resolverDestino(location);
    if (!cfg || !cfg.enabled || !JoobleAdapter.cubre(destino)) return [];
    const paises = (destino ? [destino] : ctx.europa ? PAISES_EUROPA : ADZUNA_TODOS).filter(p => cfg.claves[p]);
    const r = await Promise.allSettled(paises.map(p => JoobleAdapter.enPais(p, query, ctx, paises.length > 1 ? 8 : 20)));
    if (paises.length && r.every(x => x.status === 'rejected')) throw r[0].reason;
    return r.flatMap(x => x.status === 'fulfilled' ? x.value : []);
  }

  static async enPais(destino, query, ctx, max) {
    const [termino = ''] = terminosPara(ctx, [DESTINOS[destino].idiomas[0]], query);
    const res = await fetch(`https://${sitioJooble(destino)}/api/${API_SOURCES.jooble.claves[destino]}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keywords: termino, location: nombreLocal(destino) })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return (data.jobs || []).filter(j => j.link).slice(0, max).map(j => ({
      id: `jooble_${j.id}`,
      title: limpiar(j.title, 200).replace(/\.\.\.$/, '') || 'Oferta de Empleo',
      company: j.company || 'Empresa Confidencial',
      location: j.location || DESTINOS[destino].nombre,
      description: limpiar(j.snippet),
      url: j.link,
      source: 'Jooble',
      tags: [j.type || 'General'],
      created_at: j.updated,
      pais: destino
    }));
  }
}

export class ArbeitsagenturAdapter {
  static cubre(destino) { return !destino || destino === 'de'; }

  static async fetchJobs(query = '', location = '', ctx = {}) {
    const cfg = API_SOURCES.arbeitsagentur;
    if (!cfg || !cfg.enabled) return [];
    const [was] = terminosPara(ctx, ['de'], query);
    const res = await fetch(`${cfg.url}?page=1&size=20${was ? `&was=${encodeURIComponent(was)}` : ''}`, { headers: { 'X-API-Key': 'jobboerse-jobsuche' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return (data.stellenangebote || []).filter(j => j.refnr).map(j => ({
      id: `arbeitsagentur_${j.refnr}`,
      title: j.titel || j.beruf || 'Oferta de Empleo',
      company: j.arbeitgeber || 'Empresa Confidencial',
      location: [j.arbeitsort?.ort, j.arbeitsort?.region].filter(Boolean).join(', ') || 'Alemania',
      description: j.beruf || '',
      // externeUrl la carga quien publica: solo se acepta si es una dirección web.
      url: /^https?:\/\//.test(j.externeUrl || '') ? j.externeUrl : `https://www.arbeitsagentur.de/jobsuche/jobdetail/${encodeURIComponent(j.refnr)}`,
      source: 'Bundesagentur für Arbeit',
      tags: [j.beruf || 'Alemania'],
      created_at: j.aktuelleVeroeffentlichungsdatum,
      pais: 'de'
    }));
  }
}

// InfoJobs manda algunos campos como { id, value } y otros como texto.
const valorIJ = v => String((v && typeof v === 'object' ? v.value : v) ?? '').trim();
// "24.000 €" → 24000. Solo sirve si el período es anual: la base compara importes por año.
const importeIJ = (v, periodo) => {
  const n = Number(valorIJ(v).replace(/[^\d,]/g, '').replace(',', '.'));
  return /año/i.test(valorIJ(periodo)) && n > 0 ? n : null;
};

export class InfoJobsAdapter {
  static cubre(destino) { return !destino || destino === 'es'; }

  static async fetchJobs(query = '', location = '', ctx = {}) {
    const cfg = API_SOURCES.infojobs;
    if (!cfg || !cfg.enabled) return [];
    const [q] = terminosPara(ctx, ['es'], query);
    const res = await fetch(`${cfg.url}?maxResults=20${q ? `&q=${encodeURIComponent(q)}` : ''}`, {
      headers: { Authorization: 'Basic ' + Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64') }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return (data.offers || []).filter(j => j.id && /^https?:\/\//.test(j.link || '')).map(j => ({
      id: `infojobs_${j.id}`,
      title: j.title || 'Oferta de Empleo',
      company: j.author?.name || 'Empresa Confidencial',
      location: [...new Set([valorIJ(j.city), valorIJ(j.province)])].filter(Boolean).join(', ') || 'España',
      description: limpiar(j.requirementMin),
      url: j.link,
      source: 'InfoJobs',
      tags: [valorIJ(j.category) || 'General'],
      created_at: j.published,
      pais: 'es',
      moneda: 'EUR',
      salario_min: importeIJ(j.salaryMin, j.salaryPeriod),
      salario_max: importeIJ(j.salaryMax, j.salaryPeriod),
      contrato_tiempo: /completa/i.test(valorIJ(j.workDay)) ? 'full_time' : /parcial/i.test(valorIJ(j.workDay)) ? 'part_time' : null,
      contrato_tipo: /indefinido/i.test(valorIJ(j.contractType)) ? 'permanent' : /duraci[oó]n determinada|temporal/i.test(valorIJ(j.contractType)) ? 'temporary' : null,
      noGuardar: true // hasta confirmar que sus condiciones permiten almacenar
    }));
  }
}

export class FindWorkAdapter {
  static cubre(destino) { return !destino || ['remoto', 'de', 'fr', 'nl', 'gb', 'ie', 'no'].includes(destino); }

  static async fetchJobs(query = '', location = '', ctx = {}) {
    const cfg = API_SOURCES.findwork;
    if (!cfg || !cfg.enabled) return [];
    const terminos = terminosPara(ctx, ['en'], query);
    const [search] = terminos;
    const url = search ? `${cfg.url}/?search=${encodeURIComponent(search)}` : `${cfg.url}/?sort_by=relevance`;
    const res = await fetch(url, { headers: { Authorization: `Token ${cfg.bearerToken}` } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    // FindWork busca en todo el texto ("driver" trae programadores de drivers): filtrar por título.
    return (data.results || []).filter(j => j.role && coincideAlguno(decodeXml(j.role), terminos)).slice(0, 25).map(j => ({
      id: `findwork_${j.id}`,
      title: decodeXml(j.role),
      company: j.company_name,
      location: j.location || (j.remote ? 'Remoto Europa' : 'Europa'),
      description: limpiar(j.text),
      url: j.url,
      source: 'FindWork.dev',
      tags: j.keywords || [],
      created_at: j.date_posted
    }));
  }
}

// Himalayas: trabajo remoto de todo el mundo, con el país desde donde se puede trabajar.
// Sus condiciones: usar applicationLink sin cambiarlo, nombrar la fuente y quitar lo vencido
// (por eso no se guarda en la base propia: noGuardar).
export class HimalayasAdapter {
  static cubre() { return true; }

  static async fetchJobs(query = '', location = '', ctx = {}) {
    const cfg = API_SOURCES.himalayas;
    if (!cfg || !cfg.enabled || ctx.europa) return [];
    const destino = ctx.destino ?? resolverDestino(location);
    const terminos = terminosPara(ctx, ['en'], query);
    const filtros = new URLSearchParams();
    if (terminos.length) filtros.set('q', terminos[0]);
    if (destino === 'remoto') filtros.set('worldwide', 'true');
    else if (destino) filtros.set('country', destino.toUpperCase());
    const res = await fetch(terminos.length || destino ? `${cfg.url}/search?${filtros}` : `${cfg.url}?limit=20`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const anual = j => (j.salaryPeriod || 'annual') === 'annual' && Boolean(j.currency);
    return (data.jobs || [])
      .filter(j => /^https:\/\//.test(j.applicationLink || '') && !(j.expiryDate * 1000 < Date.now()) && coincideAlguno(j.title, terminos))
      .slice(0, 20)
      .map(j => ({
        id: `himalayas_${j.guid || j.applicationLink}`,
        title: j.title,
        company: j.companyName,
        location: j.locationRestrictions?.length ? `Remoto · ${j.locationRestrictions.slice(0, 3).join(', ')}${j.locationRestrictions.length > 3 ? '…' : ''}` : 'Remoto · todo el mundo',
        description: limpiar(j.excerpt),
        url: j.applicationLink,
        source: 'Himalayas',
        tags: j.categories || [],
        created_at: j.pubDate ? new Date(j.pubDate * 1000).toISOString() : null,
        pais: destino && destino !== 'remoto' ? destino : null,
        moneda: anual(j) ? j.currency : null,
        salario_min: anual(j) ? j.minSalary ?? null : null,
        salario_max: anual(j) ? j.maxSalary ?? null : null,
        contrato_tiempo: { 'Full Time': 'full_time', 'Part Time': 'part_time' }[j.employmentType] || null,
        noGuardar: true
      }));
  }
}

export class ArbeitnowAdapter {
  static cubre(destino) { return !destino || destino === 'de' || destino === 'remoto'; }

  static async fetchJobs(query = '', location = '', ctx = {}) {
    const res = await fetch('https://www.arbeitnow.com/api/job-board-api');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const terminos = terminosPara(ctx, ['de', 'en'], query);
    return (data.data || [])
      .filter(j => coincideAlguno(j.title, terminos))
      .slice(0, 25)
      .map(j => ({
        id: `arbeitnow_${j.slug}`,
        title: j.title,
        company: j.company_name,
        location: j.location || 'Alemania / Remoto',
        description: limpiar(j.description),
        url: j.url,
        source: 'Arbeitnow',
        tags: j.tags || [],
        created_at: j.created_at
      }));
  }
}

export class RemoteOKAdapter {
  static cubre(destino) { return !destino || destino === 'remoto'; }

  static async fetchJobs(query = '', location = '', ctx = {}) {
    const res = await fetch('https://remoteok.com/api', { headers: { 'User-Agent': 'PuentesGlobalesBot/2.0' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const terminos = terminosPara(ctx, ['en'], query);
    return (Array.isArray(data) ? data.slice(1) : [])
      .filter(j => j && j.position && coincideAlguno(j.position, terminos))
      .slice(0, 25)
      .map(j => ({
        id: `remoteok_${j.id}`,
        title: j.position,
        company: j.company,
        location: j.location || 'Mundial / Remoto',
        description: limpiar(j.description),
        url: j.url || `https://remoteok.com/remote-jobs/${j.id}`,
        source: 'RemoteOK',
        tags: j.tags || [],
        created_at: j.date
      }));
  }
}

// Remotive se quitó: sus términos prohíben mostrar sus ofertas a cambio de registro,
// y el buscador de Puentes Globales exige cuenta.

// Feeds RSS genéricos (variable RSS_FEEDS). Parser mínimo sin dependencias.
function decodeXml(s = '') {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&');
}

function tag(xml, name) {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decodeXml(m[1]).trim() : '';
}

export function parseRss(xml, feedName) {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  return blocks.map((b, i) => {
    const atomLink = (b.match(/<link[^>]*href="([^"]+)"/i) || [])[1];
    const url = tag(b, 'link') || decodeXml(atomLink || '');
    const text = (tag(b, 'description') || tag(b, 'summary') || tag(b, 'content')).replace(/<[^>]*>?/gm, ' ').replace(/\s+/g, ' ').trim();
    return {
      id: `rss_${feedName}_${url || i}`,
      title: tag(b, 'title') || 'Oferta de Empleo',
      company: tag(b, 'author') || tag(b, 'dc:creator') || feedName,
      location: 'Remoto / Global',
      description: text ? text.slice(0, 280) + '...' : '',
      url,
      source: `RSS: ${feedName}`,
      tags: [],
      created_at: tag(b, 'pubDate') || tag(b, 'updated') || tag(b, 'published')
    };
  }).filter(j => j.url);
}

// Los feeds no dependen de la búsqueda: se guardan 15 min para no pedirlos en cada
// búsqueda (Reddit, por ejemplo, responde 429 si se lo consulta seguido).
const RSS_CACHE_MS = 15 * 60 * 1000;
const rssCache = new Map();

export class RssAdapter {
  static cubre(destino) { return !destino || destino === 'remoto'; }

  static async fetchFeed(feed) {
    const cached = rssCache.get(feed.url);
    if (cached && Date.now() - cached.at < RSS_CACHE_MS) return cached.jobs;
    try {
      const res = await fetch(feed.url, { headers: { 'User-Agent': 'PuentesGlobalesBot/2.0' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const jobs = parseRss(await res.text(), feed.name);
      rssCache.set(feed.url, { at: Date.now(), jobs });
      return jobs;
    } catch (err) {
      // Si falla pero hay una copia anterior, mejor mostrar eso que nada.
      if (cached) return cached.jobs;
      throw err;
    }
  }

  static async fetchJobs(query = '', location = '', ctx = {}) {
    const results = await Promise.allSettled(RSS_FEEDS.map(feed => withTimeout(RssAdapter.fetchFeed(feed))));
    const terminos = terminosPara(ctx, ['en'], query);
    // Hasta 15 por feed, para que ningún feed tape a los demás.
    return results
      .filter(r => r.status === 'fulfilled')
      .flatMap(r => r.value
        .filter(j => coincideAlguno(`${j.title} ${j.description}`, terminos))
        .slice(0, 15));
  }
}

// Fuente id (config/apis.js) → adaptador.
export const ADAPTERS = {
  adzuna: AdzunaAdapter,
  reed: ReedAdapter,
  jooble: JoobleAdapter,
  arbeitsagentur: ArbeitsagenturAdapter,
  infojobs: InfoJobsAdapter,
  findwork: FindWorkAdapter,
  himalayas: HimalayasAdapter,
  arbeitnow: ArbeitnowAdapter,
  remoteok: RemoteOKAdapter
};

const TIMEOUT_MS = 10000;

// Una fuente lenta no debe colgar toda la búsqueda.
export function withTimeout(promise, ms = TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Sin respuesta en ${ms / 1000}s`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Adaptadores que cubren un destino. Si `destino` viene vacío, devuelve todos.
 *
 * Vive acá y no dentro de `buscar` para poder probar la cobertura: si se agrega un
 * destino sin fuente, el test lo marca antes de que un usuario elija un país y
 * reciba cero resultados.
 */
export function adaptadoresPara(destino = '') {
  return [...Object.values(ADAPTERS), RssAdapter].filter(a => a.cubre(destino));
}

export class AdapterManager {
  /**
   * Busca en todas las fuentes que cubren el destino, con la profesión traducida.
   * Devuelve { jobs, interpretacion } para que el sitio muestre cómo se entendió la búsqueda.
   */
  static async buscar(query = '', location = '', previo = {}) {
    const destino = resolverDestino(location);
    // La sincronización ya trae los términos en el idioma del país: no hay nada que traducir.
    const profesion = previo.terminos ? { titulo: query, terminos: previo.terminos } : query ? await withTimeout(traducirProfesion(query), 8000).catch(() => null) : null;
    const europa = !destino && esEuropa(location);
    const excluir = previo.excluir || buscarEnDiccionario(query)?.excluir || [];
    const ctx = { destino, europa, terminos: profesion?.terminos || null, excluir };

    // "Toda Europa": solo fuentes que cubren algún país europeo (deja afuera las de remoto).
    const adaptadores = adaptadoresPara(destino).filter(a => !europa || PAISES_EUROPA.some(c => a.cubre(c)));
    const results = await Promise.allSettled(adaptadores.map(a => withTimeout(a.fetchJobs(query, location, ctx), 12000)));

    const crudos = results
      .filter(r => r.status === 'fulfilled' && Array.isArray(r.value))
      .flatMap(r => r.value)
      .filter(j => !excluir.some(t => normalizar(j.title).includes(normalizar(t))));

    const idiomas = destino ? DESTINOS[destino].idiomas : ['en', 'de', 'es'];
    const terminos = profesion
      ? [...new Map(idiomas.flatMap(l => profesion.terminos[l] || []).map(t => [normalizar(t), t])).values()].slice(0, 6)
      : [];

    // Se agrupa por OFERTA, no por URL: la misma oferta en tres portales tiene tres
    // URLs distintas y entraba tres veces. Y se ordena por lo que sirve.
    // Sin un país elegido hay ofertas en varios idiomas: puntúan los títulos de todos.
    const paraOrdenar = destino ? terminos : Object.values(profesion?.terminos || {}).flat();
    const ordenadas = ordenarOfertas(crudos, { terminos: paraOrdenar, limite: destino ? 60 : 120 });
    const jobs = destino ? ordenadas : alternarPaises(ordenadas);

    return {
      jobs,
      // Falló alguna fuente: quien guarde este resultado no debe hacerlo por horas.
      incompleta: Boolean(ctx.incompleta) || results.some(r => r.status === 'rejected'),
      interpretacion: {
        destino: destino ? DESTINOS[destino].nombre : europa ? 'Europa' : 'Todos los destinos',
        profesion: profesion?.titulo || null,
        terminos
      }
    };
  }

  static async searchAllSources(query = '', location = '') {
    return (await AdapterManager.buscar(query, location)).jobs;
  }
}
