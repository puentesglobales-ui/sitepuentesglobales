#!/usr/bin/env node
/**
 * scripts/smoke.js
 *
 * Verifica la producción DESPUÉS del push con un solo comando:
 *
 *   node scripts/smoke.js
 *   node scripts/smoke.js http://localhost:10000
 *
 * No prueba lógica (eso lo hacen los tests): prueba que lo que quedó
 * desplegado sea el código nuevo. Es la diferencia entre "hice push" y
 * "está publicado".
 *
 * Sale con código 1 si algo falla, así sirve en un pipeline.
 */

const BASE = (process.argv[2] || 'https://sitepuentesglobales.onrender.com').replace(/\/$/, '');
import { execSync } from 'node:child_process';

let fallas = 0;
let pasadas = 0;
let pendientes = 0;

const ok = (nombre, detalle = '') => {
    pasadas++;
    console.log(`  ✔ ${nombre}${detalle ? ` — ${detalle}` : ''}`);
};
const mal = (nombre, motivo) => {
    fallas++;
    console.log(`  ✖ ${nombre} — ${motivo}`);
};
/** Algo que falta configurar pero que funciona como debe mientras tanto. */
const pend = (nombre, motivo) => {
    pendientes++;
    console.log(`  ○ ${nombre} — ${motivo}`);
};

async function pedir(ruta, opciones = {}) {
    const res = await fetch(`${BASE}${ruta}`, { signal: AbortSignal.timeout(45000), ...opciones });
    const texto = await res.text();
    let json = null;
    try { json = JSON.parse(texto); } catch { /* no es JSON */ }
    return { status: res.status, texto, json };
}

function grupo(titulo) {
    console.log(`\n${titulo}`);
}

/**
 * Quita comentarios antes de buscar texto.
 *
 * Sin esto, el chequeo del widget falla por un comentario que EXPLICA la regla
 * que se está verificando — exactamente el problema que ya tuvimos en los tests
 * unitarios. Un chequeo que falla por la prosa no sirve.
 */
