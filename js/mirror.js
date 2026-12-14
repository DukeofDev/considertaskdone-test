// Miroir Google Agenda : sens unique feuille → agenda. La feuille gagne toujours.
// Chaque personne reflète SES tâches ouvertes et datées dans son agenda « ConsiderTaskDone ».
import { isOpen } from './actions.js';
import { t } from './i18n.js';
import { ENV, tagTitle } from './env.js';

export const MARKER = ENV ? `[considertaskdone-miroir-${ENV}]` : '[considertaskdone-miroir]';
const calendar = () => ({ summary: tagTitle('ConsiderTaskDone'), description: t('Miroir de ConsiderTaskDone. Ne pas renommer ce repère : {marker}', { marker: MARKER }) });
const notice = () => t('Géré par l\'appli — pour modifier, ouvre la tâche dans l\'appli ; les changements faits ici seront remplacés.');
const UNITS = { sem: 10080, jou: 1440, h: 60, min: 1 };

const pad = (n) => String(n).padStart(2, '0');
const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;

// « 1 jour avant » → 1440. Une valeur maison illisible est ignorée.
function minutesBefore(label) {
  const m = /(\d+)\s*(sem|jou|h|min)/i.exec(label);
  return m ? Math.min(Number(m[1]) * UNITS[m[2].toLowerCase()], 40320) : null;
}

export function reminders(task) {
  if (task['Rappel ?'] !== 'Oui') return [];
  const minutes = task['Fréquence du rappel'].split(',').map(minutesBefore).filter((n) => n !== null);
  return [...new Set(minutes.length ? minutes : [0])].sort((a, b) => a - b).slice(0, 5)
    .map((n) => ({ method: 'popup', minutes: n }));
}

// Sans heure, la tâche est prévue à 9 h.
export function dueDate(task) {
  const due = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?/.exec(task['Échéance']);
  return due && new Date(+due[1], due[2] - 1, +due[3], +(due[4] ?? 9), +(due[5] ?? 0));
}

export function desiredEvents(tasks, { me, board, timeZone, color, colorAt = 0 }) {
  return tasks.flatMap((task) => {
    const start = dueDate(task);
    if (task.pending || !start || !isOpen(task) || task['Assigné à'] !== me) return [];
    const end = new Date(start.getTime() + (Number(task['Durée estimée (min)']) || 30) * 60000);
    return [{
      summary: task['Tâche'],
      description: [task['Description'], notice()].filter(Boolean).join('\n\n'),
      location: task['Lieu'],
      start: { dateTime: local(start), timeZone },
      end: { dateTime: local(end), timeZone },
      reminders: { useDefault: false, overrides: reminders(task) },
      transparency: 'transparent',
      ...(color && { colorId: color }),
      extendedProperties: { private: { board, taskId: task['ID'], ...(color && colorAt && { colorAt: String(colorAt) }) } },
    }];
  });
}

const minutesOf = (e) => (e.reminders?.overrides ?? []).map((r) => r.minutes).sort((a, b) => a - b).join();

function matches(found, want) {
  return ['summary', 'description', 'location'].every((k) => (found[k] ?? '') === want[k])
    && (found.colorId ?? '') === (want.colorId ?? '')
    && ['start', 'end'].every((k) => Date.parse(found[k]?.dateTime) === Date.parse(want[k].dateTime))
    && found.reminders?.useDefault === false && minutesOf(found) === minutesOf(want);
}

// La couleur vient de chaque appareil, l'agenda est au compte : sans arbitre, deux appareils la changeraient
// à tour de rôle. Le choix le plus récent gagne (`colorAt`) ; une couleur jamais choisie ici suit l'agenda.
function newerColor(events, colorAt) {
  let found = null;
  for (const event of events) {
    if (!event.colorId) continue;
    const at = Number(event.extendedProperties?.private?.colorAt) || 0;
    if (found ? at > found.colorAt : !colorAt || at > colorAt) found = { color: event.colorId, colorAt: at };
  }
  return found;
}

const painted = (event, { color, colorAt }) => {
  const { colorAt: _, ...rest } = event.extendedProperties.private;
  return { ...event, colorId: color, extendedProperties: { private: { ...rest, ...(colorAt && { colorAt: String(colorAt) }) } } };
};

