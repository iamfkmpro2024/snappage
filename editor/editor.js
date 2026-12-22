// SnapPage — éditeur : annotation (flèche, rectangle, texte, surligneur, flou, crop), export, historique,
// capture « onglet / fenêtre ». Tout reste sur l'appareil.
import * as S from '../shared/store.js';
import * as Sc from './scene.js';
import { Stage } from './stage.js';
import { renderBlob, downloadBlob, copyImage } from './export.js';
import { mountIcons, iconSvg } from './icons.js';
import { toast, confirmDialog, textDialog, h } from './ui.js';
import { createHistory } from './history.js';
import { humanSize, dateLabel, sleep, MODE_LABELS } from '../shared/util.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const MODES = MODE_LABELS;
const COLORS = ['#EF4444', '#FFC400', '#2D5BFF', '#7C3AED', '#10B981', '#0F172A', '#FFFFFF'];
const HINTS = {
  select: 'Cliquez une annotation pour la déplacer ou la modifier · double-clic sur un texte pour l’éditer',
  arrow: 'Glissez pour tracer une flèche · Maj = angle droit',
  rect: 'Glissez pour encadrer · Maj = carré',
  text: 'Cliquez pour écrire · Ctrl+Entrée pour valider',
  highlight: 'Glissez sur le passage à surligner',
  blur: 'Glissez sur la donnée à masquer — le flou est irréversible à l’export',
  crop: 'Ajustez le cadre · Entrée pour appliquer · Échap pour annuler',
};

let prefs;
let stage;
let hist;
let cur = null; // { id, meta, rec, bmp }
let view = 'editor';
let dirty = false;
let saveTimer = 0;
let prefTimer = 0;

/* ───────────── vues ───────────── */

function showView(v) {
  view = v;
  const map = { editor: '#vEditor', history: '#vHistory', display: '#vDisplay', empty: '#vEmpty' };
  Object.entries(map).forEach(([k, sel]) => ($(sel).hidden = k !== v));
  $$('#views button').forEach((b) => b.classList.toggle('on', b.dataset.view === (v === 'history' ? 'history' : 'editor')));
  $('#topact').style.visibility = v === 'editor' ? 'visible' : 'hidden';
  $('#docinfo').style.visibility = v === 'editor' ? 'visible' : 'hidden';
  document.title = v === 'history' ? 'SnapPage — Historique' : v === 'editor' && cur ? `SnapPage — ${cur.meta.host || cur.meta.title || 'Éditeur'}` : 'SnapPage — Éditeur';
  if (v === 'editor')
    requestAnimationFrame(() => {
      if (!stage || !stage.base) return;
      stage.keepPlace(null, true);
    });
}

async function route() {
  await saveNow();
  const q = new URLSearchParams(location.search);
  if (q.get('source') === 'display') return showDisplay(q.get('why'));
  if (location.hash === '#history') {
    showView('history');
    return hist.show();
  }
  const id = q.get('id') || (await S.getLastId());
  if (id) {
    await openCapture(id);
    if (q.get('new') && cur) {
      const say = { visible: 'Page visible capturée', full: 'Page complète capturée', selection: 'Sélection prête', element: 'Élément capturé', display: 'Capture prête' };
      toast(cur.meta.stopped ? 'Capture arrêtée : le début de la page est gardé' : say[cur.meta.mode] || 'Capture prête');
      history.replaceState(null, '', `?id=${encodeURIComponent(id)}`);
    }
    return;
  }
  showView('empty');
}

function navigate(url) {
  history.pushState(null, '', url);
  return route();
}

/* ───────────── capture ouverte ───────────── */

async function openCapture(id) {
  await saveNow();
  const [meta, rec] = await Promise.all([S.getMeta(id), S.getImages(id)]);
  if (!meta || !rec) {
    toast('Capture introuvable', { kind: 'err' });
    showView('empty');
    return;
  }
  const bmp = await createImageBitmap(rec.original);
  if (cur && cur.bmp) cur.bmp.close();
  cur = { id, meta, rec, bmp };
  const state = rec.state && rec.state.crop && rec.state.objects ? rec.state : Sc.newState(bmp.width, bmp.height);
  showView('editor');
  stage.load(bmp, state, meta.scale || 1);
  dirty = false;
  updateInfo();
  updateXdims();
  S.setLastId(id);
  if (stage.tool === 'crop') stage.setTool('select');
}

