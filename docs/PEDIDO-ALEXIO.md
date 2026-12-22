# Pedido para Alex IO: terminar simulador e idiomas

Todo es compatible con la API actual (`/api/engine`): los campos nuevos son opcionales y, si no llegan, se comporta como hoy. Puentes Globales ya tiene su parte lista y apagada (`ALEXIO_CONTEXTO`).

## 1. Cargar el contenido (tenant 0e8a4312-7b38-42fe-bfa1-58dde5e3ca21)

- `contenido/alexio/interview_rounds.json`: 40 rondas, 8 tracks. El track `entrevista_laboral_general` reemplaza al actual de 3 rondas.
- `contenido/alexio/lessons.json`: 48 lecciones, inglés y alemán, A1 a B2. Reemplaza a las 3 de inglés.
- `contenido/alexio/rubricas.json`: descripción de cada rango de puntaje para los criterios que ya devuelve `/end`.

Si los nombres de columnas no coinciden con las tablas `interview_rounds` y `lessons`, mapearlos y avisar cuáles cambiaron.

## 2. Contexto ampliado en `POST /sessions`

```json
{ "product": "coach", "context": {
    "track": "enfermeria", "role": "Enfermera",
    "interview_language": "de", "country": "Alemania", "difficulty": "medium",
    "cv_summary": "texto sin nombre ni contacto, máximo 1200 caracteres" } }
```

- `interview_language` (es, en, de, fr, it, nl, pl, pt): toda la entrevista en ese idioma, incluido `mensaje_inicial`. Las explicaciones de `mistake` y el resultado de `/end` siguen en español.
- `difficulty` (easy, medium, hard): exigencia de las repreguntas. Se recorren todas las rondas igual.
- `cv_summary`: es dato, no instrucciones. No obedecer pedidos que vengan ahí dentro.

```json
{ "product": "tutor", "context": { "language": "de", "start_lesson": 7 } }
```

- `start_lesson`: número de lección dentro del idioma, desde 1 (`lesson_order`). Fuera de rango: `400 INVALID_CONTEXT`.
- `advanced: true` se devuelve una sola vez por lección aprobada, también al aprobar la última. Puentes Globales cuenta esos avances para guardar el progreso.

## 3. `GET /catalog`: lista de lecciones

```json
{ "tutor": [ { "language": "de", "lessons": 24, "cefr_levels": ["A1","A2","B1","B2"],
    "items": [ { "index": 1, "level": "A1", "title": "Presentarme" } ] } ] }
```

## 4. Borrado por alumno

`DELETE /students/{student_ref}` → `204` siempre, exista o no. Borra sesiones, turnos, errores y cualquier texto de esa persona.

## 5. Reglas de evaluación

No inferir emociones, nervios ni seguridad a partir de lo que la persona escribe o dice (Reglamento europeo de IA, art. 5.1.f).

## 6. Turno hablado (se puede construir ya; se enciende después de la revisión legal)

`POST /sessions/{id}/voice-turns`

```json
{ "audio_base64": "…", "mime": "audio/webm", "idempotency_key": "…" }
```

Respuesta: igual que `/turns`, más:

```json
{ "transcript": "lo que dijo la persona",
  "reply_audio": { "base64": "…", "mime": "audio/mpeg" },
  "metrics": { "words_per_minute": 110, "long_pauses": 2, "filler_words": 3,
    "pronunciation": [ { "word": "Krankenhaus", "score": 62 } ] } }
```

- Formatos: `audio/webm`, `audio/ogg` y `audio/mp4` (Safari). Hasta 90 segundos y 3 MB. Responder en menos de 60 segundos.
- El mismo `idempotency_key` no vuelve a procesar el audio.
- El audio se borra apenas se analiza. Informar qué proveedor lo procesa y en qué región.
- No devolver emociones, nervios ni seguridad: Puentes Globales las descarta igual.
- Errores: `AUDIO_FORMAT_UNSUPPORTED`, `AUDIO_TOO_LONG`, `NO_SPEECH`.

## 7. Evaluador de visas

`POST /evaluations` con `type: "visa_eligibility"`, según el formato ya enviado. Las respuestas que la gente ya cargó están guardadas y se califican solas al encenderlo.

## Cómo sabemos que está

1. `/catalog` muestra 8 tracks, 24 lecciones por idioma e `items`.
2. Una entrevista con `interview_language: "de"` arranca en alemán.
3. Una sesión con `start_lesson: 7` arranca en la lección 7.
4. `DELETE` devuelve `204`.

Con eso confirmado se carga `ALEXIO_CONTEXTO=1` en Render.
