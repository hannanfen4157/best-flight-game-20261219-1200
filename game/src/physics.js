// Flight model and game rules for Summit Circuit. Deliberately forgiving:
// a gentle arcade aeroplane that stalls, lands and crashes honestly, but
// never spins or fights the player.

import { clamp, lerp, wrapAngle } from './rng.js';
import { RUNWAY, heightAt, onRunway } from './terrain.js';

export const RING_RADIUS = 58;

// The circuit: a loop around the valley that ends lined up with the runway,
// so the last leg is the landing approach.
export const RINGS = [
  { x: 0, y: 330, z: -720 },
  { x: 760, y: 390, z: 160 },
  { x: 1560, y: 310, z: 1120 },
  { x: 620, y: 460, z: 1980 },
  { x: -720, y: 390, z: 2180 },
  { x: -1660, y: 320, z: 1240 },
  { x: -1980, y: 430, z: -60 },
  { x: -1180, y: 330, z: -1280 },
  { x: -260, y: 250, z: -2050 },
  { x: 0, y: 190, z: -1420 },
].map((ring, i, all) => {
  const prev = all[(i + all.length - 1) % all.length];
  const next = all[(i + 1) % all.length];
  const dx = next.x - prev.x, dz = next.z - prev.z;
  const len = Math.hypot(dx, dz) || 1;
  return { ...ring, nx: dx / len, nz: dz / len };
});

export function newFlight({ airborne = true } = {}) {
  return {
    mode: 'title',            // title | flying | paused | results
    time: 0,
    // aeroplane state
    x: 0, y: airborne ? 318 : RUNWAY.elevation + 3, z: airborne ? -1480 : -520,
    heading: 0, pitch: airborne ? 0.02 : 0, roll: 0,
    speed: airborne ? 58 : 0, throttle: airborne ? 0.72 : 0,
    verticalSpeed: 0, onGround: !airborne,
    gearDown: true, flaps: false, braking: false,
    camera: 'chase',          // chase | cockpit | top
    // game state
    score: 0, combo: 0, bestCombo: 0, ringsDone: 0, nextRing: 0,
    fuel: 260, elapsed: 0, started: airborne,
    message: '', messageTime: 0, messageKind: 'info',
    outcome: null,            // { title, detail, grade }
    stalled: false, windX: 0, windZ: 0,
    prevRingSide: null,
    landedBonus: 0,
  };
}

export function say(state, text, kind = 'info', seconds = 2.6) {
  state.message = text;
  state.messageKind = kind;
  state.messageTime = seconds;
}