function updateInfo() {
  if (!cur) return;
  const m = cur.meta;
  $('#docinfo').replaceChildren(
    h('b', {}, m.title || m.host || 'Capture'),
    h('small', {}, [m.host, MODES[m.mode] || m.mode, `${m.width} × ${m.height} px`, dateLabel(m.createdAt)].filter(Boolean).join(' · '))
  );
  const rows = [];
  if (m.url && /^https?:|^file:/i.test(m.url)) rows.push(h('div', {}, h('b', {}, 'Source '), h('a', { href: m.url, target: '_blank', rel: 'noopener noreferrer' }, m.host || m.url)));
  else if (m.host) rows.push(h('div', {}, h('b', {}, 'Source '), m.host));
  rows.push(h('div', {}, h('b', {}, 'Mode '), MODES[m.mode] || m.mode));
  rows.push(h('div', {}, h('b', {}, 'Capturée '), dateLabel(m.createdAt)));
  rows.push(h('div', {}, h('b', {}, 'Origine '), `${m.width} × ${m.height} px`, m.downscaled ? ' (réduite pour tenir dans le navigateur)' : '', m.truncated ? ' · page très longue : arrêtée à 60 000 px' : m.stopped ? ' · arrêtée avant la fin de la page' : ''));
  rows.push(h('div', {}, h('b', {}, 'Historique '), 'enregistrée automatiquement'));
  $('#meta').replaceChildren(...rows);
}

function updateXdims() {
  if (!stage || !stage.state) return;
  const c = stage.state.crop;
  const n = stage.state.objects.length;
  $('#xdims').textContent = `${Math.round(c.w)} × ${Math.round(c.h)} px · ${prefs.format.toUpperCase()}${stage.state.cropped ? ' · recadrée' : ''}${n ? ` · ${n} annotation${n > 1 ? 's' : ''}` : ''}`;
}

/* ───────────── sauvegarde automatique de l'état d'édition ───────────── */

function markDirty() {
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 900);
}

async function saveNow() {
  clearTimeout(saveTimer);
  if (!cur || !dirty || !stage || !stage.state) return;
  dirty = false;
  const id = cur.id;
  const st = JSON.parse(JSON.stringify(stage.state));
  try {
    const src = Sc.renderCanvas(cur.bmp, st, cur.meta.scale || 1, { scale: Math.min(1, 960 / st.crop.w), maxH: 700 });
    const thumb = await S.makeThumb(src);
    await S.saveState(id, st, thumb);
  } catch (e) {
    console.warn('[SnapPage] sauvegarde impossible', e);
    dirty = true;
  }
}

/* ───────────── interface des outils ───────────── */

function buildSwatches() {
  const box = $('#swatches');
  COLORS.forEach((c) => {
    const b = h('button', { class: 'sw', style: `background:${c}${c === '#FFFFFF' ? ';box-shadow:0 0 0 1px #94A3B8' : ''}`, dataset: { c }, title: c, 'aria-label': `Couleur ${c}` });
    b.addEventListener('click', () => stage.applyStyle({ color: c }));
    box.append(b);
  });
}

