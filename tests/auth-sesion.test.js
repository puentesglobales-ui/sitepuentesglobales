// La sesión no puede bloquear el alta.
//
// Lo que pasó en producción (8/12/2026): con un token viejo guardado, el SDK
// intentaba renovarlo en cada carga, el borde de Supabase respondía sin CORS y el
// navegador no podía leer la respuesta. Resultado: "Failed to fetch" en el
// formulario, con 27 errores seguidos, y la persona sin poder registrarse aunque
// la cuenta se pudiera crear.
//
// Lo que se verifica acá: que la renovación esté protegida, que ante un fallo se
// descarte la sesión y se siga como anónimo, y que la consulta sea una sola
// compartida entre los que la piden.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sinComentarios } from './helpers/texto.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fuente = sinComentarios(fs.readFileSync(path.join(ROOT, 'public', 'auth-gate.js'), 'utf8'));

test('la renovación de sesión está protegida con try/catch', () => {
  assert.match(fuente, /async function sesionSegura/);
  const bloque = fuente.slice(fuente.indexOf('async function sesionSegura'));
  assert.match(bloque.slice(0, 900), /try\s*\{[\s\S]*getSession\(\)/);
});

test('si la renovación falla, se descarta la sesión y se sigue sin ella', () => {
  const bloque = fuente.slice(fuente.indexOf('async function sesionSegura'));
  const cuerpo = bloque.slice(0, 1200);
  assert.match(cuerpo, /catch/, 'tiene que haber catch');
  assert.match(cuerpo, /signOut\(\s*\{\s*scope:\s*'local'\s*\}/, 'tiene que borrar la sesión guardada');
  assert.match(cuerpo, /return null/, 'tiene que devolver null para seguir como anónimo');
});

test('el fallo se avisa en la consola y no se le muestra a la persona', () => {
  const bloque = fuente.slice(fuente.indexOf('async function sesionSegura'));
  assert.match(bloque.slice(0, 1200), /console\.warn/, 'tiene que dejar rastro para diagnóstico');
  // El bloque de sesión no debe lanzar el error hacia arriba: eso es lo que
  // terminaba en el cartel "Failed to fetch".
  assert.doesNotMatch(bloque.slice(0, 1200), /throw e;|throw new Error/);
});

test('getUser y getToken usan la sesión protegida, no getSession directo', () => {
  const user = fuente.slice(fuente.indexOf('async function getUser'), fuente.indexOf('async function getUser') + 220);
  const token = fuente.slice(fuente.indexOf('async function getToken'), fuente.indexOf('async function getToken') + 220);
  assert.match(user, /sesionSegura\(\)/);
  assert.match(token, /sesionSegura\(\)/);
  assert.doesNotMatch(token, /client\.auth\.getSession\(\)/);
});

test('la consulta de sesión es una sola y compartida', () => {
  assert.match(fuente, /let sesionEnCurso = null/);
  assert.match(fuente, /if \(!sesionEnCurso\)/);
  // No se cachea el resultado: si se cacheara, un token viejo quedaría fijo.
  assert.match(fuente, /sesionEnCurso = null/);
});

test('no queda ningún getSession suelto fuera de sesionSegura', () => {
  const llamadas = (fuente.match(/client\.auth\.getSession\(/g) || []).length;
  assert.equal(llamadas, 1, `hay ${llamadas} llamadas a getSession; tiene que quedar una sola`);
});
