// Every user-adjustable value lives here, with its range. Menus are generated from SCHEMA,
// so a setting cannot exist without a way to change it.
const pct = v => Math.round(v * 100) + '%';
const cm = v => (v > 0 ? '+' : '') + Math.round(v * 100) + ' cm';
const num = (label, def, min, max, step, fmt = pct) => ({ label, def, min, max, step, fmt });
const pick = (label, def, options) => ({ label, def, options });
const onoff = (label, def) => pick(label, def, [true, false]);

export const SCHEMA = {
  gameplay: {
    difficulty: pick('Difficulty', 'Normal', ['Easy', 'Normal', 'Hard']),
    rounds: num('Rounds', 3, 1, 12, 1, String),
    roundSeconds: num('Round length', 120, 30, 180, 30, v => v + ' s'),
    restSeconds: num('Rest between rounds', 20, 10, 60, 5, v => v + ' s'),
    staminaDrain: num('Stamina drain', 1, 0, 2, 0.25),
    staminaRecovery: num('Stamina recovery', 1, 0.5, 2, 0.25),
    movementSpeed: num('Stick movement speed', 1, 0, 2, 0.25),
    turnAngle: num('Snap turn', 30, 0, 90, 15, v => v ? v + '°' : 'Off'),
    vibration: num('Controller vibration', 1, 0, 1, 0.25),
    impactFlash: num('Impact screen flash', 0.7, 0, 1, 0.1),
    trainingIntensity: num('Training intensity', 0.5, 0.1, 1, 0.1),
  },
  ai: {
    aggression: num('Aggression', 1, 0.25, 1.75, 0.25),
    defense: num('Defence', 1, 0.25, 1.75, 0.25),
    reaction: num('Reaction speed', 1, 0.5, 1.5, 0.25),
    accuracy: num('Accuracy', 1, 0.5, 1.5, 0.25),
  },
  physics: {
    responsiveness: num('Hit reaction size', 1, 0.25, 2, 0.25),
    strength: num('Ragdoll muscle strength', 1, 0.4, 2, 0.2),
    knockdowns: onoff('Knockdowns', true),
  },
  player: {
    handStyle: pick('Skin tone', 'Tan', ['Light', 'Tan', 'Brown', 'Deep']),
    handScale: num('Hand size', 1, 0.8, 1.3, 0.05),
    wraps: pick('Bare-knuckle wraps', 'White', ['None', 'White', 'Black', 'Red']),
    gloveStyle: pick('Glove design', 'Classic', ['Classic', 'Pro', 'Vintage']),
    gloveColor: pick('Glove colour', 'Red', ['Red', 'Blue', 'Black', 'White', 'Gold', 'Green']),
    gloveMaterial: pick('Glove material', 'Leather', ['Leather', 'Matte', 'Patent']),
    gloveScale: num('Glove size', 1, 0.8, 1.3, 0.05),
  },
  calibration: {
    heightMode: pick('Height source', 'Headset', ['Headset', 'Manual']),
    manualHeight: num('My height', 1.75, 1.2, 2.2, 0.01, v => Math.round(v * 100) + ' cm'),
    seated: onoff('Seated play', false),
    floorOffset: num('Floor height', 0, -0.5, 0.5, 0.01, cm),
    armLength: num('Arm length', 0.62, 0.4, 0.9, 0.01, v => Math.round(v * 100) + ' cm'),
    reach: num('Reach boost', 1, 0.85, 1.35, 0.05),
    handX: num('Hands in / out', 0, -0.1, 0.1, 0.005, cm),
    handY: num('Hands up / down', 0, -0.1, 0.1, 0.005, cm),
    handZ: num('Hands forward / back', 0, -0.15, 0.15, 0.005, cm),
    handPitch: num('Wrist angle', 0, -45, 45, 5, v => v + '°'),
    stance: pick('Stance', 'Orthodox', ['Orthodox', 'Southpaw']),
  },
  graphics: {
    quality: pick('Resolution', 'Balanced', ['Performance', 'Balanced', 'Sharp']),
    refresh: pick('Refresh rate', 72, [72, 90]),
    shadows: onoff('Contact shadows', true),
    brightness: num('Lighting', 1, 0.5, 1.5, 0.1),
    textures: pick('Texture quality', 'High', ['Low', 'High']),
    effects: onoff('Hit effects', true),
    crowd: onoff('Spectators', true),
  },
  audio: {
    master: num('Master volume', 0.8, 0, 1, 0.1),
    music: num('Music', 0.4, 0, 1, 0.1),
    ambience: num('Environment', 0.6, 0, 1, 0.1),
    impacts: num('Impacts', 1, 0, 1, 0.1),
    ui: num('Menu sounds', 0.6, 0, 1, 0.1),
  },
};

export class Settings {
  constructor(saver) {
    this.saver = saver;
    this.listeners = [];
    this.values = this.defaults();
    this.apply(saver.load('settings', {}));
  }
  defaults() {
    return Object.fromEntries(Object.entries(SCHEMA).map(([g, items]) =>
      [g, Object.fromEntries(Object.entries(items).map(([k, s]) => [k, s.def]))]));
  }
  // Accepts stored data defensively: unknown keys and out-of-range values are ignored.
  apply(data) {
    for (const [g, items] of Object.entries(data ?? {})) {
      for (const [k, v] of Object.entries(items ?? {})) {
        const spec = SCHEMA[g]?.[k];
        if (!spec) continue;
        if (spec.options) { if (spec.options.includes(v)) this.values[g][k] = v; }
        else if (Number.isFinite(v)) this.values[g][k] = Math.min(spec.max, Math.max(spec.min, v));
      }
    }
  }
  get(path) { const [g, k] = path.split('.'); return this.values[g][k]; }
  set(path, v) {
    const [g, k] = path.split('.');
    this.apply({ [g]: { [k]: v } });
    this.saver.save('settings', this.values);
    this.listeners.forEach(fn => fn(path, this.values[g][k]));
  }
  step(path, dir) {
    const [g, k] = path.split('.'); const spec = SCHEMA[g][k]; const v = this.values[g][k];
    if (spec.options) {
      const n = spec.options.length;
      this.set(path, spec.options[(spec.options.indexOf(v) + dir + n) % n]);
    } else this.set(path, Math.round((v + dir * spec.step) * 1000) / 1000);
  }
  label(path) {
    const [g, k] = path.split('.'); const spec = SCHEMA[g][k]; const v = this.values[g][k];
    if (typeof v === 'boolean') return v ? 'On' : 'Off';
    return spec.fmt ? spec.fmt(v) : String(v);
  }
  onChange(fn) { this.listeners.push(fn); }
  reset(group) {
    for (const [k, s] of Object.entries(SCHEMA[group])) this.set(group + '.' + k, s.def);
  }
  saveProfile(slot) { this.saver.save('profile' + slot, this.values.calibration); }
  loadProfile(slot) {
    const data = this.saver.load('profile' + slot, null);
    if (!data) return false;
    for (const [k, v] of Object.entries(data)) this.set('calibration.' + k, v);
    return true;
  }
}
