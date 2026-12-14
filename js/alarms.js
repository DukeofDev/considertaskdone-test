// Alarmes de l'appli Android : chaque appareil sonne pour les tâches assignées au compte connecté. Aucun serveur.
import { isOpen } from './actions.js';
import { dueDate, reminders } from './mirror.js';
import { t, locale } from './i18n.js';

const APP = 'considertaskdone';
const MAX = 200; // Android plafonne les alarmes en attente : on garde les plus proches.
const LATE = 3600000; // sans alarme exacte, Android peut sonner en retard : on ne retire pas un rappel encore attendu.

// Identifiant entier sur 31 bits : même tâche, même heure, même texte → même alarme, rien à reprogrammer.
function alarmId(text) {
  let hash = 2166136261;
  for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return (hash >>> 1) || 1;
}

const when = (date) => date.toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// `until` (appli Android en période d'essai) : rien ne se programme après la fin de l'essai (voir license.js).
export function desiredAlarms(tasks, { me, board, now = new Date(), until }) {
  return tasks.flatMap((task) => {
    const due = dueDate(task);
    if (!due || !isOpen(task) || task['Assigné à'] !== me) return [];
    return reminders(task).map(({ minutes }) => ({ task, due, at: new Date(due.getTime() - minutes * 60000) }));
  })
    .filter(({ at }) => at > now && !(at >= until))
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX)
    .map(({ task, due, at }) => {
      const title = task['Tâche'];
      const body = t('Prévue : {date}', { date: when(due) });
      return {
        id: alarmId([board, task['ID'], at.toISOString(), title, body].join('|')),
        channelId: 'envolee',
        title,
        body,
        schedule: { at: at.toISOString(), allowWhileIdle: true },
        extra: { app: APP, board, taskId: task['ID'] },
      };
    });
}

const ours = async (plugin) => (await plugin.getPending()).notifications.filter((n) => n.extra?.app === APP);
const cancel = async (plugin, list) => {
  if (list.length) await plugin.cancel({ notifications: list.map(({ id }) => ({ id })) });
};

async function allowed(plugin) {
  let { display } = await plugin.checkPermissions();
  if (display.startsWith('prompt')) ({ display } = await plugin.requestPermissions());
  return display === 'granted';
}

// Plusieurs tableaux : [{ board, me, tasks }]. Ne touche qu'à leurs alarmes à eux ; le plafond vaut pour l'ensemble.
export async function syncSheetAlarms(plugin, sheets) {
  const all = (late) => sheets.flatMap(({ tasks, now = new Date(), ...context }) =>
    desiredAlarms(tasks, { ...context, now: new Date(now - late) }))
    .sort((a, b) => a.schedule.at.localeCompare(b.schedule.at))
    .slice(0, MAX);
  const desired = all(0);
  const boards = new Set(sheets.map((s) => s.board));
  const pending = (await ours(plugin)).filter((n) => boards.has(n.extra.board));
  const wanted = new Set([...desired, ...all(LATE)].map((n) => n.id));
  await cancel(plugin, pending.filter((n) => !wanted.has(n.id)));
  const have = new Set(pending.map((n) => n.id));
  const missing = desired.filter((n) => !have.has(n.id));
  if (missing.length && await allowed(plugin)) await plugin.schedule({ notifications: missing });
}

export const syncAlarms = (plugin, tasks, context) => syncSheetAlarms(plugin, [{ ...context, tasks }]);

export async function cancelAlarms(plugin) {
  await cancel(plugin, await ours(plugin));
}
