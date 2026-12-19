// Deterministic helpers: every random-looking thing in Summit Circuit comes
// from the seed in the URL (?seed=, default 20261219), so a screenshot, a
// replay and a judge's run all see exactly the same valley.

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const TAU = Math.PI * 2;

export function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

// Small integer hash -> [0,1). Stable across browsers and runs.
export function hash2(seed, x, y) {
  let h = (seed | 0) ^ Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Classic mulberry32 stream for one-off generation (trees, houses, clouds).
export function makeRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth value noise: hash the lattice corners, ease between them.
export function valueNoise(seed, x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(seed, xi, yi), b = hash2(seed, xi + 1, yi);
  const c = hash2(seed, xi, yi + 1), d = hash2(seed, xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

// Fractal sum of value noise, roughly in [0,1).
export function fbm(seed, x, y, octaves = 4) {
  let sum = 0, amp = 0.55, total = 0, fx = x, fy = y;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(seed + i * 101, fx, fy);
    total += amp;
    fx = fx * 2.03 + 17.3;
    fy = fy * 2.03 - 9.1;
    amp *= 0.52;
  }
  return sum / total;
}

export function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
