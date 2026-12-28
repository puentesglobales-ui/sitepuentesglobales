# Búsqueda global de ofertas

Estado al 8 de diciembre de 2026. Reemplaza la búsqueda que solo funcionaba para
Europa.

## El diagnóstico

La búsqueda estaba bien **construida** y mal **alimentada**:

- Cada adaptador declara `cubre(destino)` y el manager le pregunta a todos los que
  cubren el destino. Eso está bien.
- `DESTINOS` tenía **11 países**, todos europeos, más "remoto".
- `ADZUNA_TODOS` (lo que se consulta cuando no se elige destino) tenía **5**.
- `esco.js` traducía la profesión a **7 idiomas europeos**.

**El problema no era el diseño: era el catálogo.** Adzuna ya cubre 19 países
—incluidos Estados Unidos, Canadá, México, Brasil, Australia, India, Singapur y
Sudáfrica— y el mapa de monedas del adaptador ya los tenía. **Nadie podía pedirlos
porque no estaban en el modelo.**

## Qué cambió

| Antes | Ahora |
|---|---|
| 11 destinos | **22 destinos** en 5 regiones |
| 5 países en Adzuna sin destino | **6 curados** a propósito (ver abajo) |
| 7 idiomas de ESCO | **8** (se agregó portugués, para Brasil) |
| Moneda para 19 países | **23** (se agregaron ZAR, NOK, SEK, DKK) |
| Sin regla de cobertura | **Un destino solo entra si tiene al menos una fuente** |

Las regiones: `europa`, `america`, `asia_pacifico`, `africa`, `remoto`.

Destinos nuevos: **Estados Unidos, Canadá, México, Brasil, Australia, Nueva
Zelanda, India, Singapur, Sudáfrica y Noruega.**

### Los alias resuelven en los dos idiomas

`"Estados Unidos"`, `"EEUU"`, `"USA"` y `"United States"` llevan al mismo destino.
Igual `"Brasil"`/`"Brazil"`, `"Sudáfrica"`/`"South Africa"`,
`"Nueva Zelanda"`/`"New Zealand"`.

**Y España sigue sin caer en Reino Unido**, que era el bug que el módulo vino a
arreglar: hay un test de regresión que lo fija.

## La decisión que no es obvia: la lista sin destino es corta

`ADZUNA_TODOS` tiene **6** países: España, Alemania, Reino Unido, Estados Unidos,
Canadá y Australia (desde el 23/12/2026; antes estaban México y Brasil, que siguen
disponibles como destino en la API). "Toda Europa" usa `ADZUNA_EUROPA`, también de 6.

**No es la lista completa a propósito.** El plan gratuito de Adzuna da del orden de
**250 consultas por mes**, y una búsqueda sin destino consulta **un país por
llamada**. Con los 19 países, **dos búsquedas se comen la cuota del mes** y el
sitio queda sin búsqueda hasta el mes siguiente.

La lista curada cubre los destinos que ofrece el sitio. Además, cada búsqueda en vivo
se guarda 6 horas en memoria para no gastar cuota en repetidas. **El
resto se ofrece como destino explícito, donde se consulta uno solo.**

**Si algún día hay plan pago, esta constante es la que se agranda.** Hay un test
que falla si crece más de 8 sin que alguien lo decida.

## La regla nueva: destino = destino con fuente

**Un país solo entra en `DESTINOS` si al menos un adaptador lo cubre.** Un destino
sin fuente es peor que no ofrecerlo: la persona elige "Portugal", la búsqueda
devuelve cero y **no hay forma de saber si no hay ofertas o si la fuente no
existe**.

Por eso **Portugal quedó afuera** (ninguna fuente lo cubre hoy) y **Noruega entró**
(el adaptador de Findwork ya lo declaraba en su configuración pero no lo aceptaba
como destino: se agregó).

El test `cada destino tiene al menos una fuente que lo cubre` es el que mantiene la
regla.

## Lo que falta para que la búsqueda sea *mejor*, no solo más ancha

### 1. Ranking y deduplicación por oferta — **HECHO en el buscador en vivo**

`services/ranking.js` agrupa por **título + empresa + ciudad** (no por URL: la URL
**es** la diferencia entre las copias) y de cada grupo se queda la mejor:

1. La que tiene **salario publicado por la empresa** (no el estimado del portal).
2. La de **descripción más larga**: la del portal original suele ser la completa.
3. La más reciente.

Las demás fuentes quedan en `tambien_en` y `copias` dice cuántas eran.

Puntúa: coincidencia en el título (+3) o en la descripción (+2), salario real (+2)
contra estimado (+1), oferta de la última semana (+1,5), mención de **visa o
reubicación** (+2), remoto (+0,5). Se corta en 60 resultados.

**Tres reglas para no esconder ofertas:**

