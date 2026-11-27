/**
 * tests/helpers/texto.js
 *
 * Los tests de páginas inspeccionan HTML como texto. El problema: un comentario
 * que EXPLICA una regla la menciona ("acá no usamos innerHTML"), y el test que
 * prohíbe esa palabra falla igual.
 *
 * Pasó dos veces en la misma sesión: con el comentario del widget en admin.html
 * y con el de alertas.html. La solución no es redactar los comentarios con
 * cuidado: es que el test mire el CÓDIGO y no la prosa.
 *
 * ── Por qué no se quitan los "//" en cualquier posición ─────────────────
 * Porque `https://` los contiene. Quitar solo los que están al principio de
 * una línea deja intactas las URLs dentro de strings.
 */

/** @param {string} texto @returns {string} */
export function sinComentarios(texto) {
    return String(texto ?? '')
        // Comentarios HTML: <!-- ... -->
        .replace(/<!--[\s\S]*?-->/g, '')
        // Comentarios CSS y JS de bloque: /* ... */
        .replace(/\/\*[\s\S]*?\*\//g, '')
        // Comentarios JS de línea, solo al inicio de la línea.
        .replace(/^[ \t]*\/\/.*$/gm, '');
}
