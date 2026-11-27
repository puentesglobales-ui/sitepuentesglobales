// Reintento de borrados pendientes (RGPD).
//
// Lo que se verifica: que un pendiente no se reintente para siempre, que un
// vencido genere aviso, y que la auditoría no se reescriba nunca.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    diasDesde,
    reintentarBorrados,
    DIAS_LIMITE,
    ACCION_PENDIENTE,
    ACCION_RESUELTO,
    ACCION_VENCIDO,
} from '../services/borradosPendientes.js';

const AHORA = new Date('2026-11-27T12:00:00Z');

function fila(dias, id = 1, candidato = 'u1') {
    return {
        id,
        candidato_id: candidato,
        created_at: new Date(AHORA.getTime() - dias * 86400000).toISOString(),
    };
}

/** Entorno falso del job. */
function entorno({ pendientes = [], resueltos = [], falla = false } = {}) {
    const estado = { borrados: [], insertados: [] };

    return {
        estado,
        deps: {
            seleccionar: async (tabla, query) => {
                if (tabla === 'pg_auditoria' && query.includes(ACCION_PENDIENTE)) return pendientes;
                if (tabla === 'pg_auditoria' && query.includes(ACCION_RESUELTO)) return resueltos;
                return [];
            },
            insertar: async (tabla, filas) => { estado.insertados.push(...filas); return []; },
            borrar: async (id) => {
                if (falla) throw new Error('Alex IO 404');
                estado.borrados.push(id);
            },
            ahora: AHORA,
        },
    };
}

// ── diasDesde ───────────────────────────────────────────────────────────

test('calcula los días transcurridos', () => {
    assert.equal(diasDesde(fila(0), AHORA), 0);
    assert.equal(diasDesde(fila(10), AHORA), 10);
});

test('una fecha inválida devuelve null, no NaN', () => {
    assert.equal(diasDesde({ created_at: 'no-es-fecha' }, AHORA), null);
    assert.equal(diasDesde({}, AHORA), null);
});

test('el límite del RGPD son 30 días', () => {
    assert.equal(DIAS_LIMITE, 30);
});

// ── reintentarBorrados ──────────────────────────────────────────────────

test('un pendiente que se puede borrar queda resuelto', async () => {
    const { deps, estado } = entorno({ pendientes: [fila(5)] });
    const r = await reintentarBorrados(deps);

    assert.equal(r.resueltos, 1);
    assert.equal(r.fallidos, 0);
    assert.deepEqual(estado.borrados, ['u1']);
    assert.equal(estado.insertados[0].accion, ACCION_RESUELTO);
});

test('NO se reintenta un pendiente que ya tiene resolución', async () => {
    const { deps, estado } = entorno({
        pendientes: [fila(5)],
        resueltos: [{ candidato_id: 'u1' }],
    });
    const r = await reintentarBorrados(deps);

    assert.equal(r.revisados, 0);
    assert.equal(estado.borrados.length, 0, 'borrar dos veces el mismo usuario es un error');
});

test('un borrado que vuelve a fallar NO se marca resuelto', async () => {
    const { deps, estado } = entorno({ pendientes: [fila(5)], falla: true });
    const r = await reintentarBorrados(deps);

    assert.equal(r.fallidos, 1);
    assert.equal(r.resueltos, 0);
    assert.equal(estado.insertados.filter(f => f.accion === ACCION_RESUELTO).length, 0);
});

test('VENCIDO: pasado el límite, además de fallar deja aviso', async () => {
    const { deps, estado } = entorno({ pendientes: [fila(DIAS_LIMITE + 5)], falla: true });
    const r = await reintentarBorrados(deps);

    assert.equal(r.fallidos, 1);
    assert.equal(r.vencidos, 1);
    const aviso = estado.insertados.find(f => f.accion === ACCION_VENCIDO);
    assert.ok(aviso, 'un vencido tiene que dejar rastro para borrarlo a mano');
    assert.equal(aviso.detalle.dias_pendiente, DIAS_LIMITE + 5);
});

test('un fallo dentro del plazo NO genera aviso de vencido', async () => {
    const { deps, estado } = entorno({ pendientes: [fila(3)], falla: true });
    const r = await reintentarBorrados(deps);

    assert.equal(r.vencidos, 0);
    assert.equal(estado.insertados.filter(f => f.accion === ACCION_VENCIDO).length, 0);
});

test('una fila sin candidato_id se saltea sin romper', async () => {
    const { deps } = entorno({ pendientes: [{ id: 1, candidato_id: null, created_at: new Date().toISOString() }] });
    const r = await reintentarBorrados(deps);
    assert.equal(r.revisados, 0);
    assert.equal(r.fallidos, 0);
});

test('varios pendientes en una corrida', async () => {
    const { deps, estado } = entorno({
        pendientes: [fila(2, 1, 'a'), fila(3, 2, 'b'), fila(4, 3, 'a')],
    });
    const r = await reintentarBorrados(deps);

    // 'a' aparece dos veces: el segundo se saltea porque el primero ya lo resolvió.
    // Una fila salteada NO cuenta como revisada: es la misma convención del test
    // "NO se reintenta un pendiente que ya tiene resolución".
    assert.equal(r.revisados, 2);
    assert.equal(r.resueltos, 2);
    assert.deepEqual(estado.borrados.sort(), ['a', 'b']);
});

test('si no se puede leer la auditoría, lo informa y no revienta', async () => {
    const r = await reintentarBorrados({
        seleccionar: async () => { throw new Error('HTTP 500'); },
        insertar: async () => [],
        borrar: async () => {},
        ahora: AHORA,
    });
    assert.match(r.omitido, /HTTP 500/);
    assert.equal(r.resueltos, 0);
});

test('sin pendientes no hace nada', async () => {
    const { deps, estado } = entorno({ pendientes: [] });
    const r = await reintentarBorrados(deps);
    assert.equal(r.revisados, 0);
    assert.equal(estado.borrados.length, 0);
});
