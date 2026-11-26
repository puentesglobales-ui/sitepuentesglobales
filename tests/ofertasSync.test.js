// Sincronización de ofertas: normalización y persistencia.
//
// Lo que más importa probar acá, por orden:
//  1. La inferencia de VISA, porque es lo único inventado: si dice "patrocina"
//     cuando no patrocina, el candidato arma la valija para nada.
//  2. Que el sync NO consulte más de `maxConsultas` (la cuota de Adzuna).
//  3. Que una fuente caída no aborte el resto.
//  4. Que no se borren ofertas: se marcan inactivas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    partirId,
    inferirVisa,
    inferirRemoto,
    normalizarOferta,
    deduplicar,
    persistirOfertas,
    marcarInactivas,
    sincronizar,
} from '../services/ofertasSync.js';

// ── Utilidades de prueba ────────────────────────────────────────────────

/** Cliente Supabase falso que registra las llamadas. */
function clienteFalso({ errorUpsert = null, errorInactivar = null } = {}) {
    const llamadas = [];
    return {
        llamadas,
        from(tabla) {
            return {
                upsert(filas, opciones) {
                    llamadas.push({ tipo: 'upsert', tabla, filas, opciones });
                    return Promise.resolve({ error: errorUpsert });
                },
                update(cambios) {
                    const registro = { tipo: 'update', tabla, cambios, filtros: [] };
                    llamadas.push(registro);
                    const cadena = {
                        lt(columna, valor) { registro.filtros.push(['lt', columna, valor]); return cadena; },
                        eq(columna, valor) { registro.filtros.push(['eq', columna, valor]); return Promise.resolve({ error: errorInactivar }); },
                    };
                    return cadena;
                },
            };
        },
    };
}

const OFERTA_ADZUNA = {
    id: 'adzuna_12345',
    title: 'Pflegekraft (m/w/d)',
    company: 'Seniorenheim Sonne',
    location: 'München, Bayern',
    description: 'Wir suchen Pflegekräfte. Visa sponsorship available. Relocation package included.',
    url: 'https://example.test/1',
    source: 'Adzuna',
    tags: ['Healthcare'],
    created_at: '2026-11-20T10:00:00Z',
};

// ── partirId ────────────────────────────────────────────────────────────

test('partirId separa fuente y id externo', () => {
    assert.deepEqual(partirId('adzuna_12345'), { fuente: 'adzuna', fuenteId: '12345' });
    assert.deepEqual(partirId('reed_abc-def'), { fuente: 'reed', fuenteId: 'abc-def' });
});

test('partirId no rompe con ids sin guión bajo', () => {
    assert.deepEqual(partirId('sinformato'), { fuente: 'desconocida', fuenteId: 'sinformato' });
    assert.deepEqual(partirId(''), { fuente: 'desconocida', fuenteId: 'sin-id' });
    assert.deepEqual(partirId(undefined), { fuente: 'desconocida', fuenteId: 'sin-id' });
});

// ── Inferencia de visa: lo más delicado ─────────────────────────────────

test('VISA: una frase explícita da confianza alta', () => {
    const r = inferirVisa('Visa sponsorship available for this role.');
    assert.equal(r.patrocinio, true);
    assert.ok(r.confianza >= 0.9, `confianza ${r.confianza}`);
});

test('VISA: en español y en alemán también se detecta', () => {
    assert.equal(inferirVisa('Ofrecemos visado patrocinado.').patrocinio, true);
    assert.equal(inferirVisa('Wir bieten Visum Sponsoring.').patrocinio, true);
});

test('VISA: una mención suelta da confianza media, no alta', () => {
    const r = inferirVisa('We can help with your work permit process.');
    assert.equal(r.patrocinio, true);
    assert.ok(r.confianza < 0.9 && r.confianza > 0, `confianza ${r.confianza}`);
});

test('VISA: la negación explícita gana sobre cualquier mención', () => {
    // El texto dice "sponsorship" varias veces, pero también que NO hay.
    const r = inferirVisa('No visa sponsorship. We cannot sponsor candidates at this time.');
    assert.equal(r.patrocinio, false, 'una negación no puede quedar como patrocinio');
    assert.ok(r.confianza <= 0.05);
});

test('VISA: sin mención, no patrocina y confianza cero', () => {
    const r = inferirVisa('Se busca mozo con experiencia en atención al público.');
    assert.equal(r.patrocinio, false);
    assert.equal(r.confianza, 0);
});

test('VISA: texto vacío o nulo no rompe', () => {
    assert.deepEqual(inferirVisa(''), { patrocinio: false, confianza: 0 });
    assert.deepEqual(inferirVisa(null), { patrocinio: false, confianza: 0 });
});

// ── Remoto ──────────────────────────────────────────────────────────────

test('REMOTO: detecta remoto, home office y teletrabajo', () => {
    assert.equal(inferirRemoto({ title: 'Developer (Remote)' }), true);
    assert.equal(inferirRemoto({ location: 'Home Office' }), true);
    assert.equal(inferirRemoto({ description: 'puesto 100% remote' }), true);
    assert.equal(inferirRemoto({ title: 'Camarero', location: 'Madrid' }), false);
});

