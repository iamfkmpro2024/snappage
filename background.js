// SnapPage — service worker (Manifest V3)
// Orchestre les 5 modes de capture, l'assemblage de la page complète (défilement + découpe + 2x si l'écran le permet),
// l'enregistrement dans l'historique local et l'ouverture de l'éditeur. Aucune donnée ne quitte l'appareil.

import * as S from './shared/store.js';
import { sleep, isRestrictedUrl, hostOf, dataUrlToBlob } from './shared/util.js';

const EDITOR_URL = 'editor/editor.html';
const SHOT_WINDOW = 1030; // captureVisibleTab : 2 appels par seconde au plus (une seconde, plus une petite marge)
const MAX_DIM = 32000; // limite d'un canvas (px)
const MAX_AREA = 110e6; // au-delà, la capture est réduite pour tenir en mémoire
const MAX_CSS_HEIGHT = 60000; // hauteur de page maximale parcourue (flux infinis : on s'arrête là et on le signale)

class SnapError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/* ───────────── utilitaires ───────────── */

let keepTimer = null;
let keepCount = 0;
function keepAlive(on) {
  if (on) {
    keepCount++;
    if (!keepTimer) keepTimer = setInterval(() => chrome.runtime.getPlatformInfo().catch(() => {}), 20000);
  } else {
    keepCount = Math.max(0, keepCount - 1);
    if (!keepCount && keepTimer) {
      clearInterval(keepTimer);
      keepTimer = null;
    }
  }
}

const badge = (tabId, text, color) => {
  if (tabId == null) return;
  chrome.action.setBadgeText({ tabId, text }).catch(() => {});
  if (color) chrome.action.setBadgeBackgroundColor({ tabId, color }).catch(() => {});
};

function progress(tabId, mode, step, total, label) {
  chrome.runtime.sendMessage({ type: 'progress', mode, step, total, label }).catch(() => {});
  badge(tabId, total ? `${Math.min(99, Math.round((step / total) * 100))}%` : '…', '#7C3AED');
}

function explain(e, url) {
  const m = String((e && e.message) || e || '');
  if (e instanceof SnapError) return e;
  if (/file:/i.test(url || '') && /cannot access|permission|extension manifest/i.test(m))
    return new SnapError('file', "Pour capturer une page locale (file://), activez « Autoriser l'accès aux URL de fichier » dans les détails de l'extension.");
  if (/cannot access|extension manifest must request|cannot be scripted|chrome-extension|the extensions gallery/i.test(m))
    return new SnapError('restricted', 'Cette page est protégée par le navigateur. Utilisez « Onglet / fenêtre » pour la capturer.');
  if ((e && e.name === 'QuotaExceededError') || /QuotaExceeded|disk is full|not enough space/i.test(m))
    return new SnapError('storage', "Espace de stockage insuffisant : supprimez des captures dans l'historique, puis réessayez.");
  if (/no tab with id|tab was closed|no window/i.test(m)) return new SnapError('closed', "L'onglet a été fermé pendant la capture.");
  return new SnapError('error', `Capture impossible : ${m}`);
}

/* ───────────── dialogue avec le script de contenu ───────────── */

async function ensureContent(tab) {
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  } catch (e) {
    throw explain(e, tab.url);
  }
}

async function cmd(tabId, type, extra = {}) {
  let r;
  try {
    r = await chrome.tabs.sendMessage(tabId, { sp: 1, type, ...extra });
  } catch (e) {
    throw new SnapError('content', 'La page ne répond pas (rechargez-la puis réessayez).');
  }
  if (!r || r.ok === false) throw new SnapError('content', (r && r.error) || 'La page ne répond pas.');
  return r;
}

/* ───────────── prise de vue (limitée à 2 appels / s par Chrome) ───────────── */

const shotTimes = []; // début des deux derniers appels : le troisième part une seconde après le premier, pas plus tard
async function grab(windowId) {
  for (let i = 0; i < 6; i++) {
    const wait = shotTimes.length > 1 ? shotTimes[0] + SHOT_WINDOW - Date.now() : 0;
    if (wait > 0) await sleep(wait);
    shotTimes.push(Date.now());
    if (shotTimes.length > 2) shotTimes.shift();
    try {
      return await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    } catch (e) {
      if (/MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND|quota/i.test(String(e && e.message))) {
        await sleep(700);
        continue;
      }
      throw e;
    }
  }
  throw new SnapError('error', 'Le navigateur limite la fréquence des captures. Réessayez dans un instant.');
}

