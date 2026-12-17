// Every tunable input the game can expose, with its physical units and a plain-language name.
// Missions reveal a subset; the Lab reveals all of them.

export const PARAMS = {
  Kp: { path: 'ctrl.Kp', name: 'Push', sym: 'Kp', unit: 'N/m', min: 0, max: 30, step: 0.5, fine: 0.05, term: 'P', group: 'Controller', help: 'Proportional gain: newtons of push per metre of gap.' },
  Ki: { path: 'ctrl.Ki', name: 'Memory', sym: 'Ki', unit: 'N/(m·s)', min: 0, max: 20, step: 0.25, fine: 0.05, term: 'I', group: 'Controller', help: 'Integral gain: how fast the stored push grows per metre of gap per second.' },
  Kd: { path: 'ctrl.Kd', name: 'Brake', sym: 'Kd', unit: 'N·s/m', min: 0, max: 10, step: 0.25, fine: 0.05, term: 'D', group: 'Controller', help: 'Derivative gain: newtons of braking per m/s of measured speed.' },
  Tf: { path: 'ctrl.Tf', name: 'D filter', sym: 'Tf', unit: 's', min: 0, max: 0.5, step: 0.01, fine: 0.002, group: 'Controller', help: 'Time constant of the derivative filter. Longer = smoother but later.' },
  h: { path: 'ctrl.h', name: 'Sample period', sym: 'h', unit: 's', min: 0.002, max: 0.25, step: 0.005, fine: 0.001, group: 'Controller', help: 'Time between controller updates. The command is held constant in between.' },
  Kaw: { path: 'ctrl.Kaw', name: 'Back-calc gain', sym: 'Kaw', unit: '1/s', min: 0, max: 50, step: 1, fine: 0.25, group: 'Controller', help: 'How fast back-calculation bleeds off integral while saturated.' },
  bw: { path: 'ctrl.bw', name: 'Setpoint weight', sym: 'b', unit: '', min: 0, max: 1, step: 0.05, fine: 0.01, group: 'Controller', help: 'Fraction of the target that P sees. 1 = plain error; lower softens target steps only.' },
  ramp: { path: 'ctrl.ramp', name: 'Target ramp', sym: 'ṙmax', unit: 'm/s', min: 0, max: 5, step: 0.1, fine: 0.02, group: 'Controller', help: 'Maximum speed of the shaped target. 0 = step.' },
  ff: { path: 'ctrl.ff', name: 'Payload feedforward', sym: 'uff', unit: 'N', min: -5, max: 10, step: 0.1, fine: 0.02, group: 'Controller', help: 'Extra command added for a known load (on top of hover bias).' },
  KpO: { path: 'ctrl.KpO', name: 'Outer P (alt→speed)', sym: 'Kpo', unit: '1/s', min: 0, max: 10, step: 0.1, fine: 0.02, group: 'Cascade', help: 'Outer loop: requested climb speed per metre of gap.' },
  vMax: { path: 'ctrl.vMax', name: 'Speed limit', sym: 'vmax', unit: 'm/s', min: 0.2, max: 6, step: 0.1, fine: 0.02, group: 'Cascade', help: 'Largest climb or descent speed the outer loop may request.' },
  KpV: { path: 'ctrl.KpV', name: 'Inner P (speed)', sym: 'Kpv', unit: 'N·s/m', min: 0, max: 20, step: 0.25, fine: 0.05, group: 'Cascade', help: 'Inner loop: newtons per m/s of speed error.' },
  KiV: { path: 'ctrl.KiV', name: 'Inner I (speed)', sym: 'Kiv', unit: 'N/m', min: 0, max: 30, step: 0.25, fine: 0.05, group: 'Cascade', help: 'Inner loop integral: carries steady loads.' },
  m: { path: 'params.m', name: 'Drone mass', sym: 'm', unit: 'kg', min: 0.3, max: 4, step: 0.05, fine: 0.01, group: 'Plant', help: 'Empty mass. The hover bias is trimmed for this mass.' },
  payload: { path: 'params.payload', name: 'Payload', sym: 'mp', unit: 'kg', min: 0, max: 1.5, step: 0.05, fine: 0.01, group: 'Plant', help: 'Extra mass carried. Adds weight and inertia the hover bias does not know about.' },
  b: { path: 'params.b', name: 'Drag', sym: 'b', unit: 'N·s/m', min: 0, max: 5, step: 0.1, fine: 0.02, group: 'Plant', help: 'Linear air drag.' },
  tau: { path: 'params.tau', name: 'Motor lag', sym: 'τ', unit: 's', min: 0, max: 0.5, step: 0.01, fine: 0.002, group: 'Plant', help: 'Time constant of the motor: thrust follows the command with this lag.' },
  uMax: { path: 'params.uMax', name: 'Thrust limit', sym: 'umax', unit: 'N', min: 5, max: 40, step: 0.5, fine: 0.1, group: 'Plant', help: 'Most thrust the motors can deliver.' },
  noise: { path: 'sensor.noise', name: 'Sensor noise', sym: 'σ', unit: 'm', min: 0, max: 0.1, step: 0.002, fine: 0.0005, group: 'Sensor', help: 'Standard deviation of white noise on the altimeter.' },
  bias: { path: 'sensor.bias', name: 'Sensor bias', sym: 'β', unit: 'm', min: -0.5, max: 0.5, step: 0.01, fine: 0.002, group: 'Sensor', help: 'Constant offset: the altimeter reads this much high.' },
  res: { path: 'sensor.res', name: 'Sensor resolution', sym: 'q', unit: 'm', min: 0, max: 0.2, step: 0.005, fine: 0.001, group: 'Sensor', help: 'Quantisation step of the altimeter reading.' },
  sdelay: { path: 'sensor.delay', name: 'Sensor delay', sym: 'θs', unit: 's', min: 0, max: 0.3, step: 0.01, fine: 0.01, group: 'Sensor', help: 'Measurement transport delay (rounded to whole samples).' },
  fdist: { path: 'meta.f', name: 'Gust frequency', sym: 'f', unit: 'Hz', min: 0.05, max: 5, step: 0.05, fine: 0.01, group: 'Weather', help: 'Frequency of the sinusoidal storm gust.' },
  delay: { path: 'actuator.delay', name: 'Relay delay', sym: 'θ', unit: 's', min: 0, max: 0.3, step: 0.01, fine: 0.001, group: 'Plant', help: 'Pure transport delay between the controller command and the motor.' },
};

