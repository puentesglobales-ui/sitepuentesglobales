// Cascada de proveedores de LLM.
//
// Lo que se verifica: que si uno falla se pruebe el siguiente, que el error
// final diga QUÉ dijo cada uno, y que sin claves no se invente nada.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    llamarLLM,
    llamarLLMConDetalle,
    proveedoresDisponibles,
    proveedorDisponible,
    proveedorElegido,
    modelosConfigurados,
} from '../services/llm.js';

/** Guarda y restaura las variables de entorno usadas. */
function conEntorno(valores) {
    const nombres = ['GEMINI_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY', 'OPENROUTER_MODEL'];
    const previo = {};
    for (const n of nombres) previo[n] = process.env[n];

    for (const n of nombres) delete process.env[n];
    for (const [k, v] of Object.entries(valores)) process.env[k] = v;

    return () => {
        for (const n of nombres) {
            if (previo[n] === undefined) delete process.env[n];
            else process.env[n] = previo[n];
        }
    };
}

/** Reemplaza fetch por una función de prueba y lo restaura. */
function conFetch(fn) {
    const previo = globalThis.fetch;
    globalThis.fetch = fn;
    return () => { globalThis.fetch = previo; };
}

const respuestaOpenAI = (texto) => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: texto } }] }),
});

// ── Detección ───────────────────────────────────────────────────────────

test('sin claves no hay proveedor', () => {
    const restaurar = conEntorno({});
    try {
        assert.deepEqual(proveedoresDisponibles(), []);
        assert.equal(proveedorDisponible(), false);
        assert.equal(proveedorElegido(), null);
    } finally { restaurar(); }
});

test('el orden de la cascada es gemini, openai, openrouter', () => {
    const restaurar = conEntorno({ GEMINI_API_KEY: 'g', OPENAI_API_KEY: 'o', OPENROUTER_API_KEY: 'r' });
    try {
        assert.deepEqual(proveedoresDisponibles(), ['gemini', 'openai', 'openrouter']);
        assert.equal(proveedorElegido(), 'gemini');
    } finally { restaurar(); }
});

test('OpenRouter solo también alcanza', () => {
    const restaurar = conEntorno({ OPENROUTER_API_KEY: 'r' });
    try {
        assert.deepEqual(proveedoresDisponibles(), ['openrouter']);
    } finally { restaurar(); }
});

test('modelosConfigurados informa el modelo de OpenRouter y su default', () => {
    const restaurar = conEntorno({ OPENROUTER_API_KEY: 'r' });
    try {
        const m = modelosConfigurados();
        assert.equal(m[0].proveedor, 'openrouter');
        assert.match(m[0].modelo, /gemini/);
    } finally { restaurar(); }
});

test('OPENROUTER_MODEL cambia el modelo', () => {
    const restaurar = conEntorno({ OPENROUTER_API_KEY: 'r', OPENROUTER_MODEL: 'anthropic/claude-3.5-sonnet' });
    try {
        assert.equal(modelosConfigurados()[0].modelo, 'anthropic/claude-3.5-sonnet');
    } finally { restaurar(); }
});

// ── Cascada ─────────────────────────────────────────────────────────────

test('si el primero falla, usa el segundo', async () => {
    const restaurar = conEntorno({ GEMINI_API_KEY: 'g', OPENAI_API_KEY: 'o' });
    const restaurarFetch = conFetch(async (url) => {
        if (String(url).includes('generativelanguage')) {
            return { ok: false, status: 429, text: async () => 'quota exceeded' };
        }
        return respuestaOpenAI('respuesta de openai');
    });

    try {
        const r = await llamarLLMConDetalle('hola');
        assert.equal(r.proveedor, 'openai');
        assert.equal(r.texto, 'respuesta de openai');
    } finally { restaurarFetch(); restaurar(); }
});

test('si los dos primeros fallan, usa OpenRouter', async () => {
    const restaurar = conEntorno({ GEMINI_API_KEY: 'g', OPENAI_API_KEY: 'o', OPENROUTER_API_KEY: 'r' });
    const restaurarFetch = conFetch(async (url) => {
        const u = String(url);
        if (u.includes('generativelanguage')) return { ok: false, status: 500, text: async () => 'boom' };
        if (u.includes('api.openai.com')) return { ok: false, status: 401, text: async () => 'sin saldo' };
        return respuestaOpenAI('respuesta de openrouter');
    });

    try {
        const r = await llamarLLMConDetalle('hola');
        assert.equal(r.proveedor, 'openrouter');
    } finally { restaurarFetch(); restaurar(); }
});

