// SnapPage — stockage 100 % local.
//  • chrome.storage.local : préférences, dossiers, index de l'historique (une clé « cap:<id> » par capture)
//  • IndexedDB (extension)  : les images elles-mêmes (original, miniature, état d'édition), car
//    chrome.storage.local est plafonné à 10 Mo — une seule page complète HD peut le dépasser.
// Rien ne quitte l'appareil.

import { uid } from './util.js';

export const DEFAULT_PREFS = {
  format: 'png', // dernier format d'export mémorisé (png | jpg | pdf)
  jpgQuality: 0.92,
  pdfA4: false, // PDF découpé en pages A4 (sinon une seule page, à la taille de la capture)
  clean: false, // « capture propre » : masque popups, bandeaux cookies et pubs
  lastMode: 'selection',
  historyMax: 300, // captures conservées hors dossiers
  editor: { tool: 'arrow', color: '#EF4444', width: 4, textSize: 28 },
};

/* ───────────── préférences ───────────── */

export async function getPrefs() {
  const { prefs } = await chrome.storage.local.get('prefs');
  return { ...DEFAULT_PREFS, ...(prefs || {}), editor: { ...DEFAULT_PREFS.editor, ...((prefs && prefs.editor) || {}) } };
}

export async function setPrefs(patch) {
  const cur = await getPrefs();
  const next = { ...cur, ...patch };
  if (patch.editor) next.editor = { ...cur.editor, ...patch.editor };
  await chrome.storage.local.set({ prefs: next });
  return next;
}

/* ───────────── IndexedDB ───────────── */

const DB_NAME = 'snappage';
let dbPromise = null;

function openDB() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const rq = indexedDB.open(DB_NAME, 1);
      rq.onupgradeneeded = () => {
        const db = rq.result;
        if (!db.objectStoreNames.contains('images')) db.createObjectStore('images', { keyPath: 'id' });
      };
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => {
        dbPromise = null;
        reject(rq.error);
      };
    });
  }
  return dbPromise;
}

async function tx(mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction('images', mode);
    let out;
    try {
      out = fn(t.objectStore('images'));
    } catch (e) {
      reject(e);
      return;
    }
    t.oncomplete = () => resolve(out && typeof out === 'object' && 'result' in out ? out.result : out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Transaction IndexedDB annulée'));
  });
}

/* ───────────── miniatures ───────────── */

/** Miniature 480×300 (haut de la capture conservé pour les pages longues). Source : ImageBitmap ou canvas. */
export async function makeThumb(source) {
  const TW = 480;
  const TH = 300;
  const w = source.width;
  const h = source.height;
  const c = new OffscreenCanvas(TW, TH);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(0, 0, TW, TH);
  let s = Math.max(TW / w, TH / h);
  if (w * s > TW * 1.6) s = Math.min(TW / w, TH / h); // trop large : on montre tout
  const dw = w * s;
  const dh = h * s;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, (TW - dw) / 2, dh >= TH ? 0 : (TH - dh) / 2, dw, dh);
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
}

export async function makeThumbFromBlob(blob) {
  const bmp = await createImageBitmap(blob);
  try {
    return await makeThumb(bmp);
  } finally {
    bmp.close && bmp.close();
  }
}

/* ───────────── captures ───────────── */

const CAP = 'cap:';

/** Enregistre une capture. meta : { url, title, host, mode, width, height, scale, ... } */
export async function saveCapture(blob, meta, { thumb } = {}) {
  const id = uid();
  const th = thumb || (await makeThumbFromBlob(blob));
  await tx('readwrite', (s) => s.put({ id, original: blob, thumb: th, state: null }));
  const m = {
    ...meta,
    id,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    bytes: blob.size,
    edited: false,
    folderId: null,
  };
  await chrome.storage.local.set({ [CAP + id]: m, lastCaptureId: id });
  await trimHistory();
  return m;
}

