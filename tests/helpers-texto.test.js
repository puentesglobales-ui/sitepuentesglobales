// El limpiador de comentarios que usan los tests de páginas.
//
// Existe porque los comentarios rompían los tests: un comentario que explica
// "acá no usamos innerHTML" hacía fallar el test que prohíbe esa palabra.
// Pasó dos veces en la misma sesión.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sinComentarios } from './helpers/texto.js';

test('quita comentarios HTML', () => {
    assert.equal(sinComentarios('<p>a</p><!-- usa innerHTML --><p>b</p>'), '<p>a</p><p>b</p>');
});

test('quita comentarios de bloque CSS y JS', () => {
    assert.equal(sinComentarios('a /* innerHTML */ b'), 'a  b');
});

test('quita comentarios de línea al inicio de la línea', () => {
    assert.equal(sinComentarios('// innerHTML\nconst a = 1;'), '\nconst a = 1;');
    assert.equal(sinComentarios('   // comentario\nx'), '\nx');
});

test('NO rompe las URLs con //', () => {
    // Este es el motivo por el que no se quitan los // en cualquier posición.
    const s = sinComentarios("const u = 'https://x.test/a';");
    assert.match(s, /https:\/\/x\.test\/a/);
});

test('NO quita un // que está a mitad de línea', () => {
    const s = sinComentarios('const y = 1; // anotación');
    assert.match(s, /\/\/ anotación/, 'solo se quitan los de principio de línea');
});

test('el código real queda intacto', () => {
    const codigo = '<script src="a.js"></script>';
    assert.equal(sinComentarios(codigo), codigo);
});

test('con null o undefined no rompe', () => {
    assert.equal(sinComentarios(null), '');
    assert.equal(sinComentarios(undefined), '');
});

test('quita varias líneas de comentario seguidas', () => {
    assert.equal(sinComentarios('// uno\n// dos\nx'), '\n\nx');
});