test('si el primero responde bien, NO llama a los demás', async () => {
    const restaurar = conEntorno({ GEMINI_API_KEY: 'g', OPENAI_API_KEY: 'o' });
    let llamadas = 0;
    const restaurarFetch = conFetch(async (url) => {
        llamadas++;
        assert.match(String(url), /generativelanguage/, 'no debería haber probado otro proveedor');
        return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'ok gemini' }] } }] }) };
    });

    try {
        const r = await llamarLLMConDetalle('hola');
        assert.equal(r.proveedor, 'gemini');
        assert.equal(llamadas, 1);
    } finally { restaurarFetch(); restaurar(); }
});

test('si TODOS fallan, el error dice qué dijo cada uno', async () => {
    const restaurar = conEntorno({ GEMINI_API_KEY: 'g', OPENAI_API_KEY: 'o' });
    const restaurarFetch = conFetch(async (url) => {
        const u = String(url);
        if (u.includes('generativelanguage')) return { ok: false, status: 429, text: async () => 'quota' };
        return { ok: false, status: 402, text: async () => 'sin credito' };
    });

    try {
        await assert.rejects(() => llamarLLMConDetalle('hola'), (err) => {
            assert.match(err.message, /Ningún proveedor/);
            assert.match(err.message, /gemini: Gemini 429/);
            assert.match(err.message, /openai: OpenAI 402/);
            return true;
        });
    } finally { restaurarFetch(); restaurar(); }
});

test('una respuesta vacía cuenta como fallo y pasa al siguiente', async () => {
    const restaurar = conEntorno({ GEMINI_API_KEY: 'g', OPENAI_API_KEY: 'o' });
    const restaurarFetch = conFetch(async (url) => {
        if (String(url).includes('generativelanguage')) {
            return { ok: true, json: async () => ({ candidates: [] }) };
        }
        return respuestaOpenAI('ok');
    });

    try {
        const r = await llamarLLMConDetalle('hola');
        assert.equal(r.proveedor, 'openai');
    } finally { restaurarFetch(); restaurar(); }
});

test('sin ninguna clave, el error es claro', async () => {
    const restaurar = conEntorno({});
    try {
        await assert.rejects(() => llamarLLM('hola'), /No hay proveedor de IA configurado/);
    } finally { restaurar(); }
});

// ── OpenRouter en particular ────────────────────────────────────────────

test('OpenRouter manda el modelo, el Bearer y pide JSON', async () => {
    const restaurar = conEntorno({ OPENROUTER_API_KEY: 'r', OPENROUTER_MODEL: 'x/y' });
    let capturado = null;
    const restaurarFetch = conFetch(async (url, opciones) => {
        capturado = { url, opciones };
        return respuestaOpenAI('ok');
    });

    try {
        await llamarLLM('hola', { json: true });
        assert.match(capturado.url, /openrouter\.ai\/api\/v1\/chat\/completions/);
        assert.equal(capturado.opciones.headers.Authorization, 'Bearer r');
        const cuerpo = JSON.parse(capturado.opciones.body);
        assert.equal(cuerpo.model, 'x/y');
        assert.deepEqual(cuerpo.response_format, { type: 'json_object' });
    } finally { restaurarFetch(); restaurar(); }
});

test('OpenRouter puede devolver un error con status 200 en el cuerpo', async () => {
    const restaurar = conEntorno({ OPENROUTER_API_KEY: 'r' });
    const restaurarFetch = conFetch(async () => ({
        ok: true,
        json: async () => ({ error: { message: 'model not available' } }),
    }));

    try {
        await assert.rejects(() => llamarLLMConDetalle('hola'), /OpenRouter: model not available/);
    } finally { restaurarFetch(); restaurar(); }
});

test('solo= permite forzar un proveedor', async () => {
    const restaurar = conEntorno({ GEMINI_API_KEY: 'g', OPENROUTER_API_KEY: 'r' });
    const restaurarFetch = conFetch(async (url) => {
        assert.match(String(url), /openrouter/, 'solo=openrouter no debe tocar Gemini');
        return respuestaOpenAI('ok');
    });

    try {
        const r = await llamarLLMConDetalle('hola', { solo: 'openrouter' });
        assert.equal(r.proveedor, 'openrouter');
    } finally { restaurarFetch(); restaurar(); }
});
