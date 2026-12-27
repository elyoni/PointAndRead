// The voice picker of the popup: the voices grouped by language, and a box to fuzzy find one.
// Fuzzy: every word you type must match the voice (its name, language, country or code), as one piece or as letters in
// order with small gaps ("en nat" finds the English Natural voices, "hbr" finds Hebrew). Better matches come first:
// a match at the start of a word beats one inside a word, which beats letters with gaps.
// Keys in the box: ↑ ↓ move, Enter picks, Esc clears the box (or closes the list when the box is empty).
/* exported VoicePicker */
const VoicePicker = (() => {
  const LANGS = new Intl.DisplayNames(['en'], { type: 'language' });
  const REGIONS = new Intl.DisplayNames(['en'], { type: 'region' });
  const safe = (f, d) => { try { return f() || d; } catch { return d; } };
  const SEP = /[\s()\-·,]/;

  // "Microsoft Aria Online (Natural) - English (United States)", lang "en-US"
  //   -> short "Aria (Natural)", language "English", region "United States"
  function info(v) {
    const lang = v.lang || '';
    const [base, region] = lang.split(/[-_]/);
    const tail = (v.voiceName.match(/ - (.+)$/) || [])[1] || '';
    const language = base ? safe(() => LANGS.of(base), base) : tail.replace(/\s*\(.*$/, '') || 'Other';
    const reg = region ? safe(() => REGIONS.of(region.toUpperCase()), region) : (tail.match(/\((.+)\)/) || [])[1] || '';
    const short = v.voiceName.replace(/^Microsoft\s+/, '').replace(/\s+-\s+.*$/, '').replace(/\s+Online\b/, '');
    return {
      name: v.voiceName, short, language, region: reg, natural: /natural/i.test(v.voiceName),
      hay: `${short} ${language} ${reg} ${lang}`.toLowerCase(),
    };
  }

  // One word t against text s (both lower case): null, or { score, pos } (the places of the letters that matched).
  function match(t, s) {
    const i = s.indexOf(t);
    if (i >= 0) {
      const atWord = i === 0 || SEP.test(s[i - 1]);
      return { score: (atWord ? 130 : 50) + t.length * 3 - i * 0.1, pos: [...t].map((_, k) => i + k) };
    }
    let score = 0;
    let j = 0;
    let prev = -2;
    const pos = [];
    for (const ch of t) {
      j = s.indexOf(ch, j);
      if (j < 0) return null;
      score += 1 + (j === prev + 1 ? 5 : 0) + (j === 0 || SEP.test(s[j - 1]) ? 4 : 0);
      pos.push(j);
      prev = j;
      j++;
    }
    if (pos[pos.length - 1] - pos[0] + 1 > t.length * 3) return null; // letters too far apart: no match
    return { score, pos };
  }

  function scoreOf(words, it) {
    let total = 0;
    for (const w of words) {
      const m = match(w, it.hay);
      if (!m) return null;
      total += m.score;
    }
    return total + (it.natural ? 5 : 0);
  }

  // The short name with the matched letters in <b>.
  function marked(words, text) {
    const low = text.toLowerCase();
    const hit = new Set();
    for (const w of words) (match(w, low) || { pos: [] }).pos.forEach((p) => hit.add(p));
    const frag = document.createDocumentFragment();
    [...text].forEach((ch, k) => {
      if (hit.has(k)) { const b = document.createElement('b'); b.textContent = ch; frag.append(b); } else frag.append(ch);
    });
    return frag;
  }

  function create({ button, label, panel, input, list, voices, value, onPick }) {
    const items = voices.filter((v) => v.voiceName).map(info);
    let current = value;
    let shown = []; // the items in the list now, in screen order
    let active = 0;

    function setLabel() {
      const it = items.find((x) => x.name === current);
      label.textContent = it ? `${it.short} — ${it.language}${it.region ? ` · ${it.region}` : ''}` : 'Pick a voice';
    }

    function render() {
      const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      const groups = new Map(); // language -> [{ it, score }]
      for (const it of items) {
        const score = words.length ? scoreOf(words, it) : 0;
        if (score === null) continue;
        if (!groups.has(it.language)) groups.set(it.language, []);
        groups.get(it.language).push({ it, score });
      }
      let order = [...groups.entries()];
      for (const [, g] of order) {
        g.sort((a, b) => b.score - a.score || (b.it.natural - a.it.natural)
          || a.it.region.localeCompare(b.it.region) || a.it.short.localeCompare(b.it.short));
      }
      if (words.length) order.sort((a, b) => b[1][0].score - a[1][0].score);
      else order.sort((a, b) => (b[0] === 'English') - (a[0] === 'English') || a[0].localeCompare(b[0]));

      list.replaceChildren();
      shown = [];
      for (const [language, g] of order) {
        const h = document.createElement('div');
        h.className = 'vg';
        h.textContent = `${language} · ${g.length}`;
        list.append(h);
        for (const { it } of g) {
          const row = document.createElement('div');
          row.className = 'vi' + (it.name === current ? ' cur' : '');
          row.setAttribute('role', 'option');
          row.title = it.name;
          const n = document.createElement('span');
          n.className = 'vn';
          n.append(marked(words, it.short));
          const r = document.createElement('span');
          r.className = 'vr';
          r.textContent = it.region;
          row.append(n, r);
          const k = shown.length;
          row.onmousemove = () => { if (active !== k) { active = k; paintActive(false); } };
          row.onclick = () => pick(it);
          list.append(row);
          shown.push({ it, row });
        }
      }
      if (!shown.length) {
        const none = document.createElement('div');
        none.className = 'vnone';
        none.textContent = 'No voice matches.';
        list.append(none);
      }
      active = 0;
      if (!words.length) { // no search: start on the current voice
        const k = shown.findIndex((s) => s.it.name === current);
        if (k >= 0) active = k;
      }
      paintActive(true);
    }

    function paintActive(scroll) {
      shown.forEach((s, k) => s.row.classList.toggle('act', k === active));
      if (scroll && shown[active]) shown[active].row.scrollIntoView({ block: 'nearest' });
    }

    function open() {
      panel.hidden = false;
      button.classList.add('open');
      input.value = '';
      render();
      input.focus();
    }
    function close() {
      panel.hidden = true;
      button.classList.remove('open');
      button.focus();
    }
    function pick(it) {
      current = it.name;
      setLabel();
      close();
      onPick(it);
    }

    button.onclick = () => (panel.hidden ? open() : close());
    input.oninput = render;
    input.onkeydown = (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!shown.length) return;
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
        paintActive(true);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (shown[active]) pick(shown[active].it);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (input.value) { input.value = ''; render(); } else close();
      }
    };
    setLabel();
    return { open, close };
  }

  return { create, info, match };
})();
