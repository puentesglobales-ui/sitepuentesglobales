/**
 * Selectores del buscador, iguales en el inicio y en la página de resultados:
 *  - BUSCADOR.destinos(select): países, con "Toda Europa" y los de habla inglesa arriba.
 *  - BUSCADOR.frecuentes(select, input): las 20 búsquedas más pedidas. Al elegir una se
 *    completa el campo de texto, que sigue libre para escribir cualquier otra.
 */
window.BUSCADOR = (function () {
    const GRUPOS = [
        ['Destinos principales', [['', '🌍 Todos los destinos'], ['europa', '🇪🇺 Toda Europa'], ['us', '🇺🇸 Estados Unidos'], ['ca', '🇨🇦 Canadá'], ['au', '🇦🇺 Australia'], ['remoto', '🌐 100% Remoto']]],
        ['Países de Europa', [['de', '🇩🇪 Alemania'], ['at', '🇦🇹 Austria'], ['be', '🇧🇪 Bélgica'], ['es', '🇪🇸 España'], ['fr', '🇫🇷 Francia'], ['ie', '🇮🇪 Irlanda'], ['it', '🇮🇹 Italia'], ['no', '🇳🇴 Noruega'], ['nl', '🇳🇱 Países Bajos'], ['pl', '🇵🇱 Polonia'], ['gb', '🇬🇧 Reino Unido'], ['ch', '🇨🇭 Suiza']]]
    ];
    // Todas están en el diccionario propio (services/profesiones.js): se traducen sin errores.
    const FRECUENTES = [
        ['medico', 'Médico/a'], ['enfermera', 'Enfermero/a'], ['cuidadora', 'Cuidador/a de mayores'], ['niñera', 'Niñero/a'], ['fisioterapeuta', 'Fisioterapeuta'],
        ['programador', 'Programador/a'], ['ingeniero', 'Ingeniero/a'], ['administrativo', 'Administrativo/a'], ['recepcionista', 'Recepcionista'], ['vendedor', 'Vendedor/a'],
        ['cocinero', 'Cocinero/a'], ['camarero', 'Camarero/a o mozo/a'], ['limpieza', 'Limpieza'], ['chofer', 'Chofer'], ['operario de almacen', 'Operario/a de almacén'],
        ['albañil', 'Albañil o construcción'], ['electricista', 'Electricista'], ['plomero', 'Plomero/a'], ['mecanico', 'Mecánico/a'], ['trabajador agricola', 'Trabajo agrícola']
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
        select.replaceChildren(opcion('', 'Búsquedas frecuentes'), ...FRECUENTES.map(([v, t]) => opcion(v, t)));
        const marcar = () => { const f = FRECUENTES.find(([v]) => simple(v) === simple(input.value)); select.value = f ? f[0] : ''; };
        select.addEventListener('change', () => { input.value = select.value; if (!select.value) input.focus(); });
        input.addEventListener('input', marcar);
        marcar();
        return marcar;
    }

    return { destinos, frecuentes, FRECUENTES, GRUPOS };
})();
