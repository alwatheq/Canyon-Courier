// The canyon, drawn as an instrument. Vertical position is the simulated height, to scale against
// the ruler; horizontal travel is mission time. Target band, clearance, signed gap, speed and
// thrust are anchored in the world. Painted procedurally: layered sandstone, haze and lanterns.

import { createRng } from '../sim/rng.js';
import { fmt, sgn } from './dom.js';
import { L as tr } from '../i18n.js';   // aliased: L is the scene's left edge in the drawing code
import { droneSprite, SPRITE_ASPECT } from './drone3d.js';

export const PAL = {
  target: '#ffd27a', actual: '#fff4e0', measured: '#7fe3ff', ghost: '#d6c3b3',
  P: '#58a6ff', I: '#e879d0', D: '#ffa04d', ff: '#9be37a',
  danger: '#ff6b5e', ok: '#8ee6a0', lantern: '#ffcf6b', ink: '#f6ead8',
};

const SKIES = {
  dawn: ['#241c45', '#7a3f62', '#e07a5f', '#f7c58b'],
  day: ['#3b6aa0', '#6f9fcf', '#c9dbe6', '#f1dcc0'],
  dusk: ['#1d1838', '#4b2a55', '#b5524b', '#f0a060'],
  night: ['#05070f', '#0d1430', '#1c2448', '#3a3550'],
  storm: ['#12141c', '#262b3a', '#454a5a', '#6b6268'],
};
const ROCK = {
  dawn: ['#8f5a6b', '#a5604d', '#6d3528', '#3a1d17'],
  day: ['#b98a74', '#c47a52', '#8a4a30', '#4b261b'],
  dusk: ['#6a3e58', '#8c4a3e', '#55271f', '#2a1411'],
  night: ['#272848', '#2f2a40', '#231b28', '#120d12'],
  storm: ['#4a4752', '#5a4a45', '#3a2c28', '#1c1513'],
};

function ridge(seed, n, base, amp, rough) {
  const r = createRng(seed); const pts = []; let y = 0, v = 0;
  for (let i = 0; i <= n; i++) {
    v = v * 0.7 + (r.next() - 0.5) * rough; y = y * 0.92 + v;
    const mesa = Math.sin(i / n * Math.PI * (2 + seed % 3)) > 0.55 ? -amp * 0.35 : 0;   // flat-topped mesas
    pts.push(base + y * amp + mesa);
  }
  return pts;
}

export class World {
  constructor(canvas) {
    this.cv = canvas; this.g = canvas.getContext('2d');
    this.cache = new Map(); this.hot = [];
    this.particles = [];
  }

