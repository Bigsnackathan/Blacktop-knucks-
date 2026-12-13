// Gym equipment and drills. Each drill owns its props and reports text for the scoreboard.
import { Group, Mesh, Vector3, CylinderGeometry, SphereGeometry, TorusGeometry, RingGeometry, CircleGeometry, BoxGeometry, MeshLambertMaterial, MeshBasicMaterial, DoubleSide } from 'three';
import { part, merge } from '../core/geometry.js';
import { sweepFist, scoreImpact } from '../combat/ImpactDetection.js';

const lambert = () => new MeshLambertMaterial({ vertexColors: true });
const basic = (color, opacity = 1) => new MeshBasicMaterial({ color, transparent: opacity < 1, opacity, side: DoubleSide });

export class Pendulum {   // small-angle pendulum on two axes; pure enough to unit test
  constructor(length, stiffness, damping) { Object.assign(this, { length, stiffness, damping }); this.x = this.z = this.vx = this.vz = 0; }
  kick(dx, dz, speed) { this.vx += dx * speed / this.length; this.vz += dz * speed / this.length; }
  update(dt) {
    for (let i = 0; i < 4; i++) {
      const h = dt / 4;
      for (const [a, v] of [['x', 'vx'], ['z', 'vz']]) {
        this[v] += (-this.stiffness * Math.sin(this[a]) - this.damping * this[v]) * h;
        this[v] = Math.max(-14, Math.min(14, this[v]));
        this[a] = Math.max(-1.2, Math.min(1.2, this[a] + this[v] * h));
      }
    }
  }
  offset(length = this.length) { return new Vector3(Math.sin(this.x), -Math.cos(this.x) * Math.cos(this.z), Math.sin(this.z)).normalize().multiplyScalar(length); }
}

class Bag {
  constructor(game, x, z, kind) {
    this.game = game; this.kind = kind;
    const h = game.calibration.playerHeight;
    this.group = new Group();
    if (kind === 'heavy') {
      this.pivot = new Vector3(x, h + 0.95, z); const center = h * 0.72;
      this.pendulum = new Pendulum(this.pivot.y - center, 9.8 / (this.pivot.y - center), 0.9);
      const L = this.pendulum.length;
      this.body = new Mesh(merge([
        part(new CylinderGeometry(0.19, 0.19, 0.82, 20), '#7a1a1c', { p: [0, -L, 0] }),
        part(new SphereGeometry(0.19, 20, 8, 0, 7, 0, Math.PI / 2), '#2a2a2e', { p: [0, -L + 0.41, 0], s: [1, 1, 1] }),
        part(new SphereGeometry(0.19, 20, 8, 0, 7, Math.PI / 2, Math.PI / 2), '#2a2a2e', { p: [0, -L - 0.41, 0] }),
        part(new CylinderGeometry(0.194, 0.194, 0.09, 20), '#e8e2d2', { p: [0, -L + 0.1, 0] }),
        part(new CylinderGeometry(0.008, 0.008, L - 0.45, 6), '#8d9096', { p: [0, -(L - 0.45) / 2, 0] }),
      ]), lambert());
    } else {
      this.pivot = new Vector3(x, h * 1.02, z);
      this.pendulum = new Pendulum(0.17, 190, 2.6);
      this.body = new Mesh(merge([
        part(new SphereGeometry(0.095, 16, 12), '#9e1b1f', { p: [0, -0.17, 0], s: [1, 1.18, 1] }),
        part(new CylinderGeometry(0.012, 0.05, 0.11, 10), '#9e1b1f', { p: [0, -0.06, 0] }),
      ]), lambert());
      const board = new Mesh(merge([part(new CylinderGeometry(0.3, 0.3, 0.05, 24), '#4a3424', { p: [0, 0.03, 0] }),
        part(new BoxGeometry(0.1, 0.1, 0.6), '#25262a', { p: [0, 0.1, -0.3] })]), lambert());
      board.position.copy(this.pivot); this.group.add(board);
    }
    this.body.position.copy(this.pivot); this.group.add(this.body);
    this.hits = 0; this.combo = 0; this.best = 0; this.since = 9; this.peak = 0;
  }
  capsules() {
    const heavy = this.kind === 'heavy', L = this.pendulum.length;
    const a = this.pivot.clone().add(this.pendulum.offset(heavy ? L - 0.38 : 0.12)), b = this.pivot.clone().add(this.pendulum.offset(heavy ? L + 0.38 : 0.23));
    return [{ part: 'bag', zone: 'torso', a, b, r: heavy ? 0.19 : 0.092 }];
  }
  punch(hand) {
    const hit = sweepFist(hand.prevPosition, hand.position, hand.radius, this.capsules());
    if (!hit) return false;
    const s = scoreImpact({ velocity: hand.velocity, normal: hit.normal, zone: 'torso', power: this.game.player.stamina.power, gloved: hand.gloved });
    if (s.speed < 0.6) return false;
    const heavy = this.kind === 'heavy';
    this.pendulum.kick(-hit.normal.x, -hit.normal.z, Math.min(5, s.speed) * (heavy ? 0.42 : 0.4));
    this.hits++; this.combo = this.since < 1.1 ? this.combo + 1 : 1; this.best = Math.max(this.best, this.combo); this.since = 0;
    this.peak = Math.max(this.peak, s.speed);
    this.game.landed(hand, hit.point, s, { bag: true });
    return true;
  }
  update(dt) {
    this.since += dt; this.pendulum.update(dt);
    this.body.rotation.z = this.pendulum.x; this.body.rotation.x = -this.pendulum.z;
  }
}

