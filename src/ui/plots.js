// Analysis plots drawn from computed data: Bode magnitude/phase on log axes and pole maps for the
// s-plane and the z-plane. Every curve is labelled; linear approximations are flagged by callers.

import { fmt } from './dom.js';
import { PAL } from './world.js';
import { L as tr } from '../i18n.js';   // aliased: L is the plot's left margin below

function prep(cv) {
  const g = cv.getContext('2d'), dpr = Math.min(2, devicePixelRatio || 1);
  const W = cv.clientWidth || 360, H = cv.clientHeight || 240;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#1b130f'; g.fillRect(0, 0, W, H);
  g.font = '11px ui-monospace, Menlo, Consolas, monospace';
  return { g, W, H };
}

// series: [{ key, label, color, dash }] over pts with {w, [key]}; magnitudes in absolute units → dB
export function drawBode(cv, pts, { series, phaseKey = 'phL', markers = [], wMark = null, title = '' } = {}) {
  const { g, W, H } = prep(cv);
  if (!pts.length) return;
  const L = 44, R = W - 10, top = 30, mid = H * 0.6, bot = H - 22;
  const w0 = pts[0].w, w1 = pts.at(-1).w;
  const X = (w) => L + (Math.log10(w / w0) / Math.log10(w1 / w0)) * (R - L);
  let dbMin = Infinity, dbMax = -Infinity;
  for (const p of pts) for (const s of series) { const d = 20 * Math.log10(Math.max(1e-9, p[s.key])); if (Number.isFinite(d)) { dbMin = Math.min(dbMin, d); dbMax = Math.max(dbMax, d); } }
  dbMin = Math.max(dbMin, -80); dbMax = Math.min(Math.max(dbMax, 6), 60);
  dbMin = Math.floor(dbMin / 20) * 20; dbMax = Math.ceil(dbMax / 20) * 20;
  const Ym = (db) => mid - 4 - ((db - dbMin) / (dbMax - dbMin)) * (mid - 4 - top);
  let phMin = Infinity, phMax = -Infinity; for (const p of pts) { phMin = Math.min(phMin, p[phaseKey]); phMax = Math.max(phMax, p[phaseKey]); }
  phMin = Math.floor(Math.min(phMin, -180) / 90) * 90; phMax = Math.ceil(Math.max(phMax, 0) / 90) * 90;
  const Yp = (ph) => bot - ((ph - phMin) / (phMax - phMin)) * (bot - mid - 16);
  // grid
  g.strokeStyle = 'rgba(246,234,216,0.1)'; g.fillStyle = 'rgba(246,234,216,0.7)'; g.textAlign = 'center'; g.textBaseline = 'top';
  for (let e = Math.ceil(Math.log10(w0)); e <= Math.floor(Math.log10(w1)); e++) { const x = X(10 ** e); g.beginPath(); g.moveTo(x, top); g.lineTo(x, bot); g.stroke(); if (x < R - 70) g.fillText(`${10 ** e >= 1 ? 10 ** e : (10 ** e).toPrecision(1)}`, x, bot + 3); }
  g.textAlign = 'right'; g.fillText('ω (rad/s)', R, bot + 3);
  g.textBaseline = 'middle';
  for (let d = dbMin; d <= dbMax; d += 20) { const y = Ym(d); g.beginPath(); g.moveTo(L, y); g.lineTo(R, y); g.stroke(); g.fillText(`${d}`, L - 4, y); }
  g.strokeStyle = 'rgba(246,234,216,0.45)'; g.beginPath(); g.moveTo(L, Ym(0)); g.lineTo(R, Ym(0)); g.stroke();
  g.strokeStyle = 'rgba(246,234,216,0.1)';
  for (let ph = phMin; ph <= phMax; ph += 90) { const y = Yp(ph); g.beginPath(); g.moveTo(L, y); g.lineTo(R, y); g.stroke(); g.fillText(`${ph}°`, L - 4, y); }
  g.strokeStyle = 'rgba(255,107,94,0.5)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(L, Yp(-180)); g.lineTo(R, Yp(-180)); g.stroke(); g.setLineDash([]);
  g.save(); g.translate(10, (top + mid) / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText('dB', 0, 0); g.restore();
  // curves
  // curves; points outside the axis range are left out (not flattened onto the edge)
  const curve = (key, color, dash, toY, xform, lo, hi) => {
    g.strokeStyle = color; g.setLineDash(dash || []); g.lineWidth = 1.8; g.beginPath();
    let pen = false;
    for (const p of pts) { const v = xform(p[key]); if (!(v >= lo && v <= hi)) { pen = false; continue; } const y = toY(v); pen ? g.lineTo(X(p.w), y) : g.moveTo(X(p.w), y); pen = true; }
    g.stroke(); g.setLineDash([]);
  };
  for (const s of series) curve(s.key, s.color, s.dash, Ym, (v) => 20 * Math.log10(Math.max(1e-12, v)), dbMin, dbMax);
  curve(phaseKey, PAL.ghost, [], Yp, (v) => v, phMin, phMax);
  // legend
  g.textAlign = 'left'; g.textBaseline = 'top';
  let lx = L;
  for (const s of [...series, { label: tr('∠L (الطور)', '∠L (phase)'), color: PAL.ghost }]) { g.fillStyle = s.color; g.fillRect(lx, 9, 12, 3); g.fillStyle = 'rgba(246,234,216,0.85)'; g.fillText(s.label, lx + 15, 4); lx += g.measureText(s.label).width + 26; }
  if (title) { g.textAlign = 'right'; g.fillStyle = 'rgba(246,234,216,0.6)'; g.fillText(title, R, 17); }
  for (const m of markers) { if (!m.w || !Number.isFinite(m.w)) continue; const x = X(m.w); g.strokeStyle = m.color || PAL.target; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(x, top); g.lineTo(x, bot); g.stroke(); g.setLineDash([]); g.fillStyle = m.color || PAL.target; g.textAlign = 'left'; g.fillText(m.label, x + 3, mid - 2 - (m.row || 0) * 12); }
  if (wMark) { const x = X(wMark); g.strokeStyle = PAL.ok; g.lineWidth = 2; g.beginPath(); g.moveTo(x, top); g.lineTo(x, bot); g.stroke(); }
  return { X };
}

// poles: [[re, im], ...]; discrete → draw unit circle and z-plane, else s-plane with jω axis
export function drawPoles(cv, sets, { discrete = false, title = '' } = {}) {
  const { g, W, H } = prep(cv);
  const all = sets.flatMap((s) => s.poles);
  let span;
  if (discrete) span = Math.max(1.25, ...all.map((p) => Math.max(Math.abs(p[0]), Math.abs(p[1])) * 1.1));
  else span = Math.max(2, ...all.filter((p) => Math.abs(p[0]) < 60).map((p) => Math.max(Math.abs(p[0]), Math.abs(p[1])) * 1.15));
  const cx = discrete ? W / 2 : W * 0.7, cy = H / 2, sc = Math.min(W * (discrete ? 0.45 : 0.62), H * 0.45) / span;
  const X = (re) => cx + re * sc, Y = (im) => cy - im * sc;
  g.strokeStyle = 'rgba(246,234,216,0.25)'; g.beginPath(); g.moveTo(0, cy); g.lineTo(W, cy); g.moveTo(cx, 0); g.lineTo(cx, H); g.stroke();
  if (discrete) { g.strokeStyle = 'rgba(255,107,94,0.7)'; g.setLineDash([4, 3]); g.beginPath(); g.arc(cx, cy, sc, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
  else { g.fillStyle = 'rgba(255,107,94,0.08)'; g.fillRect(cx, 0, W - cx, H); }
  g.fillStyle = 'rgba(246,234,216,0.75)'; g.textAlign = 'left'; g.textBaseline = 'top';
  g.fillText(discrete ? tr('مستوى z · خارج الدائرة غير مستقر', 'z-plane · unstable outside the circle') : tr('مستوى s · يمين المحور غير مستقر', 's-plane · unstable right of the axis'), 6, 4);
  if (title) { g.textAlign = 'right'; g.fillText(title, W - 6, 4); }
  g.textAlign = 'left'; g.textBaseline = 'bottom';
  g.fillText(discrete ? `Re z (±${fmt(span, 2)})` : `Re s (1/s)`, 6, H - 4);
  let ly = 18;
  for (const s of sets) {
    g.strokeStyle = s.color; g.fillStyle = s.color; g.lineWidth = 2;
    for (const p of s.poles) {
      let x = X(p[0]), y = Y(p[1]);
      const off = x < 0 || x > W || y < 0 || y > H;
      x = Math.max(6, Math.min(W - 6, x)); y = Math.max(6, Math.min(H - 6, y));
      g.beginPath(); g.moveTo(x - 4, y - 4); g.lineTo(x + 4, y + 4); g.moveTo(x + 4, y - 4); g.lineTo(x - 4, y + 4); g.stroke();
      if (off) { g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.stroke(); }
    }
    g.textBaseline = 'top'; g.fillText(`× ${s.label}`, 6, ly); ly += 13;
  }
}
