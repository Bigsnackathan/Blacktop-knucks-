// Small helpers to build vertex-coloured geometry and merge it into as few draw calls as possible.
import { BufferAttribute, Color, BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const c = new Color();
export function paint(geometry, hex) {
  c.set(hex);
  const n = geometry.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geometry.setAttribute('color', new BufferAttribute(a, 3));
  return geometry;
}
export function part(geometry, hex, { p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1] } = {}) {
  geometry.scale(...s);
  if (r[0]) geometry.rotateX(r[0]); if (r[1]) geometry.rotateY(r[1]); if (r[2]) geometry.rotateZ(r[2]);
  geometry.translate(...p);
  return paint(geometry, hex);
}
export function merge(list) {
  const clean = list.map(g => {
    const out = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(out.attributes)) if (!['position', 'normal', 'color', 'uv', 'skinIndex', 'skinWeight'].includes(k)) out.deleteAttribute(k);
    return out;
  });
  const g = mergeGeometries(clean, false) ?? new BufferGeometry();
  list.forEach(x => x.dispose());
  return g;
}
