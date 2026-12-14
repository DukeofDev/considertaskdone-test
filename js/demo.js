// Données fictives du mode démo (rien n'est envoyé à Google).
import { memoryApi } from './memory.js';
import { t } from './i18n.js';
import { templateSheets, rowToTask, taskToRow } from './schema.js';
import { formatDate, formatDateTime, addDays } from './dates.js';

export const DEMO_ME = 'Alex';

export function demoApi(now = new Date()) {
  const today = formatDate(now);
  const sheets = templateSheets(DEMO_ME);
  sheets.schema.find((r) => r[1] === 'Assigné à')[5] = 'Non assigné, Alex, Sam';
  const add = (fields) => {
    const n = sheets.tasks.length;
    sheets.tasks.push(taskToRow({
      ...rowToTask([]), 'ID': `T-${String(n).padStart(3, '0')}`, 'Statut': 'À faire', 'Type': 'Tâche', 'Priorité': 'Moyenne',
      'Récurrente ?': 'Non', 'Rappel ?': 'Non', 'Assigné à': DEMO_ME, 'Créé par': DEMO_ME, 'Date de création': formatDateTime(now), ...fields,
    }));
  };
  add({ 'Tâche': t('Glisse-moi à gauche : c\'est fait !'), 'Échéance': `${today} 23:59`, 'Catégorie': 'Maison' });
  add({ 'Tâche': t('Rapporter les livres à la bibliothèque'), 'Échéance': `${addDays(today, -1)} 17:00` });
  add({ 'Tâche': t('Sortir les bacs'), 'Assigné à': 'Non assigné', 'Échéance': `${addDays(today, 1)} 19:00` });
  add({ 'Tâche': t('Dentiste'), 'Type': 'Rendez-vous', 'Échéance': `${addDays(today, 2)} 14:00`, 'Lieu': t('Clinique du village'), 'Catégorie': 'Santé', 'Priorité': 'Haute' });
  add({ 'Tâche': t('Préparer la liste d\'épicerie'), 'Assigné à': 'Sam', 'Échéance': `${today} 18:00`, 'Catégorie': 'Courses' });
  add({ 'Tâche': t('Arroser les plantes'), 'Échéance': `${today} 23:59`, 'Récurrente ?': 'Oui', 'Fréquence': 'Hebdomadaire' });
  return memoryApi({ demo: { 'Tâches': sheets.tasks, 'Schéma': sheets.schema } });
}
