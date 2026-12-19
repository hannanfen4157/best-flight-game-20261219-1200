// Instruments and screens: compass tape, speed and altitude tapes, an
// artificial horizon, throttle and fuel bars, a moving map, objective
// guidance, and the title / pause / results panels. All drawn on the same
// canvas as the world, in a lit-glass style.

import { clamp, formatClock, lerp, wrapAngle } from './rng.js';
import { LAKE, RUNWAY, VILLAGES } from './terrain.js';
import { RINGS } from './physics.js';

export const BUTTONS = {
  start: { x: 92, y: 512, w: 300, h: 58, label: '▶  Start the circuit' },
  takeoff: { x: 408, y: 512, w: 300, h: 58, label: 'Take off from the runway' },
  again: { x: 490, y: 540, w: 300, h: 58, label: 'Fly again  (R)' },
};

const INK = '#eaf6ff';
const DIM = 'rgba(210,232,248,0.75)';
const GOLD = '#ffc93e';

function panel(ctx, x, y, w, h, radius = 14, alpha = 0.52) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fillStyle = `rgba(10,26,42,${alpha})`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(150,210,245,0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}

function text(ctx, str, x, y, size, colour = INK, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px system-ui, "Segoe UI", sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colour;
  ctx.shadowColor = 'rgba(4,18,32,0.75)';
  ctx.shadowBlur = 5;
  ctx.fillText(str, x, y);
  ctx.shadowBlur = 0;
}

export function drawHud(ctx, w, h, state, cam) {
  if (state.mode === 'title') return;
  const speedKt = state.speed * 1.944;
  const altFt = state.y * 3.281;
  const headingDeg = ((state.heading * 180 / Math.PI) % 360 + 360) % 360;

  drawCompass(ctx, w, headingDeg);
  if (state.camera === 'cockpit') {
    drawCockpitGauges(ctx, w, h, state, speedKt, altFt, headingDeg);
  } else {
    drawTape(ctx, 26, h * 0.30, 86, h * 0.40, speedKt, 20, 'KT', '#7fe0a8');
    drawTape(ctx, w - 112, h * 0.30, 86, h * 0.40, altFt, 500, 'FT', '#8fd0ff');
    drawHorizon(ctx, 96, h - 104, 62, state);
    drawBars(ctx, 176, h - 150, state);
  }
  drawMinimap(ctx, w - 118, h - 118, 92, state);
  drawScoreBlock(ctx, w, state);
  drawObjective(ctx, w, h, state, cam);
  drawReticle(ctx, w, h, state);

  if (state.messageTime > 0 && state.message) {
    const colours = { info: INK, good: '#8ff0ae', warn: '#ffb3a0' };
    panel(ctx, w / 2 - 300, 150, 600, 46, 23, 0.45);
    text(ctx, state.message, w / 2, 174, 22, colours[state.messageKind] || INK, 'center', 700);
  }
  if (state.stalled) {
    const blink = Math.sin(state.time * 10) > -0.2;
    if (blink) {
      panel(ctx, w / 2 - 130, h * 0.30, 260, 54, 12, 0.62);
      text(ctx, '⚠ STALL', w / 2, h * 0.30 + 28, 30, '#ff6a55', 'center', 800);
    }
  }
  if (state.fuel < 45 && state.mode === 'flying') {
    text(ctx, `LOW FUEL ${Math.ceil(state.fuel)}s`, w / 2, 218, 19, '#ffb84d', 'center', 800);
  }
  // Configuration readout, bottom centre.
  const config = [
    state.gearDown ? 'GEAR ▼' : 'GEAR ▲',
    state.flaps ? 'FLAPS' : null,
    state.braking ? 'BRAKE' : null,
    state.camera.toUpperCase(),
  ].filter(Boolean).join('   ·   ');
  text(ctx, config, w / 2, h - 24, 16, DIM, 'center', 700);
}

