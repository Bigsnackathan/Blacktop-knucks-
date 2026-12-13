// A VR menu drawn on a canvas. Rows: title, text, buttons (1–4 across) and steppers (‹ value ›).
import { Mesh, PlaneGeometry, MeshBasicMaterial, CanvasTexture, SRGBColorSpace, LinearFilter } from 'three';

const W = 1024, PAD = 36, ROW = 78;
export class Panel {
  constructor(width = 1.15) {
    this.width = width;
    this.canvas = document.createElement('canvas'); this.canvas.width = W; this.canvas.height = 1024;
    this.g = this.canvas.getContext('2d');
    this.mesh = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false }));
    this.mesh.renderOrder = 20;
    this.rows = []; this.zones = []; this.hover = null; this.dirty = true;
  }
  show(build) { this.build = build; this.hover = null; this.refresh(); this.mesh.visible = true; }
  hide() { this.mesh.visible = false; this.zones = []; }
  get visible() { return this.mesh.visible; }
  refresh() { if (this.build) { this.rows = this.build(); this.layout(); this.draw(); } }

  layout() {
    this.zones = []; let y = PAD;
    for (const row of this.rows) {
      row.y = y;
      const h = row.type === 'title' ? 120 : row.type === 'text' ? 46 * row.text.split('\n').length : ROW;
      row.h = h;
      if (row.type === 'buttons') {
        const n = row.items.length, gap = 14, bw = (W - PAD * 2 - gap * (n - 1)) / n;
        row.items.forEach((b, i) => this.zones.push({ id: `${y}:${i}`, x: PAD + i * (bw + gap), y, w: bw, h: h - 12, item: b, action: b.action }));
      } else if (row.type === 'stepper') {
        this.zones.push({ id: `${y}:-`, x: W - PAD - 420, y, w: 96, h: h - 12, action: () => row.step(-1), glyph: '‹' });
        this.zones.push({ id: `${y}:+`, x: W - PAD - 96, y, w: 96, h: h - 12, action: () => row.step(1), glyph: '›' });
      }
      y += h;
    }
    const height = Math.ceil(y + PAD);
    if (this.canvas.height !== height) {
      this.canvas.height = height;
      this.texture?.dispose(); this.texture = null;
    }
    if (!this.texture) {
      this.texture = new CanvasTexture(this.canvas); this.texture.colorSpace = SRGBColorSpace;
      this.texture.generateMipmaps = false; this.texture.minFilter = LinearFilter; this.texture.anisotropy = 4;
      this.mesh.material.map = this.texture; this.mesh.material.needsUpdate = true;
    }
    const scale = Math.min(1, 1024 / height);      // long menus shrink rather than leave view
    this.mesh.scale.set(this.width * scale, this.width * scale * height / W, 1);
  }

  draw() {
    const g = this.g, H = this.canvas.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(14,13,15,0.93)'; g.beginPath(); g.roundRect(0, 0, W, H, 28); g.fill();
    g.strokeStyle = '#d8a62b'; g.lineWidth = 4; g.stroke();
    g.textBaseline = 'middle';
    const font = (s, heavy) => { g.font = heavy ? `${s}px Impact, "Arial Black", sans-serif` : `600 ${s}px system-ui, sans-serif`; };
    for (const row of this.rows) {
      if (row.type === 'title') { font(82, true); g.textAlign = 'center'; g.fillStyle = '#f0e4cf'; g.fillText(row.text, W / 2, row.y + 52, W - PAD * 2); }
      if (row.type === 'text') {
        font(32); g.textAlign = 'center'; g.fillStyle = row.color ?? '#b9b2a6';
        row.text.split('\n').forEach((l, i) => g.fillText(l, W / 2, row.y + 20 + i * 46, W - PAD * 2));
      }
      if (row.type === 'stepper') {
        font(36); g.textAlign = 'left'; g.fillStyle = '#e9e2d6'; g.fillText(row.label, PAD, row.y + 33, 540);
        g.textAlign = 'center'; g.fillStyle = '#f2c14e'; g.fillText(row.value(), W - PAD - 210, row.y + 33, 210);
      }
    }
    for (const z of this.zones) {
      const hot = this.hover === z.id, primary = z.item?.primary, on = z.item?.on;
      g.fillStyle = hot ? '#f2c14e' : primary ? '#9e1b1f' : on ? '#5a4a22' : '#2a282c';
      g.beginPath(); g.roundRect(z.x, z.y, z.w, z.h, 14); g.fill();
      g.fillStyle = hot ? '#15120c' : '#f4ede0'; g.textAlign = 'center';
      if (z.glyph) { font(54); g.fillText(z.glyph, z.x + z.w / 2, z.y + z.h / 2 - 3); }
      else { font(primary ? 40 : 34, primary); g.fillText(z.item.label, z.x + z.w / 2, z.y + z.h / 2 + 1, z.w - 18); }
    }
    this.texture.needsUpdate = true;
  }

  zoneAt(uv) {
    const x = uv.x * W, y = (1 - uv.y) * this.canvas.height;
    return this.zones.find(z => x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) ?? null;
  }
  setHover(zone) { const id = zone?.id ?? null; if (id !== this.hover) { this.hover = id; this.draw(); return !!id; } return false; }
  press(zone) { zone.action(); this.refresh(); }
}
