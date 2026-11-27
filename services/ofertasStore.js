/**
 * services/ofertasStore.js
 *
 * Adaptador entre `services/ofertasSync.js` (que espera un cliente tipo
 * supabase-js con `.from().upsert()` / `.from().update()) y los helpers
 * PostgREST del repo (`upsert`, `actualizar` de supabaseAdmin).
 *
 * Existe para no cambiar la API testeada de ofertasSync: sus 28 tests usan un
 * cliente falso, y así el mismo código corre en producción con este shim.
 */
import { upsert as upsertReal, actualizar as actualizarReal } from './supabaseAdmin.js';

/**
 * Devuelve un cliente compatible con ofertasSync.
 * Las funciones se inyectan para poder testear el shim sin red.
 */
export function clienteOfertas({ upsert = upsertReal, actualizar = actualizarReal } = {}) {
    return {
        from(tabla) {
            return {
                async upsert(filas, { onConflict } = {}) {
                    try {
                        await upsert(tabla, filas, onConflict);
                        return { error: null };
                    } catch (err) {
                        return { error: { message: err.message } };
                    }
                },

                update(cambios) {
                    const filtros = [];

                    const ejecutar = async () => {
                        try {
                            await actualizar(tabla, filtros.join('&'), cambios);
                            return { error: null };
                        } catch (err) {
                            return { error: { message: err.message } };
                        }
                    };

                    const cadena = {
                        lt(columna, valor) {
                            filtros.push(`${columna}=lt.${encodeURIComponent(valor)}`);
                            return cadena;
                        },
                        eq(columna, valor) {
                            filtros.push(`${columna}=eq.${encodeURIComponent(valor)}`);
                            return ejecutar();
                        },
                    };

                    return cadena;
                },
            };
        },
    };
}
