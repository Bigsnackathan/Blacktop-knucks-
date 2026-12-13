// Menu screens plus pointing (controller ray, mouse) and poking (fingertip) interaction.
import { Raycaster, Vector3, Line, BufferGeometry, LineBasicMaterial, Mesh, SphereGeometry, MeshBasicMaterial } from 'three';
import { Panel } from './Panel.js';
import { SCHEMA } from '../core/Settings.js';
import { PERSONALITIES } from '../combat/OpponentAI.js';

export const DRILLS = [['free', 'Free practice'], ['bag', 'Heavy bag'], ['speed', 'Speed bag'], ['dummy', 'Training dummy'],
  ['spar', 'AI sparring'], ['footwork', 'Footwork'], ['accuracy', 'Accuracy'], ['reaction', 'Reaction'], ['defense', 'Defence']];

export class UIManager {
  constructor(game) {
    this.game = game; this.panel = new Panel(); this.screen = null; this.stack = [];
    this.ray = new Raycaster(); this.opponent = 'Beginner'; this.tab = 'gameplay';
    this.lines = [0, 1].map(() => {
      const line = new Line(new BufferGeometry().setFromPoints([new Vector3(), new Vector3(0, 0, -1)]), new LineBasicMaterial({ color: '#f2c14e', transparent: true, opacity: 0.8, depthTest: false }));
      line.renderOrder = 21; line.visible = false; game.scene.add(line);
      const dot = new Mesh(new SphereGeometry(0.008, 8, 6), new MeshBasicMaterial({ color: '#fff', depthTest: false })); dot.renderOrder = 22; dot.visible = false; game.scene.add(dot);
      return { line, dot };
    });
    this.poked = [false, false];
    game.scene.add(this.panel.mesh);
    this.panel.hide();
  }

  open(screen, { push = true } = {}) {
    if (push && this.screen && this.screen !== screen) this.stack.push(this.screen);
    this.screen = screen;
    this.panel.show(() => this['screen_' + screen]());
  }
  back() { const prev = this.stack.pop(); if (prev) this.open(prev, { push: false }); else this.open('main', { push: false }); }
  close() { this.screen = null; this.stack = []; this.panel.hide(); }
  // Put the menu in front of the player's current view.
  place(head, forward) {
    const m = this.panel.mesh;
    m.position.set(head.x + forward.x * 1.35, Math.max(1.05, head.y - 0.12), head.z + forward.z * 1.35);
    m.lookAt(head.x, m.position.y, head.z);
  }

  // rows
  title(text) { return { type: 'title', text }; }
  text(text, color) { return { type: 'text', text, color }; }
  row(...items) { return { type: 'buttons', items }; }
  btn(label, action, extra = {}) { return { label, action: () => { this.game.audio.confirm(); action(); }, ...extra }; }
  setting(path) {
    const [g, k] = path.split('.'), s = this.game.settings;
    return { type: 'stepper', label: SCHEMA[g][k].label, value: () => s.label(path), step: d => { this.game.audio.click(); s.step(path, d); } };
  }
  backRow() { return this.row(this.btn('Back', () => this.back())); }

