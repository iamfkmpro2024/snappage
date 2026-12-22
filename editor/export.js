// SnapPage — export : PNG, JPG, PDF, presse-papiers, téléchargement direct.
import * as Sc from './scene.js';
import { buildPdf, pageSize } from '../shared/pdf.js';
import { fileNameFor } from '../shared/util.js';

/**
 * Rend l'image finale (recadrage + annotations) dans le format demandé.
 * bmp : ImageBitmap d'origine ; state : { crop, objects } ; unit : px image par px CSS.
 * a4 : { foot } pour un PDF découpé en pages A4 ; sinon une seule page, à la taille de la capture.
 */
export async function renderBlob(bmp, state, unit, fmt, quality = 0.92, a4 = null) {
  const canvas = Sc.renderCanvas(bmp, state, unit, { bg: fmt === 'png' ? null : '#ffffff' });
  const w = canvas.width;
  const h = canvas.height;
  if (fmt === 'png') return { blob: await canvas.convertToBlob({ type: 'image/png' }), ext: 'png', w, h };
  if (fmt === 'jpg') return { blob: await canvas.convertToBlob({ type: 'image/jpeg', quality }), ext: 'jpg', w, h };
  if (a4) {
    const pages = await a4Pages(canvas, unit || 1, Math.max(0.9, quality), a4.foot || '');
    return { blob: buildPdf(pages, { title: 'Capture SnapPage' }), ext: 'pdf', w, h, pages: pages.length };
  }
  // PDF : une page à la taille de la capture, image JPEG haute qualité
  const jpg = await canvas.convertToBlob({ type: 'image/jpeg', quality: Math.max(0.9, quality) });
  const jpeg = new Uint8Array(await jpg.arrayBuffer());
  const { ptW, ptH } = pageSize(w, h, unit || 1);
  const blob = buildPdf([{ jpeg, w, h, ptW, ptH }], { title: 'Capture SnapPage' });
  return { blob, ext: 'pdf', w, h, pages: 1 };
}

/* ───────────── PDF en pages A4 ───────────── */

const A4 = { short: 595.28, long: 841.89, side: 28, top: 28, bottom: 34 }; // points

/**
 * Découpe la capture en pages A4. Une image large tient sur une page en paysage ; une petite image n'est jamais agrandie ;
 * une page longue est coupée dans un espace vide, jamais au milieu d'une ligne de texte quand on peut l'éviter.
 */
async function a4Pages(canvas, unit, quality, foot) {
  const { width: w, height: h } = canvas;
  const boxOf = (pw, ph) => ({ w: pw - 2 * A4.side, h: ph - A4.top - A4.bottom });
  const wide = boxOf(A4.long, A4.short);
  const landscape = w > h && h / w <= wide.h / wide.w;
  const [ptW, ptH] = landscape ? [A4.long, A4.short] : [A4.short, A4.long];
  const room = boxOf(ptW, ptH);
  const s = Math.min(room.w / w, 0.75 / unit); // points par px : 1 px CSS = 0,75 pt, réduit si la page est trop large
  const cuts = pageCuts(canvas, Math.floor(room.h / s), unit);
  const pages = [];
  for (let i = 1; i < cuts.length; i++) {
    const ph = cuts[i] - cuts[i - 1];
    const part = new OffscreenCanvas(w, ph);
    part.getContext('2d').drawImage(canvas, 0, cuts[i - 1], w, ph, 0, 0, w, ph);
    const jpeg = new Uint8Array(await (await part.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer());
    pages.push({ jpeg, w, h: ph, ptW, ptH, side: A4.side, box: { x: (ptW - w * s) / 2, y: ptH - A4.top - ph * s, w: w * s, h: ph * s }, foot: [foot, `${i} / ${cuts.length - 1}`] });
  }
  return pages;
}

/** Hauteurs de coupe, en px : [0, …, hauteur]. */
export function pageCuts(canvas, pageH, unit = 1) {
  const cuts = [0];
  let ctx = null;
  let y = 0;
  while (canvas.height - y > pageH) {
    ctx = ctx || canvas.getContext('2d');
    y = quietRow(ctx, canvas.width, y + Math.round(pageH * 0.84), y + pageH, unit);
    cuts.push(y);
  }
  cuts.push(canvas.height);
  return cuts;
}

/** Milieu de l'espace vide le plus bas entre y0 et y1 : là où la ligne de pixels change le moins de couleur. */
function quietRow(ctx, w, y0, y1, unit) {
  const h = y1 - y0;
  const d = ctx.getImageData(0, y0, w, h).data;
  const step = Math.max(1, Math.floor(w / 700));
  const noise = new Uint16Array(h);
  let min = 65535;
  for (let y = 0; y < h; y++) {
    let n = 0;
    let prev = -1;
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      const l = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10;
      if (prev >= 0 && Math.abs(l - prev) > 12) n++;
      prev = l;
    }
    noise[y] = n;
    if (n < min) min = n;
  }
  const need = Math.max(2, Math.round(4 * unit));
  let run = 0;
  for (let y = h - 1; y >= 0; y--) {
    run = noise[y] <= min + 1 ? run + 1 : 0;
    if (run >= need) return y0 + y + Math.floor(run / 2);
  }
  return y0 + noise.lastIndexOf(min) + 1; // aucun vrai blanc : la ligne la moins chargée
}

/** Téléchargement direct dans « Téléchargements/SnapPage ». */
export async function downloadBlob(blob, meta, ext) {
  const url = URL.createObjectURL(blob);
  try {
    await chrome.downloads.download({ url, filename: fileNameFor(meta, ext), saveAs: false, conflictAction: 'uniquify' });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 180000);
  }
}

export async function copyImage(blob) {
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}
