// The toolbar popup: a remote control. The reading itself runs in background.js, so closing this popup does not stop it.

const $ = (id) => document.getElementById(id);
const send = (cmd) => chrome.runtime.sendMessage({ ra: 'ui', cmd });

function paint(v) {
  v = v || { mode: 'idle', i: 0, n: 0, line: '', title: '' };
  const names = { playing: 'Reading', paused: 'Paused', idle: 'Stopped' };
  $('state').textContent = names[v.mode];
  $('state').className = `state ${v.mode}`;
  $('title').textContent = v.title;
  $('line').textContent = v.n ? v.line : 'Nothing is read now.';
  $('count').textContent = v.n ? `line ${v.i + 1}/${v.n}` : '';
  $('pause').textContent = v.mode === 'playing' ? '⏸' : '▶';
}

$('pause').onclick = () => send('pause');
$('stop').onclick = () => send('stop');
$('back').onclick = () => send('prev-line');
$('fwd').onclick = () => send('next-line');
$('read').onclick = () => send('read-page');
$('click').onclick = () => { send('read-from-click'); window.close(); }; // close, so you can click on the page
$('keys').onclick = (e) => { e.preventDefault(); chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }); };

chrome.storage.onChanged.addListener((ch, area) => { if (area === 'session' && ch.view) paint(ch.view.newValue); });

// ---------- voice and speed ----------
// A new voice: save it. If it reads now, it goes on with the new voice; else it says a short hello in it.
async function pickVoice(it) {
  await chrome.storage.local.set({ voiceName: it.name });
  const { view } = await chrome.storage.session.get('view');
  if (view && view.mode === 'playing') send('restart-if-playing');
  else chrome.tts.speak(`Hello, I am ${it.short.replace(/\s*\(.*\)/, '')}.`, { voiceName: it.name, rate: Number($('rate').value) || 1 });
}
$('rate').oninput = () => { $('rateVal').textContent = `${$('rate').value}×`; };
$('rate').onchange = async () => { await chrome.storage.local.set({ rate: $('rate').value }); send('restart-if-playing'); };

(async () => {
  paint((await chrome.storage.session.get('view')).view);

  const { voiceName, rate } = await chrome.storage.local.get(['voiceName', 'rate']);
  $('rate').value = rate || '1';
  $('rateVal').textContent = `${$('rate').value}×`;

  const voices = (await chrome.tts.getVoices()).filter((v) => v.voiceName);
  let current = voiceName;
  if (!voices.some((v) => v.voiceName === current)) { // first time (or the voice is gone): an English Natural voice
    const best = voices.find((v) => (v.lang || '').startsWith('en') && /natural/i.test(v.voiceName)) || voices[0];
    current = best && best.voiceName;
    if (current) chrome.storage.local.set({ voiceName: current });
  }
  VoicePicker.create({
    button: $('vbtn'), label: $('vname'), panel: $('vpanel'), input: $('vq'), list: $('vlist'),
    voices, value: current, onPick: pickVoice,
  });

  // Show the keys that are set now.
  for (const c of await chrome.commands.getAll()) {
    const el = $(`k-${c.name}`);
    if (el) el.textContent = c.shortcut || '';
  }
})();
