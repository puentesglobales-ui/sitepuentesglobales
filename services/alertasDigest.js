/**
 * services/alertasDigest.js
 *
 * El job que manda los resúmenes. Lo llama un cron por HTTP.
 *
 * ── La regla que más importa ────────────────────────────────────────────
 * Marcar como enviadas SOLO si el mail salió. Si se marca antes y el envío
 * falla, esas ofertas no se vuelven a ofrecer nunca: el usuario las pierde
 * en silencio. Si se marca después y el proceso muere entre medio, el peor
 * caso es un resumen repetido — mucho menos grave que perder ofertas.
 *
 * ── Y la otra ───────────────────────────────────────────────────────────
 * Nunca se manda un resumen vacío. Un mail que dice "0 ofertas" es la forma
 * más rápida de que alguien se dé de baja.
 */
import { ofertasParaAlerta, marcarEnviadas, armarResumen } from './alertas.js';
import { seleccionar as sel, insertar as ins, actualizar as act } from './supabaseAdmin.js';
import { emailDisponible, enviarEmail, escaparHtml } from './email.js';

const HORAS_DIARIA = 20;
const HORAS_SEMANAL = 6 * 24;

/** ¿Le toca a esta alerta en este momento? Pura, para poder testearla. */
export function estaVencida(alerta, ahora = new Date()) {
    if (!alerta || alerta.activa === false) return false;
    if (!alerta.confirmada_at) return false; // sin confirmar, nunca

    if (!alerta.ultimo_envio_at) return true; // nunca se le mandó

    const ultimo = new Date(alerta.ultimo_envio_at);
    if (Number.isNaN(ultimo.getTime())) return true;

    const horas = (ahora.getTime() - ultimo.getTime()) / 3600000;
    return alerta.frecuencia === 'diaria' ? horas >= HORAS_DIARIA : horas >= HORAS_SEMANAL;
}

/** Convierte el resumen en HTML simple y escapado. */
export function armarHtml({ ofertas = [] } = {}) {
    const filas = ofertas.map(o => {
        const titulo = escaparHtml(o.titulo || '');
        const empresa = escaparHtml(o.empresa || '');
        const lugar = escaparHtml(o.ubicacion || '');
        const url = String(o.url || '');
        // Solo se enlaza http(s): un javascript: en el mail es un agujero.
        const seguro = /^https?:\/\//i.test(url);
        const visa = o.visa_patrocinio
            ? (Number(o.visa_confianza) >= 0.9 ? ' · patrocina visa' : ' · menciona visa')
            : '';
        const enlace = seguro ? `<a href="${escaparHtml(url)}">${titulo}</a>` : titulo;
        return `<li style="margin-bottom:12px">${enlace}${empresa ? ` · ${empresa}` : ''}${lugar ? ` (${lugar})` : ''}${visa}</li>`;
    });

    return `<div style="font-family:system-ui,sans-serif;line-height:1.5">
<p>Estas ofertas son nuevas desde el último resumen:</p>
<ul>${filas.join('')}</ul>
<hr>
<p style="color:#666;font-size:13px">Recibís esto porque activaste una alerta en Puentes Globales.</p>
</div>`;
}

/**
 * Procesa las alertas vencidas. Todo inyectable para testear sin base ni red.
 */
export async function procesarResumenes({
    seleccionar = sel,
    insertar = ins,
    actualizar = act,
    enviar = enviarEmail,
    disponible = emailDisponible,
    ahora = new Date(),
    limite = 50,
} = {}) {
    const resumen = { revisadas: 0, enviados: 0, sin_ofertas: 0, fallidos: 0, omitido: null };

    if (!disponible()) {
        resumen.omitido = 'el envío de emails no está configurado (falta dominio verificado o RESEND_API_KEY)';
        return resumen;
    }

    let alertas;
    try {
        alertas = await seleccionar(
            'pg_alertas',
            `activa=eq.true&confirmada_at=not.is.null&order=ultimo_envio_at.asc.nullslast&limit=${limite}&select=*`,
        );
    } catch (err) {
        resumen.omitido = `no se pudieron leer las alertas: ${err.message}`;
        return resumen;
    }

    for (const alerta of alertas || []) {
        if (!estaVencida(alerta, ahora)) continue;
        resumen.revisadas++;

        const { ofertas, error } = await ofertasParaAlerta({ alerta, seleccionar });
        if (error) { resumen.fallidos++; continue; }
        if (!ofertas.length) { resumen.sin_ofertas++; continue; }

        const { asunto, texto } = armarResumen({ alerta, ofertas });

        try {
            await enviar({ para: alerta.email, asunto, texto, html: armarHtml({ ofertas }) });
        } catch (err) {
            // NO se marca nada: el resumen se reintenta en la próxima corrida.
            console.error(`Falló el resumen de la alerta ${alerta.id}:`, err.message);
            resumen.fallidos++;
            continue;
        }

        // Recién ahora, con el mail enviado.
        await marcarEnviadas({ alertaId: alerta.id, ofertaIds: ofertas.map(o => o.id), insertar });
        await actualizar('pg_alertas', `id=eq.${Number(alerta.id)}`, { ultimo_envio_at: ahora.toISOString() });
        resumen.enviados++;
    }

    return resumen;
}
