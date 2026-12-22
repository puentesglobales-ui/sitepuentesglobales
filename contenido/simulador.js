/**
 * Contenido del simulador de entrevistas para cargar en Alex IO (producto "coach").
 * Se edita acá y se exporta con: node scripts/exportar-contenido.js
 *
 * Cada ronda: qué evalúa, qué preguntas puede hacer el entrevistador, cómo es una buena
 * respuesta y el error más común. El entrevistador adapta las preguntas al puesto escrito
 * por la persona. Nunca se pregunta por edad, familia, embarazo, religión, política, salud
 * ni origen: en la UE son temas que un entrevistador no debe tocar.
 */
const r = (titulo, dificultad, objetivo, preguntas, buena, error) => ({ titulo, dificultad, objetivo, preguntas, buena, error });

export const ENTREVISTAS = [
  {
    track: 'entrevista_laboral_general', nombre: 'General (cualquier puesto)',
    rondas: [
      r('Presentación', 'easy', 'Presentarse en menos de dos minutos con foco en el puesto.',
        ['Contame brevemente quién sos y qué experiencia tenés para este puesto.', '¿Qué hacés en tu trabajo actual o qué hiciste en el último?'],
        'Resume experiencia, una fortaleza y por qué encaja con este puesto. No repite el CV entero.', 'Contar toda la vida laboral en orden, sin relacionarla con el puesto.'),
      r('Motivación', 'easy', 'Explicar por qué quiere este puesto y este país con motivos concretos.',
        ['¿Por qué te interesa este puesto?', '¿Por qué querés trabajar en este país y no en otro?'],
        'Da un motivo profesional y muestra que averiguó algo del puesto o del país.', 'Decir solo que busca una vida mejor o un sueldo más alto.'),
      r('Un logro con ejemplo', 'medium', 'Contar una situación real con el método STAR: situación, tarea, acción y resultado.',
        ['Contame una situación en la que resolviste un problema en el trabajo.', '¿Qué hiciste vos exactamente y cómo terminó?'],
        'Ordena la historia, habla en primera persona y cierra con un resultado que se pueda medir o comprobar.', 'Hablar siempre de "nosotros" y no decir cómo terminó.'),
      r('Adaptación', 'medium', 'Mostrar cómo se adapta a otra cultura de trabajo y a otro idioma.',
        ['¿Qué hacés cuando no entendés una instrucción?', 'Contame de una vez que tuviste que adaptarte a un cambio grande.'],
        'Reconoce la dificultad y cuenta qué hace: pide que repitan, confirma con sus palabras, anota.', 'Decir que nunca tuvo problemas para adaptarse.'),
      r('Preguntas difíciles', 'hard', 'Responder con honestidad sobre debilidades, huecos en el CV y expectativas de sueldo.',
        ['¿Cuál es tu principal punto a mejorar?', '¿Qué expectativa salarial tenés?', '¿Qué preguntas tenés para nosotros?'],
        'Nombra una debilidad real y qué hace para mejorarla, da un rango de sueldo averiguado y hace al menos una pregunta.', 'Decir "soy demasiado perfeccionista" o "no tengo preguntas".')
    ]
  },
  {
    track: 'enfermeria', nombre: 'Enfermería',
    rondas: [
      r('Formación y experiencia clínica', 'easy', 'Resumir título, servicios donde trabajó y cantidad de pacientes a cargo.',
        ['¿En qué servicios trabajaste y cuántos pacientes tenías a cargo?', '¿En qué estado está el reconocimiento de tu título?'],
        'Precisa servicio, años, cantidad de pacientes y etapa del reconocimiento del título.', 'Hablar en general de "hospitales" sin decir servicio ni responsabilidades.'),
      r('Un turno de trabajo', 'easy', 'Describir la rutina de un turno, desde el pase hasta el registro.',
        ['Describime un turno típico desde que llegás.', '¿Qué información das en el pase de turno?'],
        'Sigue un orden: pase de turno, valoración, medicación, registros y comunicación con el equipo.', 'Olvidar los registros y el pase de turno.'),
      r('Prioridades', 'medium', 'Ordenar tareas según el riesgo del paciente.',
        ['Tenés tres pacientes que te llaman a la vez: uno con dolor en el pecho, otro que pide agua y otro que quiere ir al baño. ¿Qué hacés?', '¿Cuándo pedís ayuda?'],
        'Atiende primero el posible riesgo de vida, avisa al médico y delega o explica la espera a los demás.', 'Atender por orden de llamada o querer resolver todo sin pedir ayuda.'),
      r('Seguridad del paciente', 'medium', 'Explicar cómo previene errores de medicación y qué hace si ocurre uno.',
        ['¿Qué controlás antes de administrar una medicación?', '¿Qué harías si te das cuenta de que cometiste un error?'],
        'Verifica paciente, medicamento, dosis, vía y hora. Ante un error, avisa de inmediato, controla al paciente y lo registra.', 'Decir que nunca se equivocó o que lo resolvería sin informar.'),
      r('Familia enojada y equipo', 'hard', 'Manejar un conflicto con empatía y dentro de sus límites profesionales.',
        ['Un familiar te grita porque el médico no llega. ¿Qué le decís?', '¿Qué hacés si un médico te da una indicación que te parece insegura?'],
        'Escucha, no se defiende, da la información que le corresponde y busca al responsable. Ante la duda clínica, pregunta y confirma antes de actuar.', 'Dar un diagnóstico que no le corresponde o cumplir una indicación dudosa sin consultar.')
    ]
  },
  {
    track: 'cuidado_personas', nombre: 'Cuidado de personas (niños y mayores)',
    rondas: [
      r('Experiencia cuidando', 'easy', 'Contar a quién cuidó, por cuánto tiempo y con qué tareas.',
        ['¿A quién cuidaste y durante cuánto tiempo?', '¿Qué tareas hacías en un día normal?'],
        'Da situaciones concretas: cuántas personas, qué necesitaban y qué hacía. Ofrece referencias.', 'Decir solo "me gustan los niños" o "tengo paciencia".'),
      r('Rutina y autonomía', 'easy', 'Mostrar que organiza el día respetando los hábitos de la persona.',
        ['¿Cómo organizás el día de la persona que cuidás?', '¿Cómo ayudás sin hacer todo por ella?'],
        'Arma una rutina con horarios y deja que la persona haga lo que puede hacer sola.', 'Hacer todo por la persona para terminar más rápido.'),
      r('Una emergencia', 'medium', 'Explicar los pasos ante una caída, fiebre o atragantamiento.',
        ['La persona que cuidás se cae y le duele la cadera. ¿Qué hacés?', '¿Tenés formación en primeros auxilios?'],
        'Mantiene la calma, no la mueve si puede haber fractura, llama a emergencias (112 en la UE), avisa a la familia y lo anota.', 'Levantarla enseguida o avisar a la familia antes que a emergencias.'),
      r('Límites y confianza', 'medium', 'Mostrar criterio sobre privacidad, dinero y comunicación con la familia.',
        ['La familia te pide que des una medicación que no está en las indicaciones. ¿Qué hacés?', '¿Cómo mantenés informada a la familia?'],
        'Pide la indicación por escrito o consulta al médico, e informa de forma clara y regular.', 'Aceptar para no contradecir a la familia.'),
      r('Situaciones difíciles', 'hard', 'Responder con calma ante rechazo, llanto o agresividad.',
        ['La persona se niega a comer o a bañarse. ¿Qué hacés?', '¿Qué hacés cuando sentís que ya no tenés paciencia?'],
        'Busca la causa, ofrece opciones, no obliga y pide relevo si lo necesita.', 'Decir que nunca pierde la paciencia o que hay que obligar a la persona.')
    ]
  },
  {
    track: 'chofer_logistica', nombre: 'Chofer y logística',
    rondas: [
      r('Licencias y experiencia', 'easy', 'Precisar licencias, vehículos, rutas y años al volante.',
        ['¿Qué licencias tenés y qué vehículos manejaste?', '¿Hiciste rutas internacionales?'],
        'Nombra categoría de licencia, tipo de vehículo, tipo de carga y años. Aclara si tiene o está tramitando el CAP.', 'Decir "manejo de todo" sin precisar la categoría.'),
      r('Antes de salir', 'easy', 'Describir el control del vehículo, la carga y los documentos.',
        ['¿Qué revisás antes de salir a la ruta?', '¿Cómo asegurás la carga?'],
        'Sigue un orden: frenos, luces, neumáticos, niveles, sujeción de la carga y documentos.', 'Mencionar solo el combustible y las luces.'),
      r('Tiempos de conducción', 'medium', 'Mostrar que respeta los descansos aunque haya presión.',
        ['¿Conocés las reglas europeas de conducción y descanso?', 'Estás a 20 minutos del destino y llegaste al máximo de conducción. ¿Qué hacés?'],
        'Conoce la pausa de 45 minutos después de 4 horas y media de conducción, usa bien el tacógrafo, para y avisa.', 'Decir que sigue porque falta poco.'),
      r('Un imprevisto', 'medium', 'Resolver un retraso, una avería o un accidente comunicando a tiempo.',
        ['Tenés una avería en la ruta con una entrega urgente. ¿Qué hacés?', '¿Cómo avisás de un retraso al cliente?'],
        'Asegura el lugar, señaliza, avisa a la empresa con datos concretos y propone una solución.', 'Avisar recién cuando ya llegó tarde.'),
      r('Presión y conflictos', 'hard', 'Mantener la seguridad y el trato correcto bajo presión.',
        ['El jefe de tráfico te pide saltarte un descanso. ¿Qué respondés?', 'El cliente se niega a firmar la entrega. ¿Qué hacés?'],
        'Se niega con respeto y explica el motivo, propone otra opción y deja constancia del problema.', 'Aceptar para no tener problemas o discutir con el cliente.')
    ]
  },
  {
    track: 'construccion_oficios', nombre: 'Construcción y oficios',
    rondas: [
      r('Oficio y experiencia', 'easy', 'Precisar qué sabe hacer solo y qué hizo como ayudante.',
        ['¿Cuál es tu oficio y qué trabajos hacés sin supervisión?', 'Contame la última obra en la que trabajaste.'],
        'Nombra tareas, materiales, herramientas y tipo de obra. Distingue lo que domina de lo que está aprendiendo.', 'Decir "hago de todo".'),
      r('Herramientas y medidas', 'easy', 'Explicar una tarea del oficio paso a paso.',
        ['Explicame cómo hacés un trabajo típico de tu oficio, paso a paso.', '¿Sabés leer un plano?'],
        'Ordena los pasos, menciona medidas, materiales y control final. Es honesto sobre los planos.', 'Saltearse la preparación y el control de calidad.'),
      r('Seguridad en la obra', 'medium', 'Mostrar que usa protección y frena ante un riesgo.',
        ['¿Qué protección usás en tu trabajo?', 'Ves un andamio mal armado y te piden subir. ¿Qué hacés?'],
        'Nombra casco, calzado, arnés u otra protección según la tarea. No sube, avisa y espera la corrección.', 'Subir igual porque siempre se hizo así.'),
      r('Trabajo en equipo', 'medium', 'Contar cómo coordina con otros oficios y con el encargado.',
        ['Otro equipo se atrasó y no podés empezar. ¿Qué hacés?', '¿Cómo te entendés con compañeros que hablan otro idioma?'],
        'Avisa al encargado, busca otra tarea útil y confirma las instrucciones con gestos, dibujos o repitiendo.', 'Esperar sin avisar.'),
      r('Errores y plazos', 'hard', 'Hacerse cargo de un error y equilibrar rapidez con calidad.',
        ['Te das cuenta de que hiciste mal un trabajo que ya quedó tapado. ¿Qué hacés?', 'Te piden terminar en la mitad del tiempo. ¿Qué respondés?'],
        'Avisa aunque nadie lo haya visto, propone cómo arreglarlo y dice qué se puede hacer bien en ese plazo.', 'Ocultar el error o prometer un plazo imposible.')
    ]
  },
  {
    track: 'hoteleria_gastronomia', nombre: 'Hotelería y gastronomía',
    rondas: [
      r('Experiencia en el servicio', 'easy', 'Precisar puesto, tipo de local y volumen de trabajo.',
        ['¿En qué locales trabajaste y en qué puesto?', '¿Cuántas mesas, cubiertos o habitaciones atendías por turno?'],
        'Da cantidades, tipo de local y tareas concretas.', 'Decir "trabajé en un restaurante" sin más detalle.'),
      r('Atención al cliente', 'easy', 'Mostrar trato amable y capacidad de recomendar.',
        ['¿Cómo recibís a un cliente?', 'Un cliente te pide una recomendación. ¿Qué le decís?'],
        'Saluda, pregunta por gustos y alergias, y recomienda algo concreto.', 'Responder "todo es rico".'),
      r('Hora pico', 'medium', 'Organizarse con mucha demanda sin descuidar la calidad.',
        ['Es la hora de más trabajo y falta un compañero. ¿Cómo te organizás?', '¿Qué hacés si te equivocaste en un pedido?'],
        'Prioriza, avisa las demoras, pide apoyo y corrige el error enseguida con una disculpa.', 'Culpar a la cocina o al compañero.'),
      r('Higiene y alérgenos', 'medium', 'Explicar las normas básicas de higiene y el manejo de alergias.',
        ['¿Qué normas de higiene seguís?', 'Un cliente dice que es alérgico al maní. ¿Qué hacés?'],
        'Lavado de manos, temperaturas y separación de alimentos. Con la alergia, consulta a cocina y no supone.', 'Decir que el plato "seguro no tiene" sin confirmarlo.'),
      r('Un reclamo fuerte', 'hard', 'Resolver un reclamo sin discutir y dentro de lo que puede ofrecer.',
        ['Un huésped grita en la recepción porque su habitación no está lista. ¿Qué hacés?', '¿Qué hacés si el cliente no tiene razón?'],
        'Escucha, se disculpa por la molestia, ofrece una solución concreta y llama al encargado si hace falta.', 'Discutir quién tiene razón o prometer algo que no puede cumplir.')
    ]
  },
  {
    track: 'limpieza_mantenimiento', nombre: 'Limpieza y mantenimiento',
    rondas: [
      r('Experiencia', 'easy', 'Precisar tipo de lugar, tareas y horarios.',
        ['¿Qué lugares limpiaste: casas, oficinas, hospitales, hoteles?', '¿Qué horarios podés hacer?'],
        'Distingue los tipos de limpieza y da su disponibilidad real.', 'Decir "limpiar es fácil, sé hacer todo".'),
      r('Orden de trabajo', 'easy', 'Explicar cómo organiza la limpieza de un espacio.',
        ['¿En qué orden limpiás una oficina o una habitación?', '¿Cómo sabés que quedó bien?'],
        'Va de arriba hacia abajo y de lo más limpio a lo más sucio, y revisa al final.', 'Empezar por el piso.'),
      r('Productos y seguridad', 'medium', 'Mostrar que usa los productos químicos con cuidado.',
        ['¿Qué productos usás y qué cuidados tenés?', '¿Qué productos no hay que mezclar nunca?'],
        'Lee las etiquetas, usa guantes, ventila y nunca mezcla lavandina con ácidos ni con amoníaco.', 'Decir que mezcla productos para que limpien mejor.'),
      r('Confianza', 'medium', 'Mostrar honestidad con objetos y espacios ajenos.',
        ['Encontrás dinero en el piso de una oficina vacía. ¿Qué hacés?', 'Rompés algo sin querer y nadie te vio. ¿Qué hacés?'],
        'Lo entrega o avisa enseguida, y deja constancia.', 'Dejarlo pasar porque nadie lo vio.'),
      r('Cambios y quejas', 'hard', 'Responder a una queja y a un pedido extra con buen trato y límites claros.',
        ['El cliente dice que el baño quedó sucio y vos lo limpiaste. ¿Qué hacés?', 'Te piden una tarea que no está en tu contrato. ¿Qué respondés?'],
        'Va a mirar, lo corrige y, si el pedido excede su tarea, lo consulta con su encargado.', 'Ofenderse o aceptar siempre todo.')
    ]
  },
  {
    track: 'programacion_tecnologia', nombre: 'Programación y tecnología',
    rondas: [
      r('Perfil técnico', 'easy', 'Resumir tecnologías, tipo de proyectos y rol en el equipo.',
        ['Contame en qué proyectos trabajaste y qué hacías vos.', '¿Con qué tecnologías te sentís más cómodo?'],
        'Une tecnología con resultado: qué construyó, para quién y qué parte fue suya.', 'Recitar una lista de tecnologías sin contexto.'),
      r('Un proyecto propio', 'easy', 'Explicar un proyecto a alguien que no es técnico.',
        ['Explicame un proyecto tuyo como si yo no fuera técnico.', '¿Qué cambiarías si lo hicieras de nuevo?'],
        'Empieza por el problema, evita la jerga y reconoce qué mejoraría.', 'Entrar en detalles técnicos sin decir para qué servía.'),
      r('Resolver un error', 'medium', 'Describir un método para encontrar y corregir una falla.',
        ['Contame el error más difícil que resolviste.', 'Producción está caída y no sabés por qué. ¿Qué hacés primero?'],
        'Reproduce, revisa registros y últimos cambios, vuelve atrás si hace falta, comunica y después previene.', 'Cambiar cosas al azar hasta que funcione.'),
      r('Calidad y equipo', 'medium', 'Mostrar criterio sobre pruebas, revisión de código y desacuerdos.',
        ['¿Cómo te asegurás de que tu código funciona?', 'Un compañero rechaza tu propuesta técnica. ¿Qué hacés?'],
        'Habla de pruebas y revisiones con ejemplos, y resuelve el desacuerdo con datos.', 'Decir que no hace pruebas por falta de tiempo.'),
      r('Decisiones difíciles', 'hard', 'Justificar una decisión con ventajas, costos y riesgos.',
        ['Te piden una función en la mitad del tiempo que necesitás. ¿Qué proponés?', '¿Cuándo dejarías deuda técnica a propósito?'],
        'Propone recortar el alcance, explica los riesgos y deja escrito qué queda pendiente.', 'Aceptar sin avisar el riesgo o negarse sin dar alternativas.')
    ]
  }
];

