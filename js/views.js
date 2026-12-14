// Filtres, tris et pagination (logique pure).
import { COLUMNS, UNASSIGNED } from './schema.js';
import { formatDateTime } from './dates.js';
import { isOpen } from './actions.js';
import { label, locale } from './i18n.js';

const isUnassigned = (t) => !t['Assigné à'] || t['Assigné à'] === UNASSIGNED;
const list = (s) => s.split(',').map((x) => x.trim());
const byDue = (a, b) => (a['Échéance'] || '9999').localeCompare(b['Échéance'] || '9999');
const shown = (task, column) => label(column, task[column]);
const RANK = { Haute: 0, Moyenne: 1, '': 1, Basse: 2 };
const SORTS = {
  due: byDue,
  priority: (a, b) => (RANK[a['Priorité']] ?? 1) - (RANK[b['Priorité']] ?? 1) || byDue(a, b),
  person: (a, b) => shown(a, 'Assigné à').localeCompare(shown(b, 'Assigné à'), locale()) || byDue(a, b),
  category: (a, b) => (shown(a, 'Catégorie') || 'zzz').localeCompare(shown(b, 'Catégorie') || 'zzz', locale()) || byDue(a, b),
};

export const sort = (tasks, key = 'due') => [...tasks].sort(SORTS[key] ?? byDue);

// `me` : mon nom, ou (avec plusieurs tableaux) une fonction qui le donne pour la tâche.
const nameFor = (me, t) => (typeof me === 'function' ? me(t) : me);
export const involves = (t, me) => {
  const name = nameFor(me, t);
  return t['Assigné à'] === name || (t['Type'] === 'Rendez-vous' && list(t['Participants']).includes(name));
};

export function home(tasks, me, now = new Date()) {
  const open = sort(tasks.filter(isOpen));
  const stamp = formatDateTime(now);
  const late = (t) => t['Échéance'] && t['Échéance'] < stamp;
  const overdue = open.filter((t) => late(t) && (involves(t, me) || isUnassigned(t)));
  const rest = open.filter((t) => !overdue.includes(t));
  const today = stamp.slice(0, 10);
  const done = tasks.filter((t) => t['Statut'] === 'Fait' && t['Terminé le']?.startsWith(today) && (involves(t, me) || isUnassigned(t)))
    .sort((a, b) => b['Terminé le'].localeCompare(a['Terminé le']));
  return {
    done,
    overdue,
    tasks: rest.filter((t) => t['Type'] !== 'Rendez-vous' && t['Assigné à'] === nameFor(me, t)),
    appointments: rest.filter((t) => t['Type'] === 'Rendez-vous' && involves(t, me)),
    unassigned: rest.filter(isUnassigned),
  };
}

export const onDay = (tasks, iso) =>
  sort(tasks.filter((t) => t['Statut'] !== 'Annulé' && t['Échéance'].startsWith(iso)));

export const filter = (tasks, { person = '', showDone = false } = {}) =>
  tasks.filter((t) => t['Statut'] !== 'Annulé' && (showDone || t['Statut'] !== 'Fait') && (!person || t['Assigné à'] === person));

export function paginate(items, page, size = 10) {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(Math.max(1, page), pages);
  return { items: items.slice((current - 1) * size, current * size), page: current, pages };
}

const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function search(tasks, query) {
  const q = fold(query.trim());
  if (!q) return [];
  return sort(tasks.filter((t) => t['Statut'] !== 'Annulé' && COLUMNS.some((c) => fold(t[c]).includes(q) || fold(shown(t, c)).includes(q))));
}