function drawCompass(ctx, w, headingDeg) {
  const cx = w / 2, y = 40, halfW = 270;
  panel(ctx, cx - halfW, 14, halfW * 2, 52, 12, 0.5);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(cx - halfW + 4, 16, halfW * 2 - 8, 48, 10);
  ctx.clip();
  const pxPerDeg = 3.4;
  for (let d = -90; d <= 90; d += 5) {
    const deg = Math.round((headingDeg + d) / 5) * 5;
    const offset = wrapAngle((deg - headingDeg) * Math.PI / 180) * 180 / Math.PI;
    const x = cx + offset * pxPerDeg;
    if (x < cx - halfW || x > cx + halfW) continue;
    const norm = ((deg % 360) + 360) % 360;
    const major = norm % 30 === 0;
    ctx.strokeStyle = major ? INK : DIM;
    ctx.lineWidth = major ? 2.2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(x, 58);
    ctx.lineTo(x, major ? 44 : 51);
    ctx.stroke();
    if (major) {
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[norm] || String(norm / 10).padStart(2, '0');
      text(ctx, label, x, 32, norm % 90 === 0 ? 20 : 15, norm === 0 ? GOLD : INK, 'center', 800);
    }
  }
  ctx.restore();
  // Lubber line and digital heading.
  ctx.beginPath();
  ctx.moveTo(cx - 9, 14);
  ctx.lineTo(cx + 9, 14);
  ctx.lineTo(cx, 27);
  ctx.closePath();
  ctx.fillStyle = GOLD;
  ctx.fill();
  panel(ctx, cx - 38, 62, 76, 30, 8, 0.62);
  text(ctx, `${String(Math.round(headingDeg)).padStart(3, '0')}°`, cx, 78, 19, INK, 'center', 800);
}

function drawTape(ctx, x, y, w, h, value, step, unit, accent) {
  panel(ctx, x, y, w, h, 14, 0.48);
  const cy = y + h / 2;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 3, y + 3, w - 6, h - 6, 12);
  ctx.clip();
  const pxPerUnit = (h * 0.42) / step;
  const first = Math.floor((value - step * 2.2) / step) * step;
  for (let v = first; v < value + step * 2.4; v += step / 2) {
    if (v < 0) continue;
    const ty = cy - (v - value) * pxPerUnit;
    const major = Math.abs(v / step - Math.round(v / step)) < 0.01;
    ctx.strokeStyle = major ? INK : DIM;
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x + w - (major ? 26 : 16), ty);
    ctx.lineTo(x + w - 6, ty);
    ctx.stroke();
    if (major && Math.abs(v - value) > step * 0.62) text(ctx, String(Math.round(v)), x + 10, ty, 16, DIM, 'left', 600);
  }
  ctx.restore();
  // Current value window.
  panel(ctx, x + 6, cy - 24, w - 12, 48, 9, 0.78);
  text(ctx, String(Math.round(value)), x + w / 2, cy - 7, 27, accent, 'center', 800);
  text(ctx, unit, x + w / 2, cy + 15, 13, DIM, 'center', 700);
}

function drawHorizon(ctx, cx, cy, radius, state) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-state.roll);
  const pitchPx = clamp(state.pitch * radius * 1.5, -radius, radius);
  ctx.fillStyle = '#3f8fd2';
  ctx.fillRect(-radius * 1.6, -radius * 1.6 + pitchPx, radius * 3.2, radius * 1.6);
  ctx.fillStyle = '#8a6a44';
  ctx.fillRect(-radius * 1.6, pitchPx, radius * 3.2, radius * 1.6);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-radius * 1.6, pitchPx - 1.5, radius * 3.2, 3);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1.6;
  for (const p of [-20, -10, 10, 20]) {
    const yy = pitchPx - p * radius / 34;
    const half = p % 20 === 0 ? 22 : 13;
    ctx.beginPath();
    ctx.moveTo(-half, yy);
    ctx.lineTo(half, yy);
    ctx.stroke();
  }
  ctx.restore();
  // Fixed aeroplane symbol and bezel.
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 34, cy);
  ctx.lineTo(cx - 10, cy);
  ctx.lineTo(cx - 10, cy + 8);
  ctx.moveTo(cx + 34, cy);
  ctx.lineTo(cx + 10, cy);
  ctx.lineTo(cx + 10, cy + 8);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 3.4, 0, Math.PI * 2);
  ctx.fillStyle = GOLD;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(190,225,250,0.65)';
  ctx.lineWidth = 3;
  ctx.stroke();
  text(ctx, 'ATTITUDE', cx, cy + radius + 15, 12, DIM, 'center', 700);
}

