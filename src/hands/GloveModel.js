// Boxing gloves built from geometry: padded mitt, thumb, cuff, strap or laces, stitching.
// Same space as the hands: -Z = punch direction, +Y = back of hand. One draw call each.
import { SphereGeometry, CylinderGeometry, CapsuleGeometry, BoxGeometry, TubeGeometry, CatmullRomCurve3, Vector3, Mesh, MeshStandardMaterial } from 'three';
import { part, merge } from '../core/geometry.js';

export const GLOVE_COLORS = { Red: '#b3151c', Blue: '#1646a8', Black: '#17171a', White: '#e8e6e0', Gold: '#b88a1e', Green: '#146b42' };
export const GLOVE_MATERIALS = { Leather: { roughness: 0.48, metalness: 0.05 }, Matte: { roughness: 0.92, metalness: 0 }, Patent: { roughness: 0.16, metalness: 0.18 } };
const STYLES = {
  Classic: { w: 1, h: 1, d: 1, cuff: 0.085, trim: '#e8e6e0', closure: 'strap' },
  Pro: { w: 0.92, h: 0.9, d: 1.1, cuff: 0.1, trim: '#111114', closure: 'laces' },
  Vintage: { w: 0.86, h: 0.92, d: 0.95, cuff: 0.075, trim: '#3a2417', closure: 'seams' },
};

// Squash a sphere into a mitt: fuller at the knuckles, flatter palm.
function mitt(sx, sy, sz) {
  const g = new SphereGeometry(1, 22, 16), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const front = Math.max(0, -z);
    x *= sx * (1 + 0.10 * front - 0.16 * Math.max(0, z));
    y *= sy * (y < 0 ? 0.82 : 1 + 0.08 * front);
    y -= 0.012 * front * front;
    p.setXYZ(i, x, y, z * sz);
  }
  g.computeVertexNormals();
  return g;
}

export function createGlove(side, { style = 'Classic', color = 'Red', material = 'Leather', scale = 1 } = {}) {
  const m = side === 'left' ? 1 : -1, s = STYLES[style], main = GLOVE_COLORS[color];
  const W = 0.072 * s.w, H = 0.064 * s.h, D = 0.098 * s.d;
  const thumbColor = style === 'Vintage' ? '#6e3f22' : main;
  const list = [
    part(mitt(W, H, D), main, { p: [0, 0, -0.035] }),
    part(new CapsuleGeometry(0.027 * s.w, 0.055, 5, 12), thumbColor, { r: [Math.PI / 2, -0.38 * m, 0], p: [W * 0.9 * m, -0.018, -0.032] }),
    part(new CylinderGeometry(0.045, 0.041, s.cuff, 20), main, { r: [Math.PI / 2, 0, 0], p: [0, -0.004, 0.035 + s.cuff / 2] }),
    part(new CylinderGeometry(0.0425, 0.0425, 0.012, 20), s.trim, { r: [Math.PI / 2, 0, 0], p: [0, -0.004, 0.038 + s.cuff] }),
    part(new CylinderGeometry(0.028, 0.030, 0.07, 14), '#c68662', { r: [Math.PI / 2, 0, 0], p: [0, -0.004, 0.07 + s.cuff] }),
  ];
  const stitch = (points, closed, count) => {
    const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p)), closed);
    for (let i = 0; i < count; i++) {
      const a = curve.getPointAt(i / count), b = curve.getPointAt((i + 0.55) / count);
      list.push(part(new TubeGeometry(new CatmullRomCurve3([a, b]), 1, 0.0011, 4), '#efe4c8'));
    }
  };
  // seam around the mitt where palm meets back
  const ring = [];
  for (let i = 0; i < 16; i++) {
    const t = i / 16 * Math.PI * 2, z = Math.sin(t), front = Math.max(0, -z);
    ring.push([Math.cos(t) * W * (1 + 0.10 * front - 0.16 * Math.max(0, z)) * 1.01, -0.012 * front * front, z * D * 1.01 - 0.035]);
  }
  stitch(ring, true, 56);
  stitch([[-W * 0.55, H * 0.82, 0.02], [-W * 0.3, H * 1.0, -0.06], [W * 0.3, H * 1.0, -0.06], [W * 0.55, H * 0.82, 0.02]], false, 22);
  if (s.closure === 'strap') {
    list.push(part(new CylinderGeometry(0.0475, 0.0465, 0.036, 20), s.trim, { r: [Math.PI / 2, 0, 0], p: [0, -0.004, 0.08] }));
    list.push(part(new BoxGeometry(0.04, 0.006, 0.034), main, { p: [-0.012 * m, 0.044, 0.08] }));
  } else if (s.closure === 'laces') {
    for (let i = 0; i < 4; i++) for (const d of [-1, 1])
      list.push(part(new BoxGeometry(0.034, 0.004, 0.004), '#efe9da', { r: [0, d * 0.45, 0], p: [0, -0.047, 0.046 + i * 0.022] }));
  } else {
    for (const x of [-0.025, 0, 0.025]) stitch([[x, H * 0.9, 0.0], [x, H * 1.08, -0.05], [x, H * 0.75, -0.11]], false, 10);
  }
  const mesh = new Mesh(merge(list), new MeshStandardMaterial({ vertexColors: true, ...GLOVE_MATERIALS[material] }));
  mesh.scale.setScalar(scale);
  return mesh;
}
