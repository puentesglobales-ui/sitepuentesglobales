# Tareas — Puentes Globales

Lista única de pendientes, al día al 2026-10-07 (main = `08e6621`).
Responsable: **Usuario** (paneles, decisiones, contenido), **Código** (este repo), **Alex IO** (pedidos al proyecto Alex IO, que es aparte), **Abogado**.
Marcar `[x]` al terminar y pasarla a "Hecho".

## Pendientes

### A. Usuario — configuración (minutos cada una)
| # | Tarea | Depende de |
|---|---|---|
| 1 | Probar en producción el simulador de punta a punta (empezar, responder, terminar y ver el puntaje) y abrir `admin-etiquetado.html` | — |
| 2 | Render: `SUPER_ADMIN_EMAILS` (tu email) y `PAYMENTS_ENC_KEY` (botón **Generate**; guardar una copia segura) | — |
| 3 | Render: `EMAIL_FROM` = `Puentes Globales <hola@puentesglobales.com>` cuando Resend diga **Verified** | — |
| 4 | SiteGround: reenvío de `hola@puentesglobales.com` a tu Gmail (para recibir respuestas de candidatos) | — |
| 5 | Render: `ETIQUETADO_AGENDA_URL` (enlace de reservas de Google Calendar o Calendly, 20 min, con Google Meet) | — |
| 6 | Superadmin: crear un combo "CV + ATS" para vender mientras el "Plan Profesional" (incluye simulador) está en Próximamente | 2 |
| 7 | Render: `ALEXIO_PRODUCTOS` = `simulador` (y después `simulador,idiomas`) para abrir la venta, cuando las pruebas den bien | 1 |
| 8 | Supabase → Authentication → URL Configuration: Site URL y Redirect URLs del sitio (hoy `sitepuentesglobales.onrender.com`; después el dominio propio) | — |
| 9a | Ejecutar en Supabase `20261009_evaluaciones.sql` (evaluador de visas) | — |
| 9 | Pedir a GitHub Support que elimine el commit `963d1fa` (tenía claves) y sus vistas en caché | — |

### B. Usuario — antes de salir con usuarios reales
| # | Tarea | Depende de |
|---|---|---|
| 10 | Pasar el sitio a `puentesglobales.com`: dominio propio en Render, DNS en SiteGround, `PUBLIC_URL`, `BASE_DOMAIN` y comodín de subdominios para marca blanca | — |
| 11 | Datos en Europa: proyecto de Supabase en `eu-central-1` (Frankfurt) y servicio de Render en Frankfurt | — |
| 12 | Medios de pago: claves de prueba de Mercado Pago, Stripe y PayPal en el superadmin y una compra de punta a punta | 2 |
| 13 | Completar los datos de la empresa en `privacidad.html` (hoy dice `[completar]`) | — |

### C. Usuario — contenido y criterios
| # | Tarea | Depende de |
|---|---|---|
| 14 | Criterios del curso de Skool para adaptar un CV a cada puesto | — |
| 15 | Contenido real para Alex IO: rondas del simulador (por puesto y país) y lecciones de idiomas (A1–C2, alemán, inglés…). Hoy hay contenido de arranque: 1 track y 3 lecciones de inglés | — |
| 16 | Validar las rúbricas de Alex IO (simulador: contenido, estructura STAR, comunicación, preguntas difíciles; idiomas: vocabulario, gramática, fluidez, comprensión) | — |
| 17 | Elegir 2 o 3 perfiles con escasez para concentrar la captación de CVs y salir a buscar las primeras empresas | 23 |
| 18 | Decidir el widget "ALEX IO" de textos fijos (`alex-widget.js`): quitarlo o conectarlo a Alex IO | — |
| 19 | Decidir la IA para adaptar CVs y subir CV/LinkedIn (¿también Alex IO?) | — |

### D. Abogado
| # | Tarea | Depende de |
|---|---|---|
| 20 | Revisar el informe legal, la política de privacidad, los términos y los textos de permisos | 13 |
| 21 | **Análisis de voz** (simulador e idiomas): confirmar que medir ritmo, pausas, muletillas y pronunciación no es "reconocimiento de emociones" (AI Act art. 5.1.f, prohibido en trabajo y educación); la voz es dato personal: permiso explícito, plazo de borrado, encargado de tratamiento | — |
| 22 | Contratos: marca blanca (empresa responsable, Puentes Globales encargado, comisión), empresas que reciben CVs, etiquetadores (autónomos o empleados, confidencialidad, pagos internacionales) | 20 |
| 23 | Reclutar personal de salud para Alemania (lista de la OMS, § 38 BeschV) | — |

### E. Alex IO — pedidos
| # | Tarea | Depende de |
|---|---|---|
| 24 | Borrado por alumno: `DELETE /api/engine/students/{student_ref}` (hoy las cuentas borradas quedan anotadas como "pendiente" en la auditoría) | — |
| 25 | **Audio en la API motor** (Alex IO ya analiza audio y habla): especificación de un turno por voz para `coach` y `tutor`: recibir el audio, devolver transcripción, respuesta en texto **y en audio**, y métricas observables (palabras por minuto, pausas, muletillas, pronunciación por palabra), **sin inferir emociones**; formatos de audio, tamaño y duración máximos; borrado del audio después de analizarlo; dónde se procesa (región) | 21 |
| 26 | Más contexto en el simulador: idioma de la entrevista, país, dificultad y resumen del CV (hoy solo `track` y `role`; la entrevista es siempre en español) | — |
| 27 | Lección de inicio en idiomas, para que el progreso siga entre sesiones (hoy cada sesión empieza en la lección 1) | — |
| 28 | Botón "Copiar" para la clave en SuperAdmin → API Motor (hoy se corta al copiarla) | — |
| 29 | Campo opcional "estilo de profesor" en el contexto (por empresa de marca blanca) | — |
| 30a | **Evaluador de visas**: implementar `POST /api/engine/evaluations` (type `visa_eligibility`) con el contrato definido en `services/alexioMotor.js`; reglas de visas actualizadas en su RAG (Chancenkarte, Blue Card, profesionales cualificados, España, etc.); no guardar las respuestas. Al tenerlo: Render `ALEXIO_EVALUADOR=1` | — |
| 30 | Datos en la UE y contrato de tratamiento de datos con sus proveedores de IA | — |

