// Analyse d'une dictée sur l'appareil : date, priorité, récurrence, rappel, membres,
// type et catégorie, repérés par mots-clés. Prudente : au moindre doute, le texte reste dans le titre.
import { parseDue, hourOptions } from './dates.js';
import { UNASSIGNED } from './schema.js';

// Sans accents ni majuscules, lettre pour lettre : les positions restent celles du texte.
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/’/g, "'");
// Un motif qui finit par une espace ou une apostrophe n'exige rien après elle.
const re = (body) => new RegExp(`(?<![\\p{L}\\d])(?:${body})(?:(?<=[ '])|(?![\\p{L}\\d]))`, 'u');
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const WORDS = {
  fr: {
    // [motif, valeur] ; le motif est retiré du titre.
    before: [
      ["(?:la veille|(?:1|un) jour (?:avant|d'avance)|la journee d'avant)", '1 jour avant'],
      ["(?:(?:1|une) ?(?:h|heure) (?:avant|d'avance))", '1h avant'],
      ["(?:(?:15|quinze) (?:min|minutes) (?:avant|d'avance)|un quart d'heure (?:avant|d'avance))", '15 minutes avant'],
      ["(?:(?:3|trois) jours (?:avant|d'avance))", '3 jours avant'],
      ["(?:(?:1|une) semaine (?:avant|d'avance))", '1 semaine avant'],
    ],
    remind: "(?:(?:et )?(?:rappelle[- ](?:moi|nous)|fais[- ]moi penser|avec (?:un )?rappel|mets[- ](?:moi )?un rappel)(?: (?:de |d'|a |pour ))?)",
    every: [
      ['(?:a )?(?:chaque|toutes les|aux) (?:2|deux) semaines|aux quinze jours', 'Toutes les 2 semaines'],
      ['(?:a )?(?:chaque jour|tous les jours)|quotidiennement', 'Quotidienne'],
      ['(?:a )?(?:chaque|toutes les) semaines?', 'Hebdomadaire'],
      ['(?:a )?(?:chaque|tous les) mois', 'Mensuelle'],
      ['(?:a )?(?:chaque annee|chaque an|tous les ans|toutes les annees)', 'Annuelle'],
    ],
    weekday: ['(?:a )?(?:chaque|tous les) (lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)s?', (day) => day],
    // Explicite : retiré partout. Simple mot : retiré seulement s'il est à part (début ou fin, entre virgules).
    priority: [
      ['Basse', "(?:priorite (?:basse|faible)|(?:basse|faible) priorite)", "(?:(?:ce n'est |c'est )?pas (?:urgent|presse|pressant|important)e?)"],
      ['Moyenne', '(?:priorite (?:moyenne|normale))', null],
      ['Haute', '(?:priorite (?:haute|elevee)|(?:haute|grande) priorite)', '(?:(?:c\'est )?(?:tres )?(?:urgente?|importante?))'],
    ],
    assign: (name) => [`^(?:c'est a )${name}(?: de | d')`, `^${name} (?:doit|devra|va|s'occupe de|s'occupera de) `],
    about: (name) => `(?:pour|avec)(?: [\\p{L}-]+ (?:et|avec))? ${name}`,
    type: '(?:rdv|rendez[- ]vous)',
    category: [
      ['Santé', 'dentiste|medecin|docteur|pharmacie|clinique|hopital|optometriste|physio'],
      ['Courses', 'epicerie|courses'],
      ['Finances', 'factures?|payer|taxes|impots|hydro'],
      ['École', 'ecole|devoirs|garderie'],
    ],
  },
  en: {
    before: [
      ['(?:the day before|(?:1|one|a) day (?:before|early))', '1 jour avant'],
      ['(?:(?:1|one|an) hour (?:before|early))', '1h avant'],
      ['(?:(?:15|fifteen) (?:min|minutes) (?:before|early))', '15 minutes avant'],
      ['(?:(?:3|three) days (?:before|early))', '3 jours avant'],
      ['(?:(?:1|one|a) week (?:before|early))', '1 semaine avant'],
    ],
    remind: '(?:(?:and )?(?:remind (?:me|us)|with a reminder|set a reminder)(?: (?:to |for ))?)',
    every: [
      ['every (?:2|two) weeks|every other week', 'Toutes les 2 semaines'],
      ['every day|daily', 'Quotidienne'],
      ['every week', 'Hebdomadaire'],
      ['every month', 'Mensuelle'],
      ['every year', 'Annuelle'],
    ],
    weekday: ['(?:every|on) (monday|tuesday|wednesday|thursday|friday|saturday|sunday)s', (day) => day, 'every (monday|tuesday|wednesday|thursday|friday|saturday|sunday)'],
    priority: [
      ['Basse', '(?:low priority)', "(?:(?:it's )?(?:not urgent|no rush|not important))"],
      ['Moyenne', '(?:medium priority|normal priority)', null],
      ['Haute', '(?:high priority|top priority)', "(?:(?:it's )?(?:very )?(?:urgent|important))"],
    ],
    assign: (name) => [`^${name} (?:has to|needs to|must|should|will) `],
    about: (name) => `(?:for|with)(?: [\\p{L}-]+ (?:and|with))? ${name}`,
    type: '(?:appointment)',
    category: [
      ['Santé', 'dentist|doctor|pharmacy|clinic|hospital|optometrist|physio'],
      ['Courses', 'grocery|groceries'],
      ['Finances', 'bills?|pay|taxes'],
      ['École', 'school|homework|daycare'],
    ],
  },
};

