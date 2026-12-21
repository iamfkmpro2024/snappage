// SnapPage — export : PNG, JPG, PDF, presse-papiers, téléchargement direct.
import * as Sc from './scene.js';
import { buildPdf, pageSize } from '../shared/pdf.js';
import { fileNameFor } from '../shared/util.js';

/**
 * Rend l'image finale (recadrage + annotations) dans le format demandé.
 * bmp : ImageBitmap d'origine ; state : { crop, objects } ; unit : px image par px CSS.
 */
export async function renderBlob(bmp, state, unit, fmt, quality = 0.92) {
  const canvas = Sc.renderCanvas(bmp, state, unit, { bg: fmt === 'png' ? null : '#ffffff' });
  const w = canvas.width;
  const h = canvas.height;
  if (fmt === 'png') return { blob: await canvas.convertToBlob({ type: 'image/png' }), ext: 'png', w, h };
  if (fmt === 'jpg') return { blob: await canvas.convertToBlob({ type: 'image/jpeg', quality }), ext: 'jpg', w, h };
  // PDF : une page à la taille de la capture, image JPEG haute qualité
  const jpg = await canvas.convertToBlob({ type: 'image/jpeg', quality: Math.max(0.9, quality) });
  const jpeg = new Uint8Array(await jpg.arrayBuffer());
  const { ptW, ptH } = pageSize(w, h, unit || 1);
  const blob = buildPdf([{ jpeg, w, h, ptW, ptH }], { title: 'Capture SnapPage' });
  return { blob, ext: 'pdf', w, h };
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
