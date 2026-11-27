// Alertas de ofertas.
//
// Las tres reglas que se verifican acá son las que evitan el desastre:
//  1. Sin confirmar la dirección no se manda nada.
//  2. Una oferta no se repite entre resúmenes.
//  3. La baja de una alerta no puede tocar la de otro usuario.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    generarToken,
    validarAlerta,
    crearAlerta,
    confirmarAlerta,
    bajaAlerta,
    queryParaAlerta,
    ofertasParaAlerta,
    marcarEnviadas,
    armarResumen,
    MAX_POR_RESUMEN,
    MAX_EXCLUIDOS,
} from '../services/alertas.js';

function selFalso(respuesta) {
    const llamadas = [];
    const fn = async (tabla, query) => {
        llamadas.push({ tabla, query });
        return typeof respuesta === 'function' ? respuesta(tabla, query) : respuesta;
    };
    fn.llamadas = llamadas;
    return fn;
}

// ── token ───────────────────────────────────────────────────────────────

test('el token es hex de 32 y no se repite', () => {
    const a = generarToken();
    const b = generarToken();
    assert.match(a, /^[0-9a-f]{32}$/);
    assert.notEqual(a, b);
});

// ── validarAlerta ───────────────────────────────────────────────────────

test('rechaza un email inválido', () => {
    assert.equal(validarAlerta({ email: 'no-es-mail', filtros: { pais: 'de' } }).ok, false);
    assert.equal(validarAlerta({ filtros: { pais: 'de' } }).ok, false);
});

test('normaliza el email a minúsculas', () => {
    const r = validarAlerta({ email: '  Ana@Ejemplo.COM ', filtros: { pais: 'de' } });
    assert.equal(r.alerta.email, 'ana@ejemplo.com');
});

test('una alerta SIN filtros útiles se rechaza', () => {
    // "Mandame todo el portal cada semana" no le sirve al usuario y quema el dominio.
    const r = validarAlerta({ email: 'a@b.com', filtros: { remoto: true } });
    assert.equal(r.ok, false);
    assert.match(r.error, /país o una profesión/);
});

test('acepta una alerta con país o con profesión', () => {
    assert.equal(validarAlerta({ email: 'a@b.com', filtros: { pais: 'de' } }).ok, true);
    assert.equal(validarAlerta({ email: 'a@b.com', filtros: { q: 'enfermero' } }).ok, true);
});

test('la frecuencia y la hora caen a valores sanos', () => {
    assert.equal(validarAlerta({ email: 'a@b.com', filtros: { pais: 'de' }, frecuencia: 'cada_hora' }).alerta.frecuencia, 'semanal');
    assert.equal(validarAlerta({ email: 'a@b.com', filtros: { pais: 'de' }, hora_local: 99 }).alerta.hora_local, 9);
    assert.equal(validarAlerta({ email: 'a@b.com', filtros: { pais: 'de' }, frecuencia: 'diaria' }).alerta.frecuencia, 'diaria');
});

test('los filtros inválidos no entran a la alerta', () => {
    const r = validarAlerta({ email: 'a@b.com', filtros: { pais: 'alemania', q: 'ok' } });
    assert.equal(r.alerta.filtros.pais, undefined);
    assert.equal(r.alerta.filtros.q, 'ok');
});

// ── crearAlerta ─────────────────────────────────────────────────────────

test('el alta nace SIN confirmar y con token', async () => {
    let insertado;
    const r = await crearAlerta({
        userId: 'u1',
        alerta: { email: 'a@b.com', filtros: { pais: 'de' }, frecuencia: 'semanal', hora_local: 9 },
        insertar: async (tabla, filas) => { insertado = filas[0]; return [{ id: 7, ...filas[0] }]; },
    });

    assert.equal(insertado.confirmada_at, undefined, 'no puede nacer confirmada');
    assert.match(insertado.confirm_token, /^[0-9a-f]{32}$/);
    assert.equal(r.token, insertado.confirm_token);
    assert.equal(r.alerta.id, 7);
});

// ── confirmarAlerta ─────────────────────────────────────────────────────

test('un token inexistente no confirma nada', async () => {
    const r = await confirmarAlerta({ token: 'abc', seleccionar: async () => [] });
    assert.equal(r.ok, false);
    assert.match(r.error, /no es válido/);
});

test('confirmar borra el token para que no se reúse', async () => {
    let cambios;
    const r = await confirmarAlerta({
        token: 'tok123',
        seleccionar: async () => [{ id: 5, confirmada_at: null }],
        actualizar: async (tabla, filtro, c) => { cambios = c; },
    });
    assert.equal(r.ok, true);
    assert.ok(cambios.confirmada_at);
    assert.equal(cambios.confirm_token, null, 'el enlace no puede quedar vivo');
});

