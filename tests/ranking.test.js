// Ranking y deduplicación por oferta, no por URL.
//
// Lo que se prueba: que tres copias de la misma oferta se vean una sola vez, que
// se elija la copia buena, que no se fusionen ofertas distintas, y que el puntaje
// prefiera lo que sirve (salario real, reciente, con patrocinio de visa).
import test from 'node:test';
import assert from 'node:assert/strict';

const { claveOferta, puntaje, mejorCopia, agruparOfertas, ordenarOfertas } =
  await import('../services/ranking.js');

const AHORA = new Date().toISOString();
const VIEJO = new Date(Date.now() - 40 * 86400000).toISOString();

function oferta(extra = {}) {
  return {
    id: 'x1',
    title: 'Enfermera',
    company: 'Clínica Sur',
    location: 'Berlín, Alemania',
    description: 'Atención de pacientes.',
    url: 'https://portal-a.com/1',
    source: 'Adzuna',
    created_at: AHORA,
    pais: 'de',
    moneda: 'EUR',
    salario_min: null,
    salario_max: null,
    salario_estimado: false,
    ...extra
  };
}

test('la misma oferta en tres portales es una sola', () => {
  const grupos = agruparOfertas([
    oferta({ url: 'https://portal-a.com/1', source: 'Adzuna' }),
    oferta({ url: 'https://portal-b.com/2', source: 'FindWork', description: 'Otra redacción.' }),
    oferta({ url: 'https://portal-c.com/3', source: 'Reed' })
  ]);
  assert.equal(grupos.length, 1);
  assert.equal(grupos[0].copias, 3);
  assert.deepEqual(grupos[0].tambien_en.sort(), ['FindWork', 'Reed']);
});

test('se queda la copia con salario publicado por la empresa', () => {
  const grupos = agruparOfertas([
    oferta({ url: 'a', source: 'Adzuna', salario_max: 50000, salario_estimado: true }),
    oferta({ url: 'b', source: 'Reed', salario_max: 48000, salario_estimado: false })
  ]);
  assert.equal(grupos[0].url, 'b');
  assert.equal(grupos[0].salario_estimado, false);
});

test('sin salario gana la descripción más completa', () => {
  const grupos = agruparOfertas([
    oferta({ url: 'a', description: 'corta' }),
    oferta({ url: 'b', description: 'x'.repeat(500) })
  ]);
  assert.equal(grupos[0].url, 'b');
});

test('dos empresas distintas con el mismo título NO se fusionan', () => {
  const grupos = agruparOfertas([
    oferta({ company: 'Clínica Sur', url: 'a' }),
    oferta({ company: 'Hospital Norte', url: 'b' })
  ]);
  assert.equal(grupos.length, 2);
});

test('"Empresa Confidencial" cae a la URL y no esconde ofertas', () => {
  const grupos = agruparOfertas([
    oferta({ company: 'Empresa Confidencial', url: 'a' }),
    oferta({ company: 'Empresa Confidencial', url: 'b' })
  ]);
  assert.equal(grupos.length, 2);
});

test('la ciudad normaliza tildes y mayúsculas', () => {
  const a = claveOferta(oferta({ location: 'Bogotá, Colombia' }));
  const b = claveOferta(oferta({ location: 'bogota, colombia' }));
  assert.equal(a, b);
});

test('el puntaje prefiere coincidencia de título, salario real y ser reciente', () => {
  const conTitulo = puntaje(oferta({ title: 'Enfermera UCI' }), ['enfermera']);
  const sinTitulo = puntaje(oferta({ title: 'Camarero', description: 'nada' }), ['enfermera']);
  assert.ok(conTitulo > sinTitulo, 'el título pesa más');

  const conSalario = puntaje(oferta({ salario_max: 50000 }), []);
  const estimado = puntaje(oferta({ salario_max: 50000, salario_estimado: true }), []);
  assert.ok(conSalario > estimado, 'el salario publicado vale más que el estimado');

  const nuevo = puntaje(oferta({ created_at: AHORA }), []);
  const viejo = puntaje(oferta({ created_at: VIEJO }), []);
  assert.ok(nuevo > viejo, 'lo reciente vale más');
});

test('mencionar visa o reubicación suma', () => {
  const conVisa = puntaje(oferta({ description: 'Ofrecemos visa sponsorship y relocation.' }), []);
  const sinVisa = puntaje(oferta({ description: 'Trabajo local.' }), []);
  assert.ok(conVisa > sinVisa);
});

test('el puntaje nunca es NaN ni negativo', () => {
  for (const j of [{}, oferta({ created_at: 'no-es-fecha' }), oferta({ salario_min: 1 })]) {
    const p = puntaje(j, ['x']);
    assert.ok(Number.isFinite(p) && p >= 0, `puntaje raro: ${p}`);
  }
});

test('ordenar: agrupa, puntúa, ordena y corta', () => {
  const jobs = [
    oferta({ url: 'a1', title: 'Enfermera', company: 'A', created_at: VIEJO }),
    oferta({ url: 'a2', title: 'Enfermera', company: 'A', created_at: VIEJO, source: 'Reed' }),
    oferta({ url: 'b1', title: 'Enfermera UCI', company: 'B', salario_max: 60000, description: 'visa sponsorship' })
  ];
  const out = ordenarOfertas(jobs, { terminos: ['enfermera'], limite: 10 });
  assert.equal(out.length, 2);
  assert.equal(out[0].company, 'B', 'la mejor va primero');
  assert.ok(out.every(j => Number.isFinite(j.puntaje)));
  assert.equal(ordenarOfertas(jobs, { limite: 1 }).length, 1);
});

test('una lista vacía no rompe', () => {
  assert.deepEqual(agruparOfertas([]), []);
  assert.deepEqual(ordenarOfertas([]), []);
});

test('la copia elegida no muta el original', () => {
  const original = oferta({ url: 'a' });
  const elegida = mejorCopia([original]);
  elegida.title = 'cambiada';
  assert.equal(original.title, 'Enfermera');
});
