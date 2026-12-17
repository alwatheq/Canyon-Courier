// Gain controls: slider, big −/+ buttons, an editable number with units, a live signed term bar,
// arrow keys on focus (Shift = fine), undo, reset and “previous tune”.

import { h, fmt, sgn, clear } from './dom.js';
import { PARAMS, CHOICES, getPath, setPath, quantize } from '../game/params.js';
import { L } from '../i18n.js';

export class ParamPanel {
  constructor(root, { onChange = () => {} } = {}) {
    this.root = root; this.onChange = onChange;
    this.items = new Map(); this.history = []; this.prev = null;
  }

  // spec: { params: [id | {id, min, max, step, locked, label}], choices: [id | {id, options}] }
  build(spec, cfg) {
    clear(this.root); this.items.clear();
    this.cfg = JSON.parse(JSON.stringify(cfg));
    this.initial = JSON.parse(JSON.stringify(cfg));
    this.history = [];
    // Structural choices first: they are usually the decision the mission is about.
    for (const c of spec.choices || []) this.addChoice(typeof c === 'string' ? { id: c } : c);
    for (const p of spec.params || []) this.addParam(typeof p === 'string' ? { id: p } : p);
    if ((spec.params || []).length || (spec.choices || []).length) {
      const tools = h('div.param-tools', {},
        h('button.btn.small', { type: 'button', onclick: () => this.undo(), title: L('تراجَع عن آخر تغيير', 'Undo the last change') }, L('↷ تراجُع', '↶ Undo')),
        h('button.btn.small', { type: 'button', onclick: () => this.reset(), title: L('ارجع إلى قيم البداية في هذه المهمة', 'Back to this mission’s starting values') }, L('القيم الأولى', 'Reset')),
        this.prevBtn = h('button.btn.small', { type: 'button', onclick: () => this.usePrevious(), title: L('الضبط الذي طرتَ به قبل الأخير', 'The tune you flew before the last one'), disabled: !this.prev }, L('الضبط السابق', 'Previous tune')));
      this.root.append(tools);
    }
  }

