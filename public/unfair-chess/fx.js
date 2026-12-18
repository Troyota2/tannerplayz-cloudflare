// fx.js — sound + screen effects for the Tanner boss fight.
// All sounds are generated with the Web Audio API (no sound files to load).
// Browsers only allow audio after the player has clicked something, which is
// always true here (they clicked PLAY / made a move).

let ctx = null;
let soundOn = true;

export function setSoundOn(on) { soundOn = on; }

function audio() {
  if (!soundOn) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

/** A buffer of white noise (the raw material for thunder and zaps). */
function noise(ac, seconds) {
  const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * seconds), ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource();
  src.buffer = buf;
  return src;
}

/** Thunder: a sharp crack, then a low rumble that rolls off. `power` 0.5..1.5 */
export function thunder(power = 1) {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  // Crack
  const crack = noise(ac, 0.25);
  const hp = ac.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 1200;
  const cg = ac.createGain();
  cg.gain.setValueAtTime(0.5 * power, t);
  cg.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
  crack.connect(hp).connect(cg).connect(ac.destination);
  crack.start(t);
  // Rumble
  const rumble = noise(ac, 2.6);
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(900, t);
  lp.frequency.exponentialRampToValueAtTime(90, t + 2.4);
  const rg = ac.createGain();
  rg.gain.setValueAtTime(0.0001, t);
  rg.gain.exponentialRampToValueAtTime(0.9 * power, t + 0.08);
  rg.gain.exponentialRampToValueAtTime(0.001, t + 2.5);
  rumble.connect(lp).connect(rg).connect(ac.destination);
  rumble.start(t);
}

/** Rising whine while Tanner charges his lasers. */
export function charge() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  const osc = ac.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(180, t);
  osc.frequency.exponentialRampToValueAtTime(900, t + 0.7);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.12, t + 0.1);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
  osc.connect(g).connect(ac.destination);
  osc.start(t);
  osc.stop(t + 0.85);
}

/** Laser blast. */
export function zap() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  const osc = ac.createOscillator();
  osc.type = 'square';
  osc.frequency.setValueAtTime(1400, t);
  osc.frequency.exponentialRampToValueAtTime(120, t + 0.35);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.16, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
  osc.connect(g).connect(ac.destination);
  osc.start(t);
  osc.stop(t + 0.42);
  const n = noise(ac, 0.3);
  const ng = ac.createGain();
  ng.gain.setValueAtTime(0.25, t);
  ng.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  n.connect(ng).connect(ac.destination);
  n.start(t);
}

/** You hit Tanner: a heavy thud + a glassy crack. */
export function hit() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  const osc = ac.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(140, t);
  osc.frequency.exponentialRampToValueAtTime(40, t + 0.5);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.6, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
  osc.connect(g).connect(ac.destination);
  osc.start(t);
  osc.stop(t + 0.6);
  thunder(0.5);
}

/** Full-screen white flash (lightning). */
export function flash(power = 1) {
  const el = document.createElement('div');
  el.className = 'fx-flash';
  document.body.appendChild(el);
  el.animate(
    [{ opacity: 0 }, { opacity: 0.9 * power, offset: 0.08 }, { opacity: 0.2, offset: 0.25 }, { opacity: 0.7 * power, offset: 0.35 }, { opacity: 0 }],
    { duration: 650, easing: 'ease-out' },
  ).finished.then(() => el.remove());
}

/** A jagged lightning bolt drawn over `host` (an element with position: relative). */
export function bolt(host) {
  const w = host.clientWidth;
  const h = host.clientHeight;
  let x = w * (0.2 + Math.random() * 0.6);
  let d = `M ${x} 0`;
  const steps = 9;
  for (let i = 1; i <= steps; i++) {
    x += (Math.random() - 0.5) * w * 0.18;
    d += ` L ${x.toFixed(1)} ${((h * i) / steps).toFixed(1)}`;
  }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'fx-bolt');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.innerHTML = `<path d="${d}" stroke="#fff" stroke-width="7" fill="none" opacity=".35"/><path d="${d}" stroke="#fef9c3" stroke-width="2.5" fill="none"/>`;
  host.appendChild(svg);
  svg.animate([{ opacity: 1 }, { opacity: 0.2, offset: 0.3 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }], { duration: 550 })
    .finished.then(() => svg.remove());
}