export async function listCaptures() {
  const all = await chrome.storage.local.get(null);
  return Object.keys(all)
    .filter((k) => k.startsWith(CAP))
    .map((k) => all[k])
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function getMeta(id) {
  const k = CAP + id;
  const r = await chrome.storage.local.get(k);
  return r[k] || null;
}

export async function updateMeta(id, patch) {
  const m = await getMeta(id);
  if (!m) return null;
  const next = { ...m, ...patch };
  await chrome.storage.local.set({ [CAP + id]: next });
  return next;
}

export async function getImages(id) {
  return tx('readonly', (s) => s.get(id));
}

/** Sauvegarde l'état d'édition (annotations + recadrage) et, si fournie, la miniature du rendu édité. */
export async function saveState(id, state, thumb) {
  const rec = await getImages(id);
  if (!rec) return false;
  rec.state = state;
  if (thumb) rec.thumb = thumb;
  await tx('readwrite', (s) => s.put(rec));
  const hasWork = !!(state && ((state.objects && state.objects.length) || state.cropped));
  await updateMeta(id, { edited: hasWork, updatedAt: Date.now() });
  return true;
}

export async function getLastId() {
  const { lastCaptureId } = await chrome.storage.local.get('lastCaptureId');
  if (lastCaptureId && (await getMeta(lastCaptureId))) return lastCaptureId;
  const list = await listCaptures();
  return list.length ? list[0].id : null;
}

export async function setLastId(id) {
  await chrome.storage.local.set({ lastCaptureId: id });
}

export async function deleteCaptures(ids) {
  const list = Array.isArray(ids) ? ids : [ids];
  if (!list.length) return;
  await tx('readwrite', (s) => {
    list.forEach((id) => s.delete(id));
  });
  await chrome.storage.local.remove(list.map((id) => CAP + id));
}

/** Annule une suppression : on remet l'enregistrement exact (meta + images). */
export async function restoreCaptures(items) {
  await tx('readwrite', (s) => {
    items.forEach((it) => it.record && s.put(it.record));
  });
  const obj = {};
  items.forEach((it) => (obj[CAP + it.meta.id] = it.meta));
  await chrome.storage.local.set(obj);
}

export async function clearAll() {
  const list = await listCaptures();
  await tx('readwrite', (s) => s.clear());
  await chrome.storage.local.remove(list.map((m) => CAP + m.id).concat(['lastCaptureId']));
}

/** Historique plafonné : on supprime les plus anciennes captures qui ne sont rangées dans aucun dossier. */
export async function trimHistory() {
  const { historyMax } = await getPrefs();
  const list = await listCaptures();
  const loose = list.filter((m) => !m.folderId);
  if (loose.length <= historyMax) return 0;
  const drop = loose.slice(historyMax).map((m) => m.id);
  await deleteCaptures(drop);
  return drop.length;
}

/** Nettoyage : images sans entrée d'historique (suite à un arrêt brutal du service worker). */
export async function gc() {
  try {
    const metas = new Set((await listCaptures()).map((m) => m.id));
    const keys = await tx('readonly', (s) => s.getAllKeys());
    const orphans = keys.filter((k) => !metas.has(k));
    if (orphans.length) await tx('readwrite', (s) => orphans.forEach((k) => s.delete(k)));
    return orphans.length;
  } catch {
    return 0;
  }
}

/* ───────────── dossiers ───────────── */

export async function getFolders() {
  const { folders } = await chrome.storage.local.get('folders');
  return Array.isArray(folders) ? folders : [];
}

async function putFolders(list) {
  await chrome.storage.local.set({ folders: list });
  return list;
}

export async function createFolder(name) {
  const list = await getFolders();
  const f = { id: uid(), name: String(name || 'Nouveau dossier').trim().slice(0, 40) || 'Nouveau dossier', createdAt: Date.now() };
  list.push(f);
  await putFolders(list);
  return f;
}

export async function renameFolder(id, name) {
  const list = await getFolders();
  const f = list.find((x) => x.id === id);
  if (f) f.name = String(name || f.name).trim().slice(0, 40) || f.name;
  await putFolders(list);
  return f;
}

/** Supprime un dossier ; ses captures retournent dans « Sans dossier » (elles ne sont pas supprimées). */
export async function deleteFolder(id) {
  const list = (await getFolders()).filter((f) => f.id !== id);
  await putFolders(list);
  const caps = (await listCaptures()).filter((m) => m.folderId === id);
  if (caps.length) {
    const obj = {};
    caps.forEach((m) => (obj[CAP + m.id] = { ...m, folderId: null }));
    await chrome.storage.local.set(obj);
  }
}

export async function moveToFolder(ids, folderId) {
  const list = Array.isArray(ids) ? ids : [ids];
  const obj = {};
  for (const id of list) {
    const m = await getMeta(id);
    if (m) obj[CAP + id] = { ...m, folderId: folderId || null };
  }
  await chrome.storage.local.set(obj);
}

export async function storageEstimate() {
  try {
    const e = await navigator.storage.estimate();
    return { usage: e.usage || 0, quota: e.quota || 0 };
  } catch {
    return { usage: 0, quota: 0 };
  }
}