function sinComentarios(texto) {
    return String(texto ?? '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^[ \t]*\/\/.*$/gm, '');
}

// ── 0. Versión desplegada ───────────────────────────────────────────────
//
// Esta es la verificación que responde "¿subieron todos los parches?".
// Un deploy es de un COMMIT COMPLETO: si el commit desplegado es igual al
// local, están TODOS los cambios, sin tener que probarlos de a uno.
async function version() {
    grupo('Versión desplegada');

    let commitLocal = null;
    try {
        commitLocal = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
    } catch {
        // No es un repo git (o no hay git): se omite la comparación.
    }

    try {
        const r = await pedir('/api/v1/version');
        if (r.status !== 200 || !r.json) {
            mal('GET /version', `status ${r.status}: el commit desplegado es anterior a este endpoint`);
            return;
        }

        const desplegado = r.json.commit;
        console.log(`     desplegado: ${desplegado || '(sin dato)'}  ·  arrancó: ${r.json.arrancado}`);

        const cap = r.json.capacidades || {};
        console.log(`     capacidades: CV IA ${cap.cv_ia ? 'sí' : 'no'} · cron ${cap.cron ? 'sí' : 'no'} · email ${cap.email ? 'sí' : 'no'}`);

        if (!desplegado) {
            pend('commit desplegado', 'Render no informó RENDER_GIT_COMMIT');
            return;
        }

        if (!commitLocal) {
            ok('commit desplegado', `${desplegado.slice(0, 7)} (no se pudo comparar con el local)`);
            return;
        }

        if (desplegado === commitLocal) {
            ok('los parches del repo están todos en producción', commitLocal.slice(0, 7));
            return;
        }

        // Está desplegado, pero no es exactamente este commit: decir cuántos faltan.
        let atraso = '?';
        try {
            atraso = execSync(`git rev-list --count ${desplegado}..${commitLocal}`, { encoding: 'utf8' }).trim();
        } catch { /* el commit desplegado puede no estar en el clon local */ }

        mal(
            'producción no está en el commit local',
            `desplegado ${desplegado.slice(0, 7)} · local ${commitLocal.slice(0, 7)} · faltan ${atraso} commits. Render puede estar desplegando todavía.`,
        );
    } catch (err) {
        mal('GET /version', err.message);
    }
}

// ── 1. Estáticos ────────────────────────────────────────────────────────
async function estaticos() {
    grupo('Estáticos');

    try {
        const r = await pedir('/');
        if (r.status === 200 && /<html/i.test(r.texto)) ok('portada responde');
        else mal('portada responde', `status ${r.status}`);
    } catch (err) {
        mal('portada responde', err.message);
    }

    // El fix de seguridad: admin.html ya no puede cargar el widget externo.
    //
    // OJO con la trampa: si el servidor devuelve un redirect al login (o
    // cualquier otra página) con status 200, el chequeo "no menciona el widget"
    // pasaría por el motivo equivocado. Primero se comprueba que sea la página
    // real, buscando un marcador que solo está en admin.html.
    try {
        const r = await pedir('/admin.html');
        const limpio = sinComentarios(r.texto);
        const esLaPaginaReal = limpio.includes('toast-container');
        if (r.status !== 200) {
            mal('admin.html responde', `status ${r.status}`);
        } else if (!esLaPaginaReal) {
            mal('admin.html es la página real', 'no aparece el marcador esperado: puede ser un redirect al login, así que el chequeo del widget no probaría nada');
        } else if (/whatsapp-fullstack/.test(limpio)) {
            mal('admin.html sin widget externo', 'lo carga de verdad (no solo en un comentario): el fix NO está desplegado');
        } else {
            ok('admin.html sin widget externo');
        }
    } catch (err) {
        mal('admin.html responde', err.message);
    }

    // La UI nueva: se busca un marcador que SOLO existe en la versión nueva.
    // Buscar "/api/v1/ofertas" no servía: la URL se arma con una variable
    // (`${apiBase}/ofertas`), así que esa cadena no aparece nunca en el archivo.
    try {
        const r = await pedir('/search-results.html');
        if (r.status !== 200) {
            mal('search-results.html responde', `status ${r.status}`);
        } else if (!r.texto.includes('id="f-visa"')) {
            mal('resultados con filtros nuevos', 'no aparece el filtro de visa: el build es viejo');
        } else {
            ok('resultados con filtros nuevos');
        }
    } catch (err) {
        mal('search-results.html responde', err.message);
    }
}

// ── 2. API de ofertas ───────────────────────────────────────────────────
async function ofertas() {
    grupo('API de ofertas');

    try {
        const r = await pedir('/api/v1/ofertas');
        if (r.status === 503) {
            mal('GET /ofertas', `503: ${r.json?.error || 'sin detalle'} — falta aplicar la migración o la clave secreta`);
        } else if (r.status === 200 && Array.isArray(r.json?.ofertas)) {
            ok('GET /ofertas', `${r.json.ofertas.length} ofertas`);
            if (r.json.ofertas.length === 0) {
                console.log('     (la base está vacía: corré el sync para llenarla)');
            }
        } else {
            mal('GET /ofertas', `status ${r.status}`);
        }
    } catch (err) {
        mal('GET /ofertas', err.message);
    }

    try {
        const r = await pedir('/api/v1/ofertas?pais=de&visa=1');
        if (r.status === 200) ok('GET /ofertas con filtros');
        else mal('GET /ofertas con filtros', `status ${r.status}`);
    } catch (err) {
        mal('GET /ofertas con filtros', err.message);
    }
}

// ── 3. Los endpoints de cron tienen que estar cerrados ──────────────────
async function cronCerrado() {
    grupo('Endpoints de cron (sin token tienen que dar 401)');

    const rutas = [
        ['POST', '/api/v1/ofertas/sync'],
        ['POST', '/api/v1/alertas/enviar'],
        ['POST', '/api/v1/cuenta/borrados-pendientes'],
    ];

    for (const [metodo, ruta] of rutas) {
        try {
            const r = await pedir(ruta, { method: metodo });
            if (r.status === 401) ok(`${metodo} ${ruta}`);
            // 503 = cerrado porque falta el token. Es el comportamiento correcto:
            // el endpoint NO está abierto. Falta configurarlo para que el cron ande.
            else if (r.status === 503) pend(`${metodo} ${ruta}`, 'cerrado, pero falta OFERTAS_SYNC_TOKEN');
            else mal(`${metodo} ${ruta}`, `status ${r.status}: quedó abierto`);
        } catch (err) {
            mal(`${metodo} ${ruta}`, err.message);
        }
    }
}

// ── 4. El buscador en vivo sigue andando (respaldo) ─────────────────────
async function respaldo() {
    grupo('Buscador en vivo (respaldo cuando la base no responde)');

    try {
        const r = await pedir('/api/v1/jobs/search?q=nurse&location=de');
        if (r.status === 200 && r.json) ok('GET /jobs/search', `${r.json.total ?? 0} resultados`);
        else mal('GET /jobs/search', `status ${r.status}`);
    } catch (err) {
        mal('GET /jobs/search', err.message);
    }
}

// ── 5. CV: el escáner ATS tiene que andar siempre ───────────────────────
async function cv() {
    grupo('CV');

    try {
        const r = await pedir('/api/v1/cv/estado');
        if (r.status === 200 && r.json) {
            ok('GET /cv/estado', `IA: ${r.json.ia ? r.json.proveedor : 'no configurada'}`);
            if (!r.json.ia) console.log('     (el escáner ATS funciona igual; el CV adaptado no)');
        } else {
            mal('GET /cv/estado', `status ${r.status}`);
        }
    } catch (err) {
        mal('GET /cv/estado', err.message);
    }

    try {
        const r = await pedir('/api/v1/cv/ats', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ texto: 'texto corto de prueba' }),
        });
        if (r.status === 200 && r.json && typeof r.json.puntaje === 'number') ok('POST /cv/ats', `puntaje ${r.json.puntaje}`);
        else mal('POST /cv/ats', `status ${r.status}`);
    } catch (err) {
        mal('POST /cv/ats', err.message);
    }
}

