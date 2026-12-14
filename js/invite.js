// Partage d'un tableau par courriel, et lien d'invitation que la personne invitée ouvre.
// drive.file suffit : la feuille a été créée par l'appli ou choisie par la personne qui partage.
// La personne invitée doit ensuite la confirmer une fois dans la fenêtre de Google : c'est ce geste
// qui donne à l'appli le droit de la lire avec son compte.
import { t } from './i18n.js';

export const validEmail = (s) => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(String(s).trim());

const ID = /^[A-Za-z0-9_-]{20,200}$/;
const APP_TITLE = 'ConsiderTaskDone';

// Le prénom et le nom du tableau viennent d'un lien que n'importe qui peut écrire : une ligne,
// 40 caractères au plus, sans caractères invisibles ; toujours affichés comme du texte.
const short = (s) => [...String(s ?? '').replace(/\p{C}/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, 40).join('').trim();

// Après le « # » : ces détails restent sur les téléphones, le site ne les reçoit pas.
export function inviteLink(site, sheetId, { from, board } = {}) {
  const details = new URLSearchParams(Object.entries({ de: short(from), tableau: board === APP_TITLE ? '' : short(board) }).filter(([, v]) => v));
  return `${site}?invite=${sheetId}${String(details) && `#${details}`}`;
}

export function inviteDetails(hash) {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  return { from: short(params.get('de')), board: short(params.get('tableau')) };
}

export function inviteFrom(search) {
  const id = new URLSearchParams(search).get('invite');
  return id && ID.test(id) ? id : null;
}

// Lien complet reçu par l'appli Android : notre adresse seulement.
export function inviteFromUrl(url, site) {
  let link;
  try { link = new URL(url); } catch { return null; }
  if (link.origin !== new URL(site).origin) return null;
  const id = inviteFrom(link.search);
  return id ? { id, ...inviteDetails(link.hash) } : null;
}

// Messenger, Instagram et les autres ouvrent les liens dans leur propre navigateur, où Google refuse la connexion.
export function inAppBrowser(ua, standalone = false) {
  if (standalone) return false;
  if (/FBAN|FBAV|FB_IAB|Instagram|Messenger|\bLine\/|Snapchat|BytedanceWebview|musical_ly/.test(ua)) return true;
  if (/Android/.test(ua)) return /; wv\)/.test(ua);
  return /iPhone|iPad|iPod/.test(ua) && !/Safari\//.test(ua);
}

// Android : demande à l'appli `pkg` d'ouvrir le lien ; sans elle, la page reste là.
export const intentLink = (link, pkg) =>
  `intent://${link.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=${pkg};S.browser_fallback_url=${encodeURIComponent(link)};end`;

export async function copyLink(navigator, url) {
  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'manual';
  }
}

// Feuille de partage du téléphone (`plugin` : appli Android, dont la page n'a pas navigator.share), sinon copie.
export async function sendInvite({ plugin, navigator }, { title, text, url }) {
  try {
    if (plugin) {
      await plugin.share({ title, text: `${text}\n${url}` });
      return 'shared';
    }
    if (navigator.share) {
      await navigator.share({ title, text, url });
      return 'shared';
    }
  } catch (error) {
    if (error.name === 'AbortError') return 'cancelled';
  }
  return copyLink(navigator, url);
}

export async function shareSheet(fetchFn, token, sheetId, { email, message }) {
  const params = new URLSearchParams({ sendNotificationEmail: 'true', ...(message && { emailMessage: message }) });
  const response = await fetchFn(`https://www.googleapis.com/drive/v3/files/${sheetId}/permissions?${params}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'user', role: 'writer', emailAddress: email.trim() }),
  });
  if (!response.ok) {
    const json = await response.json().catch(() => ({}));
    throw Object.assign(new Error(t('Google n\'a pas partagé la feuille : {reason}', { reason: json.error?.message ?? response.status })), { status: response.status });
  }
}
