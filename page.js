// Functions that run inside the web page (chrome.scripting.executeScript). Each must not use anything outside itself.
// Loaded in the service worker with importScripts, so background.js can pass them to executeScript.

// Runs inside the page, after grabText(false, true). Waits for one click: keeps the place clicked (the click does nothing
// else), then tells the background. Esc cancels. While you move the mouse, the line it would start from gets a blue
// dashed box, and the note at the top shows its first words.
function armClick() {
  const st = window.__readAloud || (window.__readAloud = { ranges: [], cur: -1, box: null });
  if (st.disarm) st.disarm();
  const tip = document.createElement('div');
  tip.textContent = '🔊 Click where to start reading  (Esc: cancel)';
  tip.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);max-width:90vw;width:max-content;z-index:2147483647;pointer-events:none;'
    + 'background:#2563eb;color:#fff;font:14px system-ui,sans-serif;padding:6px 12px;border-radius:6px;box-shadow:0 2px 8px #0006;';
  const css = document.createElement('style');
  css.textContent = '*{cursor:crosshair!important}';
  document.documentElement.append(tip, css);
  const pv = document.createElement('div'); // the preview box
  pv.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;';
  document.documentElement.append(pv);
  const HELP = '🔊 Click where to start reading  (Esc: cancel)';
  let at = null; // last mouse place
  let queued = false;
  const lineAt = (x, y) => {
    const c = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y);
    if (!c || !st.previewRanges) return -1;
    try { return st.previewRanges.findIndex((r) => r.compareBoundaryPoints(Range.START_TO_END, c) > 0); } catch { return -1; }
  };
  const drawPreview = () => {
    queued = false;
    pv.replaceChildren();
    const k = at ? lineAt(at.x, at.y) : -1;
    if (k < 0) { tip.textContent = HELP; return; }
    const text = st.previewLines[k];
    tip.textContent = `🔊 Start: “${text.length > 70 ? text.slice(0, 70) + '…' : text}”  (click · Esc: cancel)`;
    const rows = [];
    for (const c of st.previewRanges[k].getClientRects()) {
      if (!c.width) continue;
      const row = rows.find((w) => Math.abs((w.top + w.bottom) / 2 - (c.top + c.bottom) / 2) < Math.min(w.bottom - w.top, c.height) / 2);
      if (row) { row.left = Math.min(row.left, c.left); row.right = Math.max(row.right, c.right); row.top = Math.min(row.top, c.top); row.bottom = Math.max(row.bottom, c.bottom); }
      else rows.push({ left: c.left, right: c.right, top: c.top, bottom: c.bottom });
    }
    for (const w of rows) {
      const m = document.createElement('div');
      m.style.cssText = `position:fixed;left:${w.left - 2}px;top:${w.top - 1}px;width:${w.right - w.left + 4}px;height:${w.bottom - w.top + 2}px;`
        + 'background:rgba(37,99,235,.12);outline:2px dashed #2563eb;border-radius:3px;';
      pv.appendChild(m);
    }
  };
  const onMove = (e) => {
    at = { x: e.clientX, y: e.clientY };
    if (!queued) { queued = true; requestAnimationFrame(drawPreview); }
  };
  const onScroll = () => { if (!queued) { queued = true; requestAnimationFrame(drawPreview); } };
  const block = (e) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
  const onClick = (e) => {
    block(e);
    disarm();
    const r = document.caretRangeFromPoint && document.caretRangeFromPoint(e.clientX, e.clientY);
    if (!r) return;
    st.clickRange = r;
    chrome.runtime.sendMessage({ ra: 'clicked' });
  };
  const onKey = (e) => { if (e.key === 'Escape') { block(e); disarm(); chrome.runtime.sendMessage({ ra: 'cancel' }); } };
  // With frames, each one waits for the click: only the one under the mouse shows the note.
  const onOut = (e) => { if (!e.relatedTarget) { at = null; pv.replaceChildren(); tip.style.display = 'none'; } };
  const onOver = () => { tip.style.display = ''; };
  const onMessage = (m) => { if (m && m.ra === 'disarm') disarm(); };
  const downs = ['pointerdown', 'mousedown', 'pointerup', 'mouseup'];
  function disarm() {
    removeEventListener('click', onClick, true);
    removeEventListener('keydown', onKey, true);
    downs.forEach((t) => removeEventListener(t, block, true));
    removeEventListener('mousemove', onMove, true);
    removeEventListener('scroll', onScroll, true);
    tip.remove();
    css.remove();
    pv.remove();
    removeEventListener('mouseout', onOut, true);
    removeEventListener('mouseover', onOver, true);
    chrome.runtime.onMessage.removeListener(onMessage);
    st.disarm = null;
  }
  addEventListener('click', onClick, true);
  addEventListener('keydown', onKey, true);
  addEventListener('mousemove', onMove, true);
  addEventListener('scroll', onScroll, { capture: true, passive: true });
  downs.forEach((t) => addEventListener(t, block, true));
  addEventListener('mouseout', onOut, true);
  addEventListener('mouseover', onOver, true);
  chrome.runtime.onMessage.addListener(onMessage);
  st.disarm = disarm;
}

