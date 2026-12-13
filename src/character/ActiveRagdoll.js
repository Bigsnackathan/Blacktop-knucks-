// Active ragdoll on particles (position based dynamics).
//  muscle mode : each particle is a damped spring around its animated target, so the
//                animation leads and hits push it away; bone lengths are preserved.
//  limp mode   : full Verlet with gravity, ground contact and joint limits.
// Both are unconditionally bounded (speeds are clamped) so the body cannot explode or spin up.
import { Vector3 } from 'three';

export const PARTICLES = ['hips', 'chest', 'neck', 'head',
  'shL', 'elL', 'waL', 'fiL', 'shR', 'elR', 'waR', 'fiR',
  'hipL', 'knL', 'anL', 'toL', 'hipR', 'knR', 'anR', 'toR'];
const I = Object.fromEntries(PARTICLES.map((n, i) => [n, i]));

const BONES = [['hips', 'chest'], ['chest', 'neck'], ['neck', 'head'],
  ...['L', 'R'].flatMap(s => [['sh' + s, 'el' + s], ['el' + s, 'wa' + s], ['wa' + s, 'fi' + s],
    ['hip' + s, 'kn' + s], ['kn' + s, 'an' + s], ['an' + s, 'to' + s]])];
// Braces that keep the torso from folding like cloth.
const BRACES = [['shL', 'shR'], ['hipL', 'hipR'], ['neck', 'shL'], ['neck', 'shR'], ['chest', 'shL'], ['chest', 'shR'],
  ['hips', 'hipL'], ['hips', 'hipR'], ['chest', 'hipL'], ['chest', 'hipR']];
const SOFT = [['shL', 'hipL'], ['shR', 'hipR'], ['shL', 'hipR'], ['shR', 'hipL'], ['neck', 'hips']];
// [a, b, fraction of rest length that may not be crossed] — stops knees, elbows and neck folding through.
const LIMITS = [['hipL', 'anL', 0.45], ['hipR', 'anR', 0.45], ['shL', 'waL', 0.4], ['shR', 'waR', 0.4],
  ['head', 'chest', 0.85], ['head', 'hips', 0.8], ['knL', 'knR', 0.5], ['anL', 'chest', 0.55], ['anR', 'chest', 0.55]];
const RADIUS = PARTICLES.map(n => n === 'head' ? 0.1 : /hips|chest|sh|hip/.test(n) ? 0.11 : /neck|kn|el/.test(n) ? 0.06 : 0.04);
// Relative muscle tone per particle: the core is stiff, hands and head are looser.
const TONE = PARTICLES.map(n => /hips|an|to/.test(n) ? 2.2 : /chest|hip|kn/.test(n) ? 1.4 : /head|neck/.test(n) ? 0.7 : /wa|fi/.test(n) ? 0.9 : 1);
const MAX_SPEED = 7;