  addParam(o) {
    const P = { ...PARAMS[o.id], ...o };
    const v0 = getPath(this.cfg, P.path) ?? P.min;
    const id = `param-${o.id}`;
    // step 'any' so fine (Shift) values show on the slider too; dragging still snaps to P.step.
    const input = h('input.range', { type: 'range', min: P.min, max: P.max, step: 'any', value: v0, id, 'aria-label': `${P.name} ${P.sym}`, disabled: !!P.locked });
    const num = h('input.num', { type: 'number', min: P.min, max: P.max, step: P.strict ? P.step : (P.fine ?? P.step), value: v0, 'aria-label': L(`قيمة ${P.name} بوحدة ${P.unit || 'بلا وحدة'}`, `${P.name} value in ${P.unit || 'no unit'}`), disabled: !!P.locked });
    const bar = P.term ? h(`div.termbar.term-${P.term.toLowerCase()}`, { title: L(`إسهام ${P.term} الآن`, `${P.term} contribution now`) }, h('span.fill'), h('span.zero'), h('span.val', {}, '0.0 N')) : null;
    const minus = h('button.btn.step', { type: 'button', 'aria-label': L(`أنقِص ${P.name}`, `Decrease ${P.name}`), disabled: !!P.locked }, '−');
    const plus = h('button.btn.step', { type: 'button', 'aria-label': L(`زِد ${P.name}`, `Increase ${P.name}`), disabled: !!P.locked }, '+');
    const wrap = h(`div.param${P.term ? `.term-${P.term.toLowerCase()}` : ''}${P.locked ? '.locked' : ''}`, { 'data-param': o.id },
      h('label.param-label', { for: id }, h('span.pname', {}, P.label ?? P.name), ' ', h('span.psym', {}, '$' + (P.tex ?? P.sym) + '$'), P.locked ? h('span.lock', { title: L('ثابت في هذا التحدي', 'Fixed for this challenge') }, ' 🔒') : null),
      h('div.param-row', {}, minus, input, plus, h('span.numwrap', {}, num, h('span.unit', {}, P.unit))),
      bar);
    const set = (v, record = true) => {
      if (!Number.isFinite(Number(v))) { input.value = getPath(this.cfg, P.path); num.value = input.value; return; }
      v = quantize(Number(v), P.strict ? P.step : (P.fine ?? P.step), P.min, P.max);
      const old = getPath(this.cfg, P.path);
      if (old === v) { input.value = v; num.value = v; return; }
      if (record) this.history.push({ path: P.path, v: old });
      setPath(this.cfg, P.path, v);
      input.value = v; num.value = v;
      this.onChange({ path: P.path, value: v, old, id: o.id, label: `${P.sym} ${fmt(old, 2)}→${fmt(v, 2)}` });
    };
    input.addEventListener('input', () => set(quantize(Number(input.value), P.step, P.min, P.max)));
    num.addEventListener('change', () => set(Number(num.value)));
    minus.addEventListener('click', (e) => set(getPath(this.cfg, P.path) - (e.shiftKey && !P.strict ? P.fine : P.step)));
    plus.addEventListener('click', (e) => set(getPath(this.cfg, P.path) + (e.shiftKey && !P.strict ? P.fine : P.step)));
    input.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].includes(e.key)) {
        e.preventDefault(); e.stopPropagation();
        const d = (e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey && !P.strict ? (P.fine ?? P.step) : P.step);
        set(getPath(this.cfg, P.path) + d);
      }
    });
    this.items.set(o.id, { P, input, num, bar, set, wrap });
    this.root.append(wrap);
  }

  addChoice(o) {
    const Cc = { ...CHOICES[o.id], ...o };
    const v0 = getPath(this.cfg, Cc.path);
    const group = h('div.choice', { role: 'radiogroup', 'aria-label': Cc.name, 'data-choice': o.id }, h('span.pname', {}, Cc.name));
    const btns = Cc.options.map(([val, label]) => {
      const b = h('button.seg', { type: 'button', role: 'radio', 'aria-checked': String(val === v0), disabled: !!Cc.locked }, label);
      b.addEventListener('click', () => {
        const old = getPath(this.cfg, Cc.path); if (old === val) return;
        this.history.push({ path: Cc.path, v: old }); setPath(this.cfg, Cc.path, val);
        btns.forEach((x, i) => x.setAttribute('aria-checked', String(Cc.options[i][0] === val)));
        this.onChange({ path: Cc.path, value: val, old, id: o.id, label: `${Cc.name}: ${label}` });
      });
      group.append(b); return b;
    });
    this.items.set(o.id, { Cc, btns, set: (val) => { setPath(this.cfg, Cc.path, val); btns.forEach((x, i) => x.setAttribute('aria-checked', String(Cc.options[i][0] === val))); } });
    this.root.append(group);
  }

  get values() { return JSON.parse(JSON.stringify(this.cfg)); }

  sync(cfg) {
    this.cfg = JSON.parse(JSON.stringify(cfg));
    for (const [, it] of this.items) {
      if (it.P) { const v = getPath(this.cfg, it.P.path); it.input.value = v; it.num.value = v; }
      else { const v = getPath(this.cfg, it.Cc.path); it.btns.forEach((b, i) => b.setAttribute('aria-checked', String(it.Cc.options[i][0] === v))); }
    }
  }

  apply(path, v) { setPath(this.cfg, path, v); this.sync(this.cfg); }

  undo() {
    const last = this.history.pop(); if (!last) return;
    const old = getPath(this.cfg, last.path);
    setPath(this.cfg, last.path, last.v); this.sync(this.cfg);
    this.onChange({ path: last.path, value: last.v, old, undo: true, label: L('تراجُع', 'undo') });
  }
  reset() {
    const before = JSON.stringify(this.cfg);
    this.cfg = JSON.parse(JSON.stringify(this.initial)); this.sync(this.cfg);
    if (before !== JSON.stringify(this.cfg)) this.onChange({ reset: true, label: L('القيم الأولى', 'reset') });
  }
  // Remember the tune each time a flight launches; “Previous tune” restores the one before.
  remember() { const now = JSON.stringify(this.cfg); if (this.lastFlown && this.lastFlown !== now) this.prev = this.lastFlown; this.lastFlown = now; if (this.prevBtn) this.prevBtn.disabled = !this.prev; }
  usePrevious() { if (!this.prev) return; const cur = JSON.stringify(this.cfg); this.cfg = JSON.parse(this.prev); this.prev = cur; this.sync(this.cfg); this.onChange({ reset: true, label: L('الضبط السابق', 'previous tune') }); }

  // Live signed P/I/D bars, zero-centred, scaled to the thrust range.
  live(sample, scale = 10, unit = 'N') {
    for (const [, it] of this.items) {
      if (!it.bar || !sample) continue;
      const v = sample[it.P.term] ?? 0;
      const f = Math.max(-1, Math.min(1, v / scale));
      const fill = it.bar.querySelector('.fill');
      fill.style.left = f >= 0 ? '50%' : `${50 + f * 50}%`;
      fill.style.width = `${Math.abs(f) * 50}%`;
      it.bar.querySelector('.val').textContent = `${it.P.term} ${sgn(v, 1)} ${unit}`;
    }
  }
}
