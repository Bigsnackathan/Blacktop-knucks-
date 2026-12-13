// Utility-style behaviour: footwork, defence reactions, combinations and counters.
import { Vector3 } from 'three';

export const PERSONALITIES = {
  'Beginner':          { reaction: 0.55, defense: 0.2, aggression: 0.35, movement: 0.3, stamina: 80, accuracy: 0.45, confidence: 0.4, recovery: 1.3, combos: [['Jab'], ['Cross'], ['Jab', 'Cross']] },
  'Defensive boxer':   { reaction: 0.3, defense: 0.85, aggression: 0.3, movement: 0.5, stamina: 100, accuracy: 0.65, confidence: 0.6, recovery: 1.0, combos: [['Jab'], ['Jab', 'Jab'], ['Jab', 'Cross']] },
  'Aggressive boxer':  { reaction: 0.35, defense: 0.35, aggression: 0.9, movement: 0.7, stamina: 110, accuracy: 0.6, confidence: 0.8, recovery: 0.9, combos: [['Jab', 'Cross', 'Hook'], ['Hook', 'Hook'], ['Cross', 'Uppercut'], ['Jab', 'Cross']] },
  'Counterpuncher':    { reaction: 0.24, defense: 0.7, aggression: 0.25, movement: 0.45, stamina: 100, accuracy: 0.75, confidence: 0.6, recovery: 1.0, counter: 0.85, combos: [['Cross'], ['Jab', 'Cross'], ['Hook', 'Cross']] },
  'Technical boxer':   { reaction: 0.26, defense: 0.65, aggression: 0.55, movement: 0.8, stamina: 105, accuracy: 0.82, confidence: 0.65, recovery: 0.9, combos: [['Jab', 'Jab', 'Cross'], ['Jab', 'Hook'], ['Jab', 'Cross', 'Hook'], ['Jab', 'Uppercut']] },
  'Experienced':       { reaction: 0.19, defense: 0.75, aggression: 0.65, movement: 0.75, stamina: 130, accuracy: 0.88, confidence: 0.8, recovery: 0.7, counter: 0.6, combos: [['Jab', 'Cross', 'Hook', 'Cross'], ['Jab', 'Uppercut', 'Hook'], ['Cross', 'Hook'], ['Jab', 'Jab', 'Cross']] },
};
export const DIFFICULTY = {
  Easy:   { reaction: 1.45, aggression: 0.7, accuracy: 0.75, damage: 0.6, defense: 0.7 },
  Normal: { reaction: 1, aggression: 1, accuracy: 1, damage: 1, defense: 1 },
  Hard:   { reaction: 0.75, aggression: 1.3, accuracy: 1.15, damage: 1.35, defense: 1.2 },
};

export function resolveProfile(name, settings) {
  const base = PERSONALITIES[name], d = DIFFICULTY[settings.values.gameplay.difficulty], t = settings.values.ai;
  return {
    ...base,
    reaction: base.reaction * d.reaction / t.reaction,
    aggression: Math.min(1.5, base.aggression * d.aggression * t.aggression),
    defense: Math.min(0.97, base.defense * d.defense * t.defense),
    accuracy: Math.min(0.98, base.accuracy * d.accuracy * t.accuracy),
    damage: d.damage,
  };
}

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const dir = new Vector3(), side = new Vector3(), aim = new Vector3();

export class OpponentAI {
  constructor(fighter, random = Math.random) { this.fighter = fighter; this.random = random; this.configure(PERSONALITIES.Beginner); }
  configure(profile) {
    this.profile = profile;
    this.fighter.stamina.max = profile.stamina; this.fighter.stamina.reset();
    this.confidence = profile.confidence;
    this.queue = []; this.cooldown = 1.2; this.think = 0; this.pending = null; this.moveDir = 0; this.strafe = 0; this.downFor = 0;
    this.intensity = 1;
  }
  noteLanded() { this.confidence = Math.min(1, this.confidence + 0.08); }
  noteHurt(impact) { this.confidence = Math.max(0.1, this.confidence - impact * 0.18); if (impact > 0.3) this.queue = []; }
  noteDefended() {
    if (this.random() < (this.profile.counter ?? 0.25)) { this.queue = ['Cross']; this.cooldown = 0.1; }
  }

