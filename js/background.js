// Gestes faits sur le widget Android, appliqués sans écran (widget.html) avec les mêmes règles que l'appli.
// Le même passage, sans widget, programme les rappels des tâches arrivées dans la feuille entre-temps.
// Entrée : WidgetHost.input() → { actions: [{ n, board, id, name, at }], board, token, updated, day,
//   alarms: [{ id, extra }] (rappels déjà programmés), until (fin de l'essai) }.
// Sortie : WidgetHost.done() ← { state, handled, pending, cancelAlarms, scheduleAlarms, notice } ; state null : ne rien changer.
import { store } from './dom.js';
import { createStore } from './store.js';
import { createLocal, deviceDb, retryable } from './local.js';
import { sheetsApi } from './sheets.js';
import { sheetLanguage } from './sheetlang.js';
import { sessionKeeper } from './session.js';
import { identity } from './google.js';
import { changesFor, isOpen } from './actions.js';
import { syncSheetAlarms } from './alarms.js';
import { widgetFor } from './widget.js';
import { splitKey } from './boards.js';
import { t } from './i18n.js';
import { UNASSIGNED } from './schema.js';

// Chaque geste ne s'applique que s'il a encore un sens : le rejouer ne fait rien.
const STILL_WANTED = {
  done: (task) => isOpen(task),
  reopen: (task) => task['Statut'] === 'Fait',
  postpone: (task, changes) => isOpen(task) && task['Échéance'].slice(0, 10) < changes['Échéance'].slice(0, 10),
  claim: (task) => isOpen(task) && (!task['Assigné à'] || task['Assigné à'] === UNASSIGNED),
};