function drawBars(ctx, x, y, state) {
  const bar = (label, frac, colour, yy, valueText) => {
    text(ctx, label, x, yy, 13, DIM, 'left', 700);
    panel(ctx, x + 78, yy - 9, 150, 18, 9, 0.5);
    ctx.beginPath();
    ctx.roundRect(x + 81, yy - 6, 144 * clamp(frac, 0, 1), 12, 6);
    ctx.fillStyle = colour;
    ctx.fill();
    text(ctx, valueText, x + 240, yy, 14, INK, 'left', 700);
  };
  bar('THROTTLE', state.throttle, '#ffb84d', y, `${Math.round(state.throttle * 100)}%`);
  bar('FUEL', state.fuel / 260, state.fuel < 45 ? '#ff6a55' : '#7fe0a8', y + 30, `${Math.ceil(state.fuel)}s`);
  const vsFpm = Math.round(state.verticalSpeed * 196.85);
  bar('CLIMB', clamp(0.5 + state.verticalSpeed / 24, 0, 1), '#8fd0ff', y + 60,
    `${vsFpm >= 0 ? '+' : ''}${vsFpm} fpm`);
}

function drawMinimap(ctx, cx, cy, radius, state) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = 'rgba(16,44,40,0.78)';
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  const scale = radius / 3100;
  const mx = (x) => cx + x * scale;
  const my = (z) => cy - z * scale;
  // Lake, villages, runway.
  ctx.beginPath();
  ctx.ellipse(mx(LAKE.x), my(LAKE.z), LAKE.radius * scale, LAKE.radius * scale, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(84,168,214,0.85)';
  ctx.fill();
  ctx.fillStyle = 'rgba(246,222,170,0.9)';
  for (const v of VILLAGES) {
    ctx.beginPath();
    ctx.arc(mx(v.x), my(v.z), 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#e8f2f8';
  ctx.fillRect(mx(0) - 2.5, my(RUNWAY.halfLength), 5, RUNWAY.halfLength * 2 * scale);
  // Circuit line and rings.
  ctx.strokeStyle = 'rgba(130,220,245,0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  RINGS.forEach((ring, i) => {
    if (i === 0) ctx.moveTo(mx(ring.x), my(ring.z));
    else ctx.lineTo(mx(ring.x), my(ring.z));
  });
  ctx.stroke();
  RINGS.forEach((ring, i) => {
    const isNext = i === state.nextRing;
    ctx.beginPath();
    ctx.arc(mx(ring.x), my(ring.z), isNext ? 8 : 5, 0, Math.PI * 2);
    ctx.fillStyle = i < state.nextRing ? '#57d98a' : isNext ? GOLD : '#54d6e8';
    ctx.fill();
    text(ctx, String(i + 1), mx(ring.x), my(ring.z) + 0.5, isNext ? 11 : 8, '#10222f', 'center', 800);
  });
  // The aeroplane.
  ctx.save();
  ctx.translate(mx(state.x), my(state.z));
  ctx.rotate(state.heading);
  ctx.beginPath();
  ctx.moveTo(0, -11);
  ctx.lineTo(8, 8);
  ctx.lineTo(0, 4);
  ctx.lineTo(-8, 8);
  ctx.closePath();
  ctx.fillStyle = '#ff5a47';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.4;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(170,220,250,0.6)';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  text(ctx, 'N', cx, cy - radius + 14, 15, GOLD, 'center', 800);
}

