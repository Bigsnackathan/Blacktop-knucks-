// One physical character: animation → target pose → active ragdoll → bones.
import { Group, Vector3, Quaternion, Matrix4, Color } from 'three';
import { ClipSampler } from './AnimationManager.js';
import { ActiveRagdoll, PARTICLES } from './ActiveRagdoll.js';
import { StateMachine } from './CharacterStateMachine.js';
import { Stamina } from '../combat/StaminaManager.js';

const v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3(), v4 = new Vector3();
const q1 = new Quaternion(), q2 = new Quaternion(), m1 = new Matrix4(), m2 = new Matrix4();
const HIT_CLIP = { head: 'Head hit', torso: 'Body hit', leg: 'Leg hit' };
export const PUNCHES = {          // [first contact, last contact] as fractions of the clip
  Jab: { active: [0.22, 0.46], hand: 'L', cost: 7, power: 0.75 },
  Cross: { active: [0.3, 0.52], hand: 'R', cost: 11, power: 1.0 },
  Hook: { active: [0.33, 0.55], hand: 'L', cost: 12, power: 1.05 },
  Uppercut: { active: [0.33, 0.55], hand: 'R', cost: 13, power: 1.1 },
};

function basis(out, up, right) {
  const y = v3.copy(up).normalize();
  const x = v4.copy(right).addScaledVector(y, -right.dot(y)).normalize();
  const z = new Vector3().crossVectors(x, y);
  return out.makeBasis(x, y, z);
}

export class Fighter {
  constructor(asset, { settings, outfit, emit = () => {} }) {
    this.asset = asset; this.settings = settings; this.emit = emit;
    this.group = new Group();
    this.model = asset.instance();
    this.group.add(this.model);
    this.model.traverse(o => { if (o.isSkinnedMesh) this.mesh = o; });
    this.mesh.frustumCulled = false;
    this.mesh.geometry = this.mesh.geometry.clone();
    this.mesh.material = this.mesh.material.clone();
    this.bones = asset.names.map(n => this.model.getObjectByName(n));
    this.id = Object.fromEntries(asset.names.map((n, i) => [n, i]));
    this.sampler = new ClipSampler(asset);
    this.ragdoll = new ActiveRagdoll();
    this.machine = new StateMachine('Ready');
    this.stamina = new Stamina({
      drainScale: () => settings.values.gameplay.staminaDrain,
      recoveryScale: () => settings.values.gameplay.staminaRecovery,
    });
    const n = asset.names.length;
    this.qa = Array.from({ length: n }, () => new Quaternion());
    this.qs = Array.from({ length: n }, () => new Quaternion());
    this.pa = Array.from({ length: n }, () => new Vector3());
    this.targets = PARTICLES.map(() => new Vector3());
    this.world = Object.fromEntries(PARTICLES.map(k => [k, new Vector3()]));
    this.prevFist = { L: new Vector3(), R: new Vector3() };
    const hand = s => new Vector3().subVectors(asset.rest[this.id[s + 'Middle1']], asset.rest[this.id[s + 'Hand']]).normalize();
    this.handAxis = { L: hand('Left'), R: hand('Right') };
    this.aim = { hand: null, weight: 0, target: new Vector3() };
    this.condition = 100; this.poise = 1; this.punch = null;
    if (outfit) this.dress(outfit);
    this.sampler.play('Guard', { loop: true, fade: 0 });
    this.update(0.016);
  }

