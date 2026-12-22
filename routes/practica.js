import express, { Router } from 'express';
import { requireUser, evaluarUso, registrarUso } from '../services/usage.js';
import { adminDisponible, seleccionar, insertar, actualizar } from '../services/supabaseAdmin.js';
import { resolverOrg } from '../services/marcaBlanca.js';
import { sinContacto } from '../services/textoSeguro.js';
import { esAdmin } from '../controllers/adminController.js';
import {
  PRODUCTO_MOTOR, productoDisponible, motorConfigurado, contextoAmpliado, crearSesion, enviarTurno, enviarTurnoVoz, vozDisponible, normalizarMetricas, terminarSesion, catalogo,
  normalizarResultado, normalizarEvaluacion, ErrorMotor
} from '../services/alexioMotor.js';

// Práctica con IA: simulador de entrevistas e idiomas. La IA es de Alex IO (API motor);
// aquí se controla el acceso, se guarda la conversación y el resultado.
const router = Router();

const HERRAMIENTA = { simulador: 'entrevista', idiomas: 'idiomas' };
const MAX_MENSAJE = 2000;
// Tope de turnos por sesión: Alex IO cobra por sesión y no limita los turnos.
export const MAX_TURNOS = 40;

const texto = (v, max) => String(v ?? '').trim().slice(0, max);

// Los administradores pueden probar con el motor conectado aunque la venta siga cerrada
// (sin ALEXIO_PRODUCTOS), y sin gastar usos gratis.
const modoPrueba = (req, producto) => !productoDisponible(producto) && motorConfigurado() && esAdmin(req.user);
const puedeUsar = (req, producto) => productoDisponible(producto) || modoPrueba(req, producto);

function validarProducto(req, res, next) {
  if (!PRODUCTO_MOTOR[req.params.producto]) return res.status(404).json({ success: false, error: 'Producto desconocido.' });
  if (!adminDisponible()) return res.status(503).json({ success: false, error: 'Falta configurar SUPABASE_SECRET_KEY en el servidor.' });
  next();
}

async function perfilDe(userId) {
  try {
    return (await seleccionar('pg_perfiles', `select=puesto,paises,resumen&user_id=eq.${userId}`))[0] || null;
  } catch { return null; } // sin creador de CV todavía: se pide todo en el formulario
}

// Opciones que hay cargadas en Alex IO para este producto (tracks o idiomas).
async function opcionesDe(producto) {
  const c = await catalogo();
  if (producto === 'simulador') return (c.coach || []).map(t => ({ track: t.track, rondas: t.rounds }));
  return (c.tutor || []).map(t => ({
    idioma: t.language, lecciones: t.lessons, niveles: t.cefr_levels || [],
    // Con el contexto ampliado el catálogo trae la lista: permite empezar en el nivel de la persona.
    lista: (Array.isArray(t.items) ? t.items : []).map(i => ({ numero: Number(i.index), titulo: String(i.title || ''), nivel: String(i.level || '') })).filter(i => i.numero >= 1)
  }));
}

const IDIOMAS_ENTREVISTA = ['es', 'en', 'de', 'fr', 'it', 'nl', 'pl', 'pt'];
const DIFICULTADES = ['easy', 'medium', 'hard'];

