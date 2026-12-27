/**
 * services/ofertasRunner.js
 *
 * Quién llena `pg_ofertas`: arma la lista de consultas a partir del catálogo
 * que ya existe (destinos × profesiones) y corre el sync, acotado.
 *
 * ── Por qué el catálogo y no "las búsquedas reales" ─────────────────────
 * La idea original era sincronizar lo que la gente busca. Eso requiere una
 * tabla de búsquedas que todavía no existe. El catálogo es el punto medio:
 * son profesiones que el producto ya considera relevantes, y no hay que
 * inventar telemetría para arrancar.
 *
 * ── El tope ─────────────────────────────────────────────────────────────
 * `maxConsultas` es obligatorio y por defecto 12. Con 15 destinos y 40
 * profesiones, el producto cartesiano son 600 consultas: a Adzuna le dura
 * la cuota un día. El tope no es una optimización, es la diferencia entre
 * funcionar y que te bloqueen la clave.
 */
import { DESTINOS } from './destinos.js';
import { PROFESIONES } from './profesiones.js';
import { sincronizar } from './ofertasSync.js';

export const MAX_CONSULTAS_DEFAULT = 12;

// Lo que ofrece el sitio. El resto se busca en vivo cuando alguien lo pide.
export const DESTINOS_SYNC = ['us', 'ca', 'au', 'de', 'es', 'gb', 'fr', 'it', 'nl', 'at', 'be', 'ch', 'pl', 'ie'];
// Una vuelta completa al catálogo lleva semanas: una oferta no puede darse de baja solo
// porque todavía no le volvió a tocar el turno.
export const DIAS_PARA_INACTIVAR = 21;

/**
 * El tramo que toca en esta corrida. Antes se pedían siempre las primeras 12 y el resto del
 * catálogo no se sincronizaba nunca. Avanza un tramo por día: correrlo
 * más seguido repite el tramo y gasta cuota de Adzuna (~250 consultas por mes).
 */
export function tramoDe(consultas, max, ahora = new Date()) {
    if (consultas.length <= max) return consultas;
    const vuelta = Math.floor(ahora.getTime() / (24 * 60 * 60 * 1000));
    const inicio = (vuelta * max) % consultas.length;
    return [...consultas, ...consultas].slice(inicio, inicio + max);
}

/**
 * Construye la lista de consultas. Pura y determinista: mismo catálogo,
 * mismo resultado. Los destinos se ordenan por clave para que el recorte
 * del tope no cambie entre corridas.
 */
export function construirConsultas({
    destinos,
    profesiones = PROFESIONES,
    max = MAX_CONSULTAS_DEFAULT,
} = {}) {
    const claves = (destinos || Object.keys(DESTINOS)).slice().sort();

    // Una lista por destino, en orden de profesión.
    const porDestino = [];
    for (const clave of claves) {
        const destino = DESTINOS[clave];
        if (!destino) continue;

        const idioma = (destino.idiomas || [])[0];
        if (!idioma) continue;

        const lista = [];
        for (const prof of profesiones) {
            const terminos = prof?.terminos?.[idioma];
            if (!Array.isArray(terminos) || terminos.length === 0) continue;

            lista.push({
                destino: clave,
                pais: destino.adzuna || clave,
                idiomas: destino.idiomas,
                termino: terminos[0],
                terminos: { [idioma]: terminos },
                excluir: prof.excluir || [],
            });
        }
        if (lista.length) porDestino.push(lista);
    }

    // Reparto ROTATIVO, no por destino hasta agotar. Con 12 consultas y 15
    // destinos, recorrer destino por destino devuelve 12 profesiones del primer
    // país alfabético (Austria) y ningún otro. Rotando, las 12 consultas cubren
    // los 12 primeros destinos y el resultado es útil desde la primera corrida.
    const salida = [];
    for (let i = 0; salida.length < max; i++) {
        let agregoAlguno = false;
        for (const lista of porDestino) {
            if (salida.length >= max) break;
            if (lista[i]) {
                salida.push(lista[i]);
                agregoAlguno = true;
            }
        }
        if (!agregoAlguno) break; // ninguna lista tiene más
    }

    return salida;
}

/**
 * Compara el token de sincronización en tiempo constante.
 * No es criptografía seria para un token de cron, pero evita el ataque
 * trivial de medir tiempos por prefijo.
 */
export function tokenValido(recibido, esperado) {
    const a = String(recibido ?? '');
    const b = String(esperado ?? '');
    if (!b) return false;                       // sin token configurado, nadie pasa
    if (a.length !== b.length) return false;
    let dif = 0;
    for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return dif === 0;
}

// Guardia en memoria: dos corridas simultáneas escribirían las mismas filas y
// duplicarían el consumo de cuota. Con una sola instancia alcanza; si algún día
// hay varias, esto pasa a ser un lock en Redis.
let enCurso = false;

/** Solo para tests. */
export function _resetLock() {
    enCurso = false;
}

/**
 * Corre el sync. Devuelve { ejecutado, motivo, ...resultado }.
 * No tira: cualquier fallo vuelve como `motivo`.
 */
export async function ejecutarSync({
    cliente,
    buscar,
    maxConsultas = MAX_CONSULTAS_DEFAULT,
    destinos = DESTINOS_SYNC,
    profesiones,
    ahora = new Date(),
} = {}) {
    if (enCurso) {
        return { ejecutado: false, motivo: 'ya hay una sincronización en curso', consultas: 0, guardadas: 0 };
    }
    if (!cliente || typeof buscar !== 'function') {
        return { ejecutado: false, motivo: 'falta el cliente o la función de búsqueda', consultas: 0, guardadas: 0 };
    }

    enCurso = true;
    try {
        const consultas = tramoDe(construirConsultas({ destinos, profesiones, max: 5000 }), maxConsultas, ahora);
        if (consultas.length === 0) {
            return { ejecutado: false, motivo: 'no hay consultas para correr', consultas: 0, guardadas: 0 };
        }

        const r = await sincronizar({ cliente, consultas, buscar, maxConsultas, ahora, diasParaInactivar: DIAS_PARA_INACTIVAR });
        return { ejecutado: true, motivo: null, ...r };
    } catch (err) {
        return { ejecutado: false, motivo: err.message, consultas: 0, guardadas: 0 };
    } finally {
        enCurso = false;
    }
}
