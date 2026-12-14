// Langue de l'interface. Le français est la clé de chaque texte ; l'anglais vient de en.js.
// Les noms de colonnes et les valeurs des listes restent français dans le code et dans les données :
// seul leur affichage change.
import EN from './en.js';
import { store } from './dom.js';
import { englishName, englishValue, frenchValue } from './sheetlang.js';

export function detectLang(stored, languages = []) {
  if (stored === 'fr' || stored === 'en') return stored;
  const first = languages[0]?.slice(0, 2).toLowerCase();
  return !first || first === 'fr' ? 'fr' : 'en';
}

let lang = typeof document === 'undefined' ? 'fr' : detectLang(store.get('lang'), navigator.languages);

export const getLang = () => lang;
export const setLang = (next) => { lang = next; };
export const locale = () => (lang === 'en' ? 'en-CA' : 'fr-CA');

export function t(french, vars = {}) {
  const text = lang === 'en' ? EN[french] ?? french : french;
  return text.replace(/\{(\w+)\}/g, (all, name) => vars[name] ?? all);
}

export const fieldName = (column) => (lang === 'en' ? englishName(column) : column);
export const label = (field, value) => (lang === 'en' ? englishValue(field, value) : value);
export const fromLabel = (field, shown) => (lang === 'en' ? frenchValue(field, shown) : shown);
