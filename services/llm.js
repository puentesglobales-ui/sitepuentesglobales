/**
 * services/llm.js
 *
 * Cliente mínimo de LLM, sin SDK y agnóstico de proveedor.
 *
 * Sigue el mismo criterio que `talkmeEngine.js`: si hay `GEMINI_API_KEY` se usa
 * Gemini; si no, `OPENAI_API_KEY`. Así el proyecto funciona con la clave que ya
 * esté cargada en Render y no obliga a elegir proveedor para empezar.
 *
 * ── Lo que agrega sobre talkmeEngine ────────────────────────────────────
 * 1. Modo JSON. Para el CV adaptado la salida tiene que ser JSON parseable, y
 *    los dos proveedores lo soportan de forma nativa (`responseMimeType` en
 *    Gemini, `response_format` en OpenAI). Pedirlo en el prompt y esperar que
 *    lo respete es una lotería.
 * 2. Timeout propio: una llamada colgada no puede dejar al usuario esperando
 *    para siempre.
 * 3. Error explícito en vez de texto de respaldo: el CV adaptado **no** puede
 *    inventar un CV cuando el modelo no responde.
 */

const TIMEOUT_MS = 45000;
const MODELO_GEMINI = 'gemini-2.0-flash';
const MODELO_OPENAI = 'gpt-4o-mini';

export function proveedorDisponible() {
    return Boolean((process.env.GEMINI_API_KEY || '').trim() || (process.env.OPENAI_API_KEY || '').trim());
}

/** Qué proveedor se va a usar. Útil para mostrarlo en el panel. */
export function proveedorElegido() {
    if ((process.env.GEMINI_API_KEY || '').trim()) return 'gemini';
    if ((process.env.OPENAI_API_KEY || '').trim()) return 'openai';
    return null;
}

async function llamarGemini(prompt, { json, signal }) {
    const key = process.env.GEMINI_API_KEY.trim();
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

    if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    const texto = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!texto) throw new Error('Gemini devolvió una respuesta vacía');
    return texto;
}

async function llamarOpenAI(prompt, { json, signal }) {
    const key = process.env.OPENAI_API_KEY.trim();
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

    if (!res.ok) throw new Error(`OpenAI ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json();
    const texto = data?.choices?.[0]?.message?.content;
    if (!texto) throw new Error('OpenAI devolvió una respuesta vacía');
    return texto;
}

/**
 * Llama al modelo. Devuelve el texto. Tira si no hay proveedor o si falla:
 * el que llama decide qué hacer con el error.
 */
export async function llamarLLM(prompt, { json = false, timeoutMs = TIMEOUT_MS } = {}) {
    const proveedor = proveedorElegido();
    if (!proveedor) {
        throw new Error('No hay proveedor de IA configurado (falta GEMINI_API_KEY o OPENAI_API_KEY).');
    }

    const signal = AbortSignal.timeout(timeoutMs);

    try {
        return proveedor === 'gemini'
            ? await llamarGemini(prompt, { json, signal })
            : await llamarOpenAI(prompt, { json, signal });
    } catch (err) {
        if (err.name === 'TimeoutError' || /aborted/i.test(err.message)) {
            throw new Error(`El modelo no respondió en ${Math.round(timeoutMs / 1000)} s.`);
        }
        throw err;
    }
}
