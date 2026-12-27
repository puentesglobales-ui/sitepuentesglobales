/**
 * Oficios y profesiones calificadas. Segunda parte del diccionario (services/profesiones.js),
 * en formato corto: una línea por idioma, términos separados por "|", del más común al menos.
 * Los títulos son los que usan los avisos de cada país, no una traducción literal.
 */
const LISTA = [
  ['soldador/soldadora', 'soldador|soldadora|soldadura|soldador tig|soldador mig', {
    es: 'soldador|soldadora', en: 'welder|fabricator welder|TIG welder|MIG welder', de: 'Schweißer|WIG-Schweißer|MAG-Schweißer', nl: 'lasser', fr: 'soudeur|chaudronnier soudeur', it: 'saldatore', pl: 'spawacz', pt: 'soldador', no: 'sveiser' }],
  ['carpintero/carpintera', 'carpintero|carpintera|carpinteria|ebanista', {
    es: 'carpintero|ebanista', en: 'carpenter|joiner|cabinet maker', de: 'Tischler|Schreiner|Zimmerer', nl: 'timmerman|meubelmaker', fr: 'menuisier|charpentier', it: 'falegname|carpentiere', pl: 'stolarz|cieśla', pt: 'carpinteiro|marceneiro', no: 'tømrer|snekker' }],
  ['tornero/fresador CNC', 'tornero|fresador|tornero cnc|operador cnc|programador cnc|matricero', {
    es: 'tornero|fresador|operador CNC', en: 'CNC machinist|machinist|CNC operator|toolmaker', de: 'Zerspanungsmechaniker|CNC-Fräser|CNC-Dreher|Werkzeugmechaniker', nl: 'CNC draaier|CNC frezer|verspaner', fr: 'tourneur|fraiseur|usineur', it: 'tornitore|fresatore|operatore CNC', pl: 'operator CNC|tokarz|frezer', pt: 'torneiro mecânico|operador CNC', no: 'CNC-operatør|maskinist' }],
  ['técnico en refrigeración y climatización', 'tecnico en refrigeracion|refrigeracion|tecnico en aire acondicionado|tecnico hvac|climatizacion|frigorista', {
    es: 'frigorista|técnico de climatización|técnico de refrigeración', en: 'HVAC technician|refrigeration technician|refrigeration engineer|refrigeration mechanic', de: 'Kältetechniker|Mechatroniker für Kältetechnik|Anlagenmechaniker', nl: 'koeltechnicus|koelmonteur', fr: 'frigoriste|technicien CVC', it: 'frigorista|tecnico HVAC', pl: 'chłodnik|monter klimatyzacji', pt: 'técnico de refrigeração', no: 'kuldemontør|kuldetekniker' }],
  ['mecánico industrial / técnico de mantenimiento', 'mecanico industrial|tecnico de mantenimiento|mantenimiento industrial|mantenimiento|ajustador mecanico', {
    es: 'técnico de mantenimiento|mecánico industrial', en: 'maintenance technician|industrial mechanic|millwright|maintenance fitter', de: 'Industriemechaniker|Instandhalter|Betriebsschlosser', nl: 'onderhoudsmonteur', fr: 'technicien de maintenance|mécanicien industriel', it: 'manutentore|manutentore meccanico', pl: 'mechanik utrzymania ruchu|ślusarz', pt: 'técnico de manutenção|mecânico industrial', no: 'industrimekaniker|vedlikeholdstekniker' }],
  ['técnico electromecánico / mecatrónica', 'electromecanico|tecnico electromecanico|mecatronica|tecnico en mecatronica|automatizacion', {
    es: 'electromecánico|técnico electromecánico', en: 'electromechanical technician|mechatronics technician|automation technician', de: 'Mechatroniker|Elektromechaniker|Automatisierungstechniker', nl: 'elektromonteur|mechatronicus', fr: 'électromécanicien|automaticien', it: 'elettromeccanico|meccatronico', pl: 'elektromechanik|automatyk', pt: 'eletromecânico|técnico em mecatrônica', no: 'automatiker|elektromekaniker' }],
  ['operador/operadora de grúa', 'operador de grua|gruista|gruero|operadora de grua', {
    es: 'gruista|operador de grúa', en: 'crane operator', de: 'Kranführer|Kranfahrer', nl: 'kraanmachinist', fr: 'grutier', it: 'gruista', pl: 'operator żurawia|dźwigowy', pt: 'operador de guindaste', no: 'kranfører' }],
  ['operador/operadora de maquinaria pesada', 'operador de maquinaria pesada|maquinista|operador de excavadora|retroexcavadora|operador de maquinas viales', {
    es: 'operador de maquinaria|maquinista de excavadora', en: 'heavy equipment operator|excavator operator|plant operator', de: 'Baggerfahrer|Baumaschinenführer', nl: 'machinist grondverzet', fr: "conducteur d'engins", it: 'escavatorista|operatore macchine movimento terra', pl: 'operator koparki', pt: 'operador de máquinas pesadas', no: 'maskinfører|anleggsmaskinfører' }],
  ['pintor/pintora', 'pintor|pintora|pintor de obra|pintor de casas', {
    es: 'pintor|pintora', en: 'painter|painter decorator', de: 'Maler|Lackierer|Maler und Lackierer', nl: 'schilder', fr: 'peintre en bâtiment', it: 'imbianchino|verniciatore', pl: 'malarz|lakiernik', pt: 'pintor', no: 'maler' }],
  ['techador/techadora', 'techador|techista|techos|impermeabilizador', {
    es: 'techador|tejador', en: 'roofer', de: 'Dachdecker', nl: 'dakdekker', fr: 'couvreur', it: 'copritetto|lattoniere', pl: 'dekarz', pt: 'telhadista', no: 'taktekker' }],
  ['instalador/instaladora solar', 'instalador solar|instalador de paneles solares|paneles solares|energia solar', {
    es: 'instalador fotovoltaico|instalador solar', en: 'solar installer|solar panel installer', de: 'Solarteur|Photovoltaik Monteur', nl: 'zonnepanelen monteur', fr: 'installateur photovoltaïque', it: 'installatore fotovoltaico', pl: 'monter fotowoltaiki', pt: 'instalador fotovoltaico', no: 'solcellemontør' }],
  ['arquitecto/arquitecta', 'arquitecto|arquitecta|arquitectura', {
    es: 'arquitecto|arquitecta', en: 'architect|architectural designer', de: 'Architekt|Architektin|Bauzeichner', nl: 'architect|bouwkundig tekenaar', fr: 'architecte', it: 'architetto', pl: 'architekt', pt: 'arquiteto', no: 'arkitekt' }, true,
    // En informática "architect" es otro trabajo.
    ['software', 'solution architect', 'solutions architect', 'cloud', 'blockchain', 'data architect', 'enterprise architect', 'system architect', 'systems architect', 'security architect', 'IT-Architekt', 'Softwarearchitekt']],
  ['ingeniero/ingeniera civil', 'ingeniero civil|ingeniera civil|ingenieria civil|ingeniero estructural', {
    es: 'ingeniero civil|ingeniero de caminos', en: 'civil engineer|structural engineer|site engineer', de: 'Bauingenieur|Bauleiter|Tragwerksplaner', nl: 'civiel ingenieur|constructeur', fr: 'ingénieur génie civil|ingénieur structure', it: 'ingegnere civile|ingegnere strutturista', pl: 'inżynier budowy|konstruktor budowlany', pt: 'engenheiro civil', no: 'byggingeniør' }, true],
  ['ingeniero/ingeniera mecánico', 'ingeniero mecanico|ingeniera mecanica|ingenieria mecanica', {
    es: 'ingeniero mecánico', en: 'mechanical engineer|mechanical design engineer', de: 'Maschinenbauingenieur|Konstrukteur|Entwicklungsingenieur', nl: 'werktuigbouwkundig ingenieur|werktuigbouwkundige', fr: 'ingénieur mécanique', it: 'ingegnere meccanico|progettista meccanico', pl: 'inżynier mechanik|konstruktor mechanik', pt: 'engenheiro mecânico', no: 'maskiningeniør' }, true],
  ['ingeniero/ingeniera eléctrico', 'ingeniero electrico|ingeniera electrica|ingenieria electrica|ingeniero electronico', {
    es: 'ingeniero eléctrico|ingeniero electrónico', en: 'electrical engineer|electronics engineer', de: 'Elektroingenieur|Ingenieur Elektrotechnik', nl: 'elektrotechnisch ingenieur|elektrotechnicus', fr: 'ingénieur électrique|ingénieur électronique', it: 'ingegnere elettrico|ingegnere elettronico', pl: 'inżynier elektryk|projektant elektryk', pt: 'engenheiro eletricista', no: 'elektroingeniør' }, true],
  ['contador/contadora', 'contador|contadora|contable|contabilidad|contador publico', {
    es: 'contable|contador', en: 'accountant|bookkeeper|financial accountant', de: 'Buchhalter|Finanzbuchhalter|Bilanzbuchhalter', nl: 'accountant|boekhouder', fr: 'comptable', it: 'contabile|ragioniere', pl: 'księgowy|księgowa', pt: 'contador|contabilista', no: 'regnskapsfører|regnskapsmedarbeider' }],
  ['analista de datos', 'analista de datos|cientifico de datos|cientifica de datos|data analyst|data scientist|ingeniero de datos', {
    es: 'analista de datos|científico de datos|data analyst', en: 'data analyst|data scientist|data engineer', de: 'Data Analyst|Datenanalyst|Data Scientist', nl: 'data analist|data analyst|data scientist', fr: 'analyste de données|data analyst|data scientist', it: 'data analyst|data scientist|analista dati', pl: 'analityk danych|data scientist', pt: 'analista de dados|cientista de dados', no: 'dataanalytiker|data scientist' }],
  ['administrador/administradora de sistemas', 'administrador de sistemas|administradora de sistemas|soporte tecnico|redes|devops|ciberseguridad', {
    es: 'administrador de sistemas|técnico de sistemas|devops', en: 'systems administrator|network engineer|devops engineer|IT support', de: 'Systemadministrator|Fachinformatiker|DevOps Engineer', nl: 'systeembeheerder|devops engineer', fr: 'administrateur systèmes|technicien informatique', it: 'sistemista|amministratore di sistema', pl: 'administrator systemów|devops', pt: 'administrador de sistemas|analista de suporte', no: 'systemadministrator|driftstekniker' }],
  ['jefe/jefa de proyecto', 'jefe de proyecto|jefa de proyecto|project manager|gestor de proyectos|gerente de proyectos', {
    es: 'jefe de proyecto|project manager', en: 'project manager|construction manager', de: 'Projektleiter|Projektmanager', nl: 'projectleider|projectmanager', fr: 'chef de projet|conducteur de travaux', it: 'project manager|responsabile di progetto', pl: 'kierownik projektu|project manager', pt: 'gerente de projetos', no: 'prosjektleder' }],
  ['farmacéutico/farmacéutica', 'farmaceutico|farmaceutica|farmacia', {
    es: 'farmacéutico|farmacéutica', en: 'pharmacist', de: 'Apotheker|Apothekerin|PTA', nl: 'apotheker', fr: 'pharmacien', it: 'farmacista', pl: 'farmaceuta', pt: 'farmacêutico', no: 'farmasøyt' }, true],
  ['odontólogo/odontóloga', 'odontologo|odontologa|dentista|odontologia', {
    es: 'odontólogo|dentista', en: 'dentist|dental surgeon', de: 'Zahnarzt|Zahnärztin', nl: 'tandarts', fr: 'chirurgien-dentiste|dentiste', it: 'odontoiatra|dentista', pl: 'lekarz dentysta|stomatolog', pt: 'dentista|cirurgião-dentista', no: 'tannlege' }, true],
  ['veterinario/veterinaria', 'veterinario|veterinaria|medico veterinario|medica veterinaria', {
    es: 'veterinario|veterinaria', en: 'veterinarian|veterinary surgeon', de: 'Tierarzt|Tierärztin', nl: 'dierenarts', fr: 'vétérinaire', it: 'medico veterinario|veterinario', pl: 'lekarz weterynarii|weterynarz', pt: 'médico veterinário|veterinário', no: 'veterinær' }, true],
  ['psicólogo/psicóloga', 'psicologo|psicologa|psicologia', {
    es: 'psicólogo|psicóloga', en: 'psychologist', de: 'Psychologe|Psychologin|Psychotherapeut', nl: 'psycholoog', fr: 'psychologue', it: 'psicologo|psicologa', pl: 'psycholog', pt: 'psicólogo', no: 'psykolog' }, true],
  ['matrona / obstetra', 'matrona|partera|obstetra|obstetrica', {
    es: 'matrona', en: 'midwife', de: 'Hebamme', nl: 'verloskundige', fr: 'sage-femme', it: 'ostetrica', pl: 'położna', pt: 'enfermeira obstetra|obstetriz', no: 'jordmor' }, true],
  ['técnico/técnica de laboratorio', 'tecnico de laboratorio|tecnica de laboratorio|laboratorista|bioquimico|bioquimica', {
    es: 'técnico de laboratorio', en: 'laboratory technician|medical laboratory scientist|lab technician', de: 'Medizinischer Technologe|Laborant|Chemielaborant', nl: 'laborant|analist laboratorium', fr: 'technicien de laboratoire', it: 'tecnico di laboratorio', pl: 'laborant|diagnosta laboratoryjny', pt: 'técnico de laboratório', no: 'bioingeniør|laboratorietekniker' }, true],
  ['técnico/técnica en radiología', 'tecnico radiologo|tecnica radiologa|radiologia|tecnico en radiologia|radiologo', {
    es: 'técnico de radiología|técnico en radiodiagnóstico', en: 'radiographer|radiologic technologist|radiology technician', de: 'Radiologietechnologe|MTRA|MTR', nl: 'radiodiagnostisch laborant', fr: 'manipulateur radio', it: 'tecnico di radiologia|TSRM', pl: 'technik elektroradiologii|elektroradiolog', pt: 'técnico em radiologia', no: 'radiograf' }, true],
  ['docente / profesor', 'docente|profesor|profesora|maestro|maestra|maestra jardinera', {
    es: 'profesor|maestro|docente', en: 'teacher|early childhood teacher|secondary teacher', de: 'Lehrer|Lehrkraft|Erzieher', nl: 'leraar|docent|leerkracht', fr: 'enseignant|professeur', it: 'insegnante|docente', pl: 'nauczyciel', pt: 'professor', no: 'lærer|barnehagelærer' }, true]
];

