import config from './config.js';
import { ENV, siteFor, allowedTitle, tagTitle } from './env.js';
import { h, select, option, store } from './dom.js';
import { card, when } from './card.js';
import { taskForm } from './form.js';
import { peoplePanel } from './people.js';
import { createStore } from './store.js';
import { createLocal, deviceDb, memoryDb } from './local.js';
import { sheetsApi } from './sheets.js';
import { demoApi, DEMO_ME } from './demo.js';
import * as google_ from './google.js';
import { interpret } from './interpret.js';
import { syncMirrors, calendarApi } from './mirror.js';
import { syncSheetAlarms, cancelAlarms } from './alarms.js';
import { widgetFor } from './widget.js';
import { colorOf, colored, upsert, splitKey } from './boards.js';
import { shareDraft } from './share.js';
import * as views from './views.js';
import { changesFor, validate, defaults, REMEMBERED } from './actions.js';
import { COLUMNS, UNASSIGNED, TASKS_TAB, SCHEMA_TAB, templateSheets, matchName, fold } from './schema.js';
import { formatDate, weekDays, addDays } from './dates.js';
import { THEMES, NEUTRAL } from './themes.js';
import { celebrate, softly } from './effects.js';
import { icon } from './icons.js';
import { heading, emptyState, boardCard, swatch, colorPicker } from './ui.js';
import { t, label, fieldName, getLang, locale } from './i18n.js';
import { sheetLanguage } from './sheetlang.js';
import { connected, sessionKeeper } from './session.js';
import { helpPanel, reportLink } from './help.js';
import { helpDot, openTour, tourPreview } from './guide.js';
import { createLicense } from './license.js';
import { inviteFrom, inviteDetails, inviteFromUrl, inviteLink, inAppBrowser, intentLink, sendInvite, copyLink, shareSheet } from './invite.js';
import { welcomeSteps, confirmSteps, otherAppSteps, joinedPanel, progress, joinHelp } from './join.js';

const demo = new URLSearchParams(location.search).has('demo');
const configured = Boolean(config.clientId && config.apiKey && config.appId);
const $ = (id) => document.getElementById(id);

const inApp = () => Boolean(window.Capacitor?.isNativePlatform?.());
const site = siteFor(ENV, config.site ?? `${location.origin}${location.pathname}`);

// Lien d'invitation : gardé jusqu'à l'ouverture du tableau, même à travers la connexion.
const invited = inviteFrom(location.search);
// Dans le navigateur de Messenger ou semblable, l'adresse reste entière : « Ouvrir dans le navigateur » la reprend.
let inOtherApp = Boolean(invited) && !inApp() && inAppBrowser(navigator.userAgent, Boolean(navigator.standalone));
if (invited && !demo) {
  store.set('invite', { id: invited, ...inviteDetails(location.hash) });
  if (!inOtherApp) history.replaceState(null, '', location.pathname);
}
// Les versions d'avant ne gardaient que l'identifiant.
const pendingInvite = () => {
  const saved = store.get('invite');
  return typeof saved === 'string' ? { id: saved, from: '', board: '' } : saved;
};
const main = $('main'), dialog = $('dialog'), peopleBox = $('people'), toastBox = $('toast');

let session = demo ? null : store.get('session');
let api, me;
// Les tableaux à l'écran, par identifiant (dans l'ordre de la liste gardée). Chacun :
// { id, title, me, readOnly, choices, tasks, pending, fresh, repo } ; `fresh` : lu dans la feuille depuis l'ouverture.
let sheets = new Map();
// Le tableau « courant » (ouvert en dernier ou filtré) ; `me` est le nom qu'on y porte.
let current = null, onBoard = false;
let writes = 0, revision = 0;
let unreachable = false; // dernière tentative sans réseau
const db = demo ? memoryDb() : deviceDb();
const ui = { tab: 'home', day: formatDate(new Date()), sheet: '', person: '', sort: 'due', showDone: false, query: '', pages: {} };

// Dans l'appli Android, la session se renouvelle toute seule (voir session.js).
const keeper = sessionKeeper({
  get: () => session,
  set: (next) => { session = next; store.set('session', session); },
  renew: google_.canRenew() ? google_.renew : null,
});
const signedIn = () => connected(session, google_.canRenew());
const token = keeper.token;
// Jeton refusé pour de bon : la session est tenue pour expirée, ce qui fait proposer « Reconnecter ».
const googleApi = () => sheetLanguage(sheetsApi(token, async (...args) => {
  const response = await keeper.fetch((...request) => fetch(...request))(...args);
  if (response.status === 401) render();
  return response;
}));
const userKey = (name) => `${name}.${demo ? 'demo' : session.email}`;

// ---------- Tableaux connectés ----------
// La liste gardée sur l'appareil : [{ id, title, color, colorAt }].
function known() {
  const list = store.get(userKey('boards'), []);
  if (list.every((b) => b.color)) return list;
  const next = colored(list); // retenus par une version d'avant
  store.set(userKey('boards'), next);
  return next;
}
const knows = (id) => known().some((b) => b.id === id);
const entryOf = (id) => known().find((b) => b.id === id);
const patchEntry = (id, patch) => store.set(userKey('boards'), known().map((b) => (b.id === id ? { ...b, ...patch } : b)));
const colorFor = (id) => colorOf(entryOf(id)?.color).hex;

const all = () => [...sheets.values()];
const several = () => sheets.size > 1;
const visible = () => (sheets.has(ui.sheet) ? [sheets.get(ui.sheet)] : all()); // filtre par tableau
const allTasks = () => all().flatMap((s) => s.tasks);
const shownTasks = () => visible().flatMap((s) => s.tasks);
const sheetOf = (task) => sheets.get(task.sheet) ?? current;
const meOf = (task) => sheetOf(task).me;
const writable = () => all().filter((s) => !s.readOnly);
const waiting = () => all().reduce((n, s) => n + s.pending, 0);
// Avec plusieurs tableaux, un message dit duquel il parle.
const about = (sheet, message) => (several() ? `« ${sheet.title} » : ${message}` : message);
const tag = (list, id) => list.map((task) => Object.assign(task, { sheet: id }));
const lockedNotice = (locked) => (several()
  ? t('Lecture seule : {boards}.', { boards: locked.map((s) => `« ${s.title} »`).join(', ') })
  : t('Lecture seule : cette feuille t\'est partagée sans droit de modification.'));
const withMe = (lists, name) => (lists['Assigné à'].includes(name) ? lists : { ...lists, 'Assigné à': [...lists['Assigné à'], name] });
const makeSheet = (id, repo, name, { title, canEdit }, data) => ({
  id, repo, me: name, title, readOnly: !canEdit, choices: withMe(data.choices, name), tasks: tag(data.tasks, id), pending: data.pending, fresh: false,
});

function focus(sheet) {
  current = sheet;
  me = sheet.me;
  if (!demo) store.set(userKey('active'), sheet.id);
}

// '' : tous les tableaux ensemble.
function filterOn(id) {
  ui.sheet = sheets.has(id) && several() ? id : '';
  ui.pages = {};
  ui.person = '';
  if (!demo) store.set(userKey('only'), ui.sheet || null);
  if (ui.sheet) focus(sheets.get(ui.sheet));
  render();
}

// Les anciennes versions gardaient une clé Gemini dans le navigateur : elle est effacée.
try {
  for (const name of Object.keys(localStorage)) if (/^tp(essai)?\.key\./.test(name)) localStorage.removeItem(name);
} catch { /* stockage indisponible : rien n'y est gardé */ }

