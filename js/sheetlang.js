// Langue d'une feuille. Le reste de l'appli ne connaît que les noms français (colonnes et listes) ;
// une feuille créée en anglais est traduite ici, à la lecture comme à l'écriture. Ce que la personne
// a tapé elle-même (noms, catégories maison) passe tel quel.
import { COLUMNS, SIGNATURE_COLUMNS, SOURCE_COLUMN, TASKS_TAB, SCHEMA_TAB, UNASSIGNED } from './schema.js';
import { t } from './i18n.js';

const TABS = { [TASKS_TAB]: 'Tasks', [SCHEMA_TAB]: 'Schema' };

const EN_COLUMNS = [
  'ID', 'Task', 'Description', 'Assigned to', 'Due', 'Status', 'Recurring?', 'Frequency', 'Created on', 'Created by', 'Reminder?',
  'Reminder timing', 'Type', 'Location', 'Priority', 'Estimated time (min)', 'Category', 'Completed on', 'Link', 'Participants', 'Recurrence ends',
];
const HEADERS = Object.fromEntries([
  ...COLUMNS.map((c, i) => [c, EN_COLUMNS[i]]),
  [SIGNATURE_COLUMNS[0], 'Created by (account)'], [SIGNATURE_COLUMNS[1], 'Modified by (account)'], [SOURCE_COLUMN, 'Repeat of'],
  ['Table', 'Table'], ['Champ', 'Field'], ['Obligatoire ?', 'Required?'], ['Unique ?', 'Unique?'], ['Type / Format', 'Type / Format'], ['Choix possibles', 'Choices'],
]);

const YES_NO = { Non: 'No', Oui: 'Yes' };
const VALUES = {
  'Assigné à': { [UNASSIGNED]: 'Unassigned' },
  'Statut': { 'À faire': 'To do', 'En cours': 'In progress', 'Fait': 'Done', 'Annulé': 'Cancelled' },
  'Récurrente ?': YES_NO,
  'Fréquence': { 'Quotidienne': 'Daily', 'Hebdomadaire': 'Weekly', 'Toutes les 2 semaines': 'Every 2 weeks', 'Mensuelle': 'Monthly', 'Annuelle': 'Yearly' },
  'Rappel ?': YES_NO,
  'Type': { 'Tâche': 'Task', 'Rendez-vous': 'Appointment' },
  'Lieu': { 'Maison': 'Home', 'École': 'School', 'Garderie': 'Daycare', 'Travail': 'Work', 'En ligne': 'Online', 'Extérieur': 'Outdoors' },
  'Priorité': { 'Basse': 'Low', 'Moyenne': 'Medium', 'Haute': 'High' },
  'Catégorie': { 'Maison': 'Home', 'Famille': 'Family', 'École': 'School', 'Santé': 'Health', 'Finances': 'Finance', 'Projets': 'Projects', 'Courses': 'Groceries' },
};
const REMINDER = 'Fréquence du rappel';
const UNITS = { semaine: 'week', jour: 'day', h: 'h', minute: 'minute' };
const invert = (map) => Object.fromEntries(Object.entries(map).map(([a, b]) => [b, a]));

function dictionary(columns, values, units, ago, agoOut) {
  const reminder = new RegExp(`^(\\d+)(\\s*)(${Object.keys(units).join('|')})(s?)\\s*${ago}$`, 'i');
  const items = (text, one) => String(text).split(',').map((s) => s.trim()).filter(Boolean).map(one).join(', ');
  const value = (field, text) => {
    if (text == null || text === '') return text;
    if (field === REMINDER) {
      return items(text, (item) => {
        const m = reminder.exec(item);
        return m ? `${m[1]}${m[2]}${units[m[3].toLowerCase()]}${m[4]} ${agoOut}` : item;
      });
    }
    return values[field]?.[text] ?? text;
  };
  const name = (text) => columns[text] ?? text;
  // Une cellule selon sa place : en-tête, tâche, ou description d'une liste dans l'onglet Schéma.
  const cell = (tab, row, column, text, line, tabs) => {
    if (row === 0) return name(text);
    if (tab === TASKS_TAB) return column < COLUMNS.length ? value(COLUMNS[column], text) : text;
    if (column === 0) return tabs[text] ?? text;
    if (column === 1) return name(text);
    if (column !== 5) return text;
    const field = line.field ?? 'Assigné à'; // écrite seule, la colonne F ne porte que la liste des personnes
    return field === REMINDER ? value(field, text) : items(text ?? '', (item) => value(field, item));
  };
  return { cell, name, value };
}

