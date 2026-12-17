// The flight scope: shared time axis, three stacked panels (height, P/I/D contributions, thrust),
// a scrub cursor, segment selection and solo/toggle per signal. Styles differ by colour AND dash
// so traces remain distinguishable without colour vision.

import { h, fmt, clear } from './dom.js';
import { PAL } from './world.js';
import { L as tr } from '../i18n.js';   // aliased: L is the plot's left edge below

export const SIGNALS = {
  r: { panel: 'height', label: tr('الهدف', 'target'), color: PAL.target, dash: [8, 5], key: 'r' },
  rEff: { panel: 'height', label: tr('الهدف المُشكَّل', 'shaped target'), color: '#ffb84d', dash: [2, 3], key: 'rEff', optional: true },
  y: { panel: 'height', label: tr('الارتفاع الحقيقي', 'true height'), color: PAL.actual, dash: [], key: 'y', width: 2.2 },
  ym: { panel: 'height', label: tr('المَقيس', 'measured'), color: PAL.measured, dash: [1, 3], key: 'ym' },
  ghost: { panel: 'height', label: tr('الطيرة السابقة', 'previous flight'), color: PAL.ghost, dash: [7, 4, 2, 4], key: 'y', ghost: true },
  P: { panel: 'terms', label: 'P', color: PAL.P, dash: [], key: 'P' },
  I: { panel: 'terms', label: 'I', color: PAL.I, dash: [10, 4], key: 'I' },
  D: { panel: 'terms', label: 'D', color: PAL.D, dash: [2, 3], key: 'D' },
  ff: { panel: 'terms', label: tr('التغذية الأمامية', 'feedforward'), color: PAL.ff, dash: [6, 2, 1, 2], key: 'ff', optional: true },
  uRaw: { panel: 'thrust', label: tr('المطلوب', 'requested'), color: PAL.target, dash: [6, 4], key: 'uRaw' },
  u: { panel: 'thrust', label: tr('بعد الحد', 'after the limit'), color: PAL.ink, dash: [], key: 'u' },
  F: { panel: 'thrust', label: tr('الواصل', 'delivered'), color: '#e6b36a', dash: [1, 2], key: 'F', width: 2.2 },
};

export class Scope {
  constructor(root, { onScrub = () => {}, onSelect = () => {} } = {}) {
    this.root = root; this.onScrub = onScrub; this.onSelect = onSelect;
    this.hidden = new Set(['rEff', 'ff']); this.solo = null;
    this.mode = 'scrub'; this.selection = null;
    this.legend = h('div.scope-legend', { role: 'group', 'aria-label': tr('الإشارات: نقرة للإظهار أو الإخفاء، ونقرتان لعرض إشارة وحدها', 'Signals: click to show or hide, double-click to show one signal alone') });
    this.cv = h('canvas.scope-canvas', { tabindex: 0, 'aria-label': tr('راسم الطيرة. سهما اليمين واليسار يحرّكان المؤشر.', 'Flight scope. The left and right arrows move the cursor.') });
    this.readout = h('div.scope-readout', { 'aria-live': 'off' });
    root.append(this.legend, h('div.scope-plotwrap', {}, this.cv), this.readout);
    this.g = this.cv.getContext('2d');
    this.bindPointer();
    this.data = null;
  }

  setMode(mode) { this.mode = mode; this.cv.style.cursor = mode === 'select' ? 'crosshair' : 'ew-resize'; }

