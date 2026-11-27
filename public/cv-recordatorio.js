/**
 * public/cv-recordatorio.js
 *
 * Avisa en la portada que la persona tiene el CV sin terminar.
 *
 * ── Cómo sabe que está a medias ─────────────────────────────────────────
 * `cv.html` guarda el perfil por pasos en `pg_perfiles`, con `completado` en
 * falso hasta el final. O sea que "CV a medias" YA ES UN DATO: no hace falta
 * guardar nada en el navegador, y el aviso aparece también si empezó en el
 * celular y vuelve desde la computadora.
 *
 * ── Dos cosas que NO hace, a propósito ──────────────────────────────────
 *
 * 1. NO fuerza el login. Usa `getUser()`, que no abre el modal. Si la persona
 *    no tiene sesión, no se le muestra nada: la portada es pública y no se
 *    puede bloquear con un cartel de registro.
 *
 * 2. NO insiste. Al cerrarlo se recuerda por 3 días. Un aviso que reaparece en
 *    cada visita es la forma más rápida de que alguien lo odie.
 */
(function () {
    if (!window.PG_AUTH || typeof window.PG_AUTH.getUser !== 'function') return;

    const CLAVE = 'pg_cv_recordatorio_cerrado';
    const DIAS = 3;

    function cerradoHacePoco() {
        try {
            const t = Number(localStorage.getItem(CLAVE) || 0);
            return t > 0 && (Date.now() - t) < DIAS * 86400000;
        } catch (e) {
            return false; // modo privado: se muestra igual
        }
    }

    function recordarCierre() {
        try { localStorage.setItem(CLAVE, String(Date.now())); } catch (e) { /* modo privado */ }
    }

    function mostrar() {
        const caja = document.createElement('div');
        caja.setAttribute('role', 'region');
        caja.setAttribute('aria-label', 'CV sin terminar');
        caja.style.cssText = [
            'position:fixed', 'left:16px', 'right:16px', 'bottom:16px', 'z-index:9997',
            'max-width:560px', 'margin:0 auto', 'background:#fff', 'border:1px solid #e2e8f0',
            'border-radius:16px', 'padding:0.9rem 1rem', 'box-shadow:0 8px 24px rgba(15,23,42,.12)',
            'display:flex', 'gap:0.75rem', 'align-items:center',
            'font-family:system-ui,-apple-system,Segoe UI,sans-serif',
        ].join(';');

        const texto = document.createElement('div');
        texto.style.cssText = 'flex:1;font-size:0.9rem;line-height:1.45;color:#0f172a';
        texto.textContent = 'Tenés tu CV sin terminar. Lo que ya cargaste está guardado.';

        const seguir = document.createElement('a');
        seguir.href = 'cv.html';
        seguir.textContent = 'Seguir';
        seguir.style.cssText = 'background:#2563eb;color:#fff;text-decoration:none;font-weight:700;font-size:0.85rem;padding:0.5rem 0.9rem;border-radius:10px;white-space:nowrap';

        const cerrar = document.createElement('button');
        cerrar.type = 'button';
        cerrar.setAttribute('aria-label', 'Cerrar aviso');
        cerrar.textContent = '×';
        cerrar.style.cssText = 'background:transparent;border:none;font-size:1.3rem;line-height:1;color:#64748b;cursor:pointer;padding:0 0.2rem';
        cerrar.addEventListener('click', function () {
            recordarCierre();
            caja.remove();
        });

        caja.append(texto, seguir, cerrar);
        document.body.appendChild(caja);
    }

    (async function inicio() {
        try {
            if (cerradoHacePoco()) return;

            const usuario = await window.PG_AUTH.getUser();
            if (!usuario) return; // sin sesión no se molesta

            const token = await window.PG_AUTH.getToken();
            if (!token) return;

            const res = await fetch('/api/v1/cv/perfil', {
                headers: { Authorization: 'Bearer ' + token },
                signal: AbortSignal.timeout(8000),
            });
            if (!res.ok) return;

            const estado = await res.json();
            // Solo si empezó y no terminó. Sin perfil no hay nada que retomar.
            if (estado && estado.existe === true && estado.completado === false) mostrar();
        } catch (e) {
            // Nunca romper la portada por un aviso.
            if (window.console) console.warn('Recordatorio de CV omitido:', e && e.message);
        }
    })();
})();
