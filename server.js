import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

import jobRoutes from './routes/jobs.js';
import atsRoutes from './routes/ats.js';
import psychometricRoutes from './routes/psychometric.js';
import talkmeRoutes from './routes/talkme.js';
import saasRoutes from './routes/saas.js';
import adminRoutes from './routes/admin.js';
import cuentaRoutes from './routes/cuenta.js';
import orgRoutes from './routes/org.js';
import empresaRoutes from './routes/empresa.js';
import superadminRoutes from './routes/superadmin.js';
import pagosRoutes from './routes/pagos.js';
import profesionesRoutes from './routes/profesiones.js';
import etiquetadoRoutes from './routes/etiquetado.js';
import practicaRoutes from './routes/practica.js';
import evaluadorRoutes from './routes/evaluador.js';
import testsRoutes from './routes/tests.js';
import ofertasRoutes from './routes/ofertas.js';
import leadsRoutes from './routes/leads.js';
import alertasRoutes from './routes/alertas.js';
import portalRoutes from './routes/portal.js';
import cvRoutes from './routes/cv.js';
import versionRoutes from './routes/version.js';
import { ipCliente } from './services/ipCliente.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 10000; // Puerto default en Render

// Middlewares
app.use(cors({ origin: '*' }));
// Render está detrás de un proxy: así req.protocol y la IP del rate limit son los reales.
app.set('trust proxy', 1);
// rawBody: los webhooks de Stripe se verifican con el cuerpo exacto que llegó.
app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));

// Librerías del navegador servidas desde node_modules (antes venían de jsDelivr y unpkg,
// que recibían la IP de cada visitante). La versión la fija package.json.
const nodeModule = p => fileURLToPath(new URL(`./node_modules/${p}`, import.meta.url));
const vendor = { maxAge: '7d' };
app.get('/vendor/supabase.js', (req, res) => res.sendFile(nodeModule('@supabase/supabase-js/dist/umd/supabase.js'), vendor));
app.get('/vendor/lucide.js', (req, res) => res.sendFile(nodeModule('lucide/dist/umd/lucide.min.js'), vendor));

// Lector de PDF: el CV se lee en el navegador de la persona, el archivo no se sube.
app.get('/vendor/pdf.mjs', (req, res) => res.sendFile(nodeModule('pdfjs-dist/legacy/build/pdf.min.mjs'), vendor));
app.get('/vendor/pdf.worker.mjs', (req, res) => res.sendFile(nodeModule('pdfjs-dist/legacy/build/pdf.worker.min.mjs'), vendor));

// Servir el Frontend completo de la web desde la carpeta 'public'
app.use(express.static('public'));

// Rate Limiter
const limiter = rateLimit({
  keyGenerator: ipCliente,
  windowMs: 15 * 60 * 1000, // 15 minutos
  max: 100, // Limite por IP
  message: { success: false, error: 'Demasiadas solicitudes. Intenta de nuevo más tarde.' }
});
app.use(limiter);

// Health check para Render
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'OK', message: 'PuentesGlobales Backend operativo', timestamp: new Date() });
});

// Rutas API v1
app.use('/api/v1/jobs', jobRoutes);
app.use('/api/v1/ats', atsRoutes);
app.use('/api/v1/psychometric', psychometricRoutes);
app.use('/api/v1/talkme', talkmeRoutes);
app.use('/api/v1/saas', saasRoutes);
app.use('/api/v1/admin', adminRoutes);
app.use('/api/v1/cuenta', cuentaRoutes);
app.use('/api/v1/org', orgRoutes);
app.use('/api/v1/empresa/:slug', empresaRoutes);
app.use('/api/v1/superadmin', superadminRoutes);
app.use('/api/v1/pagos', pagosRoutes);
app.use('/api/v1/profesiones', profesionesRoutes);
app.use('/api/v1/etiquetado', etiquetadoRoutes);
app.use('/api/v1/practica', practicaRoutes);
app.use('/api/v1/evaluador', evaluadorRoutes);
app.use('/api/v1/tests', testsRoutes);
app.use('/api/v1/ofertas', ofertasRoutes);
app.use('/api/v1/leads', leadsRoutes);
app.use('/api/v1/alertas', alertasRoutes);
app.use('/api/v1/portal', portalRoutes);
app.use('/api/v1/cv', cvRoutes);
app.use('/api/v1/version', versionRoutes);

// Ruta fallback para 404
app.use((req, res) => {
  res.status(404).json({ success: false, error: 'Ruta no encontrada' });
});

app.listen(PORT, () => {
  console.log(`🚀 Servidor PuentesGlobales corriendo en puerto ${PORT}`);
});
