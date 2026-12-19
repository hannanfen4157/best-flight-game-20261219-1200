// The aeroplane itself, drawn as vector shapes: a red-and-cream low-wing
// tourer seen from behind and above in chase view, plus the cockpit
// dashboard for the inside view. No images anywhere.

function poly(ctx, points, fill) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

// Chase-view aeroplane centred at (cx, cy), nose pointing up-screen.
// `scale` is roughly the wingspan in pixels / 300.
export function drawAeroplane(ctx, cx, cy, scale, state) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(state.roll * 0.92);
  const squash = 1 - Math.abs(state.pitch) * 0.35;
  ctx.scale(scale, scale * squash);
  const t = state.time;

  // Main wing (drawn first, fuselage sits over its centre).
  const wingY = 6, wingHalf = 168;
  poly(ctx, [[-wingHalf, wingY + 26], [-46, wingY - 12], [46, wingY - 12], [wingHalf, wingY + 26],
             [wingHalf - 14, wingY + 44], [-wingHalf + 14, wingY + 44]], '#c0392b');
  // Cream wing bands and aileron lines.
  ctx.fillStyle = '#f6ead2';
  ctx.fillRect(-wingHalf + 34, wingY + 20, 30, 18);
  ctx.fillRect(wingHalf - 64, wingY + 20, 30, 18);
  ctx.strokeStyle = 'rgba(90,20,16,0.55)';
  ctx.lineWidth = 2;
  for (const sx of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(sx * 84, wingY + 2);
    ctx.lineTo(sx * (wingHalf - 22), wingY + 34);
    ctx.stroke();
    // Wingtip navigation lights: red left, green right.
    ctx.beginPath();
    ctx.arc(sx * (wingHalf - 6), wingY + 32, 5, 0, Math.PI * 2);
    ctx.fillStyle = sx < 0 ? '#ff4b3e' : '#38e07a';
    ctx.shadowColor = ctx.fillStyle;
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  // Flaps droop visibly when selected.
  if (state.flaps) {
    poly(ctx, [[-96, wingY + 42], [-48, wingY + 42], [-48, wingY + 58], [-96, wingY + 58]], '#922b21');
    poly(ctx, [[48, wingY + 42], [96, wingY + 42], [96, wingY + 58], [48, wingY + 58]], '#922b21');
  }

  // Tailplane and fin.
  poly(ctx, [[-64, 96], [-14, 82], [14, 82], [64, 96], [56, 108], [-56, 108]], '#c0392b');
  poly(ctx, [[-7, 108], [0, 48], [9, 108]], '#a93226');
  poly(ctx, [[-7, 108], [0, 66], [9, 108]], '#f6ead2');

  // Fuselage: a tapered body from spinner (top) to tail (bottom).
  const body = ctx.createLinearGradient(-34, 0, 34, 0);
  body.addColorStop(0, '#8e2f24');
  body.addColorStop(0.32, '#e05240');
  body.addColorStop(0.55, '#f0836f');
  body.addColorStop(1, '#8e2f24');
  ctx.beginPath();
  ctx.moveTo(0, -118);
  ctx.bezierCurveTo(30, -104, 36, -52, 30, -6);
  ctx.bezierCurveTo(24, 44, 13, 88, 5, 112);
  ctx.lineTo(-5, 112);
  ctx.bezierCurveTo(-13, 88, -24, 44, -30, -6);
  ctx.bezierCurveTo(-36, -52, -30, -104, 0, -118);
  ctx.fillStyle = body;
  ctx.fill();
  // Cream cheatline down the spine.
  ctx.beginPath();
  ctx.moveTo(0, -112);
  ctx.bezierCurveTo(9, -60, 8, 40, 3, 108);
  ctx.lineTo(-3, 108);
  ctx.bezierCurveTo(-8, 40, -9, -60, 0, -112);
  ctx.fillStyle = 'rgba(246,234,210,0.9)';
  ctx.fill();

  // Canopy with a sky reflection and a pilot silhouette.
  const canopy = ctx.createLinearGradient(0, -66, 0, 6);
  canopy.addColorStop(0, '#bfe6f7');
  canopy.addColorStop(0.55, '#4d84a8');
  canopy.addColorStop(1, '#274b63');
  ctx.beginPath();
  ctx.ellipse(0, -28, 19, 40, 0, 0, Math.PI * 2);
  ctx.fillStyle = canopy;
  ctx.fill();
  ctx.strokeStyle = 'rgba(30,40,50,0.7)';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -34, 9.5, 0, Math.PI * 2);           // pilot's head
  ctx.fillStyle = '#3a2e28';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-6, -46, 6, 16, -0.35, 0, Math.PI * 2); // glint
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fill();

  // Propeller blur at the nose: a translucent disc with two ghost blades.
  const propAlpha = 0.10 + state.throttle * 0.16;
  ctx.beginPath();
  ctx.ellipse(0, -118, 58, 13, 0, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(40,44,52,${propAlpha})`;
  ctx.fill();
  const bladeAngle = (t * (6 + state.throttle * 40)) % Math.PI;
  ctx.save();
  ctx.translate(0, -118);
  ctx.rotate(bladeAngle);
  ctx.fillStyle = `rgba(30,32,38,${0.25 + state.throttle * 0.3})`;
  ctx.fillRect(-56, -3, 112, 6);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(0, -118, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#f6ead2';
  ctx.fill();

  // Exhaust shimmer and gear legs.
  if (state.gearDown) {
    ctx.strokeStyle = '#2c2f36';
    ctx.lineWidth = 5;
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(sx * 30, 26);
      ctx.lineTo(sx * 44, 56);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(sx * 46, 62, 8, 12, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#1d1f24';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx * 46, 62, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = '#c8ccd2';
      ctx.fill();
    }
  }
  ctx.restore();
}

// Cockpit view: glareshield, panel with lit instruments, canopy pillars and
// the propeller arc. Gauges are drawn by hud.js; this is the furniture.
export function drawCockpitFrame(ctx, w, h, state) {
  // Propeller blur across the windscreen.
  const cx = w / 2, cy = h * 0.52;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, w * 0.30, h * 0.30, 0, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(35,38,45,${0.05 + state.throttle * 0.07})`;
  ctx.fill();
  const angle = (state.time * (5 + state.throttle * 34)) % Math.PI;
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.fillStyle = `rgba(25,27,32,${0.16 + state.throttle * 0.22})`;
  ctx.fillRect(-w * 0.30, -5, w * 0.60, 10);
  ctx.restore();

  // Nose cowling.
  const cowl = ctx.createLinearGradient(0, h * 0.58, 0, h * 0.78);
  cowl.addColorStop(0, '#d94f3d');
  cowl.addColorStop(1, '#8e2f24');
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.13, h);
  ctx.bezierCurveTo(cx - w * 0.11, h * 0.66, cx - w * 0.05, h * 0.60, cx, h * 0.595);
  ctx.bezierCurveTo(cx + w * 0.05, h * 0.60, cx + w * 0.11, h * 0.66, cx + w * 0.13, h);
  ctx.closePath();
  ctx.fillStyle = cowl;
  ctx.fill();

  // Instrument panel.
  const panelY = h * 0.80;
  const panel = ctx.createLinearGradient(0, panelY, 0, h);
  panel.addColorStop(0, '#33383f');
  panel.addColorStop(1, '#171a1f');
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, panelY + 34);
  ctx.quadraticCurveTo(w / 2, panelY - 42, w, panelY + 34);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fillStyle = panel;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,196,110,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, panelY + 34);
  ctx.quadraticCurveTo(w / 2, panelY - 42, w, panelY + 34);
  ctx.stroke();

  // Canopy pillars.
  ctx.fillStyle = '#22262d';
  poly(ctx, [[0, 0], [w * 0.055, 0], [w * 0.16, h * 0.84], [0, h * 0.9]], '#22262d');
  poly(ctx, [[w, 0], [w * 0.945, 0], [w * 0.84, h * 0.84], [w, h * 0.9]], '#22262d');
  ctx.fillRect(0, 0, w, 14);
}