/** L'onglet cible doit rester l'onglet actif de sa fenêtre : captureVisibleTab photographie l'onglet actif, pas celui qu'on fait défiler. */
async function grabTab(tab) {
  let t;
  try {
    t = await chrome.tabs.get(tab.id);
  } catch {
    throw new SnapError('closed', "L'onglet a été fermé pendant la capture.");
  }
  if (!t.active) throw new SnapError('inactive', "Capture interrompue : l'onglet n'est plus au premier plan. Relancez-la sans changer d'onglet.");
  return grab(t.windowId);
}

const bitmapOf = async (dataUrl) => createImageBitmap(await (await fetch(dataUrl)).blob());

// Rapport pixels image / px CSS. innerWidth et innerHeight sont arrondis : à 125 % ou 150 % le rapport mesuré dérive de ~0,05 %,
// ce qui décalerait de quelques pixels le bas d'une page longue. Si le rapport mesuré est à moins de 0,3 % du devicePixelRatio, on prend ce dernier.
const ratio = (measured, dpr) => (dpr && Math.abs(measured - dpr) / dpr < 0.003 ? dpr : measured);

/* ───────────── enregistrement + éditeur ───────────── */

async function openEditor(id, tab, hash = '') {
  const url = chrome.runtime.getURL(`${EDITOR_URL}${id ? `?id=${encodeURIComponent(id)}` : ''}${hash}`);
  const opts = { url, active: true };
  if (tab && tab.windowId != null) {
    opts.windowId = tab.windowId;
    if (tab.index != null) opts.index = tab.index + 1;
    if (tab.id != null && tab.id >= 0) opts.openerTabId = tab.id;
  }
  return chrome.tabs.create(opts);
}

async function finish(blob, meta, tab, extra = {}) {
  const saved = await S.saveCapture(blob, meta, extra);
  await S.setPrefs({ lastMode: meta.mode });
  await openEditor(saved.id, tab, '&new=1'); // « new » : l'éditeur annonce la capture (ton de la marque : court, direct)
  return saved;
}

function pageMeta(info, tab) {
  const url = (info && info.url) || (tab && tab.url) || '';
  return { url, title: (info && info.title) || (tab && tab.title) || hostOf(url), host: hostOf(url) };
}

/* ───────────── mode 1 : page visible ───────────── */

async function captureVisible(tab, opts) {
  try {
    await ensureContent(tab);
  } catch (e) {
    // pas d'accès au contenu (visionneuse PDF, page de l'extension…) : la capture brute de l'onglet reste possible
    try {
      const dataUrl = await grabTab(tab);
      const bmp = await bitmapOf(dataUrl);
      const scale = tab.width ? bmp.width / tab.width : 1;
      const meta = { ...pageMeta(null, tab), mode: 'visible', width: bmp.width, height: bmp.height, scale };
      const thumb = await S.makeThumb(bmp);
      bmp.close();
      return finish(dataUrlToBlob(dataUrl), meta, tab, { thumb });
    } catch {
      throw e;
    }
  }
  let restoreClean = false;
  try {
    await cmd(tab.id, 'ready');
    if (opts.clean) {
      await cmd(tab.id, 'clean:apply');
      restoreClean = true;
      await sleep(140);
    }
    const m = await cmd(tab.id, 'metrics');
    const dataUrl = await grabTab(tab);
    if (restoreClean) {
      restoreClean = false;
      await cmd(tab.id, 'clean:restore').catch(() => {});
    }
    const bmp = await bitmapOf(dataUrl);
    const sx = ratio(bmp.width / m.innerW, m.dpr);
    const sy = ratio(bmp.height / m.innerH, m.dpr);
    const cw = Math.min(bmp.width, Math.round(m.clientW * sx));
    const ch = Math.min(bmp.height, Math.round(m.clientH * sy));
    let blob;
    let thumb;
    let w = bmp.width;
    let h = bmp.height;
    if (cw < bmp.width - 1 || ch < bmp.height - 1) {
      // on retire les barres de défilement : ce n'est pas du contenu de page
      const c = new OffscreenCanvas(cw, ch);
      c.getContext('2d').drawImage(bmp, 0, 0, cw, ch, 0, 0, cw, ch);
      blob = await c.convertToBlob({ type: 'image/png' });
      thumb = await S.makeThumb(c);
      w = cw;
      h = ch;
    } else {
      blob = dataUrlToBlob(dataUrl);
      thumb = await S.makeThumb(bmp);
    }
    bmp.close();
    return finish(blob, { ...pageMeta(m, tab), mode: 'visible', width: w, height: h, scale: sx }, tab, { thumb });
  } finally {
    if (restoreClean) cmd(tab.id, 'clean:restore').catch(() => {});
  }
}

