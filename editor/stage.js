// SnapPage — zone de travail de l'éditeur : canvas « virtuel » (seule la partie visible est dessinée),
// zoom/défilement, outils d'annotation, sélection / déplacement / redimensionnement, recadrage, annuler / rétablir.
import * as Sc from './scene.js';

const PAD = 48; // marge autour de l'image (px CSS)
const HIT = 9; // tolérance de clic (px CSS)
const MIN_ZOOM = 0.02;
const MAX_ZOOM = 8;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class Stage {
  constructor(els, cb = {}) {
    this.el = els.stage; // conteneur défilant
    this.sizer = els.sizer;
    this.cv = els.canvas;
    this.ta = els.textarea;
    this.ctx = this.cv.getContext('2d');
    this.cb = cb;
    this.base = null;
    this.bw = 0;
    this.bh = 0;
    this.unit = 1;
    this.state = null;
    this.tool = 'arrow';
    this.style = { color: '#EF4444', width: 4, textSize: 28, fill: false, bg: false, strength: 10 };
    this.sel = null;
    this.zoom = 1;
    this.fitMode = true;
    this.cropDraft = null;
    this.drag = null;
    this.editing = null;
    this.spaceDown = false;
    this.undoStack = [];
    this.redoStack = [];
    this.mips = new Map();
    this.dpr = window.devicePixelRatio || 1;
    this.raf = 0;
    this.vw = 0;
    this.vh = 0;
    this.ox0 = 0;
    this.oy0 = 0;

    this.el.addEventListener('scroll', () => this.invalidate());
    this.el.addEventListener(
      'wheel',
      (e) => {
        if (!(e.ctrlKey || e.metaKey) || !this.base) return;
        e.preventDefault();
        const b = this.cv.getBoundingClientRect();
        this.setZoom(this.zoom * Math.exp(-e.deltaY * 0.0016), e.clientX - b.left, e.clientY - b.top);
      },
      { passive: false }
    );
    this.cv.addEventListener('pointerdown', (e) => this.onDown(e));
    this.cv.addEventListener('pointermove', (e) => this.onMove(e));
    this.cv.addEventListener('pointerup', (e) => this.onUp(e));
    this.cv.addEventListener('pointercancel', (e) => this.onUp(e));
    this.cv.addEventListener('dblclick', (e) => this.onDouble(e));
    this.cv.addEventListener('contextmenu', (e) => e.preventDefault());
    this.ta.addEventListener('input', () => this.onTextInput());
    this.ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.endText(true);
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        this.endText(false);
      }
      e.stopPropagation();
    });
    this.ta.addEventListener('blur', () => {
      if (this.editing) this.endText(false);
    });
    new ResizeObserver(() => {
      if (this.base && this.el.clientWidth) this.keepPlace(null, true); // largeur nulle : la vue est masquée (historique)
    }).observe(this.el);
    window.matchMedia(`(resolution: ${this.dpr}dppx)`).addEventListener?.('change', () => {
      this.dpr = window.devicePixelRatio || 1;
      this.layout();
      this.invalidate();
    });
  }

  /* ───────────── chargement / état ───────────── */

  load(bitmap, state, unit) {
    this.mips.forEach((m) => m.bmp && m.bmp.close && m.bmp.close());
    this.mips.clear();
    this.base = bitmap;
    this.bw = bitmap.width;
    this.bh = bitmap.height;
    this.unit = unit || 1;
    this.state = state || Sc.newState(this.bw, this.bh);
    if (!this.state.crop) this.state.crop = { x: 0, y: 0, w: this.bw, h: this.bh };
    this.sel = null;
    this.cropDraft = null;
    this.editing = null;
    this.ta.style.display = 'none';
    this.undoStack = [JSON.stringify(this.state)];
    this.redoStack = [];
    this.fitMode = true;
    this.layout();
    this.fit();
    this.cb.history && this.cb.history();
    this.cb.select && this.cb.select(null);
  }

  region() {
    return this.tool === 'crop' && this.cropDraft ? { x: 0, y: 0, w: this.bw, h: this.bh } : this.state.crop;
  }

  nextId() {
    return this.state.seq++;
  }

  selected() {
    return this.sel == null ? null : this.state.objects.find((o) => o.id === this.sel) || null;
  }

  /* ───────────── annuler / rétablir ───────────── */

  commit() {
    const snap = JSON.stringify(this.state);
    if (snap === this.undoStack[this.undoStack.length - 1]) return;
    this.undoStack.push(snap);
    if (this.undoStack.length > 120) this.undoStack.shift();
    this.redoStack = [];
    this.cb.change && this.cb.change();
    this.cb.history && this.cb.history();
  }

  restore(snap) {
    this.keepPlace(() => {
      this.state = JSON.parse(snap);
      if (this.sel != null && !this.selected()) this.sel = null;
    });
    this.cb.change && this.cb.change();
    this.cb.history && this.cb.history();
    this.cb.select && this.cb.select(this.selected());
  }

  undo() {
    if (this.editing) this.endText(false);
    if (this.undoStack.length < 2) return;
    this.redoStack.push(this.undoStack.pop());
    this.restore(this.undoStack[this.undoStack.length - 1]);
  }

  redo() {
    if (!this.redoStack.length) return;
    const s = this.redoStack.pop();
    this.undoStack.push(s);
    this.restore(s);
  }

  canUndo() {
    return this.undoStack.length > 1;
  }
  canRedo() {
    return this.redoStack.length > 0;
  }

  /* ───────────── outils / style ───────────── */

  setTool(t) {
    if (this.editing) this.endText(false);
    if (!this.state) {
      this.tool = t;
      this.cb.tool && this.cb.tool(t);
      return;
    }
    this.keepPlace(() => {
      if (this.tool === 'crop' && t !== 'crop') this.cropDraft = null;
      this.tool = t;
      if (t === 'crop') {
        const c = this.state.crop;
        this.cropDraft = { x: c.x, y: c.y, w: c.w, h: c.h };
      }
      // choisir un outil de dessin ne doit pas recolorer l'objet précédent : on désélectionne
      if (t !== 'select') this.sel = null;
    });
    this.cb.tool && this.cb.tool(t);
    this.cb.select && this.cb.select(this.selected());
  }

  /** Applique un style aux défauts et à l'objet sélectionné. opts.commit : enregistre une étape d'annulation. */
  applyStyle(patch, { commit = true } = {}) {
    Object.assign(this.style, patch);
    const o = this.selected();
    if (o) {
      if ('color' in patch) o.color = patch.color;
      if ('width' in patch && (o.type === 'arrow' || o.type === 'rect')) o.width = patch.width;
      if ('textSize' in patch && o.type === 'text') o.size = patch.textSize;
      if ('fill' in patch && o.type === 'rect') o.fill = patch.fill;
      if ('bg' in patch && o.type === 'text') o.bg = patch.bg;
      if ('strength' in patch && o.type === 'blur') o.strength = patch.strength;
      if (commit) this.commit();
      else this.cb.change && this.cb.change(true);
    }
    this.invalidate();
  }

  deleteSelected() {
    const o = this.selected();
    if (!o) return false;
    this.state.objects = this.state.objects.filter((x) => x.id !== o.id);
    this.sel = null;
    this.commit();
    this.cb.select && this.cb.select(null);
    this.invalidate();
    return true;
  }

  select(id) {
    this.sel = id;
    this.cb.select && this.cb.select(this.selected());
    this.invalidate();
  }

  /* ───────────── recadrage ───────────── */

  applyCrop() {
    const c = this.cropDraft;
    if (!c) return;
    const x = clamp(Math.round(c.x), 0, this.bw - 1);
    const y = clamp(Math.round(c.y), 0, this.bh - 1);
    const w = clamp(Math.round(c.w), 1, this.bw - x);
    const h = clamp(Math.round(c.h), 1, this.bh - y);
    this.state.crop = { x, y, w, h };
    this.state.cropped = !(x === 0 && y === 0 && w === this.bw && h === this.bh);
    this.cropDraft = null;
    this.tool = 'select';
    this.commit();
    this.layout();
    this.fit();
    this.cb.tool && this.cb.tool('select');
    this.invalidate();
  }

  cancelCrop() {
    this.keepPlace(() => {
      this.cropDraft = null;
      this.tool = 'select';
    });
    this.cb.tool && this.cb.tool('select');
  }

  resetCrop() {
    if (this.tool === 'crop') this.cropDraft = { x: 0, y: 0, w: this.bw, h: this.bh };
    else {
      this.state.crop = { x: 0, y: 0, w: this.bw, h: this.bh };
      this.state.cropped = false;
      this.commit();
      this.layout();
      this.fit();
    }
    this.invalidate();
    this.cb.crop && this.cb.crop(this.cropDraft);
  }

  /* ───────────── zoom / mise en page ───────────── */

  get cssScale() {
    return this.zoom / this.dpr;
  }

  layout() {
    if (!this.base) return;
    this.dpr = window.devicePixelRatio || 1;
    for (let pass = 0; pass < 2; pass++) {
      const vw = this.el.clientWidth;
      const vh = this.el.clientHeight;
      const r = this.region();
      const cs = this.cssScale;
      const cw = r.w * cs;
      const ch = r.h * cs;
      const sw = Math.max(vw, Math.ceil(cw + 2 * PAD));
      const sh = Math.max(vh, Math.ceil(ch + 2 * PAD));
      this.sizer.style.width = sw + 'px';
      this.sizer.style.height = sh + 'px';
      this.ox0 = (sw - cw) / 2;
      this.oy0 = (sh - ch) / 2;
      const nvw = this.el.clientWidth;
      const nvh = this.el.clientHeight;
      this.vw = nvw;
      this.vh = nvh;
      this.cv.style.width = nvw + 'px';
      this.cv.style.height = nvh + 'px';
      const bw = Math.max(1, Math.round(nvw * this.dpr));
      const bh = Math.max(1, Math.round(nvh * this.dpr));
      if (this.cv.width !== bw || this.cv.height !== bh) {
        this.cv.width = bw;
        this.cv.height = bh;
      }
      if (nvw === vw && nvh === vh) break; // les barres de défilement n'ont pas changé la taille utile
    }
  }

  /** Zoom qui montre l'image entière, ou toute sa largeur quand elle est très haute. */
  fitZoom() {
    const r = this.region();
    const availW = Math.max(50, this.vw - 2 * PAD);
    const availH = Math.max(50, this.vh - 2 * PAD);
    const zw = (availW * this.dpr) / r.w;
    const zh = (availH * this.dpr) / r.h;
    // page très haute : on ajuste à la largeur pour rester lisible, puis on fait défiler
    let z = r.h / r.w > (availH / availW) * 1.8 ? zw : Math.min(zw, zh);
    return clamp(Math.min(1, z), MIN_ZOOM, MAX_ZOOM);
  }

  /** Ajuste et revient en haut : à l'ouverture d'une image ou après un recadrage. */
  fit() {
    if (!this.base) return;
    this.layout();
    this.zoom = this.fitZoom();
    this.fitMode = true;
    this.layout();
    this.el.scrollLeft = 0;
    this.el.scrollTop = 0;
    this.invalidate();
    this.cb.zoom && this.cb.zoom(this.zoom);
  }

  /** Ajuste sans quitter l'endroit affiché (bouton « Ajuster », touche 0). */
  refit() {
    if (!this.base) return;
    this.fitMode = true;
    this.keepPlace(null, true);
  }

  /** Applique un changement (outil, annulation, taille de fenêtre) sans perdre l'endroit affiché : même point au centre, même zoom. */
  keepPlace(change, resized) {
    const center = this.base && this.vw ? this.toImage(this.vw / 2, this.vh / 2) : null;
    const atTop = this.el.scrollTop <= 1;
    const from = JSON.stringify(this.region());
    if (change) change();
    if (!this.base) return;
    this.layout();
    if (this.fitMode && (resized || from !== JSON.stringify(this.region()))) {
      this.zoom = this.fitZoom();
      this.layout();
    }
    if (center) {
      const r = this.region();
      const cs = this.cssScale;
      this.el.scrollLeft = this.ox0 + (center.x - r.x) * cs - this.vw / 2;
      this.el.scrollTop = atTop ? 0 : this.oy0 + (center.y - r.y) * cs - this.vh / 2;
    }
    this.invalidate();
    this.cb.zoom && this.cb.zoom(this.zoom);
  }

  setZoom(z, ax, ay) {
    if (!this.base) return;
    z = clamp(z, MIN_ZOOM, MAX_ZOOM);
    if (ax == null) {
      ax = this.vw / 2;
      ay = this.vh / 2;
    }
    const before = this.toImage(ax, ay);
    this.zoom = z;
    this.fitMode = false;
    this.layout();
    const r = this.region();
    const cs = this.cssScale;
    this.el.scrollLeft = this.ox0 + (before.x - r.x) * cs - ax;
    this.el.scrollTop = this.oy0 + (before.y - r.y) * cs - ay;
    this.invalidate();
    this.cb.zoom && this.cb.zoom(this.zoom);
  }

  zoomBy(f) {
    this.setZoom(this.zoom * f);
  }

  /** (sx, sy) en px CSS du canvas → pixels image. */
  toImage(sx, sy) {
    const r = this.region();
    const cs = this.cssScale;
    return { x: r.x + (sx - this.ox0 + this.el.scrollLeft) / cs, y: r.y + (sy - this.oy0 + this.el.scrollTop) / cs };
  }

  toScreen(ix, iy) {
    const r = this.region();
    const cs = this.cssScale;
    return { x: this.ox0 - this.el.scrollLeft + (ix - r.x) * cs, y: this.oy0 - this.el.scrollTop + (iy - r.y) * cs };
  }

  /* ───────────── rendu ───────────── */

  invalidate() {
    if (!this.raf) this.raf = requestAnimationFrame(() => this.render());
  }

  pickSource() {
    const z = this.zoom;
    if (z >= 0.75) return { img: this.base, sx: 1, sy: 1 };
    const n = Math.min(5, Math.floor(Math.log2(1 / z)));
    if (n <= 0) return { img: this.base, sx: 1, sy: 1 };
    const have = (k) => {
      const m = this.mips.get(k);
      return m && m.bmp ? { img: m.bmp, sx: m.bmp.width / this.bw, sy: m.bmp.height / this.bh } : null;
    };
    const hit = have(n);
    if (hit) return hit;
    if (!this.mips.has(n)) {
      this.mips.set(n, { pending: true });
      const f = 2 ** n;
      createImageBitmap(this.base, { resizeWidth: Math.max(1, Math.round(this.bw / f)), resizeHeight: Math.max(1, Math.round(this.bh / f)), resizeQuality: 'high' })
        .then((bmp) => {
          this.mips.set(n, { bmp });
          this.invalidate();
        })
        .catch(() => this.mips.set(n, { failed: true }));
    }
    for (let k = n - 1; k >= 1; k--) {
      const h = have(k);
      if (h) return h;
    }
    return { img: this.base, sx: 1, sy: 1 };
  }

  render() {
    this.raf = 0;
    if (!this.base) return;
    const ctx = this.ctx;
    const dpr = this.dpr;
    const vw = this.vw;
    const vh = this.vh;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);
    const r = this.region();
    const cs = this.cssScale;
    const dx = this.ox0 - this.el.scrollLeft;
    const dy = this.oy0 - this.el.scrollTop;
    const dw = r.w * cs;
    const dh = r.h * cs;

    if (dw < vw * 3 && dh < vh * 3) {
      ctx.save();
      ctx.shadowColor = 'rgba(15,23,42,.22)';
      ctx.shadowBlur = 26;
      ctx.shadowOffsetY = 7;
      ctx.fillStyle = '#fff';
      ctx.fillRect(dx, dy, dw, dh);
      ctx.restore();
    }

    const vx0 = Math.max(0, dx);
    const vy0 = Math.max(0, dy);
    const vx1 = Math.min(vw, dx + dw);
    const vy1 = Math.min(vh, dy + dh);
    if (vx1 > vx0 && vy1 > vy0) {
      const ix0 = r.x + (vx0 - dx) / cs;
      const iy0 = r.y + (vy0 - dy) / cs;
      const ix1 = r.x + (vx1 - dx) / cs;
      const iy1 = r.y + (vy1 - dy) / cs;
      const src = this.pickSource();
      ctx.imageSmoothingEnabled = this.zoom < 2;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src.img, ix0 * src.sx, iy0 * src.sy, (ix1 - ix0) * src.sx, (iy1 - iy0) * src.sy, vx0, vy0, vx1 - vx0, vy1 - vy0);

      ctx.save();
      ctx.beginPath();
      ctx.rect(vx0, vy0, vx1 - vx0, vy1 - vy0);
      ctx.clip();
      ctx.translate(dx - r.x * cs, dy - r.y * cs);
      ctx.scale(cs, cs);
      Sc.drawObjects(ctx, this.base, this.state.objects, this.unit, this.editing ? this.editing.id : null);
      ctx.restore();
    }

    if (this.tool === 'crop' && this.cropDraft) this.drawCropOverlay(ctx, dx, dy, dw, dh);
    else this.drawSelection(ctx);
  }

  drawSelection(ctx) {
    const o = this.selected();
    if (!o || (this.editing && this.editing.id === o.id)) return;
    ctx.save();
    ctx.strokeStyle = '#2D5BFF';
    ctx.fillStyle = '#fff';
    ctx.lineWidth = 1.5;
    if (o.type !== 'arrow') {
      const b = Sc.boundsOf(o, this.unit);
      const a = this.toScreen(b.x, b.y);
      const e = this.toScreen(b.x + b.w, b.y + b.h);
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(a.x - 3, a.y - 3, e.x - a.x + 6, e.y - a.y + 6);
      ctx.setLineDash([]);
    }
    Sc.handlesOf(o).forEach((h) => {
      const p = this.toScreen(h.x, h.y);
      ctx.beginPath();
      if (o.type === 'arrow') ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
      else ctx.roundRect(p.x - 5, p.y - 5, 10, 10, 3);
      ctx.fill();
      ctx.stroke();
    });
    ctx.restore();
  }

  drawCropOverlay(ctx, dx, dy, dw, dh) {
    const c = this.cropDraft;
    const a = this.toScreen(c.x, c.y);
    const b = this.toScreen(c.x + c.w, c.y + c.h);
    ctx.save();
    ctx.fillStyle = 'rgba(15,23,42,.58)';
    ctx.beginPath();
    ctx.rect(dx, dy, dw, dh);
    ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(255,255,255,.38)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < 3; i++) {
      ctx.moveTo(a.x + ((b.x - a.x) * i) / 3, a.y);
      ctx.lineTo(a.x + ((b.x - a.x) * i) / 3, b.y);
      ctx.moveTo(a.x, a.y + ((b.y - a.y) * i) / 3);
      ctx.lineTo(b.x, a.y + ((b.y - a.y) * i) / 3);
    }
    ctx.stroke();
    ctx.strokeStyle = '#FFC400';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
    ctx.setLineDash([]);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#2D5BFF';
    ctx.lineWidth = 2;
    Sc.rectHandles(c).forEach((h) => {
      const p = this.toScreen(h.x, h.y);
      ctx.beginPath();
      ctx.roundRect(p.x - 5.5, p.y - 5.5, 11, 11, 3);
      ctx.fill();
      ctx.stroke();
    });
    const label = `${Math.round(c.w)} × ${Math.round(c.h)} px`;
    ctx.font = '700 12px Inter, system-ui, sans-serif';
    const tw = ctx.measureText(label).width + 18;
    const lx = Math.max(dx + 2, a.x);
    const ly = a.y - 30 < 4 ? b.y + 8 : a.y - 30;
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.roundRect(lx, ly, tw, 24, 12);
    ctx.fill();
    ctx.fillStyle = '#FFC400';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, lx + 9, ly + 12.5);
    ctx.restore();
  }

  /* ───────────── pointeur ───────────── */

  pt(e) {
    const b = this.cv.getBoundingClientRect();
    const sx = e.clientX - b.left;
    const sy = e.clientY - b.top;
    return { sx, sy, ...this.toImage(sx, sy) };
  }

  handleAt(o, p, tolScreen = 10) {
    const hs = o === this.cropDraft ? Sc.rectHandles(o) : Sc.handlesOf(o);
    const tol = tolScreen / this.cssScale;
    let best = null;
    let bd = Infinity;
    for (const h of hs) {
      const d = Math.hypot(h.x - p.x, h.y - p.y);
      if (d <= tol && d < bd) {
        best = h;
        bd = d;
      }
    }
    return best;
  }

  hitObject(p) {
    const tol = HIT / this.cssScale;
    for (let i = this.state.objects.length - 1; i >= 0; i--) {
      const o = this.state.objects[i];
      if (Sc.hitTest(o, p.x, p.y, tol, this.unit)) return o;
    }
    return null;
  }

  onDown(e) {
    if (!this.base) return;
    if (e.button === 1 || (e.button === 0 && this.spaceDown)) {
      e.preventDefault();
      this.cv.setPointerCapture(e.pointerId);
      this.drag = { mode: 'pan', x: e.clientX, y: e.clientY, sl: this.el.scrollLeft, st: this.el.scrollTop };
      this.cv.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0) return;
    if (this.editing) this.endText(false);
    e.preventDefault();
    this.cv.setPointerCapture(e.pointerId);
    const p = this.pt(e);

    // recadrage
    if (this.tool === 'crop' && this.cropDraft) {
      const h = this.handleAt(this.cropDraft, p);
      const c = this.cropDraft;
      const whole = c.x <= 0.5 && c.y <= 0.5 && c.w >= this.bw - 0.5 && c.h >= this.bh - 0.5; // rien n'est encore recadré
      if (h) this.drag = { mode: 'crop-handle', h: h.id, orig: { ...c } };
      else if (!whole && p.x >= c.x && p.x <= c.x + c.w && p.y >= c.y && p.y <= c.y + c.h) this.drag = { mode: 'crop-move', orig: { ...c }, p0: p };
      else this.drag = { mode: 'crop-new', p0: p };
      return;
    }

    // poignées de l'objet sélectionné
    const so = this.selected();
    if (so) {
      // avec un outil de dessin, la zone de saisie des poignées est plus étroite : on évite d'attraper l'objet précédent en traçant le suivant à côté
      const h = this.handleAt(so, p, this.tool === 'select' ? 10 : 7);
      if (h) {
        this.drag = { mode: 'handle', h: h.id, obj: so, orig: JSON.parse(JSON.stringify(so)) };
        return;
      }
    }

    if (this.tool === 'select') {
      const o = this.hitObject(p);
      if (o) {
        this.select(o.id);
        this.drag = { mode: 'move', obj: o, orig: JSON.parse(JSON.stringify(o)), p0: p, moved: false };
      } else this.select(null);
      return;
    }

    if (this.tool === 'text') {
      const o = this.hitObject(p);
      if (o && o.type === 'text') {
        this.select(o.id);
        this.beginText(o, false);
      } else {
        const t = { id: this.nextId(), type: 'text', x: p.x, y: p.y, text: '', color: this.style.color, size: this.style.textSize, bg: this.style.bg };
        this.state.objects.push(t);
        this.select(t.id);
        this.beginText(t, true);
      }
      return;
    }

    // création d'un objet
    const st = this.style;
    let o;
    if (this.tool === 'arrow') o = { id: this.nextId(), type: 'arrow', x1: p.x, y1: p.y, x2: p.x, y2: p.y, color: st.color, width: st.width };
    else if (this.tool === 'rect') o = { id: this.nextId(), type: 'rect', x: p.x, y: p.y, w: 0, h: 0, color: st.color, width: st.width, fill: st.fill };
    else if (this.tool === 'highlight') o = { id: this.nextId(), type: 'highlight', x: p.x, y: p.y, w: 0, h: 0, color: st.color };
    else if (this.tool === 'blur') o = { id: this.nextId(), type: 'blur', x: p.x, y: p.y, w: 0, h: 0, strength: st.strength };
    if (!o) return;
    this.state.objects.push(o);
    this.sel = o.id;
    this.drag = { mode: 'create', obj: o, p0: p };
    this.invalidate();
  }

  onMove(e) {
    if (!this.base) return;
    const d = this.drag;
    if (!d) {
      this.updateCursor(e);
      return;
    }
    if (d.mode === 'pan') {
      this.el.scrollLeft = d.sl - (e.clientX - d.x);
      this.el.scrollTop = d.st - (e.clientY - d.y);
      return;
    }
    const p = this.pt(e);
    if (d.mode === 'create') {
      const o = d.obj;
      if (o.type === 'arrow') {
        let x2 = p.x;
        let y2 = p.y;
        if (e.shiftKey) {
          const dx = x2 - o.x1;
          const dy = y2 - o.y1;
          const len = Math.hypot(dx, dy);
          const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          x2 = o.x1 + Math.cos(a) * len;
          y2 = o.y1 + Math.sin(a) * len;
        }
        o.x2 = x2;
        o.y2 = y2;
      } else {
        let w = p.x - d.p0.x;
        let h = p.y - d.p0.y;
        if (e.shiftKey && o.type !== 'blur') {
          const s = Math.max(Math.abs(w), Math.abs(h));
          w = Math.sign(w || 1) * s;
          h = Math.sign(h || 1) * s;
        }
        o.x = Math.min(d.p0.x, d.p0.x + w);
        o.y = Math.min(d.p0.y, d.p0.y + h);
        o.w = Math.abs(w);
        o.h = Math.abs(h);
      }
    } else if (d.mode === 'move') {
      const o = d.obj;
      Object.assign(o, JSON.parse(JSON.stringify(d.orig)));
      Sc.translateObject(o, p.x - d.p0.x, p.y - d.p0.y);
      d.moved = true;
    } else if (d.mode === 'handle') {
      const o = d.obj;
      if (o.type === 'arrow') {
        let x = p.x;
        let y = p.y;
        const fx = d.h === 'p1' ? d.orig.x2 : d.orig.x1;
        const fy = d.h === 'p1' ? d.orig.y2 : d.orig.y1;
        if (e.shiftKey) {
          const dx = x - fx;
          const dy = y - fy;
          const len = Math.hypot(dx, dy);
          const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          x = fx + Math.cos(a) * len;
          y = fy + Math.sin(a) * len;
        }
        if (d.h === 'p1') {
          o.x1 = x;
          o.y1 = y;
        } else {
          o.x2 = x;
          o.y2 = y;
        }
      } else {
        const r = Sc.resizeRect(d.orig, d.h, p.x, p.y, 4);
        Object.assign(o, r);
      }
    } else if (d.mode === 'crop-handle') {
      const r = Sc.resizeRect(d.orig, d.h, clamp(p.x, 0, this.bw), clamp(p.y, 0, this.bh), 8);
      r.w = Math.min(r.w, this.bw - r.x);
      r.h = Math.min(r.h, this.bh - r.y);
      this.cropDraft = r;
      this.cb.crop && this.cb.crop(r);
    } else if (d.mode === 'crop-move') {
      const o = d.orig;
      this.cropDraft = { x: clamp(o.x + p.x - d.p0.x, 0, this.bw - o.w), y: clamp(o.y + p.y - d.p0.y, 0, this.bh - o.h), w: o.w, h: o.h };
      this.cb.crop && this.cb.crop(this.cropDraft);
    } else if (d.mode === 'crop-new') {
      const x0 = clamp(d.p0.x, 0, this.bw);
      const y0 = clamp(d.p0.y, 0, this.bh);
      const x1 = clamp(p.x, 0, this.bw);
      const y1 = clamp(p.y, 0, this.bh);
      this.cropDraft = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.max(8, Math.abs(x1 - x0)), h: Math.max(8, Math.abs(y1 - y0)) };
      this.cb.crop && this.cb.crop(this.cropDraft);
    }
    this.invalidate();
  }

  onUp(e) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    try {
      this.cv.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (d.mode === 'pan') {
      this.updateCursor(e);
      return;
    }
    if (d.mode === 'create') {
      const o = d.obj;
      const tol = 5 / this.cssScale;
      const tiny = o.type === 'arrow' ? Math.hypot(o.x2 - o.x1, o.y2 - o.y1) < tol * 1.6 : o.w < tol || o.h < tol;
      if (tiny) {
        this.state.objects = this.state.objects.filter((x) => x.id !== o.id);
        this.sel = null;
        this.cb.select && this.cb.select(null);
      } else {
        this.commit();
        this.cb.select && this.cb.select(o);
      }
    } else if (d.mode === 'move' || d.mode === 'handle') {
      if (JSON.stringify(d.obj) !== JSON.stringify(d.orig)) this.commit();
    }
    this.invalidate();
    this.updateCursor(e);
  }

  onDouble(e) {
    const p = this.pt(e);
    const o = this.hitObject(p);
    if (o && o.type === 'text') {
      this.select(o.id);
      this.beginText(o, false);
    }
  }

  updateCursor(e) {
    if (!this.base) return;
    let c = 'default';
    const p = this.pt(e);
    if (this.spaceDown) c = 'grab';
    else if (this.tool === 'crop' && this.cropDraft) {
      const h = this.handleAt(this.cropDraft, p);
      c = h ? Sc.HANDLE_CURSOR[h.id] : p.x >= this.cropDraft.x && p.x <= this.cropDraft.x + this.cropDraft.w && p.y >= this.cropDraft.y && p.y <= this.cropDraft.y + this.cropDraft.h ? 'move' : 'crosshair';
    } else {
      const so = this.selected();
      const h = so && this.handleAt(so, p);
      if (h) c = Sc.HANDLE_CURSOR[h.id];
      else if (this.tool === 'select') c = this.hitObject(p) ? 'move' : 'default';
      else if (this.tool === 'text') c = 'text';
      else c = 'crosshair';
    }
    this.cv.style.cursor = c;
  }

  /* ───────────── texte ───────────── */

  beginText(o, isNew) {
    this.editing = { id: o.id, isNew, before: o.text };
    const r = this.region();
    const cs = this.cssScale;
    const ta = this.ta;
    const L = Sc.textLayout(o, this.unit);
    const fs = L.size * cs;
    ta.style.display = 'block';
    ta.style.left = this.ox0 + (o.x - r.x) * cs + 'px';
    ta.style.top = this.oy0 + (o.y - r.y) * cs + 'px';
    ta.style.fontSize = fs + 'px';
    ta.style.lineHeight = '1.25';
    ta.style.padding = o.bg ? L.pad * cs + 'px' : '0px';
    ta.style.color = o.bg ? (Sc.luminance(o.color) > 0.62 ? '#0F172A' : '#fff') : o.color;
    ta.style.background = o.bg ? o.color : 'rgba(255,255,255,.55)';
    ta.value = o.text;
    this.autosizeText(o);
    ta.focus();
    ta.select();
    this.invalidate();
  }

  autosizeText(o) {
    const cs = this.cssScale;
    const L = Sc.textLayout({ ...o, text: this.ta.value || ' ' }, this.unit);
    this.ta.style.width = Math.max(40, L.w * cs + 24) + 'px';
    this.ta.style.height = Math.max(L.lh * cs, L.h * cs) + 'px';
  }

  onTextInput() {
    if (!this.editing) return;
    const o = this.state.objects.find((x) => x.id === this.editing.id);
    if (!o) return;
    o.text = this.ta.value;
    this.autosizeText(o);
    this.cb.change && this.cb.change(true);
  }

  endText(cancel) {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    this.ta.blur(); // tout de suite : sinon la touche suivante (V, A…) partirait encore dans le texte
    const o = this.state.objects.find((x) => x.id === ed.id);
    this.ta.style.display = 'none';
    if (o) {
      if (cancel) o.text = ed.before;
      if (!String(o.text).trim()) {
        this.state.objects = this.state.objects.filter((x) => x.id !== o.id);
        if (this.sel === o.id) this.sel = null;
      }
    }
    if (o && !cancel && String(o.text).trim()) this.commit();
    else if (o && cancel && !ed.isNew) this.cb.change && this.cb.change(true);
    this.cb.select && this.cb.select(this.selected());
    this.cv.focus && this.cv.focus();
    this.invalidate();
  }

  /* ───────────── clavier ───────────── */

  setSpace(on) {
    this.spaceDown = on;
    this.cv.style.cursor = on ? 'grab' : this.tool === 'select' ? 'default' : 'crosshair';
  }

  nudge(dx, dy) {
    const o = this.selected();
    if (!o) return false;
    Sc.translateObject(o, dx, dy);
    this.invalidate();
    clearTimeout(this._nt);
    this._nt = setTimeout(() => this.commit(), 350);
    return true;
  }
}
