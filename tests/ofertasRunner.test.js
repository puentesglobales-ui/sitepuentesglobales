// Runner del sync: armado de consultas, token y guardia de concurrencia.
//
// Lo que más importa:
//  1. El tope de consultas se respeta (cuota de Adzuna).
//  2. Dos corridas simultáneas no se pisan.
//  3. El token: sin configurar, NADIE pasa; distinto, 401.
//  4. El shim traduce al formato PostgREST del repo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    construirConsultas,
    tokenValido,
    ejecutarSync,
    _resetLock,
    MAX_CONSULTAS_DEFAULT,
} from '../services/ofertasRunner.js';
import { clienteOfertas } from '../services/ofertasStore.js';

// Profesión mínima: solo alemán.
const PROF_DE = { titulo: 'enfermero', terminos: { de: ['Pflegefachkraft', 'Krankenpfleger'] } };
// Profesión solo en inglés.
const PROF_EN = { titulo: 'developer', terminos: { en: ['developer'] } };
// Profesión traducida a varios idiomas: sirve para probar el orden.
const PROF_VARIA = { titulo: 'camarero', terminos: { de: ['Kellner'], es: ['camarero'], nl: ['ober'] } };

/** Cliente falso compatible con ofertasSync. */
function clienteFalso() {
    const llamadas = [];
    return {
        llamadas,
        from(tabla) {
            return {
                async upsert(filas, opciones) {
                    llamadas.push({ tipo: 'upsert', tabla, filas, opciones });
                    return { error: null };
                },
                update(cambios) {
                    const registro = { tipo: 'update', tabla, cambios, filtros: [] };
                    llamadas.push(registro);
                    const cadena = {
                        lt(c, v) { registro.filtros.push([c, v]); return cadena; },
                        eq(c, v) { registro.filtros.push([c, v]); return Promise.resolve({ error: null }); },
                    };
                    return cadena;
                },
            };
        },
    };
}

const OFERTA = {
    id: 'adzuna_1',
    title: 'Pflegekraft',
    company: 'Sonne',
    location: 'München',
    description: 'Visa sponsorship available.',
    url: 'https://example.test/1',
    created_at: '2026-11-20T10:00:00Z',
};

// ── construirConsultas ──────────────────────────────────────────────────

test('arma una consulta por (destino, profesión) traducida al idioma del destino', () => {
    const c = construirConsultas({ destinos: ['de'], profesiones: [PROF_DE] });
    assert.equal(c.length, 1);
    assert.equal(c[0].destino, 'de');
    assert.equal(c[0].pais, 'de');
    assert.equal(c[0].termino, 'Pflegefachkraft');
    assert.deepEqual(c[0].idiomas, ['de', 'en']);
    assert.deepEqual(c[0].terminos, { de: ['Pflegefachkraft', 'Krankenpfleger'] });
});

test('RESPETA EL TOPE (la cuota de Adzuna)', () => {
    const c = construirConsultas({ destinos: ['de', 'es', 'gb', 'nl', 'fr'], max: 3 });
    assert.equal(c.length, 3);
});

test('el tope por defecto es 12 y se aplica al catálogo real', () => {
    assert.equal(MAX_CONSULTAS_DEFAULT, 12);
    const c = construirConsultas({ destinos: ['de', 'es', 'gb', 'nl', 'fr'] });
    assert.ok(c.length > 0, 'el catálogo real tiene que producir consultas');
    assert.ok(c.length <= 12, `devolvió ${c.length} consultas y el tope es 12`);
});

test('COBERTURA: el tope reparte entre destinos, no se come uno solo', () => {
    // Antes, con max=12 las 12 consultas eran de Austria (el primer destino
    // alfabético) y el sync no traía nada de ningún otro país.
    const PROF_TODOS = { titulo: 'x', terminos: { de: ['A'], es: ['B'], en: ['C'], nl: ['D'] } };
    const c = construirConsultas({ destinos: ['de', 'es', 'gb', 'nl'], profesiones: [PROF_TODOS], max: 4 });
    assert.equal(c.length, 4);
    assert.equal(new Set(c.map(x => x.destino)).size, 4, 'cuatro consultas tienen que tocar cuatro destinos');
});

test('salta las profesiones que no tienen traducción al idioma del destino', () => {
    // PROF_EN solo tiene inglés; Alemania busca en alemán primero → se salta.
    const c = construirConsultas({ destinos: ['de'], profesiones: [PROF_EN, PROF_DE] });
    assert.equal(c.length, 1);
    assert.equal(c[0].termino, 'Pflegefachkraft');
});

test('es determinista: los destinos se ordenan, el recorte no cambia', () => {
    const a = construirConsultas({ destinos: ['nl', 'de', 'es'], profesiones: [PROF_VARIA], max: 2 });
    const b = construirConsultas({ destinos: ['es', 'de', 'nl'], profesiones: [PROF_VARIA], max: 2 });
    assert.deepEqual(a.map(x => x.destino), b.map(x => x.destino));
    assert.deepEqual(a.map(x => x.destino), ['de', 'es'], 'ordenadas y recortadas al tope');
    assert.equal(a[0].termino, 'Kellner');
    assert.equal(a[1].termino, 'camarero');
});

test('sin candidatos devuelve lista vacía, no rompe', () => {
    assert.deepEqual(construirConsultas({ destinos: ['xx'], profesiones: [PROF_DE] }), []);
    assert.deepEqual(construirConsultas({ destinos: ['de'], profesiones: [] }), []);
});

