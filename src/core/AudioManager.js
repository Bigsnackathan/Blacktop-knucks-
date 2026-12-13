// All sound is synthesised at runtime, so there are no audio files to download.
export class AudioManager {
  constructor(settings) { this.settings = settings; this.ctx = null; this.excitement = 0; }
  // Must be called from a user gesture.
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!C) return;
    const ctx = this.ctx = new C();
    const bus = () => { const g = ctx.createGain(); g.connect(this.master); return g; };
    this.master = ctx.createGain(); this.master.connect(ctx.destination);
    this.buses = { impacts: bus(), ambience: bus(), music: bus(), ui: bus() };
    const n = ctx.sampleRate; this.noise = ctx.createBuffer(1, n, n);
    const d = this.noise.getChannelData(0); let last = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; d[i] = w; last = last * 0.98 + w * 0.02; }
    const hum = ctx.createBufferSource(); hum.buffer = this.noise; hum.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.6;
    this.crowdGain = ctx.createGain(); this.crowdGain.gain.value = 0;
    hum.connect(f).connect(this.crowdGain).connect(this.buses.ambience); hum.start();
    this.crowdBase = 0.05; this.beat = 0; this.nextBeat = ctx.currentTime + 0.1;
    this.apply();
  }
  apply() {
    if (!this.ctx) return;
    const a = this.settings.values.audio;
    this.master.gain.value = a.master;
    for (const k of Object.keys(this.buses)) this.buses[k].gain.value = a[k];
  }
  setAmbience(level) { this.crowdBase = level; }
  cheer(amount) { this.excitement = Math.min(1, this.excitement + amount); }
  tone(bus, freq, dur, { type = 'sine', gain = 0.3, slide = 1, at = 0 } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.buses[bus]); o.start(t); o.stop(t + dur + 0.02);
  }
  hiss(bus, dur, freq, gain, type = 'lowpass', at = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.value = freq;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.buses[bus]); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  impact(strength, { blocked = false, gloved = true, bag = false } = {}) {
    const g = 0.25 + Math.min(1, strength) * 0.75;
    this.tone('impacts', bag ? 90 : blocked ? 190 : 130, bag ? 0.22 : 0.13, { gain: g, slide: 0.4 });
    this.hiss('impacts', blocked ? 0.06 : 0.11, gloved ? 1100 : 2600, g * 0.8);
    if (!gloved && !blocked) this.hiss('impacts', 0.035, 3500, g * 0.5, 'highpass');
  }
  whoosh(speed) { this.hiss('impacts', 0.14, 500 + speed * 140, Math.min(0.14, speed * 0.02), 'bandpass'); }
  bell(times = 1) { for (let i = 0; i < times; i++) for (const [f, g] of [[820, 0.4], [2050, 0.18], [3100, 0.09]]) this.tone('impacts', f, 1.3, { gain: g, at: i * 0.32 }); }
  click() { this.tone('ui', 660, 0.05, { type: 'triangle', gain: 0.2 }); }
  confirm() { this.tone('ui', 520, 0.07, { type: 'triangle', gain: 0.22 }); this.tone('ui', 780, 0.09, { type: 'triangle', gain: 0.22, at: 0.06 }); }
  countTick(n) { this.tone('ui', 300 + n * 25, 0.18, { type: 'square', gain: 0.12 }); }
  fall() { this.tone('impacts', 70, 0.45, { gain: 0.9, slide: 0.5 }); this.hiss('impacts', 0.3, 500, 0.5); }
  update(dt) {
    if (!this.ctx) return;
    this.excitement = Math.max(0, this.excitement - dt * 0.35);
    this.crowdGain.gain.value = this.crowdBase * (1 + this.excitement * 5);
    // a sparse, low beat scheduled slightly ahead
    while (this.settings.values.audio.music > 0 && this.nextBeat < this.ctx.currentTime + 0.2) {
      const at = Math.max(0, this.nextBeat - this.ctx.currentTime), b = this.beat % 16;
      if (b % 4 === 0) this.tone('music', 110, 0.2, { gain: 0.35, slide: 0.35, at });
      if (b % 8 === 4) this.hiss('music', 0.09, 1800, 0.12, 'bandpass', at);
      if (b % 2 === 1) this.hiss('music', 0.03, 6000, 0.05, 'highpass', at);
      if ([0, 6, 11].includes(b)) this.tone('music', [55, 65, 49][this.beat % 3], 0.35, { type: 'sawtooth', gain: 0.07, at });
      this.beat++; this.nextBeat += 0.162;
    }
    if (this.nextBeat < this.ctx.currentTime) this.nextBeat = this.ctx.currentTime + 0.1;
  }
}
