/**
 * Diccionario propio de las profesiones más buscadas por los candidatos, con los
 * nombres que usan las ofertas de cada país. Tiene prioridad sobre ESCO, que en
 * algunos casos elige mal (en ESCO, "enfermero/enfermera" es el nombre en español
 * de "phlebotomist", y "limpieza" lleva a "toilet attendant").
 *
 * Para agregar una profesión: sumar una entrada con todas las formas en español en
 * `claves` (sin tildes ni mayúsculas no hace falta: se normaliza) y los términos que
 * aparecen en los títulos de las ofertas de cada idioma, del más común al menos común.
 */
import { normalizar } from './destinos.js';
import { PROFESIONES_CALIFICADAS, NORUEGO } from './profesionesCalificadas.js';
import { PROFESIONES_GENERALES, PORTUGUES } from './profesionesGenerales.js';

export const PROFESIONES = [
  {
    titulo: 'enfermero/enfermera', regulada: true,
    claves: ['enfermera', 'enfermero', 'enfermeria', 'licenciada en enfermeria', 'licenciado en enfermeria'],
    terminos: {
      es: ['enfermera', 'enfermero', 'enfermería'],
      en: ['nurse', 'registered nurse', 'staff nurse', 'nursing'],
      de: ['Pflegefachkraft', 'Krankenpfleger', 'Krankenschwester', 'Pflegefachfrau', 'Pflegefachmann'],
      nl: ['verpleegkundige'],
      fr: ['infirmier', 'infirmière'],
      it: ['infermiere', 'infermiera'],
      pl: ['pielęgniarka', 'pielęgniarz']
    }
  },
  {
    titulo: 'cuidador/cuidadora de personas mayores',
    claves: ['cuidadora', 'cuidador', 'cuidadora de ancianos', 'cuidador de ancianos', 'cuidadora de adultos mayores', 'cuidador de personas mayores', 'cuidadora de personas mayores', 'auxiliar de geriatria', 'geriatria'],
    terminos: {
      es: ['cuidadora', 'cuidador', 'auxiliar de geriatría', 'gerocultor'],
      en: ['care worker', 'carer', 'care assistant', 'support worker', 'caregiver'],
      de: ['Altenpfleger', 'Altenpflegehelfer', 'Pflegehelfer', 'Betreuungskraft', 'Pflegeassistent'],
      nl: ['verzorgende', 'zorgmedewerker', 'helpende zorg'],
      fr: ['aide-soignant', 'auxiliaire de vie', 'aide à domicile'],
      it: ['badante', 'operatore socio sanitario', 'OSS'],
      pl: ['opiekunka', 'opiekun osób starszych']
    }
  },
  {
    titulo: 'chofer/conductor',
    claves: ['chofer', 'chofer de camion', 'camionero', 'conductor', 'conductora', 'conductor de camion', 'transportista', 'repartidor', 'repartidora'],
    terminos: {
      es: ['conductor', 'chófer', 'camionero', 'repartidor'],
      en: ['driver', 'HGV driver', 'delivery driver', 'truck driver', 'van driver'],
      de: ['Fahrer', 'Berufskraftfahrer', 'LKW-Fahrer', 'Kraftfahrer', 'Auslieferungsfahrer'],
      nl: ['chauffeur', 'vrachtwagenchauffeur', 'bezorger'],
      fr: ['chauffeur', 'conducteur', 'chauffeur-livreur', 'chauffeur poids lourd'],
      it: ['autista', 'camionista', 'corriere'],
      pl: ['kierowca']
    }
  },
  {
    titulo: 'limpiador/limpiadora',
    claves: ['limpieza', 'limpiador', 'limpiadora', 'personal de limpieza', 'operario de limpieza', 'operaria de limpieza', 'camarera de piso', 'camarera de pisos'],
    terminos: {
      es: ['limpiador', 'limpiadora', 'limpieza', 'camarera de pisos'],
      en: ['cleaner', 'cleaning operative', 'housekeeper', 'room attendant'],
      de: ['Reinigungskraft', 'Gebäudereiniger', 'Zimmermädchen', 'Raumpfleger'],
      nl: ['schoonmaker', 'schoonmaakmedewerker', 'huishoudelijk medewerker'],
      fr: ['agent d\'entretien', 'agent de nettoyage', 'femme de chambre'],
      it: ['addetto alle pulizie', 'cameriera ai piani'],
      pl: ['sprzątaczka', 'pracownik sprzątający', 'pokojówka']
    }
  },
  {
    titulo: 'programador/desarrollador de software',
    claves: ['programador', 'programadora', 'desarrollador', 'desarrolladora', 'desarrollador de software', 'developer', 'ingeniero de software', 'ingeniera de software', 'programador web', 'desarrollador web'],
    terminos: {
      es: ['programador', 'desarrollador', 'developer'],
      en: ['software developer', 'software engineer', 'developer', 'programmer'],
      de: ['Softwareentwickler', 'Entwickler', 'Programmierer', 'Software Engineer'],
      nl: ['softwareontwikkelaar', 'developer', 'programmeur'],
      fr: ['développeur', 'ingénieur logiciel', 'développeuse'],
      it: ['sviluppatore', 'programmatore', 'software engineer'],
      pl: ['programista', 'developer']
    }
  },
  {
    titulo: 'electricista',
    claves: ['electricista', 'tecnico electricista', 'instalador electricista'],
    terminos: {
      es: ['electricista'],
      en: ['electrician', 'electrical engineer'],
      de: ['Elektriker', 'Elektroniker', 'Elektroinstallateur'],
      nl: ['elektricien', 'elektromonteur'],
      fr: ['électricien'],
      it: ['elettricista'],
      pl: ['elektryk']
    }
  },
  {
    titulo: 'médico/médica', regulada: true,
    claves: ['medico', 'medica', 'doctor', 'doctora', 'medico general', 'medica general'],
    // En EE. UU. "Doctor of Physical Therapy" es el título de un fisioterapeuta.
    excluir: ['DPT', 'physical therapy', 'physical therapist', 'chiropractic', "physician's office"],
    terminos: {
      es: ['médico', 'médica', 'facultativo'],
      en: ['doctor', 'physician', 'GP', 'medical officer'],
      de: ['Arzt', 'Ärztin', 'Assistenzarzt', 'Facharzt'],
      nl: ['arts', 'huisarts', 'basisarts'],
      fr: ['médecin'],
      it: ['medico'],
      pl: ['lekarz']
    }
  },
  {
    titulo: 'mecánico/mecánica',
    claves: ['mecanico', 'mecanica', 'mecanico automotriz', 'mecanico de autos'],
    terminos: {
      es: ['mecánico', 'mecánica'],
      en: ['mechanic', 'vehicle technician', 'motor mechanic'],
      de: ['Mechaniker', 'Kfz-Mechatroniker', 'Mechatroniker'],
      nl: ['monteur', 'automonteur', 'mechanicus'],
      fr: ['mécanicien'],
      it: ['meccanico'],
      pl: ['mechanik']
    }
  },
  {
    titulo: 'albañil / obrero de la construcción',
    claves: ['albanil', 'obrero', 'obrero de la construccion', 'peon de construccion', 'construccion'],
    terminos: {
      es: ['albañil', 'peón de construcción', 'oficial de obra'],
      en: ['construction worker', 'bricklayer', 'labourer', 'groundworker'],
      de: ['Maurer', 'Bauhelfer', 'Bauarbeiter', 'Hochbaufacharbeiter'],
      nl: ['metselaar', 'bouwvakker', 'grondwerker'],
      fr: ['maçon', 'ouvrier du bâtiment', 'manœuvre'],
      it: ['muratore', 'manovale', 'operaio edile'],
      pl: ['murarz', 'pracownik budowlany']
    }
  },
  {
    titulo: 'plomero/fontanero',
    claves: ['plomero', 'fontanero', 'gasista', 'plomeria', 'fontaneria'],
    terminos: {
      es: ['fontanero', 'plomero'],
      en: ['plumber', 'heating engineer'],
      de: ['Installateur', 'Anlagenmechaniker SHK', 'Klempner'],
      nl: ['loodgieter', 'installatiemonteur'],
      fr: ['plombier', 'chauffagiste'],
      it: ['idraulico'],
      pl: ['hydraulik']
    }
  },
  {
    titulo: 'operario/operaria de almacén',
    claves: ['almacen', 'operario de almacen', 'operaria de almacen', 'mozo de almacen', 'deposito', 'logistica', 'preparador de pedidos', 'carretillero', 'autoelevadorista'],
    terminos: {
      es: ['mozo de almacén', 'operario de almacén', 'preparador de pedidos', 'carretillero'],
      en: ['warehouse operative', 'warehouse worker', 'picker', 'forklift driver'],
      de: ['Lagerhelfer', 'Lagerist', 'Kommissionierer', 'Staplerfahrer', 'Fachkraft für Lagerlogistik'],
      nl: ['magazijnmedewerker', 'orderpicker', 'heftruckchauffeur'],
      fr: ['préparateur de commandes', 'cariste', 'magasinier'],
      it: ['magazziniere', 'carrellista'],
      pl: ['magazynier', 'operator wózka widłowego']
    }
  },
  {
    titulo: 'recepcionista',
    claves: ['recepcionista', 'recepcion', 'recepcionista de hotel'],
    terminos: {
      es: ['recepcionista'],
      en: ['receptionist', 'front desk'],
      de: ['Rezeptionist', 'Empfangsmitarbeiter', 'Rezeption'],
      nl: ['receptionist', 'receptioniste'],
      fr: ['réceptionniste'],
      it: ['receptionist', 'addetto al ricevimento'],
      pl: ['recepcjonista', 'recepcjonistka']
    }
  },
  {
    titulo: 'vendedor/vendedora',
    claves: ['vendedor', 'vendedora', 'dependiente', 'dependienta', 'cajero', 'cajera', 'comercio', 'atencion al cliente'],
    terminos: {
      es: ['dependiente', 'vendedor', 'cajero', 'atención al cliente'],
      en: ['sales assistant', 'retail assistant', 'cashier', 'customer service'],
      de: ['Verkäufer', 'Verkaufsberater', 'Kassierer', 'Kundenservice'],
      nl: ['verkoper', 'verkoopmedewerker', 'kassamedewerker', 'klantenservice'],
      fr: ['vendeur', 'conseiller de vente', 'caissier'],
      it: ['commesso', 'addetto vendite', 'cassiere'],
      pl: ['sprzedawca', 'kasjer']
    }
  },
  {
    titulo: 'trabajador/trabajadora agrícola',
    claves: ['agricultura', 'peon agricola', 'jornalero', 'jornalera', 'recolector', 'recolectora', 'temporero', 'temporera', 'trabajador agricola'],
    terminos: {
      es: ['peón agrícola', 'recolector', 'temporero'],
      en: ['farm worker', 'agricultural worker', 'fruit picker'],
      de: ['Erntehelfer', 'Landarbeiter', 'Saisonarbeitskraft'],
      nl: ['oogstmedewerker', 'agrarisch medewerker', 'seizoenswerker'],
      fr: ['ouvrier agricole', 'saisonnier agricole', 'cueilleur'],
      it: ['bracciante agricolo', 'operaio agricolo'],
      pl: ['pracownik rolny', 'zbieracz']
    }
  },
  {
    titulo: 'niñero/niñera',
    claves: ['niñera', 'niñero', 'nana', 'cuidadora de niños', 'cuidador de niños', 'babysitter', 'canguro'],
    terminos: {
      es: ['niñera', 'cuidadora de niños', 'canguro'],
      en: ['nanny', 'childminder', 'babysitter', 'mother\'s help'],
      de: ['Kinderbetreuer', 'Kinderbetreuerin', 'Kindermädchen', 'Nanny', 'Tagesmutter'],
      nl: ['nanny', 'oppas', 'gastouder'],
      fr: ['nounou', 'garde d\'enfants', 'assistante maternelle'],
      it: ['babysitter', 'tata'],
      pl: ['niania', 'opiekunka do dziecka']
    }
  },
  {
    titulo: 'fisioterapeuta', regulada: true,
    claves: ['fisioterapeuta', 'kinesiologo', 'kinesiologa', 'kinesiologia', 'fisioterapia'],
    terminos: {
      es: ['fisioterapeuta'],
      en: ['physiotherapist', 'physical therapist'],
      de: ['Physiotherapeut', 'Physiotherapeutin'],
      nl: ['fysiotherapeut'],
      fr: ['kinésithérapeute'],
      it: ['fisioterapista'],
      pl: ['fizjoterapeuta']
    }
  },
  {
    titulo: 'cocinero/cocinera',
    claves: ['cocinero', 'cocinera', 'chef', 'ayudante de cocina', 'cocina'],
    terminos: {
      es: ['cocinero', 'cocinera', 'ayudante de cocina'],
      en: ['cook', 'chef', 'kitchen assistant', 'line cook'],
      de: ['Koch', 'Köchin', 'Küchenhilfe', 'Jungkoch'],
      nl: ['kok', 'keukenhulp'],
      fr: ['cuisinier', 'commis de cuisine'],
      it: ['cuoco', 'aiuto cuoco'],
      pl: ['kucharz', 'pomoc kuchenna']
    }
  },
  {
    titulo: 'camarero/camarera',
    claves: ['camarero', 'camarera', 'mozo', 'moza', 'mesero', 'mesera', 'mozo de restaurante', 'barman'],
    terminos: {
      es: ['camarero', 'camarera', 'ayudante de camarero'],
      en: ['waiter', 'waitress', 'server', 'bartender'],
      de: ['Kellner', 'Kellnerin', 'Servicekraft', 'Servicemitarbeiter'],
      nl: ['ober', 'bediening', 'horecamedewerker'],
      fr: ['serveur', 'serveuse', 'barman'],
      it: ['cameriere', 'cameriera', 'barista'],
      pl: ['kelner', 'kelnerka']
    }
  },
  {
    titulo: 'ingeniero/ingeniera',
    claves: ['ingeniero', 'ingeniera', 'ingenieria'],
    terminos: {
      es: ['ingeniero', 'ingeniera'],
      en: ['engineer', 'project engineer', 'mechanical engineer', 'civil engineer'],
      de: ['Ingenieur', 'Ingenieurin', 'Projektingenieur'],
      nl: ['ingenieur', 'engineer'],
      fr: ['ingénieur'],
      it: ['ingegnere'],
      pl: ['inżynier']
    }
  },
  {
    titulo: 'administrativo/administrativa',
    claves: ['administrativo', 'administrativa', 'auxiliar administrativo', 'auxiliar administrativa', 'secretaria', 'secretario', 'empleado administrativo'],
    terminos: {
      es: ['administrativo', 'administrativa', 'auxiliar administrativo'],
      en: ['administrative assistant', 'office administrator', 'office assistant', 'data entry clerk'],
      de: ['Bürokaufmann', 'Bürokauffrau', 'Sachbearbeiter', 'Verwaltungsmitarbeiter'],
      nl: ['administratief medewerker'],
      fr: ['assistant administratif', 'secrétaire'],
      it: ['impiegato amministrativo', 'segretaria'],
      pl: ['pracownik biurowy', 'asystent administracyjny']
    }
  },
  ...PROFESIONES_CALIFICADAS
];