// ── tokenValido ─────────────────────────────────────────────────────────

test('TOKEN: iguales pasan', () => {
    assert.equal(tokenValido('abc123', 'abc123'), true);
});

test('TOKEN: distintos no pasan', () => {
    assert.equal(tokenValido('abc124', 'abc123'), false);
    assert.equal(tokenValido('abc12', 'abc123'), false);
    assert.equal(tokenValido('', 'abc123'), false);
});

test('TOKEN: sin token configurado NADIE pasa', () => {
    // Si esto devolviera true con esperado vacío, un deploy sin la variable
    // dejaría el endpoint abierto a cualquiera.
    assert.equal(tokenValido('', ''), false);
    assert.equal(tokenValido('cualquiera', ''), false);
    assert.equal(tokenValido(undefined, undefined), false);
});

// ── ejecutarSync ────────────────────────────────────────────────────────

test('corre el sync y devuelve el resultado', async () => {
    _resetLock();
    const cliente = clienteFalso();
    const r = await ejecutarSync({
        cliente,
        buscar: async () => [OFERTA],
        destinos: ['de'],
        profesiones: [PROF_DE],
        maxConsultas: 1,
    });
    assert.equal(r.ejecutado, true);
    assert.equal(r.motivo, null);
    assert.equal(r.guardadas, 1);
    assert.equal(cliente.llamadas.filter(l => l.tipo === 'upsert').length, 1);
});

test('NO se pisan dos corridas simultáneas', async () => {
    _resetLock();
    let liberar;
    const bloqueo = new Promise(res => { liberar = res; });

    // La primera queda esperando en `buscar` hasta que la liberemos.
    const primera = ejecutarSync({
        cliente: clienteFalso(),
        buscar: async () => { await bloqueo; return [OFERTA]; },
        destinos: ['de'], profesiones: [PROF_DE],
    });

    // La segunda tiene que rebotar de inmediato.
    const segunda = await ejecutarSync({
        cliente: clienteFalso(),
        buscar: async () => [OFERTA],
        destinos: ['de'], profesiones: [PROF_DE],
    });
    assert.equal(segunda.ejecutado, false);
    assert.match(segunda.motivo, /en curso/);

    liberar();
    assert.equal((await primera).ejecutado, true);
});

test('sin cliente o sin buscar no corre, y lo dice', async () => {
    _resetLock();
    assert.equal((await ejecutarSync({ buscar: async () => [] })).ejecutado, false);
    assert.equal((await ejecutarSync({ cliente: clienteFalso() })).ejecutado, false);
});

test('sin consultas posibles no corre', async () => {
    _resetLock();
    const r = await ejecutarSync({
        cliente: clienteFalso(),
        buscar: async () => [],
        destinos: ['de'],
        profesiones: [],
    });
    assert.equal(r.ejecutado, false);
    assert.match(r.motivo, /no hay consultas/);
});

test('si la búsqueda explota, el lock se libera y se puede reintentar', async () => {
    _resetLock();
    const r = await ejecutarSync({
        cliente: clienteFalso(),
        buscar: async () => { throw new Error('boom'); },
        destinos: ['de'], profesiones: [PROF_DE],
    });
    // sincronizar atrapa el error por consulta, así que igual ejecuta.
    assert.equal(r.ejecutado, true);
    assert.ok(r.errores.length >= 1);

    const otra = await ejecutarSync({
        cliente: clienteFalso(),
        buscar: async () => [],
        destinos: ['de'], profesiones: [PROF_DE],
    });
    assert.equal(otra.ejecutado, true, 'el lock tiene que haberse liberado');
});

// ── clienteOfertas (shim) ───────────────────────────────────────────────

test('SHIM: upsert traduce al helper con la clave de conflicto', async () => {
    const llamadas = [];
    const cliente = clienteOfertas({
        upsert: async (tabla, filas, conflicto) => { llamadas.push({ tabla, filas, conflicto }); },
        actualizar: async () => {},
    });

    const r = await cliente.from('pg_ofertas').upsert([{ a: 1 }], { onConflict: 'fuente,fuente_id' });
    assert.equal(r.error, null);
    assert.equal(llamadas[0].tabla, 'pg_ofertas');
    assert.equal(llamadas[0].conflicto, 'fuente,fuente_id');
});

test('SHIM: un error del helper vuelve como { error }, no como excepción', async () => {
    const cliente = clienteOfertas({
        upsert: async () => { throw new Error('permission denied'); },
        actualizar: async () => {},
    });
    const r = await cliente.from('pg_ofertas').upsert([{ a: 1 }], { onConflict: 'x' });
    assert.match(String(r.error.message), /permission denied/);
});

test('SHIM: el update arma el filtro PostgREST', async () => {
    const capturado = {};
    const cliente = clienteOfertas({
        upsert: async () => {},
        actualizar: async (tabla, filtro, cambios) => { Object.assign(capturado, { tabla, filtro, cambios }); },
    });

    const r = await cliente.from('pg_ofertas').update({ activa: false }).lt('ultima_vez', '2026-11-20T00:00:00.000Z').eq('activa', true);
    assert.equal(r.error, null);
    assert.equal(capturado.tabla, 'pg_ofertas');
    assert.deepEqual(capturado.cambios, { activa: false });
    assert.match(capturado.filtro, /ultima_vez=lt\./);
    assert.match(capturado.filtro, /activa=eq\.true/);
});