function syncControls(o) {
  const st = stage.style;
  const color = ((o && o.color) || st.color || '#EF4444').toLowerCase();
  $$('.sw').forEach((b) => b.classList.toggle('on', b.dataset.c.toLowerCase() === color));
  if (/^#[0-9a-f]{6}$/.test(color)) $('#colorCustom').value = color;
  const w = o && 'width' in o ? o.width : st.width;
  $('#rngWidth').value = w;
  $('#outWidth').textContent = w;
  const sz = o && o.type === 'text' ? o.size : st.textSize;
  $('#rngSize').value = sz;
  $('#outSize').textContent = sz;
  const sg = o && o.type === 'blur' ? o.strength : st.strength;
  $('#rngStrength').value = sg;
  $('#outStrength').textContent = sg;
  $('#chkFill').checked = o && o.type === 'rect' ? !!o.fill : !!st.fill;
  $('#chkBg').checked = o && o.type === 'text' ? !!o.bg : !!st.bg;
}

function refreshOptions() {
  const sel = stage.selected();
  const t = sel ? sel.type : stage.tool === 'select' ? null : stage.tool;
  const show = (id, on) => ($(id).hidden = !on);
  show('#grpColor', ['arrow', 'rect', 'text', 'highlight'].includes(t));
  show('#grpWidth', ['arrow', 'rect'].includes(t));
  show('#grpSize', t === 'text');
  show('#grpStrength', t === 'blur');
  show('#grpFill', t === 'rect');
  show('#grpBg', t === 'text');
  show('#grpCrop', stage.tool === 'crop');
  show('#grpDelete', !!sel && stage.tool !== 'crop');
  $('#toolHint').textContent = HINTS[stage.tool] || '';
}

function setToolUI(t) {
  $$('.tool').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
  if (t === 'crop' && stage.cropDraft) $('#cropDims').textContent = `${Math.round(stage.cropDraft.w)} × ${Math.round(stage.cropDraft.h)} px`;
  refreshOptions();
  queuePrefs();
}

function queuePrefs() {
  clearTimeout(prefTimer);
  prefTimer = setTimeout(() => {
    const st = stage.style;
    S.setPrefs({ editor: { tool: stage.tool === 'crop' ? 'select' : stage.tool, color: st.color, width: st.width, textSize: st.textSize, strength: st.strength, fill: st.fill, bg: st.bg } });
  }, 500);
}

function updateUndoRedo() {
  $('#btnUndo').disabled = !stage.canUndo();
  $('#btnRedo').disabled = !stage.canRedo();
}

/* ───────────── export ───────────── */

function updateExportUI() {
  $$('#xfmt button').forEach((b) => b.classList.toggle('on', b.dataset.f === prefs.format));
  $('#qualRow').hidden = prefs.format === 'png';
  $('#a4Row').hidden = prefs.format !== 'pdf';
  $('#chkA4').checked = !!prefs.pdfA4;
  $('#rngQual').value = Math.round(prefs.jpgQuality * 100);
  $('#outQual').textContent = Math.round(prefs.jpgQuality * 100);
  $('#btnDownload').lastChild.textContent = `Télécharger en ${prefs.format.toUpperCase()}`;
  updateXdims();
}

async function withBusy(btn, fn) {
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    await fn();
  } catch (e) {
    console.error(e);
    toast(e && e.message ? e.message : 'Action impossible', { kind: 'err' });
  } finally {
    btn.disabled = false;
  }
}

async function doDownload() {
  if (!cur) return;
  await withBusy($('#btnDownload'), async () => {
    if (stage.editing) stage.endText(false);
    const out = await renderBlob(cur.bmp, stage.state, cur.meta.scale || 1, prefs.format, prefs.jpgQuality, prefs.pdfA4 ? { foot: [cur.meta.host, dateLabel(cur.meta.createdAt)].filter(Boolean).join('  -  ') } : null);
    await downloadBlob(out.blob, cur.meta, out.ext);
    toast(`${out.ext === 'pdf' ? 'PDF enregistré' : 'Image enregistrée'} · ${out.pages > 1 ? `${out.pages} pages A4` : out.ext.toUpperCase()} · ${humanSize(out.blob.size)}`);
    await saveNow();
  });
}

async function doCopy() {
  if (!cur) return;
  await withBusy($('#btnCopy'), async () => {
    if (stage.editing) stage.endText(false);
    const out = await renderBlob(cur.bmp, stage.state, cur.meta.scale || 1, 'png');
    await copyImage(out.blob);
    toast('Image copiée dans le presse-papiers');
  });
}

async function doOcr() {
  if (!cur) return;
  await withBusy($('#btnOcr'), async () => {
    let mod;
    try {
      mod = await import('./ocr.js');
    } catch {
      toast('La reconnaissance de texte n’est pas disponible dans cette version.', { kind: 'err' });
      return;
    }
    const stop = toast('Lecture du texte…', { ms: 120000 });
    try {
      const canvas = Sc.renderCanvas(cur.bmp, stage.state, cur.meta.scale || 1, { bg: '#ffffff' });
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const text = (await mod.recognize(blob)).trim();
      stop();
      if (!text) {
        toast('Aucun texte détecté dans cette image');
        return;
      }
      let copied = false;
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        /* le focus peut manquer : la boîte de dialogue propose de copier */
      }
      if (copied) toast('Texte copié dans le presse-papiers');
      await textDialog({ title: 'Texte reconnu', text });
    } finally {
      stop();
    }
  });
}

