// Página del CV adaptado: lo que se verifica es lo que evita prometer de más.
//
// El riesgo de esta página es distinto al de las otras: no expone datos ajenos.
// El riesgo es que muestre un CV inventado como si fuera válido, o que ofrezca
// un botón que va a fallar porque no hay IA configurada.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sinComentarios } from './helpers/texto.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const bruto = fs.readFileSync(path.join(ROOT, 'public', 'cv-adaptado.html'), 'utf8');
const html = sinComentarios(bruto);

test('exige sesión', () => {
    assert.match(html, /auth-gate\.js/);
    assert.match(html, /requireAuth\(\)/);
});

test('no inyecta HTML con datos del modelo o del usuario', () => {
    assert.doesNotMatch(html, /innerHTML/);
});

test('usa las tres rutas del CV', () => {
    assert.match(html, /\/ats/);
    assert.match(html, /\/adaptar/);
    assert.match(html, /\/estado/);
});

test('consulta el estado al abrir y avisa si no hay IA', () => {
    assert.match(html, /cuerpo\.ia === false/);
    assert.match(html, /todavía no está configurado/);
});

test('trata el 422 como rechazo, no como error del servidor', () => {
    // 422 = el CV se rechazó por inventar. Mostrarlo como "error del servidor"
    // haría que el usuario reintente sin cambiar nada.
    assert.match(html, /r\.status === 422/);
    assert.match(html, /no pasó la validación/);
});

test('el 503 no rompe la página: el ATS sigue disponible', () => {
    assert.match(html, /r\.status === 503/);
    assert.match(html, /El análisis ATS funciona igual/);
});

test('muestra el puntaje y los problemas graves', () => {
    assert.match(html, /puntaje/);
    assert.match(html, /p\.grave \? 'Grave: ' : ''/);
});

test('muestra los términos que la oferta pide y faltan', () => {
    assert.match(html, /faltantes/);
    assert.match(html, /chip falta/);
});

test('avisa si faltó la segunda revisión', () => {
    assert.match(html, /revision_omitida/);
});

test('no carga recursos de terceros', () => {
    const externos = [...html.matchAll(/<(?:script|link)[^>]*?(?:src|href)\s*=\s*["'](https?:)?\/\//gi)];
    assert.deepEqual(externos.map(m => m[0]), []);
});
