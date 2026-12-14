// Lecture et écriture d'un tableau. Les lignes se retrouvent par ID ; rien n'est jamais effacé.
import { COLUMNS, SIGNATURE_COLUMNS, SOURCE_COLUMN, TASKS_TAB, SCHEMA_TAB, BASE_CHOICES, rowToTask, taskToRow, nextId, parseChoices, UNASSIGNED } from './schema.js';
import { changeMembers } from './members.js';
import { t } from './i18n.js';
import { formatDateTime, hasPassed, upcomingOccurrence, isLaterOccurrence } from './dates.js';

const col = (i) => String.fromCharCode(65 + i);
const at = (range) => `'${TASKS_TAB}'!${range}`;

const toTask = (r, marks) => ({ ...rowToTask(r), createdBy: r[21] ?? '', modifiedBy: r[22] ?? '', source: marks ? r[23] ?? '' : '' });

// La série continue-t-elle déjà ? Lien en colonne X, ou même tâche à une date suivante de la série.
const hasSuccessor = (tasks, task) => tasks.some((t) => t.source === task['ID']
  || (t['Tâche'] === task['Tâche'] && t['Fréquence'] === task['Fréquence'] && isLaterOccurrence(task['Échéance'], task['Fréquence'], t['Échéance'])));

export function createStore(api, sheetId, { email, now = () => new Date() }) {
  let queue = Promise.resolve();
  const serial = (job) => {
    const result = queue.then(job);
    queue = result.catch(() => {});
    return result;
  };

  function checkHeader(header = []) {
    if (!COLUMNS.every((c, i) => header[i] === c)) {
      throw new Error(t('Cette feuille n\'a pas les bonnes colonnes. Choisis une autre feuille ou crée un nouveau tableau.'));
    }
    const extra = [header[21] ?? '', header[22] ?? ''];
    const source = header[23] ?? '';
    return {
      signFree: extra.every((v) => v === ''),
      signs: extra.every((v, i) => v === '' || v === SIGNATURE_COLUMNS[i]),
      sourceFree: source === '',
      marks: source === '' || source === SOURCE_COLUMN,
    };
  }

  // Ajoute les en-têtes V, W et X la première fois, seulement s'ils sont libres.
  async function prepare() {
    const rows = await api.get(sheetId, at('A1:X1'));
    const state = checkHeader(rows[0]);
    const headers = [];
    if (state.signFree) headers.push({ range: at('V1:W1'), values: [SIGNATURE_COLUMNS] });
    if (state.sourceFree) headers.push({ range: at('X1'), values: [[SOURCE_COLUMN]] });
    if (headers.length) await api.update(sheetId, headers);
    return state;
  }

  const readRows = async () => (await api.get(sheetId, at('A1:X'))).slice(1);
  const readIds = async () => (await api.get(sheetId, at('A2:A'))).map((r) => r[0] ?? '');

  // Nouvelle ligne juste après la dernière tâche (la colonne A peut contenir des formules préremplies).
  async function add(draft, state, source = '') {
    const rows = await readRows();
    const rowNumber = rows.reduce((last, r, i) => (r[1] ? i + 2 : last), 1) + 1;
    const task = { ...draft, 'ID': nextId(rows.map((r) => r[0] ?? '')), 'Date de création': draft['Date de création'] || formatDateTime(now()) };
    const line = taskToRow(task);
    if (state.signs) line.push(email, '');
    if (state.marks && source) {
      while (line.length < 23) line.push('');
      line.push(source);
    }
    await api.insert(sheetId, TASKS_TAB, rowNumber, line);
    await keepIdUnique(task, state.signs);
    return { ...task, createdBy: state.signs ? email : '', modifiedBy: '', source: state.marks ? source : '' };
  }

  // Deux ajouts simultanés : la ligne du bas garde l'ID, l'autre en prend un neuf.
  async function keepIdUnique(task, signs) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const rows = await readRows();
      const twins = rows.flatMap((r, i) => (r[0] === task.ID && r[1] ? [i] : []));
      if (twins.length < 2) return;
      const mine = twins.find((i) => COLUMNS.every((c, j) => (rows[i][j] ?? '') === (task[c] ?? '')) && (!signs || rows[i][21] === email));
      if (mine === undefined || mine === twins.at(-1)) return;
      task.ID = nextId(rows.map((r) => r[0] ?? ''));
      await api.update(sheetId, [{ range: at(`A${mine + 2}`), values: [[task.ID]] }]);
    }
  }

  // La prochaine occurrence d'une tâche récurrente. Une seule suivante par tâche.
  async function followUp(done, state) {
    if (done['Récurrente ?'] !== 'Oui') return null;
    const due = upcomingOccurrence(done['Échéance'], done['Fréquence'], now());
    const end = /^\d{4}-\d{2}-\d{2}/.exec(done['Fin de récurrence'])?.[0];
    if (!due || (end && due.slice(0, 10) > end)) return null;

    const all = (await readRows()).filter((r) => r[1]).map((r) => toTask(r, state.marks));
    if (hasSuccessor(all, done)) return null;

    const next = await add({ ...done, 'Statut': 'À faire', 'Terminé le': '', 'Date de création': '', 'Échéance': due }, state, done.ID);
    if (state.marks) {
      // Coché sur deux appareils en même temps : seule la première occurrence (la plus basse) reste.
      const rows = await readRows();
      const copies = rows.flatMap((r, i) => (r[23] === done.ID ? [i] : []));
      const mine = copies.find((i) => rows[i][0] === next.ID);
      if (mine !== undefined && mine !== copies.at(-1)) {
        await api.update(sheetId, [{ range: at(`F${mine + 2}`), values: [['Annulé']] }]);
        return null;
      }
    }
    return next;
  }

  const PEOPLE = 'Assigné à';
  const schemaAt = (range) => `'${SCHEMA_TAB}'!${range}`;

  async function readSchema() {
    try {
      return await api.get(sheetId, schemaAt('A1:F200'));
    } catch (error) {
      if (error.status === 400) return null; // pas d'onglet Schéma
      throw error;
    }
  }

  async function writePeople(rows, names) {
    const list = [UNASSIGNED, ...names].join(', ');
    const index = (rows ?? []).findIndex((r) => r[0] === TASKS_TAB && r[1] === PEOPLE);
    if (index >= 0) return api.update(sheetId, [{ range: schemaAt(`F${index + 1}`), values: [[list]] }]);
    const line = [TASKS_TAB, PEOPLE, '', '', '', list];
    if (rows?.length) return api.update(sheetId, [{ range: schemaAt(`A${rows.length + 1}`), values: [line] }]);
    if (!rows) await api.addTab(sheetId, SCHEMA_TAB);
    return api.update(sheetId, [{ range: schemaAt('A1'), values: [['Table', 'Champ', 'Obligatoire ?', 'Unique ?', 'Type / Format', 'Choix possibles'], line] }]);
  }

  // Un membre renommé garde ses tâches : « Assigné à » (colonne D) et « Participants » (colonne T).
  async function renameInTasks(from, to, state) {
    const data = [];
    (await readRows()).forEach((r, i) => {
      const row = i + 2;
      const before = data.length;
      if (r[3] === from) data.push({ range: at(`D${row}`), values: [[to]] });
      const people = String(r[19] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      if (people.includes(from)) data.push({ range: at(`T${row}`), values: [[people.map((p) => (p === from ? to : p)).join(', ')]] });
      if (data.length > before && state.signs) data.push({ range: at(`W${row}`), values: [[`${email} · ${formatDateTime(now())}`]] });
    });
    if (data.length) await api.update(sheetId, data);
  }

  return {
    // { to } ajoute, { from, to } renomme, { from } supprime. Relit la feuille : les autres ont pu changer la liste.
    saveMember: (change) => serial(async () => {
      const rows = await readSchema();
      const names = parseChoices(rows ?? [])[PEOPLE].filter((n) => n !== UNASSIGNED);
      const next = changeMembers(names, change);
      const renamed = change.from != null && change.to != null ? next[names.indexOf(change.from)] : null;
      const state = renamed && renamed !== change.from ? await prepare() : null;
      // Les tâches d'abord : si ça coupe en route, l'ancien nom est encore dans la liste et on peut recommencer.
      if (state) await renameInTasks(change.from, renamed, state);
      await writePeople(rows, next);
      return next;
    }),

    async load() {
      const rows = await api.get(sheetId, at('A1:X'));
      const { marks } = checkHeader(rows[0]);
      let choices = BASE_CHOICES;
      try {
        choices = parseChoices(await api.get(sheetId, `'${SCHEMA_TAB}'!A1:F200`));
      } catch (error) {
        if (error.status !== 400) throw error; // onglet Schéma absent : listes par défaut
      }
      const tasks = rows.slice(1).filter((r) => r[0]).map((r) => toTask(r, marks));
      return { tasks, choices };
    },

    // Ajoute un nom à la liste « Assigné à » pour que les autres puissent lui assigner des tâches.
    addPerson: (name) => serial(async () => {
      let rows;
      try {
        rows = await api.get(sheetId, `'${SCHEMA_TAB}'!A1:F200`);
      } catch (error) {
        if (error.status === 400) return; // pas d'onglet Schéma
        throw error;
      }
      const index = rows.findIndex((r) => r[0] === TASKS_TAB && r[1] === 'Assigné à');
      const names = parseChoices(rows)['Assigné à'];
      if (index < 0 || names.includes(name)) return;
      await api.update(sheetId, [{ range: `'${SCHEMA_TAB}'!F${index + 1}`, values: [[[...names, name].join(', ')]] }]);
    }),

    create: (draft) => serial(async () => add(draft, await prepare())),

    // Échéance passée : la suivante apparaît, que la tâche soit cochée ou non.
    catchUp: (tasks) => serial(async () => {
      const late = tasks.filter((t) => t['Récurrente ?'] === 'Oui' && t['Statut'] !== 'Annulé'
        && t['Échéance'] && hasPassed(t['Échéance'], now()) && !hasSuccessor(tasks, t));
      if (!late.length) return [];
      const state = await prepare();
      const created = [];
      for (const task of late) {
        const next = await followUp(task, state);
        if (next) created.push(next);
      }
      return created;
    }),

    // `at` : heure du geste ; `force` : sans vérifier les conflits ; `retry` : deuxième essai du même changement.
    update: (id, changes, { at: when, force = false, retry = false } = {}) => serial(async () => {
      const state = await prepare();
      const rows = await readRows();
      const index = rows.findIndex((r) => r[0] === id);
      if (index < 0) throw new Error(t('Tâche {id} introuvable dans la feuille.', { id }));
      const row = index + 2;
      // Dernière modification gagne : la feuille a été signée après ce geste, on n'écrase pas.
      const signed = / · (\d{4}-\d{2}-\d{2} \d{2}:\d{2})$/.exec(rows[index][22] ?? '');
      if (when && !force && state.signs && signed && signed[1] > when) return { created: null, conflict: rows[index][22] };
      const data = Object.entries(changes)
        .filter(([field]) => COLUMNS.indexOf(field) > 0)
        .map(([field, value]) => ({ range: at(`${col(COLUMNS.indexOf(field))}${row}`), values: [[value]] }));
      if (state.signs) data.push({ range: at(`W${row}`), values: [[`${email} · ${when ?? formatDateTime(now())}`]] });
      await api.update(sheetId, data);

      const before = rowToTask(rows[index]);
      if (changes['Statut'] !== 'Fait' || (before['Statut'] === 'Fait' && !retry)) return { created: null };
      return { created: await followUp({ ...before, ...changes }, state) };
    }),
  };
}