  // Recolour the single merged mesh by part (and by dominant bone for shirts/trousers).
  dress({ shorts, band, hair, skin, shirt, trousers }) {
    const g = this.mesh.geometry, col = g.getAttribute('color').clone(), c = new Color(), base = new Color();
    const range = name => this.asset.parts[name] ?? [0, 0];
    const paint = (name, hex) => {
      if (hex === undefined) return;
      const [o, n] = range(name); c.set(hex);
      for (let i = o; i < o + n; i++) col.setXYZ(i, c.r, c.g, c.b);
    };
    if (skin !== undefined) {
      const [o, n] = range('Body'); base.set(skin);
      for (let i = o; i < o + n; i++) {
        const shade = Math.min(1.25, Math.max(0.6, col.getX(i) / 0.58));   // keep lips, stubble and shading
        col.setXYZ(i, base.r * shade, base.g * shade, base.b * shade);
      }
    }
    if (shirt !== undefined || trousers !== undefined) {
      const [o, n] = range('Body'); const si = g.getAttribute('skinIndex');
      for (let i = o; i < o + n; i++) {
        const bone = this.asset.names[si.getX(i)];
        const hex = /Torso|Shoulder|UpperArm/.test(bone) ? shirt : /Leg/.test(bone) ? trousers : undefined;
        if (hex !== undefined) { c.set(hex); col.setXYZ(i, c.r, c.g, c.b); }
      }
    }
    paint('Shorts', shorts); paint('Waistband', band); paint('Hair', hair);
    g.setAttribute('color', col);
  }

  attachGloves(left, right) {
    for (const [side, mesh] of [['L', left], ['R', right]]) {
      const bone = this.bones[this.id[(side === 'L' ? 'Left' : 'Right') + 'Hand']];
      const d = this.handAxis[side];
      const back = new Vector3(side === 'L' ? 0.55 : -0.55, 0.83, 0).addScaledVector(d, -d.y * 0.83).normalize();
      const z = d.clone().negate(), x = new Vector3().crossVectors(back, z).normalize(), y = new Vector3().crossVectors(z, x);
      mesh.quaternion.setFromRotationMatrix(m1.makeBasis(x, y, z));
      mesh.position.copy(d).multiplyScalar(0.06);
      bone.add(mesh);
    }
    this.gloved = true;
  }

  reset(position, yaw) {
    this.group.position.copy(position); this.group.rotation.set(0, yaw, 0);
    this.condition = 100; this.poise = 1; this.punch = null; this.aim.hand = null;
    this.machine.reset(); this.stamina.reset(); this.ragdoll.reset();
    this.sampler.play('Guard', { loop: true, fade: 0 });
    this.update(0.016);
  }

  get up() { return this.machine.upright; }
  get busy() { return this.machine.is('Punching', 'Staggering', 'LosingBalance') || !this.up; }

  play(name, state, opts = {}) {
    if (state && !this.machine.to(state)) return false;
    this.sampler.play(name, opts);
    if (!PUNCHES[name]) { this.punch = null; this.aim.hand = null; }
    return true;
  }

  throwPunch(name, targetWorld, speed = 1) {
    const spec = PUNCHES[name];
    if (this.busy && !(this.machine.is('Punching') && this.sampler.progress > 0.6)) return false;
    if (!this.machine.to('Punching')) return false;
    this.sampler.play(name, { speed: speed * this.stamina.speed });
    this.stamina.spend(spec.cost);
    this.punch = { name, ...spec, done: false };
    this.aim.hand = spec.hand; this.aim.target.copy(targetWorld);
    return true;
  }

  get punchActive() {
    if (!this.punch || this.punch.done) return false;
    const p = this.sampler.progress;
    return p >= this.punch.active[0] && p <= this.punch.active[1];
  }

  capsules() {
    const w = this.world, s = this.group.scale.x;
    const mix = (a, b, t) => new Vector3().lerpVectors(w[a], w[b], t);
    const cap = (part, zone, a, b, r) => ({ part, zone, a, b, r: r * s });
    const out = [
      cap('head', 'head', mix('neck', 'head', 0.42), mix('neck', 'head', 0.74), 0.095),
      cap('chest', 'torso', w.chest, w.neck, 0.13), cap('hips', 'torso', w.hips, w.chest, 0.125),
    ];
    for (const k of ['L', 'R']) out.push(
      cap('wa' + k, 'arm', w['wa' + k], w['fi' + k], this.gloved ? 0.085 : 0.05),
      cap('el' + k, 'arm', w['el' + k], w['wa' + k], 0.045), cap('sh' + k, 'arm', w['sh' + k], w['el' + k], 0.055),
      cap('kn' + k, 'leg', w['hip' + k], w['kn' + k], 0.075), cap('an' + k, 'leg', w['kn' + k], w['an' + k], 0.05));
    return out;
  }

