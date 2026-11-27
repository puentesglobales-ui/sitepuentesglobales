/**
 * services/borradosPendientes.js
 *
 * Reintenta los borrados de cuenta que quedaron pendientes en Alex IO.
 *
 * ── El problema que resuelve ────────────────────────────────────────────
 * `routes/cuenta.js` intenta borrar los datos de práctica en Alex IO y, si
 * falla, anota `alexio_borrado_pendiente` en la auditoría y borra igual la
 * cuenta local. Hoy ese endpoint **no existe del lado de Alex IO**, así que
 * TODOS los borrados quedan pendientes y **nada los procesa después**.
 *
 * Eso no es un detalle: el RGPD exige que el borrado sea efectivo en 30 días.
 * Una fila de auditoría que nadie mira no cumple nada.
 *
 * ── Por qué no se borran las filas de auditoría ─────────────────────────
 * La auditoría es el registro: no se reescribe. El borrado se marca con una
 * fila NUEVA (`alexio_borrado_resuelto`). Así queda la historia completa: se
 * ve que se pidió, que falló, cuándo se reintentó y cuándo se resolvió.
 */
import { borrarAlumno } from './alexioMotor.js';
import { seleccionar as sel, insertar as ins } from './supabaseAdmin.js';

export const ACCION_PENDIENTE = 'alexio_borrado_pendiente';
export const ACCION_RESUELTO = 'alexio_borrado_resuelto';
export const ACCION_VENCIDO = 'alexio_borrado_vencido';

/** Días que el RGPD permite para un borrado. */
export const DIAS_LIMITE = 30;

/** Días transcurridos desde una fila de auditoría. Puro, para testear. */
export function diasDesde(fila, ahora = new Date()) {
    const t = new Date(fila?.created_at || 0).getTime();
    if (!Number.isFinite(t) || t === 0) return null;
    return Math.floor((ahora.getTime() - t) / 86400000);
}

/**
 * Reintenta los pendientes.
 *
 * `borrar` y `seleccionar`/`insertar` se inyectan: el job se testea sin red.
 */
export async function reintentarBorrados({
    seleccionar = sel,
    insertar = ins,
    borrar = borrarAlumno,
    limite = 50,
    ahora = new Date(),
} = {}) {
    const resumen = { revisados: 0, resueltos: 0, fallidos: 0, vencidos: 0, omitido: null };

    let pendientes;
    let resueltos;
    try {
        pendientes = await seleccionar(
            'pg_auditoria',
            `accion=eq.${ACCION_PENDIENTE}&order=created_at.asc&limit=${limite}&select=id,candidato_id,created_at`,
        );
        resueltos = await seleccionar(
            'pg_auditoria',
            `accion=eq.${ACCION_RESUELTO}&select=candidato_id`,
        );
    } catch (err) {
        resumen.omitido = `no se pudo leer la auditoría: ${err.message}`;
        return resumen;
    }

    const yaResueltos = new Set((resueltos || []).map(r => String(r.candidato_id)));

    for (const fila of pendientes || []) {
        if (!fila.candidato_id) continue;
        if (yaResueltos.has(String(fila.candidato_id))) continue; // ya se resolvió

        resumen.revisados++;
        const dias = diasDesde(fila, ahora);
        const vencido = dias !== null && dias > DIAS_LIMITE;

        try {
            await borrar(fila.candidato_id);
            await insertar('pg_auditoria', [{
                admin_email: 'sistema',
                accion: ACCION_RESUELTO,
                candidato_id: fila.candidato_id,
                detalle: { dias_pendiente: dias, desde_auditoria: fila.id },
            }]);
            resumen.resueltos++;
            // Se marca en el set: si el mismo usuario aparece en dos filas de
            // auditoría (dos intentos fallidos anteriores), se borra UNA vez
            // por corrida. Sin esto se le pega dos veces a la API de Alex IO.
            yaResueltos.add(String(fila.candidato_id));
        } catch (err) {
            resumen.fallidos++;

            // Pasado el límite, además de fallar queda el aviso: alguien tiene
            // que borrarlo a mano. Se anota UNA vez por candidato y reintento,
            // no en cada corrida.
            if (vencido) {
                resumen.vencidos++;
                try {
                    await insertar('pg_auditoria', [{
                        admin_email: 'sistema',
                        accion: ACCION_VENCIDO,
                        candidato_id: fila.candidato_id,
                        detalle: { dias_pendiente: dias, error: err.message },
                    }]);
                } catch (e) {
                    console.error('No se pudo anotar el vencimiento:', e.message);
                }
            }
        }
    }

    return resumen;
}