  screen_main() {
    return [this.title('BLACKTOP KNUCKLES'),
      this.row(this.btn('BARE KNUCKLE', () => this.setup('bare'), { primary: true })),
      this.row(this.btn('BOXING RING', () => this.setup('boxing'), { primary: true })),
      this.row(this.btn('TRAINING', () => this.open('training'), { primary: true })),
      this.row(this.btn('Customize', () => this.open('customize')), this.btn('Calibration', () => this.open('calibration'))),
      this.row(this.btn('Settings', () => this.open('settings'))),
      this.text('Point and pull the trigger, or poke a button.\nB or Y pauses a fight.')];
  }
  setup(mode) { this.mode = mode; this.open('match'); }
  screen_match() {
    const names = Object.keys(PERSONALITIES);
    return [this.title(this.mode === 'bare' ? 'BARE KNUCKLE' : 'BOXING RING'),
      { type: 'stepper', label: 'Opponent', value: () => this.opponent, step: d => { this.game.audio.click(); this.opponent = names[(names.indexOf(this.opponent) + d + names.length) % names.length]; } },
      this.setting('gameplay.difficulty'), this.setting('gameplay.rounds'), this.setting('gameplay.roundSeconds'), this.setting('gameplay.restSeconds'),
      this.row(this.btn('FIGHT', () => this.game.startMatch(this.mode, this.opponent), { primary: true })),
      this.backRow()];
  }
  screen_training() {
    const rows = [this.title('TRAINING')];
    for (let i = 0; i < DRILLS.length; i += 3) rows.push(this.row(...DRILLS.slice(i, i + 3).map(([id, label]) => this.btn(label, () => this.game.startTraining(id)))));
    rows.push(this.setting('gameplay.trainingIntensity'),
      { type: 'stepper', label: 'Sparring partner', value: () => this.opponent, step: d => { const n = Object.keys(PERSONALITIES); this.opponent = n[(n.indexOf(this.opponent) + d + n.length) % n.length]; } },
      this.setting('player.gloveStyle'), this.backRow());
    return rows;
  }
  screen_customize() {
    return [this.title('CUSTOMIZE'), ...Object.keys(SCHEMA.player).map(k => this.setting('player.' + k)), this.backRow()];
  }
  screen_settings() {
    const tabs = [['gameplay', 'Game'], ['ai', 'Opponent'], ['physics', 'Physics'], ['graphics', 'Graphics'], ['audio', 'Audio']];
    return [this.title('SETTINGS'),
      this.row(...tabs.slice(0, 3).map(([id, l]) => this.btn(l, () => { this.tab = id; }, { on: this.tab === id }))),
      this.row(...tabs.slice(3).map(([id, l]) => this.btn(l, () => { this.tab = id; }, { on: this.tab === id }))),
      ...Object.keys(SCHEMA[this.tab]).filter(k => !(this.tab === 'gameplay' && ['rounds', 'roundSeconds', 'restSeconds'].includes(k))).map(k => this.setting(`${this.tab}.${k}`)),
      ...(this.tab === 'graphics' ? [this.text('Resolution applies the next time you enter VR.')] : []),
      this.row(this.btn('Restore defaults', () => this.game.settings.reset(this.tab)), this.btn('Back', () => this.back()))];
  }
  screen_calibration() {
    const c = this.game.calibration;
    const eye = c.measuredEye ? `${Math.round(c.measuredEye * 100)} cm` : 'measuring…';
    return [this.title('CALIBRATION'),
      this.text(`Headset eye height: ${eye}    Your height: ${Math.round(c.playerHeight * 100)} cm\n${this.game.calibrationNote ?? 'Stand tall and look ahead. Your mirror is to the right.'}`),
      this.setting('calibration.heightMode'), this.setting('calibration.manualHeight'), this.setting('calibration.seated'),
      this.setting('calibration.floorOffset'), this.setting('calibration.armLength'), this.setting('calibration.reach'),
      this.setting('calibration.handX'), this.setting('calibration.handY'), this.setting('calibration.handZ'), this.setting('calibration.handPitch'),
      this.setting('calibration.stance'),
      this.row(this.btn('Recalibrate height', () => this.game.recalibrate()), this.btn('Set floor', () => this.game.beginFloor()), this.btn('Measure arms', () => this.game.beginArms())),
      this.row(this.btn('Punch test', () => this.game.punchTest()), this.btn('Reset all', () => { this.game.settings.reset('calibration'); this.game.recalibrate(); })),
      this.row(...[1, 2, 3].map(n => this.btn('Save ' + n, () => { this.game.settings.saveProfile(n); this.game.calibrationNote = `Saved profile ${n}.`; }))),
      this.row(...[1, 2, 3].map(n => this.btn('Load ' + n, () => { this.game.calibrationNote = this.game.settings.loadProfile(n) ? `Loaded profile ${n}.` : `Profile ${n} is empty.`; }))),
      this.backRow()];
  }
  screen_pause() {
    return [this.title('PAUSED'),
      this.row(this.btn('Resume', () => this.game.resume(), { primary: true })),
      this.row(this.btn('Restart', () => this.game.restart()), this.btn('Calibration', () => this.open('calibration'))),
      this.row(this.btn('Settings', () => this.open('settings')), this.btn('Customize', () => this.open('customize'))),
      this.row(this.btn('Main menu', () => this.game.toMenu()))];
  }
  screen_results() {
    const { match, opponentName } = this.game, r = match.result, p = match.stats.player, o = match.stats.opponent;
    const used = Math.round(this.game.player.stamina.used);
    const line = (label, a, b) => this.text(`${label.padEnd(10)}   ${a}   vs   ${b}`, '#e9e2d6');
    return [this.title(r.winner === 'player' ? 'YOU WIN' : r.winner === 'draw' ? 'DRAW' : 'YOU LOSE'),
      this.text(`${r.method} · round ${r.round} · ${Math.floor(r.duration / 60)}:${String(Math.floor(r.duration % 60)).padStart(2, '0')} · ${opponentName}`, '#f2c14e'),
      this.text('You vs opponent'),
      line('Accuracy', `${Math.round(match.accuracy('player') * 100)}% (${p.landed}/${p.thrown})`, `${Math.round(match.accuracy('opponent') * 100)}% (${o.landed}/${o.thrown})`),
      line('Blocks', p.blocks, o.blocks), line('Dodges', p.dodges, o.dodges), line('Knockdowns', p.knockdowns, o.knockdowns),
      line('Score', p.points || '—', o.points || '—'),
      this.text(`Stamina you spent: ${used}`, '#e9e2d6'),
      this.row(this.btn('Rematch', () => this.game.restart(), { primary: true }), this.btn('Main menu', () => this.game.toMenu()))];
  }