// ── 6. Páginas nuevas ───────────────────────────────────────────────────
async function nuevas() {
    grupo('Páginas nuevas');

    for (const ruta of ['/alertas.html', '/portal-empresa.html']) {
        try {
            const r = await pedir(ruta);
            if (r.status === 200 && /<html/i.test(r.texto)) ok(`${ruta} responde`);
            else mal(`${ruta} responde`, `status ${r.status}`);
        } catch (err) {
            mal(`${ruta} responde`, err.message);
        }
    }
}

// ── Ejecutar ────────────────────────────────────────────────────────────
console.log(`Verificando ${BASE}`);
console.log('(Render en plan gratuito tarda ~50 s en despertar: si algo da timeout, reintentá)');

await version();
await estaticos();
await ofertas();
await cronCerrado();
await respaldo();
await cv();
await nuevas();

console.log(`\n${'─'.repeat(50)}`);
console.log(`${pasadas} pasadas · ${fallas} fallas · ${pendientes} pendientes`);

if (pendientes > 0) {
    console.log('\nPENDIENTES (no están rotos, falta configurarlos):');
    console.log('  · OFERTAS_SYNC_TOKEN en Render → activa el sync de ofertas, los resúmenes de alertas y el reintento de borrados.');
    console.log('  · GEMINI_API_KEY u OPENAI_API_KEY → activa el CV adaptado. El escáner ATS ya funciona sin esto.');
}

if (fallas > 0) {
    console.log('\nSi "admin.html sin widget externo" o "resultados con filtros nuevos" fallan,');
    console.log('el push no llegó a producción: Render puede tardar unos minutos.');
    console.log('Si /ofertas da 503, falta SUPABASE_SECRET_KEY.');
    process.exit(1);
}

console.log('\nTodo lo desplegado responde bien.');