export const CHOICES = {
  dSource: { path: 'ctrl.dSource', name: 'Derivative acts on', options: [['measurement', 'measurement'], ['error', 'error']] },
  aw: { path: 'ctrl.aw', name: 'Windup protection', options: [['none', 'none'], ['conditional', 'conditional'], ['backcalc', 'back-calculation']] },
  structure: { path: 'ctrl.structure', name: 'Architecture', options: [['pid', 'single PID'], ['cascade', 'cascade']] },
  useI: { path: 'ctrl.useI', name: 'Memory (I)', options: [[false, 'off'], [true, 'on']] },
  useD: { path: 'ctrl.useD', name: 'Brake (D)', options: [[false, 'off'], [true, 'on']] },
  schedule: { path: 'ctrl.schedule', name: 'Gain schedule', options: [[false, 'off'], [true, 'on']] },
  bumpless: { path: 'ctrl.bumpless', name: 'Bumpless handover', options: [[false, 'off'], [true, 'on']] },
  mode: { path: 'ctrl.mode', name: 'Mode', options: [['manual', 'manual'], ['auto', 'autopilot']] },
};

export function getPath(cfg, path) { return path.split('.').reduce((o, k) => o?.[k], cfg); }
export function setPath(cfg, path, v) { const [a, b] = path.split('.'); cfg[a] = { ...(cfg[a] || {}), [b]: v }; return cfg; }
// structure / schedule / handover choices used by chapter 12 are in CHOICES above.
export function quantize(v, step, min, max) { const q = Math.round((v - min) / step) * step + min; return Math.max(min, Math.min(max, Math.round(q * 1e6) / 1e6)); }
