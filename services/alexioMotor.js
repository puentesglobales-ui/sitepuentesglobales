/**
 * Cliente de la "API motor" de Alex IO (proyecto aparte). Alex IO genera las respuestas
 * de la IA y la evaluación; Puentes Globales maneja alumnos, progreso, accesos y pagos.
 * La llamada es de servidor a servidor: el navegador nunca habla con Alex IO.
 *
 * Variables:
 *   ALEXIO_ENGINE_URL     URL base (p. ej. https://…onrender.com); /api/engine se agrega solo
 *   ALEXIO_ENGINE_KEY     clave de API activa; ALEXIO_ENGINE_KEY_2 = la nueva durante una rotación
 *   ALEXIO_REF_SECRET     secreto propio para el student_ref seudónimo (nunca se manda el email)
 *   ALEXIO_PRODUCTOS      productos habilitados, separados por coma: "simulador,idiomas".
 *                         Sin la variable, los dos se muestran como "Próximamente".
 *   ALEXIO_VOZ            "1" cuando Alex IO tenga el turno hablado y el abogado apruebe el uso.
 *   ALEXIO_CONTEXTO       "1" cuando Alex IO acepte el contexto ampliado (docs/PEDIDO-ALEXIO.md):
 *                         idioma, país, dificultad y resumen del CV en el simulador, y la lección
 *                         de inicio en idiomas. Sin ella se manda solo lo que acepta hoy.
 */
import crypto from 'node:crypto';

// Productos de Puentes Globales que entrega Alex IO, y su nombre en la API motor.
export const PRODUCTO_MOTOR = { simulador: 'coach', idiomas: 'tutor' };
export const TIMEOUT_MS = 30000; // Alex IO corta cada turno a los 25 s

const env = k => (process.env[k] || '').trim();

export function motorConfigurado() {
  return Boolean(env('ALEXIO_ENGINE_URL') && env('ALEXIO_ENGINE_KEY') && env('ALEXIO_REF_SECRET'));
}

// ¿Se puede vender y usar este producto? Los de Alex IO solo si el motor está configurado
// y el producto figura en ALEXIO_PRODUCTOS. El resto del catálogo no depende de esto.
export function productoDisponible(codigo) {
  if (!PRODUCTO_MOTOR[codigo]) return true;
  const habilitados = env('ALEXIO_PRODUCTOS').split(',').map(s => s.trim()).filter(Boolean);
  return motorConfigurado() && habilitados.includes(codigo);
}

export const contextoAmpliado = () => env('ALEXIO_CONTEXTO') === '1';

export const esProductoAlexio = codigo => Boolean(PRODUCTO_MOTOR[codigo]);

// Identificador estable y seudónimo: Alex IO nunca recibe el id real, el email ni el nombre.
export function studentRef(userId) {
  return crypto.createHmac('sha256', env('ALEXIO_REF_SECRET')).update(String(userId)).digest('hex');
}

export class ErrorMotor extends Error {
  constructor(status, code, mensaje) { super(mensaje); this.status = status; this.code = code; }
}

// Mensajes para la persona según el error de Alex IO.
const MENSAJES = {
  SESSION_NOT_FOUND: 'La sesión venció. Empezá una nueva.',
  SESSION_EXPIRED: 'La sesión venció (duran 24 horas). Empezá una nueva.',
  SESSION_ENDED: 'Esta sesión ya terminó.',
  TEXT_TOO_LONG: 'El mensaje es demasiado largo (máximo 2000 caracteres).',
  INVALID_TEXT: 'Escribí tu respuesta.',
  INVALID_CONTEXT: 'Faltan datos para empezar la sesión.',
  NO_CONTENT_FOR_CONTEXT: 'Todavía no hay contenido cargado para esta opción. Probá con otra.',
  RATE_LIMITED: 'Hay mucha demanda en este momento. Probá de nuevo en unos segundos.',
  NO_AI_PROVIDER_AVAILABLE: 'El servicio de IA no está disponible en este momento. Probá de nuevo en unos minutos.',
  AUDIO_FORMAT_UNSUPPORTED: 'Tu navegador graba en un formato que no podemos usar. Probá con Chrome o Edge, o escribí la respuesta.',
  AUDIO_TOO_LONG: 'La grabación es demasiado larga. Probá con una respuesta de hasta 90 segundos.',
  NO_SPEECH: 'No escuchamos nada en la grabación. Probá de nuevo, más cerca del micrófono.',
  TURN_TIMEOUT: 'La respuesta tardó demasiado. Probá de nuevo.'
};