// ── normalizarOferta ────────────────────────────────────────────────────

test('normalizarOferta mapea los campos que necesita la base', () => {
    const n = normalizarOferta(OFERTA_ADZUNA, { pais: 'de', idiomas: ['de'] });
    assert.equal(n.fuente, 'adzuna');
    assert.equal(n.fuente_id, '12345');
    assert.equal(n.titulo, 'Pflegekraft (m/w/d)');
    assert.equal(n.empresa, 'Seniorenheim Sonne');
    assert.equal(n.pais, 'de');
    assert.deepEqual(n.idiomas, ['de']);
    assert.equal(n.visa_patrocinio, true);
    // Relocation NO es remoto: la oferta pide mudarse, no trabajar desde casa.
    // Es un error fácil de cometer y caro: un candidato filtra por "remoto" y
    // le aparece un puesto que exige mudarse a Múnich.
    assert.equal(n.remoto, false, 'relocation package no significa remoto');
    assert.equal(n.publicado_at, '2026-11-20T10:00:00.000Z');
    assert.equal(n.salario_periodo, 'unknown');
});

// ── Contrato y salario (lo que necesitan los filtros) ───────────────────

test('CONTRATO: mapea los valores que devuelve Adzuna', () => {
    const n = normalizarOferta({
        id: 'adzuna_7', title: 'Dev',
        contrato_tiempo: 'full_time', contrato_tipo: 'permanent',
    }, {});
    assert.equal(n.contrato_tiempo, 'full_time');
    assert.equal(n.contrato_tipo, 'permanent');
});

test('CONTRATO: un valor fuera del CHECK cae a "unknown" y NO se guarda crudo', () => {
    // Si esto pasara el valor crudo, el INSERT lo rechaza la base (violación de
    // CHECK) y se pierde la oferta entera por un campo secundario.
    const n = normalizarOferta({
        id: 'adzuna_8', title: 'Dev',
        contrato_tiempo: 'medio_tiempo', contrato_tipo: 'freelance_raro',
    }, {});
    assert.equal(n.contrato_tiempo, 'unknown');
    assert.equal(n.contrato_tipo, 'unknown');
});

test('SALARIO: guarda rango, moneda y período anual', () => {
    const n = normalizarOferta({
        id: 'adzuna_9', title: 'Dev', moneda: 'EUR', salario_min: 45000, salario_max: 55000,
    }, {});
    assert.equal(n.salario_min, 45000);
    assert.equal(n.salario_max, 55000);
    assert.equal(n.moneda, 'EUR');
    assert.equal(n.salario_periodo, 'year');
});

test('SALARIO: sin datos queda null y período unknown (no 0)', () => {
    const n = normalizarOferta({ id: 'adzuna_10', title: 'Dev' }, {});
    assert.equal(n.salario_min, null);
    assert.equal(n.salario_max, null);
    assert.equal(n.salario_periodo, 'unknown');
});

test('SALARIO: un valor negativo o no numérico se descarta', () => {
    assert.equal(normalizarOferta({ id: 'a_1', title: 'X', salario_min: -5 }, {}).salario_min, null);
    assert.equal(normalizarOferta({ id: 'a_1', title: 'X', salario_min: 'mucho' }, {}).salario_min, null);
});

test('PAIS: el contexto manda sobre lo que traiga la oferta', () => {
    const n = normalizarOferta({ id: 'a_1', title: 'X', pais: 'gb' }, { pais: 'de' });
    assert.equal(n.pais, 'de');
});

test('SALARIO: distingue el publicado por la empresa del estimado por el portal', () => {
    const publicado = normalizarOferta({ id: 'a_1', title: 'X', salario_min: 40000, salario_estimado: false }, {});
    assert.equal(publicado.salario_estimado, false);

    const estimado = normalizarOferta({ id: 'a_2', title: 'X', salario_min: 40000, salario_estimado: true }, {});
    assert.equal(estimado.salario_estimado, true);

    // Ausente = NO estimado. El default tiene que ser el conservador: si no
    // sabemos, no decimos que el portal lo inventó.
    assert.equal(normalizarOferta({ id: 'a_3', title: 'X' }, {}).salario_estimado, false);
});

test('normalizarOferta descarta una oferta sin título', () => {
    assert.equal(normalizarOferta({ id: 'adzuna_9', title: '' }, {}), null);
    assert.equal(normalizarOferta(null, {}), null);
});

test('normalizarOferta no inventa fecha si la fuente no la trae', () => {
    const n = normalizarOferta({ id: 'x_1', title: 'Algo' }, {});
    assert.equal(n.publicado_at, null);
});

test('normalizarOferta tolera una fecha inválida', () => {
    const n = normalizarOferta({ id: 'x_1', title: 'Algo', created_at: 'no-es-fecha' }, {});
    assert.equal(n.publicado_at, null);
});

// ── deduplicar ──────────────────────────────────────────────────────────

