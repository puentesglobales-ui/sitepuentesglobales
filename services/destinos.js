/**
 * Destinos de búsqueda: qué país eligió la persona, en qué idiomas publica ese país
 * y qué código usa Adzuna. Reemplaza la detección por "contiene 'de'" que mandaba
 * España a Reino Unido.
 *
 * REGLA: acá solo entra un destino que tenga **al menos una fuente** que lo cubra.
 * Un destino sin fuente es peor que no ofrecerlo: la persona elige "Portugal" y la
 * búsqueda devuelve cero sin explicar por qué. Hay un test que lo comprueba.
 */

export const DESTINOS = {
  // ── Europa ────────────────────────────────────────────────────────────────
  es: { nombre: 'España', adzuna: 'es', idiomas: ['es'], region: 'europa' },
  de: { nombre: 'Alemania', adzuna: 'de', idiomas: ['de', 'en'], region: 'europa' },
  at: { nombre: 'Austria', adzuna: 'at', idiomas: ['de'], region: 'europa' },
  ch: { nombre: 'Suiza', adzuna: 'ch', idiomas: ['de', 'fr'], region: 'europa' },
  gb: { nombre: 'Reino Unido', adzuna: 'gb', idiomas: ['en'], region: 'europa' },
  ie: { nombre: 'Irlanda', adzuna: null, idiomas: ['en'], region: 'europa' },
  nl: { nombre: 'Países Bajos', adzuna: 'nl', idiomas: ['nl', 'en'], region: 'europa' },
  be: { nombre: 'Bélgica', adzuna: 'be', idiomas: ['nl', 'fr'], region: 'europa' },
  fr: { nombre: 'Francia', adzuna: 'fr', idiomas: ['fr'], region: 'europa' },
  it: { nombre: 'Italia', adzuna: 'it', idiomas: ['it'], region: 'europa' },
  pl: { nombre: 'Polonia', adzuna: 'pl', idiomas: ['pl'], region: 'europa' },
  no: { nombre: 'Noruega', adzuna: null, idiomas: ['no', 'en'], region: 'europa' },

  // ── América ───────────────────────────────────────────────────────────────
  us: { nombre: 'Estados Unidos', adzuna: 'us', idiomas: ['en', 'es'], region: 'america' },
  ca: { nombre: 'Canadá', adzuna: 'ca', idiomas: ['en', 'fr'], region: 'america' },
  mx: { nombre: 'México', adzuna: 'mx', idiomas: ['es'], region: 'america' },
  br: { nombre: 'Brasil', adzuna: 'br', idiomas: ['pt'], region: 'america' },

  // ── Asia y Pacífico ───────────────────────────────────────────────────────
  au: { nombre: 'Australia', adzuna: 'au', idiomas: ['en'], region: 'asia_pacifico' },
  nz: { nombre: 'Nueva Zelanda', adzuna: 'nz', idiomas: ['en'], region: 'asia_pacifico' },
  in: { nombre: 'India', adzuna: 'in', idiomas: ['en'], region: 'asia_pacifico' },
  sg: { nombre: 'Singapur', adzuna: 'sg', idiomas: ['en'], region: 'asia_pacifico' },

  // ── África ────────────────────────────────────────────────────────────────
  za: { nombre: 'Sudáfrica', adzuna: 'za', idiomas: ['en'], region: 'africa' },

  // ── Sin país ──────────────────────────────────────────────────────────────
  remoto: { nombre: '100% Remoto', adzuna: null, idiomas: ['en'], region: 'remoto' }
};

/**
 * Países que se consultan en Adzuna cuando **no** se eligió destino.
 *
 * No es la lista completa a propósito: el plan gratuito de Adzuna da del orden de
 * 250 consultas por mes, y una búsqueda sin destino consulta **un país por
 * llamada**. Con los 19 países, dos búsquedas se comen la cuota del mes. Se cubre
 * los destinos que ofrece el sitio: Europa (España, Alemania, Reino Unido), Estados
 * Unidos, Canadá y Australia; el resto se pide como destino explícito.
 */
const PRINCIPALES = ['es', 'de', 'gb', 'us', 'ca', 'au'];
// Con un plan pago de Adzuna, ADZUNA_PAISES=todos consulta los 19 en cada búsqueda sin destino.
export const paisesAdzuna = (valor = '') => normalizar(valor) === 'todos' ? [...new Set([...PRINCIPALES, ...destinosAdzuna()])] : PRINCIPALES;
export const ADZUNA_TODOS = paisesAdzuna(process.env.ADZUNA_PAISES);

/** "Toda Europa": mismo criterio, los seis mercados más grandes. */
export const ADZUNA_EUROPA = ['de', 'es', 'gb', 'fr', 'it', 'nl'];
export const PAISES_EUROPA = Object.keys(DESTINOS).filter(c => DESTINOS[c].region === 'europa');
export const esEuropa = texto => normalizar(texto) === 'europa';

export function normalizar(texto = '') {
  return String(texto).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
}

const ALIAS = {
  // Europa
  espana: 'es', spain: 'es',
  alemania: 'de', germany: 'de', deutschland: 'de',
  austria: 'at', osterreich: 'at',
  suiza: 'ch', switzerland: 'ch', schweiz: 'ch',
  'reino unido': 'gb', uk: 'gb', inglaterra: 'gb', 'united kingdom': 'gb', 'gran bretana': 'gb', england: 'gb',
  irlanda: 'ie', ireland: 'ie',
  holanda: 'nl', 'paises bajos': 'nl', netherlands: 'nl',
  belgica: 'be', belgium: 'be',
  francia: 'fr', france: 'fr',
  italia: 'it', italy: 'it',
  polonia: 'pl', poland: 'pl',
  noruega: 'no', norway: 'no',

  // América
  'estados unidos': 'us', eeuu: 'us', 'ee.uu': 'us', ee_uu: 'us', usa: 'us', 'united states': 'us',
  'estados unidos de america': 'us', america: 'us', 'norteamerica': 'us',
  canada: 'ca',
  mexico: 'mx',
  brasil: 'br', brazil: 'br',

  // Asia y Pacífico
  australia: 'au',
  'nueva zelanda': 'nz', 'new zealand': 'nz',
  india: 'in',
  singapur: 'sg', singapore: 'sg',

  // África
  sudafrica: 'za', 'south africa': 'za',

  // Sin país
  remoto: 'remoto', '100% remoto': 'remoto', remote: 'remoto', 'teletrabajo': 'remoto'
};

// Devuelve el código del destino ('es', 'de', 'remoto'…) o '' si no se eligió o no se reconoce.
export function resolverDestino(texto = '') {
  const t = normalizar(texto);
  if (!t) return '';
  if (DESTINOS[t]) return t;
  return ALIAS[t] || '';
}

/** Todos los códigos de Adzuna que se pueden pedir como destino explícito. */
export function destinosAdzuna() {
  return Object.entries(DESTINOS).filter(([, d]) => Boolean(d.adzuna)).map(([codigo]) => codigo);
}
