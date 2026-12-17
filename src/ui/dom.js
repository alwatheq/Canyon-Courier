// Tiny DOM helpers. No framework: every screen is built from these and torn down on navigation.
// Text that contains $…$ (inline) or $$…$$ (display) is typeset with KaTeX; **…** is bold.

import katex from '../../vendor/katex/katex.mjs';

const texCache = new Map();
export function texHTML(src, display = false) {
  const key = (display ? 'D' : 'I') + src;
  let out = texCache.get(key);
  if (out === undefined) {
    out = katex.renderToString(src, { displayMode: display, throwOnError: false, strict: 'ignore', output: 'htmlAndMathml' });
    if (texCache.size > 4000) texCache.clear();
    texCache.set(key, out);
  }
  return out;
}

const RICH = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$|\*\*([^*]+?)\*\*|\n/g;
export const hasRich = (s) => typeof s === 'string' && (s.includes('$') || s.includes('**') || s.includes('\n'));
// Build nodes for a string with math, bold and line breaks.
export function rich(str) {
  const frag = document.createDocumentFragment();
  if (str === null || str === undefined) return frag;
  const s = String(str);
  const re = new RegExp(RICH.source, 'g');   // local: rich() recurses for **bold**
  let last = 0; let m;
  while ((m = re.exec(s))) {
    if (m.index > last) frag.append(document.createTextNode(s.slice(last, m.index)));
    if (m[1] !== undefined) { const el = document.createElement('span'); el.className = 'math display'; el.dir = 'ltr'; el.innerHTML = texHTML(m[1].trim(), true); frag.append(el); }
    else if (m[2] !== undefined) { const el = document.createElement('span'); el.className = 'math'; el.dir = 'ltr'; el.innerHTML = texHTML(m[2].trim(), false); frag.append(el); }
    else if (m[3] !== undefined) { const el = document.createElement('strong'); el.append(rich(m[3])); frag.append(el); }
    else frag.append(document.createElement('br'));
    last = re.lastIndex;
  }
  if (last < s.length) frag.append(document.createTextNode(s.slice(last)));
  return frag;
}
// Replace an element's content with rich text (use instead of textContent = …).
export function setRich(el, str) { if (!el) return el; clear(el); el.append(rich(str ?? '')); return el; }
// Plain text for canvas labels, aria and titles: strips $ and ** markers.
export const plain = (s) => String(s ?? '').replace(/\$\$?([^$]+)\$\$?/g, '$1').replace(/\*\*/g, '');

export function h(tag, props = {}, ...kids) {
  const [head, ...classes] = tag.split('.');
  const [name, id] = head.split('#');
  const el = document.createElement(name || 'div');
  if (id) el.id = id;
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'rich') el.append(rich(v));
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : hasRich(kid) ? rich(kid) : document.createTextNode(String(kid)));
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const clear = (el) => { while (el.firstChild) el.firstChild.remove(); return el; };

// Number formatting with units. Minus signs are real minus signs.
export function fmt(v, digits = 2, unit = '') {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '−∞';
  let s = Math.abs(v) >= 1000 ? v.toFixed(0) : v.toFixed(digits);
  if (/^-0(\.0+)?$/.test(s)) s = s.slice(1);
  // U+200E (left-to-right mark) keeps a sign attached to its number inside Arabic text.
  s = s.replace('-', '\u200E−');
  return unit ? `${s} ${unit}` : s;
}
export const sgn = (v, digits = 2, unit = '') => (v > 0 ? '\u200E+' : '') + fmt(v, digits, unit);

export function announce(text) {
  const live = document.getElementById('live');
  if (live) { live.textContent = ''; setTimeout(() => { live.textContent = plain(text); }, 30); }
}

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function download(name, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Inline math-ish formatting: wraps symbols so CSS can colour P/I/D consistently.
export function termSpan(term, text) { return h(`span.term.term-${term.toLowerCase()}`, {}, text ?? term); }

// Canvas labels: Arabic text is drawn right to left, Latin/numeric text left to right.
if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.__bidi) {
  const AR = /[\u0600-\u06FF]/;
  const P = CanvasRenderingContext2D.prototype, fill = P.fillText;
  P.fillText = function (t, ...a) { const d = this.direction; this.direction = AR.test(t) ? 'rtl' : 'ltr'; fill.call(this, t, ...a); this.direction = d; };
  P.__bidi = true;
}
