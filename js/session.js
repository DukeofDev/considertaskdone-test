// Session Google. Sur le web, le jeton dure une heure et il faut toucher « Reconnecter ».
// Dans l'appli Android, il se renouvelle sans fenêtre tant que Google ne redemande pas l'accord.
import { t } from './i18n.js';

const LIFE = 55 * 60000; // Android ne dit pas quand le jeton expire : une heure chez Google, moins une marge.

export const connected = (session, renewable, now = Date.now()) =>
  Boolean(session) && (session.expires > now || (renewable && !session.lost));

const expired = () => Object.assign(new Error(t('Ta connexion Google a expiré.')), { status: 401 });

export function sessionKeeper({ get, set, renew = null, now = () => Date.now() }) {
  let running = null;

  async function renewNow() {
    const before = get();
    let next;
    try {
      next = await renew(before.token, before.email);
    } catch (error) {
      // Autre chose qu'un accord à redonner : c'est passager, traité comme une coupure de réseau.
      if (error.code !== 'CONSENT') throw new TypeError(error.message);
    }
    if (get()?.email !== before.email) throw expired(); // déconnexion entre-temps
    if (!next || next.email !== before.email) {
      set({ ...get(), lost: true });
      throw expired();
    }
    set({ ...get(), token: next.token, expires: now() + LIFE, lost: false });
    return next.token;
  }

  async function token() {
    const session = get();
    if (session?.expires > now()) return session.token;
    if (!renew || !session || session.lost) throw expired();
    running ??= renewNow().finally(() => { running = null; });
    return running;
  }

  const expire = () => { if (get()) set({ ...get(), expires: 0 }); };

  // Jeton refusé avant son heure : on en prend un neuf et la demande repart, une seule fois.
  const authorized = (fetchFn) => async (url, options) => {
    const response = await fetchFn(url, options);
    if (response.status !== 401 || !get()) return response;
    // Un refus qui arrive après le renouvellement ne périme pas le jeton neuf.
    if (options.headers.Authorization === `Bearer ${get().token}`) expire();
    if (!renew) return response;
    const again = await fetchFn(url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${await token()}` } });
    if (again.status === 401 && get()) set({ ...get(), expires: 0, lost: true });
    return again;
  };

  return { token, fetch: authorized };
}
