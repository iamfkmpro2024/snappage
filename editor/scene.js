// SnapPage — modèle de scène de l'éditeur : objets d'annotation, dessin, hit-test, poignées.
// Toutes les coordonnées sont en pixels de l'image d'origine ; épaisseurs et tailles de texte sont exprimées
// en « px CSS » puis multipliées par `unit` (pixels image par pixel CSS de la capture) : un trait de 4 reste un trait de 4
// que la capture ait été faite sur un écran 1x ou 2x.

export const FONT = '"Inter","Segoe UI",system-ui,-apple-system,sans-serif';

export function newState(w, h) {
  return { v: 1, crop: { x: 0, y: 0, w, h }, cropped: false, objects: [], seq: 1 };
}
export const clone = (s) => JSON.parse(JSON.stringify(s));

export const isRectLike = (o) => o.type === 'rect' || o.type === 'highlight' || o.type === 'blur';

/* ───────────── couleurs ───────────── */

export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = m ? parseInt(m[1], 16) : 0xef4444;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const withAlpha = (hex, a) => {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
};
export function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/* ───────────── texte ───────────── */

let mctx = null;
function measureCtx() {
  if (!mctx) mctx = new OffscreenCanvas(1, 1).getContext('2d');
  return mctx;
}

export function textLayout(o, unit) {
  const ctx = measureCtx();
  const size = o.size * unit;
  ctx.font = `700 ${size}px ${FONT}`;
  const lines = String(o.text || '').split('\n');
  const lh = size * 1.25;
  const pad = o.bg ? size * 0.38 : 0;
  let w = 0;
  lines.forEach((l) => (w = Math.max(w, ctx.measureText(l || ' ').width)));
  return { lines, lh, size, pad, w: Math.max(size * 0.6, w) + pad * 2, h: lines.length * lh + pad * 2 };
}

/* ───────────── dessin ───────────── */

function drawArrow(ctx, o, unit) {
  const w = Math.max(1, o.width * unit);
  const dx = o.x2 - o.x1;
  const dy = o.y2 - o.y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const ang = Math.atan2(dy, dx);
  const head = Math.min(len * 0.7, Math.max(16 * unit, w * 4.4));
  ctx.save();
  ctx.strokeStyle = o.color;
  ctx.fillStyle = o.color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const bx = o.x2 - Math.cos(ang) * head * 0.72;
  const by = o.y2 - Math.sin(ang) * head * 0.72;
  ctx.beginPath();
  ctx.moveTo(o.x1, o.y1);
  ctx.lineTo(bx, by);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(o.x2, o.y2);
  ctx.lineTo(o.x2 - head * Math.cos(ang - 0.42), o.y2 - head * Math.sin(ang - 0.42));
  ctx.lineTo(o.x2 - head * Math.cos(ang + 0.42), o.y2 - head * Math.sin(ang + 0.42));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawRect(ctx, o, unit) {
  const w = Math.max(1, o.width * unit);
  ctx.save();
  ctx.lineWidth = w;
  ctx.strokeStyle = o.color;
  ctx.lineJoin = 'round';
  const r = Math.min(4 * unit, o.w / 2, o.h / 2);
  ctx.beginPath();
  ctx.roundRect(o.x, o.y, o.w, o.h, r);
  if (o.fill) {
    ctx.fillStyle = withAlpha(o.color, 0.16);
    ctx.fill();
  }
  ctx.stroke();
  ctx.restore();
}

function drawText(ctx, o, unit) {
  if (!o.text) return;
  const L = textLayout(o, unit);
  ctx.save();
  ctx.font = `700 ${L.size}px ${FONT}`;
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';
  if (o.bg) {
    ctx.fillStyle = o.color;
    ctx.beginPath();
    ctx.roundRect(o.x, o.y, L.w, L.h, L.size * 0.3);
    ctx.fill();
    ctx.fillStyle = luminance(o.color) > 0.62 ? '#0F172A' : '#FFFFFF';
  } else {
    ctx.fillStyle = o.color;
  }
  L.lines.forEach((ln, i) => {
    const tx = o.x + L.pad;
    const ty = o.y + L.pad + i * L.lh + (L.lh - L.size) / 2 - L.size * 0.04;
    if (!o.bg) {
      ctx.lineWidth = Math.max(2, L.size * 0.2);
      ctx.strokeStyle = luminance(o.color) > 0.6 ? 'rgba(15,23,42,.88)' : 'rgba(255,255,255,.92)';
      ctx.strokeText(ln, tx, ty);
    }
    ctx.fillText(ln, tx, ty);
  });
  ctx.restore();
}

function drawHighlight(ctx, o) {
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.62;
  ctx.fillStyle = o.color;
  ctx.fillRect(o.x, o.y, o.w, o.h);
  ctx.restore();
}

let blurTmp = null;
function drawBlur(ctx, base, o, unit, bw, bh) {
  const x = Math.max(0, Math.round(o.x));
  const y = Math.max(0, Math.round(o.y));
  const w = Math.min(bw - x, Math.round(o.x + o.w) - x);
  const h = Math.min(bh - y, Math.round(o.y + o.h) - y);
  if (w < 2 || h < 2) return;
  const cell = Math.max(3, (o.strength || 10) * unit);
  const sw = Math.max(1, Math.ceil(w / cell));
  const sh = Math.max(1, Math.ceil(h / cell));
  if (!blurTmp) blurTmp = new OffscreenCanvas(sw, sh);
  blurTmp.width = sw;
  blurTmp.height = sh;
  const t = blurTmp.getContext('2d');
  t.imageSmoothingEnabled = true;
  t.imageSmoothingQuality = 'high';
  t.drawImage(base, x, y, w, h, 0, 0, sw, sh); // moyenne des pixels par cellule : irréversible
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'low';
  ctx.drawImage(blurTmp, 0, 0, sw, sh, x, y, w, h);
  ctx.restore();
}

export function drawObject(ctx, base, o, unit) {
  switch (o.type) {
    case 'arrow':
      return drawArrow(ctx, o, unit);
    case 'rect':
      return drawRect(ctx, o, unit);
    case 'text':
      return drawText(ctx, o, unit);
    case 'highlight':
      return drawHighlight(ctx, o);
    case 'blur':
      return drawBlur(ctx, base, o, unit, base.width, base.height);
  }
}

export function drawObjects(ctx, base, objects, unit, skipId = null) {
  for (const o of objects) if (o.id !== skipId) drawObject(ctx, base, o, unit);
}

/** Rendu final (export, miniature) : image recadrée + annotations. scale < 1 pour une miniature. */
export function renderCanvas(base, state, unit, { scale = 1, maxH = 0, bg = null } = {}) {
  const { crop } = state;
  const W = Math.max(1, Math.round(crop.w * scale));
  const fullH = crop.h * scale;
  const H = Math.max(1, Math.round(maxH ? Math.min(fullH, maxH) : fullH));
  const c = new OffscreenCanvas(W, H);
  const ctx = c.getContext('2d');
  if (bg) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-crop.x, -crop.y);
  const srcH = Math.min(crop.h, H / scale + 2); // miniature d'une page très haute : on ne dessine que le haut
  ctx.drawImage(base, crop.x, crop.y, crop.w, srcH, crop.x, crop.y, crop.w, srcH);
  drawObjects(ctx, base, state.objects, unit);
  ctx.restore();
  return c;
}