async function deleteCurrent() {
  if (!cur) return;
  const ok = await confirmDialog({ title: 'Supprimer cette capture ?', text: 'Elle sera retirée de l’historique de cet appareil.', ok: 'Supprimer', danger: true });
  if (!ok) return;
  dirty = false;
  const id = cur.id;
  await S.deleteCaptures([id]);
  cur.bmp.close();
  cur = null;
  toast('Capture supprimée');
  const next = await S.getLastId();
  if (next) navigate(`?id=${encodeURIComponent(next)}`);
  else navigate(location.pathname);
}

/* ───────────── importation (coller / glisser une image) ───────────── */

async function importBlob(blob, title = 'Image importée') {
  const bmp = await createImageBitmap(blob);
  const { width, height } = bmp;
  let png = blob;
  if (blob.type !== 'image/png') {
    const c = new OffscreenCanvas(width, height);
    c.getContext('2d').drawImage(bmp, 0, 0);
    png = await c.convertToBlob({ type: 'image/png' });
  }
  bmp.close();
  const meta = await S.saveCapture(png, { mode: 'import', url: '', title, host: 'Image importée', width, height, scale: window.devicePixelRatio || 1 });
  await navigate(`?id=${encodeURIComponent(meta.id)}`);
  toast('Image ajoutée à l’historique');
}

/* ───────────── onglet / fenêtre (sélecteur du navigateur) ───────────── */

function showDisplay(why) {
  showView('display');
  $('#displayErr').hidden = true;
  $('#displayText').textContent =
    why === 'restricted'
      ? 'Cette page est protégée par le navigateur : seule la capture d’un onglet ou d’une fenêtre est possible. Choisissez la source dans le sélecteur du navigateur.'
      : why === 'file'
      ? 'Le navigateur bloque les fichiers locaux tant que « Autoriser l’accès aux URL de fichier » n’est pas activé dans les détails de l’extension. En attendant, choisissez l’onglet à capturer ici.'
      : 'Capturez un onglet, une fenêtre ou tout l’écran — même hors du navigateur. Le sélecteur du navigateur s’ouvre : choisissez la source, SnapPage garde une image.';
}

