// Kestrel in 3D: a quadcopter built procedurally with three.js (no model files) and rendered into one
// small offscreen WebGL canvas, which world.js stamps onto the 2D canvas at the drone's position.
// three.js is loaded on first use. Until it is ready, or when WebGL is missing or fails, droneSprite()
// returns null and world.js keeps drawing the 2D sprite.

const BW = 256, BH = 144;          // offscreen buffer, px (drawn at about a third of this per CSS px)
export const SPRITE_ASPECT = BW / BH;

let T = null, R = null, scene, camera, tiltRig, rotors = [], bladeMat, discMat, failed = false, loading = null, lastNow = 0;

export function load3d() {
  if (!loading) {
    loading = import('../../vendor/three/three.module.min.js')
      .then((m) => { T = m; build(); return true; })
      .catch(() => { failed = true; R = null; return false; });
  }
  return loading;
}

// o: { tilt (rad, canvas sense: + = nose down), rotor (0..1, rotor speed as a fraction of max, ∝ √thrust), now (ms), still }
export function droneSprite(o) {
  if (failed || !R) return null;
  try {
    const dt = lastNow ? Math.min(0.1, Math.max(0, (o.now - lastNow) / 1000)) : 0; lastNow = o.now;
    tiltRig.rotation.z = -o.tilt;
    const w = Math.max(0, Math.min(1, o.rotor || 0));
    const blur = smooth(0.1, 0.32, w);                 // above this the eye sees a disc, not blades
    bladeMat.opacity = 1 - 0.8 * blur; bladeMat.transparent = blur > 0; bladeMat.depthWrite = blur === 0;
    discMat.opacity = 0.42 * blur;
    for (const r of rotors) {
      if (!o.still) {
        r.blades.rotation.y += r.dir * Math.min(w * 120, 30) * dt;   // clamped: the real 600 rad/s would alias
        r.disc.rotation.z += r.dir * 25 * dt * blur;
      }
      r.disc.visible = blur > 0;
    }
    R.render(scene, camera);
    return R.domElement;
  } catch { failed = true; return null; }
}

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function canvasTex(size, paint) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  paint(c.getContext('2d'), size);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
}

function build() {
  const cv = document.createElement('canvas'); cv.width = BW; cv.height = BH;
  // Ask for the context ourselves so a missing WebGL fails quietly instead of three logging an error.
  const gl = cv.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: true });
  if (!gl) throw new Error('no webgl2');
  R = new T.WebGLRenderer({ canvas: cv, context: gl, alpha: true, antialias: true, preserveDrawingBuffer: true });
  R.setPixelRatio(1); R.setSize(BW, BH, false); R.setClearColor(0x000000, 0);
  R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
  cv.addEventListener('webglcontextlost', () => { failed = true; });

  scene = new T.Scene();
  scene.environment = envMap(); scene.environmentIntensity = 0.9;
  scene.add(new T.HemisphereLight(0xffe7cc, 0x3a2418, 0.7));
  const key = new T.DirectionalLight(0xfff0dc, 2.4); key.position.set(1.6, 3, 2.4); scene.add(key);
  const rim = new T.DirectionalLight(0x9ec4ff, 1.4); rim.position.set(-2.5, 1.2, -2); scene.add(rim);

  // Mostly side-on, a little from the front and above: reads as 3D, height stays readable on the ruler.
  camera = new T.PerspectiveCamera(22, BW / BH, 0.1, 10);
  const d = 1.12, yaw = 0.42, elev = 0.26;
  camera.position.set(d * Math.sin(yaw) * Math.cos(elev), d * Math.sin(elev), d * Math.cos(yaw) * Math.cos(elev));
  camera.lookAt(0, -0.005, 0);

  tiltRig = new T.Group(); scene.add(tiltRig);
  tiltRig.add(quad());
}

// A small HDR "photo studio" for reflections: warm floor, bright soft sky, an orange sunset panel.
function envMap() {
  const s = new T.Scene();
  const room = new T.Mesh(new T.SphereGeometry(5, 24, 12), new T.MeshBasicMaterial({ side: T.BackSide, color: new T.Color(0.10, 0.07, 0.06) }));
  s.add(room);
  const panel = (w, h, col, pos, look) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: col, side: T.DoubleSide })); m.position.set(...pos); m.lookAt(...look); s.add(m); };
  panel(6, 6, new T.Color(2.2, 2.1, 2.0), [0, 4, 0], [0, 0, 0]);
  panel(3, 1.2, new T.Color(3.0, 1.5, 0.7), [3.5, 0.8, 1.5], [0, 0, 0]);
  panel(2, 2, new T.Color(0.8, 1.0, 1.4), [-3, 1.5, -2], [0, 0, 0]);
  const pm = new T.PMREMGenerator(R);
  const rt = pm.fromScene(s, 0.03); pm.dispose();
  return rt.texture;
}