/* ───────────── géométrie ───────────── */

export function normalizeRect(o) {
  if (o.w < 0) {
    o.x += o.w;
    o.w = -o.w;
  }
  if (o.h < 0) {
    o.y += o.h;
    o.h = -o.h;
  }
}

export function boundsOf(o, unit) {
  if (o.type === 'arrow') {
    const pad = (o.width * unit) / 2 + 4 * unit;
    const x0 = Math.min(o.x1, o.x2) - pad;
    const y0 = Math.min(o.y1, o.y2) - pad;
    return { x: x0, y: y0, w: Math.max(o.x1, o.x2) + pad - x0, h: Math.max(o.y1, o.y2) + pad - y0 };
  }
  if (o.type === 'text') {
    const L = textLayout(o, unit);
    return { x: o.x, y: o.y, w: L.w, h: L.h };
  }
  return { x: o.x, y: o.y, w: o.w, h: o.h };
}

function distSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** tol : tolérance en pixels image. */
export function hitTest(o, px, py, tol, unit) {
  if (o.type === 'arrow') return distSeg(px, py, o.x1, o.y1, o.x2, o.y2) <= Math.max(tol, (o.width * unit) / 2 + 3 * unit);
  if (o.type === 'rect' && !o.fill) {
    const w = (o.width * unit) / 2 + tol;
    const outer = px >= o.x - w && px <= o.x + o.w + w && py >= o.y - w && py <= o.y + o.h + w;
    const inner = px > o.x + w && px < o.x + o.w - w && py > o.y + w && py < o.y + o.h - w;
    return outer && !inner;
  }
  const b = boundsOf(o, unit);
  return px >= b.x - tol && px <= b.x + b.w + tol && py >= b.y - tol && py <= b.y + b.h + tol;
}

export const HANDLE_IDS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export function handlesOf(o) {
  if (o.type === 'arrow')
    return [
      { id: 'p1', x: o.x1, y: o.y1 },
      { id: 'p2', x: o.x2, y: o.y2 },
    ];
  if (!isRectLike(o)) return [];
  return rectHandles(o);
}

export function rectHandles(r) {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const x1 = r.x + r.w;
  const y1 = r.y + r.h;
  return [
    { id: 'nw', x: r.x, y: r.y },
    { id: 'n', x: cx, y: r.y },
    { id: 'ne', x: x1, y: r.y },
    { id: 'e', x: x1, y: cy },
    { id: 'se', x: x1, y: y1 },
    { id: 's', x: cx, y: y1 },
    { id: 'sw', x: r.x, y: y1 },
    { id: 'w', x: r.x, y: cy },
  ];
}

export const HANDLE_CURSOR = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', p1: 'crosshair', p2: 'crosshair' };

/** Redimensionne un rectangle (copie d'origine `r0`) en déplaçant la poignée `id` en (px,py). */
export function resizeRect(r0, id, px, py, min = 4) {
  let x0 = r0.x;
  let y0 = r0.y;
  let x1 = r0.x + r0.w;
  let y1 = r0.y + r0.h;
  if (id.includes('w')) x0 = px;
  if (id.includes('e')) x1 = px;
  if (id.includes('n')) y0 = py;
  if (id.includes('s')) y1 = py;
  const nx = Math.min(x0, x1);
  const ny = Math.min(y0, y1);
  return { x: nx, y: ny, w: Math.max(min, Math.abs(x1 - x0)), h: Math.max(min, Math.abs(y1 - y0)) };
}

export function translateObject(o, dx, dy) {
  if (o.type === 'arrow') {
    o.x1 += dx;
    o.y1 += dy;
    o.x2 += dx;
    o.y2 += dy;
  } else {
    o.x += dx;
    o.y += dy;
  }
}
