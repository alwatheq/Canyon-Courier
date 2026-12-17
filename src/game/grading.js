// Deterministic grading helpers. Every correct answer is computed from a flight log or a model;
// nothing is graded by matching a particular gain combination.

export function numericOk(value, truth, { abs = 0, rel = 0 } = {}) {
  if (!Number.isFinite(value) || !Number.isFinite(truth)) return false;
  return Math.abs(value - truth) <= Math.max(abs, rel * Math.abs(truth)) + 1e-12;
}

export function parseNumber(text) {
  if (typeof text === 'number') return text;
  // Accepts Arabic-Indic (٠-٩) and Persian (۰-۹) digits, the Arabic decimal mark ٫ and a comma.
  const t = String(text).trim()
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06F0))
    .replace(/[\u066B\u060C,]/g, '.').replace(/[\u2212\u2013]/g, '-');
  const s = t.replace(/[^\d.+\-eE]/g, '');
  return s === '' ? NaN : Number(s);
}

// Interval overlap: intersection over union.
export function iou([a0, a1], [b0, b1]) {
  const inter = Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  const uni = Math.max(a1, b1) - Math.min(a0, b0);
  return uni > 0 ? inter / uni : 0;
}
export function segmentOk(sel, truth, minIoU = 0.5) {
  if (!sel || !truth) return false;
  const truths = Array.isArray(truth[0]) ? truth : [truth];
  return truths.some((t) => iou(sel, t) >= minIoU);
}

// Two tunes count as different if any graded parameter differs by at least `minDiff`.
export function distinctTunes(tunes, keys, minDiff = 1e-9) {
  const out = [];
  for (const t of tunes) if (!out.some((o) => keys.every((k) => Math.abs((o[k] ?? 0) - (t[k] ?? 0)) < minDiff))) out.push(t);
  return out;
}
