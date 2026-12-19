// The valley: a seeded heightfield with a lake, two villages, forest and a
// grass airfield whose runway runs north-south through the middle.
// World units are metres. x is east, z is north, y is up.

import { clamp, fbm, hash2, lerp, makeRng } from './rng.js';

export const RUNWAY = { halfLength: 620, halfWidth: 34, elevation: 12 };
export const LAKE = { x: -2350, z: -1750, radius: 980, level: 7 };
export const VILLAGES = [
  { x: 980, z: -980, radius: 330, name: 'Millbrook' },
  { x: -1380, z: 760, radius: 300, name: 'Highfield' },
  { x: 1650, z: 1500, radius: 260, name: 'Summit Town' },
];

export function onRunway(x, z, pad = 0) {
  return Math.abs(x) <= RUNWAY.halfWidth + pad && Math.abs(z) <= RUNWAY.halfLength + pad;
}

// Distance from a point to the runway rectangle (0 when inside it).
function runwayDistance(x, z) {
  const dx = Math.max(0, Math.abs(x) - RUNWAY.halfWidth);
  const dz = Math.max(0, Math.abs(z) - RUNWAY.halfLength);
  return Math.hypot(dx, dz);
}

export function heightAt(seed, x, z) {
  // Rolling farmland in the middle, real mountains toward the rim.
  const rolling = fbm(seed, x / 1500 + 40, z / 1500 - 25, 4);
  const detail = fbm(seed + 7, x / 420, z / 420, 3);
  const rim = clamp((Math.hypot(x, z) - 2600) / 2600, 0, 1);
  let h = 14 + rolling * 120 + detail * 34 + rim * rim * (260 + rolling * 340);

  // Carve the lake basin and flatten its shore.
  const lakeD = Math.hypot(x - LAKE.x, z - LAKE.z);
  if (lakeD < LAKE.radius * 1.35) {
    const t = clamp((lakeD - LAKE.radius * 0.72) / (LAKE.radius * 0.63), 0, 1);
    h = lerp(2, h, t * t * (3 - 2 * t));
  }

  // Villages sit on gentle ground.
  for (const v of VILLAGES) {
    const d = Math.hypot(x - v.x, z - v.z);
    if (d < v.radius * 1.6) {
      const t = clamp((d - v.radius * 0.55) / (v.radius * 1.05), 0, 1);
      h = lerp(26 + detail * 8, h, t);
    }
  }

  // The airfield is graded flat, with a clear approach corridor at both
  // ends of the strip, blending out into the fields.
  const corridorDx = Math.max(0, Math.abs(x) - 150);
  const corridorDz = Math.max(0, Math.abs(z) - 1580);
  const rd = Math.hypot(corridorDx, corridorDz);
  if (rd < 560) {
    const t = clamp(rd / 560, 0, 1);
    h = lerp(RUNWAY.elevation, h, t * t * (3 - 2 * t));
  }
  return h;
}

// Colour of a terrain quad from its height, steepness and a patchwork tint
// that makes the farmland read as fields from the air.
export function groundColour(seed, x, z, h, slope) {
  const field = hash2(seed + 31, Math.floor(x / 340), Math.floor(z / 340));
  let r, g, b;
  if (Math.abs(x) < 320 && Math.abs(z) < 980 && h < 30) {
    // Mown airfield grass: alternating stripes either side of the strip.
    const stripe = Math.floor((z + 980) / 92) % 2 === 0;
    [r, g, b] = stripe ? [96, 162, 78] : [84, 148, 70];
  }
  else if (h < 10) { r = 196; g = 178; b = 128; }               // lakeshore sand
  else if (h < 90) {                                            // patchwork fields
    const palette = [
      [104, 164, 74], [126, 178, 80], [86, 148, 70],
      [168, 186, 92], [182, 166, 94], [92, 158, 96],
    ];
    [r, g, b] = palette[Math.floor(field * palette.length) % palette.length];
  } else if (h < 190) { r = 78; g = 138; b = 74; }              // wooded hills
  else if (h < 320) { r = 104; g = 118; b = 96; }               // high pasture / scree
  else if (h < 470) { r = 128; g = 126; b = 122; }              // rock
  else { r = 238; g = 242; b = 246; }                           // snow caps
  if (slope > 0.55 && h < 470) { r = lerp(r, 122, 0.55); g = lerp(g, 112, 0.55); b = lerp(b, 102, 0.55); }
  const shade = 0.92 + field * 0.14;
  return [r * shade, g * shade, b * shade];
}

// Scatter trees and houses once per seed. Positions are world-fixed, so the
// renderer just projects whatever is near the camera each frame.
export function buildScenery(seed) {
  const rng = makeRng(seed ^ 0x5eed);
  const trees = [];
  for (let i = 0; i < 2600; i++) {
    const x = (rng() - 0.5) * 9800;
    const z = (rng() - 0.5) * 9800;
    const h = heightAt(seed, x, z);
    if (h < 12 || h > 230) continue;
    if (runwayDistance(x, z) < 150) continue;
    if (Math.abs(x) < 105 && Math.abs(z) < 1500) continue; // keep the approach clear
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.radius * 0.98) continue;
    let inVillage = false;
    for (const v of VILLAGES) if (Math.hypot(x - v.x, z - v.z) < v.radius * 0.8) inVillage = true;
    if (inVillage && rng() < 0.75) continue;
    // Forest clumps: keep a tree only where the clump noise is high.
    if (fbm(seed + 55, x / 700, z / 700, 2) < 0.42 && rng() < 0.8) continue;
    trees.push({ x, z, y: h, size: 13 + rng() * 15, tone: rng() });
  }

  const houses = [];
  const roofTones = ['#b5523c', '#8a4a3a', '#c46a44', '#6e5548', '#a03d34'];
  const wallTones = ['#f2e4c8', '#e8d3ae', '#f6efe0', '#dfc9a4', '#efe0cc'];
  for (const v of VILLAGES) {
    const count = 46;
    for (let i = 0; i < count; i++) {
      const angle = rng() * Math.PI * 2;
      const dist = Math.pow(rng(), 0.6) * v.radius;
      const x = v.x + Math.cos(angle) * dist;
      const z = v.z + Math.sin(angle) * dist;
      houses.push({
        x, z, y: heightAt(seed, x, z),
        w: 22 + rng() * 20, d: 18 + rng() * 16, h: 12 + rng() * 12,
        rot: Math.floor(rng() * 4) * (Math.PI / 2) + (rng() - 0.5) * 0.3,
        roof: roofTones[Math.floor(rng() * roofTones.length)],
        wall: wallTones[Math.floor(rng() * wallTones.length)],
      });
    }
  }

  const clouds = [];
  for (let i = 0; i < 90; i++) {
    clouds.push({
      x: (rng() - 0.5) * 16000,
      z: (rng() - 0.5) * 16000,
      y: 620 + rng() * 420,
      size: 260 + rng() * 520,
      puffs: 4 + Math.floor(rng() * 4),
      seed: Math.floor(rng() * 100000),
    });
  }
  return { trees, houses, clouds };
}
