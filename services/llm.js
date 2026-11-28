/**
 * services/llm.js
 *
 * Cliente de LLM sin SDK, con CASCADA entre proveedores.
 *
 * ── Por qué cascada y no "el primero que tenga clave" ───────────────────
 * Antes se elegía un proveedor y, si fallaba, el pedido fallaba entero: una
 * cuota agotada, un 429 o un corte de red dejaban al usuario sin CV. Con
 * cascada, si Gemini no responde se intenta OpenAI, y si tampoco, OpenRouter.
 *
 * El orden importa: primero el más barato/rápido, último el agregador.
 *
 * ── Presupuesto total, no por intento ───────────────────────────────────
 * Tres intentos de 45 s son 135 s de espera para el usuario. Acá hay un
 * presupuesto TOTAL: cada intento recibe solo lo que queda.
 */

const MODELO_GEMINI = 'gemini-2.0-flash';
const MODELO_OPENAI = 'gpt-4o-mini';
// OpenRouter necesita un modelo explícito. Se puede cambiar sin tocar código.
const MODELO_OPENROUTER = 'google/gemini-2.0-flash-001';

const TIMEOUT_TOTAL_MS = 60000;

const clave = (nombre) => (process.env[nombre] || '').trim();

/** Proveedores en orden de preferencia. */
const PROVEEDORES = [
    { id: 'gemini', clave: 'GEMINI_API_KEY', modelo: () => MODELO_GEMINI, llamar: llamarGemini },
    { id: 'openai', clave: 'OPENAI_API_KEY', modelo: () => MODELO_OPENAI, llamar: llamarOpenAI },
    {
        id: 'openrouter',
        clave: 'OPENROUTER_API_KEY',
        modelo: () => (process.env.OPENROUTER_MODEL || '').trim() || MODELO_OPENROUTER,
        llamar: llamarOpenRouter,
    },
];

/** Qué proveedores tienen clave, en orden. */
export function proveedoresDisponibles() {
    return PROVEEDORES.filter(p => clave(p.clave)).map(p => p.id);
}

export function proveedorDisponible() {
    return proveedoresDisponibles().length > 0;
}

/** El primero de la cascada. Sirve para mostrarlo en el panel. */
export function proveedorElegido() {
    return proveedoresDisponibles()[0] || null;
}

/** Modelos configurados, para diagnóstico. */
export function modelosConfigurados() {
    return PROVEEDORES
        .filter(p => clave(p.clave))
        .map(p => ({ proveedor: p.id, modelo: p.modelo() }));
}

// ── Proveedores ─────────────────────────────────────────────────────────

async function llamarGemini(prompt, { json, signal }) {
    const key = clave('GEMINI_API_KEY');
    const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODELO_GEMINI}:generateContent?key=${key}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal,
            body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                ...(json ? { generationConfig: { responseMimeType: 'application/json' } } : {}),
            }),
        },
    );

    if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 160)}`);
    const data = await res.json();
    const texto = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!texto) throw new Error('Gemini devolvió una respuesta vacía');
    return texto;
}

async function llamarOpenAI(prompt, { json, signal }) {
    const key = clave('OPENAI_API_KEY');
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        signal,
        body: JSON.stringify({
            model: MODELO_OPENAI,
            messages: [{ role: 'user', content: prompt }],
            ...(json ? { response_format: { type: 'json_object' } } : {}),
        }),
    });

    if (!res.ok) throw new Error(`OpenAI ${res.status}: ${(await res.text()).slice(0, 160)}`);
    const data = await res.json();
    const texto = data?.choices?.[0]?.message?.content;
    if (!texto) throw new Error('OpenAI devolvió una respuesta vacía');
    return texto;
}

/**
 * OpenRouter: API compatible con la de OpenAI, pero con un catálogo enorme de
 * modelos de varios proveedores. Sirve de último respaldo porque con una sola
 * clave cubre a los demás.
 */
async function llamarOpenRouter(prompt, { json, signal }) {
    const key = clave('OPENROUTER_API_KEY');
    const modelo = (process.env.OPENROUTER_MODEL || '').trim() || MODELO_OPENROUTER;

    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`,
            // OpenRouter los usa para identificar la app; son opcionales.
            'HTTP-Referer': (process.env.PUBLIC_BASE_URL || 'https://sitepuentesglobales.onrender.com').trim(),
            'X-Title': 'Puentes Globales',
        },
        signal,
        body: JSON.stringify({
            model: modelo,
            messages: [{ role: 'user', content: prompt }],
            ...(json ? { response_format: { type: 'json_object' } } : {}),
        }),
    });

    if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${(await res.text()).slice(0, 160)}`);
    const data = await res.json();

    // OpenRouter puede devolver un error con status 200 en el cuerpo.
    if (data?.error) throw new Error(`OpenRouter: ${String(data.error.message || data.error).slice(0, 160)}`);

    const texto = data?.choices?.[0]?.message?.content;
    if (!texto) throw new Error('OpenRouter devolvió una respuesta vacía');
    return texto;
}

// ── La cascada ──────────────────────────────────────────────────────────

/**
 * Llama al modelo probando los proveedores en orden.
 *
 * Devuelve { texto, proveedor }. Tira solo si NINGUNO respondió, y el error
 * incluye qué dijo cada uno: sin eso, diagnosticar una caída es adivinar.
 */
export async function llamarLLMConDetalle(prompt, { json = false, timeoutTotalMs = TIMEOUT_TOTAL_MS, solo = null } = {}) {
    const disponibles = PROVEEDORES.filter(p => clave(p.clave) && (!solo || p.id === solo));

    if (!disponibles.length) {
        throw new Error('No hay proveedor de IA configurado (falta GEMINI_API_KEY, OPENAI_API_KEY u OPENROUTER_API_KEY).');
    }

    const limite = Date.now() + timeoutTotalMs;
    const fallos = [];

    for (const proveedor of disponibles) {
        const restante = limite - Date.now();
        if (restante <= 1000) {
            fallos.push(`${proveedor.id}: sin tiempo restante`);
            continue;
        }

        try {
            const texto = await proveedor.llamar(prompt, {
                json,
                signal: AbortSignal.timeout(restante),
            });
            return { texto, proveedor: proveedor.id };
        } catch (err) {
            const motivo = (err.name === 'TimeoutError' || /aborted/i.test(err.message || ''))
                ? `no respondió en ${Math.round(restante / 1000)} s`
                : err.message;
            fallos.push(`${proveedor.id}: ${motivo}`);
            console.warn(`[llm] ${proveedor.id} falló, se prueba el siguiente — ${motivo}`);
        }
    }

    throw new Error(`Ningún proveedor de IA respondió. ${fallos.join(' | ')}`);
}

/** Igual que arriba, pero devuelve solo el texto. Es lo que usa el resto del código. */
export async function llamarLLM(prompt, opciones = {}) {
    const { texto } = await llamarLLMConDetalle(prompt, opciones);
    return texto;
}
