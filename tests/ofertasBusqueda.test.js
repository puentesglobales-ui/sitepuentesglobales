// Búsqueda de ofertas: validación de filtros y construcción de la query.
//
// Todo lo que importa acá es verificable sin base y sin red, porque la query
// de PostgREST es un string. Los casos que más valen:
//  1. `salario_min` sin moneda NO se aplica (comparar 40.000 GBP con 40.000 EUR).
//  2. `visa=1` filtra solo las explícitas (confianza >= 0.9).
//  3. Un filtro inválido se IGNORA y se informa, no rompe la búsqueda.
//  4. Se piden porPagina+1 filas para saber si hay página siguiente.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarFiltros, construirQuery, buscarOfertas } from '../services/ofertasBusqueda.js';

// ── validarFiltros ──────────────────────────────────────────────────────

test('valida un pais de dos letras y descarta uno inválido', () => {
    assert.equal(validarFiltros({ pais: 'DE' }).filtros.pais, 'de');
    const r = validarFiltros({ pais: 'alemania' });
    assert.equal(r.filtros.pais, undefined);
    assert.ok(r.ignorados.includes('pais'));
});

test('q necesita al menos 2 caracteres', () => {
    assert.equal(validarFiltros({ q: 'a' }).filtros.q, undefined);
    assert.ok(validarFiltros({ q: 'a' }).ignorados.includes('q'));
    assert.equal(validarFiltros({ q: 'pflege' }).filtros.q, 'pflege');
});

test('q se limpia de caracteres que rompen la sintaxis de PostgREST', () => {
    // Un ")" o "," sin limpiar rompe el or=(...)
    const r = validarFiltros({ q: 'pflege),(kraft' });
    assert.equal(r.filtros.q, 'pflege kraft');
});

test('contrato y tipo aceptan solo los valores de la base', () => {
    assert.equal(validarFiltros({ contrato: 'full_time' }).filtros.contrato, 'full_time');
    assert.ok(validarFiltros({ contrato: 'medio_tiempo' }).ignorados.includes('contrato'));
    assert.equal(validarFiltros({ tipo: 'permanent' }).filtros.tipo, 'permanent');
    assert.ok(validarFiltros({ tipo: 'freelance' }).ignorados.includes('tipo'));
});

test('remoto y visa aceptan 1 y true, y nada más', () => {
    assert.equal(validarFiltros({ remoto: '1' }).filtros.remoto, true);
    assert.equal(validarFiltros({ remoto: 'true' }).filtros.remoto, true);
    assert.ok(validarFiltros({ remoto: 'si' }).ignorados.includes('remoto'));
    assert.equal(validarFiltros({ visa: '1' }).filtros.visa, true);
});

test('SALARIO: sin moneda el filtro se descarta y se informa', () => {
    const r = validarFiltros({ salario_min: '40000' });
    assert.equal(r.filtros.salario_min, undefined);
    assert.ok(r.ignorados.includes('salario_min'), 'tiene que avisar que no se aplicó');
});

test('SALARIO: con moneda se aplica', () => {
    const r = validarFiltros({ salario_min: '40000', moneda: 'eur' });
    assert.equal(r.filtros.salario_min, 40000);
    assert.equal(r.filtros.moneda, 'EUR');
    assert.deepEqual(r.ignorados, []);
});

test('SALARIO: un valor negativo o no numérico se descarta', () => {
    assert.ok(validarFiltros({ salario_min: '-5', moneda: 'EUR' }).ignorados.includes('salario_min'));
    assert.ok(validarFiltros({ salario_min: 'mucho', moneda: 'EUR' }).ignorados.includes('salario_min'));
});

test('paginación: defaults y topes', () => {
    assert.equal(validarFiltros({}).pagina, 1);
    assert.equal(validarFiltros({}).porPagina, 20);
    assert.equal(validarFiltros({ pagina: '0' }).pagina, 1);
    assert.equal(validarFiltros({ por_pagina: '999' }).porPagina, 50);
});

// ── construirQuery ──────────────────────────────────────────────────────

test('la query base filtra activas y ordena por fecha', () => {
    const qs = construirQuery({ filtros: {}, pagina: 1, porPagina: 20 });
    assert.match(qs, /activa=eq\.true/);
    assert.match(qs, /order=publicado_at\.desc\.nullslast/);
});