### F. Código (Puentes Globales)
| # | Tarea | Depende de |
|---|---|---|
| 35b | Planes pagos para empresas en el portal (publicar, destacar, acceder a la base) | Precios: Usuario |
| 38b | Fuente Careerjet: su API pide mandar la IP de cada visitante; decidir si se acepta | Usuario + Abogado |
| 39 | Apuntar el sitio al Supabase de la UE | 11 |
| 40 | Reparto automático con Mercado Pago y PayPal, y suscripciones con esos medios (exigen aprobación de cada proveedor como plataforma) | Usuario |

## Hecho
- [x] Pagos (tarea 34): renovación automática con Stripe y cancelación desde "Mis datos", reparto automático con Stripe Connect, liquidación mensual en superadmin y panel de empresa, reembolsos que cortan el acceso y aviso de vencimiento. Apagado hasta `PAGOS_SUSCRIPCIONES=1` y la migración 20261222.
- [x] Importar CV o perfil de LinkedIn en PDF (tarea 36): el PDF se lee en el navegador y lo que no figura en el texto se descarta. Ofertas recomendadas según el CV en `alertas.html` (tarea 37). Fuentes Jooble y Agencia alemana (tarea 38), apagadas hasta cargar sus variables.
- [x] Práctica con voz de Alex IO (tarea 32): grabación, transcripción, métricas y resumen final. Apagada hasta `ALEXIO_VOZ=1`. Evaluaciones de visa pendientes: se califican solas por cron.
- [x] Base de ofertas, alertas, portal de empresas y CV adaptado con IA (tareas 33, 35 y 36, noviembre).
- [x] Contenido del simulador (8 entrevistas, 40 rondas) y de idiomas (inglés y alemán A1–B2, 48 lecciones), rúbricas propuestas y pedido único para Alex IO (`docs/CONTENIDO-PRACTICA.md`, `docs/PEDIDO-ALEXIO.md`). Puentes Globales guarda el avance de idiomas y puede mandar idioma, país, dificultad, CV y lección de inicio: apagado hasta `ALEXIO_CONTEXTO=1`. Falta: aprobación del dueño y que Alex IO lo cargue (tareas 15, 16, 24, 26 y 27).
- [x] Evaluador de visas con respuestas escritas (`evaluador-visa.html`, tabla `pg_evaluaciones`): con cuenta, hasta 3 por día; se guardan siempre y, con `ALEXIO_EVALUADOR=1`, la IA de Alex IO devuelve puntaje, visas que encajan, qué falta y próximos pasos. Reemplaza al cálculo de 3 listas del inicio.
- [x] Voz con funciones del navegador en idiomas y simulador: escuchar cada respuesta, leerlas solas, dictar la respuesta y aviso cuando no se entendió claro (sin grabar ni guardar audio).
- [x] Simulador e idiomas conectados a la API motor de Alex IO (contrato real `/api/engine`), con modo prueba para administradores, uso gratis único, historial, rúbrica y puntaje, tope de 40 respuestas, "Próximamente" y sin venta hasta `ALEXIO_PRODUCTOS`. Se quitó el simulador viejo de textos fijos.
- [x] Prueba de aptitud para etiquetado de IA (`test-etiquetado.html`, corregida en el servidor, una vez, 30 minutos) y embudo en `admin-etiquetado.html` (filtros por CI y puntaje, invitar por email o a mano, aprobar o descartar). Dominio verificándose en Resend (región Irlanda).
- [x] Creador de CV: 7 pasos que empiezan por el puesto, traducción del puesto por país, revisión automática con puntaje, CV en Lebenslauf, británico, résumé de EE. UU./Canadá y Europass.
- [x] Marca blanca: empresas con marca, dominio, precios, combos y medios de pago propios (cifrados), comisión; paneles de empresa y superadmin; cobro real con Mercado Pago, Stripe y PayPal y accesos por producto.
- [x] Permisos separados con historial, "Mis datos" (descarga y borrado de cuenta), login de administradores con auditoría, borrador de privacidad y términos.
- [x] Búsqueda de empleo gratis e ilimitada, en español traducida al idioma de cada país (diccionario propio + ESCO), RSS conectados, Remotive fuera.
- [x] Test de CI con tarjeta para compartir y anotación para trabajos de IA; tests corregidos; registro obligatorio.
- [x] Claves fuera del código y del historial de GitHub; librerías y fuentes servidas desde el propio sitio; Tutor IA quitado.
- [x] Dominio `puentesglobales.com` comprado (DNS en SiteGround). Variables cargadas: `SUPABASE_SECRET_KEY`, `ADMIN_EMAILS`, `RESEND_API_KEY`, `ALEXIO_ENGINE_URL`, `ALEXIO_ENGINE_KEY`, `ALEXIO_REF_SECRET`. Migraciones hasta `20261008` ejecutadas.
