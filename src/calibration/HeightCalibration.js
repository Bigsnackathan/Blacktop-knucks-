// Pure calibration maths. All heights in metres in the headset's local-floor space.
// A headset reports EYE height, which is roughly 93.5% of standing height.
export const EYE_RATIO = 0.935;
const SHOULDER_HALF = 0.19;

export class HeightCalibration {
  constructor(settings) { this.settings = settings; this.samples = []; this.measuredEye = null; }
  // Feed the head height each frame. Uses a high percentile so that crouching,
  // ducking or looking down while calibrating does not shrink the player.
  sample(y) {
    if (!(y > 0.3 && y < 2.4)) return;
    this.samples.push(y);
    if (this.samples.length > 600) this.samples.shift();
    if (this.samples.length >= 45) {
      const s = [...this.samples].sort((a, b) => a - b);
      this.measuredEye = s[Math.floor(s.length * 0.9)];
    }
  }
  recalibrate() { this.samples = []; this.measuredEye = null; }
  get playerHeight() {
    const c = this.settings.values.calibration;
    if (c.heightMode === 'Manual' || c.seated || this.measuredEye === null) return c.manualHeight;
    return (this.measuredEye - c.floorOffset) / EYE_RATIO;
  }
  // Vertical shift applied to the whole play space so the virtual eye is where it should be.
  get verticalOffset() {
    const c = this.settings.values.calibration;
    if (this.measuredEye === null) return -c.floorOffset;
    if (c.seated || c.heightMode === 'Manual') return c.manualHeight * EYE_RATIO - this.measuredEye;
    return -c.floorOffset;
  }
  // Floor recalibration: the player rests a controller on the real floor.
  floorFromController(y) { this.settings.set('calibration.floorOffset', y - 0.03); }
  // Arm length from a T-pose: distance between controllers, minus shoulder width, halved.
  armFromSpan(span) {
    const arm = (span - SHOULDER_HALF * 2) / 2 + 0.07;
    if (arm < 0.4 || arm > 0.9) return false;
    this.settings.set('calibration.armLength', Math.round(arm * 100) / 100);
    return true;
  }
}
