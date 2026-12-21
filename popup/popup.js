// SnapPage — popup : cinq modes de capture, dernier format mémorisé, « capture propre », dernières captures.
import * as S from '../shared/store.js';
import { isRestrictedUrl } from '../shared/util.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const params = new URLSearchParams(location.search);
const EDITOR = chrome.runtime.getURL('editor/editor.html');

let tab = null;
let restricted = false;
let busy = false;

async function getTab() {
  try {
    const forced = params.get('tab'); // crochet de test
    if (forced) {
      const id = Number(forced);
      return Number.isFinite(id) ? await chrome.tabs.get(id) : null;
    }
    const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
    return t || null;
  } catch {
    return null;
  }
}

async function probeUrl(tabId) {
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: () => location.href });
    return (r && r.result) || null;
  } catch {
    return null; // pas d'accès : page protégée
  }
}

function notice(text, kind = '') {
  const n = $('#notice');
  n.textContent = text;
  n.className = 'notice ' + kind;
  n.hidden = !text;
}

function setBusy(on, mode) {
  busy = on;
  $('#busy').hidden = !on;
  if (on) {
    const labels = { visible: 'Page visible…', full: 'Page complète…', selection: 'Sélection…', element: 'Élément…', display: 'Onglet / fenêtre…' };
    $('#busyTitle').textContent = labels[mode] || 'Capture en cours…';
    $('#busySub').textContent = mode === 'full' ? 'Défilement automatique — ne changez pas d’onglet' : 'Un instant…';
    $('#busyBar').style.width = '8%';
  }
}

async function run(mode) {
  if (busy) return;
  if (restricted && mode !== 'display') {
    notice('Cette page est protégée par le navigateur : seule la capture « Onglet / fenêtre » est possible ici.');
    return;
  }
  notice('');
  setBusy(true, mode);
  try {
    const res = await chrome.runtime.sendMessage({ type: 'capture', mode, tabId: tab ? tab.id : null, clean: $('#clean').checked });
    if (!res || !res.ok) {
      setBusy(false);
      notice((res && res.error) || 'Capture impossible sur cette page.', 'err');
      return;
    }
    window.close(); // « sélection » et « élément » continuent dans la page ; les autres ouvrent l'éditeur
  } catch (e) {
    setBusy(false);
    notice('Capture impossible : ' + (e && e.message ? e.message : e), 'err');
  }
}

chrome.runtime.onMessage.addListener((m) => {
  if (m && m.type === 'progress' && busy) {
    if (m.total) {
      $('#busyBar').style.width = Math.max(8, Math.round((m.step / m.total) * 100)) + '%';
      $('#busySub').textContent = `Segment ${m.step} sur ${m.total}`;
    } else if (m.label) $('#busySub').textContent = m.label;
  }
});

const openTab = (url) => chrome.tabs.create({ url }).then(() => window.close());

async function init() {
  const prefs = await S.getPrefs();
  tab = await getTab();
  // Sans URL visible (accès à l'onglet non accordé : page chrome://, nouvel onglet…), on vérifie si la page est réellement accessible
  let pageUrl = tab && tab.url;
  if (tab && !pageUrl) pageUrl = await probeUrl(tab.id);
  restricted = !tab || !pageUrl || isRestrictedUrl(pageUrl);

  $$('#fmt button').forEach((b) => b.classList.toggle('on', b.dataset.f === prefs.format));
  $('#clean').checked = !!prefs.clean;

  if (restricted) {
    notice('Page protégée : seule la capture « Onglet / fenêtre » est possible ici.');
    $$('[data-mode]').forEach((b) => {
      if (b.dataset.mode !== 'display') b.disabled = true;
    });
  } else if (/^file:/i.test(pageUrl || '')) {
    notice('Page locale : activez « Autoriser l’accès aux URL de fichier » dans les détails de l’extension si la capture échoue.');
  }

  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => run(b.dataset.mode)));
  $$('#fmt button').forEach((b) =>
    b.addEventListener('click', async () => {
      $$('#fmt button').forEach((x) => x.classList.toggle('on', x === b));
      await S.setPrefs({ format: b.dataset.f });
    })
  );
  $('#clean').addEventListener('change', (e) => S.setPrefs({ clean: e.target.checked }));
  $('#btnHistory').addEventListener('click', () => openTab(EDITOR + '#history'));
  $('#seeAll').addEventListener('click', () => openTab(EDITOR + '#history'));
  $('#btnEditor').addEventListener('click', async () => {
    const id = await S.getLastId();
    openTab(EDITOR + (id ? `?id=${encodeURIComponent(id)}` : ''));
  });
  $('#btnShortcuts').addEventListener('click', () => {
    const edge = /Edg\//.test(navigator.userAgent);
    openTab(edge ? 'edge://extensions/shortcuts' : 'chrome://extensions/shortcuts');
  });

  // raccourcis réellement attribués (personnalisables par l'utilisateur)
  try {
    const cmds = await chrome.commands.getAll();
    $$('kbd[data-cmd]').forEach((k) => {
      const c = cmds.find((x) => x.name === k.dataset.cmd);
      k.textContent = c && c.shortcut ? c.shortcut.replace(/\+/g, ' + ') : '—';
    });
  } catch {
    /* ignore */
  }

  // dernières captures
  try {
    const list = (await S.listCaptures()).slice(0, 4);
    if (list.length) {
      $('#recent').hidden = false;
      const box = $('#rgrid');
      for (const m of list) {
        const a = document.createElement('a');
        a.className = 'thumb';
        a.href = `${EDITOR}?id=${encodeURIComponent(m.id)}`;
        a.target = '_blank';
        a.title = `${m.host || m.title || 'Capture'}`;
        a.addEventListener('click', () => setTimeout(() => window.close(), 50));
        S.getImages(m.id).then((rec) => {
          if (rec && rec.thumb) a.style.backgroundImage = `url(${URL.createObjectURL(rec.thumb)})`;
        });
        box.appendChild(a);
      }
    }
  } catch {
    /* ignore */
  }
}

init();