async function pedir(path, { method = 'GET', body, espera = TIMEOUT_MS } = {}, reintentar = false) {
  // Se acepta la URL con o sin /api/engine al final.
  const base = env('ALEXIO_ENGINE_URL').replace(/\/+$/, '').replace(/\/api\/engine(\/v1)?$/, '');
  const claves = [env('ALEXIO_ENGINE_KEY'), env('ALEXIO_ENGINE_KEY_2')].filter(Boolean);
  const intentos = reintentar ? 2 : 1;
  let ultimo;
  for (let i = 0; i < intentos; i++) {
    for (const [k, clave] of claves.entries()) {
      let res;
      try {
        res = await fetch(`${base}/api/engine${path}`, {
          method,
          headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(espera)
        });
      } catch (err) {
        ultimo = new ErrorMotor(503, 'RED', 'No pudimos conectar con el servicio de IA. Probá de nuevo en unos minutos.');
        break; // error de red: se reintenta (si corresponde) con la clave principal
      }
      // Durante una rotación, una clave ya revocada da 401: se prueba con la otra.
      if (res.status === 401 && k < claves.length - 1) continue;
      if (res.status === 204) return null;
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;
      const code = data.code || data.error?.code || (typeof data.error === 'string' ? data.error : null) || `HTTP_${res.status}`;
      ultimo = new ErrorMotor(res.status, code, MENSAJES[code] || 'El servicio de IA devolvió un error. Probá de nuevo en unos minutos.');
      if (res.status < 500 && res.status !== 429) throw ultimo; // errores del pedido: no se reintenta
      break;
    }
  }
  throw ultimo;
}

// contexto: lo que Alex IO acepta hoy. Simulador: { track, role }. Idiomas: { language }.
// Con ALEXIO_CONTEXTO=1 se agregan los campos de docs/PEDIDO-ALEXIO.md.
export function crearSesion({ producto, userId, orgRef, contexto }) {
  return pedir('/sessions', { method: 'POST', body: { product: PRODUCTO_MOTOR[producto], student_ref: studentRef(userId), org_ref: orgRef || null, context: contexto } });
}

// Con la misma idempotency_key Alex IO devuelve la misma respuesta: el reintento es seguro.
export function enviarTurno(sessionId, mensaje, idempotencyKey) {
  return pedir(`/sessions/${encodeURIComponent(sessionId)}/turns`, { method: 'POST', body: { text: mensaje, idempotency_key: idempotencyKey } }, true);
}

export const vozDisponible = () => motorConfigurado() && env('ALEXIO_VOZ') === '1';

/**
 * Turno hablado (contrato propuesto en docs/PEDIDO-ALEXIO.md):
 *   POST /sessions/{id}/voice-turns { audio_base64, mime, idempotency_key }
 *   → igual que /turns, más { transcript, reply_audio: { base64, mime }, metrics }
 */
export function enviarTurnoVoz(sessionId, { audio, tipo, idempotencyKey }) {
  return pedir(`/sessions/${encodeURIComponent(sessionId)}/voice-turns`, { method: 'POST', espera: 60000, body: { audio_base64: audio.toString('base64'), mime: tipo, idempotency_key: idempotencyKey } }, true);
}

// Solo métricas observables. Cualquier otro campo que llegue (emociones, seguridad, nervios) se
// descarta: el Reglamento europeo de IA prohíbe inferir emociones en trabajo y educación.
export function normalizarMetricas(m) {
  if (!m || typeof m !== 'object') return null;
  const n = (v, max) => (v !== null && v !== undefined && Number.isFinite(Number(v)) ? Math.max(0, Math.min(max, Math.round(Number(v)))) : null);
  return {
    palabras_por_minuto: n(m.words_per_minute, 400), pausas_largas: n(m.long_pauses, 100), muletillas: n(m.filler_words, 200),
    pronunciacion: (Array.isArray(m.pronunciation) ? m.pronunciation : []).slice(0, 30)
      .map(p => ({ palabra: String(p?.word || '').slice(0, 40), puntaje: n(p?.score, 100) })).filter(p => p.palabra && p.puntaje !== null)
  };
}

// Llamarlo dos veces devuelve la misma rúbrica (already_ended: true).
export function terminarSesion(sessionId) {
  return pedir(`/sessions/${encodeURIComponent(sessionId)}/end`, { method: 'POST', body: {} }, true);
}

