// Google Sheets en direct, avec le jeton du visiteur : Google applique les droits de partage.
import { t } from './i18n.js';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

export function sheetsApi(token, fetchFn = (...a) => fetch(...a)) {
  async function call(url, method = 'GET', body) {
    const response = await fetchFn(url, {
      method,
      headers: { Authorization: `Bearer ${await token()}`, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw Object.assign(new Error(json.error?.message ?? t('Erreur Google {status}', { status: response.status })), { status: response.status });
    }
    return json;
  }
  const tabIds = new Map();
  const values = (id, range) => `${SHEETS}/${id}/values/${encodeURIComponent(range)}`;

  return {
    async get(id, range) {
      return (await call(values(id, range))).values ?? [];
    },
    async update(id, data) {
      await call(`${SHEETS}/${id}/values:batchUpdate`, 'POST', { valueInputOption: 'RAW', data });
    },
    // Insère une ligne neuve en une seule requête : n'écrase jamais la ligne de quelqu'un d'autre.
    async insert(id, tab, rowNumber, row) {
      if (!tabIds.has(`${id}/${tab}`)) {
        const { sheets } = await call(`${SHEETS}/${id}?fields=sheets.properties(sheetId,title)`);
        for (const { properties } of sheets) tabIds.set(`${id}/${properties.title}`, properties.sheetId);
      }
      const sheetId = tabIds.get(`${id}/${tab}`);
      const index = rowNumber - 1;
      await call(`${SHEETS}/${id}:batchUpdate`, 'POST', {
        requests: [
          { insertDimension: { range: { sheetId, dimension: 'ROWS', startIndex: index, endIndex: rowNumber }, inheritFromBefore: rowNumber > 2 } },
          { updateCells: {
            start: { sheetId, rowIndex: index, columnIndex: 0 },
            rows: [{ values: row.map((v) => (v === '' ? {} : { userEnteredValue: { stringValue: String(v) } })) }],
            fields: 'userEnteredValue',
          } },
        ],
      });
    },
    // Le nom du fichier lui-même : tous ceux qui le partagent le voient.
    async rename(id, title) {
      await call(`${SHEETS}/${id}:batchUpdate`, 'POST', { requests: [{ updateSpreadsheetProperties: { properties: { title }, fields: 'title' } }] });
    },
    async addTab(id, title) {
      await call(`${SHEETS}/${id}:batchUpdate`, 'POST', { requests: [{ addSheet: { properties: { title } } }] });
      tabIds.clear();
    },
    async create(title, tabs, lang = 'fr') {
      const json = await call(SHEETS, 'POST', {
        properties: { title, locale: lang === 'en' ? 'en_CA' : 'fr_CA' },
        sheets: Object.keys(tabs).map((name) => ({ properties: { title: name, gridProperties: { frozenRowCount: 1 } } })),
      });
      await this.update(json.spreadsheetId, Object.entries(tabs).map(([name, rows]) => ({ range: `'${name}'!A1`, values: rows })));
      return json.spreadsheetId;
    },
    async info(id) {
      const meta = await call(`${SHEETS}/${id}?fields=properties.title`);
      let canEdit = true;
      try {
        canEdit = (await call(`https://www.googleapis.com/drive/v3/files/${id}?fields=capabilities(canEdit)&supportsAllDrives=true`)).capabilities.canEdit;
      } catch { /* API Drive non activée : on le saura à la première écriture */ }
      return { title: meta.properties.title, canEdit };
    },
  };
}
