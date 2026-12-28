/**
 * Selectores del buscador, iguales en el inicio y en la página de resultados:
 *  - BUSCADOR.destinos(select): países, con "Toda Europa" y los de habla inglesa arriba.
 *  - BUSCADOR.frecuentes(select, input): las 20 búsquedas más pedidas. Al elegir una se
 *    completa el campo de texto, que sigue libre para escribir cualquier otra.
 */
window.BUSCADOR = (function () {
    const GRUPOS = [
        ['Destinos principales', [['', '🌍 Todos los destinos'], ['europa', '🇪🇺 Toda Europa'], ['us', '🇺🇸 Estados Unidos'], ['ca', '🇨🇦 Canadá'], ['au', '🇦🇺 Australia'], ['remoto', '🌐 100% Remoto']]],
        ['Países de Europa', [['de', '🇩🇪 Alemania'], ['at', '🇦🇹 Austria'], ['be', '🇧🇪 Bélgica'], ['es', '🇪🇸 España'], ['fr', '🇫🇷 Francia'], ['ie', '🇮🇪 Irlanda'], ['it', '🇮🇹 Italia'], ['no', '🇳🇴 Noruega'], ['nl', '🇳🇱 Países Bajos'], ['pl', '🇵🇱 Polonia'], ['gb', '🇬🇧 Reino Unido'], ['ch', '🇨🇭 Suiza']]],
        ['Más países', [['br', '🇧🇷 Brasil'], ['in', '🇮🇳 India'], ['mx', '🇲🇽 México'], ['nz', '🇳🇿 Nueva Zelanda'], ['sg', '🇸🇬 Singapur'], ['za', '🇿🇦 Sudáfrica']]]
    ];
    // Todas están en el diccionario propio (services/profesiones.js): se traducen sin errores.
    const FRECUENTES = [
        ['medico', 'Médico/a'], ['enfermera', 'Enfermero/a'], ['cuidadora', 'Cuidador/a de mayores'], ['niñera', 'Niñero/a'], ['fisioterapeuta', 'Fisioterapeuta'],
        ['programador', 'Programador/a'], ['ingeniero', 'Ingeniero/a'], ['administrativo', 'Administrativo/a'], ['recepcionista', 'Recepcionista'], ['vendedor', 'Vendedor/a'],
        ['cocinero', 'Cocinero/a'], ['camarero', 'Camarero/a o mozo/a'], ['limpieza', 'Limpieza'], ['chofer', 'Chofer'], ['operario de almacen', 'Operario/a de almacén'],
        ['albañil', 'Albañil o construcción'], ['electricista', 'Electricista'], ['plomero', 'Plomero/a'], ['mecanico', 'Mecánico/a'], ['trabajador agricola', 'Trabajo agrícola']
    ];
    const CALIFICADAS = [
        ['soldador', 'Soldador/a'], ['carpintero', 'Carpintero/a'], ['tornero', 'Tornero o fresador CNC'], ['tecnico en refrigeracion', 'Técnico/a en refrigeración'], ['mecanico industrial', 'Mecánico/a industrial o mantenimiento'], ['electromecanico', 'Electromecánico/a'], ['operador de grua', 'Operador/a de grúa'], ['operador de maquinaria pesada', 'Operador/a de maquinaria pesada'], ['pintor', 'Pintor/a'], ['techador', 'Techador/a'], ['instalador solar', 'Instalador/a solar'],
        ['arquitecto', 'Arquitecto/a'], ['ingeniero civil', 'Ingeniero/a civil'], ['ingeniero mecanico', 'Ingeniero/a mecánico'], ['ingeniero electrico', 'Ingeniero/a eléctrico'], ['contador', 'Contador/a'], ['analista de datos', 'Analista de datos'], ['administrador de sistemas', 'Administrador/a de sistemas'], ['jefe de proyecto', 'Jefe/a de proyecto'], ['docente', 'Docente'],
        ['farmaceutico', 'Farmacéutico/a'], ['odontologo', 'Odontólogo/a'], ['veterinario', 'Veterinario/a'], ['psicologo', 'Psicólogo/a'], ['matrona', 'Matrona u obstetra'], ['tecnico de laboratorio', 'Técnico/a de laboratorio'], ['tecnico radiologo', 'Técnico/a en radiología']
    ];
    const opcion = (valor, texto) => { const o = document.createElement('option'); o.value = valor; o.textContent = texto; return o; };
    const simple = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

    function destinos(select) {
        select.replaceChildren(...GRUPOS.map(([nombre, lista]) => {
            const g = document.createElement('optgroup');
            g.label = nombre;
            g.append(...lista.map(([v, t]) => opcion(v, t)));
            return g;
        }));
        select.value = '';
    }

    function frecuentes(select, input) {
        const grupo = (nombre, lista) => { const g = document.createElement('optgroup'); g.label = nombre; g.append(...lista.map(([v, t]) => opcion(v, t))); return g; };
        select.replaceChildren(opcion('', 'Búsquedas frecuentes'), grupo('Las más buscadas', FRECUENTES), grupo('Oficios y profesiones calificadas', CALIFICADAS));
        const marcar = () => { const f = [...FRECUENTES, ...CALIFICADAS].find(([v]) => simple(v) === simple(input.value)); select.value = f ? f[0] : ''; };
        select.addEventListener('change', () => { input.value = select.value; if (!select.value) input.focus(); });
        input.addEventListener('input', marcar);
        marcar();
        return marcar;
    }

    return { destinos, frecuentes, FRECUENTES, CALIFICADAS, GRUPOS };
})();
