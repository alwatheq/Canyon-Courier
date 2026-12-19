// Sound: a quadcopter whose pitch and loudness follow delivered thrust, plus short cues.
// The rotor sound is SYNTHESIZED from rotor physics, not a recording:
//  - 4 rotors, 2 blades each. Thrust ∝ rpm², so rpm ∝ √thrust. Each rotor is one oscillator at the shaft
//    rate (rpm/60) whose PeriodicWave is mostly blade-pass harmonics (2×, 4×, 6×… shaft rate) with a small
//    once-per-rev component (imbalance). Blade-pass ≈ 220 Hz at half thrust (≈ 6600 rpm, a ~1 kg quad).
//  - The rotors are detuned by about 1–2 % so they beat against each other, as a real quad's do.
//  - Broadband prop-wash noise (band-passed noise) that rises with thrust, and a faint motor whine at the
//    electrical frequency (7 pole pairs × shaft rate).
// Parameters follow thrust(f) with a 40 ms lag (roughly rotor spin-up time), so controller oscillation
// and sensor-noise jitter in the thrust command are audible. Everything works silently; mute is remembered.

let ctx = null, master = null, quad = null;
let muted = false;

const BPF_FULL = 311;                       // blade-pass Hz at full thrust: 311·√0.5 ≈ 220 Hz at half thrust
const DETUNE = [1, 1.013, 0.988, 1.021];    // per-rotor speed spread
const LAG = 0.04;                           // s, rotor spin-up time constant

function build() {
  master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
  const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 2500; tone.Q.value = 0.5; tone.connect(master);
  // harmonic n of the shaft rate: n = 1 once-per-rev, even n = blade-pass harmonics
  const amp = [0, 0.12, 1, 0.08, 0.5, 0.05, 0.3, 0.03, 0.18, 0, 0.1, 0, 0.06];
  const wave = ctx.createPeriodicWave(new Float32Array(amp.length), new Float32Array(amp));
  const rotors = DETUNE.map((k, i) => {
    const o = ctx.createOscillator(); o.setPeriodicWave(wave);
    const g = ctx.createGain(); g.gain.value = 0.9 + 0.07 * i;
    o.connect(g).connect(tone); o.start();
    return { o, k };
  });
  const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  let b = 0; for (let i = 0; i < len; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 6 + (Math.random() * 2 - 1) * 0.15; }   // brown-ish noise
  const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
  const wash = ctx.createBiquadFilter(); wash.type = 'bandpass'; wash.Q.value = 0.6;
  const washGain = ctx.createGain(); washGain.gain.value = 0;
  noise.connect(wash).connect(washGain).connect(master); noise.start();
  const whine = ctx.createOscillator(); whine.type = 'sine';
  const whineGain = ctx.createGain(); whineGain.gain.value = 0;
  whine.connect(whineGain).connect(master); whine.start();
  return { rotors, wash, washGain, whine, whineGain };
}

export const audio = {
  setMuted(m) { muted = m; if (master && ctx) master.gain.setTargetAtTime(0, ctx.currentTime, 0.05); },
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
    if (!ctx || muted) { if (master && ctx) master.gain.setTargetAtTime(0, ctx.currentTime, 0.05); return; }
    try {
      if (!quad) quad = build();
      const t = ctx.currentTime;
      if (f === null || !Number.isFinite(f)) { master.gain.setTargetAtTime(0, t, 0.08); return; }
      const x = Math.max(0, Math.min(1.2, f));
      const shaft = (BPF_FULL / 2) * Math.sqrt(x);              // rev/s, rpm ∝ √thrust
      for (const r of quad.rotors) r.o.frequency.setTargetAtTime(Math.max(1, shaft * r.k), t, LAG);
      quad.wash.frequency.setTargetAtTime(300 + 1400 * x, t, LAG);
      quad.washGain.gain.setTargetAtTime(0.5 * x ** 1.5, t, LAG);
      quad.whine.frequency.setTargetAtTime(Math.max(1, 7 * shaft), t, LAG);
      quad.whineGain.gain.setTargetAtTime(0.012 * x, t, LAG);
      master.gain.setTargetAtTime(0.005 + 0.016 * Math.sqrt(x), t, LAG);   // modest (≈ the old hum); louder with rpm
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

