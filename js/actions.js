// Règles métier : gestes, confirmation, valeurs par défaut.
import { rowToTask, UNASSIGNED } from './schema.js';
import { formatDate, formatDateTime, addDays } from './dates.js';

export const isOpen = (t) => t['Statut'] !== 'Fait' && t['Statut'] !== 'Annulé';

export function swipeActions(task, me) {
  if (!isOpen(task)) return { left: null, right: null };
  if (task['Assigné à'] === me) return { left: 'done', right: 'postpone' };
  if (!task['Assigné à'] || task['Assigné à'] === UNASSIGNED) return { left: 'claim', right: 'cancel' };
  return { left: null, right: null };
}

export function changesFor(action, task, me, now = new Date()) {
  switch (action) {
    case 'done': return { 'Statut': 'Fait', 'Terminé le': formatDateTime(now) };
    case 'reopen': return { 'Statut': 'À faire', 'Terminé le': '' };
    case 'postpone': {
      const time = task['Échéance'].slice(11) || '09:00';
      return { 'Échéance': `${addDays(formatDate(now), 1)} ${time}` };
    }
    case 'claim': return { 'Assigné à': me };
    case 'cancel': return { 'Statut': 'Annulé' };
    default: throw new Error(`Action inconnue : ${action}`);
  }
}

export function validate(task, me, now = new Date()) {
  const t = { ...task };
  if (!t['Assigné à']) t['Assigné à'] = UNASSIGNED;
  if (t['Type'] === 'Rendez-vous' && t['Assigné à'] === UNASSIGNED) t['Assigné à'] = me;
  if (t['Récurrente ?'] !== 'Oui') { t['Fréquence'] = ''; t['Fin de récurrence'] = ''; }
  if (t['Rappel ?'] !== 'Oui') t['Fréquence du rappel'] = '';
  t['Terminé le'] = t['Statut'] === 'Fait' ? t['Terminé le'] || formatDateTime(now) : '';
  return t;
}

export const REMEMBERED = ['Assigné à', 'Priorité', 'Type', 'Catégorie'];

export function defaults(me, last = {}) {
  const t = { ...rowToTask([]), 'Assigné à': me, 'Priorité': 'Moyenne', 'Type': 'Tâche', 'Rappel ?': 'Oui', 'Récurrente ?': 'Non', 'Statut': 'À faire' };
  for (const key of REMEMBERED) if (last[key]) t[key] = last[key];
  return t;
}
