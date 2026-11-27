// La página de alertas: se verifica lo que, si falta, rompe o abre un agujero.
//
// No hay DOM en node:test, así que se inspecciona el HTML como texto. Es
// suficiente para lo que importa: que no se inyecte HTML con datos del usuario
// y que no cargue nada externo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sinComentarios } from './helpers/texto.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGINA = path.join(ROOT, 'public', 'alertas.html');
// Sin comentarios: un comentario que menciona una regla no debe hacer fallar
// el test que verifica esa regla.
const html = sinComentarios(fs.readFileSync(PAGINA, 'utf8'));

test('la página de alertas existe y carga el gate de sesión', () => {
    assert.match(html, /auth-gate\.js/);
    assert.match(html, /vendor\/supabase\.js/);
    assert.match(html, /requireAuth\(\)/);
});

test('NO usa innerHTML: todo el contenido va como texto', () => {
    // Los datos que muestra (email, filtros) los escribe el usuario. Con
    // innerHTML, un email con <img onerror> ejecuta código.
    assert.doesNotMatch(html, /innerHTML/);
    assert.match(html, /textContent/);
});

test('habla con la API de alertas y no con otra', () => {
    assert.match(html, /\/api\/v1\/alertas/);
});

test('la baja manda DELETE', () => {
    assert.match(html, /method:\s*'DELETE'/);
});

test('manda el token de sesión en el header', () => {
    assert.match(html, /Authorization: `Bearer \$\{token\}`/);
});

test('no carga recursos de terceros', () => {
    const externos = [...html.matchAll(/<(?:script|link)[^>]*?(?:src|href)\s*=\s*["'](https?:)?\/\//gi)];
    assert.deepEqual(externos.map(m => m[0]), []);
});

test('explica qué hacer cuando todavía no hay envío de mails', () => {
    // Sin dominio verificado, el alta devuelve el enlace para confirmar a mano.
    assert.match(html, /enlace_confirmacion/);
});
