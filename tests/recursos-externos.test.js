// Las páginas no cargan recursos de terceros que reciban la IP del visitante
// (fallo LG München I, 3 O 17493/20, sobre Google Fonts). Todo se sirve desde
// el sitio, salvo el widget de chat que el visitante acepta explícitamente.
//
// 26 nov 2026: este archivo tenía una lista de CINCO dominios de CDN conocidos.
// El widget de chat de Alex IO (whatsapp-fullstack-ylsx.onrender.com) no estaba
// en esa lista y pasó la guardia durante dos meses, cargándose en admin.html y
// en index.html. Una lista negra no es una guardia: es una lista de lo que a
// alguien se le ocurrió. Ahora se busca CUALQUIER host externo, y solo cuentan
// las etiquetas que de verdad descargan algo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sinComentarios } from './helpers/texto.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');

// Etiquetas que DESCARGAN un recurso: el navegador pide esa URL al abrir la
// página y el servidor remoto ve la IP del visitante.
// Un <a href> NO cuenta: no se pide nada hasta que el visitante hace clic.
const ETIQUETAS_QUE_DESCARGAN = /<(?:script|img|iframe|source|video|audio|embed|object|track)\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
const LINK_QUE_DESCARGAN = /<link\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi;
const CSS_URL = /url\(\s*["']?([^"')]+)["']?\s*\)/gi;

const NO_ES_EXTERNO = /^(?:$|\/|#|\?|data:|blob:|mailto:|tel:|javascript:)/i;

// Lista blanca: tiene que quedar VACÍA. Si alguna vez hace falta una entrada,
// se agrega acá a mano y con motivo, para que sea una decisión y no un olvido.
const EXCEPCIONES = [];

function htmls() {
    return fs.readdirSync(PUBLIC).filter(f => f.endsWith('.html'));
}

function recursosDe(html) {
    const salida = [];
    // Sin comentarios: un <script> comentado NO se descarga, así que no debe
    // hacer fallar el test. Y un comentario que menciona un dominio tampoco.
    const limpio = sinComentarios(html);
    for (const re of [ETIQUETAS_QUE_DESCARGAN, LINK_QUE_DESCARGAN, CSS_URL]) {
        for (const m of limpio.matchAll(re)) salida.push(m[1].trim());
    }
    return salida;
}

/** Lee una página sin comentarios. */
function leer(archivo) {
    return sinComentarios(fs.readFileSync(path.join(PUBLIC, archivo), 'utf8'));
}

function hostDe(url) {
    if (NO_ES_EXTERNO.test(url)) return null;
    if (url.startsWith('//')) return url.slice(2).split('/')[0];
    try {
        const u = new URL(url, 'https://sitio.local');
        return u.host === 'sitio.local' ? null : u.host;
    } catch {
        return null;
    }
}

test('ninguna página descarga un recurso de un host externo', () => {
    const violaciones = [];
    for (const archivo of htmls()) {
        const html = leer(archivo);
        for (const recurso of recursosDe(html)) {
            const host = hostDe(recurso);
            if (!host) continue;
            const permitido = EXCEPCIONES.some(e => e.archivo === archivo && e.host === host);
            if (!permitido) violaciones.push(`${archivo}: ${recurso}`);
        }
    }
    assert.deepEqual(violaciones, [], `Recursos externos sin autorizar:\n${violaciones.join('\n')}`);
});

test('la lista blanca está vacía: hoy ninguna página carga nada externo', () => {
    assert.deepEqual(EXCEPCIONES, [], 'Se agregó una excepción. Justificala en el código y en el commit.');
});

test('admin.html no carga ningún script de terceros (el panel es lo más sensible)', () => {
    const html = leer('admin.html');
    const externos = recursosDe(html).map(hostDe).filter(Boolean);
    assert.deepEqual(externos, [], `admin.html descarga hosts externos: ${externos.join(', ')}`);
    assert.doesNotMatch(html, /whatsapp-fullstack/, 'admin.html sigue mencionando el widget externo');
});

test('index.html carga el widget SOLO por consentimiento, no al abrir', () => {
    const html = leer('index.html');
    // Debe existir el botón de consentimiento…
    assert.match(html, /id="chat-consent-btn"/, 'falta el botón de consentimiento del chat');
    // …y la URL del widget debe aparecer en una asignación de JS, no en un src= de HTML.
    assert.match(html, /\.src\s*=\s*['"]https:\/\/whatsapp-fullstack/, 'el widget debe cargarse por JS al aceptar');
    assert.doesNotMatch(html, /<script[^>]*src\s*=\s*["']https:\/\/whatsapp-fullstack/i, 'index.html volvió a cargar el widget con src= directo');
});

test('las páginas que usan el widget local NO cargan el externo', () => {
    for (const archivo of ['ats-scanner.html', 'planes-saas.html', 'search-results.html']) {
        const p = path.join(PUBLIC, archivo);
        if (!fs.existsSync(p)) continue;
        assert.doesNotMatch(sinComentarios(fs.readFileSync(p, 'utf8')), /whatsapp-fullstack/, `${archivo} carga el widget externo`);
    }
});

test('no quedan fuentes ni scripts de los CDNs que se reemplazaron', () => {
    const PROHIBIDOS = /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com/i;
    for (const f of fs.readdirSync(PUBLIC).filter(f => /\.(html|js|css)$/.test(f))) {
        assert.doesNotMatch(sinComentarios(fs.readFileSync(path.join(PUBLIC, f), 'utf8')), PROHIBIDOS, f);
    }
});

test('los archivos que reemplazan a los CDNs existen', () => {
    for (const f of ['@supabase/supabase-js/dist/umd/supabase.js', 'lucide/dist/umd/lucide.min.js']) {
        assert.ok(fs.existsSync(path.join(ROOT, 'node_modules', f)), f);
    }
    const css = fs.readFileSync(path.join(PUBLIC, 'fonts.css'), 'utf8');
    for (const [, archivo] of css.matchAll(/url\(([^)]+)\)/g)) {
        assert.ok(fs.existsSync(path.join(PUBLIC, archivo)), archivo);
    }
});
