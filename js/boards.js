// Les tableaux connectés sur cet appareil : liste, couleur, et clé d'une tâche quand il y en a plusieurs.
// La couleur est un choix personnel, gardé avec la liste et jamais écrit dans la feuille partagée.

// Les 11 couleurs d'événement de Google Agenda (`id` = colorId), dans l'ordre où elles sont données.
export const COLORS = [
  { id: '7', name: 'Paon', hex: '#039be5' },
  { id: '10', name: 'Basilic', hex: '#0b8043' },
  { id: '6', name: 'Mandarine', hex: '#f4511e' },
  { id: '3', name: 'Raisin', hex: '#8e24aa' },
  { id: '5', name: 'Banane', hex: '#f6bf26' },
  { id: '11', name: 'Tomate', hex: '#d50000' },
  { id: '9', name: 'Myrtille', hex: '#3f51b5' },
  { id: '2', name: 'Sauge', hex: '#33b679' },
  { id: '4', name: 'Flamant rose', hex: '#e67c73' },
  { id: '1', name: 'Lavande', hex: '#7986cb' },
  { id: '8', name: 'Graphite', hex: '#616161' },
];

export const colorOf = (id) => COLORS.find((c) => c.id === id) ?? COLORS[0];

export const freeColor = (list) => (COLORS.find((c) => !list.some((b) => b.color === c.id)) ?? COLORS[list.length % COLORS.length]).id;

// Les tableaux retenus par une version d'avant n'ont pas de couleur : ils en reçoivent une, sans rien demander.
export function colored(list) {
  const out = list.filter((b) => b.color);
  return list.map((b) => {
    if (b.color) return b;
    const next = { ...b, color: freeColor(out) };
    out.push(next);
    return next;
  });
}

// Un tableau déjà connu garde sa place et sa couleur ; un nouveau va à la fin.
export function upsert(list, entry) {
  if (list.some((b) => b.id === entry.id)) return list.map((b) => (b.id === entry.id ? { ...b, ...entry } : b));
  return [...list, { color: freeColor(list), ...entry }];
}

// Les numéros de tâche (T-001) se répètent d'une feuille à l'autre : le widget reçoit « feuille|numéro ».
export const taskKey = (sheet, id) => `${sheet}|${id}`;
export function splitKey(key, fallback) {
  const at = key.indexOf('|');
  return at < 0 ? { sheet: fallback, id: key } : { sheet: key.slice(0, at), id: key.slice(at + 1) };
}
