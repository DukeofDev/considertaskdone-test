// Liste des membres d'un tableau (logique pure). Elle est gardée dans l'onglet « Schéma » de la feuille.
import { UNASSIGNED, fold } from './schema.js';
import { t } from './i18n.js';

// { to } ajoute, { from, to } renomme, { from } supprime.
export function changeMembers(names, { from = null, to = null }) {
  if (from != null && !names.includes(from)) throw new Error(t('Membre introuvable : {name}', { name: from }));
  if (to == null) return names.filter((n) => n !== from);
  const name = to.trim().replace(/\s+/g, ' ');
  if (!name) throw new Error(t('Écris un nom.'));
  if (name.includes(',')) throw new Error(t('Un nom ne peut pas contenir de virgule.'));
  if (name.length > 40) throw new Error(t('Ce nom est trop long (40 caractères au plus).'));
  if (fold(name) === fold(UNASSIGNED)) throw new Error(t('Ce nom est réservé.'));
  if (names.some((n) => n !== from && fold(n) === fold(name))) throw new Error(t('« {name} » est déjà dans la liste.', { name }));
  return from == null ? [...names, name] : names.map((n) => (n === from ? name : n));
}
