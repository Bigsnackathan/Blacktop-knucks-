// WebXR session, renderer settings and controller input.
import { WebGLRenderer, Group, Vector3, SRGBColorSpace } from 'three';

const QUALITY = { Performance: { scale: 0.85, foveation: 1 }, Balanced: { scale: 1, foveation: 0.7 }, Sharp: { scale: 1.15, foveation: 0.3 } };

export class VRManager {
  constructor(settings, container) {
    this.settings = settings;
    const r = this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.outputColorSpace = SRGBColorSpace;
    r.setPixelRatio(Math.min(globalThis.devicePixelRatio, 1.5));
    r.setSize(container.clientWidth, container.clientHeight);
    r.xr.enabled = true;
    r.xr.setReferenceSpaceType('local-floor');
    container.appendChild(r.domElement);
    this.rig = new Group();
    this.hands = [0, 1].map(i => {
      const ray = r.xr.getController(i), grip = r.xr.getControllerGrip(i);
      const hand = { ray, grip, side: null, source: null, prev: {}, trigger: 0, squeeze: 0, x: 0, y: 0, touch: false, pressed: {} };
      ray.addEventListener('connected', e => { hand.side = e.data.handedness; hand.source = e.data; });
      ray.addEventListener('disconnected', () => { hand.side = null; hand.source = null; });
      this.rig.add(ray, grip);
      return hand;
    });
    this.session = null;
  }
  get presenting() { return this.renderer.xr.isPresenting; }
  async supported() { try { return !!(await navigator.xr?.isSessionSupported('immersive-vr')); } catch { return false; } }

  async enter(onEnd) {
    const session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'], optionalFeatures: ['bounded-floor'] });
    this.renderer.xr.setFramebufferScaleFactor(QUALITY[this.settings.values.graphics.quality].scale);
    await this.renderer.xr.setSession(session);
    this.session = session;
    session.addEventListener('end', () => { this.session = null; onEnd?.(); });
    this.applyQuality();
  }
  applyQuality() {
    const g = this.settings.values.graphics;
    this.renderer.xr.setFoveation(QUALITY[g.quality].foveation);
    const rates = this.session?.supportedFrameRates;
    if (rates && Array.from(rates).includes(g.refresh)) this.session.updateTargetFrameRate(g.refresh).catch(() => {});
  }

  poll() {
    for (const h of this.hands) {
      const pad = h.source?.gamepad;
      const b = i => pad?.buttons[i];
      h.trigger = b(0)?.value ?? 0; h.squeeze = b(1)?.value ?? 0;
      h.x = pad?.axes[2] ?? 0; h.y = pad?.axes[3] ?? 0;
      h.touch = !!(b(3)?.touched || b(4)?.touched || b(5)?.touched);
      const now = { select: h.trigger > 0.6, a: !!b(4)?.pressed, b: !!b(5)?.pressed, menu: !!b(12)?.pressed };
      for (const k of Object.keys(now)) h.pressed[k] = now[k] && !h.prev[k];
      h.prev = now;
    }
  }
  hand(side) { return this.hands.find(h => h.side === side && h.source) ?? null; }
  buzz(side, strength, ms) {
    const v = this.settings.values.gameplay.vibration;
    const act = this.hand(side)?.source?.gamepad?.hapticActuators?.[0];
    if (v > 0 && strength > 0) act?.pulse?.(Math.min(1, strength * v), ms)?.catch?.(() => {});
  }
}