for (const p of PROFESIONES) {
  p.terminos.no ||= p.claves.map(c => NORUEGO[normalizar(c)]).find(Boolean);
  p.terminos.pt ||= p.claves.map(c => PORTUGUES[normalizar(c)]).find(Boolean);
}


const INDICE = new Map();
// Se indexan las claves y también el título ("enfermero/enfermera"), que es lo que guarda el CV.
for (const p of [...PROFESIONES, ...PROFESIONES_GENERALES]) for (const c of [...p.claves, p.titulo]) INDICE.set(normalizar(c), p);

export function buscarEnDiccionario(consulta) {
  const q = normalizar(consulta);
  // También en plural: "enfermeras", "electricistas", "conductores".
  return INDICE.get(q) || INDICE.get(q.replace(/s\b/g, '')) || INDICE.get(q.replace(/es\b/g, '')) || null;
}

/**
 * Último recurso, cuando la frase entera no existe: la profesión conocida que contiene.
 * "ayudante de albañil" → albañil, "enfermera para geriátrico" → enfermera. Gana la más larga.
 */
export function buscarDentro(consulta) {
  const palabras = normalizar(consulta).replace(/[^\p{L}\p{N} ]/gu, ' ').split(' ').filter(Boolean);
  for (let largo = palabras.length - 1; largo > 0; largo--) {
    // De derecha a izquierda: en "ayudante de albañil" lo que importa es "albañil".
    for (let i = palabras.length - largo; i >= 0; i--) {
      const parte = palabras.slice(i, i + largo).join(' ');
      const p = parte.length > 3 && buscarEnDiccionario(parte);
      if (p) return p;
    }
  }
  return null;
}