/* ───────────── mode 2 : page complète (et éléments plus hauts que l'écran) ───────────── */

const fitScale = (w, h) => Math.min(1, MAX_DIM / w, MAX_DIM / h, Math.sqrt(MAX_AREA / (w * h)));

function sheet(w, h) {
  const canvas = new OffscreenCanvas(Math.max(1, w), Math.max(1, h));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

/**
 * Assemble une région en une seule image : on fait défiler la zone, on capture chaque écran,
 * on recolle les morceaux sur un canvas (réduit automatiquement s'il dépasse les limites du navigateur).
 * region.x : colonne de départ dans la zone visible (px CSS) ; region.y / region.h : lignes dans la zone défilante.
 * La progression suit la « couverture » (lignes déjà recopiées) et non un numéro d'image : robuste aux pages qui s'allongent.
 * Échap (ou « Arrêter » dans le popup) termine la capture : on garde ce qui est déjà recopié.
 */
async function stitch(tab, info, region, { mode, fullPage, hideAll }) {
  const tabId = tab.id;
  const viewH = info.viewH;
  const ry0 = region.y;
  let ry1 = Math.min(region.y + region.h, region.y + MAX_CSS_HEIGHT);
  let canvas = null;
  let ctx = null;
  let sx = 1;
  let sy = 1;
  let k = 1;
  let crop = null;
  let covered = ry0;
  let total = info.totalH;
  let stopped = false;
  let shots = null; // page si longue qu'elle est réduite : on garde les prises de vue, au cas où l'arrêt permettrait la pleine netteté
  const place = (bmp, A, i0, i1, scale, target) => {
    const srcY = crop.y + Math.round((i0 - A) * sy);
    const srcH = Math.min(bmp.height - srcY, Math.round((i1 - i0) * sy) + 1); // +1 : recouvrement anti-couture
    const dstY = Math.round((i0 - ry0) * sy * scale);
    target.ctx.drawImage(bmp, crop.x, srcY, crop.w, srcH, 0, dstY, target.canvas.width, Math.max(1, Math.round(srcH * scale)));
  };

  for (let i = 0; covered < ry1 && i < 500; i++) {
    const isFirst = !canvas; // tant que rien n'est photographié, on est sur le premier écran
    const isLast = covered + viewH >= ry1;
    const y = isLast ? Math.max(0, ry1 - viewH) : covered;
    progress(tabId, mode, i + 1, Math.max(i + 1, Math.ceil((ry1 - ry0) / viewH)), 'Capture…');
    const r = await cmd(tabId, 'full:scroll', { y, first: isFirst, last: isLast, hideAll: !!hideAll, settle: isFirst ? 140 : 90 });
    if (r.stop) {
      stopped = true;
      break;
    }
    total = r.totalH;
    const grown = Math.min(total, MAX_CSS_HEIGHT);
    if (fullPage && grown > ry1 + 4) {
      // la page s'est allongée pendant la capture (chargement différé) : on étend la zone à couvrir
      ry1 = grown;
      if (canvas) {
        const nk = Math.min(k, fitScale(crop.w, (ry1 - ry0) * sy)); // trop longue pour tenir telle quelle : on réduit, sans perdre le bas
        const bigger = sheet(Math.round(crop.w * nk), Math.round((ry1 - ry0) * sy * nk));
        bigger.ctx.drawImage(canvas, 0, 0, Math.round((canvas.width * nk) / k), Math.round((canvas.height * nk) / k));
        ({ canvas, ctx } = bigger);
        k = nk;
      }
      if (isLast) continue; // ce n'était pas la fin : on refait cet écran sans la barre du bas
    }
    const url = await grabTab(tab);
    const bmp = await bitmapOf(url);
    if (!canvas) {
      sx = ratio(bmp.width / info.innerW, info.dpr);
      sy = ratio(bmp.height / info.innerH, info.dpr);
      crop = {
        x: Math.round((info.viewX + region.x) * sx),
        y: Math.round(info.viewY * sy),
        w: Math.max(1, Math.round(region.w * sx)),
      };
      crop.w = Math.max(1, Math.min(crop.w, bmp.width - crop.x));
      const fullH = Math.max(1, Math.round((ry1 - ry0) * sy));
      k = fitScale(crop.w, fullH);
      ({ canvas, ctx } = sheet(Math.round(crop.w * k), Math.round(fullH * k)));
      if (k < 0.95) shots = [];
    }
    // lignes de la zone couvertes par cette image : [A, A + viewH)
    const A = r.y;
    const i0 = Math.max(A, ry0);
    const i1 = Math.min(A + viewH, ry1);
    if (i1 > i0) {
      place(bmp, A, i0, i1, k, { canvas, ctx });
      if (shots) {
        shots.push({ url, A, i0, i1 });
        if (fitScale(crop.w, (i1 - ry0) * sy) < k * 1.1) shots = null; // déjà trop long pour y gagner : on libère la mémoire
      }
    }
    bmp.close();
    const next = Math.max(covered, i1);
    if (next <= covered) break; // la page refuse de défiler : on s'arrête avec ce qui est couvert
    covered = next;
  }
  if (!canvas) throw stopped ? new SnapError('cancel', 'Capture annulée.') : new SnapError('error', 'Aucune image capturée.');
  if (covered < ry1) {
    // arrêt demandé, ou page plus courte que prévu : on coupe le bas resté blanc
    const h = (covered - ry0) * sy;
    const better = shots ? fitScale(crop.w, h) : k;
    if (better > k * 1.1) {
      const sharp = sheet(Math.round(crop.w * better), Math.round(h * better));
      for (const s of shots) {
        const bmp = await bitmapOf(s.url);
        place(bmp, s.A, s.i0, s.i1, better, sharp);
        bmp.close();
      }
      canvas = sharp.canvas;
      k = better;
    } else {
      const cut = sheet(canvas.width, Math.round(h * k));
      cut.ctx.drawImage(canvas, 0, 0);
      canvas = cut.canvas;
    }
  }
  return { canvas, scale: sx * k, downscaled: k < 0.999, stopped, truncated: !stopped && total > MAX_CSS_HEIGHT };
}

async function captureFull(tab, opts) {
  await ensureContent(tab);
  const tabId = tab.id;
  keepAlive(true);
  try {
    progress(tabId, 'full', 0, 0, 'Préparation…');
    await cmd(tabId, 'full:prepare', { clean: opts.clean });
    const info = await cmd(tabId, 'full:preload', { maxH: MAX_CSS_HEIGHT });
    if (info.stop) throw new SnapError('cancel', 'Capture annulée.');
    const region = { x: 0, y: 0, w: info.viewW, h: Math.min(info.totalH, MAX_CSS_HEIGHT) };
    const out = await stitch(tab, info, region, { mode: 'full', fullPage: true });
    progress(tabId, 'full', 0, 0, 'Assemblage…');
    const blob = await out.canvas.convertToBlob({ type: 'image/png' });
    const thumb = await S.makeThumb(out.canvas);
    const meta = {
      ...pageMeta(info, tab),
      mode: 'full',
      width: out.canvas.width,
      height: out.canvas.height,
      scale: out.scale,
      downscaled: out.downscaled,
      truncated: out.truncated,
      stopped: out.stopped,
      scroller: info.scroller,
    };
    return await finish(blob, meta, tab, { thumb });
  } finally {
    await cmd(tabId, 'full:restore').catch(() => {});
    badge(tabId, '');
    keepAlive(false);
  }
}

/* ───────────── mode 3 : sélection libre ───────────── */

async function startSelection(tab, opts) {
  await ensureContent(tab);
  await cmd(tab.id, 'ready');
  if (opts.clean) {
    await cmd(tab.id, 'clean:apply');
    await sleep(160);
  }
  const m = await cmd(tab.id, 'metrics');
  const shot = await grabTab(tab);
  await cmd(tab.id, 'selection:start', { shot, innerW: m.innerW, innerH: m.innerH, clientW: m.clientW, url: m.url, title: m.title });
  return { started: true };
}

async function onSelectionDone(msg, sender) {
  const tab = sender.tab;
  const blob = dataUrlToBlob(msg.dataUrl);
  const meta = { ...pageMeta(msg.page, tab), mode: 'selection', width: msg.width, height: msg.height, scale: msg.scale };
  await finish(blob, meta, tab);
}

/* ───────────── mode 4 : élément au survol ───────────── */

async function startElement(tab, opts) {
  await ensureContent(tab);
  await cmd(tab.id, 'element:start', { clean: !!opts.clean });
  return { started: true };
}

async function onElementPicked(msg, sender) {
  const tab = sender.tab;
  const tabId = tab.id;
  const m = msg.m;
  const r = msg.rect;
  keepAlive(true);
  try {
    if (r.w < 2 || r.h < 2) throw new SnapError('error', 'Élément trop petit pour être capturé.');
    const fits = r.y >= -1 && r.y + r.h <= m.clientH + 1 && r.x >= -1 && r.x + r.w <= m.clientW + 1;
    let canvas;
    let scale;
    if (fits) {
      const url = await grabTab(tab);
      const bmp = await bitmapOf(url);
      const sx = ratio(bmp.width / m.innerW, m.dpr);
      const sy = ratio(bmp.height / m.innerH, m.dpr);
      const x = Math.max(0, Math.round(r.x * sx));
      const y = Math.max(0, Math.round(r.y * sy));
      const w = Math.max(1, Math.min(bmp.width - x, Math.round(r.w * sx)));
      const h = Math.max(1, Math.min(bmp.height - y, Math.round(r.h * sy)));
      canvas = new OffscreenCanvas(w, h);
      canvas.getContext('2d').drawImage(bmp, x, y, w, h, 0, 0, w, h);
      bmp.close();
      scale = sx;
      await cmd(tabId, 'clean:restore').catch(() => {});
    } else {
      // élément plus grand que l'écran : on le parcourt par segments comme une page complète
      const info = await cmd(tabId, 'full:prepare', { clean: false, region: true });
      const p = (await cmd(tabId, 'full:classify')).picked || { x: r.x, y: r.y + m.scrollY, w: r.w, h: r.h };
      const x = Math.max(0, p.x);
      const w = Math.min(info.viewW - x, p.w - Math.max(0, -p.x));
      const region = { x, y: Math.max(0, p.y), w, h: p.h };
      const out = await stitch(tab, info, region, { mode: 'element', fullPage: false, hideAll: true });
      canvas = out.canvas;
      scale = out.scale;
      await cmd(tabId, 'full:restore').catch(() => {});
    }
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const thumb = await S.makeThumb(canvas);
    const meta = { ...pageMeta(m, tab), mode: 'element', width: canvas.width, height: canvas.height, scale, element: msg.label };
    await finish(blob, meta, tab, { thumb });
  } catch (e) {
    await cmd(tabId, 'full:restore').catch(() => {});
    await cmd(tabId, 'clean:restore').catch(() => {});
    reportError(tab, explain(e, tab.url));
  } finally {
    badge(tabId, '');
    keepAlive(false);
  }
}

/* ───────────── orchestration ───────────── */

const running = new Set();

async function startCapture(mode, tab, opts = {}) {
  if (mode === 'display') {
    await openEditor(null, tab, '?source=display');
    return { started: true };
  }
  if (!tab || tab.id == null) throw new SnapError('error', 'Aucun onglet actif.');
  if (tab.url && isRestrictedUrl(tab.url)) throw new SnapError('restricted', 'Cette page est protégée par le navigateur. Utilisez « Onglet / fenêtre » pour la capturer.');
  if (running.has(tab.id)) throw new SnapError('busy', 'Une capture est déjà en cours sur cet onglet.');
  const prefs = await S.getPrefs();
  const o = { clean: opts.clean != null ? !!opts.clean : prefs.clean };
  running.add(tab.id);
  try {
    keepAlive(true);
    switch (mode) {
      case 'visible':
        return { saved: (await captureVisible(tab, o)).id };
      case 'full':
        return { saved: (await captureFull(tab, o)).id };
      case 'selection':
        return await startSelection(tab, o);
      case 'element':
        return await startElement(tab, o);
      default:
        throw new SnapError('error', `Mode inconnu : ${mode}`);
    }
  } catch (e) {
    throw explain(e, tab.url);
  } finally {
    running.delete(tab.id);
    keepAlive(false);
  }
}

function reportError(tab, err) {
  const code = err && err.code;
  console.warn('[SnapPage]', code, err && err.message);
  if (code === 'busy') return; // une capture tourne déjà : un message dans la page finirait dans l'image
  if (code === 'restricted' || code === 'file') {
    // page protégée ou fichier local non autorisé : on propose directement la capture « Onglet / fenêtre » dans l'éditeur
    openEditor(null, tab, `?source=display&why=${code}`).catch(() => {});
    return;
  }
  if (tab && tab.id != null) {
    const text = (err && err.message) || 'Capture impossible.';
    chrome.tabs.sendMessage(tab.id, { sp: 1, type: 'toast', text, kind: code === 'cancel' ? '' : 'err', ms: code === 'cancel' ? 2500 : 7000 }).catch(() => {});
    if (code === 'cancel') return;
    badge(tab.id, '!', '#DC2626');
    chrome.action.setTitle({ tabId: tab.id, title: `SnapPage — ${err && err.message ? err.message : 'erreur'}` }).catch(() => {});
    setTimeout(() => {
      badge(tab.id, '');
      chrome.action.setTitle({ tabId: tab.id, title: 'SnapPage — Capture tout. En un clic.' }).catch(() => {});
    }, 6000);
  }
}

async function activeTab() {
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return t || null;
}

/* ───────────── raccourcis clavier ───────────── */

chrome.commands.onCommand.addListener(async (command, tabArg) => {
  const tab = tabArg || (await activeTab());
  try {
    switch (command) {
      case 'capture-selection':
        return await startCapture('selection', tab);
      case 'capture-full':
        return await startCapture('full', tab);
      case 'capture-visible':
        return await startCapture('visible', tab);
      case 'open-editor':
        return await openEditor(await S.getLastId(), tab);
      case 'open-history':
        return await openEditor(null, tab, '#history');
    }
  } catch (e) {
    reportError(tab, explain(e, tab && tab.url));
  }
});

/* ───────────── messages ───────────── */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return false;
  // messages venant du script de contenu (sans réponse attendue)
  if (msg.sp === 1) {
    if (msg.type === 'selection:done') onSelectionDone(msg, sender).catch((e) => reportError(sender.tab, explain(e)));
    else if (msg.type === 'element:picked') onElementPicked(msg, sender);
    return false;
  }
  if (msg.type === 'stop') {
    chrome.tabs.sendMessage(msg.tabId, { sp: 1, type: 'full:stop' }).catch(() => {});
    return false;
  }
  if (msg.type === 'capture') {
    (async () => {
      const tab = msg.tabId != null ? await chrome.tabs.get(msg.tabId) : await activeTab();
      try {
        const res = await startCapture(msg.mode, tab, { clean: msg.clean });
        sendResponse({ ok: true, ...res });
      } catch (e) {
        const err = explain(e, tab && tab.url);
        if (msg.silent !== true && err.code === 'restricted' && msg.mode !== 'display') {
          /* le popup affiche le message ; pas d'ouverture automatique */
        }
        sendResponse({ ok: false, code: err.code, error: err.message });
      }
    })().catch((e) => sendResponse({ ok: false, code: 'error', error: String((e && e.message) || e) }));
    return true;
  }
  return false;
});

/* ───────────── cycle de vie ───────────── */

chrome.runtime.onInstalled.addListener(async (details) => {
  const prefs = await S.getPrefs();
  await chrome.storage.local.set({ prefs });
  S.gc();
  if (details.reason === 'install') {
    // première installation : le popup explique tout ; on ne force rien à l'écran
  }
});
chrome.runtime.onStartup.addListener(() => S.gc());
