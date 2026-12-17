// Sound: a rotor hum whose pitch and loudness follow delivered thrust, plus short cues.
// Everything works silently; mute is remembered.

let ctx = null, hum = null, humGain = null, filt = null;
let muted = false;

export const audio = {
  setMuted(m) { muted = m; if (humGain && ctx) humGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05); },
  get muted() { return muted; },
  unlock() {
    if (muted) return;
    try {
      if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === 'suspended') ctx.resume();
    } catch { ctx = null; }
  },
  // f: delivered thrust as a fraction of the limit, or null to fall silent
  thrust(f) {
    if (!ctx || muted) { if (humGain && ctx) humGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05); return; }
    try {
      if (!hum) {
        hum = ctx.createOscillator(); hum.type = 'sawtooth';
        filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 600;
        humGain = ctx.createGain(); humGain.gain.value = 0;
        hum.connect(filt).connect(humGain).connect(ctx.destination); hum.start();
      }
      const t = ctx.currentTime;
      if (f === null || !Number.isFinite(f)) { humGain.gain.setTargetAtTime(0, t, 0.08); return; }
      const x = Math.max(0, Math.min(1.2, f));
      hum.frequency.setTargetAtTime(70 + 160 * x, t, 0.03);
      filt.frequency.setTargetAtTime(300 + 1200 * x, t, 0.03);
      humGain.gain.setTargetAtTime(0.015 + 0.03 * x, t, 0.05);
    } catch { /* audio is optional */ }
  },
  cue(kind) {
    if (!ctx || muted) return;
    try {
      const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
      const spec = { ok: [660, 990, 0.25], fail: [180, 110, 0.35], click: [880, 880, 0.04], ask: [520, 620, 0.15] }[kind] || [440, 440, 0.1];
      o.type = kind === 'fail' ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(spec[0], t); o.frequency.exponentialRampToValueAtTime(spec[1], t + spec[2]);
      g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.0001, t + spec[2]);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + spec[2] + 0.02);
    } catch { /* ignore */ }
  },
};
