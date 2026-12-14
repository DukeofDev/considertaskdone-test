// Environnement : « dev » et « test » ont leurs propres feuilles et leur propre agenda ; la production n'a pas de nom.
// L'appli Android n'a pas de sous-domaine : sa compilation remplace la valeur de BUILT (mobile/www.mjs, dépôt privé).
const BUILT = '';

export const envOf = (host, built = '') => built || (/^(dev|test)\.considertaskdone\.com$/.exec(host)?.[1] ?? '');
export const ENV = envOf(globalThis.location?.hostname ?? '', BUILT);

export const siteFor = (env, production) => (env ? `https://${env}.considertaskdone.com/` : production);

// Hors production, seules les feuilles marquées « [dev] » ou « [test] » s'ouvrent : jamais la vraie feuille.
export const allowedTitle = (title, env = ENV) => !env || title.endsWith(` [${env}]`);
export const tagTitle = (title, env = ENV) => (allowedTitle(title, env) ? title : `${title} [${env}]`);