// ---------- Thème ----------
const themeNow = () => THEMES.find((x) => x.id === store.get('theme')) ?? THEMES[0];
// Sombre par défaut ; « auto » suit l'appareil.
function modeNow() {
  const choice = store.get('mode') ?? 'dark';
  if (choice !== 'auto') return choice;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
function applyTheme() {
  const mode = modeNow();
  const { accent, onAccent, accentPress, accentSoft } = themeNow()[mode];
  for (const [k, v] of Object.entries({ ...NEUTRAL[mode], accent, 'on-accent': onAccent, 'accent-press': accentPress, 'accent-soft': accentSoft })) {
    document.documentElement.style.setProperty(`--${k}`, v);
  }
  document.documentElement.style.colorScheme = mode; // listes et calendriers natifs assortis
  document.querySelector('meta[name=theme-color]').content = NEUTRAL[mode].bg;
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

// Dans les réglages : clair ou sombre, puis la couleur d'accent.
function appearance() {
  const swatches = THEMES.map((theme) => {
    const button = h('button', { type: 'button', className: 'ghost', 'data-theme': theme.id, onclick: () => { store.set('theme', theme.id); paint(); } },
      h('i', { 'aria-hidden': 'true' }), t(theme.name));
    return button;
  });
  const paint = () => {
    applyTheme();
    const mode = modeNow();
    for (const [i, button] of swatches.entries()) {
      button.setAttribute('aria-pressed', String(THEMES[i] === themeNow()));
      button.firstChild.style.background = THEMES[i][mode].accent;
    }
  };
  const choice = store.get('mode') ?? 'dark';
  paint();
  return h('div', { className: 'group' },
    h('label', { className: 'language' }, h('span', {}, icon('contrast'), t('Apparence')),
      h('select', { id: 'mode', onchange: (e) => { store.set('mode', e.target.value); paint(); } },
        [['dark', t('Sombre')], ['light', t('Clair')], ['auto', t('Comme l\'appareil')]].map(([v, l]) => option(v, l, v === choice)))),
    h('div', { className: 'themes', role: 'group', 'aria-label': t('Couleur') }, h('span', { className: 'themes-title' }, icon('palette'), t('Couleur')), swatches));
}

// ---------- Langue ----------
// Le plus simple et le plus sûr : on garde le choix et on recharge la page.
function switchLanguage(next) {
  store.set('lang', next);
  location.reload();
}

// Les textes écrits dans index.html.
function translatePage() {
  document.documentElement.lang = locale();
  const names = { refresh: [t('Actualiser'), 'refresh'], settings: [t('Réglages'), 'settings'], add: [t('Ajouter une tâche'), 'plus'] };
  for (const [id, [name, picture]] of Object.entries(names)) {
    $(id).setAttribute('aria-label', name);
    $(id).replaceChildren(icon(picture));
  }
  const tabs = { home: [t('Accueil'), 'house'], all: [t('Toutes'), 'list'], search: [t('Recherche'), 'search'] };
  for (const b of $('tabs').children) {
    const [name, picture] = tabs[b.dataset.tab];
    b.replaceChildren(icon(picture), h('span', {}, name));
  }
}

// ---------- Messages ----------
let toastTimer;
function toast(message, undo) {
  clearTimeout(toastTimer);
  toastBox.replaceChildren(h('span', {}, message), undo && h('button', { type: 'button', onclick: () => { toastBox.hidden = true; undo(); } }, t('Annuler')) || '');
  toastBox.hidden = false;
  toastTimer = setTimeout(() => { toastBox.hidden = true; }, undo ? 5000 : 4000);
}

function openDialog(...content) {
  dialog.replaceChildren(...content);
  if (!dialog.open) dialog.showModal();
}
const closeDialog = () => dialog.close();

function friendly(error) {
  if (error.status === 401) return t('Ta connexion Google a expiré. Reconnecte-toi.');
  if (error.status === 403) return t('Google refuse : tu n\'as pas le droit de modifier cette feuille.');
  if (error.status === 404) return t('Feuille introuvable, ou pas partagée avec ce compte. Choisis-la de nouveau.');
  if (error instanceof TypeError) return t('Pas de réseau pour joindre Google.');
  return error.message;
}

// ---------- Alarmes du téléphone (appli Android seulement) ----------
const alarmsPlugin = () => (inApp() ? window.Capacitor.Plugins?.LocalNotifications : null);
let alarmQueue = Promise.resolve();

const scheduleAlarms = (list) => {
  const plugin = alarmsPlugin();
  if (!plugin || demo) return;
  alarmQueue = alarmQueue
    .then(() => syncSheetAlarms(plugin, list().map((board) => ({ ...board, until: license.until() }))))
    .catch((error) => toast(t('Alarmes non programmées. {reason}', { reason: error.message })));
};

// Suit la copie de l'appareil : les tâches pas encore envoyées sonnent aussi.
function ring() {
  scheduleAlarms(() => (session ? all().map((s) => ({ board: s.id, me: s.me, tasks: s.tasks.map((t) => ({ ...t })) })) : []));
}

// Tableau retiré ou plus partagé : ses alarmes s'en vont, celles des autres restent.
const dropAlarms = (id) => scheduleAlarms(() => [{ board: id, me: '', tasks: [] }]);

async function silence() {
  const plugin = alarmsPlugin();
  if (!plugin) return;
  alarmQueue = alarmQueue.then(() => cancelAlarms(plugin)).catch(() => {});
  await alarmQueue;
}

// ---------- Widget, raccourcis et texte partagé (appli Android seulement) ----------
const widgetPlugin = () => (inApp() ? window.Capacitor.Plugins?.Widget : null);
let tapped = null; // geste reçu (widget, raccourci, partage) avant que le tableau soit à l'écran

// Ce que le widget affiche : les tâches de tous les tableaux. Une chaîne vide le vide : personne n'est connecté.
function showOnWidget() {
  if (demo || (session && (!current || !sheets.size))) return;
  const state = session ? JSON.stringify(widgetFor(all().map((s) => ({
    id: s.id, title: s.title, me: s.me, tasks: s.tasks, readOnly: s.readOnly, ticked: store.get(`ticked.${s.id}`, []),
  })), { now: new Date(), board: current.id })) : '';
  widgetPlugin()?.update({ state }).catch(() => {});
}

function followWidget() {
  const action = tapped;
  if (!action || !onBoard || license.blocked()) return; // essai terminé : le geste attend derrière l'écran d'achat
  tapped = null;
  const { sheet, id } = splitKey(action.taskId ?? '', current.id);
  const task = id && sheets.get(sheet)?.tasks.find((x) => x['ID'] === id);
  // La fenêtre demandée passe devant : rien derrière Membres, et l'offre d'achat ne la remplacera pas.
  const front = () => { peopleBox.close(); license.dismiss(); };
  if (action.name === 'open') { if (task) { front(); openDetail(task); } return; }
  // La tâche ira dans le tableau choisi, sinon dans celui du dernier ajout ; la fenêtre le montre.
  if (!targetSheet()) return toast(lockedNotice(all()));
  const draft = action.name === 'share' ? shareDraft(action.text, action.subject) : {};
  front();
  openForm(null, draft);
  if (action.name === 'dictate') dialog.querySelector('.mic')?.click();
  if (action.name !== 'share') return;
  // Ce qui sera enregistré doit se voir ; une courte phrase est analysée comme une dictée.
  if (draft['Description'] || draft['Lien']) dialog.querySelector('details').open = true;
  else dialog.querySelector('.analyze').click(); // texte vide : sans effet
}

widgetPlugin()?.addListener('action', (action) => { tapped = action; followWidget(); });

// ---------- Essai et déblocage (appli Android seulement, voir license.js) ----------
const knownBoards = () => (session ? store.get(userKey('boards'), []).map((b) => b.id) : []);
const license = createLicense({
  plugin: inApp() && !demo ? window.Capacitor.Plugins?.License : null,
  notifications: alarmsPlugin,
  user: () => session?.email,
  boards: knownBoards,
  google: { fetchFn: keeper.fetch((...request) => fetch(...request)), token },
  site,
  ui: {
    screen: (...content) => screen(...content),
    dialog: (content) => openDialog(content),
    close: () => closeDialog(),
    onClose: (then) => dialog.addEventListener('close', then, { once: true }),
    closeAll: () => { peopleBox.close(); closeDialog(); },
    toast: (message) => toast(message),
    silence: () => silence(),
    signOut: () => signOut(),
    open: () => start(),
    reschedule: () => { if (!onBoard) return; render(); mirror(); }, // le bandeau d'essai change aussi
    async flush() {
      if (!signedIn()) return 0;
      let count = 0;
      for (const id of knownBoards()) {
        const local = boardStore(id);
        await local.sync().catch(() => {});
        count += await local.pending();
      }
      return count;
    },
  },
});

// ---------- Miroir Google Agenda ----------
const mirrorOn = () => !demo && Boolean(session) && store.get(userKey('agenda'), false);
let mirrorQueue = Promise.resolve();

// Ce qui part vers l'agenda, tableau par tableau. Seulement ceux qu'on vient de lire : une vieille copie
// retirerait des événements ajoutés depuis un autre appareil. `off` : tous les tableaux se vident.
function mirrored(off) {
  if (off) return [...new Set([...known().map((b) => b.id), ...sheets.keys()])].map((board) => ({ board, tasks: [] }));
  return all().filter((s) => s.fresh).map((s) => ({
    board: s.id, me: s.me, color: entryOf(s.id)?.color, colorAt: entryOf(s.id)?.colorAt ?? 0,
    // L'agenda ne reçoit que ce que la feuille a déjà : les tâches en attente d'envoi attendront.
    tasks: s.tasks.filter((t) => !t.queued && !t.pending).map((t) => ({ ...t })),
  }));
}

// Un passage à la fois ; chacun part de l'état le plus récent des tâches.
function mirror({ off = false } = {}) {
  ring();
  showOnWidget();
  mirrorQueue = mirrorQueue.then(async () => {
    if (!onBoard || !signedIn() || !navigator.onLine || (!off && (unreachable || !mirrorOn() || !session.calendar))) return false;
    try {
      const gone = store.get(userKey('unmirror'), []); // tableaux retirés : leurs événements aussi
      const result = await syncMirrors(calendarApi(token), {
        sheets: [...mirrored(off), ...gone.map((board) => ({ board, tasks: [] }))], timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      if (gone.length) store.set(userKey('unmirror'), store.get(userKey('unmirror'), []).filter((id) => !gone.includes(id)));
      const colors = Object.entries(result.colors ?? {});
      for (const [id, color] of colors) patchEntry(id, color); // choisies sur un autre appareil
      if (colors.length) render();
      return result;
    } catch (error) {
      if (error instanceof TypeError) return false; // sans réseau : le prochain passage rattrapera
      // Un autre 403 (API non activée, quota) n'est pas un retrait d'accès : on montre son message.
      if (error.status === 401 || (error.status === 403 && /insufficient/i.test(error.message))) {
        // Accès retiré ou refusé : le reste de l'outil continue.
        session = { ...session, calendar: false };
        store.set('session', session);
        toast(t('Agenda : accès refusé. Réactive les rappels dans les réglages.'));
      } else toast(t('Agenda non mis à jour. {reason}', { reason: error.message }));
      return false;
    }
  });
  return mirrorQueue;
}

async function authorizeAgenda() {
  const next = await google_.signIn(config.clientId, { calendar: true });
  if (next.email !== session.email) throw new Error(t('Choisis le même compte : {email}.', { email: session.email }));
  if (!next.calendar) throw new Error(t('Il faut cocher les accès à l\'agenda dans la fenêtre de Google.'));
  session = next;
  store.set('session', session);
  store.set(userKey('agenda'), true);
  closeDialog();
  const result = await mirror();
  if (result) showMirrorResult(result);
}

// Reste affiché : il faut le lire pour savoir pourquoi rien ne sonne ou où trouver l'agenda.
function showMirrorResult({ total, silent }) {
  openDialog(h('div', {},
    heading('calendar', t('Agenda « ConsiderTaskDone » à jour')),
    h('p', {}, total > 1 ? t('{total} tâches copiées.', { total }) : t('{total} tâche copiée.', { total })),
    silent > 0 && h('p', { className: 'banner' }, silent > 1
      ? t('{silent} sans rappel : elles ne sonneront pas. Pour être averti, mets « Rappel ? » à Oui dans la tâche.', { silent })
      : t('{silent} sans rappel : elle ne sonnera pas. Pour être averti, mets « Rappel ? » à Oui dans la tâche.', { silent })),
    h('p', { className: 'hint' }, t('Sur ton téléphone, si tu ne le vois pas : ouvre Google Agenda, puis le menu, et coche l\'agenda « ConsiderTaskDone » sous ton compte.')),
    h('div', { className: 'actions' }, h('button', { type: 'button', className: 'primary', onclick: closeDialog }, t('OK')))));
}

// Proposé une seule fois, au moment où ça sert : la première tâche à soi avec une date.
function offerAgenda(task, name) {
  if (demo || inApp() || !navigator.onLine || mirrorOn() || store.get(userKey('agendaOffered'), false)) return;
  if (!task['Échéance'] || task['Rappel ?'] !== 'Oui' || task['Assigné à'] !== name) return;
  store.set(userKey('agendaOffered'), true);
  explainAgenda(true);
}

// Écran d'explication avant la fenêtre de Google.
function explainAgenda(offered = false) {
  google_.preload().catch((e) => toast(e.message));
  openDialog(h('div', {},
    heading('calendar', offered ? t('Veux-tu que ton téléphone te le rappelle ?') : t('Rappels par l\'agenda')),
    h('p', {}, t('L\'appli crée dans ton Google Agenda un agenda « ConsiderTaskDone » et y copie les tâches datées qui te sont assignées. Ton téléphone sonne alors pour les tâches où « Rappel ? » est à Oui.')),
    h('p', {}, t('Pour changer une tâche, fais-le ici : ce que tu modifies dans l\'agenda est remplacé. La mise à jour se fait quand l\'appli est ouverte.')),
    h('p', { className: 'hint' }, t('Google demandera de créer des agendas et de voir la liste des tiens (pour retrouver « ConsiderTaskDone »). Tes autres événements restent hors d\'accès.')),
    offered && h('p', { className: 'hint' }, t('Tu pourras aussi le faire plus tard dans ⚙️.')),
    h('div', { className: 'actions' },
      h('button', { type: 'button', className: 'ghost', onclick: closeDialog }, t('Plus tard')),
      h('button', { type: 'button', className: 'primary', id: 'authorize', onclick: (e) => busy(e.currentTarget, authorizeAgenda) }, t('Autoriser')))));
}

async function stopAgenda() {
  closeDialog();
  const removed = session.calendar && await mirror({ off: true });
  store.set(userKey('agenda'), null);
  toast(removed ? t('Rappels arrêtés, événements retirés') : t('Rappels arrêtés. Les événements déjà créés restent dans ton agenda.'));
}

function agendaButtons() {
  if (inApp()) return []; // le téléphone sonne lui-même
  const active = mirrorOn() && session.calendar;
  return [h('div', { className: 'withdot' },
    h('div', { className: 'stack' },
      !active && h('button', { type: 'button', className: 'ghost', id: 'agenda', onclick: () => explainAgenda() }, icon('calendar'), mirrorOn() ? t('Réactiver les rappels par l\'agenda') : t('Rappels par l\'agenda')),
      mirrorOn() && h('button', { type: 'button', className: 'ghost', id: 'agendaoff', onclick: stopAgenda }, icon('calendar'), t('Arrêter les rappels par l\'agenda'))),
    helpDot('rappels'))];
}

// ---------- Données ----------
function boardStore(id) {
  const email = demo ? 'demo@exemple' : session.email;
  return createLocal({ remote: createStore(api, id, { email }), db, key: `${email}.${id}`, email, onNotice: toast });
}

// Ce que l'écran montre. Sert à ne pas redessiner quand rien n'a changé.
let painted = '';
const stamp = () => JSON.stringify([allTasks().map(({ pending, ...task }) => task), all().map((s) => [s.id, s.title, s.readOnly, s.choices, entryOf(s.id)?.color]),
  ui.sheet, waiting(), unreachable, Boolean(signedIn())]);

// Un redessin remplace les cartes : pendant qu'un doigt en tient une, il attend qu'il la lâche.
let held = false, later = false;
addEventListener('pointerdown', (e) => { held = Boolean(e.target.closest?.('.card')); }, true);
for (const end of ['pointerup', 'pointercancel', 'blur']) {
  addEventListener(end, () => {
    held = false;
    if (later) setTimeout(render);
  });
}

// `updates` : [tableau, ce qu'on vient d'en lire].
function show(updates) {
  const before = updates.map(([s]) => [s, { tasks: s.tasks, choices: s.choices, pending: s.pending }]);
  for (const [s, data] of updates) Object.assign(s, { tasks: tag(data.tasks, s.id), choices: withMe(data.choices, s.me), pending: data.pending });
  if (stamp() === painted) for (const [s, old] of before) Object.assign(s, old); // rien de neuf : mêmes objets, mêmes cartes
  else render();
}

// Reprend les copies de l'appareil, sauf si une modification est en train de se faire.
async function adopt() {
  const set = sheets, asked = revision;
  const views = await Promise.all(all().map(async (s) => [s, await s.repo.cached()]));
  if (set === sheets && asked === revision && !writes) show(views.filter(([, view]) => view));
}

async function refresh({ quiet = false } = {}) {
  if (!onBoard || writes) return null;
  const set = sheets, asked = revision, focused = current;
  // `fresh` dès que la feuille répond, même si le résultat est écarté : la copie de l'appareil, elle, est à jour.
  const results = await Promise.all(all().map((s) => s.repo.load()
    .then((data) => { s.fresh = true; return { s, data }; }, (error) => ({ s, error }))));
  if (asked !== revision || set !== sheets) return null; // une modification est arrivée pendant la lecture
  const read = results.filter((r) => r.data), failed = results.filter((r) => r.error);
  if (failed.some(({ error }) => error instanceof TypeError)) unreachable = true;
  else if (read.length) unreachable = false;
  show(read.map(({ s, data }) => [s, data]));
  for (const { s, error } of failed) if (!quiet || !(error instanceof TypeError || error.status === 401)) toast(about(s, friendly(error)));
  if (failed.length) {
    await adopt();
    render();
  } else if (!quiet) toast(t('À jour'));
  if (read.length) {
    await catchUp();
    license.sheets();
    mirror();
  }
  return read.find(({ s }) => s === focused)?.data ?? null;
}

// Les tâches récurrentes dont l'échéance est passée font apparaître la suivante, cochées ou non.
// Pas par write() : son rattrapage d'erreur relance refresh(), qui nous rappellerait en boucle.
async function catchUp() {
  const set = sheets;
  for (const s of all()) {
    if (!onBoard) return; // écran d'achat ou retour à la liste
    if (s.readOnly || !s.fresh) continue;
    writes++;
    revision++;
    try {
      const created = await s.repo.catchUp();
      if (created.length && set === sheets) {
        s.tasks.push(...tag(created, s.id));
        render();
      }
    } catch (error) {
      toast(about(s, t('La prochaine tâche récurrente n\'a pas été créée. {reason}', { reason: friendly(error) })));
    }
    writes--;
  }
}

// Les membres se gèrent en ligne seulement ; les tâches, elles, attendent sur l'appareil.
function needsSignIn() {
  if (demo || signedIn()) return false;
  toast(t('Reconnecte-toi à Google pour gérer les membres.'));
  return true;
}

async function reconnect() {
  const before = session?.email;
  session = await google_.signIn(config.clientId, { email: before });
  store.set('session', session);
  if (session.email !== before) [sheets, current, onBoard] = [new Map(), null, false];
  if (!onBoard) return start(); // autre compte, ou aucun tableau ouvert
  unreachable = false;
  await revalidate();
}

async function write(sheet, job) {
  writes++;
  revision++;
  try {
    await job();
  } catch (error) {
    if (error.status === 403) sheet.readOnly = true;
    toast(about(sheet, t('Non enregistré. {reason}', { reason: friendly(error) })));
    writes--;
    await refresh({ quiet: true });
    return;
  }
  writes--;
  await adopt();
  if (!writes) mirror();
}

// Affiché tout de suite, synchronisé ensuite, dans la feuille de la tâche. Une tâche récurrente cochée fait apparaître la suivante.
function apply(task, changes, onNext) {
  const sheet = sheetOf(task);
  Object.assign(task, changes);
  render();
  return write(sheet, async () => {
    const { created } = await sheet.repo.update(task['ID'], changes);
    if (!created) return;
    sheet.tasks.push(...tag([created], sheet.id));
    render();
    onNext?.(created);
  });
}

function act(action, task) {
  const sheet = sheetOf(task);
  const changes = changesFor(action, task, sheet.me);
  const previous = Object.fromEntries(Object.keys(changes).map((k) => [k, task[k]]));
  const id = task['ID'];
  let next;
  const saved = apply(task, changes, (created) => { next = created; });
  const messages = { postpone: t('Reportée à demain'), claim: t('C\'est à toi'), cancel: t('Supprimée'), reopen: t('Remise à faire') };
  let message = messages[action];
  if (action === 'done') message = celebrate();
  if (action === 'postpone') softly();
  const undo = () => apply(sheet.tasks.find((x) => x['ID'] === id) ?? task, previous);
  toast(message, undo);
  saved.then(() => next && toast(`${message} ${t('Prochaine : {date}', { date: when(next['Échéance']) })}`, undo));
}

const members = (sheet) => sheet.choices['Assigné à'].filter((n) => n !== UNASSIGNED);

// Écrit un changement de membre dans la feuille et le reporte à l'écran. Rend les noms changés.
async function saveMember(change, sheet = current) {
  let names;
  writes++;
  revision++;
  try {
    names = await sheet.repo.saveMember(change);
  } catch (error) {
    throw new Error(friendly(error));
  } finally {
    writes--;
  }
  sheet.choices = { ...sheet.choices, 'Assigné à': [UNASSIGNED, ...names] };
  const renamed = {};
  if (change.from != null && change.to != null) {
    // Le nom tel que la feuille l'a écrit ; pas sa position, la liste a pu changer ailleurs.
    const to = change.to.trim().replace(/\s+/g, ' ');
    renamed[change.from] = to;
    for (const task of sheet.tasks) {
      if (task['Assigné à'] === change.from) task['Assigné à'] = to;
      task['Participants'] = task['Participants'].split(',').map((p) => renamed[p.trim()] ?? p.trim()).filter(Boolean).join(', ');
    }
    if (change.from === sheet.me) {
      sheet.me = to;
      if (sheet === current) me = to;
      if (!demo) store.set(userKey(`me.${sheet.id}`), to);
    }
  }
  render();
  mirror(); // un membre renommé ou supprimé change qui sonne
  return renamed;
}

// Deuxième fenêtre, par-dessus le formulaire : rien de ce qui est tapé n'est perdu.
function openMembers(form, sheet = current) {
  if (needsSignIn()) return;
  let invitation = null;
  const draw = () => peopleBox.replaceChildren(peoplePanel({
    names: members(sheet), me: sheet.me, readOnly: sheet.readOnly, save, redraw: draw, onClose: () => peopleBox.close(),
    onIdentity: demo || form ? null : () => { peopleBox.close(); changeIdentity(sheet); },
    sharing: demo ? null : { share, send, copy, resend: () => { invitation = { email: '' }; draw(); peopleBox.scrollTop = 0; }, invitation },
  }));
  const link = () => inviteLink(site, sheet.id, { from: session.name || sheet.me, board: sheet.title });
  const outcome = (result) => ({
    shared: t('Invitation prête : termine l\'envoi dans l\'appli choisie.'),
    copied: t('Lien copié. Colle-le dans un texto ou Messenger.'),
    manual: t('Copie ce lien : {link}', { link: link() }),
    cancelled: '',
  })[result];
  const send = async (email) => outcome(await sendInvite({ plugin: invitePlugin(), navigator }, {
    title: 'ConsiderTaskDone', url: link(),
    text: email ? t('Je t\'invite à notre liste de tâches partagée. Touche le lien, puis connecte-toi avec {email}.', { email })
      : t('Je t\'invite à notre liste de tâches partagée. Touche le lien pour la voir.'),
  }));
  const copy = async () => outcome(await copyLink(navigator, link()));
  async function share(email) {
    try {
      // Le courriel de Google sert de secours : son bouton « Ouvrir » mène à la feuille, pas à l'appli.
      await shareSheet(keeper.fetch((...request) => fetch(...request)), await token(), sheet.id,
        { email, message: t('Touche ce lien pour voir nos tâches dans ConsiderTaskDone (pas le bouton « Ouvrir » de Google) : {link}', { link: link() }) });
    } catch (error) {
      throw new Error(error instanceof TypeError ? friendly(error) : error.message);
    }
    invitation = { email };
    peopleBox.scrollTop = 0;
  }
  async function save(change) {
    const renamed = await saveMember(change, sheet);
    draw();
    form?.setPeople(sheet.choices['Assigné à'], renamed);
  }
  draw();
  peopleBox.showModal();
}

// Où ajouter : le tableau filtré, sinon celui du dernier ajout.
function targetSheet() {
  const open = writable();
  const pick = (id) => open.find((s) => s.id === id);
  return pick(ui.sheet) ?? pick(store.get(userKey('addTo'))) ?? pick(current.id) ?? open[0];
}

function openForm(existing, prefill) {
  let sheet = existing ? sheetOf(existing) : targetSheet();
  if (!sheet) return;
  const lastKey = () => userKey(`last.${sheet.id}`);
  const last = { ...store.get(lastKey(), {}) };
  if (!sheet.choices['Assigné à'].includes(last['Assigné à'])) delete last['Assigné à']; // membre supprimé ou renommé
  const task = existing ?? { ...defaults(sheet.me, last), ...prefill };
  const picker = !several() ? null : {
    list: (existing ? [sheet] : writable()).map((s) => ({ id: s.id, title: s.title, color: colorFor(s.id) })),
    selected: sheet.id,
    onChange: (id) => {
      const before = sheet.me;
      sheet = sheets.get(id);
      form.setSheet(sheet.choices, sheet.me, before);
    },
  };
  const form = taskForm({
    task, choices: sheet.choices, sheets: picker, analyze: (text) => interpret(text, { choices: sheet.choices }),
    editing: Boolean(existing), onClose: closeDialog, onMembers: () => openMembers(form, sheet),
    onSubmit: (values, initial) => {
      closeDialog();
      if (existing) {
        const typed = Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== initial[k]));
        if (!Object.keys(typed).length) return;
        const next = validate({ ...existing, ...typed }, sheet.me);
        const changes = Object.fromEntries(COLUMNS.filter((c) => next[c] !== existing[c]).map((c) => [c, next[c]]));
        let follow;
        apply(existing, changes, (created) => { follow = created; })
          .then(() => toast(follow ? t('Enregistré. Prochaine : {date}', { date: when(follow['Échéance']) }) : t('Enregistré')));
      } else {
        const target = sheet;
        const draft = validate({ ...task, ...values, 'Créé par': target.me }, target.me);
        store.set(lastKey(), Object.fromEntries(REMEMBERED.map((k) => [k, draft[k]])));
        if (several()) {
          store.set(userKey('addTo'), target.id);
          if (ui.sheet && ui.sheet !== target.id) filterOn(target.id); // on doit la voir arriver
        }
        const shown = { ...draft, 'ID': `nouveau-${Date.now()}`, pending: true, sheet: target.id };
        target.tasks.push(shown);
        render();
        write(target, async () => {
          Object.assign(shown, await target.repo.create(draft), { pending: false });
          render();
          const board = target.title, id = shown['ID'];
          if (shown.queued) toast(about(target, t('Gardée sur l\'appareil, envoyée dès que possible.')));
          else toast(several() ? t('Ajoutée dans « {board} » : {id}', { board, id }) : t('Ajoutée : {id}', { id }));
        });
        offerAgenda(draft, target.me);
      }
    },
  });
  openDialog(form);
}

function openDetail(task) {
  const link = /^https?:\/\//i.test(task['Lien']);
  const sheet = sheetOf(task);
  openDialog(h('div', { className: 'detail' },
    h('h2', {}, task['Tâche']),
    several() && h('p', { className: 'sheettag' }, swatch(colorFor(sheet.id)), sheet.title),
    h('dl', {}, COLUMNS.flatMap((c) => [h('dt', {}, fieldName(c)), h('dd', {}, c === 'ID' && task.queued ? t('En attente d\'envoi') : c === 'Lien' && link ? h('a', { href: task[c], target: '_blank', rel: 'noopener noreferrer' }, task[c]) : label(c, task[c]) || '—')])),
    task.createdBy && h('p', { className: 'hint' }, t('Créée par le compte {email}', { email: task.createdBy })),
    task.modifiedBy && h('p', { className: 'hint' }, t('Dernière modification : {by}', { by: task.modifiedBy })),
    h('div', { className: 'actions' },
      h('button', { type: 'button', className: 'ghost', onclick: closeDialog }, t('Fermer')),
      !sheet.readOnly && !task.pending && task['Statut'] !== 'Annulé' && h('button', { type: 'button', className: 'ghost danger', onclick: () => { closeDialog(); act('cancel', task); } }, t('Supprimer')),
      !sheet.readOnly && !task.pending && h('button', { type: 'button', className: 'primary', onclick: () => openForm(task) }, t('Modifier')))));
}

// ---------- Vues ----------
const SECTION_ICONS = { day: 'calendar', overdue: 'alert', mine: 'clipboard-check', appointments: 'calendar', unassigned: 'users', done: 'clipboard-check', allTasks: 'clipboard-check', allAppointments: 'calendar', search: 'search' };

function section(key, label, list, { late = false, empty = '', guide = null } = {}) {
  if (!list.length && !empty) return null;
  const { items, page, pages } = views.paginate(list, ui.pages[key] ?? 1);
  const go = (p) => { ui.pages[key] = p; render(); };
  const badge = (sheet) => (several() ? { title: sheet.title, color: colorFor(sheet.id) } : null);
  return h('section', { className: late ? 'late' : '', 'data-section': key },
    h('h2', {}, icon(SECTION_ICONS[key]), label, h('small', {}, String(list.length)), guide && visible().some((s) => !s.readOnly) && helpDot(guide)),
    items.map((task) => {
      const sheet = sheetOf(task);
      return card(task, { me: sheet.me, late, readOnly: sheet.readOnly, sheet: badge(sheet), onAction: act, onDetail: openDetail });
    }),
    !list.length && emptyState(SECTION_ICONS[key], empty),
    pages > 1 && h('nav', { className: 'pager' },
      h('button', { type: 'button', disabled: page === 1, onclick: () => go(page - 1) }, t('Précédent')),
      h('span', {}, t('Page {page} sur {pages}', { page, pages })),
      h('button', { type: 'button', disabled: page === pages, onclick: () => go(page + 1) }, t('Suivant'))));
}

function calendar() {
  const today = formatDate(new Date());
  const move = (n) => { ui.day = addDays(ui.day, n); render(); };
  return h('div', { className: 'week' },
    h('button', { type: 'button', 'aria-label': t('Semaine précédente'), onclick: () => move(-7) }, icon('chevron-left')),
    weekDays(ui.day).map((iso) => {
      const count = views.onDay(shownTasks(), iso).filter((task) => task['Statut'] !== 'Fait').length;
      const d = new Date(`${iso}T12:00`);
      return h('button', {
        type: 'button', 'data-day': iso, className: [iso === ui.day && 'selected', iso === today && 'today'].filter(Boolean).join(' '),
        'aria-label': t('{date}, {count} à faire', { date: when(iso), count }), onclick: () => { ui.day = iso; render(); },
      }, h('span', {}, d.toLocaleDateString(locale(), { weekday: 'narrow' })), h('b', {}, String(d.getDate())), h('i', {}, count ? '•' : ''));
    }),
    h('button', { type: 'button', 'aria-label': t('Semaine suivante'), onclick: () => move(7) }, icon('chevron-right')));
}

// Ce qui sert souvent est sur l'accueil, pas dans les réglages.
function homeBar() {
  return h('div', { className: 'homebar' },
    h('button', { type: 'button', className: 'ghost', onclick: chooseMembers }, icon('users'), t('Membres')),
    !demo && h('button', { type: 'button', className: 'ghost', onclick: switchBoard }, icon('layers'), t('Changer de tableau')),
    helpButton());
}

// Chaque tableau a ses membres : avec la vue d'ensemble, on demande lequel.
function chooseMembers() {
  if (visible().length === 1) return openMembers(null, visible()[0]);
  openDialog(h('div', {},
    heading('users', t('Membres de quel tableau ?')),
    h('div', { className: 'sheetlist' }, all().map((s) => boardCard(s.title, () => { closeDialog(); openMembers(null, s); }, colorFor(s.id)))),
    h('div', { className: 'actions' }, h('button', { type: 'button', className: 'ghost', onclick: closeDialog }, t('Fermer')))));
}

// Filtre par tableau, en tête de chaque onglet.
function sheetBar() {
  if (!several()) return null;
  const chip = (id, ...content) => h('button', { type: 'button', 'data-sheet': id, 'aria-pressed': String(ui.sheet === id), onclick: () => filterOn(id) }, content);
  return h('nav', { className: 'sheetbar', 'aria-label': t('Filtrer par tableau') },
    chip('', getLang() === 'en' ? 'All' : 'Tous'), all().map((s) => chip(s.id, swatch(colorFor(s.id)), h('span', {}, s.title))));
}

// Le redessin ne doit pas ramener la rangée au début ni laisser le filtre choisi hors champ.
function keepChipInView(scrolled) {
  const bar = main.querySelector('.sheetbar');
  if (!bar) return;
  bar.scrollLeft = scrolled;
  const box = bar.getBoundingClientRect(), chip = bar.querySelector('[aria-pressed=true]')?.getBoundingClientRect();
  if (chip) bar.scrollLeft += Math.max(0, chip.right - box.right) - Math.max(0, box.left - chip.left);
}

function switchBoard() {
  store.set(userKey('active'), null);
  showBoards();
  scrollTo(0, 0);
}

function renderHome() {
  const tasks = shownTasks();
  const view = views.home(tasks, meOf);
  return [
    homeBar(),
    calendar(),
    section('day', ui.day === formatDate(new Date()) ? t('Aujourd\'hui') : when(ui.day), views.onDay(tasks, ui.day), { empty: t('Rien de prévu.') }),
    section('overdue', t('En retard'), view.overdue, { late: true }),
    section('mine', t('Mes tâches'), view.tasks, { empty: t('Rien pour toi. Profites-en.'), guide: 'gestes' }),
    section('appointments', t('Rendez-vous'), view.appointments),
    section('unassigned', t('Non assigné'), view.unassigned, { guide: 'libres' }),
    // Une tâche cochée reste à l'écran (sauf si le jour affiché la montre déjà).
    section('done', t('Faites aujourd\'hui'), view.done.filter((task) => !task['Échéance'].startsWith(ui.day))),
  ];
}

function renderAll() {
  const tasks = shownTasks();
  const people = [...new Set([...visible().flatMap((s) => s.choices['Assigné à']), ...tasks.map((task) => task['Assigné à']).filter(Boolean)])]; // anciens membres compris
  const list = views.sort(views.filter(tasks, ui), ui.sort);
  const change = (key, value) => { ui[key] = value; ui.pages = {}; render(); };
  const sorts = { due: t('Échéance'), priority: t('Priorité'), person: t('Personne'), category: t('Catégorie') };
  return [
    h('div', { className: 'filters' },
      h('label', {}, h('span', {}, icon('users'), t('Personne')), h('select', { onchange: (e) => change('person', e.target.value) }, option('', t('Tous'), !ui.person), people.map((p) => option(p, label('Assigné à', p), p === ui.person)))),
      h('label', {}, h('span', {}, icon('filters'), t('Trier par')), h('select', { onchange: (e) => change('sort', e.target.value) }, Object.entries(sorts).map(([v, l]) => option(v, l, v === ui.sort)))),
      h('label', { className: 'inline' }, h('input', { type: 'checkbox', checked: ui.showDone, onchange: (e) => change('showDone', e.target.checked) }), t('Terminées'))),
    section('allTasks', t('Tâches'), list.filter((task) => task['Type'] !== 'Rendez-vous'), { empty: t('Aucune tâche.') }),
    section('allAppointments', t('Rendez-vous'), list.filter((task) => task['Type'] === 'Rendez-vous'), { empty: t('Aucun rendez-vous.') }),
  ];
}

function renderSearch() {
  const results = h('div', {});
  const fill = () => results.replaceChildren(...[section('search', t('Résultats'), views.search(shownTasks(), ui.query), { empty: ui.query ? t('Rien trouvé.') : t('Écris un mot.') })]);
  fill();
  const input = h('input', { type: 'search', id: 'query', placeholder: t('Chercher…'), 'aria-label': t('Chercher'), value: ui.query, oninput: (e) => { ui.query = e.target.value; ui.pages.search = 1; fill(); } });
  return [h('div', { className: 'searchfield' }, icon('search'), input), results];
}

function syncBanner() {
  if (demo) return null;
  const n = waiting();
  const count = !n ? '' : n > 1 ? t('{waiting} changements en attente d\'envoi.', { waiting: n }) : t('{waiting} changement en attente d\'envoi.', { waiting: n });
  if (!signedIn()) {
    if (navigator.onLine) google_.preload().catch(() => {});
    return h('p', { className: 'banner' }, `${t('Ta connexion Google a expiré.')} ${count} `,
      h('button', { type: 'button', className: 'link', id: 'signin', onclick: (e) => busy(e.currentTarget, reconnect) }, t('Reconnecter')));
  }
  if (unreachable || !navigator.onLine) return h('p', { className: 'banner' }, `${t('Hors ligne. Continue : tout partira au retour du réseau.')} ${count}`);
  return count && h('p', { className: 'banner' }, count);
}

function render() {
  if (!onBoard) return;
  $('boardname').textContent = several() && !ui.sheet ? t('Tous les tableaux') : visible()[0].title;
  if (ui.tab === 'search' && $('query') === document.activeElement) return;
  later = held;
  if (held) return;
  painted = stamp();
  const content = { home: renderHome, all: renderAll, search: renderSearch }[ui.tab]();
  main.dataset.view = ui.tab; // sur grand écran, chaque onglet a sa disposition
  const locked = visible().filter((s) => s.readOnly);
  const scrolled = main.querySelector('.sheetbar')?.scrollLeft ?? 0;
  main.replaceChildren(...[
    demo && h('p', { className: 'banner' }, t('Mode démo : données fictives, rien n\'est envoyé à Google.')),
    license.banner(),
    locked.length > 0 && h('p', { className: 'banner' }, lockedNotice(locked)),
    syncBanner(),
    sheetBar(),
    ...content,
  ].filter(Boolean));
  keepChipInView(scrolled);
  $('add').hidden = locked.length === visible().length;
  for (const b of $('tabs').children) b.setAttribute('aria-current', String(b.dataset.tab === ui.tab));
}

// ---------- Écrans de départ ----------
function chrome(visible) {
  if (visible) leaveLogin(); // tableau ouvert juste après la connexion : l'en-tête revient
  for (const id of ['tabs', 'add', 'settings', 'refresh']) $(id).hidden = !visible;
}

// `bare` : l'écran de connexion, sans en-tête. `login` : ses couleurs sont celles de la marque, toujours sombres.
function leaveLogin() {
  if (!document.body.classList.contains('login')) return;
  document.body.classList.remove('bare', 'login');
  applyTheme(); // la barre du téléphone reprend l'apparence choisie
}

function screen(...content) {
  if (license.blocked() && !content[0]?.matches?.('.paywall')) return; // essai terminé : rien ne recouvre l'écran d'achat
  onBoard = false;
  chrome(false);
  leaveLogin();
  $('boardname').textContent = 'ConsiderTaskDone';
  delete main.dataset.view;
  main.replaceChildren(h('div', { className: 'welcome' }, ...content.filter(Boolean)));
}

async function busy(button, job) {
  button.disabled = true;
  try { await job(); } catch (error) { toast(friendly(error)); }
  button.disabled = false;
}

const openWritten = () => openDialog(helpPanel({ onClose: closeDialog }));
const openHelp = () => openTour({ inApp: inApp(), onWritten: openWritten });
const helpButton = () => h('button', { type: 'button', className: 'help-round', 'aria-label': t('Aide'), title: t('Aide'), onclick: openHelp }, h('span', { 'aria-hidden': 'true' }, '?'));

function showWelcome(message) {
  if (configured) google_.preload().catch((e) => toast(e.message));
  screen(
    h('div', { className: 'brand' },
      h('img', { src: 'icons/sceau.png', alt: '', width: 136, height: 136 }),
      h('h1', {}, 'ConsiderTaskDone'),
      h('p', {}, t('Tes tâches dans ta propre feuille Google. Partage la feuille pour la partager avec d\'autres.'))),
    message && h('p', { className: 'banner' }, message),
    tourPreview(),
    configured
      ? h('button', { type: 'button', className: 'primary', id: 'signin', onclick: (e) => busy(e.currentTarget, async () => {
        session = await google_.signIn(config.clientId);
        store.set('session', session);
        await start();
      }) }, h('i', { className: 'gmark', 'aria-hidden': 'true' }), h('span', {}, t('Se connecter avec Google')))
      : h('p', { className: 'banner' }, t('La connexion Google n\'est pas encore configurée (voir le README, étapes 1 et 2).')),
    h('a', { href: '?demo', className: 'ghost button', id: 'demo' }, icon('play'), h('span', {}, t('Essayer la démo'))),
    // Écrit dans l'autre langue : on doit pouvoir le lire même sans comprendre celle de l'écran.
    h('button', { type: 'button', className: 'link', id: 'lang', onclick: () => switchLanguage(getLang() === 'en' ? 'fr' : 'en') }, getLang() === 'en' ? 'Français' : 'English'));
  document.body.classList.add('bare', 'login');
  document.querySelector('meta[name=theme-color]').content = NEUTRAL.dark.bg;
}

function remember(entry) {
  store.set(userKey('boards'), upsert(known(), entry));
  store.set(userKey('unmirror'), store.get(userKey('unmirror'), []).filter((id) => id !== entry.id));
  store.set(userKey('active'), entry.id);
}

function setColor(id, color) {
  patchEntry(id, { color, colorAt: Date.now() });
  if (!onBoard) return; // à l'ouverture du tableau, l'agenda suivra
  render();
  mirror();
}

const colorChoice = (id) => h('div', { className: 'colorchoice' },
  h('p', { className: 'hint' }, t('Sa couleur, ici et dans ton agenda (pour toi seulement) :')),
  colorPicker(entryOf(id).color, (color) => setColor(id, color)));

// À l'ajout d'un tableau à côté d'un autre : sa couleur, déjà proposée.
function askColor(id) {
  openDialog(h('div', {},
    heading('palette', t('Couleur du tableau')),
    h('p', {}, t('« {board} » s\'affiche maintenant avec tes autres tableaux.', { board: entryOf(id).title })),
    colorChoice(id),
    h('div', { className: 'actions' }, h('button', { type: 'button', className: 'primary', onclick: closeDialog }, t('OK')))));
}

async function openAdded(id) {
  const added = await openBoard(id);
  if (added && known().length > 1 && !license.blocked()) askColor(id);
}

function renameProblem(error) {
  if (error.status === 403) return t('Tu peux seulement lire cette feuille : son nom n\'a pas changé.');
  if (error.status === 401) return t('Ta connexion Google a expiré. Reconnecte-toi, puis réessaie.');
  if (error instanceof TypeError) return t('Pas de réseau : le nom n\'a pas changé.');
  return t('Le nom n\'a pas changé. {reason}', { reason: friendly(error) });
}

// Crayon d'une carte : nom (celui de la feuille), couleur (la mienne), retrait de la liste.
function editBoard(entry) {
  const input = h('input', { name: 'boardtitle', value: entry.title, maxLength: 100, autocomplete: 'off' });
  const error = h('p', { className: 'hint error', role: 'alert' });
  const rename = async (e) => {
    e.preventDefault();
    const button = e.submitter;
    let title = input.value.trim().replace(/\s+/g, ' ');
    if (title) title = tagTitle(title);
    error.textContent = '';
    if (!title) error.textContent = t('Écris un nom.');
    else if (title === entry.title) return closeDialog();
    else if (!signedIn()) error.textContent = t('Ta connexion Google a expiré. Reconnecte-toi, puis réessaie.');
    if (error.textContent) return;
    button.disabled = true;
    try {
      await api.rename(entry.id, title);
    } catch (failure) {
      error.textContent = renameProblem(failure);
      button.disabled = false;
      return;
    }
    patchEntry(entry.id, { title });
    await boardStore(entry.id).remember({ title }); // la copie de l'appareil, affichée avant la réponse de Google
    const open = sheets.get(entry.id);
    if (open) open.title = title;
    closeDialog();
    toast(t('Le tableau s\'appelle maintenant « {board} »', { board: title }));
  };
  openDialog(h('div', {},
    heading('pencil', t('Modifier le tableau')),
    h('form', { noValidate: true, onsubmit: rename },
      h('label', {}, t('Nom du tableau'), input),
      h('p', { className: 'hint' }, t('C\'est le nom de la feuille Google : toutes les personnes qui la partagent verront le nouveau nom.')),
      error,
      h('button', { type: 'submit', className: 'primary' }, t('Renommer'))),
    colorChoice(entry.id),
    h('button', { type: 'button', className: 'link', id: 'removeboard', onclick: () => confirmRemoval(entryOf(entry.id)) }, t('Retirer de mes tableaux')),
    h('div', { className: 'actions' }, h('button', { type: 'button', className: 'ghost', onclick: closeDialog }, t('Fermer')))));
  // Fermée par un bouton, Échap ou le retour : la liste est redessinée (nom, couleur, retrait).
  dialog.addEventListener('close', () => { if (main.querySelector('#create')) showBoards(); }, { once: true }); // si la liste est toujours là
}

async function confirmRemoval(entry) {
  const count = await boardStore(entry.id).pending();
  openDialog(h('div', {},
    heading('trash', t('Retirer « {board} » ?', { board: entry.title })),
    h('p', {}, t('Ses tâches ne s\'afficheront plus ici. La feuille et les autres membres ne changent pas ; « Choisir une feuille » le remet.')),
    count > 0 && h('p', { className: 'banner' }, count > 1 ? t('{count} changements ne sont pas encore envoyés à Google et seront perdus.', { count }) : t('Un changement n\'est pas encore envoyé à Google et sera perdu.')),
    h('div', { className: 'actions' },
      h('button', { type: 'button', className: 'ghost', onclick: closeDialog }, t('Annuler')),
      h('button', { type: 'button', className: 'ghost danger', onclick: () => removeBoard(entry.id) }, t('Retirer')))));
}

async function removeBoard(id) {
  store.set(userKey('boards'), known().filter((b) => b.id !== id));
  for (const key of ['active', 'only', 'addTo']) if (store.get(userKey(key)) === id) store.set(userKey(key), null);
  // Ses événements d'agenda partiront au prochain passage.
  if (mirrorOn()) store.set(userKey('unmirror'), [...store.get(userKey('unmirror'), []), id]);
  sheets.delete(id);
  if (current?.id === id) current = all()[0] ?? null;
  dropAlarms(id);
  if (!known().length) widgetPlugin()?.update({ state: '' }).catch(() => {});
  await boardStore(id).clear();
  closeDialog(); // la liste se redessine à la fermeture (voir editBoard)
}

// « ConsiderTaskDone », puis « ConsiderTaskDone 2 » : on doit pouvoir les distinguer sans rien saisir.
function newTitle() {
  const taken = new Set(known().map((b) => b.title));
  let title = 'ConsiderTaskDone';
  for (let n = 2; taken.has(tagTitle(title)); n++) title = `ConsiderTaskDone ${n}`;
  return tagTitle(title);
}

// La vue d'ensemble, depuis la liste.
async function openAll() {
  const active = store.get(userKey('active'));
  const ids = known().map((b) => b.id);
  store.set(userKey('only'), null);
  await openBoard(ids.includes(active) ? active : ids[0], { keep: true });
}

function showBoards() {
  const list = known();
  if (!signedIn()) google_.preload().catch(() => {});
  screen(
    h('h1', {}, t('Choisir un tableau')),
    h('p', {}, t('Connecté : {email}', { email: session.email })),
    !signedIn() && h('button', { type: 'button', className: 'primary', id: 'signin', onclick: (e) => busy(e.currentTarget, reconnect) }, t('Reconnecter')),
    list.length > 1 && h('p', { className: 'hint' }, t('Leurs tâches s\'affichent ensemble, chacune avec la couleur de son tableau.')),
    ...list.map((b) => h('div', { className: 'boardrow' },
      boardCard(b.title, (e) => busy(e.currentTarget, () => openBoard(b.id)), colorOf(b.color).hex),
      h('button', { type: 'button', className: 'ghost boardedit', 'aria-label': t('Modifier « {board} »', { board: b.title }), onclick: () => editBoard(entryOf(b.id)) }, icon('pencil')))),
    list.length > 1 && h('button', { type: 'button', className: 'ghost', id: 'allboards', onclick: (e) => busy(e.currentTarget, openAll) }, icon('layers'), t('Voir tous les tableaux ensemble')),
    h('div', { className: 'group' },
    h('button', { type: 'button', className: 'primary', id: 'create', onclick: (e) => busy(e.currentTarget, async () => {
      const sheetsData = templateSheets(session.name || t('Moi'));
      const id = await api.create(newTitle(), { [TASKS_TAB]: sheetsData.tasks, [SCHEMA_TAB]: sheetsData.schema }, getLang());
      await openAdded(id);
    }) }, icon('plus'), t('Créer mon tableau')),
    h('button', { type: 'button', className: 'ghost', id: 'pick', onclick: (e) => busy(e.currentTarget, async () => {
      const chosen = inApp() ? await chooseSheet() : await google_.pickSheet(config, await token());
      if (chosen) await openAdded(chosen.id);
    }) }, icon('sheet'), t('Choisir une feuille (la mienne ou partagée)')),
    h('button', { type: 'button', className: 'link', onclick: signOut }, t('Se déconnecter'))));
}

// Sans le sélecteur web de Google : la liste des feuilles que l'appli peut voir, et la fenêtre d'Android pour les autres.
async function chooseSheet() {
  const sheets = (await google_.listSheets(await token())).filter((sheet) => allowedTitle(sheet.title));
  return new Promise((resolve) => {
    const answer = (sheet) => { resolve(sheet); closeDialog(); };
    const search = async () => {
      const found = await google_.pickSheet(config, null, { email: session.email });
      if (found) answer(found);
    };
    openDialog(h('div', {},
      heading('sheet', t('Choisir une feuille')),
      !sheets.length && h('p', {}, t('Aucune feuille pour l\'instant. Cherche-la dans Google Drive, ou crée ton tableau ici.')),
      h('p', { className: 'hint' }, t('Un tableau partagé n\'apparaît pas ? Cherche-le dans Google Drive, ou touche le lien d\'invitation.')),
      sheets.length > 0 && h('div', { className: 'sheetlist' }, sheets.map((sheet) => boardCard(sheet.title, () => answer(sheet)))),
      // Toujours à portée, même avec une longue liste.
      h('div', { className: 'actions group' },
        h('button', { type: 'button', className: 'ghost', onclick: (e) => busy(e.currentTarget, search) }, icon('search'), t('Chercher dans Google Drive')),
        h('button', { type: 'button', className: 'ghost', onclick: () => answer(null) }, t('Fermer')))));
    dialog.addEventListener('close', () => resolve(null), { once: true });
  });
}

// ---------- Invitation reçue ----------
const invitePlugin = () => (inApp() ? window.Capacitor.Plugins?.Invite : null);

// Appli Android : le lien qui l'a ouverte, ou touché pendant qu'elle était ouverte.
async function takeLink() {
  const { url } = await invitePlugin()?.getLink() ?? {};
  const invite = url ? inviteFromUrl(url, site) : null;
  if (invite) store.set('invite', invite);
  return Boolean(invite);
}

async function signInAs(options) {
  session = await google_.signIn(config.clientId, options);
  store.set('session', session);
  api = googleApi();
}

// Une erreur pendant l'invitation reste à l'écran, à côté de ce qu'il faut toucher.
const joinStep = (job) => async (button) => {
  button.disabled = true;
  try { await job(); } catch (error) { showInvite({ message: friendly(error) }); }
};

// Première arrivée sur ce tableau : un court « c'est fait ».
function celebrateJoin({ from }) {
  celebrate();
  const panel = joinedPanel({ name: me, from, onClose: closeDialog, onTour: openHelp });
  if (known().length > 1) panel.querySelector('button').before(colorChoice(current.id));
  openDialog(panel);
}

// Faux si ce compte n'a pas (encore) le droit d'ouvrir le tableau.
async function tryJoin(invite) {
  const before = knows(invite.id);
  try {
    await openBoard(invite.id, { joining: invite });
  } catch (error) {
    if (error.status === 403 || error.status === 404) return false;
    throw error;
  }
  store.set('invite', null);
  if (!before && !license.blocked()) celebrateJoin(invite);
  return true;
}

// Déjà permis (son propre lien, ou confirmé sur un autre appareil) : pas de fenêtre de Google.
async function openInvite() {
  // Déjà sur cet appareil : la copie s'affiche même si la connexion est expirée.
  if (!signedIn() && !knows(pendingInvite().id)) return showInvite();
  if (!main.firstChild) screen(h('p', {}, t('Un instant…')));
  try {
    if (!await tryJoin(pendingInvite())) showInvite();
  } catch (error) {
    showInvite({ message: friendly(error) });
  }
}

// Sans session : la bienvenue. Avec : la personne confirme le tableau une fois dans la fenêtre de Google,
// ce qui donne à l'appli le droit de l'ouvrir avec son compte.
function showInvite(problem = null) {
  const invite = pendingInvite();
  const onLater = () => { store.set('invite', null); start(); };
  if (!signedIn()) google_.preload().catch(() => {});
  if (!session) {
    const appLink = !inApp() && /Android/.test(navigator.userAgent) && intentLink(inviteLink(site, invite.id, invite), 'com.considertaskdone.app');
    screen(...welcomeSteps({ invite, problem, onLater, appLink, onSignIn: joinStep(async () => { await signInAs(); await start(); }) }));
  } else {
    screen(...confirmSteps({
      invite, email: session.email, problem, onLater,
      onChangeAccount: joinStep(async () => { await signInAs({ choose: true }); await start(); }),
      onConfirm: joinStep(async () => {
        if (!signedIn()) await signInAs({ email: session.email });
        await google_.pickSheet(config, inApp() ? null : await token(), { fileId: invite.id, email: session.email });
        // Quoi qu'ait répondu la fenêtre, c'est Google Drive qui dit si le droit a été donné.
        if (!await tryJoin(invite)) showInvite({});
      }),
    }));
  }
  main.querySelector('.recover')?.scrollIntoView({ block: 'nearest' });
}

function showOtherApp() {
  const invite = pendingInvite();
  const link = inviteLink(site, invite.id, invite);
  const android = /Android/.test(navigator.userAgent);
  screen(...otherAppSteps({
    invite, android, chromeLink: intentLink(link, 'com.android.chrome'),
    onCopy: async () => (await copyLink(navigator, link) === 'copied' ? t('Lien copié. Colle-le dans {browser}.', { browser: android ? 'Chrome' : 'Safari' }) : t('Copie ce lien : {link}', { link })),
    onAnyway: () => { inOtherApp = false; start(); },
  }));
}

function confirmLoss(count) {
  return new Promise((resolve) => {
    const answer = (yes) => { resolve(yes); closeDialog(); };
    openDialog(h('div', {},
      heading('log-out', t('Se déconnecter ?')),
      h('p', {}, count > 1 ? t('{count} changements ne sont pas encore envoyés à Google et seront perdus.', { count }) : t('Un changement n\'est pas encore envoyé à Google et sera perdu.')),
      h('div', { className: 'actions' },
        h('button', { type: 'button', className: 'ghost', onclick: () => answer(false) }, t('Annuler')),
        h('button', { type: 'button', className: 'ghost danger', onclick: () => answer(true) }, t('Se déconnecter quand même')))));
    dialog.addEventListener('close', () => resolve(false), { once: true });
  });
}

// La copie locale part avec la session.
async function signOut() {
  const stores = demo ? [] : known().map((b) => boardStore(b.id));
  const lost = (await Promise.all(stores.map((s) => s.pending()))).reduce((a, b) => a + b, 0);
  if (lost && !await confirmLoss(lost)) return;
  await Promise.all(stores.map((s) => s.clear()));
  store.set('session', null);
  session = null;
  [sheets, current, onBoard] = [new Map(), null, false];
  license.leave();
  await silence();
  tapped = null; // le texte partagé ne passe pas au compte suivant
  widgetPlugin()?.update({ state: '' }).catch(() => {});
  closeDialog();
  showWelcome();
}

const OTHER = '\u0000autre'; // ne peut pas être le nom d'un membre

// Personne invitée : son nom s'il se devine sans risque, jamais celui de qui invite ; sinon elle choisit.
function guessName(names, from) {
  const others = names.filter((n) => fold(n) !== fold(from));
  const mine = fold(session?.name ?? '');
  return (mine && others.find((n) => mine.startsWith(fold(n)) || fold(n).startsWith(mine))) || (others.length === 1 ? others[0] : '');
}

function askIdentity(names, { current = null, joining = null } = {}) {
  return new Promise((resolve) => {
    const guess = joining ? guessName(names, joining.from) : names.includes(current) ? current : names[0];
    const known = select('known', [...names, OTHER], guess, {}, (name) => (name === OTHER ? t('Autre nom') : name));
    if (!names.length) known.value = OTHER;
    else if (!guess) {
      known.prepend(option('', t('Choisis ton nom')));
      known.value = '';
    }
    const other = h('input', { name: 'other', value: session?.name ?? '', 'aria-label': t('Ton nom') });
    const otherRow = h('label', {}, t('Ton nom'), other);
    const next = h('button', { type: 'button', className: 'primary big', id: 'identity', onclick: () => resolve(known.value === OTHER ? other.value.trim() || t('Moi') : known.value) }, t('Continuer'));
    const toggle = () => {
      otherRow.hidden = known.value !== OTHER;
      next.disabled = !known.value;
    };
    known.addEventListener('change', toggle);
    toggle();
    screen(
      joining && progress(3),
      h('h1', {}, t('Dans ce tableau, qui es-tu ?')),
      h('p', {}, t('Ce nom sert à trouver tes tâches.')),
      known, otherRow, next,
      joining && joinHelp());
  });
}

// La copie d'un autre tableau connecté, s'il est déjà sur l'appareil.
async function fromDevice({ id }) {
  const repo = boardStore(id);
  const name = store.get(userKey(`me.${id}`));
  const cached = name && await repo.cached();
  return cached ? makeSheet(id, repo, name, cached, cached) : null;
}

const inListOrder = (list) => {
  const order = demo ? [] : known().map((b) => b.id);
  return new Map([...list].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).map((s) => [s.id, s]));
};

// `keep` : garder le filtre choisi (démarrage) ; sinon on montre le tableau qu'on vient d'ouvrir.
async function showBoard(opened, { keep }) {
  const others = demo ? [] : await Promise.all(known().filter((b) => b.id !== opened.id).map(fromDevice));
  if (license.blocked()) return; // l'essai a fini pendant l'ouverture
  sheets = inListOrder([opened, ...others.filter(Boolean)]);
  focus(opened);
  onBoard = true;
  chrome(true);
  filterOn(keep ? store.get(userKey('only'), '') : opened.id); // dessine
  showOnWidget(); // dès l'ouverture, même hors ligne
  license.sheets();
  followWidget(); // toucher reçu avant que le tableau soit là
}

// Connectés mais pas encore sur cet appareil (après une déconnexion) : lus dans Google.
async function fetchMissing() {
  const set = sheets;
  const missing = known().filter((b) => !set.has(b.id));
  const found = await Promise.all(missing.map(async ({ id, title }) => {
    const repo = boardStore(id);
    try {
      const info = await api.info(id);
      const data = await repo.load();
      const names = data.choices['Assigné à'].filter((n) => n !== UNASSIGNED);
      const name = store.get(userKey(`me.${id}`)) ?? matchName(session.name, names);
      if (!name) return null; // on demandera qui tu es en ouvrant ce tableau
      store.set(userKey(`me.${id}`), name);
      await repo.remember(info);
      return Object.assign(makeSheet(id, repo, name, info, data), { fresh: true });
    } catch (error) {
      if (error instanceof TypeError) unreachable = true;
      else if (error.status !== 401) toast(`« ${title} » : ${friendly(error)}`);
      return null;
    }
  }));
  const added = found.filter(Boolean);
  if (set !== sheets || !added.length) return;
  sheets = inListOrder([...all(), ...added]);
  filterOn(store.get(userKey('only'), ''));
}

// Droits et nom d'un tableau, redemandés à Google. Vrai si Google a répondu pour lui.
async function check(sheet) {
  const set = sheets;
  try {
    const info = await api.info(sheet.id);
    if (set !== sheets) return;
    sheet.title = info.title;
    sheet.readOnly = !info.canEdit;
    if (!demo) patchEntry(sheet.id, { title: info.title });
    await sheet.repo.remember(info);
    return true;
  } catch (error) {
    if (set !== sheets || !onBoard) return;
    if (error.status === 403 || error.status === 404) {
      const message = about(sheet, friendly(error));
      if (!await sheet.repo.pending()) await sheet.repo.clear();
      set.delete(sheet.id);
      dropAlarms(sheet.id);
      if (!set.size) showBoards();
      else {
        if (current === sheet) focus(all()[0]);
        filterOn(ui.sheet);
      }
      return toast(message);
    }
    if (error instanceof TypeError) unreachable = true;
    else if (error.status !== 401) toast(about(sheet, friendly(error)));
  }
}

// Après un affichage depuis l'appareil : droits, contenu et identité vérifiés auprès de Google.
async function revalidate() {
  if (!onBoard) return;
  if (!demo && !signedIn()) return render();
  const focused = current;
  const answered = await Promise.all(all().map(check));
  if (!onBoard) return;
  // Personne n'a répondu : relire tout de suite ne servirait à rien, et un échec tardif remettrait « Hors ligne ».
  if (!answered.some(Boolean)) return render();
  if (!demo) await fetchMissing();
  if (stamp() !== painted) render(); // nom ou droits changés
  const data = await refresh({ quiet: true });
  if (!data || current !== focused || !onBoard || focused.readOnly) return;
  const names = data.choices['Assigné à'].filter((n) => n !== UNASSIGNED);
  if (names.length && !names.includes(focused.me)) { // nom retiré de la liste ailleurs : on redemande
    store.set(userKey(`me.${focused.id}`), null);
    await openBoard(focused.id, { keep: true });
  }
}

// Rend vrai si le tableau vient d'être ajouté à la liste.
async function openBoard(id, { ask = false, joining = null, keep = false } = {}) {
  const candidate = boardStore(id);
  const saved = demo ? DEMO_ME : store.get(userKey(`me.${id}`));
  const added = !demo && !knows(id);
  const cached = await candidate.cached();
  if (cached && saved) {
    // La copie de l'appareil s'affiche tout de suite ; Google est consulté ensuite.
    if (!demo) remember({ id, title: cached.title });
    await showBoard(makeSheet(id, candidate, saved, cached, cached), { keep });
    revalidate().catch((e) => toast(friendly(e)));
    return added;
  }

  const info = await api.info(id);
  if (!demo && !allowedTitle(info.title)) throw new Error(t('Version d\'essai : seules les feuilles dont le nom finit par [{env}] s\'ouvrent ici.', { env: ENV }));
  const data = await candidate.load(); // vérifie les colonnes avant de retenir la feuille
  const names = data.choices['Assigné à'].filter((n) => n !== UNASSIGNED);
  // Un nom retiré de la liste ailleurs n'est pas rajouté en silence : on redemande.
  const trusted = saved && (!names.length || names.includes(saved) || !info.canEdit) ? saved : null;
  const before = sheets.get(id)?.me;
  let name = trusted ?? (ask ? null : matchName(session?.name, names));
  if (!name) name = (await askIdentity(names, { current: ask ? before : null, joining })).replaceAll(',', ' ');
  if (!demo) {
    store.set(userKey(`me.${id}`), name);
    remember({ id, title: info.title });
    if (info.canEdit && name !== saved) await candidate.addPerson(name); // à la première visite seulement
  }

  await candidate.remember(info);
  await showBoard(Object.assign(makeSheet(id, candidate, name, info, data), { fresh: true }), { keep });
  if (!demo) await fetchMissing(); // après une déconnexion, les autres tableaux de la liste ne sont plus sur l'appareil
  await catchUp();
  mirror();
  return added;
}

function openSettings() {
  openDialog(h('div', {},
    heading('settings', t('Réglages')),
    h('div', { className: 'group' }, h('label', { className: 'language' }, h('span', {}, icon('globe'), 'Langue / Language'),
      h('select', { id: 'language', onchange: (e) => switchLanguage(e.target.value) },
        option('fr', 'Français', getLang() === 'fr'), option('en', 'English', getLang() === 'en')))),
    appearance(),
    license.settings(),
    h('div', { className: 'group' }, reportLink()),
    !demo && h('div', { className: 'group' },
      ...agendaButtons(),
      h('button', { type: 'button', className: 'ghost', onclick: signOut }, icon('log-out'), t('Se déconnecter'))),
    h('div', { className: 'actions' }, h('button', { type: 'button', className: 'primary', onclick: closeDialog }, t('Fermer')))));
}

// Sans réseau, le nom d'avant est remis : le tableau doit rester lisible.
function changeIdentity({ id }) {
  const key = userKey(`me.${id}`);
  const before = store.get(key);
  store.set(key, null);
  openBoard(id, { ask: true, keep: true }).catch((e) => { store.set(key, before); toast(friendly(e)); });
}

// Tirer vers le bas pour actualiser.
let pullFrom = null;
addEventListener('touchstart', (e) => { pullFrom = scrollY === 0 && !dialog.open ? e.touches[0].clientY : null; }, { passive: true });
addEventListener('touchend', (e) => { if (pullFrom != null && e.changedTouches[0].clientY - pullFrom > 110) refresh(); pullFrom = null; }, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !dialog.open) refresh({ quiet: true }); });