  bindPointer() {
    let dragging = false, t0 = null;
    const tAt = (ev) => { const r = this.cv.getBoundingClientRect(); const m = this.map; if (!m) return 0; return Math.max(0, Math.min(m.dur, ((ev.clientX - r.left) - m.L) / (m.R - m.L) * m.dur)); };
    this.cv.addEventListener('pointerdown', (ev) => {
      if (!this.data) return;
      dragging = true; this.cv.setPointerCapture(ev.pointerId);
      const t = tAt(ev);
      if (this.mode === 'select') { t0 = t; this.selection = [t, t]; this.draw(); } else this.onScrub(t);
    });
    this.cv.addEventListener('pointermove', (ev) => {
      if (!dragging) return;
      const t = tAt(ev);
      if (this.mode === 'select') { this.selection = [Math.min(t0, t), Math.max(t0, t)]; this.draw(); } else this.onScrub(t);
    });
    const end = () => { if (dragging && this.mode === 'select' && this.selection) this.onSelect(this.selection); dragging = false; };
    this.cv.addEventListener('pointerup', end); this.cv.addEventListener('pointercancel', end);
    this.cv.addEventListener('keydown', (ev) => {
      if (!this.data) return;
      const lg = this.data.log, n = lg.length; if (!n) return;
      const step = ev.shiftKey ? 10 : 1;
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
        ev.preventDefault(); ev.stopPropagation();
        const i = Math.max(0, Math.min(n - 1, this.data.idx + (ev.key === 'ArrowLeft' ? -step : step)));
        this.onScrub(lg[i].t);
      }
    });
  }

  buildLegend(panels, data) {
    clear(this.legend);
    for (const [id, s] of Object.entries(SIGNALS)) {
      if (!panels.includes(s.panel)) continue;
      if (s.ghost && !data.ghost) continue;
      if (id === 'ym' && data.hideMeasured) continue;
      if (id === 'F' && data.plant === 'thermal') continue;
      const on = this.isOn(id);
      const b = h('button.chip', { type: 'button', 'aria-pressed': String(on), title: tr('نقرة: إظهار/إخفاء · نقرتان: هذه وحدها', 'Click: show/hide · Double-click: this one alone'), 'data-signal': id },
        h('span.swatch', { style: { borderTopColor: s.color, borderTopStyle: s.dash.length ? (s.dash[0] <= 2 ? 'dotted' : 'dashed') : 'solid' } }), data.plant === 'thermal' && id === 'y' ? tr('الحرارة الحقيقية', 'true temperature') : data.plant === 'process' && id === 'y' ? tr('المخرج الحقيقي', 'true output') : s.label);
      b.addEventListener('click', (e) => { if (e.detail > 1) return; if (this.hidden.has(id)) this.hidden.delete(id); else this.hidden.add(id); this.solo = null; this.draw(true); });
      b.addEventListener('dblclick', () => { this.solo = this.solo === id ? null : id; this.draw(true); });
      b.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); this.solo = this.solo === id ? null : id; this.draw(true); } });
      this.legend.append(b);
    }
    for (const c of data.compare || []) this.legend.append(h('span.chip.static', {}, h('span.swatch', { style: { borderTopColor: c.color, borderTopStyle: 'dashed' } }), c.label));
  }

  isOn(id) { return this.solo ? this.solo === id : !this.hidden.has(id); }

  render(data) { this.data = data; this.draw(true); }

  draw(rebuild = false) {
    const data = this.data; if (!data) return;
    const panels = data.panels || ['height', 'terms', 'thrust'];
    if (rebuild) this.buildLegend(panels, data);
    const g = this.g;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = this.cv.clientWidth, H = this.cv.clientHeight;
    if (W < 10 || H < 10) return;
    if (this.cv.width !== Math.round(W * dpr) || this.cv.height !== Math.round(H * dpr)) { this.cv.width = Math.round(W * dpr); this.cv.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#17100d'; g.fillRect(0, 0, W, H);
    const L = 58, R = W - 12, top = 6, bottom = H - 22;
    const dur = data.duration;
    const X = (t) => L + (t / dur) * (R - L);
    this.map = { L, R, dur };
    const lg = data.log;
    const weights = { height: 1.5, terms: 1, thrust: 1 };
    const tot = panels.reduce((a, p) => a + weights[p], 0);
    let y0 = top;
    const gap = 8;
    const avail = bottom - top - gap * (panels.length - 1);
    g.font = '11px ui-monospace, Menlo, Consolas, monospace';
    for (const pn of panels) {
      const ph = avail * weights[pn] / tot;
      this.panel(pn, data, X, L, R, y0, y0 + ph);
      y0 += ph + gap;
    }
    // time axis
    g.fillStyle = 'rgba(246,234,216,0.75)'; g.textAlign = 'center'; g.textBaseline = 'top';
    const stepT = dur > 120 ? 30 : dur > 40 ? 10 : dur > 12 ? 2 : 1;
    for (let t = 0; t <= dur + 1e-9; t += stepT) if (X(t) < R - 100) g.fillText(`${fmt(t, 0)}`, X(t), bottom + 4);
    g.textAlign = 'right'; g.fillText(tr(`الزمن t (s) ← ${fmt(dur, 0)}`, `time t (s) → ${fmt(dur, 0)}`), R, bottom + 4);
    // selection
    if (this.selection) { g.fillStyle = 'rgba(255,210,122,0.16)'; g.fillRect(X(this.selection[0]), top, X(this.selection[1]) - X(this.selection[0]), bottom - top); g.strokeStyle = PAL.target; g.strokeRect(X(this.selection[0]), top, X(this.selection[1]) - X(this.selection[0]), bottom - top); }
    for (const sg of data.answerSegments || []) { g.strokeStyle = PAL.ok; g.setLineDash([4, 3]); g.lineWidth = 1.5; g.strokeRect(X(sg[0]), top + 1, X(sg[1]) - X(sg[0]), bottom - top - 2); g.setLineDash([]); }
    for (const sg of data.shade || []) { g.fillStyle = sg.color || 'rgba(255,107,94,0.14)'; g.fillRect(X(sg.t0), top, X(sg.t1) - X(sg.t0), bottom - top); if (sg.label) { g.fillStyle = sg.text || PAL.danger; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText(sg.label, X(sg.t0) + 3, top + 2); } }
    // marks
    for (const m of data.marks || []) {
      g.strokeStyle = m.kind === 'hold' ? PAL.ok : m.kind === 'branch' || m.kind === 'switch' ? '#c9a0ff' : 'rgba(255,255,255,0.5)';
      g.setLineDash([3, 3]); g.lineWidth = 1.2; g.beginPath(); g.moveTo(X(m.t), top); g.lineTo(X(m.t), bottom); g.stroke(); g.setLineDash([]);
    }
    // cursor
    if (lg.length) {
      const s = lg[Math.min(data.idx, lg.length - 1)];
      g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1; g.beginPath(); g.moveTo(X(s.t), top); g.lineTo(X(s.t), bottom); g.stroke();
      // Only quote signals whose panel is on screen (hidden instruments stay hidden).
      const pn = new Set(data.panels || ['height', 'terms', 'thrust']);
      const parts = [`t = ${fmt(s.t, 2)} s`, tr(`الهدف ${fmt(s.r, 2)}`, `target ${fmt(s.r, 2)}`), tr(`الحقيقي ${fmt(s.y, 3)}`, `true ${fmt(s.y, 3)}`)];
      if (!data.hideMeasured) parts.push(tr(`المَقيس ${fmt(s.ym, 3)}`, `measured ${fmt(s.ym, 3)}`));
      if (pn.has('terms')) parts.push(`P ${fmt(s.P, 2)}`, `I ${fmt(s.I, 2)}`, `D ${fmt(s.D, 2)}`);
      if (pn.has('thrust')) parts.push(tr(`المطلوب ${fmt(s.uRaw, 2)}`, `requested ${fmt(s.uRaw, 2)}`), tr(`بعد الحد ${fmt(s.u, 2)}${Number.isFinite(s.F) ? ` · الواصل ${fmt(s.F, 2)}` : ''} ${data.units?.u ?? ''}`, `after the limit ${fmt(s.u, 2)}${Number.isFinite(s.F) ? ` · delivered ${fmt(s.F, 2)}` : ''} ${data.units?.u ?? ''}`));
      this.readout.textContent = parts.join(' · ');
    }
  }

  panel(pn, data, X, L, R, yTop, yBot) {
    const g = this.g, lg = data.log;
    const ids = Object.entries(SIGNALS).filter(([id, s]) => s.panel === pn && this.isOn(id) && !(s.ghost && !data.ghost) && !(id === 'F' && data.plant === 'thermal') && !(id === 'ym' && data.hideMeasured));
    // range
    let lo = Infinity, hi = -Infinity;
    const consider = (arr, key) => { for (const p of arr) { const v = p[key]; if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } } };
    const sets = [lg, ...(data.ghost && pn === 'height' ? [data.ghost] : []), ...(data.compare || []).map((c) => c.log)];
    if (pn === 'height') { for (const s of sets) { consider(s, 'y'); consider(s, 'r'); } if (data.fixedY) { lo = data.fixedY[0]; hi = data.fixedY[1]; } for (const c of data.ceilings || []) hi = Math.max(hi, c.y + 0.1); }
    else if (pn === 'terms') { for (const s of sets) for (const k of ['P', 'I', 'D']) consider(s, k); lo = Math.min(lo, 0); hi = Math.max(hi, 0); const m = Math.max(Math.abs(lo), Math.abs(hi), 1); lo = -m; hi = m; }
    else { for (const s of sets) { consider(s, 'u'); consider(s, 'F'); for (const p of s) { if (Number.isFinite(p.uRaw)) { lo = Math.min(lo, Math.max(p.uRaw, (data.uMin ?? 0) - (data.uMax ?? 20) * 0.6)); hi = Math.max(hi, Math.min(p.uRaw, (data.uMax ?? 20) * 1.6)); } } } lo = Math.min(lo, data.uMin ?? 0); hi = Math.max(hi, data.uMax ?? 20); }
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    if (hi - lo < 1e-6) { hi += 0.5; lo -= 0.5; }
    const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
    const Y = (v) => yBot - ((v - lo) / (hi - lo)) * (yBot - yTop);
    g.fillStyle = '#1f1612'; g.fillRect(L, yTop, R - L, yBot - yTop);
    g.strokeStyle = 'rgba(246,234,216,0.12)'; g.lineWidth = 1;
    // ticks
    const span = hi - lo, raw = span / 3, mag = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 5, 10].map((m) => m * mag).find((m) => m >= raw);
    g.fillStyle = 'rgba(246,234,216,0.75)'; g.textAlign = 'right'; g.textBaseline = 'middle';
    for (let v = Math.ceil(lo / st) * st; v <= hi; v += st) { const yy = Y(v); g.beginPath(); g.moveTo(L, yy); g.lineTo(R, yy); g.stroke(); g.fillText(fmt(v, st < 1 ? (st < 0.1 ? 2 : 1) : 0), L - 4, yy); }
    if (pn === 'terms') { g.strokeStyle = 'rgba(246,234,216,0.45)'; g.beginPath(); g.moveTo(L, Y(0)); g.lineTo(R, Y(0)); g.stroke(); }
    // panel title inside the panel, with units
    const u = data.units || { y: 'm', u: 'N' };
    const title = pn === 'height' ? `${data.plant === 'thermal' ? tr('الحرارة', 'temperature') : data.plant === 'process' ? tr('المخرج', 'output') : tr('الارتفاع', 'height')}${u.y ? ` (${u.y})` : ''}` : pn === 'terms' ? tr(`إسهامات P · I · D${u.u ? ` (${u.u})` : ''}`, `P · I · D contributions${u.u ? ` (${u.u})` : ''}`) : tr(`${data.plant === 'thermal' ? 'المسخّن' : data.plant === 'winch' ? 'العزم' : data.plant === 'process' ? 'إشارة التحكم' : 'الدفع'}: المطلوب · بعد الحد · الواصل${u.u ? ` (${u.u})` : ''}`, `${data.plant === 'thermal' ? 'heater' : data.plant === 'winch' ? 'torque' : data.plant === 'process' ? 'control signal' : 'thrust'}: requested · after the limit · delivered${u.u ? ` (${u.u})` : ''}`);
    g.textAlign = 'left'; g.textBaseline = 'top'; g.fillStyle = 'rgba(246,234,216,0.55)'; g.fillText(title, L + 4, yTop + 2);
    // decorations
    if (pn === 'height') {
      if (data.band) { g.fillStyle = 'rgba(255,214,120,0.10)'; for (const sg of bandSegs(lg, data.duration)) g.fillRect(X(sg.t0), Y(sg.r + data.band), X(sg.t1) - X(sg.t0), Y(sg.r - data.band) - Y(sg.r + data.band)); }
      for (const c of data.ceilings || []) { g.fillStyle = 'rgba(255,107,94,0.16)'; g.fillRect(X(c.t0), yTop, X(Math.min(c.t1, data.duration)) - X(c.t0), Y(c.y) - yTop); g.strokeStyle = PAL.danger; g.setLineDash([2, 2]); g.beginPath(); g.moveTo(X(c.t0), Y(c.y)); g.lineTo(X(Math.min(c.t1, data.duration)), Y(c.y)); g.stroke(); g.setLineDash([]); }
      if (data.areaShade) shadeArea(g, lg, X, Y);
    }
    if (pn === 'thrust') {
      g.fillStyle = 'rgba(255,107,94,0.10)';
      if (data.uMax != null) g.fillRect(L, yTop, R - L, Math.max(0, Y(data.uMax) - yTop));
      if (data.uMin != null) g.fillRect(L, Y(data.uMin), R - L, Math.max(0, yBot - Y(data.uMin)));
      g.strokeStyle = 'rgba(255,107,94,0.6)'; g.setLineDash([4, 3]);
      for (const v of [data.uMax, data.uMin]) if (v != null) { g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(R, Y(v)); g.stroke(); }
      g.setLineDash([]);
    }
    g.save(); g.beginPath(); g.rect(L, yTop, R - L, yBot - yTop); g.clip();
    for (const c of data.compare || []) if (pn !== 'thrust' || true) {
      const keys = pn === 'height' ? ['y'] : pn === 'terms' ? ['P', 'I', 'D'].filter((k) => this.isOn(k)) : ['u'];
      for (const k of keys) line(g, c.log, k, X, Y, c.color, [5, 4], 1.5, c.log.length - 1);
    }
    for (const [id, s] of ids) {
      const src = s.ghost ? data.ghost : lg;
      if (!src || !src.length) continue;
      line(g, src, s.key, X, Y, s.color, s.dash, s.width || 1.6, s.ghost ? src.length - 1 : data.showAll ? src.length - 1 : data.idx, id === 'ym' ? 0.85 : 1);
    }
    g.restore();
  }
}