  // hands: [{ rayOrigin, rayDir, tip, select }]   tip = fingertip / glove front in world space
  update(hands) {
    this.lines.forEach(({ line, dot }) => { line.visible = false; dot.visible = false; });
    if (!this.panel.visible) return;
    const mesh = this.panel.mesh; mesh.updateMatrixWorld();
    let hovered = null;
    hands.forEach((h, i) => {
      if (!h) return;
      // poke: fingertip crossing the panel plane
      const local = mesh.worldToLocal(h.tip.clone());
      const depth = local.z, inside = Math.abs(local.x) < 0.5 && Math.abs(local.y) < 0.5;
      const zone = inside && Math.abs(depth) < 0.06 ? this.panel.zoneAt({ x: local.x + 0.5, y: local.y + 0.5 }) : null;
      if (zone && depth < 0.012 && !this.poked[i]) { this.poked[i] = true; h.buzz?.(0.4, 30); this.panel.press(zone); return; }
      if (!inside || depth > 0.05) this.poked[i] = false;
      // ray
      this.ray.set(h.rayOrigin, h.rayDir);
      const hit = this.ray.intersectObject(mesh, false)[0];
      if (!hit) return;
      const z = this.panel.zoneAt(hit.uv);
      const { line, dot } = this.lines[i];
      line.visible = dot.visible = true;
      line.position.copy(h.rayOrigin); line.lookAt(hit.point); line.rotateY(Math.PI); line.scale.set(1, 1, hit.distance);
      dot.position.copy(hit.point);
      if (z) { hovered = z; if (h.select) { h.buzz?.(0.4, 30); this.panel.press(z); } }
    });
    if (this.panel.visible && this.panel.setHover(hovered)) this.game.audio.click();
  }
}