  size() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = this.cv.clientWidth, H = this.cv.clientHeight;
    if (this.cv.width !== Math.round(W * dpr) || this.cv.height !== Math.round(H * dpr)) { this.cv.width = Math.round(W * dpr); this.cv.height = Math.round(H * dpr); }
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { W, H };
  }

  // view: see FlightView.worldView()
  render(view, now = 0) {
    const g = this.g; const { W, H } = this.size();
    if (W < 10 || H < 10) return;
    this.hot = [];
    const sc = view.scene || {};
    const tod = sc.time || 'dawn';
    const narrow = W < 560;
    const L = narrow ? 44 : 62, R = W - (view.gauge === false ? 16 : narrow ? 52 : 74), T = 18, B = H - 30;
    const yMin = sc.yMin ?? -0.6, yMax = sc.yMax ?? 3.2, dur = view.duration || 6;
    const X = (t) => L + (Math.max(0, Math.min(dur, t)) / dur) * (R - L);
    const Y = (y) => B - ((y - yMin) / (yMax - yMin)) * (B - T);
    this.map = { X, Y, L, R, T, B, yMin, yMax, dur };
    const s = view.log[view.idx] || view.log[view.log.length - 1];
    const tNow = s ? s.t : 0;

    // Heater and tank missions plot a temperature or level, not a height: a plain chart panel, no canyon.
    const chart = view.plant === 'thermal' || view.plant === 'process';
    const rock = ROCK[tod];
    if (chart) {
      g.fillStyle = '#141013'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#1d171a'; g.fillRect(L, T, R - L, B - T);
      g.strokeStyle = 'rgba(255,240,220,0.18)'; g.lineWidth = 1; g.strokeRect(L + 0.5, T + 0.5, R - L - 1, B - T - 1);
    } else {
      // Sky
      const sky = SKIES[tod];
      const gr = g.createLinearGradient(0, 0, 0, H);
      sky.forEach((c, i) => gr.addColorStop(i / (sky.length - 1), c));
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      if (tod === 'dawn' || tod === 'dusk') {
        const sun = g.createRadialGradient(W * 0.78, H * 0.62, 4, W * 0.78, H * 0.62, H * 0.7);
        sun.addColorStop(0, 'rgba(255,220,160,0.55)'); sun.addColorStop(1, 'rgba(255,200,140,0)');
        g.fillStyle = sun; g.fillRect(0, 0, W, H);
      }
      if (tod === 'night') { const st = createRng(5); g.fillStyle = 'rgba(255,255,255,0.7)'; for (let i = 0; i < 70; i++) g.fillRect(st.next() * W, st.next() * H * 0.5, 1.2, 1.2); }

      // Far mesas with parallax drift and haze
      const drift = view.still ? 0 : tNow * 3;
      for (let layer = 0; layer < 3; layer++) {
        const key = `r${layer}-${Math.round(W / 40)}`;
        if (!this.cache.has(key)) this.cache.set(key, ridge(11 + layer * 7, 60, 0, 1, 0.9));
        const pts = this.cache.get(key);
        const base = H * (0.42 + layer * 0.12), amp = H * (0.16 - layer * 0.03);
        const off = drift * (layer + 1) * 0.6;
        g.beginPath(); g.moveTo(-10, H);
        for (let i = 0; i <= 60; i++) g.lineTo(i / 60 * (W + 60) - 30 - (off % 40), base + pts[i] * amp);
        g.lineTo(W + 10, H); g.closePath();
        g.fillStyle = rock[layer]; g.globalAlpha = 0.55 + layer * 0.15; g.fill(); g.globalAlpha = 1;
        // strata lines on the mesas
        g.strokeStyle = 'rgba(255,230,200,0.06)'; g.lineWidth = 1;
        for (let k = 1; k < 4; k++) { g.beginPath(); for (let i = 0; i <= 60; i++) { const x = i / 60 * (W + 60) - 30 - (off % 40), y = base + pts[i] * amp + k * amp * 0.25; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
        if (layer === 1 && sc.villages) this.villages(sc.villages, W, base, amp, pts, off);
      }
      const haze = g.createLinearGradient(0, H * 0.3, 0, H);
      haze.addColorStop(0, 'rgba(255,220,190,0)'); haze.addColorStop(1, tod === 'night' ? 'rgba(10,10,30,0.35)' : 'rgba(255,215,180,0.18)');
      g.fillStyle = haze; g.fillRect(0, 0, W, H);

      // Near canyon walls framing the flight
      this.wall(0, L - 8, H, rock[3], true, T, B);
      this.wall(R + 8, W, H, rock[3], false, T, B);
    }

    // Altitude ruler
    g.font = `${narrow ? 10 : 12}px ui-monospace, Menlo, Consolas, monospace`; g.textAlign = 'right'; g.textBaseline = 'middle';
    const unit = view.units?.y ?? 'm';
    const span = yMax - yMin, stepY = span > 30 ? 10 : span > 12 ? 2 : span > 5 ? 1 : 0.5;
    for (let y = Math.ceil(yMin / stepY) * stepY; y <= yMax + 1e-9; y += stepY) {
      const yy = Y(y); g.strokeStyle = 'rgba(255,240,220,0.13)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(L, yy); g.lineTo(R, yy); g.stroke();
      g.fillStyle = 'rgba(255,240,220,0.85)'; g.fillText(`${fmt(y, stepY < 1 ? 1 : 0)}${unit === 'm' ? ' m' : ''}`, L - 6, yy);
    }
    if (unit !== 'm') { g.save(); g.translate(12, (T + B) / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText(unit, 0, 0); g.restore(); }

    // Ground / pad
    if (sc.ground !== undefined && sc.ground !== null) {
      const gy = Y(sc.ground);
      g.fillStyle = rock[2]; g.fillRect(L - 8, gy, R - L + 16, H - gy);
      g.strokeStyle = 'rgba(255,220,180,0.3)'; g.beginPath(); g.moveTo(L - 8, gy); g.lineTo(R + 8, gy); g.stroke();
    }
    if (sc.pad !== false && view.plant === 'drone') {
      const px = X(0), py = Y(sc.padY ?? (yMin + 0.15));
      g.fillStyle = '#3a2a22'; g.fillRect(px - 26, py, 52, 8);
      g.fillStyle = PAL.lantern; g.globalAlpha = 0.8; g.fillRect(px - 24, py, 4, 3); g.fillRect(px + 20, py, 4, 3); g.globalAlpha = 1;
    }

    // Light band from the delivery window (the target the controller must hold)
    const tgt = s ? (s.rEff ?? s.r) : 0;
    if (sc.band !== false) this.lightBand(view, s, X, Y, L, R, sc);

    // Clearance: arches hang from above; floors rise from below
    for (const a of sc.arches || []) this.arch(X(a.t0), X(Math.min(dur, a.t1)), Y(a.y), T, rock, a, view);
    for (const f of sc.floors || []) this.floorRock(X(f.t0), X(Math.min(dur, f.t1)), Y(f.y), B, rock);
    if (sc.deadline != null) {
      const dx = X(sc.deadline); g.setLineDash([6, 6]); g.strokeStyle = 'rgba(255,210,122,0.8)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(dx, T); g.lineTo(dx, B); g.stroke(); g.setLineDash([]);
      g.fillStyle = PAL.target; g.textAlign = 'left'; g.textBaseline = 'bottom'; g.font = '12px "IBM Plex Sans Arabic", system-ui, sans-serif';
      g.fillText(tr(`المهلة ${fmt(sc.deadline, 1)} s`, `deadline ${fmt(sc.deadline, 1)} s`), dx + 4, B - 4);
    }

    // Weather: streamers for wind, rain for sensor noise
    this.weather(view, s, now, L, R, T, B, chart);

    // Ghost run and trail
    if (view.ghost) this.trail(view.ghost, X, Y, PAL.ghost, 0.55, [7, 5, 2, 5], view.ghost.length - 1);
    for (const b of view.compare || []) this.trail(b.log, X, Y, b.color, 0.8, b.dash || [], b.log.length - 1);
    if (view.log.length > 1) this.trail(view.log, X, Y, PAL.actual, 1, [], view.idx, view.trailAll);

    // Marks: in-flight switches, hold start, freeze point
    g.font = '11px "IBM Plex Sans Arabic", system-ui, sans-serif'; g.textBaseline = 'bottom';
    for (const m of view.marks || []) {
      const mx = X(m.t); g.strokeStyle = m.kind === 'hold' ? PAL.ok : 'rgba(255,255,255,0.55)'; g.setLineDash([3, 4]); g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(mx, T + 14); g.lineTo(mx, B); g.stroke(); g.setLineDash([]);
      g.fillStyle = m.kind === 'hold' ? PAL.ok : PAL.ink; g.textAlign = mx > (L + R) / 2 ? 'right' : 'left';
      g.fillText(m.label, mx + (mx > (L + R) / 2 ? -4 : 4), B - 4 - (m.row || 0) * 13);
    }

    if (!s) return;
    const x = X(s.t), y = Y(s.y);

    // Measured reading next to Kestrel: jitter is visible because ym is drawn as logged
    if (view.showMeasured) {
      const ym = Y(s.ym);
      g.strokeStyle = PAL.measured; g.lineWidth = 2; g.beginPath(); g.moveTo(x + 22, ym); g.lineTo(x + 38, ym); g.stroke();
      g.fillStyle = PAL.measured; g.font = '11px "IBM Plex Sans Arabic", system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillText(tr(`القراءة ${fmt(s.ym, 2)}`, `reads ${fmt(s.ym, 2)}`), x + 41, ym);
    }

    // Instruments anchored to the drone
    if (view.plant === 'drone' || view.plant === 'winch') {
      if (view.plant === 'winch') this.winch(x, y, s, T);
      else this.kestrel(x, y, s, view, now);
      if (view.showGap !== false && sc.band !== false) this.gapArrow(x, y, Y(tgt), tgt - s.ym, view);
      if (view.showSpeed !== false) this.speedArrow(x, y, s.v, view);
    } else if (view.plant === 'thermal' || view.plant === 'process') this.thermalBead(x, y, s, view, B);

    if (view.gauge !== false) this.gauge(R + 12, T + 6, B - 6, s, view);
    if (sc.keeper !== false && !narrow) this.keeper(R - 12, Y(sc.keeperY ?? (sc.band?.r ?? yMax * 0.7)), view.mood || 'idle', now, view.still);

    if (view.frozen) {
      g.fillStyle = 'rgba(10,6,4,0.18)'; g.fillRect(0, 0, W, H);
      g.strokeStyle = PAL.target; g.lineWidth = 2; g.setLineDash([4, 4]); g.beginPath(); g.arc(x, y, 34, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    }
  }

  villages(n, W, base, amp, pts, off) {
    const g = this.g;
    for (let i = 0; i < 6; i++) {
      const fx = 0.12 + i * 0.15, idx = Math.round(fx * 60);
      const x = fx * (W + 60) - 30 - (off % 40), y = base + pts[idx] * amp + 6;
      const lit = i < n;
      g.fillStyle = lit ? PAL.lantern : 'rgba(40,30,30,0.6)';
      g.fillRect(x - 4, y, 3, 4); g.fillRect(x + 2, y + 2, 3, 4);
      if (lit) { const gl = g.createRadialGradient(x, y + 3, 1, x, y + 3, 14); gl.addColorStop(0, 'rgba(255,207,107,0.5)'); gl.addColorStop(1, 'rgba(255,207,107,0)'); g.fillStyle = gl; g.fillRect(x - 14, y - 11, 28, 28); }
    }
  }

  wall(x0, x1, H, col, left, T, B) {
    const g = this.g, r = createRng(left ? 3 : 4);
    g.fillStyle = col; g.beginPath();
    if (left) { g.moveTo(0, 0); for (let y = 0; y <= H; y += 24) g.lineTo(x1 - 6 + r.next() * 10, y); g.lineTo(0, H); }
    else { g.moveTo(x1 + 2, 0); for (let y = 0; y <= H; y += 24) g.lineTo(x0 - 4 + r.next() * 10, y); g.lineTo(x1 + 2, H); }
    g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,200,160,0.08)';
    for (let y = 12; y < H; y += 18) { g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y + 3); g.stroke(); }
    void T; void B;
  }

  lightBand(view, s, X, Y, L, R, sc) {
    const g = this.g, band = sc.band;
    if (!band) return;
    // A piecewise target: draw the band following the logged target where it is known.
    const half = band.half ?? 0.1;
    const segs = [];
    const lg = view.log, last = view.planTarget || null;
    if (last) segs.push(...last);
    else if (lg.length) { let cur = { t0: 0, r: lg[0].r }; for (const p of lg) { if (p.r !== cur.r) { segs.push({ ...cur, t1: p.t }); cur = { t0: p.t, r: p.r }; } } segs.push({ ...cur, t1: view.duration }); }
    for (const sg of segs) {
      const x0 = X(sg.t0), x1 = X(sg.t1), y0 = Y(sg.r + half), y1 = Y(sg.r - half);
      const grd = g.createLinearGradient(x1, 0, x0, 0);
      grd.addColorStop(0, 'rgba(255,214,120,0.42)'); grd.addColorStop(1, 'rgba(255,214,120,0.12)');
      g.fillStyle = grd; g.fillRect(x0, y0, x1 - x0, y1 - y0);
      g.strokeStyle = PAL.target; g.lineWidth = 1.6; g.setLineDash([9, 6]);
      g.beginPath(); g.moveTo(x0, Y(sg.r)); g.lineTo(x1, Y(sg.r)); g.stroke(); g.setLineDash([]);
    }
    // Delivery window in the right wall
    const r1 = segs.length ? segs[segs.length - 1].r : band.r;
    const wy = Y(r1);
    g.fillStyle = '#2a1712'; g.fillRect(R - 2, wy - 16, 14, 32);
    const glow = g.createRadialGradient(R + 5, wy, 2, R + 5, wy, 46);
    glow.addColorStop(0, 'rgba(255,210,120,0.9)'); glow.addColorStop(1, 'rgba(255,210,120,0)');
    g.fillStyle = glow; g.fillRect(R - 45, wy - 46, 92, 92);
    g.fillStyle = PAL.lantern; g.fillRect(R + 1, wy - 12, 8, 24);
    g.font = '12px "IBM Plex Sans Arabic", system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'bottom';
    const tl = view.targetLabel ?? tr(`الهدف ${fmt(r1, 2)} ${view.units?.y ?? 'm'}`, `target ${fmt(r1, 2)} ${view.units?.y ?? 'm'}`), tx0 = L + 8, tw = g.measureText(tl).width, ty = Y(r1 - half) + 17;
    g.fillStyle = 'rgba(20,12,10,0.55)'; g.fillRect(tx0 - 3, ty - 14, tw + 6, 15);
    g.fillStyle = PAL.target; g.fillText(tl, tx0, ty);
    void s;
  }

  arch(x0, x1, yb, T, rock, a, view) {
    const g = this.g;
    g.save();
    g.beginPath(); g.moveTo(x0 - 14, T - 30); g.lineTo(x1 + 14, T - 30);
    g.quadraticCurveTo(x1 + 8, yb - 10, x1 - 4, yb); g.lineTo(x0 + 4, yb); g.quadraticCurveTo(x0 - 8, yb - 10, x0 - 14, T - 30);
    g.closePath();
    const grd = g.createLinearGradient(0, T, 0, yb); grd.addColorStop(0, rock[2]); grd.addColorStop(1, rock[1]);
    g.fillStyle = grd; g.fill(); g.clip();
    g.strokeStyle = 'rgba(255,220,190,0.16)'; g.lineWidth = 1.5;
    for (let y = yb - 6; y > T - 30; y -= 9) { g.beginPath(); g.moveTo(x0 - 20, y); g.lineTo(x1 + 20, y + 2); g.stroke(); }
    g.restore();
    g.strokeStyle = a.hit ? PAL.danger : 'rgba(255,230,200,0.9)'; g.lineWidth = 2; g.setLineDash([2, 3]);
    g.beginPath(); g.moveTo(x0, yb); g.lineTo(x1, yb); g.stroke(); g.setLineDash([]);
    g.fillStyle = PAL.ink; g.font = '12px "IBM Plex Sans Arabic", system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'bottom';
    g.fillText(a.label ?? tr(`القوس ${fmt(a.y, 2)} m`, `arch ${fmt(a.y, 2)} m`), x0 + 8, yb - 4);
    void view;
  }

  floorRock(x0, x1, yt, B, rock) {
    const g = this.g;
    g.fillStyle = rock[2]; g.beginPath(); g.moveTo(x0 - 10, B + 30); g.lineTo(x0, yt); g.lineTo(x1, yt); g.lineTo(x1 + 10, B + 30); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,230,200,0.7)'; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(x0, yt); g.lineTo(x1, yt); g.stroke(); g.setLineDash([]);
  }

  weather(view, s, now, L, R, T, B, chart) {
    const g = this.g; if (!s) return;
    const load = s.load || 0;
    // Streamers on the walls: they hang straight in calm air and stream with the wind force.
    const n = chart ? 0 : 4;
    for (let i = 0; i < n; i++) {
      const sx = L + (i + 0.5) * (R - L) / n, sy = T + 6;
      const strength = Math.max(-1, Math.min(1, load / 4));
      const flutter = view.still ? 0 : Math.sin(now / 120 + i * 1.7) * 3 * Math.min(1, Math.abs(strength) + 0.15);
      g.strokeStyle = 'rgba(255,240,220,0.5)'; g.lineWidth = 1; g.beginPath(); g.moveTo(sx - 8, sy); g.lineTo(sx + 8, sy); g.stroke();
      g.strokeStyle = Math.abs(strength) > 0.05 ? '#e86f51' : 'rgba(232,111,81,0.6)'; g.lineWidth = 3; g.beginPath(); g.moveTo(sx, sy);
      const len = 22;
      for (let j = 1; j <= 5; j++) {
        const f = j / 5;
        const dx = (1 - Math.abs(strength)) * 0 + flutter * f + (Math.abs(strength) < 0.05 ? 0 : 6 * f);
        const dy = len * f * (strength >= 0 ? 1 : -1) * (0.3 + 0.7 * Math.abs(strength)) + (Math.abs(strength) < 0.05 ? len * f : 0);
        g.lineTo(sx + dx, sy + (strength >= 0 ? dy : -dy * 0.6 + len * f * 0.2));
      }
      g.stroke();
    }
    if (Math.abs(load) > 0.05) {
      g.fillStyle = PAL.ink; g.font = '11px "IBM Plex Sans Arabic", system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top';
      g.fillText(view.plant === 'thermal' ? (load > 0 ? tr(`ريح باردة تسرق ${fmt(load, 1)} W`, `cold wind takes ${fmt(load, 1)} W`) : tr(`دفء يضيف ${fmt(-load, 1)} W`, `warmth adds ${fmt(-load, 1)} W`)) : view.plant === 'process' ? tr(`اضطراب الحِمل ${fmt(load, 2)}`, `load disturbance ${fmt(load, 2)}`) : load > 0 ? tr(`ريح هابطة ${fmt(load, 1)} N`, `downdraft ${fmt(load, 1)} N`) : tr(`ريح صاعدة ${fmt(-load, 1)} N`, `updraft ${fmt(-load, 1)} N`), L + 6, T + 34);
      if (!view.still && !chart) {
        g.strokeStyle = 'rgba(255,240,220,0.35)'; g.lineWidth = 1.2;
        for (let i = 0; i < 18; i++) {
          const px = L + ((i * 97 + now * 0.05) % (R - L)), py = T + ((i * 53 + now * 0.12 * Math.sign(load) * Math.min(3, Math.abs(load))) % (B - T) + (B - T)) % (B - T);
          g.beginPath(); g.moveTo(px, py); g.lineTo(px, py + 10 * Math.sign(load)); g.stroke();
        }
      }
    }
    if (view.rain) {
      g.strokeStyle = 'rgba(180,210,255,0.35)'; g.lineWidth = 1;
      for (let i = 0; i < 60; i++) {
        const px = L + ((i * 131 + (view.still ? 0 : now * 0.3)) % (R - L + 40)) - 20, py = T + ((i * 71 + (view.still ? 0 : now * 0.6)) % (B - T));
        g.beginPath(); g.moveTo(px, py); g.lineTo(px - 3, py + 9); g.stroke();
      }
    }
  }

  trail(log, X, Y, color, alpha, dash, upto, all = true) {
    const g = this.g; if (!log || log.length < 2) return;
    g.save(); g.globalAlpha = alpha; g.strokeStyle = color; g.lineWidth = color === PAL.actual ? 2.4 : 1.8; g.setLineDash(dash);
    g.beginPath();
    const n = Math.min(upto, log.length - 1), stride = Math.max(1, Math.floor(log.length / 900));
    for (let i = 0; i <= n; i += stride) { const p = log[i]; i ? g.lineTo(X(p.t), Y(p.y)) : g.moveTo(X(p.t), Y(p.y)); }
    const p = log[n]; g.lineTo(X(p.t), Y(p.y));
    g.stroke(); g.restore();
    void all;
  }

  kestrel(x, y, s, view, now) {
    const g = this.g;
    const tilt = Math.max(-0.25, Math.min(0.25, -(s.a || 0) * 0.02));
    const thrustFrac = Math.max(0, Math.min(1, (s.F ?? 0) / (view.uMax || 20)));
    // Rotor wash: particles below rotors scale with delivered thrust
    if (!view.still) {
      g.strokeStyle = 'rgba(255,240,220,0.35)'; g.lineWidth = 1;
      for (let i = 0; i < 6; i++) {
        const ph = ((now / 90 + i * 0.37) % 1);
        for (const dx of [-17, 17]) { g.beginPath(); g.moveTo(x + dx + (i - 3), y + 2 + ph * 30 * thrustFrac); g.lineTo(x + dx + (i - 3) * 1.4, y + 6 + ph * 30 * thrustFrac); g.stroke(); }
      }
    }
    g.save(); g.translate(x, y); g.rotate(tilt);
    // vial on its tether, swinging with acceleration
    const swing = Math.max(-0.4, Math.min(0.4, (s.a || 0) * -0.03));
    g.strokeStyle = 'rgba(255,240,220,0.8)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, 5); g.lineTo(Math.sin(swing) * 14, 5 + 14); g.stroke();
    g.save(); g.translate(Math.sin(swing) * 14, 19); g.rotate(swing);
    g.fillStyle = 'rgba(230,250,255,0.9)'; g.fillRect(-3.5, 0, 7, 11);
    g.fillStyle = '#5fd8ff'; g.fillRect(-2.5, 4, 5, 6);
    g.fillStyle = '#c9925a'; g.fillRect(-3.5, -2, 7, 3);
    if (view.mood === 'wince') { g.strokeStyle = PAL.danger; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-4, 2); g.lineTo(4, 9); g.stroke(); }
    g.restore();
    // 3D quadcopter (rotor speed ∝ √thrust); null until three.js is loaded or if WebGL is unavailable
    const img = droneSprite({ tilt, rotor: Math.sqrt(thrustFrac), now, still: view.still });
    if (img) {
      g.restore();
      const w = this.cv.clientWidth < 560 ? 70 : 88, hh = w / SPRITE_ASPECT;
      g.drawImage(img, x - w / 2, y - hh / 2, w, hh);
      this.hot.push({ id: 'drone', x: x - 28, y: y - 16, w: 56, h: 40, label: tr('العوسق', 'Kestrel') });
      return;
    }
    // body: a kestrel silhouette — swept wings carrying two ducted rotors and a tail
    g.fillStyle = '#20343f'; g.strokeStyle = '#f6ead8'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-24, -2); g.quadraticCurveTo(-10, -9, 0, -8); g.quadraticCurveTo(12, -8, 20, -3); g.lineTo(28, -6); g.lineTo(26, 0);
    g.quadraticCurveTo(10, 6, -6, 5); g.quadraticCurveTo(-18, 4, -24, -2); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#e07a3f'; g.beginPath(); g.moveTo(20, -3); g.lineTo(27, -1); g.lineTo(20, 1); g.fill();       // beak-coloured nose
    g.fillStyle = PAL.lantern; g.beginPath(); g.arc(13, -4, 1.6, 0, Math.PI * 2); g.fill();                    // eye lamp
    for (const dx of [-17, 9]) {
      g.fillStyle = '#152229'; g.beginPath(); g.ellipse(dx, -10, 11, 3.2, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      const blur = view.still ? 0.5 : (Math.sin(now / 25 + dx) * 0.5 + 0.5);
      g.strokeStyle = `rgba(246,234,216,${0.25 + 0.5 * thrustFrac})`; g.beginPath(); g.moveTo(dx - 10 * blur, -12); g.lineTo(dx + 10 * blur, -12); g.stroke();
      g.strokeStyle = '#f6ead8';
    }
    g.restore();
    this.hot.push({ id: 'drone', x: x - 28, y: y - 16, w: 56, h: 40, label: tr('العوسق', 'Kestrel') });
  }

  winch(x, y, s, T) {
    const g = this.g;
    g.strokeStyle = '#d8c7b0'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, T); g.lineTo(x, y - 12); g.stroke();
    g.fillStyle = '#5a3b24'; g.fillRect(x - 6, T - 4, 12, 6);
    g.fillStyle = '#8a5a34'; g.strokeStyle = '#f6ead8'; g.lineWidth = 1.2; g.fillRect(x - 14, y - 12, 28, 22); g.strokeRect(x - 14, y - 12, 28, 22);
    g.beginPath(); g.moveTo(x - 14, y - 12); g.lineTo(x + 14, y + 10); g.moveTo(x + 14, y - 12); g.lineTo(x - 14, y + 10); g.stroke();
    this.hot.push({ id: 'drone', x: x - 16, y: y - 14, w: 32, h: 26, label: tr('الصندوق', 'crate') });
    void s;
  }

  thermalBead(x, y, s, view, B) {
    const g = this.g;
    const heat = Math.max(0, Math.min(1, (s.u ?? 0) / (view.uMax || 60)));
    const gl = g.createRadialGradient(x, y, 1, x, y, 16 + 20 * heat);
    gl.addColorStop(0, `rgba(255,${180 - 80 * heat},90,0.9)`); gl.addColorStop(1, 'rgba(255,120,60,0)');
    g.fillStyle = gl; g.fillRect(x - 40, y - 40, 80, 80);
    g.fillStyle = '#fff4e0'; g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    // the case itself sits on the floor under the bead
    g.fillStyle = '#3d4a52'; g.strokeStyle = '#f6ead8'; g.lineWidth = 1.2; g.fillRect(x - 18, B - 22, 36, 20); g.strokeRect(x - 18, B - 22, 36, 20);
    g.fillStyle = `rgba(255,${150 - 60 * heat},70,${0.3 + 0.7 * heat})`; g.fillRect(x - 14, B - 6, 28, 3);
    g.fillStyle = '#5fd8ff'; g.fillRect(x - 3, B - 18, 6, 9);
    this.hot.push({ id: 'drone', x: x - 18, y: y - 10, w: 36, h: 20, label: tr('حرارة الصندوق', 'case temperature') });
  }

  gapArrow(x, y, yt, gap, view) {
    const g = this.g;
    if (Math.abs(yt - y) < 3) { g.fillStyle = PAL.target; g.font = 'bold 12px "IBM Plex Sans Arabic", system-ui, sans-serif'; g.textAlign = 'left'; g.fillText(tr(`الفجوة ${sgn(gap, 2)} ${view.units?.y ?? 'm'}`, `gap ${sgn(gap, 2)} ${view.units?.y ?? 'm'}`), Math.max(58, x - 70), y + 30); return; }
    const gx = x - 34;
    g.strokeStyle = PAL.target; g.fillStyle = PAL.target; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(gx, y); g.lineTo(gx, yt); g.stroke();
    const dir = yt < y ? -1 : 1;
    g.beginPath(); g.moveTo(gx, yt); g.lineTo(gx - 5, yt - 8 * dir); g.lineTo(gx + 5, yt - 8 * dir); g.closePath(); g.fill();
    g.font = 'bold 12px "IBM Plex Sans Arabic", system-ui, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'middle';
    const txt = tr(`الفجوة ${sgn(gap, 2)}`, `gap ${sgn(gap, 2)}`), tw = g.measureText(txt).width;
    if (gx - 6 - tw < 60) { g.textAlign = 'left'; g.fillText(txt, Math.max(gx + 8, 58), (y + yt) / 2); }   // no room left of the arrow: clear the height ruler
    else g.fillText(txt, gx - 6, (y + yt) / 2);
    this.hot.push({ id: 'gap', x: gx - 70, y: Math.min(y, yt) - 4, w: 76, h: Math.abs(yt - y) + 8, label: tr('سهم الفجوة', 'gap arrow') });
  }

  speedArrow(x, y, v, view) {
    const g = this.g;
    const len = Math.max(-70, Math.min(70, v * 22));
    const sx = x + 30;
    g.strokeStyle = PAL.measured === '#7fe3ff' ? '#9ef0b0' : '#9ef0b0'; g.fillStyle = '#9ef0b0'; g.lineWidth = 3;
    if (Math.abs(len) > 2) {
      g.beginPath(); g.moveTo(sx, y); g.lineTo(sx, y - len); g.stroke();
      const dir = len > 0 ? -1 : 1;
      g.beginPath(); g.moveTo(sx, y - len); g.lineTo(sx - 6, y - len - 9 * dir); g.lineTo(sx + 6, y - len - 9 * dir); g.closePath(); g.fill();
    } else { g.beginPath(); g.arc(sx, y, 3, 0, Math.PI * 2); g.fill(); }
    g.font = '12px "IBM Plex Sans Arabic", system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(`v ${sgn(v, 2)} ${view.plant === 'winch' ? 'm/s' : 'm/s'}`, sx + 8, y - len / 2);
    this.hot.push({ id: 'speed', x: sx - 10, y: Math.min(y, y - len) - 10, w: 84, h: Math.abs(len) + 20, label: tr('سهم السرعة', 'speed arrow') });
  }

  // Thrust gauge: delivered fill, limited command marker, requested marker (pinned if beyond limits)
  gauge(x, top, bot, s, view) {
    const g = this.g, uMax = view.uMax ?? 20, uMin = view.uMin ?? 0;
    const Yg = (u) => bot - ((u - uMin) / (uMax - uMin)) * (bot - top);
    g.fillStyle = 'rgba(20,12,10,0.65)'; g.fillRect(x - 2, top - 4, 30, bot - top + 8);
    g.strokeStyle = 'rgba(255,240,220,0.6)'; g.lineWidth = 1; g.strokeRect(x + 6, top, 12, bot - top);
    const F = Number.isFinite(s.F) ? s.F : s.uAct ?? s.u;
    const fy = Yg(Math.max(uMin, Math.min(uMax, F)));
    g.fillStyle = s.sat ? '#ff9a6e' : '#e6b36a'; g.fillRect(x + 7, fy, 10, bot - fy);
    if (view.hoverLine != null) { const hy = Yg(view.hoverLine); g.strokeStyle = 'rgba(255,255,255,0.7)'; g.setLineDash([2, 2]); g.beginPath(); g.moveTo(x + 4, hy); g.lineTo(x + 20, hy); g.stroke(); g.setLineDash([]); }
    const tri = (yy, fill, col, right = true) => { g.beginPath(); const bx = right ? x + 20 : x + 4; g.moveTo(bx, yy); g.lineTo(bx + (right ? 7 : -7), yy - 5); g.lineTo(bx + (right ? 7 : -7), yy + 5); g.closePath(); if (fill) { g.fillStyle = col; g.fill(); } else { g.strokeStyle = col; g.lineWidth = 1.5; g.stroke(); } };
    tri(Yg(s.u), true, PAL.ink, true);
    const pinned = s.uRaw > uMax ? 'high' : s.uRaw < uMin ? 'low' : null;
    tri(pinned === 'high' ? top : pinned === 'low' ? bot : Yg(s.uRaw), false, pinned ? PAL.danger : PAL.target, false);
    g.font = '10px "IBM Plex Sans Arabic", system-ui, sans-serif'; g.fillStyle = PAL.ink; g.textAlign = 'center'; g.textBaseline = 'top';
    g.fillText(`${fmt(uMax, 0)} ${view.units?.u ?? 'N'}`, x + 12, bot + 6);
    g.fillText(view.plant === 'winch' ? tr('العزم', 'torque') : view.plant === 'thermal' ? tr('المسخّن', 'heater') : view.plant === 'process' ? tr('الصمام', 'valve') : tr('الدفع', 'thrust'), x + 12, bot + 16);
    if (pinned) { g.fillStyle = PAL.danger; g.textAlign = 'right'; g.textBaseline = 'middle'; g.font = 'bold 11px "IBM Plex Sans Arabic", system-ui, sans-serif'; g.fillText(tr(`يطلب ${fmt(s.uRaw, 1)}`, `asks ${fmt(s.uRaw, 1)}`), x - 4, pinned === 'high' ? top + 8 : bot - 8); }
    this.hot.push({ id: 'gauge', x: x - 2, y: top - 4, w: 30, h: bot - top + 8, label: view.plant === 'winch' ? tr('مقياس العزم', 'torque gauge') : view.plant === 'thermal' ? tr('مقياس المسخّن', 'heater gauge') : tr('مقياس الدفع', 'thrust gauge') });
  }

  keeper(x, y, mood, now, still) {
    const g = this.g;
    y = Math.max(30, Math.min(this.map.B - 20, y - 34));
    // ledge
    g.fillStyle = '#2a1712'; g.fillRect(x - 18, y + 22, 34, 6);
    const bob = still ? 0 : Math.sin(now / 500) * 1.2;
    g.fillStyle = '#3d2b4a'; g.beginPath(); g.moveTo(x - 7, y + 22); g.lineTo(x + 5, y + 22); g.lineTo(x + 2, y + 4 + bob); g.lineTo(x - 4, y + 4 + bob); g.closePath(); g.fill();   // cloak
    g.fillStyle = '#e8c9a0'; g.beginPath(); g.arc(x - 1, y + bob, 4.5, 0, Math.PI * 2); g.fill();      // face
    g.fillStyle = '#6b3d2a'; g.beginPath(); g.arc(x - 1, y - 2 + bob, 5, Math.PI, 0); g.fill();       // hood
    const arm = mood === 'cheer' ? -14 : mood === 'wince' ? 6 : mood === 'point' ? -4 : -2;
    const lx = x - (mood === 'point' ? 16 : 11), ly = y + 8 + arm + bob;
    g.strokeStyle = '#3d2b4a'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(x - 3, y + 8 + bob); g.lineTo(lx, ly); g.stroke();
    const glowR = mood === 'cheer' ? 40 : mood === 'wince' ? 10 : 24;
    const gl = g.createRadialGradient(lx, ly + 4, 1, lx, ly + 4, glowR);
    gl.addColorStop(0, 'rgba(255,207,107,0.85)'); gl.addColorStop(1, 'rgba(255,207,107,0)');
    g.fillStyle = gl; g.fillRect(lx - glowR, ly + 4 - glowR, glowR * 2, glowR * 2);
    g.fillStyle = mood === 'wince' ? '#7a5a3a' : PAL.lantern; g.fillRect(lx - 2.5, ly + 1, 5, 7);
    this.hot.push({ id: 'keeper', x: x - 20, y: y - 10, w: 34, h: 40, label: tr('صاحب القنديل', 'lantern keeper') });
  }
}
