// Tiny DOM helpers. No framework: every screen is built from these and torn down on navigation.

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
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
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
  s = s.replace('-', '−');
  return unit ? `${s} ${unit}` : s;
}
export const sgn = (v, digits = 2, unit = '') => (v > 0 ? '+' : '') + fmt(v, digits, unit);

export function announce(text) {
  const live = document.getElementById('live');
  if (live) { live.textContent = ''; setTimeout(() => { live.textContent = text; }, 30); }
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
