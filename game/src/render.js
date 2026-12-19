// The 3D-ish view: a perspective projection over a low-poly heightfield,
// drawn painter-style (far to near) on a plain 2D canvas. Sky, sun, clouds,
// terrain, lake, river, roads, runway, villages, forest, rings and finally
// the aeroplane. Everything is seeded, so a given pose always looks identical.

import { clamp, fbm, hash2, lerp } from './rng.js';
import { LAKE, RUNWAY, groundColour, heightAt } from './terrain.js';
import { RINGS, RING_RADIUS } from './physics.js';
import { drawAeroplane, drawCockpitFrame } from './aircraft.js';

export function makeCamera(state, w, h) {
  const backX = Math.sin(state.heading), backZ = Math.cos(state.heading);
  let px, py, pz, pitch;
  if (state.camera === 'cockpit') {
    px = state.x + backX * 3; py = state.y + 2.4; pz = state.z + backZ * 3;
    pitch = state.pitch;
  } else if (state.camera === 'top') {
    px = state.x - backX * 150; py = state.y + 540; pz = state.z - backZ * 150;
    pitch = -1.22;
  } else {
    px = state.x - backX * 48; py = state.y + 15; pz = state.z - backZ * 48;
    pitch = state.pitch * 0.62 - 0.05;
  }
  const cp = Math.cos(pitch);
  const f = [Math.sin(state.heading) * cp, Math.sin(pitch), Math.cos(state.heading) * cp];
  let r = [f[2], 0, -f[0]];
  const rl = Math.hypot(r[0], r[2]) || 1;
  r = [r[0] / rl, 0, r[2] / rl];
  const u = [
    f[1] * r[2] - f[2] * r[1],
    f[2] * r[0] - f[0] * r[2],
    f[0] * r[1] - f[1] * r[0],
  ];
  const focal = h * 0.92;
  function project(x, y, z, minDepth = 4) {
    const dx = x - px, dy = y - py, dz = z - pz;
    const cz = dx * f[0] + dy * f[1] + dz * f[2];
    if (cz < minDepth) return null;
    const cx = dx * r[0] + dy * r[1] + dz * r[2];
    const cy = dx * u[0] + dy * u[1] + dz * u[2];
    return { x: w / 2 + (cx / cz) * focal, y: h / 2 - (cy / cz) * focal, z: cz, s: focal / cz };
  }
  // Like project, but clamps depth so big ground polygons still fill the
  // bottom of the screen instead of vanishing behind the camera.
  function projectGround(x, y, z) {
    const dx = x - px, dy = y - py, dz = z - pz;
    let cz = dx * f[0] + dy * f[1] + dz * f[2];
    if (cz < -260) return null;
    cz = Math.max(cz, 26);
    const cx = dx * r[0] + dy * r[1] + dz * r[2];
    const cy = dx * u[0] + dy * u[1] + dz * u[2];
    return { x: w / 2 + (cx / cz) * focal, y: h / 2 - (cy / cz) * focal, z: cz, s: focal / cz };
  }
  return { px, py, pz, f, r, u, focal, project, projectGround };
}

function fogged(rgb, dist, fog) {
  const t = 1 - Math.exp(-dist / 4200);
  return `rgb(${Math.round(lerp(rgb[0], fog[0], t))},${Math.round(lerp(rgb[1], fog[1], t))},${Math.round(lerp(rgb[2], fog[2], t))})`;
}

function fillPoly(ctx, points, fill) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

