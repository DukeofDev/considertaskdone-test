// Ajout et modification. La dictée ne crée jamais rien : la personne confirme.
import { h, select, option } from './dom.js';
import { helpDot } from './guide.js';
import { icon } from './icons.js';
import { swatch } from './ui.js';
import { UNASSIGNED } from './schema.js';
import { t, label, fromLabel, fieldName, locale } from './i18n.js';
import { formatDate, hasPassed, orderHours, spokenTime } from './dates.js';

const Recognition = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
const split = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);

// `sheets` (plusieurs tableaux) : { list: [{ id, title, color }], selected, onChange(id) }.
export function taskForm({ task, choices, editing, analyze, sheets, onMembers, onSubmit, onClose }) {
  const input = (name, props = {}) => h('input', { name, value: task[name] ?? '', ...props });
  const pick = (name, optional = false) => select(name, optional ? ['', ...choices[name]] : choices[name], task[name], {}, (v) => label(name, v));
  const field = (text, control) => h('label', {}, h('span', {}, text), control);

  const title = input('Tâche', { required: true, placeholder: t('Ex. : appeler le garage demain à 10 h'), autocomplete: 'off' });
  const date = h('input', { type: 'date', name: 'date' });
  const time = h('input', { type: 'time', name: 'time' });
  const reminders = h('div', { className: 'checks' });
  const understood = h('div', { className: 'chips', 'aria-live': 'polite' });
  const status = h('p', { className: 'hint', 'aria-live': 'polite' });
  const participants = h('div', { className: 'checks' });
  const others = h('input', { name: 'Participants', placeholder: t('Séparés par des virgules') });
  const members = () => choices['Assigné à'].filter((n) => n !== UNASSIGNED);

  // Ce qui reste flou est demandé, jamais deviné : rien n'est ajouté sans réponse.
  const asked = h('div', { className: 'ask', 'aria-live': 'polite' });
  const spokenHour = h('small', { className: 'spoken-time hint' });
  let pending = [];
  let settled = ''; // l'échéance déjà confirmée : on ne la redemande pas
  const showHour = () => { spokenHour.textContent = time.value ? spokenTime(time.value) : ''; };
  const day = (due) => {
    const [y, m, d] = due.slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });
  };
  const wording = ({ field, options }) => {
    if (field === 'Échéance') {
      const hour = options[0].slice(11);
      const [hh, mm] = hour.split(':').map(Number);
      return {
        legend: t('{hour} : matin ou soir ?', { hour: t('{h} h', { h: `${hh % 12 || 12}` }) + (mm ? ` ${String(mm).padStart(2, '0')}` : '') }),
        choices: options.map((due) => `${day(due)} · ${spokenTime(due.slice(11))}`),
      };
    }
    if (field === 'Priorité') return { legend: t('Priorité haute ?'), choices: [t('Oui, haute'), t('Non')] };
    return { legend: t('Quelle catégorie ?'), choices: options.map((v) => label(field, v)) };
  };
  function apply(field, value) {
    if (field === 'Échéance') setDue(value);
    else form.elements[field].value = value;
  }
  function draw() {
    asked.replaceChildren(...pending.map((question) => {
      const words = wording(question);
      return h('fieldset', {}, h('legend', {}, words.legend), ...question.options.map((value, i) => h('button', {
        type: 'button', className: 'ghost',
        onclick: () => {
          apply(question.field, value);
          if (question.field === 'Échéance') settled = value;
          drop(question.field);
        },
      }, words.choices[i])));
    }));
  }
  function drop(field) {
    pending = pending.filter((q) => q.field !== field);
    draw();
  }
  function ask(questions, aloud) {
    pending = questions;
    // Le plus plausible est déjà rempli ; la réponse le confirme ou le change.
    for (const { field, options } of pending) apply(field, options[0]);
    draw();
    if (!pending.length || !aloud || !globalThis.speechSynthesis) return;
    const words = wording(pending[0]);
    const phrase = new SpeechSynthesisUtterance(words.legend);
    phrase.lang = locale();
    speechSynthesis.cancel();
    speechSynthesis.speak(phrase);
  }
  // Heure saisie à la main, déjà passée aujourd'hui alors que celle du soir ne l'est pas.
  function missedEvening(due) {
    const now = new Date();
    const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})$/.exec(due);
    if (!m || m[1] !== formatDate(now) || +m[2] < 1 || +m[2] > 11 || !hasPassed(due, now)) return null;
    const evening = `${m[1]} ${+m[2] + 12}:${m[3]}`;
    return hasPassed(evening, now) ? null : orderHours(due, evening, now);
  }

  // Les membres sont des cases ; les autres noms restent en texte libre.
  function setParticipants(value) {
    const chosen = split(value);
    participants.replaceChildren(...members().map((v) => h('label', { className: 'inline' },
      h('input', { type: 'checkbox', name: 'participant', value: v, checked: chosen.includes(v) }), v)));
    others.value = chosen.filter((v) => !members().includes(v)).join(', ');
  }
  const chosenParticipants = () => [...participants.querySelectorAll('input:checked')].map((el) => el.value).concat(split(others.value));

  function setReminders(value) {
    const chosen = split(value);
    const all = [...new Set([...choices['Fréquence du rappel'], ...chosen])];
    reminders.replaceChildren(...all.map((v) => h('label', { className: 'inline' },
      h('input', { type: 'checkbox', name: 'reminder', value: v, checked: chosen.includes(v) }), label('Fréquence du rappel', v))));
  }
  function setDue(value) {
    const m = /^(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?/.exec(value);
    date.value = m?.[1] ?? '';
    time.value = m?.[2] ?? '';
    showHour();
  }

  const run = async (aloud = false) => {
    const text = title.value.trim();
    if (!text) return;
    status.textContent = t('Analyse en cours…');
    const { fields, warning, questions = [] } = await analyze(text);
    settled = '';
    for (const [name, value] of Object.entries(fields)) {
      if (name === 'Échéance') setDue(value);
      else if (name === 'Fréquence du rappel') setReminders(value);
      else if (name === 'Participants') setParticipants(value);
      else if (form.elements[name]) {
        const el = form.elements[name];
        if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === value)) el.append(option(value, label(name, value)));
        el.value = name === 'Lieu' ? label(name, value) : value;
      }
    }
    understood.replaceChildren(h('strong', {}, t('Voici ce que j\'ai compris')),
      ...Object.entries(fields).filter(([k]) => !questions.some((q) => q.field === k)).map(([k, v]) => h('span', { className: 'chip' }, t('{field} : {value}', { field: fieldName(k), value: label(k, v) }))));
    status.textContent = [warning, t('Vérifie, corrige au besoin, puis touche Ajouter.')].filter(Boolean).join(' ');
    ask(questions, aloud);
  };

  let mic = null;
  // Micro refusé ou absent : celui du clavier ne demande aucune permission.
  const useKeyboard = () => {
    status.textContent = [t('Touche le champ « Tâche », puis le micro de ton clavier.'), !editing && t('Ensuite, « Analyser le message ».')].filter(Boolean).join(' ');
    title.focus();
  };
  const micButton = (onclick) => h('button', { type: 'button', className: 'mic', 'aria-label': t('Dicter'), onclick }, icon('mic'));
  // Appli Android : la dictée du téléphone, avec sa propre fenêtre.
  const phone = globalThis.Capacitor?.isNativePlatform?.() ? globalThis.Capacitor.Plugins?.Dictation : null;
  if (phone) {
    mic = micButton(async () => {
      try {
        const { text } = await phone.listen({ language: locale(), prompt: t('Parle maintenant…') });
        if (!text) return; // fenêtre refermée sans rien dire
        title.value = text;
        await run(true);
      } catch (error) {
        if (error.code === 'UNAVAILABLE') useKeyboard();
        else status.textContent = t('Je n\'ai rien entendu. Réessaie.');
      }
    });
  } else if (Recognition) {
    // Demander le micro directement fait apparaître la fenêtre du navigateur quand la dictée seule ne le fait pas.
    const askMic = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
        return true;
      } catch { return false; }
    };
    const dictate = (mayAsk) => {
      const rec = new Recognition();
      rec.lang = locale();
      mic.classList.add('listening');
      status.textContent = t('Parle maintenant…');
      rec.onresult = (e) => { title.value = [...e.results].map((r) => r[0].transcript).join(' ').trim(); run(true); };
      rec.onerror = async (e) => {
        if (!['not-allowed', 'service-not-allowed'].includes(e.error)) status.textContent = t('Je n\'ai rien entendu. Réessaie.');
        else if (mayAsk && await askMic()) dictate(false);
        else useKeyboard();
      };
      rec.onend = () => mic.classList.remove('listening');
      rec.start();
    };
    mic = micButton(() => dictate(true));
  }

  const read = () => {
    const data = new FormData(form);
    const out = {};
    for (const [name, value] of data) if (!['tableau', 'date', 'time', 'reminder', 'participant', 'Participants'].includes(name)) out[name] = String(value).trim();
    if (out['Lieu']) out['Lieu'] = fromLabel('Lieu', out['Lieu']);
    out['Échéance'] = date.value ? `${date.value} ${time.value || '09:00'}` : '';
    out['Fréquence du rappel'] = data.getAll('reminder').join(', ');
    out['Participants'] = chosenParticipants().join(', ');
    return out;
  };

  const assignees = () => (form.elements['Type']?.value === 'Rendez-vous' ? choices['Assigné à'].filter((v) => v !== UNASSIGNED) : choices['Assigné à']);

  function submit(event) {
    event.preventDefault();
    const values = read();
    const missed = !pending.length && values['Échéance'] !== settled && (!editing || values['Échéance'] !== initial['Échéance'])
      && missedEvening(values['Échéance']);
    if (missed) ask([{ field: 'Échéance', options: missed }]);
    if (pending.length) {
      status.textContent = t('Réponds d\'abord à la question.');
      asked.scrollIntoView({ block: 'center' });
      return;
    }
    onSubmit(values, initial);
  }

  const places = () => choices['Lieu'].map((v) => option(label('Lieu', v)));
  const placeList = h('datalist', { id: 'lieux' }, places());

  // Où va la tâche : en tête, pour qu'on le voie avant d'écrire. Une tâche existante ne change pas de tableau.
  const colorFor = (id) => sheets.list.find((s) => s.id === id)?.color;
  let dot = sheets && swatch(colorFor(sheets.selected));
  const where = sheets && (editing
    ? h('p', { className: 'sheettag' }, dot, sheets.list.find((s) => s.id === sheets.selected)?.title)
    : h('label', { className: 'sheetpick' }, h('span', {}, t('Tableau')), h('span', { className: 'row' }, dot,
      h('select', { name: 'tableau', onchange: (e) => {
        const next = swatch(colorFor(e.target.value));
        dot.replaceWith(next);
        dot = next;
        sheets.onChange(e.target.value);
      } }, sheets.list.map((s) => option(s.id, s.title, s.id === sheets.selected))))));

  const form = h('form', { onsubmit: submit },
    h('h2', {}, editing ? t('Modifier {id}', { id: task['ID'] }) : t('Nouvelle tâche')),
    where,
    h('div', { className: 'titlerow' }, field(fieldName('Tâche'), title), mic, helpDot('dictee')),
    !editing && h('button', { type: 'button', className: 'ghost analyze', onclick: () => run() }, t('Analyser le message')),
    understood, status, asked,
    h('div', { className: 'grid' },
      field(t('Date'), date), h('div', {}, field(t('Heure'), time), spokenHour),
      h('div', {}, field(fieldName('Assigné à'), pick('Assigné à')),
        h('button', { type: 'button', className: 'link small', onclick: onMembers }, icon('users'), t('Membres'))),
      field(fieldName('Priorité'), pick('Priorité', true)),
      field(fieldName('Type'), pick('Type')), field(fieldName('Catégorie'), pick('Catégorie', true)),
      editing && field(fieldName('Statut'), pick('Statut'))),
    h('details', { open: editing },
      h('summary', {}, t('Plus de détails')),
      field(fieldName('Lieu'), input('Lieu', { list: 'lieux', value: label('Lieu', task['Lieu'] ?? '') })),
      placeList,
      field(fieldName('Durée estimée (min)'), input('Durée estimée (min)', { type: 'number', min: 0, inputMode: 'numeric' })),
      h('div', { className: 'grid' },
        field(fieldName('Récurrente ?'), pick('Récurrente ?')), field(fieldName('Fréquence'), pick('Fréquence', true)),
        field(fieldName('Fin de récurrence'), input('Fin de récurrence', { type: 'date' })), field(fieldName('Rappel ?'), pick('Rappel ?'))),
      h('fieldset', {}, h('legend', {}, fieldName('Fréquence du rappel')), reminders),
      h('fieldset', {}, h('legend', {}, fieldName('Participants')), participants, field(t('Autres participants'), others)),
      field(fieldName('Description'), h('textarea', { name: 'Description', rows: 3, value: task['Description'] ?? '' })),
      field(fieldName('Lien'), input('Lien', { type: 'url', placeholder: 'https://…' }))),
    h('div', { className: 'actions' },
      h('button', { type: 'button', className: 'ghost', onclick: onClose }, t('Fermer')),
      h('button', { type: 'submit', className: 'primary' }, editing ? t('Enregistrer') : t('Ajouter'))));

  // Corriger un champ à la main répond à la question qui le concerne.
  time.addEventListener('input', () => { showHour(); drop('Échéance'); });
  date.addEventListener('input', () => drop('Échéance'));
  for (const name of ['Catégorie', 'Priorité']) form.elements[name].addEventListener('change', () => drop(name));
  setDue(task['Échéance'] ?? '');
  setReminders(task['Fréquence du rappel'] ?? '');
  setParticipants(task['Participants'] ?? '');
  function fillAssignees(value) {
    const allowed = assignees();
    const keep = allowed.includes(value) ? value : allowed[0];
    form.elements['Assigné à'].replaceChildren(...allowed.map((v) => option(v, label('Assigné à', v), v === keep)));
  }
  form.elements['Type'].addEventListener('change', () => fillAssignees(form.elements['Assigné à'].value));
  // La liste des membres a changé pendant que le formulaire est ouvert.
  form.setPeople = (next, renamed = {}) => {
    const assigned = form.elements['Assigné à'].value;
    const chosen = chosenParticipants().map((v) => renamed[v] ?? v);
    choices = { ...choices, 'Assigné à': next };
    fillAssignees(renamed[assigned] ?? assigned);
    setParticipants(chosen.join(', '));
  };
  // Autre tableau choisi : ses listes et ses membres remplacent les précédents, ce qui est tapé reste.
  form.setSheet = (next, me, before) => {
    const assigned = form.elements['Assigné à'].value;
    const chosen = chosenParticipants();
    const reminded = [...reminders.querySelectorAll('input:checked')].map((el) => el.value);
    choices = next;
    for (const [name, optional] of [['Priorité', true], ['Type'], ['Catégorie', true], ['Fréquence', true], ['Récurrente ?'], ['Rappel ?']]) {
      const el = form.elements[name];
      const values = optional ? ['', ...choices[name]] : choices[name];
      const keep = values.includes(el.value) ? el.value : values[0];
      el.replaceChildren(...values.map((v) => option(v, v ? label(name, v) : '—', v === keep)));
    }
    fillAssignees(assigned !== before && assignees().includes(assigned) ? assigned : me);
    setParticipants(chosen.join(', '));
    setReminders(reminded.join(', '));
    placeList.replaceChildren(...places());
    drop('Catégorie');
  };
  const initial = read();
  return form;
}
