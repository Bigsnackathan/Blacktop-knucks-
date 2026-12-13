// Swept sphere (a fist) against capsules (body parts). Plain {x,y,z} points so it is unit-testable.
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const len = a => Math.hypot(a.x, a.y, a.z);
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

export function closestOnSegment(p, a, b) {
  const ab = sub(b, a); const d = dot(ab, ab);
  const t = d > 1e-9 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / d)) : 0;
  return lerp(a, b, t);
}

// Returns the first contact along the fist's path from `from` to `to`, or null.
export function sweepFist(from, to, radius, capsules) {
  const travel = len(sub(to, from));
  const steps = Math.min(12, Math.max(1, Math.ceil(travel / (radius * 0.6))));
  for (let i = 1; i <= steps; i++) {
    const p = lerp(from, to, i / steps);
    let best = null;
    for (const c of capsules) {
      const q = closestOnSegment(p, c.a, c.b);
      const d = sub(p, q); const dist = len(d);
      const depth = radius + c.r - dist;
      if (depth > 0 && (!best || depth > best.depth)) {
        const n = dist > 1e-6 ? { x: d.x / dist, y: d.y / dist, z: d.z / dist } : { x: 0, y: 0, z: 1 };
        best = { capsule: c, part: c.part, zone: c.zone, point: p, normal: n, depth };
      }
    }
    if (best) return best;
  }
  return null;
}

export const LEVELS = ['touch', 'light', 'medium', 'heavy'];
// Impact is an abstract 0..1.4 gameplay number. Only speed INTO the target counts.
export function scoreImpact({ velocity, normal, zone, power = 1, gloved = true, guardOpen = 1 }) {
  const into = -dot(velocity, normal);
  let impact = Math.max(0, Math.min(1.2, (into - 0.9) / 4)) * power * (gloved ? 1 : 1.12);
  if (zone === 'head') impact *= 1.15 * guardOpen;
  if (zone === 'arm') impact *= 0.18;           // caught on the guard
  if (zone === 'leg') impact *= 0.4;
  const level = impact < 0.08 ? 'touch' : impact < 0.3 ? 'light' : impact < 0.62 ? 'medium' : 'heavy';
  return { impact, level, speed: into, blocked: zone === 'arm' };
}
