// Summit Circuit — entry point. Wires the seeded valley, flight model,
// renderer, HUD, controls and sound together, and runs a fixed-step loop
// so the aeroplane behaves the same at any refresh rate.
//
// URL parameters: ?seed=<n> picks the valley (default 20261219);
// ?shot=flight|rings|landing|title freezes a composed scene for screenshots.

import { buildScenery } from './terrain.js';
import { newFlight, say, stepFlight } from './physics.js';
import { drawScene } from './render.js';
import { BUTTONS, drawHud, drawPause, drawResults, drawTitle } from './hud.js';
import { Controls } from './input.js';
import { SoundDeck } from './audio.js';
import { poseForShot } from './shots.js';

const W = 1280, H = 720;
const params = new URLSearchParams(window.location.search);
const seed = Number.parseInt(params.get('seed') || '20261219', 10) || 20261219;
const shotName = params.get('shot');

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
if (!ctx) document.body.classList.add('no-canvas');

const scenery = buildScenery(seed);
const controls = new Controls(canvas);
const sound = new SoundDeck();

let state = poseForShot(shotName) || newFlight({ airborne: true });
const frozen = Boolean(shotName && poseForShot(shotName));

function startFlight(airborne) {
  state = newFlight({ airborne });
  state.mode = 'flying';
  say(state, airborne
    ? 'Airborne over Summit Field — follow the gold ring'
    : 'Shift for throttle, pull up (W) at 60 kt', 'info', 4);
  sound.ensureStarted();
}

function handleAction(action) {
  if (frozen) return;
  sound.ensureStarted();
  if (action === 'confirm') {
    if (state.mode === 'title') startFlight(true);
    else if (state.mode === 'results') startFlight(true);
  } else if (action === 'takeoff-start') {
    if (state.mode === 'title' || state.mode === 'results') startFlight(false);
  } else if (action === 'restart') {
    if (state.mode !== 'title') startFlight(true);
  } else if (action === 'pause') {
    if (state.mode === 'flying') state.mode = 'paused';
    else if (state.mode === 'paused') state.mode = 'flying';
  } else if (action === 'camera' && state.mode === 'flying') {
    state.camera = state.camera === 'chase' ? 'cockpit' : state.camera === 'cockpit' ? 'top' : 'chase';
    say(state, `${state.camera[0].toUpperCase()}${state.camera.slice(1)} view`, 'info', 1.4);
  } else if (action === 'gear' && state.mode === 'flying') {
    if (state.onGround) say(state, 'Gear stays down on the ground', 'warn', 1.8);
    else {
      state.gearDown = !state.gearDown;
      say(state, state.gearDown ? 'Gear down' : 'Gear up — faster, but land carefully', 'info', 1.8);
    }
  } else if (action === 'flaps' && state.mode === 'flying') {
    state.flaps = !state.flaps;
    say(state, state.flaps ? 'Flaps down — slower, steadier' : 'Flaps up', 'info', 1.8);
  } else if (action === 'mute') {
    say(state, sound.toggleMute() ? 'Sound off' : 'Sound on', 'info', 1.4);
  }
}

// Buttons are drawn in logical 1280x720 coordinates; map clicks back.
canvas.addEventListener('click', (event) => {
  if (frozen) return;
  sound.ensureStarted();
  const rect = canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * W;
  const y = ((event.clientY - rect.top) / rect.height) * H;
  const hit = (b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  if (state.mode === 'title') {
    if (hit(BUTTONS.start)) startFlight(true);
    else if (hit(BUTTONS.takeoff)) startFlight(false);
  } else if (state.mode === 'results' && hit(BUTTONS.again)) {
    startFlight(true);
  }
});
window.addEventListener('keydown', () => sound.ensureStarted(), { once: true });

// Touch steering: drag anywhere to bank and pitch toward the finger,
// exactly like holding the mouse; a tap on the title/results screens
// presses the buttons through the click handler above.
canvas.addEventListener('touchstart', (event) => {
  sound.ensureStarted();
  if (state.mode === 'flying') {
    controls.mouseSteer = true;
    moveTouch(event);
  }
}, { passive: true });
canvas.addEventListener('touchmove', (event) => {
  if (controls.mouseSteer) {
    event.preventDefault();
    moveTouch(event);
  }
}, { passive: false });
canvas.addEventListener('touchend', () => { controls.mouseSteer = false; });
function moveTouch(event) {
  const touch = event.touches[0];
  if (!touch) return;
  const rect = canvas.getBoundingClientRect();
  controls.mouseX = Math.max(-1, Math.min(1, ((touch.clientX - rect.left) / rect.width) * 2 - 1));
  controls.mouseY = Math.max(-1, Math.min(1, ((touch.clientY - rect.top) / rect.height) * 2 - 1));
}

// Never let a hidden tab fly the aeroplane into a hillside.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.mode === 'flying' && !frozen) state.mode = 'paused';
});

function draw() {
  const cam = drawScene(ctx, W, H, state, seed, scenery);
  drawHud(ctx, W, H, state, cam);
  if (state.mode === 'title') drawTitle(ctx, W, H);
  else if (state.mode === 'paused') drawPause(ctx, W, H);
  else if (state.mode === 'results') drawResults(ctx, W, H, state);
}

const STEP = 1 / 120;
let accumulator = 0;
let lastTimestamp = null;

function frame(timestamp) {
  requestAnimationFrame(frame);
  if (lastTimestamp === null) lastTimestamp = timestamp;
  let frameTime = Math.min((timestamp - lastTimestamp) / 1000, 0.1);
  lastTimestamp = timestamp;

  for (const action of controls.takeActions()) handleAction(action);

  if (!frozen && state.mode === 'flying') {
    accumulator += frameTime;
    const axes = controls.axes();
    state.braking = axes.braking;
    let steps = 0;
    while (accumulator >= STEP && steps < 24) {
      const events = stepFlight(state, axes, STEP, seed);
      for (const event of events) sound.play(event);
      accumulator -= STEP;
      steps++;
      if (state.mode !== 'flying') break;
    }
    if (steps === 24) accumulator = 0; // tab was asleep; do not fast-forward
  } else if (!frozen && state.mode === 'title') {
    // A slow scenic drift behind the title screen.
    state.time += frameTime;
    state.heading += frameTime * 0.045;
    state.roll = Math.sin(state.time * 0.4) * 0.22;
    state.x += Math.sin(state.heading) * state.speed * frameTime * 0.55;
    state.z += Math.cos(state.heading) * state.speed * frameTime * 0.55;
    if (Math.hypot(state.x, state.z) > 2600) {
      state.heading += Math.PI;
      state.x *= 0.7;
      state.z *= 0.7;
    }
  }

  sound.updateEngine(state.throttle, state.speed, state.mode === 'flying');
  draw();
}

if (ctx) requestAnimationFrame(frame);