function quad() {
  const g = new T.Group();
  const M = (o) => new T.MeshPhysicalMaterial(o);
  const twill = canvasTex(64, (c, n) => {   // 2×2 carbon twill weave
    for (let y = 0; y < n; y += 8) for (let x = 0; x < n; x += 8) { const on = ((x + y) / 8) % 4 < 2; c.fillStyle = on ? '#2b2e33' : '#16181b'; c.fillRect(x, y, 8, 8); }
  });
  twill.wrapS = twill.wrapT = T.RepeatWrapping; twill.repeat.set(6, 1);
  const carbon = M({ color: 0xffffff, map: twill, roughness: 0.42, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.18 });
  const shell = M({ color: 0xe6e9ec, roughness: 0.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12 });
  const accent = M({ color: 0xe0703a, roughness: 0.35, clearcoat: 0.8 });
  const dark = M({ color: 0x1b1d21, roughness: 0.55, metalness: 0.2 });
  const can = M({ color: 0x2a2d32, roughness: 0.35, metalness: 0.7 });
  const bell = M({ color: 0xc9ced4, roughness: 0.22, metalness: 1 });
  bladeMat = M({ color: 0x30343a, roughness: 0.38, metalness: 0.1, clearcoat: 0.6, side: T.DoubleSide });
  const add = (geo, mat, x = 0, y = 0, z = 0, parent = g) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };

  // Frame: two stacked carbon plates and an X of arms (wheelbase ≈ 0.45 m, a ~1 kg class quad)
  const arm = 0.168;   // motor offset along x and z
  add(new T.BoxGeometry(0.15, 0.006, 0.095), carbon, 0, -0.012, 0);
  for (const sx of [1, -1]) for (const sz of [1, -1]) {
    const len = Math.hypot(arm, arm);
    const a = add(new T.CylinderGeometry(0.0105, 0.0105, len, 16).rotateZ(Math.PI / 2), carbon, sx * arm / 2, -0.006, sz * arm / 2);
    a.rotation.y = -Math.atan2(sz, sx);
    const mount = add(new T.BoxGeometry(0.03, 0.014, 0.03), dark, sx * arm, -0.006, sz * arm);
    mount.rotation.y = a.rotation.y;
    rotor(g, add, sx * arm, sz * arm, sx * sz > 0 ? 1 : -1, can, bell, accent);
    // navigation LED under each motor: white at the front, red at the rear
    const led = add(new T.SphereGeometry(0.006, 12, 8), new T.MeshBasicMaterial({ color: sx > 0 ? 0xffffff : 0xff2a1a }), sx * arm, -0.026, sz * arm);
    const glow = new T.Sprite(new T.SpriteMaterial({ map: glowTex(), color: sx > 0 ? 0xfff6e8 : 0xff3322, blending: T.AdditiveBlending, depthWrite: false, transparent: true }));
    glow.scale.setScalar(0.045); led.add(glow);
  }

  // Fuselage: a white pod over a dark belly, an orange stripe where they meet
  const pod = new T.CapsuleGeometry(0.5, 1, 12, 32).rotateZ(Math.PI / 2);   // spans x ±1, y/z ±0.5
  add(pod, shell, 0, 0.014, 0).scale.set(0.125, 0.062, 0.13);
  add(pod, accent, 0, 0.006, 0).scale.set(0.1268, 0.016, 0.1335);
  add(pod, dark, 0, -0.004, 0).scale.set(0.122, 0.05, 0.125);
  // front sensor window
  const eye = add(new T.SphereGeometry(0.012, 16, 10), M({ color: 0x0b1220, roughness: 0.05, metalness: 0.5, clearcoat: 1 }), 0.121, 0.01, 0);
  eye.scale.set(0.5, 0.9, 1.8);

  // Camera gimbal under the nose
  add(new T.CylinderGeometry(0.004, 0.004, 0.02, 8), dark, 0.085, -0.032, 0);
  add(new T.SphereGeometry(0.019, 24, 16), M({ color: 0x24272c, roughness: 0.3, metalness: 0.4, clearcoat: 1 }), 0.088, -0.05, 0);
  add(new T.CylinderGeometry(0.009, 0.009, 0.006, 20).rotateZ(Math.PI / 2), M({ color: 0x0a1426, roughness: 0.05, metalness: 0.8 }), 0.106, -0.05, 0);

  // Battery under the frame, with a label
  add(new T.BoxGeometry(0.115, 0.032, 0.05), dark, -0.005, -0.033, 0);
  add(new T.BoxGeometry(0.117, 0.012, 0.052), M({ color: 0xf2c14e, roughness: 0.5 }), -0.005, -0.031, 0);

  // GPS mast and puck at the rear
  add(new T.CylinderGeometry(0.0025, 0.0025, 0.05, 8), dark, -0.075, 0.055, 0);
  add(new T.CylinderGeometry(0.018, 0.018, 0.008, 24), shell, -0.075, 0.082, 0);
  add(new T.CylinderGeometry(0.0185, 0.0185, 0.002, 24), dark, -0.075, 0.078, 0);

  // Landing skids: two splayed legs per side and a tube along x
  const tube = new T.CylinderGeometry(0.0045, 0.0045, 1, 10);
  for (const sz of [1, -1]) {
    for (const sx of [1, -1]) {
      const leg = add(tube, dark, sx * 0.035, -0.055, sz * 0.05);
      leg.scale.y = 0.075; leg.rotation.x = sz * 0.45;
    }
    const skid = add(tube, dark, 0, -0.088, sz * 0.066);
    skid.scale.y = 0.15; skid.rotation.z = Math.PI / 2;
  }
  return g;
}

