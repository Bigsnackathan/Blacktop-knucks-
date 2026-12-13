// The player's body in the world: calibrated head height, locomotion, snap turning.
import { Vector3, Quaternion, Euler } from 'three';
import { Stamina } from '../combat/StaminaManager.js';

const UP = new Vector3(0, 1, 0), v = new Vector3(), q = new Quaternion(), e = new Euler(0, 0, 0, 'YXZ');

export class VRPlayerController {
  constructor(camera, vr, settings, calibration) {
    Object.assign(this, { camera, vr, settings, calibration });
    this.rig = vr.rig; this.head = new Vector3(0, 1.6, 0); this.forward = new Vector3(0, 0, -1); this.yawQ = new Quaternion();
    this.turned = false; this.condition = 100; this.down = false;
    this.stamina = new Stamina({ drainScale: () => settings.values.gameplay.staminaDrain, recoveryScale: () => settings.values.gameplay.staminaRecovery });
  }
  reset() { this.condition = 100; this.down = false; this.stamina.reset(); }

  track() {
    this.camera.updateWorldMatrix(true, false);
    this.head.setFromMatrixPosition(this.camera.matrixWorld);
    this.camera.getWorldQuaternion(q); e.setFromQuaternion(q);
    this.yawQ.setFromAxisAngle(UP, e.y);
    this.forward.set(0, 0, -1).applyQuaternion(this.yawQ);
  }

  update(dt, { moving = true } = {}) {
    if (this.vr.presenting) {
      this.calibration.sample(this.camera.position.y);
      this.rig.position.y = this.calibration.verticalOffset;
    }
    this.track();
    if (!moving) return;
    const g = this.settings.values.gameplay;
    const move = this.vr.hand('left'), turn = this.vr.hand('right');
    if (move && !this.down && (Math.abs(move.x) > 0.15 || Math.abs(move.y) > 0.15)) {
      v.set(move.x, 0, move.y).applyQuaternion(this.yawQ).multiplyScalar(1.4 * g.movementSpeed * (this.stamina.exhausted ? 0.6 : 1) * dt);
      this.rig.position.add(v);
    }
    if (turn) {
      if (Math.abs(turn.x) < 0.3) this.turned = false;
      else if (!this.turned && Math.abs(turn.x) > 0.7 && g.turnAngle) { this.turned = true; this.rotate(-Math.sign(turn.x) * g.turnAngle * Math.PI / 180); }
    }
    this.track();
  }

  rotate(angle) {   // turn about the head, not the play-space origin
    this.track();
    const p = this.rig.position;
    v.set(p.x - this.head.x, 0, p.z - this.head.z).applyAxisAngle(UP, angle);
    p.x = this.head.x + v.x; p.z = this.head.z + v.z;
    this.rig.rotation.y += angle;
    this.rig.updateMatrixWorld(true);
    this.track();
  }

  // Stand the player at the world origin facing -Z.
  recenter(x = 0, z = 0) {
    this.track();
    e.setFromQuaternion(this.yawQ);
    this.rotate(-e.y);
    this.rig.position.x += x - this.head.x; this.rig.position.z += z - this.head.z;
    this.rig.updateMatrixWorld(true);
    this.track();
  }
  clampTo(radius) {
    const d = Math.hypot(this.head.x, this.head.z);
    if (d > radius) { const k = (d - radius) / d; this.rig.position.x -= this.head.x * k; this.rig.position.z -= this.head.z * k; this.rig.updateMatrixWorld(true); this.track(); }
  }
}
