// Página de resultados: la migración a la base propia tiene que ser invisible.
//
// Se verifica lo que, si falta, deja la página rota o abierta:
//  1. Usa la base propia y, si no está, cae al buscador en vivo.
//  2. No inyecta HTML con datos de terceros.
//  3. Traduce el destino "remoto" a su filtro (no es un país).
//  4. Distingue "patrocina visa" de "menciona visa".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sinComentarios } from './helpers/texto.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = sinComentarios(fs.readFileSync(path.join(ROOT, 'public', 'search-results.html'), 'utf8'));

test('usa la base propia de ofertas', () => {
    assert.match(html, /\/ofertas\?/);
});

test('si la base no está lista, cae al buscador en vivo (no rompe)', () => {
    assert.match(html, /\/jobs\/search/);
    assert.match(html, /if \(res\.ok\)/);
});

test('no usa innerHTML en ningún lado', () => {
    // Las ofertas vienen de terceros: con innerHTML, un título con <img onerror>
    // ejecuta código en el navegador del candidato.
    assert.doesNotMatch(html, /innerHTML/);
});

test('valida los enlaces antes de abrirlos', () => {
    assert.match(html, /urlSegura/);
    assert.match(html, /protocol === 'https:' \|\| x\.protocol === 'http:'/);
});

test('el destino "remoto" se traduce a su filtro, no a un país', () => {
    assert.match(html, /f\.country !== 'remoto'/);
    assert.match(html, /country === 'remoto'/);
});

test('tiene los filtros de contrato, remoto y visa', () => {
    assert.match(html, /id="f-contrato"/);
    assert.match(html, /id="f-remoto"/);
    assert.match(html, /id="f-visa"/);
});

test('el filtro de visa pide solo las explícitas', () => {
    assert.match(html, /qs\.set\('visa', '1'\)/);
});

test('distingue "patrocina visa" de "menciona visa"', () => {
    assert.match(html, /Patrocina visa/);
    assert.match(html, /Menciona visa/);
    assert.match(html, /visaConfianza >= 0\.9/);
});

test('informa los filtros que no se aplicaron', () => {
    assert.match(html, /ignorados/);
});

test('acepta los dos formatos de datos (base propia y buscador en vivo)', () => {
    assert.match(html, /o\.titulo \|\| o\.title/);
    assert.match(html, /o\.empresa \|\| o\.company/);
});

test('no carga recursos de terceros', () => {
    const externos = [...html.matchAll(/<(?:script|link)[^>]*?(?:src|href)\s*=\s*["'](https?:)?\/\//gi)];
    assert.deepEqual(externos.map(m => m[0]), []);
});