  // A blow lands. `dir` is the world-space direction of travel.
  takeHit({ zone, part, impact, level, blocked }, dir) {
    if (level === 'touch' || this.machine.is('Recovering', 'GettingUp')) return { knockdown: false };
    const p = this.settings.values.physics;
    const local = v1.copy(dir).applyQuaternion(q1.copy(this.group.quaternion).invert()).normalize();
    this.ragdoll.impulse(part === 'hips' ? 'hips' : part, local, impact * 3.6 * p.responsiveness);
    if (!this.up) return { knockdown: false };
    if (blocked) {
      this.poise -= impact * 0.3; this.condition -= impact * 2;
      this.stamina.spend(3 + impact * 8);
      if (level !== 'light' && !this.busy) this.play('Block hit', 'Blocking', { speed: 1.3 });
      return { knockdown: false };
    }
    this.condition = Math.max(0, this.condition - impact * (zone === 'head' ? 17 : zone === 'torso' ? 11 : 6));
    this.poise -= impact * (zone === 'head' ? 0.7 : 0.5);
    if (zone === 'torso') this.stamina.spend(impact * 22);
    const hurt = level === 'heavy' || this.poise <= 0;
    const eligible = p.knockdowns && zone !== 'leg' && impact > 0.4 &&
      (this.condition < 30 || this.poise < -0.35 || (impact > 0.95 && this.condition < 75));
    if (this.condition <= 0 && p.knockdowns || eligible) { this.knockDown(local, impact); return { knockdown: true }; }
    if (hurt) {
      this.play(HIT_CLIP[zone] ?? 'Head hit', 'Staggering', { speed: 1.25, fade: 0.08 });
      this.poise = Math.max(this.poise, 0.25);
    } else if (level === 'medium' && !this.machine.is('Staggering')) {
      this.play(HIT_CLIP[zone] ?? 'Head hit', 'Staggering', { speed: 2.3, fade: 0.08 });
    }
    return { knockdown: false };
  }

  knockDown(localDir = new Vector3(0, 0, -1), impact = 0.7) {
    if (!this.machine.to('Falling')) return false;
    this.punch = null; this.aim.hand = null;
    this.ragdoll.goLimp();
    const push = v2.copy(localDir).setY(-0.1);
    this.ragdoll.impulse('chest', push, 1.4 + impact * 1.6);
    this.ragdoll.impulse('head', push, 1.2);
    this.emit('fall', this);
    return true;
  }

  // Stand up from wherever the body came to rest.
  getUp() {
    if (!this.machine.is('KnockedDown')) return false;
    this.machine.to('Recovering');
    const hips = this.group.localToWorld(v1.copy(this.ragdoll.point('hips')));
    const chest = this.group.localToWorld(v2.copy(this.ragdoll.point('chest')));
    const worldPoints = this.ragdoll.pos.map(p => this.group.localToWorld(p.clone()));
    const yaw = Math.atan2(hips.x - chest.x, hips.z - chest.z);   // the get-up clip starts on its back
    this.group.rotation.y = yaw;
    this.group.position.set(hips.x, this.group.position.y, hips.z);
    this.group.updateMatrixWorld(true);
    this.ragdoll.stiffen();
    this.ragdoll.pos.forEach((p, i) => this.group.worldToLocal(p.copy(worldPoints[i])));
    this.sampler.play('GetUp', { fade: 0 });
    this.condition = Math.max(this.condition, 28); this.poise = 0.7; this.blendIn = true;
    return true;
  }

  defeat() { if (this.up) this.knockDown(); this.stayDown = true; }

