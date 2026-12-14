// Essai d'un mois, puis déblocage unique : appli Android seulement. Sur le web, rien de tout ça n'existe.
// Qui a droit à quoi se décide côté Android (module « License ») : le widget doit le savoir sans la page.
// Ici : la date d'essai gardée dans les feuilles, les écrans, et les deux avis avant la fin.
import { h } from './dom.js';
import { t, locale } from './i18n.js';
import { icon } from './icons.js';
import { heading } from './ui.js';
import { reportLink } from './help.js';
import { copyLink } from './invite.js';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const DAY = 86400000;
const NOTICE = 'considertaskdone-essai'; // à part des alarmes des tâches (alarms.js)
const WARN_DAYS = 5; // jours avant la fin où l'accueil le rappelle

// ---------- La date d'essai, par personne, dans la feuille ----------
// « Métadonnées » de la feuille (Sheets API) : ni onglet ni cellule, rien de visible ni de modifiable à la
// main, et lisibles seulement par ce projet Google. Une entrée par membre : essai:courriel → date ISO.
// Rend la plus ancienne date de cette personne dans cette feuille (avant écriture), ou null.
export async function sheetTrialStart({ fetchFn, token }, sheetId, email, start) {
  const call = async (url, body) => {
    const response = await fetchFn(url, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${await token()}`, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(json.error?.message ?? String(response.status)), { status: response.status });
    return json;
  };
  const key = `essai:${email.trim().toLowerCase()}`;
  const { developerMetadata = [] } = await call(`${SHEETS}/${sheetId}?fields=developerMetadata(metadataId,metadataKey,metadataValue)`);
  const mine = developerMetadata.filter((m) => m.metadataKey === key)
    .map((m) => ({ id: m.metadataId, at: Date.parse(m.metadataValue) }))
    .filter((m) => m.at > 0)
    .sort((a, b) => a.at - b.at);
  const oldest = mine[0]?.at ?? null;
  // Ce qu'on sait de plus ancien est reporté dans la feuille : il suivra la personne ailleurs.
  if (start > 0 && (oldest === null || start < oldest - 60000)) {
    const metadataValue = new Date(start).toISOString();
    const request = mine[0]
      ? { updateDeveloperMetadata: { dataFilters: [{ developerMetadataLookup: { metadataId: mine[0].id } }], developerMetadata: { metadataValue }, fields: 'metadataValue' } }
      : { createDeveloperMetadata: { developerMetadata: { metadataKey: key, metadataValue, location: { spreadsheet: true }, visibility: 'PROJECT' } } };
    try {
      await call(`${SHEETS}/${sheetId}:batchUpdate`, { requests: [request] });
    } catch (error) {
      if (error.status !== 403) throw error; // lecture seule : la date de l'appareil suffit ici
    }
  }
  return oldest;
}

// ---------- Avis avant et à la fin de l'essai ----------
// Les rappels de l'appli s'arrêtent à la fin de l'essai (voir alarms.js) : jamais sans prévenir.
export function trialNotices(status, now = Date.now()) {
  if (status?.state !== 'trial' || !status.end) return [];
  const texts = [
    [status.end - 3 * DAY, t('Ton essai se termine dans 3 jours'), t('Ensuite, les rappels et le widget de l\'appli s\'arrêtent. La version web reste gratuite.')],
    [status.end, t('Ton essai est terminé'), t('Les rappels de l\'appli sont arrêtés. Tes tâches restent gratuites sur le web.')],
  ];
  // Entier stable pour la même fin d'essai : rien à reprogrammer à chaque ouverture.
  const base = 1000000000 + (Math.floor(status.end / 60000) % 100000000) * 2;
  return texts.map(([at, title, body], i) => ({
    at, id: base + i, channelId: 'envolee', title, body,
    schedule: { at: new Date(at).toISOString(), allowWhileIdle: true },
    extra: { app: NOTICE },
  })).filter((n) => n.at > now).map(({ at, ...notice }) => notice);
}

// Ne demande jamais la permission : sans rappels acceptés, il n'y a rien à annoncer.
export async function syncNotices(plugin, status, now = Date.now()) {
  if (!plugin) return;
  const wanted = trialNotices(status, now);
  const pending = (await plugin.getPending()).notifications.filter((n) => n.extra?.app === NOTICE);
  const stale = pending.filter((n) => !wanted.some((w) => w.id === n.id));
  if (stale.length) await plugin.cancel({ notifications: stale.map(({ id }) => ({ id })) });
  const missing = wanted.filter((w) => !pending.some((n) => n.id === w.id));
  if (missing.length && (await plugin.checkPermissions()).display === 'granted') await plugin.schedule({ notifications: missing });
}

const daysText = (n) => (n > 1 ? t('Essai gratuit : encore {n} jours.', { n }) : t('Essai gratuit : encore {n} jour.', { n }));

// ---------- Contrôleur ----------
// `plugin` null (web, démo, vieille appli) : tout est ouvert et rien ne s'affiche.
// `user` : courriel connecté ; `boards` : les feuilles connues sur cet appareil ; `google` : { fetchFn, token } ;
// `ui` : ce que l'appli prête (écrans, fenêtres, messages, envoi des changements en attente).
export function createLicense({ plugin, notifications, user, boards, google, site, ui }) {
  let status = null;
  let blocked = false; // l'écran d'achat remplace l'appli
  let preview = false; // le même écran, dans une fenêtre qu'on peut fermer
  let unsent = 0;
  const seen = new Set(); // feuilles déjà vérifiées pendant cette ouverture
  let checking = Promise.resolve();

  const expired = () => status?.state === 'expired';
  const who = () => ({ email: user() ?? '' });
  // Le module qui échoue ne bloque jamais : mieux vaut un essai trop long qu'une appli fermée à tort.
  const ask = async (method, data = who()) => {
    try { return await plugin[method](data); } catch { return null; }
  };
  const announce = () => syncNotices(notifications(), status).catch(() => {});

  function block() {
    blocked = true;
    preview = false;
    ui.closeAll();
    draw();
    ui.silence(); // les alarmes déjà programmées des tâches
    // Les données ne sont jamais prises en otage : ce qui attend sur l'appareil part quand même.
    ui.flush().then((count) => { if (blocked && count !== unsent) { unsent = count; draw(); } }).catch(() => {});
  }

  // Un nouvel état venu d'Android (achat, remboursement, temps écoulé, date trouvée dans une feuille).
  async function apply(next) {
    if (!next) return;
    const before = status;
    status = next;
    announce();
    if (expired()) {
      if (blocked) draw();
      else block();
      return;
    }
    const bought = status.state === 'owned' && Boolean(before) && before.state !== 'owned';
    if (bought) ui.toast(t('Merci ! L\'appli est débloquée.'));
    if (blocked) {
      blocked = false;
      await ui.open();
      ui.reschedule();
    } else if (bought) {
      if (preview) ui.close();
      ui.reschedule(); // les rappels d'après la fin de l'essai se programment maintenant
    } else if (preview) draw();
  }

  async function refresh() {
    await apply(await ask('refresh'));
  }

  // Au démarrage : vrai si l'écran d'achat prend la place de l'appli.
  async function check() {
    if (!plugin) return false;
    status = await ask('status') ?? status;
    // Essai fini sans achat connu : Google Play d'abord (autre appareil, réinstallation), l'écran ensuite.
    if (expired()) status = await ask('refresh') ?? status;
    else refresh();
    announce();
    if (expired()) {
      block();
      return true;
    }
    blocked = false;
    return false;
  }

  // Chaque feuille connue : la date de cette personne, lue et au besoin inscrite. Sans réseau : la prochaine fois.
  function sheets() {
    if (!plugin) return checking;
    checking = checking.then(async () => {
      for (const id of boards()) {
        const email = user();
        if (!email || !status?.enforced) return;
        const key = `${email}.${id}`;
        if (seen.has(key)) continue;
        try {
          const oldest = await sheetTrialStart(google, id, email, status.start);
          seen.add(key);
          if (oldest && oldest < status.start) await apply(await ask('status', { email, sheetStart: oldest }));
        } catch { /* hors ligne, feuille retirée : rien à faire ici */ }
      }
    });
    return checking;
  }

  const busy = (job) => async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    try { await job(); } finally { button.disabled = false; }
  };

  const buy = busy(async () => {
    try {
      await plugin.buy(who());
    } catch {
      ui.toast(t('Achat impossible pour le moment. Vérifie ta connexion à Google Play et réessaie.'));
    }
  });

  const restore = busy(async () => {
    const next = await ask('refresh');
    await apply(next);
    if (!next || next.state === 'owned') return;
    ui.toast(next.play === false
      ? t('Google Play ne répond pas. Réessaie dans un moment.')
      : t('Aucun achat trouvé avec le compte Google Play de ce téléphone.'));
  });

  function webHelp() {
    const email = user();
    return h('div', { className: 'group' },
      h('p', {}, t('Tes tâches restent à toi. La version web est gratuite et complète : ouvre {site} dans ton navigateur et connecte-toi.', { site: site.replace(/^https:\/\/|\/$/g, '') })),
      email && h('p', { className: 'hint' }, t('Ton compte : {email}', { email })),
      h('p', { className: 'hint' }, t('Pour être averti, sur le web : ⚙️ puis « Rappels par l\'agenda ».')),
      h('button', { type: 'button', className: 'ghost', id: 'openweb', onclick: busy(async () => {
        if ((await ask('openWeb', { url: site }))?.opened) return;
        ui.toast(await copyLink(navigator, site) === 'copied' ? t('Adresse copiée.') : site);
      }) }, icon('globe'), t('Ouvrir la version web')),
      h('button', { type: 'button', className: 'ghost', onclick: busy(async () => {
        ui.toast(await copyLink(navigator, site) === 'copied' ? t('Adresse copiée.') : site);
      }) }, icon('copy'), t('Copier l\'adresse')));
  }

  // Le prix et le prix courant viennent toujours de Google Play : rien n'est écrit dans le code.
  function offer() {
    const { price, regularPrice, pending, play, state } = status;
    if (state === 'owned') return [h('p', { className: 'banner' }, t('Appli débloquée. Merci !'))];
    return [
      h('p', {}, t('Un seul paiement, pas d\'abonnement : l\'appli reste débloquée sur tous tes appareils Android avec le même compte Google Play.')),
      pending && h('p', { className: 'banner', role: 'status' }, t('Achat en attente : l\'appli se débloquera dès que Google Play aura confirmé le paiement.')),
      play === false && h('p', { className: 'banner', role: 'status' }, t('Google Play ne répond pas. Vérifie ta connexion, puis réessaie.')),
      price && regularPrice && h('p', { className: 'hint' }, t('Prix de lancement : {price} (prix courant : {regular}).', { price, regular: regularPrice })),
      h('button', { type: 'button', className: 'primary big', id: 'unlock', disabled: Boolean(pending), onclick: buy },
        price ? t('Débloquer · {price}', { price }) : t('Débloquer')),
      h('button', { type: 'button', className: 'ghost', id: 'restore', onclick: restore }, t('Restaurer mon achat')),
    ].filter(Boolean);
  }

  function draw() {
    if (preview) {
      ui.dialog(h('div', { className: 'paywall' },
        heading('sheet', t('Débloquer l\'appli')),
        status.state === 'trial' && h('p', {}, daysText(status.daysLeft)),
        ...offer(),
        h('div', { className: 'actions' }, h('button', { type: 'button', className: 'ghost', onclick: () => ui.close() }, t('Fermer')))));
      return;
    }
    if (!blocked) return;
    ui.screen(
      h('div', { className: 'paywall' },
        h('h1', {}, t('Ton mois d\'essai est terminé')),
        unsent > 0 && h('p', { className: 'banner' }, t('Changements pas encore envoyés à Google : {count}. Ils partiront au retour du réseau.', { count: unsent })),
        ...offer(),
        webHelp(),
        h('div', { className: 'group' }, reportLink(),
          user() && h('button', { type: 'button', className: 'link', id: 'paysignout', onclick: ui.signOut }, t('Se déconnecter')))));
  }

  function openOffer() {
    preview = true;
    draw();
    ui.onClose(() => { preview = false; });
    refresh(); // le prix à jour
  }

  // Dans les réglages.
  function settings() {
    if (!plugin || !status) return null;
    if (status.state === 'owned') return h('div', { className: 'group' }, h('p', {}, t('Appli débloquée. Merci !')));
    const trial = status.state === 'trial';
    return h('div', { className: 'group' },
      h('p', {}, trial ? daysText(status.daysLeft) : t('Version d\'essai installée hors de Google Play : jamais bloquée.')),
      h('button', { type: 'button', className: 'ghost', id: 'license', onclick: openOffer }, icon('sheet'), trial ? t('Débloquer') : t('Voir l\'écran d\'achat')));
  }

  // Sur l'accueil, les derniers jours seulement.
  function banner() {
    if (status?.state !== 'trial' || status.daysLeft > WARN_DAYS) return null;
    return h('p', { className: 'banner trial' }, `${daysText(status.daysLeft)} `,
      t('La version web reste gratuite. Fin le {date}.', { date: new Date(status.end).toLocaleDateString(locale(), { day: 'numeric', month: 'long' }) }), ' ',
      h('button', { type: 'button', className: 'link small', onclick: openOffer }, t('Débloquer')));
  }

  plugin?.addListener('change', (next) => { apply(next); });
  // Revenue au premier plan : l'essai a pu finir entre-temps. Android, lui, réinterroge Google Play tout seul.
  if (plugin) {
    globalThis.document?.addEventListener('visibilitychange', async () => {
      if (!document.hidden && status) apply(await ask('status'));
    });
    globalThis.addEventListener?.('online', () => { if (blocked) refresh(); });
  }

  return {
    check,
    blocked: () => blocked,
    sheets,
    settings,
    banner,
    // Les rappels se programment jusqu'à la fin de l'essai ; sans limite une fois débloquée.
    until: () => (status?.state === 'trial' || expired() ? status.end : undefined),
    // Une autre fenêtre a pris la place de l'offre : elle ne doit plus se redessiner par-dessus.
    dismiss: () => { preview = false; },
    // Déconnexion : l'écran d'achat s'efface ; il reviendra au démarrage s'il le faut.
    leave: () => { blocked = false; preview = false; unsent = 0; },
  };
}
