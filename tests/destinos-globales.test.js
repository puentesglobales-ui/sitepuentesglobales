// Búsqueda global: destinos con fuente, moneda por país y alias en español e inglés.
//
// El problema que corrige: la búsqueda solo conocía once destinos europeos. Una
// persona que buscaba en Estados Unidos, México, Brasil, Australia o Sudáfrica
// no tenía cómo pedirlo, y Adzuna ya cubría esos países.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.ADZUNA_APP_ID = 'id-prueba';
process.env.ADZUNA_APP_KEY = 'key-prueba';

const { DESTINOS, ADZUNA_TODOS, resolverDestino, destinosAdzuna, normalizar } =
  await import('../services/destinos.js');
const { MONEDA_POR_PAIS, adaptadoresPara } = await import('../services/jobAdapters/AdapterManager.js');

test('todas las regiones del mundo están representadas', () => {
  const regiones = new Set(Object.values(DESTINOS).map(d => d.region));
  for (const region of ['europa', 'america', 'asia_pacifico', 'africa', 'remoto']) {
    assert.ok(regiones.has(region), `falta la región ${region}`);
  }
});

test('los destinos nuevos resuelven en español y en inglés', () => {
  const casos = {
    'Estados Unidos': 'us', eeuu: 'us', 'United States': 'us', usa: 'us',
    'Canadá': 'ca', canada: 'ca',
    'México': 'mx', mexico: 'mx',
    'Brasil': 'br', brazil: 'br',
    australia: 'au',
    'Nueva Zelanda': 'nz', 'New Zealand': 'nz',
    india: 'in',
    'Singapur': 'sg', singapore: 'sg',
    'Sudáfrica': 'za', 'South Africa': 'za',
    'Noruega': 'no', norway: 'no'
  };
  for (const [texto, esperado] of Object.entries(casos)) {
    assert.equal(resolverDestino(texto), esperado, `${texto} → ${esperado}`);
  }
});

test('España sigue sin caer en Reino Unido (el bug original)', () => {
  assert.equal(resolverDestino('España'), 'es');
  assert.equal(resolverDestino('es'), 'es');
  assert.notEqual(resolverDestino('España'), 'gb');
});

test('cada destino con Adzuna tiene moneda: sin eso el filtro de salario miente', () => {
  for (const [codigo, destino] of Object.entries(DESTINOS)) {
    if (!destino.adzuna) continue;
    assert.ok(MONEDA_POR_PAIS[destino.adzuna], `falta la moneda de ${codigo}`);
  }
});

test('cada destino tiene al menos una fuente que lo cubre', () => {
  // La regla que evita ofrecer un país que devuelve cero resultados.
  for (const codigo of Object.keys(DESTINOS)) {
    const cubierto = adaptadoresPara(codigo).length > 0;
    assert.ok(cubierto, `${codigo} no lo cubre ningún adaptador`);
  }
});

test('la lista sin destino es corta a propósito (cuota de Adzuna)', () => {
  assert.ok(ADZUNA_TODOS.length <= 8, `ADZUNA_TODOS tiene ${ADZUNA_TODOS.length}; el plan gratuito da ~250 consultas/mes`);
  for (const codigo of ADZUNA_TODOS) {
    assert.ok(DESTINOS[codigo], `${codigo} de ADZUNA_TODOS no es un destino`);
    assert.ok(DESTINOS[codigo].adzuna, `${codigo} de ADZUNA_TODOS no tiene código de Adzuna`);
  }
});

test('los destinos de Adzuna son los que tienen código', () => {
  const conAdzuna = Object.entries(DESTINOS).filter(([, d]) => d.adzuna).map(([c]) => c).sort();
  assert.deepEqual(destinosAdzuna().sort(), conAdzuna);
  assert.ok(destinosAdzuna().includes('us') && destinosAdzuna().includes('br'));
});

test('un destino vacío o desconocido no se inventa', () => {
  assert.equal(resolverDestino(''), '');
  assert.equal(resolverDestino('Marte'), '');
  assert.equal(normalizar('  ESTADOS   UNIDOS  '), 'estados unidos');
});