  update(dt) {
    const m = this.machine;
    m.update(dt);
    this.poise = Math.min(1, this.poise + dt * 0.16);
    if (this.up) this.stamina.update(dt, m.is('Punching') ? 0.3 : 1);
    this.sampler.update(dt);
    this.forwardKinematics();
    if (this.aim.hand) this.applyAim();
    this.makeTargets();
    const r = this.ragdoll;
    r.setTargets(this.targets);
    r.strength = this.settings.values.physics.strength * (m.is('Staggering') ? 0.45 : m.is('LosingBalance') ? 0.25 : this.stamina.exhausted ? 0.6 : 1);

    if (m.is('Recovering')) {
      const k = Math.exp(-dt * 7);
      r.off.forEach((o, i) => { o.multiplyScalar(k); r.pos[i].copy(r.target[i]).add(o); });
      if (m.time > 0.55) m.to('GettingUp');
    } else if (dt > 0) r.update(dt);

    if (m.is('Falling') && (m.time > 2 || (m.time > 0.7 && r.speed < 0.5))) m.to('KnockedDown');
    if (m.is('GettingUp') && this.sampler.done) { m.to('Ready'); this.play('Guard', 'Ready', { loop: true }); this.emit('up', this); }
    if (m.is('Punching') && this.sampler.done) { this.punch = null; this.aim.hand = null; this.play('Guard', 'Guarding', { loop: true }); }
    if (m.is('Staggering', 'Blocking') && this.sampler.done) this.play('Guard', 'Ready', { loop: true });
    if (m.is('Staggering') && r.imbalance > 0.2 && this.poise < 0.3) { m.to('LosingBalance'); this.play('StepB', null, { loop: true, speed: 1.4 }); }
    if (m.is('LosingBalance') && m.time > 0.6) {
      if (r.imbalance > 0.24 && this.poise < 0 && this.settings.values.physics.knockdowns) this.knockDown();
      else { m.to('Staggering'); this.play('Guard', 'Ready', { loop: true }); }
    }
    this.writeBones();
    this.group.updateMatrixWorld();
    for (let i = 0; i < PARTICLES.length; i++) this.world[PARTICLES[i]].copy(r.pos[i]).applyMatrix4(this.group.matrixWorld);
  }

  forwardKinematics() {
    const { parent, local } = this.asset;
    this.qa[0].identity(); this.pa[0].set(0, 0, 0);
    for (let i = 1; i < this.qa.length; i++) {
      const p = parent[i];
      this.qa[i].multiplyQuaternions(this.qa[p], this.sampler.rot[i]);
      this.pa[i].copy(i === 1 ? this.sampler.hips : local[i]).applyQuaternion(this.qa[p]).add(this.pa[p]);
    }
  }

  // Bend the punching arm toward the point chosen when the punch started.
  applyAim() {
    const prog = this.sampler.progress, [a, b] = this.punch?.active ?? [0.3, 0.5];
    const w = prog < a ? Math.max(0, (prog - a + 0.18) / 0.18) : prog < b ? 1 : Math.max(0, 1 - (prog - b) / 0.2);
    if (w <= 0) return;
    const side = this.aim.hand === 'L' ? 'Left' : 'Right';
    const sh = this.id[side + 'UpperArm'], wr = this.id[side + 'Hand'];
    const target = this.group.worldToLocal(v1.copy(this.aim.target));
    const from = v2.subVectors(this.pa[wr], this.pa[sh]).normalize();
    const to = v3.subVectors(target, this.pa[sh]).normalize();
    q1.setFromUnitVectors(from, to);
    const angle = 2 * Math.acos(Math.min(1, Math.abs(q1.w)));
    q2.identity().slerp(q1, w * Math.min(1, 0.6 / Math.max(angle, 1e-3)));   // never more than ~35°
    const root = this.pa[sh];
    for (let i = sh; i < this.qa.length; i++) {
      let p = i; while (p > sh) p = this.asset.parent[p];
      if (p !== sh) continue;
      this.qa[i].premultiply(q2);
      if (i !== sh) this.pa[i].sub(root).applyQuaternion(q2).add(root);
    }
  }