/**
 * Rúbricas propuestas. Los nombres de criterio son los que ya devuelve Alex IO en /end.
 * Se puntúa de 0 a 10; las descripciones evitan que el puntaje dependa del humor del modelo.
 */
export const RUBRICAS = {
  coach: {
    regla: 'Se evalúa lo que la persona dijo, no cómo se siente: no se infieren nervios, seguridad ni emociones. Los errores de idioma solo cuentan en comunicación. Con menos de 3 respuestas, avisar que el puntaje es provisorio.',
    criterios: {
      contenido_relevancia: ['No responde la pregunta', 'Responde en general, sin ejemplos', 'Responde con ejemplos del puesto', 'Responde con ejemplos, datos y relación directa con el puesto'],
      estructura_star: ['Ideas sueltas', 'Hay situación, pero falta la acción o el resultado', 'Situación, acción y resultado, con algún hueco', 'Historia completa, ordenada y con un resultado comprobable'],
      comunicacion_claridad: ['No se entiende', 'Se entiende con esfuerzo o es demasiado largo', 'Claro, con algún rodeo', 'Claro, directo y de largo adecuado'],
      manejo_objeciones: ['Evita la pregunta difícil', 'Responde con una frase hecha', 'Responde con honestidad', 'Responde con honestidad y muestra qué aprendió o qué haría']
    }
  },
  tutor: {
    regla: 'Se evalúa según el nivel de la lección: un A1 correcto puede sacar 9. No se penaliza el acento ni un error que el nivel todavía no enseñó.',
    criterios: {
      vocabulario: ['No alcanza para responder', 'Básico y repetido', 'Suficiente para el tema', 'Preciso y variado para el nivel'],
      gramatica: ['Los errores impiden entender', 'Muchos errores en lo que enseña la lección', 'Errores aislados', 'Usa bien la estructura de la lección'],
      fluidez_comunicacion: ['Palabras sueltas', 'Frases cortas que dependen de la ayuda', 'Mantiene la conversación', 'Responde, agrega información y pregunta'],
      comprension: ['No entiende las preguntas', 'Entiende con repeticiones o traducción', 'Entiende lo principal', 'Entiende todo y reacciona a los detalles']
    }
  }
};
// Rangos de cada descripción, en el mismo orden.
export const RANGOS = ['0–3', '4–6', '7–8', '9–10'];