// Évite de fermer la page pendant qu'un changement part vers Google.
addEventListener('beforeunload', (e) => { if (writes && !demo) e.preventDefault(); });

$('add').addEventListener('click', () => openForm());
$('settings').addEventListener('click', openSettings);
$('refresh').addEventListener('click', () => refresh());
$('tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]')?.dataset.tab;
  if (!tab) return;
  ui.tab = tab;
  ui.pages = {};
  render();
  scrollTo(0, 0);
});

async function start() {
  if (demo) {
    api = demoApi();
    return openBoard('demo');
  }
  const invite = pendingInvite();
  if (invite && inOtherApp) return showOtherApp();
  api = googleApi(); // avant l'écran d'achat : les changements en attente s'envoient quand même
  if (await license.check()) return;
  if (!session) return invite ? showInvite() : showWelcome();
  if (invite) return openInvite();
  const expired = t('Ta connexion a expiré. Reconnecte-toi.');
  const active = store.get(userKey('active'));
  if (!active) return signedIn() ? showBoards() : showWelcome(expired);
  try {
    await openBoard(active, { keep: true }); // depuis la copie de l'appareil, même sans réseau ni connexion
  } catch (error) {
    if (!signedIn()) return showWelcome(expired);
    showBoards();
    toast(friendly(error));
  }
}

addEventListener('online', () => { unreachable = false; refresh({ quiet: true }); });
addEventListener('offline', () => render());
// Google débordé ou réseau capricieux : on réessaie tant que quelque chose attend.
setInterval(() => { if (waiting() && navigator.onLine && signedIn() && !dialog.open && !document.hidden) refresh({ quiet: true }); }, 30e3);
if (!inApp()) navigator.serviceWorker?.register('sw.js').catch(() => {}); // l'appli a déjà ses fichiers

// Appli Android : un lien touché alors qu'elle est déjà ouverte.
addEventListener('invitation', async () => {
  if (!await takeLink()) return;
  peopleBox.close();
  closeDialog();
  start();
});

translatePage();
applyTheme();
takeLink().catch(() => {}).then(start);