export class TrainingManager {
  constructor(game) { this.game = game; this.group = new Group(); game.scene.add(this.group); this.drill = null; this.bags = []; this.random = Math.random; }
  stop() {
    this.group.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
    this.group.clear(); this.bags = []; this.drill = null; this.targets = []; this.balls = [];
  }
  start(drill) {
    this.stop();
    this.drill = drill; this.time = 0; this.score = 0; this.misses = 0; this.wait = 1.5; this.best = Infinity; this.last = 0;
    const g = this.game, add = bag => { this.bags.push(bag); this.group.add(bag.group); };
    if (drill === 'bag') add(new Bag(g, 0, -0.82, 'heavy'));
    if (drill === 'speed') add(new Bag(g, 0, -0.58, 'speed'));
    if (drill === 'free') { add(new Bag(g, -1.45, -0.7, 'heavy')); add(new Bag(g, 1.25, -0.5, 'speed')); }
    const h = g.calibration.playerHeight, arm = g.settings.values.calibration.armLength;
    const pad = (color, x, y, z, r = 0.11) => {
      const m = new Mesh(new CircleGeometry(r, 24), basic(color, 0.9));
      m.add(new Mesh(new TorusGeometry(r, 0.008, 6, 32), basic('#f4ede0')));
      m.position.set(x, y, z); this.group.add(m); return m;
    };
    if (drill === 'accuracy') this.targets = [pad('#f2c14e', 0, h * 0.82, -arm * 0.92, 0.085)];
    if (drill === 'reaction') this.targets = [-1, 1].map(s => pad('#33343a', s * 0.24, h * 0.82, -arm * 0.92));
    if (drill === 'footwork') {
      const spot = new Mesh(new RingGeometry(0.16, 0.25, 32), basic('#f2c14e', 0.95)); spot.rotation.x = -Math.PI / 2; spot.position.set(0, 0.03, 0);
      this.group.add(spot); this.spot = spot; this.nextSpot();
    }
    if (drill === 'defense') this.balls = [];
    if (drill === 'free') this.punchTest();
  }
  // a floating pad at exactly arm's length, for checking calibration
  punchTest() {
    const g = this.game, h = g.calibration.playerHeight, arm = g.settings.values.calibration.armLength;
    const p = g.player.head, f = g.player.forward;
    const m = new Mesh(new TorusGeometry(0.09, 0.012, 8, 32), basic('#4ee0a0'));
    m.position.set(p.x + f.x * arm, h * 0.8, p.z + f.z * arm); m.lookAt(p.x, m.position.y, p.z);
    this.group.add(m); this.test = m;
  }
  nextSpot() {
    const a = this.random() * Math.PI * 2, r = 0.45 + this.random() * 0.45;
    let x = Math.cos(a) * r, z = Math.sin(a) * r * 0.8;
    if (Math.hypot(x - this.spot.position.x, z - this.spot.position.z) < 0.5) { x = -x; z = -z; }
    this.spot.position.x = x; this.spot.position.z = z; this.spotAge = 0;
  }

