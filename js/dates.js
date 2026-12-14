// Dates en texte « AAAA-MM-JJ HH:MM » et repli local pour les échéances dictées, en français ou en anglais.
import { getLang } from './i18n.js';

const pad = (n) => String(n).padStart(2, '0');
export const formatDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const formatDateTime = (d) => `${formatDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const toDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const shift = (d, days) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);

export const addDays = (iso, n) => formatDate(shift(toDate(iso), n));

const STEPS = { 'Quotidienne': [0, 1], 'Hebdomadaire': [0, 7], 'Toutes les 2 semaines': [0, 14], 'Mensuelle': [1, 0], 'Annuelle': [12, 0] };

// Prochaine échéance, calculée depuis l'échéance prévue (jamais la date de complétion).
export function nextOccurrence(due, frequency) {
  const m = /^(\d{4}-\d{2}-\d{2})( \d{2}:\d{2})?$/.exec(due);
  const step = STEPS[frequency];
  if (!m || !step) return '';
  const [months, days] = step;
  if (days) return `${addDays(m[1], days)}${m[2] ?? ''}`;
  const d = toDate(m[1]);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + months + 1, 0).getDate(); // 31 janvier → 28 février
  return `${formatDate(new Date(d.getFullYear(), d.getMonth() + months, Math.min(d.getDate(), lastDay)))}${m[2] ?? ''}`;
}

// Sans heure, une échéance ne passe qu'après sa journée.
export const hasPassed = (due, now) => due < (due.length > 10 ? formatDateTime(now) : formatDate(now));

// Première occurrence après `due` qui n'est pas déjà passée : les occurrences manquées ne s'empilent pas.
export function upcomingOccurrence(due, frequency, now = new Date()) {
  let next = nextOccurrence(due, frequency);
  while (next && hasPassed(next, now)) next = nextOccurrence(next, frequency);
  return next;
}

// `other` tombe-t-elle sur une des dates suivantes de la série partie de `due` ?
export function isLaterOccurrence(due, frequency, other) {
  const day = other.slice(0, 10);
  let next = nextOccurrence(due, frequency);
  while (next && next.slice(0, 10) < day) next = nextOccurrence(next, frequency);
  return day !== '' && next.slice(0, 10) === day;
}

export function weekDays(iso) {
  const d = toDate(iso);
  const monday = shift(d, -((d.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => formatDate(shift(monday, i)));
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const NUMBERS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10 };
const EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const EN_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const EN_NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

// \b ne comprend pas les accents : on borne avec des classes Unicode.
const re = (body) => new RegExp(`(?<![\\p{L}\\d])(?:${body})(?![\\p{L}\\d])`, 'iu');

function validDate(y, m, d) {
  const date = new Date(y, m, d);
  return date.getMonth() === m && date.getDate() === d ? date : null;
}

// « 3 mars » sans année : la prochaine fois que cette date arrive.
function dayOfYear(month, day, year, now, today) {
  const date = validDate(year ? +year : now.getFullYear(), month, day);
  return date && !year && date < today ? validDate(now.getFullYear() + 1, month, day) : date;
}

const nextWeekday = (now, day) => shift(now, (day - now.getDay() + 7) % 7 || 7);

// Moment de la journée dit en mots : matin ou après, et l'heure par défaut quand aucune n'est dite.
function moment(word) {
  const w = word.toLowerCase();
  if (w.startsWith('mat') || w === 'morning') return { part: 'am', fallback: [9, 0] };
  if (w.startsWith('apr') || w === 'afternoon') return { part: 'pm', fallback: [13, 0] };
  if (w === 'nuit' || w === 'at night') return { part: 'night', fallback: [21, 0] };
  return { part: 'pm', fallback: [19, 0] };
}

// L'heure telle qu'elle est tapée ou dictée, avant de savoir si c'est le matin ou le soir.
const typedHour = (h, min, part) => ({ h: +h, min: +(min ?? 0), zero: h.startsWith('0'), part });

function french(take, now, today) {
  let date = null, time = null, hour = null, part = null, fallback = null, usual = null, m;
  const say = (word) => ({ part, fallback } = moment(word));
  const dateWord = `demain|aujourd['’]hui|prochain|${DAYS.join('|')}|${MONTHS.join('|')}`;

  if ((m = take(re('(?:ce|à) (soir|matin)|cet(?:te)? (après[- ]midi)')))) { date = today; say(m[1] ?? m[2]); }
  else if ((m = take(new RegExp(`(?<=(?:${dateWord}) )(matin|après[- ]midi|soir)(?![\\p{L}\\d])`, 'iu')))) say(m[1]);
  else if ((m = take(re('en (soirée|matinée|après[- ]midi)')))) say(m[1]);

  if ((m = take(re('(?:le )?(\\d{4})-(\\d{2})-(\\d{2})')))) date = validDate(+m[1], +m[2] - 1, +m[3]);
  else if ((m = take(re(`(?:le )?(\\d{1,2}|1er) (${MONTHS.join('|')})(?: (\\d{4}))?`)))) {
    date = dayOfYear(MONTHS.indexOf(m[2].toLowerCase()), parseInt(m[1], 10), m[3], now, today);
  } else if (take(re('après[- ]demain'))) date = shift(now, 2);
  else if (take(re('demain'))) date = shift(now, 1);
  else if (take(re('aujourd[\'’]hui'))) { date = today; usual = [17, 0]; }
  else if ((m = take(re(`dans (\\d+|${Object.keys(NUMBERS).join('|')}) (jours?|semaines?)`)))) {
    const n = NUMBERS[m[1].toLowerCase()] ?? +m[1];
    date = shift(now, n * (m[2].toLowerCase().startsWith('s') ? 7 : 1));
  } else if ((m = take(re(`(${DAYS.join('|')})(?: prochain)?`)))) date = nextWeekday(now, DAYS.indexOf(m[1].toLowerCase()));

  // « 2 heures » seul est une durée : il faut « à » devant ou « du soir » derrière.
  const unit = '(?:h|:|(?<=à \\d{1,2} ?)heures?|heures?(?= (?:du |de l|de la nuit)))';
  const said = '(?: (?:du (matin|soir)|de l[\'’](après[- ]midi)|de la (nuit)|([ap])\\.?m\\.?))?';
  if ((m = take(re(`(?:à )?(\\d{1,2}) ?${unit} ?([0-5]\\d)?(?: et (quart|demie))?${said}`)))) {
    const [, h, min, fraction, day, noonish, night, letter] = m;
    const word = day ?? noonish ?? night;
    const own = letter ? `${letter.toLowerCase()}m` : word ? moment(word).part : null;
    const extra = fraction ? (fraction.toLowerCase() === 'quart' ? 15 : 30) : min;
    if (+h < 24) hour = typedHour(h, extra, own);
  } else if (take(re('(?:à )?(?<!après[- ])midi'))) time = [12, 0];
  else if (take(re('(?:à )?minuit'))) time = [0, 0];
  return { date, time, hour, part, fallback, usual };
}

