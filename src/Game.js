// Orchestrates scenes, modes, the combat loop and the match lifecycle.
import { Scene, PerspectiveCamera, Vector3, Group, Mesh, CircleGeometry, CapsuleGeometry, SphereGeometry, MeshBasicMaterial, CanvasTexture, Matrix4 } from 'three';
import { Settings } from './core/Settings.js';
import { SaveManager } from './core/SaveManager.js';
import { AudioManager } from './core/AudioManager.js';
import { VRManager } from './vr/VRManager.js';
import { VRPlayerController } from './vr/VRPlayerController.js';
import { VRHandController } from './vr/VRHandController.js';
import { HeightCalibration, EYE_RATIO } from './calibration/HeightCalibration.js';
import { Fighter } from './character/Fighter.js';
import { loadFighterAsset } from './character/AnimationManager.js';
import { OpponentAI, resolveProfile, PERSONALITIES } from './combat/OpponentAI.js';
import { sweepFist, scoreImpact } from './combat/ImpactDetection.js';
import { MatchManager } from './combat/MatchManager.js';
import { createGlove } from './hands/GloveModel.js';
import { createHand } from './hands/HandModel.js';
import { buildEnvironment } from './environment/Environments.js';
import { TrainingManager } from './training/TrainingManager.js';
import { UIManager } from './ui/UIManager.js';
import { HUD } from './ui/HUD.js';

const v = new Vector3();
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const OUTFITS = {
  'Beginner': { shorts: '#1d4fa0', hair: '#4a3122' }, 'Defensive boxer': { shorts: '#146b42', hair: '#141210', skin: '#8d5a3c' },
  'Aggressive boxer': { shorts: '#a5141b', hair: '#1a1410' }, 'Counterpuncher': { shorts: '#17171a', band: '#b88a1e', hair: '#6e4a28', skin: '#e0ac88' },
  'Technical boxer': { shorts: '#e8e6e0', band: '#1646a8', hair: '#2a1c14', skin: '#a9704c' }, 'Experienced': { shorts: '#5b1d6e', hair: '#8a8680', skin: '#5a3626' },
};

function shadow() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,.6)'); grad.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  const m = new Mesh(new CircleGeometry(0.45, 20), new MeshBasicMaterial({ map: new CanvasTexture(c), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.012; return m;
}

export class Game {
  constructor(container, { storage, random = Math.random } = {}) {
    this.random = random;
    this.settings = new Settings(new SaveManager(storage));
    this.audio = new AudioManager(this.settings);
    this.calibration = new HeightCalibration(this.settings);
    this.vr = new VRManager(this.settings, container);
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(72, container.clientWidth / container.clientHeight, 0.05, 40);
    this.camera.position.set(0, 1.63, 0);
    this.vr.rig.add(this.camera); this.scene.add(this.vr.rig);
    this.player = new VRPlayerController(this.camera, this.vr, this.settings, this.calibration);
    this.desktopPunch = { left: 0, right: 0 };
    this.mode = 'menu'; this.paused = false; this.match = null;
    addEventListener('resize', () => {
      if (this.vr.presenting) return;
      this.camera.aspect = container.clientWidth / container.clientHeight; this.camera.updateProjectionMatrix();
      this.vr.renderer.setSize(container.clientWidth, container.clientHeight);
    });
  }

  async load(url = 'assets/fighter.glb') {
    const asset = this.asset = await loadFighterAsset(url);
    this.hands = ['left', 'right'].map(side => new VRHandController(side, this));
    this.training = new TrainingManager(this);
    this.hud = new HUD(this.scene, this.camera);
    this.hud.attachWrist(this.hands[0]);
    this.ui = new UIManager(this);

    const emit = (what, f) => this.fighterEvent(what, f);
    this.opponent = new Fighter(asset, { settings: this.settings, emit });
    this.baseColors = this.opponent.mesh.geometry.getAttribute('color').clone();
    this.ai = new OpponentAI(this.opponent, this.random);
    this.referee = new Fighter(asset, { settings: this.settings, outfit: { shirt: '#e9e7e0', trousers: '#141418', shorts: '#141418', band: '#050505', hair: '#1a1410' } });
    this.scene.add(this.opponent.group, this.referee.group);
    this.shadows = [shadow(), shadow()]; this.scene.add(...this.shadows);
    this.buildMirror();

    this.settings.onChange(path => this.settingChanged(path));
    this.setEnvironment('gym');
    this.toMenu();
    this.clock = performance.now();
    this.vr.renderer.setAnimationLoop(() => this.frame());
  }