// Qué hay cargado en Alex IO: tracks del simulador e idiomas del tutor. Se guarda 10 minutos.
let cacheCatalogo = null;
export async function catalogo() {
  if (cacheCatalogo && Date.now() - cacheCatalogo.at < 10 * 60 * 1000) return cacheCatalogo.valor;
  const valor = await pedir('/catalog', {}, true);
  cacheCatalogo = { at: Date.now(), valor };
  return valor;
}
export function limpiarCacheCatalogo() { cacheCatalogo = null; }

// Nombres de los criterios de la rúbrica de /end.
const CRITERIOS = {
  contenido_relevancia: 'Contenido y relevancia', estructura_star: 'Estructura (STAR)',
  comunicacion_claridad: 'Comunicación y claridad', manejo_objeciones: 'Manejo de preguntas difíciles',
  vocabulario: 'Vocabulario', gramatica: 'Gramática', fluidez_comunicacion: 'Fluidez', comprension: 'Comprensión'
};

// final_evaluation de Alex IO → { rubrica[], comentario_general, puntaje 0–100 }.
export function normalizarResultado(final = {}) {
  const rubrica = Object.entries(final || {})
    .filter(([, v]) => v && typeof v === 'object' && Number.isFinite(Number(v.score)))
    .map(([k, v]) => ({ criterio: CRITERIOS[k] || k.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()), puntaje: Math.max(0, Math.min(10, Number(v.score))), comentario: v.comment || '' }));
  const puntaje = rubrica.length ? Math.round(rubrica.reduce((a, c) => a + c.puntaje, 0) / rubrica.length * 10) : null;
  return { rubrica, comentario_general: typeof final?.overall_comment === 'string' ? final.overall_comment : '', puntaje };
}

// evaluacion_del_turno de Alex IO → formato que muestra la página.
export function normalizarEvaluacion(e) {
  if (!e) return null;
  const m = e.mistake || null;
  return {
    has_mistake: Boolean(m), mistake_type: m?.mistake_type || null, corrected_text: m?.corrected_text || null, explanation: m?.explanation || null,
    avanzo: Boolean(e.advanced), siguiente: e.next_item_title || null, nivel: e.next_level || null
  };
}

/**
 * Evaluador de elegibilidad para visas de trabajo (contrato propuesto por Puentes Globales
 * el 2026-10-07; se enciende con ALEXIO_EVALUADOR=1 cuando Alex IO lo tenga):
 *   POST /api/engine/evaluations { type: 'visa_eligibility', student_ref, org_ref, input }
 *   → { score 0–100, level: 'alta'|'media'|'en_desarrollo', summary,
 *       pathways: [{ name, country, fit: 'si'|'parcial'|'no', reason }], gaps: [], next_steps: [] }
 */
export const evaluadorDisponible = () => motorConfigurado() && env('ALEXIO_EVALUADOR') === '1';

export function evaluarVisa({ userId, orgRef, respuestas }) {
  return pedir('/evaluations', { method: 'POST', body: { type: 'visa_eligibility', student_ref: studentRef(userId), org_ref: orgRef || null, input: respuestas } });
}

const lista = v => (Array.isArray(v) ? v : []).map(x => String(x ?? '').slice(0, 400)).filter(Boolean).slice(0, 10);

// Respuesta de Alex IO → formato que guarda y muestra Puentes Globales.
export function normalizarEvaluacionVisa(r = {}) {
  const puntaje = Number.isFinite(Number(r.score)) ? Math.max(0, Math.min(100, Math.round(Number(r.score)))) : null;
  return {
    puntaje,
    nivel: ['alta', 'media', 'en_desarrollo'].includes(r.level) ? r.level : null,
    resumen: String(r.summary || '').slice(0, 1500),
    vias: (Array.isArray(r.pathways) ? r.pathways : []).slice(0, 8).map(v => ({
      nombre: String(v?.name || '').slice(0, 120), pais: String(v?.country || '').slice(0, 60),
      encaje: ['si', 'parcial', 'no'].includes(v?.fit) ? v.fit : 'parcial', motivo: String(v?.reason || '').slice(0, 600)
    })).filter(v => v.nombre),
    falta: lista(r.gaps),
    pasos: lista(r.next_steps)
  };
}

// Ojo: al 2026-10-04 Alex IO todavía no tiene este endpoint (se pidió para la Etapa 1).
// Mientras tanto, el borrado de cuenta lo anota en la auditoría como pendiente.
export function borrarAlumno(userId) {
  return pedir(`/students/${studentRef(userId)}`, { method: 'DELETE' }, true);
}
