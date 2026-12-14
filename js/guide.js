// Guides animés : un par fonction (le « ? » posé à côté) et une visite d'ensemble (le « ? » rond de l'accueil).
import { h } from './dom.js';
import { t } from './i18n.js';
import { SUPPORT } from './help.js';

const el = (cls, ...children) => h('div', { className: cls }, ...children);

// Une carte qui glisse, avec ce que chaque côté déclenche.
const swipe = (name, left, right) => el('scene swipe',
  el('g-behind', h('span', {}, right), h('span', {}, left)),
  el('g-card', el('g-check'), h('span', {}, name)),
  el('g-finger'));

// La fenêtre de Google : on touche le tableau, puis « Sélectionner ».
export const pickerScene = (board) => el('scene gpick',
  el('g-window',
    el('g-bar', 'Google'),
    el('g-choice', h('span', {}, '📋'), h('span', { className: 'g-name' }, board || t('Tableau partagé')), h('b', {}, '✓')),
    el('g-select', t('Sélectionner'))),
  el('g-finger'));

const GUIDES = {
  gestes: () => ({
    subject: t('gestes'), title: t('Glisser tes tâches'),
    scene: swipe(t('Appeler le garage'), t('✓ Fait'), t('Demain →')),
    lines: [t('Un toucher court sur une tâche : c\'est fait.'), t('Glisse vers la gauche : c\'est fait.'), t('Glisse vers la droite : remis à demain.'), t('Appui long sur une tâche : tous les détails.')],
  }),
  libres: () => ({
    subject: t('non assigné'), title: t('Tâches sans personne'),
    scene: swipe(t('Sortir le recyclage'), t('🙋 Je la prends'), t('Supprimer 🗑')),
    lines: [t('Glisse vers la gauche pour t\'en occuper.'), t('Glisse vers la droite pour la supprimer.')],
  }),
  dictee: () => ({
    subject: t('dictée'), title: t('Dicter une tâche'),
    scene: el('scene voice',
      el('g-mic', '🎤'),
      el('g-bubble', t('« Garage demain à 8 h »')),
      el('g-choices', el('g-pill', '8 h'), el('g-pill picked', '20 h')),
      el('g-finger')),
    lines: [t('Touche 🎤 et dis la tâche, la date et l\'heure.'), t('Heure pas claire ? L\'appli demande : matin ou soir.'), t('Rien n\'est ajouté avant que tu touches Ajouter.')],
  }),
  partage: () => ({
    subject: t('partage'), title: t('Partager avec les tiens'),
    scene: el('scene share',
      el('g-person', el('g-face', '🙂'), h('small', {}, t('Toi'))),
      el('g-mail', '✉️'),
      el('g-person other', el('g-face', '😀'), h('small', {}, t('Ton monde'))),
      el('g-list', '✓ ✓ ✓')),
    lines: [t('Ajoute la personne avec son courriel Google : elle a alors accès.'), t('Envoie-lui l\'invitation, par texto ou Messenger.'), t('Elle touche le lien, se connecte et confirme le tableau une seule fois.')],
  }),
  rejoindre: () => ({
    subject: t('invitation'), title: t('Rejoindre le tableau'),
    scene: pickerScene(),
    lines: [t('Connecte-toi avec le compte Google (Gmail) qui a reçu l\'invitation. Si Google montre une case à cocher, coche-la.'),
      t('Dans la fenêtre de Google : touche le tableau, puis « Sélectionner ».'),
      t('Fenêtre vide ? C\'est un autre compte : touche « Changer de compte Google ».'),
      t('Lien ouvert dans Messenger ? Ouvre-le dans Chrome ou Safari.'),
      t('Toujours bloqué ? Écris à {courriel}.', { courriel: SUPPORT })],
  }),
  rappels: () => ({
    subject: t('rappels'), title: t('Être averti à l\'heure'),
    scene: el('scene bell',
      el('g-bell', '🔔'),
      el('g-note', h('strong', {}, t('Appeler le garage')), h('small', {}, '8:00'))),
    lines: [t('Tes tâches datées sont copiées dans ton Google Agenda.'), t('Ton téléphone sonne quand « Rappel ? » est à Oui.'), t('Change tes tâches ici, pas dans l\'agenda.')],
  }),
};

// La semaine en haut, les onglets en bas.
const overview = () => el('scene screen',
  el('g-row g-week', el('g-mark'), ...[14, 15, 16, 17, 18].map((day) => h('span', {}, String(day)))),
  el('g-row g-tabs', el('g-mark'), ...[t('Accueil'), t('Toutes'), t('Recherche')].map((name) => h('span', {}, name))));

