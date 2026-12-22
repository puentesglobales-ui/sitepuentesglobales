/**
 * Genera, a partir de contenido/*.js:
 *   contenido/alexio/*.json   → para cargar en Alex IO (interview_rounds, lessons, rúbricas)
 *   docs/CONTENIDO-PRACTICA.md → para leer y aprobar
 * Uso: node scripts/exportar-contenido.js
 */
import fs from 'node:fs';
import { ENTREVISTAS, RUBRICAS, RANGOS } from '../contenido/simulador.js';
import { LECCIONES } from '../contenido/idiomas.js';

const NOMBRE = { en: 'Inglés', de: 'Alemán' };
const DIFICULTAD = { easy: 'fácil', medium: 'media', hard: 'difícil' };

export function rondas() {
  return ENTREVISTAS.flatMap(e => e.rondas.map((r, i) => ({
    track: e.track, round_order: i + 1, title: r.titulo, difficulty_tier: r.dificultad, objectives: [r.objetivo],
    teaching_prompt_fragment: [
      `Ronda ${i + 1} de ${e.rondas.length} · ${e.nombre}: ${r.titulo}.`,
      `Qué evaluás: ${r.objetivo}`,
      `Preguntas posibles (hacé una por turno y adaptala al puesto): ${r.preguntas.join(' | ')}`,
      `Buena respuesta: ${r.buena}`,
      `Error común: ${r.error}`,
      'Avanzá cuando la respuesta cubra lo esencial, o después de dos intentos.',
      'No preguntes por edad, familia, embarazo, religión, política, salud ni origen. No comentes emociones ni nervios.'
    ].join('\n')
  })));
}

export function lecciones() {
  return Object.entries(LECCIONES).flatMap(([language, niveles]) => {
    let n = 0;
    return Object.entries(niveles).flatMap(([nivel, ls]) => ls.map(l => ({
      language, cefr_level: nivel, lesson_order: ++n, title: l.titulo, objectives: [l.objetivo],
      teaching_prompt_fragment: [
        `Lección ${n} (${nivel}) de ${NOMBRE[language].toLowerCase()}: ${l.titulo}.`,
        `Objetivo: ${l.objetivo}`,
        `Gramática: ${l.gramatica}`,
        `Frases clave: ${l.frases.join(' | ')}`,
        `Práctica: ${l.practica}`,
        `Avanzá cuando: ${l.avanzar}`,
        ['A1', 'A2'].includes(nivel)
          ? `Explicá en español y practicá en ${NOMBRE[language].toLowerCase()} con frases cortas.`
          : `Hablá en ${NOMBRE[language].toLowerCase()}; usá el español solo si la persona se traba.`,
        'Corregí un error por turno, el más importante para esta lección.'
      ].join('\n')
    })));
  });
}

export function rubricas() {
  return Object.fromEntries(Object.entries(RUBRICAS).map(([producto, r]) => [producto, {
    rule: r.regla,
    criteria: Object.fromEntries(Object.entries(r.criterios).map(([k, d]) => [k, d.map((texto, i) => ({ range: RANGOS[i], description: texto }))]))
  }]));
}

export function documento() {
  const out = ['# Contenido del simulador y de idiomas', '', 'Generado con `node scripts/exportar-contenido.js`. Para cambiar algo, editar `contenido/simulador.js` o `contenido/idiomas.js`.', '',
    `${ENTREVISTAS.length} entrevistas, ${rondas().length} rondas y ${lecciones().length} lecciones.`, '', '## Entrevistas', ''];
  for (const e of ENTREVISTAS) {
    out.push(`### ${e.nombre}`, '');
    e.rondas.forEach((r, i) => out.push(`**${i + 1}. ${r.titulo}** (${DIFICULTAD[r.dificultad]}). ${r.objetivo}`, '', ...r.preguntas.map(p => `- ${p}`), '', `Buena respuesta: ${r.buena}`, '', `Error común: ${r.error}`, ''));
  }
  out.push('## Rúbricas propuestas', '');
  for (const [p, r] of Object.entries(RUBRICAS)) {
    out.push(`### ${p === 'coach' ? 'Simulador' : 'Idiomas'}`, '', r.regla, '', `| Criterio | ${RANGOS.join(' | ')} |`, '|---|---|---|---|---|');
    for (const [k, d] of Object.entries(r.criterios)) out.push(`| ${k.replace(/_/g, ' ')} | ${d.join(' | ')} |`);
    out.push('');
  }
  out.push('## Lecciones de idiomas', '');
  for (const [idioma, niveles] of Object.entries(LECCIONES)) for (const [nivel, ls] of Object.entries(niveles)) {
    out.push(`### ${NOMBRE[idioma]} ${nivel}`, '', '| Lección | Objetivo | Gramática | Frases | Avanza cuando |', '|---|---|---|---|---|');
    for (const l of ls) out.push(`| ${l.titulo} | ${l.objetivo} | ${l.gramatica} | ${l.frases.join('<br>')} | ${l.avanzar} |`);
    out.push('');
  }
  return out.join('\n');
}

export const ARCHIVOS = {
  'contenido/alexio/interview_rounds.json': () => JSON.stringify(rondas(), null, 2) + '\n',
  'contenido/alexio/lessons.json': () => JSON.stringify(lecciones(), null, 2) + '\n',
  'contenido/alexio/rubricas.json': () => JSON.stringify(rubricas(), null, 2) + '\n',
  'docs/CONTENIDO-PRACTICA.md': documento
};

if (process.argv[1]?.endsWith('exportar-contenido.js')) {
  const raiz = new URL('../', import.meta.url);
  fs.mkdirSync(new URL('contenido/alexio/', raiz), { recursive: true });
  for (const [ruta, generar] of Object.entries(ARCHIVOS)) fs.writeFileSync(new URL(ruta, raiz), generar());
  console.log(`${rondas().length} rondas, ${lecciones().length} lecciones exportadas.`);
}
