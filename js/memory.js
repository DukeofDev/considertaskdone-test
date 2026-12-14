// Feuille en mémoire, même interface que sheets.js : mode démo et tests.
import { t } from './i18n.js';

const parse = (range) => {
  const [, tab, from, to] = /^'?(.*?)'?!([A-Z]+\d*)(?::([A-Z]+\d*))?$/.exec(range);
  const cell = (ref) => {
    const [, letters, digits] = /^([A-Z]+)(\d*)$/.exec(ref);
    return { c: letters.charCodeAt(0) - 65, r: digits ? Number(digits) - 1 : null };
  };
  const a = cell(from);
  return { tab, a, b: to ? cell(to) : null };
};

export function memoryApi(data) {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const rowsOf = (id, tab) => {
    if (!data[id]?.[tab]) throw Object.assign(new Error('Onglet introuvable'), { status: 400 });
    return data[id][tab];
  };
  return {
    data,
    async get(id, range) {
      await tick();
      const { tab, a, b } = parse(range);
      const rows = rowsOf(id, tab);
      const lastRow = b?.r ?? rows.length - 1;
      return rows.slice(a.r ?? 0, lastRow + 1).map((row) => row.slice(a.c, (b ?? a).c + 1));
    },
    async update(id, changes) {
      await tick();
      for (const { range, values } of changes) {
        const { tab, a } = parse(range);
        const rows = rowsOf(id, tab);
        values.forEach((line, i) => {
          const row = (rows[a.r + i] ??= []);
          line.forEach((value, j) => {
            while (row.length < a.c + j) row.push('');
            row[a.c + j] = value;
          });
        });
      }
    },
    async insert(id, tab, rowNumber, row) {
      await tick();
      rowsOf(id, tab).splice(rowNumber - 1, 0, [...row]);
    },
    async addTab(id, title) {
      data[id][title] = [];
    },
    async create(title, tabs) {
      const id = `demo-${Object.keys(data).length + 1}`;
      data[id] = structuredClone(tabs);
      return id;
    },
    async info() {
      return { title: t('Tableau de démonstration'), canEdit: true };
    },
  };
}
