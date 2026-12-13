// One of the player's hands: follows the real controller exactly (no canned motion on top),
// applies calibration offsets, switches between bare hand and glove, and tracks velocity.
import { Group, Vector3, Quaternion, Euler } from 'three';
import { createHand } from '../hands/HandModel.js';
import { createGlove } from '../hands/GloveModel.js';

const v = new Vector3(), shoulder = new Vector3(), q = new Quaternion(), roll = new Quaternion(), off = new Quaternion(), e = new Euler();

export class VRHandController {
  constructor(side, game) {
    this.side = side; this.game = game; this.m = side === 'left' ? -1 : 1;
    this.root = new Group(); game.scene.add(this.root);
    this.position = new Vector3(); this.prevPosition = new Vector3(); this.velocity = new Vector3(); this.local = new Vector3();
    this.history = []; this.gloved = false; this.tracked = false; this.curl = 0; this.model = null;
    this.rayOrigin = new Vector3(); this.rayDir = new Vector3(0, 0, -1); this.tip = new Vector3();
    this.cooldown = 0; this.touching = false; this.thrownArmed = true;
    this.build();
  }
  build() {
    if (this.model) { this.root.remove(this.model); this.model.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); }
    const p = this.game.settings.values.player;
    this.model = this.gloved
      ? createGlove(this.side, { style: p.gloveStyle, color: p.gloveColor, material: p.gloveMaterial, scale: p.gloveScale })
      : createHand(this.side, { skin: p.handStyle, wraps: p.wraps, scale: p.handScale });
    this.root.add(this.model);
  }
  setGloved(on) { if (on !== this.gloved) { this.gloved = on; this.build(); } }
  get radius() { const p = this.game.settings.values.player; return this.gloved ? 0.085 * p.gloveScale : 0.048 * p.handScale; }

  update(dt, { fighting }) {
    const { vr, player, settings } = this.game, cal = settings.values.calibration;
    const input = vr.hand(this.side);
    this.prevPosition.copy(this.position);
    this.cooldown = Math.max(0, this.cooldown - dt);
    let rot;
    if (vr.presenting && input) {
      input.grip.getWorldPosition(this.position);
      input.ray.getWorldQuaternion(q);
      input.ray.getWorldPosition(this.rayOrigin);
      this.rayDir.set(0, 0, -1).applyQuaternion(q);
      // palms inward when the controller is upright, then the user's wrist angle
      roll.setFromEuler(e.set(cal.handPitch * Math.PI / 180, 0, -this.m * Math.PI / 2 * 0.82, 'XYZ'));
      rot = off.copy(q).multiply(roll);
      this.position.add(v.set(cal.handX * this.m, cal.handY, -cal.handZ).applyQuaternion(player.yawQ));
      this.tracked = true;
    } else {
      // flat-screen preview: hands held in a guard, J / K punch
      const t = this.game.desktopPunch[this.side];
      const ext = t > 0 ? Math.sin(Math.min(1, 1 - t / 0.32) * Math.PI) : 0;
      this.position.set(this.m * (0.16 - 0.09 * ext), -0.3 + 0.1 * ext, -0.34 - 0.55 * ext).applyQuaternion(player.yawQ).add(player.head);
      roll.setFromEuler(e.set(0, 0, -this.m * 1.2));
      rot = off.copy(player.yawQ).multiply(roll);
      this.rayOrigin.copy(this.position); this.rayDir.set(0, 0, -1).applyQuaternion(player.yawQ);
      this.tracked = !vr.presenting;
    }
    // reach boost stretches the hand away from the shoulder
    if (cal.reach !== 1) {
      shoulder.set(this.m * 0.18, -0.22, 0).applyQuaternion(player.yawQ).add(player.head);
      this.position.sub(shoulder).multiplyScalar(cal.reach).add(shoulder);
    }
    this.root.position.copy(this.position); this.root.quaternion.copy(rot); this.root.visible = this.tracked;
    this.tip.set(0, 0, -0.085).applyQuaternion(rot).add(this.position);

    // velocity relative to the play space, so stick movement and turning are not punches
    this.local.copy(this.position); this.game.vr.rig.worldToLocal(this.local);
    this.history.push({ p: this.local.clone(), dt });
    if (this.history.length > 4) this.history.shift();
    const span = this.history.slice(1).reduce((a, h) => a + h.dt, 0);
    if (span > 0) this.velocity.subVectors(this.local, this.history[0].p).divideScalar(span).applyQuaternion(this.game.vr.rig.quaternion).clampLength(0, 12);

    if (!this.gloved) {
      const base = fighting ? 0.72 : 0.12;
      const squeeze = input?.squeeze ?? (fighting ? 1 : 0.2), trigger = input?.trigger ?? 0;
      const k = 1 - Math.exp(-dt * 22);
      const target = { index: Math.max(base, trigger, fighting ? squeeze : 0), grip: Math.max(base, squeeze), thumbCurl: Math.max(base * 0.9, input?.touch ? 0.8 : 0, squeeze * 0.9) };
      this.pose ??= { ...target };
      for (const key in target) this.pose[key] += (target[key] - this.pose[key]) * k;
      this.curl = this.pose.grip;
      this.model.userData.setPose(this.pose);
    } else this.curl = 1;
  }
}
