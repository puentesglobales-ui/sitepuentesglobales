/**
 * services/cvAts.js
 *
 * Verificación de que un CV lo puede leer un sistema de selección (ATS).
 *
 * ── Por qué esto y no "puntuá mi CV" ────────────────────────────────────
 * Un ATS no "entiende" el CV: extrae texto y busca datos. Los problemas que
 * hacen que descarte un CV son aburridos y mecánicos: no encuentra el email,
 * no reconoce la sección de experiencia, el título no coincide con lo que pide
 * la oferta, o el archivo devuelve texto vacío al convertirse.
 *
 * Todo lo de acá es determinista y se testea sin IA. **Un LLM no debe puntuar
 * legibilidad**: eso se mide.
 *
 * Las comprobaciones sobre el PDF en sí (que el texto se extraiga del archivo)
 * necesitan la librería de PDF; esto trabaja sobre el texto ya extraído.
 */

const SECCIONES = {
    experiencia: ['experiencia', 'experiencia laboral', 'trayectoria', 'berufserfahrung', 'experience', 'work experience'],
    formacion: ['formación', 'educación', 'estudios', 'ausbildung', 'education', 'formacion academica'],
    idiomas: ['idiomas', 'lenguas', 'sprachen', 'languages'],
    contacto: ['email', 'e-mail', 'correo', 'teléfono', 'telefono', 'telefon', 'phone', 'contacto'],
};

const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]{2,}/;
const TEL_RE = /(\+?\d[\d\s().-]{7,}\d)/;
// Emojis y símbolos decorativos: muchos parsers los descartan o los convierten
// en basura, y algunos cortan la línea donde aparecen.
const DECORATIVO_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/gu;

const normalizar = s => String(s ?? '')
    .normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase();

/** ¿Aparece alguna variante de la sección? */
function tieneSeccion(texto, variantes) {
    const t = normalizar(texto);
    return variantes.some(v => t.includes(normalizar(v)));
}

/**
 * Verifica el texto del CV contra una oferta.
 * Devuelve { puntaje, ok, problemas, faltantes, presentes }.
 *
 * `palabrasClave`: términos que pide la oferta (puesto, herramientas, idioma).
 */
export function verificarATS({ texto, palabrasClave = [] } = {}) {
    const t = String(texto ?? '');
    const problemas = [];
    let puntaje = 100;

    // ── 1. Tiene que haber texto ────────────────────────────────────────
    if (t.trim().length < 200) {
        problemas.push({ grave: true, codigo: 'muy_corto', detalle: 'El texto es demasiado corto: un ATS no va a encontrar nada.' });
        return { puntaje: 0, ok: false, problemas, faltantes: palabrasClave, presentes: [] };
    }

    // ── 2. Contacto ─────────────────────────────────────────────────────
    const hayEmail = EMAIL_RE.test(t);
    const hayTel = TEL_RE.test(t);
    if (!hayEmail) {
        problemas.push({ grave: true, codigo: 'sin_email', detalle: 'No hay un email reconocible. Muchos ATS descartan el CV sin él.' });
        puntaje -= 25;
    }
    if (!hayTel) {
        problemas.push({ grave: false, codigo: 'sin_telefono', detalle: 'No se detectó un teléfono.' });
        puntaje -= 8;
    }

    // ── 3. Secciones ────────────────────────────────────────────────────
    const secciones = {};
    for (const [nombre, variantes] of Object.entries(SECCIONES)) {
        if (nombre === 'contacto') continue; // ya cubierto por email/teléfono
        secciones[nombre] = tieneSeccion(t, variantes);
    }
    for (const [nombre, presente] of Object.entries(secciones)) {
        if (!presente) {
            problemas.push({
                grave: nombre === 'experiencia',
                codigo: `sin_${nombre}`,
                detalle: `No se reconoce una sección de ${nombre}.`,
            });
            puntaje -= nombre === 'experiencia' ? 20 : 8;
        }
    }

    // ── 4. Palabras clave de la oferta ──────────────────────────────────
    const tn = normalizar(t);
    const presentes = [];
    const faltantes = [];
    for (const kw of palabrasClave) {
        const k = String(kw ?? '').trim();
        if (!k) continue;
        if (tn.includes(normalizar(k))) presentes.push(k);
        else faltantes.push(k);
    }

    if (palabrasClave.length) {
        const cobertura = presentes.length / palabrasClave.filter(k => String(k ?? '').trim()).length;
        // Falta de coincidencia con la oferta: el filtro más común.
        if (cobertura < 0.5) {
            problemas.push({
                grave: false,
                codigo: 'pocas_palabras_clave',
                detalle: `Solo ${presentes.length} de ${palabrasClave.length} términos de la oferta aparecen en el CV.`,
            });
            puntaje -= 15;
        }
    }

    // ── 5. Basura que rompe parsers ─────────────────────────────────────
    const emojis = t.match(DECORATIVO_RE);
    if (emojis) {
        problemas.push({
            grave: false,
            codigo: 'simbolos_decorativos',
            detalle: `Hay ${emojis.length} emojis o símbolos decorativos: algunos ATS los convierten en basura.`,
        });
        puntaje -= 5;
    }

    const lineas = t.split(/\r?\n/);
    const lineaRaraLarga = lineas.find(l => l.length > 400);
    if (lineaRaraLarga) {
        problemas.push({
            grave: false,
            codigo: 'linea_muy_larga',
            detalle: 'Hay una línea de más de 400 caracteres: suele ser un párrafo sin estructura.',
        });
        puntaje -= 5;
    }

    // ── 6. Fechas ───────────────────────────────────────────────────────
    const anios = [...t.matchAll(/\b(19|20)\d{2}\b/g)].length;
    if (anios < 2) {
        problemas.push({ grave: false, codigo: 'sin_fechas', detalle: 'Casi no hay años: la trayectoria queda sin fechas para el filtro.' });
        puntaje -= 10;
    }

    puntaje = Math.max(0, Math.min(100, Math.round(puntaje)));
    const graves = problemas.filter(p => p.grave).length;

    return {
        puntaje,
        // Aprobado no es "100": es "no hay problemas graves y supera 60".
        ok: graves === 0 && puntaje >= 60,
        problemas,
        presentes,
        faltantes,
    };
}

/**
 * Términos de la oferta que conviene chequear en el CV.
 * No usa IA: toma las palabras significativas del título y la descripción.
 */
export function palabrasClaveDeOferta(oferta = {}, max = 12) {
    const base = `${oferta.titulo || ''} ${oferta.descripcion || ''}`;
    const palabras = normalizar(base)
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter(p => p.length >= 4);

    const vacias = new Set([
        'para', 'como', 'este', 'esta', 'con', 'por', 'los', 'las', 'del', 'una', 'unos',
        'que', 'sus', 'mas', 'muy', 'the', 'and', 'with', 'for', 'you', 'our', 'will',
        'und', 'der', 'die', 'das', 'mit', 'wir', 'sie', 'ist', 'bei', 'ein', 'eine',
        'desde', 'hasta', 'sobre', 'entre', 'cuando', 'donde', 'todos', 'todas',
    ]);

    const cuenta = new Map();
    for (const p of palabras) {
        if (vacias.has(p)) continue;
        cuenta.set(p, (cuenta.get(p) || 0) + 1);
    }

    return [...cuenta.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, max)
        .map(([p]) => p);
}