/** Shake an element. `power` 1..3 */
export function shakeHard(el, power = 1) {
  const px = 4 + power * 4;
  el.animate(
    [0, 1, 2, 3, 4, 5, 6].map((i) => ({ transform: i === 6 ? 'none' : `translate(${(Math.random() - 0.5) * px * 2}px, ${(Math.random() - 0.5) * px}px) rotate(${(Math.random() - 0.5) * power * 0.6}deg)` })),
    { duration: 420, easing: 'linear' },
  );
}

/** A red laser beam from one point to another inside `host` (pixel coordinates). */
export function beam(host, from, to, duration = 450) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'fx-beam');
  svg.setAttribute('viewBox', `0 0 ${host.clientWidth} ${host.clientHeight}`);
  svg.innerHTML = `
    <line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" stroke="#ef4444" stroke-width="12" stroke-linecap="round" opacity=".35"/>
    <line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" stroke="#fecaca" stroke-width="4" stroke-linecap="round"/>
    <circle cx="${to.x}" cy="${to.y}" r="14" fill="#fca5a5" opacity=".8"/>`;
  host.appendChild(svg);
  return svg.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration })
    .finished.then(() => svg.remove());
}

/** You're in check: a quick two-tone warning. */
export function alarm() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  [0, 0.16].forEach((dt, i) => {
    const osc = ac.createOscillator();
    osc.type = 'square';
    osc.frequency.value = i ? 660 : 880;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.09, t + dt);
    g.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.14);
    osc.connect(g).connect(ac.destination);
    osc.start(t + dt);
    osc.stop(t + dt + 0.15);
  });
}

/** You checked Tanner and his lasers fizzle out: electric crackle sliding down. */
export function fizzle() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  const n = noise(ac, 0.6);
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(3000, t);
  bp.frequency.exponentialRampToValueAtTime(200, t + 0.55);
  bp.Q.value = 6;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.5, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
  n.connect(bp).connect(g).connect(ac.destination);
  n.start(t);
  const osc = ac.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(900, t);
  osc.frequency.exponentialRampToValueAtTime(60, t + 0.5);
  const og = ac.createGain();
  og.gain.setValueAtTime(0.08, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  osc.connect(og).connect(ac.destination);
  osc.start(t);
  osc.stop(t + 0.52);
}

/** A frozen piece cracks free: sharp ice crack + a ringing tone. */
export function iceCrack() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  for (let i = 0; i < 3; i++) {
    const n = noise(ac, 0.08);
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.4, t + i * 0.07);
    g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.07 + 0.08);
    n.connect(hp).connect(g).connect(ac.destination);
    n.start(t + i * 0.07);
  }
  const osc = ac.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = 1800;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.06, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
  osc.connect(g).connect(ac.destination);
  osc.start(t);
  osc.stop(t + 0.9);
}

/** You lost a life: a low, falling boom. */
export function boom() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  const osc = ac.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(110, t);
  osc.frequency.exponentialRampToValueAtTime(30, t + 1.2);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.5, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 1.3);
  osc.connect(g).connect(ac.destination);
  osc.start(t);
  osc.stop(t + 1.35);
  thunder(0.4);
}

/**
 * Play a WAV file (ArrayBuffer), e.g. the bot's voice from vendor/espeak.js.
 * Returns { done: Promise (resolves when it ends or is stopped), stop() }, or null if sound is off.
 */
export function playBuffer(wav) {
  const ac = audio();
  if (!ac) return null;
  let src = null;
  let stopped = false;
  let finish;
  const done = new Promise((r) => { finish = r; });
  ac.decodeAudioData(wav.slice(0)).then((buf) => {
    if (stopped) return; // stopped while still decoding: never start
    src = ac.createBufferSource();
    src.buffer = buf;
    const g = ac.createGain();
    g.gain.value = 0.9;
    src.connect(g).connect(ac.destination);
    src.onended = finish;
    src.start();
  }).catch(finish);
  return { done, stop() { stopped = true; try { if (src) src.stop(); } catch (e) {} finish(); } };
}

/** The board collapses: a low crumbling rumble plus thunder. */
export function burn() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  const n = noise(ac, 1.6);
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(300, t);
  bp.frequency.exponentialRampToValueAtTime(1800, t + 0.5);
  bp.frequency.exponentialRampToValueAtTime(400, t + 1.5);
  bp.Q.value = 0.8;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.7, t + 0.25);
  g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
  n.connect(bp).connect(g).connect(ac.destination);
  n.start(t);
  thunder(0.5);
}