function english(take, now, today) {
  let date = null, time = null, hour = null, part = null, fallback = null, usual = null, m;
  const say = (word) => ({ part, fallback } = moment(word));
  const months = EN_MONTHS.join('|'), ordinal = '(\\d{1,2})(?:st|nd|rd|th)?';

  if ((m = take(re('this (morning|afternoon|evening)')))) { date = today; say(m[1]); }
  else if (take(re('tonight'))) { date = today; say('evening'); }
  else if ((m = take(/(?<=(?:tomorrow|day) )(morning|afternoon|evening|night)(?![\p{L}\d])/iu))) say(m[1].toLowerCase() === 'night' ? 'at night' : m[1]);
  else if ((m = take(re('in the (morning|afternoon|evening)|(at night)')))) say(m[1] ?? m[2]);

  if ((m = take(re('(?:on )?(\\d{4})-(\\d{2})-(\\d{2})')))) date = validDate(+m[1], +m[2] - 1, +m[3]);
  else if ((m = take(re(`(?:on )?(${months}) ${ordinal}(?:,? (\\d{4}))?`)))) {
    date = dayOfYear(EN_MONTHS.indexOf(m[1].toLowerCase()), +m[2], m[3], now, today);
  } else if ((m = take(re(`(?:on )?(?:the )?${ordinal}(?: of)? (${months})(?:,? (\\d{4}))?`)))) {
    date = dayOfYear(EN_MONTHS.indexOf(m[2].toLowerCase()), +m[1], m[3], now, today);
  } else if (take(re('(?:the )?day after tomorrow'))) date = shift(now, 2);
  else if (take(re('tomorrow'))) date = shift(now, 1);
  else if (take(re('today'))) { date = today; usual = [17, 0]; }
  else if ((m = take(re(`in (\\d+|${Object.keys(EN_NUMBERS).join('|')}) (days?|weeks?)`)))) {
    const n = EN_NUMBERS[m[1].toLowerCase()] ?? +m[1];
    date = shift(now, n * (m[2].toLowerCase().startsWith('w') ? 7 : 1));
  } else if ((m = take(re(`(?:on )?(?:next )?(${EN_DAYS.join('|')})`)))) date = nextWeekday(now, EN_DAYS.indexOf(m[1].toLowerCase()));

  const oclock = '(?: o[\'’]clock)?';
  if ((m = take(re('(?:at )?(\\d{1,2})(?::([0-5]\\d))? ?([ap])\\.?m\\.?')))) {
    if (+m[1] >= 1 && +m[1] <= 12) hour = typedHour(m[1], m[2], `${m[3].toLowerCase()}m`);
  } else if ((m = take(re(`at (\\d{1,2})(?::([0-5]\\d))?${oclock}`))) || (m = take(re('(\\d{1,2}):([0-5]\\d)')))
    || (m = take(re('(\\d{1,2}) o[\'’]clock')))) {
    if (+m[1] < 24) hour = typedHour(m[1], m[2], null);
  } else if (take(re('(?:at )?noon'))) time = [12, 0];
  else if (take(re('(?:at )?midnight'))) time = [0, 0];
  return { date, time, hour, part, fallback, usual };
}