// El resumen del CV es texto libre: antes de mandarlo se sacan nombre, emails, teléfonos y enlaces.
export function resumenSinContacto(resumen, nombre = '') {
  // Primero contacto y después el nombre: al revés, un email como ana@… quedaría a medias.
  let t = sinContacto(resumen);
  for (const parte of String(nombre).split(/\s+/).filter(p => p.length > 2)) {
    t = t.replace(new RegExp(`(?<![\\p{L}])${parte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'giu'), '');
  }
  return t.replace(/\s+/g, ' ').trim().slice(0, 1200);
}

/**
 * Avance en idiomas: la lección más alta a la que llegó la persona en cada idioma. Sale de
 * sus propias sesiones (contexto.leccion se actualiza en cada avance), así que no hace falta
 * otra tabla. completo = pasó la última lección.
 */
export function progresoDe(sesiones, opciones) {
  const progreso = {};
  for (const o of opciones || []) {
    const total = Number(o.lecciones) || 0;
    const llego = Math.max(0, ...sesiones.filter(s => s.contexto?.idioma_objetivo === o.idioma).map(s => Number(s.contexto.leccion) || 1));
    if (llego) progreso[o.idioma] = { leccion: Math.min(llego, total || llego), total, completo: total > 0 && llego > total };
  }
  return progreso;
}

function sesionesDeIdiomas(userId) {
  return seleccionar('pg_sesiones_ia', `select=contexto&user_id=eq.${userId}&producto=eq.idiomas&order=created_at.desc&limit=200`);
}

/**
 * Arma dos contextos: el que se guarda en Puentes Globales (para el historial) y el que se
 * manda a Alex IO, con solo lo que su API acepta hoy. Nunca lleva email, nombre ni contacto.
 */
export function armarContexto(producto, body = {}, perfil = null, opciones = [], { progreso = {}, nombre = '' } = {}) {
  const ampliado = contextoAmpliado();
  if (producto === 'simulador') {
    const puesto = texto(body.puesto || perfil?.puesto, 120);
    if (puesto.length < 2) return { error: 'Indicá el puesto al que te postulás.' };
    const track = opciones.find(o => o.track === body.track)?.track || opciones[0]?.track;
    if (!track) return { error: 'Todavía no hay entrevistas cargadas. Probá más tarde.', code: 'sin_contenido' };
    const contexto = { puesto, pais_destino: texto(body.pais_destino, 60) || null, track };
    const motor = { track, role: puesto };
    if (ampliado) {
      contexto.idioma_entrevista = IDIOMAS_ENTREVISTA.includes(body.idioma_entrevista) ? body.idioma_entrevista : 'es';
      contexto.dificultad = DIFICULTADES.includes(body.dificultad) ? body.dificultad : 'medium';
      Object.assign(motor, { interview_language: contexto.idioma_entrevista, difficulty: contexto.dificultad });
      if (contexto.pais_destino) motor.country = contexto.pais_destino;
      // Solo si la persona marcó la casilla.
      const cv = body.usar_cv === true ? resumenSinContacto(perfil?.resumen, nombre) : '';
      if (cv) motor.cv_summary = cv;
    }
    return { contexto, motor };
  }
  const opcion = opciones.find(o => o.idioma === body.idioma_objetivo);
  if (!opcion) return { error: 'Elegí uno de los idiomas disponibles.' };
  if (!ampliado) return { contexto: { idioma_objetivo: opcion.idioma, leccion: 1 }, motor: { language: opcion.idioma } };
  // Lección elegida: la primera del nivel pedido, desde cero o donde quedó.
  const previo = progreso[opcion.idioma];
  const delNivel = (opcion.lista || []).filter(i => i.nivel === body.nivel).map(i => i.numero);
  const leccion = delNivel.length ? Math.min(...delNivel) : body.desde_cero === true || !previo || previo.completo ? 1 : previo.leccion;
  return { contexto: { idioma_objetivo: opcion.idioma, leccion }, motor: { language: opcion.idioma, start_lesson: leccion } };
}

const publica = s => s && ({
  id: s.id, producto: s.producto, estado: s.estado, contexto: s.contexto, turnos: s.turnos, max_turnos: MAX_TURNOS,
  mensajes: (s.mensajes || []).map(({ clave, ...m }) => m), resultado: s.resultado, puntaje: s.puntaje,
  created_at: s.created_at, terminada_at: s.terminada_at
});

// Análisis de voz: permiso propio, aparte de los demás, que se puede retirar cuando quiera.
async function permisoVoz(userId) {
  const [p] = await seleccionar('pg_consentimientos', `select=aceptado&user_id=eq.${userId}&tipo=eq.voz&order=created_at.desc&limit=1`);
  return Boolean(p?.aceptado);
}

// Promedios y totales de la sesión, para el resultado final.
export function resumenVoz(mensajes = []) {
  const m = mensajes.map(x => x.metricas).filter(Boolean);
  if (!m.length) return null;
  const ritmos = m.map(x => x.palabras_por_minuto).filter(n => n !== null);
  const suma = k => m.reduce((a, x) => a + (x[k] || 0), 0);
  const peores = new Map();
  for (const p of m.flatMap(x => x.pronunciacion || [])) if (p.puntaje < 70 && !(peores.get(p.palabra) <= p.puntaje)) peores.set(p.palabra, p.puntaje);
  return {
    respuestas: m.length, palabras_por_minuto: ritmos.length ? Math.round(ritmos.reduce((a, b) => a + b, 0) / ritmos.length) : null,
    pausas_largas: suma('pausas_largas'), muletillas: suma('muletillas'),
    a_practicar: [...peores].sort((a, b) => a[1] - b[1]).slice(0, 8).map(([palabra]) => palabra)
  };
}

async function sesionDe(req) {
  const [s] = await seleccionar('pg_sesiones_ia', `select=*&id=eq.${encodeURIComponent(req.params.id)}&user_id=eq.${req.user.id}&producto=eq.${req.params.producto}`);
  return s || null;
}

function errorMotor(res, err, sesion) {
  if (err instanceof ErrorMotor) {
    if (['SESSION_NOT_FOUND', 'SESSION_EXPIRED'].includes(err.code) && sesion) {
      actualizar('pg_sesiones_ia', `id=eq.${sesion.id}`, { estado: 'vencida', updated_at: new Date().toISOString() }).catch(() => {});
      return res.status(410).json({ success: false, code: 'vencida', error: err.message });
    }
    if (err.code === 'SESSION_ENDED') return res.status(409).json({ success: false, code: 'terminada', error: 'Esta sesión ya terminó. Mirá tu resultado.' });
    return res.status(err.status >= 500 ? 503 : err.status === 429 ? 429 : 409).json({ success: false, code: err.code, error: err.message });
  }
  console.error('practica:', err.message);
  return res.status(500).json({ success: false, error: 'Algo falló. Probá de nuevo en unos minutos.' });
}

// Estado: si el producto está disponible, las opciones cargadas, la sesión en curso, el historial
// y datos del CV para precargar.
router.get('/:producto', requireUser, validarProducto, async (req, res) => {
  try {
    const { producto } = req.params;
    const disponible = puedeUsar(req, producto);
    let errorOpciones = null;
    const [sesiones, perfil, opciones] = await Promise.all([
      seleccionar('pg_sesiones_ia', `select=*&user_id=eq.${req.user.id}&producto=eq.${producto}&order=created_at.desc&limit=20`),
      producto === 'simulador' ? perfilDe(req.user.id) : null,
      disponible ? opcionesDe(producto).catch(err => {
        // Solo el código (UNAUTHORIZED, RED, HTTP_404…): sirve para diagnosticar sin exponer nada.
        errorOpciones = err.code || 'DESCONOCIDO';
        console.error('practica: no se pudo leer el catálogo de Alex IO:', err.code, err.status, err.message);
        return null;
      }) : null
    ]);
    const activa = sesiones.find(s => s.estado === 'activa');
    const progreso = producto === 'idiomas' && opciones ? progresoDe(await sesionesDeIdiomas(req.user.id), opciones) : null;
    res.json({
      success: true, disponible, modo_prueba: modoPrueba(req, producto), opciones, error_opciones: errorOpciones,
      ampliado: contextoAmpliado(), progreso, voz: vozDisponible(),
      activa: publica(activa) || null,
      historial: sesiones.filter(s => s.estado === 'terminada').map(s => ({ id: s.id, created_at: s.created_at, puntaje: s.puntaje, contexto: s.contexto, resultado: s.resultado })),
      sugerido: perfil ? { puesto: perfil.puesto, paises: perfil.paises || [], tiene_resumen: Boolean(perfil.resumen) } : null
    });
  } catch (err) { errorMotor(res, err); }
});

router.post('/:producto/sesiones', requireUser, validarProducto, async (req, res) => {
  const { producto } = req.params;
  if (!puedeUsar(req, producto)) return res.status(409).json({ success: false, code: 'proximamente', error: 'Esta herramienta todavía no está disponible.' });
  try {
    const [perfil, opciones] = await Promise.all([producto === 'simulador' ? perfilDe(req.user.id) : null, opcionesDe(producto)]);
    const { contexto, motor: contextoMotor, error, code } = armarContexto(producto, req.body || {}, perfil, opciones, {
      progreso: producto === 'idiomas' && contextoAmpliado() ? progresoDe(await sesionesDeIdiomas(req.user.id), opciones) : {},
      nombre: req.user.user_metadata?.full_name || req.user.user_metadata?.name || ''
    });
    if (error) return res.status(code ? 409 : 400).json({ success: false, code, error });

    const herramienta = HERRAMIENTA[producto];
    const prueba = modoPrueba(req, producto);
    const decision = prueba ? { allowed: true } : await evaluarUso(req.user, req.token, herramienta);
    if (!decision.allowed) return res.status(403).json({ success: false, code: 'limite', error: decision.message, upgradeUrl: 'planes-saas.html' });

    // Una sesión en curso por producto: la anterior se da por abandonada (Alex IO la borra al vencer).
    await actualizar('pg_sesiones_ia', `user_id=eq.${req.user.id}&producto=eq.${producto}&estado=eq.activa`, { estado: 'vencida', updated_at: new Date().toISOString() });

    const org = await resolverOrg(req).catch(() => null);
    const motor = await crearSesion({ producto, userId: req.user.id, orgRef: org?.slug || null, contexto: contextoMotor });
    const ahora = new Date().toISOString();
    const [sesion] = await insertar('pg_sesiones_ia', [{
      user_id: req.user.id, producto, org_id: org?.id || null, session_id: motor.session_id, contexto, estado: 'activa', turnos: 0,
      mensajes: motor.mensaje_inicial ? [{ rol: 'ia', texto: motor.mensaje_inicial, at: ahora }] : []
    }], { devolver: true });
    // El uso gratis se descuenta recién cuando la sesión existe.
    if (!prueba) await registrarUso(req.user, req.token, herramienta).catch(e => console.error('practica: no se registró el uso:', e.message));
    res.status(201).json({ success: true, sesion: publica(sesion) });
  } catch (err) { errorMotor(res, err); }
});

// Turno escrito o hablado. `responder(sesion, idempotencia)` llama a Alex IO y devuelve
// { t: respuesta de la API, dicho: lo que dijo la persona, metricas?, audio? }.
async function procesarTurno(req, res, clave, responder) {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(clave)) return res.status(400).json({ success: false, error: 'Falta la clave del mensaje.' });
  let sesion;
  try {
    sesion = await sesionDe(req);
    if (!sesion) return res.status(404).json({ success: false, error: 'Sesión no encontrada.' });
    const mensajes = sesion.mensajes || [];
    // Reintento del mismo mensaje (por un corte de red): se devuelve lo ya guardado.
    const i = mensajes.findIndex(m => m.rol === 'usuario' && m.clave === clave);
    if (i >= 0 && mensajes[i + 1]) {
      const r = mensajes[i + 1];
      return res.json({ success: true, dicho: mensajes[i].texto, metricas: mensajes[i].metricas || null, respuesta: r.texto, evaluacion: r.evaluacion || null, terminada: Boolean(r.terminada) });
    }
    if (sesion.estado !== 'activa') return res.status(409).json({ success: false, code: sesion.estado, error: 'Esta sesión ya terminó.' });
    if ((sesion.turnos || 0) >= MAX_TURNOS) return res.status(409).json({ success: false, code: 'tope', error: 'Llegaste al máximo de respuestas de esta sesión. Terminala para ver tu resultado.' });

    const { t, dicho, metricas = null, audio = null } = await responder(sesion, `${sesion.id}:${clave}`);
    const ahora = new Date().toISOString();
    const turnos = (sesion.turnos || 0) + 1;
    const nuevos = [
      { rol: 'usuario', texto: dicho, clave, at: ahora, ...(metricas ? { metricas } : {}) },
      { rol: 'ia', texto: String(t.reply || ''), evaluacion: normalizarEvaluacion(t.evaluacion_del_turno), terminada: turnos >= MAX_TURNOS, at: ahora }
    ];
    const cambios = { mensajes: [...mensajes, ...nuevos], turnos, updated_at: ahora };
    // Idiomas: cada avance suma una lección, para seguir desde ahí en la próxima sesión.
    if (sesion.producto === 'idiomas' && nuevos[1].evaluacion?.avanzo) cambios.contexto = { ...sesion.contexto, leccion: (Number(sesion.contexto?.leccion) || 1) + 1 };
    await actualizar('pg_sesiones_ia', `id=eq.${sesion.id}`, cambios);
    res.json({ success: true, dicho, metricas, audio, respuesta: nuevos[1].texto, evaluacion: nuevos[1].evaluacion, terminada: nuevos[1].terminada });
  } catch (err) { errorMotor(res, err, sesion); }
}

router.post('/:producto/sesiones/:id/turnos', requireUser, validarProducto, async (req, res) => {
  const mensaje = texto(req.body?.mensaje, MAX_MENSAJE + 1);
  if (!mensaje) return res.status(400).json({ success: false, error: 'Escribí tu respuesta.' });
  if (mensaje.length > MAX_MENSAJE) return res.status(400).json({ success: false, error: `Máximo ${MAX_MENSAJE} caracteres.` });
  await procesarTurno(req, res, String(req.body?.clave || ''), async (s, idempotencia) => ({ t: await enviarTurno(s.session_id, mensaje, idempotencia), dicho: mensaje }));
});

// Turno hablado: el audio llega como cuerpo binario, se reenvía a Alex IO y no se guarda.
const MAX_AUDIO = 3 * 1024 * 1024; // 90 segundos en webm/opus ocupan mucho menos
router.post('/:producto/sesiones/:id/turnos-voz', requireUser, validarProducto, express.raw({ type: 'audio/*', limit: MAX_AUDIO }), async (req, res) => {
  if (!vozDisponible()) return res.status(409).json({ success: false, code: 'proximamente', error: 'La práctica con voz todavía no está disponible.' });
  if (!Buffer.isBuffer(req.body) || req.body.length < 1000) return res.status(400).json({ success: false, error: 'No recibimos audio. Probá grabar de nuevo.' });
  try {
    if (!(await permisoVoz(req.user.id))) return res.status(403).json({ success: false, code: 'permiso_voz', error: 'Falta tu permiso para analizar la voz.' });
  } catch (err) { return errorMotor(res, err); }
  await procesarTurno(req, res, String(req.get('x-clave') || ''), async (s, idempotencia) => {
    const t = await enviarTurnoVoz(s.session_id, { audio: req.body, tipo: String(req.get('content-type')).split(';')[0], idempotencyKey: idempotencia });
    const audio = t.reply_audio?.base64 && /^audio\/[\w.+-]+$/.test(t.reply_audio.mime || '') ? { base64: String(t.reply_audio.base64), mime: t.reply_audio.mime } : null;
    return { t, dicho: texto(t.transcript, MAX_MENSAJE), metricas: normalizarMetricas(t.metrics), audio };
  });
});
// Audio demasiado grande: mensaje claro en lugar del error genérico de Express.
router.use((err, req, res, next) => (err?.type === 'entity.too.large' ? res.status(413).json({ success: false, error: 'La grabación es demasiado larga. Probá con una respuesta de hasta 90 segundos.' }) : next(err)));

router.post('/:producto/sesiones/:id/fin', requireUser, validarProducto, async (req, res) => {
  let sesion;
  try {
    sesion = await sesionDe(req);
    if (!sesion) return res.status(404).json({ success: false, error: 'Sesión no encontrada.' });
    if (sesion.estado === 'terminada') return res.json({ success: true, sesion: publica(sesion) });
    if (sesion.estado !== 'activa') return res.status(409).json({ success: false, code: sesion.estado, error: 'Esta sesión venció.' });
    const r = await terminarSesion(sesion.session_id);
    const { rubrica, comentario_general, puntaje } = normalizarResultado(r?.final_evaluation);
    const voz = resumenVoz(sesion.mensajes);
    const resultado = { rubrica, comentario_general, ...(voz ? { voz } : {}) };
    const ahora = new Date().toISOString();
    const [actualizada] = await actualizar('pg_sesiones_ia', `id=eq.${sesion.id}&estado=eq.activa`, {
      estado: 'terminada', resultado, puntaje, terminada_at: ahora, updated_at: ahora
    }, { devolver: true });
    res.json({ success: true, sesion: publica(actualizada || { ...sesion, estado: 'terminada', resultado, puntaje }) });
  } catch (err) { errorMotor(res, err, sesion); }
});

export default router;