function read(text, { choices, lang }) {
  const words = WORDS[lang === 'en' ? 'en' : 'fr'];
  const original = text.normalize('NFC').trim();
  let rest = original;
  const out = {};
  const allowed = (field, value) => choices[field]?.includes(value);
  const set = (field, value) => { if (allowed(field, value)) out[field] = value; };
  const find = (pattern) => re(pattern).exec(plain(rest));
  const replace = (match, by = ' ') => { rest = `${rest.slice(0, match.index)}${by}${rest.slice(match.index + match[0].length)}`.replace(/\s+/g, ' ').trim(); };

  // Les rappels d'abord : « 1h avant » ne doit pas être lu comme une heure.
  let match;
  for (const [pattern, value] of words.before) {
    if (!(match = find(pattern))) continue;
    out['Rappel ?'] = 'Oui';
    set('Fréquence du rappel', value);
    replace(match);
    break;
  }
  if ((match = find(words.remind))) {
    out['Rappel ?'] = 'Oui';
    replace(match);
  }

  // « tous les lundis » : la récurrence, et le premier lundi à venir.
  const [plural, , single] = words.weekday;
  if ((match = find(plural) ?? (single && find(single)))) {
    out['Récurrente ?'] = 'Oui';
    set('Fréquence', 'Hebdomadaire');
    replace(match, ` ${match[1]} `);
  }
  for (const [pattern, value] of words.every) {
    if (!(match = find(pattern))) continue;
    out['Récurrente ?'] = 'Oui';
    set('Fréquence', value);
    replace(match);
    break;
  }

  let maybe = null; // un mot comme « important » au milieu de la phrase : priorité ou simple mot ?
  for (const [value, explicit, loose] of words.priority) {
    if ((match = find(explicit))) { set('Priorité', value); replace(match); break; }
    if (loose && (match = find(loose))) {
      set('Priorité', value);
      const head = plain(rest).slice(0, match.index);
      const tail = plain(rest).slice(match.index + match[0].length);
      if (/(^|[,;:.!])\s*$/.test(head) && /^\s*([,;:.!]|$)/.test(tail)) replace(match);
      else if (value === 'Haute' && allowed('Priorité', value)) maybe = value;
      break;
    }
  }

  // Les membres de la feuille, du plus long au plus court.
  const members = choices['Assigné à'].filter((n) => n !== UNASSIGNED).sort((a, b) => b.length - a.length);
  const named = (name) => `${escape(plain(name))}(?![\\p{L}-])`;
  for (const name of members) {
    match = words.assign(named(name)).map(find).find(Boolean);
    if (!match) continue;
    out['Assigné à'] = name;
    replace(match);
    break;
  }
  // Dans l'ordre où les noms sont dits.
  const about = members.map((name) => ({ name, found: find(words.about(named(name))) })).filter((a) => a.found)
    .map(({ name, found }) => ({ name, end: found.index + found[0].length })).sort((a, b) => a.end - b.end);
  if (about.length) out['Participants'] = about.map((a) => a.name).join(', ');

  if (find(words.type)) set('Type', 'Rendez-vous');
  const categories = words.category.filter(([value, pattern]) => allowed('Catégorie', value) && find(`(?:${pattern})`)).map(([value]) => value);
  if (categories.length) set('Catégorie', categories[0]);

  return { out, original, rest: tidy(rest), categories, maybe };
}

export function parseLocal(text, { choices, now = new Date(), lang = 'fr' }) {
  const { out, original, rest } = read(text, { choices, lang });
  const { due, title } = parseDue(rest, now, lang);
  if (due) out['Échéance'] = due;
  return { 'Tâche': tidy(title) || original, ...out };
}

// Ce qu'il vaut mieux demander que deviner. Le premier choix de chaque question est le plus plausible.
export function questions(text, { choices, now = new Date(), lang = 'fr', date = null }) {
  const { rest, categories, maybe } = read(text, { choices, lang });
  const hours = hourOptions(rest, now, lang, date);
  return [
    hours && { field: 'Échéance', options: hours },
    categories.length > 1 && { field: 'Catégorie', options: categories },
    maybe && { field: 'Priorité', options: [maybe, ''] },
  ].filter(Boolean);
}

// Les virgules et les blancs laissés par les mots retirés.
const tidy = (s) => s.replace(/\s+/g, ' ').replace(/(\s*[,;:])+\s*(?=[,;:]|$)/g, '').replace(/^[\s,;:.!-]+|[\s,;:.-]+$/g, '').trim();