function to24(h, part) {
  if (part === 'night') part = h >= 6 && h < 12 ? 'pm' : 'am';
  if (part === 'pm') return h < 12 ? h + 12 : h;
  if (part === 'am') return h === 12 ? 0 : h;
  return h;
}

// `forced` (« am » ou « pm ») tranche une heure que la phrase laisse floue.
function analyse(text, now, lang, forced = null) {
  let rest = text;
  const today = shift(now, 0);
  const take = (pattern) => {
    const match = pattern.exec(rest);
    if (match) rest = rest.slice(0, match.index) + ' ' + rest.slice(match.index + match[0].length);
    return match;
  };

  const found = (lang === 'en' ? english : french)(take, now, today);
  let { date, time } = found;
  const { hour, part } = found;
  const dated = Boolean(date);
  let unsure = false;
  if (hour) {
    unsure = !hour.part && !part && !hour.zero && hour.h >= 1 && hour.h <= 11;
    time = [to24(hour.h, hour.part ?? part ?? (unsure ? forced : null)), hour.min];
  }
  if (!date && time) {
    date = today;
    if (time[0] * 60 + time[1] <= now.getHours() * 60 + now.getMinutes()) date = shift(now, 1);
  }
  if (!date) return { due: '', title: text.trim(), unsure, dated };
  const [h, min] = time ?? found.fallback ?? found.usual ?? [9, 0];
  const title = rest.replace(/\s+/g, ' ').replace(/^[\s,.;-]+|[\s,.;-]+$/g, '');
  return { due: `${formatDate(date)} ${pad(h)}:${pad(min)}`, title, unsure, dated };
}

export function parseDue(text, now = new Date(), lang = getLang()) {
  const { due, title } = analyse(text, now, lang);
  return { due, title };
}

// Matin ou soir, le plus plausible d'abord. De 1 h à 6 h, l'après-midi ; aujourd'hui, ce qui vient en premier.
export function orderHours(am, pm, now) {
  if (+am.slice(11, 13) < 7) return [pm, am];
  const today = formatDate(now);
  if (am.slice(0, 10) !== today && pm.slice(0, 10) !== today) return [am, pm];
  return [am, pm].sort((a, b) => hasPassed(a, now) - hasPassed(b, now) || a.localeCompare(b));
}

// Les deux échéances possibles quand la phrase ne dit pas si c'est le matin ou le soir, sinon null.
// `knownDate` : la date déjà comprise ailleurs, gardée si la phrase en dit une.
export function hourOptions(text, now = new Date(), lang = getLang(), knownDate = null) {
  const base = analyse(text, now, lang);
  if (!base.unsure) return null;
  const [am, pm] = ['am', 'pm'].map((half) => {
    const { due } = analyse(text, now, lang, half);
    return knownDate && base.dated ? `${knownDate} ${due.slice(11)}` : due;
  });
  return orderHours(am, pm, now);
}

// « 20:00 » → « 8 h du soir » / « 8:00 PM ».
export function spokenTime(time, lang = getLang()) {
  const [h, min] = time.split(':').map(Number);
  const twelve = h % 12 || 12;
  if (lang === 'en') return `${twelve}:${pad(min)} ${h < 12 ? 'AM' : 'PM'}`;
  if (h === 12 && !min) return 'midi';
  if (h === 0 && !min) return 'minuit';
  const when = h < 5 ? 'de la nuit' : h < 12 ? 'du matin' : h < 18 ? 'de l\'après-midi' : 'du soir';
  return `${twelve} h${min ? ` ${pad(min)}` : ''} ${when}`;
}
