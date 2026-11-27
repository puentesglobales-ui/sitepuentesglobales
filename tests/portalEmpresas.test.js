// Portal de empresas: permiso, alcance y auditoría.
//
// Lo que se verifica acá es lo que evita una fuga de CVs:
//  1. Los candidatos se leen SIEMPRE de la vista que exige consentimiento,
//     nunca de pg_perfiles.
//  2. Sin pertenencia a la organización, no hay acceso (y un error de red
//     tampoco lo concede).
//  3. Toda consulta de candidatos queda auditada.
//  4. Una empresa no puede tocar la oferta de otra.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    esMiembroOrg,
    validarOferta,
    guardarOferta,
    cerrarOferta,
    queryCandidatos,
    listarCandidatos,
} from '../services/portalEmpresas.js';

function selFalso(respuesta) {
    const llamadas = [];
    const fn = async (tabla, query) => {
        llamadas.push({ tabla, query });
        return typeof respuesta === 'function' ? respuesta(tabla, query) : respuesta;
    };
    fn.llamadas = llamadas;
    return fn;
}

// ── esMiembroOrg ────────────────────────────────────────────────────────

test('es miembro si la tabla devuelve una fila', async () => {
    assert.equal(await esMiembroOrg({ userId: 'u1', orgId: 'o1', seleccionar: async () => [{ rol: 'admin' }] }), true);
});

test('no es miembro si no hay filas', async () => {
    assert.equal(await esMiembroOrg({ userId: 'u1', orgId: 'o1', seleccionar: async () => [] }), false);
});

test('PERMISO: un error de red NO concede acceso', async () => {
    assert.equal(await esMiembroOrg({
        userId: 'u1', orgId: 'o1',
        seleccionar: async () => { throw new Error('timeout'); },
    }), false);
});

test('sin userId u orgId no consulta nada', async () => {
    let llamo = false;
    const s = async () => { llamo = true; return [{ rol: 'admin' }]; };
    assert.equal(await esMiembroOrg({ userId: null, orgId: 'o1', seleccionar: s }), false);
    assert.equal(await esMiembroOrg({ userId: 'u1', orgId: null, seleccionar: s }), false);
    assert.equal(llamo, false);
});

// ── validarOferta ───────────────────────────────────────────────────────

test('rechaza un título demasiado corto', () => {
    assert.equal(validarOferta({ titulo: 'ab' }).ok, false);
});

test('acepta una oferta mínima y la deja en borrador', () => {
    const r = validarOferta({ titulo: 'Enfermero/a para residencia' });
    assert.equal(r.ok, true);
    assert.equal(r.datos.estado, 'borrador');
    assert.equal(r.datos.salario_min, null);
});

test('SALARIO: sin moneda se rechaza', () => {
    const r = validarOferta({ titulo: 'Enfermero', salario_min: 3000 });
    assert.equal(r.ok, false);
    assert.match(r.error, /moneda/);
});

test('SALARIO: máximo menor que mínimo se rechaza', () => {
    const r = validarOferta({ titulo: 'Enfermero', salario_min: 3000, salario_max: 2000, moneda: 'EUR' });
    assert.equal(r.ok, false);
    assert.match(r.error, /máximo no puede ser menor/);
});

test('SALARIO: con moneda válida se acepta', () => {
    const r = validarOferta({ titulo: 'Enfermero', salario_min: 3000, salario_max: 3500, moneda: 'eur' });
    assert.equal(r.ok, true);
    assert.equal(r.datos.moneda, 'EUR');
});

test('rechaza un país que no es de dos letras', () => {
    assert.equal(validarOferta({ titulo: 'Enfermero', pais: 'alemania' }).ok, false);
});

test('no permite que una empresa se ponga el estado rechazada', () => {
    // 'rechazada' es solo del superadmin: si la empresa pudiera, se
    // auto-ocultaría de la moderación.
    const r = validarOferta({ titulo: 'Enfermero', estado: 'rechazada' });
    assert.equal(r.datos.estado, 'borrador');
});

test('acota la descripción y los idiomas', () => {
    const r = validarOferta({ titulo: 'X y', descripcion: 'a'.repeat(8001), idiomas: ['de', 'en', 'fr', 'it', 'nl', 'pl'] });
    assert.equal(r.ok, false, 'la descripción de más de 8000 se rechaza');
    const ok = validarOferta({ titulo: 'X y', idiomas: ['de', 'en', 'fr', 'it', 'nl', 'pl'] });
    assert.equal(ok.datos.idiomas.length, 5);
});

// ── guardarOferta ───────────────────────────────────────────────────────

test('al publicar se sella publicada_at', async () => {
    let fila;
    await guardarOferta({
        orgId: 'o1', userId: 'u1',
        datos: { titulo: 'Enfermero', estado: 'publicada' },
        insertar: async (t, f) => { fila = f[0]; return [{ id: 1, ...f[0] }]; },
    });
    assert.ok(fila.publicada_at, 'tiene que quedar la fecha de publicación');
});