const dividir = t => t.split('|');

export const PROFESIONES_CALIFICADAS = LISTA.map(([titulo, claves, terminos, regulada, excluir]) => ({
  titulo,
  ...(regulada ? { regulada: true } : {}),
  ...(excluir ? { excluir } : {}),
  claves: dividir(claves),
  terminos: Object.fromEntries(Object.entries(terminos).map(([idioma, t]) => [idioma, dividir(t)]))
}));

/** Noruego para las profesiones del diccionario principal, por su primera clave. */
export const NORUEGO = {
  enfermera: ['sykepleier'], cuidadora: ['helsefagarbeider', 'omsorgsarbeider', 'pleieassistent'], chofer: ['sjåfør', 'lastebilsjåfør', 'yrkessjåfør'],
  limpiadora: ['renholder', 'renholdsarbeider'], programador: ['utvikler', 'programmerer', 'systemutvikler'], electricista: ['elektriker'],
  medico: ['lege', 'overlege', 'fastlege'], mecanico: ['mekaniker', 'bilmekaniker'], albanil: ['murer', 'bygningsarbeider', 'betongarbeider'],
  plomero: ['rørlegger'], 'operario de almacen': ['lagermedarbeider', 'lagerarbeider'], recepcionista: ['resepsjonist'], vendedor: ['selger', 'butikkmedarbeider'],
  'trabajador agricola': ['gårdsarbeider', 'gartner'], ninera: ['barnepasser', 'barnehageassistent'], fisioterapeuta: ['fysioterapeut'],
  cocinero: ['kokk', 'kjøkkenassistent'], camarero: ['servitør', 'bartender'], ingeniero: ['ingeniør', 'prosjektingeniør'],
  administrativo: ['administrasjonsmedarbeider', 'sekretær', 'kontormedarbeider']
};
