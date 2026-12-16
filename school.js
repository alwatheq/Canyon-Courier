// Flight school: five short chapters that let you move a dial and watch the response change
// at once, before the canyon limits you to three wrench turns. Uses the same PID sim as the game.
(() => {
  const SIM = globalThis.PID_SIM;
  // Each chapter starts on a tune that fails, and only the named dials move.
  const CHAPTERS = [
    { id: 'p', dials: ['kp'], start: { kp: 0, ki: 0, kd: 0 }, leg: { climb: 'short' }, payload: 0, line: 'low' },
    { id: 'i', dials: ['kp', 'ki'], start: { kp: 3, ki: 0, kd: 2 }, leg: { climb: 'short', down: true }, payload: 2, line: 'high' },
    { id: 'd', dials: ['kp', 'kd'], start: { kp: 5, ki: 1, kd: 0 }, leg: { climb: 'short', gust: true }, payload: 0, line: 'high' },
    { id: 'windup', dials: ['ki', 'kd'], start: { kp: 3, ki: 4, kd: 3 }, leg: { climb: 'short', arch: true, down: true }, payload: 2, line: 'low' },
    { id: 'noise', dials: ['kp', 'kd'], start: { kp: 3, ki: 1, kd: 5 }, leg: { climb: 'short', rain: true, gust: true }, payload: 0, line: 'low' },
  ];
  globalThis.PID_SCHOOL = CHAPTERS;
  if (typeof document === 'undefined') return;

  const DIALS = ['kp', 'ki', 'kd'];
  const el = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; parent?.append(e); return e; };
  let t = (k) => k, root, cv, g, index = 0, gains, passed = false, onClose = () => {};
  const done = () => Number(localStorage.getItem('pid-school') || 0);
  const C = {};

  function build() {
    const css = getComputedStyle(document.documentElement);
    for (const n of ['ground', 'grid', 'line', 'ink', 'surface', 'trace', 'target', 'danger', 'term-p', 'term-i', 'term-d']) C[n] = css.getPropertyValue(`--ga-${n}`).trim();
    root = el('div', 'toggles', document.body); root.id = 'school'; root.hidden = true;
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true');
    const head = el('header', '', root);
    root.titleEl = el('h2', '', head);
    root.closeBtn = el('button', 'ga-button', head); root.closeBtn.type = 'button';
    root.what = el('p', 'what', root);
    cv = el('canvas', '', root); g = cv.getContext('2d');
    const eq = el('div', 'eq', root);
    eq.append(`${t('eq.thrust')} = `);
    root.terms = {};
    for (const [d, key] of [['kp', 'eq.error'], ['ki', 'eq.sum'], ['kd', 'eq.rate']]) {
      const s = el('span', `term term-${d[1]}`, eq); s.innerHTML = `<b>K${d[1]}</b> &times; ${t(key)}<i></i>`; root.terms[d] = s;
      if (d !== 'kd') eq.append(' + ');
    }
    const sliders = el('div', 'sliders', root); root.inputs = {};
    for (const d of DIALS) {
      const lab = el('label', `term-${d[1]}`, sliders);
      el('span', '', lab).textContent = `K${d[1]}`;
      const input = el('input', '', lab); Object.assign(input, { type: 'range', min: 0, max: SIM.MAX_NOTCH, step: 1 });
      const out = el('output', '', lab);
      input.addEventListener('input', () => { gains[d] = Number(input.value); out.textContent = input.value; judge(); });
      root.inputs[d] = { input, out, lab };
    }
    root.tryEl = el('p', 'try', root);
    root.verdict = el('p', 'verdict', root); root.verdict.setAttribute('role', 'status');
    const foot = el('footer', '', root);
    root.back = el('button', 'ga-button', foot); root.back.type = 'button';
    root.next = el('button', 'ga-button primary', foot); root.next.type = 'button';
    root.closeBtn.addEventListener('click', close);
    root.back.addEventListener('click', () => show(index - 1));
    root.next.addEventListener('click', () => (index + 1 < CHAPTERS.length ? show(index + 1) : close()));
    root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    tick(frame);
  }

  const result = () => { const c = CHAPTERS[index]; return SIM.fly(gains, c.leg, c.payload, c.line, 5); };
  function judge() {
    const c = CHAPTERS[index], r = result();
    if (r.ok && !passed) { passed = true; localStorage.setItem('pid-school', String(Math.max(done(), index + 1))); }
    const why = r.ok ? `school.${c.id}.see`
      : r.cause === 'heat' ? 'keeper.heat'
      : r.cause === 'ceiling' ? (gains.ki >= gains.kp ? 'keeper.ceilingSlow' : gains.ki >= 1 && (c.leg.climb === 'long' || c.leg.arch || c.payload > 0) ? 'keeper.ceilingWind' : 'keeper.ceiling')
      : gains.ki === 0 && (c.leg.down || c.payload) && gains.kp ? 'keeper.floorSag'
      : r.trace.some((p) => p.t < r.at && p.y > r.H) ? 'keeper.floorBounce' : 'keeper.floor';
    root.verdict.textContent = t(why); root.verdict.classList.toggle('ok', r.ok);
    root.next.disabled = !(passed || done() > index);
  }
  function show(i) {
    index = Math.max(0, Math.min(CHAPTERS.length - 1, i));
    const c = CHAPTERS[index]; gains = { ...c.start }; passed = false;
    root.titleEl.textContent = t('school.heading', { n: index + 1, total: CHAPTERS.length, title: t(`school.${c.id}.title`) });
    root.what.textContent = t(`school.${c.id}.what`); root.tryEl.textContent = t(`school.${c.id}.try`);
    for (const d of DIALS) {
      const { input, out, lab } = root.inputs[d];
      input.value = gains[d]; out.textContent = gains[d]; input.disabled = !c.dials.includes(d); lab.classList.toggle('locked', input.disabled);
    }
    root.back.textContent = t('school.back'); root.back.disabled = index === 0;
    root.next.textContent = t(index + 1 < CHAPTERS.length ? 'school.next' : 'school.finish');
    root.closeBtn.textContent = t('school.close');
    judge();
    root.inputs[c.dials[0]].input.focus();
  }
  function close() { root.hidden = true; onClose(); }

  // ---- the live plot ---------------------------------------------------------------------------
  const stroke = (pts, color, width = 2, dash = []) => { g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.beginPath(); pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.setLineDash([]); };
  const text = (s, x, y, color = C.line, size = 14) => { g.fillStyle = color; g.font = `${size}px ui-monospace, Consolas, monospace`; g.fillText(s, x, y); };
  // A plain timer, not requestAnimationFrame: the kernel pauses frames while the start panel is up.
  const tick = (f) => setTimeout(() => f(performance.now()), 16);
  function frame(now) {
    tick(frame);
    if (!root || root.hidden) return;
    const dpr = devicePixelRatio || 1, W = cv.clientWidth, Hh = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(Hh * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const c = CHAPTERS[index], r = result(), H = r.H, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const top = 14, mid = Hh * 0.7, base = Hh - 34, L = 46, R = W - 14;
    const px = (time) => L + (time / SIM.T) * (R - L);
    const py = (alt) => mid - ((alt + 0.7) / (H + 2.1)) * (mid - top);
    g.fillStyle = C.ground; g.fillRect(0, 0, W, Hh);
    for (let x = L; x <= R; x += 40) stroke([[x, top], [x, mid]], C.grid, 0.6);
    for (let a = 0; a <= H + 1; a += 0.5) { stroke([[L, py(a)], [R, py(a)]], C.grid, a % 1 ? 0.5 : 1); if (a % 1 === 0) text(`${a} m`, 6, py(a) + 4, C.line, 12); }
    // the rock gap the flight has to pass through
    const wc = c.leg.arch ? Math.min(SIM.ARCH[c.line], r.width) : r.width, gx = px(SIM.GATE_AT);
    g.fillStyle = C.surface; g.fillRect(gx, py(H - r.width), R - gx, mid - py(H - r.width)); g.fillRect(gx, top, R - gx, py(H + wc) - top);
    stroke([[gx, mid], [gx, py(H - r.width)], [R, py(H - r.width)]], C.line, 2); stroke([[gx, top], [gx, py(H + wc)], [R, py(H + wc)]], C.line, 2);
    if (c.leg.arch) { const ax = px(SIM.CLIMB_AT + 0.25), yb = py(H + SIM.ARCH[c.line]); g.fillStyle = C.surface; g.fillRect(ax, top, gx - ax, yb - top); stroke([[ax, top], [ax, yb], [gx, yb]], C.line, 2); text(t('hazard.arch'), ax + 8, yb - 8); }
    if (c.leg.down) { for (let x = px(1.2); x < px(6.2); x += 110) { stroke([[x, top + 6], [x, top + 40]], C.line, 2); stroke([[x - 6, top + 30], [x, top + 40], [x + 6, top + 30]], C.line, 2); } text(t('hazard.down'), px(1.2) + 10, top + 22); }
    if (c.leg.gust) { const x = px(4.35); stroke([[x, py(H) - 70], [x, py(H) - 22]], C.danger, 3); stroke([[x - 7, py(H) - 34], [x, py(H) - 22], [x + 7, py(H) - 34]], C.danger, 3); text(t('hazard.gust'), x + 10, py(H) - 50, C.danger); }
    if (c.leg.rain) text(t('hazard.rain'), L + 8, top + 16);
    if (c.payload) text(t('forecast.payload', { n: c.payload }), px(1.1), mid - 8, C.target);
    stroke([[px(0), py(0)], [px(SIM.CLIMB_AT), py(0)], [px(SIM.CLIMB_AT), py(H)], [R, py(H)]], C.target, 2, [8, 6]);
    text(t('scope.target'), px(SIM.CLIMB_AT) + 8, py(H) - 8, C.target);
    // the flight: whole trace faint, replay bright
    const stop = r.at ?? SIM.T, loop = 4600, age = now % loop;
    const u = still ? stop : Math.min(stop, (age / 3400) * SIM.T);
    const clampY = (p) => py(Math.max(-0.7, Math.min(H + 1.4, p.y)));
    g.globalAlpha = 0.3; stroke(r.trace.filter((p) => p.t <= stop).map((p) => [px(p.t), clampY(p)]), C.trace, 2); g.globalAlpha = 1;
    const seen = r.trace.filter((p) => p.t <= u), head = seen.at(-1) ?? r.trace[0];
    g.shadowColor = C.trace; g.shadowBlur = 12; stroke(seen.map((p) => [px(p.t), clampY(p)]), C.trace, 3); g.shadowBlur = 0;
    const hx = px(head.t), hy = clampY(head), crashed = r.at !== null && u >= r.at, col = crashed ? C.danger : C.ink;
    stroke([[hx - 16, hy], [hx + 16, hy]], col, 3); g.strokeStyle = col; g.lineWidth = 2; g.strokeRect(hx - 6, hy - 4, 12, 8);
    for (const dx of [-16, 16]) { g.beginPath(); g.ellipse(hx + dx, hy - 6, 10, 2.5, 0, 0, Math.PI * 2); g.stroke(); }
    if (crashed) { stroke([[hx - 12, hy - 12], [hx + 12, hy + 12]], C.danger, 3); stroke([[hx + 12, hy - 12], [hx - 12, hy + 12]], C.danger, 3); }
    // what each term pushed, on one axis
    const amp = (Hh - mid - 44) / 2, zero = mid + 22 + amp;
    stroke([[L, zero], [R, zero]], C.grid, 1); text(t('school.pushes'), 6, mid + 16, C.line, 12);
    for (const [key, name] of [['P', 'term-p'], ['I', 'term-i'], ['D', 'term-d']]) stroke(seen.map((p) => [px(p.t), zero - Math.max(-1, Math.min(1, p[key] / SIM.UMAX)) * amp]), C[name], 2);
    stroke([[hx, mid + 8], [hx, base + 20]], C.line, 1, [3, 3]);
    for (const [d, key] of [['kp', 'P'], ['ki', 'I'], ['kd', 'D']]) root.terms[d].style.setProperty('--on', Math.min(1, Math.abs(head[key]) / SIM.UMAX).toFixed(3));
  }

  window.PID_SCHOOL_UI = {
    done, total: CHAPTERS.length,
    open(translate, closed) { t = translate; onClose = closed ?? (() => {}); if (!root) build(); root.hidden = false; show(Math.min(done(), CHAPTERS.length - 1)); },
  };
})();
