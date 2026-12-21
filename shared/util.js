// SnapPage — utilitaires partagés (service worker, popup, éditeur)

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/** Hôte lisible d'une URL ("www." retiré). */
export function hostOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') return 'fichier local';
    return u.hostname.replace(/^www\./, '') || u.protocol.replace(':', '');
  } catch {
    return '';
  }
}

const pad = (n) => String(n).padStart(2, '0');

/** 2026-12-11_14-30-12 */
export function stamp(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

export function safeName(s, max = 40) {
  return (
    String(s || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, max) || 'page'
  );
}

/** Nom de fichier proposé : SnapPage/SnapPage_site_2026-12-11_14-30-12.png */
export function fileNameFor(meta, ext) {
  const site = safeName(meta && (meta.host || hostOf(meta.url)) || 'capture', 30);
  return `SnapPage/SnapPage_${site}_${stamp(meta && meta.createdAt || Date.now())}.${ext}`;
}

export function humanSize(bytes) {
  if (!Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} Ko`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0)} Mo`;
  return `${(bytes / 1073741824).toFixed(2)} Go`;
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

export function dayStart(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Libellé de groupe pour l'historique : Aujourd'hui, Hier, lundi 7 décembre… */
export function dayLabel(ts, now = Date.now()) {
  const diff = Math.round((dayStart(now) - dayStart(ts)) / 86400000);
  if (diff === 0) return "Aujourd'hui";
  if (diff === 1) return 'Hier';
  const d = new Date(ts);
  const base = `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === new Date(now).getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

export function timeLabel(ts) {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function dateLabel(ts) {
  const d = new Date(ts);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** URL protégées : le navigateur interdit toute injection / capture directe. */
export function isRestrictedUrl(url) {
  if (!url) return true;
  if (/^(chrome|edge|about|devtools|view-source|chrome-extension|edge-extension|chrome-search|chrome-untrusted|brave|vivaldi|opera|moz-extension):/i.test(url)) return true;
  if (/^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com|microsoftedge\.microsoft\.com\/addons)/i.test(url)) return true;
  return false;
}

export function dataUrlToBlob(dataUrl) {
  const i = dataUrl.indexOf(',');
  const meta = dataUrl.slice(5, i);
  const mime = meta.split(';')[0] || 'application/octet-stream';
  const bin = atob(dataUrl.slice(i + 1));
  const bytes = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
  return new Blob([bytes], { type: mime });
}

/** Libellés des modes de capture (éditeur, historique). */
export const MODE_LABELS = { visible: 'Page visible', full: 'Page complète', selection: 'Sélection', element: 'Élément', display: 'Onglet / fenêtre', import: 'Image importée' };
