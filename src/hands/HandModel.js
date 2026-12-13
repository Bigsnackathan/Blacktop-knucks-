// Articulated hand: one skinned mesh (one draw call), 14 finger joints.
// Hand space: -Z = fingers, +Y = back of hand, +X = right. Origin = centre of the palm.
import { Bone, Skeleton, SkinnedMesh, CapsuleGeometry, SphereGeometry, CylinderGeometry, Uint16BufferAttribute, Float32BufferAttribute, MeshStandardMaterial, Group } from 'three';
import { paint, merge } from '../core/geometry.js';

export const SKIN = { Light: '#e8b79a', Tan: '#c68662', Brown: '#8d5a3c', Deep: '#5a3626' };
export const WRAPS = { None: null, White: '#e9e6df', Black: '#18181a', Red: '#a81f24' };
const FINGERS = [   // x at knuckle, segment lengths, radius  (left hand: thumb on +x)
  { x: 0.029, len: [0.040, 0.026, 0.021], r: 0.0108 }, { x: 0.009, len: [0.044, 0.029, 0.022], r: 0.0110 },
  { x: -0.011, len: [0.040, 0.027, 0.022], r: 0.0105 }, { x: -0.030, len: [0.032, 0.022, 0.019], r: 0.0095 },
];

export function createHand(side, { skin = 'Tan', wraps = 'White', scale = 1 } = {}) {
  const m = side === 'left' ? 1 : -1;
  const tone = SKIN[skin], wrap = WRAPS[wraps] ?? tone;
  const bones = [new Bone()], geos = [];
  const bind = (g, bone, hex) => {
    const n = g.getAttribute('position').count;
    g.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(n * 4).map((_, i) => i % 4 ? 0 : bone), 4));
    g.setAttribute('skinWeight', new Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => i % 4 ? 0 : 1), 4));
    geos.push(paint(g, hex));
  };
  const chain = (origin, yaw, lengths, radius) => {
    let parent = bones[0], z = origin[2]; const ids = [];
    let at = [0, 0, 0];
    lengths.forEach((len, i) => {
      const b = new Bone();
      b.position.set(i ? 0 : origin[0], i ? 0 : origin[1], i ? -lengths[i - 1] : origin[2]);
      if (!i) b.rotation.y = yaw;
      parent.add(b); parent = b; bones.push(b); ids.push(bones.length - 1);
      const g = new CapsuleGeometry(radius * (1 - i * 0.09), len * 0.92, 3, 8);
      g.rotateX(Math.PI / 2); g.translate(0, 0, -len / 2);
      const off = i ? lengths.slice(0, i).reduce((a, v) => a + v, 0) : 0;
      g.translate(0, 0, -off); g.rotateY(yaw); g.translate(...origin);
      bind(g, bones.length - 1, tone);
    });
    return ids;
  };
  const fingers = FINGERS.map(f => chain([f.x * m, 0, -0.043], 0, f.len, f.r));
  const thumb = chain([0.033 * m, -0.01, 0.018], -0.55 * m, [0.038, 0.028], 0.0135);

  const palm = new SphereGeometry(0.05, 14, 10); palm.scale(0.86, 0.34, 1.02); palm.translate(0, 0, 0.0); bind(palm, 0, tone);
  const knuckle = new CapsuleGeometry(0.0125, 0.058, 3, 8); knuckle.rotateZ(Math.PI / 2); knuckle.translate(0, 0.001, -0.04); bind(knuckle, 0, wrap);
  const heel = new SphereGeometry(0.022, 10, 8); heel.scale(1.2, 0.75, 1.3); heel.translate(0.018 * m, -0.008, 0.028); bind(heel, 0, tone);
  if (wraps !== 'None') {
    const band = new CylinderGeometry(0.045, 0.045, 0.032, 16, 1, true); band.rotateX(Math.PI / 2); band.scale(1, 0.43, 1); band.translate(0, 0, -0.016); bind(band, 0, wrap);
  }
  const wrist = new CylinderGeometry(0.027, 0.033, 0.11, 14); wrist.rotateX(Math.PI / 2); wrist.scale(1.08, 0.82, 1); wrist.translate(0, 0, 0.095); bind(wrist, 0, tone);
  const cuff = new CylinderGeometry(0.0305, 0.0325, 0.055, 16); cuff.rotateX(Math.PI / 2); cuff.scale(1.12, 0.86, 1); cuff.translate(0, 0, 0.066); bind(cuff, 0, wrap);

  const mesh = new SkinnedMesh(merge(geos), new MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }));
  mesh.add(bones[0]); mesh.bind(new Skeleton(bones));
  mesh.frustumCulled = false;
  const group = new Group(); group.add(mesh); group.scale.setScalar(scale);
  const rest = bones.map(b => b.rotation.y);

  // pose: curl amounts 0 (open) … 1 (fist)
  group.userData.setPose = ({ index, grip, thumbCurl }) => {
    fingers.forEach((ids, i) => {
      const c = i === 0 ? index : grip;
      bones[ids[0]].rotation.x = -c * 1.45; bones[ids[1]].rotation.x = -c * 1.6; bones[ids[2]].rotation.x = -c * 1.1;
    });
    bones[thumb[0]].rotation.set(-thumbCurl * 0.55, rest[thumb[0]] + thumbCurl * 0.5 * m, thumbCurl * 0.5 * m);
    bones[thumb[1]].rotation.set(-thumbCurl * 0.5, thumbCurl * 0.75 * m, 0);
  };
  group.userData.setPose({ index: 0.2, grip: 0.3, thumbCurl: 0.2 });
  return group;
}
