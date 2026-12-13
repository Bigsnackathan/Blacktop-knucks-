// Abstract gameplay stamina: not a medical model.
export class Stamina {
  constructor({ max = 100, recovery = 16, drainScale = () => 1, recoveryScale = () => 1 } = {}) {
    Object.assign(this, { max, recovery, drainScale, recoveryScale });
    this.reset();
  }
  reset() { this.value = this.max; this.fatigue = 0; this.delay = 0; this.used = 0; this.exhausted = false; }
  spend(amount) {
    const cost = amount * this.drainScale();
    this.used += Math.min(cost, this.value);
    this.value = Math.max(0, this.value - cost);
    this.fatigue = Math.min(0.4, this.fatigue + cost * 0.0007);   // long fights lower the ceiling
    this.delay = 0.7;
    if (this.value <= 0) this.exhausted = true;
  }
  update(dt, resting = 1) {
    this.delay = Math.max(0, this.delay - dt);
    if (this.delay === 0) {
      this.value = Math.min(this.ceiling, this.value + this.recovery * this.recoveryScale() * resting * dt);
    }
    if (this.exhausted && this.value > this.max * 0.25) this.exhausted = false;
  }
  rest() { this.fatigue *= 0.5; this.value = this.ceiling; this.exhausted = false; }
  get ceiling() { return this.max * (1 - this.fatigue); }
  get ratio() { return this.value / this.max; }
  get power() { return 0.4 + 0.6 * Math.min(1, this.ratio * 1.4); }   // punch strength multiplier
  get speed() { return this.exhausted ? 0.6 : 0.8 + 0.2 * Math.min(1, this.ratio * 2); }
}
