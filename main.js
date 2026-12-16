// View: the canyon leg and the tuner's bench drawn from state every frame as a blueprint.
// Rules commit at once; the flight you watch is a replay of the same PID sim the rules used.
(async function () {
  const t = await window.GAI18n;
  const K = window.GAKernel(window.GAME_RULES);
  const SIM = window.PID_SIM;
  const params = new URLSearchParams(location.search);
  const FAST = params.has('fast');
  const $ = (id) => document.getElementById(id);
  const canvas = $('stage'), g = canvas.getContext('2d');
  const css = getComputedStyle(document.documentElement);
  const role = (name) => css.getPropertyValue(`--ga-${name}`).trim();
  const C = Object.fromEntries(['ground', 'grid', 'line', 'ink', 'surface', 'trace', 'target', 'danger', 'term-p', 'term-i', 'term-d'].map((n) => [n, role(n)]));
  const TERM = { p: C['term-p'], i: C['term-i'], d: C['term-d'] };
  const hotspots = $('hotspots'), bubbles = $('bubbles'), hudActions = $('hud-actions'), ceremony = $('ceremony');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => FAST || reducedMotion.matches;
  const clockNow = () => (window.GAPlayTime ? window.GAPlayTime() : performance.now());
  const DIALS = ['kp', 'ki', 'kd'];
  let flight = null;        // the replay on screen: { r, legIndex, line, payload, start }
  let pulse = null;         // { term, start } after a dial turn
  let kestrelFrame = null, revision = 0, reaction = null;
  const store = (k, d) => Number(localStorage.getItem(k) || d);
  let level = params.get('seed') ? 2 : Math.min(store('pid-level', 1), store('pid-won', 0) + 1);   // a pinned seed runs the stock game: challenge 2
  let runs = 0;   // each retry flies a fresh canyon unless the URL pins a seed
  const seedNow = () => Number(params.get('seed')) || 1 + runs;
  // A seed pinned in the URL (replays, checks) gets the stock game, exactly what reset(seed) gives;
  // a player gets the challenge they picked.
  let picked = !params.get('seed');
  const newRun = () => (picked ? K.api.reset({ seed: seedNow(), split: 'train', difficulty: level }) : K.api.reset(seedNow()));

  // ---- sound: three soft synth blips and a mute switch -------------------------------------
  let audio = null, master = null, cues = 0, endCued = false, flightTimer = 0, muted = localStorage.getItem('pid-muted') === '1';
  function blip(freq, dur = 0.09, type = 'sine', vol = 0.05, slide = 0, tag = null) {
    if (muted || FAST) return;
    try {
      audio ??= new AudioContext();
      if (!master) { master = audio.createGain(); master.connect(audio.destination); }
      const o = audio.createOscillator(), v = audio.createGain(), at = audio.currentTime;
      o.type = type; o.frequency.setValueAtTime(freq, at);
      if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, at + dur);
      v.gain.setValueAtTime(vol, at); v.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(v).connect(master); o.start(at); o.stop(at + dur);
      if (tag) window.__GA_AUDIO_PROBE__?.observeStinger(tag.id, v, at, at + dur, tag);   // lets the audio check match cue to event
    } catch { /* no audio device: the game stays fully playable silent */ }
  }

  // A cue is a sound tied to something the player sees change: the element is stamped even when
  // muted, so the picture alone carries the same event.
  function cue(id, role, el, ...sound) {
    const occurrence = `${revision}/${++cues}/${id}`;
    el.dataset.gaAudioOccurrence = occurrence;
    blip(sound[0], sound[1], sound[2], sound[3], sound[4], { id, role, occurrence });
  }

  // ---- camera ------------------------------------------------------------------------------
  const WORLD = { w: 1600, h: 900 };
  const cam = { s: 1, ox: 0, oy: 0, W: 0, H: 0 };
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    cam.W = innerWidth; cam.H = innerHeight;
    canvas.width = Math.round(cam.W * dpr); canvas.height = Math.round(cam.H * dpr);
    canvas.style.width = `${cam.W}px`; canvas.style.height = `${cam.H}px`;
    cam.s = Math.min(cam.W / WORLD.w, cam.H / WORLD.h);
    cam.ox = (cam.W - WORLD.w * cam.s) / 2; cam.oy = (cam.H - WORLD.h * cam.s) / 2;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const toScreen = (x, y) => ({ x: cam.ox + x * cam.s, y: cam.oy + y * cam.s });

  // ---- world geometry ------------------------------------------------------------------------
  const X0 = 240, X1 = 1380, PAD_Y = 560, PX_PER_M = 82, GROUND_Y = 612, SKY_Y = 168;
  const tx = (time) => X0 + (time / SIM.T) * (X1 - X0);
  const ay = (alt) => PAD_Y - alt * PX_PER_M;
  const DIAL = { kp: { x: 540, y: 738 }, ki: { x: 800, y: 738 }, kd: { x: 1060, y: 738 } };
  const SIGN = { high: { x: 150, y: 290 }, low: { x: 150, y: 420 } };
  const SCOPE = { x: 1200, y: 640, w: 340, h: 184 };

  // What the scene shows: the flight being replayed, or the leg waiting on the pad.
  function scene(S) {
    if (flight) return { legIndex: flight.legIndex, leg: S.legs[flight.legIndex], line: flight.line, payload: flight.payload };
    const i = Math.min(S.leg, S.legsTotal - 1);
    return { legIndex: i, leg: S.legs[i], line: S.line, payload: S.payload };
  }
  const restAlt = (S) => {                    // where the current tune hovers on the pad
    const W = 1.5 * S.payload, kp = S.gains.kp * SIM.GAIN.kp;
    return S.gains.ki || !kp ? 0 : Math.max(-0.5, -W / kp);
  };

  // ---- drawing helpers -------------------------------------------------------------------------
  const line = (pts, color, width = 2, dash = []) => {
    g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash);
    g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.setLineDash([]);
  };
  const label = (text, x, y, color = C.line, size = 17, align = 'left') => {
    g.fillStyle = color; g.font = `${size}px ui-monospace, Consolas, monospace`; g.textAlign = align; g.fillText(text, x, y);
  };
  function rock(pts) {                         // rock is line and hatch, never tone
    g.save(); g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
    g.fillStyle = C.surface; g.fill(); g.clip();
    g.strokeStyle = C.grid; g.lineWidth = 2;
    for (let x = -900; x < WORLD.w + 100; x += 18) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 900, 900); g.stroke(); }
    g.restore(); g.shadowColor = C.line; g.shadowBlur = 10; line([...pts, pts[0]], C.line, 2.5); g.shadowBlur = 0;
  }
  function arrow(x, y, len, color, width = 3) {
    line([[x, y], [x, y + len]], color, width); line([[x - 8, y + len - 12], [x, y + len], [x + 8, y + len - 12]], color, width);
  }

  function drawGrid() {
    g.fillStyle = C.ground; g.fillRect(-2000, -2000, 6000, 6000);
    for (let x = -400; x <= WORLD.w + 400; x += 40) line([[x, -400], [x, WORLD.h + 400]], C.grid, x % 200 ? 0.6 : 1.4);
    for (let y = -400; y <= WORLD.h + 400; y += 40) line([[-400, y], [WORLD.w + 400, y]], C.grid, y % 200 ? 0.6 : 1.4);
  }

  // Far ridges, an altitude ruler and the storm front: the clock you can see coming.
  function drawBackdrop(S, now) {
    for (const k of [0, 1]) {
      const pts = [];
      for (let x = -320; x <= WORLD.w + 320; x += 40) pts.push([x, 420 - k * 90 + Math.sin(x * 0.011 + k * 2) * 46 + Math.sin(x * 0.031 + k) * 16]);
      g.beginPath(); g.moveTo(-320, GROUND_Y); pts.forEach(([x, y]) => g.lineTo(x, y)); g.lineTo(WORLD.w + 320, GROUND_Y); g.closePath();
      g.fillStyle = C.grid; g.globalAlpha = k ? 0.16 : 0.28; g.fill(); g.globalAlpha = k ? 0.5 : 0.8; line(pts, C.grid, 1.5); g.globalAlpha = 1;
    }
    for (let i = 0; i < 26; i++) { const x = (i * 197) % 1500 + 60, y = 150 + (i * 83) % 190, tw = still() ? 1 : 0.6 + 0.4 * Math.sin(now / 600 + i); g.globalAlpha = 0.5 * tw; line([[x - 3, y], [x + 3, y]], C.line, 1); line([[x, y - 3], [x, y + 3]], C.line, 1); }
    g.globalAlpha = 1;
    const rx = tx(SIM.CLIMB_AT) - 26;                                           // altitude ruler, metres
    line([[rx, ay(0)], [rx, ay(4.5)]], C.line, 1);
    for (let a = 0; a <= 4.5; a += 0.5) { line([[rx - (a % 1 ? 5 : 10), ay(a)], [rx, ay(a)]], C.line, 1); if (a % 1 === 0 && a) label(`${a} m`, rx - 14, ay(a) + 5, C.line, 13, 'right'); }
    const used = 1 - Math.max(0, S.clock) / S.clockMax, edge = -320 + used * (WORLD.w + 320), danger = S.clock - (S.line === 'high' ? 1 : 0) - (S.legsTotal - S.leg) <= 0;
    if (used > 0) {
      const grd = g.createLinearGradient(edge - 380, 0, edge, 0);
      grd.addColorStop(0, '#040d1ecc'); grd.addColorStop(1, '#040d1e00');
      g.fillStyle = '#040d1ecc'; g.fillRect(-320, SKY_Y - 400, Math.max(0, edge - 60 + 320), 400 + 66); g.fillStyle = grd; g.fillRect(edge - 380, SKY_Y - 400, 380, 466);
      g.strokeStyle = C.line; g.lineWidth = 1.5; g.globalAlpha = 0.7;
      for (let x = edge - 40; x > -320; x -= 64) { g.beginPath(); g.arc(x, SKY_Y + 44 + Math.sin(x * 0.05) * 8, 34, 0.1 * Math.PI, 0.9 * Math.PI); g.stroke(); }
      g.globalAlpha = 1;
      if (danger && !still() && now % 1700 < 110) { const lx = Math.max(80, edge - 120); g.shadowColor = C.target; g.shadowBlur = 16; line([[lx, SKY_Y + 60], [lx - 14, SKY_Y + 100], [lx + 6, SKY_Y + 104], [lx - 10, SKY_Y + 150]], C.target, 3); g.shadowBlur = 0; }
    }
  }

  // Eight vials: delivered, broken, still to fly.
  function drawRack(S, shown) {
    for (let i = 0; i < S.legsTotal; i++) {
      const x = 430 + i * 30, y = 620, res = i < shown ? S.results[i] : undefined;
      const col = res === true ? C.trace : res === false ? C.danger : C.line;
      g.globalAlpha = res === undefined ? 0.5 : 1;
      if (res === true) { g.shadowColor = C.trace; g.shadowBlur = 10; g.fillStyle = C.trace; g.fillRect(x - 5, y - 6, 10, 16); g.shadowBlur = 0; }
      g.strokeStyle = col; g.lineWidth = 2; g.strokeRect(x - 5, y - 6, 10, 16); line([[x - 3, y - 10], [x + 3, y - 10]], col, 2);
      if (res === false) line([[x - 8, y - 8], [x + 8, y + 12]], C.danger, 2.5);
      if (i === S.leg && !flight) line([[x - 7, y + 15], [x + 7, y + 15]], C.target, 2.5);
    }
    g.globalAlpha = 1;
  }

  function drawCanyon(sc, now) {
    const { leg, line: route } = sc, H = SIM.CLIMB[leg.climb];
    const w = SIM.WIDTH[route], wc = leg.arch ? Math.min(SIM.ARCH[route], w) : w;
    const gx = tx(SIM.GATE_AT), right = WORLD.w + 300;
    rock([[-300, GROUND_Y], [gx, GROUND_Y], [gx, ay(H - w)], [right, ay(H - w)], [right, WORLD.h + 300], [-300, WORLD.h + 300]]);
    rock([[gx, SKY_Y - 400], [right, SKY_Y - 400], [right, ay(H + wc)], [gx, ay(H + wc)]]);
    if (leg.arch) {
      const ax = tx(SIM.CLIMB_AT + 0.25), yb = ay(H + SIM.ARCH[route]);
      rock([[ax, SKY_Y - 400], [gx + 4, SKY_Y - 400], [gx + 4, yb], [ax + 60, yb], [ax, yb - 70]]);
      label(t('hazard.arch'), ax + 70, yb - 12, C.line, 15);
    }
    // target height: the line the controller is asked to hold
    g.shadowColor = C.target; g.shadowBlur = 8; line([[X0 - 60, ay(0)], [tx(SIM.CLIMB_AT), ay(0)], [tx(SIM.CLIMB_AT), ay(H)], [X1 + 40, ay(H)]], C.target, 2, [10, 8]); g.shadowBlur = 0;
    label(t('scope.target'), tx(SIM.CLIMB_AT) + 10, ay(H) - 10, C.target, 15);
    // pad and ridge station
    line([[X0 - 46, PAD_Y + 26], [X0 + 46, PAD_Y + 26]], C.ink, 4); line([[X0, PAD_Y + 26], [X0, GROUND_Y]], C.line, 2);
    const sx = X1 + 70, sy = ay(H - w);
    line([[sx - 30, sy], [sx - 30, sy - 46], [sx + 30, sy - 46], [sx + 30, sy]], C.ink, 2.5); line([[sx - 38, sy - 46], [sx, sy - 70], [sx + 38, sy - 46]], C.ink, 2.5);
    // weather
    const drift = still() ? 0 : (now / 28) % 46;
    if (leg.down) for (let x = tx(1.2); x < tx(6.2); x += 150) arrow(x, SKY_Y + 20 + (still() ? 0 : (now / 40) % 24), 60, C.line, 2.5);
    if (leg.down) label(t('hazard.down'), tx(1.2) + 14, SKY_Y + 44, C.line, 15);
    if (leg.gust) { for (const dx of [-14, 0, 14]) arrow(tx(4.35) + dx, ay(H) - 150, 92, C.danger, 3); label(t('hazard.gust'), tx(4.35) + 28, ay(H) - 120, C.danger, 15); }
    if (leg.rain) { g.globalAlpha = 0.55; for (let x = 60; x < WORLD.w; x += 46) for (let y = SKY_Y; y < GROUND_Y - 30; y += 74) line([[x + drift, y + drift * 1.6], [x + drift - 7, y + drift * 1.6 + 18]], C.line, 1.5); g.globalAlpha = 1; }
    if (leg.pickup && !flight) { g.strokeStyle = C.target; g.lineWidth = 2.5; g.strokeRect(X0 + 60, PAD_Y - 4, 30, 30); label('+', X0 + 75, PAD_Y + 18, C.target, 20, 'center'); }
  }

  function drawSigns(sc) {
    for (const name of ['high', 'low']) {
      const { x, y } = SIGN[name], on = sc.line === name;
      line([[x, y + 34], [x, y + 96]], C.line, 2);
      g.fillStyle = on ? C.target : C.surface; g.fillRect(x - 74, y - 34, 148, 68);
      g.strokeStyle = on ? C.target : C.line; g.lineWidth = 2.5; g.strokeRect(x - 74, y - 34, 148, 68);
      const gap = name === 'high' ? 8 : 20;        // the sign shows the gap it leads to
      line([[x - 60, y - gap], [x + 60, y - gap]], on ? C.ground : C.line, 3); line([[x - 60, y + gap], [x + 60, y + gap]], on ? C.ground : C.line, 3);
      line([[x - 48, y], [x + 40, y]], on ? C.ground : C.target, 2, [6, 5]);
      label(t(`line.${name}`).toUpperCase(), x, y - 42, on ? C.target : C.line, 15, 'center');
    }
  }

  function drawKestrel(x, y, opts = {}) {
    const { payload = 0, thrust = 0, crashed = false, sat = false, spin = 0 } = opts;
    g.save(); g.translate(x, y); if (crashed) g.rotate(0.5);
    const col = crashed ? C.danger : C.ink;
    line([[-44, 0], [44, 0]], col, 3.5);                                   // arms
    g.strokeStyle = col; g.lineWidth = 3; g.strokeRect(-16, -9, 32, 20);     // body
    for (const dx of [-44, 44]) {                                           // rotors flare with thrust
      line([[dx, 0], [dx, -12]], col, 2.5);
      g.beginPath(); g.ellipse(dx, -14, 26 + 8 * Math.min(1, Math.abs(thrust)), 4 + (sat ? 3 : 0), 0, 0, Math.PI * 2);
      g.strokeStyle = sat ? C.target : col; g.lineWidth = sat ? 3.5 : 2.5; g.stroke();
      if (!crashed) { const w = Math.cos(spin + dx) * 24; line([[dx - w, -14], [dx + w, -14]], col, 2); }   // blade
      if (!crashed && thrust > 0.05) { g.globalAlpha = 0.5; for (const o of [-10, 0, 10]) line([[dx + o, -6], [dx + o * 1.5, -6 + 14 + 40 * Math.min(1, thrust)]], sat ? C.target : C.line, 1.5); g.globalAlpha = 1; }
    }
    g.strokeStyle = C.trace; g.lineWidth = 2.5; g.strokeRect(-5, 11, 10, 15);  // the glass vial
    if (crashed) line([[-9, 13], [9, 25]], C.danger, 3);
    for (let i = 0; i < payload; i++) { g.strokeStyle = C.target; g.lineWidth = 2; g.strokeRect(-34 + i * 24 + (i ? 14 : 0) - (i === 0 ? 0 : 0), 13, 14, 14); }
    g.restore();
    const b = (wx, wy, w, h) => ({ ...toScreen(wx, wy), width: w * cam.s, height: h * cam.s });
    const root = toScreen(x, y + 28), body = b(x - 72, y - 22, 144, 52);
    kestrelFrame = {
      actor: { id: 'kestrel', kind: 'actor', layer: canvas, bounds: body, height: body.height, face: b(x - 16, y - 9, 32, 20), root, contact: { point: root, surface: root } },
      life: { id: 'kestrel', role: 'player', x: body.x + body.width / 2, y: body.y, height: body.height,
        state: reaction?.pose ?? 'idle', action: reaction?.id, revision },
    };
  }

  function drawKeeper(sc, mood) {
    const H = SIM.CLIMB[sc.leg.climb], x = X1 + 70, y = ay(H - SIM.WIDTH[sc.line]) - 76;
    g.strokeStyle = C.ink; g.lineWidth = 2.5; g.beginPath(); g.arc(x, y - 22, 9, 0, Math.PI * 2); g.stroke();
    line([[x, y - 13], [x, y + 6]], C.ink, 2.5);
    const up = mood === 'cheer' ? -20 : mood === 'wince' ? 8 : -6;
    line([[x, y - 8], [x - 22, y - 8 + up]], C.ink, 2.5);                  // lamp arm
    g.beginPath(); g.arc(x - 26, y - 8 + up, 7, 0, Math.PI * 2); g.fillStyle = mood === 'wince' ? C.surface : C.target; g.fill();
    g.strokeStyle = C.target; g.lineWidth = 2; g.stroke();
    if (mood !== 'wince') { const gl = g.createRadialGradient(x - 26, y - 8 + up, 2, x - 26, y - 8 + up, mood === 'cheer' ? 90 : 46); gl.addColorStop(0, C.target + '88'); gl.addColorStop(1, C.target + '00'); g.fillStyle = gl; g.fillRect(x - 130, y - 110, 220, 200); }
  }

  function drawBench(S) {
    line([[380, 650], [1170, 650]], C.line, 1.5); line([[380, 650], [380, 830]], C.line, 1.5); line([[1170, 650], [1170, 830]], C.line, 1.5);
    const open = K.def.unlocked(S);
    for (const d of DIALS) {
      const { x, y } = DIAL[d], on = open.includes(d), n = S.gains[d], col = on ? TERM[d[1]] : C.grid;
      g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 52, 0, Math.PI * 2); g.stroke();
      for (let i = 0; i <= SIM.MAX_NOTCH; i++) {                               // seven notches around the dial
        const a = Math.PI * (0.75 + 1.5 * i / SIM.MAX_NOTCH);
        line([[x + Math.cos(a) * 52, y + Math.sin(a) * 52], [x + Math.cos(a) * (i <= n ? 38 : 45), y + Math.sin(a) * (i <= n ? 38 : 45)]], i <= n && on ? col : C.line, i <= n ? 4 : 1.5);
      }
      const a = Math.PI * (0.75 + 1.5 * n / SIM.MAX_NOTCH);
      if (on && n) { g.shadowColor = col; g.shadowBlur = 14; g.strokeStyle = col; g.lineWidth = 6; g.beginPath(); g.arc(x, y, 52, Math.PI * 0.75, a); g.stroke(); g.shadowBlur = 0; }
      line([[x, y], [x + Math.cos(a) * 34, y + Math.sin(a) * 34]], on ? C.ink : C.grid, 4);
      label(`K${d[1]}`, x, y - 62, col, 22, 'center'); label(String(n), x, y + 32, on ? C.ink : C.grid, 20, 'center');
      label(on ? t(`dial.${d}`).split(' · ')[1] : t('tag.locked', { leg: DIALS.indexOf(d) + 1 }), x, y + 80, on ? C.line : C.grid, 14, 'center');
    }
    for (let i = 0; i < S.turnsMax; i++) {                                    // wrench-turn pips
      g.beginPath(); g.arc(408, 692 + i * 28, 8, 0, Math.PI * 2); g.strokeStyle = C.target; g.lineWidth = 2; g.stroke();
      if (i < S.turns) { g.fillStyle = C.target; g.fill(); }
    }
  }

  // The flight recorder: the last trace against its target, with what each term pushed.
  function drawScope(S, uNow) {
    const { x, y, w, h } = SCOPE;
    g.fillStyle = C.ground; g.fillRect(x, y, w, h); g.strokeStyle = C.line; g.lineWidth = 1.5; g.strokeRect(x, y, w, h);
    label(t('scope.title'), x + 8, y + 18, C.line, 14);
    const last = flight ? { leg: flight.legIndex, line: flight.line, gains: flight.gains, payload: flight.payload } : S.last;
    if (!last) return;
    const leg = S.legs[last.leg], r = SIM.fly(last.gains, leg, last.payload, last.line, last.leg), H = r.H;
    const px = (time) => x + 10 + (time / SIM.T) * (w - 20), top = y + 28, mid = y + 118;
    const py = (alt) => mid - ((alt + 0.6) / (H + 1.6)) * (mid - top);
    g.fillStyle = C.surface; g.fillRect(px(SIM.GATE_AT), py(H + r.width), px(SIM.T) - px(SIM.GATE_AT), py(H - r.width) - py(H + r.width));
    line([[px(0), py(0)], [px(SIM.CLIMB_AT), py(0)], [px(SIM.CLIMB_AT), py(H)], [px(SIM.T), py(H)]], C.target, 1.5, [5, 4]);
    const pts = r.trace.filter((p) => p.t <= uNow);
    g.shadowColor = C.trace; g.shadowBlur = 8; line(pts.map((p) => [px(p.t), py(Math.max(-0.6, Math.min(H + 1, p.y)))]), C.trace, 2); g.shadowBlur = 0;
    if (r.at !== null && uNow >= r.at) { const p = r.trace.find((q) => q.t >= r.at) ?? r.trace.at(-1); line([[px(p.t) - 6, py(p.y) - 6], [px(p.t) + 6, py(p.y) + 6]], C.danger, 3); line([[px(p.t) + 6, py(p.y) - 6], [px(p.t) - 6, py(p.y) + 6]], C.danger, 3); }
    const base = y + h - 34, amp = 26;                                          // P, I, D pushes on one axis
    line([[px(0), base], [px(SIM.T), base]], C.grid, 1);
    for (const [key, col] of [['P', TERM.p], ['I', TERM.i], ['D', TERM.d]]) line(pts.map((p) => [px(p.t), base - Math.max(-1, Math.min(1, p[key] / SIM.UMAX)) * amp]), col, 1.6);
    ['P', 'I', 'D'].forEach((k, i) => label(k, x + w - 54 + i * 16, y + 18, TERM[k.toLowerCase()], 14));
  }

  function drawEnding(now) {
    const st = K.api.status();
    if (st === 'playing' || (flight && st !== 'won')) return;   // a win reads at once, even over the last flight
    if (st === 'won') {                                                         // every station lamp lit
      const grd = g.createRadialGradient(cam.W / 2, cam.H * 0.4, 10, cam.W / 2, cam.H * 0.4, cam.W * 0.7);
      grd.addColorStop(0, C.target + 'aa'); grd.addColorStop(1, C.target + '00');
      g.fillStyle = grd; g.fillRect(0, 0, cam.W, cam.H);
      g.strokeStyle = C.trace; g.lineWidth = Math.max(8, cam.H * 0.018); g.lineJoin = 'round';   // the tick that answers the loss cross
      g.beginPath(); g.moveTo(cam.W * 0.4, cam.H * 0.45); g.lineTo(cam.W * 0.47, cam.H * 0.58); g.lineTo(cam.W * 0.62, cam.H * 0.27); g.stroke();
      g.fillStyle = C.target;
      for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(cam.W * (0.15 + 0.1 * i), cam.H * 0.4 - Math.sin(i * 0.45) * cam.H * 0.12, cam.H * 0.022, 0, Math.PI * 2); g.fill(); }
    } else {                                                                    // the storm front closes the canyon
      g.fillStyle = C.ground + 'd0'; g.fillRect(0, 0, cam.W, cam.H);
      g.strokeStyle = C.danger; g.lineWidth = Math.max(8, cam.H * 0.018);
      g.beginPath(); g.moveTo(cam.W * 0.38, cam.H * 0.25); g.lineTo(cam.W * 0.62, cam.H * 0.6); g.moveTo(cam.W * 0.62, cam.H * 0.25); g.lineTo(cam.W * 0.38, cam.H * 0.6); g.stroke();
      g.strokeStyle = C.line; g.lineWidth = 2;
      for (let x = 0; x < cam.W; x += 34) { const d = still() ? 0 : (now / 12 + x * 3) % cam.H; g.beginPath(); g.moveTo(x, d); g.lineTo(x - 12, d + 30); g.stroke(); }
    }
  }

  const terms = { p: $('term-p'), i: $('term-i'), d: $('term-d') };
  function lightTerms(P, I, D, lit) {
    const v = { p: P, i: I, d: D };
    for (const k of ['p', 'i', 'd']) { terms[k].style.setProperty('--on', Math.min(1, Math.abs(v[k]) / SIM.UMAX).toFixed(3)); terms[k].classList.toggle('lit', lit === k); }
  }

  const REPLAY_MS = 3400, HOLD_MS = 900;
  function drawWorld(now) {
    const S = K.S, sc = scene(S);
    g.fillStyle = C.ground; g.fillRect(0, 0, cam.W, cam.H);
    g.save(); g.translate(cam.ox, cam.oy); g.scale(cam.s, cam.s);
    drawGrid(); drawBackdrop(S, now); drawCanyon(sc, now); drawSigns(sc);
    let uNow = SIM.T, mood = 'idle';
    if (flight) {
      const r = flight.r, age = performance.now() - flight.start;
      uNow = still() ? SIM.T : Math.min(SIM.T, (age / REPLAY_MS) * SIM.T);
      const stopAt = r.at ?? SIM.T, shown = Math.min(uNow, stopAt);
      const pts = r.trace.filter((p) => p.t <= shown), p = pts.at(-1) ?? r.trace[0];
      // the plotted path shows at once where this flight ends; Kestrel then flies it
      const end = r.trace.filter((q) => q.t <= stopAt).at(-1), endCol = r.at === null ? C.trace : C.danger;
      g.globalAlpha = 0.45; g.setLineDash([6, 8]); line(r.trace.filter((q) => q.t <= stopAt).map((q) => [tx(q.t), ay(q.y)]), endCol, 2.5); g.setLineDash([]);
      g.globalAlpha = 0.8; g.strokeStyle = endCol; g.lineWidth = 3; g.beginPath(); g.arc(tx(end.t), ay(end.y), 22, 0, Math.PI * 2); g.stroke();
      if (r.at !== null) { line([[tx(end.t) - 12, ay(end.y) - 12], [tx(end.t) + 12, ay(end.y) + 12]], endCol, 3); line([[tx(end.t) + 12, ay(end.y) - 12], [tx(end.t) - 12, ay(end.y) + 12]], endCol, 3); }
      g.globalAlpha = 1;
      g.shadowColor = C.trace; g.shadowBlur = 14; line(pts.map((q) => [tx(q.t), ay(q.y)]), C.trace, 3.5); g.shadowBlur = 0;
      const crashed = r.at !== null && uNow >= r.at;
      if (crashed) { line(pts.slice(-6).map((q) => [tx(q.t), ay(q.y)]), C.danger, 5); g.strokeStyle = C.danger; g.lineWidth = 3; g.beginPath(); g.arc(tx(p.t), ay(p.y), 30, 0, Math.PI * 2); g.stroke(); }
      const jolt = crashed && !still() && age % 120 < 60 ? 3 : 0;
      drawKestrel(tx(p.t) + jolt, ay(p.y), { payload: flight.payload, thrust: p.u / SIM.UMAX, sat: p.sat, crashed, spin: still() ? 0 : now / 28 });
      lightTerms(p.P, p.I, p.D, crashed ? r.term : null);
      mood = crashed ? 'wince' : uNow >= SIM.T ? 'cheer' : 'idle';
      if (age > (still() ? HOLD_MS : REPLAY_MS * (stopAt / SIM.T) + HOLD_MS)) { flight = null; layout(); }
    } else {
      const bob = still() ? 0 : Math.sin(now / 420) * 2.5;
      drawKestrel(X0, ay(restAlt(S)) + bob, { payload: S.payload, spin: still() ? 0 : now / 90 });
      const on = pulse && clockNow() - pulse.start < 450 ? pulse.term : null;
      lightTerms(on === 'p' ? SIM.UMAX : 0, on === 'i' ? SIM.UMAX : 0, on === 'd' ? SIM.UMAX : 0, still() ? on : null);
      mood = S.last ? (S.last.ok ? 'cheer' : 'wince') : 'idle';
    }
    drawKeeper(sc, mood); drawRack(S, flight ? flight.legIndex : S.legsTotal); drawBench(S); drawScope(S, uNow);
    g.restore();
    const vg = g.createRadialGradient(cam.W / 2, cam.H / 2, cam.H * 0.45, cam.W / 2, cam.H / 2, cam.W * 0.75);   // drafting-lamp falloff
    vg.addColorStop(0, '#02081400'); vg.addColorStop(1, '#020814b0'); g.fillStyle = vg; g.fillRect(0, 0, cam.W, cam.H);
    drawEnding(now);
  }

  // ---- DOM: hotspots on the dials and line signs, HUD, forecast, keeper's line ------------
  function place(el, wx, wy) { const c = toScreen(wx, wy); el.style.left = `${c.x}px`; el.style.top = `${c.y}px`; }
  function hotspot(a, wx, wy, r, mark, tagText, previewText) {
    const b = document.createElement('button');
    b.className = 'hotspot'; b.type = 'button';
    b.setAttribute('data-ga-action', a.id); b.dataset.gaWorldObject = a.at;
    b.setAttribute('aria-label', `${tagText}: ${previewText}`);
    const c = toScreen(wx, wy), rr = Math.max(22, r * cam.s);
    Object.assign(b.style, { left: `${c.x - rr}px`, top: `${c.y - rr}px`, width: `${2 * rr}px`, height: `${2 * rr}px` });
    const m = document.createElement('span'); m.className = 'mark'; m.textContent = mark; m.setAttribute('aria-hidden', 'true');
    const p = document.createElement('span'); p.dataset.gaPreview = ''; p.textContent = previewText;
    b.append(m, p);
    return b;
  }
  function keeperLine(S) {
    if (!S.lastAction) return 'keeper.start';
    if (S.lastAction !== 'launch') return `keeper.${S.lastAction}`;
    const L = S.last, leg = S.legs[L.leg];
    if (L.ok) return L.line === 'high' ? 'keeper.okHigh' : 'keeper.ok';
    if (L.cause === 'heat') return 'keeper.heat';
    if (L.cause === 'ceiling') return L.gains.ki >= L.gains.kp ? 'keeper.ceilingSlow' : L.gains.ki >= 1 && (leg.climb === 'long' || leg.arch) ? 'keeper.ceilingWind' : 'keeper.ceiling';
    if (L.gains.ki === 0 && L.gains.kp > 0 && (leg.down || L.payload > 0)) return 'keeper.floorSag';
    const r = SIM.fly(L.gains, leg, L.payload, L.line, L.leg);          // was it up there and fell back, or never arrived?
    return r.trace.some((p) => p.t < r.at && p.y > r.H) ? 'keeper.floorBounce' : 'keeper.floor';
  }
  function layout() {
    const S = K.S, status = K.api.status(), sc = scene(S);
    hotspots.innerHTML = ''; hudActions.innerHTML = '';
    const turnsEl = $('turns');
    for (const a of K.api.legalActions()) {
      const dial = /^(kp|ki|kd)-(up|down)$/.exec(a.id);
      if (dial) {
        const [, d, dir] = dial, n = S.gains[d], to = n + (dir === 'up' ? 1 : -1);
        const b = hotspot(a, DIAL[d].x + (dir === 'up' ? 86 : -86), DIAL[d].y, 36, t(`action.${dir}`), t(`dial.${d}`), t('preview.notch', { to }));
        b.setAttribute('aria-describedby', 'turns');
        if (!S.turn && a.id === 'kp-up') { const tag = document.createElement('span'); tag.className = 'tag ga-tooltip'; tag.dataset.gaPrompt = a.id; tag.textContent = t('tag.firstUp'); b.prepend(tag); }
        hotspots.appendChild(b);
      } else if (a.id === 'launch') {
        const b = hotspot(a, X0 + 10, PAD_Y + 6, 72, '', t('tag.launch'), t('action.launch', { line: t(`line.${S.line}`) }));   // the ring sits on Kestrel: the drone is the button
        b.classList.add('launch');
        hotspots.appendChild(b);
      } else if (a.at) {
        const name = a.id === 'take-high' ? 'high' : 'low';
        const b = hotspot(a, SIGN[name].x, SIGN[name].y, 62, '', t(`tag.${name}`), t(`preview.${name}`));
        const d = document.createElement('span'); d.dataset.gaDelta = 'clock'; d.dataset.gaValue = name === 'high' ? '1' : '-1';
        d.textContent = t(`delta.${name}`);
        const once = document.createElement('span'); once.dataset.gaLimit = '1/1'; once.textContent = t('limit.once');
        b.querySelector('[data-ga-preview]').append(' ', d); once.className = 'limit'; b.append(once);
        hotspots.appendChild(b);
      }
    }
    turnsEl.textContent = t('hud.turns', { turns: S.turns, max: S.turnsMax });
    turnsEl.dataset.gaLimit = `${S.turns}/${S.turnsMax}`;
    place(turnsEl, 380, 838); turnsEl.hidden = status !== 'playing';
    place($('equation'), 800, 118);
    // forecast card pinned over the bench
    const f = $('forecast'), hz = K.def.hazards(sc.leg), next = S.legs[sc.legIndex + 1];
    const items = [sc.leg.climb === 'long' ? null : 'short', ...hz, sc.leg.pickup ? 'pickup' : null].filter(Boolean);
    f.innerHTML = '';
    const h2 = document.createElement('h2'); h2.textContent = t('forecast.title', { leg: sc.legIndex + 1 });
    const ul = document.createElement('ul');
    for (const h of items) { const li = document.createElement('li'); li.textContent = t(`hazard.${h}`); ul.append(li); }
    const nx = document.createElement('p'); nx.className = 'next';
    nx.textContent = t('forecast.next', { hazard: t(`hazard.${next ? K.def.hazards(next)[0] ?? 'calm' : 'none'}`) });
    f.append(h2, ul, nx);
    if (sc.payload) { const pl = document.createElement('p'); pl.className = 'next'; pl.textContent = t('forecast.payload', { n: sc.payload }); f.append(pl); }
    place(f, 40, 640);
    f.hidden = status !== 'playing';   // the run history takes this corner on the result screen
    // keeper's one line: what just happened, in the tuner's words
    const bubble = document.createElement('div');
    bubble.className = 'bubble'; bubble.setAttribute('role', 'status');
    const pending = Boolean(flight) && status === 'playing';   // the flight is still in the air: no spoilers
    bubble.textContent = t(pending ? 'keeper.away' : keeperLine(S));
    if (S.lastAction) bubble.dataset.gaConfirmed = S.lastAction;
    const H = SIM.CLIMB[sc.leg.climb], k = toScreen(X1 - 30, Math.max(250, ay(H) - 110));
    bubble.style.top = `${k.y}px`; bubbles.replaceChildren(bubble);
    const inset = bubble.offsetWidth / 2 + 6;
    bubble.style.left = `${Math.max(inset, Math.min(k.x, cam.W - inset))}px`;
    bubble.hidden = status !== 'playing' && !flight;
    // HUD
    $('goal').textContent = t(S.turn ? 'goal.next' : 'goal.start', { n: Math.max(0, 2 * (S.legsTotal - S.leg) - S.clock) }); $('goal').hidden = status !== 'playing';
    $('legs').textContent = t('hud.leg', { level: t(`level.${S.level}`), leg: sc.legIndex + 1, legs: S.legsTotal });
    $('school-open').textContent = t('action.school');
    $('clock-value').textContent = String(Math.max(0, S.clock));
    const legsLeft = S.legsTotal - S.leg, clockDanger = status === 'playing' && (S.clock - (S.line === 'high' ? 1 : 0) <= legsLeft || S.clock <= (S.line === 'high' ? 3 : 2));   // a launch costs 2, a narrow-line crash 3
    $('clock').dataset.gaLevel = clockDanger ? 'danger' : 'ok'; $('clock-warning').hidden = !clockDanger;
    const limit = S.legsTotal - S.target + 1, brokenDanger = status === 'playing' && S.broken >= limit - 1;
    $('broken-value').textContent = `${S.broken - (pending && !S.last.ok ? 1 : 0)}/${limit}`;
    $('broken').dataset.gaLevel = brokenDanger ? 'danger' : 'ok'; $('broken-warning').hidden = !brokenDanger;
    $('delivered').textContent = t('hud.delivered', { delivered: S.delivered - (pending && S.last.ok ? 1 : 0), target: S.target });
    const result = $('result'), over = status !== 'playing' && (!flight || status === 'lost');   // a loss names its cause at once
    result.hidden = !over;
    if (over && !endCued) { if (status === 'won') cue('won', 'win', result, 660, 0.5, 'triangle', 0.05, 2); else cue('lost', 'loss', result, 110, 0.6, 'sawtooth', 0.04, 0.5); }
    endCued = over;
    if (over) {
      const cause = status === 'lost' ? K.def.lossCause(S) : null;
      result.textContent = t(status === 'won' ? 'ending.won' : cause === 'clock' ? 'ending.lostClock' : 'ending.lostBroken');
      if (cause) result.dataset.gaCause = cause; else delete result.dataset.gaCause;
      const retry = document.createElement('button');
      retry.className = 'ga-button primary'; retry.setAttribute('data-ga-restart', ''); retry.setAttribute('data-ga-ui', 'restart');
      retry.textContent = t('action.retry');
      hudActions.replaceChildren(retry);
      if (status === 'won') {
        localStorage.setItem('pid-won', Math.max(store('pid-won', 0), S.level));
        if (S.level < 3) { const nx = document.createElement('button'); nx.className = 'ga-button primary'; nx.setAttribute('data-ga-next', ''); nx.textContent = t('action.next'); hudActions.append(nx); retry.classList.remove('primary'); }
      }
    }
    const mute = $('mute'); mute.textContent = t(muted ? 'action.unmute' : 'action.mute'); mute.setAttribute('aria-pressed', String(muted));
  }

  // The kernel's Start button stops its click from bubbling, so listen on the way down.
  document.addEventListener('click', (e) => { if (e.target.closest?.('[data-ga-ui="start"]')) cue('open', 'ack', $('goal'), 520, 0.12); }, true);
  document.body.addEventListener('pointerdown', (e) => e.target.closest('[data-ga-action]')?.setAttribute('aria-pressed', 'true'));
  document.body.addEventListener('click', (e) => {
    const id = e.target.closest('[data-ga-action]')?.getAttribute('data-ga-action');
    if (e.target.closest('[data-ga-next]')) { picked = true; runs++; level = Math.min(3, level + 1); localStorage.setItem('pid-level', level); newRun(); }
    else if (e.target.closest('[data-ga-restart]')) { runs++; newRun(); cue('retry', 'ack', $('goal'), 440, 0.1); }
    else if (e.target.closest('#school-open')) openSchool();
    else if (e.target.closest('#mute')) { muted = !muted; localStorage.setItem('pid-muted', muted ? '1' : '0'); layout(); blip(660); }
    else if (id) K.api.step(id);
  });

  K.on((ev, action) => {
    if (ev !== 'step') { if (ev === 'reset') SIM.resetParams(); flight = null; pulse = null; reaction = null; layout(); return; }
    revision += 1;
    const S = K.S, status = K.api.status();
    const dial = /^(kp|ki|kd)-/.exec(action.id);
    if (dial) { flight = null; pulse = { term: dial[1][1], start: clockNow() }; blip(action.id.endsWith('up') ? 520 : 390, 0.06, 'triangle'); }
    else if (action.id === 'launch') {
      const L = S.last;
      flight = FAST ? null : { r: SIM.fly(L.gains, S.legs[L.leg], L.payload, L.line, L.leg), legIndex: L.leg, line: L.line, gains: L.gains, payload: L.payload, start: performance.now() };   // wall clock: play time stops when the run ends, the last flight must not
      blip(180, 0.5, 'sawtooth', 0.03, 2.4);
      const wait = still() ? 0 : REPLAY_MS * ((flight?.r.at ?? SIM.T) / SIM.T);
      clearTimeout(flightTimer);
      if (!FAST) flightTimer = setTimeout(() => {
        ceremony.textContent = t(L.ok ? 'ceremony.deliver' : 'ceremony.break');
        ceremony.classList.remove('go'); void ceremony.offsetWidth; ceremony.classList.add('go');
        if (L.ok) { cue('deliver', 'contact', ceremony, 880, 0.16); blip(1320, 0.22); } else cue('break', 'mistake', ceremony, 140, 0.3, 'square', 0.05, 0.5);
      }, wait);
    } else { flight = null; blip(440, 0.05, 'triangle'); }
    reaction = { id: action.id, pose: status === 'won' ? 'celebrate' : status === 'lost' ? 'fail' : dial ? 'work' : 'react' };
    layout();
  });

  // Start panel: flight school first, then the three challenges in order.
  function openSchool() { window.PID_SCHOOL_UI.open(t, () => { picker(); }); }
  let pickerEl = null;
  function picker() {
    const panel = document.querySelector('[data-ga-flow-controls] dialog');
    if (!panel) return requestAnimationFrame(picker);
    pickerEl ??= panel.insertBefore(Object.assign(document.createElement('div'), { className: 'picker toggles' }), panel.querySelector('[data-ga-ui="start"]'));
    pickerEl.innerHTML = '';
    const sub = document.createElement('p'); sub.dataset.gaCopy = 'subtitle'; sub.textContent = t('subtitle'); pickerEl.append(sub);
    const U = window.PID_SCHOOL_UI, won = store('pid-won', 0);
    const school = document.createElement('button');
    school.type = 'button'; school.className = 'ga-button' + (U.done() < U.total ? ' primary' : '');
    school.textContent = U.done() ? t('school.openDone', { n: U.done(), total: U.total }) : t('school.open');
    school.addEventListener('click', openSchool);
    pickerEl.append(school);
    for (const n of [1, 2, 3]) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ga-button'; b.disabled = n > Math.max(won + 1, picked ? 0 : level); b.setAttribute('aria-pressed', String(n === level));
      b.textContent = b.disabled ? t('level.locked', { about: t(`level.${n}.about`), n: n - 1 }) : t(`level.${n}.about`);
      b.addEventListener('click', () => { picked = true; level = n; localStorage.setItem('pid-level', n); newRun(); picker(); });
      pickerEl.append(b);
    }
  }
  picker();

  function frame(now) { drawWorld(now); requestAnimationFrame(frame); }
  addEventListener('resize', () => { resize(); layout(); });
  resize();
  // Rule-evidence hooks: flip one physical constant; any reset puts the stock physics back.
  K.api.structureParameters = SIM.params;
  K.api.setStructureParameter = (rule, key, value) => { SIM.setParam(rule, key, value); layout(); };
  window.__GA__ = K.api;   // published first so the kernel's Reset remembers the level
  newRun();
  window.__GA_ART_STAGE__ = () => ({ scene: 'canyon', subjects: kestrelFrame ? [kestrelFrame.actor] : [] });
  window.__GA_LIFE__ = () => ({ actors: kestrelFrame ? [kestrelFrame.life] : [] });
  layout();
  requestAnimationFrame(frame);
})();