test('VISA: filtra solo las explícitas (confianza >= 0.9)', () => {
    const qs = construirQuery({ filtros: { visa: true } });
    assert.match(qs, /visa_patrocinio=eq\.true/);
    assert.match(qs, /visa_confianza=gte\.0\.9/);
});

test('pide porPagina + 1 para saber si hay página siguiente', () => {
    assert.match(construirQuery({ porPagina: 20 }), /limit=21/);
    assert.match(construirQuery({ porPagina: 50 }), /limit=51/);
});

test('el offset respeta la página', () => {
    assert.match(construirQuery({ pagina: 1, porPagina: 20 }), /offset=0/);
    assert.match(construirQuery({ pagina: 3, porPagina: 20 }), /offset=40/);
});

test('arma los filtros simples', () => {
    const qs = construirQuery({
        filtros: { pais: 'de', contrato: 'full_time', tipo: 'permanent', remoto: true, idioma: 'de' },
    });
    assert.match(qs, /pais=eq\.de/);
    assert.match(qs, /contrato_tiempo=eq\.full_time/);
    assert.match(qs, /contrato_tipo=eq\.permanent/);
    assert.match(qs, /remoto=eq\.true/);
    assert.match(qs, /idiomas=cs\.\{de\}/);
});

test('el texto busca en título y descripción', () => {
    const qs = construirQuery({ filtros: { q: 'pflege' } });
    assert.match(qs, /or=\(titulo\.ilike\.\*pflege\*,descripcion\.ilike\.\*pflege\*\)/);
});

test('el salario compara contra salario_max y exige la moneda', () => {
    const qs = construirQuery({ filtros: { salario_min: 40000, moneda: 'EUR' } });
    assert.match(qs, /salario_max=gte\.40000/);
    assert.match(qs, /moneda=eq\.EUR/);
});

test('sin filtros no inventa condiciones', () => {
    const qs = construirQuery({ filtros: {} });
    assert.doesNotMatch(qs, /pais=/);
    assert.doesNotMatch(qs, /visa_/);
    assert.doesNotMatch(qs, /moneda=/);
});

// ── buscarOfertas ───────────────────────────────────────────────────────

test('devuelve hay_mas cuando la base trae una fila de más, y la recorta', async () => {
    const filas = Array.from({ length: 21 }, (_, i) => ({ id: i }));
    const r = await buscarOfertas({ seleccionar: async () => filas });
    assert.equal(r.hay_mas, true);
    assert.equal(r.ofertas.length, 20, 'la fila extra no se muestra');
});

test('sin fila extra, hay_mas es false', async () => {
    const filas = Array.from({ length: 20 }, (_, i) => ({ id: i }));
    const r = await buscarOfertas({ seleccionar: async () => filas });
    assert.equal(r.hay_mas, false);
    assert.equal(r.ofertas.length, 20);
});

test('si la base falla, devuelve error y no explota', async () => {
    const r = await buscarOfertas({ seleccionar: async () => { throw new Error('Supabase 404'); } });
    assert.equal(r.ofertas.length, 0);
    assert.match(r.error, /Supabase 404/);
});

test('si la base devuelve algo que no es lista, no rompe', async () => {
    const r = await buscarOfertas({ seleccionar: async () => ({ mensaje: 'raro' }) });
    assert.deepEqual(r.ofertas, []);
    assert.equal(r.hay_mas, false);
});

test('propaga los filtros ignorados al resultado', async () => {
    const r = await buscarOfertas({ query: { salario_min: '40000' }, seleccionar: async () => [] });
    assert.ok(r.ignorados.includes('salario_min'));
});

test('la búsqueda pública lee la vista que incluye ofertas de empresa', async () => {
    let tabla;
    await buscarOfertas({
        seleccionar: async (t) => { tabla = t; return []; },
    });
    assert.equal(tabla, 'pg_ofertas_publicas', 'leer pg_ofertas dejaría afuera las ofertas publicadas por empresas');
});

test('respeta porPagina forzado (para tests o para la UI)', async () => {
    const filas = Array.from({ length: 6 }, (_, i) => ({ id: i }));
    const r = await buscarOfertas({ seleccionar: async () => filas, porPagina: 5 });
    assert.equal(r.ofertas.length, 5);
    assert.equal(r.hay_mas, true);
});
