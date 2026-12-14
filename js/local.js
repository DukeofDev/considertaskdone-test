// Local d'abord : la dernière copie de la feuille reste sur l'appareil, les changements attendent
// dans une file et partent dans l'ordre quand Google répond. La feuille sert à synchroniser et partager.
//
// Conflit : la dernière modification gagne, par tâche, d'après la signature « Modifié par (compte) »
// (colonne W). Une retouche faite à la main dans Google Sheets ne signe pas : un changement en
// attente passe alors par-dessus.
import { formatDateTime } from './dates.js';
import { t } from './i18n.js';

// Réseau coupé, connexion expirée ou Google débordé : on réessaie. Tout le reste est un refus définitif.
export const retryable = (e) => e instanceof TypeError || [401, 408, 429].includes(e.status) || e.status >= 500;

export function memoryDb() {
  const map = new Map();
  return {
    get: async (key) => structuredClone(map.get(key) ?? null),
    set: async (key, value) => { map.set(key, structuredClone(value)); },
    delete: async (key) => { map.delete(key); },
  };
}

// IndexedDB ; s'il est refusé (navigation privée stricte), on continue en mémoire.
export function deviceDb(name = 'taches-partagees') {
  if (!globalThis.indexedDB) return memoryDb();
  const fallback = memoryDb();
  let opening;
  const open = () => (opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('boards');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
  const run = async (mode, job) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('boards', mode);
      const request = job(tx.objectStore('boards'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };
  return {
    get: (key) => run('readonly', (s) => s.get(key)).then((v) => v ?? null, () => fallback.get(key)),
    set: (key, value) => run('readwrite', (s) => s.put(value, key)).catch(() => fallback.set(key, value)),
    delete: (key) => run('readwrite', (s) => s.delete(key)).catch(() => fallback.delete(key)),
  };
}

// Un travail à la fois par nom, entre onglets quand le navigateur le permet.
function locker() {
  if (globalThis.navigator?.locks) return (name, job) => navigator.locks.request(name, job);
  const queues = new Map();
  return (name, job) => {
    const result = (queues.get(name) ?? Promise.resolve()).then(job);
    queues.set(name, result.catch(() => {}));
    return result;
  };
}

const empty = () => ({ tasks: [], choices: null, title: '', canEdit: true, queue: [], ids: {} });

export function createLocal({ remote, db, key, email, now = () => new Date(), onNotice = () => {} }) {
  const lock = locker();
  const outcomes = new Map(); // résultat des changements dont un écran attend la réponse
  const waiting = new Set();

  const read = async () => ({ ...empty(), ...await db.get(key) });
  const mutate = (change) => lock(`${key}:state`, async () => {
    const state = await read();
    const out = change(state);
    await db.set(key, state);
    return out;
  });

  // La copie de la feuille, avec les changements en attente appliqués par-dessus.
  function view({ tasks, choices, title, canEdit, queue }) {
    const list = tasks.map((t) => ({ ...t }));
    for (const op of queue) {
      if (op.type === 'create') list.push({ ...op.draft, 'ID': op.id, createdBy: email, modifiedBy: '', source: '', queued: true });
      else Object.assign(list.find((t) => t['ID'] === op.id) ?? {}, op.changes);
    }
    return { tasks: list, choices, title, canEdit, pending: queue.length };
  }

  async function send(op, state) {
    if (op.type === 'update') {
      // Un changement fait en direct passe toujours, même si l'horloge de l'appareil retarde ;
      // le conflit ne se juge que sur les envois différés. La signature porte l'heure du geste.
      const direct = !op.tried && !op.late && waiting.has(op.key);
      return remote.update(op.id, op.changes, { at: op.at, force: direct, retry: op.tried });
    }
    if (op.tried) {
      // La réponse précédente s'est peut-être perdue : la tâche est-elle déjà dans la feuille ?
      const claimed = new Set(Object.values(state.ids));
      const same = ['Tâche', 'Date de création', 'Créé par'];
      const twin = (await remote.load()).tasks.find((t) => !claimed.has(t['ID'])
        && same.every((c) => t[c] === op.draft[c]) && (!t.createdBy || t.createdBy === email));
      if (twin) return twin;
    }
    return remote.create(op.draft);
  }

  const without = (queue, op) => queue.filter((o) => o.key !== op.key && !(op.type === 'create' && o.id === op.id));

  function settle(state, op, result) {
    state.queue = state.queue.filter((o) => o.key !== op.key);
    if (op.type === 'create') {
      state.ids[op.id] = result['ID'];
      for (const o of state.queue) if (o.id === op.id) o.id = result['ID'];
      state.tasks.push(result);
    } else if (!result.conflict) {
      Object.assign(state.tasks.find((t) => t['ID'] === op.id) ?? {}, op.changes);
      if (result.created) state.tasks.push(result.created);
    }
  }

  const sync = () => lock(`${key}:sync`, async () => {
    for (;;) {
      // Marqué « essayé » avant de partir : si l'appli ferme en route, la reprise vérifie d'abord.
      const next = await mutate((state) => {
        const op = state.queue[0];
        if (!op) return null;
        const copy = structuredClone({ op, state });
        op.tried = true;
        return copy;
      });
      if (!next) return;
      const { op, state } = next;
      const title = (op.draft ?? state.tasks.find((t) => t['ID'] === op.id))?.['Tâche'] ?? op.id;
      let result;
      try {
        result = await send(op, state);
      } catch (error) {
        if (retryable(error)) return;
        await mutate((s) => { s.queue = without(s.queue, op); });
        if (waiting.has(op.key)) outcomes.set(op.key, { error });
        else onNotice(t('Changement non enregistré (« {title} ») : {reason}', { title, reason: error.message }));
        continue;
      }
      await mutate((s) => settle(s, op, result));
      if (waiting.has(op.key)) outcomes.set(op.key, { result });
      if (result.conflict) onNotice(t('Changement ignoré : « {title} » a été modifiée plus récemment ({by}).', { title, by: result.conflict }));
    }
  });

  // Gardé sur l'appareil d'abord, envoyé ensuite. Renvoie null si le changement attend encore.
  async function push(op) {
    waiting.add(op.key);
    try {
      await mutate((state) => {
        op.id = state.ids[op.id] ?? op.id; // l'écran peut encore avoir l'ID provisoire
        state.queue.push(op);
      });
      await sync();
      const outcome = outcomes.get(op.key);
      if (outcome?.error) throw outcome.error;
      return outcome?.result ?? null;
    } finally {
      waiting.delete(op.key);
      outcomes.delete(op.key);
    }
  }

  const pending = async () => (await read()).queue.length;

  async function load() {
    await sync();
    return lock(`${key}:sync`, async () => {
      const data = await remote.load();
      return view(await mutate((state) => Object.assign(state, { tasks: data.tasks, choices: data.choices })));
    });
  }

  return {
    sync,
    load,
    pending,
    async cached() {
      const state = await db.get(key);
      return state?.choices ? view({ ...empty(), ...state }) : null;
    },
    remember: (meta) => mutate((state) => { Object.assign(state, meta); }),
    clear: () => db.delete(key),

    async create(values) {
      const uid = crypto.randomUUID();
      const draft = { ...values, 'Date de création': formatDateTime(now()) };
      const op = { key: uid, type: 'create', id: `local-${uid}`, draft };
      return await push(op) ?? { ...draft, 'ID': op.id, queued: true };
    },

    // `late` : geste fait un moment plus tôt (widget) ; la règle du plus récent s'applique, même envoyé tout de suite.
    async update(id, changes, { late = false } = {}) {
      const op = { key: crypto.randomUUID(), type: 'update', id, changes: { ...changes }, at: formatDateTime(now()), late };
      return await push(op) ?? { created: null, queued: true };
    },

    // Les récurrences se calculent seulement sur une copie à jour, sans changement en attente.
    catchUp: () => lock(`${key}:sync`, async () => {
      const state = await read();
      if (state.queue.length) return [];
      try {
        const created = await remote.catchUp(state.tasks);
        await mutate((s) => { s.tasks.push(...created); });
        return created;
      } catch (error) {
        if (retryable(error)) return [];
        throw error;
      }
    }),

    // Un renommage touche plusieurs lignes : seulement en ligne et file vide.
    async saveMember(change) {
      await sync();
      if (await pending()) throw new Error(t('Des changements attendent d\'être envoyés. Réessaie une fois le réseau revenu.'));
      const names = await remote.saveMember(change);
      await load().catch(() => {});
      return names;
    },
    addPerson: (name) => remote.addPerson(name),
  };
}