  update(dt, hands) {
    const g = this.game, intensity = g.settings.values.gameplay.trainingIntensity, head = g.player.head;
    this.time += dt; this.bags.forEach(b => b.update(dt));
    for (const hand of hands) {
      if (!hand.tracked || hand.cooldown > 0) continue;
      for (const bag of this.bags) if (bag.punch(hand)) { hand.cooldown = bag.kind === 'speed' ? 0.13 : 0.22; break; }
      if (this.test && hand.tip.distanceTo(this.test.position) < 0.09) { g.vr.buzz(hand.side, 0.6, 60); g.audio.confirm(); hand.cooldown = 0.5; }
    }
    const struck = (hand, m, r) => hand.tracked && hand.cooldown === 0 && hand.velocity.length() > 1.1 && hand.tip.distanceTo(m.position) < r + 0.04;

    if (this.drill === 'accuracy') {
      const t = this.targets[0]; t.lookAt(head);
      for (const hand of hands) if (struck(hand, t, 0.085)) {
        this.score++; hand.cooldown = 0.2; g.landed(hand, t.position.clone(), { impact: 0.4, speed: hand.velocity.length() }, { bag: true });
        const h = g.calibration.playerHeight, arm = g.settings.values.calibration.armLength;
        t.position.set((this.random() - 0.5) * 0.7, h * (0.66 + this.random() * 0.24), -arm * (0.82 + this.random() * 0.14));
      }
    } else if (this.drill === 'reaction') {
      this.wait -= dt;
      this.targets.forEach(t => t.lookAt(head));
      if (this.lit === undefined && this.wait <= 0) { this.lit = this.random() < 0.5 ? 0 : 1; this.litAt = this.time; this.targets[this.lit].material.color.set('#4ee0a0'); g.audio.click(); }
      if (this.lit !== undefined) {
        const t = this.targets[this.lit];
        for (const hand of hands) if (struck(hand, t, 0.11)) {
          this.last = this.time - this.litAt; this.best = Math.min(this.best, this.last); this.score++; hand.cooldown = 0.3;
          g.landed(hand, t.position.clone(), { impact: 0.4, speed: hand.velocity.length() }, { bag: true }); this.clearLit(intensity);
          break;
        }
        if (this.lit !== undefined && this.time - this.litAt > 2 - intensity) { this.misses++; this.clearLit(intensity); }
      }
    } else if (this.drill === 'footwork') {
      this.spotAge += dt;
      this.spot.scale.setScalar(1 + Math.sin(this.time * 6) * 0.05);
      if (Math.hypot(head.x - this.spot.position.x, head.z - this.spot.position.z) < 0.2) { this.score++; g.audio.confirm(); this.nextSpot(); }
      else if (this.spotAge > 6 - intensity * 3.5) { this.misses++; this.nextSpot(); }
    } else if (this.drill === 'defense') this.updateDefense(dt, hands, intensity);
  }
  clearLit(intensity) { this.targets[this.lit].material.color.set('#33343a'); this.lit = undefined; this.wait = 0.6 + this.random() * (2.2 - intensity); }

  updateDefense(dt, hands, intensity) {
    const g = this.game, head = g.player.head;
    this.wait -= dt;
    if (this.wait <= 0) {
      const ball = new Mesh(new SphereGeometry(0.09, 16, 12), basic('#d9412e'));
      const side = (this.random() - 0.5) * 1.4;
      ball.position.set(side, head.y + (this.random() - 0.5) * 0.3, -2.4);
      const aim = head.clone().sub(ball.position).normalize();
      this.balls.push({ mesh: ball, velocity: aim.multiplyScalar(1.6 + intensity * 2.6), age: 0, done: false });
      this.group.add(ball); this.wait = 2.2 - intensity * 1.4;
    }
    for (const b of this.balls) {
      b.age += dt; b.mesh.position.addScaledVector(b.velocity, dt);
      if (b.done) continue;
      const guard = hands.find(h => h.tracked && h.position.distanceTo(b.mesh.position) < h.radius + 0.1);
      if (guard) { b.done = true; this.score++; g.vr.buzz(guard.side, 0.7, 70); g.audio.impact(0.4, { blocked: true }); b.velocity.multiplyScalar(-0.5); }
      else if (b.mesh.position.distanceTo(head) < 0.19) { b.done = true; this.misses++; g.hurtFlash(0.6); g.audio.impact(0.5); b.velocity.multiplyScalar(-0.3); }
      else if (b.mesh.position.z > head.z + 0.35) { b.done = true; this.score++; g.audio.click(); }   // dodged
    }
    for (let i = this.balls.length - 1; i >= 0; i--) if (this.balls[i].age > 3) {
      const [b] = this.balls.splice(i, 1); this.group.remove(b.mesh); b.mesh.geometry.dispose(); b.mesh.material.dispose();
    }
  }

  get hud() {
    const [bag] = this.bags, secs = Math.floor(this.time);
    switch (this.drill) {
      case 'bag': return ['HEAVY BAG', `Hits ${bag.hits}   Combo ${bag.combo}   Best ${bag.best}`, `Fastest ${bag.peak.toFixed(1)} m/s`];
      case 'speed': return ['SPEED BAG', `Hits ${bag.hits}   Rhythm ${bag.since < 1.1 ? bag.combo : 0}   Best ${bag.best}`, 'Keep a steady rhythm'];
      case 'accuracy': return ['ACCURACY', `Targets ${this.score}`, `${(this.score / Math.max(1, secs) * 60).toFixed(0)} per minute`];
      case 'reaction': return ['REACTION', `Hits ${this.score}   Missed ${this.misses}`, this.last ? `Last ${Math.round(this.last * 1000)} ms   Best ${Math.round(this.best * 1000)} ms` : 'Hit the pad that lights up'];
      case 'footwork': return ['FOOTWORK', `Spots ${this.score}   Missed ${this.misses}`, 'Step or stick onto the ring'];
      case 'defense': return ['DEFENCE', `Defended ${this.score}   Hit ${this.misses}`, 'Block with your hands or move your head'];
      case 'dummy': return ['TRAINING DUMMY', 'He reacts, but never hits back', 'Knock him down and watch him get up'];
      case 'spar': return ['SPARRING', 'No knockouts. Work your game.', `Intensity ${Math.round(this.game.settings.values.gameplay.trainingIntensity * 100)}%`];
      default: return ['FREE PRACTICE', 'Heavy bag left, speed bag right', 'Green ring = your arm length'];
    }
  }
}