test('si ya estaba confirmada, no vuelve a escribir', async () => {
    let escribio = false;
    const r = await confirmarAlerta({
        token: 'tok',
        seleccionar: async () => [{ id: 5, confirmada_at: '2026-11-01T00:00:00Z' }],
        actualizar: async () => { escribio = true; },
    });
    assert.equal(r.ok, true);
    assert.equal(escribio, false);
});

// ── bajaAlerta ──────────────────────────────────────────────────────────

test('BAJA: el filtro incluye user_id (no se puede borrar la de otro)', async () => {
    let filtroUsado;
    await bajaAlerta({ userId: 'u1', id: 9, actualizar: async (t, filtro) => { filtroUsado = filtro; } });
    assert.match(filtroUsado, /id=eq\.9/);
    assert.match(filtroUsado, /user_id=eq\.u1/);
});

// ── queryParaAlerta ─────────────────────────────────────────────────────

test('la query excluye las ofertas ya enviadas', () => {
    const qs = queryParaAlerta({ filtros: { pais: 'de' } }, [1, 2, 3]);
    assert.match(qs, /id=not\.in\.\(1,2,3\)/);
    assert.match(qs, /pais=eq\.de/);
});

test('sin enviadas, la query no excluye nada', () => {
    const qs = queryParaAlerta({ filtros: { pais: 'de' } }, []);
    assert.doesNotMatch(qs, /not\.in/);
});

test('EXCLUIDOS: se limita a MAX_EXCLUIDOS ids', () => {
    const muchos = Array.from({ length: MAX_EXCLUIDOS + 50 }, (_, i) => i + 1);
    const qs = queryParaAlerta({ filtros: { pais: 'de' } }, muchos);
    const dentro = qs.match(/not\.in\.\(([^)]*)\)/)[1].split(',');
    assert.equal(dentro.length, MAX_EXCLUIDOS);
});

// ── ofertasParaAlerta ───────────────────────────────────────────────────

test('junta las ofertas nuevas y respeta el tope del resumen', async () => {
    const filas = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, titulo: `o${i}` }));
    const seleccionar = selFalso((tabla) => (tabla === 'pg_alerta_enviadas' ? [{ oferta_id: 1 }] : filas));

    const r = await ofertasParaAlerta({ alerta: { id: 7, filtros: { pais: 'de' } }, seleccionar });
    assert.equal(r.error, null);
    assert.equal(r.ofertas.length, MAX_POR_RESUMEN);
    assert.equal(seleccionar.llamadas[0].tabla, 'pg_alerta_enviadas');
    assert.match(seleccionar.llamadas[1].query, /not\.in\.\(1\)/);
});

test('si la base falla, devuelve error sin tirar', async () => {
    const r = await ofertasParaAlerta({
        alerta: { id: 1, filtros: {} },
        seleccionar: async () => { throw new Error('HTTP 500'); },
    });
    assert.deepEqual(r.ofertas, []);
    assert.match(r.error, /HTTP 500/);
});

// ── marcarEnviadas ──────────────────────────────────────────────────────

test('marca las enviadas con el par (alerta, oferta)', async () => {
    let filas;
    const r = await marcarEnviadas({ alertaId: 7, ofertaIds: [1, 2], insertar: async (t, f) => { filas = f; } });
    assert.equal(r.cantidad, 2);
    assert.deepEqual(filas, [{ alerta_id: 7, oferta_id: 1 }, { alerta_id: 7, oferta_id: 2 }]);
});

test('sin ofertas no inserta nada', async () => {
    let llamo = false;
    const r = await marcarEnviadas({ alertaId: 7, ofertaIds: [], insertar: async () => { llamo = true; } });
    assert.equal(r.cantidad, 0);
    assert.equal(llamo, false);
});

// ── armarResumen ────────────────────────────────────────────────────────

test('RESUMEN: no afirma "patrocina" cuando solo menciona la visa', () => {
    const { asunto, texto } = armarResumen({
        alerta: { id: 1 },
        ofertas: [
            { titulo: 'A', empresa: 'X', ubicacion: 'Berlín', url: 'u1', visa_patrocinio: true, visa_confianza: 0.95 },
            { titulo: 'B', url: 'u2', visa_patrocinio: true, visa_confianza: 0.55 },
            { titulo: 'C', url: 'u3', visa_patrocinio: false, visa_confianza: 0 },
        ],
    });
    assert.match(asunto, /3 ofertas/);
    assert.match(texto, /A · X \(Berlín\) · patrocina visa/);
    assert.match(texto, /B · menciona visa/);
    assert.doesNotMatch(texto, /C.*visa/);
});

test('RESUMEN: con una sola oferta no dice "1 ofertas"', () => {
    const { asunto } = armarResumen({ alerta: {}, ofertas: [{ titulo: 'A' }] });
    assert.match(asunto, /1 oferta para vos/);
});