async function run({ actions = [], board: shown = '', token = null, updated = '', day = '', alarms = [], until }) {
  const out = { state: null, handled: [], pending: 0, cancelAlarms: [], scheduleAlarms: [], notice: '' };
  let session = store.get('session');
  // Personne de connecté : les gestes n'ont plus de destinataire.
  if (!session) return { ...out, handled: actions.map((a) => a.n) };

  const { email } = session;
  const notices = [];
  const keeper = sessionKeeper({
    // Le téléphone a pu donner un jeton sans rien demander : la session n'est pas perdue.
    get: () => (token && session.lost ? { ...session, lost: false } : session),
    // Seul un renouvellement réussi est gardé : un échec ici ne doit pas déconnecter l'appli.
    set: (next) => {
      const renewed = next.token !== session.token;
      session = next;
      if (renewed && store.get('session')?.email === email) store.set('session', next);
    },
    renew: token ? async () => ({ token, ...await identity(token) }) : null,
  });
  const api = sheetLanguage(sheetsApi(keeper.token, keeper.fetch((...request) => fetch(...request))));
  const db = deviceDb();
  const current = shown || store.get(`active.${email}`);
  // Le numéro reçu dit sa feuille quand le widget en montre plusieurs.
  const taps = actions.map((a) => {
    const { sheet, id } = splitKey(a.id, a.board);
    return { ...a, board: sheet, id };
  });
  const listed = store.get(`boards.${email}`, []).map((b) => b.id);
  const boards = [...new Set([current, ...listed, ...taps.map((a) => a.board)].filter(Boolean))];

  // Un tableau : ses gestes, sa copie à jour, ses récurrences. Rend ce que le widget en montre, ou rien.
  async function pass(id) {
    let at = new Date();
    let clock = () => new Date();
    const repo = createLocal({
      remote: createStore(api, id, { email }), db, key: `${email}.${id}`, email, now: () => clock(), onNotice: (m) => notices.push(m),
    });
    const mine = taps.filter((a) => a.board === id);
    const me = store.get(`me.${id}.${email}`);
    let view = await repo.cached();
    if (!me || !view) {
      out.handled.push(...mine.map((a) => a.n));
      // Rien à montrer, mais ce qui attend part quand même.
      if (await repo.pending()) await repo.sync();
      out.pending += await repo.pending();
      return null;
    }
    let fresh = true, gone = false;
    const reload = async () => {
      fresh = true;
      try {
        await repo.load();
      } catch (error) {
        fresh = false; // sans réseau ou sans jeton : on part de la copie de l'appareil
        gone = !retryable(error); // plus partagée, supprimée ou illisible
      }
      view = await repo.cached();
    };

    if (mine.length) await reload(); // juger sur ce que les autres ont fait depuis
    for (const action of mine) {
      if (action.name === 'done') store.set(`ticked.${id}`, [...store.get(`ticked.${id}`, []), action.id].slice(-20));
      const task = view.tasks.find((x) => x['ID'] === action.id);
      at = new Date(action.at);
      const changes = task && view.canEdit && STILL_WANTED[action.name] && changesFor(action.name, task, me, at);
      if (changes && STILL_WANTED[action.name](task, changes)) {
        clock = () => at; // la signature porte l'heure du toucher (règle du plus récent)
        try {
          await repo.update(action.id, changes, { late: Date.now() - action.at > 60000 });
        } catch (error) {
          notices.push(error.message);
        }
        clock = () => new Date();
        view = await repo.cached();
      } else if (task && !view.canEdit && boards.length > 1) {
        // Le widget n'a qu'un réglage « lecture seule » pour tous : on le dit au moment du toucher.
        notices.push(t('Lecture seule : « {board} » n\'a pas été modifié.', { board: view.title }));
      }
      out.handled.push(action.n);
    }

    await reload();
    if (view.canEdit && !gone) {
      // Passage périodique sans geste : pas de message qui reviendrait toutes les 15 minutes.
      try { await repo.catchUp(); } catch (error) { if (mine.length) notices.push(error.message); }
      view = await repo.cached();
    }
    out.pending += view.pending;
    return {
      fresh, gone,
      sheet: { id, title: view.title, me, tasks: view.tasks, readOnly: !view.canEdit, ticked: store.get(`ticked.${id}`, []) },
    };
  }

  // En même temps : le téléphone n'accorde qu'une minute à ce passage.
  const results = (await Promise.all(boards.map(pass))).filter(Boolean);
  // Un tableau qui n'est plus partagé ne reste pas sur le widget, sauf s'il n'y a que lui.
  const alive = results.filter((r) => !r.gone);
  const kept = alive.length ? alive : results;
  if (kept.length) {
    const state = widgetFor(kept.map((r) => r.sheet), { now: new Date(), board: current });
    // Une feuille n'a pas répondu : le widget garde l'heure de sa dernière vraie mise à jour.
    out.state = JSON.stringify(kept.every((r) => r.fresh) ? state : { ...state, updated, day });
  }
  // Les rappels : les mêmes règles que dans l'appli, Android ne fait qu'exécuter. Un tableau non lu garde les siens.
  await syncSheetAlarms({
    getPending: async () => ({ notifications: alarms }),
    cancel: async ({ notifications }) => { out.cancelAlarms.push(...notifications.map((n) => n.id)); },
    schedule: async ({ notifications }) => { out.scheduleAlarms.push(...notifications); },
    checkPermissions: async () => ({ display: 'granted' }), // Android refuse de lui-même sinon
  }, alive.map(({ sheet }) => ({ board: sheet.id, me: sheet.me, tasks: sheet.tasks, until })));
  out.notice = notices.join('\n');
  return out;
}

const host = globalThis.WidgetHost;
if (host) {
  (async () => {
    let out;
    try {
      out = await run(JSON.parse(await host.input()));
    } catch (error) {
      // Rien n'est tenu pour traité : le téléphone réessaiera.
      console.warn(error);
      out = { state: null, handled: [], pending: 1, cancelAlarms: [], scheduleAlarms: [], notice: '' };
    }
    host.done(JSON.stringify(out));
  })();
}