test('una oferta en borrador NO sella publicada_at', async () => {
    let fila;
    await guardarOferta({
        orgId: 'o1', userId: 'u1',
        datos: { titulo: 'Enfermero' },
        insertar: async (t, f) => { fila = f[0]; return [{ id: 1, ...f[0] }]; },
    });
    assert.equal(fila.publicada_at, undefined);
});

test('al editar, el filtro incluye org_id (no se edita la de otra empresa)', async () => {
    let filtro;
    await guardarOferta({
        orgId: 'o1', userId: 'u1', id: 9,
        datos: { titulo: 'Enfermero' },
        actualizar: async (t, f) => { filtro = f; },
    });
    assert.match(filtro, /id=eq\.9/);
    assert.match(filtro, /org_id=eq\.o1/);
});

test('una oferta inválida no llega a la base', async () => {
    let llamo = false;
    const r = await guardarOferta({
        orgId: 'o1', userId: 'u1', datos: { titulo: 'ab' },
        insertar: async () => { llamo = true; return []; },
    });
    assert.equal(r.ok, false);
    assert.equal(llamo, false);
});

test('cerrar filtra por org (no se cierra la de otra)', async () => {
    let filtro;
    await cerrarOferta({ orgId: 'o1', id: 4, actualizar: async (t, f) => { filtro = f; } });
    assert.match(filtro, /id=eq\.4/);
    assert.match(filtro, /org_id=eq\.o1/);
});

// ── queryCandidatos ─────────────────────────────────────────────────────

test('filtra por país con contains sobre el array', () => {
    assert.match(queryCandidatos({ pais: 'de' }), /paises=cs\.\{de\}/);
});

test('un país inválido no genera filtro', () => {
    assert.doesNotMatch(queryCandidatos({ pais: 'alemania' }), /paises=/);
});

test('el puesto se limpia de caracteres que rompen PostgREST', () => {
    const qs = queryCandidatos({ puesto: 'enfermero),(a' });
    assert.doesNotMatch(qs, /\),\(/);
});

test('pagina y orden', () => {
    const qs = queryCandidatos({ pagina: 2, porPagina: 10 });
    assert.match(qs, /limit=10/);
    assert.match(qs, /offset=10/);
    assert.match(qs, /order=updated_at\.desc/);
});

// ── listarCandidatos ────────────────────────────────────────────────────

test('FUGAS: consulta la vista con consentimiento, NUNCA pg_perfiles', async () => {
    const seleccionar = selFalso((tabla) => (tabla === 'pg_org_miembros' ? [{ rol: 'admin' }] : [{ user_id: 'x' }]));
    await listarCandidatos({ userId: 'u1', orgId: 'o1', seleccionar, registrar: async () => {} });

    const tablas = seleccionar.llamadas.map(l => l.tabla);
    assert.ok(tablas.includes('pg_candidatos_visibles'));
    assert.equal(tablas.includes('pg_perfiles'), false, 'leer pg_perfiles saltearía el consentimiento');
});

test('sin pertenencia no lee candidatos', async () => {
    let consulto = false;
    const seleccionar = async (tabla) => {
        if (tabla === 'pg_org_miembros') return [];
        consulto = true;
        return [];
    };
    const r = await listarCandidatos({ userId: 'u1', orgId: 'o1', seleccionar, registrar: async () => {} });
    assert.equal(r.ok, false);
    assert.equal(consulto, false, 'no debe tocar la vista si no es miembro');
});

test('el acceso queda auditado con la cantidad y los filtros', async () => {
    let registro;
    await listarCandidatos({
        userId: 'u1', orgId: 'o1',
        filtros: { pais: 'de' },
        seleccionar: async (tabla) => (tabla === 'pg_org_miembros' ? [{ rol: 'admin' }] : [{ user_id: 'a' }, { user_id: 'b' }]),
        registrar: async (email, accion, candidatoId, detalle) => { registro = { email, accion, detalle }; },
    });
    assert.equal(registro.accion, 'listar_candidatos');
    assert.equal(registro.detalle.cantidad, 2);
    assert.equal(registro.detalle.filtros.pais, 'de');
});

test('si falla la auditoría, el usuario igual obtiene la lista', async () => {
    // La auditoría ya no se puede deshacer; mentirle al usuario tampoco sirve.
    const r = await listarCandidatos({
        userId: 'u1', orgId: 'o1',
        seleccionar: async (tabla) => (tabla === 'pg_org_miembros' ? [{ rol: 'admin' }] : [{ user_id: 'a' }]),
        registrar: async () => { throw new Error('auditoría caída'); },
    });
    assert.equal(r.ok, true);
    assert.equal(r.candidatos.length, 1);
});

test('si la vista falla, devuelve error y lista vacía', async () => {
    const r = await listarCandidatos({
        userId: 'u1', orgId: 'o1',
        seleccionar: async (tabla) => {
            if (tabla === 'pg_org_miembros') return [{ rol: 'admin' }];
            throw new Error('HTTP 500');
        },
        registrar: async () => {},
    });
    assert.equal(r.ok, false);
    assert.deepEqual(r.candidatos, []);
});