async function pickSource() {
  const err = $('#displayErr');
  err.hidden = true;
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { width: { ideal: 7680 }, height: { ideal: 4320 }, frameRate: { ideal: 5, max: 15 } },
      audio: false,
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'exclude',
      monitorTypeSurfaces: 'include',
    });
  } catch (e) {
    err.textContent = e && e.name === 'NotAllowedError' ? 'Capture annulée. Cliquez sur « Choisir la source » pour réessayer.' : `Capture impossible : ${e && e.message ? e.message : e}`;
    err.hidden = false;
    return;
  }
  try {
    const track = stream.getVideoTracks()[0];
    const label = track ? track.label : '';
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    await new Promise((r) => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(() => r()) : setTimeout(r, 450)));
    await sleep(380); // laisse disparaître le sélecteur de l'image
    const w = video.videoWidth;
    const hh = video.videoHeight;
    const c = new OffscreenCanvas(w, hh);
    c.getContext('2d').drawImage(video, 0, 0, w, hh);
    const blob = await c.convertToBlob({ type: 'image/png' });
    const meta = await S.saveCapture(blob, { mode: 'display', url: '', title: label || 'Onglet / fenêtre', host: 'Onglet / fenêtre', width: w, height: hh, scale: window.devicePixelRatio || 1 });
    await navigate(`?id=${encodeURIComponent(meta.id)}`);
  } catch (e) {
    err.textContent = `Capture impossible : ${e && e.message ? e.message : e}`;
    err.hidden = false;
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

/* ───────────── démarrage ───────────── */

async function boot() {
  mountIcons();
  prefs = await S.getPrefs();
  buildSwatches();

  stage = new Stage(
    { stage: $('#stage'), sizer: $('#sizer'), canvas: $('#cv'), textarea: $('#textEditor') },
    {
      change: () => {
        markDirty();
        updateXdims();
      },
      history: updateUndoRedo,
      select: (o) => {
        syncControls(o);
        refreshOptions();
      },
      tool: setToolUI,
      zoom: (z) => ($('#zoomVal').textContent = `${Math.round(z * 100)}%`),
      crop: (c) => ($('#cropDims').textContent = `${Math.round(c.w)} × ${Math.round(c.h)} px`),
    }
  );
  // crochet de test (invisible pour les pages web : seule une URL ...?debug l'active)
  if (new URLSearchParams(location.search).has('debug')) window.__sp = { get stage() { return stage; }, get cur() { return cur; }, S, Sc };
  Object.assign(stage.style, {
    color: prefs.editor.color || '#EF4444',
    width: prefs.editor.width || 4,
    textSize: prefs.editor.textSize || 28,
    strength: prefs.editor.strength || 10,
    fill: !!prefs.editor.fill,
    bg: !!prefs.editor.bg,
  });
  stage.tool = prefs.editor.tool && prefs.editor.tool !== 'crop' ? prefs.editor.tool : 'arrow';
  setToolUI(stage.tool);
  syncControls(null);

  // outils
  $$('.tool').forEach((b) => b.addEventListener('click', () => stage.setTool(b.dataset.tool)));

  // barre d'options
  $('#colorCustom').addEventListener('input', (e) => stage.applyStyle({ color: e.target.value }, { commit: false }));
  $('#colorCustom').addEventListener('change', (e) => {
    stage.applyStyle({ color: e.target.value });
    syncControls(stage.selected());
  });
  const slider = (id, out, key) => {
    $(id).addEventListener('input', (e) => {
      $(out).textContent = e.target.value;
      stage.applyStyle({ [key]: +e.target.value }, { commit: false });
    });
    $(id).addEventListener('change', (e) => stage.applyStyle({ [key]: +e.target.value }));
  };
  slider('#rngWidth', '#outWidth', 'width');
  slider('#rngSize', '#outSize', 'textSize');
  slider('#rngStrength', '#outStrength', 'strength');
  $('#chkFill').addEventListener('change', (e) => stage.applyStyle({ fill: e.target.checked }));
  $('#chkBg').addEventListener('change', (e) => stage.applyStyle({ bg: e.target.checked }));
  $('#btnDeleteObj').addEventListener('click', () => stage.deleteSelected());
  $('#btnCropApply').addEventListener('click', () => stage.applyCrop());
  $('#btnCropCancel').addEventListener('click', () => stage.cancelCrop());
  $('#btnCropReset').addEventListener('click', () => stage.resetCrop());

  // haut de page
  $('#btnUndo').addEventListener('click', () => stage.undo());
  $('#btnRedo').addEventListener('click', () => stage.redo());
  $('#btnZoomIn').addEventListener('click', () => stage.zoomBy(1.25));
  $('#btnZoomOut').addEventListener('click', () => stage.zoomBy(0.8));
  $('#btnFit').addEventListener('click', () => stage.refit());
  $('#zoomVal').addEventListener('click', () => stage.setZoom(1));
  $$('#views button').forEach((b) =>
    b.addEventListener('click', async () => {
      if (b.dataset.view === 'history') navigate(location.pathname + '#history');
      else {
        const id = (cur && cur.id) || (await S.getLastId());
        navigate(id ? `?id=${encodeURIComponent(id)}` : location.pathname);
      }
    })
  );
  $('#brand').addEventListener('click', (e) => {
    e.preventDefault();
    $('#views button[data-view=editor]').click();
  });

  // export
  $$('#xfmt button').forEach((b) =>
    b.addEventListener('click', async () => {
      prefs = await S.setPrefs({ format: b.dataset.f });
      updateExportUI();
    })
  );
  $('#rngQual').addEventListener('input', (e) => ($('#outQual').textContent = e.target.value));
  $('#rngQual').addEventListener('change', async (e) => (prefs = await S.setPrefs({ jpgQuality: +e.target.value / 100 })));
  $('#chkA4').addEventListener('change', async (e) => (prefs = await S.setPrefs({ pdfA4: e.target.checked })));
  $('#btnDownload').addEventListener('click', doDownload);
  $('#btnCopy').addEventListener('click', doCopy);
  $('#btnOcr').addEventListener('click', doOcr);
  $('#btnDeleteCap').addEventListener('click', deleteCurrent);
  $('#btnPick').addEventListener('click', pickSource);
  $('#btnEmptyHist').addEventListener('click', () => navigate(location.pathname + '#history'));
  updateExportUI();

  hist = createHistory({
    prefs: () => prefs,
    open: (id) => navigate(`?id=${encodeURIComponent(id)}`),
    current: () => cur && cur.id,
    onDeleted: (ids) => {
      if (cur && ids.includes(cur.id)) {
        dirty = false;
        cur.bmp.close();
        cur = null;
      }
    },
  });

  // clavier
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', (e) => {
    if (e.code === 'Space') stage.setSpace(false);
  });
  window.addEventListener('blur', () => stage.setSpace(false));
  document.addEventListener('paste', (e) => {
    const f = [...(e.clipboardData ? e.clipboardData.files : [])].find((x) => x.type.startsWith('image/'));
    if (f) {
      e.preventDefault();
      importBlob(f, f.name || 'Image collée');
    }
  });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    const f = [...(e.dataTransfer ? e.dataTransfer.files : [])].find((x) => x.type.startsWith('image/'));
    if (f) {
      e.preventDefault();
      importBlob(f, f.name);
    }
  });

  document.addEventListener('visibilitychange', () => document.hidden && saveNow());
  window.addEventListener('pagehide', saveNow);
  window.addEventListener('popstate', route);
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    if (view === 'history' && Object.keys(ch).some((k) => k.startsWith('cap:') || k === 'folders')) hist.refresh();
    if (ch.prefs && ch.prefs.newValue) prefs = { ...prefs, ...ch.prefs.newValue };
  });

  await route();
}