test('deduplicar deja una sola fila por (fuente, fuente_id)', () => {
    const a = { fuente: 'adzuna', fuente_id: '1', titulo: 'A' };
    const b = { fuente: 'adzuna', fuente_id: '1', titulo: 'A actualizada' };
    const c = { fuente: 'reed', fuente_id: '1', titulo: 'Otra' };
    const salida = deduplicar([a, b, c]);
    assert.equal(salida.length, 2, 'adzuna_1 repetida tiene que quedar una sola vez');
    assert.equal(salida.find(x => x.fuente === 'adzuna').titulo, 'A actualizada', 'gana la última');
});

// ── persistencia ────────────────────────────────────────────────────────

test('persistirOfertas hace upsert con la clave correcta y marca activa/ultima_vez', async () => {
    const cliente = clienteFalso();
    const ahora = new Date('2026-11-26T12:00:00Z');
    const r = await persistirOfertas(cliente, [normalizarOferta(OFERTA_ADZUNA, { pais: 'de' })], ahora);

    assert.equal(r.guardadas, 1);
    const up = cliente.llamadas.find(l => l.tipo === 'upsert');
    assert.equal(up.tabla, 'pg_ofertas');
    assert.deepEqual(up.opciones, { onConflict: 'fuente,fuente_id' });
    assert.equal(up.filas[0].activa, true);
    assert.equal(up.filas[0].ultima_vez, ahora.toISOString());
});

test('persistirOfertas con lista vacía no llama a la base', async () => {
    const cliente = clienteFalso();
    const r = await persistirOfertas(cliente, []);
    assert.equal(r.guardadas, 0);
    assert.equal(cliente.llamadas.length, 0);
});

test('persistirOfertas devuelve el error sin tirar', async () => {
    const cliente = clienteFalso({ errorUpsert: { message: 'permission denied' } });
    const r = await persistirOfertas(cliente, [normalizarOferta(OFERTA_ADZUNA, {})]);
    assert.equal(r.guardadas, 0);
    assert.match(String(r.error.message), /permission denied/);
});

test('marcarInactivas filtra por ultima_vez y por activa (nunca borra)', async () => {
    const cliente = clienteFalso();
    const desde = new Date('2026-11-23T00:00:00Z');
    const r = await marcarInactivas(cliente, desde);

    assert.equal(r.error, null);
    const up = cliente.llamadas.find(l => l.tipo === 'update');
    assert.deepEqual(up.cambios, { activa: false });
    assert.deepEqual(up.filtros, [['lt', 'ultima_vez', desde.toISOString()], ['eq', 'activa', true]]);
});

// ── sincronizar: el tope es la regla que protege la cuota ───────────────

test('sincronizar NO consulta más de maxConsultas (protege la cuota de Adzuna)', async () => {
    const cliente = clienteFalso();
    const consultas = Array.from({ length: 50 }, (_, i) => ({ destino: 'de', pais: 'de', termino: `t${i}` }));
    let llamadasBuscar = 0;

    const r = await sincronizar({
        cliente,
        consultas,
        maxConsultas: 5,
        buscar: async () => { llamadasBuscar++; return []; },
    });

    assert.equal(llamadasBuscar, 5, `se consultó ${llamadasBuscar} veces y el tope era 5`);
    assert.equal(r.consultas, 5);
});

test('sincronizar normaliza, deduplica y guarda', async () => {
    const cliente = clienteFalso();
    const r = await sincronizar({
        cliente,
        consultas: [{ destino: 'de', pais: 'de', idiomas: ['de'], termino: 'pflege' }],
        buscar: async () => [OFERTA_ADZUNA, OFERTA_ADZUNA], // la misma dos veces
    });

    assert.equal(r.ofertas, 2, 'se normalizaron dos');
    assert.equal(r.guardadas, 1, 'pero se guardó una');
    assert.equal(r.inactivadas, true);
});

test('sincronizar: una fuente caída no aborta las demás', async () => {
    const cliente = clienteFalso();
    let n = 0;
    const r = await sincronizar({
        cliente,
        consultas: [
            { destino: 'de', pais: 'de', termino: 'a' },
            { destino: 'gb', pais: 'gb', termino: 'b' },
            { destino: 'es', pais: 'es', termino: 'c' },
        ],
        buscar: async () => {
            n++;
            if (n === 2) throw new Error('HTTP 500');
            return [OFERTA_ADZUNA];
        },
    });

    assert.equal(r.consultas, 3, 'las tres se intentaron');
    assert.equal(r.errores.length, 1);
    assert.match(r.errores[0], /HTTP 500/);
    assert.ok(r.guardadas >= 1, 'las que sí respondieron se guardaron');
});

test('sincronizar sin consultas no toca la base ni tira', async () => {
    const cliente = clienteFalso();
    const r = await sincronizar({ cliente, consultas: [], buscar: async () => [] });
    assert.equal(r.consultas, 0);
    assert.equal(r.guardadas, 0);
    assert.equal(r.inactivadas, true, 'igual marca inactivas viejas');
});