- Si la empresa no se identifica (`"Empresa Confidencial"`), la clave **cae a la
  URL**: dos ofertas anónimas con el mismo título **no son la misma oferta**.
- Dos empresas distintas con el mismo título nunca se fusionan.
- `mejorCopia` devuelve una **copia**: quien puntúe no muta la oferta original.

**12 tests** en `tests/ranking.test.js`.

### 1-bis. Lo que falta: la base propia sigue sin deduplicar

El buscador en vivo ya agrupa. **La lista que sale de `pg_ofertas` no**: el
`upsert` del sync usa una clave de conflicto (la URL), así que **la misma oferta
publicada en tres portales entra como tres filas**.

Arreglarlo es en el **sync**, no en la lectura:

- Calcular `clave_oferta` (título + empresa + ciudad normalizados) al insertar y
  volverla la clave de conflicto, en vez de la URL.
- Guardar la URL de cada portal en una tabla hija o en un campo `urls[]`.

**No se arregla agrupando al leer**: si se agrupa una página de 20, la paginación
miente (`hay_mas`, totales) y la misma oferta puede aparecer en dos páginas.

### 2. Fuentes para las regiones nuevas

| Región | Fuentes con API gratuita | Estado |
|---|---|---|
| EE.UU. y global remoto | RemoteOK, Himalayas, Arbeitnow | ya están |
| Australia / NZ | Adzuna `au`, `nz` | **ya funciona** |
| India / Singapur | Adzuna `in`, `sg` | **ya funciona** |
| Sudáfrica | Adzuna `za` | **ya funciona** |
| LATAM no-Adzuna | GetOnBoard, Torre | **falta** |
| Asia no-Adzuna | MyCareersFuture (Singapur, API pública) | **falta** |
| Europa del Este / Nórdicos | Jooble, Careerjet | **falta** |

### 3. La traducción de la profesión fuera de ESCO

ESCO es la taxonomía europea: traduce bien entre los idiomas de la UE. **Para
"enfermera" en Estados Unidos alcanza** (`nurse`), pero:

- **Portugués de Brasil**: ESCO lo tiene, se agregó.
- **Japonés, coreano, chino, árabe**: ESCO **no** los cubre. Si algún día se
  agregan esos destinos, hace falta otra fuente de traducción.
- **Jerga local**: "albañil" → `bricklayer` está en ESCO; "changas" no.

**La regla que se mantiene:** si la traducción falla, se busca con el texto
original. Nunca se inventa una profesión.

## Lo que hay que verificar con datos reales

La suite prueba el modelo, no las fuentes. Antes de decir que "busca en todo el
mundo" hay que correr, con claves reales:

| Destino | Búsqueda | Esperado |
|---|---|---|
| `us` | `enfermera` | ofertas de EE.UU. en inglés |
| `mx` | `enfermera` | ofertas de México en español |
| `br` | `enfermera` | ofertas de Brasil en portugués |
| `au` | `enfermera` | ofertas de Australia en inglés |
| `za` | `enfermera` | ofertas de Sudáfrica, salario en ZAR |

**Y mirar la moneda:** un salario de Sudáfrica tiene que salir en ZAR, no en euros.

## Lo pendiente del proyecto (no es esta tarea)

- Aplicar `OFERTAS_SYNC_TOKEN` y las claves de IA en Render, y correr
  `node scripts/syncOfertas.js`.
- Los documentos para el abogado.
- **Rotar el `PARTNER_PROVISION_TOKEN` que se pegó en texto plano.**

## Fuentes de carga diaria (27/12/2026)

`POST /api/v1/ofertas/sync` hace la carga de siempre y después `services/fuentesDiarias.js`:

- **TheirStack** (`THEIRSTACK_API_KEY`): 1 crédito por oferta. Pide 45 por día
  (`THEIRSTACK_POR_DIA`), rotando país × grupo de profesiones; la vuelta completa tarda 8
  días. Si ya se cargó en las últimas 20 horas no vuelve a pedir. El plan gratis es solo
  para evaluar: con esos datos no se puede publicar.
- **NAV, Noruega** (`NAV_FEED_TOKEN`, el privado): sigue el listado de altas y bajas desde el
  último aviso guardado. Sus condiciones exigen quitar enseguida los avisos cerrados.

**Himalayas** (sin clave) se consulta en vivo por país: son trabajos remotos que se pueden hacer
desde ese país. No se guarda en la base porque exige quitar los avisos apenas vencen.

**InfoJobs** (España) está programada y apagada: falta confirmar sus condiciones de uso.
**NHS Jobs** se descartó: retiraron la API para portales externos.

**Jooble** sí se consulta en vivo, con una clave por país: `JOOBLE_KEY_US`, `JOOBLE_KEY_CA`…

**Programar el sync una vez por día y con `max=4`** (120 consultas de Adzuna por mes).
