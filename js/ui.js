// Composants partagés : titre de modale, état vide, carte de tableau.
import { h } from './dom.js';
import { icon } from './icons.js';
import { COLORS } from './boards.js';
import { t } from './i18n.js';

export const heading = (name, text, ...extra) => h('h2', { className: 'heading' }, icon(name), text, ...extra);
export const emptyState = (name, text) => h('div', { className: 'empty' }, icon(name), h('p', { className: 'hint' }, text));

// Pastille d'un tableau ; sans couleur connue, le repère reste neutre.
export const swatch = (color) => h('span', { className: 'board-color', 'aria-hidden': 'true', style: color && `background:${color}` });

export const boardCard = (title, onclick, color) => h('button', { type: 'button', className: 'ghost boardcard', onclick },
  swatch(color), h('span', { className: 'name' }, title), icon('chevron-right'));

export function colorPicker(selected, onPick) {
  const box = h('div', { className: 'colors', role: 'group', 'aria-label': t('Couleur') });
  box.append(...COLORS.map(({ id, name, hex }) => h('button', {
    type: 'button', 'data-color': id, 'aria-pressed': String(id === selected), 'aria-label': t(name), title: t(name), style: `--swatch:${hex}`,
    onclick: () => {
      for (const button of box.children) button.setAttribute('aria-pressed', String(button.dataset.color === id));
      onPick(id);
    },
  })));
  return box;
}