  // player: { head: Vector3, fists: [{ position, velocity }] }  (world space)
  update(dt, player, { arena = 2.4, fighting = true } = {}) {
    const f = this.fighter, p = this.profile;
    if (f.machine.is('KnockedDown')) {
      this.downFor += dt;
      if (!f.stayDown && this.downFor > 2.2 * p.recovery + (100 - f.condition) * 0.025) { this.downFor = 0; f.getUp(); }
      return;
    }
    if (!f.up) { this.queue = []; return; }
    const g = f.group;
    dir.set(player.head.x - g.position.x, 0, player.head.z - g.position.z);
    const dist = dir.length(); dir.normalize();
    const want = Math.atan2(dir.x, dir.z);
    let turn = Math.atan2(Math.sin(want - g.rotation.y), Math.cos(want - g.rotation.y));
    g.rotation.y += Math.max(-4 * dt, Math.min(4 * dt, turn));
    if (!fighting) { this.idle(); return; }

    this.defend(dt, player, dist);
    this.cooldown -= dt;
    const range = 0.82 * g.scale.x;
    const tired = f.stamina.exhausted || f.stamina.ratio < 0.18;

    if (!f.busy || (f.machine.is('Punching') && f.sampler.progress > 0.62)) {
      if (this.queue.length && dist < range + 0.2 && !this.pending) {
        const name = this.queue.shift();
        aim.copy(player.head);
        const miss = (1 - p.accuracy) * 0.4;
        aim.x += (this.random() - 0.5) * miss; aim.y += (this.random() - 0.5) * miss - (name === 'Uppercut' ? 0.05 : 0);
        if (this.random() < 0.25) aim.y -= 0.35;   // go to the body
        f.throwPunch(name, aim, 0.85 + 0.25 * this.intensity);
      } else if (!tired && this.cooldown <= 0 && dist < range + 0.12 && !f.busy) {
        const keen = p.aggression * (0.55 + this.confidence * 0.7) * this.intensity;
        if (this.random() < 0.35 + keen * 0.5) {
          this.queue = [...p.combos[Math.floor(this.random() * p.combos.length)]];
        }
        this.cooldown = (1.7 - Math.min(1.3, keen)) * (0.7 + this.random() * 0.8) / Math.max(0.3, this.intensity);
      }
    }
    this.move(dt, dist, range, tired, player, arena);
  }

  idle() {
    const f = this.fighter;
    if (!f.busy && f.sampler.name !== 'Guard') f.play('Guard', 'Ready', { loop: true });
  }

  defend(dt, player, dist) {
    const f = this.fighter, p = this.profile;
    if (this.pending) {
      this.pending.in -= dt;
      if (this.pending.in > 0) return;
      const { move } = this.pending; this.pending = null;
      if (f.busy) return;
      this.queue = [];
      f.play(move, 'Blocking', { speed: move === 'Duck' ? 1.8 : 1.15 });
      this.noteDefended();
      return;
    }
    if (dist > 1.4 || f.busy || f.machine.is('Blocking')) return;
    for (const fist of player.fists) {
      const speed = fist.velocity.length();
      if (speed < 1.8) continue;
      side.copy(f.world.neck).sub(fist.position);
      if (side.length() > 1.0 || side.normalize().dot(fist.velocity) / speed < 0.55) continue;
      this.think -= dt;
      if (this.think > 0) return;
      this.think = 0.35;
      if (this.random() > p.defense) return;
      const r = this.random();
      const move = r < 0.45 ? 'Block hit' : r < 0.65 ? 'SlipL' : r < 0.85 ? 'SlipR' : 'Duck';
      this.pending = { move, in: p.reaction * (0.7 + this.random() * 0.6) };
      return;
    }
    this.think = Math.max(0, this.think - dt);
  }

  move(dt, dist, range, tired, player, arena) {
    const f = this.fighter, p = this.profile, g = f.group;
    if (f.busy && !f.machine.is('LosingBalance', 'Staggering')) {
      if (f.machine.is('Punching') && dist > range - 0.08 && f.sampler.progress < 0.45) g.position.addScaledVector(dir, 0.6 * dt);
      return;
    }
    let forward = 0, sideways = 0;
    if (f.machine.is('Staggering', 'LosingBalance')) forward = -0.45;
    else {
      const keep = tired ? range + 0.6 : this.queue.length ? range - 0.05 : range + 0.1 - 0.15 * p.aggression;
      if (dist > keep + 0.12) forward = 0.75; else if (dist < keep - 0.18) forward = -0.55;
      this.strafe -= dt;
      if (this.strafe <= 0) {
        this.strafe = 0.8 + this.random() * 1.8;
        this.moveDir = this.random() < p.movement ? (this.random() < 0.5 ? -1 : 1) : 0;
      }
      sideways = this.moveDir * 0.4 * p.movement;
    }
    const slow = tired ? 0.55 : 1;
    side.set(dir.z, 0, -dir.x);
    g.position.addScaledVector(dir, forward * slow * dt).addScaledVector(side, sideways * slow * dt);
    const r = Math.hypot(g.position.x, g.position.z);
    if (r > arena) g.position.multiplyScalar(arena / r).setY(g.position.y);
    if (flat(g.position, player.head) < 0.5) g.position.addScaledVector(dir, -(0.5 - flat(g.position, player.head)));

    if (f.machine.is('Staggering', 'LosingBalance', 'Blocking')) return;
    const clip = forward > 0.1 ? 'StepF' : forward < -0.1 ? 'StepB' : sideways > 0.05 ? 'StepL' : sideways < -0.05 ? 'StepR' : tired ? 'Tired' : 'Guard';
    if (f.sampler.name !== clip) f.play(clip, tired ? 'Exhausted' : clip === 'Guard' ? 'Guarding' : 'Moving', { loop: true, fade: 0.15 });
  }
}