export function drawScene(ctx, w, h, state, seed, scenery) {
  const cam = makeCamera(state, w, h);
  // Afternoon slides toward evening over the length of a flight.
  const dayT = clamp(state.elapsed / 300, 0, 1);
  const fog = [lerp(198, 232, dayT), lerp(226, 196, dayT), lerp(238, 178, dayT)];

  // --- sky, sun -----------------------------------------------------------
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.72);
  sky.addColorStop(0, dayT > 0.6 ? '#3a5f9e' : '#2e6cb5');
  sky.addColorStop(0.55, '#79b4dd');
  sky.addColorStop(1, `rgb(${fog[0]},${fog[1]},${fog[2]})`);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  const sunAz = 2.25 - dayT * 0.55;              // swings west as time passes
  const sunEl = 0.62 - dayT * 0.34;
  const sunDir = [Math.sin(sunAz) * Math.cos(sunEl), Math.sin(sunEl), Math.cos(sunAz) * Math.cos(sunEl)];
  const sunPoint = cam.project(cam.px + sunDir[0] * 9000, cam.py + sunDir[1] * 9000, cam.pz + sunDir[2] * 9000);
  if (sunPoint) {
    const glow = ctx.createRadialGradient(sunPoint.x, sunPoint.y, 4, sunPoint.x, sunPoint.y, 190);
    glow.addColorStop(0, 'rgba(255,246,200,0.95)');
    glow.addColorStop(0.18, 'rgba(255,224,150,0.55)');
    glow.addColorStop(1, 'rgba(255,214,140,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sunPoint.x - 200, sunPoint.y - 200, 400, 400);
    ctx.beginPath();
    ctx.arc(sunPoint.x, sunPoint.y, 30, 0, Math.PI * 2);
    ctx.fillStyle = '#fff6d8';
    ctx.fill();
  }

  // --- clouds -------------------------------------------------------------
  const cloudDraws = [];
  for (const cloud of scenery.clouds) {
    const driftX = cloud.x + state.time * 3.2;
    const p = cam.project(driftX, cloud.y, cloud.z, 60);
    if (!p || p.z > 13000 || p.z < 420) continue;
    if (p.x < -420 || p.x > w + 420 || p.y < -220 || p.y > h * 0.75) continue;
    cloudDraws.push({ cloud, p });
  }
  cloudDraws.sort((a, b) => b.p.z - a.p.z);
  for (const { cloud, p } of cloudDraws) {
    const width = clamp(cloud.size * p.s, 30, 430);
    const alpha = clamp(1.15 - p.z / 12000, 0.25, 0.92);
    ctx.fillStyle = `rgba(255,252,248,${alpha})`;
    for (let i = 0; i < cloud.puffs; i++) {
      const off = (hash2(cloud.seed, i, 3) - 0.5) * width * 0.85;
      const rise = (hash2(cloud.seed, i, 8) - 0.5) * width * 0.16;
      const rad = width * (0.16 + hash2(cloud.seed, i, 5) * 0.15);
      ctx.beginPath();
      ctx.ellipse(p.x + off, p.y + rise, rad, rad * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = `rgba(196,214,232,${alpha * 0.5})`;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + width * 0.07, width * 0.42, width * 0.075, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // --- distant mountain skyline -------------------------------------------
  // Two silhouette ridges beyond the terrain mesh, shaped by the seed and
  // the view azimuth, so the valley always sits inside recognisable peaks.
  const horizonPoint = cam.project(
    cam.px + Math.sin(state.heading) * 9000, cam.py,
    cam.pz + Math.cos(state.heading) * 9000, 100);
  const horizonY = horizonPoint ? horizonPoint.y : h * 0.52;
  for (const layer of [
    { lift: 118, colour: 'rgba(122,156,190,0.55)', freq: 2.6, seedOff: 900 },
    { lift: 74, colour: 'rgba(92,130,158,0.72)', freq: 4.1, seedOff: 1400 },
  ]) {
    ctx.beginPath();
    ctx.moveTo(-20, horizonY + 46);
    for (let sx = -20; sx <= w + 20; sx += 26) {
      const azimuth = state.heading + (sx - w / 2) / cam.focal;
      const peak = fbm(seed + layer.seedOff,
        Math.cos(azimuth) * layer.freq + 30, Math.sin(azimuth) * layer.freq - 12, 3);
      const y = horizonY + 18 - Math.pow(peak, 1.5) * layer.lift * 1.9;
      ctx.lineTo(sx, y);
    }
    ctx.lineTo(w + 20, horizonY + 46);
    ctx.closePath();
    ctx.fillStyle = layer.colour;
    ctx.fill();
  }

  // --- terrain mesh -------------------------------------------------------
  const step = 115, radius = 3900;
  const gx0 = Math.floor((state.x - radius) / step), gx1 = Math.ceil((state.x + radius) / step);
  const gz0 = Math.floor((state.z - radius) / step), gz1 = Math.ceil((state.z + radius) / step);
  const cols = gx1 - gx0 + 1;
  const heights = new Float32Array(cols * (gz1 - gz0 + 1));
  for (let gz = gz0; gz <= gz1; gz++) {
    for (let gx = gx0; gx <= gx1; gx++) {
      heights[(gz - gz0) * cols + (gx - gx0)] = heightAt(seed, gx * step, gz * step);
    }
  }
  const quads = [];
  for (let gz = gz0; gz < gz1; gz++) {
    for (let gx = gx0; gx < gx1; gx++) {
      const i = (gz - gz0) * cols + (gx - gx0);
      const h00 = heights[i], h10 = heights[i + 1], h01 = heights[i + cols], h11 = heights[i + cols + 1];
      const cx = (gx + 0.5) * step, cz = (gz + 0.5) * step;
      const cy = (h00 + h10 + h01 + h11) / 4;
      const centre = cam.project(cx, cy, cz, -400);
      if (!centre) continue;
      const depth = Math.hypot(cx - cam.px, cz - cam.pz);
      if (depth > radius + 700) continue;
      quads.push({ gx, gz, h00, h10, h01, h11, cx, cz, cy, depth });
    }
  }
  quads.sort((a, b) => b.depth - a.depth);
  for (const q of quads) {
    const x0 = q.gx * step, x1 = x0 + step, z0 = q.gz * step, z1 = z0 + step;
    const corners = [
      cam.projectGround(x0, q.h00, z0), cam.projectGround(x1, q.h10, z0),
      cam.projectGround(x1, q.h11, z1), cam.projectGround(x0, q.h01, z1),
    ];
    if (corners.some((c) => !c)) continue;
    // Cheap screen cull.
    const xs = corners.map((c) => c.x), ys = corners.map((c) => c.y);
    if (Math.max(...xs) < -80 || Math.min(...xs) > w + 80 || Math.max(...ys) < -80 || Math.min(...ys) > h + 80) continue;
    const slope = Math.max(Math.abs(q.h10 - q.h00), Math.abs(q.h01 - q.h00)) / step;
    // Sun shading from the east-facing slope gives the hills their modelling.
    const eastSlope = ((q.h10 + q.h11) - (q.h00 + q.h01)) / (2 * step);
    const rgb = groundColour(seed, q.cx, q.cz, q.cy, slope);
    const lit = clamp(1 - eastSlope * 0.55, 0.72, 1.22);
    fillPoly(ctx, corners, fogged([rgb[0] * lit, rgb[1] * lit, rgb[2] * lit], q.depth, fog));
  }

  drawLakeAndRiver(ctx, w, h, cam, seed, fog, state);
  drawRoads(ctx, cam, seed);
  drawRunway(ctx, w, h, cam, state);

  // --- trees, houses, airfield buildings (one depth-sorted pass) ----------
  const drawables = [];
  for (const tree of scenery.trees) {
    const dx = tree.x - cam.px, dz = tree.z - cam.pz;
    const dist = Math.hypot(dx, dz);
    if (dist > 3400) continue;
    const p = cam.project(tree.x, tree.y, tree.z, 12);
    if (!p || p.x < -60 || p.x > w + 60 || p.y < -80 || p.y > h + 40) continue;
    drawables.push({ kind: 'tree', tree, p, dist });
  }
  for (const house of scenery.houses) {
    const dist = Math.hypot(house.x - cam.px, house.z - cam.pz);
    if (dist > 3800) continue;
    const p = cam.project(house.x, house.y, house.z, 12);
    if (!p || p.x < -90 || p.x > w + 90 || p.y < -90 || p.y > h + 40) continue;
    drawables.push({ kind: 'house', house, p, dist });
  }
  drawables.sort((a, b) => b.dist - a.dist);
  for (const d of drawables) {
    if (d.kind === 'tree') drawTree(ctx, d.tree, d.p, fog);
    else drawBox(ctx, cam, d.house.x, d.house.z, d.house.y, d.house.w, d.house.d, d.house.h, d.house.rot, d.house.wall, d.house.roof, d.dist, fog);
  }
  // Control tower and hangars east of the strip.
  drawBox(ctx, cam, 150, -120, RUNWAY.elevation, 34, 34, 58, 0, '#e9e2d2', '#4a5a68', Math.hypot(150 - cam.px, -120 - cam.pz), fog);
  drawBox(ctx, cam, 190, 240, RUNWAY.elevation, 120, 70, 34, 0, '#b9c2c9', '#5d6d7a', Math.hypot(190 - cam.px, 240 - cam.pz), fog);
  drawBox(ctx, cam, 190, 430, RUNWAY.elevation, 120, 70, 34, 0, '#c4b49a', '#7a5c48', Math.hypot(190 - cam.px, 430 - cam.pz), fog);

  drawRings(ctx, w, h, cam, state);

  // --- aeroplane shadow ---------------------------------------------------
  const groundY = heightAt(seed, state.x, state.z);
  const shadow = cam.project(state.x, groundY + 1.5, state.z, 10);
  if (shadow && state.camera !== 'cockpit') {
    const agl = clamp(state.y - groundY, 0, 700);
    const size = clamp(shadow.s * 26, 6, 90);
    ctx.beginPath();
    ctx.ellipse(shadow.x, shadow.y, size, size * 0.32, -state.roll * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(24,38,26,${clamp(0.42 - agl / 1600, 0.06, 0.42)})`;
    ctx.fill();
  }

  // --- the aeroplane / cockpit -------------------------------------------
  if (state.camera === 'cockpit') {
    drawCockpitFrame(ctx, w, h, state);
  } else if (state.camera === 'top') {
    drawAeroplane(ctx, w / 2, h * 0.52, 0.72, state);
  } else if (state.mode === 'title') {
    // Offset right so the aeroplane sits beside the title panel.
    drawAeroplane(ctx, w * 0.735, h * 0.64, 0.98, state);
  } else {
    const bobY = Math.sin(state.time * 2.1) * 2.2;
    drawAeroplane(ctx, w / 2, h * 0.665 + bobY, 1.02, state);
  }
  return cam;
}

function drawTree(ctx, tree, p, fog) {
  const size = clamp(tree.size * p.s, 1.5, 64);
  if (size < 3) {
    ctx.fillStyle = fogged([52, 104, 58], p.z, fog);
    ctx.fillRect(p.x - 1, p.y - 2, 2, 3);
    return;
  }
  ctx.strokeStyle = '#5a4230';
  ctx.lineWidth = Math.max(1, size * 0.07);
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(p.x, p.y - size * 0.32);
  ctx.stroke();
  const greens = [[38, 92, 52], [48, 112, 58], [62, 128, 64], [44, 100, 70]];
  const base = greens[Math.floor(tree.tone * greens.length) % greens.length];
  for (let layer = 0; layer < 3; layer++) {
    const ly = p.y - size * (0.24 + layer * 0.24);
    const half = size * (0.34 - layer * 0.085);
    const top = ly - size * 0.42;
    const shade = 0.82 + layer * 0.14;
    fillPoly(ctx, [{ x: p.x - half, y: ly }, { x: p.x + half, y: ly }, { x: p.x, y: top }],
      fogged([base[0] * shade, base[1] * shade, base[2] * shade], p.z, fog));
  }
}

// A simple building: four walls and a roof, faces sorted far to near.
function drawBox(ctx, cam, cx, cz, baseY, width, depth, height, rot, wall, roof, dist, fog) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const corner = (lx, lz, y) => cam.projectGround(cx + lx * cos - lz * sin, y, cz + lx * sin + lz * cos);
  const hw = width / 2, hd = depth / 2;
  const b = [corner(-hw, -hd, baseY), corner(hw, -hd, baseY), corner(hw, hd, baseY), corner(-hw, hd, baseY)];
  const t = [corner(-hw, -hd, baseY + height), corner(hw, -hd, baseY + height),
             corner(hw, hd, baseY + height), corner(-hw, hd, baseY + height)];
  if (b.some((c) => !c) || t.some((c) => !c)) return;
  const faces = [];
  const shades = [0.78, 1.0, 0.88, 0.66];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    faces.push({ pts: [b[i], b[j], t[j], t[i]], colour: shadeHex(wall, shades[i]), depth: (b[i].z + b[j].z) / 2 });
  }
  faces.push({ pts: t, colour: roof, depth: Math.min(...t.map((c) => c.z)) - 1 });
  faces.sort((a, b2) => b2.depth - a.depth);
  const fogT = 1 - Math.exp(-dist / 4200);
  for (const face of faces) {
    fillPoly(ctx, face.pts, blendHex(face.colour, fog, fogT));
  }
  // Lit windows on the nearest wall when close enough to see them.
  if (dist < 900) {
    const near = faces[faces.length - 2];
    if (near) {
      ctx.fillStyle = 'rgba(255,214,140,0.9)';
      for (let i = 0; i < 3; i++) {
        const fx = lerp(near.pts[0].x, near.pts[1].x, 0.25 + i * 0.25);
        const fy = lerp(lerp(near.pts[0].y, near.pts[3].y, 0.55), lerp(near.pts[1].y, near.pts[2].y, 0.55), 0.25 + i * 0.25);
        const s = clamp(900 / dist, 1.5, 5);
        ctx.fillRect(fx - s / 2, fy - s / 2, s, s * 1.3);
      }
    }
  }
}

function shadeHex(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(((n >> 16) & 255) * factor, 0, 255);
  const g = clamp(((n >> 8) & 255) * factor, 0, 255);
  const b = clamp((n & 255) * factor, 0, 255);
  return [r, g, b];
}

function blendHex(colour, fog, t) {
  const rgb = Array.isArray(colour) ? colour : shadeHex(colour, 1);
  return `rgb(${Math.round(lerp(rgb[0], fog[0], t))},${Math.round(lerp(rgb[1], fog[1], t))},${Math.round(lerp(rgb[2], fog[2], t))})`;
}

function ribbon(ctx, cam, points, width, colour) {
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0, z0] = points[i];
    const [x1, y1, z1] = points[i + 1];
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * width / 2, nz = (dx / len) * width / 2;
    const corners = [
      cam.projectGround(x0 - nx, y0, z0 - nz), cam.projectGround(x0 + nx, y0, z0 + nz),
      cam.projectGround(x1 + nx, y1, z1 + nz), cam.projectGround(x1 - nx, y1, z1 - nz),
    ];
    if (corners.some((c) => !c)) continue;
    fillPoly(ctx, corners, colour);
  }
}

function drawLakeAndRiver(ctx, w, h, cam, seed, fog, state) {
  // Lake surface.
  const lakePts = [];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const p = cam.projectGround(LAKE.x + Math.cos(a) * LAKE.radius * 0.94, LAKE.level,
      LAKE.z + Math.sin(a) * LAKE.radius * 0.94);
    if (!p) { lakePts.length = 0; break; }
    lakePts.push(p);
  }
  if (lakePts.length) {
    const grad = ctx.createLinearGradient(0, h * 0.3, 0, h);
    grad.addColorStop(0, '#7fc4de');
    grad.addColorStop(1, '#2e7fa8');
    fillPoly(ctx, lakePts, grad);
    // Sun sparkle: short deterministic dashes on the water.
    ctx.strokeStyle = 'rgba(255,250,220,0.5)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 26; i++) {
      const a = hash2(seed, i, 41) * Math.PI * 2;
      const rr = Math.sqrt(hash2(seed, i, 42)) * LAKE.radius * 0.8;
      const p = cam.project(LAKE.x + Math.cos(a) * rr, LAKE.level + 0.5, LAKE.z + Math.sin(a) * rr, 30);
      if (!p) continue;
      const len = clamp(p.s * 26, 3, 42);
      ctx.beginPath();
      ctx.moveTo(p.x - len / 2, p.y);
      ctx.lineTo(p.x + len / 2, p.y);
      ctx.stroke();
    }
  }
  // River running from the lake toward Millbrook.
  const river = [];
  for (let i = 0; i <= 22; i++) {
    const t = i / 22;
    const x = lerp(LAKE.x + LAKE.radius * 0.8, 900, t) + Math.sin(t * 9) * 130;
    const z = lerp(LAKE.z + 260, -1050, t) + Math.cos(t * 7) * 110;
    river.push([x, Math.max(heightAt(seed, x, z), LAKE.level) + 1.6, z]);
  }
  ribbon(ctx, cam, river, 30, 'rgba(64,146,186,0.88)');
}

function drawRoads(ctx, cam, seed) {
  const road = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const x = lerp(70, 980, t) + Math.sin(t * 5) * 60;
    const z = lerp(-40, -980, t);
    road.push([x, heightAt(seed, x, z) + 1.4, z]);
  }
  ribbon(ctx, cam, road, 17, 'rgba(96,96,100,0.95)');
  const road2 = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const x = lerp(-70, -1380, t);
    const z = lerp(120, 760, t) + Math.sin(t * 4) * 70;
    road2.push([x, heightAt(seed, x, z) + 1.4, z]);
  }
  ribbon(ctx, cam, road2, 17, 'rgba(96,96,100,0.95)');
}

function drawRunway(ctx, w, h, cam, state) {
  const y = RUNWAY.elevation + 0.7;
  const hw = RUNWAY.halfWidth, hl = RUNWAY.halfLength;
  // Asphalt in segments so the far end fogs naturally.
  for (let z = -hl; z < hl; z += 124) {
    const corners = [
      cam.projectGround(-hw, y, z), cam.projectGround(hw, y, z),
      cam.projectGround(hw, y, z + 124), cam.projectGround(-hw, y, z + 124),
    ];
    if (corners.some((c) => !c)) continue;
    fillPoly(ctx, corners, '#3d4249');
  }
  // Edge lines and centreline dashes.
  const line = (x0, z0, x1, z1, width, colour) => ribbon(ctx, cam, [[x0, y + 0.25, z0], [x1, y + 0.25, z1]], width, colour);
  line(-hw + 2.5, -hl, -hw + 2.5, hl, 1.6, 'rgba(240,244,246,0.95)');
  line(hw - 2.5, -hl, hw - 2.5, hl, 1.6, 'rgba(240,244,246,0.95)');
  for (let z = -hl + 60; z < hl - 40; z += 92) line(0, z, 0, z + 46, 2.2, 'rgba(246,248,250,0.95)');
  // Threshold piano keys at both ends.
  for (const endZ of [-hl, hl]) {
    const dir = endZ < 0 ? 1 : -1;
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      line(i * 8.4, endZ + dir * 6, i * 8.4, endZ + dir * 52, 4.4, 'rgba(246,248,250,0.97)');
    }
    // Touchdown zone marks.
    for (const sx of [-11, 11]) line(sx, endZ + dir * 150, sx, endZ + dir * 205, 5, 'rgba(246,248,250,0.9)');
  }
  // Edge lights, glowing amber.
  for (let z = -hl; z <= hl; z += 103) {
    for (const sx of [-hw - 7, hw + 7]) {
      const p = cam.project(sx, y + 1.6, z, 14);
      if (!p) continue;
      const r = clamp(p.s * 1.5, 1.2, 5);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd98a';
      ctx.shadowColor = '#ffb84d';
      ctx.shadowBlur = 9;
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }
  // Approach lights leading in to the south threshold.
  for (let z = -hl - 45; z >= -hl - 330; z -= 57) {
    const p = cam.project(0, RUNWAY.elevation + 2.2, z, 14);
    if (!p) continue;
    ctx.beginPath();
    ctx.arc(p.x, p.y, clamp(p.s * 1.9, 1.6, 6.5), 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#cfe8ff';
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  for (const sx of [-26, 26]) {
    const p = cam.project(sx, RUNWAY.elevation + 2.2, -hl - 175, 14);
    if (!p) continue;
    ctx.beginPath();
    ctx.arc(p.x, p.y, clamp(p.s * 1.9, 1.6, 6.5), 0, Math.PI * 2);
    ctx.fillStyle = '#ff5040';
    ctx.shadowColor = '#ff5040';
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  // PAPI lights beside the south threshold: white/white = on glidepath.
  const glide = state.y - RUNWAY.elevation;
  const distToThreshold = Math.max(1, -hl - state.z);
  const onPath = glide / distToThreshold;
  for (let i = 0; i < 4; i++) {
    const p = cam.project(-hw - 20 - i * 7, y + 2, -hl + 90, 14);
    if (!p) continue;
    const white = onPath > 0.035 + i * 0.012;
    ctx.beginPath();
    ctx.arc(p.x, p.y, clamp(p.s * 1.7, 1.6, 6), 0, Math.PI * 2);
    ctx.fillStyle = white ? '#ffffff' : '#ff5040';
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = 10;
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  // Windsock: pole and an orange cone streaming with the wind.
  const sockBase = cam.project(-86, RUNWAY.elevation, -420, 14);
  const sockTop = cam.project(-86, RUNWAY.elevation + 17, -420, 14);
  if (sockBase && sockTop) {
    ctx.strokeStyle = '#e8ecef';
    ctx.lineWidth = Math.max(1, sockBase.s * 0.5);
    ctx.beginPath();
    ctx.moveTo(sockBase.x, sockBase.y);
    ctx.lineTo(sockTop.x, sockTop.y);
    ctx.stroke();
    const flutter = Math.sin(state.time * 6) * 0.14;
    const tipX = sockTop.x + (state.windX * 4 + 26) * sockTop.s * 0.32;
    const tipY = sockTop.y + (3 + flutter * 9) * sockTop.s * 0.32;
    fillPoly(ctx, [
      { x: sockTop.x, y: sockTop.y - 3 * sockTop.s * 0.32 },
      { x: sockTop.x, y: sockTop.y + 3 * sockTop.s * 0.32 },
      { x: tipX, y: tipY },
    ], '#f07f2e');
  }
}

function drawRings(ctx, w, h, cam, state) {
  const order = RINGS.map((ring, i) => ({
    ring, i,
    dist: Math.hypot(ring.x - cam.px, ring.z - cam.pz),
  })).sort((a, b) => b.dist - a.dist);

  for (const { ring, i } of order) {
    const isNext = i === state.nextRing && state.mode !== 'results';
    const done = i < state.nextRing;
    if (done && Math.hypot(ring.x - state.x, ring.z - state.z) < 300) continue;
    const centre = cam.project(ring.x, ring.y, ring.z, 18);
    if (!centre) continue;
    // Light column under the next ring so it can be found from anywhere.
    if (isNext) {
      const foot = cam.project(ring.x, ring.y - 300, ring.z, 18);
      if (foot) {
        const grad = ctx.createLinearGradient(0, centre.y, 0, foot.y);
        grad.addColorStop(0, 'rgba(255,196,64,0.30)');
        grad.addColorStop(1, 'rgba(255,196,64,0)');
        ctx.fillStyle = grad;
        const halfW = clamp(centre.s * 16, 3, 34);
        ctx.fillRect(centre.x - halfW, centre.y, halfW * 2, foot.y - centre.y);
      }
    }
    const ux = -ring.nz, uz = ring.nx;
    const pts = [];
    for (let k = 0; k <= 44; k++) {
      const a = (k / 44) * Math.PI * 2;
      const p = cam.project(
        ring.x + ux * Math.cos(a) * RING_RADIUS,
        ring.y + Math.sin(a) * RING_RADIUS,
        ring.z + uz * Math.cos(a) * RING_RADIUS, 10);
      if (!p) { pts.length = 0; break; }
      pts.push(p);
    }
    if (!pts.length) continue;
    if (isNext) {
      fillPoly(ctx, pts, 'rgba(255,205,84,0.10)');
    }
    const pulse = isNext ? 1 + Math.sin(state.time * 4.2) * 0.16 : 1;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
    ctx.strokeStyle = done ? 'rgba(96,220,140,0.26)' : isNext ? '#ffc93e' : 'rgba(84,214,232,0.75)';
    ctx.lineWidth = clamp(centre.s * 4.6 * pulse, 2.2, 20);
    ctx.shadowColor = isNext ? '#ffb300' : 'rgba(60,190,220,0.8)';
    ctx.shadowBlur = isNext ? 22 : 9;
    ctx.stroke();
    ctx.shadowBlur = 0;
    // Inner bright rim.
    ctx.strokeStyle = done ? 'rgba(200,255,220,0.5)' : 'rgba(255,252,235,0.9)';
    ctx.lineWidth = clamp(centre.s * 1.5, 1, 6);
    ctx.stroke();
    if (centre.z < 2600 && !done) {
      ctx.font = `700 ${clamp(centre.s * 17, 12, 30)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = isNext ? '#ffe9a8' : 'rgba(220,246,252,0.9)';
      ctx.shadowColor = 'rgba(10,30,50,0.8)';
      ctx.shadowBlur = 6;
      ctx.fillText(String(i + 1), centre.x, centre.y - RING_RADIUS * centre.s - 12);
      ctx.shadowBlur = 0;
    }
  }
}
