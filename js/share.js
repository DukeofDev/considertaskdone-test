// Texte reçu d'une autre appli Android (menu de sélection ou « Partager ») : de quoi préremplir une nouvelle tâche.
// Il n'est pas fiable : il reste du texte, borné, sans caractères qui trompent l'œil, et la personne confirme.

const TITLE = 200, DESCRIPTION = 2000, LINK = 2000; // mêmes limites que la dictée (interpret.js)

// Retirés : commandes invisibles (sauf le saut de ligne), renversements du sens de lecture, moitiés de caractère.
const clean = (s) => String(s ?? '').replace(/\r\n?|[\u2028\u2029]/g, '\n').replace(/\t/g, ' ')
  .replace(/[^\P{Cc}\n]|[\u202A-\u202E\u2066-\u2069]|\p{Cs}/gu, '').trim();
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const cut = (s, max) => {
  const chars = [...s];
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : s;
};

// Les adresses web d'un texte, sans la ponctuation qui les suit.
function links(text) {
  return (text.match(/https?:\/\/[^\s<>"]+/gi) ?? []).map((found) => {
    let url = found.replace(/[.,;:!?»”’'\]}]+$/u, '');
    if (url.endsWith(')') && !url.includes('(')) url = url.slice(0, -1);
    return url;
  }).filter((url) => url.length <= LINK && valid(url));
}

// Pas URL.canParse : absent des WebView Android d'avant Chrome 120.
function valid(url) {
  try { return Boolean(new URL(url)); } catch { return false; }
}

// La ligne sans ses adresses, ni la ponctuation qui les entourait.
function without(line, urls) {
  const rest = urls.reduce((left, url) => left.replace(url, ' '), line);
  return rest === line ? line : oneLine(rest.replace(/\(\s*\)|\[\s*\]|<\s*>/g, ' ')).replace(/[\s.,;:–—-]+$/u, '');
}

// Les champs à préremplir. `subject` : le titre de la page, quand un navigateur partage une adresse.
export function shareDraft(text, subject) {
  const body = clean(text);
  const heading = oneLine(clean(subject));
  const lines = body.split('\n').map(oneLine).filter(Boolean);
  const found = links(body);
  const bare = lines.length === 1 && lines[0] === found[0]; // une adresse, rien d'autre
  // Le titre : la première ligne qui dit autre chose qu'une adresse.
  const said = bare ? '' : lines.map((line) => without(line, found)).find(Boolean) ?? '';
  const title = said || heading || lines[0] || '';
  const draft = {};
  if (title) draft['Tâche'] = cut(title, TITLE);
  // Le texte entier dès que le titre ne le résume plus.
  if (lines.length > 1 || found.length > 1 || [...said].length > TITLE) draft['Description'] = cut(body, DESCRIPTION);
  if (found.length) draft['Lien'] = found[0];
  return draft;
}
