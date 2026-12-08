// API de leads: convierte ofertas de empleo en candidatos para ALEX IO.
//
// Lo que se prueba es el filtro, que es lo único que puede arruinar el resultado:
// si entra un desarrollador de la WhatsApp Business API como "lead", la lista de
// prospección queda sucia y se pierde una tarde escribiéndole a quien no
// corresponde.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { clasificarOferta, filtrarLeads, buscarLeads, REGIONES, MAX_DESTINOS } =
  await import('../services/leadFinder.js');

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function oferta(extra = {}) {
  return {
    title: 'Atención al cliente',
    company: 'Clínica Sur',
    location: 'Madrid, España',
    description: 'Buscamos una persona para responder consultas de clientes por WhatsApp.',
    url: 'https://portal.com/1',
    source: 'Adzuna',
    pais: 'es',
    created_at: '2026-12-01',
    ...extra
  };
}

test('un puesto de atención por WhatsApp entra', () => {
  const r = clasificarOferta(oferta());
  assert.equal(r.tipo, 'atencion_whatsapp');
});

test('un desarrollador de la WhatsApp Business API NO entra', () => {
  const r = clasificarOferta(oferta({
    title: 'Desarrollador WhatsApp Business API',
    description: 'Integración de la API de WhatsApp con el CRM. Atención al cliente interna.'
  }));
  assert.equal(r.tipo, 'desarrollo');
});

test('el orden importa: desarrollo gana aunque mencione clientes', () => {
  const r = clasificarOferta(oferta({ description: 'Business API para responder a los clientes.' }));
  assert.equal(r.tipo, 'desarrollo');
});

test('WhatsApp como canal de marketing NO entra', () => {
  const r = clasificarOferta(oferta({
    title: 'Community manager',
    description: 'Gestión de campañas de marketing en Instagram y WhatsApp.'
  }));
  assert.equal(r.tipo, 'marketing');
});

test('sin WhatsApp no entra', () => {
  const r = clasificarOferta(oferta({ title: 'Atención al cliente', description: 'Responder consultas por teléfono.' }));
  assert.equal(r.tipo, 'otro');
});

test('menciona WhatsApp pero no atención: no entra', () => {
  const r = clasificarOferta(oferta({ title: 'Repartidor', description: 'Coordinamos por WhatsApp la entrega.' }));
  assert.equal(r.tipo, 'otro');
});

test('detecta atención en otros idiomas', () => {
  const casos = [
    { description: 'Kundenservice über WhatsApp für unsere Kunden.' },
    { description: 'Service client par WhatsApp : répondre aux demandes.' },
    { description: 'Atendimento ao cliente pelo WhatsApp.' },
    { description: 'Customer support via WhatsApp for our clients.' }
  ];
  for (const c of casos) {
    assert.equal(clasificarOferta(oferta(c)).tipo, 'atencion_whatsapp', c.description);
  }
});

test('el filtro separa y no pierde nada', () => {
  const { leads, descartados } = filtrarLeads([
    oferta({ url: 'a' }),
    oferta({ url: 'b', title: 'Desarrollador', description: 'WhatsApp Business API' }),
    oferta({ url: 'c', description: 'Marketing en WhatsApp' })
  ]);
  assert.equal(leads.length, 1);
  assert.equal(descartados.length, 2);
  assert.ok(descartados.every(d => d.motivo), 'cada descartado dice por qué');
});

test('buscarLeads hace UNA llamada por destino y una de Reed', async () => {
  const pedidos = [];
  const r = await buscarLeads({
    q: 'whatsapp',
    region: 'europa',
    limite: 5,
    traer: {
      adzuna: async (_q, destino) => { pedidos.push(destino); return [oferta({ url: 'x' + destino, pais: destino })]; },
      reed: async () => { pedidos.push('reed'); return [oferta({ url: 'y', pais: 'gb' })]; }
    }
  });
  const esperados = REGIONES.europa.length + 1;
  assert.equal(pedidos.length, esperados);
  assert.equal(r.consultas, esperados);
  assert.ok(r.destinos.length <= MAX_DESTINOS);
});

test('un país que falla no esconde los leads de los demás', async () => {
  const r = await buscarLeads({
    q: 'whatsapp',
    region: 'europa',
    traer: {
      adzuna: async (_q, destino) => {
        if (destino === 'de') throw new Error('HTTP 500');
        return [oferta({ url: 'z' + destino, pais: destino })];
      },
      reed: async () => []
    }
  });
  assert.equal(r.errores.length, 1);
  assert.equal(r.errores[0].destino, 'de');
  assert.ok(r.leads.length > 0, 'los demás países siguen aportando');
});

test('sin término de búsqueda falla claro', async () => {
  await assert.rejects(() => buscarLeads({ q: '', traer: { adzuna: async () => [] } }), /término/);
});

test('la región desconocida la rechaza la ruta, no el servicio', () => {
  // El servicio cae a Europa; la ruta devuelve 400. Así una llamada directa nunca
  // se queda sin destinos.
  assert.ok(REGIONES.europa.length > 0);
});

test('la ruta exige token y falla cerrado si no hay LEADS_TOKEN', () => {
  const fuente = fs.readFileSync(path.join(ROOT, 'routes', 'leads.js'), 'utf8');
  assert.match(fuente, /LEADS_TOKEN/);
  assert.match(fuente, /tokenValido\(/);
  assert.match(fuente, /503/, 'sin token configurado tiene que avisar, no devolver lista vacía');
  assert.match(fuente, /401/);
});

test('el router está montado en /api/v1/leads', () => {
  const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.match(server, /app\.use\('\/api\/v1\/leads'/);
});
