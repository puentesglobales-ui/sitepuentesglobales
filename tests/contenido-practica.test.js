// Contenido para Alex IO: completo, sin repetidos y con los archivos exportados al día.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ENTREVISTAS, RUBRICAS, RANGOS } from '../contenido/simulador.js';
import { LECCIONES } from '../contenido/idiomas.js';
import { ARCHIVOS, rondas, lecciones } from '../scripts/exportar-contenido.js';

const llenos = o => Object.values(o).every(v => Array.isArray(v) ? v.length > 0 && v.every(x => String(x).trim()) : String(v ?? '').trim());

test('simulador: 8 entrevistas de 5 rondas, completas y sin rondas repetidas', () => {
    assert.equal(new Set(ENTREVISTAS.map(e => e.track)).size, 8);
    for (const e of ENTREVISTAS) {
        assert.equal(e.rondas.length, 5, e.track);
        assert.deepEqual(e.rondas.map(r => r.dificultad), ['easy', 'easy', 'medium', 'medium', 'hard'], e.track);
        assert.equal(new Set(e.rondas.map(r => r.titulo)).size, 5, e.track);
        for (const r of e.rondas) { assert.ok(llenos(r), `${e.track}: ${r.titulo}`); assert.ok(r.preguntas.length >= 2); }
    }
});

test('simulador: ninguna pregunta toca temas que un entrevistador no puede preguntar', () => {
    const prohibido = /casad|hijos|embaraz|religi|polític|cuántos años tenés|qué edad|nacionalidad|enfermedad/i;
    for (const e of ENTREVISTAS) for (const r of e.rondas) for (const p of r.preguntas) assert.doesNotMatch(p, prohibido);
});

test('idiomas: inglés y alemán, 6 lecciones por nivel de A1 a B2, completas', () => {
    assert.deepEqual(Object.keys(LECCIONES), ['en', 'de']);
    for (const [i, niveles] of Object.entries(LECCIONES)) {
        assert.deepEqual(Object.keys(niveles), ['A1', 'A2', 'B1', 'B2'], i);
        for (const [n, ls] of Object.entries(niveles)) {
            assert.equal(new Set(ls.map(l => l.titulo)).size, 6, `${i} ${n}`);
            for (const l of ls) { assert.ok(llenos(l), `${i} ${n} ${l.titulo}`); assert.ok(l.frases.length >= 3); }
        }
    }
});

test('exportación: orden correlativo por entrevista y por idioma', () => {
    assert.equal(rondas().length, 40);
    assert.equal(lecciones().length, 48);
    for (const i of ['en', 'de']) assert.deepEqual(lecciones().filter(l => l.language === i).map(l => l.lesson_order), Array.from({ length: 24 }, (_, k) => k + 1));
});

test('rúbricas: una descripción por rango en cada criterio', () => {
    for (const r of Object.values(RUBRICAS)) for (const [k, d] of Object.entries(r.criterios)) assert.equal(d.length, RANGOS.length, k);
});

test('los archivos exportados están al día (si falla: node scripts/exportar-contenido.js)', () => {
    for (const [ruta, generar] of Object.entries(ARCHIVOS)) {
        assert.equal(fs.readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n'), generar(), ruta);
    }
});