// La visite reprend les guides par fonction ; dans l'appli Android, c'est le téléphone qui sonne.
const tour = (inApp) => [
  () => ({ ...GUIDES.dictee(), title: t('Ajouter une tâche'), lines: [t('Touche + pour ajouter une tâche.'), ...GUIDES.dictee().lines] }),
  GUIDES.gestes,
  GUIDES.libres,
  () => ({
    title: t('Retrouver tes tâches'),
    scene: overview(),
    lines: [t('En haut, ta semaine : touche un jour pour voir ce qui est prévu.'), t('En bas : Accueil, Toutes (filtrer, trier) et Recherche.'), t('Tire la page vers le bas pour actualiser.'), t('⚙️ : la langue, le clair ou sombre et les couleurs.')],
  }),
  () => ({
    ...GUIDES.partage(),
    lines: [t('Sur l\'accueil, 👥 Membres : ajoute la personne avec son courriel Google, puis envoie-lui l\'invitation.'), t('Elle touche le lien, se connecte et confirme le tableau.'), t('Vous voyez la même liste.'), t('Changer de tableau, sur l\'accueil : ajouter une feuille ou en choisir une.')],
  }),
  () => ({
    ...GUIDES.rappels(),
    lines: inApp
      ? [t('Ton téléphone sonne quand « Rappel ? » est à Oui.'), t('Il sonne pour les tâches datées qui te sont assignées.'), t('Change l\'heure d\'une tâche : l\'alarme suit.')]
      : [...GUIDES.rappels().lines, t('Pour les activer : ⚙️ puis 📅 Rappels par l\'agenda.')],
  }),
];

// Écran de connexion : l'appli en images avant même de se connecter, une scène de la visite à la fois.
// Les rappels n'y sont pas. Ça tourne seul ; choisir un point arrête le défilement.
export function tourPreview() {
  const steps = tour(false).slice(0, 5);
  const stage = el('peek-stage');
  const caption = h('p', { className: 'peek-title' });
  const dots = steps.map((step, i) => h('button', { type: 'button', 'aria-label': step().title, onclick: () => { clearInterval(timer); go(i); } }, h('i')));
  const box = el('peek', stage, caption, h('div', { className: 'peek-dots' }, dots));
  let at = 0;
  let timer;
  function go(step) {
    at = step;
    const { title, scene } = steps[at]();
    scene.setAttribute('aria-hidden', 'true'); // le titre dit la même chose
    stage.replaceChildren(scene);
    caption.textContent = title;
    dots.forEach((dot, i) => dot.setAttribute('aria-current', String(i === at)));
  }
  go(0);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    timer = setInterval(() => (box.isConnected ? go((at + 1) % steps.length) : clearInterval(timer)), 5000);
  }
  return box;
}

// Une seule fenêtre, par-dessus tout : un formulaire à moitié rempli reste intact dessous.
let box = null;
function show(content) {
  if (!box) {
    box = h('dialog', { id: 'guide', 'aria-labelledby': 'guide-title', onclick: (e) => { if (e.target === box) box.close(); } });
    document.body.append(box);
  }
  box.replaceChildren(content);
  box.showModal();
}

function figure({ title, scene, lines }) {
  scene.setAttribute('aria-hidden', 'true'); // le texte dit la même chose
  return [h('h2', { id: 'guide-title' }, title), scene, h('ul', {}, lines.map((line) => h('li', {}, line)))];
}

const button = (className, text, onclick) => h('button', { type: 'button', className, onclick }, text);

function openGuide(topic) {
  show(el('stack', ...figure(GUIDES[topic]()), button('primary', t('Compris'), () => box.close())));
}

// Jamais ouverte toute seule, et passable à tout moment.
export function openTour({ inApp, onWritten }) {
  const steps = tour(inApp);
  const last = steps.length - 1;
  let at = 0;
  const page = el('tour-holder');
  page.setAttribute('aria-live', 'polite');
  const dots = h('div', { className: 'tour-dots', role: 'img' }, steps.map(() => h('i')));
  const skip = button('link tour-skip', t('Passer'), () => box.close());
  const back = button('ghost', t('Précédent'), () => go(at - 1));
  const next = button('primary', '', () => (at === last ? box.close() : go(at + 1)));
  function go(step) {
    at = step;
    page.replaceChildren(el('tour-page', ...figure(steps[at]()))); // élément neuf : la page glisse en entrant
    dots.setAttribute('aria-label', t('Étape {n} sur {total}', { n: at + 1, total: steps.length }));
    [...dots.children].forEach((dot, i) => dot.classList.toggle('on', i === at));
    back.disabled = at === 0;
    skip.style.visibility = at === last ? 'hidden' : '';
    next.textContent = at === last ? t('Compris') : t('Suivant');
    if (document.activeElement === back && back.disabled) next.focus();
  }
  go(0);
  show(el('stack tour', dots, page,
    button('link small', t('Aide écrite et dépannage'), () => { box.close(); onWritten(); }),
    el('actions', skip, back, next)));
  next.focus();
}

// `label` : bouton d'aide écrit en toutes lettres, avec le même « ? » rond.
export function helpDot(topic, label) {
  const mark = h('span', { 'aria-hidden': 'true' }, '?');
  if (label) return h('button', { type: 'button', className: 'needhelp', onclick: () => openGuide(topic) }, mark, label);
  const name = t('Comment ça marche : {sujet}', { sujet: GUIDES[topic]().subject });
  return h('button', { type: 'button', className: 'dot', 'aria-label': name, title: name, onclick: () => openGuide(topic) }, mark);
}
