// SnapPage — script de contenu (injecté à la demande via chrome.scripting, jamais en permanence).
// Rôles : métriques de page, défilement + gestion des éléments fixes (page complète),
// « capture propre », surcouche de sélection libre (loupe, poignées), sélecteur d'élément au survol.
// Toute l'interface injectée vit dans un Shadow DOM fermé : aucun style de la page ne la touche.
(() => {
  'use strict';
  if (window.__snappage) return;
  window.__snappage = { v: 1 };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const raf2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const BRAND = { blue: '#2D5BFF', violet: '#7C3AED', yellow: '#FFC400', ink: '#0F172A' };

  /* ═══════════════ métriques ═══════════════ */

  function metrics() {
    const de = document.documentElement;
    const body = document.body;
    const se = document.scrollingElement || de;
    return {
      url: location.href,
      title: document.title || '',
      dpr: window.devicePixelRatio || 1,
      innerW: window.innerWidth,
      innerH: window.innerHeight,
      clientW: de.clientWidth || window.innerWidth,
      clientH: de.clientHeight || window.innerHeight,
      scrollW: Math.max(se.scrollWidth, de.scrollWidth, body ? body.scrollWidth : 0),
      scrollH: Math.max(se.scrollHeight, de.scrollHeight, body ? body.scrollHeight : 0),
      scrollX: window.scrollX,
      scrollY: window.scrollY,
    };
  }

  /* ═══════════════ « capture propre » ═══════════════ */

  const CLEAN_SELECTORS = [
    // bandeaux cookies / consentement (CMP courants)
    '#onetrust-banner-sdk', '#onetrust-consent-sdk', '.onetrust-pc-dark-filter', '#CybotCookiebotDialog', '#CybotCookiebotDialogBodyUnderlay',
    '.cc-window', '.cc-banner', '#cookie-law-info-bar', '#cookieChoiceInfo', '#didomi-host', '#didomi-popup', '.didomi-popup-backdrop',
    '#usercentrics-root', '#qc-cmp2-container', '.qc-cmp2-container', '.fc-consent-root', '.fc-dialog-overlay', '.truste_overlay',
    '#truste-consent-track', '[id^="sp_message_container"]', '.osano-cm-window', '.osano-cm-dialog', '#cmpbox', '#cmpbox2', '.cmp-container',
    '#cookie-banner', '#cookie-notice', '#cookie-consent', '#cookieconsent', '.cookieconsent', '#gdpr-cookie-notice', '.gdpr-banner', '#gdpr-consent',
    '.eu-cookie-compliance-banner', '#eu-cookie-law', '.js-cookie-consent', '#CookieBanner', '.CookieBanner', '#cookie_bar', '.cookie-bar', '#cookieBar',
    '.cookiebar', '[id*="cookie-banner" i]', '[class*="cookie-banner" i]', '[id*="cookie-consent" i]', '[class*="cookie-consent" i]',
    '[id*="cookiebanner" i]', '[class*="cookiebanner" i]', '[id*="consent-banner" i]', '[class*="consent-banner" i]', '[id*="cookie-notice" i]',
    '[class*="cookie-notice" i]', '[role="dialog"][aria-label*="cookie" i]', '[role="dialog"][aria-label*="consent" i]', '[role="dialog"][aria-label*="consentement" i]',
    // publicités
    'ins.adsbygoogle', '.adsbygoogle', '[id^="google_ads_"]', '[id^="div-gpt-ad"]', 'iframe[src*="doubleclick.net"]', 'iframe[src*="googlesyndication.com"]',
    'iframe[id^="google_ads_iframe"]', '[data-ad-slot]', '[data-google-query-id]', '.ad-banner', '.adbanner', '.advertisement', '[id*="advertisement" i]',
    '[aria-label="Advertisement"]', '[aria-label="Publicité"]', '[class*="ad-slot" i]', '[id*="ad-slot" i]', '[class*="adslot" i]',
    // widgets de chat
    '#intercom-container', '.intercom-lightweight-app', '.crisp-client', '#drift-widget-container', '#hubspot-messages-iframe-container', '.tawk-min-container', 'iframe[title*="chat widget" i]',
  ].join(',');

  const OVERLAY_WORDS = /cookie|consent|gdpr|rgpd|newsletter|subscribe|s'abonner|abonnez-vous|inscrivez-vous|accept all|tout accepter|j'accepte|accepter et fermer|allow notifications|autoriser les notifications|enable notifications|activer les notifications/;
  let cleanState = null; // { els: [], style }

  function parseAlpha(bg) {
    const m = /rgba?\(([^)]+)\)/.exec(bg || '');
    if (!m) return 0;
    const p = m[1].split(',').map((s) => parseFloat(s));
    return p.length > 3 ? p[3] : 1;
  }

  function heuristicOverlays() {
    const out = [];
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const root = document.body;
    if (!root) return out;
    for (const el of root.querySelectorAll('*')) {
      if (el.closest('[data-snappage]')) continue;
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed') continue;
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 24) continue;
      const w = Math.min(r.right, vw) - Math.max(r.left, 0);
      const h = Math.min(r.bottom, vh) - Math.max(r.top, 0);
      if (w <= 0 || h <= 0) continue;
      const cover = (w * h) / (vw * vh);
      const z = parseInt(cs.zIndex, 10) || 0;
      const txt = (el.innerText || '').slice(0, 500).toLowerCase();
      const role = el.getAttribute('role');
      const isDialog = role === 'dialog' || role === 'alertdialog' || el.getAttribute('aria-modal') === 'true';
      const kw = OVERLAY_WORDS.test(txt);
      const tag = el.tagName;
      if (tag === 'HEADER' || tag === 'NAV' || role === 'navigation' || role === 'banner') continue;
      let hit = false;
      if (kw && (isDialog || z >= 100 || cover >= 0.06) && cover < 0.98) hit = true;
      else if (isDialog && cover >= 0.08 && cover < 0.98) hit = true;
      else if (cover >= 0.85 && txt.trim().length < 3 && z >= 100) {
        const a = parseAlpha(cs.backgroundColor);
        if (a > 0.05 && a < 0.97) hit = true; // voile sombre d'une fenêtre modale
      }
      if (hit) out.push(el);
    }
    return out;
  }

  /** Peut être rappelée : ce qui est apparu entre-temps (fenêtre déclenchée par le défilement) s'ajoute à ce qui est déjà masqué. */
  function cleanApply() {
    const els = new Set();
    try {
      document.querySelectorAll(CLEAN_SELECTORS).forEach((e) => els.add(e));
    } catch {
      /* sélecteur non supporté : on continue avec les heuristiques */
    }
    try {
      heuristicOverlays().forEach((e) => els.add(e));
    } catch {
      /* ignore */
    }
    // on ne garde que les éléments « racines » (pas leurs descendants) et jamais html / body
    const list = [...els].filter((e) => e !== document.body && e !== document.documentElement && ![...els].some((o) => o !== e && o.contains(e)));
    if (!cleanState) {
      const style = document.createElement('style');
      style.setAttribute('data-snappage', 'clean');
      style.textContent = '[data-snappage-clean]{visibility:hidden !important;opacity:0 !important;pointer-events:none !important;transition:none !important}';
      (document.head || document.documentElement).appendChild(style);
      cleanState = { els: [], style };
    }
    for (const e of list) {
      if (e.hasAttribute('data-snappage-clean')) continue;
      e.setAttribute('data-snappage-clean', '1');
      cleanState.els.push(e);
    }
    return cleanState.els.length;
  }

  function cleanRestore() {
    if (!cleanState) return;
    cleanState.els.forEach((e) => e.removeAttribute('data-snappage-clean'));
    cleanState.style.remove();
    cleanState = null;
  }

  /* ═══════════════ défilement + éléments fixes (page complète) ═══════════════ */

  let st = null; // capture en cours
  let picked = null; // dernier élément choisi au survol : jamais masqué, même s'il est accroché à l'écran

  const parentOf = (el) => el.assignedSlot || el.parentElement || (el.getRootNode && el.getRootNode().host) || null;
  function isWithin(el, ancestor) {
    for (let p = el; p; p = parentOf(p)) if (p === ancestor) return true;
    return false;
  }

  function viewportIntersection(r) {
    const x0 = Math.max(r.left, 0);
    const y0 = Math.max(r.top, 0);
    const x1 = Math.min(r.right, window.innerWidth);
    const y1 = Math.min(r.bottom, window.innerHeight);
    return { x0, y0, x1, y1, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
  }

  /** Cherche le conteneur défilant principal quand la page elle-même ne défile pas (applications web). */
  function pickScroller() {
    const m = metrics();
    if (m.scrollH > m.clientH + 6) return { kind: 'doc' };
    let best = null;
    let bestScore = 0;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (!document.body) return { kind: 'doc' };
    for (const el of [document.body, ...document.body.querySelectorAll('*')]) {
      if (el.clientHeight < 140 || el.scrollHeight <= el.clientHeight + 40) continue;
      const cs = getComputedStyle(el);
      if (!/(auto|scroll|overlay)/.test(cs.overflowY)) continue;
      const r = el.getBoundingClientRect();
      const vi = viewportIntersection(r);
      if (vi.h < el.clientHeight * 0.85) continue; // le conteneur doit être (presque) entièrement visible
      const score = vi.w * vi.h * Math.min(el.scrollHeight / el.clientHeight, 10);
      if (score > bestScore && vi.w * vi.h >= 0.3 * vw * vh) {
        best = el;
        bestScore = score;
      }
    }
    return best ? { kind: 'el', el: best } : { kind: 'doc' };
  }

  function scrollerView(sc) {
    // zone de capture dans le viewport (px CSS) + hauteur totale à parcourir
    if (sc.kind === 'doc') {
      const m = metrics();
      return { viewX: 0, viewY: 0, viewW: m.clientW, viewH: m.clientH, totalH: m.scrollH };
    }
    const r = sc.el.getBoundingClientRect();
    return {
      viewX: Math.round(r.left + sc.el.clientLeft),
      viewY: Math.round(r.top + sc.el.clientTop),
      viewW: sc.el.clientWidth,
      viewH: sc.el.clientHeight,
      totalH: sc.el.scrollHeight,
    };
  }

  function setScroll(sc, y) {
    if (sc.kind === 'doc') window.scrollTo({ top: y, left: st ? st.startX : window.scrollX, behavior: 'instant' });
    else sc.el.scrollTop = y;
  }
  const getScroll = (sc) => (sc.kind === 'doc' ? window.scrollY : sc.el.scrollTop);

  /* ── styles posés le temps de la capture, puis remis exactement comme avant ── */

  function setStyles(el, styles) {
    if (!el.style) return null;
    const saved = { had: el.hasAttribute('style'), props: {} };
    for (const p of Object.keys(styles)) {
      saved.props[p] = [el.style.getPropertyValue(p), el.style.getPropertyPriority(p)];
      el.style.setProperty(p, styles[p], 'important');
    }
    return saved;
  }

  function putBack(map) {
    if (!map.size) return;
    const some = (keep) =>
      map.forEach((saved, el) => {
        for (const [p, [v, prio]] of Object.entries(saved.props)) if (keep(p)) v ? el.style.setProperty(p, v, prio) : el.style.removeProperty(p);
      });
    some((p) => p !== 'transition');
    void document.documentElement.offsetWidth; // la transition revient en dernier : l'élément réapparaît d'un coup, sans fondu
    some((p) => p === 'transition');
    map.forEach((saved, el) => !saved.had && !el.getAttribute('style') && el.removeAttribute('style'));
    map.clear();
  }

  /* ── parcours de la page, composants web compris ── */

  function shadowOf(el) {
    if (el.shadowRoot) return el.shadowRoot;
    if (!el.localName.includes('-')) return null;
    try {
      return chrome.dom.openOrClosedShadowRoot(el); // les racines fermées ne sont lisibles que par les extensions
    } catch {
      return null;
    }
  }

  function everyElement(visit) {
    const roots = document.body ? [document.body] : [];
    while (roots.length) {
      for (const el of roots.pop().querySelectorAll('*')) {
        const sh = shadowOf(el);
        if (sh) roots.push(sh);
        visit(el);
      }
    }
  }

  /* ── éléments collants : laissés à leur place dans la page, donc montrés une seule fois et là où il faut ── */

  function scrollportOf(el) {
    for (let p = parentOf(el); p; p = parentOf(p)) {
      if (p === document.body || p === document.documentElement) return null; // la page
      const cs = getComputedStyle(p);
      if (/(auto|scroll|hidden|overlay)/.test(`${cs.overflowX} ${cs.overflowY}`)) return p;
    }
    return null;
  }

  /** Grande scène collante (récit au défilement) : décollée, elle laisserait des écrans vides sous elle. On la laisse suivre l'écran. */
  function isScene(el) {
    const vh = window.innerHeight;
    const r = el.getBoundingClientRect(); // l'élément est déjà décollé : c'est sa place naturelle
    if (r.width < window.innerWidth * 0.6 || r.height < vh * 0.6) return false;
    let p = parentOf(el);
    while (p && getComputedStyle(p).display === 'contents') p = parentOf(p);
    if (!p || p.getBoundingClientRect().bottom - r.bottom < vh * 0.5) return false;
    for (let s = el.nextElementSibling; s; s = s.nextElementSibling) {
      const q = s.getBoundingClientRect();
      if (q.height > 4 && q.top >= r.bottom - 4) return false; // la suite de la page occupe déjà cette place
    }
    return true;
  }

  /** found : [{ el, top, bottom }]. Lectures d'abord, écritures ensuite : la page n'est recalculée qu'une fois, même avec un grand tableau. */
  function unstick(found) {
    const list = found.filter(({ el, top, bottom }) => {
      const port = top === 'auto' && bottom === 'auto' ? el : scrollportOf(el); // collant dans la largeur seulement : rien à faire
      const ours = st.sc.kind === 'doc' ? !port : port === st.sc.el || (!port && st.sc.el === document.body);
      if (!ours) st.asIs.add(el); // collé à une autre zone défilante, qui ne bouge pas pendant la capture
      return ours;
    });
    for (const { el } of list) {
      const saved = setStyles(el, { transition: 'none', top: 'auto', bottom: 'auto' });
      if (saved) st.sticky.set(el, saved);
    }
    const scenes = new Map();
    for (const { el } of list) {
      if (!st.sticky.has(el) || !isScene(el)) continue;
      scenes.set(el, st.sticky.get(el));
      st.sticky.delete(el);
      st.asIs.add(el);
    }
    putBack(scenes);
  }

  /* ── éléments accrochés à l'écran : en-têtes → 1re image, barres du bas → dernière, le reste jamais répété ── */

  // un ancêtre transformé « retient » ses éléments fixes, qui défilent alors avec la page : offsetParent vaut cet ancêtre
  const onScreen = (el) => !el.offsetParent;

  function inFixed(el) {
    for (let p = el; p; p = parentOf(p)) if (getComputedStyle(p).position === 'fixed' && onScreen(p)) return true;
    return false;
  }

  /** Rectangle réellement occupé : certains en-têtes fixes ont une hauteur nulle et débordent. */
  function boxOf(el) {
    const r = el.getBoundingClientRect();
    if (r.width >= 2 && r.height >= 2) return r;
    let box = null;
    let n = 0;
    for (const c of el.querySelectorAll('*')) {
      if (++n > 300) break;
      const q = c.getBoundingClientRect();
      if (q.width < 2 || q.height < 2) continue;
      if (!box) box = { left: q.left, top: q.top, right: q.right, bottom: q.bottom };
      else box = { left: Math.min(box.left, q.left), top: Math.min(box.top, q.top), right: Math.max(box.right, q.right), bottom: Math.max(box.bottom, q.bottom) };
    }
    return box && { ...box, width: box.right - box.left, height: box.bottom - box.top };
  }

  /** Fond de page fixe (image, vidéo, dégradé derrière le contenu) : il doit rester derrière chaque écran. */
  function isBackdrop(el, r, cs) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (r.width < vw * 0.9 || r.height < vh * 0.9) return false;
    if (parseInt(cs.zIndex, 10) < 0) return true;
    if (cs.pointerEvents === 'none') {
      const media = /^(canvas|video|img|svg|picture)$/;
      if (media.test(el.localName) || cs.backgroundImage !== 'none' || parseAlpha(cs.backgroundColor) > 0) return true;
      return [...el.children].some((c) => media.test(c.localName) && c.getBoundingClientRect().height >= vh * 0.8);
    }
    // du contenu ordinaire, qui défile, est-il dessiné par-dessus ?
    for (const fy of [0.2, 0.4, 0.6, 0.8]) {
      for (const fx of [0.25, 0.5, 0.75]) {
        const pile = document.elementsFromPoint(vw * fx, vh * fy);
        const i = pile.findIndex((e) => e === el || el.contains(e));
        if (i > 0 && pile.slice(0, i).some((e) => e !== document.body && e !== document.documentElement && !inFixed(e))) return true;
      }
    }
    return false;
  }

  function groupOf(el, first) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return null;
    if (st.sc.kind === 'el' && isWithin(st.sc.el, el)) return 'keep'; // coque d'application : elle contient la zone photographiée
    const r = boxOf(el);
    const vh = window.innerHeight;
    if (!r || r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= window.innerWidth) return null; // hors écran pour l'instant
    if (isBackdrop(el, r, cs)) return 'keep';
    if (!first) return st.flow.has(el) ? 'keep' : 'late'; // grande section épinglée pendant le défilement : c'est du contenu ; sinon, barre apparue en route
    const view = scrollerView(st.sc);
    const center = (r.top + r.bottom) / 2;
    return center > view.viewY + view.viewH * 0.55 && r.height < view.viewH * 0.7 ? 'bottoms' : 'tops';
  }

  /** Réexamine la page à chaque écran : une barre peut s'accrocher, ou apparaître, bien après le début. */
  function applyFixed({ first, last, hideAll }) {
    const fixed = [];
    const sticky = [];
    const imgs = [];
    const big = !st.flow && { w: window.innerWidth * 0.4, h: window.innerHeight * 0.4 };
    if (big) st.flow = new WeakSet();
    everyElement((el) => {
      if (el.localName === 'img') imgs.push(el);
      const cs = getComputedStyle(el);
      if (cs.position === 'fixed') fixed.push(el);
      else if (cs.position === 'sticky' && !st.sticky.has(el) && !st.asIs.has(el)) sticky.push({ el, top: cs.top, bottom: cs.bottom });
      if (big && cs.position !== 'fixed' && el.offsetHeight > big.h && el.offsetWidth > big.w) st.flow.add(el);
    });
    if (sticky.length) unstick(sticky);
    const known = (el) => st.tops.has(el) || st.bottoms.has(el) || st.late.has(el);
    for (const el of fixed) {
      if (known(el) || st.keep.has(el) || !onScreen(el)) continue;
      let p = parentOf(el);
      while (p && !known(p)) p = parentOf(p);
      if (p) continue; // déjà traité avec son ancêtre
      const g = groupOf(el, first);
      if (g) st[g].add(el);
    }
    const want = new Set(st.late);
    if (hideAll || !first) st.tops.forEach((el) => want.add(el));
    if (hideAll || !last) st.bottoms.forEach((el) => want.add(el));
    if (picked) want.forEach((el) => isWithin(picked, el) && want.delete(el));
    const back = new Map();
    st.hidden.forEach((saved, el) => {
      if (want.has(el)) return;
      back.set(el, saved);
      st.hidden.delete(el);
    });
    putBack(back);
    want.forEach((el) => {
      if (st.hidden.has(el)) return;
      const saved = setStyles(el, { transition: 'none', visibility: 'hidden', opacity: '0' });
      if (saved) st.hidden.set(el, saved);
    });
    wakeImages(imgs);
    return imgs;
  }

  /* ── images et apparitions ── */

  /** Images en chargement différé : on les demande tout de suite, sans attendre que l'écran arrive dessus. */
  function wakeImages(imgs) {
    for (const img of imgs) {
      if (img.loading !== 'lazy') continue;
      st.lazy.push(img);
      img.loading = 'eager';
    }
  }

  /** Laisse un peu de temps aux images de cet écran. Le total est plafonné : une image qui ne vient jamais ne bloque pas la capture. */
  async function settleImages(imgs) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const wait = [];
    for (const img of imgs) {
      if (img.complete && !img.naturalWidth) continue; // image cassée ou vide
      const r = img.getBoundingClientRect();
      if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
      wait.push(img.decode().catch(() => {}));
    }
    if (!wait.length || st.imgBudget <= 0) return;
    const t0 = performance.now();
    await Promise.race([Promise.all(wait), sleep(Math.min(2500, st.imgBudget)), st.stopped]);
    const spent = performance.now() - t0;
    if (spent > 60) st.imgBudget -= spent;
  }

  /** Termine les apparitions en cours (fondus, glissements) : sinon les blocs « révélés » au défilement sont pris à moitié transparents. */
  function finishAnimations() {
    let n = 0;
    for (const a of document.getAnimations()) {
      try {
        if (a.playState !== 'running' || a.timeline !== document.timeline) continue;
        const end = a.effect && a.effect.getComputedTiming().endTime;
        if (!(end > 0) || end > 3000) continue; // animation sans fin ou très longue : on n'y touche pas
        a.finish();
        n++;
      } catch {
        /* animation impossible à terminer */
      }
    }
    return n;
  }

  /* ── étapes de la capture, appelées par background.js ── */

  async function fullPrepare(opts) {
    const region = !!(opts && opts.region);
    const target = region ? picked : null;
    if (st) await fullRestore();
    picked = target;
    closeUi();
    closeToast();
    const clean = !!(opts && opts.clean);
    const cleaned = clean ? cleanApply() : 0;
    const prev = { x: window.scrollX, y: window.scrollY };
    const smooth = new Map();
    for (const el of [document.documentElement, document.body]) if (el) smooth.set(el, setStyles(el, { 'scroll-behavior': 'auto' }));
    const sc = region ? { kind: 'doc' } : pickScroller();
    st = {
      sc,
      prev,
      smooth,
      prevEl: sc.kind === 'el' ? sc.el.scrollTop : 0,
      startX: window.scrollX,
      clean,
      cleaned,
      tops: new Set(),
      bottoms: new Set(),
      late: new Set(),
      keep: new Set(),
      flow: null,
      hidden: new Map(),
      sticky: new Map(),
      asIs: new WeakSet(),
      lazy: [],
      imgBudget: 15000,
      stop: false,
    };
    st.stopped = new Promise((r) => (st.onStop = r));
    st.onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      fullStop();
    };
    window.addEventListener('keydown', st.onKey, true);
    return fullInfo();
  }

  /** Échap, ou « Arrêter » dans le popup : on garde ce qui est déjà capturé. */
  function fullStop() {
    if (!st) return { stopping: false };
    st.stop = true;
    st.onStop();
    return { stopping: true };
  }

  function fullInfo() {
    const view = scrollerView(st.sc);
    const m = metrics();
    return { ...m, scroller: st.sc.kind, ...view, cleaned: st.cleaned, stop: st.stop };
  }

  /** Fait défiler jusqu'en bas (une fois) pour déclencher le chargement différé, puis revient en haut. */
  async function fullPreload(msg) {
    const sc = st.sc;
    const max = (msg && msg.maxH) || Infinity;
    showToast({ text: 'Préparation de la page…', key: 'Échap pour arrêter' });
    try {
      await Promise.race([document.fonts.ready, sleep(800)]);
    } catch {
      /* ignore */
    }
    const images = () => {
      const list = [];
      everyElement((el) => el.localName === 'img' && list.push(el));
      return list;
    };
    wakeImages(images());
    let y = 0;
    for (let guard = 0; guard < 140 && !st.stop; guard++) {
      const view = scrollerView(sc);
      if (y + view.viewH >= Math.min(view.totalH, max) - 2) break;
      y += Math.max(240, view.viewH - 60);
      setScroll(sc, y);
      await sleep(95);
    }
    if (!st.stop) await sleep(260);
    setScroll(sc, 0);
    await raf2();
    // dernières images encore en route : quelques secondes au plus
    const late = images();
    wakeImages(late);
    for (let t = 0; t < 3000 && !st.stop && late.some((i) => !i.complete); t += 120) await sleep(120);
    closeToast();
    await raf2();
    await sleep(120);
    return fullClassify();
  }

  /** Repère les éléments fixes et décolle les éléments collants, avant tout masquage. */
  function fullClassify() {
    finishAnimations();
    if (st.clean) st.cleaned = cleanApply(); // le défilement de préparation a pu faire surgir une fenêtre
    applyFixed({ first: true, last: true });
    const info = fullInfo();
    if (picked && picked.isConnected) {
      const v = visibleRect(picked); // sa place a pu changer : un bloc collant vient d'être remis à la sienne
      info.picked = { x: v.x, y: v.y + window.scrollY, w: v.w, h: v.h };
    }
    return info;
  }

  async function fullScroll(msg) {
    const state = () => {
      const view = scrollerView(st.sc);
      return { y: getScroll(st.sc), totalH: view.totalH, viewH: view.viewH, stop: st.stop };
    };
    if (st.stop) return state();
    setScroll(st.sc, msg.y);
    await raf2();
    finishAnimations();
    await settleImages(applyFixed(msg));
    await raf2();
    await sleep(msg.settle == null ? 90 : msg.settle);
    if (finishAnimations()) await raf2();
    return state();
  }

  async function fullRestore() {
    closeToast();
    if (st) {
      window.removeEventListener('keydown', st.onKey, true);
      putBack(st.hidden);
      putBack(st.sticky);
      st.lazy.forEach((img) => (img.loading = 'lazy'));
      if (st.sc.kind === 'el') st.sc.el.scrollTop = st.prevEl;
      window.scrollTo({ top: st.prev.y, left: st.prev.x, behavior: 'instant' });
      putBack(st.smooth);
      st = null;
    }
    picked = null;
    cleanRestore();
    return { restored: true };
  }

  /* ═══════════════ interface injectée (Shadow DOM fermé) ═══════════════ */

  function makeHost(name, interactive) {
    const host = document.createElement('div');
    host.setAttribute('data-snappage', name);
    host.style.cssText = `all:initial !important;position:fixed !important;left:0 !important;top:0 !important;width:100vw !important;height:100vh !important;z-index:2147483647 !important;pointer-events:${interactive ? 'auto' : 'none'} !important;contain:strict !important;`;
    const root = host.attachShadow({ mode: 'closed' });
    (document.documentElement || document.body).appendChild(host);
    return { host, root };
  }

  function addCss(root, css) {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      root.adoptedStyleSheets = [sheet];
    } catch {
      const s = document.createElement('style');
      s.textContent = css;
      root.appendChild(s);
    }
  }

  const FONT = `"Inter","Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif`;

  /* ═══════════════ petit message dans la page ═══════════════ */

  let toastUi = null;

  function closeToast() {
    if (!toastUi) return;
    const t = toastUi;
    toastUi = null;
    t.destroy();
  }

  /** Une ligne en haut de la page : préparation, annulation, erreur. Jamais affichée pendant une prise de vue. */
  function showToast({ text, key = '', kind = '', ms = 0 }) {
    closeToast();
    const { host, root } = makeHost('toast', false);
    addCss(
      root,
      `
      .t{position:fixed;left:50%;top:16px;transform:translateX(-50%);max-width:min(560px,calc(100vw - 32px));box-sizing:border-box;display:flex;gap:10px;align-items:center;background:${BRAND.ink};color:#fff;font:600 13px/1.4 ${FONT};padding:10px 16px;border-radius:18px;box-shadow:0 8px 24px rgba(0,0,0,.35)}
      .t b{color:${BRAND.yellow};font-weight:800}
      .t i{font-style:normal;white-space:nowrap;background:rgba(255,255,255,.14);border-radius:6px;padding:2px 8px;font-size:11.5px}
      .t.err{background:#7F1D1D}
    `
    );
    const box = document.createElement('div');
    box.className = 't ' + kind;
    box.setAttribute('role', 'status');
    const name = document.createElement('b');
    name.textContent = 'SnapPage';
    const line = document.createElement('span');
    line.textContent = text;
    box.append(name, line);
    if (key) {
      const k = document.createElement('i');
      k.textContent = key;
      box.append(k);
    }
    root.append(box);
    let timer = 0;
    const arm = () => {
      if (ms && !timer && document.visibilityState === 'visible') timer = setTimeout(closeToast, ms); // le temps ne court que si la page est à l'écran
    };
    document.addEventListener('visibilitychange', arm);
    arm();
    toastUi = {
      destroy() {
        clearTimeout(timer);
        document.removeEventListener('visibilitychange', arm);
        host.remove();
      },
    };
  }

  /* ═══════════════ sélection libre ═══════════════ */

  let activeUi = null; // { destroy() } — une seule surcouche à la fois

  function closeUi() {
    if (activeUi) {
      const u = activeUi;
      activeUi = null;
      try {
        u.destroy();
      } catch {
        /* ignore */
      }
    }
  }

  function send(msg) {
    try {
      chrome.runtime.sendMessage({ sp: 1, ...msg }).catch(() => {});
    } catch {
      /* contexte d'extension invalidé (extension rechargée) */
    }
  }

  async function startSelection(msg) {
    closeUi();
    closeToast();
    const img = new Image();
    img.src = msg.shot;
    await img.decode();
    const innerW = msg.innerW;
    const innerH = msg.innerH;
    const dpr = window.devicePixelRatio || 1;
    const snap = (r) => (Math.abs(r - dpr) / dpr < 0.003 ? dpr : r); // cf. background.js : rapport exact quand il est proche du dpr
    const sx = snap(img.naturalWidth / innerW);
    const sy = snap(img.naturalHeight / innerH);
    const maxW = msg.clientW || innerW; // la barre de défilement n'est pas capturable
    const shotCanvas = document.createElement('canvas');
    shotCanvas.width = img.naturalWidth;
    shotCanvas.height = img.naturalHeight;
    const sctx = shotCanvas.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(img, 0, 0);

    const { host, root } = makeHost('selection', true);
    addCss(
      root,
      `
      *{box-sizing:border-box}
      .stage{position:fixed;left:0;top:0;width:100vw;height:100vh;overflow:hidden;cursor:crosshair;user-select:none;-webkit-user-select:none;touch-action:none;font-family:${FONT}}
      .shot{position:absolute;left:0;top:0;width:${innerW}px;height:${innerH}px;max-width:none;display:block;pointer-events:none}
      .dim{position:absolute;inset:0;background:rgba(15,23,42,.38);pointer-events:none}
      .sel{position:absolute;display:none;box-shadow:0 0 0 100vmax rgba(15,23,42,.58);outline:2px dashed ${BRAND.yellow};outline-offset:0;cursor:move}
      .h{position:absolute;width:11px;height:11px;margin:-5.5px 0 0 -5.5px;background:#fff;border:2px solid ${BRAND.blue};border-radius:3px}
      .dims{position:absolute;left:0;top:-30px;white-space:nowrap;background:${BRAND.ink};color:${BRAND.yellow};font:700 12px/1 ${FONT};padding:6px 9px;border-radius:999px;pointer-events:none;box-shadow:0 4px 14px rgba(0,0,0,.3)}
      .hint{position:absolute;left:50%;top:16px;transform:translateX(-50%);background:rgba(15,23,42,.92);color:#fff;font:600 13px/1.2 ${FONT};padding:10px 16px;border-radius:999px;display:flex;gap:10px;align-items:center;pointer-events:none;box-shadow:0 8px 24px rgba(0,0,0,.35)}
      .hint b{color:${BRAND.yellow}}
      .hint i{font-style:normal;background:rgba(255,255,255,.14);border-radius:6px;padding:2px 7px;font-size:11px}
      .loupe{position:absolute;display:none;width:132px;pointer-events:none;border-radius:14px;overflow:hidden;background:#fff;box-shadow:0 10px 30px rgba(0,0,0,.45);border:2px solid #fff}
      .loupe canvas{display:block;width:128px;height:128px;image-rendering:pixelated}
      .loupe .cx{position:absolute;left:0;top:0;width:128px;height:128px;pointer-events:none}
      .loupe .cx:before,.loupe .cx:after{content:"";position:absolute;background:${BRAND.yellow};opacity:.9}
      .loupe .cx:before{left:60px;top:0;width:8px;height:128px;background:none;border-left:1px solid ${BRAND.yellow};border-right:1px solid ${BRAND.yellow}}
      .loupe .cx:after{top:60px;left:0;height:8px;width:128px;background:none;border-top:1px solid ${BRAND.yellow};border-bottom:1px solid ${BRAND.yellow}}
      .loupe .lbl{background:${BRAND.ink};color:#fff;font:600 11px/1.3 ${FONT};padding:5px 8px;display:flex;justify-content:space-between;gap:8px}
      .loupe .sw{display:inline-block;width:10px;height:10px;border-radius:3px;border:1px solid #fff;margin-right:5px;vertical-align:-1px}
      .bar{position:absolute;display:none;gap:8px;padding:6px;background:rgba(15,23,42,.94);border-radius:999px;box-shadow:0 8px 24px rgba(0,0,0,.4);cursor:default}
      .bar button{all:unset;cursor:pointer;font:700 13px/1 ${FONT};padding:10px 16px;border-radius:999px;color:#fff;display:inline-flex;gap:8px;align-items:center}
      .bar button:hover{background:rgba(255,255,255,.14)}
      .bar button.go{background:${BRAND.yellow};color:${BRAND.ink}}
      .bar button.go:hover{background:#ffd23d}
      .bar kbd{font:600 11px/1 ${FONT};opacity:.7}
    `
    );
    const stage = document.createElement('div');
    stage.className = 'stage';
    stage.innerHTML = `
      <img class="shot" alt="">
      <div class="dim"></div>
      <div class="sel">
        <div class="dims"></div>
        ${['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((p) => `<i class="h" data-h="${p}"></i>`).join('')}
      </div>
      <div class="hint"><b>Dessinez un cadre</b><span>puis <i>Entrée</i> pour capturer</span><i>Échap</i></div>
      <div class="loupe"><canvas width="128" height="128"></canvas><div class="cx"></div><div class="lbl"><span class="pos"></span><span class="col"></span></div></div>
      <div class="bar"><button data-a="cancel">Annuler <kbd>Échap</kbd></button><button class="go" data-a="go">Capturer <kbd>↵</kbd></button></div>
    `;
    root.appendChild(stage);
    stage.querySelector('.shot').src = msg.shot;

    const $ = (s) => stage.querySelector(s);
    const selEl = $('.sel');
    const dimsEl = $('.dims');
    const dimEl = $('.dim');
    const hintEl = $('.hint');
    const loupe = $('.loupe');
    const lcv = loupe.querySelector('canvas');
    const lctx = lcv.getContext('2d');
    lctx.imageSmoothingEnabled = false;
    const barEl = $('.bar');
    const posEl = loupe.querySelector('.pos');
    const colEl = loupe.querySelector('.col');

    let rect = null; // { x, y, w, h } en px CSS (viewport)
    let mode = 'idle'; // idle | drawing | ready | moving | resizing
    let anchor = null;
    let drag = null;
    let finished = false;

    const MIN = 4;
    const bound = (r) => {
      const x = clamp(r.x, 0, maxW - 1);
      const y = clamp(r.y, 0, innerH - 1);
      return { x, y, w: clamp(r.w, 1, maxW - x), h: clamp(r.h, 1, innerH - y) };
    };

    function layout() {
      if (!rect) {
        selEl.style.display = 'none';
        barEl.style.display = 'none';
        dimEl.style.display = 'block';
        return;
      }
      dimEl.style.display = 'none';
      selEl.style.display = 'block';
      Object.assign(selEl.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' });
      const hp = {
        nw: [0, 0], n: [50, 0], ne: [100, 0], e: [100, 50], se: [100, 100], s: [50, 100], sw: [0, 100], w: [0, 50],
      };
      selEl.querySelectorAll('.h').forEach((h) => {
        const [px, py] = hp[h.dataset.h];
        h.style.left = px + '%';
        h.style.top = py + '%';
        h.style.cursor = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' }[h.dataset.h];
        h.style.display = mode === 'drawing' ? 'none' : 'block';
      });
      dimsEl.textContent = `${Math.round(rect.w * sx)} × ${Math.round(rect.h * sy)} px`;
      dimsEl.style.top = rect.y < 40 ? 'auto' : '-30px';
      dimsEl.style.bottom = rect.y < 40 ? '-30px' : 'auto';
      if (mode === 'ready') {
        barEl.style.display = 'flex';
        const bw = 250;
        let bx = rect.x + rect.w - bw;
        let by = rect.y + rect.h + 14;
        if (by + 52 > innerH) by = Math.max(10, rect.y - 62);
        if (rect.y + rect.h + 14 + 52 > innerH && rect.y < 70) by = rect.y + rect.h - 62;
        bx = clamp(bx, 8, Math.max(8, maxW - bw - 8));
        Object.assign(barEl.style, { left: bx + 'px', top: by + 'px' });
      } else {
        barEl.style.display = 'none';
      }
    }

    function updateLoupe(cx, cy) {
      if (mode === 'ready' && !drag) {
        loupe.style.display = 'none';
        return;
      }
      const px = clamp(Math.round(cx * sx), 0, shotCanvas.width - 1);
      const py = clamp(Math.round(cy * sy), 0, shotCanvas.height - 1);
      loupe.style.display = 'block';
      lctx.clearRect(0, 0, 128, 128);
      lctx.fillStyle = '#fff';
      lctx.fillRect(0, 0, 128, 128);
      lctx.drawImage(shotCanvas, px - 8, py - 8, 16, 16, 0, 0, 128, 128);
      let col = '';
      try {
        const d = sctx.getImageData(px, py, 1, 1).data;
        col = '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
        colEl.innerHTML = `<span class="sw" style="background:${col}"></span>${col}`;
      } catch {
        colEl.textContent = '';
      }
      posEl.textContent = `${px}, ${py}`;
      const lw = 136;
      const lh = 160;
      let lx = cx + 22;
      let ly = cy + 22;
      if (lx + lw > innerW) lx = cx - lw - 22;
      if (ly + lh > innerH) ly = cy - lh - 22;
      Object.assign(loupe.style, { left: Math.max(4, lx) + 'px', top: Math.max(4, ly) + 'px' });
    }

    const pt = (e) => ({ x: clamp(e.clientX, 0, maxW), y: clamp(e.clientY, 0, innerH) });
    const hitHandle = (e) => {
      const t = e.composedPath && e.composedPath()[0];
      return t && t.dataset && t.dataset.h ? t.dataset.h : null;
    };

    function onDown(e) {
      if (e.button !== 0) return;
      if (e.target.closest && e.target.closest('.bar')) return; // laisser les boutons gérer le clic
      e.preventDefault();
      stage.setPointerCapture && stage.setPointerCapture(e.pointerId);
      const p = pt(e);
      const h = mode === 'ready' ? hitHandle(e) : null;
      if (h) {
        mode = 'resizing';
        drag = { h, start: { ...rect }, p0: p };
        hintEl.style.display = 'none';
      } else if (mode === 'ready' && rect && p.x >= rect.x && p.x <= rect.x + rect.w && p.y >= rect.y && p.y <= rect.y + rect.h) {
        mode = 'moving';
        drag = { start: { ...rect }, p0: p };
      } else {
        mode = 'drawing';
        anchor = p;
        rect = { x: p.x, y: p.y, w: 1, h: 1 };
        drag = { p0: p };
        hintEl.style.display = 'none';
      }
      layout();
      updateLoupe(p.x, p.y);
    }

    function onMove(e) {
      const p = pt(e);
      if (mode === 'drawing') {
        rect = bound({ x: Math.min(anchor.x, p.x), y: Math.min(anchor.y, p.y), w: Math.abs(p.x - anchor.x), h: Math.abs(p.y - anchor.y) });
        if (e.shiftKey) {
          const s = Math.max(rect.w, rect.h);
          rect = bound({ x: p.x < anchor.x ? anchor.x - s : anchor.x, y: p.y < anchor.y ? anchor.y - s : anchor.y, w: s, h: s });
        }
      } else if (mode === 'moving') {
        const dx = p.x - drag.p0.x;
        const dy = p.y - drag.p0.y;
        const r0 = drag.start;
        rect = { x: clamp(r0.x + dx, 0, maxW - r0.w), y: clamp(r0.y + dy, 0, innerH - r0.h), w: r0.w, h: r0.h };
      } else if (mode === 'resizing') {
        const r0 = drag.start;
        let x0 = r0.x;
        let y0 = r0.y;
        let x1 = r0.x + r0.w;
        let y1 = r0.y + r0.h;
        const h = drag.h;
        if (h.includes('w')) x0 = p.x;
        if (h.includes('e')) x1 = p.x;
        if (h.includes('n')) y0 = p.y;
        if (h.includes('s')) y1 = p.y;
        rect = bound({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) });
      }
      layout();
      if (mode !== 'idle') updateLoupe(p.x, p.y);
      else updateLoupe(p.x, p.y);
    }

    function onUp(e) {
      if (mode === 'drawing') {
        if (rect.w < MIN || rect.h < MIN) {
          rect = null;
          mode = 'idle';
          hintEl.style.display = 'flex';
        } else mode = 'ready';
      } else if (mode === 'moving' || mode === 'resizing') mode = 'ready';
      drag = null;
      layout();
      const p = pt(e);
      if (mode === 'ready') loupe.style.display = 'none';
      else updateLoupe(p.x, p.y);
    }

    function onHover(e) {
      if (mode === 'ready' || mode === 'idle') updateLoupe(e.clientX, e.clientY);
    }

    function cancel() {
      if (finished) return;
      finished = true;
      closeUi();
      send({ type: 'selection:cancel' });
    }

    function confirm() {
      if (finished || !rect || mode !== 'ready') return;
      finished = true;
      const cx = Math.round(rect.x * sx);
      const cy = Math.round(rect.y * sy);
      const cw = Math.max(1, Math.min(shotCanvas.width - cx, Math.round(rect.w * sx)));
      const ch = Math.max(1, Math.min(shotCanvas.height - cy, Math.round(rect.h * sy)));
      const out = document.createElement('canvas');
      out.width = cw;
      out.height = ch;
      out.getContext('2d').drawImage(shotCanvas, cx, cy, cw, ch, 0, 0, cw, ch);
      const dataUrl = out.toDataURL('image/png');
      closeUi();
      send({
        type: 'selection:done',
        dataUrl,
        width: cw,
        height: ch,
        scale: sx,
        rect: { ...rect },
        page: { url: msg.url, title: msg.title },
      });
    }

    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        cancel();
      } else if (e.key === 'Enter' && mode === 'ready') {
        e.preventDefault();
        e.stopImmediatePropagation();
        confirm();
      } else if ((e.key === 'a' || e.key === 'A') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        rect = { x: 0, y: 0, w: maxW, h: innerH };
        mode = 'ready';
        hintEl.style.display = 'none';
        layout();
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && rect) {
        e.preventDefault();
        rect = null;
        mode = 'idle';
        hintEl.style.display = 'flex';
        layout();
      } else if (mode === 'ready' && rect && /^Arrow(Left|Right|Up|Down)$/.test(e.key)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const d = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0;
        const dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0;
        if (e.altKey) rect = bound({ ...rect, w: rect.w + dx, h: rect.h + dy });
        else rect = { ...rect, x: clamp(rect.x + dx, 0, maxW - rect.w), y: clamp(rect.y + dy, 0, innerH - rect.h) };
        layout();
      }
    }

    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onUp);
    stage.addEventListener('pointerleave', () => {
      if (!drag) loupe.style.display = 'none';
    });
    stage.addEventListener('mousemove', onHover);
    stage.addEventListener('dblclick', () => confirm());
    stage.addEventListener('contextmenu', (e) => e.preventDefault());
    barEl.addEventListener('click', (e) => {
      const a = e.target.closest('button');
      if (!a) return;
      if (a.dataset.a === 'go') confirm();
      else cancel();
    });
    window.addEventListener('keydown', onKey, true);

    layout();
    activeUi = {
      destroy() {
        window.removeEventListener('keydown', onKey, true);
        host.remove();
        cleanRestore();
      },
    };
    return { started: true };
  }

  /* ═══════════════ élément au survol ═══════════════ */

  function deepElementAt(x, y) {
    let el = document.elementFromPoint(x, y);
    // traverse les shadow DOM ouverts
    for (let guard = 0; el && el.shadowRoot && guard < 8; guard++) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  function visibleRect(el) {
    // rectangle de l'élément réellement visible : on le recoupe avec les ancêtres qui masquent leur débordement
    const r0 = el.getBoundingClientRect();
    let x0 = r0.left;
    let y0 = r0.top;
    let x1 = r0.right;
    let y1 = r0.bottom;
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (/(hidden|auto|scroll|clip)/.test(cs.overflow + cs.overflowX + cs.overflowY)) {
        const pr = p.getBoundingClientRect();
        x0 = Math.max(x0, pr.left);
        y0 = Math.max(y0, pr.top);
        x1 = Math.min(x1, pr.right);
        y1 = Math.min(y1, pr.bottom);
      }
    }
    return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0), full: r0 };
  }

  function elLabel(el) {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id.slice(0, 24);
    else if (el.classList && el.classList.length) s += '.' + [...el.classList].slice(0, 2).map((c) => c.slice(0, 20)).join('.');
    return s;
  }

  async function startElement(msg) {
    closeUi();
    closeToast();
    picked = null;
    const { host, root } = makeHost('element', false);
    addCss(
      root,
      `
      *{box-sizing:border-box}
      .hl{position:fixed;display:none;border:2px solid ${BRAND.yellow};background:rgba(45,91,255,.14);outline:1px dashed rgba(15,23,42,.35);outline-offset:-3px;border-radius:2px;box-shadow:0 0 0 1px rgba(255,255,255,.65)}
      .tag{position:fixed;display:none;background:${BRAND.ink};color:#fff;font:600 12px/1 ${FONT};padding:6px 9px;border-radius:8px;white-space:nowrap;box-shadow:0 6px 18px rgba(0,0,0,.35)}
      .tag b{color:${BRAND.yellow}}
      .hint{position:fixed;left:50%;top:16px;transform:translateX(-50%);background:rgba(15,23,42,.94);color:#fff;font:600 13px/1.2 ${FONT};padding:10px 16px;border-radius:999px;display:flex;gap:10px;align-items:center;box-shadow:0 8px 24px rgba(0,0,0,.35)}
      .hint b{color:${BRAND.yellow}}
      .hint i{font-style:normal;background:rgba(255,255,255,.14);border-radius:6px;padding:2px 7px;font-size:11px}
    `
    );
    const hl = document.createElement('div');
    hl.className = 'hl';
    const tag = document.createElement('div');
    tag.className = 'tag';
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.innerHTML = '<b>Survolez un élément</b><span>clic pour capturer</span><i>↑ parent</i><i>↓ enfant</i><i>Échap</i>';
    root.append(hl, tag, hint);

    let cur = null;
    let stack = [];
    let lastPt = { x: 0, y: 0 };
    let finished = false;

    function show(el) {
      cur = el;
      if (!el) {
        hl.style.display = 'none';
        tag.style.display = 'none';
        return;
      }
      const v = visibleRect(el);
      Object.assign(hl.style, { display: 'block', left: v.x + 'px', top: v.y + 'px', width: v.w + 'px', height: v.h + 'px' });
      tag.textContent = '';
      const b = document.createElement('b'); // textContent : les noms d'id/classes viennent de la page, jamais en innerHTML
      b.textContent = elLabel(el);
      tag.append(b, `  ${Math.round(v.w)} × ${Math.round(v.h)}`);
      tag.style.display = 'block';
      let ty = v.y - 30;
      if (ty < 4) ty = Math.min(window.innerHeight - 28, v.y + 6);
      Object.assign(tag.style, { left: clamp(v.x, 4, window.innerWidth - 220) + 'px', top: ty + 'px' });
    }

    const swallow = (e) => {
      if (e.target && e.target.closest && e.target.closest('[data-snappage]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };

    function onMove(e) {
      lastPt = { x: e.clientX, y: e.clientY };
      const el = deepElementAt(e.clientX, e.clientY);
      if (el && el !== cur) {
        stack = [];
        show(el);
      }
    }

    async function pick(e) {
      if (finished) return;
      swallow(e);
      if (!cur) return;
      finished = true;
      const v = visibleRect(cur);
      if (inFixed(cur)) {
        // bloc accroché à l'écran : il ne défile pas, on prend ce qu'on en voit
        const vi = viewportIntersection({ left: v.x, top: v.y, right: v.x + v.w, bottom: v.y + v.h });
        Object.assign(v, { x: vi.x0, y: vi.y0, w: vi.w, h: vi.h });
      }
      picked = cur;
      cleanupListeners();
      closeUi();
      await raf2();
      await sleep(70);
      send({
        type: 'element:picked',
        rect: { x: v.x, y: v.y, w: v.w, h: v.h },
        full: { x: v.full.left, y: v.full.top, w: v.full.width, h: v.full.height },
        scroll: { x: window.scrollX, y: window.scrollY },
        label: elLabel(cur),
        m: metrics(),
      });
    }

    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        finished = true;
        cleanupListeners();
        closeUi();
        cleanRestore();
        send({ type: 'element:cancel' });
      } else if (e.key === 'ArrowUp' || e.key === '[') {
        e.preventDefault();
        e.stopImmediatePropagation();
        const p = cur && cur.parentElement;
        if (p && p !== document.documentElement) {
          stack.push(cur);
          show(p);
        }
      } else if (e.key === 'ArrowDown' || e.key === ']') {
        e.preventDefault();
        e.stopImmediatePropagation();
        const c = stack.pop();
        if (c) show(c);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopImmediatePropagation();
        pick(e);
      }
    }

    const swallowTypes = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'auxclick', 'dblclick', 'contextmenu', 'dragstart'];
    function cleanupListeners() {
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('click', pick, true);
      window.removeEventListener('keydown', onKey, true);
      swallowTypes.forEach((t) => window.removeEventListener(t, swallow, true));
    }
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('click', pick, true);
    window.addEventListener('keydown', onKey, true);
    swallowTypes.forEach((t) => window.addEventListener(t, swallow, true));
    const cursorStyle = document.createElement('style');
    cursorStyle.setAttribute('data-snappage', 'cursor');
    cursorStyle.textContent = '*{cursor:crosshair !important}';
    (document.head || document.documentElement).appendChild(cursorStyle);

    activeUi = {
      destroy() {
        cleanupListeners();
        cursorStyle.remove();
        host.remove();
      },
    };
    // premier survol si la souris est déjà sur la page
    return { started: true };
  }

  /* ═══════════════ messages ═══════════════ */

  const handlers = {
    ping: async () => ({ ok: true }),
    metrics: async () => metrics(),
    ready: async () => {
      const open = activeUi || toastUi;
      closeUi();
      closeToast();
      if (open) await raf2(); // le temps qu'ils disparaissent vraiment de l'écran
      return {};
    },
    toast: async (m) => {
      showToast(m);
      return {};
    },
    'clean:apply': async () => ({ cleaned: cleanApply() }),
    'clean:restore': async () => {
      cleanRestore();
      return {};
    },
    'full:prepare': (m) => fullPrepare(m),
    'full:preload': (m) => fullPreload(m),
    'full:classify': async () => fullClassify(),
    'full:scroll': (m) => fullScroll(m),
    'full:stop': async () => fullStop(),
    'full:restore': () => fullRestore(),
    'selection:start': (m) => startSelection(m),
    'element:start': async (m) => {
      if (m.clean) cleanApply();
      return startElement(m);
    },
    'ui:close': async () => {
      closeUi();
      cleanRestore();
      return {};
    },
  };

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.sp !== 1 || !handlers[msg.type]) return false;
    Promise.resolve()
      .then(() => handlers[msg.type](msg))
      .then((r) => sendResponse({ ok: true, ...(r || {}) }))
      .catch((e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
    return true;
  });
})();