export async function reconcile(api, calendarId, board, desired, colorAt = 0) {
  const events = await api.listEvents(calendarId, board);
  const theirs = desired[0]?.colorId ? newerColor(events, colorAt) : null;
  const changed = theirs && (theirs.color !== desired[0].colorId || theirs.colorAt !== colorAt);
  const byTask = new Map();
  const extra = [];
  for (const event of events) {
    const id = event.extendedProperties?.private?.taskId;
    if (byTask.has(id)) extra.push(event);
    else byTask.set(id, event);
  }
  const count = { created: 0, updated: 0, removed: 0 };
  for (const want of changed ? desired.map((event) => painted(event, theirs)) : desired) {
    const id = want.extendedProperties.private.taskId;
    const found = byTask.get(id);
    byTask.delete(id);
    if (!found) {
      await api.insert(calendarId, want);
      count.created++;
    } else if (!matches(found, want)) {
      await api.update(calendarId, found.id, want);
      count.updated++;
    }
  }
  for (const event of [...byTask.values(), ...extra]) {
    await api.remove(calendarId, event.id);
    count.removed++;
  }
  return changed ? { ...count, color: theirs } : count;
}

// L'agenda se retrouve par son repère : un autre appareil du même compte réutilise le même.
// Un seul agenda pour tous les tableaux ; chacun ne touche qu'à ses événements (propriété `board`).
// `sheets` : [{ board, me, tasks, color, colorAt }] ; des tâches vides retirent les événements du tableau.
// `colors` : les couleurs reprises de l'agenda, par tableau.
export async function syncMirrors(api, { sheets, timeZone }) {
  const found = (await api.listCalendars()).find((c) => c.description?.includes(MARKER));
  const calendarId = found?.id ?? (await api.createCalendar({ ...calendar(), timeZone })).id;
  const out = { calendarId, total: 0, silent: 0, created: 0, updated: 0, removed: 0 };
  for (const { board, me, tasks, color, colorAt } of sheets) {
    const desired = desiredEvents(tasks, { me, board, timeZone, color, colorAt });
    const done = await reconcile(api, calendarId, board, desired, colorAt);
    out.total += desired.length;
    out.silent += desired.filter((e) => !e.reminders.overrides.length).length;
    for (const key of ['created', 'updated', 'removed']) out[key] += done[key];
    if (done.color) out.colors = { ...out.colors, [board]: done.color };
  }
  return out;
}

export const syncMirror = (api, { timeZone, ...sheet }) => syncMirrors(api, { sheets: [sheet], timeZone });

export function calendarApi(token, fetchFn = (...a) => fetch(...a)) {
  const BASE = 'https://www.googleapis.com/calendar/v3';
  async function call(path, method = 'GET', body) {
    const response = await fetchFn(`${BASE}${path}`, {
      method,
      headers: { Authorization: `Bearer ${await token()}`, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    if (response.status === 204) return {};
    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw Object.assign(new Error(json.error?.message ?? t('Erreur Google {status}', { status: response.status })), { status: response.status });
    }
    return json;
  }
  async function all(path, query) {
    const items = [];
    let pageToken = '';
    do {
      const params = new URLSearchParams({ ...query, ...(pageToken && { pageToken }) });
      const page = await call(`${path}?${params}`);
      items.push(...page.items ?? []);
      pageToken = page.nextPageToken;
    } while (pageToken);
    return items;
  }
  const events = (cal) => `/calendars/${encodeURIComponent(cal)}/events`;
  return {
    listCalendars: () => all('/users/me/calendarList', { maxResults: '250' }),
    createCalendar: (body) => call('/calendars', 'POST', body),
    listEvents: (cal, board) => all(events(cal), { privateExtendedProperty: `board=${board}`, maxResults: '2500' }),
    insert: (cal, body) => call(events(cal), 'POST', body),
    update: (cal, id, body) => call(`${events(cal)}/${encodeURIComponent(id)}`, 'PUT', body),
    remove: (cal, id) => call(`${events(cal)}/${encodeURIComponent(id)}`, 'DELETE'),
  };
}
