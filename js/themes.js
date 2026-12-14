// Fond neutre pour tous les thèmes ; la couleur ne sert qu'en accent.
export const NEUTRAL = {
  light: { bg: '#f4f4f5', surface: '#ffffff', card: '#ffffff', elevated: '#ececee', text: '#18181b', muted: '#52525b', subtle: '#6b6b73', danger: '#b91c1c', line: '#e4e4e7', divider: '#e4e4e7' },
  dark: { bg: '#141518', surface: '#1c1f22', card: '#222428', elevated: '#292c30', text: '#f5f5f5', muted: '#a8acb3', subtle: '#92979e', danger: '#ef7373', line: '#35393e', divider: '#2c3034' },
};
// accentPress : bouton principal enfoncé ; accentSoft : sélection active.
const mix = (a, b, part) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * part + parseInt(b.slice(i, i + 2), 16) * (1 - part)).toString(16).padStart(2, '0')).join('')}`;
const tones = (accent, onAccent, bg, soft) => ({ accent, onAccent, accentPress: mix(accent, '#000000', 0.84), accentSoft: mix(accent, bg, soft) });
const theme = (id, name, light, dark, exact = {}) => ({ id, name, light: tones(light, '#ffffff', '#ffffff', 0.12), dark: { ...tones(dark, '#101012', '#141518', 0.18), ...exact } });
export const THEMES = [
  theme('menthe', 'Graphite menthe', '#04724d', '#7fe4b3', { onAccent: '#102019', accentPress: '#68cfa0', accentSoft: '#203c32' }),
  theme('famille', 'Chaud famille', '#a84300', '#ffa94d'),
  theme('foret', 'Forêt douce', '#3f6212', '#a3e635'),
  theme('mer', 'Bord de mer', '#0b6aa8', '#4cc9ff'),
  theme('lavande', 'Lavande', '#6d28d9', '#c4a1ff'),
  theme('framboise', 'Framboise', '#be185d', '#ff7eb6'),
];

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
