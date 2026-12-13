// In-world scoreboard, centre banner, wrist gauge, hit flash, impact sparks and blob shadows.
import { Group, Mesh, PlaneGeometry, SphereGeometry, CircleGeometry, MeshBasicMaterial, CanvasTexture, SRGBColorSpace, LinearFilter, BackSide, AdditiveBlending, Vector3 } from 'three';

class Board {
  constructor(w, h, width, onTop = false) {
    this.canvas = document.createElement('canvas'); this.canvas.width = w; this.canvas.height = h; this.g = this.canvas.getContext('2d');
    this.texture = new CanvasTexture(this.canvas); this.texture.colorSpace = SRGBColorSpace; this.texture.generateMipmaps = false; this.texture.minFilter = LinearFilter;
    this.mesh = new Mesh(new PlaneGeometry(width, width * h / w), new MeshBasicMaterial({ map: this.texture, transparent: true, fog: false, depthTest: !onTop, depthWrite: false }));
    if (onTop) this.mesh.renderOrder = 15;
    this.key = null;
  }
  draw(key, fn) { if (key === this.key) return; this.key = key; this.g.clearRect(0, 0, this.canvas.width, this.canvas.height); fn(this.g, this.canvas.width, this.canvas.height); this.texture.needsUpdate = true; }
}
const bar = (g, x, y, w, h, v, color) => { g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(x, y, w, h); g.fillStyle = color; g.fillRect(x, y, w * Math.max(0, Math.min(1, v)), h); };
const label = (g, text, x, y, size, color = '#f4ede0', align = 'center', max) => { g.font = `${size}px Impact, "Arial Black", sans-serif`; g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = color; g.fillText(text, x, y, max); };

export class HUD {
  constructor(scene, camera) {
    this.group = new Group(); scene.add(this.group);
    this.board = new Board(1024, 320, 2.1); this.board.mesh.position.set(0, 2.55, -3.1); this.board.mesh.rotation.x = 0.12;
    this.banner = new Board(1024, 256, 1.1, true); this.banner.mesh.visible = false;
    this.wrist = new Board(256, 112, 0.11);
    this.group.add(this.board.mesh, this.banner.mesh);
    this.flash = new Mesh(new SphereGeometry(0.25, 12, 8), new MeshBasicMaterial({ color: '#8a0508', side: BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false }));
    this.flash.renderOrder = 30; this.flash.visible = false; camera.add(this.flash);
    this.flashLevel = 0; this.dim = 0;
    this.sparks = Array.from({ length: 6 }, () => {
      const m = new Mesh(new CircleGeometry(0.07, 8), new MeshBasicMaterial({ color: '#ffe2a0', transparent: true, blending: AdditiveBlending, depthWrite: false }));
      m.visible = false; m.userData.life = 0; this.group.add(m); return m;
    });
    this.spark = 0; this.bannerTime = 0;
  }
  attachWrist(hand) {
    hand.root.add(this.wrist.mesh);
    this.wrist.mesh.position.set(0, 0.052, 0.13); this.wrist.mesh.rotation.set(-Math.PI / 2, 0, 0);
  }
  announce(text, seconds = 1.6, color = '#f2c14e') { this.bannerText = text; this.bannerColor = color; this.bannerTime = seconds; }
  burst(point, strength) {
    const s = this.sparks[this.spark++ % this.sparks.length];
    s.position.copy(point); s.visible = true; s.userData.life = 0.14; s.userData.size = 0.5 + strength * 1.4;
  }
  hurt(amount) { this.flashLevel = Math.min(0.75, this.flashLevel + amount); }

  update(dt, { head, forward, scoreboard, gauges }) {
    this.flashLevel = Math.max(0, this.flashLevel - dt * 1.8);
    const opacity = Math.max(this.flashLevel, this.dim);
    this.flash.visible = opacity > 0.01; this.flash.material.opacity = opacity;
    this.flash.material.color.set(this.dim > this.flashLevel ? '#050002' : '#8a0508');
    for (const s of this.sparks) if (s.visible) {
      s.userData.life -= dt; s.lookAt(head);
      s.scale.setScalar(s.userData.size * (1.6 - s.userData.life * 6)); s.material.opacity = Math.max(0, s.userData.life * 7);
      if (s.userData.life <= 0) s.visible = false;
    }
    this.bannerTime -= dt;
    const m = this.banner.mesh;
    if (this.bannerTime > 0) {
      const target = new Vector3(head.x + forward.x * 1.3, head.y + 0.06, head.z + forward.z * 1.3);
      if (!m.visible) m.position.copy(target); else m.position.lerp(target, Math.min(1, dt * 5));
      m.visible = true; m.lookAt(head);
      this.banner.draw(this.bannerText + this.bannerColor, (g, w, h) => {
        g.lineWidth = 12; g.strokeStyle = 'rgba(0,0,0,.85)';
        g.font = '110px Impact, "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.strokeText(this.bannerText, w / 2, h / 2, w - 30); g.fillStyle = this.bannerColor; g.fillText(this.bannerText, w / 2, h / 2, w - 30);
      });
    } else m.visible = false;

    this.board.mesh.visible = !!scoreboard;
    if (scoreboard) this.board.draw(JSON.stringify(scoreboard), (g, w) => {
      g.fillStyle = 'rgba(10,9,11,.88)'; g.beginPath(); g.roundRect(0, 0, w, 320, 24); g.fill(); g.strokeStyle = '#d8a62b'; g.lineWidth = 4; g.stroke();
      if (scoreboard.lines) {
        label(g, scoreboard.lines[0], w / 2, 75, 82); label(g, scoreboard.lines[1], w / 2, 170, 52, '#f2c14e', 'center', w - 40); label(g, scoreboard.lines[2], w / 2, 255, 40, '#b9b2a6', 'center', w - 40);
      } else {
        label(g, scoreboard.clock, w / 2, 100, 110); label(g, scoreboard.round, w / 2, 195, 40, '#f2c14e');
        label(g, 'YOU', 30, 55, 48, '#f4ede0', 'left'); label(g, scoreboard.name.toUpperCase(), w - 30, 55, 40, '#f4ede0', 'right', 300);
        bar(g, 30, 100, 300, 34, scoreboard.p, '#d9412e'); bar(g, w - 330, 100, 300, 34, scoreboard.o, '#3a78d8');
        bar(g, 30, 148, 300, 16, scoreboard.ps, '#e8c14e'); bar(g, w - 330, 148, 300, 16, scoreboard.os, '#e8c14e');
        label(g, scoreboard.note, w / 2, 265, 40, '#b9b2a6', 'center', w - 40);
      }
    });
    this.wrist.mesh.visible = !!gauges;
    if (gauges) this.wrist.draw(`${Math.round(gauges.health * 40)}:${Math.round(gauges.stamina * 40)}`, g => {
      g.fillStyle = 'rgba(8,8,10,.9)'; g.beginPath(); g.roundRect(0, 0, 256, 112, 18); g.fill();
      bar(g, 18, 22, 220, 28, gauges.health, '#d9412e'); bar(g, 18, 66, 220, 24, gauges.stamina, '#e8c14e');
    });
  }
}
