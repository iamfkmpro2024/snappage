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

  function cleanApply() {
    if (cleanState) return cleanState.els.length;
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
    const style = document.createElement('style');
    style.setAttribute('data-snappage', 'clean');
    style.textContent = '[data-snappage-clean]{visibility:hidden !important;opacity:0 !important;pointer-events:none !important;transition:none !important}';
    (document.head || document.documentElement).appendChild(style);
    list.forEach((e) => e.setAttribute('data-snappage-clean', '1'));
    cleanState = { els: list, style };
    return list.length;
  }

  function cleanRestore() {
    if (!cleanState) return;
    cleanState.els.forEach((e) => e.removeAttribute('data-snappage-clean'));
    cleanState.style.remove();
    cleanState = null;
  }

  /* ═══════════════ défilement + éléments fixes (page complète) ═══════════════ */

  let st = null;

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

  function hide(el, rec) {
    rec.push({
      el,
      vis: el.style.getPropertyValue('visibility'),
      visP: el.style.getPropertyPriority('visibility'),
      tr: el.style.getPropertyValue('transition'),
      trP: el.style.getPropertyPriority('transition'),
    });
  }

  function classifyFixed(sc, view) {
    // éléments fixes/collants à ne montrer qu'une fois : en haut → 1re image, en bas → dernière image
    const tops = [];
    const bottoms = [];
    const all = [];
    if (!document.body) return { tops, bottoms };
    const vh = window.innerHeight;
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest('[data-snappage]')) continue;
      const cs = getComputedStyle(el);
      const pos = cs.position;
      if (pos !== 'fixed' && pos !== 'sticky') continue;
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (sc.kind === 'el' && sc.el.contains(el) === false && pos === 'sticky') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      if (r.bottom < 0 || r.top > vh) continue;
      if (all.some((a) => a.contains(el))) continue;
      // un élément collant n'est gênant que s'il se trouve dans le haut de la zone (en-tête, barre de navigation)
      if (pos === 'sticky' && r.top > view.viewY + view.viewH * 0.35) continue;
      all.push(el);
      const center = (r.top + r.bottom) / 2;
      const group = center > view.viewY + view.viewH * 0.55 && r.height < view.viewH * 0.7 ? bottoms : tops;
      group.push(el);
    }
    return { tops, bottoms };
  }

  const fixedSaved = [];

  function applyFixed(first, last, all) {
    const hideSet = [];
    if (all) hideSet.push(...st.tops, ...st.bottoms);
    else {
      if (!first) hideSet.push(...st.tops);
      if (!last) hideSet.push(...st.bottoms);
    }
    // restaure puis réapplique : l'état est toujours dérivé du numéro d'image
    restoreFixed();
    hideSet.forEach((el) => hide(el, fixedSaved));
    fixedSaved.forEach((r) => {
      r.el.style.setProperty('visibility', 'hidden', 'important');
      r.el.style.setProperty('transition', 'none', 'important');
    });
  }

  function restoreFixed() {
    while (fixedSaved.length) {
      const r = fixedSaved.pop();
      r.vis ? r.el.style.setProperty('visibility', r.vis, r.visP) : r.el.style.removeProperty('visibility');
      r.tr ? r.el.style.setProperty('transition', r.tr, r.trP) : r.el.style.removeProperty('transition');
    }
  }

  async function fullPrepare(opts) {
    if (st) await fullRestore();
    const cleaned = opts && opts.clean ? cleanApply() : 0;
    const de = document.documentElement;
    const prev = { x: window.scrollX, y: window.scrollY, behavior: de.style.getPropertyValue('scroll-behavior'), behaviorP: de.style.getPropertyPriority('scroll-behavior') };
    de.style.setProperty('scroll-behavior', 'auto', 'important');
    if (document.body) {
      prev.bodyBehavior = document.body.style.getPropertyValue('scroll-behavior');
      prev.bodyBehaviorP = document.body.style.getPropertyPriority('scroll-behavior');
      document.body.style.setProperty('scroll-behavior', 'auto', 'important');
    }
    const sc = opts && opts.region ? { kind: 'doc' } : pickScroller();
    st = { sc, prev, prevEl: sc.kind === 'el' ? sc.el.scrollTop : 0, startX: window.scrollX, tops: [], bottoms: [], cleaned };
    return fullInfo();
  }

  function fullInfo() {
    const view = scrollerView(st.sc);
    const m = metrics();
    return { ...m, scroller: st.sc.kind, ...view, cleaned: st.cleaned };
  }

  /** Fait défiler jusqu'en bas (une fois) pour déclencher le chargement différé, puis revient en haut. */
  async function fullPreload() {
    const sc = st.sc;
    try {
      await Promise.race([document.fonts.ready, sleep(800)]);
    } catch {
      /* ignore */
    }
    let y = 0;
    for (let guard = 0; guard < 110; guard++) {
      const view = scrollerView(sc);
      if (y + view.viewH >= view.totalH - 2) break;
      y += Math.max(240, view.viewH - 60);
      setScroll(sc, y);
      await sleep(95);
    }
    await sleep(260);
    setScroll(sc, 0);
    await raf2();
    await sleep(120);
    return fullClassify();
  }

  /** Repère les éléments fixes / collants (avant tout masquage) : en-têtes → 1re image, barres du bas → dernière. */
  function fullClassify() {
    const cls = classifyFixed(st.sc, scrollerView(st.sc));
    st.tops = cls.tops;
    st.bottoms = cls.bottoms;
    return fullInfo();
  }

  async function fullScroll(msg) {
    setScroll(st.sc, msg.y);
    await raf2();
    applyFixed(!!msg.first, !!msg.last, !!msg.hideAll);
    await raf2();
    await sleep(msg.settle == null ? 90 : msg.settle);
    const view = scrollerView(st.sc);
    return { y: getScroll(st.sc), totalH: view.totalH, viewH: view.viewH };
  }

  async function fullRestore() {
    restoreFixed();
    if (st) {
      const de = document.documentElement;
      st.prev.behavior ? de.style.setProperty('scroll-behavior', st.prev.behavior, st.prev.behaviorP) : de.style.removeProperty('scroll-behavior');
      if (document.body) {
        if (st.prev.bodyBehavior) document.body.style.setProperty('scroll-behavior', st.prev.bodyBehavior, st.prev.bodyBehaviorP);
        else document.body.style.removeProperty('scroll-behavior');
      }
      if (st.sc.kind === 'el') st.sc.el.scrollTop = st.prevEl;
      window.scrollTo({ top: st.prev.y, left: st.prev.x, behavior: 'instant' });
      st = null;
    }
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
    'clean:apply': async () => ({ cleaned: cleanApply() }),
    'clean:restore': async () => {
      cleanRestore();
      return {};
    },
    'full:prepare': (m) => fullPrepare(m),
    'full:preload': () => fullPreload(),
    'full:classify': async () => fullClassify(),
    'full:scroll': (m) => fullScroll(m),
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