  settingChanged(path) {
    const [group] = path.split('.');
    if (group === 'audio') this.audio.apply();
    if (group === 'player') { this.hands.forEach(h => h.build()); if (this.opponent.gloved) this.glove(this.opponent, this.opponentGloves ?? 'Blue'); }
    if (group === 'graphics') { this.vr.applyQuality(); if (path !== 'graphics.quality' && path !== 'graphics.refresh') this.setEnvironment(this.environmentName, true); }
    if (group === 'ai' || path === 'gameplay.difficulty') { if (this.opponentName) this.ai.profile = resolveProfile(this.opponentName, this.settings); }
  }

  setEnvironment(name, force) {
    if (name === this.environmentName && !force) return;
    if (this.environment) {
      this.scene.remove(this.environment);
      this.environment.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); });
    }
    this.environmentName = name;
    this.environment = buildEnvironment(name, this.settings.values.graphics);
    this.scene.add(this.environment);
    this.scene.background = this.environment.userData.background; this.scene.fog = this.environment.userData.fog;
  }

  glove(fighter, color) {
    fighter.gloveMeshes?.forEach(m => { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); });
    const p = this.settings.values.player;
    fighter.gloveMeshes = ['left', 'right'].map(side => createGlove(side, { style: p.gloveStyle, color, material: p.gloveMaterial, scale: 1.02 }));
    fighter.attachGloves(...fighter.gloveMeshes);
  }
  ungloveOpponent() {
    this.opponent.gloveMeshes?.forEach(m => { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); });
    this.opponent.gloveMeshes = null; this.opponent.gloved = false;
  }

  prepareOpponent(name, { gloved, position, profile }) {
    const o = this.opponent;
    this.opponentName = name;
    o.mesh.geometry.setAttribute('color', this.baseColors.clone());
    o.dress(OUTFITS[name]);
    if (gloved) { this.opponentGloves = this.settings.values.player.gloveColor === 'Blue' ? 'Red' : 'Blue'; this.glove(o, this.opponentGloves); }
    else this.ungloveOpponent();
    o.group.scale.setScalar(clamp(this.calibration.playerHeight / 1.74, 0.88, 1.12));
    o.stayDown = false; o.reset(position, 0); o.group.visible = true;
    this.ai.configure(profile ?? resolveProfile(name, this.settings));
    this.lastPunch = null;
  }

  // ---------- modes ----------
  clear() {
    this.training.stop(); this.match = null; this.paused = false; this.player.reset();
    this.opponent.group.visible = false; this.referee.group.visible = false;
    this.hud.dim = 0; this.hud.flashLevel = 0; this.hud.bannerTime = 0;
    this.hands.forEach(h => h.setGloved(false));
    this.countFlags = {};
  }
  toMenu() {
    this.clear(); this.mode = 'menu'; this.setEnvironment('gym'); this.audio.setAmbience(0.02);
    this.player.recenter(); this.ui.close(); this.ui.open('main'); this.placeMenu();
    // the fighter shadow-boxes behind the menu
    this.prepareOpponent('Aggressive boxer', { gloved: true, position: new Vector3(1.5, 0, -2.6) });
    this.opponent.group.rotation.y = -0.45;
  }
  placeMenu() { this.player.track(); this.ui.place(this.player.head, this.player.forward); }

  startMatch(kind, opponentName) {
    this.clear(); this.last = { mode: 'match', kind, opponentName };
    this.mode = 'match'; this.kind = kind; this.ui.close();
    const g = this.settings.values.gameplay, boxing = kind === 'boxing';
    this.setEnvironment(boxing ? 'ring' : 'underground'); this.audio.setAmbience(boxing ? 0.09 : 0.12);
    this.player.recenter(0, 0.6);
    this.hands.forEach(h => h.setGloved(boxing));
    this.prepareOpponent(opponentName, { gloved: boxing, position: new Vector3(0, 0, -0.9) });
    if (boxing) { this.referee.reset(new Vector3(2.1, 0, -0.5), -1.3); this.referee.sampler.play('Idle', { loop: true }); this.referee.group.visible = true; }
    this.match = new MatchManager({ rounds: g.rounds, roundSeconds: g.roundSeconds, restSeconds: g.restSeconds, threeKnockdownRule: boxing }, (e, a) => this.matchEvent(e, a));
    this.hud.announce(`ROUND 1`, 2.4);
  }

  startTraining(drill) {
    this.clear(); this.last = { mode: 'training', drill };
    this.mode = 'training'; this.drill = drill; this.ui.close();
    this.setEnvironment('gym'); this.audio.setAmbience(0.025);
    this.player.recenter(0, 0);
    this.training.start(drill);
    const gloves = drill !== 'footwork';
    this.hands.forEach(h => h.setGloved(gloves));
    const intensity = this.settings.values.gameplay.trainingIntensity;
    if (drill === 'dummy' || drill === 'spar') {
      this.prepareOpponent(this.ui.opponent, { gloved: drill === 'spar', position: new Vector3(0, 0, -1.1) });
      this.ai.intensity = 0.35 + intensity * 0.9;
      if (drill === 'spar') this.ai.profile = { ...this.ai.profile, damage: 0.25 + intensity * 0.5 };
    }
    this.hud.announce(this.training.hud[0], 1.6);
  }

  restart() {
    const l = this.last; if (!l) return this.toMenu();
    if (l.mode === 'match') this.startMatch(l.kind, l.opponentName); else this.startTraining(l.drill);
  }
  pause() { if (this.mode === 'menu' || this.paused || this.match?.phase === 'over') return; this.paused = true; this.ui.stack = []; this.ui.screen = null; this.ui.open('pause'); this.placeMenu(); }
  resume() { this.paused = false; this.ui.close(); }

  // ---------- calibration helpers ----------
  recalibrate() { this.calibration.recalibrate(); this.calibrationNote = 'Stand tall and look ahead…'; this.calibrationRefresh = 1.2; }
  beginFloor() { this.floorWait = 4; this.calibrationNote = 'Rest your right controller on the real floor. 4…'; }
  beginArms() { this.armWait = 4; this.calibrationNote = 'Stretch both arms straight out to the sides. 4…'; }
  punchTest() { this.training.stop(); this.training.punchTest(); this.hands.forEach(h => h.setGloved(true)); this.calibrationNote = 'Punch the green ring at full reach.'; }
  calibrationTick(dt) {
    const step = (key, text, done) => {
      if (!this[key]) return;
      const before = Math.ceil(this[key]); this[key] = Math.max(0, this[key] - dt);
      if (this[key] === 0) { done(); this.ui.panel.refresh(); }
      else if (Math.ceil(this[key]) !== before) { this.calibrationNote = `${text} ${Math.ceil(this[key])}…`; this.ui.panel.refresh(); this.audio.click(); }
    };
    step('floorWait', 'Rest your right controller on the real floor.', () => {
      const h = this.vr.hand('right');
      if (!h) { this.calibrationNote = 'No right controller found.'; return; }
      this.calibration.floorFromController(h.grip.position.y); this.calibrationNote = 'Floor set.'; this.audio.confirm();
    });
    step('armWait', 'Stretch both arms straight out to the sides.', () => {
      const [l, r] = [this.vr.hand('left'), this.vr.hand('right')];
      const ok = l && r && this.calibration.armFromSpan(l.grip.position.distanceTo(r.grip.position));
      this.calibrationNote = ok ? 'Arm length measured.' : 'That did not look like a T-pose. Try again.'; this.audio.confirm();
    });
    if (this.calibrationRefresh && (this.calibrationRefresh -= dt) <= 0) { this.calibrationRefresh = this.calibration.measuredEye ? 0 : 0.5; this.calibrationNote = null; this.ui.panel.refresh(); }
  }

  // A mirrored stand-in for your body, shown beside the calibration menu.
  buildMirror() {
    const mat = new MeshBasicMaterial({ color: '#6fd8ff', wireframe: true, transparent: true, opacity: 0.5 });
    this.mirror = new Group();
    const head = new Mesh(new SphereGeometry(0.11, 12, 8), mat), torso = new Mesh(new CapsuleGeometry(0.16, 0.36, 3, 10), mat), legs = new Mesh(new CapsuleGeometry(0.1, 0.66, 2, 8), mat);
    const hands = ['left', 'right'].map(s => createHand(s, { skin: 'Tan', wraps: 'None' }));
    this.mirror.add(head, torso, legs, ...hands); this.mirror.userData = { head, torso, legs, hands };
    this.mirror.visible = false; this.scene.add(this.mirror);
  }
  updateMirror() {
    const show = this.ui.screen === 'calibration';
    this.mirror.visible = show;
    if (!show) return;
    const { head, torso, legs, hands } = this.mirror.userData, p = this.player.head, f = this.player.forward;
    const right = v.set(-f.z, 0, f.x);
    const origin = new Vector3(p.x + f.x * 1.7 + right.x * 1.1, 0, p.z + f.z * 1.7 + right.z * 1.1);
    const normal = new Vector3(p.x - origin.x, 0, p.z - origin.z).normalize();
    const reflect = w => { const d = new Vector3(w.x - p.x, 0, w.z - p.z); d.addScaledVector(normal, -2 * d.dot(normal)); return new Vector3(origin.x + d.x, w.y, origin.z + d.z); };
    head.position.copy(reflect(p)); torso.position.copy(head.position).y -= 0.42;
    const hip = torso.position.y - 0.3; legs.position.copy(head.position).y = Math.max(0.3, hip / 2); legs.scale.y = Math.max(0.3, hip / 0.86);
    this.hands.forEach((h, i) => { hands[i].position.copy(reflect(h.position)); hands[i].lookAt(head.position.x + normal.x, hands[i].position.y, head.position.z + normal.z); hands[i].visible = h.tracked; });
  }

  // ---------- events ----------
  fighterEvent(what, f) {
    if (f !== this.opponent) return;
    if (what === 'fall') {
      this.audio.fall(); this.audio.cheer(1);
      if (this.match?.fighting) {
        if (f.condition <= 0 && this.match.stats.player.knockdowns >= 1) f.stayDown = true;
        this.match.knockdown('opponent');
      }
      this.ai.downFor = 0;
    }
    if (what === 'up') this.match?.recovered();
  }
  matchEvent(e, a) {
    const hud = this.hud, audio = this.audio;
    if (e === 'bell') { audio.bell(a === 'start' ? 1 : 3); if (a === 'start') hud.announce('FIGHT!', 1, '#ff5a3c'); }
    if (e === 'knockdown') { hud.announce('KNOCKDOWN', 1, '#ff5a3c'); if (a === 'player') { this.player.down = true; this.raised = 0; } }
    if (e === 'count') {
      audio.countTick(a);
      hud.announce(this.match.down === 'player' ? `${a}  —  RAISE BOTH HANDS` : `${a}`, 1.05);
      if (this.kind === 'boxing') this.referee.sampler.play('Jab', { speed: 1.2 });
    }
    if (e === 'resume') { hud.announce('BOX!', 0.9); if (this.kind === 'boxing') this.referee.sampler.play('Idle', { loop: true }); }
    if (e === 'rest') {
      hud.announce('END OF ROUND', 2);
      this.opponent.condition = Math.min(100, this.opponent.condition + 18); this.opponent.stamina.rest(); this.opponent.poise = 1;
      this.player.condition = Math.min(100, this.player.condition + 18); this.player.stamina.rest();
      if (this.opponent.up) { this.opponent.group.position.set(0, 0, -1.8); this.opponent.play('Tired', 'Exhausted', { loop: true }); }
    }
    if (e === 'round') { hud.announce(`ROUND ${a}`, 2.4); this.opponent.group.position.set(0, 0, -0.9); this.opponent.machine.to('Ready'); this.player.recenter(0, 0.6); }
    if (e === 'over') {
      audio.bell(3); audio.cheer(1);
      if (a.method !== 'Decision' && a.winner === 'player') this.opponent.stayDown = true;
      hud.announce(a.method === 'Decision' ? 'DECISION' : a.method === 'TKO' ? 'TECHNICAL KNOCKOUT' : 'KNOCKOUT', 2.4, '#ff5a3c');
      this.resultsIn = 2.6;
    }
  }

  hurtFlash(amount) { this.hud.hurt(amount * this.settings.values.gameplay.impactFlash); }
  // feedback for anything the player's fist connects with
  landed(hand, point, score, opts = {}) {
    this.vr.buzz(hand.side, 0.25 + score.impact, 35 + score.impact * 90);
    this.audio.impact(score.impact, { gloved: hand.gloved, ...opts });
    if (this.settings.values.graphics.effects) this.hud.burst(point, score.impact);
  }

  // ---------- combat ----------
  playerPunches(dt) {
    const o = this.opponent, stats = this.match?.stats.player;
    const capsules = o.group.visible ? o.capsules() : [];
    for (const hand of this.hands) {
      if (!hand.tracked) continue;
      const speed = hand.velocity.length();
      // a "thrown" punch: fast and moving away from your own face
      v.subVectors(hand.position, this.player.head);
      if (hand.thrownArmed && speed > 2.1 && v.dot(hand.velocity) > 0) {
        hand.thrownArmed = false; if (stats && this.match.fighting) stats.thrown++;
        this.player.stamina.spend(3 + Math.min(6, speed)); this.audio.whoosh(speed);
      } else if (speed < 0.9) hand.thrownArmed = true;

      if (!capsules.length) continue;
      const hit = sweepFist(hand.prevPosition, hand.position, hand.radius, capsules);
      if (!hit) { hand.touching = false; continue; }
      if (hand.touching || hand.cooldown > 0) continue;
      const guardOpen = o.machine.is('Punching') ? 1.25 : o.stamina.exhausted ? 1.2 : 1;
      const power = this.player.stamina.power * (hand.gloved ? 1 : 0.6 + 0.4 * hand.curl);
      const score = scoreImpact({ velocity: hand.velocity, normal: hit.normal, zone: hit.zone, power, gloved: hand.gloved, guardOpen });
      const dir = hand.velocity.clone().normalize();
      if (score.level === 'touch') {   // slow contact still pushes him around
        o.ragdoll.impulse(hit.part, dir.applyQuaternion(o.group.quaternion.clone().invert()), Math.min(0.25, speed * 0.2) * dt * 20);
        continue;
      }
      hand.touching = true; hand.cooldown = 0.2;
      const fighting = !this.match || this.match.fighting;
      if (this.mode === 'menu' || !fighting) { this.landed(hand, hit.point, score, { blocked: score.blocked }); o.ragdoll.impulse(hit.part, dir.applyQuaternion(o.group.quaternion.clone().invert()), score.impact * 2); continue; }
      if (this.mode === 'training') { o.condition = Math.max(o.condition, this.drill === 'dummy' ? 25 : 45); }
      o.takeHit({ zone: hit.zone, part: hit.part, impact: score.impact, level: score.level, blocked: score.blocked }, dir);
      this.landed(hand, hit.point, score, { blocked: score.blocked });
      if (score.blocked) { if (this.match) this.match.stats.opponent.blocks++; this.ai.noteDefended(); }
      else { this.ai.noteHurt(score.impact); this.audio.cheer(score.impact * 0.5); this.match?.recordHit('player', score.impact); }
    }
  }

  opponentPunches() {
    const o = this.opponent, punch = o.punch;
    if (punch && punch !== this.lastPunch) {
      this.lastPunch = punch; if (this.match) this.match.stats.opponent.thrown++;
      punch.from = this.player.head.clone(); this.audio.whoosh(2);
      this.prevOppFist = o.world['fi' + punch.hand].clone();
    }
    if (!punch) return;
    const fist = o.world['fi' + punch.hand];
    if (o.punchActive && !this.player.down) {
      const head = this.player.head, f = this.player.forward;
      const chestA = new Vector3(head.x - f.x * 0.06, head.y - 0.25, head.z - f.z * 0.06), chestB = chestA.clone(); chestB.y = head.y - 0.65;
      const body = [{ part: 'head', zone: 'head', a: head, b: head, r: 0.11 }, { part: 'chest', zone: 'torso', a: chestA, b: chestB, r: 0.14 }];
      const guards = this.hands.filter(h => h.tracked).map(h => ({ part: h.side, zone: 'arm', a: h.position, b: h.position, r: h.radius + 0.035 }));
      const radius = o.gloved ? 0.085 : 0.055;
      const guard = sweepFist(this.prevOppFist, fist, radius, guards);
      const hit = guard ?? sweepFist(this.prevOppFist, fist, radius, body);
      if (hit) this.playerStruck(punch, hit);
    } else if (!punch.done && o.sampler.progress > punch.active[1]) {
      punch.done = true;
      if (punch.from.distanceTo(this.player.head) > 0.12 && this.match) this.match.stats.player.dodges++;
    }
    this.prevOppFist.copy(fist);
  }

  playerStruck(punch, hit) {
    punch.done = true;
    const o = this.opponent, fighting = !this.match || this.match.fighting;
    if (!fighting) return;
    const impact = 0.55 * punch.power * o.stamina.power * this.ai.profile.damage * (0.75 + this.random() * 0.5);
    const p = this.player;
    if (hit.zone === 'arm') {
      const side = hit.part;
      this.vr.buzz(side, 0.4 + impact, 90); this.audio.impact(impact, { blocked: true, gloved: o.gloved });
      p.stamina.spend(3 + impact * 9); p.condition = Math.max(1, p.condition - impact * 2);
      if (this.match) this.match.stats.player.blocks++;
      return;
    }
    this.ai.noteLanded(); this.match?.recordHit('opponent', impact);
    p.condition = Math.max(0, p.condition - impact * (hit.zone === 'head' ? 16 : 10));
    if (hit.zone === 'torso') p.stamina.spend(impact * 20);
    this.hurtFlash(0.25 + impact * 0.6); this.audio.impact(impact, { gloved: o.gloved }); this.audio.cheer(impact * 0.5);
    this.vr.buzz('left', impact, 120); this.vr.buzz('right', impact, 120);
    if (this.mode === 'training') { p.condition = Math.max(40, p.condition); return; }
    if (this.settings.values.physics.knockdowns && (p.condition <= 0 || (hit.zone === 'head' && impact > 0.55 && p.condition < 30))) {
      this.audio.fall(); this.match.knockdown('player');
    }
  }

  playerDownTick(dt) {
    const p = this.player;
    this.hud.dim += ((p.down ? 0.66 : 0) - this.hud.dim) * Math.min(1, dt * 5);
    if (!p.down || !this.match) return;
    const up = this.hands.every(h => h.tracked && h.position.y > p.head.y - 0.02);
    this.raised = up ? this.raised + dt : 0;
    const auto = !this.vr.presenting && this.match.count >= 4;
    if (this.match.phase === 'count' && this.match.count >= 2 && (this.raised > 0.35 || auto)) {
      p.down = false; p.condition = 42; p.stamina.value = Math.max(p.stamina.value, 40); this.match.recovered();
    }
  }

  refereeTick(dt) {
    const r = this.referee;
    if (!r.group.visible) return;
    const counting = this.match?.phase === 'count';
    const goal = counting && this.match.down === 'opponent'
      ? this.opponent.world.hips.clone().add(new Vector3(0.95, 0, 0.1)).setY(0) : new Vector3(2.1, 0, -0.5);
    v.subVectors(goal, r.group.position).setY(0);
    const d = v.length();
    if (d > 0.08) r.group.position.addScaledVector(v.normalize(), Math.min(d, dt * 1.4));
    const look = counting ? (this.match.down === 'opponent' ? this.opponent.world.hips : this.player.head) : this.opponent.world.hips;
    r.group.rotation.y = Math.atan2(look.x - r.group.position.x, look.z - r.group.position.z);
    r.update(dt);
  }

  // ---------- frame ----------
  frame() {
    const now = performance.now(), dt = Math.min(1 / 30, Math.max(0.001, (now - this.clock) / 1000));
    this.clock = now;
    this.step(dt);
    this.vr.renderer.render(this.scene, this.camera);
  }

  step(dt) {
    this.vr.poll();
    for (const k in this.desktopPunch) this.desktopPunch[k] = Math.max(0, this.desktopPunch[k] - dt);
    const active = !this.paused && this.mode !== 'menu';
    const pressedPause = this.vr.hands.some(h => h.pressed.b || h.pressed.menu);
    if (pressedPause && this.mode !== 'menu') this.paused ? this.resume() : this.pause();
    this.player.update(dt, { moving: active });
    if (this.firstPose === undefined && this.vr.presenting && this.camera.position.y > 0.3) { this.firstPose = true; this.player.recenter(this.player.head.x * 0, this.mode === 'match' ? 0.6 : 0); this.placeMenu(); }
    const fighting = active && (this.mode === 'training' || this.match.fighting);
    this.hands.forEach(h => h.update(dt, { fighting: fighting && !this.player.down }));
    this.ui.update(this.hands.map(h => {
      const input = this.vr.hand(h.side);
      return input && h.tracked !== false ? { rayOrigin: h.rayOrigin, rayDir: h.rayDir, tip: h.tip, select: input.pressed.select, buzz: (s, ms) => this.vr.buzz(h.side, s, ms) } : null;
    }));
    this.calibrationTick(dt);
    this.updateMirror();

    if (!this.paused) {
      this.player.stamina.update(dt, this.match?.phase === 'rest' ? 2 : 1);
      if (this.mode === 'training') this.player.condition = Math.min(100, this.player.condition + dt * 6);
      const match = this.match;
      match?.update(dt);
      if (this.opponent.group.visible) {
        const drivesAI = (this.mode === 'match' && match.phase !== 'intro' && match.phase !== 'rest') || this.drill === 'spar' && this.mode === 'training';
        if (drivesAI) {
          const allowed = this.mode === 'training' || (match.phase === 'fight');
          this.ai.update(dt, { head: this.player.head, fists: this.hands.filter(h => h.tracked) }, { fighting: allowed });
        } else if (this.mode === 'training' && this.opponent.machine.is('KnockedDown') && this.opponent.machine.time > 2.5) this.opponent.getUp();
        this.opponent.update(dt);
        this.playerPunches(dt);
        if (drivesAI) this.opponentPunches();
      } else if (active) this.playerPunches(dt);
      this.training.update(dt, this.hands);
      this.refereeTick(dt);
      this.playerDownTick(dt);
      if (active) this.player.clampTo(this.environmentName === 'ring' ? 2.6 : 4.5);
      if (this.resultsIn && (this.resultsIn -= dt) <= 0) { this.resultsIn = 0; if (this.match?.phase === 'over') { this.ui.stack = []; this.ui.screen = null; this.ui.open('results'); this.placeMenu(); this.hands.forEach(h => h.setGloved(false)); } }
    }
    this.environment.userData.update(dt, this.audio.excitement);
    this.shadows.forEach((s, i) => {
      const f = [this.opponent, this.referee][i];
      s.visible = f.group.visible && this.settings.values.graphics.shadows;
      s.position.x = f.world.hips.x; s.position.z = f.world.hips.z;
    });
    this.audio.update(dt);
    this.hud.update(dt, {
      head: this.player.head, forward: this.player.forward,
      scoreboard: this.scoreboard(),
      gauges: this.mode !== 'menu' && !this.ui.panel.visible ? { health: this.player.condition / 100, stamina: this.player.stamina.ratio } : null,
    });
  }

  scoreboard() {
    if (this.mode === 'training') return { lines: this.training.hud };
    const m = this.match;
    if (!m) return null;
    const t = Math.max(0, Math.ceil(m.time));
    return {
      clock: m.phase === 'count' ? String(m.count) : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`,
      round: m.phase === 'rest' ? 'REST' : `ROUND ${m.round} / ${m.config.rounds}`,
      name: this.opponentName,
      p: Math.round(this.player.condition) / 100, o: Math.round(this.opponent.condition) / 100,
      ps: Math.round(this.player.stamina.ratio * 50) / 50, os: Math.round(this.opponent.stamina.ratio * 50) / 50,
      note: `Landed ${m.stats.player.landed} · Blocks ${m.stats.player.blocks} · Knockdowns ${m.stats.player.knockdowns}`,
    };
  }
}
