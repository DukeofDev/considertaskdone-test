// Carte d'une tâche : case à cocher, glissements et appui long.
import { h } from './dom.js';
import { swipeActions } from './actions.js';
import { t, label, locale } from './i18n.js';
import { swatch } from './ui.js';

const gesture = (action) => ({ done: t('✓ Fait'), postpone: t('Demain →'), claim: t('✋ Je m\'en occupe'), cancel: t('Supprimer') })[action] ?? '';

export function when(due) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}:\d{2}))?/.exec(due);
  return m ? `${new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })}${m[4] ? ` · ${m[4]}` : ''}` : due;
}

// `sheet` : { title, color }, seulement quand plusieurs tableaux sont connectés.
export function card(task, { me, late, readOnly, sheet, onAction, onDetail }) {
  const actions = readOnly || task.pending ? { left: null, right: null } : swipeActions(task, me);
  const done = task['Statut'] === 'Fait';
  const meta = [when(task['Échéance']), task['Assigné à'] !== me && label('Assigné à', task['Assigné à']), label('Lieu', task['Lieu']), task['Priorité'] === 'Haute' && `❗ ${label('Priorité', 'Haute')}`].filter(Boolean);

  const check = h('input', {
    type: 'checkbox', className: 'check', checked: done,
    disabled: readOnly || task.pending || task['Statut'] === 'Annulé',
    'aria-label': t('Fait : {title}', { title: task['Tâche'] }),
    onchange: () => {
      if (done) return onAction('reopen', task);
      check.disabled = true;
      el.classList.add('completing');
      setTimeout(() => onAction('done', task), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450);
    },
  });
  const front = h('div', { className: 'front', tabIndex: 0, onkeydown: (e) => e.key === 'Enter' && e.target === front && onDetail(task) },
    check,
    h('div', { className: 'body' }, h('div', { className: 'title' }, task['Tâche']), (meta.length > 0 || sheet) && h('div', { className: 'meta' },
      sheet && h('span', { className: 'sheettag' }, swatch(sheet.color), sheet.title), sheet && meta.length > 0 && ' · ', meta.join(' · '))));
  const behind = h('div', { className: 'behind', 'aria-hidden': 'true' },
    h('span', {}, gesture(actions.right)), h('span', {}, gesture(actions.left)));
  const el = h('article', { className: `card${late ? ' late' : ''}${done ? ' done' : ''}${task.pending ? ' pending' : ''}`, 'data-id': task['ID'] }, behind, front);

  let start = null, dx = 0, moved = false, timer;
  const reset = () => { clearTimeout(timer); start = null; dx = 0; front.style.transform = ''; front.style.filter = ''; el.removeAttribute('data-swipe'); };
  front.addEventListener('pointerdown', (e) => {
    if (e.target === check || e.button > 0) return;
    start = { x: e.clientX, y: e.clientY };
    moved = false;
    timer = setTimeout(() => { reset(); onDetail(task); }, 500);
  });
  front.addEventListener('pointermove', (e) => {
    if (!start) return;
    const x = e.clientX - start.x, y = e.clientY - start.y;
    if (Math.abs(x) > 8 || Math.abs(y) > 8) { moved = true; clearTimeout(timer); }
    if (Math.abs(x) <= Math.abs(y)) return;
    dx = (x < 0 ? actions.left : actions.right) ? x : 0;
    if (dx) {
      front.setPointerCapture(e.pointerId);
      el.dataset.swipe = dx < 0 ? 'left' : 'right';
    }
    front.style.transform = `translateX(${dx}px)`;
    front.style.filter = dx > 0 && actions.right === 'postpone' ? `grayscale(${Math.min(1, dx / 90)})` : '';
  });
  front.addEventListener('pointerup', () => {
    const action = Math.abs(dx) > 90 ? (dx < 0 ? actions.left : actions.right) : null;
    // Toucher court (ni glissé, ni long) : fait, comme la case. Une tâche faite ne se rouvre qu'avec la case.
    const tapped = start && !moved && !done;
    reset();
    if (action) onAction(action, task);
    else if (tapped && !check.disabled) check.click();
  });
  front.addEventListener('pointercancel', reset);
  front.addEventListener('contextmenu', (e) => e.preventDefault());
  return el;
}