function drawScoreBlock(ctx, w, state) {
  panel(ctx, w - 252, 14, 228, 86, 14, 0.52);
  text(ctx, 'SCORE', w - 232, 36, 13, DIM, 'left', 700);
  text(ctx, state.score.toLocaleString('en-GB'), w - 44, 38, 30, GOLD, 'right', 800);
  text(ctx, `Rings ${state.ringsDone}/${RINGS.length}`, w - 232, 72, 17, INK, 'left', 700);
  text(ctx, formatClock(state.elapsed), w - 44, 72, 17, INK, 'right', 700);
  if (state.combo >= 2) {
    panel(ctx, w - 216, 108, 156, 34, 17, 0.55);
    text(ctx, `COMBO ×${state.combo}`, w - 138, 126, 18, '#8ff0ae', 'center', 800);
  }
  panel(ctx, 24, 14, 218, 86, 14, 0.52);
  const objective = state.nextRing < RINGS.length
    ? `Fly through ring ${state.nextRing + 1}`
    : 'Land on the runway';
  text(ctx, 'OBJECTIVE', 44, 36, 13, DIM, 'left', 700);
  text(ctx, objective, 44, 64, 19, INK, 'left', 750);
  text(ctx, `Wind ${Math.round(Math.hypot(state.windX, state.windZ) * 1.944)} kt`, 44, 88, 14, DIM, 'left', 600);
}

