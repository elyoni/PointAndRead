// The reading engine. It lives here, not in a window, so it keeps reading when the toolbar popup closes.
// Speech: chrome.tts (the same voices as Edge's read aloud). Lines are read one after the other; the page marks the line.
// State: idle -> playing <-> paused -> idle. Pause = stop and remember the line; resume says that line again
// (Edge's online "Natural" voices do not pause well). The state is saved in storage.session, because Edge may stop this
// service worker while reading is paused.
importScripts('page.js'); // armClick, grabText

const MENU_ID = 'read-aloud';
const MAX = 220;

let R = null; // { lines, i, mode, tabId, noMarks, title }
let tok = 0;  // a new speak() makes the callbacks of the old one do nothing

// ---------- state ----------
async function load() {
  if (!R) R = (await chrome.storage.session.get('run')).run || { lines: [], i: 0, mode: 'idle', title: '' };
  return R;
}
function save() {
  chrome.storage.session.set({
    run: R,
    // what the popup shows
    view: { mode: R.mode, i: R.i, n: R.lines.length, line: R.lines[R.i] || '', title: R.title || '' },
  });
}
async function settings() {
  const { voiceName, rate } = await chrome.storage.local.get(['voiceName', 'rate']);
  return { voiceName: voiceName || undefined, rate: Number(rate) || 1 };
}
function markPage(k) {
  if (!R.tabId || R.noMarks) return;
  chrome.tabs.sendMessage(R.tabId, k < 0 ? { ra: 'clear' } : { ra: 'mark', k }, { frameId: R.frameId || 0 }).catch(() => {});
}

// ---------- speech ----------
async function speak(k) {
  await load();
  const my = ++tok;
  if (k < 0) k = 0;
  if (k >= R.lines.length) { stop(); return; }
  R.i = k;
  R.mode = 'playing';
  markPage(k);
  save();
  const { voiceName, rate } = await settings();
  if (my !== tok) return;
  chrome.tts.speak(R.lines[k], {
    voiceName, rate, enqueue: false,
    onEvent(e) {
      if (my !== tok) return; // stopped, paused or skipped
      if (e.type === 'end' || e.type === 'error') speak(k + 1);
    },
  });
}
async function pause() {
  await load();
  if (R.mode === 'playing') { tok++; chrome.tts.stop(); R.mode = 'paused'; save(); }
  else if (R.lines.length) speak(R.i); // paused or stopped: go on from the current line
}
async function stop() {
  await load();
  tok++;
  chrome.tts.stop();
  markPage(-1);
  R.mode = 'idle';
  save();
}
async function skip(d) {
  await load();
  if (R.lines.length) speak(R.i + d);
}

// ---------- what to read ----------
function splitText(text) { // for plain text (a selection the page script could not see)
  const out = [];
  for (const raw of String(text || '').split(/\n+/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    let cur = '';
    for (const s of line.split(/(?<=[.!?;:])\s+/)) {
      if (cur && (cur + ' ' + s).length > MAX) { out.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s;
    }
    if (cur) out.push(cur);
  }
  return out;
}

// The frame to read. Claude artifacts are in a frame from another site, so the script runs in every frame it may touch.
// A selection wins, else the artifact's frame, else the page itself.
function pickFrame(results) {
  const ok = results.filter((r) => r.result && r.result.lines.length);
  return ok.find((r) => r.result.from === 'selection')
    || ok.filter((r) => r.result.artifact).sort((a, b) => b.result.lines.join('').length - a.result.lines.join('').length)[0]
    || results.find((r) => r.frameId === 0);
}

// frameId: set after "read from click", to read the frame that was clicked.
async function readTab(tab, selectionText, useClick, frameId) {
  await stop();
  let got;
  try {
    const target = frameId === undefined ? { tabId: tab.id, allFrames: true } : { tabId: tab.id, frameIds: [frameId] };
    const res = pickFrame(await chrome.scripting.executeScript({ target, func: grabText, args: [!!useClick] }));
    got = res.result;
    frameId = res.frameId;
    // The selection is in a frame the script did not see: read just the selected text, with no mark on the page.
    if (selectionText && got.from !== 'selection') got = { lines: splitText(selectionText), start: 0, noMarks: true };
  } catch (e) {
    // edge://, the store and PDF pages cannot be read by extensions.
    got = selectionText
      ? { lines: splitText(selectionText), start: 0, noMarks: true }
      : { lines: ['I cannot read this page.'], start: 0, noMarks: true };
  }
  R = { lines: got.lines, i: got.start || 0, mode: 'idle', tabId: tab.id, frameId, noMarks: !!got.noMarks, title: tab.title };
  speak(R.i);
}

async function activeTab() {
  return (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
}

async function armOn(tab) {
  if (!tab) return;
  const target = { tabId: tab.id, allFrames: true };
  try {
    await chrome.scripting.executeScript({ target, func: grabText, args: [false, true] }); // lines for the preview
    await chrome.scripting.executeScript({ target, func: armClick });
  } catch { /* a page extensions cannot touch */ }
}

// ---------- inputs: keys, right-click menu, popup, page ----------
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: MENU_ID, title: 'Read aloud from here', contexts: ['selection', 'page'] });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_ID) readTab(tab, info.selectionText, false, info.frameId);
});

const COMMANDS = {
  'read-page': async (tab) => readTab(tab || (await activeTab())),
  'read-from-click': async (tab) => armOn(tab || (await activeTab())),
  pause, stop,
  'next-line': () => skip(1),
  'prev-line': () => skip(-1),
};
chrome.commands.onCommand.addListener((cmd, tab) => COMMANDS[cmd] && COMMANDS[cmd](tab));

chrome.runtime.onMessage.addListener((m, sender) => {
  if (!m) return;
  if (m.ra === 'clicked' && sender.tab) { // the click after "read from click"
    chrome.tabs.sendMessage(sender.tab.id, { ra: 'disarm' }).catch(() => {}); // the other frames
    readTab(sender.tab, null, true, sender.frameId);
  }
  if (m.ra === 'cancel' && sender.tab) chrome.tabs.sendMessage(sender.tab.id, { ra: 'disarm' }).catch(() => {});
  if (m.ra === 'ui') { // a button in the popup
    if (m.cmd === 'restart-if-playing') load().then(() => { if (R.mode === 'playing') speak(R.i); }); // new voice/speed
    else if (COMMANDS[m.cmd]) COMMANDS[m.cmd]();
  }
});

// The page we read was closed or went to another page: stop.
chrome.tabs.onRemoved.addListener(async (tabId) => { await load(); if (R.tabId === tabId && R.mode !== 'idle') stop(); });
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (info.status !== 'loading') return; // a real load or reload; Jira's in-page URL changes do not stop it
  await load();
  if (R.tabId === tabId && R.mode !== 'idle') stop();
});
