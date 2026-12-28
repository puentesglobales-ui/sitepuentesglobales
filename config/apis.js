/**
 * Fuentes de empleo. Las claves se leen de variables de entorno (Render → Environment).
 * Nunca escribir claves en este archivo: el repo es público.
 * Una fuente que necesita clave queda desactivada si su variable no está cargada.
 */

const env = name => (process.env[name] || '').trim();

// Jooble da una clave por país (100 consultas gratis por día cada una): JOOBLE_KEY_US, JOOBLE_KEY_CA…
// JOOBLE_API_KEY, sin país, es la de jooble.org, que solo trae Estados Unidos.
export function clavesJooble(vars = process.env) {
  const claves = {};
  if ((vars.JOOBLE_API_KEY || '').trim()) claves.us = vars.JOOBLE_API_KEY.trim();
  for (const [nombre, valor] of Object.entries(vars)) {
    const pais = /^JOOBLE_KEY_([A-Z]{2})$/.exec(nombre)?.[1].toLowerCase();
    if (pais && valor.trim()) claves[pais === 'uk' ? 'gb' : pais] = valor.trim();
  }
  return claves;
}

export const API_SOURCES = {
  adzuna: {
    id: 'adzuna',
    name: 'Adzuna',
    enabled: Boolean(env('ADZUNA_APP_ID') && env('ADZUNA_APP_KEY')),
    requiresKey: ['ADZUNA_APP_ID', 'ADZUNA_APP_KEY'],
    type: 'free',
    url: 'https://api.adzuna.com/v1/api/jobs',
    appId: env('ADZUNA_APP_ID'),
    appKey: env('ADZUNA_APP_KEY')
  },
  reed: {
    id: 'reed',
    name: 'Reed.co.uk',
    enabled: Boolean(env('REED_API_KEY')),
    requiresKey: ['REED_API_KEY'],
    type: 'free',
    url: 'https://www.reed.co.uk/api/1.0/search',
    apiKey: env('REED_API_KEY')
  },
  jooble: {
    id: 'jooble',
    name: 'Jooble',
    enabled: Object.keys(clavesJooble()).length > 0,
    requiresKey: ['JOOBLE_KEY_US, JOOBLE_KEY_CA, JOOBLE_KEY_AU… (una por país)'],
    type: 'free',
    claves: clavesJooble()
  },
  // España. Se activa al cargar las dos claves, después de confirmar sus condiciones de uso.
  infojobs: {
    id: 'infojobs',
    name: 'InfoJobs (España)',
    enabled: Boolean(env('INFOJOBS_CLIENT_ID') && env('INFOJOBS_CLIENT_SECRET')),
    requiresKey: ['INFOJOBS_CLIENT_ID', 'INFOJOBS_CLIENT_SECRET'],
    type: 'free',
    url: 'https://api.infojobs.net/api/9/offer',
    clientId: env('INFOJOBS_CLIENT_ID'),
    clientSecret: env('INFOJOBS_CLIENT_SECRET')
  },
  // Estas dos no se consultan en vivo: se cargan una vez por día (services/fuentesDiarias.js).
  theirstack: {
    id: 'theirstack',
    name: 'TheirStack',
    enabled: Boolean(env('THEIRSTACK_API_KEY')),
    requiresKey: ['THEIRSTACK_API_KEY'],
    type: 'paid',
    diaria: true
  },
  nav: {
    id: 'nav',
    name: 'NAV (Noruega)',
    enabled: Boolean(env('NAV_FEED_TOKEN')),
    requiresKey: ['NAV_FEED_TOKEN'],
    type: 'free',
    diaria: true
  },
  // Agencia Federal de Empleo de Alemania. La clave del cliente es pública e igual para todos;
  // la fuente se activa a mano (BA_JOBSUCHE=1) cuando el dueño confirme sus condiciones de uso.
  arbeitsagentur: {
    id: 'arbeitsagentur',
    name: 'Agencia Federal de Empleo (Alemania)',
    enabled: env('BA_JOBSUCHE') === '1',
    requiresKey: ['BA_JOBSUCHE'],
    type: 'free',
    url: 'https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v4/jobs'
  },
  findwork: {
    id: 'findwork',
    name: 'FindWork.dev',
    enabled: Boolean(env('FINDWORK_TOKEN')),
    requiresKey: ['FINDWORK_TOKEN'],
    type: 'free',
    url: 'https://findwork.dev/api/jobs',
    bearerToken: env('FINDWORK_TOKEN')
  },
  himalayas: {
    id: 'himalayas',
    name: 'Himalayas Remote',
    enabled: true,
    requiresKey: [],
    type: 'free',
    url: 'https://himalayas.app/jobs/api'
  },
  arbeitnow: {
    id: 'arbeitnow',
    name: 'Arbeitnow Alemania',
    enabled: true,
    requiresKey: [],
    type: 'free',
    url: 'https://www.arbeitnow.com/api/job-board-api'
  },
  remoteok: {
    id: 'remoteok',
    name: 'RemoteOK',
    enabled: true,
    requiresKey: [],
    type: 'free',
    url: 'https://remoteok.com/api'
  }
};

// Feeds RSS: variable RSS_FEEDS con el formato "Nombre|https://url;Otro nombre|https://url".
export function parseRssFeeds(raw) {
  return String(raw || '')
    .split(';')
    .map(entry => entry.trim())
    .filter(Boolean)
    .map(entry => {
      const sep = entry.indexOf('|');
      const name = (sep >= 0 ? entry.slice(0, sep) : entry).trim();
      const url = (sep >= 0 ? entry.slice(sep + 1) : entry).trim();
      return { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, url };
    })
    .filter(feed => /^https?:\/\//.test(feed.url));
}

export const RSS_FEEDS = parseRssFeeds(env('RSS_FEEDS'));
