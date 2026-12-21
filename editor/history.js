// SnapPage — historique : recherche par site et par date, dossiers, sélection multiple, suppression en un clic (avec « Annuler »).
import * as S from '../shared/store.js';
import * as Sc from './scene.js';
import { h, toast, confirmDialog, promptDialog, menu } from './ui.js';
import { iconSvg } from './icons.js';
import { renderBlob, downloadBlob, copyImage } from './export.js';
import { dayLabel, dayStart, timeLabel, humanSize, MODE_LABELS } from '../shared/util.js';

const $ = (s) => document.querySelector(s);
const ico = (n) => h('span', { html: iconSvg(n), style: 'display:contents' });
const pad = (n) => String(n).padStart(2, '0');

export function createHistory(ctx) {
  let items = [];
  let folders = [];
  const f = { folder: 'all', q: '', range: 'all', from: '', to: '', group: 'date' };
  let selMode = false;
  const selected = new Set();
  let urls = [];
  let io = null;
  let ready = false;

  /* ───────────── données ───────────── */

  async function refresh() {
    [items, folders] = await Promise.all([S.listCaptures(), S.getFolders()]);
    if (f.folder !== 'all' && f.folder !== 'none' && !folders.some((x) => x.id === f.folder)) f.folder = 'all';
    [...selected].forEach((id) => !items.some((m) => m.id === id) && selected.delete(id));
    renderFolders();
    renderBody();
    renderBulk();
    renderUsage();
  }

  async function show() {
    if (!ready) wire();
    await refresh();
  }

  function haystack(m) {
    const d = new Date(m.createdAt);
    return [m.host, m.title, m.url, MODE_LABELS[m.mode] || m.mode, dayLabel(m.createdAt), `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`, `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
  }

  function filtered() {
    const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
    const now = Date.now();
    return items.filter((m) => {
      if (f.folder === 'none' && m.folderId) return false;
      if (f.folder !== 'all' && f.folder !== 'none' && m.folderId !== f.folder) return false;
      if (f.range === 'today' && m.createdAt < dayStart(now)) return false;
      if (f.range === '7' && m.createdAt < now - 7 * 86400000) return false;
      if (f.range === '30' && m.createdAt < now - 30 * 86400000) return false;
      if (f.range === 'custom') {
        if (f.from && m.createdAt < new Date(f.from + 'T00:00:00').getTime()) return false;
        if (f.to && m.createdAt >= new Date(f.to + 'T00:00:00').getTime() + 86400000) return false;
      }
      if (words.length) {
        const hs = haystack(m);
        if (!words.every((w) => hs.includes(w))) return false;
      }
      return true;
    });
  }

  /* ───────────── dossiers ───────────── */

  function renderFolders() {
    const box = $('#folderList');
    const count = (fn) => items.filter(fn).length;
    const row = (id, label, n, icon = 'folder', custom = null) => {
      const b = h(
        'button',
        { class: `fitem ${f.folder === id ? 'on' : ''}`, dataset: { f: id } },
        ico(icon),
        h('span', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, label),
        h('small', {}, String(n))
      );
      b.addEventListener('click', () => {
        f.folder = id;
        renderFolders();
        renderBody();
      });
      if (custom) {
        b.append(
          h(
            'span',
            { class: 'fa' },
            h('span', { title: 'Renommer', role: 'button', html: iconSvg('edit'), onclick: (e) => (e.stopPropagation(), renameFolder(custom)) }),
            h('span', { title: 'Supprimer le dossier', role: 'button', html: iconSvg('trash'), onclick: (e) => (e.stopPropagation(), removeFolder(custom)) })
          )
        );
      }
      // dépôt d'une capture glissée
      if (id !== 'all') {
        b.addEventListener('dragover', (e) => {
          e.preventDefault();
          b.classList.add('drop');
        });
        b.addEventListener('dragleave', () => b.classList.remove('drop'));
        b.addEventListener('drop', async (e) => {
          e.preventDefault();
          b.classList.remove('drop');
          const ids = (e.dataTransfer.getData('text/snappage') || '').split(',').filter(Boolean);
          if (ids.length) await moveTo(ids, id === 'none' ? null : id);
        });
      }
      return b;
    };
    box.replaceChildren(row('all', 'Toutes les captures', items.length, 'image'), row('none', 'Sans dossier', count((m) => !m.folderId)), ...folders.map((x) => row(x.id, x.name, count((m) => m.folderId === x.id), 'folder', x)));
    const sel = $('#bulkFolder');
    sel.replaceChildren(h('option', { value: '' }, 'Sans dossier'), ...folders.map((x) => h('option', { value: x.id }, x.name)));
  }

  async function newFolder() {
    const name = await promptDialog({ title: 'Nouveau dossier', label: 'Donnez un nom à ce dossier.', placeholder: 'Ex. Références, Bugs, Clients…', ok: 'Créer' });
    if (!name) return null;
    const fo = await S.createFolder(name);
    await refresh();
    toast(`Dossier « ${fo.name} » créé`);
    return fo;
  }

  async function renameFolder(fo) {
    const name = await promptDialog({ title: 'Renommer le dossier', value: fo.name, ok: 'Renommer' });
    if (!name) return;
    await S.renameFolder(fo.id, name);
    await refresh();
  }

  async function removeFolder(fo) {
    const n = items.filter((m) => m.folderId === fo.id).length;
    const ok = await confirmDialog({
      title: `Supprimer le dossier « ${fo.name} » ?`,
      text: n ? `Ses ${n} capture${n > 1 ? 's' : ''} ne ser${n > 1 ? 'ont' : 'a'} pas supprimée${n > 1 ? 's' : ''} : ${n > 1 ? 'elles retournent' : 'elle retourne'} dans « Sans dossier ».` : 'Ce dossier est vide.',
      ok: 'Supprimer le dossier',
      danger: true,
    });
    if (!ok) return;
    await S.deleteFolder(fo.id);
    if (f.folder === fo.id) f.folder = 'all';
    await refresh();
  }

  async function moveTo(ids, folderId) {
    await S.moveToFolder(ids, folderId);
    await refresh();
    const name = folderId ? (folders.find((x) => x.id === folderId) || {}).name : 'Sans dossier';
    toast(`${ids.length > 1 ? ids.length + ' captures déplacées' : 'Capture déplacée'} → ${name}`);
  }

  /* ───────────── actions sur les captures ───────────── */

  async function exportOf(id, fmt) {
    const [meta, rec] = await Promise.all([S.getMeta(id), S.getImages(id)]);
    if (!meta || !rec) throw new Error('Capture introuvable');
    const bmp = await createImageBitmap(rec.original);
    try {
      const state = rec.state && rec.state.crop && rec.state.objects ? rec.state : Sc.newState(bmp.width, bmp.height);
      return { meta, out: await renderBlob(bmp, state, meta.scale || 1, fmt, ctx.prefs().jpgQuality) };
    } finally {
      bmp.close();
    }
  }

  async function download(id) {
    try {
      const fmt = ctx.prefs().format;
      const { meta, out } = await exportOf(id, fmt);
      await downloadBlob(out.blob, meta, out.ext);
      toast(`Image enregistrée · ${out.ext.toUpperCase()} · ${humanSize(out.blob.size)}`);
    } catch (e) {
      toast(e.message || 'Export impossible', { kind: 'err' });
    }
  }

  async function copy(id) {
    try {
      const { out } = await exportOf(id, 'png');
      await copyImage(out.blob);
      toast('Image copiée dans le presse-papiers');
    } catch (e) {
      toast(e.message || 'Copie impossible', { kind: 'err' });
    }
  }

  async function remove(ids) {
    const snap = [];
    for (const id of ids) {
      const meta = items.find((m) => m.id === id) || (await S.getMeta(id));
      const rec = await S.getImages(id);
      if (!meta || !rec) continue;
      // on détache les images d'IndexedDB (copie en mémoire) pour pouvoir annuler la suppression
      const original = new Blob([await rec.original.arrayBuffer()], { type: rec.original.type });
      const thumb = rec.thumb ? new Blob([await rec.thumb.arrayBuffer()], { type: rec.thumb.type }) : null;
      snap.push({ meta, record: { ...rec, original, thumb } });
    }
    await S.deleteCaptures(ids);
    ids.forEach((id) => selected.delete(id));
    ctx.onDeleted(ids);
    await refresh();
    toast(ids.length > 1 ? `${ids.length} captures supprimées` : 'Capture supprimée', {
      action: {
        label: 'Annuler',
        run: async () => {
          await S.restoreCaptures(snap);
          await refresh();
          toast('Suppression annulée');
        },
      },
    });
  }

  function openMenu(e, m) {
    e.preventDefault();
    const folderItems = folders.map((x) => ({ label: `Déplacer vers « ${x.name} »`, icon: 'folder', disabled: m.folderId === x.id, run: () => moveTo([m.id], x.id) }));
    menu(e.clientX, e.clientY, [
      { label: 'Ouvrir dans l’éditeur', icon: 'edit', run: () => ctx.open(m.id) },
      { label: 'Télécharger', icon: 'download', run: () => download(m.id) },
      { label: 'Copier l’image', icon: 'copy', run: () => copy(m.id) },
      '-',
      ...folderItems,
      m.folderId ? { label: 'Retirer du dossier', icon: 'x', run: () => moveTo([m.id], null) } : null,
      {
        label: 'Nouveau dossier…',
        icon: 'plus',
        run: async () => {
          const fo = await newFolder();
          if (fo) await moveTo([m.id], fo.id);
        },
      },
      '-',
      { label: 'Supprimer', icon: 'trash', run: () => remove([m.id]) },
    ].filter(Boolean));
  }

  /* ───────────── affichage ───────────── */

  function tile(m) {
    const act = (a, title, icon, fn) =>
      h('button', { title, 'aria-label': title, dataset: { a }, onclick: (e) => (e.stopPropagation(), fn()), html: iconSvg(icon) });
    const t = h(
      'article',
      { class: `tile ${selected.has(m.id) ? 'sel' : ''}`, tabindex: 0, draggable: true, dataset: { id: m.id } },
      h(
        'div',
        { class: 'tpic' },
        h('span', { class: 'badge' }, MODE_LABELS[m.mode] || m.mode),
        m.edited ? h('span', { class: 'badge ed' }, 'Annotée') : null,
        h('span', { class: 'tchk', html: iconSvg('check') })
      ),
      h('div', { class: 'tinfo' }, h('b', { class: 'tsite' }, m.host || m.title || 'Capture'), h('span', { class: 'ttitle' }, m.title || ''), h('span', { class: 'tmeta' }, `${timeLabel(m.createdAt)} · ${m.width} × ${m.height} px`)),
      h(
        'div',
        { class: 'tact' },
        act('open', 'Ouvrir dans l’éditeur', 'edit', () => ctx.open(m.id)),
        act('dl', 'Télécharger', 'download', () => download(m.id)),
        act('copy', 'Copier l’image', 'copy', () => copy(m.id)),
        act('move', 'Déplacer vers un dossier', 'folder', () => {
          const r = t.getBoundingClientRect();
          menu(r.left + 20, r.bottom - 40, [
            { label: 'Sans dossier', icon: 'x', disabled: !m.folderId, run: () => moveTo([m.id], null) },
            ...folders.map((x) => ({ label: x.name, icon: 'folder', disabled: m.folderId === x.id, run: () => moveTo([m.id], x.id) })),
            '-',
            { label: 'Nouveau dossier…', icon: 'plus', run: async () => { const fo = await newFolder(); if (fo) await moveTo([m.id], fo.id); } },
          ]);
        }),
        act('del', 'Supprimer (annulable)', 'trash', () => remove([m.id]))
      )
    );
    const toggle = () => {
      if (selected.has(m.id)) selected.delete(m.id);
      else selected.add(m.id);
      t.classList.toggle('sel', selected.has(m.id));
      renderBulk();
    };
    t.addEventListener('click', (e) => {
      if (selMode || e.ctrlKey || e.metaKey) {
        if (!selMode && (e.ctrlKey || e.metaKey)) setSelMode(true);
        toggle();
      } else ctx.open(m.id);
    });
    t.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') ctx.open(m.id);
      else if (e.key === ' ') {
        e.preventDefault();
        toggle();
      } else if (e.key === 'Delete') remove([m.id]);
    });
    t.addEventListener('contextmenu', (e) => openMenu(e, m));
    t.addEventListener('dragstart', (e) => {
      const ids = selected.has(m.id) && selected.size ? [...selected] : [m.id];
      e.dataTransfer.setData('text/snappage', ids.join(','));
      e.dataTransfer.effectAllowed = 'move';
    });
    if (io) io.observe(t);
    return t;
  }

  function renderBody() {
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = [];
    if (io) io.disconnect();
    io = new IntersectionObserver(
      (entries) => {
        entries.forEach(async (en) => {
          if (!en.isIntersecting) return;
          io.unobserve(en.target);
          const pic = en.target.querySelector('.tpic');
          const rec = await S.getImages(en.target.dataset.id).catch(() => null);
          if (rec && rec.thumb && pic) {
            const u = URL.createObjectURL(rec.thumb);
            urls.push(u);
            pic.style.backgroundImage = `url(${u})`;
          }
        });
      },
      { root: $('#histBody'), rootMargin: '300px' }
    );

    const list = filtered();
    const body = $('#histBody');
    body.classList.toggle('selmode', selMode);
    if (!items.length) {
      body.replaceChildren(h('div', { class: 'hempty' }, h('div', {}, h('b', {}, 'Votre historique est vide'), 'Chaque capture est enregistrée ici automatiquement, sur cet appareil uniquement.')));
      return;
    }
    if (!list.length) {
      body.replaceChildren(h('div', { class: 'hempty' }, h('div', {}, h('b', {}, 'Aucun résultat'), 'Essayez un autre site, une autre date ou un autre dossier.')));
      return;
    }
    const groups = new Map();
    list.forEach((m) => {
      const key = f.group === 'site' ? m.host || 'Autres' : dayLabel(m.createdAt);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m);
    });
    let entries = [...groups.entries()];
    if (f.group === 'site') entries.sort((a, b) => a[0].localeCompare(b[0], 'fr'));
    body.replaceChildren(
      ...entries.map(([label, arr]) =>
        h('section', { class: 'hgroup' }, h('h4', {}, label, h('small', {}, String(arr.length))), h('div', { class: 'hgrid' }, arr.map(tile)))
      )
    );
  }

  function renderBulk() {
    const bar = $('#bulk');
    bar.hidden = !selMode;
    $('#bulkCount').textContent = `${selected.size} sélectionnée${selected.size > 1 ? 's' : ''}`;
    $('#bulkMove').disabled = !selected.size;
    $('#bulkDelete').disabled = !selected.size;
  }

  async function renderUsage() {
    const { usage } = await S.storageEstimate();
    const max = (await S.getPrefs()).historyMax;
    $('#usage').textContent = `${items.length} capture${items.length > 1 ? 's' : ''} · ${humanSize(usage)} sur cet appareil. Les captures hors dossier sont limitées aux ${max} plus récentes ; celles rangées dans un dossier sont toujours conservées.`;
  }

  function setSelMode(on) {
    selMode = on;
    if (!on) selected.clear();
    $('#btnSelectMode').textContent = on ? 'Terminer' : 'Sélectionner';
    $('#histBody').classList.toggle('selmode', on);
    renderBody();
    renderBulk();
  }

  /* ───────────── branchement des commandes ───────────── */

  function wire() {
    ready = true;
    let t = 0;
    $('#q').addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(() => {
        f.q = e.target.value;
        renderBody();
      }, 120);
    });
    $('#range').addEventListener('change', (e) => {
      f.range = e.target.value;
      $('#dates').hidden = f.range !== 'custom';
      renderBody();
    });
    $('#dateFrom').addEventListener('change', (e) => {
      f.from = e.target.value;
      renderBody();
    });
    $('#dateTo').addEventListener('change', (e) => {
      f.to = e.target.value;
      renderBody();
    });
    document.querySelectorAll('#groupBy button').forEach((b) => {
      b.classList.toggle('on', b.dataset.g === f.group);
      b.addEventListener('click', () => {
        f.group = b.dataset.g;
        document.querySelectorAll('#groupBy button').forEach((x) => x.classList.toggle('on', x === b));
        renderBody();
      });
    });
    $('#btnNewFolder').addEventListener('click', newFolder);
    $('#btnSelectMode').addEventListener('click', () => setSelMode(!selMode));
    $('#bulkCancel').addEventListener('click', () => setSelMode(false));
    $('#bulkMove').addEventListener('click', () => moveTo([...selected], $('#bulkFolder').value || null).then(() => setSelMode(false)));
    $('#bulkDelete').addEventListener('click', () => remove([...selected]));
    $('#btnClearAll').addEventListener('click', async () => {
      if (!items.length) return;
      const ok = await confirmDialog({
        title: 'Tout effacer ?',
        text: `Les ${items.length} captures de cet appareil seront supprimées, y compris celles rangées dans des dossiers. Cette action est définitive.`,
        ok: 'Tout effacer',
        danger: true,
      });
      if (!ok) return;
      await S.clearAll();
      ctx.onDeleted(items.map((m) => m.id));
      await refresh();
      toast('Historique effacé');
    });
  }

  return { show, refresh };
}
