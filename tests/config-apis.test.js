// Los países de Adzuna se cambian en UN solo lugar.
//
// Antes había una lista `countries` en config/apis.js que **nadie leía**: la
// búsqueda usaba services/destinos.js. Editar esa lista no cambiaba nada, y
// parecía que el cambio "no funcionó". Este test impide que vuelva.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('config/apis.js no declara países: la lista vive en services/destinos.js', () => {
  const fuente = fs.readFileSync(path.join(ROOT, 'config', 'apis.js'), 'utf8');
  assert.doesNotMatch(fuente, /countries:/, 'una lista de países en config/apis.js no la lee nadie');
});

test('las claves de Adzuna se leen de las variables de entorno', () => {
  const fuente = fs.readFileSync(path.join(ROOT, 'config', 'apis.js'), 'utf8');
  assert.match(fuente, /ADZUNA_APP_ID/);
  assert.match(fuente, /ADZUNA_APP_KEY/);
  assert.match(fuente, /API_SOURCES|export const/, 'la config se tiene que exportar');
});

test('destinos.js es la fuente de los países de Adzuna', async () => {
  const { DESTINOS, ADZUNA_TODOS } = await import('../services/destinos.js');
  const conAdzuna = Object.entries(DESTINOS).filter(([, d]) => d.adzuna).map(([c]) => c);
  assert.ok(conAdzuna.length >= 19, `Adzuna cubre 19 países; el modelo tiene ${conAdzuna.length}`);
  assert.ok(ADZUNA_TODOS.every(c => DESTINOS[c]?.adzuna), 'la lista corta solo puede tener países con Adzuna');
});
