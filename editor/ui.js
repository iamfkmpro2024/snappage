// SnapPage — petits composants d'interface : toasts, boîtes de dialogue, menu contextuel.
import { iconSvg } from './icons.js';

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'html') el.innerHTML = v; // uniquement pour nos propres SVG, jamais pour du contenu de page
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

/* ───────────── toasts ───────────── */

export function toast(msg, { kind = 'ok', action = null, ms = 3400 } = {}) {
  const box = document.getElementById('toasts');
  const t = h('div', { class: `toast ${kind === 'err' ? 'err' : ''}`, role: 'status' });
  t.innerHTML = iconSvg(kind === 'err' ? 'x' : 'check');
  t.append(document.createTextNode(msg));
  let timer;
  const close = () => {
    clearTimeout(timer);
    t.remove();
  };
  if (action) {
    t.append(
      h(
        'button',
        {
          onclick: () => {
            close();
            action.run();
          },
        },
        action.label
      )
    );
  }
  box.append(t);
  timer = setTimeout(close, action ? Math.max(ms, 6500) : ms);
  return close;
}

/* ───────────── dialogues ───────────── */

function openDialog(content) {
  const dlg = document.getElementById('dlg');
  dlg.replaceChildren(content);
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue), { once: true });
    dlg.returnValue = '';
    dlg.showModal();
  });
}

export async function confirmDialog({ title, text, ok = 'Confirmer', cancel = 'Annuler', danger = false }) {
  const dlg = document.getElementById('dlg');
  const body = h(
    'form',
    { class: 'dlg', method: 'dialog' },
    h('h3', {}, title),
    text ? h('p', {}, text) : null,
    h('div', { class: 'row' }, h('button', { class: 'btn', value: 'no', formnovalidate: true }, cancel), h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, value: 'yes', autofocus: true }, ok))
  );
  const r = await openDialog(body);
  dlg.replaceChildren();
  return r === 'yes';
}

export async function promptDialog({ title, label = '', value = '', ok = 'Enregistrer', placeholder = '' }) {
  const dlg = document.getElementById('dlg');
  const input = h('input', { type: 'text', value, placeholder, maxlength: 40, 'aria-label': label || title });
  const body = h(
    'form',
    { class: 'dlg', method: 'dialog' },
    h('h3', {}, title),
    label ? h('p', {}, label) : null,
    input,
    h('div', { class: 'row' }, h('button', { class: 'btn', value: 'no', formnovalidate: true }, 'Annuler'), h('button', { class: 'btn primary', value: 'yes' }, ok))
  );
  setTimeout(() => {
    input.focus();
    input.select();
  }, 30);
  const r = await openDialog(body);
  dlg.replaceChildren();
  const v = input.value.trim();
  return r === 'yes' && v ? v : null;
}

/** Affiche un texte (ex. résultat de l'OCR) avec un bouton « Copier ». */
export async function textDialog({ title, text, copyLabel = 'Copier le texte' }) {
  const dlg = document.getElementById('dlg');
  const pre = h('pre', {}, text);
  const copy = h(
    'button',
    {
      class: 'btn primary',
      type: 'button',
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(text);
          toast('Texte copié');
        } catch {
          toast('Copie impossible', { kind: 'err' });
        }
      },
    },
    copyLabel
  );
  const body = h('form', { class: 'dlg', method: 'dialog' }, h('h3', {}, title), pre, h('div', { class: 'row' }, h('button', { class: 'btn', value: 'close' }, 'Fermer'), copy));
  await openDialog(body);
  dlg.replaceChildren();
}

/* ───────────── menu contextuel ───────────── */

let openMenu = null;
export function closeMenu() {
  if (openMenu) {
    openMenu.remove();
    openMenu = null;
  }
}

export function menu(x, y, items) {
  closeMenu();
  const m = h('div', { class: 'menu', role: 'menu' });
  items.forEach((it) => {
    if (it === '-') return m.append(h('hr'));
    const b = h('button', { role: 'menuitem', disabled: !!it.disabled, onclick: () => (closeMenu(), it.run && it.run()) }, it.icon ? h('span', { html: iconSvg(it.icon) }) : null, it.label);
    m.append(b);
  });
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
  openMenu = m;
  setTimeout(() => {
    const off = (e) => {
      if (!m.contains(e.target)) closeMenu();
    };
    document.addEventListener('pointerdown', off, { once: true, capture: true });
  }, 0);
  return m;
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMenu();
});