  makeTargets() {
    const t = this.targets, P = this.pa, Q = this.qa, id = this.id;
    t[0].copy(P[id.LowerTorso]); t[1].copy(P[id.UpperTorso]); t[2].copy(P[id.Neck]);
    t[3].set(0, 0.19, 0).applyQuaternion(Q[id.Head]).add(P[id.Head]);
    let k = 4;
    for (const [side, s] of [['Left', 'L'], ['Right', 'R']]) {
      t[k++].copy(P[id[side + 'UpperArm']]); t[k++].copy(P[id[side + 'LowerArm']]); t[k++].copy(P[id[side + 'Hand']]);
      t[k++].copy(this.handAxis[s]).multiplyScalar(0.1).applyQuaternion(Q[id[side + 'Hand']]).add(P[id[side + 'Hand']]);
    }
    for (const side of ['Left', 'Right']) {
      t[k++].copy(P[id[side + 'UpperLeg']]); t[k++].copy(P[id[side + 'LowerLeg']]); t[k++].copy(P[id[side + 'Foot']]);
      t[k++].set(0, -0.01, 0.09).applyQuaternion(Q[id[side + 'Toe']]).add(P[id[side + 'Toe']]);
    }
  }

  // Turn particle positions back into bone rotations, keeping the animation's twist.
  writeBones() {
    const { parent } = this.asset, { pos, target, index } = this.ragdoll, r = this.ragdoll, id = this.id;
    const at = (arr, n) => arr[r.index(n)];
    const aim = (i, a, b) => {
      v1.subVectors(at(target, b), at(target, a)).normalize(); v2.subVectors(at(pos, b), at(pos, a)).normalize();
      this.qs[i].setFromUnitVectors(v1, v2).multiply(this.qa[i]);
    };
    const frame = (i, a, b, l, rr) => {
      basis(m1, v1.subVectors(at(target, b), at(target, a)), v2.subVectors(at(target, l), at(target, rr)));
      basis(m2, v1.subVectors(at(pos, b), at(pos, a)), v2.subVectors(at(pos, l), at(pos, rr)));
      this.qs[i].setFromRotationMatrix(m2.multiply(m1.transpose())).multiply(this.qa[i]);
    };
    const map = this.boneMap ??= (() => {
      const o = {
        [id.LowerTorso]: i => frame(i, 'hips', 'chest', 'hipL', 'hipR'), [id.UpperTorso]: i => frame(i, 'chest', 'neck', 'shL', 'shR'),
        [id.Neck]: i => aim(i, 'neck', 'head'), [id.Head]: i => aim(i, 'neck', 'head'),
      };
      for (const [side, s] of [['Left', 'L'], ['Right', 'R']]) {
        o[id[side + 'UpperArm']] = i => aim(i, 'sh' + s, 'el' + s); o[id[side + 'LowerArm']] = i => aim(i, 'el' + s, 'wa' + s);
        o[id[side + 'Hand']] = i => aim(i, 'wa' + s, 'fi' + s); o[id[side + 'UpperLeg']] = i => aim(i, 'hip' + s, 'kn' + s);
        o[id[side + 'LowerLeg']] = i => aim(i, 'kn' + s, 'an' + s); o[id[side + 'Foot']] = i => aim(i, 'an' + s, 'to' + s);
      }
      return o;
    })();
    this.qs[0].identity();
    for (let i = 1; i < this.bones.length; i++) {
      const p = parent[i];
      if (map[i]) map[i](i);
      else this.qs[i].multiplyQuaternions(this.qs[p], q2.copy(this.qa[p]).invert().multiply(this.qa[i]));
      this.bones[i].quaternion.copy(q1.copy(this.qs[p]).invert()).multiply(this.qs[i]);
    }
    this.bones[id.LowerTorso].position.copy(at(pos, 'hips'));
  }
}
