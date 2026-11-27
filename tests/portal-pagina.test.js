// Panel de empresa: lo que se verifica es lo que evita mostrar de más.
//
// El riesgo de esta página no es que falle: es que muestre un candidato que no
// dio permiso, o que exponga un identificador que no hace falta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sinComentarios } from './helpers/texto.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = sinComentarios(fs.readFileSync(path.join(ROOT, 'public', 'portal-empresa.html'), 'utf8'));

test('exige sesión y carga empresa desde la URL', () => {
    assert.match(html, /auth-gate\.js/);
    assert.match(html, /requireAuth\(\)/);
    assert.match(html, /get\('org'\)/);
});

test('no inyecta HTML con datos de terceros', () => {
    assert.doesNotMatch(html, /innerHTML/);
});

test('habla con la API del portal y manda la empresa', () => {
    assert.match(html, /\/api\/v1\/portal/);
    assert.match(html, /org=\$\{encodeURIComponent\(ORG\)\}/);
});

test('no consulta candidatos sin organización', () => {
    assert.match(html, /if \(!ORG\)/);
});

test('maneja el 403 de "no pertenecés a esta empresa"', () => {
    assert.match(html, /status === 403/);
});

test('NO muestra el user_id del candidato', () => {
    // Es un identificador de la persona: no aporta nada a la empresa y no debe
    // viajar al navegador si no se usa.
    assert.doesNotMatch(html, /user_id/);
});

test('explica que solo aparecen quienes dieron permiso', () => {
    assert.match(html, /que aceptaron compartir/i);
});

test('tiene el formulario de oferta con los campos que valida la API', () => {
    for (const id of ['o-titulo', 'o-pais', 'o-ciudad', 'o-contrato', 'o-remoto', 'o-estado', 'o-desc']) {
        assert.match(html, new RegExp(`id="${id}"`), `falta el campo ${id}`);
    }
});

test('la moneda está en el formulario (sin moneda el salario no se puede comparar)', () => {
    assert.match(html, /id="o-moneda"/);
    assert.match(html, /value="EUR"/);
});

test('pide el país y el puesto para filtrar candidatos', () => {
    assert.match(html, /id="c-pais"/);
    assert.match(html, /id="c-puesto"/);
});

test('no carga recursos de terceros', () => {
    const externos = [...html.matchAll(/<(?:script|link)[^>]*?(?:src|href)\s*=\s*["'](https?:)?\/\//gi)];
    assert.deepEqual(externos.map(m => m[0]), []);
});