const toEnglish = dictionary(HEADERS, VALUES, UNITS, 'avant', 'before');
const toFrench = dictionary(invert(HEADERS), Object.fromEntries(Object.entries(VALUES).map(([k, v]) => [k, invert(v)])), invert(UNITS), 'before', 'avant');

export const englishName = toEnglish.name;
export const englishValue = toEnglish.value;
export const frenchValue = toFrench.value;

// « 'Tâches'!D5:F9 » → onglet, ligne et colonne de départ (à partir de 0), et le reste de la plage.
function parse(range) {
  const [, tab, cells] = /^'?(.*?)'?!(.+)$/.exec(range);
  const [, letter, digits] = /^([A-Z])(\d*)/.exec(cells);
  return { tab, cells, row: digits ? Number(digits) - 1 : 0, column: letter.charCodeAt(0) - 65 };
}

const encodeRows = (tab, rows, row, column) => rows.map((values, i) => {
  // La liste se traduit selon le champ (colonne B) quand la ligne le contient.
  const line = { field: column <= 1 ? values[1 - column] : undefined };
  return values.map((v, j) => toEnglish.cell(tab, row + i, column + j, v, line, TABS));
});

const decodeRows = (tab, rows, row, column) => rows.map((values, i) => {
  const line = { field: column <= 1 && values[1 - column] !== undefined ? toFrench.cell(tab, 1, 1, values[1 - column], {}, {}) : undefined };
  return values.map((v, j) => toFrench.cell(tab, row + i, column + j, v, line, invert(TABS)));
});

export function sheetLanguage(api) {
  const known = new Map();
  async function language(id) {
    if (!known.has(id)) {
      try {
        await api.get(id, `'${TASKS_TAB}'!A1`);
        known.set(id, 'fr');
      } catch (error) {
        if (error.status !== 400) throw error;
        try {
          await api.get(id, `'${TABS[TASKS_TAB]}'!A1`);
        } catch (second) {
          if (second.status !== 400) throw second;
          throw Object.assign(new Error(t('Cette feuille n\'a pas les bonnes colonnes. Choisis une autre feuille ou crée un nouveau tableau.')), { status: 400 });
        }
        known.set(id, 'en');
      }
    }
    return known.get(id);
  }

  return {
    ...api,
    async get(id, range) {
      if (await language(id) === 'fr') return api.get(id, range);
      const { tab, cells, row, column } = parse(range);
      return decodeRows(tab, await api.get(id, `'${TABS[tab] ?? tab}'!${cells}`), row, column);
    },
    async update(id, data) {
      if (await language(id) === 'fr') return api.update(id, data);
      return api.update(id, data.map(({ range, values }) => {
        const { tab, cells, row, column } = parse(range);
        return { range: `'${TABS[tab] ?? tab}'!${cells}`, values: encodeRows(tab, values, row, column) };
      }));
    },
    async insert(id, tab, rowNumber, line) {
      if (await language(id) === 'fr') return api.insert(id, tab, rowNumber, line);
      return api.insert(id, TABS[tab] ?? tab, rowNumber, encodeRows(tab, [line], rowNumber - 1, 0)[0]);
    },
    async addTab(id, title) {
      return api.addTab(id, await language(id) === 'fr' ? title : TABS[title] ?? title);
    },
    async create(title, tabs, lang = 'fr') {
      const sheets = lang === 'fr' ? tabs
        : Object.fromEntries(Object.entries(tabs).map(([tab, rows]) => [TABS[tab] ?? tab, encodeRows(tab, rows, 0, 0)]));
      const id = await api.create(title, sheets, lang);
      known.set(id, lang);
      return id;
    },
  };
}
