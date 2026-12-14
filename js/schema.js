// Schéma des 21 colonnes et lecture de l'onglet « Schéma » de la feuille.
export const TASKS_TAB = 'Tâches';
export const SCHEMA_TAB = 'Schéma';
export const COLUMNS = [
  'ID', 'Tâche', 'Description', 'Assigné à', 'Échéance', 'Statut', 'Récurrente ?', 'Fréquence',
  'Date de création', 'Créé par', 'Rappel ?', 'Fréquence du rappel', 'Type', 'Lieu', 'Priorité',
  'Durée estimée (min)', 'Catégorie', 'Terminé le', 'Lien', 'Participants', 'Fin de récurrence',
];
// Colonnes ajoutées après les 21, seulement si elles sont libres : signature du compte Google.
export const SIGNATURE_COLUMNS = ['Créé par (compte)', 'Modifié par (compte)'];
// Colonne X : ID de la tâche récurrente qui a produit cette ligne (évite les doublons).
export const SOURCE_COLUMN = 'Suite de (récurrence)';
export const UNASSIGNED = 'Non assigné';

export const BASE_CHOICES = {
  'Assigné à': [UNASSIGNED],
  'Statut': ['À faire', 'En cours', 'Fait', 'Annulé'],
  'Récurrente ?': ['Non', 'Oui'],
  'Fréquence': ['Quotidienne', 'Hebdomadaire', 'Toutes les 2 semaines', 'Mensuelle', 'Annuelle'],
  'Rappel ?': ['Non', 'Oui'],
  'Fréquence du rappel': ['1 semaine avant', '3 jours avant', '1 jour avant', '1h avant', '15 minutes avant'],
  'Type': ['Tâche', 'Rendez-vous'],
  'Lieu': ['Maison', 'École', 'Garderie', 'Travail', 'En ligne', 'Extérieur'],
  'Priorité': ['Basse', 'Moyenne', 'Haute'],
  'Durée estimée (min)': ['15', '30', '60', '120'],
  'Catégorie': ['Maison', 'Famille', 'École', 'Santé', 'Finances', 'Projets', 'Courses'],
};

export const rowToTask = (row) =>
  Object.fromEntries(COLUMNS.map((c, i) => [c, row[i] == null ? '' : String(row[i])]));

export const taskToRow = (task) => COLUMNS.map((c) => task[c] ?? '');

export function nextId(ids) {
  const max = ids.reduce((m, id) => Math.max(m, Number(/^T-(\d+)$/.exec(id)?.[1] ?? 0)), 0);
  return `T-${String(max + 1).padStart(3, '0')}`;
}

export function parseChoices(rows) {
  const out = { ...BASE_CHOICES };
  for (const row of rows) {
    const [table, field, , , , list] = row;
    if (table !== TASKS_TAB || !(field in BASE_CHOICES)) continue;
    const values = String(list ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (values.length) out[field] = values;
  }
  return out;
}

export const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

export function matchName(name, names) {
  if (!name) return null;
  return names.find((n) => n !== UNASSIGNED && fold(n) === fold(name)) ?? null;
}

export function templateSheets(firstName) {
  const lists = { ...BASE_CHOICES, 'Assigné à': [UNASSIGNED, firstName] };
  return {
    tasks: [[...COLUMNS, ...SIGNATURE_COLUMNS, SOURCE_COLUMN]],
    schema: [
      ['Table', 'Champ', 'Obligatoire ?', 'Unique ?', 'Type / Format', 'Choix possibles'],
      ...COLUMNS.map((c) => [TASKS_TAB, c, '', '', '', (lists[c] ?? []).join(', ')]),
    ],
  };
}