function drawObjective(ctx, w, h, state, cam) {
  const target = state.nextRing < RINGS.length
    ? RINGS[state.nextRing]
    : { x: 0, y: RUNWAY.elevation + 40, z: -RUNWAY.halfLength };
  const dx = target.x - state.x, dz = target.z - state.z;
  const dist = Math.hypot(dx, dz);
  const bearing = Math.atan2(dx, dz);
  const relative = wrapAngle(bearing - state.heading);
  // Direction arrow under the compass.
  const cx = w / 2, cy = 128;
  ctx.save();
  ctx.translate(cx - 150, cy);
  ctx.rotate(relative);
  ctx.beginPath();
  ctx.moveTo(0, -15);
  ctx.lineTo(10, 10);
  ctx.lineTo(0, 4);
  ctx.lineTo(-10, 10);
  ctx.closePath();
  ctx.fillStyle = GOLD;
  ctx.shadowColor = 'rgba(255,170,0,0.8)';
  ctx.shadowBlur = 10;
  ctx.fill();
  ctx.restore();
  const distText = dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`;
  text(ctx, distText, cx - 118, cy, 17, INK, 'left', 750);

  // Edge marker when the target is off-screen.
  const p = cam.project(target.x, target.y, target.z, 10);
  const onScreen = p && p.x > 70 && p.x < w - 70 && p.y > 90 && p.y < h - 70;
  if (!onScreen) {
    const ex = clamp(p ? p.x : cx + Math.sin(relative) * 900, 64, w - 64);
    const ey = clamp(p ? p.y : h / 2 - Math.cos(relative) * 300, 120, h - 110);
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(relative);
    ctx.beginPath();
    ctx.moveTo(0, -20);
    ctx.lineTo(14, 14);
    ctx.lineTo(0, 6);
    ctx.lineTo(-14, 14);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,201,62,0.92)';
    ctx.shadowColor = 'rgba(255,170,0,0.9)';
    ctx.shadowBlur = 14;
    ctx.fill();
    ctx.restore();
  }
}

function drawReticle(ctx, w, h, state) {
  const cx = w / 2, cy = h * 0.46;
  ctx.strokeStyle = 'rgba(234,246,255,0.85)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(cx, cy, 17, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 34, cy); ctx.lineTo(cx - 22, cy);
  ctx.moveTo(cx + 22, cy); ctx.lineTo(cx + 34, cy);
  ctx.moveTo(cx, cy - 34); ctx.lineTo(cx, cy - 22);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 2.6, 0, Math.PI * 2);
  ctx.fillStyle = GOLD;
  ctx.fill();
  if (state.camera !== 'cockpit') {
    // Flight-path marker, offset by pitch and bank.
    const fx = cx + Math.sin(state.roll) * 46;
    const fy = cy - state.pitch * 150;
    ctx.strokeStyle = '#7fe0a8';
    ctx.beginPath();
    ctx.arc(fx, fy, 9, 0, Math.PI * 2);
    ctx.moveTo(fx - 20, fy); ctx.lineTo(fx - 10, fy);
    ctx.moveTo(fx + 10, fy); ctx.lineTo(fx + 20, fy);
    ctx.stroke();
  }
}

function drawCockpitGauges(ctx, w, h, state, speedKt, altFt, headingDeg) {
  const cy = h * 0.905, r = 52;
  const gauge = (cx, label, value, drawNeedle) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#10151c';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,130,0.75)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
      ctx.strokeStyle = INK;
      ctx.lineWidth = i % 5 === 0 ? 2.4 : 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12));
      ctx.lineTo(cx + Math.cos(a) * (r - 5), cy + Math.sin(a) * (r - 5));
      ctx.stroke();
    }
    drawNeedle(cx);
    text(ctx, label, cx, cy + 26, 12, DIM, 'center', 700);
    text(ctx, value, cx, cy + 10, 17, GOLD, 'center', 800);
  };
  const needle = (cx, frac) => {
    const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
    ctx.strokeStyle = '#ff8a5c';
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * (r - 15), cy + Math.sin(a) * (r - 15));
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#e8ecef';
    ctx.fill();
  };
  drawHorizon(ctx, w / 2 - 300, cy, 56, state);
  gauge(w / 2 - 160, 'AIRSPEED KT', String(Math.round(speedKt)), (cx) => needle(cx, speedKt / 220));
  gauge(w / 2 - 20, 'ALTITUDE FT', String(Math.round(altFt)), (cx) => needle(cx, (altFt % 1000) / 1000));
  gauge(w / 2 + 120, 'HEADING', `${String(Math.round(headingDeg)).padStart(3, '0')}°`, (cx) => needle(cx, headingDeg / 360));
  gauge(w / 2 + 260, 'THROTTLE', `${Math.round(state.throttle * 100)}%`, (cx) => needle(cx, state.throttle));
}

function drawButton(ctx, button, primary) {
  const grad = ctx.createLinearGradient(0, button.y, 0, button.y + button.h);
  if (primary) { grad.addColorStop(0, '#ffb84d'); grad.addColorStop(1, '#e07f1f'); }
  else { grad.addColorStop(0, 'rgba(28,64,96,0.92)'); grad.addColorStop(1, 'rgba(14,38,60,0.92)'); }
  ctx.beginPath();
  ctx.roundRect(button.x, button.y, button.w, button.h, 16);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = primary ? '#ffe1a8' : 'rgba(150,210,245,0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, button.label, button.x + button.w / 2, button.y + button.h / 2 + 1, 21,
    primary ? '#3a2005' : INK, 'center', 800);
}

export function drawTitle(ctx, w, h) {
  const shade = ctx.createLinearGradient(0, 0, w * 0.78, 0);
  shade.addColorStop(0, 'rgba(7,24,42,0.82)');
  shade.addColorStop(0.72, 'rgba(7,24,42,0.48)');
  shade.addColorStop(1, 'rgba(7,24,42,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);

  text(ctx, 'SUMMIT', 92, 118, 86, '#ffffff', 'left', 900);
  text(ctx, 'CIRCUIT', 92, 198, 86, GOLD, 'left', 900);
  text(ctx, 'Ten rings over the valley, then bring her home.', 96, 252, 24, INK, 'left', 600);
  text(ctx, 'Thread the gold rings in order — centre hits build your combo —', 96, 292, 19, DIM, 'left', 500);
  text(ctx, 'watch the fuel, mind the stall, and grease the landing.', 96, 320, 19, DIM, 'left', 500);

  const controls = [
    ['W / S or ↑ ↓', 'pitch'], ['A / D or ← →', 'bank & turn'],
    ['Shift / Ctrl', 'throttle'], ['Q / E', 'rudder'],
    ['F flaps · G gear · B brake', ''], ['C camera · P pause · M mute', ''],
    ['Hold mouse', 'move to steer'],
  ];
  panel(ctx, 92, 352, 616, 138, 16, 0.5);
  controls.forEach(([keys, what], i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = 118 + col * 308, y = 378 + row * 30;
    text(ctx, keys, x, y, 16.5, GOLD, 'left', 750);
    if (what) text(ctx, what, x + 150, y, 16.5, INK, 'left', 550);
  });
  drawButton(ctx, BUTTONS.start, true);
  drawButton(ctx, BUTTONS.takeoff, false);
  text(ctx, 'Enter starts airborne · T starts on the runway', 92, 606, 16, DIM, 'left', 600);
}

export function drawPause(ctx, w, h) {
  ctx.fillStyle = 'rgba(6,18,32,0.62)';
  ctx.fillRect(0, 0, w, h);
  panel(ctx, w / 2 - 270, h / 2 - 190, 540, 380, 22, 0.85);
  text(ctx, 'PAUSED', w / 2, h / 2 - 128, 46, '#ffffff', 'center', 900);
  const lines = [
    'W/S pitch · A/D bank · Shift/Ctrl throttle',
    'Q/E rudder · F flaps · G gear · B brake',
    'C camera (chase / cockpit / top) · M mute',
    'Hold the mouse button and move to steer.',
    'Fly the gold ring next; land on the runway',
    'after ring 10 for the big bonus.',
  ];
  lines.forEach((line, i) => text(ctx, line, w / 2, h / 2 - 58 + i * 34, 19, i < 4 ? INK : DIM, 'center', 550));
  text(ctx, 'P or Esc to resume · R to restart', w / 2, h / 2 + 148, 19, GOLD, 'center', 750);
}

export function drawResults(ctx, w, h, state) {
  ctx.fillStyle = 'rgba(6,18,32,0.55)';
  ctx.fillRect(0, 0, w, h);
  panel(ctx, w / 2 - 320, 96, 640, 420, 24, 0.88);
  const outcome = state.outcome || { title: 'Flight over', detail: '', grade: '—' };
  text(ctx, outcome.title, w / 2, 158, 44, '#ffffff', 'center', 900);
  // Grade badge.
  ctx.beginPath();
  ctx.arc(w / 2, 248, 46, 0, Math.PI * 2);
  const grad = ctx.createRadialGradient(w / 2 - 14, 232, 6, w / 2, 248, 48);
  grad.addColorStop(0, '#ffe9a8');
  grad.addColorStop(1, '#e09a1f');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = '#fff3cf';
  ctx.lineWidth = 3;
  ctx.stroke();
  text(ctx, outcome.grade, w / 2, 250, 52, '#4a2c04', 'center', 900);
  text(ctx, outcome.detail, w / 2, 326, 18.5, INK, 'center', 550);

  const stats = [
    ['Score', state.score.toLocaleString('en-GB')],
    ['Rings', `${state.ringsDone} / ${RINGS.length}`],
    ['Best combo', `×${state.bestCombo}`],
    ['Time', formatClock(state.elapsed)],
    ['Landing bonus', state.landedBonus ? `+${state.landedBonus.toLocaleString('en-GB')}` : '—'],
  ];
  stats.forEach(([label, value], i) => {
    const x = w / 2 - 256 + i * 128;
    text(ctx, label.toUpperCase(), x, 392, 12.5, DIM, 'center', 700);
    text(ctx, value, x, 424, 25, i === 0 ? GOLD : INK, 'center', 800);
  });
  drawButton(ctx, BUTTONS.again, true);
}
