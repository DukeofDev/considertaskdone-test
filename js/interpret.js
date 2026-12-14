// Compréhension d'une dictée, entièrement sur l'appareil : rien n'est envoyé à un service d'analyse.
import { COLUMNS, UNASSIGNED, matchName } from './schema.js';
import { t, getLang } from './i18n.js';
import { parseLocal, questions } from './quick.js';

const LIST_FIELDS = ['Assigné à', 'Récurrente ?', 'Fréquence', 'Rappel ?', 'Type', 'Priorité', 'Catégorie'];
const TEXT_FIELDS = ['Tâche', 'Description', 'Lieu', 'Participants'];
const FILLABLE = [...TEXT_FIELDS, ...LIST_FIELDS, 'Échéance', 'Fréquence du rappel', 'Durée estimée (min)', 'Lien', 'Fin de récurrence'];

const realDate = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: ([01]\d|2[0-3]):[0-5]\d)?$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1;
};

export function sanitize(raw, choices) {
  const out = {};
  const pick = (value, list) => (value === UNASSIGNED ? list.find((x) => x === value) : matchName(value, list));
  for (const field of COLUMNS.filter((c) => FILLABLE.includes(c))) {
    const value = String(raw?.[field] ?? '').trim();
    if (!value || value.toLowerCase() === 'null') continue;
    if (LIST_FIELDS.includes(field)) {
      const found = pick(value, choices[field]);
      if (found) out[field] = found;
    } else if (field === 'Fréquence du rappel') {
      const found = value.split(',').map((v) => pick(v.trim(), choices[field])).filter(Boolean);
      if (found.length) out[field] = found.join(', ');
    } else if (field === 'Échéance') {
      if (value.length === 16 && realDate(value)) out[field] = value;
    } else if (field === 'Fin de récurrence') {
      if (value.length === 10 && realDate(value)) out[field] = value;
    } else if (field === 'Durée estimée (min)') {
      if (/^\d{1,4}$/.test(value)) out[field] = value;
    } else if (field === 'Lien') {
      if (/^https?:\/\/\S+$/i.test(value)) out[field] = value;
    } else if (field === 'Participants') {
      // Un membre est ramené à son écriture exacte ; les autres noms sont gardés tels quels.
      out[field] = value.split(',').map((v) => v.trim()).filter(Boolean)
        .map((v) => matchName(v, choices['Assigné à']) ?? v).join(', ').slice(0, 200);
    } else out[field] = value.slice(0, field === 'Description' ? 2000 : 200);
  }
  if (out['Fréquence']) out['Récurrente ?'] = 'Oui';
  if (out['Fréquence du rappel']) out['Rappel ?'] = 'Oui';
  return out;
}

export async function interpret(text, { choices, now = new Date() }) {
  const lang = getLang();
  return {
    source: 'local',
    fields: sanitize(parseLocal(text, { choices, now, lang }), choices),
    questions: questions(text, { choices, now, lang }),
    warning: t('Analyse faite sur ton appareil : vérifie les champs.'),
  };
}