function onKey(e) {
  const t = e.target;
  const tag = (t.tagName || '').toLowerCase();
  const typing = (tag === 'input' && !['range', 'checkbox', 'button'].includes(t.type)) || tag === 'textarea' || tag === 'select' || t.isContentEditable;
  if (typing || document.getElementById('dlg').open) return;
  if (view !== 'editor') return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (mod) {
    if (k === 'z') {
      e.preventDefault();
      e.shiftKey ? stage.redo() : stage.undo();
    } else if (k === 'y') {
      e.preventDefault();
      stage.redo();
    } else if (k === 's') {
      e.preventDefault();
      doDownload();
    } else if (k === 'c' && !String(window.getSelection()).length) {
      e.preventDefault();
      doCopy();
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      stage.zoomBy(1.25);
    } else if (e.key === '-') {
      e.preventDefault();
      stage.zoomBy(0.8);
    } else if (e.key === '0') {
      e.preventDefault();
      stage.refit();
    }
    return;
  }
  const tools = { v: 'select', a: 'arrow', r: 'rect', t: 'text', h: 'highlight', b: 'blur', c: 'crop' };
  if (tools[k] && !e.altKey) {
    e.preventDefault();
    stage.setTool(tools[k]);
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    if (stage.deleteSelected()) e.preventDefault();
  } else if (e.key === 'Escape') {
    if (stage.tool === 'crop') stage.cancelCrop();
    else if (stage.selected()) stage.select(null);
  } else if (e.key === 'Enter') {
    if (stage.tool === 'crop') {
      e.preventDefault();
      stage.applyCrop();
    }
  } else if (e.key === '+' || e.key === '=') stage.zoomBy(1.25);
  else if (e.key === '-') stage.zoomBy(0.8);
  else if (e.key === '0') stage.refit();
  else if (e.key === '1') stage.setZoom(1);
  else if (e.code === 'Space') {
    e.preventDefault();
    stage.setSpace(true);
  } else if (/^Arrow/.test(e.key) && stage.selected()) {
    const d = e.shiftKey ? 10 : 1;
    const u = stage.unit;
    stage.nudge(e.key === 'ArrowLeft' ? -d * u : e.key === 'ArrowRight' ? d * u : 0, e.key === 'ArrowUp' ? -d * u : e.key === 'ArrowDown' ? d * u : 0);
    e.preventDefault();
  }
}

boot().catch((e) => {
  console.error(e);
  toast(`Erreur au démarrage : ${e && e.message ? e.message : e}`, { kind: 'err', ms: 8000 });
});
