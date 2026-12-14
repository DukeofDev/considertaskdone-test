// Connexion Google et sélecteur de fichiers. Permission demandée : drive.file,
// c'est-à-dire uniquement les feuilles créées par l'outil ou choisies par la personne.
import { t, getLang } from './i18n.js';

const FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCOPES = `openid email profile ${FILE_SCOPE}`;
// Demandées seulement quand la personne active les rappels par l'agenda.
const CALENDAR_SCOPES = ['https://www.googleapis.com/auth/calendar.app.created', 'https://www.googleapis.com/auth/calendar.calendarlist.readonly'];
const loaded = new Map();

function script(src) {
  if (!loaded.has(src)) {
    loaded.set(src, new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src;
      el.onload = resolve;
      el.onerror = () => { loaded.delete(src); reject(new Error(t('Impossible de joindre Google. Vérifie ta connexion.'))); };
      document.head.append(el);
    }));
  }
  return loaded.get(src);
}

// Dans l'appli Android, Google refuse sa fenêtre web : la connexion passe par le module natif.
const nativeAuth = () => (globalThis.Capacitor?.isNativePlatform?.() ? globalThis.Capacitor.Plugins?.GoogleAuth : null);

export const canRenew = () => Boolean(nativeAuth());

// Appli Android : un jeton neuf sans aucune fenêtre. L'ancien est retiré du cache d'Android.
export async function renew(stale, email) {
  const { token } = await nativeAuth().signIn({ silent: true, stale, email });
  return { token, ...await identity(token) };
}

export async function identity(token) {
  const info = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` } });
  if (!info.ok) throw new Error(t('Google n\'a pas confirmé ton identité.'));
  const { email, given_name: name = '' } = await info.json();
  return { email, name };
}

// À appeler avant le clic, sinon le navigateur bloque la fenêtre de connexion.
export const preload = () => (nativeAuth() ? Promise.resolve() : script('https://accounts.google.com/gsi/client'));

// `choose` : laisser choisir un autre compte. `email` (appli) : revenir à celui de la session.
export async function signIn(clientId, { calendar = false, choose = false, email } = {}) {
  if (nativeAuth()) {
    const { token } = await nativeAuth().signIn({ ...(choose && { choose }), ...(email && { email }) });
    // Android ne dit pas quand le jeton expire : une heure chez Google, on garde une marge.
    return { token, expires: Date.now() + 55 * 60000, ...await identity(token), calendar: false };
  }
  await preload();
  const response = await new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: calendar ? [SCOPES, ...CALENDAR_SCOPES].join(' ') : SCOPES,
      callback: (r) => (r.error ? reject(new Error(r.error_description ?? r.error)) : resolve(r)),
      error_callback: () => reject(new Error(t('Connexion annulée ou fenêtre bloquée.'))),
    });
    client.requestAccessToken(choose ? { prompt: 'select_account' } : undefined);
  });
  if (!google.accounts.oauth2.hasGrantedAllScopes(response, FILE_SCOPE)) {
    throw new Error(t('Il faut cocher l\'accès aux fichiers Google Drive dans la fenêtre de connexion.'));
  }
  return {
    token: response.access_token, expires: Date.now() + (response.expires_in - 60) * 1000, ...await identity(response.access_token),
    calendar: google.accounts.oauth2.hasGrantedAllScopes(response, ...CALENDAR_SCOPES),
  };
}

// Appli Android : les feuilles que drive.file laisse voir (créées par l'outil ou déjà choisies sur le web).
export async function listSheets(token) {
  const q = "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false";
  const params = new URLSearchParams({ q, orderBy: 'modifiedTime desc', fields: 'files(id,name)', pageSize: '100' });
  const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, { headers: { Authorization: `Bearer ${token}` } });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error?.message ?? t('Erreur Google {status}', { status: response.status }));
  return json.files.map(({ id, name }) => ({ id, title: name }));
}

// `fileId` : le sélecteur ne montre que cette feuille (lien d'invitation).
// Appli Android : la fenêtre vient d'Android (le sélecteur web y refuse la connexion) ; `email` fixe le compte.
export async function pickSheet({ apiKey, appId }, token, { fileId, email } = {}) {
  if (nativeAuth()) {
    const { id } = await nativeAuth().pickSheet({ ...(fileId && { fileId }), ...(email && { email }) });
    return id ? { id } : null;
  }
  await script('https://apis.google.com/js/api.js');
  await new Promise((resolve) => gapi.load('picker', resolve));
  return new Promise((resolve) => {
    const view = (owned, label) => new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS).setOwnedByMe(owned).setLabel(label);
    const only = () => new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS).setFileIds(fileId);
    const builder = new google.picker.PickerBuilder()
      .setDeveloperKey(apiKey)
      .setAppId(appId)
      .setOAuthToken(token)
      .setLocale(getLang())
      .setCallback((data) => {
        if (data.action === google.picker.Action.PICKED) resolve({ id: data.docs[0].id, title: data.docs[0].name });
        if (data.action === google.picker.Action.CANCEL) resolve(null);
      });
    if (fileId) builder.addView(only());
    else builder.addView(view(true, t('Mes feuilles'))).addView(view(false, t('Partagées avec moi')));
    builder.build().setVisible(true);
  });
}