export class ActiveRagdoll {
  constructor() {
    const v = () => PARTICLES.map(() => new Vector3());
    this.target = v(); this.pos = v(); this.off = v(); this.vel = v(); this.prev = v();
    this.limp = false; this.strength = 1; this.ready = false; this.groundY = 0;
    this._t = new Vector3();
  }
  index(name) { return I[name]; }
  point(name) { return this.pos[I[name]]; }
  reset() {
    this.limp = false; this.strength = 1; this.ready = false;
    this.off.forEach(o => o.set(0, 0, 0)); this.vel.forEach(o => o.set(0, 0, 0));
  }
  setTargets(points) {
    points.forEach((p, i) => this.target[i].copy(p));
    if (!this.ready) { this.pos.forEach((p, i) => p.copy(this.target[i])); this.ready = true; }
  }
  impulse(name, dir, amount) {
    const i = I[name];
    const spread = { head: ['neck'], chest: ['neck', 'hips', 'shL', 'shR'], hips: ['chest', 'hipL', 'hipR'], shL: ['chest', 'elL'], shR: ['chest', 'elR'] }[name] ?? [];
    const add = (k, f) => {
      this.vel[k].addScaledVector(dir, amount * f);
      if (this.limp) this.prev[k].addScaledVector(dir, -amount * f / 72);
    };
    add(i, 1); spread.forEach(n => add(I[n], 0.5));
  }
  goLimp() {
    if (this.limp) return;
    this.limp = true;
    this.pos.forEach((p, i) => this.prev[i].copy(p).addScaledVector(this.vel[i], -1 / 72));
  }
  // Leave limp mode while keeping the current pose; `blend` then moves toward the targets.
  stiffen() {
    this.limp = false;
    this.pos.forEach((p, i) => { this.off[i].copy(p).sub(this.target[i]); this.vel[i].set(0, 0, 0); });
  }
  restLength(a, b) { return this.target[I[a]].distanceTo(this.target[I[b]]); }
  constrain(a, b, rest, stiffness, minOnly = false) {
    const pa = this.pos[I[a]], pb = this.pos[I[b]];
    const d = this._t.copy(pb).sub(pa); const l = d.length();
    if (l < 1e-6 || (minOnly && l >= rest)) return;
    d.multiplyScalar((l - rest) / l * 0.5 * stiffness);
    pa.add(d); pb.sub(d);
  }
  update(dt) {
    const n = Math.min(4, Math.max(1, Math.ceil(dt / (1 / 90))));
    for (let s = 0; s < n; s++) this.step(Math.min(dt / n, 1 / 72));
  }
  step(h) {
    if (this.limp) this.stepLimp(h); else this.stepMuscle(h);
  }
  stepMuscle(h) {
    for (let i = 0; i < PARTICLES.length; i++) {
      const k = 120 * this.strength * TONE[i], c = 1.5 * Math.sqrt(k);
      const off = this.off[i], vel = this.vel[i];
      vel.addScaledVector(off, -k * h).multiplyScalar(Math.max(0, 1 - c * h));
      vel.clampLength(0, MAX_SPEED);
      off.addScaledVector(vel, h).clampLength(0, 0.6);
      this.pos[i].copy(this.target[i]).add(off);
    }
    if (this.off.some(o => o.lengthSq() > 1e-6)) {
      for (let it = 0; it < 4; it++) for (const [a, b] of BONES) this.constrain(a, b, this.restLength(a, b), 1);
      this.pos.forEach((p, i) => this.off[i].copy(p).sub(this.target[i]));
    }
  }
  stepLimp(h) {
    for (let i = 0; i < PARTICLES.length; i++) {
      const p = this.pos[i], q = this.prev[i];
      const v = this._t.copy(p).sub(q).multiplyScalar(0.99).clampLength(0, MAX_SPEED * h);
      q.copy(p); p.add(v); p.y -= 9.8 * h * h;
    }
    for (let it = 0; it < 8; it++) {
      for (const [a, b] of BONES) this.constrain(a, b, this.restLength(a, b), 1);
      for (const [a, b] of BRACES) this.constrain(a, b, this.restLength(a, b), 0.9);
      for (const [a, b] of SOFT) this.constrain(a, b, this.restLength(a, b), 0.15);
      for (const [a, b, f] of LIMITS) this.constrain(a, b, this.restLength(a, b) * f, 0.5, true);
      for (let i = 0; i < PARTICLES.length; i++) {
        const p = this.pos[i], floor = this.groundY + RADIUS[i];
        if (p.y < floor) {
          p.y = floor;
          this.prev[i].x += (p.x - this.prev[i].x) * 0.35;   // ground friction
          this.prev[i].z += (p.z - this.prev[i].z) * 0.35;
        }
      }
    }
    this.pos.forEach((p, i) => this.vel[i].copy(p).sub(this.prev[i]).divideScalar(h));
  }
  // Pull the current pose toward the targets (used while getting up).
  blendToTargets(w) {
    this.pos.forEach((p, i) => { p.lerp(this.target[i], w); this.off[i].copy(p).sub(this.target[i]); });
  }
  get speed() { return this.vel.reduce((m, v) => Math.max(m, v.length()), 0); }
  // How far the upper body has been knocked off its base, horizontally.
  get imbalance() {
    const a = this.off[I.chest], b = this.off[I.head];
    return Math.max(Math.hypot(a.x, a.z), Math.hypot(b.x, b.z) * 0.6);
  }
}