function bandSegs(lg, dur) { const out = []; if (!lg.length) return out; let cur = { t0: 0, r: lg[0].r }; for (const p of lg) if (p.r !== cur.r) { out.push({ ...cur, t1: p.t }); cur = { t0: p.t, r: p.r }; } out.push({ ...cur, t1: dur }); return out; }

function line(g, lg, key, X, Y, color, dash, width, upto, alpha = 1) {
  g.strokeStyle = color; g.setLineDash(dash); g.lineWidth = width; g.globalAlpha = alpha;
  g.beginPath(); let started = false;
  const n = Math.min(upto, lg.length - 1), stride = Math.max(1, Math.floor(lg.length / 1500));
  for (let i = 0; i <= n; i += stride) { const v = lg[i][key]; if (!Number.isFinite(v)) { started = false; continue; } const x = X(lg[i].t), y = Y(v); if (!started) { g.moveTo(x, y); started = true; } else g.lineTo(x, y); }
  g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
}

function shadeArea(g, lg, X, Y) {
  for (let i = 1; i < lg.length; i++) {
    const p = lg[i], q = lg[i - 1];
    g.fillStyle = p.r - p.y > 0 ? 'rgba(232,121,208,0.25)' : 'rgba(88,166,255,0.25)';
    g.beginPath(); g.moveTo(X(q.t), Y(q.r)); g.lineTo(X(p.t), Y(p.r)); g.lineTo(X(p.t), Y(p.y)); g.lineTo(X(q.t), Y(q.y)); g.closePath(); g.fill();
  }
}
