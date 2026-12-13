// Three arenas built from merged geometry: each is a handful of draw calls.
import { Group, Mesh, InstancedMesh, MeshLambertMaterial, MeshBasicMaterial, BoxGeometry, CylinderGeometry, PlaneGeometry, CircleGeometry, SphereGeometry, CapsuleGeometry, HemisphereLight, DirectionalLight, CanvasTexture, RepeatWrapping, SRGBColorSpace, Color, Object3D, Fog, AdditiveBlending, DoubleSide } from 'three';
import { part, merge } from '../core/geometry.js';

const solid = () => new MeshLambertMaterial({ vertexColors: true });

function speckle(size, base, grain, lines) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0, 0, size, size);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < size * 14; i++) {
    g.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '0,0,0'},${rnd() * grain})`;
    g.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  lines?.(g, size);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function floor(tex, w, d, y, repeat = 1) {
  tex.wrapS = tex.wrapT = RepeatWrapping; tex.repeat.set(repeat, repeat);
  const m = new Mesh(new PlaneGeometry(w, d), new MeshLambertMaterial({ map: tex }));
  m.rotation.x = -Math.PI / 2; m.position.y = y;
  return m;
}
export function textSign(lines, w, h, { bg = 'rgba(0,0,0,0)', color = '#f2e8d8', size = 110 } = {}) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = Math.round(1024 * h / w);
  const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((l, i) => { g.font = `900 ${size}px Impact, "Arial Black", sans-serif`; g.fillText(l, c.width / 2, c.height * (i + 0.5) / lines.length, c.width - 40); });
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace;
  return new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map: t, transparent: true }));
}

function crowd(count, radius, spread, color) {
  const body = merge([
    part(new CapsuleGeometry(0.2, 0.55, 2, 7), '#ffffff', { p: [0, 0.75, 0] }),
    part(new SphereGeometry(0.13, 8, 6), '#ffffff', { p: [0, 1.38, 0] }),
  ]);
  const mesh = new InstancedMesh(body, new MeshLambertMaterial({ color }), count);
  const o = new Object3D(), c = new Color(); const seeds = [];
  for (let i = 0; i < count; i++) {
    const a = i / count * Math.PI * 2 + Math.sin(i * 7.3) * 0.08, row = i % 3;
    const r = radius + row * spread + Math.sin(i * 3.1) * 0.2;
    o.position.set(Math.cos(a) * r, row * 0.28 - 0.35 + Math.sin(i * 5.7) * 0.07, Math.sin(a) * r);
    o.rotation.y = -a - Math.PI / 2; o.scale.setScalar(0.92 + (i % 5) * 0.04); o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix); mesh.setColorAt(i, c.setHSL((i * 0.137) % 1, 0.18, 0.35 + (i % 4) * 0.12));
    seeds.push(o.matrix.clone());
  }
  mesh.userData.seeds = seeds;
  return mesh;
}

function ring(colors, half = 2.9) {
  const g = new Group(), list = [];
  const posts = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  posts.forEach(([x, z], i) => {
    list.push(part(new CylinderGeometry(0.07, 0.07, 1.55, 12), '#b9bec6', { p: [x * half, 0.775, z * half] }));
    list.push(part(new BoxGeometry(0.2, 1.15, 0.2), i === 0 ? colors.red : i === 2 ? colors.blue : '#e6e3da', { r: [0, Math.PI / 4, 0], p: [x * (half - 0.09), 0.9, z * (half - 0.09)] }));
  });
  [0.5, 0.85, 1.2, 1.5].forEach((y, k) => {
    for (const [x, z, horiz] of [[0, -1, true], [0, 1, true], [-1, 0, false], [1, 0, false]])
      list.push(part(new CylinderGeometry(0.022, 0.022, half * 2, 8), [colors.red, '#e6e3da', colors.blue, '#e6e3da'][k], { r: horiz ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0], p: [x * half, y, z * half] }));
  });
  list.push(part(new BoxGeometry(half * 2 + 0.7, 0.5, half * 2 + 0.7), colors.apron, { p: [0, -0.262, 0] }));
  g.add(new Mesh(merge(list), solid()));
  return g;
}

function lamp(x, y, z, color = '#fff1d0', effects = true) {
  const g = new Group();
  g.add(new Mesh(merge([
    part(new CylinderGeometry(0.12, 0.36, 0.24, 16, 1, true), '#15161a'),
    part(new CylinderGeometry(0.012, 0.012, 1.4, 6), '#15161a', { p: [0, 0.8, 0] }),
  ]), new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })));
  const bulb = new Mesh(new CircleGeometry(0.3, 16), new MeshBasicMaterial({ color })); bulb.rotation.x = Math.PI / 2; bulb.position.y = -0.11; g.add(bulb);
  if (effects) {
    const beam = new Mesh(new CylinderGeometry(0.3, 1.5, 2.8, 20, 1, true), new MeshBasicMaterial({ color, transparent: true, opacity: 0.035, blending: AdditiveBlending, depthWrite: false }));
    beam.position.y = -1.5; g.add(beam);
  }
  g.position.set(x, y, z);
  return g;
}

export function buildEnvironment(name, gfx) {
  const root = new Group(), texSize = gfx.textures === 'High' ? 1024 : 256, b = gfx.brightness;
  const sun = new DirectionalLight('#ffffff', 1.2 * b); sun.position.set(1.5, 4, 2);
  let hemi, background, watchers = null;

  if (name === 'underground') {
    background = new Color('#0b0b0e');
    hemi = new HemisphereLight('#c8b89a', '#231d18', 1.3 * b); sun.color.set('#ffd9a0'); sun.intensity = 1.6 * b;
    root.add(floor(speckle(texSize, '#54524e', 0.16, (g, s) => {
      g.strokeStyle = '#d9b32c'; g.lineWidth = s * 0.012; g.beginPath(); g.arc(s / 2, s / 2, s * 0.21, 0, 7); g.stroke();
      g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 2; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(s * (i * 0.17), 0); g.lineTo(s * (i * 0.17 + 0.05), s); g.stroke(); }
    }), 14, 14, 0));
    const list = [];
    for (const [x, z, ry] of [[0, -7, 0], [0, 7, Math.PI], [-7, 0, Math.PI / 2], [7, 0, -Math.PI / 2]]) {
      list.push(part(new BoxGeometry(14, 5, 0.3), '#3d3a37', { r: [0, ry, 0], p: [x, 2.5, z] }));
      for (let i = -5; i <= 5; i += 2.5) list.push(part(new BoxGeometry(0.45, 5, 0.5), '#2b2927', { r: [0, ry, 0], p: [x + (z ? i : -Math.sign(x) * 0.15), 2.5, z + (x ? i : -Math.sign(z) * 0.15)] }));
    }
    for (const x of [-4.5, 4.5]) list.push(part(new CylinderGeometry(0.14, 0.14, 13, 10), '#6a3b26', { r: [Math.PI / 2, 0, 0], p: [x, 3.9, 0] }));
    for (const [x, z] of [[-4.6, -4.8], [4.8, -4.2], [5.1, 4.4]]) for (let i = 0; i < 3; i++)
      list.push(part(new CylinderGeometry(0.34, 0.34, 0.9, 14), ['#394a3a', '#5a3324', '#2f3a4a'][i], { p: [x + i * 0.5 - 0.5, 0.45, z + (i % 2) * 0.55] }));
    root.add(new Mesh(merge(list), solid()));
    const sign = textSign(['BLACKTOP', 'KNUCKLES'], 4.6, 1.9, { color: '#d8a62b', size: 190 }); sign.position.set(0, 2.9, -6.8); root.add(sign);
    for (const [x, z] of [[-1.6, -1.6], [1.6, -1.6], [0, 2]]) root.add(lamp(x, 3.6, z, '#ffd08a', gfx.effects));
    if (gfx.crowd) watchers = crowd(54, 3.9, 0.7, '#6a6260');
  } else if (name === 'ring') {
    background = new Color('#05060a');
    hemi = new HemisphereLight('#dfe8ff', '#2a2230', 1.25 * b); sun.intensity = 1.9 * b;
    root.add(ring({ red: '#b3151c', blue: '#1646a8', apron: '#14161f' }));
    root.add(floor(speckle(texSize, '#b9c2c8', 0.07, (g, s) => {
      g.fillStyle = '#20242e'; g.textAlign = 'center'; g.font = `900 ${s * 0.085}px Impact, sans-serif`;
      g.fillText('BLACKTOP KNUCKLES', s / 2, s * 0.53); g.strokeStyle = '#9b1b22'; g.lineWidth = s * 0.014;
      g.beginPath(); g.arc(s / 2, s / 2, s * 0.33, 0, 7); g.stroke();
    }), 5.8, 5.8, 0.001));
    root.add(floor(speckle(256, '#17181d', 0.1), 26, 26, -0.6, 6));
    for (const z of [-5.9, 5.9]) { const s = textSign(['BLACKTOP KNUCKLES  •  CHAMPIONSHIP'], 9, 0.6, { bg: '#10121a', color: '#e0b34a', size: 60 }); s.position.set(0, 0.2, z); s.rotation.y = z > 0 ? Math.PI : 0; root.add(s); }
    for (const [x, z] of [[-2.4, -2.4], [2.4, -2.4], [2.4, 2.4], [-2.4, 2.4]]) root.add(lamp(x, 4.4, z, '#eef4ff', gfx.effects));
    if (gfx.crowd) { watchers = crowd(90, 5.2, 0.9, '#55586a'); watchers.position.y = -0.3; }
  } else {
    background = new Color('#171310');
    hemi = new HemisphereLight('#fff2dd', '#3a2c22', 1.55 * b);
    root.add(floor(speckle(texSize, '#6b4a30', 0.12, (g, s) => {
      g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 2;
      for (let y = 0; y < s; y += s / 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); }
    }), 14, 14, 0, 2));
    const list = [part(new BoxGeometry(4.4, 0.02, 4.4), '#20242b', { p: [0, 0.008, 0] })];
    for (const [x, z, ry] of [[0, -6, 0], [0, 6, 0], [-6, 0, Math.PI / 2], [6, 0, Math.PI / 2]]) {
      list.push(part(new BoxGeometry(12, 3.8, 0.2), '#8a3f2e', { r: [0, ry, 0], p: [x, 1.9, z] }));
      list.push(part(new BoxGeometry(12, 1, 0.24), '#24262b', { r: [0, ry, 0], p: [x, 0.5, z] }));
    }
    for (let i = 0; i < 5; i++) list.push(part(new CylinderGeometry(0.16, 0.16, 0.05, 16), '#1c1d20', { r: [Math.PI / 2, 0, 0], p: [-5.75 + 0.02, 1.2, -2 + i * 0.4] }));
    list.push(part(new BoxGeometry(0.5, 0.45, 2), '#41332a', { p: [-4.9, 0.22, 2.4] }));
    root.add(new Mesh(merge(list), solid()));
    const sign = textSign(['BLACKTOP GYM'], 3.4, 0.7, { color: '#f2e8d8', size: 150 }); sign.position.set(0, 2.8, -5.85); root.add(sign);
    for (const [x, z] of [[-2, -2], [2, -2], [2, 2], [-2, 2]]) root.add(lamp(x, 3.5, z, '#fff1d0', gfx.effects));
  }
  if (watchers) root.add(watchers);
  root.add(hemi, sun);
  // crowd sways; updating a third of them per frame keeps it cheap
  let t = 0, k = 0; const o = new Object3D();
  root.userData.update = (dt, excitement = 0) => {
    if (!watchers) return;
    t += dt; const seeds = watchers.userData.seeds;
    for (let n = 0; n < seeds.length / 3; n++, k = (k + 1) % seeds.length) {
      seeds[k].decompose(o.position, o.quaternion, o.scale);
      o.position.y += Math.max(0, Math.sin(t * (3 + excitement * 5) + k * 1.7)) * (0.015 + excitement * 0.12);
      o.updateMatrix(); watchers.setMatrixAt(k, o.matrix);
    }
    watchers.instanceMatrix.needsUpdate = true;
  };
  root.userData.background = background;
  root.userData.fog = new Fog(background, 9, 24);
  return root;
}
