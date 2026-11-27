// Recordatorio de CV a medias.
//
// El riesgo de este archivo es distinto al de los otros: no expone datos ni
// puede romper nada crítico, pero sí puede ARRUINAR la portada. Un aviso que
// fuerza el login o que reaparece en cada visita espanta al visitante nuevo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sinComentarios } from './helpers/texto.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = sinComentarios(fs.readFileSync(path.join(ROOT, 'public', 'cv-recordatorio.js'), 'utf8'));
const index = sinComentarios(fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8'));

test('NO fuerza el login: usa getUser, no requireAuth', () => {
    // La portada es pública. Si esto llamara a requireAuth, abriría el modal de
    // registro a todo visitante nuevo.
    assert.match(script, /PG_AUTH\.getUser\(\)/);
    assert.doesNotMatch(script, /requireAuth/);
});

test('sin sesión no muestra nada', () => {
    assert.match(script, /if \(!usuario\) return/);
});

test('consulta el estado del perfil', () => {
    assert.match(script, /\/api\/v1\/cv\/perfil/);
});

test('solo aparece si el perfil existe Y no está completo', () => {
    assert.match(script, /estado\.existe === true && estado\.completado === false/);
});

test('no insiste: recuerda el cierre por días', () => {
    assert.match(script, /pg_cv_recordatorio_cerrado/);
    assert.match(script, /DIAS\s*=\s*3/);
});

test('no inyecta HTML', () => {
    assert.doesNotMatch(script, /innerHTML/);
});

test('un fallo de red no rompe la portada', () => {
    // Se verifica el comportamiento, no un comentario: el script atrapa los
    // errores y no propaga ninguno a la página. (Antes este test buscaba una
    // frase que estaba en un comentario, y los comentarios se quitan antes de
    // mirar: fallaba por la prosa, no por el código.)
    assert.match(script, /catch \(e\)/);
    assert.doesNotMatch(script, /\bthrow\b/, 'el recordatorio no debe propagar errores');
});

test('el enlace lleva a cv.html', () => {
    assert.match(script, /seguir\.href = 'cv\.html'/);
});

test('la portada lo incluye', () => {
    assert.match(index, /cv-recordatorio\.js/);
});

test('el script no depende de librerías externas', () => {
    const externos = [...script.matchAll(/https?:\/\/[^\s'"]+/g)].map(m => m[0]);
    // La única URL permitida sería la del propio sitio; no debe haber CDNs.
    assert.deepEqual(externos.filter(u => !u.includes('/api/v1/')), []);
});