function rotor(g, add, x, z, dir, can, bell, accent) {
  const y0 = -0.002;
  add(new T.CylinderGeometry(0.016, 0.017, 0.016, 28), can, x, y0 + 0.008, z);        // stator can
  add(new T.CylinderGeometry(0.0175, 0.0175, 0.012, 28), bell, x, y0 + 0.022, z);     // spinning bell
  add(new T.CylinderGeometry(0.0178, 0.0178, 0.003, 28), accent, x, y0 + 0.017, z);
  const hubY = y0 + 0.032;
  const blades = new T.Group(); blades.position.set(x, hubY, z); g.add(blades);
  add(new T.CylinderGeometry(0.006, 0.008, 0.008, 16), bell, 0, 0, 0, blades);
  // two-blade prop, 10 in (0.254 m): tapered planform, pitched, mirrored for the rotation direction
  const sh = new T.Shape();
  sh.moveTo(0.006, -0.008); sh.bezierCurveTo(0.03, -0.013, 0.06, -0.011, 0.118, -0.006);
  sh.quadraticCurveTo(0.128, -0.002, 0.124, 0.004); sh.bezierCurveTo(0.08, 0.008, 0.04, 0.012, 0.006, 0.008); sh.closePath();
  const bg = new T.ExtrudeGeometry(sh, { depth: 0.0016, bevelEnabled: false, curveSegments: 10 });
  bg.rotateX(-Math.PI / 2);
  for (const k of [0, 1]) {
    const b = new T.Mesh(bg, bladeMat); b.rotation.order = 'YXZ';
    b.rotation.y = k * Math.PI; b.rotation.x = dir * 0.16; blades.add(b);
  }
  blades.rotation.y = Math.random() * Math.PI;
  // motion-blur disc: a translucent swept circle shown once the blades are too fast to see
  if (!discMat) discMat = new T.MeshBasicMaterial({ map: discTex(), transparent: true, depthWrite: false, side: T.DoubleSide, opacity: 0, color: 0xdfe4ea });
  const disc = new T.Mesh(new T.CircleGeometry(0.127, 48), discMat);
  disc.rotation.x = -Math.PI / 2; disc.position.set(x, hubY + 0.001, z); g.add(disc);
  rotors.push({ blades, disc, dir });
}

let _glow = null;
function glowTex() {
  return _glow ??= canvasTex(64, (c, n) => { const gr = c.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.fillRect(0, 0, n, n); });
}
function discTex() {
  return canvasTex(128, (c, n) => {
    const m = n / 2, gr = c.createRadialGradient(m, m, n * 0.05, m, m, m);
    gr.addColorStop(0, 'rgba(60,64,70,0.9)'); gr.addColorStop(0.7, 'rgba(60,64,70,0.55)'); gr.addColorStop(0.93, 'rgba(90,94,100,0.75)'); gr.addColorStop(1, 'rgba(60,64,70,0)');
    c.fillStyle = gr; c.beginPath(); c.arc(m, m, m, 0, Math.PI * 2); c.fill();
    // two faint blade-sweep streaks so the disc visibly turns
    c.globalCompositeOperation = 'destination-out';
    for (const a0 of [0.3, 0.3 + Math.PI]) { c.beginPath(); c.moveTo(m, m); c.arc(m, m, m, a0, a0 + 1.1); c.closePath(); c.fillStyle = 'rgba(0,0,0,0.35)'; c.fill(); }
  });
}