// Runs inside the page (the extension's own world). It must not use anything from this file.
// It returns the lines to read and the line to start at, and keeps a DOM Range per line, so the reader window can
// ask it to mark a line with {ra: 'mark', k} or remove the mark with {ra: 'clear'}.
// preview = true: only cut the whole page into lines for armClick's preview; the reading and its mark are not touched.
function grabText(useClick, preview) {
  const MAX = 220;
  const st = window.__readAloud || (window.__readAloud = { ranges: [], cur: -1, box: null });

  // ---- the mark on the page: boxes over the line, drawn above everything, they do not change the page ----
  function draw() {
    if (!st.box || !st.box.isConnected) {
      st.box = document.createElement('div');
      st.box.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
      document.documentElement.appendChild(st.box);
    }
    st.box.replaceChildren();
    const r = st.ranges[st.cur];
    if (!r) return;
    // One box per row of text: join the small rects (one per text node or <b>, <i> ...) that sit on the same row.
    const rows = [];
    for (const c of r.getClientRects()) {
      if (!c.width) continue;
      const row = rows.find((w) => Math.abs(w.top + w.height / 2 - (c.top + c.height / 2)) < Math.min(w.height, c.height) / 2);
      if (!row) { rows.push({ left: c.left, top: c.top, right: c.right, bottom: c.bottom, height: c.height }); continue; }
      row.left = Math.min(row.left, c.left); row.right = Math.max(row.right, c.right);
      row.top = Math.min(row.top, c.top); row.bottom = Math.max(row.bottom, c.bottom); row.height = row.bottom - row.top;
    }
    for (const w of rows) {
      const c = { left: w.left, top: w.top, width: w.right - w.left, height: w.bottom - w.top };
      const m = document.createElement('div');
      m.style.cssText = `position:fixed;left:${c.left - 2}px;top:${c.top - 1}px;width:${c.width + 4}px;height:${c.height + 2}px;`
        + 'background:rgba(250,204,21,.35);outline:2px solid rgba(234,179,8,.9);border-radius:3px;';
      st.box.appendChild(m);
    }
  }
  function mark(k) {
    st.cur = k;
    const r = st.ranges[k];
    if (r) {
      const rc = r.getBoundingClientRect();
      if (rc.top < 60 || rc.bottom > innerHeight - 60) {
        r.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
    draw();
  }
  if (!st.listening) {
    st.listening = true;
    chrome.runtime.onMessage.addListener((m) => {
      if (m && m.ra === 'mark') mark(m.k);
      else if (m && m.ra === 'clear') mark(-1);
    });
    let queued = false;
    const redraw = () => {
      if (st.cur < 0 || queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; draw(); });
    };
    addEventListener('scroll', redraw, { capture: true, passive: true });
    addEventListener('resize', redraw, { passive: true });
  }
  if (!preview) mark(-1);

  // ---- what to read ----
  const sel = getSelection();
  let selRange = sel && sel.rangeCount && String(sel).trim() ? sel.getRangeAt(0) : null;
  if (useClick && st.clickRange) { selRange = st.clickRange; st.clickRange = null; } // read from click
  if (preview) selRange = null;
  const q = (s) => document.querySelector(s);
  let roots;
  const summary = q('[data-testid="issue.views.issue-base.foundation.summary.heading"]');
  if (summary) { // Jira Cloud issue: summary, description, comments
    roots = [summary, q('[data-testid="issue.views.field.rich-text.description"]'),
      ...document.querySelectorAll('[data-testid="issue.activity.comment"]')].filter(Boolean);
  } else {
    roots = [q('article') || q('main') || q('[role="main"]') || document.body];
  }
  if (selRange && !roots.some((r) => r.contains(selRange.startContainer))) roots = [document.body];
  if (preview) roots = [document.body]; // the click can be anywhere

  // ---- text nodes grouped by their block (p, li, div, h1 ...) ----
  const blockOf = new Map();
  const isBlock = (el) => {
    if (!blockOf.has(el)) blockOf.set(el, !getComputedStyle(el).display.startsWith('inline'));
    return blockOf.get(el);
  };
  const blocks = []; // { nodes: [{node, start}], text }
  let last = null;
  for (const root of roots) {
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (!n.data.trim()) return NodeFilter.FILTER_REJECT;
        const p = n.parentElement;
        if (!p || p.closest('script,style,noscript,textarea,select,svg,button')) return NodeFilter.FILTER_REJECT;
        if (p.checkVisibility && !p.checkVisibility()) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      let b = n.parentElement;
      while (b && b !== root && !isBlock(b)) b = b.parentElement;
      if (!last || last.el !== b) { last = { el: b, nodes: [], text: '' }; blocks.push(last); }
      last.nodes.push({ node: n, start: last.text.length });
      last.text += n.data;
    }
    last = null;
  }

  // ---- cut each block into lines of at most MAX chars, at sentence ends; keep a Range per line ----
  const lines = [];
  const ranges = [];
  const ws = /\s/;
  for (const b of blocks) {
    const s = b.text;
    const at = (p, end) => { // char p -> [node, offset]
      for (let i = b.nodes.length - 1; i >= 0; i--) {
        const { node, start } = b.nodes[i];
        if (end ? start < p : start <= p) return [node, Math.min(p - start, node.data.length)];
      }
      return [b.nodes[0].node, 0];
    };
    const spans = [];
    const re = /[.!?;:]+(?=\s)|\n/g;
    let a = 0;
    for (let m = re.exec(s); m; m = re.exec(s)) { spans.push([a, m.index + m[0].length]); a = m.index + m[0].length; }
    spans.push([a, s.length]);
    const pieces = [];
    for (let [x, y] of spans) { // a sentence that is too long is cut at a space
      while (y - x > MAX) {
        let c = s.lastIndexOf(' ', x + MAX);
        if (c <= x) c = x + MAX;
        pieces.push([x, c]); x = c;
      }
      pieces.push([x, y]);
    }
    let cur = null;
    const out = [];
    for (const p of pieces) {
      if (cur && p[1] - cur[0] > MAX) { out.push(cur); cur = [...p]; } else if (cur) cur[1] = p[1]; else cur = [...p];
    }
    if (cur) out.push(cur);
    for (let [x, y] of out) {
      while (x < y && ws.test(s[x])) x++;
      while (y > x && ws.test(s[y - 1])) y--;
      if (x >= y) continue;
      const r = document.createRange();
      r.setStart(...at(x, false));
      r.setEnd(...at(y, true));
      lines.push(s.slice(x, y).replace(/\s+/g, ' '));
      ranges.push(r);
    }
  }

  if (preview) { st.previewRanges = ranges; st.previewLines = lines; return { n: lines.length }; }
  st.ranges = ranges;

  // ---- the line to start at: the first one that ends after the start of the selection ----
  let start = 0;
  if (selRange) {
    const k = ranges.findIndex((r) => r.compareBoundaryPoints(Range.START_TO_END, selRange) > 0);
    if (k >= 0) start = k;
  }
  return { lines, start, from: selRange ? 'selection' : summary ? 'jira' : 'page', artifact: location.hostname.endsWith('.claudeusercontent.com') };
}

