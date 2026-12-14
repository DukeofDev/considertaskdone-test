// Les écrans de la personne invitée : souvent son premier contact avec l'appli.
// Un seul gros bouton par écran, rien d'obligatoire à lire, et le même « ? » à chaque étape.
import { h } from './dom.js';
import { t } from './i18n.js';
import { helpDot, pickerScene } from './guide.js';

const el = (cls, ...children) => h('div', { className: cls }, ...children);
const hidden = (node) => { node.setAttribute('aria-hidden', 'true'); return node; }; // le texte dit la même chose

export const joinHelp = () => helpDot('rejoindre', t('Besoin d\'aide ?'));
const logo = () => h('img', { className: 'join-logo', src: 'icons/icon-192.png', alt: '', width: 56, height: 56 });
const later = (onclick) => h('button', { type: 'button', className: 'link small', onclick }, t('Plus tard'));
const steps = (...lines) => h('ol', { className: 'howto' }, lines.map((line) => h('li', {}, line)));

export function progress(current) {
  const names = [t('Connexion'), t('Confirmation'), t('C\'est prêt')];
  return h('ol', { className: 'progress', 'aria-label': t('Étape {n} sur 3', { n: current }) },
    names.map((name, i) => h('li', { className: i + 1 < current ? 'done' : '', 'aria-current': i + 1 === current ? 'step' : null },
      h('b', {}, i + 1 < current ? '✓' : String(i + 1)), h('span', {}, name))));
}

// Trois images qui se suivent ; sans animation, elles restent côte à côte.
function film() {
  const frame = (picture, caption) => el('frame', picture, h('small', {}, caption));
  return hidden(el('scene film',
    frame(el('f-account', el('f-face', '🙂'), el('f-lines', h('i'), h('i'))), t('Ton compte Google')),
    frame(el('f-window', el('f-row', '📋', h('b', {}, '✓')), el('f-button')), t('Tu confirmes')),
    frame(el('f-list', ...[0, 1, 2].map(() => el('f-task', h('b', {}, '✓'), h('i')))), t('Vos tâches'))));
}

// Étape 1 : qui invite, à quoi, et ce qui va se passer.
export function welcomeSteps({ invite, problem, onSignIn, onLater, appLink }) {
  return [
    logo(),
    h('h1', {}, invite.from ? t('{from} t\'invite !', { from: invite.from }) : t('Tu es invité !')),
    h('p', { className: 'lead' }, t('ConsiderTaskDone, c\'est une liste de tâches partagée : chacun voit ce qu\'il y a à faire et coche ce qui est fait.')),
    invite.board && h('p', { className: 'boardchip' }, t('Tableau « {board} »', { board: invite.board })),
    progress(1),
    film(),
    problem && el('recover', h('p', {}, problem.message)),
    h('button', { type: 'button', className: 'primary big', id: 'signin', onclick: (e) => onSignIn(e.currentTarget) }, t('Se connecter avec Google')),
    h('p', { className: 'hint' }, t('Avec le compte Google (Gmail) qui a reçu l\'invitation.')),
    joinHelp(),
    appLink && h('a', { className: 'link small', href: appLink }, t('Ouvrir dans l\'appli Android (si tu l\'as)')),
    later(onLater),
  ];
}

// Étape 2 : la fenêtre de Google, montrée avant de l'ouvrir.
export function confirmSteps({ invite, email, problem, onConfirm, onChangeAccount, onLater }) {
  const change = (className) => h('button', { type: 'button', className, onclick: (e) => onChangeAccount(e.currentTarget) }, t('Changer de compte Google'));
  return [
    progress(2),
    h('h1', {}, t('Confirme le tableau')),
    invite.from && h('p', { className: 'boardchip' }, t('Invitation envoyée par {from}', { from: invite.from })),
    h('p', { className: 'lead' }, t('Google va ouvrir une petite fenêtre, une seule fois. L\'appli ne verra que ce tableau, pas tes autres fichiers.')),
    hidden(pickerScene(invite.board)),
    steps(t('Touche le tableau.'), t('Touche « Sélectionner ».')),
    problem && h('div', { className: 'recover', role: 'alert' }, problem.message ? h('p', {}, problem.message) : [
      h('strong', {}, t('Rien n\'a été confirmé.')),
      h('p', {}, t('La fenêtre de Google était vide ? L\'invitation vise sûrement un autre compte que {email}.', { email })),
    ], change('ghost')),
    h('button', { type: 'button', className: 'primary big', id: 'accept', onclick: (e) => onConfirm(e.currentTarget) }, t('Confirmer le tableau')),
    !problem && el('account', h('p', { className: 'hint' }, t('Connecté : {email}', { email })), change('link small')),
    joinHelp(),
    later(onLater),
  ];
}

// Lien ouvert dans Messenger ou semblable : Google refusera la connexion, il faut d'abord en sortir.
export function otherAppSteps({ invite, android, chromeLink, onCopy, onAnyway }) {
  const status = h('p', { className: 'hint', role: 'status' });
  return [
    logo(),
    h('h1', {}, t('Ouvre ce lien dans {browser}', { browser: android ? 'Chrome' : 'Safari' })),
    h('p', { className: 'lead' }, invite.from ? t('{from} t\'invite à une liste de tâches partagée.', { from: invite.from }) : t('On t\'invite à une liste de tâches partagée.'), ' ',
      t('Ici, à l\'intérieur d\'une autre appli, Google refuse la connexion.')),
    hidden(el('scene browser',
      el('b-window', el('b-bar', h('i'), h('b', {}, '⋯')), el('b-menu', t('Ouvrir dans le navigateur'))),
      el('g-finger'))),
    steps(t('Touche ⋯ ou ⋮ dans un coin de l\'écran.'), t('Choisis « Ouvrir dans le navigateur ».')),
    android && h('a', { className: 'primary big button', href: chromeLink }, t('Ouvrir dans Chrome')),
    h('button', { type: 'button', className: 'ghost', onclick: async () => { status.textContent = await onCopy(); } }, t('Copier le lien')),
    status,
    joinHelp(),
    h('button', { type: 'button', className: 'link small', onclick: onAnyway }, t('Continuer ici quand même')),
  ];
}

// Arrivée sur le tableau.
export function joinedPanel({ name, from, onClose, onTour }) {
  return el('joined',
    hidden(el('scene finale', el('g-done', '✓'), ...[0, 1, 2, 3, 4, 5].map(() => h('i', { className: 'bit' })))),
    h('h2', {}, t('C\'est fait, {name} !', { name })),
    h('p', {}, from ? t('Tu partages maintenant la même liste avec {from}.', { from }) : t('Tu vois maintenant la même liste que les autres.')),
    h('button', { type: 'button', className: 'primary big', onclick: onClose }, t('Voir les tâches')),
    h('button', { type: 'button', className: 'link', onclick: () => { onClose(); onTour(); } }, t('Découvrir l\'appli')));
}
