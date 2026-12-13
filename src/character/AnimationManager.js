// Loads fighter.glb once, then gives each fighter its own skeleton and a light sampler
// that cross-fades clips. Sampling is done here (not AnimationMixer) because physics
// needs the animated pose as data before it decides what the bones really do.
import { Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

export async function loadFighterAsset(url) {
  const gltf = await new GLTFLoader().loadAsync(url);
  let mesh = null;
  gltf.scene.traverse(o => { if (o.isSkinnedMesh) mesh = o; });
  const bones = mesh.skeleton.bones;
  const names = bones.map(b => b.name);
  const parent = bones.map(b => names.indexOf(b.parent?.name));
  const local = bones.map(b => b.position.clone());
  const rest = [];
  local.forEach((p, i) => rest.push(parent[i] < 0 ? p.clone() : p.clone().add(rest[parent[i]])));
  const clips = {};
  for (const clip of gltf.animations) {
    const rot = new Array(names.length).fill(null); let hips = null, times = null;
    for (const t of clip.tracks) {
      const [node, prop] = t.name.split('.');
      const i = names.indexOf(node);
      if (i < 0) continue;
      times = t.times;
      if (prop === 'quaternion') rot[i] = t.values; else if (prop === 'position') hips = t.values;
    }
    clips[clip.name] = { name: clip.name, duration: clip.duration, times, rot, hips };
  }
  return { scene: gltf.scene, mesh, names, parent, local, rest, clips,
    parts: gltf.asset.extras?.parts ?? {}, instance: () => clone(gltf.scene) };
}

const qa = new Quaternion(), qb = new Quaternion();
export class ClipSampler {
  constructor(asset) {
    this.asset = asset;
    const n = asset.names.length;
    this.rot = Array.from({ length: n }, () => new Quaternion());
    this.hips = new Vector3().copy(asset.local[1]);
    this.fromRot = Array.from({ length: n }, () => new Quaternion());
    this.fromHips = new Vector3();
    this.clip = asset.clips.Guard; this.time = 0; this.speed = 1; this.loop = true; this.fade = 0; this.fadeLength = 0;
  }
  play(name, { loop = false, speed = 1, fade = 0.12, restart = true } = {}) {
    const clip = this.asset.clips[name];
    if (!restart && clip === this.clip) { this.speed = speed; this.loop = loop; return; }
    this.fromRot.forEach((q, i) => q.copy(this.rot[i])); this.fromHips.copy(this.hips);
    this.clip = clip; this.time = 0; this.speed = speed; this.loop = loop;
    this.fade = fade; this.fadeLength = fade;
  }
  get name() { return this.clip.name; }
  get progress() { return this.time / this.clip.duration; }
  get done() { return !this.loop && this.time >= this.clip.duration; }
  update(dt) {
    const c = this.clip;
    this.time += dt * this.speed;
    this.time = this.loop ? this.time % c.duration : Math.min(this.time, c.duration);
    const f = this.time / c.duration * (c.times.length - 1);
    const i = Math.min(c.times.length - 2, Math.floor(f)), t = f - i;
    this.fade = Math.max(0, this.fade - dt);
    const w = this.fadeLength ? this.fade / this.fadeLength : 0;
    for (let b = 1; b < this.rot.length; b++) {
      const v = c.rot[b];
      if (!v) continue;
      qa.fromArray(v, i * 4); qb.fromArray(v, i * 4 + 4);
      this.rot[b].slerpQuaternions(qa, qb, t);
      if (w > 0) this.rot[b].slerp(this.fromRot[b], w);
    }
    const h = c.hips;   // tracks hold the pelvis node's own translation
    this.hips.set(h[i * 3] + (h[i * 3 + 3] - h[i * 3]) * t, h[i * 3 + 1] + (h[i * 3 + 4] - h[i * 3 + 1]) * t,
      h[i * 3 + 2] + (h[i * 3 + 5] - h[i * 3 + 2]) * t);
    if (w > 0) this.hips.lerp(this.fromHips, w);
  }
}
