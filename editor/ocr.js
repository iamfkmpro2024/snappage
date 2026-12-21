// SnapPage — reconnaissance de texte (OCR) 100 % locale : Tesseract.js + modèles français/anglais embarqués dans l'extension.
// Aucune image ni aucun texte ne quitte l'appareil (aucun CDN : tout est dans lib/ocr).
const base = chrome.runtime.getURL('lib/ocr/');
// module wasm minimal utilisant SIMD : sert à choisir le cœur le plus rapide supporté par le processeur
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
const SLICE = 3200; // hauteur max (px) d'une tranche : évite de saturer la mémoire sur une page complète

let workerPromise = null;
let onProgress = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Chargement du module de reconnaissance impossible'));
    document.head.append(s);
  });
}

function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      if (!window.Tesseract) await loadScript(base + 'tesseract.min.js');
      const core = WebAssembly.validate(SIMD_PROBE) ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js';
      return window.Tesseract.createWorker(['fra', 'eng'], 1, {
        workerPath: base + 'worker.min.js',
        corePath: base + 'core/' + core,
        langPath: base + 'lang',
        workerBlobURL: false,
        gzip: true,
        cacheMethod: 'none',
        logger: (m) => onProgress && onProgress(m),
      });
    })();
    workerPromise.catch(() => {
      workerPromise = null;
    });
  }
  return workerPromise;
}

/** Retourne le texte lu dans l'image (Blob). progress({status, progress 0..1}) est facultatif. */
export async function recognize(blob, progress) {
  onProgress = progress || null;
  const worker = await getWorker();
  const bmp = await createImageBitmap(blob);
  try {
    if (bmp.height <= SLICE * 1.25) return clean((await worker.recognize(blob)).data.text);
    const parts = [];
    for (let y = 0; y < bmp.height; y += SLICE) {
      const h = Math.min(SLICE, bmp.height - y);
      const c = new OffscreenCanvas(bmp.width, h);
      c.getContext('2d').drawImage(bmp, 0, y, bmp.width, h, 0, 0, bmp.width, h);
      const slice = await c.convertToBlob({ type: 'image/png' });
      parts.push((await worker.recognize(slice)).data.text);
    }
    return clean(parts.join('\n'));
  } finally {
    bmp.close();
  }
}

const clean = (t) => String(t || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

export async function dispose() {
  if (!workerPromise) return;
  const w = await workerPromise.catch(() => null);
  workerPromise = null;
  if (w) await w.terminate();
}
