#!/usr/bin/env node
/**
 * scripts/syncOfertas.js
 *
 * Llena `pg_ofertas` con las fuentes que ya usa el sitio (Adzuna y los RSS).
 *
 * Uso local:
 *   node scripts/syncOfertas.js             # 12 consultas (por defecto)
 *   node scripts/syncOfertas.js --max=4     # menos, para probar sin gastar cuota
 *   node scripts/syncOfertas.js --seco      # no escribe: solo muestra qué haría
 *
 * En Render se llama desde un Cron Job, o por HTTP:
 *   POST /api/v1/ofertas/sync   con header x-sync-token
 *
 * Variables: SUPABASE_URL, SUPABASE_SECRET_KEY
 */
import 'dotenv/config';
import { ejecutarSync } from '../services/ofertasRunner.js';
import { clienteOfertas } from '../services/ofertasStore.js';
import { AdapterManager } from '../services/jobAdapters/AdapterManager.js';
import { adminDisponible } from '../services/supabaseAdmin.js';

const args = process.argv.slice(2);
const seco = args.includes('--seco');
const maxArg = args.find(a => a.startsWith('--max='));
const maxConsultas = maxArg ? Math.max(1, Number.parseInt(maxArg.split('=')[1], 10) || 12) : 12;

// El modo seco NO escribe: no debe exigir la clave. Se comprueba después.
if (seco) {
    const { construirConsultas } = await import('../services/ofertasRunner.js');
    const consultas = construirConsultas({ max: maxConsultas });
    console.log(`Modo seco: ${consultas.length} consultas, no se escribe nada.`);
    for (const c of consultas) console.log(`  ${c.destino} (${c.pais}) -> ${c.termino}`);
    process.exit(0);
}

if (!adminDisponible()) {
    console.error('Falta SUPABASE_SECRET_KEY. Sin la clave secreta no se puede escribir la base.');
    process.exit(1);
}

const r = await ejecutarSync({
    cliente: clienteOfertas(),
    buscar: (q, loc, ctx) => AdapterManager.buscar(q, loc, ctx),
    maxConsultas,
});

console.log(JSON.stringify(r, null, 2));

// Código de salida: si no se ejecutó, es un fallo para el cron.
process.exit(r.ejecutado ? 0 : 1);