// Advance the flight by dt seconds. `input` carries smoothed control axes
// in [-1,1] plus toggles handled by the caller. Returns event names the
// caller turns into sound ('ring', 'miss', 'crash', 'landed', 'stall').
export function stepFlight(state, input, dt, seed) {
  const events = [];
  if (state.mode !== 'flying') return events;
  state.time += dt;
  state.elapsed += dt;
  state.messageTime = Math.max(0, state.messageTime - dt);

  // Fuel burns with throttle; running dry leaves a glide, not a brick.
  if (state.started) state.fuel = Math.max(0, state.fuel - dt * (0.55 + state.throttle * 0.9));

  // --- controls -----------------------------------------------------------
  state.throttle = clamp(state.throttle + input.throttleDelta * dt, 0, 1);
  if (state.fuel <= 0) state.throttle = 0;

  const rollTarget = input.roll * 1.05;                    // max ~60 degrees of bank
  state.roll = lerp(state.roll, rollTarget, 1 - Math.exp(-dt * 3.2));
  if (Math.abs(input.roll) < 0.05 && !state.onGround) {
    state.roll = lerp(state.roll, 0, 1 - Math.exp(-dt * 0.9)); // wings level themselves
  }
  const pitchTarget = input.pitch * 0.42;                  // max ~24 degrees
  state.pitch = lerp(state.pitch, pitchTarget, 1 - Math.exp(-dt * 2.6));

  // --- airspeed -----------------------------------------------------------
  const drag = 0.0006 * state.speed * state.speed + 0.045 * state.speed
    + (state.gearDown ? 0.55 : 0) + (state.flaps ? 0.8 : 0)
    + (state.braking && state.onGround ? 6.5 : 0);
  const thrust = state.throttle * 9.5;
  const gravityAlongPath = Math.sin(state.pitch) * 9.8;
  state.speed = clamp(state.speed + (thrust - drag - gravityAlongPath) * dt, 0, 118);

  // Stall: too slow with the nose up. The nose drops and the wing sinks
  // until speed builds again; flaps lower the stall speed.
  const stallSpeed = state.flaps ? 19 : 24;
  const wasStalled = state.stalled;
  state.stalled = !state.onGround && state.speed < stallSpeed;
  if (state.stalled) {
    state.pitch = lerp(state.pitch, -0.34, 1 - Math.exp(-dt * 2.2));
    if (!wasStalled) { say(state, 'STALL — nose down, add power', 'warn', 2.2); events.push('stall'); }
  }

  // --- heading and position ----------------------------------------------
  if (!state.onGround && state.speed > 4) {
    const turnRate = (Math.tan(clamp(state.roll, -1.1, 1.1)) * 9.8) / Math.max(state.speed, 18);
    state.heading = wrapAngle(state.heading + (turnRate + input.rudder * 0.22) * dt);
  } else if (state.onGround && state.speed > 2) {
    state.heading = wrapAngle(state.heading + input.rudder * 0.35 * dt * clamp(state.speed / 22, 0, 1));
  }

  // Gusty valley wind, deterministic in time so screenshots never change.
  state.windX = Math.sin(state.time * 0.23 + seed % 7) * 2.6 + Math.sin(state.time * 0.71) * 1.1;
  state.windZ = Math.cos(state.time * 0.19 + seed % 5) * 2.2;

  const fx = Math.sin(state.heading), fz = Math.cos(state.heading);
  const climb = Math.sin(state.pitch) * state.speed - (state.stalled ? 7.5 : 0);
  state.verticalSpeed = state.onGround ? 0 : climb;
  state.x += (fx * Math.cos(state.pitch) * state.speed + state.windX) * dt;
  state.z += (fz * Math.cos(state.pitch) * state.speed + state.windZ) * dt;
  if (!state.onGround) state.y += climb * dt;

  // Keep the player in the valley with a soft, honest boundary.
  const distFromCentre = Math.hypot(state.x, state.z);
  if (distFromCentre > 6200) {
    const push = (distFromCentre - 6200) / distFromCentre;
    state.x -= state.x * push;
    state.z -= state.z * push;
    if (state.messageTime <= 0) say(state, 'Turn back — the circuit is over the valley', 'warn', 2.4);
  }

  // --- ground contact -----------------------------------------------------
  const groundY = onRunway(state.x, state.z, 6) ? RUNWAY.elevation : heightAt(seed, state.x, state.z);
  const floorY = groundY + 3;
  if (state.onGround) {
    state.y = floorY;
    state.pitch = lerp(state.pitch, 0, 1 - Math.exp(-dt * 4));
    state.roll = lerp(state.roll, 0, 1 - Math.exp(-dt * 4));
    if (state.speed > 30 && input.pitch > 0.25) {
      state.onGround = false;
      state.started = true;
      state.pitch = 0.16;
      say(state, 'Airborne — follow the gold ring', 'good', 3);
      events.push('takeoff');
    }
  } else if (state.y <= floorY) {
    const onStrip = onRunway(state.x, state.z, 2);
    const headingError = Math.abs(wrapAngle(state.heading)) ;
    const aligned = headingError < 0.35 || headingError > Math.PI - 0.35;
    const gentle = state.verticalSpeed > -5.2 && Math.abs(state.roll) < 0.42;
    if (onStrip && aligned && gentle && state.gearDown) {
      state.y = floorY;
      state.onGround = true;
      state.pitch = 0;
      const quality = state.verticalSpeed > -2 ? 'greased it on' : 'firm but fair';
      if (state.ringsDone >= RINGS.length) {
        state.landedBonus = 1500 + Math.round(state.fuel) * 4;
        state.score += state.landedBonus;
        finish(state, 'Circuit complete!', `You ${quality} back at Summit Field with ${Math.round(state.fuel)} seconds of fuel to spare.`);
        events.push('landed');
      } else {
        say(state, `Touchdown — ${quality}. Throttle up to go again`, 'good', 3.4);
        events.push('touchdown');
      }
    } else if (!onStrip && gentle && state.speed < 34 && state.gearDown && groundY < 90) {
      state.y = floorY;
      state.onGround = true;
      finish(state, 'Down in a field', 'A safe off-field landing. The farmer will want a word, but the aeroplane is whole.');
      events.push('landed');
    } else {
      state.y = floorY;
      const why = !state.gearDown ? 'You landed with the gear up.'
        : !onStrip ? 'That hillside was never going to work as a runway.'
        : !aligned ? 'You arrived across the runway, not along it.'
        : 'That arrival was far too hard.';
      finish(state, 'Crashed', why);
      events.push('crash');
    }
  }

  // --- rings --------------------------------------------------------------
  if (!state.onGround && state.nextRing < RINGS.length) {
    const ring = RINGS[state.nextRing];
    const side = (state.x - ring.x) * ring.nx + (state.z - ring.z) * ring.nz;
    if (state.prevRingSide !== null && state.prevRingSide < 0 && side >= 0) {
      // Interpolate where the flight path crossed the ring's plane.
      const t = -state.prevRingSide / (side - state.prevRingSide || 1);
      const crossY = state.y - state.verticalSpeed * dt * (1 - t);
      const lateral = Math.abs((state.x - ring.x) * ring.nz - (state.z - ring.z) * ring.nx);
      const miss = Math.hypot(lateral, crossY - ring.y);
      if (miss <= RING_RADIUS) {
        const accuracy = 1 - miss / RING_RADIUS;
        state.combo = accuracy > 0.55 ? state.combo + 1 : 0;
        state.bestCombo = Math.max(state.bestCombo, state.combo);
        const points = Math.round((420 + accuracy * 580) * (1 + state.combo * 0.25));
        state.score += points;
        state.ringsDone += 1;
        state.nextRing += 1;
        state.prevRingSide = null;
        if (state.nextRing >= RINGS.length) {
          say(state, `Final ring +${points} — now land on the runway`, 'good', 4);
        } else {
          say(state, accuracy > 0.82 ? `Dead centre! +${points}` : `Through the ring +${points}`, 'good', 2.6);
        }
        events.push('ring');
      } else if (miss <= RING_RADIUS * 2.4) {
        state.combo = 0;
        say(state, 'Just outside the ring — circle back through it', 'warn', 3);
        events.push('miss');
      }
    }
    if (state.nextRing < RINGS.length) {
      const ringNow = RINGS[state.nextRing];
      state.prevRingSide = (state.x - ringNow.x) * ringNow.nx + (state.z - ringNow.z) * ringNow.nz;
    }
  }

  // Out of fuel and slow on the ground ends the day.
  if (state.fuel <= 0 && state.onGround && state.speed < 3 && state.mode === 'flying') {
    finish(state, 'Out of fuel', 'The tank is dry and the circuit is unfinished. A tow back to the hangar it is.');
    events.push('landed');
  }
  return events;
}

export function finish(state, title, detail) {
  state.mode = 'results';
  const ringScore = state.ringsDone / RINGS.length;
  let grade = 'D';
  if (ringScore >= 1 && state.landedBonus > 0 && state.bestCombo >= 3) grade = 'S';
  else if (ringScore >= 1 && state.landedBonus > 0) grade = 'A';
  else if (ringScore >= 0.7) grade = 'B';
  else if (ringScore >= 0.4) grade = 'C';
  state.outcome = { title, detail, grade };
}
