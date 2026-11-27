// Verificación ATS del texto del CV.
//
// No hay IA acá a propósito: la legibilidad para un ATS se mide, no se opina.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verificarATS, palabrasClaveDeOferta } from '../services/cvAts.js';

const CV_BUENO = `
Juan Pérez
juan.perez@ejemplo.com · +54 11 5555 4444 · Múnich

Experiencia laboral
2019 - 2024 · Residencia Los Álamos · Enfermero
Atendí 30 residentes por turno. Implementé un registro digital de medicación.

2016 - 2019 · Clínica del Sur · Auxiliar de enfermería
Asistencia en curaciones y control de signos vitales.

Formación
Licenciatura en Enfermería · Universidad de Buenos Aires · 2016

Idiomas
Español nativo · Inglés B1
`;

test('un CV completo y limpio aprueba', () => {
    const r = verificarATS({ texto: CV_BUENO });
    assert.equal(r.ok, true);
    assert.ok(r.puntaje >= 80, `puntaje ${r.puntaje}`);
    assert.deepEqual(r.problemas, []);
});

test('sin email es un problema GRAVE', () => {
    const r = verificarATS({ texto: CV_BUENO.replace(/juan\.perez@ejemplo\.com/, 'escribime') });
    assert.equal(r.ok, false);
    assert.ok(r.problemas.some(p => p.codigo === 'sin_email' && p.grave));
});

test('sin sección de experiencia es GRAVE', () => {
    const r = verificarATS({ texto: CV_BUENO.replace(/Experiencia laboral/i, 'Trabajos') });
    assert.equal(r.ok, false);
    assert.ok(r.problemas.some(p => p.codigo === 'sin_experiencia' && p.grave));
});

test('un texto corto se rechaza de entrada', () => {
    const r = verificarATS({ texto: 'Hola, soy Juan.' });
    assert.equal(r.ok, false);
    assert.equal(r.puntaje, 0);
    assert.equal(r.problemas[0].codigo, 'muy_corto');
});

test('detecta las secciones en alemán', () => {
    const cv = `
Anna Müller
anna@ejemplo.de · +49 30 123456

Berufserfahrung
2018 - 2024 · Pflegeheim Sonne · Pflegefachkraft

Ausbildung
Krankenpflegeschule Berlin · 2018

Sprachen
Deutsch C1
`;
    const r = verificarATS({ texto: cv });
    assert.equal(r.problemas.filter(p => p.codigo.startsWith('sin_') && p.codigo !== 'sin_telefono').length, 0);
});

test('las palabras clave de la oferta se buscan en el CV', () => {
    const r = verificarATS({ texto: CV_BUENO, palabrasClave: ['enfermero', 'alemán', 'cuidados intensivos'] });
    assert.deepEqual(r.presentes.sort(), ['enfermero']);
    assert.ok(r.faltantes.includes('alemán'));
    assert.ok(r.problemas.some(p => p.codigo === 'pocas_palabras_clave'));
});

test('con buena cobertura no penaliza', () => {
    const r = verificarATS({ texto: CV_BUENO, palabrasClave: ['enfermero', 'formación', 'idiomas'] });
    assert.equal(r.problemas.some(p => p.codigo === 'pocas_palabras_clave'), false);
});

test('los emojis se marcan', () => {
    const r = verificarATS({ texto: CV_BUENO.replace('Enfermero', 'Enfermero 💉') });
    assert.ok(r.problemas.some(p => p.codigo === 'simbolos_decorativos'));
});

test('una línea enorme se marca', () => {
    const r = verificarATS({ texto: `${CV_BUENO}\n${'x'.repeat(500)}` });
    assert.ok(r.problemas.some(p => p.codigo === 'linea_muy_larga'));
});

test('sin años se marca', () => {
    const r = verificarATS({ texto: CV_BUENO.replace(/20\d\d/g, '') });
    assert.ok(r.problemas.some(p => p.codigo === 'sin_fechas'));
});

test('el puntaje se acota entre 0 y 100', () => {
    const r = verificarATS({ texto: 'a'.repeat(300) });
    assert.ok(r.puntaje >= 0 && r.puntaje <= 100);
});

test('sin texto no rompe', () => {
    const r = verificarATS({});
    assert.equal(r.ok, false);
    assert.equal(r.puntaje, 0);
});

// ── palabrasClaveDeOferta ───────────────────────────────────────────────

test('saca palabras significativas y descarta las vacías', () => {
    const kws = palabrasClaveDeOferta({
        titulo: 'Pflegekraft für Seniorenheim',
        descripcion: 'Wir suchen Pflegekraft mit Erfahrung in der Altenpflege. Pflegekraft für Nachtdienst.',
    });
    assert.ok(kws.includes('pflegekraft'), 'la palabra más repetida tiene que estar');
    assert.equal(kws.includes('para'), false);
    assert.equal(kws.includes('der'), false);
});

test('respeta el máximo pedido', () => {
    const kws = palabrasClaveDeOferta({ descripcion: 'uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce' }, 5);
    assert.ok(kws.length <= 5);
});

test('sin oferta devuelve lista vacía', () => {
    assert.deepEqual(palabrasClaveDeOferta(), []);
    assert.deepEqual(palabrasClaveDeOferta({}), []);
});
